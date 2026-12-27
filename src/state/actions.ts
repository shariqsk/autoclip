// Everything the UI can ask for: bringing in media, making and remixing edits, drafts, hand edits
// with undo, captions and voiceover.

import { analyzeSongPcm, CLIP_WORKERS, glanceAtClip, watchClip } from '../lib/analysis'
import { audioContext, bufferFromSamples, decodeAudioFile, toAnalysisPcm } from '../lib/audio/decode'
import { encodeWav } from '../lib/audio/wav'
import { beatWords, groupWords, parseCaptionFile, titleCard, toEditTime } from '../lib/captions/parse'
import type { AssignableClip } from '../lib/edit/assign'
import { makePlan } from '../lib/edit/plan'
import { getStyle } from '../lib/edit/presets'
import { newSeed } from '../lib/edit/rng'
import { autoStory } from '../lib/edit/story'
import { speak, toWhisperPcm, transcribe, type ModelStatus } from '../lib/ml/client'
import { recount } from '../lib/people/cluster'
import type { CaptionLine, Clip, EditPlan, Person, SongAnalysis } from '../lib/types'
import { clearSaved } from './persist'
import { saveRailTab, type RailTab } from './rail'
import { PACE } from './settings'
import { desktop, type SearchResult } from '../lib/desktop'
import { createSlots, desktopError, linkProblem, parseLink, toFile } from '../lib/links'
import { sliceAnalysis } from '../lib/video/moments'
import { clipContent, readNewClips } from './content'
import { castPresence, clipFaceMoods, currentCast, findPeopleInFootage, portraits, scanNewClips } from './people'
import { playhead } from './playhead'
import { activeDraft, getState, setState, toast, updateClip, updateDraft, type AppState, type Download, type Draft } from './store'

const AUDIO_EXT = /\.(mp3|m4a|aac|wav|flac|ogg|oga|opus|weba)$/i
const VIDEO_EXT = /\.(mp4|m4v|mov|webm|mkv)$/i
const IMAGE_EXT = /\.(jpe?g|png|webp|gif|avif|heic)$/i
const CAPTION_EXT = /\.(srt|lrc|vtt)$/i

export function kindOf(file: File): 'audio' | 'video' | 'image' | 'captions' | null {
  if (file.type.startsWith('audio/') || AUDIO_EXT.test(file.name)) return 'audio'
  if (file.type.startsWith('video/') || VIDEO_EXT.test(file.name)) return 'video'
  if (file.type.startsWith('image/') || IMAGE_EXT.test(file.name)) return 'image'
  if (CAPTION_EXT.test(file.name)) return 'captions'
  return null
}

/** Route dropped files: the first audio file becomes the song, video and images become clips. */
export async function addFiles(files: File[]) {
  const audio = files.filter((f) => kindOf(f) === 'audio')
  const media = files.filter((f) => kindOf(f) === 'video' || kindOf(f) === 'image')
  const captions = files.filter((f) => kindOf(f) === 'captions')
  const unknown = files.filter((f) => !kindOf(f))
  if (unknown.length) toast(`Skipped ${unknown.map((f) => f.name).join(', ')}: not audio, video or an image.`, 'error')
  if (audio.length) void setSongFile(audio[0])
  if (audio.length > 1) toast('Using the first song. AutoClip cuts to one track at a time.')
  if (media.length) addClips(media)
  if (captions.length) await importCaptions(captions[0])
}

export async function setSongFile(file: File, preDecoded?: AudioBuffer) {
  setState({
    song: {
      name: file.name.replace(/\.[^.]+$/, ''),
      file,
      buffer: null,
      analysis: null,
      status: 'decoding',
      progress: 0,
      stage: 'Decoding',
    },
    words: null,
    windowOverride: null,
    dropOverride: null,
  })
  try {
    const buffer = preDecoded ?? (await decodeAudioFile(file))
    setState((s) => ({ song: s.song && { ...s.song, buffer, status: 'analyzing', stage: 'Listening' } }))
    const pcm = await toAnalysisPcm(buffer)
    const analysis = await analyzeSongPcm(pcm, 22050, (progress, stage) =>
      setState((s) => ({ song: s.song && { ...s.song, progress, stage } })),
    )
    setState((s) => ({ song: s.song && { ...s.song, analysis, status: 'ready', progress: 1, stage: 'Ready' } }))
    maybeAutoEdit()
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err)
    setState((s) => ({ song: s.song && { ...s.song, status: 'error', error } }))
    toast(error, 'error')
  }
}

let clipCounter = 0
// Clips are read a few at a time, in the order they were added. Videos are read twice: everything new gets
// a quick glance first, so the first cut is there right away, and then the videos are watched properly.
const toGlance: string[] = []
const toWatch: string[] = []
let glancing = 0
let watching = 0

export function addClips(files: File[], link?: string) {
  const clips: Clip[] = files.map((file) => ({
    id: `clip${Date.now().toString(36)}${(clipCounter++).toString(36)}`,
    name: file.name.replace(/\.[^.]+$/, ''),
    kind: kindOf(file) === 'image' ? 'image' : 'video',
    file,
    link,
    url: URL.createObjectURL(file),
    thumbs: [],
    analysis: null,
    status: 'queued',
    progress: 0,
  }))
  setState((s) => ({ clips: [...s.clips, ...clips] }))
  toGlance.push(...clips.map((c) => c.id))
  toWatch.push(...clips.filter((c) => c.kind === 'video').map((c) => c.id))
  pump()
}

/** Watch clips again, quietly: ones watched by an older version, which placed their cuts less exactly. */
export function watchAgain(ids: string[]) {
  toWatch.push(...ids)
  pump()
}

const clipById = (id: string) => getState().clips.find((c) => c.id === id)

function pump() {
  while (glancing + watching < CLIP_WORKERS) {
    const glance = toGlance.length > 0
    // Watching keeps every core and the decoder busy: not while someone is waiting for a first cut.
    if (!glance && glancing) return
    const id = (glance ? toGlance : toWatch).shift()
    if (id === undefined) return
    const clip = clipById(id)
    if (!clip) continue
    if (glance) void glanceAt(clip)
    else void watch(clip)
  }
}

async function glanceAt(clip: Clip) {
  glancing++
  updateClip(clip.id, { status: 'analyzing' })
  try {
    const { analysis, thumbs } = await glanceAtClip(clip.file, clip.kind)
    // One look is all there is to a photo.
    const done = clip.kind === 'image' ? ({ status: 'ready', progress: 1 } as const) : {}
    updateClip(clip.id, { analysis, thumbs: thumbs.map((b) => URL.createObjectURL(b)), ...done })
  } catch (err) {
    // A video runs into the same problem when it's watched, and says so then.
    if (clip.kind === 'image') clipFailed(clip, err)
  }
  glancing--
  if (!glancing && !toGlance.length) footageIn()
  pump()
}

function clipFailed(clip: Clip, err: unknown) {
  const error = err instanceof Error ? err.message : String(err)
  updateClip(clip.id, { analysis: null, status: 'error', error })
  toast(`${clip.name}: ${error}`, 'error')
}

async function watch(clip: Clip) {
  watching++
  updateClip(clip.id, { status: 'analyzing' })
  try {
    const wantPosters = !clip.thumbs.length
    const { analysis, thumbs } = await watchClip(clip.file, wantPosters, (progress) => updateClip(clip.id, { progress }))
    const posters = thumbs.length ? { thumbs: thumbs.map((b) => URL.createObjectURL(b)) } : {}
    updateClip(clip.id, { analysis, ...posters, status: 'ready', progress: 1 })
    if (thumbs.length) clip.thumbs.forEach((t) => URL.revokeObjectURL(t))
  } catch (err) {
    clipFailed(clip, err)
  }
  watching--
  if (!watching && !glancing && !toGlance.length && !toWatch.length) footageWatched()
  pump()
}

/** There's enough to cut with: the first edit makes itself; after that, new footage goes into the take on screen. */
function footageIn() {
  if (getState().drafts.length) footageChanged()
  else maybeAutoEdit()
}

/** Every clip has been watched properly: do the cut again with what's in them. */
function footageWatched() {
  if (!getState().drafts.length) maybeAutoEdit()
  else playhead.whenStopped(refine)
  scanNewClips()
  void readNewClips()
}

export function removeClip(id: string) {
  const before = currentCast()
  const clip = getState().clips.find((c) => c.id === id)
  const shared = getState().people.some((p) => p.clipIds.includes(id) && p.clipIds.length > 1)
  if (clip) {
    URL.revokeObjectURL(clip.url)
    clip.thumbs.forEach((t) => URL.revokeObjectURL(t))
  }
  setState((s) => {
    const { [id]: _gone, ...faces } = s.faces
    const { [id]: _read, ...content } = s.content
    const { [id]: _said, ...heard } = s.heard
    const line = s.line?.clipId === id ? null : s.line
    return { clips: s.clips.filter((c) => c.id !== id), faces, people: recount(faces, s.people), content, heard, line }
  })
  // Without its faces, the ones left can group differently.
  if (shared) void findPeopleInFootage({ quiet: true })
  else void portraits()
  const after = currentCast()
  const sameCast = [...after.leads, ...after.crew].join() === [...before.leads, ...before.crew].join()
  if (!sameCast || activeDraft()?.plan.shots.some((shot) => shot.clipId === id)) footageChanged()
}

/**
 * Add moments of a long clip as clips of their own. They share the clip's file (nothing is
 * re-encoded); each keeps its slice of the analysis and where it starts in the file. With
 * `benchSource`, the full clip is benched so the edit uses only the moments.
 */
export function addMoments(sourceId: string, moments: { start: number; end: number; poster?: string }[], benchSource: boolean) {
  const src = getState().clips.find((c) => c.id === sourceId)
  if (!src?.analysis || !moments.length) return
  const base = src.offset ?? 0
  const added: Clip[] = moments.map((m) => ({
    id: `clip${Date.now().toString(36)}${(clipCounter++).toString(36)}`,
    name: `${src.name} · ${fmtClock(base + m.start)}`,
    kind: 'video',
    file: src.file,
    url: URL.createObjectURL(src.file),
    thumbs: m.poster ? [m.poster] : [],
    analysis: sliceAnalysis(src.analysis!, m.start, m.end),
    status: 'ready',
    progress: 1,
    offset: base + m.start,
    momentOf: src.momentOf ?? src.id,
    link: src.link,
  }))
  const parentFaces = getState().faces[sourceId]
  const faces = parentFaces
    ? Object.fromEntries(
        added.map((c, i) => {
          const m = moments[i]
          const sightings = parentFaces.sightings.filter((x) => x.t >= m.start && x.t < m.end).map((x) => ({ ...x, t: x.t - m.start }))
          return [c.id, { step: parentFaces.step, sightings }]
        }),
      )
    : {}
  const parentContent = getState().content[sourceId]
  const content = parentContent
    ? Object.fromEntries(
        added.map((c, i) => {
          const m = moments[i]
          const keep = parentContent.times.map((t, k) => [t, k] as const).filter(([t]) => t >= m.start && t < m.end)
          return [
            c.id,
            { step: parentContent.step, times: keep.map(([t]) => t - m.start), probs: keep.map(([, k]) => parentContent.probs[k]) },
          ]
        }),
      )
    : {}
  setState((s) => {
    const at = s.clips.findIndex((c) => c.id === sourceId)
    const clips = s.clips.map((c) => (c.id === sourceId && benchSource ? { ...c, pin: 'skip' as const } : c))
    clips.splice(at + 1, 0, ...added)
    const all = { ...s.faces, ...faces }
    // They're the same people in its moments, whatever happens to the clip.
    const alsoIn = (p: Person) => (p.decidedIn?.includes(sourceId) ? { ...p, decidedIn: [...p.decidedIn, ...added.map((c) => c.id)] } : p)
    return { clips, faces: all, people: recount(all, s.people.map(alsoIn)), content: { ...s.content, ...content } }
  })
  toast(`${added.length} moment${added.length === 1 ? '' : 's'} added${benchSource ? `; the full clip is benched` : ''}.`, 'success')
  binChanged()
}

const fmtClock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`

export function pinClip(id: string, pin: Clip['pin']) {
  const clip = getState().clips.find((c) => c.id === id)
  updateClip(id, { pin: clip?.pin === pin ? undefined : pin })
  binChanged()
}

export function moveClip(id: string, delta: number) {
  setState((s) => {
    const i = s.clips.findIndex((c) => c.id === id)
    const j = i + delta
    if (i < 0 || j < 0 || j >= s.clips.length) return {}
    const clips = [...s.clips]
    ;[clips[i], clips[j]] = [clips[j], clips[i]]
    return { clips }
  })
  binChanged()
}

/** Clips there's enough known about to cut with. */
export function readyClips(): Clip[] {
  return getState().clips.filter((c) => c.status !== 'error' && c.analysis)
}

/** Open a section of the settings rail. */
export function openRail(railTab: RailTab) {
  saveRailTab(railTab)
  setState({ railTab })
}

/** Re-cut the take on screen with the current footage and settings, once there's one to re-cut. */
export function recut() {
  const s = getState()
  if (s.song?.analysis && s.drafts.length && readyClips().length) makeEdit({ recut: true })
}

/** The footage changed under the edit: re-cut it, unless it's a take you've worked on or kept. */
function footageChanged() {
  const d = activeDraft()
  if (!d) return
  if (!d.edited && !d.starred) recut()
  else toast('Your footage changed. This take is as you left it.', 'info', { label: 'Cut a new take', run: recut })
}

/** Know the footage better now: the same take again, with better picks. A take you've worked on or kept stays as it is. */
function refine() {
  const d = activeDraft()
  if (d && !d.edited && !d.starred && getState().song?.analysis && readyClips().length) makeEdit({ recut: true, seed: d.plan.seed })
}

let settling: ReturnType<typeof setTimeout> | undefined
/** The bin was rearranged: re-cut once it comes to rest, not on every step of a drag. */
function binChanged() {
  clearTimeout(settling)
  settling = setTimeout(footageChanged, 250)
}

/** Give a clip a share of the edit (0–100), or hand it back to the automatic split. */
export function setShare(id: string, share: number | undefined) {
  updateClip(id, { share: share === undefined ? undefined : Math.max(0, Math.min(100, Math.round(share))) })
  binChanged()
}

/** The first edit makes itself as soon as there's a song and footage, which is the whole point. */
function maybeAutoEdit() {
  const s = getState()
  if (s.drafts.length || s.song?.status !== 'ready') return
  if (s.clips.some((c) => !c.analysis && c.status !== 'error')) return
  if (!readyClips().length) return
  makeEdit()
}

let draftCounter = 0

/** The song as the planner should hear it. A drop set by hand replaces the ones found nearby and becomes the strongest. */
function songToCut(analysis: SongAnalysis, drop: number | null): SongAnalysis {
  if (drop === null) return analysis
  const others = analysis.drops.filter((d) => Math.abs(d.time - drop) > 8).map((d) => ({ ...d, strength: d.strength * 0.8 }))
  return { ...analysis, drops: [{ time: drop, strength: 1 }, ...others].sort((a, b) => a.time - b.time) }
}

/** Everything known about a clip that bears on where it goes in the edit. */
export function footageOf(c: Clip): AssignableClip {
  const clip = { id: c.id, analysis: c.analysis! }
  const cast = castPresence(clip)
  return {
    ...clip,
    kind: c.kind,
    pin: c.pin,
    source: c.momentOf,
    offset: c.offset,
    share: c.share,
    star: cast?.star,
    avoid: cast?.avoid,
    others: cast?.others,
    guessed: !currentCast().chosen,
    content: clipContent(clip),
    faces: clipFaceMoods(clip),
  }
}

/** Faces were found after the cut: if it's known who the footage is about now, or the story is told with them, cut it again. */
export function facesFound() {
  const s = getState()
  const d = activeDraft(s)
  const analysis = s.song?.analysis
  if (!d || !analysis) return
  if (currentCast().leads.length) return footageChanged()
  if (s.settings.story === 'classic') return
  const better =
    s.settings.story !== 'auto' ||
    autoStory(
      getStyle(d.style),
      songToCut(analysis, s.dropOverride),
      { start: d.plan.songStart, end: d.plan.songEnd },
      readyClips().map(footageOf),
    ) !== d.plan.story
  if (better) footageChanged()
}

/**
 * Make a new draft. A remix keeps the active draft's locked shots and rolls a new seed. `recut`
 * (used when you change the style, length or order) replaces the active draft instead, unless
 * you've edited or starred it, so drafts only pile up when you mean them to. A `seed` makes the same
 * choices again where the footage allows.
 */
export function makeEdit(opts: { remix?: boolean; recut?: boolean; seed?: number } = {}) {
  const s = getState()
  const analysis = s.song?.analysis
  const clips = readyClips()
  if (!analysis) return toast('Add a song first.', 'error')
  const song = songToCut(analysis, s.dropOverride)
  if (!clips.length) return toast('Add some clips first.', 'error')
  const current = activeDraft(s)
  const style = s.settings.style
  const plan = makePlan(song, clips.map(footageOf), {
    style,
    length: s.settings.length,
    flow: s.settings.flow,
    story: s.settings.story,
    pace: PACE[s.settings.pace],
    hitCuts: s.settings.hitCuts,
    slowMotion: s.settings.slowMotion,
    collage: s.settings.collage === 'style' ? undefined : s.settings.collage,
    mix: s.settings.mix,
    variety: s.settings.variety,
    seed: opts.seed ?? newSeed(),
    window: s.windowOverride ?? undefined,
    line: s.line ?? undefined,
    locked: opts.remix && current && current.style === style ? current.plan.shots.filter((x) => x.locked) : undefined,
  })
  if (opts.recut && current && !current.edited && !current.starred) {
    const was = getStyle(current.style).name
    const name = current.name.startsWith(was) ? getStyle(style).name + current.name.slice(was.length) : current.name
    updateDraft(current.id, { plan, style, name, thumb: undefined, captionsOverride: undefined, past: [], future: [] })
    setState({ selectedShotId: null })
  } else {
    const n = ++draftCounter
    const draft: Draft = {
      id: `d${Date.now().toString(36)}${n}`,
      name: `${getStyle(style).name} #${n}`,
      style,
      plan,
      createdAt: Date.now(),
      past: [],
      future: [],
    }
    setState((st) => ({ drafts: [...st.drafts, draft], activeDraftId: draft.id, prevDraftId: st.activeDraftId, selectedShotId: null }))
  }
  if (s.settings.captions.source === 'auto') void runAutoCaptions()
  if (s.settings.voiceover.enabled) void generateVoice()
}

export function selectDraft(id: string) {
  const s = getState()
  const current = s.activeDraftId
  if (id === current) return
  const style = s.drafts.find((d) => d.id === id)?.style ?? s.settings.style
  // The style list follows the take on screen, so a remix carries on in the same style.
  setState({ activeDraftId: id, prevDraftId: current, selectedShotId: null, settings: { ...s.settings, style } })
}

/** Flip back to the take you were on before: a quick A/B. */
export function compareTakes() {
  const s = getState()
  if (s.prevDraftId && s.drafts.some((d) => d.id === s.prevDraftId)) selectDraft(s.prevDraftId)
}

export function deleteDraft(id: string) {
  const s = getState()
  const index = s.drafts.findIndex((d) => d.id === id)
  if (index < 0) return
  const removed = s.drafts[index]
  const wasActive = s.activeDraftId === id
  setState((st) => {
    const drafts = st.drafts.filter((d) => d.id !== id)
    // Land on the neighbouring take, not the last one.
    const activeDraftId = st.activeDraftId === id ? (drafts[Math.min(index, drafts.length - 1)]?.id ?? null) : st.activeDraftId
    return { drafts, activeDraftId, selectedShotId: null }
  })
  toast(`Take ${String(index + 1).padStart(2, '0')} deleted.`, 'info', {
    label: 'Undo',
    run: () =>
      setState((st) => {
        const drafts = [...st.drafts]
        drafts.splice(Math.min(index, drafts.length), 0, removed)
        return { drafts, activeDraftId: wasActive ? removed.id : st.activeDraftId }
      }),
  })
}

export function duplicateDraft(id: string) {
  const d = getState().drafts.find((x) => x.id === id)
  if (!d) return
  const n = ++draftCounter
  const copy: Draft = {
    ...d,
    id: `d${Date.now().toString(36)}${n}`,
    name: `${d.name} copy`,
    createdAt: Date.now(),
    past: [],
    future: [],
    starred: false,
  }
  setState((s) => ({ drafts: [...s.drafts, copy], activeDraftId: copy.id }))
}

/** A hand edit to the active draft's plan, with undo. */
export function editPlan(fn: (plan: EditPlan) => EditPlan) {
  const d = activeDraft()
  if (!d) return
  const next = fn(d.plan)
  if (next === d.plan) return
  updateDraft(d.id, { plan: next, past: [...d.past, d.plan].slice(-60), future: [], edited: true })
}

export function undo() {
  const d = activeDraft()
  if (!d?.past.length) return
  updateDraft(d.id, { plan: d.past[d.past.length - 1], past: d.past.slice(0, -1), future: [d.plan, ...d.future] })
}

export function redo() {
  const d = activeDraft()
  if (!d?.future.length) return
  updateDraft(d.id, { plan: d.future[0], future: d.future.slice(1), past: [...d.past, d.plan] })
}

// ——— Captions ———

export async function importCaptions(file: File) {
  const text = await file.text()
  const lines = parseCaptionFile(file.name, text)
  if (!lines.length) return toast(`No captions found in ${file.name}.`, 'error')
  setState((s) => ({
    fileCaptions: lines,
    fileCaptionsName: file.name,
    settings: { ...s.settings, captions: { ...s.settings.captions, source: 'file' } },
  }))
  toast(`Loaded ${lines.length} caption lines from ${file.name}.`, 'success')
}

export const captionStatus = { current: null as ModelStatus | null, listeners: new Set<() => void>() }
function setCaptionStatus(s: ModelStatus | null) {
  captionStatus.current = s
  captionStatus.listeners.forEach((l) => l())
}

export async function runAutoCaptions() {
  const s = getState()
  const d = activeDraft(s)
  const buffer = s.song?.buffer
  if (!d || !buffer) return
  const key = `${s.settings.captions.model}:${d.plan.songStart.toFixed(2)}-${d.plan.songEnd.toFixed(2)}`
  if (s.words?.key === key) return
  try {
    setCaptionStatus({ phase: 'loading', fraction: null })
    const pcm = await toWhisperPcm(buffer, d.plan.songStart, d.plan.songEnd)
    const english = s.settings.captions.model.includes('.en')
    const words = await transcribe(pcm, s.settings.captions.model, english, setCaptionStatus)
    // Whisper's times are relative to the excerpt; store them in song time.
    setState({ words: { key, words: words.map((w) => ({ ...w, start: w.start + d.plan.songStart, end: w.end + d.plan.songStart })) } })
    if (!words.length) toast("Whisper didn't hear any words in this part of the song.")
  } catch (err) {
    toast(`Auto captions failed: ${err instanceof Error ? err.message : err}`, 'error')
  } finally {
    setCaptionStatus(null)
  }
}

/** Captions for a draft from the current settings (unless they were edited by hand). */
/** The parts of the app state captions are built from. */
export type CaptionInputs = Pick<AppState, 'settings' | 'words' | 'fileCaptions' | 'song'>

export function captionsFor(d: Draft, s: CaptionInputs = getState()): CaptionLine[] {
  if (d.captionsOverride) return d.captionsOverride
  const c = s.settings.captions
  const { songStart, songEnd } = d.plan
  let lines: CaptionLine[] = []
  if (c.source === 'auto' && s.words)
    lines.push(
      ...toEditTime(groupWords(s.words.words.filter((w) => w.start >= songStart - 0.5 && w.end <= songEnd + 0.5)), songStart, songEnd),
    )
  if (c.source === 'file' && s.fileCaptions) lines.push(...toEditTime(s.fileCaptions, songStart, songEnd))
  const song = s.song?.analysis
  if (c.source === 'text' && c.beatText.trim() && song) {
    // One word per beat, timed to finish right on the first drop (or start at the top if there isn't one).
    const words = c.beatText.trim().split(/\s+/)
    const beats = song.beats.map((b) => b.time).filter((t) => t >= songStart && t < songEnd)
    const drop = song.drops.find((x) => x.time > songStart && x.time < songEnd)?.time
    const dropIdx = drop ? beats.findIndex((b) => Math.abs(b - drop) < 0.05) : -1
    const startIdx = dropIdx >= 0 ? Math.max(0, dropIdx - words.length) : 0
    lines.push(...toEditTime(beatWords(c.beatText, beats, beats[startIdx] ?? songStart), songStart, songEnd))
  }
  if (c.title.trim()) {
    const beat = 60 / Math.max(40, song?.bpm ?? 120)
    const drop = song?.drops.find((x) => x.time > songStart + 0.5 && x.time < songEnd - 1)?.time
    let from = songStart
    let to: number
    if (c.titleAt === 'drop' && drop !== undefined) {
      // On the drop, for a bar or so.
      from = drop
      to = Math.min(songEnd, drop + Math.min(3.5, Math.max(2, beat * 4)))
    } else if (c.titleAt === 'end') {
      // The last few seconds: the name to remember.
      from = Math.max(songStart, songEnd - Math.min(3.5, Math.max(2, beat * 6)))
      to = songEnd
    } else {
      const first = song?.beats.find((b) => b.time >= songStart + 0.01)
      to = Math.max(first?.time ?? songStart + 1.5, Math.min(songEnd, (drop ?? songStart + 2.5) - 0.05, songStart + 3.5))
    }
    lines.unshift(...toEditTime([titleCard(c.title.trim(), from, to)], songStart, songEnd))
  }
  const plate = s.settings.nameplate
  const hero = d.plan.shots.find((x) => x.phase === 'hero')
  if (plate.name.trim() && hero) {
    lines.push({
      id: 'nameplate',
      start: hero.start + 0.05,
      end: Math.min(hero.end + 1.2, hero.start + 3),
      words: [{ text: plate.name.trim(), start: hero.start, end: hero.end }],
      nameplate: { sub: plate.sub.trim() },
    })
  }
  const { line } = d.plan
  if (line) {
    // What's being said is what's on screen: nothing else is written over it.
    const later = line.at - line.start
    const until = line.at + line.end - line.start
    lines = lines.filter((l) => l.title || l.nameplate || l.end <= line.at || l.start >= until)
    lines.push(...toEditTime(groupWords(line.words), -later, songEnd - songStart - later))
  }
  // A title card takes the screen on its own: other captions sit out while it's up.
  const title = lines.find((l) => l.title)
  return lines
    .filter((l) => l.title || l.nameplate || !title || l.start >= title.end - 0.01 || l.end <= title.start + 0.01)
    .sort((a, b) => a.start - b.start)
}

// ——— Voiceover ———

export const voiceStatus = { current: null as ModelStatus | null, listeners: new Set<() => void>() }
function setVoiceStatus(s: ModelStatus | null) {
  voiceStatus.current = s
  voiceStatus.listeners.forEach((l) => l())
}

export function voiceKey(s = getState()) {
  const v = s.settings.voiceover
  return `${v.voice}|${v.speed}|${v.text.trim()}`
}

export async function generateVoice() {
  const s = getState()
  const v = s.settings.voiceover
  if (!v.text.trim()) return
  const key = voiceKey(s)
  if (s.voice?.key === key) return
  try {
    setVoiceStatus({ phase: 'loading', fraction: null })
    const { audio, sampleRate } = await speak(v.text.trim(), v.voice, v.speed, setVoiceStatus)
    const buffer = new AudioBuffer({ length: audio.length, numberOfChannels: 1, sampleRate })
    buffer.copyToChannel(audio as Float32Array<ArrayBuffer>, 0)
    setState({ voice: { key, buffer } })
  } catch (err) {
    toast(`Voiceover failed: ${err instanceof Error ? err.message : err}`, 'error')
  } finally {
    setVoiceStatus(null)
  }
}

// ——— Demo ———

export async function loadDemo() {
  if (getState().demoLoading !== null) return
  setState({ demoLoading: 0 })
  try {
    const [{ synthesizeDemoSong }, { generateDemoClips }] = await Promise.all([import('../lib/demo/song'), import('../lib/demo/clips')])
    const rate = audioContext().sampleRate
    const song = synthesizeDemoSong(rate)
    const buffer = bufferFromSamples(song.samples, rate)
    const songFile = new File([encodeWav([song.samples], rate)], 'AutoClip demo beat.wav', { type: 'audio/wav' })
    void setSongFile(songFile, buffer)
    const files = await generateDemoClips((f) => setState({ demoLoading: f }))
    addClips(files)
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), 'error')
  } finally {
    setState({ demoLoading: null })
  }
}

/** Set (or clear) the drop by hand, in song seconds, and re-cut around it. */
export function setDrop(time: number | null) {
  setState({ dropOverride: time })
  recut()
}

export function resetProject() {
  void clearSaved()
  draftCounter = 0
  const s = getState()
  s.clips.forEach((c) => {
    URL.revokeObjectURL(c.url)
    c.thumbs.forEach((t) => URL.revokeObjectURL(t))
  })
  setState({
    song: null,
    clips: [],
    faces: {},
    content: {},
    heard: {},
    line: null,
    people: [],
    drafts: [],
    activeDraftId: null,
    words: null,
    fileCaptions: null,
    fileCaptionsName: null,
    selectedShotId: null,
  })
}

/** Hand-edit the active draft's captions. The first edit freezes the generated ones into the draft. */
export function editCaptions(fn: (lines: CaptionLine[]) => CaptionLine[]) {
  const d = activeDraft()
  if (!d) return
  updateDraft(d.id, { captionsOverride: fn(captionsFor(d)), edited: true })
}

export function resetCaptions() {
  const d = activeDraft()
  if (d) updateDraft(d.id, { captionsOverride: undefined })
}

// ——— Links (desktop app) ———

let linkCounter = 0
// Footage downloads take turns, so picking a dozen clips doesn't start a dozen downloads at once. The
// song never waits: nothing can be cut without it.
const footageSlots = createSlots(3)

function updateDownload(id: string, patch: Partial<Download>) {
  setState((s) => ({ downloads: s.downloads.map((d) => (d.id === id ? { ...d, ...patch } : d)) }))
}

function dropDownload(id: string, delay = 0) {
  setTimeout(() => setState((s) => ({ downloads: s.downloads.filter((d) => d.id !== id) })), delay)
}

/** Import a song (`audio`) or a clip (`video`) from a link, through the desktop app. */
/**
 * Download a link through the desktop app, showing it in the downloads list. Resolves with the file,
 * or null when it failed (the reason stays in the list for a few seconds) or was cancelled.
 */
export async function downloadLink(raw: string, mode: 'audio' | 'video'): Promise<{ file: File; title: string; site: string } | null> {
  if (!desktop) {
    toast('Importing from links works in the desktop app.', 'error')
    return null
  }
  const problem = linkProblem(raw)
  if (problem) {
    toast(problem, 'error')
    return null
  }
  const link = parseLink(raw)
  if (!link) {
    toast("That doesn't look like a link.", 'error')
    return null
  }
  const id = `dl${Date.now().toString(36)}${linkCounter++}`
  setState((s) => ({
    downloads: [...s.downloads, { id, site: link.site, mode, stage: mode === 'video' ? 'Waiting its turn' : 'Starting', fraction: null }],
  }))
  const off = desktop.onImportProgress((p) => p.id === id && updateDownload(id, { stage: p.stage, fraction: p.fraction }))
  const release = mode === 'video' ? await footageSlots.take() : null
  try {
    // Stopped while it waited its turn.
    if (!getState().downloads.some((d) => d.id === id)) return null
    const result = await desktop.importLink(id, link.url, mode)
    const file = await toFile(result, mode).finally(() => void desktop!.releaseImport(result.file.name).catch(() => {}))
    dropDownload(id)
    return { file, title: result.title, site: result.site }
  } catch (err) {
    const message = desktopError(err)
    if (message === 'Cancelled') dropDownload(id)
    else {
      updateDownload(id, { error: message, stage: message, fraction: null })
      dropDownload(id, 8000)
    }
    return null
  } finally {
    release?.()
    off()
  }
}

export async function importFromLink(raw: string, mode: 'audio' | 'video') {
  const got = await downloadLink(raw, mode)
  if (!got) return
  if (mode === 'audio') void setSongFile(got.file)
  else addClips([got.file], raw)
  toast(`${mode === 'audio' ? 'Song' : 'Footage'} in from ${got.site}: ${got.title}`, 'success')
}

/**
 * Bring in what was picked in the finder. The first edit makes itself once the song and footage are
 * in; a new song over takes that already exist gets a new take of its own.
 */
export async function importPicks(clips: SearchResult[], song: SearchResult | null) {
  const hadTakes = getState().drafts.length > 0
  const bringFootage = async () => {
    const arrived = await Promise.all(
      clips.map(async (clip) => {
        const got = await downloadLink(clip.url, 'video')
        if (got) addClips([got.file], clip.url)
        return !!got
      }),
    )
    const count = arrived.filter(Boolean).length
    if (count) toast(`${count} of ${clips.length} clip${clips.length === 1 ? '' : 's'} in.`, 'success')
  }
  const bringSong = async () => {
    const got = song && (await downloadLink(song.url, 'audio'))
    if (!got) return
    await setSongFile(got.file)
    if (hadTakes && getState().song?.status === 'ready' && readyClips().length) makeEdit()
  }
  await Promise.all([bringFootage(), bringSong()])
}

export function openFinder(target: 'footage' | 'song' = 'footage') {
  if (desktop) setState({ finder: { target } })
}

export function cancelDownload(id: string) {
  void desktop?.cancelImport(id)
  dropDownload(id)
}

export function openLinkDialog(url = '', mode: 'audio' | 'video' | null = null) {
  if (!desktop) return
  setState({ linkDialog: { url, mode } })
}

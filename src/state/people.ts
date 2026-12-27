// The cast: find the people in the footage and work out who it's about, unless that's been picked by
// hand. The main people pull footage choice and framing their way; people you cut are avoided.

import { castFrom, worthOf, type Cast } from '../lib/people/leads'
import { faceFocus, framedOn, presence, type Presence } from '../lib/people/presence'
import { faceMoods } from '../lib/people/expression'
import { markFaces, recount } from '../lib/people/cluster'
import { groupFaces, scanClipFaces } from '../lib/people/client'
import type { CastRole, Clip, ClipAnalysis, ClipFaces, Person } from '../lib/types'
import { grabFaces } from '../lib/video/posters'
import { watchedRanges } from '../lib/video/watched'
import { facesFound, recut } from './actions'
import { playhead } from './playhead'
import { getState, setState, toast, type AppState } from './store'

/** Whether a clip's faces were found, with the expressions stories need (older projects have none). */
const hasMoods = (faces: ClipFaces | undefined) => !!faces && (!faces.sightings.length || faces.sightings.some((f) => f.expression))

/** Clips that can be searched for faces and haven't been yet. */
export function unscannedClips(s = getState()): Clip[] {
  return s.clips.filter((c) => c.status === 'ready' && c.kind === 'video' && c.analysis && !hasMoods(s.faces[c.id]))
}

let scanning = false

/** New footage gets its faces found quietly in the background: who it's about decides what the edit shows and how it's framed. */
export function scanNewClips() {
  const s = getState()
  if (s.clips.some((c) => c.status === 'queued' || c.status === 'analyzing')) return
  if (unscannedClips(s).length) void findPeopleInFootage({ quiet: true })
}

/** Look for faces in every clip not searched yet (those added meanwhile too), then group them into people. */
export async function findPeopleInFootage(opts: { quiet?: boolean } = {}) {
  if (scanning) return
  scanning = true
  const tried = new Set<string>()
  const inBin = (id: string) => getState().clips.some((c) => c.id === id)
  let failed = 0
  let lastError = ''
  try {
    // The bin can change while this runs, so each next clip is chosen from what's in it by then.
    for (;;) {
      const todo = unscannedClips().filter((c) => !tried.has(c.id))
      if (!todo.length) break
      const [clip] = todo
      const done = tried.size
      const total = done + todo.length
      tried.add(clip.id)
      const removed = new AbortController()
      const progress = (fraction: number) => {
        if (inBin(clip.id)) setState({ peopleScan: { done, total, fraction: (done + fraction) / total, clip: clip.name } })
        else removed.abort()
      }
      progress(0)
      try {
        const where = { offset: clip.offset ?? 0, ranges: watchedRanges(clip.analysis!), signal: removed.signal }
        const faces = await scanClipFaces(clip.file, where, progress)
        if (inBin(clip.id)) setState((s) => ({ faces: { ...s.faces, [clip.id]: faces } }))
      } catch (err) {
        if (!inBin(clip.id)) continue
        failed++
        lastError = err instanceof Error ? err.message : String(err)
      }
    }
    if (failed && !opts.quiet)
      toast(`Couldn't look for faces${failed === tried.size ? '' : ` in ${failed} of ${tried.size} clips`}: ${lastError}`, 'error')
    if (!tried.size || failed < tried.size) await regroup({ quiet: opts.quiet, searched: tried.size > 0 })
  } finally {
    scanning = false
    setState({ peopleScan: null })
  }
}

/** Group every face found so far into people, keeping names and roles, and grab new portraits. */
async function regroup({ quiet, searched }: { quiet?: boolean; searched: boolean }) {
  const { faces, people: known } = getState()
  const { people, personOf } = await groupFaces(faces, known)
  const marked = markFaces(faces, personOf)
  const changed = Object.entries(marked).some(([id, { sightings }]) =>
    sightings.some((f, i) => f.personId !== faces[id].sightings[i].personId),
  )
  setState((s) => {
    // Clips may have gone, and people been picked or named, while this ran.
    const left = Object.fromEntries(Object.entries(marked).filter(([id]) => s.faces[id]))
    const now = new Map(s.people.map((p) => [p.id, p]))
    const kept = people.map((p) => {
      const { name, role, decidedIn } = now.get(p.id) ?? p
      return { ...p, name, role, decidedIn }
    })
    return { faces: { ...s.faces, ...left }, people: recount(left, kept) }
  })
  if (!people.length && !quiet) toast('No faces big enough to recognize in this footage.', 'info')
  if (searched || changed) playhead.whenStopped(facesFound)
  await portraits()
}

/** Portraits for anyone who doesn't have one yet, grabbed from their clearest face. */
export async function portraits() {
  const s = getState()
  const missing = s.people.filter((p) => !p.thumb)
  const byClip = new Map<string, typeof missing>()
  for (const p of missing) byClip.set(p.best.clipId, [...(byClip.get(p.best.clipId) ?? []), p])
  for (const [clipId, list] of byClip) {
    const clip = s.clips.find((c) => c.id === clipId)
    if (!clip) continue
    const urls = await grabFaces(
      clip.url,
      list.map((p) => ({ t: (clip.offset ?? 0) + p.best.t, box: p.best.box })),
    ).catch(() => [])
    const thumbs = new Map(list.map((p, i) => [p.id, urls[i]]))
    // By now their best face may be in another clip.
    const fits = (p: Person) => p.best.clipId === clipId && thumbs.get(p.id)
    setState((st) => ({ people: st.people.map((p) => (fits(p) ? { ...p, thumb: thumbs.get(p.id) } : p)) }))
  }
}

let castNow: { faces: AppState['faces']; people: Person[]; cast: Cast; main: Map<string, number>; cut: Set<string> } | null = null

function castIn({ faces, people }: Pick<AppState, 'faces' | 'people'>) {
  if (castNow?.faces !== faces || castNow.people !== people) {
    const cast = castFrom(people, faces)
    castNow = { faces, people, cast, main: worthOf(cast), cut: new Set(people.filter((p) => p.role === 'cut').map((p) => p.id)) }
  }
  return castNow
}

/** Who the edit is about, and the people around them. */
export const currentCast = (s: Pick<AppState, 'faces' | 'people'> = getState()): Cast => castIn(s).cast

function setRoles(roleOf: (p: Person) => CastRole) {
  setState((s) => ({
    people: s.people.map((p) => {
      const role = roleOf(p)
      return role === p.role ? p : { ...p, role, decidedIn: p.clipIds }
    }),
  }))
  recut()
}

/** Make someone a lead, next to the ones there are. */
export function addLead(id: string) {
  const { leads } = currentCast()
  setRoles((p) => (p.id === id || leads.includes(p.id) ? 'star' : p.role))
}

/** The edit isn't about them. They may still turn up next to someone it is about. */
export function dropMain(id: string) {
  setRoles((p) => (p.id === id ? 'side' : p.role))
}

/** Keep someone out altogether, or let them back in. */
export function toggleCut(id: string) {
  setRoles((p) => (p.id !== id ? p.role : p.role === 'cut' ? null : 'cut'))
}

/** Go back to working out who it's about from the footage. */
export function pickMainPeople() {
  setRoles((p) => (p.role === 'cut' ? 'cut' : null))
}

/** Tell AutoClip several people are really one (the same face side-on, or behind a glove). */
export function mergePeople(ids: string[]) {
  const s = getState()
  const group = ids.map((id) => s.people.find((p) => p.id === id)).filter((p): p is Person => !!p)
  if (group.length < 2) return
  // Keep the one with the most screen time, and the first name and role given.
  const [keep, ...rest] = [...group].sort((a, b) => b.seconds - a.seconds)
  const gone = new Set(rest.map((p) => p.id))
  const biggest = group.reduce((a, b) => (b.best.box[3] > a.best.box[3] ? b : a))
  const merged: Person = {
    ...keep,
    name: group.find((p) => p.name)?.name ?? '',
    role: group.find((p) => p.role === 'star')?.role ?? group.find((p) => p.role)?.role ?? null,
    decidedIn: group.some((p) => p.decidedIn) ? [...new Set(group.flatMap((p) => p.decidedIn ?? []))] : undefined,
    centroids: group.flatMap((p) => p.centroids).slice(0, 8),
    sightings: group.reduce((a, p) => a + p.sightings, 0),
    seconds: group.reduce((a, p) => a + p.seconds, 0),
    clipIds: [...new Set(group.flatMap((p) => p.clipIds))],
    best: biggest.best,
    thumb: biggest.thumb ?? keep.thumb,
  }
  const faces: Record<string, ClipFaces> = {}
  for (const [clipId, cf] of Object.entries(s.faces))
    faces[clipId] = { ...cf, sightings: cf.sightings.map((x) => (x.personId && gone.has(x.personId) ? { ...x, personId: keep.id } : x)) }
  setState({
    faces,
    people: s.people
      .filter((p) => !gone.has(p.id))
      .map((p) => (p.id === keep.id ? merged : p))
      .sort((a, b) => b.seconds - a.seconds),
  })
  // Seen as one person, they may matter more or less than either did.
  recut()
}

export function renamePerson(id: string, name: string) {
  setState((s) => ({ people: s.people.map((p) => (p.id === id ? { ...p, name: name.slice(0, 32), decidedIn: p.clipIds } : p)) }))
}

// Presence is worked out per clip and kept until the faces or the cast change.
let cache: { cast: ReturnType<typeof castIn> | null; map: Map<string, Presence | null> } = { cast: null, map: new Map() }

export function castPresence(clip: Pick<Clip, 'id'> & { analysis: ClipAnalysis }): Presence | null {
  const s = getState()
  const cast = castIn(s)
  if (cache.cast !== cast) cache = { cast, map: new Map() }
  const k = `${clip.id}@${clip.analysis.duration}`
  if (!cache.map.has(k)) cache.map.set(k, presence(clip.analysis, s.faces[clip.id], cast.main, cast.cut))
  return cache.map.get(k)!
}

/** What the faces along a clip show (the main people's, once it's known who they are), for telling stories. */
export function clipFaceMoods(clip: Pick<Clip, 'id'> & { analysis: ClipAnalysis }, s: Pick<AppState, 'faces' | 'people'> = getState()) {
  return faceMoods(clip.analysis, s.faces[clip.id], castIn(s).main) ?? undefined
}

/**
 * A clip's analysis with framing pulled onto faces (the main people's first) wherever any were found, for
 * the preview and the export. Without faces, framing follows the action as before.
 */
export function castFramed(clip: Pick<Clip, 'id'> & { analysis: ClipAnalysis }): ClipAnalysis {
  const s = getState()
  return framedOn(clip.analysis, faceFocus(clip.analysis, s.faces[clip.id], castIn(s).main))
}

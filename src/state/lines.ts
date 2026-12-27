// Listening to the footage for things people say, and choosing one to lead the edit.

import { clipSound } from '../lib/audio/clipSound'
import { lineFrom, type Sentence } from '../lib/edit/line'
import { toWhisperPcm, transcribe, type ModelStatus } from '../lib/ml/client'
import type { CaptionWord, Clip, EditPlan } from '../lib/types'
import { watchedRanges } from '../lib/video/watched'
import { readyClips, recut } from './actions'
import { getState, setState, toast } from './store'

export const hearingStatus = { current: null as (ModelStatus & { clip: string }) | null, listeners: new Set<() => void>() }
function setHearingStatus(s: typeof hearingStatus.current) {
  hearingStatus.current = s
  hearingStatus.listeners.forEach((l) => l())
}

/** Listened to at most this much at a time, in seconds, so a long scene doesn't have to fit in memory whole. */
const STRETCH = 240

async function wordsIn(clip: Clip): Promise<CaptionWord[]> {
  const model = getState().settings.captions.model
  const words: CaptionWord[] = []
  for (const [from, to] of watchedRanges(clip.analysis!)) {
    for (let at = from; at < to - 0.5; at += STRETCH) {
      const offset = clip.offset ?? 0
      const sound = await clipSound(clip.file, offset + at, offset + Math.min(to, at + STRETCH))
      if (!sound) return []
      const pcm = await toWhisperPcm(sound, 0, sound.duration)
      const heard = await transcribe(pcm, model, model.includes('.en'), (s) => setHearingStatus({ ...s, clip: clip.name }))
      words.push(...heard.map((w) => ({ ...w, start: w.start + at, end: w.end + at })))
    }
  }
  return words
}

export const unheardClips = (s = getState()) =>
  s.clips.filter((c) => c.kind === 'video' && c.status === 'ready' && c.pin !== 'skip' && !s.heard[c.id])

/** Write down what's said in every clip that hasn't been listened to yet. */
export async function hearClips() {
  if (hearingStatus.current) return
  try {
    for (const clip of unheardClips()) {
      setHearingStatus({ phase: 'loading', fraction: null, clip: clip.name })
      const words = await wordsIn(clip)
      if (getState().clips.some((c) => c.id === clip.id)) setState((s) => ({ heard: { ...s.heard, [clip.id]: words } }))
    }
    if (!Object.values(getState().heard).some((w) => w.length)) toast('Nobody says anything in this footage that could be made out.')
  } catch (err) {
    toast(`Couldn't listen to the footage: ${err instanceof Error ? err.message : err}`, 'error')
  } finally {
    setHearingStatus(null)
  }
}

/** Cut the edit to something said in a clip, or to the music alone again. */
export function leadWith(clipId: string, sentences: Sentence[] | null) {
  setState({ line: sentences?.length ? lineFrom(clipId, sentences) : null })
  recut()
}

let last: { key: string; sound: Promise<AudioBuffer | null> } | null = null

/** The sound of the line an edit is cut to, and when it plays. */
export async function lineSound({ line }: EditPlan): Promise<{ buffer: AudioBuffer; at: number } | undefined> {
  const clip = line && readyClips().find((c) => c.id === line.clipId)
  if (!line || !clip) return undefined
  const from = (clip.offset ?? 0) + line.start
  const key = `${clip.id}:${from}-${line.end}`
  if (last?.key !== key) last = { key, sound: clipSound(clip.file, from, from + line.end - line.start).catch(() => null) }
  const buffer = await last.sound
  return buffer ? { buffer, at: line.at } : undefined
}

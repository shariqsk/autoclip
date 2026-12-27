// A line from a scene, spoken over the edit: the words come first and the shots are laid under them.
// Whoever is talking is on screen, in sync, for every other shot; the ones between are cutaways, the way
// a scene is cut around someone's speech. It finishes as the drop lands.

import type { CaptionWord, SceneLine } from '../types'
import type { AssignableClip, Assignment } from './assign'
import { cutWithin } from './scenes'
import type { Slot } from './slots'

/** A sentence heard in a clip, in the clip's own time. */
export interface Sentence {
  start: number
  end: number
  text: string
  words: CaptionWord[]
}

/** A silence this long ends a sentence, and one runs no longer than this, in seconds. */
const PAUSE = 0.9
const LONGEST = 14

export function sentencesOf(words: CaptionWord[]): Sentence[] {
  const out: Sentence[] = []
  let cur: CaptionWord[] = []
  const flush = () => {
    if (cur.length) out.push({ start: cur[0].start, end: cur[cur.length - 1].end, text: cur.map((w) => w.text).join(' '), words: cur })
    cur = []
  }
  for (const w of words) {
    const last = cur[cur.length - 1]
    if (last && (w.start - last.end > PAUSE || /[.!?…]["”’]?$/.test(last.text) || w.end - cur[0].start > LONGEST)) flush()
    cur.push(w)
  }
  flush()
  return out
}

/** The breath before the first word and after the last that belongs to them, in seconds. */
const BREATH = { before: 0.12, after: 0.2 }

/** Everything said from one sentence to another. */
export function lineFrom(clipId: string, sentences: Sentence[]): SceneLine {
  const words = sentences.flatMap((s) => s.words)
  return {
    clipId,
    start: Math.max(0, words[0].start - BREATH.before),
    end: words[words.length - 1].end + BREATH.after,
    words,
  }
}

/** How soon an edit may start talking, and the beat of quiet between the last word and the drop. */
const OPENING = 0.3
const HUSH = 0.15

/** Seconds into the edit the drop has to land for a line to finish on it. */
export const leadFor = (line: SceneLine) => Math.max(3, line.end - line.start + OPENING + HUSH)

/** Where a line starts so that it ends right as the drop lands, or at the top when there isn't the time. */
export function lineStart(line: SceneLine, slots: Slot[]): number {
  const drop = slots.find((s) => s.role === 'hero')?.start ?? 0
  return Math.max(OPENING, drop - HUSH - (line.end - line.start))
}

/**
 * Lay the shots under a line: the speaker's are decided here, in sync with the words, and the others
 * are marked as cutaways for the footage matching to fill.
 */
export function cutToLine(slots: Slot[], line: SceneLine, clips: AssignableClip[]): { slots: Slot[]; speaking: Map<number, Assignment> } {
  const speaking = new Map<number, Assignment>()
  const clip = clips.find((c) => c.id === line.clipId)
  const at = lineStart(line, slots)
  const until = at + line.end - line.start
  let speakerNext = true
  const out = slots.map((slot, i) => {
    const under = Math.min(slot.end, until) - Math.max(slot.start, at)
    if (under < Math.min(0.3, (slot.end - slot.start) / 2) || slot.loop || slot.take) return slot
    const srcStart = line.start + slot.start - at
    const srcEnd = srcStart + slot.end - slot.start
    const shows =
      !!clip && srcStart >= 0 && srcEnd <= clip.analysis.duration - 0.04 && cutWithin(clip.analysis.cuts, srcStart, srcEnd) === undefined
    // The drop is the edit's own moment, whoever is still talking.
    if (slot.role === 'hero') return { ...slot, cutaway: true }
    if (speakerNext && shows) {
      speaking.set(i, { clipId: line.clipId, srcStart, speed: { kind: 'constant', speed: 1 } })
      speakerNext = false
      return { ...slot, reason: 'Saying the line' }
    }
    speakerNext = true
    return { ...slot, cutaway: true, reason: 'A cutaway while the line carries on' }
  })
  return { slots: out, speaking }
}

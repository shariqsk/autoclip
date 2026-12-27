// What kind of footage an edit is made from. In a match or a fight the best moments are where the most
// happens; in a film or a show they're on people's faces, and the busiest second is usually someone
// walking past the camera. This tells the two apart and says what a strong moment is in each.

import type { ClipKind, ClipAnalysis, ContentKind } from '../types'
import { rangeSeconds, watchedRanges, withinRanges } from '../video/watched'
import type { FaceMoods } from './mood'

export interface NatureClip {
  kind: ClipKind
  analysis: ClipAnalysis
  pin?: 'hero' | 'skip'
  faces?: FaceMoods
  content?: Record<ContentKind, number[]>
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/** A face at least this big (see FaceMoods.anyone) is who the shot is about, not someone in the crowd. */
const SUBJECT = 0.3
/** This much movement is something happening. */
const BUSY = 0.6

/**
 * 0–1: how much the footage is about people rather than what they're doing. Needs the faces to have
 * been found; until then it's taken for action.
 */
export function dramaOf(clips: NatureClip[]): number {
  const seen = clips.filter((c) => c.kind === 'video' && c.pin !== 'skip')
  let total = 0
  let onFaces = 0
  let moving = 0
  let playing = 0
  for (const { analysis: a, faces, content } of seen) {
    const inside = withinRanges(a.times, watchedRanges(a))
    const samples = inside.filter(Boolean).length
    if (!samples) continue
    const each = rangeSeconds(watchedRanges(a)) / samples
    inside.forEach((here, i) => {
      if (!here) return
      total += each
      if (a.motion[i] > BUSY) moving += each
      if (faces && faces.anyone[i] >= SUBJECT) onFaces += each
      if (content) playing += each * (content.action[i] + content.finish[i])
    })
  }
  if (!total) return 0
  return (
    smoothstep(0.25, 0.5, onFaces / total) * (1 - smoothstep(0.2, 0.45, moving / total)) * (1 - smoothstep(0.35, 0.65, playing / total))
  )
}

/** 0–1 per analysis sample: how much a moment says through someone's face. A close-up with a feeling in it says the most. */
function telling({ analysis: a, faces }: NatureClip): number[] {
  return a.times.map((_, i) => {
    if (!faces) return 0.3 * a.interest[i]
    const feeling = Math.max(faces.sad[i], faces.happy[i], 0.5 * faces.steely[i])
    const lit = a.brightness[i] < 0.08 ? 0.5 : 1
    return clamp01(lit * (0.4 * faces.size[i] + 0.45 * feeling * Math.sqrt(faces.size[i]) + 0.15 * a.interest[i]))
  })
}

/** 0–1 per analysis sample: how strong each moment of a clip is, given what the footage is about. */
export function momentStrength(clip: NatureClip, drama: number): number[] {
  const { interest } = clip.analysis
  if (drama <= 0) return interest
  const told = telling(clip)
  return interest.map((v, i) => (1 - drama) * v + drama * told[i])
}

/** Seconds of the longest stretch without a cut in it. */
export function longestTake(clips: NatureClip[]): number {
  let longest = 0
  for (const { kind, analysis: a, pin } of clips) {
    if (kind !== 'video' || pin === 'skip') continue
    for (const [from, to] of watchedRanges(a)) {
      const bounds = [from, ...a.cuts.filter((c) => c > from && c < to), to]
      for (let i = 1; i < bounds.length; i++) longest = Math.max(longest, bounds[i] - bounds[i - 1])
    }
  }
  return longest
}

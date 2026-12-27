// What each moment of the footage feels like, read from what's already known about it: how much is
// moving, the light, the crowd, the faces (when they've been found) and the shot types (when they've
// been read). Stories ask for moods; footage matching finds the moments that have them.

import type { ClipAnalysis, ContentKind, Mood } from '../types'
import { percentileNormalize } from '../video/metrics'

export const MOODS: Mood[] = ['low', 'calm', 'aura', 'fight', 'triumph']

/** Faces along a clip, one value per analysis sample (see lib/people/expression). */
export interface FaceMoods {
  /** 0–1: how much of the frame the biggest face fills, whoever's it is. */
  anyone: number[]
  /** The same for the main people's faces, when it's known who they are. What follows is about those too. */
  size: number[]
  sad: number[]
  happy: number[]
  /** Set, staring, unbothered: the look of someone posing or locked in. */
  steely: number[]
}

export interface MoodInput {
  analysis: ClipAnalysis
  faces?: FaceMoods
  content?: Record<ContentKind, number[]>
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/** `drama` (see nature.ts): where people talking is the footage, a shot of it isn't an interview to skip. */
export function moodSeries({ analysis: a, faces, content }: MoodInput, drama = 0): Record<Mood, number[]> {
  const loud = percentileNormalize(a.loudness)
  const out = Object.fromEntries(MOODS.map((m) => [m, [] as number[]])) as Record<Mood, number[]>
  a.times.forEach((_, i) => {
    const motion = a.motion[i]
    const still = 1 - Math.min(1, motion / 0.5)
    const dark = clamp01((0.45 - a.brightness[i]) / 0.35)
    const { size, sad, happy, steely } = faces
      ? { size: faces.size[i], sad: faces.sad[i], happy: faces.happy[i], steely: faces.steely[i] }
      : { size: 0, sad: 0, happy: 0, steely: 0 }
    const is = (kind: ContentKind) => content?.[kind][i] ?? 0
    const words = is('text') + 0.6 * (1 - drama) * is('talk')
    out.low.push(clamp01(0.35 * still + 0.2 * dark + 0.1 * (1 - loud[i]) + 0.8 * sad - 0.8 * happy - 0.6 * is('celebrate') - words))
    out.calm.push(clamp01(0.5 * still + 0.2 * a.sharpness[i] + 0.4 * is('broll') - 0.3 * sad - words))
    // A pose: crisp, near still, somebody filling the frame and giving nothing away.
    out.aura.push(
      clamp01(0.35 * still + 0.2 * a.sharpness[i] + 0.35 * size + 0.35 * steely * size + 0.15 * is('broll') - 0.4 * sad - words),
    )
    out.fight.push(clamp01(0.55 * a.interest[i] + 0.35 * motion + 0.3 * is('action') + 0.4 * is('finish') - words))
    out.triumph.push(clamp01(0.25 * loud[i] + 0.2 * motion + 0.7 * happy + 0.9 * is('celebrate') - 0.7 * sad - words))
  })
  return out
}

// Which kinds of edit the footage is right for, best first, read from what it's made of: photos,
// people, one play, or plenty of action.

import type { AssignableClip } from './assign'
import { dramaOf, longestTake } from './nature'
import type { BuiltInStyleId } from './presets'

/** With at least this much of the bin photos, it's a slideshow. */
const PHOTOS = 0.5
/** One play: a clip or two of it, with a take at least this long, in seconds. */
const PLAY = { clips: 3, take: 5, total: 90 }
/** Average movement above which footage counts as action. */
const LIVELY = 0.4

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)

export function suits(all: AssignableClip[]): BuiltInStyleId[] {
  const clips = all.filter((c) => c.pin !== 'skip')
  if (!clips.length) return []
  const videos = clips.filter((c) => c.kind === 'video')
  if (clips.length > 2 && 1 - videos.length / clips.length >= PHOTOS) return ['repeat', 'smooth']
  if (dramaOf(videos) > 0.5) return ['quiet', 'monologue', 'spotlight']
  const lively = mean(videos.map((c) => mean(c.analysis.motion))) > LIVELY
  if (!lively) return ['cinematic', 'smooth']
  const total = videos.reduce((sum, c) => sum + c.analysis.duration, 0)
  if (videos.length <= PLAY.clips && total <= PLAY.total && longestTake(videos) >= PLAY.take) return ['matchday', 'hype']
  return ['hype', 'rush']
}

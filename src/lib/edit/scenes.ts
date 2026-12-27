// Footage that is already an edit has cuts of its own. A shot lives inside one of its scenes: a few frames
// of the next one at either end read as a glitch.

import type { ClipAnalysis, Shot, SpeedRamp } from '../types'
import { watchedRanges, type Range } from '../video/watched'
import type { AssignableClip } from './assign'
import type { Slot } from './slots'
import { sourceDuration, speedAt } from './speed'

/** Room to leave after a cut and before the next, in seconds: a player can be a frame off, and so can a frame's time. */
export const AFTER_CUT = 0.02
export const BEFORE_CUT = 0.05

/** The first cut that would show in footage from `from` to `to`, if any. */
export const cutWithin = (cuts: number[], from: number, to: number): number | undefined =>
  cuts.find((c) => c > from - AFTER_CUT + 1e-6 && c < to + BEFORE_CUT - 1e-6)

/** The parts of a clip that can be shown without crossing one of its cuts. */
export function scenesOf(a: Pick<ClipAnalysis, 'duration' | 'watched' | 'cuts'>): Range[] {
  return watchedRanges(a).flatMap(([start, end]) => {
    const inside = a.cuts.filter((c) => c > start && c < end)
    const starts = [start, ...inside.map((c) => c + AFTER_CUT)]
    const ends = [...inside.map((c) => c - BEFORE_CUT), end - 0.04]
    return starts.map((s, i): Range => [s, ends[i]]).filter(([s, e]) => e > s)
  })
}

/** The scene a time falls in, from cut to cut. */
export function sceneAround(cuts: number[], t: number, duration: number): Range {
  const before = cuts.filter((c) => c <= t + AFTER_CUT).at(-1)
  const after = cuts.find((c) => c > t + AFTER_CUT)
  return [before === undefined ? 0 : before + AFTER_CUT / 2, after === undefined ? duration - 0.04 : after - BEFORE_CUT / 2]
}

/**
 * A shot with the scene it lives in. One that would run over a cut slides to whichever side it's mostly on,
 * and slows down if that scene is shorter than it is: a cut can turn up after a shot was placed.
 */
export function insideScene(shot: Shot, { cuts, duration }: Pick<ClipAnalysis, 'cuts' | 'duration'>): Shot {
  const length = shot.end - shot.start
  const plays = sourceDuration(shot.speed, length)
  const from = shot.srcStart
  const to = from + plays
  const edges = [from, ...cuts.filter((c) => c > from && c < to), to]
  if (edges.length === 2) return { ...shot, scene: sceneAround(cuts, from, duration) }
  const seen = edges.slice(1).map((end, i) => end - edges[i])
  const most = seen.indexOf(Math.max(...seen))
  const scene = sceneAround(cuts, (edges[most] + edges[most + 1]) / 2, duration)
  const room = scene[1] - scene[0]
  if (plays > room) return { ...shot, scene, srcStart: scene[0], speed: { kind: 'constant', speed: room / length } }
  return { ...shot, scene, srcStart: Math.min(scene[1] - plays, Math.max(scene[0], from)) }
}

/** A transition cut down to less than this share of its length, or these seconds, is better as a hard cut. */
const ENOUGH = 0.5
const SHORTEST = 0.12

/**
 * Give both sides of every transition footage to play. A shot runs on past its cut while one lasts, and would
 * stand still where its scene ends: so it slides within the scene to make room, and where there isn't enough the
 * transition gets shorter, or a hard cut. Shots `stays` holds true for don't slide.
 */
export function roomForTransitions(shots: Shot[], stays: (s: Shot) => boolean): Shot[] {
  const half = (s?: Shot) => (s ? s.transition.duration / 2 : 0)
  const sides = shots.map((s, i) => ({ lead: i ? half(s) * speedAt(s.speed, 0) : 0, tail: half(shots[i + 1]) * speedAt(s.speed, 1) }))
  const placed = shots.map((s, i) => {
    const { lead, tail } = sides[i]
    if (!s.scene || stays(s) || !(lead + tail)) return s
    const [from, to] = [s.scene[0] + lead, s.scene[1] - tail - sourceDuration(s.speed, s.end - s.start)]
    // Not room for both: share out what there is.
    if (from > to) return { ...s, srcStart: Math.max(s.scene[0], from - ((from - to) * lead) / (lead + tail)) }
    return { ...s, srcStart: Math.min(to, Math.max(from, s.srcStart)) }
  })
  const share = (room: number, need: number) => (need > 0 ? Math.max(0, room) / need : 1)
  return placed.map((s, i) => {
    if (!i || !s.transition.duration) return s
    const before = placed[i - 1]
    const ended = before.srcStart + sourceDuration(before.speed, before.end - before.start)
    const fits = Math.min(
      1,
      s.scene ? share(s.srcStart - s.scene[0], sides[i].lead) : 1,
      before.scene ? share(before.scene[1] - ended, sides[i - 1].tail) : 1,
    )
    const duration = s.transition.duration * fits
    if (fits > 0.999) return s
    if (fits >= ENOUGH && duration >= SHORTEST) return { ...s, transition: { ...s.transition, duration } }
    return s.transition.byHand || s.locked ? s : { ...s, transition: { type: 'cut', duration: 0 } }
  })
}

/** The shortest piece worth splitting a shot into, in seconds: any less and the edit stutters. */
const PIECE = 0.7
/** How much longer than its scene a shot can be: slowed down that little, it still looks natural. */
export const STRETCH = 1.25

/**
 * Split the shots no scene is long enough for, on the hit nearest their middle. Counting from the longest,
 * every shot has to have a scene of its own that can hold it.
 */
export function splitToFit(slots: Slot[], clips: AssignableClip[], speedOf: (s: Slot) => SpeedRamp, hits: number[]): Slot[] {
  const videos = clips.filter((c) => c.kind === 'video' && c.pin !== 'skip')
  if (videos.length < clips.length || !videos.some((c) => c.analysis.cuts.length)) return slots
  const scenes = videos.flatMap((c) => scenesOf(c.analysis).map(([s, e]) => e - s)).sort((a, b) => b - a)
  const needs = (s: Slot) => sourceDuration(speedOf(s), s.end - s.start)
  const free = (s: Slot) => !s.take && !s.replay && !s.loop && !s.show
  let out = slots
  for (let round = 0; round < 3; round++) {
    const ranked = out.filter(free).sort((a, b) => needs(b) - needs(a))
    const over = new Set(ranked.filter((s, i) => needs(s) > (scenes[i] ?? 0) * STRETCH && s.end - s.start >= 2 * PIECE))
    if (!over.size) break
    out = out.flatMap((s) => (over.has(s) ? halves(s, hits) : [s]))
  }
  return out
}

function halves(s: Slot, hits: number[]): Slot[] {
  const middle = (s.start + s.end) / 2
  const inside = hits.filter((t) => t - s.start >= PIECE && s.end - t >= PIECE)
  const at = inside.length ? inside.reduce((a, b) => (Math.abs(b - middle) < Math.abs(a - middle) ? b : a)) : middle
  const accent = s.start + s.accent
  return [
    { ...s, end: at, accent: accent < at ? s.accent : 0 },
    {
      ...s,
      start: at,
      accent: accent >= at ? accent - at : 0,
      // There's one drop, and one first shot of a part.
      role: s.role === 'hero' ? 'flurry' : s.role,
      sectionStart: false,
      dropStart: false,
      hit: false,
    },
  ]
}

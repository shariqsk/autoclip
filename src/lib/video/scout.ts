// Scouting a long clip (a full card, a whole game, an hour of footage): where is it worth watching?
//
// Decoding an hour of video takes minutes and most of it never makes an edit. Two things can be read
// for next to nothing: how many bytes the file spends on each second of picture (compression only
// spends bytes on what changes, so action costs more than a talking head, and a title card costs
// almost nothing), and how loud it is (a crowd jumps to its feet right after the big moment). Together
// they rank every second, and only the best stretches, plus some quiet ones, are decoded.
//
// Pure functions over one value per second, shared by the clip worker and the tests.

import { percentileNormalize, smoothSeries } from './metrics'
import { rangeSeconds, type Range } from './watched'

/** Clips longer than this, in seconds, are scouted first; shorter ones are watched whole. */
export const SCOUT_FROM = 6 * 60

/** A stored frame, as listed in the file's index. */
export interface FrameSize {
  /** Seconds into the clip. */
  time: number
  bytes: number
  /** Whether it can be decoded on its own. */
  key: boolean
}

/** Bytes the moving picture takes in each second. Keyframes hold the whole picture, however little is going on. */
export function bytesPerSecond(frames: FrameSize[], duration: number): number[] {
  const bytes = new Array<number>(Math.max(1, Math.ceil(duration))).fill(0)
  for (const f of frames) if (!f.key) bytes[Math.min(bytes.length - 1, Math.floor(f.time))] += f.bytes
  return bytes
}

/** A frame that builds on the one before is this many times the biggest of its neighbours when it has to start over. */
const CUT_JUMP = 2.4
/** …and at least this share of a whole picture. */
const CUT_SHARE = 0.4
/** Keyframes come at a steady beat; one this much early was put there for a new scene. */
const EARLY_KEY = 0.9

/** Where the scene probably changes, in seconds, going by frame sizes alone. Misses some; watching the clip finds the rest. */
export function likelyCuts(frames: FrameSize[]): number[] {
  const keys = frames.filter((f) => f.key)
  if (!keys.length) return []
  const whole = median(keys.map((f) => f.bytes))
  const beat = Math.max(0, ...keys.slice(1).map((f, i) => f.time - keys[i].time))
  let lastKey = keys[0].time
  return frames.flatMap((f, i) => {
    if (!i) return []
    if (f.key) {
      const early = f.time - lastKey < beat * EARLY_KEY
      lastKey = f.time
      return early ? [f.time] : []
    }
    if (f.bytes < whole * CUT_SHARE) return []
    const around = frames.slice(Math.max(0, i - 8), i + 9).filter((n) => n !== f && !n.key)
    return f.bytes > CUT_JUMP * Math.max(1, ...around.map((n) => n.bytes)) ? [f.time] : []
  })
}

function median(xs: number[]): number {
  return [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0
}

export interface Survey {
  /** Bytes the picture took in each second, without the keyframes. */
  bytes: number[]
  /** Loudness of each second, 0–1. Zero, or missing, where there's no sound. */
  loudness: number[]
}

export interface Scouted {
  /** How much the picture changes, 0–1 across the clip. */
  activity: number[]
  /** How far the crowd is above its usual level right after this second, 0–1. */
  roar: number[]
  /** Both together: how much this second is worth watching. */
  score: number[]
}

/** Seconds either side that count as "the usual level" of the sound. */
const USUAL = 45
/** The crowd reacts within this many seconds. */
const REACTION = 3
/** This much louder than usual is a full roar. */
const FULL_ROAR = 0.25

/** Watch from this long before a peak to this long after it. */
const LEAD_IN = 6
const FOLLOW = 5
const QUIET_LENGTH = 8
/** The share of the watching that goes to quiet stretches: walkouts, faces, the arena. */
const QUIET_SHARE = 0.25
/** How quiet they should be: moving a little, unlike a title card. */
const QUIET_ACTIVITY = 0.3
const STILL_ACTIVITY = 0.06
/** After a peak is picked, its surroundings count for less, so one fight can't take everything. */
const NEIGHBOURHOOD = 60
const NEIGHBOUR_WORTH = 0.8
/** Ranges closer than this are watched as one. */
const JOIN = 2

/** How many seconds of a clip to watch closely: five minutes or so, a little more for longer clips. */
export const watchBudget = (duration: number) => Math.min(duration, 240 + duration * 0.05)

/** The middle value around each second, looked up every few seconds: it moves slowly. */
function usualLevel(xs: number[]): number[] {
  const every = 5
  let level = 0
  return xs.map((_, i) => {
    if (i % every === 0) {
      const around = xs.slice(Math.max(0, i - USUAL), i + USUAL + 1).sort((a, b) => a - b)
      level = around[Math.floor(around.length / 2)]
    }
    return level
  })
}

export function scout({ bytes, loudness: heardAt }: Survey): Scouted {
  const loudness = bytes.map((_, i) => heardAt[i] ?? 0)
  // Bytes grow with how much changes on a curve, and one busy second shouldn't flatten the rest.
  const activity = percentileNormalize(smoothSeries(bytes.map(Math.sqrt), 1))
  const usual = usualLevel(loudness)
  const above = smoothSeries(loudness, 1).map((l, i) => Math.min(1, Math.max(0, (l - usual[i]) / FULL_ROAR)))
  const roar = above.map((_, i) => Math.max(...above.slice(i, i + REACTION + 1)))
  const heard = loudness.some((l) => l > 0.02)
  return { activity, roar, score: activity.map((v, i) => (heard ? 0.55 * v + 0.45 * roar[i] : v)) }
}

function join(ranges: Range[]): Range[] {
  const out: Range[] = []
  for (const [start, end] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1]
    if (last && start - last[1] < JOIN) last[1] = Math.max(last[1], end)
    else out.push([start, end])
  }
  return out
}

/** The stretches of a clip worth watching closely, in order, about `budget` seconds of them. */
export function chooseRanges({ activity, score }: Scouted, duration: number, budget = watchBudget(duration)): Range[] {
  if (budget >= duration) return [[0, duration]]
  const clip = (start: number, end: number): Range => [Math.max(0, start), Math.min(duration, end)]
  const worth = [...score]
  let picked: Range[] = []

  const loud = budget * (1 - QUIET_SHARE)
  while (rangeSeconds(picked) < loud) {
    const peak = worth.indexOf(Math.max(...worth))
    if (worth[peak] <= 0) break
    picked = join([...picked, clip(peak - LEAD_IN, peak + FOLLOW)])
    for (let i = Math.max(0, peak - NEIGHBOURHOOD); i < Math.min(worth.length, peak + NEIGHBOURHOOD); i++) worth[i] *= NEIGHBOUR_WORTH
    for (const [start, end] of picked) worth.fill(0, Math.floor(start), Math.ceil(end))
  }

  // One quiet stretch from each part of the clip, so a story has somewhere to breathe.
  const parts = Math.max(1, Math.round((budget * QUIET_SHARE) / QUIET_LENGTH))
  const steady = smoothSeries(activity, QUIET_LENGTH / 2)
  const quiet: Range[] = []
  for (let p = 0; p < parts; p++) {
    let best = { off: Infinity, at: 0 }
    const last = Math.min(duration - QUIET_LENGTH, ((p + 1) * duration) / parts - QUIET_LENGTH)
    for (let at = Math.ceil((p * duration) / parts); at <= last; at++) {
      if (picked.some(([start, end]) => at < end && at + QUIET_LENGTH > start)) continue
      const level = steady[at + QUIET_LENGTH / 2]
      const off = Math.abs(level - QUIET_ACTIVITY) + (level < STILL_ACTIVITY ? 1 : 0)
      if (off < best.off) best = { off, at }
    }
    if (best.off < 1) quiet.push([best.at, best.at + QUIET_LENGTH])
  }
  return join([...picked, ...quiet])
}

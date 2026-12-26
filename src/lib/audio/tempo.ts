// Tempo and beats, for music that is played to a click and music that isn't.
//
// Tempo: autocorrelation of the onset envelope in overlapping windows, summed with its harmonics and
// weighted by a prior that prefers the tempos people tap. The windows also give a tempo curve, so a
// band that speeds up into the chorus is followed instead of averaged.
// Beats: dynamic programming in the style of Ellis (2007) along that curve, then, when one constant
// grid explains the song just as well, that grid, which is exact where the tracker is only close.

import { localPeaks } from './features'

export interface TempoEstimate {
  bpm: number
  /** Beat period in feature frames (fractional). */
  period: number
  confidence: number
  /** The beat period around each frame, for music that drifts. */
  periodAt: (frame: number) => number
}

const MIN_BPM = 58
const MAX_BPM = 200
/** The tempo people tap to when a song could be counted slower or faster, and how firmly. */
const TAPPED_BPM = 112
const TAPPED_SPREAD = 0.75
/** Tempo resolution: steps per octave. */
const STEPS = 96
const WINDOW_SECONDS = 12
const HOP_SECONDS = 3
/** How far a drifting tempo may wander from the song's own. */
const MAX_DRIFT = 0.12

/** Autocorrelation of one stretch of the envelope, relative to its energy so quiet parts count too. */
function autocorrelate(x: Float32Array, from: number, to: number, maxLag: number): Float32Array {
  const ac = new Float32Array(maxLag + 2)
  let energy = 0
  for (let i = from; i < to; i++) energy += x[i] * x[i]
  if (energy < 1e-9) return ac
  const n = to - from
  for (let lag = 1; lag <= Math.min(maxLag, n - 1); lag++) {
    let s = 0
    for (let i = from; i + lag < to; i++) s += x[i] * x[i + lag]
    ac[lag] = (s / energy) * (n / (n - lag))
  }
  return ac
}

function sampleAt(x: Float32Array, f: number): number {
  const i = Math.floor(f)
  const t = f - i
  return (x[i] ?? 0) * (1 - t) + (x[i + 1] ?? 0) * t
}

/** The best path through a grid of scores, moving at most a step or two between columns. */
function smoothPath(scores: Float32Array[], reach: number, cost: number): number[] {
  const states = scores[0].length
  const back: Int16Array[] = []
  let total = Float32Array.from(scores[0])
  for (let c = 1; c < scores.length; c++) {
    const next = new Float32Array(states)
    const from = new Int16Array(states)
    for (let s = 0; s < states; s++) {
      let best = -Infinity
      for (let p = Math.max(0, s - reach); p <= Math.min(states - 1, s + reach); p++) {
        const v = total[p] - cost * Math.abs(p - s)
        if (v > best) {
          best = v
          from[s] = p
        }
      }
      next[s] = best + scores[c][s]
    }
    total = next
    back.push(from)
  }
  let at = total.indexOf(Math.max(...total))
  const path = [at]
  for (let c = back.length - 1; c >= 0; c--) path.unshift((at = back[c][at]))
  return path
}

export function estimateTempo(onset: Float32Array, frameRate: number): TempoEstimate {
  const env = localPeaks(onset, Math.round(frameRate * 0.4))
  const n = env.length
  const length = Math.min(n, Math.round(WINDOW_SECONDS * frameRate))
  const hop = Math.round(HOP_SECONDS * frameRate)
  const maxLag = Math.ceil((60 * frameRate * 4) / MIN_BPM)
  const bpms = Array.from({ length: Math.floor(Math.log2(MAX_BPM / MIN_BPM) * STEPS) + 1 }, (_, i) => MIN_BPM * 2 ** (i / STEPS))

  const windows: Float32Array[] = []
  for (let from = 0; windows.length === 0 || from + length <= n; from += hop) {
    const ac = autocorrelate(env, from, Math.min(n, from + length), maxLag)
    windows.push(
      Float32Array.from(bpms, (bpm) => {
        const lag = (60 * frameRate) / bpm
        // A true beat also lines up at two and four times its period (bars), and often at half (eighths).
        return sampleAt(ac, lag) + 0.5 * sampleAt(ac, lag * 2) + 0.35 * sampleAt(ac, lag * 4) + 0.2 * sampleAt(ac, lag / 2)
      }),
    )
  }

  const scores = bpms.map((bpm, i) => {
    const mean = windows.reduce((a, w) => a + w[i], 0) / windows.length
    return Math.max(0, mean) * Math.exp(-0.5 * (Math.log2(bpm / TAPPED_BPM) / TAPPED_SPREAD) ** 2)
  })
  const max = Math.max(...scores)
  const best = max > 0 ? scores.indexOf(max) : bpms.findIndex((b) => b >= 120)
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length

  // Follow the tempo from window to window, near the song's own.
  const reach = Math.round(Math.log2(1 + MAX_DRIFT) * STEPS)
  const lo = Math.max(0, best - reach)
  const near = windows.map((w) => w.slice(lo, Math.min(bpms.length, best + reach + 1)))
  const curve = smoothPath(near, 3, 0.02).map((i) => (60 * frameRate) / bpms[lo + i])
  const periodAt = (frame: number) => {
    const x = Math.max(0, Math.min(curve.length - 1, (frame - length / 2) / hop))
    const i = Math.min(curve.length - 1, Math.floor(x))
    return curve[i] + ((curve[i + 1] ?? curve[i]) - curve[i]) * (x - i)
  }
  return {
    bpm: bpms[best],
    period: (60 * frameRate) / bpms[best],
    confidence: max > 0 ? Math.min(1, Math.max(0, (max - mean) / max)) : 0,
    periodAt,
  }
}

/**
 * Follow the beats through the evidence: the sequence that best balances landing on attacks against
 * keeping the local tempo. Returns beat positions in feature frames.
 */
export function trackBeats(evidence: Float32Array, periodAt: (frame: number) => number, tightness = 100): number[] {
  const n = evidence.length
  const typical = periodAt(n / 2)
  if (n < typical * 2) return []

  let mean = 0
  for (const v of evidence) mean += v / n
  let variance = 0
  for (const v of evidence) variance += (v - mean) ** 2 / n
  const sd = Math.sqrt(variance) || 1
  // Blur by a fraction of a beat, so near-misses still count.
  const radius = Math.max(1, Math.round(typical / 16))
  const kernel = Array.from({ length: radius * 4 + 1 }, (_, i) => Math.exp(-0.5 * ((i - radius * 2) / radius) ** 2))
  const local = new Float32Array(n)
  for (let i = 0; i < n; i++) for (let k = 0; k < kernel.length; k++) local[i] += ((evidence[i + k - radius * 2] ?? 0) / sd) * kernel[k]

  const score = new Float32Array(n)
  const back = new Int32Array(n).fill(-1)
  // The cost of each gap depends only on its length relative to the period: look it up.
  const costs = new Map<number, Float32Array>()
  const costsFor = (period: number) => {
    const key = Math.round(period * 4)
    let table = costs.get(key)
    if (!table) {
      const p = key / 4
      table = Float32Array.from({ length: Math.ceil(p * 1.5) + 1 }, (_, gap) => tightness * Math.log(Math.max(1, gap) / p) ** 2)
      costs.set(key, table)
    }
    return table
  }
  for (let t = 0; t < n; t++) {
    const period = periodAt(t)
    const cost = costsFor(period)
    let best = 0
    for (let gap = Math.round(period * 0.65); gap < cost.length && gap <= t; gap++) {
      const s = score[t - gap] - cost[gap]
      if (s > best) {
        best = s
        back[t] = t - gap
      }
    }
    score[t] = local[t] + best
  }

  let end = n - 1
  for (let t = Math.max(0, n - Math.round(periodAt(n))); t < n; t++) if (score[t] > score[end]) end = t
  const beats: number[] = []
  for (let t = end; t >= 0; t = back[t]) beats.push(t)
  beats.reverse()
  // A soft intro can leave the first beats unclaimed: count back to the start.
  while (beats.length && beats[0] - periodAt(beats[0]) >= 0) beats.unshift(beats[0] - periodAt(beats[0]))
  return beats
}

/** How much evidence sits on each beat of a set, allowing a frame either way. */
const evidenceOn = (evidence: Float32Array, beats: number[]) =>
  beats.map((f) => Math.max(sampleAt(evidence, f - 1), sampleAt(evidence, f), sampleAt(evidence, f + 1)))

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

/**
 * How much evidence a constant grid explains, a couple of bars at a time. A stretch that only plays
 * between the beats (an intro of off-beat hi-hats) fits the grid too, half a beat over.
 */
function gridEvidence(evidence: Float32Array, grid: number[], period: number): number {
  const on = evidenceOn(evidence, grid)
  const between = evidenceOn(
    evidence,
    grid.map((f) => f + period / 2),
  )
  let s = 0
  for (let i = 0; i < grid.length; i += 8) s += Math.max(sum(on.slice(i, i + 8)), sum(between.slice(i, i + 8)))
  return s / Math.max(1, grid.length)
}

/**
 * The exact beat period of music played to a click, from how well the song lines up with itself many
 * beats later. That doesn't depend on where in the beat the attacks fall, so an intro of off-beat
 * hi-hats can't tilt it, and an error of half a frame over 64 beats is nothing per beat.
 */
function refinePeriod(evidence: Float32Array, period: number): number {
  const n = evidence.length
  let best = period
  let spread = 0.012
  for (const beats of [8, 16, 32, 64]) {
    if (beats * best > n / 2) break
    const from = Math.floor(beats * best * (1 - spread))
    const to = Math.ceil(beats * best * (1 + spread))
    let top = -Infinity
    let at = best
    const ac: number[] = []
    for (let lag = from - 1; lag <= to + 1; lag++) {
      let s = 0
      for (let i = 0; i + lag < n; i++) s += evidence[i] * evidence[i + lag]
      ac.push(s / (n - lag))
    }
    for (let i = 1; i < ac.length - 1; i++) {
      if (ac[i] <= top) continue
      top = ac[i]
      // The peak lies between frames: a parabola through its neighbours finds it.
      const bend = ac[i - 1] - 2 * ac[i] + ac[i + 1]
      const shift = bend < 0 ? (0.5 * (ac[i - 1] - ac[i + 1])) / bend : 0
      at = (from - 1 + i + Math.max(-0.5, Math.min(0.5, shift))) / beats
    }
    best = at
    spread = 1 / (beats * best)
  }
  return best
}

/**
 * The constant-tempo grid that best fits the evidence. Nearly all music people cut edits to (EDM,
 * hip-hop, phonk, pop) is played to a click, so one tempo and one phase describe every beat.
 */
export function fitBeatGrid(evidence: Float32Array, period: number): number[] {
  const n = evidence.length
  const p = refinePeriod(evidence, period)
  const count = Math.floor(n / p)
  let best = { phase: 0, score: -Infinity }
  for (let phase = 0; phase < p; phase += 0.25) {
    let s = 0
    for (let k = 0; k < count; k++) s += sampleAt(evidence, phase + k * p)
    if (s > best.score) best = { phase, score: s }
  }
  const frames: number[] = []
  for (let f = best.phase; f < n; f += p) frames.push(f)
  return frames
}

/** Part of the tracked beats' evidence a constant grid has to reach to be trusted over them. */
const GRID_AS_GOOD = 0.85

/** Every beat in the song, in feature frames: on an exact grid when it was played to a click. */
export function findBeats(evidence: Float32Array, tempo: TempoEstimate): number[] {
  const tracked = trackBeats(evidence, tempo.periodAt)
  const gaps = tracked.slice(1).map((b, i) => b - tracked[i])
  const period = gaps.length ? gaps.sort((a, b) => a - b)[gaps.length >> 1] : tempo.period
  // Tracked beats sit on whole frames, so the tempo curve is the better starting point when they agree.
  const grid = fitBeatGrid(evidence, Math.abs(period / tempo.period - 1) < 0.02 ? tempo.period : period)
  const explained = gridEvidence(evidence, grid, grid[1] - grid[0])
  return explained >= (GRID_AS_GOOD * sum(evidenceOn(evidence, tracked))) / Math.max(1, tracked.length) ? grid : tracked
}

/**
 * Beat trackers often lock onto the off-beat when bass or open hi-hats sit between the beats
 * (common in dance music). Snares and claps almost always land on the beat, and kicks usually do, so
 * compare that "on-beat" evidence at the tracked beats against the points halfway between them and
 * shift by half a beat if the midpoints win.
 */
export function fixOffbeat(beatFrames: number[], lowOnset: Float32Array, midOnset: Float32Array): number[] {
  if (beatFrames.length < 8) return beatFrames
  const at = (arr: Float32Array, f: number) => {
    let m = 0
    for (let i = -1; i <= 1; i++) m = Math.max(m, arr[Math.round(f) + i] ?? 0)
    return m
  }
  let onBeat = 0
  let offBeat = 0
  for (let i = 0; i < beatFrames.length - 1; i++) {
    const mid = (beatFrames[i] + beatFrames[i + 1]) / 2
    onBeat += at(midOnset, beatFrames[i]) + 0.5 * at(lowOnset, beatFrames[i])
    offBeat += at(midOnset, mid) + 0.5 * at(lowOnset, mid)
  }
  if (offBeat <= onBeat * 1.15) return beatFrames
  const shifted: number[] = []
  for (let i = 0; i < beatFrames.length - 1; i++) shifted.push(Math.round((beatFrames[i] + beatFrames[i + 1]) / 2))
  return shifted
}

/** Refine the tempo from the tracked beats themselves: the median spacing is sub-frame accurate. */
export function bpmFromBeats(beatTimes: number[], fallback: number): number {
  if (beatTimes.length < 8) return fallback
  const gaps = beatTimes.slice(1).map((t, i) => t - beatTimes[i])
  gaps.sort((a, b) => a - b)
  const core = gaps.slice(Math.floor(gaps.length * 0.25), Math.ceil(gaps.length * 0.75))
  const mean = core.reduce((a, b) => a + b, 0) / core.length
  return mean > 0 ? 60 / mean : fallback
}

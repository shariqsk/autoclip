// Bars: how many beats are in one, and which beat starts it. Every cut that matters lands on "the one",
// so it is decided by several cues that agree in different kinds of music: harmony changes on it, the
// bass lands on it, new parts of the song begin on it, and the snare answers it.

export interface BeatFeatures {
  /** Averages over each beat: 12 pitch classes, and how loud each band is. */
  chroma: Float32Array[]
  bands: Float32Array[]
  /** Attack at each beat: kicks and bass, and snares and claps. */
  low: number[]
  mid: number[]
}

/** Average frame-level features over each beat. */
export function beatFeatures(
  beats: number[],
  f: { frames: number; chroma: Float32Array; bandEnergy: Float32Array; bands: number; lowOnset: Float32Array; midOnset: Float32Array },
): BeatFeatures {
  const average = (data: Float32Array, width: number) =>
    beats.map((b, i) => {
      const from = Math.min(f.frames - 1, Math.max(0, Math.round(b)))
      const to = Math.min(f.frames, Math.max(from + 1, Math.round(beats[i + 1] ?? f.frames)))
      const out = new Float32Array(width)
      for (let k = from; k < to; k++) for (let d = 0; d < width; d++) out[d] += data[k * width + d] / (to - from)
      return out
    })
  const attack = (x: Float32Array) =>
    beats.map((b) => {
      const i = Math.round(b)
      return Math.max(x[i - 2] ?? 0, x[i - 1] ?? 0, x[i] ?? 0, x[i + 1] ?? 0, x[i + 2] ?? 0)
    })
  return { chroma: average(f.chroma, 12), bands: average(f.bandEnergy, f.bands), low: attack(f.lowOnset), mid: attack(f.midOnset) }
}

const distance = (a: Float32Array, b: Float32Array) => {
  let s = 0
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i])
  return s
}

/** Zero mean, unit spread, with outliers held in so one crash cymbal can't decide the song. */
function standardize(xs: number[], limit = 3): number[] {
  const mean = xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, xs.length))
  return xs.map((x) => (sd > 1e-9 ? Math.max(-limit, Math.min(limit, (x - mean) / sd)) : 0))
}

/** How much the music on either side of a beat differs, a bar at a time: high where a new part starts. */
function partChanges(bands: Float32Array[], span = 4): number[] {
  const mean = (from: number, to: number) => {
    const rows = bands.slice(Math.max(0, from), Math.min(bands.length, to))
    const out = new Float32Array(bands[0]?.length ?? 0)
    for (const r of rows) for (let d = 0; d < out.length; d++) out[d] += r[d] / rows.length
    return out
  }
  const change = bands.map((_, i) => (i < 2 || i > bands.length - 2 ? 0 : distance(mean(i - span, i), mean(i, i + span))))
  // Only the very top of each rise marks a boundary; its shoulders are the same change seen early or late.
  return change.map((v, i) => (v >= Math.max(...change.slice(Math.max(0, i - 2), i + 3)) ? v : 0))
}

/** Restarting the count mid-song (a dropped beat, an extra half bar) has to earn this much. */
const RESTART = 24
/** Nearly everything is in four; another metre has to explain the song clearly better. */
const FOUR = 1.25

/** Count the bars out along the beats: the best run of 0, 1, 2, 3, 0… through each beat's evidence. */
function count(evidence: number[][], meter: number): { positions: number[]; score: number } {
  const n = evidence.length
  let total = Array.from({ length: meter }, (_, p) => evidence[0][p])
  const restarted: boolean[] = []
  const restartFrom: number[] = []
  for (let i = 1; i < n; i++) {
    const last = total.indexOf(Math.max(...total))
    const natural = total[meter - 1]
    const restart = total[last] - RESTART > natural
    restarted.push(restart)
    restartFrom.push(last)
    total = total.map((_, p) => evidence[i][p] + (p === 0 ? (restart ? total[last] - RESTART : natural) : total[p - 1]))
  }
  let at = total.indexOf(Math.max(...total))
  const score = total[at] / n
  const positions = [at]
  for (let i = n - 2; i >= 0; i--) {
    at = at > 0 ? at - 1 : restarted[i] ? restartFrom[i] : meter - 1
    positions.unshift(at)
  }
  return { positions, score }
}

/** Beats in a bar, and each beat's place in its bar (0 is the downbeat). */
export function findBars(f: BeatFeatures): { meter: number; positions: number[] } {
  const n = f.low.length
  if (n < 8) return { meter: 4, positions: f.low.map((_, i) => i % 4) }
  const harmony = standardize(f.chroma.map((c, i) => (i ? distance(c, f.chroma[i - 1]) : 0)))
  const low = standardize(f.low)
  const mid = standardize(f.mid)
  const parts = standardize(partChanges(f.bands), 6)
  const one = harmony.map((h, i) => h + 0.8 * low[i] + 0.9 * parts[i])

  const four = count(
    // The backbeat: a snare on two and four says which pair of beats is one and three.
    one.map((v, i) => [v - 0.5 * mid[i], 0.7 * mid[i], -0.5 * mid[i], 0.7 * mid[i]]),
    4,
  )
  const three = count(
    one.map((v) => [v, 0, 0]),
    3,
  )
  return three.score > Math.max(0, four.score) * FOUR ? { meter: 3, positions: three.positions } : { meter: 4, positions: four.positions }
}

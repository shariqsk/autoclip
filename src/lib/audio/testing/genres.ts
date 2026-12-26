// A synthesized song per genre, each with a known tempo, metre, bar line and peak, so the analysis can be
// held to the same standard on a piano ballad as on a club track. Test-only: nothing in the app imports it.

export interface GenreSong {
  name: string
  samples: Float32Array
  sampleRate: number
  bpm: number
  /** Beats in a bar. */
  meter: number
  /** Where every beat really is, seconds. */
  beats: number[]
  /** Where every bar really starts, seconds. */
  downbeats: number[]
  /** Where the song peaks: the drop, the chorus, the full band coming in. */
  peak: number
}

type Voice = (at: number, gain?: number) => void

interface Kit {
  kick: Voice
  snare: Voice
  hat: Voice
  cowbell: (at: number, hz: number, gain?: number) => void
  tone: (at: number, length: number, hz: number, gain?: number, attack?: number) => void
  chord: (at: number, length: number, root: number, gain?: number, attack?: number) => void
}

const RATE = 22050
const ROOTS = [110, 87.31, 130.81, 98]

function createKit(out: Float32Array): Kit {
  let seed = 11
  const noise = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return (seed / 0xffffffff) * 2 - 1
  }
  const add = (at: number, length: number, fn: (t: number) => number) => {
    const from = Math.round(at * RATE)
    const n = Math.floor(length * RATE)
    for (let i = 0; i < n; i++) if (from + i >= 0 && from + i < out.length) out[from + i] += fn(i / RATE)
  }
  const tone: Kit['tone'] = (at, length, hz, gain = 0.2, attack = 0.005) =>
    add(at, length, (t) => {
      const env = Math.min(1, t / attack) * Math.min(1, (length - t) * 12) * (attack > 0.1 ? 1 : Math.exp(-t * 2.2))
      return gain * env * (Math.sin(2 * Math.PI * hz * t) + 0.4 * Math.sin(4 * Math.PI * hz * t) + 0.15 * Math.sin(6 * Math.PI * hz * t))
    })
  return {
    kick: (at, gain = 1) => add(at, 0.35, (t) => gain * 0.8 * Math.sin(2 * Math.PI * (48 * t - 3 * Math.exp(-t * 35))) * Math.exp(-t * 9)),
    snare: (at, gain = 1) =>
      add(at, 0.2, (t) => gain * (0.4 * noise() * Math.exp(-t * 20) + 0.25 * Math.sin(2 * Math.PI * 195 * t) * Math.exp(-t * 25))),
    hat: (at, gain = 1) => add(at, 0.05, (t) => gain * 0.14 * noise() * Math.exp(-t * 75)),
    cowbell: (at, hz, gain = 1) =>
      add(at, 0.3, (t) => {
        const square = (f: number) => Math.sign(Math.sin(2 * Math.PI * f * t))
        return gain * 0.12 * (square(hz) + square(hz * 1.48)) * Math.exp(-t * 11)
      }),
    tone,
    chord: (at, length, root, gain = 0.1, attack = 0.005) => {
      for (const ratio of [1, 1.2, 1.5]) tone(at, length, root * 2 * ratio, gain, attack)
    },
  }
}

interface Score {
  name: string
  bpm: number
  meter?: number
  bars: number
  /** The bar the song peaks on. */
  peakBar: number
  /** Seconds before the first bar. */
  lead?: number
  /** Mastered so hard that every bar is equally loud. */
  squashed?: boolean
  /** Tempo at a bar, relative to `bpm`, for music that isn't played to a click. */
  sway?: (bar: number) => number
  /** Play one bar. `at(beat)` is the time of a (fractional) beat in it. */
  play: (kit: Kit, bar: number, at: (beat: number) => number, loud: boolean, root: number) => void
}

const SCORES: Score[] = [
  {
    name: 'house',
    bpm: 124,
    bars: 40,
    peakBar: 16,
    play(k, bar, at, loud, root) {
      k.chord(at(0), at(4) - at(0), root, 0.05, 0.2)
      for (let b = 0; b < 4; b++) {
        k.hat(at(b + 0.5), 0.8)
        if (loud || bar >= 8) k.kick(at(b), loud ? 1 : 0.4)
        if (loud) k.tone(at(b + 0.5), 0.2, root / 2, 0.35)
      }
      if (loud) for (const b of [1, 3]) k.snare(at(b))
    },
  },
  {
    name: 'phonk',
    bpm: 130,
    bars: 40,
    peakBar: 12,
    play(k, bar, at, loud, root) {
      const melody = [4, 4.8, 6, 4.8, 4, 3.6, 4, 4.8]
      melody.forEach((ratio, i) => k.cowbell(at(i / 2), root * ratio, loud ? 1 : 0.5))
      if (!loud) return
      for (const b of [0, 0.75, 2, 2.5]) k.kick(at(b), 1.1)
      for (const b of [1, 3]) k.snare(at(b), 0.9)
      for (const b of [0, 0.75, 2]) k.tone(at(b), 0.4, root / 2, 0.45)
      if (bar % 2) for (let i = 0; i < 16; i++) k.hat(at(i / 4), 0.5)
    },
  },
  {
    name: 'trap',
    bpm: 140,
    bars: 44,
    peakBar: 16,
    play(k, bar, at, loud, root) {
      k.chord(at(0), at(4) - at(0), root, 0.04, 0.05)
      if (!loud) return
      for (let i = 0; i < 8; i++) k.hat(at(i / 2), 0.8)
      if (bar % 2) for (let i = 0; i < 6; i++) k.hat(at(3 + i / 6), 0.6)
      k.kick(at(0), 1.2)
      k.tone(at(0), 0.9, root / 2, 0.5)
      if (bar % 2) k.kick(at(2.5))
      k.snare(at(2), 1.1)
    },
  },
  {
    name: 'drum and bass',
    bpm: 174,
    bars: 56,
    peakBar: 24,
    play(k, _bar, at, loud, root) {
      k.chord(at(0), at(4) - at(0), root, 0.04, 0.3)
      for (let i = 0; i < 8; i++) k.hat(at(i / 2), 0.6)
      if (!loud) return
      for (const b of [0, 2.5]) k.kick(at(b), 1.1)
      for (const b of [1, 3]) k.snare(at(b), 1.1)
      k.tone(at(0), 0.5, root / 2, 0.4)
      k.tone(at(1.5), 0.4, root / 2, 0.4)
    },
  },
  {
    name: 'lo-fi',
    bpm: 82,
    bars: 28,
    peakBar: 8,
    play(k, _bar, at, loud, root) {
      k.chord(at(0), 1.6, root, 0.09)
      k.chord(at(2.66), 0.8, root, 0.05)
      if (!loud) return
      k.kick(at(0), 0.8)
      k.kick(at(2.66), 0.6)
      for (const b of [1, 3]) k.snare(at(b), 0.6)
      for (let b = 0; b < 4; b++) {
        k.hat(at(b), 0.5)
        k.hat(at(b + 0.66), 0.4)
      }
    },
  },
  {
    name: 'piano ballad',
    bpm: 72,
    bars: 28,
    peakBar: 16,
    play(k, _bar, at, loud, root) {
      const g = loud ? 0.22 : 0.09
      k.tone(at(0), 2.4, root, g * 1.3)
      const arpeggio = [2, 3, 4, 3, 2.4, 3, 4, 3]
      arpeggio.forEach((r, i) => k.tone(at(i / 2), 0.9, root * r, i % 2 ? g * 0.55 : g))
      if (loud) k.chord(at(0), 2.5, root, 0.13)
    },
  },
  {
    name: 'waltz',
    bpm: 96,
    meter: 3,
    bars: 44,
    peakBar: 20,
    play(k, _bar, at, loud, root) {
      k.tone(at(0), 0.8, root, loud ? 0.4 : 0.2)
      if (loud) k.kick(at(0), 0.8)
      for (const b of [1, 2]) {
        k.chord(at(b), 0.4, root, loud ? 0.1 : 0.05)
        if (loud) k.hat(at(b), 1)
      }
    },
  },
  {
    name: 'compressed pop',
    bpm: 104,
    bars: 40,
    peakBar: 16,
    squashed: true,
    play(k, _bar, at, loud, root) {
      k.kick(at(0))
      k.kick(at(2))
      for (const b of [1, 3]) k.snare(at(b), 0.8)
      k.tone(at(0), at(4) - at(0), root, 0.2, 0.05)
      if (!loud) return
      for (let i = 0; i < 8; i++) k.hat(at(i / 2), 1.2)
      for (let b = 0; b < 4; b++) k.chord(at(b), 0.45, root * 2, 0.12)
      k.tone(at(0), 1.8, root / 2, 0.35)
    },
  },
  {
    name: 'live rock',
    bpm: 112,
    bars: 40,
    peakBar: 16,
    lead: 0.8,
    sway: (bar) => 1 + 0.035 * Math.sin(bar / 5) + 0.0015 * bar,
    play(k, bar, at, loud, root) {
      for (let i = 0; i < 8; i++) k.chord(at(i / 2), 0.25, root, loud ? 0.09 : 0.04)
      for (let i = 0; i < 8; i++) k.hat(at(i / 2), 0.6)
      if (!loud && bar < 4) return
      for (const b of [0, 2, 2.5]) k.kick(at(b), loud ? 1 : 0.5)
      for (const b of [1, 3]) k.snare(at(b), loud ? 1 : 0.5)
    },
  },
  {
    name: 'orchestral',
    bpm: 88,
    bars: 36,
    peakBar: 20,
    play(k, bar, at, loud, root) {
      const g = loud ? 0.12 : 0.02 + 0.03 * (bar / 20)
      k.chord(at(0), at(4) - at(0), root, g, 0.25)
      for (let b = 0; b < 4; b++) k.tone(at(b), 0.35, root * 2, loud ? 0.16 : 0.06, 0.02)
      if (loud) {
        k.kick(at(0), 1.1)
        k.kick(at(3.5), 0.7)
      }
    },
  },
  {
    name: 'hardstyle',
    bpm: 150,
    bars: 48,
    peakBar: 20,
    lead: 0.35,
    play(k, _bar, at, loud, root) {
      k.chord(at(0), at(4) - at(0), root, 0.06, 0.1)
      for (const i of [0, 1.5, 3]) k.tone(at(i), 0.3, root * 4, 0.12)
      if (!loud) return
      for (let b = 0; b < 4; b++) {
        k.kick(at(b), 1.4)
        k.tone(at(b + 0.5), 0.16, root / 2, 0.5)
      }
    },
  },
]

export const GENRES = SCORES.map((s) => s.name)

export function synthesizeGenre(name: string): GenreSong {
  const score = SCORES.find((s) => s.name === name)
  if (!score) throw new Error(`No genre called ${name}`)
  const { bpm, meter = 4, bars, peakBar, lead = 0, sway = () => 1 } = score
  const starts = [lead]
  for (let bar = 0; bar < bars; bar++) starts.push(starts[bar] + (meter * 60) / (bpm * sway(bar)))
  const samples = new Float32Array(Math.ceil((starts[bars] + 1) * RATE))
  const kit = createKit(samples)
  const beats: number[] = []
  for (let bar = 0; bar < bars; bar++) {
    const at = (beat: number) => starts[bar] + ((starts[bar + 1] - starts[bar]) * beat) / meter
    for (let b = 0; b < meter; b++) beats.push(at(b))
    score.play(kit, bar, at, bar >= peakBar && bar < bars - 4, ROOTS[Math.floor(bar / 2) % ROOTS.length])
  }
  if (score.squashed) {
    for (let bar = 0; bar < bars; bar++) {
      const stretch = samples.subarray(Math.round(starts[bar] * RATE), Math.round(starts[bar + 1] * RATE))
      const rms = Math.sqrt(stretch.reduce((a, v) => a + v * v, 0) / stretch.length)
      for (let i = 0; i < stretch.length; i++) stretch[i] *= 0.3 / Math.max(rms, 1e-6)
    }
  }
  for (let i = 0; i < samples.length; i++) samples[i] = Math.tanh(samples[i])
  return { name, samples, sampleRate: RATE, bpm, meter, beats, downbeats: starts.slice(0, bars), peak: starts[peakBar] }
}

import { describe, expect, it } from 'vitest'
import type { ClipAnalysis, Hit, Shot } from '../types'
import { momentsOf, readShot, type Footage } from './moments'

const times = Array.from({ length: 41 }, (_, i) => i / 10)
const analysis = (motion: (t: number) => number): ClipAnalysis => ({
  duration: 4,
  width: 1920,
  height: 1080,
  fps: 30,
  times,
  motion: times.map(motion),
  brightness: times.map(() => 0.5),
  sharpness: times.map(() => 0.5),
  loudness: times.map(() => 0),
  focusX: times.map(() => 0.5),
  focusY: times.map(() => 0.5),
  interest: times.map(motion),
  cuts: [],
})
const face = (feeling: 'sad' | 'happy' | 'steely') => {
  const none = times.map(() => 0)
  return { size: times.map(() => 0.6), anyone: times.map(() => 0.6), sad: none, happy: none, steely: none, [feeling]: times.map(() => 0.8) }
}
const shot: Shot = {
  id: 's',
  clipId: 'c',
  start: 10,
  end: 12,
  srcStart: 1,
  speed: { kind: 'constant', speed: 1 },
  transition: { type: 'cut', duration: 0 },
  fx: { pulse: 0, shake: 0, rgb: 0, flash: 0, push: 0 },
  phase: 'ride',
  reason: '',
  energy: 0.8,
}
const still = analysis(() => 0.05)
const punch = analysis((t) => (t > 1.95 && t < 2.3 ? 0.9 : 0.15))
const read = (f: Partial<Footage>) => readShot(shot, { kind: 'video', analysis: still, searched: true, ...f })
const topOf = (f: Partial<Footage>) => Object.entries(read(f).fits).sort((a, b) => b[1] - a[1])[0][0]

describe('reading a shot', () => {
  it('knows a stare, a smile and a sad face apart', () => {
    expect(topOf({ faces: face('steely') })).toBe('stare')
    expect(topOf({ faces: face('happy') })).toBe('triumph')
    expect(topOf({ faces: face('sad') })).toBe('quiet')
  })

  it('finds the blow, and when it lands in the edit', () => {
    const r = read({ analysis: punch })
    expect(r.fits.strike).toBeGreaterThan(0.5)
    expect(r.peak).toBeGreaterThan(10.9)
    expect(r.peak).toBeLessThan(11.2)
  })

  it('sees nothing to dress when nobody is there', () => {
    expect(Math.max(...Object.values(read({}).fits))).toBeLessThan(0.3)
  })
})

describe('moments', () => {
  const at = (time: number): Hit => ({ time, strength: 1, kind: 'downbeat' })
  const strikes = (hits: Hit[]) => momentsOf([shot], [read({ analysis: punch })], hits).filter((m) => m.reason === 'strike')

  it('are where the blow and the beat meet', () => {
    expect(strikes([at(11.05)])[0].at).toBe(11.05)
    expect(strikes([at(10.3)])).toHaveLength(0)
    expect(strikes([])).toHaveLength(0)
  })
})

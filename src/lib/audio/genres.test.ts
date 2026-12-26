import { describe, expect, it } from 'vitest'
import { analyzeSong } from './analyze'
import { GENRES, synthesizeGenre } from './testing/genres'

/** An attack this close to a cut looks on it. */
const ON_TIME = 0.07

const nearest = (xs: number[], t: number) => Math.min(...xs.map((x) => Math.abs(x - t)))
const share = (xs: number[], ok: (x: number) => boolean) => xs.filter(ok).length / Math.max(1, xs.length)

describe.each(GENRES)('analyzeSong on %s', (name) => {
  const song = synthesizeGenre(name)
  const result = analyzeSong(song.samples, { sampleRate: song.sampleRate })
  const beats = result.beats.map((b) => b.time)

  it('finds the tempo people would tap', () => {
    // Fast music is often counted at half its written tempo; both are the same grid to cut on.
    const written = song.bpm > 160 ? [song.bpm, song.bpm / 2] : [song.bpm]
    expect(Math.min(...written.map((bpm) => Math.abs(result.bpm / bpm - 1)))).toBeLessThan(0.04)
  })

  it('puts its beats on the beat', () => {
    expect(share(beats, (t) => nearest(song.beats, t) < ON_TIME)).toBeGreaterThan(0.95)
  })

  it('knows the metre and where the bars start', () => {
    expect(result.meter).toBe(song.meter)
    const ones = result.beats.filter((b) => b.kind === 'downbeat').map((b) => b.time)
    // The first few bars of a sparse intro can be ambiguous even to a listener.
    expect(share(ones, (t) => nearest(song.downbeats, t) < ON_TIME)).toBeGreaterThan(0.9)
  })

  it('finds the peak to build the edit around', () => {
    const top = result.drops.reduce((a, b) => (b.strength > a.strength ? b : a))
    expect(Math.abs(top.time - song.peak)).toBeLessThan(0.2)
  })
})

describe('analyzeSong on music with nothing to hold on to', () => {
  it('copes with silence and with a couple of seconds of sound', () => {
    for (const samples of [new Float32Array(22050 * 10), synthesizeGenre('house').samples.slice(0, 22050 * 2)]) {
      const result = analyzeSong(samples)
      expect(result.duration).toBeCloseTo(samples.length / 22050, 3)
      expect(result.beats.every((b) => Number.isFinite(b.time))).toBe(true)
      expect(Number.isFinite(result.bpm)).toBe(true)
    }
  })
})

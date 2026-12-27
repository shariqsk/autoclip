import { describe, expect, it } from 'vitest'
import { analyzeSong } from '../audio/analyze'
import { synthesizeDemoSong } from '../demo/song'
import type { ClipAnalysis, SongAnalysis } from '../types'
import type { AssignableClip } from './assign'
import { makePlan, type PlanOptions } from './plan'
import { isHeld, sourceDuration } from './speed'

const song = analyzeSong(synthesizeDemoSong(22050).samples, { sampleRate: 22050 })

const analysis = (duration: number, cuts: number[] = []): ClipAnalysis => {
  const times = Array.from({ length: Math.max(1, Math.round(duration / 0.2)) }, (_, i) => i * 0.2)
  const flat = (v: number) => times.map(() => v)
  return {
    duration,
    width: 1920,
    height: 1080,
    fps: 30,
    times,
    motion: times.map((t) => 0.4 + 0.3 * Math.sin(t)),
    brightness: flat(0.5),
    sharpness: flat(0.6),
    loudness: flat(0),
    focusX: flat(0.5),
    focusY: flat(0.5),
    interest: times.map((t) => 0.5 + 0.4 * Math.sin(t * 0.7)),
    cuts,
  }
}
const video = (id: string, duration: number, cuts?: number[]): AssignableClip => ({ id, kind: 'video', analysis: analysis(duration, cuts) })
const photo = (id: string): AssignableClip => ({ id, kind: 'image', analysis: analysis(0.2) })
const photos = (n: number) => Array.from({ length: n }, (_, i) => photo(`p${i}`))

const cut = (clips: AssignableClip[], opts: Partial<PlanOptions> = {}, on: SongAnalysis = song) =>
  makePlan(on, clips, { style: 'repeat', story: 'auto', length: 30, flow: 'peaks', variety: 0.3, seed: 5, ...opts })
const loopOf = (p: ReturnType<typeof cut>) => p.shots.filter((s) => s.phase === 'intro')
const slidesOf = (p: ReturnType<typeof cut>) => p.shots.filter((s) => s.phase !== 'intro')

describe('a clip on repeat, then the slideshow', () => {
  it('plays one moment over and over until the slideshow starts', () => {
    const loop = loopOf(cut([video('a', 40), video('b', 30), ...photos(20)]))
    expect(loop.length).toBeGreaterThanOrEqual(2)
    expect(new Set(loop.map((s) => `${s.clipId}@${s.srcStart}`)).size).toBe(1)
    for (const s of loop.slice(0, -1)) {
      expect(s.end - s.start).toBeGreaterThan(1)
      expect(s.end - s.start).toBeLessThan(2.5)
      expect(s.speed).toEqual({ kind: 'constant', speed: 1 })
    }
    expect(loop[loop.length - 1].end).toBeLessThanOrEqual(7.1)
  })

  it('fills the whole edit with no gaps, changing pictures on the beat', () => {
    const p = cut([video('a', 40), ...photos(8)])
    const beats = song.beats.map((b) => b.time - p.songStart)
    p.shots.forEach((s, i) => {
      expect(s.start).toBeCloseTo(i ? p.shots[i - 1].end : 0, 5)
      if (i) expect(Math.min(...beats.map((b) => Math.abs(b - s.start)))).toBeLessThan(0.03)
    })
    expect(p.shots[p.shots.length - 1].end).toBeCloseTo(p.songEnd - p.songStart, 5)
  })

  it('runs photos on the beat, with something that moves held between the runs', () => {
    const p = cut([video('a', 60), ...photos(30)])
    const images = p.shots.filter((s) => s.clipId.startsWith('p'))
    expect(images.length).toBeGreaterThan(8)
    expect(new Set(images.map((s) => s.clipId)).size).toBe(images.length)
    const moving = slidesOf(p).filter((s) => s.clipId === 'a' && !isHeld(s.speed))
    expect(moving.length).toBeGreaterThanOrEqual(2)
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
    expect(mean(moving.map((s) => s.end - s.start))).toBeGreaterThan(2 * mean(images.map((s) => s.end - s.start)))
  })

  it('holds frames of the footage like photos when there are none, never the same one twice', () => {
    const stills = cut([video('a', 120)]).shots.filter((s) => isHeld(s.speed))
    expect(stills.length).toBeGreaterThan(8)
    const at = stills.map((s) => s.srcStart).sort((a, b) => a - b)
    for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThan(1)
  })

  it('is slides from the start when nothing moves', () => {
    const p = cut(photos(12))
    expect(p.shots.every((s) => s.clipId.startsWith('p'))).toBe(true)
    expect(p.shots.slice(0, 12).every((s, i, all) => !i || s.clipId !== all[i - 1].clipId)).toBe(true)
  })

  it('never loops across a cut', () => {
    const cuts = Array.from({ length: 19 }, (_, i) => (i + 1) * 3)
    for (const s of cut([video('a', 60, cuts)]).shots) {
      const end = s.srcStart + sourceDuration(s.speed, s.end - s.start)
      expect(cuts.some((c) => c > s.srcStart + 0.05 && c < end - 0.05)).toBe(false)
    }
  })

  it('slows down and speeds up with the pace', () => {
    const count = (pace: number) => cut([video('a', 120), ...photos(20)], { pace }).shots.length
    expect(count(2)).toBeLessThan(count(1))
    expect(count(0.5)).toBeGreaterThanOrEqual(count(1))
  })

  it('keeps a picture up long enough to see in a fast song', () => {
    const fast = {
      ...song,
      bpm: song.bpm * 2,
      beats: song.beats.flatMap((b, i) => {
        const next = song.beats[i + 1]
        return next ? [b, { ...b, time: (b.time + next.time) / 2, kind: 'beat' as const }] : [b]
      }),
    }
    for (const s of cut([video('a', 120)], {}, fast).shots) expect(s.end - s.start).toBeGreaterThan(0.3)
  })
})

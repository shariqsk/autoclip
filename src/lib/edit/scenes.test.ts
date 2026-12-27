import { describe, expect, it } from 'vitest'
import type { ClipAnalysis, Shot, SongAnalysis } from '../types'
import { analyzeSong } from '../audio/analyze'
import { synthesizeDemoSong } from '../demo/song'
import type { AssignableClip } from './assign'
import { makePlan } from './plan'
import { STYLES } from './presets'
import { insideScene, roomForTransitions, sceneAround, scenesOf } from './scenes'
import { sourceDuration } from './speed'
import { layerAt } from './timeline'

/** Footage that is already an edit: scenes of uneven length, some of them only a few frames long. */
const LENGTHS = [1.13, 0.47, 2.1, 3.4, 0.13, 1.57, 0.8, 2.6, 0.1, 1.2, 4.1, 0.5, 1.9]
function montage(seconds: number): AssignableClip {
  const cuts: number[] = []
  for (let t = 0, i = 0; (t += LENGTHS[i++ % LENGTHS.length]) < seconds;) cuts.push(Math.round(t * 1000) / 1000)
  const times = Array.from({ length: Math.floor(seconds / 0.2) }, (_, i) => i / 5)
  const flat = (v: number) => times.map(() => v)
  const wave = times.map((t) => 0.4 + 0.3 * Math.sin(t * 1.7))
  const analysis: ClipAnalysis = {
    duration: seconds,
    width: 1920,
    height: 1080,
    fps: 30,
    times,
    motion: wave,
    brightness: flat(0.5),
    sharpness: flat(0.6),
    loudness: flat(0),
    focusX: flat(0.5),
    focusY: flat(0.5),
    interest: wave,
    cuts,
  }
  return { id: 'montage', kind: 'video', analysis }
}

describe('footage with cuts of its own', () => {
  const song: SongAnalysis = analyzeSong(synthesizeDemoSong(22050).samples, { sampleRate: 22050 })
  const clip = montage(320)
  const { cuts, duration } = clip.analysis

  it.each(STYLES.map((s) => s.id))('%s: no shot shows a frame of the next scene', (style) => {
    for (const flow of ['story', 'peaks'] as const)
      for (const seed of [1, 2, 3]) {
        const plan = makePlan(song, [clip], { style, seed, flow, length: 30, variety: 0.5 })
        for (const s of plan.shots) {
          const end = s.srcStart + sourceDuration(s.speed, s.end - s.start)
          expect(cuts.filter((c) => c > s.srcStart && c < end)).toEqual([])
        }
      }
  })

  it('leaves room at both ends of every scene', () => {
    for (const [from, to] of scenesOf(clip.analysis)) for (const c of cuts) expect(c <= from - 0.01 || c >= to + 0.04).toBe(true)
  })

  it('holds the last frame through a transition instead of showing the next scene', () => {
    const [from, to] = scenesOf(clip.analysis)[3]
    const shot = {
      start: 10,
      end: 11,
      srcStart: to - 1,
      speed: { kind: 'constant', speed: 1 },
      scene: sceneAround(cuts, (from + to) / 2, duration),
    } as Shot
    const next = cuts.find((c) => c > to)!
    expect(layerAt(shot, 11.3, duration).srcTime).toBeLessThan(next)
    expect(layerAt(shot, 10.5, duration).srcTime).toBeCloseTo(to - 0.5)
  })

  it('leaves out the end of a scene that fades to black', () => {
    const { times } = clip.analysis
    const fades = { ...clip, analysis: { ...clip.analysis, cuts: [], brightness: times.map((t) => (t % 20 > 18 ? 0.01 : 0.5)) } }
    const { shots } = makePlan(song, [fades], { style: 'spotlight', seed: 1, flow: 'peaks', length: 30, variety: 0.5 })
    for (const s of shots) expect((s.srcStart + sourceDuration(s.speed, s.end - s.start)) % 20).toBeLessThan(18.5)
  })

  it('never chops a shot into flashes to make it fit', () => {
    const lengths = (clips: AssignableClip[]) =>
      makePlan(song, clips, { style: 'cinematic', seed: 1, flow: 'story', length: 30, variety: 0 }).shots.map((s) => s.end - s.start)
    const uncut = { ...clip, analysis: { ...clip.analysis, cuts: [] } }
    expect(Math.min(...lengths([clip]))).toBeGreaterThanOrEqual(Math.min(0.7, ...lengths([uncut])) - 0.001)
  })

  describe('a cut that turns up under a shot', () => {
    const shot = (srcStart: number, seconds: number) =>
      ({ start: 0, end: seconds, srcStart, speed: { kind: 'constant', speed: 1 } }) as Shot
    const footage = { cuts: [2, 5, 5.6], duration: 20 }

    it('slides it to the side it is mostly on', () => {
      expect(insideScene(shot(1.9, 1), footage).srcStart).toBeCloseTo(2.01)
      const before = insideScene(shot(4.1, 1), footage)
      expect(before.srcStart + 1).toBeLessThan(5)
      expect(before.srcStart).toBeGreaterThan(3.9)
    })

    it('slows it down when the scene is shorter than it is', () => {
      const s = insideScene(shot(1.5, 4), footage)
      expect(s.srcStart).toBeGreaterThan(2)
      expect(s.srcStart + sourceDuration(s.speed, 4)).toBeLessThan(5)
    })

    it('leaves a shot that is clear of them where it is', () => {
      expect(insideScene(shot(7, 1), footage)).toMatchObject({ srcStart: 7, speed: { kind: 'constant', speed: 1 } })
    })
  })

  describe('transitions between scenes', () => {
    const pair = (a: Partial<Shot>, b: Partial<Shot>, byHand?: boolean) => {
      const base = { speed: { kind: 'constant', speed: 1 }, transition: { type: 'cut', duration: 0 } }
      const transition = { type: 'fade', duration: 0.4, byHand }
      const shots = [
        { ...base, start: 0, end: 1, ...a },
        { ...base, start: 1, end: 2, transition, ...b },
      ] as Shot[]
      return roomForTransitions(shots, () => false)
    }
    /** How far each side moves from one frame of the transition to the next. */
    const steps = ([a, b]: Shot[]) => {
      const half = b.transition.duration / 2
      const n = Math.floor(half * 2 * 30)
      return [a, b].flatMap((s) =>
        Array.from({ length: n }, (_, i) => layerAt(s, 1 - half + (i + 1) / 30).srcTime - layerAt(s, 1 - half + i / 30).srcTime),
      )
    }

    it('slides shots so both sides keep playing', () => {
      const shots = pair({ srcStart: 6, scene: [5, 7] }, { srcStart: 10, scene: [10, 13] })
      expect(shots[0].srcStart).toBeCloseTo(5.8)
      expect(shots[1].srcStart).toBeCloseTo(10.2)
      expect(shots[1].transition.duration).toBe(0.4)
      expect(Math.min(...steps(shots))).toBeGreaterThan(0.03)
    })

    it('shortens one there is not enough footage for', () => {
      const shots = pair({ srcStart: 6, scene: [6, 7.12] }, { srcStart: 10, scene: [9, 13] })
      expect(shots[1].transition.duration).toBeCloseTo(0.24)
      expect(Math.min(...steps(shots))).toBeGreaterThan(0.03)
    })

    it('cuts when there is none, unless it was asked for', () => {
      const full = [
        { srcStart: 6, scene: [6, 7] },
        { srcStart: 10, scene: [9, 13] },
      ] as [Partial<Shot>, Partial<Shot>]
      expect(pair(...full)[1].transition).toEqual({ type: 'cut', duration: 0 })
      expect(pair(...full, true)[1].transition.type).toBe('fade')
    })
  })
})

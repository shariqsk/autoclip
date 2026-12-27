import { describe, expect, it } from 'vitest'
import { analyzeSong } from '../audio/analyze'
import { synthesizeDemoSong } from '../demo/song'
import type { ClipAnalysis, ContentKind, EditPlan } from '../types'
import type { AssignableClip } from './assign'
import { dramaOf } from './nature'
import { makePlan, type PlanOptions } from './plan'
import { sourceDuration } from './speed'

const song = analyzeSong(synthesizeDemoSong(22050).samples, { sampleRate: 22050 })

interface Moment {
  motion?: number
  interest?: number
  size?: number
  sad?: number
  happy?: number
  steely?: number
  talk?: number
}

const STEP = 0.2

/** A clip described second by second, with cuts where given. */
function clip(id: string, duration: number, at: (t: number) => Moment, cuts: number[] = []): AssignableClip {
  const times = Array.from({ length: Math.round(duration / STEP) }, (_, i) => i * STEP)
  const read = (k: keyof Moment, other = 0) => times.map((t) => at(t)[k] ?? other)
  const flat = (v: number) => times.map(() => v)
  const analysis: ClipAnalysis = {
    duration,
    width: 1920,
    height: 1080,
    fps: 30,
    times,
    motion: read('motion', 0.2),
    brightness: flat(0.5),
    sharpness: flat(0.6),
    loudness: flat(0),
    focusX: flat(0.5),
    focusY: flat(0.5),
    interest: read('interest', 0.2),
    cuts,
  }
  const talk = read('talk')
  const content = Object.fromEntries(
    (['finish', 'action', 'broll', 'celebrate', 'talk', 'text'] as ContentKind[]).map((k) => [k, k === 'talk' ? talk : flat(0)]),
  ) as Record<ContentKind, number[]>
  return {
    id,
    kind: 'video',
    analysis,
    content,
    faces: { anyone: read('size'), size: read('size'), sad: read('sad'), happy: read('happy'), steely: read('steely') },
  }
}

const cut = (clips: AssignableClip[], opts: Partial<PlanOptions> = {}): EditPlan =>
  makePlan(song, clips, { style: 'cinematic', length: 30, flow: 'peaks', variety: 0, seed: 3, ...opts })
const heroOf = (p: EditPlan) => p.shots.find((s) => s.phase === 'hero')!

/** Two people talking; someone walks past the camera at 40 s, and it all comes out at 80 s. */
const SCENE = clip('scene', 120, (t) => {
  if (t >= 40 && t < 43) return { motion: 0.95, interest: 0.95 }
  if (t >= 80 && t < 86) return { size: 1, sad: 0.95, talk: 0.8 }
  return { size: 0.5, steely: 0.4, talk: 0.8 }
})
const MATCH = clip('match', 120, (t) => ({
  motion: t % 10 < 7 ? 0.8 : 0.2,
  interest: t >= 80 && t < 83 ? 1 : 0.5,
  size: t % 10 < 2 ? 0.5 : 0,
}))

/** Eight half-minute scenes. Each opens on a lead, then someone who's only in that scene has more to feel about it. */
const EPISODE = ((): AssignableClip => {
  const lead = (t: number) => t % 30 < 16
  const it = clip(
    'episode',
    240,
    (t) => (lead(t) ? { size: 0.6, steely: 0.5 } : { size: 1, sad: 0.9, interest: 0.5 }),
    [...Array.from({ length: 80 }, (_, i) => i * 3 + 1), ...Array.from({ length: 8 }, (_, i) => i * 30 + 16)].sort((a, b) => a - b),
  )
  const { times } = it.analysis
  return { ...it, star: times.map((t) => (lead(t) ? 0.9 : 0)), others: times.map((t) => (lead(t) ? 0 : 1)), guessed: true }
})()

describe('telling footage about people from footage about action', () => {
  it('knows a scene from a match', () => {
    expect(dramaOf([SCENE])).toBeGreaterThan(0.9)
    expect(dramaOf([MATCH])).toBe(0)
  })

  it('takes it for action until the faces have been found', () => expect(dramaOf([{ ...SCENE, faces: undefined }])).toBe(0))

  it("isn't swayed by one interview among the action", () => {
    const interview = clip('interview', 20, () => ({ size: 0.8, talk: 1 }))
    expect(dramaOf([MATCH, interview])).toBe(0)
  })
})

describe('the drop', () => {
  it('lands on the strongest feeling in a scene, not the most movement', () => {
    const { srcStart, end, start, speed } = heroOf(cut([SCENE]))
    expect(srcStart).toBeLessThan(86)
    expect(srcStart + sourceDuration(speed, end - start)).toBeGreaterThan(80)
  })

  it('lands on the most action in a match', () => {
    const { srcStart, end, start, speed } = heroOf(cut([MATCH]))
    expect(srcStart).toBeLessThan(83)
    expect(srcStart + sourceDuration(speed, end - start)).toBeGreaterThan(80)
  })
})

describe('a slow burn', () => {
  it('is what a scene full of feeling gets on its own, held and in colour', () => {
    const p = cut([SCENE], { story: 'auto', style: 'rush' })
    expect(p.story).toBe('heart')
    for (const s of p.shots.slice(0, -1)) expect(s.fx.mono).toBe(0)
    const held = p.shots.filter((s) => s.phase !== 'hero').map((s) => s.end - s.start)
    expect(held.reduce((a, b) => a + b, 0) / held.length).toBeGreaterThan(1.5)
  })

  it('is aura instead when nobody gives anything away and there is action to cut the stares against', () => {
    const cold = clip('cold', 120, () => ({ size: 0.8, steely: 0.9, motion: 0.1, talk: 0.5 }))
    const chase = clip('chase', 12, () => ({ motion: 0.55, interest: 0.9 }))
    expect(cut([cold, chase], { story: 'auto' }).story).toBe('aura')
    expect(cut([cold], { story: 'auto' }).story).toBe('heart')
  })
})

describe('one play', () => {
  /** Wide until 30 s with the goal at 27, then three replays of it, among other things going on. */
  const broadcast = clip(
    'broadcast',
    120,
    (t) => {
      if (t >= 26.6 && t < 27.6) return { motion: 1, interest: 1 }
      return { motion: 0.5, interest: t >= 30 && t < 48 ? 0.6 : 0.5 }
    },
    [30, 36, 42, 48],
  )
  const p = cut([broadcast], { story: 'play' })
  const drop = heroOf(p).start

  it('runs the play without a cut right into the drop', () => {
    const take = p.shots.find((s) => Math.abs(s.end - drop) < 0.01)!
    expect(take.end - take.start).toBeGreaterThan(4)
    expect(take.speed).toEqual({ kind: 'constant', speed: 1 })
    const lands = take.srcStart + (take.end - take.start)
    expect(lands).toBeGreaterThan(26.6)
    expect(lands).toBeLessThan(30)
  })

  it('then shows it again from the other angles', () => {
    const replays = p.shots.filter((s) => s.start >= drop - 0.01 && s.phase === 'flurry').slice(0, 4)
    expect(replays.filter((s) => s.srcStart >= 30 && s.srcStart < 48).length).toBeGreaterThanOrEqual(3)
  })

  it('keeps its cuts when the footage has no take long enough', () => {
    const chopped = clip(
      'chopped',
      60,
      () => ({ motion: 0.6, interest: 0.6 }),
      Array.from({ length: 59 }, (_, i) => i + 1),
    )
    const shots = cut([chopped], { story: 'play' }).shots.filter((s) => s.start < drop)
    expect(shots.length).toBeGreaterThan(2)
  })
})

describe('footage about somebody', () => {
  it('leaves out the people who are only passing through, however strong their moments', () => {
    for (const flow of ['story', 'peaks'] as const) {
      const p = cut([EPISODE], { flow })
      expect(p.shots.length).toBeGreaterThan(5)
      expect(p.shots.filter((s) => EPISODE.others![Math.round((s.srcStart + 0.2) / STEP)] > 0)).toEqual([])
    }
  })
})

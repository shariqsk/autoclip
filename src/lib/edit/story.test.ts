import { describe, expect, it } from 'vitest'
import { analyzeSong } from '../audio/analyze'
import { synthesizeDemoSong } from '../demo/song'
import type { ClipAnalysis, EditPlan, StoryId } from '../types'
import type { AssignableClip } from './assign'
import { makePlan } from './plan'
import { pickStory } from './story'

const song = analyzeSong(synthesizeDemoSong(22050).samples, { sampleRate: 22050 })

interface Scene {
  motion: number
  interest: number
  sad?: number
  happy?: number
  steely?: number
}

/** A clip that is one kind of scene from start to end, with a face filling half the frame. */
function scene(id: string, { motion, interest, sad = 0, happy = 0, steely = 0 }: Scene): AssignableClip {
  const times = Array.from({ length: 150 }, (_, i) => i * 0.2)
  const flat = (v: number) => times.map(() => v)
  const analysis: ClipAnalysis = {
    duration: 30,
    width: 1080,
    height: 1920,
    fps: 30,
    times,
    motion: flat(motion),
    brightness: flat(0.5),
    sharpness: flat(0.6),
    loudness: flat(0),
    focusX: flat(0.5),
    focusY: flat(0.5),
    interest: flat(interest),
    cuts: [],
  }
  return {
    id,
    kind: 'video',
    analysis,
    faces: { anyone: flat(0.8), size: flat(0.8), sad: flat(sad), happy: flat(happy), steely: flat(steely) },
  }
}

const BEATEN = scene('beaten', { motion: 0.05, interest: 0.2, sad: 0.9 })
const POSING = scene('posing', { motion: 0.05, interest: 0.3, steely: 0.95 })
const FIGHTING = scene('fighting', { motion: 0.9, interest: 0.9 })
const WINNING = scene('winning', { motion: 0.4, interest: 0.5, happy: 0.95 })
const footage = [BEATEN, POSING, FIGHTING, WINNING]

const tell = (story: StoryId | 'auto', clips = footage) =>
  makePlan(song, clips, { style: 'cinematic', length: 30, flow: 'story', story, variety: 0.3, seed: 7 })

const dropOf = (p: EditPlan) => p.shots.find((s) => s.phase === 'hero')!.start
/** Share of the screen time each clip gets in part of the edit. */
function share(p: EditPlan, id: string, part: 'before' | 'after') {
  const drop = dropOf(p)
  const shots = p.shots.filter((s) => (part === 'before' ? s.start < drop - 0.01 : s.start > drop + 0.01) && s.phase !== 'tease')
  const time = (list: typeof shots) => list.reduce((a, s) => a + s.end - s.start, 0)
  return time(shots.filter((s) => s.clipId === id)) / time(shots)
}

describe('stories', () => {
  it('tells a comeback: beaten and grey until the drop, then fighting and winning in colour', () => {
    const p = tell('comeback')
    expect(share(p, 'beaten', 'before')).toBeGreaterThan(0.5)
    expect(share(p, 'beaten', 'after')).toBe(0)
    expect(share(p, 'fighting', 'after') + share(p, 'winning', 'after')).toBeGreaterThan(0.6)
    const drop = dropOf(p)
    for (const s of p.shots.filter((x) => x.phase !== 'tease')) {
      if (s.start < drop - 0.01) expect(s.fx.mono).toBeGreaterThan(0.9)
      else expect(s.fx.mono).toBe(0)
    }
  })

  it('tells a downfall: winning in colour, then it all drains away', () => {
    const p = tell('downfall')
    expect(share(p, 'winning', 'before') + share(p, 'fighting', 'before')).toBeGreaterThan(0.6)
    expect(share(p, 'beaten', 'after')).toBeGreaterThan(0.5)
    expect(p.shots.at(-1)!.fx.mono).toBeGreaterThan(0.9)
  })

  it('mixes held poses with fighting for an aura edit', () => {
    const p = tell('aura')
    expect(share(p, 'posing', 'before')).toBeGreaterThan(0.4)
    expect(share(p, 'posing', 'after')).toBeGreaterThan(0.1)
    expect(share(p, 'fighting', 'after')).toBeGreaterThan(0.3)
    const poses = p.shots.filter((s) => s.mood === 'aura' && s.phase === 'flurry')
    const cuts = p.shots.filter((s) => s.mood === 'fight' && s.phase === 'flurry')
    const mean = (list: typeof poses) => list.reduce((a, s) => a + s.end - s.start, 0) / list.length
    expect(mean(poses)).toBeGreaterThan(mean(cuts))
  })

  it('brings the colour in on the way up in a rise', () => {
    const p = tell('rise')
    const mono = p.shots.filter((s) => s.phase !== 'tease' && s.start < dropOf(p)).map((s) => s.fx.mono ?? 0)
    expect(mono[0]).toBeGreaterThan(0.8)
    expect([...mono].sort((a, b) => b - a)).toEqual(mono)
  })

  it('covers the whole edit whatever the story', () => {
    for (const story of ['classic', 'comeback', 'downfall', 'aura', 'rise'] as const) {
      const p = tell(story)
      expect(p.story).toBe(story)
      p.shots.forEach((s, i) => expect(s.start).toBeCloseTo(i ? p.shots[i - 1].end : 0))
      expect(p.shots.at(-1)!.end).toBeCloseTo(p.songEnd - p.songStart)
    }
  })

  it('is still a full edit when the footage has none of the moods', () => {
    const p = tell('comeback', [FIGHTING])
    expect(p.shots.length).toBeGreaterThan(5)
  })
})

describe('picking a story', () => {
  const drop = song.drops[0]
  const window = { start: Math.max(0, drop.time - 12), end: drop.time + 18 }
  const pick = (...clips: AssignableClip[]) => pickStory(song, window, clips)

  it('hears a comeback in sad faces, a quiet start and a fight', () => expect(pick(BEATEN, FIGHTING)).toBe('comeback'))
  it('goes for aura when there are stares and action', () => expect(pick(POSING, FIGHTING)).toBe('aura'))
  it('sticks to the highlights without faces to read', () => {
    expect(pick({ ...BEATEN, faces: undefined }, { ...FIGHTING, faces: undefined })).toBe('classic')
    expect(tell('auto', [FIGHTING]).story).toBe('classic')
  })
})

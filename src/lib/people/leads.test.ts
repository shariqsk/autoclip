import { describe, expect, it } from 'vitest'
import type { CastRole, ClipFaces, FaceSighting, Person } from '../types'
import { castFrom, worthOf } from './leads'

type Seen = { who: string; from: number; to: number; size?: number; x?: number }

const STEP = 2

const clip = (...seen: Seen[]): ClipFaces => ({
  step: STEP,
  sightings: seen.flatMap(({ who, from, to, size = 0.3, x = 0.5 }) =>
    Array.from({ length: Math.ceil((to - from) / STEP) }, (_, i): FaceSighting => ({
      t: from + i * STEP,
      box: [x - size * 0.4, 0.2, size * 0.8, size],
      score: 0.9,
      descriptor: new Float32Array(128),
      personId: who,
    })),
  ),
})

const peopleIn = (faces: Record<string, ClipFaces>, roles: Record<string, CastRole> = {}): Person[] =>
  [...new Set(Object.values(faces).flatMap((f) => f.sightings.map((s) => s.personId!)))].map((id) => ({
    id,
    name: '',
    role: roles[id] ?? null,
    centroids: [],
    sightings: 0,
    seconds: 0,
    clipIds: [],
    best: { clipId: '', t: 0, box: [0, 0, 0, 0] },
  }))

const cast = (faces: Record<string, ClipFaces>, roles?: Record<string, CastRole>) => castFrom(peopleIn(faces, roles), faces)

/** Ten one-minute scenes: a lead in nearly all of them, a partner and a friend in some, and someone new in each who gets longer than the lead does. */
const EPISODE: Record<string, ClipFaces> = {
  episode: clip(
    ...Array.from({ length: 10 }, (_, i) => i * 60).flatMap((at, i): Seen[] => [
      ...(i === 4 ? [] : [{ who: 'lead', from: at, to: at + 24 }]),
      { who: `guest ${i}`, from: at + 20, to: at + 52, size: 0.35 },
      ...(i % 3 === 0 ? [{ who: 'partner', from: at + 6, to: at + 18, size: 0.25, x: 0.3 }] : []),
      ...(i % 4 === 1 ? [{ who: 'friend', from: at + 6, to: at + 18, size: 0.25, x: 0.7 }] : []),
    ]),
  ),
}

describe('who the footage is about', () => {
  it('is who it keeps coming back to, not who has the longest scene', () => {
    expect(cast(EPISODE)).toEqual({ leads: ['lead'], crew: ['partner', 'friend'], chosen: false })
  })

  it('is both of two people it follows as much', () => {
    const faces = {
      bout: clip(
        { who: 'red', from: 0, to: 40, x: 0.3 },
        { who: 'blue', from: 10, to: 44, x: 0.7 },
        { who: 'ref', from: 20, to: 24, size: 0.1 },
      ),
    }
    expect(cast(faces).leads.sort()).toEqual(['blue', 'red'])
    expect(cast(faces).crew).not.toContain('ref')
  })

  it('counts everyone who has a clip of their own, when no one is in all of them', () => {
    const faces = {
      a: clip({ who: 'ann', from: 0, to: 40 }),
      b: clip({ who: 'ben', from: 0, to: 20 }),
      c: clip({ who: 'cat', from: 0, to: 20 }),
    }
    expect(cast(faces).leads.sort()).toEqual(['ann', 'ben', 'cat'])
  })

  it('is nobody when a crowd goes by', () => {
    const faces = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`c${i}`, clip({ who: `p${i}`, from: 0, to: 10 })]))
    expect(cast(faces).leads).toEqual([])
    expect(cast({}).leads).toEqual([])
  })
})

describe('picking the main people by hand', () => {
  it('makes it about them, and the people around them', () => {
    const { leads, crew, chosen } = cast(EPISODE, { partner: 'star' })
    expect([leads, chosen]).toEqual([['partner'], true])
    expect(crew).toContain('lead')
    expect(crew).not.toContain('guest 0')
  })

  it('takes several, all worth as much', () => {
    const picked = cast(EPISODE, { lead: 'star', 'guest 4': 'star' })
    expect(picked.leads).toEqual(['lead', 'guest 4'])
    const worth = worthOf(picked)
    expect(worth.get('guest 4')).toBe(worth.get('lead'))
    expect(worth.get('partner')).toBeLessThan(worth.get('lead')!)
  })

  it('moves on to the next when the guess was wrong', () => {
    for (const role of ['side', 'cut'] as const) {
      const { leads, crew, chosen } = cast(EPISODE, { lead: role })
      expect([...leads, ...crew]).not.toContain('lead')
      expect(leads).toContain('partner')
      expect(chosen).toBe(false)
    }
  })
})

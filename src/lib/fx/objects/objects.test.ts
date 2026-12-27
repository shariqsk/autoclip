import { describe, expect, it } from 'vitest'
import type { Body } from '../../people/body'
import { OBJECTS, SWARMS, type Scene } from '.'

const body: Body = {
  neck: { x: 0.28, y: 0.6 },
  head: { x: 0.28, y: 0.72 },
  hips: { x: 0.28, y: 0.35 },
  shoulders: [
    { x: 0.21, y: 0.6 },
    { x: 0.35, y: 0.6 },
  ],
  facing: 1,
}

const scene = (since: number, who: Body | null = body): Scene => ({
  since,
  time: 20 + since,
  beat: 0.3,
  aspect: 9 / 16,
  body: who,
  scale: 0.25,
  from: () => (who ? { x: 0.28, y: 0.52, scale: 0.25 } : null),
  tint: null,
  back: [],
  front: [],
})

describe('things in the shot', () => {
  it.each(OBJECTS)('%s: draws the same thing for the same moment, and only real numbers', (_, draw) => {
    const [a, b] = [scene(0.8), scene(0.8)]
    draw(a, 1)
    draw(b, 1)
    const quads = [...a.back, ...a.front]
    expect(quads.length).toBeGreaterThan(0)
    expect(quads).toEqual([...b.back, ...b.front])
    for (const q of quads) {
      for (const v of [q.x, q.y, ...q.right, ...q.up, ...q.colour, q.alpha]) expect(Number.isFinite(v)).toBe(true)
      expect(q.alpha).toBeLessThanOrEqual(1.5)
    }
  })

  it('puts no halo beside a head it is not sure of', () => {
    const halo = OBJECTS.find(([id]) => id === 'halo')![1]
    const away = scene(0.8, { ...body, facing: 0 })
    halo(away, 1)
    expect([...away.back, ...away.front].every((q) => q.alpha === 0)).toBe(true)
  })

  it.each(OBJECTS.filter(([id]) => id !== 'halo'))('%s: fly free of the person once they have left', (_, draw) => {
    const [here, moved] = [scene(1.2), scene(1.2, { ...body, neck: { x: 0.5, y: 0.6 }, hips: { x: 0.5, y: 0.2 } })]
    draw(here, 1)
    draw(moved, 1)
    expect(moved.back).toEqual(here.back)
    expect(moved.front).toEqual(here.front)
  })
})

describe('swarms', () => {
  it.each(Object.entries(SWARMS))('%s: fill the frame in the middle and are out of it at both ends', (_, draw) => {
    const inFrame = (progress: number) => {
      const s = scene(0)
      draw(s, progress)
      return [...s.back, ...s.front].filter((q) => q.x > 0 && q.x < 9 / 16 && q.y > 0 && q.y < 1).length
    }
    expect(inFrame(0.5)).toBeGreaterThan(40)
    expect(inFrame(0)).toBeLessThan(4)
    expect(inFrame(1)).toBeLessThan(4)
  })
})

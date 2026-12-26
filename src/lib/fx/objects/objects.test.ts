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
  eyes: [
    { x: 0.265, y: 0.73 },
    { x: 0.295, y: 0.73 },
  ],
  hands: [
    { x: 0.15, y: 0.4 },
    { x: 0.41, y: 0.4 },
  ],
  seen: { eyes: 1, hands: [1, 1] },
}

const scene = (since: number, who: Body | null = body): Scene => ({
  since,
  time: 20 + since,
  beat: 0.3,
  aspect: 9 / 16,
  body: who,
  scale: 0.25,
  tint: null,
  trail: who ? [0, 0.03, 0.06].map((ago) => ({ ago, body: who })) : [],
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

  it('lights only the eyes it can see', () => {
    const eyes = OBJECTS.find(([id]) => id === 'eyes')![1]
    const away = scene(0.8, { ...body, seen: { eyes: 0, hands: [1, 1] } })
    eyes(away, 1)
    expect([...away.back, ...away.front]).toEqual([])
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

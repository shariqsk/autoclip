import { describe, expect, it } from 'vitest'
import { comesBack, cutsAmong, dissolves } from './cuts'
import type { Gray } from './metrics'

const [W, H] = [48, 27]
const frame = (f: (x: number, y: number) => number): Gray => ({
  width: W,
  height: H,
  data: Float32Array.from({ length: W * H }, (_, i) => Math.min(1, Math.max(0, f(i % W, Math.floor(i / W))))),
})
const blob = (cx: number, cy: number, light: number, base: number) =>
  frame((x, y) => base + light * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / 40))
/** Two scenes lit the same: only where things are gives the cut away. */
const left = (k = 0) => blob(14 + k, 13, 0.25, 0.05)
const right = (k = 0) => blob(34 + k, 13, 0.25, 0.05)
const mix = (a: Gray, b: Gray, k: number): Gray => ({ ...a, data: a.data.map((v, i) => v + (b.data[i] - v) * k) })

describe('cuts in footage', () => {
  it('finds the first frame of the new scene, even between two dark scenes lit alike', () => {
    expect(cutsAmong([left(), left(0.2), left(0.4), right(), right(0.2), right(0.4), right(0.6)])).toEqual([3])
    expect(cutsAmong([left(), left(), left(), left(), left(), left(), right()])).toEqual([6])
  })

  it('finds both ends of a scene only a few frames long', () => {
    const face = frame((x, y) => ((x >> 3) + (y >> 3)) % 2)
    expect(cutsAmong([left(), left(), face, face, right(), right(), right()])).toEqual([2, 4])
  })

  it('takes a fast pan for movement', () => {
    expect(cutsAmong(Array.from({ length: 7 }, (_, i) => blob(5 + i * 6, 13, 0.5, 0.05)))).toEqual([])
  })

  it('fences off a zoom from one scene into another, blur and all', () => {
    const wide = (k: number) => frame((x) => 0.5 + 0.5 * Math.sin(x / (2 + k * 3) + k * 4))
    expect(cutsAmong([left(), left(), wide(1), wide(2), wide(3), right(), right()])).toEqual([2, 5])
  })

  it('takes a flash for a flash', () => {
    const white = frame(() => 1)
    const looks = [left(), left(), white, left(), left()]
    expect(comesBack(looks, 2)).toBe(true)
    expect(comesBack(looks, 3)).toBe(true)
    expect(comesBack([left(), left(), right(), right(), right()], 2)).toBe(false)
  })

  it('fences off a dissolve, and not somebody walking across', () => {
    const looks = [left(), left(), mix(left(), right(), 0.33), mix(left(), right(), 0.66), right(), right()]
    expect(dissolves(looks, 0, looks.length, () => false)).toEqual([[1, 4]])
    const walk = Array.from({ length: 8 }, (_, i) => blob(6 + i * 5, 13, 0.5, 0.05))
    expect(dissolves(walk, 0, walk.length, () => false)).toEqual([])
  })
})

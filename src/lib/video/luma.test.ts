import { describe, expect, it } from 'vitest'
import { shrink, turn, type Plane } from './luma'

/** A plane with padding at the end of each row, as decoders hand them over. */
function plane(width: number, height: number, at: (x: number, y: number) => number, fullRange = false): Plane {
  const stride = width + 32
  const offset = 5
  const data = new Uint8Array(offset + stride * height).fill(255)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[offset + y * stride + x] = at(x, y)
  return { data, offset, stride, width, height, fullRange }
}

describe('small brightness pictures', () => {
  it('spreads video levels over 0 to 1', () => {
    const g = shrink(
      plane(192, 108, (x) => (x < 96 ? 16 : 235)),
      96,
      54,
    )
    expect(g.data[0]).toBe(0)
    expect(g.data[95]).toBe(1)
    expect(
      shrink(
        plane(192, 108, () => 51, true),
        96,
        54,
      ).data[0],
    ).toBeCloseTo(0.2)
  })

  it('averages each block, whatever the size of the frame', () => {
    const checks = shrink(
      plane(1920, 1080, (x, y) => ((x + y) % 2 ? 235 : 16)),
      96,
      54,
    )
    expect(checks.data).toHaveLength(96 * 54)
    const small = shrink(
      plane(40, 20, (x) => 16 + x),
      96,
      54,
    )
    expect(small.data.every((v) => v >= 0 && v <= 1)).toBe(true)
    expect(small.data[95]).toBeGreaterThan(small.data[0])
  })

  it('turns pictures clockwise', () => {
    // 1 2 3
    // 4 5 6
    const g = { data: Float32Array.from([1, 2, 3, 4, 5, 6]), width: 3, height: 2 }
    expect(turn(g, 90)).toEqual({ data: Float32Array.from([4, 1, 5, 2, 6, 3]), width: 2, height: 3 })
    expect(turn(g, 180).data).toEqual(Float32Array.from([6, 5, 4, 3, 2, 1]))
    expect(turn(g, 270).data).toEqual(Float32Array.from([3, 6, 2, 5, 1, 4]))
  })
})

import { describe, expect, it } from 'vitest'
import type { SpeedRamp } from '../types'
import { slows, speedAt, watchable } from './speed'

const slowest = (ramp: SpeedRamp) => Math.min(...Array.from({ length: 21 }, (_, i) => speedAt(ramp, i / 20)))

describe('slow motion', () => {
  const ramp: SpeedRamp = { kind: 'velocity', fast: 1.8, slow: 0.3 }

  it('goes as slow as the footage has frames for', () => {
    expect(slowest(watchable(ramp, 60))).toBeCloseTo(0.4, 1)
    expect(slowest(watchable(ramp, 30))).toBeCloseTo(0.67, 1)
    expect(slowest(watchable(ramp, 24))).toBeCloseTo(0.75, 1)
  })

  it('leaves speeds that need no help alone', () => {
    const normal: SpeedRamp = { kind: 'constant', speed: 1 }
    expect(watchable(normal, 24)).toBe(normal)
    expect(slows(normal)).toBe(false)
    expect(slows(ramp)).toBe(true)
  })
})

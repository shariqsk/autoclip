import { describe, expect, it } from 'vitest'
import { bytesPerSecond, chooseRanges, likelyCuts, scout, watchBudget, type FrameSize, type Survey } from './scout'
import { fitWatched, rangeSeconds, withinRanges, type Range } from './watched'

const HOUR = 3600

/** An hour of steady footage, with title cards every ten minutes and whatever `at` adds to a second. */
function hour(at: (second: number) => { bytes?: number; loudness?: number } = () => ({}), sound = true): Survey {
  const seconds = Array.from({ length: HOUR }, (_, s) => s)
  return {
    bytes: seconds.map((s) => at(s).bytes ?? (s % 600 < 10 ? 200 : 60_000 + 25_000 * Math.sin(s * 0.7) * Math.sin(s * 0.013))),
    loudness: seconds.map((s) => (sound ? (at(s).loudness ?? 0.4 + 0.05 * Math.sin(s)) : 0)),
  }
}

const covers = (ranges: Range[], t: number) => ranges.some(([start, end]) => t >= start && t < end)

describe('scouting a long clip', () => {
  const knockouts = [410, 1333, 2222, 3100]
  const fight = hour((s) => {
    const ko = knockouts.find((k) => s >= k && s < k + 12)
    return ko === undefined ? {} : { bytes: s < ko + 2 ? 180_000 : 60_000, loudness: s > ko ? 0.95 : 0.4 }
  })

  it('watches every big moment, with room before and after it', () => {
    const ranges = chooseRanges(scout(fight), HOUR)
    for (const k of knockouts) {
      expect(covers(ranges, k - 3)).toBe(true)
      expect(covers(ranges, k + 2)).toBe(true)
    }
  })

  it('keeps to its budget, in order and without overlaps', () => {
    const ranges = chooseRanges(scout(fight), HOUR)
    expect(rangeSeconds(ranges)).toBeGreaterThan(watchBudget(HOUR) * 0.8)
    expect(rangeSeconds(ranges)).toBeLessThan(watchBudget(HOUR) * 1.1)
    ranges.forEach(([start, end], i) => {
      expect(end).toBeGreaterThan(start)
      if (i) expect(start).toBeGreaterThan(ranges[i - 1][1])
    })
  })

  it('looks at every part of the clip, not only the busiest one', () => {
    const lopsided = hour((s) => (s > 1000 && s < 1600 ? { bytes: 200_000, loudness: 0.8 } : {}))
    const ranges = chooseRanges(scout(lopsided), HOUR)
    for (let part = 0; part < 6; part++) expect(ranges.some(([start]) => start >= part * 600 && start < (part + 1) * 600)).toBe(true)
  })

  it('skips title cards', () => {
    const ranges = chooseRanges(scout(fight), HOUR)
    for (let card = 0; card < HOUR; card += 600) expect(covers(ranges, card + 2)).toBe(false)
  })

  it('goes by the picture alone when there is no sound', () => {
    const silent = hour((s) => (s >= 900 && s < 904 ? { bytes: 220_000 } : {}), false)
    expect(covers(chooseRanges(scout(silent), HOUR), 901)).toBe(true)
  })

  it('watches all of a clip that fits the budget', () => {
    expect(chooseRanges(scout(hour()), 100, 200)).toEqual([[0, 100]])
  })
})

describe('watched ranges', () => {
  const ranges: Range[] = [
    [10, 20],
    [50, 60],
  ]

  it('says which times fall inside', () => {
    expect(withinRanges([5, 10, 19.9, 20, 55, 60], ranges)).toEqual([false, true, true, false, true, false])
  })

  it('fits a shot into the nearest range that holds it', () => {
    expect(fitWatched(ranges, 12, 4)).toBe(12)
    expect(fitWatched(ranges, 18, 4)).toBe(16)
    expect(fitWatched(ranges, 18, 4, 17)).toBe(50)
    expect(fitWatched(ranges, 30, 4)).toBe(50)
    expect(fitWatched(ranges, 58, 11)).toBeNull()
  })
})

describe('reading the index', () => {
  /** Thirty seconds at 30 frames a second, a keyframe every five, with `extra` frames changed. */
  const index = (extra: Record<number, Partial<FrameSize>> = {}): FrameSize[] =>
    Array.from({ length: 900 }, (_, i) => ({
      time: i / 30,
      key: i % 150 === 0,
      bytes: i % 150 === 0 ? 90_000 : 6_000 + (i % 7) * 500,
      ...extra[i],
    }))

  it('finds a new scene from a frame that had to start over, or an early keyframe', () => {
    expect(likelyCuts(index())).toEqual([])
    const key = { key: true, bytes: 85_000 }
    const not = { key: false, bytes: 7_000 }
    // The encoder counts to its next keyframe from the early one.
    const cuts = likelyCuts(index({ 200: { bytes: 70_000 }, 520: key, 600: not, 670: key, 750: not, 820: key }))
    expect(cuts).toEqual([200 / 30, 520 / 30])
  })

  it("doesn't take a busy stretch for a string of cuts", () => {
    const busy = Object.fromEntries(Array.from({ length: 60 }, (_, k) => [300 + k + 1, { bytes: 45_000 }]))
    expect(likelyCuts(index(busy))).toEqual([])
  })

  it('counts only the moving picture, not the keyframes', () => {
    const bytes = bytesPerSecond(index(), 30)
    expect(bytes).toHaveLength(30)
    expect(Math.max(...bytes)).toBeLessThan(300_000)
    expect(bytes[0]).toBeLessThan(bytes[1])
  })
})

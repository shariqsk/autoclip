// Long clips are only watched closely where something is going on (see scout.ts). These helpers answer
// "which parts", so everything that picks footage looks in the same places.

import type { ClipAnalysis } from '../types'

export type Range = [start: number, end: number]

/** The stretches of a clip that were watched closely: all of it, unless it was long. */
export const watchedRanges = (a: Pick<ClipAnalysis, 'duration' | 'watched'>): Range[] => a.watched ?? [[0, a.duration]]

export const rangeSeconds = (ranges: Range[]) => ranges.reduce((sum, [start, end]) => sum + end - start, 0)

/** Seconds of a clip there are to cut from. */
export const watchedSeconds = (a: Pick<ClipAnalysis, 'duration' | 'watched'>) => rangeSeconds(watchedRanges(a))

/** Whether each of these (rising) times falls inside a range. */
export function withinRanges(times: number[], ranges: Range[]): boolean[] {
  let r = 0
  return times.map((t) => {
    while (r < ranges.length && t >= ranges[r][1]) r++
    return r < ranges.length && t >= ranges[r][0]
  })
}

/** Where `length` seconds starting around `from`, and no earlier than `earliest`, fit inside one range. Null when they don't. */
export function fitWatched(ranges: Range[], from: number, length: number, earliest = 0): number | null {
  for (const [start, end] of ranges) {
    if (end <= from) continue
    const at = Math.max(from, start)
    if (at + length <= end) return at
    if (end - length >= Math.max(start, earliest)) return end - length
  }
  return null
}

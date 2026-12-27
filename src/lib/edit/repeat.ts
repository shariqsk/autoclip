// "On repeat": a second or two of footage playing round and round while the song winds up, then a
// slideshow: a run of stills on the beat, one shot that moves, another run. The song decides how long
// the loop is, where the slideshow starts and where every picture changes.

import type { Slot } from './slots'

/** The song's grid under the edit, in seconds from its start. */
export interface Grid {
  beats: number[]
  bars: number[]
  /** Seconds in a beat, and beats in a bar. */
  beat: number
  meter: number
}

export interface RepeatOptions {
  /** How much to stretch every shot: 2 cuts half as often. */
  pace?: number
  /** Whether there's any video to loop. Without one it's slides from the start. */
  moving?: boolean
}

/** Seconds one pass of the loop may last, and what suits it best. */
const PASS = { shortest: 1.1, longest: 2.4, ideal: 1.6 }
/** Much longer than this on one loop and it's stuck, not winding up. */
const LOOP_MAX = 7
/** The quickest a picture can change and still be seen. */
const SLIDE_MIN = 0.36
/** The longest one moving shot is held between the stills. */
const HOLD_MAX = 2.6

const nearest = (xs: number[], t: number) => xs.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a), xs[0] ?? t)

/** Beats in one pass: long enough to watch, and ending as near as it can to a whole number of passes. */
function passBeats(grid: Grid, length: number): number {
  let best = { n: 1, score: -Infinity }
  for (let n = 1; n <= grid.meter * 2; n++) {
    const pass = n * grid.beat
    if (pass < PASS.shortest || pass > PASS.longest) continue
    const passes = length / pass
    const left = Math.abs(passes - Math.round(passes))
    const score = -Math.abs(pass - PASS.ideal) - left + (n % 2 ? 0 : 0.3)
    if (score > best.score) best = { n, score }
  }
  return best.score > -Infinity ? best.n : Math.max(1, Math.round(PASS.ideal / grid.beat))
}

export function onRepeat(slots: Slot[], grid: Grid, { pace = 1, moving = true }: RepeatOptions = {}): Slot[] {
  if (!slots.length || !grid.beats.length) return slots
  const end = slots[slots.length - 1].end
  const drops = slots.filter((s) => s.role === 'hero').map((s) => s.start)
  const drop = drops[0] ?? 0
  const outro = slots.find((s) => s.role === 'outro')
  const last = outro?.start ?? end
  const energyAt = (t: number) => slots.find((s) => t >= s.start - 0.01 && t < s.end - 0.01)?.energy ?? 0.5
  const at = (start: number, to: number, extra: Partial<Slot> & Pick<Slot, 'role' | 'reason'>): Slot => ({
    start,
    end: to,
    energy: energyAt(start),
    sectionStart: false,
    dropStart: false,
    accent: 0,
    ...extra,
  })
  const out: Slot[] = []

  // The loop runs into the drop. When that's a long way off, it hands over on an earlier bar.
  const early = grid.bars.filter((b) => b <= LOOP_MAX)
  const handover = !moving ? 0 : drop <= LOOP_MAX ? drop : early.length ? early[early.length - 1] : LOOP_MAX
  const pass = passBeats(grid, handover) * grid.beat
  if (handover >= pass * 1.5) {
    let start = 0
    while (start < handover - 0.05) {
      let to = nearest(grid.beats, start + pass)
      if (to <= start + 0.05 || handover - to < grid.beat * 0.6) to = handover
      to = Math.min(to, handover)
      const first = start === 0
      const reason = first ? 'On a loop while the song winds up' : 'The same moment again'
      out.push(at(start, to, { role: 'intro', sectionStart: first, loop: first ? 'first' : 'again', reason }))
      start = to
    }
  }

  // The slideshow: a run of stills, one shot that moves, and round again, turning over on bar lines.
  const slide = Math.max(0.5, Math.round(pace * 2) / 2)
  const every = slide * grid.beat < SLIDE_MIN ? slide * 2 : slide
  const halves = every < 1 ? grid.beats.map((b) => b + grid.beat / 2) : []
  const steps = [...new Set([...grid.beats, ...halves, ...drops, last])].sort((a, b) => a - b)
  const on = (t: number) => (t >= last - grid.beat * 0.5 ? last : nearest(steps, t))
  const hold = Math.max(every * 2, Math.min(grid.meter * Math.max(1, pace), Math.floor((HOLD_MAX * Math.max(1, pace)) / grid.beat)))
  let t = out.length ? out[out.length - 1].end : 0
  let shown = 0
  while (t < last - 0.05) {
    const run = Math.max(3, Math.round(grid.meter / every))
    const dropStart = drops.some((d) => Math.abs(d - t) < 0.03)
    if (dropStart) shown = 0
    const holding = shown >= run
    const length = (holding ? hold : every) * grid.beat
    const upcoming = drops.find((d) => d > t + 0.05)
    let to = on(t + length)
    // Two stills short of a bar line reads as a stumble: let the shot that moves run up to it.
    if (holding) {
      const bar = nearest(grid.bars, to)
      if (Math.abs(bar - to) < grid.beat * 1.1 && bar > t + grid.beat * 1.5) to = bar
    }
    if (upcoming !== undefined && to > upcoming - grid.beat * 0.5) to = upcoming
    if (to <= t + 0.05 || last - to < grid.beat * 0.6) to = last
    const still = !holding
    out.push(
      at(t, to, {
        role: dropStart ? 'hero' : t < drop ? 'build' : 'flurry',
        dropStart,
        sectionStart: dropStart || t === 0,
        show: still || !moving ? 'still' : 'moving',
        reason: dropStart
          ? 'The drop, on the best picture there is'
          : still
            ? 'A still, on the beat'
            : 'One held longer, before the next run',
      }),
    )
    shown = still ? shown + 1 : 0
    t = to
  }
  if (outro) out.push({ ...outro, show: moving ? 'moving' : 'still', hit: undefined })
  return out
}

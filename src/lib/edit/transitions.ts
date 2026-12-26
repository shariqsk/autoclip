// Swapping the transitions of a finished edit for the ones you've picked, without moving a cut.

import type { EditPlan, Shot, ShotPhase, TransitionType } from '../types'
import type { StylePreset } from './presets'
import { createRng } from './rng'

/** The transitions you can choose from. Hard cuts are what's left, and panels come with the collage. */
export const PICKABLE: TransitionType[] = [
  'stepout',
  'butterflies',
  'crows',
  'zoom',
  'whip',
  'push',
  'spin',
  'flash',
  'burn',
  'luma',
  'glitch',
  'fade',
  'dip',
]

/** Transitions that didn't earn their place, and what an edit that used one gets now. */
const RETIRED: Record<string, TransitionType> = { slices: 'whip', iris: 'stepout', pixels: 'zoom', liquid: 'luma', shatter: 'glitch' }

/** A saved transition by the name it has today. */
export const currentTransition = (type: string): TransitionType => RETIRED[type] ?? (type as TransitionType)

/** The ones a style uses on its own. */
export function styleTransitions(style: StylePreset): TransitionType[] {
  const used = [style.intro, style.hero, style.flurry, style.ride].flatMap((part) => Object.keys(part.transition))
  return PICKABLE.filter((t) => used.includes(t))
}

/** How often a cut becomes a transition in each part of the arc. Builds and cold opens stay hard cuts. */
const RATE: Partial<Record<ShotPhase, number>> = { intro: 0.8, hero: 1, flurry: 0.45, ride: 0.6, outro: 1 }

/** Transitions that need longer than a whip pan to read, relative to it. */
const LENGTH: Partial<Record<TransitionType, number>> = {
  fade: 1.6,
  burn: 1.8,
  luma: 1.6,
  stepout: 2.4,
  butterflies: 2.4,
  crows: 2.2,
  zoom: 1.3,
  whip: 1.3,
  push: 1.3,
  spin: 1.4,
  panels: 4,
}

/** A transition's length for a cut between two shots, in seconds. */
export function transitionLength(
  type: TransitionType,
  base: number,
  before: Shot | { start: number; end: number },
  after: Shot | { start: number; end: number },
): number {
  if (type === 'cut') return 0
  const shortest = Math.min(before.end - before.start, after.end - after.start)
  return Math.max(0.08, Math.min(base * (LENGTH[type] ?? 1), shortest * (type === 'panels' ? 0.9 : 0.6)))
}

/** Footage this close together in one clip is the same moment: blending into it looks like a glitch. */
const SAME_MOMENT = 3

/** Whether one shot carries straight on from another, near enough, in the same footage. */
export function sameMoment(a: { source: string; at: number }, b: { source: string; at: number }): boolean {
  return a.source === b.source && Math.abs(a.at - b.at) < SAME_MOMENT
}

/** The edit's shots with their transitions drawn from `pool`. Ones set by hand and locked shots stay. */
export function chooseTransitions(plan: EditPlan, pool: TransitionType[]): Shot[] {
  const picks = pool.filter((t) => t !== 'cut')
  const rng = createRng(plan.seed ^ 0x5f3759df)
  const base = Math.min(0.4, 30 / Math.max(40, plan.bpm ?? 120))
  let last: TransitionType | null = null
  return plan.shots.map((shot, i) => {
    // Draw for every shot, used or not, so changing one shot never reshuffles the rest.
    const [roll, choice] = [rng(), rng()]
    if (i === 0 || shot.locked || shot.transition.byHand) return shot
    const before = plan.shots[i - 1]
    const at = (s: Shot) => ({ source: s.clipId, at: s.srcStart })
    if (!picks.length || roll > (RATE[shot.phase ?? 'ride'] ?? 0) || sameMoment(at(before), at(shot)))
      return { ...shot, transition: { type: 'cut', duration: 0 } }
    // The same transition twice running looks like the only one there is.
    const fresh = picks.length > 1 ? picks.filter((t) => t !== last) : picks
    last = fresh[Math.floor(choice * fresh.length)]
    return { ...shot, transition: { type: last, duration: transitionLength(last, base, before, shot) } }
  })
}

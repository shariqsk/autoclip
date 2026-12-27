// Swapping the transitions of a finished edit for the ones you've picked, without moving a cut.

import { UNREAD, type ShotRead } from '../fx/moments'
import type { EditPlan, Hit, Shot, ShotPhase, Transition, TransitionType } from '../types'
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

/** Transitions that no longer exist, and what a saved edit that used one gets now. */
const RETIRED: Record<string, TransitionType> = { slices: 'whip', iris: 'stepout', pixels: 'zoom', liquid: 'luma', shatter: 'glitch' }

/** A saved transition by the name it has today. */
export const currentTransition = (type: string): TransitionType => RETIRED[type] ?? (type as TransitionType)

/** The ones a style uses on its own. */
export function styleTransitions(style: StylePreset): TransitionType[] {
  const used = [style.intro, style.hero, style.flurry, style.ride].flatMap((part) => Object.keys(part.transition))
  return PICKABLE.filter((t) => used.includes(t))
}

/** How often a cut may become a transition in each part of the arc. Builds and cold opens stay hard cuts. */
const RATE: Partial<Record<ShotPhase, number>> = { intro: 0.6, hero: 1, flurry: 0.35, ride: 0.5, outro: 1 }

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

/** What a transition has to go on: the shots either side, and the music where they meet. */
interface Join {
  out: ShotRead
  into: ShotRead
  /** 0–1: how hard the music lands on the cut. */
  hit: number
  /** The edit moves on to another part, or another mood. */
  turn: boolean
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const moving = (v: number) => clamp01((v - 0.1) / 0.4)
const still = (v: number) => clamp01((0.7 - v) / 0.45)
/** Loud enough for something that jumps out of the cut. */
const loud = (hit: number) => 0.3 + 0.7 * hit

/** Why each transition would be there, 0–1. The movement in the pictures carries it, or nothing does. */
const REASONS: Record<Exclude<TransitionType, 'cut' | 'panels'>, (j: Join) => number> = {
  // The frame is thrown the way the shots are already going.
  whip: ({ out, into, hit }) => Math.min(moving(out.movement), moving(into.movement)) * loud(hit),
  push: ({ out, into, hit }) => 0.9 * Math.min(moving(out.movement), moving(into.movement)) * loud(hit),
  spin: ({ out, into, hit }) => Math.min(moving(out.movement), Math.max(into.fits.strike, 0.8 * moving(into.movement))) * loud(hit),
  zoom: ({ out, into, hit }) => Math.max(into.fits.strike, 0.75 * moving(into.movement), 0.6 * out.fits.strike) * loud(hit),
  glitch: ({ out, into, hit }) => Math.max(into.fits.strike, out.fits.strike) * hit,
  // Somebody has to be there to walk out of the shot.
  stepout: ({ out, hit }) => 1.1 * out.person * loud(hit),
  // They leave from someone, and land on someone worth stopping for.
  butterflies: ({ out, into, hit }) => 1.2 * out.person * Math.max(into.fits.stare, into.fits.triumph, into.fits.quiet) * hit,
  crows: ({ out, into, hit }) => 1.2 * out.person * into.fits.stare * hit,
  fade: ({ out, into, turn }) => Math.min(still(out.movement), still(into.movement)) * (turn ? 1 : 0.75),
  luma: ({ out, into, turn }) => still(out.movement) * (0.5 + 0.5 * still(into.movement)) * (turn ? 1 : 0.8),
  dip: ({ out, turn }) => still(out.movement) * (turn ? 1.1 : 0.3),
  // Light floods in when the music does.
  flash: ({ hit, turn }) => hit * (turn ? 1 : 0.4),
  burn: ({ out, hit, turn }) => (turn ? 0.5 + 0.4 * Math.max(hit, still(out.movement)) : 0.35),
}
/** A cut needs at least this much reason to be anything else. */
const ENOUGH = 0.3
/** Strong enough to be used only once in an edit. */
const ONCE: TransitionType[] = ['butterflies', 'crows', 'spin', 'glitch']

export interface TransitionChoice {
  /** The transitions to use. */
  pool: TransitionType[]
  /** Picked by hand: at least one of them shows, on the cut that suits it best. */
  picked?: boolean
  /** Only dress the cuts the plan already gave a transition. */
  planned?: boolean
  /** What's in each shot. Left out, nothing is known about any of them. */
  reads?: ShotRead[]
}

/**
 * The edit's shots with their transitions drawn from `pool`, each where the shots either side and the
 * music give it a reason; every other cut is a hard cut. Ones set by hand and locked shots stay.
 */
export function chooseTransitions(plan: EditPlan, { pool, picked, planned, reads }: TransitionChoice): Shot[] {
  const picks = pool.filter((t) => t in REASONS) as (keyof typeof REASONS)[]
  const rng = createRng(plan.seed ^ 0x5f3759df)
  const base = Math.min(0.4, 30 / Math.max(40, plan.bpm ?? 120))
  const cut: Transition = { type: 'cut', duration: 0 }
  const at = (s: Shot) => ({ source: s.clipId, at: s.srcStart })
  const lately: TransitionType[] = []
  /** The last shot that came in on a transition. */
  let dressed = -1
  let runnerUp: { i: number; type: TransitionType; score: number } | null = null

  const shots = plan.shots.map((shot, i) => {
    // Draw for every shot, used or not, so changing one shot never reshuffles the rest.
    const [roll, ...taste] = [rng(), ...picks.map(() => rng())]
    const own = shot.transition
    if (i === 0 || shot.locked || own.byHand || own.type === 'panels') return shot
    const before = plan.shots[i - 1]
    const phase = shot.phase ?? 'ride'
    if (!picks.length || !(phase in RATE) || sameMoment(at(before), at(shot))) return { ...shot, transition: cut }
    const join: Join = {
      out: reads?.[i - 1] ?? UNREAD,
      into: reads?.[i] ?? UNREAD,
      hit: hitOn(plan.hits, shot.start),
      turn: shot.phase !== before.phase || shot.mood !== before.mood,
    }
    const ranked = picks
      .map((type, k) => ({ type, reason: REASONS[type](join), score: REASONS[type](join) * (0.75 + 0.5 * taste[k]) }))
      .map((p) => (p.type === own.type ? { ...p, score: p.score * 1.4 } : p))
      .filter(
        (p) =>
          !(ONCE.includes(p.type) ? lately : lately.slice(-(Math.min(2, picks.length - 1) || 0))).includes(p.type) || picks.length === 1,
      )
      .sort((a, b) => b.score - a.score)
    const [top] = ranked
    if (top && top.score > (runnerUp?.score ?? 0)) runnerUp = { i, type: top.type, score: top.score }
    const due = planned ? own.type !== 'cut' : roll <= (RATE[phase] ?? 0)
    // One right after another is a blur of effects. A hard cut in between lets the shot be seen; the drop doesn't wait.
    const crowded = dressed === i - 1 && phase !== 'hero'
    if (!due || crowded || !top || top.reason < ENOUGH) return { ...shot, transition: cut }
    lately.push(top.type)
    dressed = i
    return { ...shot, transition: { type: top.type, duration: transitionLength(top.type, base, before, shot) } }
  })
  const best = runnerUp as { i: number; type: TransitionType } | null
  if (picked && !lately.length && best) {
    const { i, type } = best
    shots[i] = { ...shots[i], transition: { type, duration: transitionLength(type, base, shots[i - 1], shots[i]) } }
  }
  return shots
}

/** How hard the music lands on a cut. An edit with no hits marked is an even guess. */
function hitOn(hits: Hit[], t: number): number {
  if (!hits.length) return 0.6
  const on = hits.filter((h) => Math.abs(h.time - t) < 0.06)
  return Math.max(0.2, ...on.map((h) => (h.kind === 'drop' ? 1 : h.strength)))
}

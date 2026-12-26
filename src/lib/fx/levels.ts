// How strong each effect is at one instant: hits fire and die away, the rest hold through the shot and
// breathe with the beat.

import type { Hit, Shot, VfxId } from '../types'
import { VFX, VFX_IDS } from './catalog'

export interface VfxFrame {
  /** 0–1 per effect, in VFX_IDS order. */
  levels: number[]
  /** Seconds since the last hit big enough to set effects off. */
  hitAge: number
  /** 0–1: jumps to one on every beat and falls away. */
  beat: number
  /** Seconds since the shot started, and until it ends. */
  since: number
  left: number
}

export const NO_VFX: VfxFrame = { levels: VFX_IDS.map(() => 0), hitAge: 10, beat: 0, since: 10, left: 10 }

/** How long after a hit its effects can still be on screen. */
export const HIT_TAIL = 0.6
/** How long each hit effect takes to die away; the shader draws the motion from `hitAge`. */
const HIT_LENGTH: Partial<Record<VfxId, number>> = { shockwave: 0.55, burst: 0.3, bulge: 0.35 }
/** Hits quieter than this only move the camera. */
const LOUD_ENOUGH = 0.55

/** Effects tied to the person come and go this fast around a cut, in seconds. */
const APPEAR = 0.16
const LEAVE = 0.1

const NEEDS = VFX_IDS.map((id) => VFX[id].needs)

/**
 * `hits` are the ones at or shortly before `t`, oldest first; `shot` is the one on screen,
 * and `clear` the times it has the frame to itself: nobody can be cut out mid-transition, so what's
 * tied to the person arrives after one and leaves before the next.
 */
export function vfxAt(shot: Shot, hits: Hit[], t: number, clear: [number, number] = [shot.start, shot.end]): VfxFrame {
  let hitAge = Infinity
  let power = 0
  let beat = 0
  for (const h of hits) {
    const age = t - h.time
    beat = Math.max(beat, h.strength * Math.exp(-age / 0.16))
    const onCut = Math.abs(h.time - shot.start) < 0.05
    // The opening frame is often the cover: leave it clean.
    if (h.time < 0.05) continue
    if (h.kind !== 'drop' && !((h.kind === 'downbeat' || onCut) && h.strength >= LOUD_ENOUGH)) continue
    // The drop owns the moments after it: a bar line inside its tail doesn't restart the effect.
    if (power === 1 && hitAge < HIT_TAIL && h.kind !== 'drop') continue
    hitAge = age
    power = h.kind === 'drop' ? 1 : 0.7
  }
  const [from, to] = clear
  const arrive = from > shot.start ? Math.min(1, Math.max(0, (t - from) / APPEAR)) : 1
  const leave = to < shot.end ? Math.min(1, Math.max(0, (to - t) / LEAVE)) : 1
  const levels = VFX_IDS.map((id, i) => {
    const amount = shot.vfx?.[id] ?? 0
    if (!amount) return 0
    if (NEEDS[i]) return amount * Math.min(arrive, leave)
    if (VFX[id].trigger === 'hold') return amount
    return hitAge < (HIT_LENGTH[id] ?? HIT_TAIL) ? amount * power : 0
  })
  // The clock starts when the shot can be seen properly, or the best of it happens under a flash.
  return { levels, hitAge: Math.min(10, hitAge), beat: Math.min(1, beat), since: Math.max(0, t - from), left: Math.max(0, to - t) }
}

/** What has to be known about the person: which pixels they are, or where their body is too. */
export interface PersonNeeds {
  matte: boolean
  pose: boolean
}

const needsOf = (on: (i: number) => boolean): PersonNeeds => {
  const pose = NEEDS.some((n, i) => n === 'pose' && on(i))
  return { pose, matte: pose || NEEDS.some((n, i) => n === 'matte' && on(i)) }
}

/** What any shot will need, so the models can be loaded ahead of time. */
export const shotsNeed = (shots: Shot[]) => needsOf((i) => shots.some((s) => (s.vfx?.[VFX_IDS[i]] ?? 0) > 0.01))

/** What this frame needs. */
export const frameNeeds = (frame: VfxFrame) => needsOf((i) => frame.levels[i] > 0.01)

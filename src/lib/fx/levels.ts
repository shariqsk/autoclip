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
}

export const NO_VFX: VfxFrame = { levels: VFX_IDS.map(() => 0), hitAge: 10, beat: 0 }

/** How long after a hit its effects can still be on screen. */
export const HIT_TAIL = 0.6
/** How long each hit effect takes to die away; the shader draws the motion from `hitAge`. */
const HIT_LENGTH: Partial<Record<VfxId, number>> = { impact: 0.13, shockwave: 0.55, burst: 0.3, bulge: 0.35, speedlines: 0.4 }
/** Hits quieter than this only move the camera. */
const LOUD_ENOUGH = 0.55

/** `hits` are the ones at or shortly before `t`, oldest first; `shot` is the one on screen. */
export function vfxAt(shot: Shot, hits: Hit[], t: number): VfxFrame {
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
  const levels = VFX_IDS.map((id) => {
    const amount = shot.vfx?.[id] ?? 0
    if (!amount || VFX[id].trigger === 'hold') return amount
    return hitAge < (HIT_LENGTH[id] ?? HIT_TAIL) ? amount * power : 0
  })
  return { levels, hitAge: Math.min(10, hitAge), beat: Math.min(1, beat) }
}

const MATTE = VFX_IDS.map((id) => !!VFX[id].matte)

/** Whether any shot will need it, so the segmenter can be loaded ahead of time. */
export const shotsNeedMatte = (shots: Shot[]) => shots.some((s) => VFX_IDS.some((id, i) => MATTE[i] && (s.vfx?.[id] ?? 0) > 0.01))

/** Whether this frame needs the person cut out of it. */
export const needsMatte = (frame: VfxFrame) => frame.levels.some((v, i) => MATTE[i] && v > 0.01)

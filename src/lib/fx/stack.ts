// The effect stack: what the style puts on, with your changes over it, spread across the shots. Plans
// keep only what the style and your hand edits decided, so adding or removing an effect never re-cuts
// the edit.

import type { StylePreset } from '../edit/presets'
import type { Mood, Shot, ShotFx, VfxId } from '../types'
import { CORE_FX, VFX, VFX_IDS, type CoreFxId, type EffectId, type EffectLevels, type LookFxId } from './catalog'

const CORE_IDS = Object.keys(CORE_FX) as CoreFxId[]
const isCore = (id: EffectId): id is CoreFxId => id in CORE_FX
const isVfx = (id: EffectId): id is VfxId => id in VFX

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/** How much of an effect a style uses on its own, 0–1. */
export function styleLevel(style: StylePreset, id: EffectId): number {
  if (isVfx(id)) return style.vfx?.[id] ?? 0
  if (!isCore(id)) return style.look[id] ?? 0
  if (id === 'mono') return style.intro.mono
  if (id === 'strobe') return style.build.strobe
  return clamp01(style.fx[id] / CORE_FX[id].max)
}

/** How much of an effect the edit uses: yours if you've set it, the style's if not. */
export function effectLevel(style: StylePreset, levels: EffectLevels, id: EffectId): number {
  return levels[id] ?? styleLevel(style, id)
}

export const lookLevel = (style: StylePreset, levels: EffectLevels, id: LookFxId) => effectLevel(style, levels, id)

/** Moods bring some effects forward: still, posed shots are where an aura burns brightest. */
const MOOD_WEIGHT: Record<Mood, Partial<Record<VfxId, number>>> = {
  low: { aura: 0, embers: 0.3, lightning: 0, speedlines: 0, impact: 0.4, spotlight: 1.2 },
  calm: { aura: 0.6 },
  aura: { aura: 1.6, spotlight: 1.4, embers: 1.2 },
  fight: { spotlight: 0.5 },
  triumph: { embers: 1.3, spotlight: 0.6 },
}

export interface StackOptions {
  style: StylePreset
  levels: EffectLevels
  /** Scales everything at once: 1 is as set. */
  intensity: number
}

function coreFx(shot: Shot, { style, levels, intensity }: StackOptions): ShotFx {
  const fx = { ...shot.fx }
  for (const id of CORE_IDS) {
    const level = levels[id]
    if (level !== undefined) {
      const own = styleLevel(style, id)
      // The plan already placed what the style uses, so scale it; what the style leaves out goes where
      // the effect belongs.
      fx[id] = own > 0 ? ((fx[id] ?? 0) * level) / own : level * CORE_FX[id].max * (CORE_FX[id].phases[shot.phase ?? 'ride'] ?? 0)
    }
    // Black and white is a choice, not an amount of effect.
    if (id === 'mono' || id === 'strobe') continue
    fx[id] = (fx[id] ?? 0) * (id === 'push' ? Math.min(1.5, intensity) : intensity)
  }
  fx.flash = clamp01(fx.flash)
  return fx
}

function vfx(shot: Shot, { style, levels, intensity }: StackOptions): Shot['vfx'] {
  const out: Shot['vfx'] = {}
  for (const id of VFX_IDS) {
    const byHand = shot.vfx?.[id]
    const weight = (VFX[id].phases[shot.phase ?? 'ride'] ?? 0) * (shot.mood ? (MOOD_WEIGHT[shot.mood][id] ?? 1) : 1)
    const level = clamp01(byHand ?? effectLevel(style, levels, id) * weight * intensity)
    if (level > 0.005) out[id] = level
  }
  return out
}

/** The shots with every effect resolved, ready to render. */
export function applyStack(shots: Shot[], opts: StackOptions): Shot[] {
  // A shot whose effects were set by hand keeps them, whatever the stack does.
  return shots.map((shot) => ({ ...shot, fx: shot.fxByHand ? shot.fx : coreFx(shot, opts), vfx: vfx(shot, opts) }))
}

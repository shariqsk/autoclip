// The effect stack: what the pack puts on each shot, with your changes over it. Plans keep only what the
// cut itself decided, so changing the look of an edit never re-cuts it.

import type { StylePreset } from '../edit/presets'
import type { Mood, Shot, ShotFx, VfxId } from '../types'
import { CORE_FX, VFX, VFX_IDS, type CoreFxId, type EffectId, type EffectLevels, type LookFxId } from './catalog'
import { direct, getPack, LONG_ENOUGH, packLevel, type Pack, type PackId } from './packs'

const CORE_IDS = Object.keys(CORE_FX) as CoreFxId[]
const isCore = (id: EffectId): id is CoreFxId => id in CORE_FX

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/** The pack you've picked, or the one that comes with the style (null when that's what is used). */
export type PackChoice = PackId | 'style'

/** What an edit is dressed with. */
export interface Dress {
  style: StylePreset
  pack: PackChoice
  levels: EffectLevels
}

export const packFor = ({ style, pack }: Pick<Dress, 'style' | 'pack'>): Pack => getPack(pack === 'style' ? style.pack : pack)

/** How much of an effect the look has on its own, 0–1. */
export function ownLevel({ style, pack }: Pick<Dress, 'style' | 'pack'>, id: EffectId): number {
  if (pack !== 'style') return packLevel(getPack(pack), id)
  // A style's camera and light are part of how it cuts, so they stay its own.
  if (id === 'mono') return style.intro.mono
  if (id === 'strobe') return style.build.strobe
  if (isCore(id)) return clamp01(style.fx[id] / CORE_FX[id].max)
  if (!(id in VFX)) return style.look[id as LookFxId] ?? 0
  return packLevel(getPack(style.pack), id)
}

/** How much of an effect the edit uses: yours if you've set it, the look's if not. */
export const effectLevel = (dress: Dress, id: EffectId): number => dress.levels[id] ?? ownLevel(dress, id)

/** Moods bring some effects forward: still, posed shots are where an aura burns brightest. */
const MOOD_WEIGHT: Record<Mood, Partial<Record<VfxId, number>>> = {
  low: { aura: 0, embers: 0.3, lightning: 0, spotlight: 1.2, wings: 0, gold: 0, halo: 0.4 },
  calm: { aura: 0.6 },
  aura: { aura: 1.6, spotlight: 1.4, embers: 1.2 },
  fight: { spotlight: 0.5, wings: 0.7, halo: 0.6 },
  triumph: { embers: 1.3, spotlight: 0.6 },
}

export interface StackOptions extends Dress {
  /** Scales everything at once: 1 is as set. */
  intensity: number
}

/**
 * The camera doesn't do the same thing on every shot: it punches in on one, creeps in on the next, holds
 * still, then pulls back. A negative push pulls out.
 */
const CAMERA = [
  { pulse: 1, push: 0.3 },
  { pulse: 0.15, push: 1 },
  { pulse: 0.6, push: 0 },
  { pulse: 0.15, push: -0.9 },
]

function coreFx(shot: Shot, index: number, scene: EffectLevels, { style, pack, levels, intensity }: StackOptions): ShotFx {
  const fx = { ...shot.fx }
  for (const id of CORE_IDS) {
    const { max, phases } = CORE_FX[id]
    const place = level01(phases[shot.phase ?? 'ride'])
    // The cut placed what its style uses. A pack brings its own amounts, but black and white and strobes
    // belong to the cut unless you've said otherwise.
    if (pack !== 'style' && id !== 'mono' && id !== 'strobe') fx[id] = (scene[id] ?? 0) * max * place
    if (pack === 'clean') fx[id] = 0
    const level = levels[id]
    if (level !== undefined) {
      const own = ownLevel({ style, pack }, id)
      fx[id] = own > 0 ? ((fx[id] ?? 0) * level) / own : level * max * place
    }
    // Black and white is a choice, not an amount of effect.
    if (id === 'mono' || id === 'strobe') continue
    fx[id] = (fx[id] ?? 0) * (id === 'push' ? Math.min(1.5, intensity) : intensity)
  }
  fx.flash = clamp01(fx.flash)
  if (shot.phase !== 'hero') {
    const camera = CAMERA[index % CAMERA.length]
    fx.pulse *= camera.pulse
    fx.push *= camera.push
  }
  return fx
}

const level01 = (v: number | undefined) => v ?? 0

function vfx(shot: Shot, scene: EffectLevels, { style, pack, levels, intensity }: StackOptions): Shot['vfx'] {
  const out: Shot['vfx'] = {}
  const short = shot.end - shot.start < LONG_ENOUGH && shot.phase !== 'hero'
  for (const id of VFX_IDS) {
    const byHand = shot.vfx?.[id]
    const own = ownLevel({ style, pack }, id)
    const set = levels[id]
    let level = scene[id] ?? 0
    if (set !== undefined) {
      const mood = shot.mood ? (MOOD_WEIGHT[shot.mood][id] ?? 1) : 1
      // Turning up something the pack has keeps it where the pack put it; something you add goes where
      // it belongs, and not on shots too short for anything to happen in.
      if (own > 0) level *= set / own
      else level = VFX[id].needs && short ? 0 : set * level01(VFX[id].phases[shot.phase ?? 'ride']) * mood
    }
    level = clamp01(byHand ?? level * intensity)
    if (level > 0.005) out[id] = level
  }
  return out
}

/** The shots with every effect resolved, ready to render. */
export function applyStack(shots: Shot[], opts: StackOptions): Shot[] {
  const scenes = direct(shots, packFor(opts))
  // A shot whose effects were set by hand keeps them, whatever the stack does.
  return shots.map((shot, i) => ({
    ...shot,
    fx: shot.fxByHand ? shot.fx : coreFx(shot, i, scenes[i], opts),
    vfx: vfx(shot, scenes[i], opts),
  }))
}

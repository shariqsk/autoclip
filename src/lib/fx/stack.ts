// The effect stack: what the pack puts on each shot, with your changes over it. Plans keep only what the
// cut itself decided, so changing the look of an edit never re-cuts it.

import type { StylePreset } from '../edit/presets'
import type { Hit, Shot, ShotFx, VfxId } from '../types'
import { CORE_FX, VFX, VFX_IDS, type CoreFxId, type EffectId, type EffectLevels, type LookFxId } from './catalog'
import { UNREAD, type ShotRead } from './moments'
import { direct, getPack, packLevel, type Idea, type Pack, type PackId, type Scene } from './packs'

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

export interface StackOptions extends Dress {
  /** Scales everything at once: 1 is as set. */
  intensity: number
  hits: Hit[]
  /** What's in each shot, in order (see moments.ts). Left out, nothing is known about any of them. */
  reads?: ShotRead[]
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

function coreFx(
  shot: Shot,
  index: number,
  scene: EffectLevels,
  { movement }: ShotRead,
  { style, pack, levels, intensity }: StackOptions,
): ShotFx {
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
  // The camera answers what's in front of it: it shakes with a fight, and stays steady on a face.
  fx.shake *= Math.min(1.25, 0.2 + 2 * movement)
  fx.pulse *= Math.min(1.15, 0.6 + movement)
  if (shot.phase !== 'hero') {
    const camera = CAMERA[index % CAMERA.length]
    fx.pulse *= camera.pulse
    fx.push *= camera.push
  }
  return fx
}

const level01 = (v: number | undefined) => v ?? 0

const isVfx = (id: string): id is VfxId => id in VFX

/** An idea with your changes to how strong its effects are. One you've taken the point out of is dropped. */
function tuned(idea: Idea, { style, pack, levels }: Dress): Idea {
  const kept = Object.entries(idea).flatMap(([key, level]) => {
    const id = key as EffectId
    const set = isVfx(id) ? levels[id] : undefined
    const now = set === undefined ? level : (level * set) / (ownLevel({ style, pack }, id) || 1)
    return now > 0 ? [[id, now] as const] : []
  })
  return kept[0]?.[0] === Object.keys(idea)[0] ? Object.fromEntries(kept) : {}
}

/** The pack as you've set it, and the effects you've added that need a moment of their own. */
function brief(opts: Dress): { pack: Pack; asked: Idea[]; air: VfxId[] } {
  const pack = packFor(opts)
  const tune = (idea: Idea) => tuned(idea, opts)
  const added = VFX_IDS.filter((id) => (opts.levels[id] ?? 0) > 0 && !ownLevel(opts, id))
  return {
    pack: {
      ...pack,
      signature: tune(pack.signature),
      ideas: pack.ideas.map(tune),
      close: pack.close && tune(pack.close),
      openings: pack.openings?.map(tune),
    },
    asked: added.filter((id) => VFX[id].suits).map((id) => ({ [id]: opts.levels[id] })),
    air: added.filter((id) => !VFX[id].suits),
  }
}

function vfx(shot: Shot, { levels: base, idea }: Scene, air: VfxId[], opts: StackOptions): Pick<Shot, 'vfx' | 'cue'> {
  const out: Shot['vfx'] = {}
  const ids: VfxId[] = []
  for (const id of VFX_IDS) {
    const byHand = shot.vfx?.[id]
    const own = ownLevel(opts, id)
    let steady = base[id] ?? 0
    if (air.includes(id)) steady = (opts.levels[id] ?? 0) * (VFX[id].phases[shot.phase ?? 'ride'] ?? 0)
    else if (own > 0 && opts.levels[id] !== undefined && !(idea?.levels[id] ?? 0)) steady *= opts.levels[id] / own
    const level = clamp01(byHand ?? Math.max(steady, idea?.levels[id] ?? 0) * opts.intensity)
    if (level <= 0.005) continue
    out[id] = level
    if (byHand === undefined && !steady && VFX[id].trigger !== 'cut') ids.push(id)
  }
  return idea && ids.length ? { vfx: out, cue: { ids, at: idea.at, until: idea.until } } : { vfx: out, cue: undefined }
}

/** An idea can bring some camera with it. A flash only makes sense on the cut it lights. */
function withIdea({ levels, idea }: Scene, shot: Shot): EffectLevels {
  if (!idea) return levels
  const { flash, ...rest } = idea.levels
  return { ...levels, ...rest, ...(flash && Math.abs(idea.at - shot.start) < 0.08 ? { flash } : {}) }
}

/** The shots with every effect resolved, ready to render. */
export function applyStack(shots: Shot[], opts: StackOptions): Shot[] {
  const { pack, asked, air } = brief(opts)
  const reads = opts.reads ?? shots.map(() => UNREAD)
  const scenes = direct(shots, pack, { hits: opts.hits, reads, asked })
  // A shot whose effects were set by hand keeps them, whatever the stack does.
  return shots.map((shot, i) => ({
    ...shot,
    fx: shot.fxByHand ? shot.fx : coreFx(shot, i, withIdea(scenes[i], shot), reads[i], opts),
    ...vfx(shot, scenes[i], air, opts),
  }))
}

// Packs: complete looks, directed across an edit. Each has one colour treatment, one kind of light and
// a small set of ideas that belong together, and it says when each is used. The biggest moment gets the
// signature; the big moments after it take turns with the rest; fast cutting is mostly left alone. An
// effect means something because the shots around it don't have it.

import type { Grade, Shot, TransitionType } from '../types'
import type { EffectId, EffectLevels } from './catalog'

export type PackId = 'metamorphosis' | 'divine' | 'phantom' | 'ignite' | 'neon' | 'bloom' | 'raw' | 'matchday' | 'tape' | 'clean'

export interface Pack {
  id: PackId
  name: string
  note: string
  look: { grade: Grade; grain: number; vignette: number }
  /** The colour its light comes in, when an effect doesn't have a better one of its own. */
  tint?: string
  /** On every shot: the texture of the edit. */
  base: EffectLevels
  /** The first shots, before anything has happened. */
  open?: EffectLevels
  /** The first drop. */
  drop: EffectLevels
  /** Turns for the moments that hold on someone. */
  poses: EffectLevels[]
  /** Turns for the hits in the action. */
  action: EffectLevels[]
  /** The last shot. */
  close?: EffectLevels
  transitions: TransitionType[]
}

export const PACKS: Pack[] = [
  {
    id: 'metamorphosis',
    name: 'Metamorphosis',
    note: 'Violet dusk, a line of light, and butterflies pouring out of the drop',
    look: { grade: 'dusk', grain: 0.06, vignette: 0.35 },
    base: { push: 0.6, glow: 0.3, blur: 0.35, pulse: 0.35, shake: 0.25 },
    drop: { butterflies: 1, outline: 0.75, flash: 0.6 },
    poses: [{ outline: 0.85 }, { galaxy: 1 }, { butterflies: 0.8 }, { clones: 0.9 }],
    action: [{ echo: 0.45 }, { burst: 0.5 }],
    close: { butterflies: 0.9 },
    transitions: ['stepout', 'zoom', 'butterflies', 'luma', 'whip'],
  },
  {
    id: 'divine',
    name: 'Divine',
    note: 'Black and gold: wings, a halo, and someone turning to metal',
    look: { grade: 'onyx', grain: 0.08, vignette: 0.5 },
    tint: '#ffc75c',
    base: { push: 0.7, glow: 0.35, flare: 0.25, pulse: 0.2, shake: 0.2 },
    open: { spotlight: 0.6 },
    drop: { wings: 1, spotlight: 0.5, embers: 0.35, flash: 0.7 },
    poses: [{ halo: 0.9, spotlight: 0.45 }, { gold: 1, spotlight: 0.7 }, { wings: 1 }],
    action: [{ shockwave: 0.5 }, { flare: 0.7 }],
    close: { halo: 0.8, embers: 0.4 },
    transitions: ['stepout', 'flash', 'zoom', 'burn'],
  },
  {
    id: 'phantom',
    name: 'Phantom',
    note: 'Cold and nearly black: crows, burning eyes, a shadow with a face',
    look: { grade: 'onyx', grain: 0.14, vignette: 0.6 },
    base: { push: 0.6, pulse: 0.3, shake: 0.45, blur: 0.3 },
    open: { smoke: 0.4 },
    drop: { shadow: 1, eyes: 1, crows: 1 },
    poses: [{ eyes: 1, spotlight: 0.6 }, { clones: 1 }, { crows: 0.8 }, { shadow: 1, smoke: 0.4 }],
    action: [{ echo: 0.5 }, { eyes: 1 }, { bulge: 0.4 }],
    close: { dust: 1 },
    transitions: ['crows', 'luma', 'stepout', 'whip', 'dip'],
  },
  {
    id: 'ignite',
    name: 'Ignite',
    note: 'Amber light and real heat: fire on their hands, then the whole room',
    look: { grade: 'ember', grain: 0.08, vignette: 0.45 },
    base: { push: 0.5, glow: 0.25, pulse: 0.4, shake: 0.5, blur: 0.3 },
    open: { embers: 0.3 },
    drop: { inferno: 1, fists: 1, flash: 0.5 },
    poses: [{ aura: 0.9, embers: 0.4 }, { inferno: 0.9 }, { eyes: 0.9, embers: 0.5 }],
    action: [{ fists: 1 }, { shockwave: 0.6 }, { embers: 0.7 }],
    close: { dust: 1, embers: 0.4 },
    transitions: ['burn', 'zoom', 'whip', 'stepout'],
  },
  {
    id: 'neon',
    name: 'After dark',
    note: 'Deep blue night, neon tube light, and movement that leaves a trace',
    look: { grade: 'night', grain: 0.07, vignette: 0.4 },
    base: { push: 0.5, glow: 0.45, blur: 0.6, pulse: 0.4, shake: 0.25 },
    drop: { outline: 1, flare: 0.5, burst: 0.4 },
    poses: [{ clones: 0.9 }, { outline: 0.9 }, { galaxy: 0.9, flare: 0.3 }],
    action: [{ echo: 0.6 }, { flare: 0.7 }, { outline: 0.7 }],
    close: { outline: 0.7 },
    transitions: ['zoom', 'spin', 'whip', 'push', 'stepout'],
  },
  {
    id: 'bloom',
    name: 'In bloom',
    note: 'Soft light and drifting blossom, for the ones that should hurt a little',
    look: { grade: 'mist', grain: 0.08, vignette: 0.15 },
    base: { push: 0.8, glow: 0.6, leaks: 0.3, pulse: 0.1 },
    open: { petals: 0.35 },
    drop: { petals: 1, isolate: 0.6 },
    poses: [{ petals: 0.7 }, { halo: 0.5 }, { butterflies: 0.6 }],
    action: [{ petals: 0.4 }, {}],
    close: { petals: 0.9 },
    transitions: ['fade', 'luma', 'stepout', 'flash'],
  },
  {
    id: 'raw',
    name: 'Raw',
    note: 'Colour, cuts and camera. Nothing drawn on top',
    look: { grade: 'onyx', grain: 0.1, vignette: 0.35 },
    base: { push: 0.6, pulse: 0.3, shake: 0.35, blur: 0.3 },
    drop: { flash: 0.4, spotlight: 0.35 },
    poses: [{}, { spotlight: 0.5 }],
    action: [{}],
    transitions: ['stepout', 'zoom', 'whip'],
  },
  {
    id: 'matchday',
    name: 'Matchday',
    note: 'Shots that open out of the dark or out of the floodlights, then snap into focus',
    look: { grade: 'punch', grain: 0.05, vignette: 0.25 },
    base: { push: 0.35, pulse: 0.25, shake: 0.2, blur: 0.3 },
    drop: { floodlight: 1, shake: 0.4 },
    poses: [{ focus: 1 }, { blackout: 0.8 }],
    action: [{ blackout: 1 }, { floodlight: 0.9 }, { focus: 1 }],
    transitions: [],
  },
  {
    id: 'tape',
    name: 'Home video',
    note: 'Found footage: tape colour, leaks of light, memories out of order',
    look: { grade: 'vintage', grain: 0.3, vignette: 0.4 },
    base: { push: 0.4, vhs: 0.4, leaks: 0.45, pulse: 0.15 },
    drop: { flash: 0.6, glow: 0.5 },
    poses: [{ glow: 0.5 }, {}],
    action: [{}],
    transitions: ['flash', 'burn', 'fade', 'dip'],
  },
  {
    id: 'clean',
    name: 'None',
    note: 'Only the cuts',
    look: { grade: 'none', grain: 0, vignette: 0 },
    base: {},
    drop: {},
    poses: [],
    action: [],
    transitions: [],
  },
]

export const getPack = (id: PackId): Pack => PACKS.find((p) => p.id === id) ?? PACKS[0]

/** How strongly a pack uses an effect where it uses it most. */
export function packLevel(pack: Pack, id: EffectId): number {
  return Math.max(0, ...[pack.base, pack.open, pack.drop, pack.close, ...pack.poses, ...pack.action].map((s) => s?.[id] ?? 0))
}

/** A moment needs this long on screen to carry an idea. */
export const LONG_ENOUGH = 0.75
/** The rest before the next one, in seconds. Someone holding the frame is worth less of a wait. */
const REST = { poses: 1.3, action: 1.8 }

/**
 * What a pack puts on each shot, by its place in the arc and what's in it. Every big moment gets a
 * different idea from the last, and the shots between them are left to breathe.
 */
export function direct(shots: Shot[], pack: Pack): EffectLevels[] {
  const turns = { poses: 0, action: 0 }
  let lastAt = -Infinity
  let dropped = false
  return shots.map((shot, i) => {
    const only = (scene: EffectLevels | undefined) => ({ ...pack.base, ...scene })
    const length = shot.end - shot.start
    if (shot.phase === 'hero' && !dropped) {
      dropped = true
      lastAt = shot.end
      return only(pack.drop)
    }
    if (i === shots.length - 1 && dropped) return only(pack.close)
    if (shot.phase === 'tease' || shot.phase === 'build') return only({})
    if (!dropped) return only(shot.mood === 'aura' ? (pack.open ?? pack.poses[0]) : pack.open)
    if (length < LONG_ENOUGH || shot.mood === 'low') return only({})
    // Without a story to say who's posing, the two kinds of moment take turns.
    const posing = shot.mood ? shot.mood !== 'fight' : shot.phase !== 'flurry' || turns.poses <= turns.action
    const kind = shot.phase === 'hero' || posing ? 'poses' : 'action'
    const scenes = pack[kind]
    if (!scenes.length || shot.start - lastAt < REST[kind]) return only({})
    lastAt = shot.end
    return only(scenes[turns[kind]++ % scenes.length])
  })
}

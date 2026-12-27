// Packs: complete looks, directed across an edit. Each has one colour treatment, one kind of light and a
// small set of ideas that belong together. An idea is only used where the footage and the song both call
// for it (see moments.ts), once, with room around it. An effect means something because the shots around
// it don't have it.

import type { Grade, Hit, Shot, TransitionType, VfxId } from '../types'
import { VFX, type EffectId, type EffectLevels } from './catalog'
import { BARELY, momentsOf, type Moment, type Reason, type ShotRead } from './moments'

export type PackId = 'metamorphosis' | 'divine' | 'phantom' | 'ignite' | 'neon' | 'bloom' | 'raw' | 'matchday' | 'tape' | 'clean'

/** Effects that go together. The first is what it's about, and decides what kind of moment it suits. */
export type Idea = EffectLevels

export interface Pack {
  id: PackId
  name: string
  note: string
  look: { grade: Grade; grain: number; vignette: number }
  /** The colour its light comes in, when an effect doesn't have a better one of its own. */
  tint?: string
  /** On every shot: the texture of the edit. */
  base: EffectLevels
  /** What the edit is remembered for: on the drop if that shot suits it, or else the best moment after. */
  signature: Idea
  /** The rest, each for a moment of its own. */
  ideas: Idea[]
  /** The last shot, if it holds on someone. */
  close?: Idea
  /** Ways its shots open from the drop on, taking turns: part of how it cuts, not something that happens in a shot. */
  openings?: EffectLevels[]
  transitions: TransitionType[]
}

export const PACKS: Pack[] = [
  {
    id: 'metamorphosis',
    name: 'Metamorphosis',
    note: 'Violet dusk, a line of light, and butterflies pouring out of the drop',
    look: { grade: 'dusk', grain: 0.06, vignette: 0.35 },
    base: { push: 0.6, glow: 0.3, blur: 0.35, pulse: 0.35, shake: 0.25 },
    signature: { butterflies: 1, outline: 0.75, flash: 0.6 },
    ideas: [{ outline: 0.85 }, { galaxy: 1 }, { clones: 0.9 }, { echo: 0.45 }, { burst: 0.5 }],
    close: { butterflies: 0.9 },
    transitions: ['stepout', 'zoom', 'butterflies', 'luma', 'whip'],
  },
  {
    id: 'divine',
    name: 'Divine',
    note: 'Black and gold: light behind the head, and gold in the air',
    look: { grade: 'onyx', grain: 0.08, vignette: 0.5 },
    tint: '#ffc75c',
    base: { push: 0.7, glow: 0.35, flare: 0.25, pulse: 0.2, shake: 0.2 },
    signature: { halo: 1, spotlight: 0.5, embers: 0.35, flash: 0.5 },
    ideas: [{ petals: 0.8 }, { isolate: 0.8, spotlight: 0.5 }, { shockwave: 0.5 }, { flare: 0.7 }],
    close: { halo: 0.8, embers: 0.4 },
    transitions: ['stepout', 'flash', 'zoom', 'burn'],
  },
  {
    id: 'phantom',
    name: 'Phantom',
    note: 'Cold and nearly black: crows, and copies stepping out of the dark',
    look: { grade: 'onyx', grain: 0.14, vignette: 0.6 },
    base: { push: 0.6, pulse: 0.3, shake: 0.45, blur: 0.3 },
    signature: { crows: 1, isolate: 0.6 },
    ideas: [{ clones: 1 }, { spotlight: 0.8 }, { echo: 0.5 }, { bulge: 0.4 }],
    close: { spotlight: 0.8, isolate: 0.8 },
    transitions: ['crows', 'luma', 'stepout', 'whip', 'dip'],
  },
  {
    id: 'ignite',
    name: 'Ignite',
    note: 'Amber light and real heat, until the whole room is burning',
    look: { grade: 'ember', grain: 0.08, vignette: 0.45 },
    base: { push: 0.5, glow: 0.25, pulse: 0.4, shake: 0.5, blur: 0.3 },
    signature: { inferno: 1, flash: 0.5 },
    ideas: [{ aura: 0.9, embers: 0.4 }, { shockwave: 0.6 }, { embers: 0.7 }],
    close: { embers: 0.8, spotlight: 0.5 },
    transitions: ['burn', 'zoom', 'whip', 'stepout'],
  },
  {
    id: 'neon',
    name: 'After dark',
    note: 'Deep blue night, neon tube light, and movement that leaves a trace',
    look: { grade: 'night', grain: 0.07, vignette: 0.4 },
    base: { push: 0.5, glow: 0.45, blur: 0.6, pulse: 0.4, shake: 0.25 },
    signature: { outline: 1, flare: 0.5, burst: 0.4 },
    ideas: [{ clones: 0.9 }, { galaxy: 0.9, flare: 0.3 }, { echo: 0.6 }, { flare: 0.7 }],
    close: { outline: 0.7 },
    transitions: ['zoom', 'spin', 'whip', 'push', 'stepout'],
  },
  {
    id: 'bloom',
    name: 'In bloom',
    note: 'Soft light and drifting blossom, for the ones that should hurt a little',
    look: { grade: 'mist', grain: 0.08, vignette: 0.15 },
    base: { push: 0.8, glow: 0.6, leaks: 0.3, pulse: 0.1 },
    signature: { petals: 1, isolate: 0.6 },
    ideas: [{ halo: 0.5 }, { butterflies: 0.6 }],
    close: { petals: 0.9 },
    transitions: ['fade', 'luma', 'stepout', 'flash'],
  },
  {
    id: 'raw',
    name: 'Raw',
    note: 'Colour, cuts and camera. Nothing drawn on top',
    look: { grade: 'onyx', grain: 0.1, vignette: 0.35 },
    base: { push: 0.6, pulse: 0.3, shake: 0.35, blur: 0.3 },
    signature: { flash: 0.4, spotlight: 0.35 },
    ideas: [{ spotlight: 0.5 }],
    transitions: ['stepout', 'zoom', 'whip'],
  },
  {
    id: 'matchday',
    name: 'Matchday',
    note: 'Shots that open out of the dark or out of the floodlights, then snap into focus',
    look: { grade: 'punch', grain: 0.05, vignette: 0.25 },
    base: { push: 0.35, pulse: 0.25, shake: 0.2, blur: 0.3 },
    signature: {},
    ideas: [],
    openings: [{ floodlight: 1, shake: 0.4 }, { blackout: 1 }, { floodlight: 0.9 }, { focus: 1 }, { blackout: 0.8 }],
    transitions: [],
  },
  {
    id: 'tape',
    name: 'Home video',
    note: 'Found footage: tape colour, leaks of light, memories out of order',
    look: { grade: 'vintage', grain: 0.3, vignette: 0.4 },
    base: { push: 0.4, vhs: 0.4, leaks: 0.45, pulse: 0.15 },
    signature: { flash: 0.6, glow: 0.5 },
    ideas: [{ glow: 0.5 }],
    transitions: ['flash', 'burn', 'fade', 'dip'],
  },
  {
    id: 'clean',
    name: 'None',
    note: 'Only the cuts',
    look: { grade: 'none', grain: 0, vignette: 0 },
    base: {},
    signature: {},
    ideas: [],
    transitions: [],
  },
]

export const getPack = (id: PackId): Pack => PACKS.find((p) => p.id === id) ?? PACKS[0]

/** How strongly a pack uses an effect where it uses it most. */
export function packLevel(pack: Pack, id: EffectId): number {
  const all = [pack.base, pack.signature, pack.close, ...pack.ideas, ...(pack.openings ?? [])]
  return Math.max(0, ...all.map((s) => s?.[id] ?? 0))
}

/** Seconds of edit there are for each time an effect asked for by hand comes back. */
const AGAIN = 12
/** Seconds from the end of one idea to the start of the next, at least. */
const REST = 3.5
/** Seconds of edit there are, on average, for each idea in it. */
const SPREAD = 5
/** How long one stays before it lets go. */
const STAY = 2.8
/** Being on the drop counts for this much more. */
const BIGGEST = 1.6

const lead = (idea: Idea) => Object.keys(idea)[0] as EffectId | undefined
const isVfx = (id: EffectId): id is VfxId => id in VFX

/** What kinds of moment an idea answers to. Light and camera answer to anything big. */
function suits(idea: Idea): Partial<Record<Reason, number>> {
  const id = lead(idea)
  return (id && isVfx(id) && VFX[id].suits) || { stare: 0.7, strike: 0.7, triumph: 0.7 }
}

/** What goes on one shot: the texture, and an idea if this is its moment. */
export interface Scene {
  levels: EffectLevels
  /** The idea, and when it starts and lets go, in the edit's time. */
  idea?: { levels: EffectLevels; at: number; until: number }
}

export interface Direction {
  hits: Hit[]
  reads: ShotRead[]
  /** Effects added by hand: each gets the best moment there is for it, even if no moment is a great one. */
  asked?: Idea[]
}

/** Put a pack's ideas where the footage and the song call for them. */
export function direct(shots: Shot[], pack: Pack, { hits, reads, asked = [] }: Direction): Scene[] {
  const scenes: Scene[] = shots.map(() => ({ levels: { ...pack.base } }))
  const drop = shots.findIndex((s) => s.phase === 'hero')
  if (pack.openings) {
    let turn = 0
    shots.forEach((s, i) => {
      if (drop >= 0 && i >= drop && s.phase !== 'outro' && s.mood !== 'low')
        Object.assign(scenes[i].levels, pack.openings![turn++ % pack.openings!.length])
    })
  }

  const moments = momentsOf(shots, reads, hits)
  const taken: { at: number; until: number }[] = []
  const place = (idea: Idea, m: Pick<Moment, 'shot' | 'at'>) => {
    const until = Math.min(shots[m.shot].end, m.at + STAY)
    scenes[m.shot].idea = { levels: idea, at: m.at, until }
    taken.push({ at: m.at, until })
  }
  const free = (m: Pick<Moment, 'shot' | 'at'>, rest = REST) =>
    !scenes[m.shot].idea && taken.every((t) => m.at - t.until >= rest || t.at - (m.at + STAY) >= rest)
  const best = (idea: Idea, from: Moment[]) => {
    const fits = suits(idea)
    let top: { m: Moment; score: number } | null = null
    for (const m of from) {
      const score = m.worth * (fits[m.reason] ?? 0) * (m.shot === drop ? BIGGEST : 1)
      if (score > (top?.score ?? 0) && free(m)) top = { m, score }
    }
    return top
  }

  const has = (idea: Idea) => Object.keys(idea).length > 0
  const after = shots.length ? shots[shots.length - 1].end - shots[Math.max(0, drop)].start : 0
  // What you asked for comes first. If nothing in the footage calls for it, it still gets its best chance.
  for (const idea of asked) {
    let placed = 0
    while (placed < Math.max(1, Math.round(after / AGAIN))) {
      const spot = best(idea, moments)
      if (!spot) break
      place(idea, spot.m)
      placed++
    }
    if (!placed) {
      const longest = shots
        .map((s, shot) => ({ shot, at: s.start, length: Math.min(STAY, s.end - s.start) * (0.3 + reads[shot].person), s }))
        .filter(({ s, ...m }) => (drop < 0 || m.shot >= drop) && !scenes[m.shot].idea && s.phase !== 'build')
        .sort((a, b) => b.length - a.length)[0]
      if (longest) place(idea, longest)
    }
  }
  const signature = has(pack.signature) ? best(pack.signature, moments) : null
  if (signature) place(pack.signature, signature.m)

  let left = Math.max(1, Math.round(after / SPREAD)) - taken.length
  const last = shots.length - 1
  const ending =
    pack.close && last > drop && reads[last].person * (1 - reads[last].movement) > 0.35 && shots[last].end - shots[last].start >= 1.1
  if (ending && left > 0 && free({ shot: last, at: shots[last].start })) {
    place(pack.close!, { shot: last, at: shots[last].start })
    left--
  }
  // Each idea is used once, on the moment that wants it most.
  const waiting = pack.ideas.filter(has)
  while (left > 0 && waiting.length) {
    const spots = waiting.map((idea) => ({ idea, spot: best(idea, moments) })).filter((s) => s.spot)
    if (!spots.length) break
    const { idea, spot } = spots.reduce((a, b) => (b.spot!.score > a.spot!.score ? b : a))
    place(idea, spot!.m)
    waiting.splice(waiting.indexOf(idea), 1)
    left--
  }
  // Footage that never quite calls for anything still gets what the pack is known for, where it fits best.
  if (!taken.length && has(pack.signature)) {
    const spot = best(pack.signature, momentsOf(shots, reads, hits, BARELY))
    if (spot) place(pack.signature, spot.m)
  }
  return scenes
}

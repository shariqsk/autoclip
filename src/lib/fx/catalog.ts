// Every effect you can put on an edit, in one list: what it's called, what it does, and which parts of
// the arc it belongs on. The planner, the shader and the Effects panel all read this, so adding an
// effect is one entry here and its few lines of GLSL in render/shader-vfx.ts.

import type { ShotFx, ShotPhase, VfxId } from '../types'

export type EffectGroup = 'hits' | 'subject' | 'air' | 'screen' | 'light'

export const EFFECT_GROUPS: { id: EffectGroup; name: string; note: string }[] = [
  { id: 'hits', name: 'On the hits', note: 'Fire when the music lands' },
  { id: 'subject', name: 'On the person', note: 'Cut out from the background' },
  { id: 'air', name: 'In the air', note: 'Weather, sparks and energy' },
  { id: 'light', name: 'Light and motion', note: 'How the lens sees it' },
  { id: 'screen', name: 'Whole screen', note: 'Change the picture itself' },
]

/** Effects the planner sets per shot (`ShotFx`), and effects that belong to the overall look. */
export type CoreFxId = keyof ShotFx
export type LookFxId = 'glow' | 'leaks' | 'blur'
export type EffectId = VfxId | CoreFxId | LookFxId

/** How strongly an effect shows in each part of the arc. Parts left out don't get it. */
export type PhaseWeights = Partial<Record<ShotPhase, number>>

interface EffectBase {
  name: string
  note: string
  group: EffectGroup
}

export interface Vfx extends EffectBase {
  phases: PhaseWeights
  /** 'hit' fires on drops, bar lines and cuts and dies away; 'hold' stays up for the whole shot. */
  trigger: 'hit' | 'hold'
  /** Needs the person cut out of the frame. */
  matte?: boolean
  /** Its own colour, which the effect colour replaces. */
  tint?: string
}

const EVERYWHERE: PhaseWeights = { tease: 1, intro: 1, build: 1, hero: 1, flurry: 1, ride: 1, outro: 1 }
const LOUD: PhaseWeights = { tease: 0.8, build: 0.5, hero: 1, flurry: 0.8, ride: 0.5 }

export const VFX: Record<VfxId, Vfx> = {
  impact: {
    name: 'Impact frames',
    note: 'A few frames of stark black and white as a hit lands, like anime',
    group: 'hits',
    phases: { tease: 1, hero: 1, flurry: 0.8 },
    trigger: 'hit',
  },
  shockwave: {
    name: 'Shockwave',
    note: 'A ring of bent air bursts out of the hit',
    group: 'hits',
    phases: LOUD,
    trigger: 'hit',
  },
  burst: { name: 'Zoom burst', note: 'The picture streaks out from the centre', group: 'hits', phases: LOUD, trigger: 'hit' },
  bulge: { name: 'Lens punch', note: 'The lens bulges toward you and snaps back', group: 'hits', phases: LOUD, trigger: 'hit' },
  speedlines: {
    name: 'Speed lines',
    note: 'Manga lines racing in from the edges',
    group: 'hits',
    phases: { tease: 1, build: 0.6, hero: 1, flurry: 0.8 },
    trigger: 'hit',
  },
  aura: {
    name: 'Aura',
    note: 'Energy burning around the person',
    group: 'subject',
    phases: { intro: 0.8, build: 0.4, hero: 1, flurry: 0.35, ride: 0.4, outro: 0.8 },
    trigger: 'hold',
    matte: true,
    tint: '#ffb020',
  },
  spotlight: {
    name: 'Spotlight',
    note: 'Everything behind the person falls dark',
    group: 'subject',
    phases: { intro: 1, hero: 0.8, ride: 0.6, outro: 1 },
    trigger: 'hold',
    matte: true,
  },
  isolate: {
    name: 'Colour pop',
    note: 'The person in colour, the rest in black and white',
    group: 'subject',
    phases: EVERYWHERE,
    trigger: 'hold',
    matte: true,
  },
  lightning: {
    name: 'Lightning',
    note: 'Bolts crack down the sides with the beat',
    group: 'air',
    phases: { tease: 0.6, build: 0.7, hero: 1, flurry: 0.6 },
    trigger: 'hold',
    tint: '#8fb8ff',
  },
  embers: {
    name: 'Embers',
    note: 'Sparks drifting up through the shot',
    group: 'air',
    phases: { ...EVERYWHERE, build: 0.7, flurry: 0.7 },
    trigger: 'hold',
    tint: '#ff7a1f',
  },
  smoke: { name: 'Smoke', note: 'Haze rolling along the ground', group: 'air', phases: EVERYWHERE, trigger: 'hold' },
  rain: { name: 'Rain', note: 'Falling hard, lit from behind', group: 'air', phases: EVERYWHERE, trigger: 'hold' },
  echo: {
    name: 'Ghost trails',
    note: 'Fast movement leaves copies of itself behind',
    group: 'light',
    phases: { ...EVERYWHERE, intro: 0.5, outro: 0.5 },
    trigger: 'hold',
  },
  flare: {
    name: 'Anamorphic flare',
    note: 'Bright lights streak across the frame',
    group: 'light',
    phases: EVERYWHERE,
    trigger: 'hold',
    tint: '#5aa0ff',
  },
  vhs: { name: 'VHS', note: 'Tape wobble, colour bleed and scan lines', group: 'screen', phases: EVERYWHERE, trigger: 'hold' },
  halftone: { name: 'Comic', note: 'Printed in ink and dots', group: 'screen', phases: LOUD, trigger: 'hold' },
  duotone: {
    name: 'Blood red',
    note: 'The whole picture in black and one colour',
    group: 'screen',
    phases: { build: 0.8, hero: 1, flurry: 0.5 },
    trigger: 'hold',
    tint: '#ff1420',
  },
  mirror: {
    name: 'Mirror',
    note: 'One half reflected onto the other',
    group: 'screen',
    phases: { build: 1, flurry: 0.7 },
    trigger: 'hold',
  },
}

/** In shader order: an effect's place here is its slot in the shader's level array. */
export const VFX_IDS = Object.keys(VFX) as VfxId[]

export interface CoreFx extends EffectBase {
  /** What full strength means in the shot's own units. */
  max: number
  phases: PhaseWeights
}

export const CORE_FX: Record<CoreFxId, CoreFx> = {
  pulse: {
    name: 'Beat punch',
    note: 'The camera punches in on the beat',
    group: 'hits',
    max: 0.1,
    phases: { ...EVERYWHERE, intro: 0.35, outro: 0.3 },
  },
  shake: {
    name: 'Camera shake',
    note: 'Hits rattle the camera',
    group: 'hits',
    max: 1,
    phases: { tease: 1, build: 0.8, hero: 1, flurry: 1 },
  },
  rgb: { name: 'RGB split', note: 'Colours tear apart on a hit', group: 'hits', max: 1, phases: { tease: 1, hero: 1, flurry: 1 } },
  flash: { name: 'White flash', note: 'A burst of white on the drop', group: 'hits', max: 1, phases: { tease: 0.6, hero: 1 } },
  strobe: { name: 'Strobe', note: 'The build flickers in time', group: 'hits', max: 1, phases: { build: 0.7 } },
  push: { name: 'Slow push', note: 'The camera creeps in through every shot', group: 'light', max: 0.12, phases: EVERYWHERE },
  mono: {
    name: 'Black and white intro',
    note: 'Colour waits for the drop',
    group: 'screen',
    max: 1,
    phases: { tease: 1, intro: 1, build: 1 },
  },
}

export const LOOK_FX: Record<LookFxId, EffectBase> = {
  glow: { name: 'Glow', note: 'Bright parts bloom softly', group: 'light' },
  leaks: { name: 'Light leaks', note: 'Warm light and soft bokeh drift over the picture', group: 'light' },
  blur: { name: 'Motion blur', note: 'Fast movement, punches and whips smear', group: 'light' },
}

export const EFFECTS: Record<EffectId, EffectBase> = { ...CORE_FX, ...VFX, ...LOOK_FX }
export const EFFECT_IDS = Object.keys(EFFECTS) as EffectId[]

/** Levels of any number of effects, 0–1. */
export type EffectLevels = Partial<Record<EffectId, number>>

/** Sets of effects that go together. A pack replaces everything else; `null` levels follow the style. */
export const EFFECT_PACKS: { id: string; name: string; note: string; levels: EffectLevels | null }[] = [
  { id: 'style', name: 'Style', note: "The style's own effects", levels: null },
  { id: 'clean', name: 'Clean', note: 'Nothing but the cuts', levels: {} },
  {
    id: 'aura',
    name: 'Aura farm',
    note: 'Energy, sparks and a dark room',
    levels: { aura: 0.9, spotlight: 0.6, embers: 0.5, push: 0.6, impact: 0.6, flash: 0.7, pulse: 0.4, mono: 1 },
  },
  {
    id: 'anime',
    name: 'Anime',
    note: 'Impact frames and speed lines',
    levels: { impact: 1, speedlines: 0.9, shockwave: 0.6, burst: 0.6, aura: 0.6, shake: 0.8, pulse: 0.7 },
  },
  {
    id: 'storm',
    name: 'Storm',
    note: 'Lightning, rain and smoke',
    levels: { lightning: 0.9, rain: 0.7, smoke: 0.5, shake: 0.5, flash: 0.6, pulse: 0.4, push: 0.4 },
  },
  {
    id: 'villain',
    name: 'Villain',
    note: 'Blood red and closing in',
    levels: { duotone: 0.9, smoke: 0.5, echo: 0.4, shake: 0.6, rgb: 0.4, push: 0.7, pulse: 0.5, impact: 0.5 },
  },
  { id: 'tape', name: 'Old tape', note: 'VHS, trails and colour bleed', levels: { vhs: 0.8, echo: 0.4, rgb: 0.5, pulse: 0.4, flash: 0.4 } },
  {
    id: 'comic',
    name: 'Comic',
    note: 'Ink, dots and impact',
    levels: { halftone: 0.9, impact: 0.8, bulge: 0.6, shockwave: 0.5, pulse: 0.6 },
  },
]

/** The settings a pack stands for. Anything it doesn't name is off, whatever the style does. */
export const packLevels = (pack: { levels: EffectLevels | null }): EffectLevels => {
  const { levels } = pack
  return levels ? Object.fromEntries(EFFECT_IDS.map((id) => [id, levels[id] ?? 0])) : {}
}

/** The pack these settings match exactly, if any. */
export const packOf = (levels: EffectLevels) =>
  EFFECT_PACKS.find((p) => {
    const own = packLevels(p)
    return EFFECT_IDS.every((id) => own[id] === levels[id])
  })

/** Colours for the aura, sparks, lightning and the rest. */
export const EFFECT_COLORS = ['#ffb020', '#ff1420', '#ff4fd8', '#8a4dff', '#2b8cff', '#25e6c0', '#ffffff']

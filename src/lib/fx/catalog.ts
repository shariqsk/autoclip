// Every effect you can put on an edit, in one list: what it's called, what it does, and which parts of
// the arc it belongs on. The planner, the shader and the Effects panel all read this, so adding an
// effect is one entry here and its few lines of GLSL in render/shader-vfx.ts.

import type { ShotFx, ShotPhase, VfxId } from '../types'

export type EffectGroup = 'summon' | 'transform' | 'world' | 'hits' | 'air' | 'screen' | 'light'

export const EFFECT_GROUPS: { id: EffectGroup; name: string; note: string }[] = [
  { id: 'summon', name: 'From the person', note: 'Burst out from behind them and stay with them as they move' },
  { id: 'transform', name: 'Change the person', note: 'What they turn into' },
  { id: 'world', name: 'Change the world', note: 'What is behind them' },
  { id: 'hits', name: 'On the hits', note: 'Fire when the music lands' },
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
  /** Needs the person cut out of the frame, or their shoulders, eyes and hands found as well. */
  needs?: 'matte' | 'pose'
  /** Its own colour, which the effect colour replaces. */
  tint?: string
}

const EVERYWHERE: PhaseWeights = { tease: 1, intro: 1, build: 1, hero: 1, flurry: 1, ride: 1, outro: 1 }
const LOUD: PhaseWeights = { tease: 0.8, build: 0.5, hero: 1, flurry: 0.8, ride: 0.5 }
/** The moments that hold on someone. The build stays plain, so the drop has something to add. */
const POSES: PhaseWeights = { intro: 0.7, hero: 1, flurry: 0.8, ride: 1, outro: 1 }
/** Ways into a shot, for where the cutting is. */
const CUTS: PhaseWeights = { hero: 1, flurry: 1, ride: 0.8 }
/** Too much for every shot: the drop, and the breaths after it. */
const RARE: PhaseWeights = { hero: 1, ride: 0.8, outro: 0.9 }

export const VFX: Record<VfxId, Vfx> = {
  shockwave: {
    name: 'Shockwave',
    note: 'A ring of bent air bursts out of the hit',
    group: 'hits',
    phases: LOUD,
    trigger: 'hit',
  },
  burst: { name: 'Zoom burst', note: 'The picture streaks out from the centre', group: 'hits', phases: LOUD, trigger: 'hit' },
  bulge: { name: 'Lens punch', note: 'The lens bulges toward you and snaps back', group: 'hits', phases: LOUD, trigger: 'hit' },
  butterflies: {
    name: 'Butterflies',
    note: 'Glowing butterflies pour out from behind their back',
    group: 'summon',
    phases: POSES,
    trigger: 'hold',
    needs: 'matte',
    tint: '#338cff',
  },
  wings: {
    name: 'Wings',
    note: 'Feathered wings unfold from their shoulders',
    group: 'summon',
    phases: RARE,
    trigger: 'hold',
    needs: 'pose',
    tint: '#fffaf0',
  },
  crows: {
    name: 'Crows',
    note: 'A murder of crows scatters from behind them',
    group: 'summon',
    phases: POSES,
    trigger: 'hold',
    needs: 'matte',
  },
  petals: {
    name: 'Blossom',
    note: 'Petals caught in a slow whirl around them',
    group: 'summon',
    phases: EVERYWHERE,
    trigger: 'hold',
    needs: 'matte',
    tint: '#ff9ec2',
  },
  halo: {
    name: 'Halo',
    note: 'A ring of light and turning rays behind their head',
    group: 'summon',
    phases: { ...RARE, intro: 0.7 },
    trigger: 'hold',
    needs: 'pose',
    tint: '#ffc75c',
  },
  eyes: {
    name: 'Burning eyes',
    note: 'Their eyes light up and leave trails as they turn',
    group: 'summon',
    phases: EVERYWHERE,
    trigger: 'hold',
    needs: 'pose',
    tint: '#ff1a14',
  },
  fists: {
    name: 'Fists of fire',
    note: 'Their hands burn, and every punch drags the flames along',
    group: 'summon',
    phases: { ...EVERYWHERE, intro: 0.6 },
    trigger: 'hold',
    needs: 'pose',
    tint: '#ff5c0f',
  },
  aura: {
    name: 'Aura',
    note: 'Flames of energy burning around them',
    group: 'transform',
    phases: { intro: 0.8, build: 0.4, hero: 1, flurry: 0.6, ride: 0.7, outro: 0.8 },
    trigger: 'hold',
    needs: 'matte',
    tint: '#ff991a',
  },
  outline: {
    name: 'Neon outline',
    note: 'A line of light runs round them and glows on the wall behind',
    group: 'transform',
    phases: { intro: 0.6, build: 0.5, hero: 1, flurry: 0.8, ride: 0.8, outro: 0.8 },
    trigger: 'hold',
    needs: 'matte',
    tint: '#40a6ff',
  },
  clones: {
    name: 'Shadow clones',
    note: 'Copies of them step out to both sides',
    group: 'transform',
    phases: RARE,
    trigger: 'hold',
    needs: 'matte',
    tint: '#739eff',
  },
  gold: {
    name: 'Gold statue',
    note: 'They turn to polished metal from the ground up',
    group: 'transform',
    phases: RARE,
    trigger: 'hold',
    needs: 'matte',
    tint: '#ffb838',
  },
  shadow: {
    name: 'Shadow form',
    note: 'They go black, with smoke pouring off them',
    group: 'transform',
    phases: { ...RARE, intro: 0.8 },
    trigger: 'hold',
    needs: 'matte',
    tint: '#8c9ed9',
  },
  dust: {
    name: 'Dust',
    note: 'They gather out of burning dust, and blow away at the end',
    group: 'transform',
    phases: { hero: 1, outro: 1 },
    trigger: 'hold',
    needs: 'matte',
    tint: '#ff9e47',
  },
  galaxy: {
    name: 'Galaxy',
    note: 'Deep space opens up behind them',
    group: 'world',
    phases: RARE,
    trigger: 'hold',
    needs: 'matte',
    tint: '#6b3df2',
  },
  inferno: {
    name: 'Inferno',
    note: 'A wall of fire behind them, lighting their edges',
    group: 'world',
    phases: { ...RARE, flurry: 0.6 },
    trigger: 'hold',
    needs: 'matte',
    tint: '#ff5c0d',
  },
  spotlight: {
    name: 'Spotlight',
    note: 'Everything behind the person falls dark',
    group: 'world',
    phases: { intro: 1, hero: 0.8, ride: 0.6, outro: 1 },
    trigger: 'hold',
    needs: 'matte',
  },
  isolate: {
    name: 'Colour pop',
    note: 'The person in colour, the rest in black and white',
    group: 'world',
    phases: EVERYWHERE,
    trigger: 'hold',
    needs: 'matte',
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
  mirror: {
    name: 'Mirror',
    note: 'One half reflected onto the other',
    group: 'screen',
    phases: { build: 1, flurry: 0.7 },
    trigger: 'hold',
  },
  floodlight: {
    name: 'Floodlight',
    note: 'The shot opens blown out and settles into the picture',
    group: 'light',
    phases: CUTS,
    trigger: 'hold',
  },
  blackout: {
    name: 'Blackout',
    note: 'Only the brightest parts show, then the rest comes up out of the dark',
    group: 'light',
    phases: CUTS,
    trigger: 'hold',
  },
  focus: { name: 'Focus snap', note: 'The shot starts soft and snaps sharp', group: 'light', phases: CUTS, trigger: 'hold' },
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

/** Colours for the aura, sparks, lightning and the rest. */
export const EFFECT_COLORS = ['#ffb020', '#ff1420', '#ff4fd8', '#8a4dff', '#2b8cff', '#25e6c0', '#ffffff']

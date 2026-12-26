// Edit styles. Each one is a director's playbook for the whole arc of an edit: how the intro sets the
// mood, how the build tightens, what happens on the drop, how the action is cut after it and how it
// ends. The planner reads these; nothing else is style-specific.

import type { CaptionStyle, FitMode, Grade, SpeedRamp, TitleLook, TransitionType } from '../types'
import type { PackId } from '../fx/packs'

export type BuiltInStyleId = 'hype' | 'rush' | 'phonk' | 'velocity' | 'cinematic' | 'lyric' | 'spotlight' | 'smooth' | 'throwback'

/** How the styles are grouped for picking: by the feeling of the edit. Learned styles are 'mine'. */
export type StyleGroup = 'hype' | 'cinematic' | 'chill' | 'mine'

export const STYLE_GROUPS: { id: StyleGroup; name: string; note: string }[] = [
  { id: 'hype', name: 'Hype', note: 'Hard-hitting, fast, loud' },
  { id: 'cinematic', name: 'Cinematic', note: 'Moody, big titles, room to breathe' },
  { id: 'chill', name: 'Chill', note: 'Easy rhythm, warm, nothing jarring' },
  { id: 'mine', name: 'Yours', note: 'Learned from your edits' },
]
/** Styles learned from the user's own reference edits get ids like `learned-…`. */
export type StyleId = BuiltInStyleId | `learned-${string}`

type Weights = Partial<Record<TransitionType, number>>

export interface StylePreset {
  id: StyleId
  name: string
  /** Where it's listed (learned styles go under 'mine'). */
  group?: StyleGroup
  tagline: string
  /** Good for, in plain words. */
  bestFor: string
  intro: {
    /** Beats per shot before the build. Long holds let the viewer meet the subject. */
    beats: number
    speed: number
    /** 0–1: drain the colour so the drop can bring it back. */
    mono: number
    transition: Weights
  }
  build: {
    /** Bars of build before each drop. */
    bars: number
    /** Shot lengths in beats, in order, filling the build: they speed up into the drop. */
    pattern: number[]
    strobe: number
  }
  hero: {
    beats: number
    speed: SpeedRamp
    transition: Weights
  }
  /** The action after the drop: shot lengths to pick from, landing cuts on the strongest beats. */
  flurry: { bars: number; choices: number[]; transition: Weights }
  /** Between drops, or after the flurry: a steadier ride. */
  ride: { choices: number[]; transition: Weights }
  outro: { beats: number; speed: number; fade: number }
  /** Open with a split-second flash of the action, to hook the scroll. */
  coldOpen: boolean
  /** Cutting on hits in the music: at most one run of hit cuts per this many bars. */
  hitCuts: { everyBars: number }
  /** Transition length in beats. */
  transitionBeats: number
  /** The shortest shot the style ever cuts, in seconds, whatever the tempo (0.4 when not set). */
  minShot?: number
  fx: { pulse: number; shake: number; rgb: number; flash: number; push: number }
  /** Speed ramps on flurry shots long enough to feel them. */
  velocity: boolean
  /** The effects that go with it (see fx/packs.ts). */
  pack: PackId
  look: {
    grade: Grade
    grain: number
    vignette: number
    letterbox: boolean
    /** 0–1 bloom on the bright parts. */
    glow?: number
    /** 0–1 light leaks and bokeh. */
    leaks?: number
    /** 0–1 motion blur on fast movement. */
    blur?: number
    /** How footage that doesn't match the frame's shape is framed (cropped to fill when not set). */
    fit?: FitMode
  }
  captions: CaptionStyle
  /** How the title card moves (slammed in when not set). */
  title?: TitleLook
  /** Put the title behind the people in shot. */
  titleBehind?: boolean
  /** Open on a collage: the first shots arrive in picture-in-picture panels. */
  collage?: boolean
}

export const STYLES: StylePreset[] = [
  {
    id: 'hype',
    group: 'hype',
    name: 'Aura',
    tagline: 'A black-and-white intro, then colour slams in on the big moment',
    bestFor: 'Highlight reels, tributes, sports, anything with a peak',
    intro: { beats: 8, speed: 0.7, mono: 1, transition: { cut: 4, flash: 1, dip: 1 } },
    build: { bars: 2, pattern: [2, 2, 1, 1, 1, 0.5, 0.5], strobe: 0.4 },
    hero: { beats: 4, speed: { kind: 'velocity', fast: 1.6, slow: 0.5 }, transition: { stepout: 4, flash: 3, butterflies: 2 } },
    flurry: { bars: 8, choices: [1, 2, 2], transition: { cut: 8, zoom: 2, stepout: 1, whip: 1 } },
    ride: { choices: [2, 4], transition: { cut: 5, stepout: 2, luma: 1 } },
    outro: { beats: 8, speed: 0.6, fade: 1.2 },
    coldOpen: true,
    hitCuts: { everyBars: 2 },
    transitionBeats: 0.5,
    minShot: 0.4,
    fx: { pulse: 0.07, shake: 0.45, rgb: 0, flash: 0.9, push: 0.05 },
    velocity: false,
    look: { grade: 'dusk', grain: 0.08, vignette: 0.4, letterbox: false, glow: 0.3, blur: 0.35 },
    pack: 'metamorphosis',
    captions: 'impact',
  },
  {
    id: 'rush',
    group: 'hype',
    name: 'Rush',
    tagline: 'Rapid cuts, motion blur and big stacked lyrics',
    bestFor: 'Highlight mixtapes, sports, anything fast',
    intro: { beats: 2, speed: 1, mono: 0, transition: { cut: 3, zoom: 1 } },
    build: { bars: 1, pattern: [1, 1, 0.5, 0.5], strobe: 0.3 },
    hero: { beats: 2, speed: { kind: 'velocity', fast: 1.8, slow: 0.55 }, transition: { zoom: 3, flash: 2 } },
    flurry: { bars: 8, choices: [1, 1, 2], transition: { cut: 8, zoom: 2, whip: 2, push: 2 } },
    ride: { choices: [1, 2], transition: { cut: 5, whip: 2, zoom: 1 } },
    outro: { beats: 4, speed: 0.85, fade: 0.8 },
    coldOpen: true,
    hitCuts: { everyBars: 1 },
    transitionBeats: 0.35,
    minShot: 0.22,
    fx: { pulse: 0.06, shake: 0.5, rgb: 0, flash: 0.5, push: 0.04 },
    velocity: true,
    look: { grade: 'punch', grain: 0.06, vignette: 0.3, letterbox: false, blur: 0.7, glow: 0.15 },
    pack: 'raw',
    captions: 'stack',
    titleBehind: true,
  },
  {
    id: 'phonk',
    group: 'hype',
    name: 'Phonk',
    tagline: 'Cowbell cuts, hard shakes and crows off the drop, all in black and white',
    bestFor: 'Aggressive sports edits, cars, gym',
    intro: { beats: 4, speed: 0.8, mono: 1, transition: { cut: 4, luma: 1 } },
    build: { bars: 2, pattern: [1, 1, 1, 1, 1, 1, 0.5, 0.5, 0.5, 0.5], strobe: 0.6 },
    hero: { beats: 2, speed: { kind: 'velocity', fast: 1.7, slow: 0.55 }, transition: { flash: 4, crows: 3 } },
    flurry: { bars: 8, choices: [1, 1, 2], transition: { cut: 9, glitch: 1, whip: 2, flash: 1 } },
    ride: { choices: [1, 2], transition: { cut: 6, stepout: 1, whip: 1 } },
    outro: { beats: 4, speed: 0.7, fade: 0.8 },
    coldOpen: true,
    hitCuts: { everyBars: 1 },
    transitionBeats: 0.35,
    minShot: 0.22,
    fx: { pulse: 0.09, shake: 1, rgb: 0.25, flash: 1, push: 0.02 },
    velocity: false,
    look: { grade: 'mono', grain: 0.22, vignette: 0.55, letterbox: false },
    pack: 'phantom',
    captions: 'glitch',
  },
  {
    id: 'velocity',
    group: 'hype',
    name: 'Velocity',
    tagline: 'Speed ramps that slow on the hit and rip back up',
    bestFor: 'Skate, dance, cars, anything with motion',
    intro: { beats: 4, speed: 1, mono: 0, transition: { cut: 3, zoom: 2 } },
    build: { bars: 2, pattern: [2, 2, 2, 1, 1], strobe: 0.2 },
    hero: { beats: 4, speed: { kind: 'velocity', fast: 1.8, slow: 0.5 }, transition: { zoom: 4, flash: 2 } },
    flurry: { bars: 8, choices: [2, 2, 4], transition: { cut: 5, zoom: 3, whip: 2, spin: 1, push: 1 } },
    ride: { choices: [2, 4], transition: { cut: 4, zoom: 2, whip: 2 } },
    outro: { beats: 4, speed: 0.8, fade: 0.8 },
    coldOpen: false,
    hitCuts: { everyBars: 2 },
    transitionBeats: 0.5,
    minShot: 0.5,
    fx: { pulse: 0.05, shake: 0.25, rgb: 0, flash: 0.6, push: 0.03 },
    velocity: true,
    look: { grade: 'night', grain: 0.08, vignette: 0.3, letterbox: false },
    pack: 'neon',
    captions: 'pop',
  },
  {
    id: 'cinematic',
    group: 'cinematic',
    name: 'Cinematic',
    tagline: 'Letterbox, slow pushes and a hero shot that breathes',
    bestFor: 'Trailers, retirement tributes, travel films',
    intro: { beats: 8, speed: 0.75, mono: 0.35, transition: { fade: 3, dip: 2, cut: 1 } },
    build: { bars: 2, pattern: [4, 2, 2], strobe: 0 },
    hero: { beats: 8, speed: { kind: 'constant', speed: 0.65 }, transition: { stepout: 3, dip: 2, flash: 1 } },
    flurry: { bars: 8, choices: [2, 4], transition: { cut: 5, fade: 2 } },
    ride: { choices: [4, 8], transition: { cut: 3, fade: 2, luma: 2 } },
    outro: { beats: 8, speed: 0.6, fade: 2 },
    coldOpen: false,
    hitCuts: { everyBars: 4 },
    transitionBeats: 1,
    minShot: 1,
    fx: { pulse: 0.015, shake: 0.08, rgb: 0, flash: 0.35, push: 0.07 },
    velocity: false,
    look: { grade: 'teal-orange', grain: 0.1, vignette: 0.45, letterbox: true },
    pack: 'divine',
    captions: 'clean',
  },
  {
    id: 'lyric',
    group: 'cinematic',
    name: 'Lyric',
    tagline: 'Light leaks, glow and the lyrics written in, word by word',
    bestFor: 'Song edits, tributes, emotional moments',
    intro: { beats: 4, speed: 0.85, mono: 0, transition: { fade: 2, cut: 2 } },
    build: { bars: 1, pattern: [2, 2, 1, 1], strobe: 0 },
    hero: { beats: 4, speed: { kind: 'constant', speed: 0.8 }, transition: { flash: 3, fade: 2 } },
    flurry: { bars: 8, choices: [2, 2, 4], transition: { cut: 5, fade: 2 } },
    ride: { choices: [2, 4], transition: { cut: 4, fade: 1, luma: 2 } },
    outro: { beats: 8, speed: 0.8, fade: 1.5 },
    coldOpen: false,
    hitCuts: { everyBars: 4 },
    transitionBeats: 0.75,
    minShot: 0.8,
    fx: { pulse: 0.02, shake: 0.05, rgb: 0, flash: 0.4, push: 0.06 },
    velocity: false,
    look: { grade: 'mist', grain: 0.08, vignette: 0.4, letterbox: false, leaks: 0.7, glow: 0.45 },
    pack: 'bloom',
    captions: 'subtitle',
    titleBehind: true,
  },
  {
    id: 'spotlight',
    group: 'cinematic',
    name: 'Spotlight',
    tagline: 'Dark and washed out, the whole shot on black, the name behind them',
    bestFor: 'Intros, walkouts, one person in the spotlight',
    intro: { beats: 4, speed: 0.9, mono: 0.6, transition: { cut: 3, luma: 1 } },
    build: { bars: 1, pattern: [2, 1, 1, 1], strobe: 0.2 },
    hero: { beats: 4, speed: { kind: 'constant', speed: 0.7 }, transition: { stepout: 3, flash: 2 } },
    flurry: { bars: 8, choices: [1, 2, 2], transition: { cut: 8, stepout: 1, zoom: 1 } },
    ride: { choices: [2, 4], transition: { cut: 5, stepout: 1 } },
    outro: { beats: 8, speed: 0.8, fade: 1.5 },
    coldOpen: false,
    hitCuts: { everyBars: 2 },
    transitionBeats: 0.4,
    minShot: 0.5,
    fx: { pulse: 0.04, shake: 0.3, rgb: 0, flash: 0.6, push: 0.04 },
    velocity: false,
    look: { grade: 'onyx', grain: 0.12, vignette: 0.6, letterbox: false, fit: 'bars' },
    pack: 'divine',
    captions: 'impact',
    title: 'spread',
    titleBehind: true,
  },
  {
    id: 'smooth',
    group: 'chill',
    name: 'Smooth',
    tagline: 'Opens on a collage, then whip pans and an easy rhythm',
    bestFor: 'Travel, vlogs, day-in-the-life, product reels',
    intro: { beats: 4, speed: 1, mono: 0, transition: { whip: 3, cut: 2 } },
    build: { bars: 1, pattern: [2, 1, 1], strobe: 0 },
    hero: { beats: 4, speed: { kind: 'constant', speed: 1 }, transition: { whip: 3, zoom: 3 } },
    flurry: { bars: 8, choices: [2, 4], transition: { cut: 4, whip: 3, fade: 1 } },
    ride: { choices: [4], transition: { cut: 3, whip: 2, push: 2 } },
    outro: { beats: 4, speed: 0.9, fade: 1 },
    coldOpen: false,
    hitCuts: { everyBars: 2 },
    transitionBeats: 0.5,
    minShot: 0.8,
    fx: { pulse: 0.025, shake: 0, rgb: 0, flash: 0.2, push: 0.05 },
    velocity: false,
    look: { grade: 'warm', grain: 0.04, vignette: 0.2, letterbox: false, glow: 0.15 },
    pack: 'raw',
    captions: 'karaoke',
    collage: true,
  },
  {
    id: 'throwback',
    group: 'chill',
    name: 'Throwback',
    tagline: 'Film grain, warm fades, memories cut slow',
    bestFor: 'Recaps, friends, old footage, birthdays',
    intro: { beats: 8, speed: 0.9, mono: 0.5, transition: { fade: 3, dip: 1 } },
    build: { bars: 1, pattern: [2, 2], strobe: 0 },
    hero: { beats: 4, speed: { kind: 'constant', speed: 1 }, transition: { flash: 3, fade: 2 } },
    flurry: { bars: 8, choices: [2, 4], transition: { cut: 4, fade: 3 } },
    ride: { choices: [4, 8], transition: { fade: 2, dip: 1, burn: 2 } },
    outro: { beats: 8, speed: 0.8, fade: 2 },
    coldOpen: false,
    hitCuts: { everyBars: 4 },
    transitionBeats: 1,
    minShot: 1,
    fx: { pulse: 0.02, shake: 0.1, rgb: 0, flash: 0.5, push: 0.05 },
    velocity: false,
    look: { grade: 'vintage', grain: 0.35, vignette: 0.5, letterbox: false },
    pack: 'tape',
    captions: 'typewriter',
  },
]

// Learned styles live with the user (see state/styles.ts); the planner finds them here.
let learned: StylePreset[] = []

export function setLearnedStyles(list: StylePreset[]) {
  learned = list
}

export function getStyle(id: StyleId): StylePreset {
  return STYLES.find((s) => s.id === id) ?? learned.find((s) => s.id === id) ?? STYLES[0]
}

export const TRANSITION_NAMES: Record<TransitionType, string> = {
  cut: 'Hard cut',
  fade: 'Crossfade',
  flash: 'White flash',
  zoom: 'Zoom punch',
  whip: 'Whip pan',
  glitch: 'Glitch',
  dip: 'Dip to black',
  spin: 'Spin',
  panels: 'Picture in picture',
  push: 'Push up',
  burn: 'Film burn',
  luma: 'Shadow wipe',
  stepout: 'Step out',
  butterflies: 'Butterfly swarm',
  crows: 'Crow swarm',
}

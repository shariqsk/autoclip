// The auto-editor: song analysis + clip analyses + a style → a complete edit plan.

import type { CaptionLine, ContentMix, EditPlan, Hit, Shot, ShotFx, SongAnalysis, SpeedRamp, Transition, TransitionType } from '../types'
import { assignFootage, type AssignableClip, type Assignment, type Flow } from './assign'
import { longestTake } from './nature'
import { getStyle, type StyleId, type StylePreset } from './presets'
import { createRng, weightedPick, type Rng } from './rng'
import { buildHits, buildSlots, type Slot } from './slots'
import { moodFx, moodSpeed, pickStory, tellStory, type StoryChoice } from './story'
import { sameMoment, transitionLength } from './transitions'
import { chooseWindow, type LengthChoice, type SongWindow } from './window'

export interface PlanOptions {
  style: StyleId
  length: LengthChoice
  /** Move through the footage from start to end, or put the strongest moments on the biggest hits. */
  flow: Flow
  /** What the edit is about; 'auto' reads it from the footage and the song. Defaults to the highlights. */
  story?: StoryChoice
  /** 0–1: how adventurous a remix is. */
  variety: number
  seed: number
  /** Force a song range instead of choosing one. */
  window?: SongWindow
  /** Shots from the previous version that the user locked. */
  locked?: Shot[]
  captions?: CaptionLine[]
  /** Cut on standout hits in the music, not only on the beat grid. Defaults to on. */
  hitCuts?: boolean
  /** Stretch every shot by this much: 2 cuts half as often, 0.5 twice as often. Defaults to the style's own pace. */
  pace?: number
  /** How much of each shot type to use (when the footage has been read for them). */
  mix?: ContentMix
  /** Open on a collage of picture-in-picture panels. Defaults to the style's choice. */
  collage?: boolean
  /** Where shots may play slower than life: nowhere, on the drop, or wherever the style likes. */
  slowMotion?: SlowMotion
}

export type SlowMotion = 'off' | 'drop' | 'style'

const FX_SCALE: Record<Slot['role'], number> = { tease: 1, intro: 0.35, build: 0.8, hero: 1, flurry: 1, ride: 0.6, outro: 0.3 }

const NORMAL: SpeedRamp = { kind: 'constant', speed: 1 }

/** One slow moment means something; a slow edit is just slow. By default only the drop gets one. */
function speedFor(slot: Slot, style: StylePreset, beatPeriod: number, slowMotion: SlowMotion): SpeedRamp {
  if (slowMotion === 'off' || slot.take) return NORMAL
  if (slowMotion === 'drop') return slot.role === 'hero' ? style.hero.speed : NORMAL
  const own = moodSpeed(slot)
  if (own) return own
  const beats = (slot.end - slot.start) / beatPeriod
  switch (slot.role) {
    case 'hero':
      return style.hero.speed
    case 'intro':
      return { kind: 'constant', speed: style.intro.speed }
    case 'outro':
      return { kind: 'constant', speed: style.outro.speed }
    case 'flurry':
      if (style.velocity && beats >= 1.9) return { kind: 'velocity', fast: 1.6, slow: 0.55 }
      return { kind: 'constant', speed: 1 }
    default:
      return { kind: 'constant', speed: 1 }
  }
}

function transitionFor(slots: Slot[], i: number, style: StylePreset, beatPeriod: number, rng: Rng): Transition {
  if (i === 0) return { type: 'cut', duration: 0 }
  const slot = slots[i]
  let weights: Partial<Record<TransitionType, number>>
  switch (slot.role) {
    case 'hero':
      weights = style.hero.transition
      break
    case 'intro':
    case 'outro':
      weights = style.intro.transition
      break
    case 'flurry':
      weights = style.flurry.transition
      break
    case 'ride':
      weights = style.ride.transition
      break
    default:
      // Builds and the cold open are hard cuts: the acceleration is the effect.
      weights = { cut: 1 }
  }
  const type: TransitionType = weightedPick(rng, weights)
  // Picture in picture plays out over a couple of beats; the rest are quick.
  const base = type === 'panels' ? beatPeriod / 2 : style.transitionBeats * beatPeriod
  return { type, duration: transitionLength(type, base, slots[i - 1], slot) }
}

function fxFor(slot: Slot, style: StylePreset): ShotFx {
  const k = FX_SCALE[slot.role]
  const loud = slot.role === 'hero' || slot.role === 'flurry' || slot.role === 'build' || slot.role === 'tease'
  return {
    pulse: style.fx.pulse * k,
    shake: loud ? style.fx.shake * k : 0,
    rgb: slot.role === 'hero' || slot.role === 'flurry' || slot.role === 'tease' ? style.fx.rgb * k : 0,
    flash: slot.dropStart ? style.fx.flash : slot.role === 'tease' ? style.fx.flash * 0.6 : slot.hit ? style.fx.flash * 0.25 : 0,
    push: style.fx.push * (loud ? 0.5 : 1),
    // Black and white until the drop brings the colour back.
    mono: slot.role === 'intro' || slot.role === 'build' || slot.role === 'tease' ? style.intro.mono : 0,
    strobe: slot.role === 'build' ? style.build.strobe * (0.3 + 0.7 * (slot.buildProgress ?? 0)) : 0,
  }
}

let shotCounter = 0
const shotId = () => `s${Date.now().toString(36)}${(shotCounter++).toString(36)}`

export function makePlan(song: SongAnalysis, clips: AssignableClip[], opts: PlanOptions): EditPlan {
  const style = getStyle(opts.style)
  const rng = createRng(opts.seed)
  const window = opts.window ?? chooseWindow(song, opts.length)
  const beatPeriod = 60 / Math.max(40, song.bpm)

  const story = opts.story === 'auto' ? pickStory(song, window, clips) : (opts.story ?? 'classic')
  const slots = tellStory(buildSlots(song, window, style, rng, { hitCuts: opts.hitCuts, pace: opts.pace }), story, longestTake(clips))
  const dropAt = slots.find((s) => s.role === 'hero')?.start ?? 0
  const speeds = slots.map((s) => speedFor(s, style, beatPeriod, opts.slowMotion ?? 'drop'))

  // Locked shots keep their footage if their slot still exists.
  const fixed = new Map<number, Assignment>()
  for (const shot of opts.locked ?? []) {
    const i = slots.findIndex((s) => Math.abs(s.start - shot.start) < 0.03)
    if (i >= 0 && clips.some((c) => c.id === shot.clipId)) {
      fixed.set(i, { clipId: shot.clipId, srcStart: shot.srcStart, speed: shot.speed })
      speeds[i] = shot.speed
    }
  }

  const assignments = assignFootage(slots, speeds, clips, rng, {
    flow: story === 'classic' ? opts.flow : 'mood',
    variety: opts.variety,
    fixed,
    mix: opts.mix,
  })
  const lockedByIndex = new Map([...fixed.keys()].map((i) => [i, opts.locked!.find((l) => Math.abs(l.start - slots[i].start) < 0.03)!]))

  const shots: Shot[] = []
  slots.forEach((slot, i) => {
    const a = assignments[i]
    if (!a) return
    const kept = lockedByIndex.get(i)
    shots.push({
      id: kept?.id ?? shotId(),
      clipId: a.clipId,
      start: slot.start,
      end: slot.end,
      srcStart: a.srcStart,
      speed: a.speed,
      transition: kept?.transition ?? transitionFor(slots, i, style, beatPeriod, rng),
      fx: kept?.fx ?? moodFx(fxFor(slot, style), story, slot, dropAt),
      fxByHand: kept?.fxByHand,
      vfx: kept?.vfx,
      reason: slot.reason,
      locked: !!kept,
      energy: slot.energy,
      phase: slot.role,
      mood: slot.mood,
    })
  })

  // A collage opening: the first few shots after the opener each arrive in panels over the last.
  if (opts.collage ?? style.collage) {
    const opening = shots.filter((s, i) => i > 0 && !s.locked && (s.phase === 'intro' || s.phase === 'tease')).slice(0, 3)
    for (const shot of opening) {
      const i = shots.indexOf(shot)
      const shortest = Math.min(shot.end - shot.start, shots[i - 1].end - shots[i - 1].start)
      shot.transition = { type: 'panels', duration: Math.max(0.3, Math.min(beatPeriod * 2, shortest * 0.9)) }
    }
  }

  // A transition into more of the same moment looks like a glitch, not a change of shot: cut instead.
  const clipOf = new Map(clips.map((c) => [c.id, c]))
  const footage = (shot: Shot) => {
    const c = clipOf.get(shot.clipId)
    return { source: c?.source ?? shot.clipId, at: (c?.offset ?? 0) + shot.srcStart }
  }
  for (let i = 1; i < shots.length; i++) {
    // A collage is the exception: panels of two moments from one long clip are still a collage.
    const panels = shots[i].transition.type === 'panels'
    if (!shots[i].locked && !panels && sameMoment(footage(shots[i - 1]), footage(shots[i]))) {
      shots[i].transition = { type: 'cut', duration: 0 }
    }
  }

  return {
    songStart: window.start,
    songEnd: window.end,
    shots,
    hits: markHeroHits(addHitPunches(buildHits(song, window), slots), slots),
    bpm: song.bpm,
    fadeOut: style.outro.fade,
    captions: opts.captions ?? [],
    seed: opts.seed,
    story,
  }
}

/** Each cut on a hit gets its own punch, even off the beat grid. */
function addHitPunches(hits: Hit[], slots: Slot[]): Hit[] {
  for (const s of slots)
    if (s.hit && !hits.some((h) => Math.abs(h.time - s.start) < 0.05)) hits.push({ time: s.start, strength: 0.8, kind: 'beat' })
  return hits.sort((a, b) => a.time - b.time)
}

/** Every hero slot is a drop, even when the song analysis didn't flag one there: punch it like one. */
function markHeroHits(hits: Hit[], slots: Slot[]): Hit[] {
  for (const s of slots.filter((x) => x.role === 'hero')) {
    const h = hits.find((x) => Math.abs(x.time - s.start) < 0.05)
    if (h) {
      h.kind = 'drop'
      h.strength = 1
    } else hits.push({ time: s.start, strength: 1, kind: 'drop' })
  }
  return hits.sort((a, b) => a.time - b.time)
}

export { type SongWindow }

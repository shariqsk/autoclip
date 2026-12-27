// Footage matching: decide which part of which clip fills each slot.
//
// Every slot takes the window of footage that suits it best: loud slots get high-motion moments
// whose peak lands on the accent, calm slots get steadier ones, the drop gets the strongest moment
// of all. A moment is never shown twice while fresh footage remains, a shot never runs across a hard
// cut inside a clip, and it never stops just short of the action it was building to.
//
// In 'story' flow the edit also moves through the footage from start to end: each clip owns a
// stretch of the edit (its share), and the shots walk forward through it. In 'peaks' flow the
// strongest moments go wherever the music hits hardest.

import { CONTENT_KINDS } from '../content/classify'
import type { ClipAnalysis, ClipKind, ContentKind, ContentMix, Mood, SpeedRamp } from '../types'
import { MOODS, moodSeries, type FaceMoods } from './mood'
import { dramaOf, momentStrength } from './nature'
import { fitWatched, watchedRanges, watchedSeconds, withinRanges } from '../video/watched'
import type { Rng } from './rng'
import { footageShares, STILL } from './shares'
import { AFTER_CUT, BEFORE_CUT, cutWithin, scenesOf, STRETCH } from './scenes'
import type { Slot, SlotRole } from './slots'
import { isHeld, slows, sourceDuration, sourceOffset, watchable } from './speed'

export interface AssignableClip {
  id: string
  kind: ClipKind
  analysis: ClipAnalysis
  pin?: 'hero' | 'skip'
  /** The clip this one was cut from, for moments: shots from the same footage are one source. */
  source?: string
  /** Where a moment starts in its source, in seconds, so moments of one clip can't replay each other. */
  offset?: number
  /** The share of the edit you gave this clip, 0–100. Unset: split by how much footage there is. */
  share?: number
  /** 0–1 per analysis sample: one of the main people on screen (see lib/people). */
  star?: number[]
  /** 0–1 per analysis sample: someone you cut on screen. */
  avoid?: number[]
  /** 0–1 per analysis sample: someone else on screen with none of the main people. */
  others?: number[]
  /** Whether the main people were worked out from the footage. Unset: they were chosen by hand. */
  guessed?: boolean
  /** Odds of each shot type per analysis sample (see lib/content). */
  content?: Record<ContentKind, number[]>
  /** The faces along the clip and what they show (see lib/people/expression). */
  faces?: FaceMoods
}

export interface Assignment {
  clipId: string
  srcStart: number
  speed: SpeedRamp
}

export type Flow = 'story' | 'peaks'
/** 'mood' is for edits that tell a story of their own: moments go where they fit it, in any order. */
export type Order = Flow | 'mood'

export interface AssignOptions {
  /** 'story' moves through the footage from start to end; 'peaks' puts the strongest moments on the biggest hits. */
  flow: Order
  /** 0–1: how much randomness a remix adds. */
  variety: number
  /** Slots already decided (locked shots), by slot index. */
  fixed?: Map<number, Assignment>
  /** How much of each shot type to use. */
  mix?: ContentMix
}

// How much each part of the arc wants the main people on screen: the drop is theirs, and the intro is
// where the viewer meets them.
const STAR_WEIGHT: Record<SlotRole, number> = { hero: 2.6, tease: 1.4, intro: 1.8, build: 1.1, flurry: 1.1, ride: 1, outro: 1.4 }

// Which shot types suit each part of the arc, before your mix: b-roll to open, the big moment on the
// drop, action through the build and after it, a celebration to close. Talking heads and text are
// rarely what an edit wants, so they lean out unless you ask for more, or unless they're the footage:
// in a film or a show, people talking is the main event.
const CONTENT_FIT: Record<SlotRole, Partial<Record<ContentKind, number>>> = {
  intro: { broll: 0.7, celebrate: 0.1, finish: -0.2, talk: -0.4, text: -0.6 },
  tease: { finish: 0.6, action: 0.3, talk: -0.6, text: -0.8 },
  build: { action: 0.5, finish: 0.2, broll: 0.1, talk: -0.5, text: -0.8 },
  hero: { finish: 1.2, action: 0.4, celebrate: -0.2, broll: -0.4, talk: -1, text: -1 },
  flurry: { action: 0.6, finish: 0.6, talk: -0.6, text: -0.8 },
  ride: { action: 0.4, broll: 0.2, talk: -0.3, text: -0.6 },
  outro: { celebrate: 0.8, broll: 0.4, talk: -0.2, text: -0.4 },
}
/** How much of what a part of the arc has against talking goes, in footage that's all about people. */
const TALK_FORGIVEN = 0.9
/** What showing someone talking costs a cutaway: the words wouldn't be theirs. */
const LIPS = 1.5
const MIX_WEIGHT = { none: -3, some: 0, more: 1 } as const

// How much movement each part of the arc wants, and the order slots are filled in: the drop gets
// first pick of everything, the cold open gets the next-best flash of action, and so on.
const TARGET_MOTION: Record<SlotRole, number> = { tease: 0.95, intro: 0.22, build: 0.65, hero: 1, flurry: 0.85, ride: 0.55, outro: 0.3 }
/** In footage about people nothing needs to move that much: even the drop is somebody's face. */
const DRAMA_MOTION = 0.3
const PRIORITY: Record<SlotRole, number> = { hero: 6, tease: 4, flurry: 3, build: 2, intro: 1.6, outro: 1.5, ride: 1 }

/**
 * How far main people nobody chose by hand are followed in footage about action. A knockout or a goal is
 * worth showing with nobody's face in it; in footage about people, who's on screen is the point.
 */
const GUESS = 0.4

/** What a shot of someone else costs: a little more than going back in the story, a little less than showing a moment again. */
const STRANGER = 4.5

/** How still or busy each mood wants the picture, and how much a moment that has the mood is worth. */
const MOOD_MOTION: Record<Mood, number> = { low: 0.15, calm: 0.25, aura: 0.12, fight: 0.9, triumph: 0.5 }
const MOOD_WORTH = 1.8
const QUIET: Mood[] = ['low', 'calm', 'aura']

/** What another angle of the take's moment is worth, soon after it in the footage, and how fast that wears off in seconds. */
const REPLAY_WORTH = 1
const REPLAYS_WITHIN = 20
/** What showing the take's own moment again costs, when there may be another angle of it. */
const SAME_ANGLE = 0.6

/** What a still is worth to a slot that wants one, and what it costs one that wants movement. */
const PHOTO_WORTH = { still: 1.6, moving: -3 }
/** Darker than this there's nothing to see. */
const BLACK = 0.03
/** What slowing a shot down to fit its scene costs: only worth it when the alternative is a repeat. */
const STRETCHED = 1
/** What showing a photo again costs, each time, while there may be others. */
const PHOTO_AGAIN = 2.5
/** How much footage a held frame is judged on, and how far from another it has to be to look like a new picture. */
const FRAME = { look: 0.2, apart: 1.5 }

/** How close on the timeline a moment may come back: a replay this soon looks like a glitch. */
const REPLAY_GAP = 3
/** Skipping less than this within one scene reads as a dropped frame, not a cut. */
const JUMP_CUT = 1
/** How far past the end of a shot to look for the action it was building to. */
const PAYOFF = 1.2

/** What a second with nothing going on is worth next to the best one, in how fast a long clip's story passes it. */
const LULL = 0.25

/** Which scene of a clip a time falls in (clips that are already edits have several). */
const sceneOf = (cuts: number[], t: number) => cuts.filter((c) => c <= t + 0.02).length

interface Indexed {
  clip: AssignableClip
  order: number
  dt: number
  /** How strong each moment is (see nature.ts). */
  strength: number[]
  prefix: {
    interest: Float64Array
    motion: Float64Array
    sharp: Float64Array
    bright: Float64Array
    star: Float64Array | null
    avoid: Float64Array | null
    others: Float64Array | null
    content: Record<ContentKind, Float64Array> | null
    mood: Record<Mood, Float64Array> | null
    /** Footage worth showing: not someone else, not someone you cut, not a shot type you ruled out. */
    usable: Float64Array
    /** How far the story moves with each sample: through a long clip, faster where less happens. */
    story: Float64Array
  }
  /** This clip's stretch of the edit, as fractions of it. */
  from: number
  to: number
  uses: number
  /** Seconds on screen so far. */
  screen: number
}

function prefixSum(xs: number[]): Float64Array {
  const p = new Float64Array(xs.length + 1)
  for (let i = 0; i < xs.length; i++) p[i + 1] = p[i] + xs[i]
  return p
}

function index(clips: AssignableClip[], cast: number, mix: ContentMix | undefined, moods: boolean, drama: number): Indexed[] {
  const out = CONTENT_KINDS.filter((k) => mix?.[k] === 'none')
  return clips.map((clip, order) => {
    const a = clip.analysis
    const strength = momentStrength(clip, drama)
    const mood = moods ? moodSeries(clip, drama) : null
    const seen = a.watched && withinRanges(a.times, a.watched)
    const usable = a.times.map((_, i) => {
      if (seen && !seen[i]) return 0
      const people = (1 - (clip.avoid?.[i] ?? 0)) * (1 - cast * (clip.others?.[i] ?? 0))
      const ruledOut = clip.content ? out.reduce((s, k) => s + clip.content![k][i], 0) : 0
      return Math.max(0.02, people * (1 - Math.min(1, ruledOut)))
    })
    return {
      clip,
      order,
      strength,
      dt: a.times.length > 1 ? a.times[1] - a.times[0] : 1,
      prefix: {
        interest: prefixSum(strength),
        motion: prefixSum(a.motion),
        sharp: prefixSum(a.sharpness),
        bright: prefixSum(a.brightness),
        star: clip.star ? prefixSum(clip.star) : null,
        avoid: clip.avoid ? prefixSum(clip.avoid) : null,
        others: clip.others ? prefixSum(clip.others) : null,
        content: clip.content
          ? (Object.fromEntries(CONTENT_KINDS.map((k) => [k, prefixSum(clip.content![k])])) as Record<ContentKind, Float64Array>)
          : null,
        mood: mood && (Object.fromEntries(MOODS.map((m) => [m, prefixSum(mood[m])])) as Record<Mood, Float64Array>),
        usable: prefixSum(usable),
        story: prefixSum(a.watched ? usable.map((u, i) => u * (LULL + strength[i]) ** 2) : usable),
      },
      from: 0,
      to: 1,
      uses: 0,
      screen: 0,
    }
  })
}

function meanOver(p: Float64Array, dt: number, from: number, to: number): number {
  const n = p.length - 1
  const i0 = Math.max(0, Math.min(n - 1, Math.floor(from / dt)))
  const i1 = Math.max(i0 + 1, Math.min(n, Math.ceil(to / dt)))
  return (p[i1] - p[i0]) / (i1 - i0)
}

/** How far through a clip's usable footage a time is, 0–1. */
function progressAt(c: Indexed, t: number): number {
  const p = c.prefix.story
  const n = p.length - 1
  if (c.clip.kind === 'image' || n < 1) return 0.5
  const x = Math.max(0, Math.min(n, t / c.dt))
  const i = Math.min(n - 1, Math.floor(x))
  return (p[i] + (x - i) * (p[i + 1] - p[i])) / p[n]
}

/** The strongest the action gets between two times. */
function peakIn(c: Indexed, from: number, to: number): number {
  const xs = c.strength
  let peak = 0
  for (let i = Math.max(0, Math.ceil(from / c.dt)); i < xs.length && i * c.dt <= to; i++) peak = Math.max(peak, xs[i])
  return peak
}

/** Seconds into the source where the peak of the action should be, so it lands on the slot's accent. */
function alignmentOffset(speed: SpeedRamp, duration: number, accent: number): number {
  // Slow-motion valleys and freeze-frames should hold the peak of the action.
  if (speed.kind === 'velocity') return sourceOffset(speed, duration / 2, duration)
  if (speed.kind === 'ease-in') return sourceOffset(speed, duration * 0.2, duration)
  if (speed.kind === 'freeze') return sourceOffset(speed, duration * speed.at, duration)
  return sourceOffset(speed, accent, duration) + 0.04
}

/** Seconds of the source a shot shows. A held frame counts as a glance at it. */
const footageOf = (speed: SpeedRamp, duration: number) => (isHeld(speed) ? FRAME.look : sourceDuration(speed, duration))

interface Candidate {
  clip: Indexed
  score: number
  srcStart: number
  speed: SpeedRamp
}

/** A stretch with too little movement to be worth seeing slowly, that plays just as well at full speed. */
function dull(c: Indexed, from: number, length: number): boolean {
  const { times, motion, cuts, duration } = c.clip.analysis
  const to = from + length
  const fits = to <= duration - 0.05 && fitWatched(watchedRanges(c.clip.analysis), from, length) === from
  if (c.clip.kind === 'image' || !fits || cutWithin(cuts, from, to) !== undefined) return false
  const here = motion.filter((_, i) => times[i] >= from && times[i] <= to)
  // Playing more of it mustn't stop just short of the action.
  const teases = peakIn(c, to, Math.min(to + PAYOFF, duration)) > peakIn(c, from, to) + 0.05
  return here.length > 0 && Math.max(...here) <= 0.3 && !teases
}

export function assignFootage(
  slots: Slot[],
  speeds: SpeedRamp[],
  clips: AssignableClip[],
  rng: Rng,
  opts: AssignOptions,
): (Assignment | null)[] {
  const result: (Assignment | null)[] = slots.map(() => null)
  const wanted = clips.filter((c) => c.pin !== 'skip')
  // Once you've ruled shot types out, footage nobody has looked at is a weaker pick.
  const filtering = !!opts.mix && Object.values(opts.mix).includes('none') && wanted.some((c) => c.content)
  const drama = dramaOf(wanted)
  // Once it's known who it's about, footage of anyone else is the wrong footage, however good it is.
  const known = wanted.some((c) => c.star?.some((v) => v > 0))
  const cast = !known ? 0 : wanted.some((c) => c.guessed) ? GUESS + (1 - GUESS) * drama : 1
  const all = index(
    wanted,
    cast,
    opts.mix,
    slots.some((s) => s.mood),
    drama,
  )
  const footage = (c: Indexed) => (c.clip.kind === 'image' ? STILL : c.prefix.usable[c.prefix.usable.length - 1] * c.dt)
  const need = slots.reduce((a, s, i) => a + (s.loop === 'again' ? 0 : footageOf(speeds[i], s.end - s.start)), 0)
  const share = footageShares(
    all.map((c) => ({ duration: footage(c), share: c.clip.share })),
    need,
  )
  const pool = all.filter((_, i) => share[i] > 0)
  if (!pool.length) return result
  let at = 0
  for (const c of pool) {
    c.from = at
    at += share[all.indexOf(c)]
    c.to = at
  }

  const story = opts.flow === 'story'
  const budgeted = pool.some((c) => c.clip.share !== undefined)
  const total = slots.length ? slots[slots.length - 1].end : 0
  const fixed = opts.fixed ?? new Map<number, Assignment>()
  // With less footage than music, everything plays a little slower before anything plays twice.
  const have = pool.reduce((a, c) => a + (c.clip.kind === 'image' ? STILL : watchedSeconds(c.clip.analysis)), 0)
  const slow = Math.max(0.85, Math.min(1, have / (need * 1.1)))
  const paced = speeds.map((sp, i) =>
    slow < 1 && sp.kind === 'constant' && !fixed.has(i) && !slots[i].take && !slots[i].loop ? { ...sp, speed: sp.speed * slow } : sp,
  )

  // What's already on screen, by source file and in its time, with the slot each range fills.
  const used = new Map<string, [number, number, number][]>()
  const usedOf = (c: Indexed) => {
    const key = c.clip.source ?? c.clip.id
    if (!used.has(key)) used.set(key, [])
    return used.get(key)!
  }
  const take = (i: number, c: Indexed, a: Assignment) => {
    const dur = slots[i].end - slots[i].start
    const from = a.srcStart + (c.clip.offset ?? 0)
    result[i] = a
    usedOf(c).push([from, from + footageOf(a.speed, dur), i])
    c.uses++
    c.screen += dur
  }
  for (const [i, a] of fixed) {
    const c = pool.find((p) => p.clip.id === a.clipId)
    if (c) take(i, c, a)
    else result[i] = a
  }

  // The drop and the cold open pick first. After that a story is told in order; otherwise the
  // highest-stakes slots keep picking first.
  const lead = (i: number) => slots[i].role === 'hero' || slots[i].role === 'tease' || !!slots[i].take || !!slots[i].loop
  // Everything after a take answers to it, so it's chosen before even the drop.
  const rank = (i: number) =>
    slots[i].take || slots[i].loop
      ? Infinity
      : story && !lead(i)
        ? -i
        : PRIORITY[slots[i].role] + slots[i].energy + (slots[i].show === 'moving' ? 2 : 0)
  const open = slots.map((_, i) => i).filter((i) => !result[i] && slots[i].loop !== 'again')
  open.sort((a, b) => rank(b) - rank(a))

  const sceneKey = (a: Assignment | null | undefined) => {
    if (!a) return null
    const c = pool.find((p) => p.clip.id === a.clipId)
    return c ? `${a.clipId}#${sceneOf(c.clip.analysis.cuts, a.srcStart)}` : a.clipId
  }
  // Where the story has got to: the clip, and the second of it, the last shot ended on.
  let cursor = { order: -1, end: 0, scene: -1 }
  // The take the replays show again: its slot, and where it is in its source.
  let play: { slot: number; source: string; end: number } | null = null

  for (const si of open) {
    const slot = slots[si]
    const dur = slot.end - slot.start
    // A take is an opening by its place, but it's chosen for the action it builds to.
    const part: SlotRole = slot.take ? 'build' : slot.role
    const lively = slot.hit ? 0.75 : TARGET_MOTION[part]
    const target = slot.mood ? MOOD_MOTION[slot.mood] : lively + drama * (Math.min(lively, DRAMA_MOTION) - lively)
    const quiet = !!slot.mood && QUIET.includes(slot.mood)
    const still = slot.show === 'still'
    const neighbours = [result[si - 1], result[si + 1]]
    const neighbourClips = neighbours.map((n) => n?.clipId)
    const neighbourScenes = neighbours.map(sceneKey)
    // A shot cut on a hit wants something happening the moment it starts.
    const action = !quiet && (slot.role === 'hero' || slot.role === 'tease' || slot.role === 'flurry' || !!slot.hit || !!slot.take)
    const calm =
      quiet || ((slot.role === 'intro' || slot.role === 'outro') && !slot.hit && !slot.take && !slot.loop && slot.mood !== 'fight')
    const walk = story && !lead(si)
    // Where in the edit this slot sits, and how much of it the slot covers.
    const here = total > 0 ? (slot.start + slot.end) / 2 / total : 0
    const span = Math.max(0.02, total > 0 ? dur / total : 1)
    let best: Candidate | null = null

    /** What it costs a shot to be out of place in the story: far from its part of the footage, or behind it. */
    const misplaced = (c: Indexed, s: number, len: number) => {
      if (!story || slot.role === 'tease') return 0
      const off = Math.abs(c.from + progressAt(c, s + len / 2) * (c.to - c.from) - here)
      if (!walk) return 0.6 * off
      const behind = c.order < cursor.order || (c.order === cursor.order && s < cursor.end - 0.02)
      return 0.3 * Math.min(9, (off / span) ** 2) + (behind ? 4 : 0)
    }

    for (const c of pool) {
      const a = c.clip.analysis
      const image = c.clip.kind === 'image'
      let speed = image || fixed.has(si) ? paced[si] : watchable(paced[si], a.fps)
      let srcDur = footageOf(speed, dur)
      let base = -(image ? 0.18 : story ? 0 : 0.06) * c.uses
      if (c.clip.pin === 'hero') base += slot.role === 'hero' ? 0.6 : 0.08
      if (!story) {
        if (neighbourClips.includes(c.clip.id)) base -= 0.15
        // Shares you set are a budget: a clip short of its screen time goes first, one past it goes last.
        if (budgeted && total > 0) base += 8 * (c.to - c.from - (c.screen + dur) / total)
      }

      if (image) {
        const wanted = still ? PHOTO_WORTH.still - PHOTO_AGAIN * c.uses : slot.show || slot.loop ? PHOTO_WORTH.moving : 0
        const score =
          base +
          wanted +
          0.38 +
          (1 - Math.abs(0.15 - target)) * 0.25 +
          (calm ? 0.1 : -0.1) +
          rng() * 0.12 * opts.variety -
          misplaced(c, 0, 0)
        if (!best || score > best.score) best = { clip: c, score, srcStart: 0, speed: { kind: 'constant', speed: 1 } }
        continue
      }

      // Too short for this slot at this speed: slow it down to fit, if that's still watchable.
      if (srcDur > a.duration - 0.05) {
        const factor = (a.duration - 0.05) / srcDur
        if (factor < 0.7) continue
        speed = { kind: 'constant', speed: Math.max(0.7, (speed.kind === 'constant' ? speed.speed : 1) * factor) }
        srcDur = sourceDuration(speed, dur)
      }

      const step = Math.max(0.1, c.dt / 2)
      const held = isHeld(speed)
      const align = held ? 0 : alignmentOffset(speed, dur, slot.accent)
      const apart = held ? FRAME.apart : 0
      const shown = usedOf(c)
      const offset = c.clip.offset ?? 0
      const sceneKeys = [0, ...a.cuts].map((_, k) => `${c.clip.id}#${k}`)
      const fit = (k: ContentKind) => {
        if (k === 'talk' && slot.cutaway) return -LIPS
        return (CONTENT_FIT[part][k] ?? 0) * (k === 'talk' ? 1 - TALK_FORGIVEN * drama : 1)
      }
      const weights = CONTENT_KINDS.map((k) => fit(k) + (opts.mix ? MIX_WEIGHT[opts.mix[k]] : 0))
      // The cuts either side of `s`, moved along with it: scanning them all each time adds up.
      let scene = 0
      let next = 0
      for (const [from, to] of scenesOf(a)) {
        // A scene that's nearly long enough can be slowed a touch to last, rather than show another one again.
        const stretched = srcDur > to - from
        if (stretched && (held || srcDur > (to - from) * STRETCH)) continue
        const plays = stretched ? to - from : srcDur
        const ramp: SpeedRamp = stretched ? { kind: 'constant', speed: plays / dur } : speed
        for (let s = from; s + plays <= to; s += step) {
          const e = s + plays
          while (scene < a.cuts.length && a.cuts[scene] <= s + 0.02) scene++
          while (next < a.cuts.length && a.cuts[next] <= s + 0.02) next++
          const interest = meanOver(c.prefix.interest, c.dt, s, e)
          const motion = meanOver(c.prefix.motion, c.dt, s, e)
          const sharp = meanOver(c.prefix.sharp, c.dt, s, e)
          const bright = meanOver(c.prefix.bright, c.dt, s, e)
          // How strong the action is right where the music hits.
          const hitPoint = s + align
          const hitInterest = meanOver(c.prefix.interest, c.dt, hitPoint - c.dt, hitPoint + c.dt)
          // Impact: how much the action jumps at the hit compared with the second before it. A punch
          // landing reads harder than motion that was there all along.
          const impact = Math.max(0, hitInterest - meanOver(c.prefix.interest, c.dt, hitPoint - 1.4, hitPoint - 0.3))

          let score = base - (bright < 0.1 ? 0.35 : bright < 0.18 ? 0.1 : 0)
          // Fading to black, or up from it: the picture's gone before the cut comes.
          const darkest = Math.min(meanOver(c.prefix.bright, c.dt, s, s + c.dt), meanOver(c.prefix.bright, c.dt, e - c.dt, e))
          if (darkest < BLACK && darkest < bright * 0.4) score -= 1
          if (calm) {
            // Intros and outros want steady, crisp shots: faces, walkouts, the crowd, the arena.
            score += 0.32 * (1 - Math.abs(motion - target)) + 0.3 * sharp + 0.12 * interest
          } else {
            score += 0.4 * interest + 0.2 * (1 - Math.abs(motion - target)) + 0.1 * sharp + (action ? 0.6 : 0.2) * hitInterest
            if (slot.take) score += hitInterest
            if (slot.role === 'hero' || slot.role === 'tease' || slot.take) score += 0.9 * impact
            // A still wants a clean frame, not a smear.
            if (held) score += 0.4 * sharp - 0.4 * motion
            // A shot that stops just before the action peaks is a setup with no payoff.
            const sceneEnd = Math.min(a.cuts[next] ?? to, to)
            if (!held) score -= 3 * Math.max(0, peakIn(c, e, Math.min(e + PAYOFF, sceneEnd)) - peakIn(c, s, e))
          }

          // The cast: main people pull the shot their way (hardest on the drop), people you cut push it away.
          if (c.prefix.star) score += cast * STAR_WEIGHT[part] * meanOver(c.prefix.star, c.dt, s, e)
          else if (cast) score -= 0.25 * cast * STAR_WEIGHT[part]
          if (c.prefix.avoid) score -= 1.4 * meanOver(c.prefix.avoid, c.dt, s, e)
          // What kind of shot it is: what this part of the arc wants, and how much of it you asked for.
          if (c.prefix.content) {
            for (let k = 0; k < CONTENT_KINDS.length; k++)
              if (weights[k]) score += weights[k] * meanOver(c.prefix.content[CONTENT_KINDS[k]], c.dt, s, e)
          } else if (filtering) score -= 0.25
          // The story: a moment that feels the way this shot should.
          if (slot.mood && c.prefix.mood) score += MOOD_WORTH * meanOver(c.prefix.mood[slot.mood], c.dt, s, e)
          if (cast && c.prefix.others) score -= STRANGER * cast * meanOver(c.prefix.others, c.dt, s, e)

          if (walk) {
            // Carrying straight on from the last shot is fine; hopping a moment ahead in it is a glitch.
            const skipped = s - cursor.end
            if (c.order === cursor.order && scene === cursor.scene && skipped > 0.05 && skipped < JUMP_CUT) score -= 0.6
          } else if (neighbourScenes.includes(sceneKeys[scene])) score -= 0.6
          // A moment already on screen stays used: any overlap is a repeat the viewer sees, and one a
          // few shots apart is a glitch, not a callback.
          let overlap = 0
          let soon = false
          for (const [u0, u1, j] of shown) {
            // The drop may show the moment the take ended on again: that's what a replay is.
            if (slot.replay && slot.role === 'hero' && j === play?.slot) {
              if (Math.min(e, u1 - offset) > Math.max(s, u0 - offset)) score -= SAME_ANGLE
              continue
            }
            const o = Math.max(0, Math.min(e, u1 - offset + apart) - Math.max(s, u0 - offset - apart)) / plays
            overlap = Math.max(overlap, o)
            if ((o > 0 || Math.abs(s + offset - u0) < 0.8) && Math.abs(si - j) <= REPLAY_GAP) soon = true
          }
          if (slot.replay && play && play.source === (c.clip.source ?? c.clip.id)) {
            const later = s + offset - play.end
            if (later >= 0) score += REPLAY_WORTH * Math.exp(-later / REPLAYS_WITHIN)
          }
          score -= (overlap > 0 ? 4 + overlap : 0) + (soon ? 4 : 0) + misplaced(c, s, plays) + (stretched ? STRETCHED : 0)
          score += rng() * 0.12 * opts.variety
          if (!best || score > best.score) best = { clip: c, score, srcStart: s, speed: ramp }
        }
      }
    }

    if (!best) {
      // Nothing fits (every scene is too short): play one of the longest, slowed down to last.
      const scenes = pool.flatMap((c) => scenesOf(c.clip.analysis).map(([from, to]) => ({ c, from, length: to - from })))
      const freshness = ({ c, from, length }: (typeof scenes)[number]) => {
        const at = from + (c.clip.offset ?? 0)
        return usedOf(c).some(([u0, u1]) => u0 < at + length && u1 > at) ? 0.5 : 1
      }
      const worth = (x: (typeof scenes)[number]) => Math.min(dur, x.length) * freshness(x)
      const { c, from, length } = scenes.reduce((a, b) => (worth(b) > worth(a) ? b : a), scenes[0] ?? { c: pool[0], from: 0, length: 0 })
      best = { clip: c, score: 0, srcStart: from, speed: { kind: 'constant', speed: Math.max(0.25, Math.min(1, length / dur)) } }
    }
    // Nothing much moving: slowing it down would only make it drag.
    if (!fixed.has(si) && slows(best.speed) && dull(best.clip, best.srcStart, dur)) best.speed = { kind: 'constant', speed: 1 }
    take(si, best.clip, { clipId: best.clip.clip.id, srcStart: best.srcStart, speed: best.speed })
    if (slot.take) {
      const { clip } = best.clip
      const start = best.srcStart + (clip.offset ?? 0)
      play = { slot: si, source: clip.source ?? clip.id, end: start + sourceDuration(best.speed, dur) }
    }
    if (walk) {
      const end = best.srcStart + sourceDuration(best.speed, dur)
      cursor = { order: best.clip.order, end, scene: sceneOf(best.clip.clip.analysis.cuts, best.srcStart) }
    }
  }
  // Every pass of a loop plays what the first one did.
  slots.forEach((slot, i) => {
    if (slot.loop === 'again' && !result[i]) result[i] = result[i - 1] && { ...result[i - 1]! }
  })
  return opts.flow === 'peaks' ? inStoryOrder(result, slots, pool, fixed) : result
}

/**
 * Flow: footage is chosen most important slot first, so on its own a montage plays in a jumble
 * (the celebration, then the walkout, then the fight). Editors move forward through the story, so
 * each clip's chosen moments are dealt back out in the order they happen. The drop's hero shot and
 * the cold open keep their moments, and locked shots stay put. A clip whose moments can't be
 * refitted to their new slots (too short, or a cut in the way) keeps the order it had.
 */
export function inStoryOrder(
  result: (Assignment | null)[],
  slots: Slot[],
  pool: { clip: AssignableClip; strength?: number[] }[],
  fixed: Map<number, Assignment>,
): (Assignment | null)[] {
  const out = [...result]
  for (const { clip, strength = clip.analysis.interest } of pool) {
    if (clip.kind === 'image') continue
    const a = clip.analysis
    const idx = out
      .map((_, i) => i)
      .filter((i) => out[i]?.clipId === clip.id && !fixed.has(i) && slots[i].role !== 'hero' && slots[i].role !== 'tease')
    if (idx.length < 2) continue
    const starts = idx.map((i) => out[i]!.srcStart).sort((x, y) => x - y)
    const ranges = watchedRanges(a)
    const crosses = (s: number, len: number) => fitWatched(ranges, s, len) !== s || cutWithin(a.cuts, s, s + len) !== undefined
    const moved: [number, Assignment][] = []
    let ok = true
    let prevEnd = 0
    idx.forEach((i, k) => {
      if (!ok) return
      const need = sourceDuration(out[i]!.speed, slots[i].end - slots[i].start)
      // A moment that was used twice would now play twice in a row: carry on from the last one instead.
      const fit = fitWatched(ranges, Math.min(Math.max(starts[k], prevEnd), a.duration - 0.04 - need), need, prevEnd)
      if (fit === null) {
        ok = false
        return
      }
      let s = fit
      // Stay inside one scene: if a cut falls inside, slide to whichever side of it fits.
      const cut = cutWithin(a.cuts, s, s + need)
      if (cut !== undefined)
        s = cut - s < need / 2 && cut + AFTER_CUT + need <= a.duration - 0.04 ? cut + AFTER_CUT : cut - BEFORE_CUT - need
      // A moment picked for a longer shot can end up cut off just before the action: slide on to it.
      const landing = s + slideToPayoff(a.times, strength, s, need)
      if (landing + need <= a.duration - 0.04 && !crosses(landing, need)) s = landing
      if (s < 0 || crosses(s, need)) ok = false
      else {
        moved.push([i, { ...out[i]!, srcStart: Math.round(s * 1000) / 1000 }])
        prevEnd = s + need
      }
    })
    if (!ok) continue
    // Dealing moments out in order can put a repeat right next to the moment it repeats.
    const trial = [...out]
    for (const [i, x] of moved) trial[i] = x
    if (replaysOf(trial, slots, clip.id) <= replaysOf(out, slots, clip.id)) for (const [i, x] of moved) out[i] = x
  }
  return out
}

/** How far to move a shot that would stop just short of a peak, so the peak lands inside it. */
function slideToPayoff(times: number[], interest: number[], from: number, length: number): number {
  const to = from + length
  let inside = 0
  let ahead = -1
  for (let i = 0; i < times.length && times[i] <= to + PAYOFF; i++) {
    if (times[i] < from) continue
    if (times[i] <= to) inside = Math.max(inside, interest[i])
    else if (ahead < 0 || interest[i] > interest[ahead]) ahead = i
  }
  return ahead >= 0 && interest[ahead] > inside + 0.1 ? times[ahead] - to + length * 0.4 : 0
}

/** Pairs of shots from one clip, a few slots apart, that show some of the same seconds. */
function replaysOf(out: (Assignment | null)[], slots: Slot[], clipId: string): number {
  const range = (i: number) => {
    const a = out[i]!
    return [a.srcStart, a.srcStart + sourceDuration(a.speed, slots[i].end - slots[i].start)]
  }
  let n = 0
  for (let i = 0; i < out.length; i++) {
    if (out[i]?.clipId !== clipId) continue
    const [a0, a1] = range(i)
    for (let j = i + 1; j <= i + REPLAY_GAP && j < out.length; j++) {
      if (out[j]?.clipId !== clipId) continue
      const [b0, b1] = range(j)
      if (Math.min(a1, b1) - Math.max(a0, b0) > 0.05) n++
    }
  }
  return n
}

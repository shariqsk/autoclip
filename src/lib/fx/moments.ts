// When an effect has a reason to be there. The footage says whether one fits and which: somebody holding
// a stare, a strike landing, a celebration, a quiet face. The song says when it lands. A moment needs
// both, so a drop over a shot of nobody stays clean, and so does a great stare that no beat falls on.

import { sourceOffset } from '../edit/speed'
import type { FaceMoods } from '../edit/mood'
import type { ClipAnalysis, ClipKind, ContentKind, Hit, Shot } from '../types'

/** What can be happening in a shot that an effect answers to. */
export type Reason = 'stare' | 'strike' | 'triumph' | 'quiet'
export const REASONS: Reason[] = ['stare', 'strike', 'triumph', 'quiet']

/** What's known about a clip that bears on this. */
export interface Footage {
  kind: ClipKind
  analysis: ClipAnalysis
  /** Faces have been looked for, whether or not any were found. */
  searched: boolean
  faces?: FaceMoods
  content?: Record<ContentKind, number[]>
}

export interface ShotRead {
  /** 0–1: how much of each there is. */
  fits: Record<Reason, number>
  /** 0–1: how much is moving. */
  movement: number
  /** 0–1: how sure it is that somebody is in it, big enough to put something on. */
  person: number
  /** When the action lands, in the edit's time, if that's known. */
  peak: number | null
}

/** A shot nothing is known about yet: anything might fit, nothing fits well. */
export const UNREAD: ShotRead = {
  fits: { stare: 0.5, strike: 0.5, triumph: 0.5, quiet: 0.5 },
  movement: 0.4,
  person: 0.6,
  peak: null,
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const ramp = (from: number, to: number, x: number) => clamp01((x - from) / (to - from))
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)

/** Looks at a shot this many times a second. */
const LOOKS = 10
/** How far before a moment the action counts as what led up to it. */
const LEAD_UP = 0.7

/** What's in a shot, as it plays in the edit. */
export function readShot(shot: Shot, { kind, analysis: a, searched, faces, content }: Footage): ShotRead {
  const length = shot.end - shot.start
  const step = a.times.length > 1 ? a.times[1] - a.times[0] : 1
  const at = (t: number) => Math.min(a.times.length - 1, Math.max(0, Math.round(t / step)))
  const count = Math.max(3, Math.round(length * LOOKS))
  const looks = Array.from({ length: count }, (_, k) => {
    const into = (length * (k + 0.5)) / count
    return { time: shot.start + into, i: at(shot.srcStart + sourceOffset(shot.speed, into, length)) }
  })
  const over = (series: number[] | undefined) => (series ? mean(looks.map(({ i }) => series[i] ?? 0)) : 0)

  const movement = kind === 'image' ? 0 : over(a.motion)
  const still = 1 - ramp(0.25, 0.7, movement)
  const size = over(faces?.size)
  const playing = content ? over(content.action) + over(content.finish) + over(content.celebrate) : 0
  const talk = content ? over(content.talk) + over(content.text) : 0
  // Someone seen from behind has no face to find, so playing counts as someone too. Before anyone has
  // been looked for, it's a guess.
  const person = searched
    ? Math.max(0.2, ramp(0.1, 0.4, size), 0.65 * clamp01(playing))
    : clamp01(UNREAD.person + 0.3 * playing - 0.4 * over(content?.broll))
  const close = faces ? ramp(0.15, 0.6, size) : 0.5
  const feeling = (kind: 'sad' | 'happy' | 'steely') => (faces ? over(faces[kind]) : 0)

  // The instant the action jumps most over what led up to it: the punch, not the scuffle around it.
  let jump = 0
  let peak: number | null = null
  for (const { time, i } of looks) {
    const before = a.interest.slice(Math.max(0, i - Math.ceil(LEAD_UP / step)), i)
    const gain = a.interest[i] - (before.length ? mean(before) : a.interest[i])
    if (gain > jump) [jump, peak] = [gain, time]
  }
  const strongest = Math.max(...looks.map(({ i }) => a.interest[i] ?? 0))
  const busiest = Math.max(...looks.map(({ i }) => a.motion[i] ?? 0))
  const landing = kind === 'image' ? 0 : ramp(0.08, 0.35, jump) * ramp(0.35, 0.75, strongest) * ramp(0.2, 0.55, busiest)

  const watched = clamp01(1 - 0.8 * talk)
  return {
    movement,
    person,
    peak,
    fits: {
      stare: clamp01(person * still * (0.45 + 0.35 * close + 0.45 * feeling('steely') - 0.6 * feeling('happy'))) * watched,
      strike: clamp01(landing * (0.75 + 0.5 * (content ? over(content.finish) + 0.5 * over(content.action) : 0.3))) * watched,
      triumph: clamp01(person * (0.9 * feeling('happy') + 1.1 * (content ? over(content.celebrate) : 0))) * watched,
      quiet: clamp01(person * still * (0.35 + 0.8 * feeling('sad') + 0.25 * close - 0.3 * feeling('steely'))) * watched,
    },
  }
}

/** Somewhere an effect could go. */
export interface Moment {
  shot: number
  reason: Reason
  /** When it starts, on the music. */
  at: number
  /** 0–1: what the footage and the song make of it together. */
  worth: number
}

/** The footage has to want it at least this much. */
const FITS = 0.3
/** Enough to go on when nothing in the footage wants it more. Shots of nobody are still below it. */
export const BARELY = 0.15
/** Something that lands needs less time after it than something to look at. */
const ROOM: Record<Reason, number> = { strike: 0.4, stare: 0.85, triumph: 0.85, quiet: 1.1 }
/** How far apart a blow and a beat can be and still feel like one thing. */
const TOGETHER = 0.18

const weightOf = (h: Hit) => (h.kind === 'drop' ? 1 : h.kind === 'downbeat' ? 0.4 + 0.45 * h.strength : 0.55 * h.strength)

/** Every moment in the edit where something in the picture meets something in the song. */
export function momentsOf(shots: Shot[], reads: ShotRead[], hits: Hit[], enough = FITS): Moment[] {
  return shots.flatMap((shot, i) => {
    // Before the drop the edit is holding back, and so are the effects.
    if (shot.phase === 'tease' || shot.phase === 'build' || shot.phase === 'intro') return []
    const read = reads[i]
    const mine = hits.filter((h) => h.time > shot.start - 0.05 && h.time < shot.end)
    return REASONS.flatMap((reason) => {
      const fit = read.fits[reason]
      if (fit < enough) return []
      const room = mine.filter((h) => shot.end - h.time >= ROOM[reason])
      // A blow is only one with the beat it lands on; a look can start on any strong one.
      const on = reason === 'strike' && read.peak !== null ? room.filter((h) => Math.abs(h.time - read.peak!) < TOGETHER) : room
      if (!on.length) return []
      const hit = on.reduce((a, b) => (weightOf(b) > weightOf(a) + 0.05 ? b : a))
      return [
        { shot: i, reason, at: Math.max(shot.start, hit.time), worth: fit * (0.35 + 0.65 * weightOf(hit)) * (0.7 + 0.3 * shot.energy) },
      ]
    })
  })
}

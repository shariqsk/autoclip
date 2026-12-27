// Where the cast is on screen, as series aligned with a clip's analysis samples: how strongly the
// main people (or the ones to keep out) are in each moment, and which face to frame on.

import type { ClipAnalysis, ClipFaces } from '../types'
import { smoothSeries } from '../video/metrics'
import { isLegible } from './cluster'

export interface Presence {
  /** 0–1 per analysis sample: one of the main people on screen, more for a bigger face and a bigger part. */
  star: number[]
  /** 0–1 per analysis sample: someone you cut is on screen. */
  avoid: number[]
  /** 0–1 per analysis sample: someone else (not one of the main people, not cut) is on screen, without them. */
  others: number[]
}

/** What a face that couldn't be placed counts for as a stranger's: a little less, since it might not be. */
const UNPLACED = 0.7

/** A shot stays theirs for this long, in seconds, after someone's face turns away or before it turns round. */
const TURNED = 3
/** What being in a shot counts for with the face turned away. */
const FACELESS = 0.6

const strength = (faceHeight: number) => Math.min(1, 0.45 + faceHeight * 3.5)

/** `main`: the main people, and what a shot of each is worth, 0–1 (see leads.ts). */
export function presence(
  a: ClipAnalysis,
  faces: ClipFaces | undefined,
  main: ReadonlyMap<string, number>,
  cutIds: ReadonlySet<string>,
): Presence | null {
  if (!faces || (!main.size && !cutIds.size)) return null
  const reach = faces.step * 0.75 + 0.05
  const out: Presence = { star: [], avoid: [], others: [] }
  let k = 0
  const list = [...faces.sightings].sort((x, y) => x.t - y.t)
  for (const t of a.times) {
    while (k < list.length && list[k].t < t - reach) k++
    let s = 0
    let v = 0
    let o = 0
    for (let j = k; j < list.length && list[j].t <= t + reach; j++) {
      const f = list[j]
      const here = strength(f.box[3])
      const worth = f.personId ? main.get(f.personId) : undefined
      if (worth !== undefined) s = Math.max(s, worth * here)
      else if (f.personId && cutIds.has(f.personId)) v = Math.max(v, here)
      // Too small to tell who it is says nothing either way: it could be one of the main people.
      else if (f.personId || isLegible(f)) o = Math.max(o, f.personId ? here : UNPLACED * here)
    }
    out.star.push(s)
    out.avoid.push(v)
    // Someone else sharing the frame with a main person is fine (an opponent, a coach); alone, they're not.
    out.others.push(s > 0 ? 0 : o)
  }
  return throughShots(a, out)
}

/** People don't leave a shot when they turn away: moments without a face go to whoever was last or is next seen in the same shot. */
function throughShots(a: ClipAnalysis, seen: Presence): Presence {
  const n = a.times.length
  const out: Presence = { star: [...seen.star], avoid: [...seen.avoid], others: [...seen.others] }
  const anyone = (i: number) => seen.star[i] > 0 || seen.avoid[i] > 0 || seen.others[i] > 0
  const sweep = (from: number, by: 1 | -1) => {
    let last = -1
    for (let i = from; i >= 0 && i < n; i += by) {
      if (anyone(i)) {
        last = i
        continue
      }
      const [start, end] = [Math.min(last, i), Math.max(last, i)]
      if (last < 0 || a.times[end] - a.times[start] > TURNED || a.cuts.some((c) => c > a.times[start] && c <= a.times[end])) continue
      for (const k of ['star', 'avoid', 'others'] as const) out[k][i] = Math.max(out[k][i], FACELESS * seen[k][last])
    }
  }
  sweep(0, 1)
  sweep(n - 1, -1)
  // A main person on one side of the gap and a stranger on the other: it may well still be the main person.
  return { ...out, others: out.others.map((v, i) => (out.star[i] > 0 ? 0 : v)) }
}

/** Seconds either side that the frame's position is averaged over. */
const STEADY = 1.5

/** The analysis with framing pulled onto faces, wherever there's one to frame on. */
export function framedOn(a: ClipAnalysis, focus: Focus | null): ClipAnalysis {
  if (!focus || !focus.some(Boolean)) return a
  const fx = a.focusX.map((x, i) => (focus[i] ? 0.25 * x + 0.75 * focus[i]!.x : x))
  const fy = a.focusY.map((y, i) => (focus[i] ? 0.25 * y + 0.75 * focus[i]!.y : y))
  // Faces are found a couple of times a second and jump between looks. Hold the frame steady over a
  // few seconds instead of chasing each one, but never across a cut: a new shot frames itself.
  const dt = a.times.length > 1 ? a.times[1] - a.times[0] : 1
  const radius = Math.max(1, Math.round(STEADY / dt))
  const scenes = a.cuts.map((c) => a.times.findIndex((t) => t >= c)).filter((i) => i > 0)
  const glide = (xs: number[]) => smoothSeries(xs, radius, scenes)
  return { ...a, focusX: glide(fx), focusY: glide(fy) }
}

// How tall (of the frame) a face has to be to be who the shot is about. Smaller ones are the crowd,
// a referee in the back, people behind glass: framing on them crops out the action.
const SUBJECT = 0.12

/** Where to frame each analysis sample (frame fractions), or null to follow the action. */
export type Focus = ({ x: number; y: number } | null)[]

/**
 * Where to frame each analysis sample from the faces in it. Whichever of the main people has most of a
 * scene keeps the frame for as long as they're in it, so it doesn't swing from one to the other. With none
 * of them there it's the biggest face that's big enough to be the subject, or the middle of two of about
 * the same size (two people facing off). Null where there's no such face: framing follows the action.
 */
export function faceFocus(a: ClipAnalysis, faces: ClipFaces | undefined, main: ReadonlyMap<string, number>): Focus | null {
  if (!faces || !faces.sightings.length) return null
  const reach = faces.step * 0.75 + 0.05
  const list = [...faces.sightings].sort((x, y) => x.t - y.t)
  const sceneAt = (t: number) => a.cuts.filter((c) => c <= t).length
  const worth = (f: (typeof list)[number]) => (f.personId ? (main.get(f.personId) ?? 0) : 0)

  const held = new Map<string, number>()
  const claim = (scene: number, f: (typeof list)[number]) => `${scene}#${f.personId}`
  for (const f of list) {
    const key = claim(sceneAt(f.t), f)
    if (worth(f)) held.set(key, (held.get(key) ?? 0) + worth(f) * f.box[3])
  }

  const centre = (f: (typeof list)[number]) => ({ x: f.box[0] + f.box[2] / 2, y: f.box[1] + f.box[3] / 2, h: f.box[3] })
  let k = 0
  return a.times.map((t) => {
    while (k < list.length && list[k].t < t - reach) k++
    const here: typeof list = []
    for (let j = k; j < list.length && list[j].t <= t + reach; j++) here.push(list[j])
    const scene = sceneAt(t)
    const theirs = (f: (typeof list)[number]) => held.get(claim(scene, f)) ?? 0
    const known = here.filter(worth)
    if (known.length) {
      // The same person can be seen twice this close together: the look nearest in time is where they are.
      const { x, y } = centre(known.sort((p, q) => theirs(q) - theirs(p) || Math.abs(p.t - t) - Math.abs(q.t - t))[0])
      return { x, y }
    }
    const [first, second] = here
      .filter((f) => f.box[3] >= SUBJECT)
      .map(centre)
      .sort((p, q) => q.h - p.h)
    if (!first) return null
    if (second && second.h > first.h * 0.75) return { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 }
    return { x: first.x, y: first.y }
  })
}

// A person's body as the effects need it: where their shoulders, head, eyes and hands are, held steady
// from frame to frame. Points are fractions of the source picture, from the top-left.

import type { Matte } from './matte'

export interface Point {
  x: number
  y: number
}

export interface Landmark extends Point {
  /** 0–1: how sure the model is that it can be seen. */
  visibility?: number
}

export interface Body {
  /** Between the shoulders. */
  neck: Point
  head: Point
  hips: Point
  /** The two sides as they appear in the picture, left first. */
  shoulders: [Point, Point]
  eyes: [Point, Point]
  hands: [Point, Point]
  /** 0–1: whether the face is turned to the camera, and whether each hand is in view. */
  seen: { eyes: number; hands: [number, number] }
}

const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const mix = (a: number, b: number, k: number) => a + (b - a) * k
const seen = (...ls: Landmark[]) => Math.min(...ls.map((l) => l.visibility ?? 1))
const leftFirst = <T extends Point>(a: T, b: T): [T, T] => (a.x <= b.x ? [a, b] : [b, a])

/** Read a body from the pose landmarker's 33 points (0 nose, 2/5 eyes, 7/8 ears, 11/12 shoulders…). */
export function bodyFrom(l: Landmark[]): Body {
  const [ls, rs] = [l[11], l[12]]
  const neck = mid(ls, rs)
  const head = mid(l[7], l[8])
  const hand = (wrist: number, index: number, pinky: number) => ({
    ...mid(l[wrist], mid(l[index], l[pinky])),
    visibility: l[wrist].visibility,
  })
  const hands = leftFirst(hand(15, 19, 17), hand(16, 20, 18))
  // From behind the model still guesses at eyes; facing away, the ears swap sides with the shoulders.
  const facing = Math.sign(l[7].x - l[8].x) === Math.sign(ls.x - rs.x) || Math.abs(ls.x - rs.x) < 0.04
  const inside = (p: Point) => p.x > 0.01 && p.x < 0.99 && p.y > 0.01 && p.y < 0.99
  return {
    neck,
    head,
    hips: mid(l[23], l[24]),
    shoulders: leftFirst(ls, rs),
    eyes: leftFirst(l[2], l[5]),
    hands,
    seen: {
      eyes: facing && inside(l[2]) && inside(l[5]) ? seen(l[0], l[2], l[5]) : 0,
      hands: hands.map((h) => (inside(h) ? (h.visibility ?? 1) : 0)) as [number, number],
    },
  }
}

/** A rough body from the outline alone: the shoulders sit a head's height below the top. */
export function bodyFromMatte({ data, width, height }: Matte, aspect: number): Body | null {
  let top = -1
  let bottom = 0
  const rows: { from: number; to: number; sum: number; n: number }[] = []
  for (let y = 0; y < height; y++) {
    const row = { from: width, to: 0, sum: 0, n: 0 }
    for (let x = 0; x < width; x++) {
      if (data[y * width + x] < 140) continue
      row.from = Math.min(row.from, x)
      row.to = x
      row.sum += x
      row.n++
    }
    rows.push(row)
    if (row.n < width * 0.02) continue
    if (top < 0) top = y
    bottom = y
  }
  if (top < 0 || bottom - top < height * 0.08) return null
  const widest = Math.max(...rows.map((r) => r.n)) / width
  // In units of the picture's height, so a wide frame doesn't make a wide body.
  const tall = Math.min((bottom - top) / height, widest * aspect * 2.6)
  const upper = rows.slice(top, Math.min(height, top + Math.ceil(tall * height * 0.5)))
  const n = upper.reduce((s, r) => s + r.n, 0)
  const cx = upper.reduce((s, r) => s + r.sum, 0) / Math.max(1, n) / width
  const y = top / height
  const half = Math.min(widest * 0.4, (tall * 0.16) / aspect)
  const neck = { x: cx, y: y + tall * 0.2 }
  const head = { x: cx, y: y + tall * 0.09 }
  const side = (dy: number): [Point, Point] => [
    { x: cx - half, y: neck.y + dy },
    { x: cx + half, y: neck.y + dy },
  ]
  return {
    neck,
    head,
    hips: { x: cx, y: y + tall * 0.55 },
    shoulders: side(0.01),
    eyes: [head, head],
    hands: side(tall * 0.35),
    seen: { eyes: 0, hands: [0, 0] },
  }
}

/** The body to follow out of those found: the one being followed, or the biggest near the action. */
export function pickBody(found: Body[], last: Body | null, focus: Point): Body | null {
  let best: Body | null = null
  let bestScore = -Infinity
  for (const b of found) {
    const size = Math.hypot(b.neck.x - b.hips.x, b.neck.y - b.hips.y)
    const from = last ? last.neck : focus
    const score = size - (last ? 3 : 0.8) * Math.hypot(b.neck.x - from.x, b.neck.y - from.y)
    if (score > bestScore) [best, bestScore] = [b, score]
  }
  return best
}

/** Seconds a still point takes to settle, and a fast one: steady when they pose, close when they swing. */
const STILL = 0.14
const FAST = 0.02
/** Speed, in pictures a second, that counts as fast. */
const SWING = 1.2

function follow(from: Point, to: Point, dt: number): Point {
  const speed = Math.hypot(to.x - from.x, to.y - from.y) / Math.max(dt, 1e-3)
  const k = 1 - Math.exp(-dt / mix(STILL, FAST, Math.min(1, speed / SWING)))
  return { x: mix(from.x, to.x, k), y: mix(from.y, to.y, k) }
}

/** Move a body toward where it's now seen, without the jitter of the frame-by-frame guesses. */
export function steady(from: Body, to: Body, dt: number): Body {
  const pair = (a: [Point, Point], b: [Point, Point]): [Point, Point] => [follow(a[0], b[0], dt), follow(a[1], b[1], dt)]
  const fade = (a: number, b: number) => mix(a, b, 1 - Math.exp(-dt / 0.1))
  return {
    neck: follow(from.neck, to.neck, dt),
    head: follow(from.head, to.head, dt),
    hips: follow(from.hips, to.hips, dt),
    shoulders: pair(from.shoulders, to.shoulders),
    eyes: pair(from.eyes, to.eyes),
    hands: pair(from.hands, to.hands),
    seen: {
      eyes: fade(from.seen.eyes, to.seen.eyes),
      hands: [fade(from.seen.hands[0], to.seen.hands[0]), fade(from.seen.hands[1], to.seen.hands[1])],
    },
  }
}

export function mapBody(b: Body, f: (p: Point) => Point): Body {
  const pair = (p: [Point, Point]): [Point, Point] => [f(p[0]), f(p[1])]
  return { ...b, neck: f(b.neck), head: f(b.head), hips: f(b.hips), shoulders: pair(b.shoulders), eyes: pair(b.eyes), hands: pair(b.hands) }
}

// A person's body as the effects need it: where their shoulders and hips are, held steady from frame
// to frame. Points are fractions of the source picture, from the top-left.

import type { Matte } from './matte'

export interface Point {
  x: number
  y: number
}

export interface Body {
  /** Between the shoulders. */
  neck: Point
  hips: Point
}

const mix = (a: number, b: number, k: number) => a + (b - a) * k

/** Read a rough body from someone's outline: the shoulders sit a head's height below the top. */
export function bodyFromMatte({ data, width, height }: Matte, aspect: number): Body | null {
  let top = -1
  let bottom = 0
  const rows: { sum: number; n: number }[] = []
  for (let y = 0; y < height; y++) {
    const row = { sum: 0, n: 0 }
    for (let x = 0; x < width; x++) {
      if (data[y * width + x] < 140) continue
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
  return { neck: { x: cx, y: y + tall * 0.2 }, hips: { x: cx, y: y + tall * 0.55 } }
}

/** How far, in pictures, the readings wander around someone holding still. */
const WANDER = 0.006

/** Ease small wandering out, and go straight along with anything bigger: that's them moving. */
function follow(from: Point, to: Point, dt: number): Point {
  const off = Math.hypot(to.x - from.x, to.y - from.y) / WANDER
  const k = Math.max(1 - Math.exp(-dt / 0.14), (off * off) / (0.6 + off * off))
  return { x: mix(from.x, to.x, k), y: mix(from.y, to.y, k) }
}

/** Move a body toward where it's now seen, without the jitter of the frame-by-frame readings. */
export const steady = (from: Body, to: Body, dt: number): Body => ({
  neck: follow(from.neck, to.neck, dt),
  hips: follow(from.hips, to.hips, dt),
})

export const mapBody = (b: Body, f: (p: Point) => Point): Body => ({ neck: f(b.neck), hips: f(b.hips) })

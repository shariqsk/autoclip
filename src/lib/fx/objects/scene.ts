// What every flying thing shares: the scene it's put in, and the maths of putting it there. Positions
// are in frame heights from the bottom-left, so a circle is a circle in any shape of frame. Everything
// is worked out from the time alone, so the preview and the export show the same flight.

import type { Body, Point } from '../../people/body'
import type { Sprite } from './sprites'

export type Colour = [number, number, number]

export interface Quad {
  sprite: Sprite
  /** The centre. */
  x: number
  y: number
  /** The quad's own right and up, full length: turning, scaling and tilting away are all in these. */
  right: [number, number]
  up: [number, number]
  colour: Colour
  alpha: number
  /** 0 covers what's behind it like a thing; 1 adds to it like light. */
  light: number
  /** 0–1 out of focus. */
  blur: number
  /** How fast it's crossing the frame, in frame heights a second: quick things smear, as they do on film. */
  moving?: [number, number]
}

export interface Scene {
  /** Seconds since the shot started. */
  since: number
  /** The edit's clock, for motion that carries on across cuts. */
  time: number
  /** 0–1: jumps on each beat. */
  beat: number
  /** Width over height. */
  aspect: number
  /** The person, in frame heights, or null when nobody has been found. */
  body: Body | null
  /** The person's shoulders-to-hips length in frame heights: how big things around them should be. */
  scale: number
  /** The effect colour you chose, or null for each thing's own. */
  tint: Colour | null
  /** Where the person's back was, and how big they were, when something left them; null if nobody was found. */
  from: (born: number) => (Point & { scale: number }) | null
  /** Behind the person, and in front of them. */
  back: Quad[]
  front: Quad[]
}

/** A repeatable random number for the `n`th thing, 0–1. */
export function rand(n: number, salt = 0): number {
  const x = Math.sin(n * 127.1 + salt * 311.7 + 74.7) * 43758.5453
  return x - Math.floor(x)
}

export const mix = (a: number, b: number, k: number) => a + (b - a) * k
export const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
export function smooth(from: number, to: number, x: number): number {
  const t = clamp01((x - from) / (to - from))
  return t * t * (3 - 2 * t)
}
export const mixColour = (a: Colour, b: Colour, k: number): Colour => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)]

/** A quad centred on a point, turned by `angle`. */
export function sprite(name: Sprite, at: Point, size: number, angle: number, rest: Partial<Quad> & { stretch?: number }): Quad {
  const { stretch = 1, ...own } = rest
  const [c, s] = [Math.cos(angle), Math.sin(angle)]
  return {
    sprite: name,
    x: at.x,
    y: at.y,
    right: [c * size, s * size],
    up: [-s * size * stretch, c * size * stretch],
    colour: [1, 1, 1],
    alpha: 1,
    light: 0,
    blur: 0,
    ...own,
  }
}

/** A quad that grows from a point along `right`, like a feather from its root. */
export function hinged(name: Sprite, from: Point, right: [number, number], up: [number, number], rest: Partial<Quad>): Quad {
  return {
    sprite: name,
    x: from.x + right[0] / 2,
    y: from.y + right[1] / 2,
    right,
    up,
    colour: [1, 1, 1],
    alpha: 1,
    light: 0,
    blur: 0,
    ...rest,
  }
}

/** Behind the shoulders. */
export const backOf = (b: Body): Point => ({ x: mix(b.neck.x, b.hips.x, 0.3), y: mix(b.neck.y, b.hips.y, 0.3) })

/** Shoulders to hips in frame heights, kept to sizes a person can sensibly be. */
export const torso = (b: Body) => Math.min(0.5, Math.max(0.08, Math.hypot(b.neck.x - b.hips.x, b.neck.y - b.hips.y)))

/**
 * Where something born at a given moment left from, or the middle of the frame if there was nobody. It
 * flies on from there on its own: held to where the person is now, it would jerk with their every move.
 */
export const origin = (scene: Scene, born: number): Point & { scale: number } =>
  scene.from(born) ?? { x: scene.aspect / 2, y: 0.45, scale: scene.scale }

/**
 * A burst as the shot starts, then a steady stream: calls `each` for everything in the air, with its
 * number and age in seconds. `amount` (0–1) sets how many there are without any of them popping.
 */
export function flock(
  scene: Scene,
  opts: { burst: number; within: number; every: number; life: number; amount: number },
  each: (n: number, age: number, alpha: number) => void,
) {
  const show = (n: number, born: number) => {
    const age = scene.since - born
    if (age <= 0 || age >= opts.life) return
    // Each has its place in the queue: turning the effect up lets more of them through.
    const alpha = clamp01((opts.amount - rand(n, 9) * 0.85) / 0.15)
    if (alpha > 0) each(n, age, alpha * smooth(0, 0.12, age) * smooth(opts.life, opts.life * 0.8, age))
  }
  for (let n = 0; n < opts.burst; n++) show(n, (opts.within * (n + rand(n, 8))) / opts.burst)
  const latest = Math.floor((scene.since - opts.within) / opts.every)
  for (let k = Math.max(0, latest - Math.ceil(opts.life / opts.every)); k <= latest; k++) show(opts.burst + k, opts.within + k * opts.every)
}

// Things that stay with the person: a halo behind their head.

import type { Point } from '../../people/body'
import { mix, mixColour, smooth, sprite, type Colour, type Scene } from './scene'

const lerp = (a: Point, b: Point, k: number): Point => ({ x: mix(a.x, b.x, k), y: mix(a.y, b.y, k) })

const GOLD: Colour = [1, 0.78, 0.36]

/** Light rising behind the head like a low sun, held in one thin ring. */
export function halo(scene: Scene, level: number) {
  const { body, back, scale } = scene
  if (!body) return
  const colour = scene.tint ?? GOLD
  const open = smooth(0, 0.7, scene.since)
  const at = lerp(body.head, body.neck, -0.12)
  // It waits until the head has been found for certain, so it never lights up beside it.
  const bright = level * open * smooth(0.4, 0.75, body.facing) * (0.9 + 0.15 * scene.beat)
  const size = scale * mix(1.5, 1.9, open)
  back.push(sprite('glow', at, size * 2.8, 0, { colour, alpha: 0.6 * bright, light: 1 }))
  back.push(sprite('glow', at, size * 1.3, 0, { colour: mixColour(colour, [1, 1, 1], 0.5), alpha: 0.7 * bright, light: 1 }))
  back.push(sprite('ring', at, size, 0, { colour: mixColour(colour, [1, 1, 1], 0.45), alpha: 0.9 * bright, light: 1 }))
}

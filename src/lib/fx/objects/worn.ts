// Things the person wears: wings on their back, a halo behind their head, light in their eyes and fire
// on their hands.

import type { Point } from '../../people/body'
import { clamp01, hinged, mix, mixColour, rand, smooth, sprite, type Colour, type Scene } from './scene'

const WHITE: Colour = [1, 0.985, 0.95]
const lerp = (a: Point, b: Point, k: number): Point => ({ x: mix(a.x, b.x, k), y: mix(a.y, b.y, k) })

/** Rows of feathers, from the long ones at the back to the short ones over the bone. */
const ROWS = [
  { count: 19, length: 1, width: 0.32, shade: 0.98, reach: 1 },
  { count: 16, length: 0.68, width: 0.3, shade: 1.1, reach: 0.97 },
  { count: 15, length: 0.44, width: 0.32, shade: 1.2, reach: 0.95 },
  { count: 13, length: 0.24, width: 0.4, shade: 1.28, reach: 0.93 },
]

/** Wings that unfold as the shot starts, then breathe with the beat. */
export function wings(scene: Scene, level: number) {
  const { body, back, scale } = scene
  if (!body) return
  // Narrow frames get wings that reach up rather than out.
  const tall = smooth(1.2, 0.6, scene.aspect)
  const span = scale * mix(2.4, 1.95, tall)
  const colour = scene.tint ? mixColour(scene.tint, WHITE, 0.25) : WHITE
  const lean = Math.atan2(body.neck.y - body.hips.y, body.neck.x - body.hips.x) - Math.PI / 2
  // They snap open past full stretch and settle.
  const t = scene.since
  const open = clamp01(1 - Math.exp(-5.5 * t) * Math.cos(7 * t))
  const breathe = Math.sin(scene.time * 1.7) * 0.05 + scene.beat * 0.07
  const root = lerp(body.neck, body.hips, 0.16)
  back.push(sprite('glow', root, span * 2.1, 0, { colour: scene.tint ?? [1, 0.86, 0.62], alpha: 0.5 * level * open, light: 1 }))
  for (const side of [-1, 1]) {
    const lift = mix(-1.15, mix(0.38, 0.72, tall), open) + breathe
    const at = (angle: number, length: number): [number, number] => {
      const a = angle + 0
      // Mirror for the other side, then lean with the body.
      const [x, y] = [Math.cos(a) * length * side, Math.sin(a) * length]
      return [x * Math.cos(lean) - y * Math.sin(lean), x * Math.sin(lean) + y * Math.cos(lean)]
    }
    const add = (p: Point, [x, y]: [number, number]): Point => ({ x: p.x + x, y: p.y + y })
    const shoulder = add(root, at(0, scale * 0.1))
    const elbow = add(shoulder, at(lift + 0.75, span * 0.34))
    const wrist = add(elbow, at(lift - 0.12, span * 0.36 * mix(0.35, 1, open)))
    /** Along the top of the wing, 0 at the body to 1 at the wrist. */
    const bone = (k: number) => {
      const bend = 4 * k * (1 - k) * 0.05 * span
      const p = k < 0.48 ? lerp(shoulder, elbow, k / 0.48) : lerp(elbow, wrist, (k - 0.48) / 0.52)
      return { x: p.x, y: p.y + bend }
    }
    ROWS.forEach((row, r) => {
      for (let i = 0; i < row.count; i++) {
        const k = i / (row.count - 1)
        // Feathers hang down by the body and fan out to the tip.
        const angle = mix(-1.72, lift - 0.02, k ** 1.7) - (1 - open) * 0.35 * k + (rand(i, r) - 0.5) * 0.05
        const sway = Math.sin(scene.time * 2.1 - k * 2.4 + r) * 0.025
        const length = span * row.length * mix(0.44, 0.78, Math.sin(Math.min(1, k * 1.12) * Math.PI * 0.62)) * mix(0.55, 1, open)
        const right = at(angle + sway, length)
        const width = length * row.width * (r === 0 ? 1 : 1.25)
        const n = Math.hypot(right[0], right[1])
        const up: [number, number] = [(-right[1] / n) * width * side, (right[0] / n) * width * side]
        const shade = row.shade * mix(0.82, 1.08, k) * (0.94 + 0.12 * rand(i, r + 5))
        back.push(
          hinged('feather', bone(k * row.reach), right, up, {
            colour: [colour[0] * shade, colour[1] * shade, colour[2] * shade],
            alpha: level,
            light: scene.tint ? 0.25 : 0.12,
          }),
        )
      }
    })
  }
}

const GOLD: Colour = [1, 0.78, 0.36]

/** A ring of light behind the head, with rays turning slowly round it. */
export function halo(scene: Scene, level: number) {
  const { body, back, scale } = scene
  if (!body) return
  const colour = scene.tint ?? GOLD
  const open = smooth(0, 0.45, scene.since)
  const size = scale * 1.75 * mix(0.5, 1, open) * (1 + 0.05 * scene.beat)
  const at = lerp(body.head, body.neck, -0.12)
  const bright = level * open * (0.8 + 0.35 * scene.beat)
  back.push(sprite('glow', at, size * 2.6, 0, { colour, alpha: 0.5 * bright, light: 1 }))
  for (let i = 0; i < 28; i++) {
    const angle = (i / 28) * Math.PI * 2 + scene.time * 0.12
    const length = size * (i % 2 ? 0.55 : 0.95) * mix(0.7, 1.1, 0.5 + 0.5 * Math.sin(scene.time * 2.3 + i * 1.9))
    const [c, s] = [Math.cos(angle), Math.sin(angle)]
    back.push(
      hinged('ray', { x: at.x + c * size * 0.4, y: at.y + s * size * 0.4 }, [c * length, s * length], [-s * size * 0.32, c * size * 0.32], {
        colour,
        alpha: 0.55 * bright,
        light: 1,
      }),
    )
  }
  for (const [k, turn, alpha] of [
    [1, 0.35, 1],
    [0.76, -0.5, 0.6],
  ])
    back.push(
      sprite('ring', at, size * 1.3 * k, scene.time * turn, { colour: mixColour(colour, [1, 1, 1], 0.4), alpha: alpha * bright, light: 1 }),
    )
}

const RED: Colour = [1, 0.1, 0.08]

/** Eyes that burn, leaving light behind as the head turns. */
export function eyes(scene: Scene, level: number) {
  const { body, front, trail } = scene
  if (!body) return
  const colour = scene.tint ?? RED
  const gap = (b: typeof body) => Math.hypot(b.eyes[1].x - b.eyes[0].x, b.eyes[1].y - b.eyes[0].y)
  const flicker = 0.85 + 0.15 * Math.sin(scene.time * 31) + 0.5 * scene.beat
  for (const { ago, body: then } of [...trail].reverse()) {
    const fade = Math.exp(-ago / 0.09) * then.seen.eyes ** 2
    if (fade < 0.02) continue
    for (const eye of then.eyes)
      front.push(sprite('glow', eye, Math.max(gap(then), scene.scale * 0.13) * 0.85, 0, { colour, alpha: 0.4 * fade * level, light: 1 }))
  }
  const here = level * smooth(0.45, 0.8, body.seen.eyes) * flicker
  if (here < 0.01) return
  // Turned side-on the eyes close up, but they don't burn any less.
  const size = Math.max(gap(body), scene.scale * 0.13)
  const tilt = Math.atan2(body.eyes[1].y - body.eyes[0].y, body.eyes[1].x - body.eyes[0].x)
  for (const eye of body.eyes) {
    front.push(sprite('glow', eye, size * 2.4, 0, { colour, alpha: 0.75 * here, light: 1 }))
    front.push(sprite('streak', eye, size * 3.4, tilt, { colour, alpha: 0.7 * here, light: 1, stretch: 0.5 }))
    front.push(sprite('glow', eye, size * 0.62, 0, { colour: mixColour(colour, [1, 1, 1], 0.75), alpha: here, light: 1 }))
  }
}

const FIRE: Colour = [1, 0.36, 0.06]

/** Fire on both hands. It's left behind by a punch, because each flame rises from where the hand was. */
export function fists(scene: Scene, level: number) {
  const { trail, front, scale } = scene
  const colour = scene.tint ?? FIRE
  const hot = mixColour(colour, [1, 0.85, 0.45], 0.6)
  for (let i = trail.length - 1; i >= 0; i--) {
    const { ago, body } = trail[i]
    const life = 0.42
    if (ago > life) continue
    const k = ago / life
    body.hands.forEach((hand, h) => {
      const shown = smooth(0.35, 0.7, body.seen.hands[h]) * level
      if (shown < 0.02) return
      // Numbered by when it was lit, so a flame keeps its shape as it burns.
      const lit = Math.round((scene.time - ago) * 60)
      for (let j = 0; j < 2; j++) {
        const n = lit * 2 + j + h * 991
        const size = scale * mix(0.35, 0.8, rand(n, 1)) * mix(1, 0.3, k)
        const at = {
          x: hand.x + (rand(n, 2) - 0.5) * scale * 0.24 + Math.sin(scene.time * 9 + n) * scale * 0.05 * k,
          y: hand.y + (rand(n, 3) - 0.3) * scale * 0.12 + k * scale * mix(0.35, 0.8, rand(n, 4)),
        }
        front.push(
          sprite('flame', at, size, (rand(n, 5) - 0.5) * 0.9, {
            colour: mixColour(hot, mixColour(colour, [0.5, 0, 0], 0.35 * k), smooth(0, 0.55, k)),
            alpha: shown * 0.13 * (1 - k),
            light: 1,
            stretch: 1.35,
          }),
        )
      }
    })
  }
  const now = trail[0]?.body
  now?.hands.forEach((hand, h) => {
    const shown = smooth(0.35, 0.7, now.seen.hands[h]) * level
    if (shown > 0.02) front.push(sprite('glow', hand, scale * 1.7, 0, { colour, alpha: 0.3 * shown * (0.9 + 0.3 * scene.beat), light: 1 }))
  })
}

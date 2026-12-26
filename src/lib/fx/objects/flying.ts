// Things that burst out from behind the person and fill the air: butterflies, crows and petals.

import type { Point } from '../../people/body'
import { flock, hinged, mix, mixColour, origin, rand, smooth, sprite, type Colour, type Quad, type Scene } from './scene'

const TAU = Math.PI * 2

interface Flight {
  at: Point
  /** Where it's going, as an angle. */
  heading: number
  /** Toward the camera is positive. */
  depth: number
  /** How big it looks for how near it is. */
  near: number
}

/** Out from behind the back, round to the side and away, rising as it goes. */
function flight(scene: Scene, n: number, age: number, reach: number, rise: number): Flight {
  const from = origin(scene)
  const side = n % 2 ? 1 : -1
  // Every one starts behind them; most stay behind, and the ones that come round do it out at the side.
  const turn = mix(0.5, 2.6, rand(n, 1)) * (rand(n, 2) > 0.35 ? 1 : -0.4)
  const speed = mix(0.7, 1.3, rand(n, 3))
  const where = (t: number): Point & { z: number } => {
    const out = reach * speed * mix(0.45, 1.25, rand(n, 14)) * (1 - Math.exp(-1.9 * t)) + 0.05 * t
    const angle = -Math.PI / 2 + side * (0.75 + turn * 0.55 * t)
    const flutter = 0.035 * scene.scale
    return {
      x: from.x + side * Math.abs(Math.cos(angle)) * out + Math.sin(t * 5.1 + n) * flutter,
      y: from.y + mix(-0.45, 1.25, rand(n, 4)) * out * 0.9 + rise * t * speed + Math.sin(t * 6.7 + n * 2.1) * flutter,
      z: Math.sin(angle) * out,
    }
  }
  const [now, next] = [where(age), where(age + 0.05)]
  return {
    at: now,
    heading: Math.atan2(next.y - now.y, next.x - now.x),
    depth: now.z,
    near: mix(0.75, 1.5, smooth(-0.5, 0.6, now.z)),
  }
}

const MORPHO: Colour = [0.2, 0.55, 1]

interface Bird {
  at: Point
  size: number
  /** Which way its head points, as an angle. */
  nose: number
  /** Leaning to one side, in radians. */
  roll: number
  /** Where it is in its wingbeat, in turns. */
  beat: number
  colour: Colour
  alpha: number
  blur: number
}

function butterfly(layer: Quad[], n: number, { at, size, nose, roll, beat, colour, alpha, blur }: Bird, glow = 0.5) {
  const fold = 0.2 + 0.62 * (0.5 + 0.5 * Math.sin(TAU * beat))
  const up: [number, number] = [Math.cos(nose), Math.sin(nose)]
  layer.push(sprite('glow', at, size * 3, 0, { colour, alpha: alpha * glow, light: 1 }))
  for (const wing of [-1, 1]) {
    // A wing folding up toward the camera gets narrower and swings toward the nose.
    const open = Math.max(0.08, Math.cos(fold * 1.25 + roll * wing))
    const lift = Math.sin(fold * 1.25 + roll * wing) * 0.34
    const right: [number, number] = [(up[1] * open * wing + up[0] * lift) * size, (-up[0] * open * wing + up[1] * lift) * size]
    const shade = mix(1, 1.9, open)
    layer.push(
      hinged(rand(n, 11) > 0.4 ? 'butterfly' : 'moth', at, right, [up[0] * size, up[1] * size], {
        colour: [colour[0] * shade, colour[1] * shade, colour[2] * shade],
        alpha,
        light: 0.25,
        blur,
      }),
    )
  }
  layer.push(sprite('body', at, size * 0.8, nose - Math.PI / 2, { alpha, blur }))
}

/** No two quite the same blue. */
const varied = (own: Colour, n: number) => mixColour(own, [own[2], own[0], own[1]], rand(n, 6) * 0.14)

export function butterflies(scene: Scene, level: number) {
  const own = scene.tint ?? MORPHO
  const size = Math.max(0.075, scene.scale * 0.36)
  flock(scene, { burst: 46, within: 0.9, every: 0.085, life: 3.4, amount: level }, (n, age, alpha) => {
    const f = flight(scene, n, age, Math.max(0.42, scene.scale * 1.5), 0.13)
    butterfly(f.depth > 0.02 ? scene.front : scene.back, n, {
      at: f.at,
      size: size * f.near * mix(0.45, 1.1, rand(n, 5) ** 2) * smooth(0, 0.5, age + 0.12),
      // They fly nose-up more than they fly forwards, rolling as they turn.
      nose: mix(Math.PI / 2, f.heading, 0.55) + Math.sin(age * 3 + n) * 0.25,
      roll: Math.sin(age * 2.2 + n * 1.7) * 0.45,
      beat: mix(4.5, 7, rand(n, 7)) * age + rand(n, 10),
      colour: varied(own, n),
      alpha,
      blur: smooth(0.32, 0.7, Math.abs(f.depth)) * 0.6,
    })
  })
}

const CROW: Colour = [0.1, 0.105, 0.14]

function crow(layer: Quad[], { at, size, nose, roll, beat, colour, alpha, blur }: Bird) {
  const up: [number, number] = [Math.cos(nose), Math.sin(nose)]
  const flap = Math.sin(TAU * beat)
  for (const wing of [-1, 1]) {
    const lift = flap * 0.75 + roll * wing
    const open = Math.max(0.12, Math.cos(lift))
    const right: [number, number] = [
      (up[1] * open * wing + up[0] * lift * 0.55) * size,
      (-up[0] * open * wing + up[1] * lift * 0.55) * size,
    ]
    const shade = 1 + 0.5 * flap
    layer.push(
      hinged('crow', at, right, [up[0] * size, up[1] * size], {
        colour: [colour[0] * shade, colour[1] * shade, colour[2] * shade],
        alpha,
        blur,
      }),
    )
  }
  layer.push(sprite('crowBody', at, size * 0.8, nose - Math.PI / 2, { colour, alpha, blur }))
}

const crowColour = (scene: Scene): Colour => (scene.tint ? mixColour(CROW, scene.tint, 0.28) : CROW)

export function crows(scene: Scene, level: number) {
  const size = Math.max(0.1, scene.scale * 0.55)
  const colour = crowColour(scene)
  flock(scene, { burst: 30, within: 0.7, every: 0.16, life: 2.2, amount: level }, (n, age, alpha) => {
    const f = flight(scene, n, age * 1.5, Math.max(0.6, scene.scale * 1.9), 0.2)
    crow(f.depth > 0.02 ? scene.front : scene.back, {
      at: f.at,
      size: size * f.near * mix(0.6, 1.15, rand(n, 5)) * smooth(-0.1, 0.4, age),
      nose: f.heading * 0.75 + (Math.PI / 2) * 0.25,
      roll: Math.sin(age * 2 + n) * 0.35,
      beat: mix(3, 4.2, rand(n, 7)) * age + rand(n, 10),
      colour,
      alpha,
      blur: smooth(0.35, 0.8, Math.abs(f.depth)) * 0.7,
    })
  })
  // Loose feathers drift down after them.
  flock(scene, { burst: 8, within: 1.2, every: 0.35, life: 3, amount: level }, (n, age, alpha) => {
    const from = origin(scene)
    const at = {
      x: from.x + (rand(n, 1) - 0.5) * 1.1 * (0.3 + age * 0.35) + Math.sin(age * 2.4 + n) * 0.05,
      y: from.y + 0.2 * rand(n, 2) + 0.12 * age - 0.1 * age * age,
    }
    const tilt = Math.sin(age * 3 + n) * 0.9 + n
    const quad = sprite('feather', at, size * 0.34, tilt, { colour, alpha, stretch: 0.55 + 0.45 * Math.abs(Math.sin(age * 2.6 + n)) })
    ;(rand(n, 3) > 0.6 ? scene.front : scene.back).push(quad)
  })
}

const BLOSSOM: Colour = [1, 0.62, 0.76]

/** Petals caught in a slow whirl around the person: behind them, past their side, across the front. */
export function petals(scene: Scene, level: number) {
  const from = origin(scene)
  const own = scene.tint ?? BLOSSOM
  const size = Math.max(0.03, scene.scale * 0.15)
  const life = 5
  // They're already in the air when the shot starts, so the clock is the edit's, not the shot's.
  for (let n = 0; n < 130; n++) {
    const alpha = Math.min(1, Math.max(0, (level - rand(n, 9) * 0.85) / 0.15))
    if (!alpha) continue
    const age = (scene.time * mix(0.8, 1.2, rand(n, 12)) + rand(n, 0) * life) % life
    const k = age / life
    const angle = n * 2.4 + age * mix(0.9, 1.7, rand(n, 1))
    const radius = mix(0.28, 0.85, rand(n, 2)) * mix(0.8, 1.2, k)
    const z = Math.sin(angle)
    const at = {
      x: from.x + Math.cos(angle) * radius + Math.sin(scene.time * 1.3 + n) * 0.03,
      y: 1.15 - 1.4 * k + z * -0.1 + Math.sin(age * 2.3 + n) * 0.03,
    }
    const near = mix(0.7, 1.9, (z + 1) / 2) * mix(0.6, 1.3, rand(n, 5))
    const flip = Math.sin(age * mix(2.5, 5, rand(n, 6)) + n)
    const shade = 0.72 + 0.36 * Math.abs(flip)
    const quad = sprite('petal', at, size * near, n + age * mix(-1.6, 1.6, rand(n, 7)), {
      colour: mixColour([own[0] * shade, own[1] * shade, own[2] * shade], [1, 1, 1], 0.22 * rand(n, 13)),
      alpha: alpha * smooth(0, 0.08, k) * smooth(1, 0.9, k),
      stretch: 0.25 + 0.75 * Math.abs(flip),
      blur: smooth(0.75, 1, z) * 0.7,
    })
    ;(z > 0 ? scene.front : scene.back).push(quad)
  }
}

/** The way a swarm crosses: up, and a little to the right. */
const ACROSS = { x: 0.41, y: 0.912 }

/** Fill a band that sweeps the frame from corner to corner; at its thickest nothing shows through. */
function swarm(
  scene: Scene,
  progress: number,
  count: number,
  draw: (n: number, at: Point, size: number, heading: number, blur: number) => void,
) {
  const { aspect } = scene
  const middle = mix(-1.35, 1.35, progress)
  for (let n = 0; n < count; n++) {
    // Most keep to the middle of the band; stragglers lead and trail it.
    const ahead = (rand(n, 1) + rand(n, 2) + rand(n, 3) - 1.5) * 0.62 + (progress - 0.5) * (rand(n, 4) - 0.5) * 0.8
    const beside = (rand(n, 5) - 0.5) * (aspect + 1.1)
    const along = middle + ahead
    const at = {
      x: aspect / 2 + along * ACROSS.x + beside * ACROSS.y + Math.sin(progress * 7 + n) * 0.03,
      y: 0.5 + along * ACROSS.y - beside * ACROSS.x + Math.cos(progress * 6 + n * 2) * 0.03,
    }
    // Later ones are nearer the camera.
    const near = n / count
    draw(
      n,
      at,
      mix(0.11, 0.34, near ** 2 * 0.7 + 0.3 * rand(n, 6)),
      Math.atan2(ACROSS.y, ACROSS.x) + (rand(n, 7) - 0.5) * 1.1,
      smooth(0.8, 1, near) * 0.5,
    )
  }
}

export function butterflySwarm(scene: Scene, progress: number) {
  const own = scene.tint ?? MORPHO
  swarm(scene, progress, 230, (n, at, size, nose, blur) =>
    butterfly(
      scene.front,
      n,
      {
        at,
        size,
        nose,
        roll: Math.sin(progress * 5 + n * 1.7) * 0.4,
        beat: progress * mix(2, 4, rand(n, 8)) + rand(n, 10),
        colour: varied(own, n),
        alpha: 1,
        blur,
      },
      0.06,
    ),
  )
}

export function crowSwarm(scene: Scene, progress: number) {
  const colour = crowColour(scene)
  swarm(scene, progress, 190, (n, at, size, nose, blur) =>
    crow(scene.front, {
      at,
      size: size * 1.25,
      nose,
      roll: Math.sin(progress * 4 + n) * 0.35,
      beat: progress * mix(1.5, 2.5, rand(n, 8)) + rand(n, 10),
      colour,
      alpha: 1,
      blur,
    }),
  )
}

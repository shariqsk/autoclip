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
  /** How fast it's crossing the frame, in frame heights a second. */
  moving: [number, number]
  /** How big the person was when it left them. */
  scale: number
}

/** Out from behind the back, round to the side and away, rising as it goes. */
function flight(scene: Scene, n: number, age: number, reach: (scale: number) => number, rise: number, pace = 1): Flight {
  const from = origin(scene, scene.since - age)
  const far = reach(from.scale)
  const side = n % 2 ? 1 : -1
  // Every one starts behind them; most stay behind, and the ones that come round do it out at the side.
  const turn = mix(0.5, 2.6, rand(n, 1)) * (rand(n, 2) > 0.35 ? 1 : -0.4)
  const speed = mix(0.7, 1.3, rand(n, 3))
  const where = (t: number): Point & { z: number } => {
    const out = far * speed * mix(0.45, 1.25, rand(n, 14)) * (1 - Math.exp(-1.9 * t)) + 0.05 * t
    const angle = -Math.PI / 2 + side * (0.75 + turn * 0.55 * t)
    const flutter = 0.035 * from.scale
    return {
      x: from.x + side * Math.abs(Math.cos(angle)) * out + Math.sin(t * 5.1 + n) * flutter,
      y: from.y + mix(-0.45, 1.25, rand(n, 4)) * out * 0.9 + rise * t * speed + Math.sin(t * 6.7 + n * 2.1) * flutter,
      z: Math.sin(angle) * out,
    }
  }
  const [now, next] = [where(age * pace), where(age * pace + 0.05)]
  return {
    at: now,
    heading: Math.atan2(next.y - now.y, next.x - now.x),
    depth: now.z,
    near: mix(0.75, 1.5, smooth(-0.5, 0.6, now.z)),
    moving: [((next.x - now.x) / 0.05) * pace, ((next.y - now.y) / 0.05) * pace],
    scale: from.scale,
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
  moving?: [number, number]
}

function butterfly(layer: Quad[], n: number, { at, size, nose, roll, beat, colour, alpha, blur, moving }: Bird, glow = 0.5) {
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
        moving,
      }),
    )
  }
  layer.push(sprite('body', at, size * 0.8, nose - Math.PI / 2, { alpha, blur, moving }))
}

/** No two quite the same blue. */
const varied = (own: Colour, n: number) => mixColour(own, [own[2], own[0], own[1]], rand(n, 6) * 0.14)

export function butterflies(scene: Scene, level: number) {
  const own = scene.tint ?? MORPHO
  flock(scene, { burst: 46, within: 0.9, every: 0.085, life: 3.4, amount: level }, (n, age, alpha) => {
    const f = flight(scene, n, age, (scale) => Math.max(0.42, scale * 1.5), 0.13)
    const size = Math.max(0.075, f.scale * 0.36)
    butterfly(f.depth > 0.02 ? scene.front : scene.back, n, {
      at: f.at,
      size: size * f.near * mix(0.45, 1.1, rand(n, 5) ** 2) * smooth(0, 0.5, age + 0.12),
      // They fly nose-up more than they fly forwards, rolling as they turn.
      nose: mix(Math.PI / 2, f.heading, 0.55) + Math.sin(age * 3 + n) * 0.25,
      roll: Math.sin(age * 2.2 + n * 1.7) * 0.45,
      beat: mix(2.6, 3.8, rand(n, 7)) * age + rand(n, 10),
      colour: varied(own, n),
      alpha,
      blur: smooth(0.32, 0.7, Math.abs(f.depth)) * 0.6,
      moving: f.moving,
    })
  })
}

const CROW: Colour = [0.1, 0.105, 0.14]

function crow(layer: Quad[], { at, size, nose, roll, beat, colour, alpha, blur, moving }: Bird) {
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
        moving,
      }),
    )
  }
  layer.push(sprite('crowBody', at, size * 0.8, nose - Math.PI / 2, { colour, alpha, blur, moving }))
}

const crowColour = (scene: Scene): Colour => (scene.tint ? mixColour(CROW, scene.tint, 0.28) : CROW)

export function crows(scene: Scene, level: number) {
  const colour = crowColour(scene)
  flock(scene, { burst: 30, within: 0.7, every: 0.16, life: 2.2, amount: level }, (n, age, alpha) => {
    const f = flight(scene, n, age, (scale) => Math.max(0.6, scale * 1.9), 0.2, 1.5)
    const size = Math.max(0.1, f.scale * 0.55)
    crow(scene.back, {
      at: f.at,
      size: size * f.near * mix(0.6, 1.15, rand(n, 5)) * smooth(-0.1, 0.4, age),
      nose: f.heading * 0.75 + (Math.PI / 2) * 0.25,
      roll: Math.sin(age * 2 + n) * 0.35,
      beat: mix(2.2, 3, rand(n, 7)) * age + rand(n, 10),
      colour,
      alpha,
      blur: smooth(0.35, 0.8, Math.abs(f.depth)) * 0.7,
      moving: f.moving,
    })
  })
}

const BLOSSOM: Colour = [1, 0.62, 0.76]

/**
 * One gust of petals. Most burst out from behind the person and settle through the air behind them; a few
 * sweep past close to the camera. None of them changes sides, so nothing blinks across the outline.
 */
export function petals(scene: Scene, level: number) {
  const own = scene.tint ?? BLOSSOM
  flock(scene, { burst: 96, within: 0.8, every: 0.11, life: 3.6, amount: level }, (n, age, alpha) => {
    const close = rand(n, 3) > 0.88
    const from = origin(scene, scene.since - age)
    const swing = mix(0.7, 1.3, rand(n, 5))
    const drift = (t: number): Point => {
      const sway = Math.sin(t * 1.9 * swing + n) * 0.028
      if (close) {
        // In from the left and across below the face, each at its own pace.
        return {
          x: -0.12 + scene.aspect * mix(0.2, 0.62, rand(n, 1)) * t + sway,
          y: mix(0.12, 0.62, rand(n, 2)) - 0.09 * t - 0.03 * t * t + sway,
        }
      }
      const angle = mix(-0.35, Math.PI + 0.35, rand(n, 1))
      const out = mix(0.22, 0.75, Math.sqrt(rand(n, 2))) * (1 - Math.exp(-2.1 * t))
      return {
        x: from.x + Math.cos(angle) * out + 0.05 * t + sway,
        y: from.y + Math.sin(angle) * out - 0.035 * t * t + sway * 0.6,
      }
    }
    const [at, next] = [drift(age), drift(age + 0.02)]
    const flip = Math.sin(age * mix(1.8, 3.4, rand(n, 6)) + n)
    const shade = 0.78 + 0.32 * Math.abs(flip)
    const size = Math.max(0.03, from.scale * 0.15) * mix(0.7, 1.25, rand(n, 7)) * (close ? 1.9 : 1)
    const quad = sprite('petal', at, size, n + age * mix(-1.2, 1.2, rand(n, 8)), {
      colour: mixColour([own[0] * shade, own[1] * shade, own[2] * shade], [1, 1, 1], 0.22 * rand(n, 13)),
      alpha,
      stretch: 0.25 + 0.75 * Math.abs(flip),
      blur: close ? 0.55 : 0,
      moving: [(next.x - at.x) / 0.02, (next.y - at.y) / 0.02],
    })
    ;(close ? scene.front : scene.back).push(quad)
  })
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

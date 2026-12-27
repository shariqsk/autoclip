// Where footage already cuts, to the frame. Clips are looked at a few times a second, which only says that a
// cut is somewhere in between two looks, and a shot that runs a couple of frames past one flashes the next
// scene. So whenever two looks differ, the frames between them are compared one by one: a cut is one jump
// between two neighbouring frames, however dark or alike the scenes are, and movement is spread over them all.

import { signatureDistance, signature, type Gray } from './metrics'

/** A picture small enough to keep one of every look at a clip. */
export function mini(g: Gray): Gray {
  const width = g.width >> 1
  const height = Math.max(1, g.height >> 1)
  const data = new Float32Array(width * height)
  const at = (x: number, y: number) => g.data[Math.min(g.height - 1, y) * g.width + x]
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      data[y * width + x] = (at(2 * x, 2 * y) + at(2 * x + 1, 2 * y) + at(2 * x, 2 * y + 1) + at(2 * x + 1, 2 * y + 1)) / 4
  return { data, width, height }
}

const mean = (xs: ArrayLike<number>) => {
  let sum = 0
  for (let i = 0; i < xs.length; i++) sum += xs[i]
  return sum / xs.length
}

/** Contrast below this is noise, and noise never matches itself. */
const NOISE = 0.0001

/** How alike two pictures are laid out, up to 1, whatever their brightness and contrast. */
export function likeness(a: Gray, b: Gray): number {
  const [ma, mb] = [mean(a.data), mean(b.data)]
  let ab = 0
  let aa = 0
  let bb = 0
  for (let i = 0; i < a.data.length; i++) {
    const [x, y] = [a.data[i] - ma, b.data[i] - mb]
    ab += x * y
    aa += x * x
    bb += y * y
  }
  const floor = NOISE * a.data.length
  return (ab + floor) / Math.sqrt((aa + floor) * (bb + floor))
}

/** How different two pictures are, from 0: in how they're laid out, or in light. */
export const change = (a: Gray, b: Gray) => Math.max(1 - likeness(a, b), signatureDistance(signature(a), signature(b)))

/** Two looks at a clip this different may have a cut between them. */
export const WORTH_A_LOOK = 0.2
/** How big the jump has to be, and how far clear of the movement around it. */
const JUMP = 0.25
const CLEAR = 0.2
const TIMES = 3

/** One frame this unlike the next is a cut or a transition's blur; a camera doesn't move that fast. */
const WILD = 0.5

/**
 * Which of these frames in a row are the first of a new scene. A whip or a zoom from one scene to another
 * changes everything for several frames: it counts from its first frame to the first one after it.
 */
export function cutsAmong(frames: Gray[]): number[] {
  const jumps = frames.slice(1).map((f, i) => change(frames[i], f))
  const over = (least: number) => jumps.flatMap((j, i) => (j > least ? [i + 1] : []))
  if (over(WILD).length > 1) {
    const big = over(JUMP)
    return [big[0], big[big.length - 1]]
  }
  const usual = [...jumps].sort((a, b) => a - b)[(jumps.length - 1) >> 1] ?? 0
  // With only two frames there's no movement to compare with.
  const around = jumps.length > 1 ? usual : 0
  return over(Math.max(JUMP, around + CLEAR, around * TIMES))
}

/** Pictures at least this alike show the same scene. */
const SAME = 0.8

/**
 * Whether a jump between looks `i - 1` and `i` is a flash or a strobe rather than a cut: the scene is back a
 * look or two later, or it's the scene from before the flash that has come back.
 */
export function comesBack(looks: (Gray | undefined)[], i: number): boolean {
  const same = (a?: Gray, b?: Gray) => !!a && !!b && likeness(a, b) > SAME && signatureDistance(signature(a), signature(b)) < 0.3
  return same(looks[i - 1], looks[i + 1]) || same(looks[i - 1], looks[i + 2]) || same(looks[i - 2], looks[i])
}

/** The most looks from the middle of a dissolve to either end. */
const LONGEST = 3
/** How closely a picture has to match a mix of the two scenes, as a share of how much they differ. */
const MIXED = 0.3

/** Whether `m` is one picture showing through the other. Movement never adds up that way. */
function mixes(a: Gray, m: Gray, b: Gray): boolean {
  if (change(a, b) < 0.5) return false
  let along = 0
  let whole = 0
  for (let i = 0; i < a.data.length; i++) {
    const d = b.data[i] - a.data[i]
    along += (m.data[i] - a.data[i]) * d
    whole += d * d
  }
  const share = along / whole
  if (share < 0.2 || share > 0.8) return false
  let off = 0
  for (let i = 0; i < a.data.length; i++) off += (m.data[i] - a.data[i] - share * (b.data[i] - a.data[i])) ** 2
  return Math.sqrt(off / whole) < MIXED
}

/** Dissolves and fades between looks `from` and `to`, as the last look before each and the first one after. */
export function dissolves(looks: (Gray | undefined)[], from: number, to: number, isCut: (look: number) => boolean): [number, number][] {
  const out: [number, number][] = []
  for (let i = from + 1; i < to - 1; i++) {
    for (let w = 1; w <= LONGEST; w++) {
      const [lo, hi] = [i - w, i + w]
      if (lo < from || hi >= to) break
      let clean = true
      for (let k = lo + 1; k <= hi; k++) clean &&= !isCut(k)
      const [a, m, b] = [looks[lo], looks[i], looks[hi]]
      if (!clean || !a || !m || !b) break
      if (!mixes(a, m, b)) continue
      const last = out.at(-1)
      if (last && lo <= last[1]) last[1] = Math.max(last[1], hi)
      else out.push([lo, hi])
      break
    }
  }
  return out
}

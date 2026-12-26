// Effects that put things in the shot, by name. Each reads the scene and adds its quads to it.

import type { TransitionType, VfxId } from '../../types'
import { butterflies, butterflySwarm, crows, crowSwarm, petals } from './flying'
import type { Scene } from './scene'
import { eyes, fists, halo, wings } from './worn'

/** Back to front, for the ones on the same side of the person. */
export const OBJECTS: [VfxId, (scene: Scene, level: number) => void][] = [
  ['halo', halo],
  ['wings', wings],
  ['petals', petals],
  ['crows', crows],
  ['butterflies', butterflies],
  ['fists', fists],
  ['eyes', eyes],
]

/** Swarms that cross the whole frame, hiding a cut, by how far through the transition is. */
export const SWARMS: Partial<Record<TransitionType, (scene: Scene, progress: number) => void>> = {
  butterflies: butterflySwarm,
  crows: crowSwarm,
}

export type { Quad, Scene } from './scene'

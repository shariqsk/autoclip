// Who the footage is about. Screen time alone doesn't say: whoever sits across the table for one scene
// can be on screen as long as the lead. What sets the main people apart is that the footage keeps coming
// back to them, close up and in the middle of the frame. So time in one place counts for less the more
// there is of it, and being all over the footage counts for a lot.
//
// Leads are whoever stands out this way. The people around them keep turning up where they are. Someone
// who's in it once is neither, however good that one scene was. Picks made by hand always win.

import type { ClipFaces, Person } from '../types'

export interface Cast {
  /** Who it's about, most prominent first. */
  leads: string[]
  /** The people around them: they come back, and share scenes with a lead. */
  crew: string[]
  /** Whether the leads were chosen by hand. */
  chosen: boolean
}

export const NO_CAST: Cast = { leads: [], crew: [], chosen: false }

/**
 * Seconds of footage taken as one scene: a sixth of it, within reason. In half a minute of clips a few
 * seconds are a scene; in an episode they aren't. Every few scenes are one part of a clip.
 */
const SCENE = { share: 1 / 6, shortest: 4, longest: 20 }
const PART = 3
/** A face this tall, as a share of the frame, has all the attention a face can get. */
const CLOSE_UP = 0.35
/** What being in every part of the footage is worth, against being in next to none of it. */
const EVERYWHERE = 0.6

/**
 * Leads are at least this prominent next to the first of them, when that one is all over the footage. The
 * less of it any one person is in, the more it's about several, and the less it takes to be one of them.
 */
const LEAD = { of: 0.6, atLeast: 0.4 }
/** There are no more of them than this. */
const MOST_LEADS = 4
/** With this many parts or more, someone in fewer than this share of them isn't who the footage is about. */
const SPREAD = { parts: 4, reach: 0.2 }
/** Less prominent than this next to the lead is background. */
const CREW = 0.08
const MOST_CREW = 6
/** The share of their scenes (or of the leads', if those are fewer) that someone has with a lead to be around them. */
const AROUND = 0.4
/** Footage with fewer scenes than this has no room for anyone to come back in. */
const FEW_SCENES = 3

interface Part {
  /** 0 and up: how much the footage is about them. */
  prominence: number
  /** 0–1: how much of the footage they turn up in. */
  reach: number
  scenes: Set<string>
  /** Whether they're seen again after a scene or more without them, or in another clip. */
  comesBack: boolean
}

/** How much the footage is about each person in it, by their id. */
export function prominence(faces: Record<string, ClipFaces>): { of: Map<string, Part>; parts: number; scenes: number } {
  const length = Object.values(faces).reduce((sum, { step, sightings }) => {
    const times = sightings.map((f) => f.t)
    return sum + (times.length ? times.reduce((a, b) => Math.max(a, b)) - times.reduce((a, b) => Math.min(a, b)) + step : 0)
  }, 0)
  const sceneLength = Math.min(SCENE.longest, Math.max(SCENE.shortest, length * SCENE.share))
  const attention = new Map<string, Map<string, number>>()
  const seenIn = new Map<string, Set<string>>()
  const seenAt = new Map<string, { clipId: string; t: number }>()
  const back = new Set<string>()
  const parts = new Set<string>()
  const scenes = new Set<string>()
  for (const [clipId, { step, sightings }] of Object.entries(faces)) {
    const biggest = new Map<number, number>()
    for (const f of sightings) biggest.set(f.t, Math.max(biggest.get(f.t) ?? 0, f.box[3]))
    for (const { t, box, personId } of [...sightings].sort((a, b) => a.t - b.t)) {
      const scene = `${clipId}@${Math.floor(t / sceneLength)}`
      const part = `${clipId}@${Math.floor(t / (sceneLength * PART))}`
      parts.add(part)
      scenes.add(scene)
      if (!personId) continue
      const [x, , width, height] = box
      const close = Math.min(1, height / CLOSE_UP)
      const central = 1 - Math.abs(x + width / 2 - 0.5)
      const seconds = step * close * central * (height / biggest.get(t)!)
      const theirs = attention.get(personId) ?? new Map<string, number>()
      attention.set(personId, theirs.set(scene, (theirs.get(scene) ?? 0) + seconds))
      const last = seenAt.get(personId)
      if (last && (last.clipId !== clipId || t - last.t > sceneLength)) back.add(personId)
      seenAt.set(personId, { clipId, t })
      seenIn.set(personId, (seenIn.get(personId) ?? new Set()).add(part))
    }
  }
  const of = new Map<string, Part>()
  for (const [id, theirs] of attention) {
    const reach = seenIn.get(id)!.size / parts.size
    const held = [...theirs.values()].reduce((sum, seconds) => sum + Math.sqrt(seconds), 0)
    of.set(id, { prominence: held * (1 - EVERYWHERE + EVERYWHERE * reach), reach, scenes: new Set(theirs.keys()), comesBack: back.has(id) })
  }
  return { of, parts: parts.size, scenes: scenes.size }
}

/** The main people: the leads, and the ones around them. */
export function castFrom(people: Person[], faces: Record<string, ClipFaces>): Cast {
  const { of, parts, scenes } = prominence(faces)
  const weight = (p: Person) => of.get(p.id)?.prominence ?? 0
  const ranked = people.filter((p) => of.has(p.id)).sort((a, b) => weight(b) - weight(a))
  const stars = ranked.filter((p) => p.role === 'star')
  const free = ranked.filter((p) => p.role === null)

  const spread = free.filter((p) => parts < SPREAD.parts || of.get(p.id)!.reach >= SPREAD.reach)
  const enough = spread.length ? weight(spread[0]) * LEAD.of * (LEAD.atLeast + (1 - LEAD.atLeast) * of.get(spread[0].id)!.reach) : 0
  const leads = stars.length ? stars : spread.filter((p) => weight(p) >= enough).slice(0, MOST_LEADS)
  if (!leads.length) return NO_CAST

  const theirs = new Set(leads.flatMap((p) => [...of.get(p.id)!.scenes]))
  const least = CREW * Math.max(...leads.map(weight))
  const crew = free.filter((p) => {
    if (leads.includes(p) || weight(p) < least) return false
    const { scenes: own, comesBack } = of.get(p.id)!
    return (comesBack || scenes < FEW_SCENES) && [...own].filter((s) => theirs.has(s)).length >= Math.min(own.size, theirs.size) * AROUND
  })
  return { leads: leads.map((p) => p.id), crew: crew.slice(0, MOST_CREW).map((p) => p.id), chosen: stars.length > 0 }
}

/** What a shot of each main person is worth next to one of the first lead. */
const WORTH = { lead: 0.95, crew: 0.6 }

/** The main people and what a shot of each is worth, 0–1, the first lead first. */
export const worthOf = ({ leads, crew, chosen }: Cast): Map<string, number> =>
  new Map([
    // Leads picked by hand are all as wanted as each other.
    ...leads.map((id, i) => [id, i && !chosen ? WORTH.lead : 1] as const),
    ...crew.map((id) => [id, WORTH.crew] as const),
  ])

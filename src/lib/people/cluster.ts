// Grouping faces into people. The same person's fingerprints sit close together, but not always close
// enough: in shows and matches people turn away, cry, wear hats and stand in the dark, and one face can
// be further from itself than from a stranger's. So a face isn't judged alone. Looks that follow a face
// through a shot are tied together first, then groups are joined by how close they are on average, and
// two faces seen side by side are never one person. People found before keep their name and role.

import type { ClipFaces, FaceSighting, Person } from '../types'

/** Groups are one person when their faces are this far apart on average. */
const SAME = 0.6
/** The same place on screen from one look to the next forgives this much. */
const FOLLOWED = 0.65
/** How much of a smaller group may be seen next to a bigger one before they can't be one person: a face or two may have been misplaced. */
const TOGETHER = 0.1
/** How near a group has to be to someone found before to be them, and to be one more look of someone already matched. */
const KNOWN = 0.5
const ANOTHER_LOOK = 0.4

/** How near a stray face has to be to a person to be taken for them, and how much nearer than to the next one. */
const LIKELY = { within: 0.72, margin: 0.1 }

/**
 * Narrower than this share of the picture a face is too few pixels for a fingerprint. Blurs look more
 * like each other than like the people they are, so they'd all be grouped as one person.
 */
const LEGIBLE = 0.06

/** Whether a face is big enough to say whose it is. */
export const isLegible = (f: Pick<FaceSighting, 'box'>) => f.box[2] >= LEGIBLE

export const distance = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let s = 0
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2
  return Math.sqrt(s)
}

interface Member {
  clipId: string
  index: number
}

interface Group {
  members: Member[]
  /** Of the fingerprints, and of their squared lengths: enough to know how far apart two groups are on average. */
  sum: Float64Array
  squares: number
  /** The frames they're in. */
  looks: Set<string>
}

const centroidOf = (g: Group) => Array.from(g.sum, (v) => v / g.members.length)

/** How far apart the faces of two groups are on average, squared. */
function squaredApart(a: Group, b: Group): number {
  let dot = 0
  for (let k = 0; k < a.sum.length; k++) dot += a.sum[k] * b.sum[k]
  const [n, m] = [a.members.length, b.members.length]
  return Math.max(0, a.squares / n + b.squares / m - (2 * dot) / (n * m))
}

function sideBySide(a: Group, b: Group): boolean {
  const [few, many] = a.looks.size < b.looks.size ? [a.looks, b.looks] : [b.looks, a.looks]
  let shared = 0
  for (const look of few) if (many.has(look)) shared++
  return shared > few.size * TOGETHER
}

const union = (a: Group, b: Group): Group => ({
  members: [...a.members, ...b.members],
  sum: a.sum.map((v, k) => v + b.sum[k]),
  squares: a.squares + b.squares,
  looks: new Set([...a.looks, ...b.looks]),
})

const groupOf = (clipId: string, index: number, f: FaceSighting): Group => ({
  members: [{ clipId, index }],
  sum: Float64Array.from(f.descriptor),
  squares: f.descriptor.reduce((s, v) => s + v * v, 0),
  looks: new Set([`${clipId}@${f.t}`]),
})

/** How much two boxes cover each other, 0–1. */
function overlap([ax, ay, aw, ah]: FaceSighting['box'], [bx, by, bw, bh]: FaceSighting['box']): number {
  const w = Math.min(ax + aw, bx + bw) - Math.max(ax, bx)
  const h = Math.min(ay + ah, by + bh) - Math.max(ay, by)
  if (w <= 0 || h <= 0) return 0
  return (w * h) / (aw * ah + bw * bh - w * h)
}

/** The faces of a clip, tied together where one stays in place from look to look. */
function followed(clipId: string, { step, sightings }: ClipFaces): Group[] {
  const out: Group[] = []
  let last: { face: FaceSighting; at: number }[] = []
  const faces = sightings.map((face, index) => ({ face, index })).filter(({ face }) => isLegible(face))
  faces.sort((a, b) => a.face.t - b.face.t)
  for (let i = 0; i < faces.length;) {
    const { t } = faces[i].face
    const now: typeof last = []
    for (; i < faces.length && faces[i].face.t === t; i++) {
      const { face, index } = faces[i]
      const group = groupOf(clipId, index, face)
      const before = last
        .filter((l) => t - l.face.t < step * 1.5 && !now.some((n) => n.at === l.at) && overlap(l.face.box, face.box) > 0.3)
        .map((l) => ({ ...l, d: distance(l.face.descriptor, face.descriptor) }))
        .filter((l) => l.d < FOLLOWED)
        .sort((a, b) => a.d - b.d)[0]
      const at = before?.at ?? out.length
      out[at] = before ? union(out[at], group) : group
      now.push({ face, at })
    }
    last = now
  }
  return out
}

/** Join the two closest groups, over and over, until none are close enough to be one person. */
function merge(groups: Group[]): Group[] {
  const n = groups.length
  const joined = [...groups]
  const gone = new Uint8Array(n)
  // How far apart every two groups are, squared, and which pairs were seen side by side.
  const apart = new Float32Array(n * n)
  const blocked = new Uint8Array(n * n)
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) apart[i * n + j] = apart[j * n + i] = squaredApart(groups[i], groups[j])

  const nearest = new Int32Array(n).fill(-1)
  const find = (i: number) => {
    let best = SAME * SAME
    nearest[i] = -1
    for (let j = 0; j < n; j++) {
      if (j === i || gone[j] || blocked[i * n + j] || apart[i * n + j] >= best) continue
      best = apart[i * n + j]
      nearest[i] = j
    }
  }
  for (let i = 0; i < n; i++) find(i)

  for (;;) {
    let i = -1
    for (let k = 0; k < n; k++) {
      if (!gone[k] && nearest[k] >= 0 && (i < 0 || apart[k * n + nearest[k]] < apart[i * n + nearest[i]])) i = k
    }
    if (i < 0) return joined.filter((_, k) => !gone[k])
    const j = nearest[i]
    if (sideBySide(joined[i], joined[j])) {
      blocked[i * n + j] = blocked[j * n + i] = 1
      find(i)
      find(j)
      continue
    }
    const [a, b] = [joined[i].members.length, joined[j].members.length]
    joined[i] = union(joined[i], joined[j])
    gone[j] = 1
    // Averages of averages: no need to look at the faces again.
    for (let k = 0; k < n; k++) {
      if (gone[k] || k === i) continue
      apart[i * n + k] = apart[k * n + i] = (a * apart[i * n + k] + b * apart[j * n + k]) / (a + b)
      blocked[i * n + k] = blocked[k * n + i] = 0
    }
    find(i)
    for (let k = 0; k < n; k++) {
      if (gone[k] || k === i) continue
      if (nearest[k] === i || nearest[k] === j) find(k)
      else if (apart[k * n + i] < (nearest[k] < 0 ? SAME * SAME : apart[k * n + nearest[k]])) nearest[k] = i
    }
  }
}

/** Whose each group is, of the people found before. A person can own several (they were merged by hand), and then those are one person again. */
function recognise(groups: Group[], previous: Person[]): (Person | undefined)[] {
  const matches = groups.map((g, i) => {
    const centroid = centroidOf(g)
    let person: Person | undefined
    let d = KNOWN
    for (const p of previous) {
      for (const look of p.centroids) {
        const here = distance(centroid, look)
        if (here < d) {
          d = here
          person = p
        }
      }
    }
    return { i, person, d }
  })
  const known: (Person | undefined)[] = groups.map(() => undefined)
  const taken = new Set<string>()
  for (const { i, person, d } of matches.sort((a, b) => a.d - b.d)) {
    if (!person || (taken.has(person.id) && d > ANOTHER_LOOK)) continue
    taken.add(person.id)
    known[i] = person
  }
  return known
}

export function findPeople(faces: Record<string, ClipFaces>, previous: Person[] = []): { people: Person[]; personOf: Map<string, string> } {
  // Clip by clip first: there are far fewer pairs to compare that way.
  const groups = merge(Object.entries(faces).flatMap(([clipId, cf]) => merge(followed(clipId, cf))))
  groups.sort((a, b) => b.members.length - a.members.length)

  // Someone seen once or twice is a passer-by, not cast. So is a face in the crowd of a long video,
  // unless a clip is theirs: a short clip's lead counts however much other footage there is.
  const total = groups.reduce((n, g) => n + g.members.length, 0)
  const leads = (g: Group) =>
    Object.entries(faces).some(([clipId, cf]) => g.members.filter((m) => m.clipId === clipId).length >= cf.sightings.length * 0.2)
  const kept = groups.filter((g) => g.members.length >= 3 && (g.members.length >= total * 0.01 || leads(g)))

  // Turned away or half hidden, someone can be too unlike themselves to group with. One who's still
  // clearly nearer to one person than to anyone else is them, not a stranger.
  const people = [...kept]
  for (const g of groups) {
    if (kept.includes(g)) continue
    const [first, second] = kept
      .map((k, i) => ({ i, d: sideBySide(k, g) ? Infinity : Math.sqrt(squaredApart(k, g)) }))
      .sort((x, y) => x.d - y.d)
    if (first?.d < LIKELY.within && (second?.d ?? Infinity) - first.d > LIKELY.margin) people[first.i] = union(people[first.i], g)
  }

  const known = recognise(people, previous)
  const byPerson = new Map<string, { prev?: Person; groups: Group[] }>()
  people.forEach((g, i) => {
    const prev = known[i]
    const id = prev?.id ?? `person-${Date.now().toString(36)}-${i}`
    const entry = byPerson.get(id) ?? { prev, groups: [] }
    entry.groups.push(g)
    byPerson.set(id, entry)
  })

  const personOf = new Map<string, string>()
  const found = [...byPerson].map(([id, { prev, groups: theirs }]): Person => {
    for (const m of theirs.flatMap((g) => g.members)) personOf.set(keyOf(m.clipId, m.index), id)
    // Keep looks merged by hand even if this footage doesn't show them.
    const centroids = [...theirs.map(centroidOf), ...(prev?.centroids ?? [])]
      .filter((c, i, all) => all.findIndex((o) => distance(o, c) < 0.15) === i)
      .slice(0, 8)
      .map((c) => c.map((v) => Math.round(v * 10000) / 10000))
    return { ...NOBODY, ...prev, id, centroids }
  })
  return { people: recount(markFaces(faces, personOf), found), personOf }
}

const NOBODY: Omit<Person, 'id' | 'centroids'> = {
  name: '',
  role: null,
  sightings: 0,
  seconds: 0,
  clipIds: [],
  best: { clipId: '', t: 0, box: [0, 0, 0, 0] },
}

const keyOf = (clipId: string, index: number) => `${clipId}#${index}`

/** The faces with each marked as the person it was grouped into. */
export const markFaces = (faces: Record<string, ClipFaces>, personOf: Map<string, string>): Record<string, ClipFaces> =>
  Object.fromEntries(
    Object.entries(faces).map(([clipId, cf]) => [
      clipId,
      { ...cf, sightings: cf.sightings.map((s, i) => ({ ...s, personId: personOf.get(keyOf(clipId, i)) })) },
    ]),
  )

/**
 * The people in these clips and no others, by the faces marked as theirs: anyone who was only in a clip
 * that's gone is gone too, and so is a portrait taken from one.
 */
export function recount(faces: Record<string, ClipFaces>, people: Person[]): Person[] {
  const seen = new Map<string, { sightings: number; seconds: number; clipIds: string[]; best: Person['best']; size: number }>()
  for (const [clipId, { step, sightings }] of Object.entries(faces)) {
    for (const { personId, box, score, t } of sightings) {
      if (!personId) continue
      const p = seen.get(personId) ?? { sightings: 0, seconds: 0, clipIds: [], best: NOBODY.best, size: 0 }
      seen.set(personId, p)
      p.sightings++
      p.seconds += step
      if (!p.clipIds.includes(clipId)) p.clipIds.push(clipId)
      if (box[3] * score > p.size) Object.assign(p, { size: box[3] * score, best: { clipId, t, box } })
    }
  }
  return people
    .flatMap((p) => {
      const now = seen.get(p.id)
      if (!now) return []
      const { size: _size, seconds, ...counted } = now
      return { ...p, ...counted, seconds: Math.round(seconds), thumb: faces[p.best.clipId] ? p.thumb : undefined }
    })
    .sort((a, b) => b.seconds - a.seconds)
}

import { describe, expect, it } from 'vitest'
import type { ClipAnalysis, ClipFaces, FaceSighting } from '../types'
import { distance, findPeople, markFaces, recount } from './cluster'
import { faceFocus, framedOn, presence } from './presence'

// Deterministic pseudo-random numbers.
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
}

/** A fingerprint for each of three people, and noisy sightings of them (like real footage). */
function footage(): Record<string, ClipFaces> {
  const r = rng(7)
  const ids = [0, 1, 2].map(() => Array.from({ length: 128 }, () => (r() - 0.5) * 0.18))
  const sight = (who: number, t: number, h: number): FaceSighting => ({
    t,
    box: [0.4, 0.2, h * 0.8, h],
    score: 0.9,
    descriptor: Float32Array.from(ids[who], (v) => v + (r() - 0.5) * 0.02),
  })
  return {
    a: {
      step: 0.5,
      sightings: [
        ...Array.from({ length: 30 }, (_, i) => sight(0, i * 0.5, 0.2)),
        ...Array.from({ length: 8 }, (_, i) => sight(1, i * 0.5, 0.1)),
      ],
    },
    b: {
      step: 0.5,
      sightings: [
        ...Array.from({ length: 12 }, (_, i) => sight(0, i * 0.5, 0.3)),
        ...Array.from({ length: 10 }, (_, i) => sight(2, 6 + i * 0.5, 0.12)),
        sight(1, 20, 0.1),
      ],
    },
  }
}

describe('finding people', () => {
  it('groups the same face across clips and ranks people by screen time', () => {
    const faces = footage()
    const { people, personOf } = findPeople(faces)
    expect(people).toHaveLength(3)
    const [main] = people
    expect(main.sightings).toBe(42)
    expect(main.clipIds.sort()).toEqual(['a', 'b'])
    // The portrait is their biggest face.
    expect(main.best.clipId).toBe('b')
    expect(personOf.get('a#0')).toBe(main.id)
    expect(personOf.get('b#0')).toBe(main.id)
  })

  it('knows someone who looks different from shot to shot, by following them through the shots in between', () => {
    const faces = footage()
    const [from, to] = [faces.a.sightings[0].descriptor, Float32Array.from({ length: 128 }, (_, i) => (i % 3 ? 0.04 : -0.06))]
    expect(distance(from, to)).toBeGreaterThan(0.6)
    // Turning their head: each look is close to the last, and the last is far from the first.
    faces.turn = {
      step: 0.5,
      sightings: Array.from({ length: 9 }, (_, i) => ({
        ...faces.a.sightings[0],
        t: i * 0.5,
        descriptor: from.map((v, k) => v + ((to[k] - v) * i) / 8),
      })),
    }
    const { people, personOf } = findPeople(faces)
    expect(people).toHaveLength(3)
    expect(personOf.get('turn#8')).toBe(personOf.get('a#0'))
  })

  it('never takes two people seen side by side for one, however alike', () => {
    const faces = footage()
    const twin = (f: FaceSighting): FaceSighting => ({ ...f, box: [0.1, 0.2, 0.16, 0.2], descriptor: f.descriptor.map((v) => v + 0.02) })
    faces.a.sightings.push(...faces.a.sightings.slice(0, 30).map(twin))
    const { personOf } = findPeople(faces)
    expect(personOf.get('a#38')).toBeDefined()
    expect(personOf.get('a#38')).not.toBe(personOf.get('a#0'))
  })

  it('makes nobody out of faces too small to tell apart', () => {
    const faces = footage()
    for (const { sightings } of Object.values(faces)) for (const f of sightings) f.box = [0.4, 0.2, 0.03, 0.05]
    expect(findPeople(faces).people).toEqual([])
  })

  it('drops passers-by seen only once or twice', () => {
    const faces = footage()
    faces.a.sightings.push({ ...faces.a.sightings[0], descriptor: Float32Array.from({ length: 128 }, () => 0.5) })
    expect(findPeople(faces).people).toHaveLength(3)
  })

  it('finds the lead of a short new clip next to a long video full of faces', () => {
    const faces = footage()
    const star = faces.a.sightings[0]
    faces.long = { step: 2.5, sightings: Array.from({ length: 600 }, (_, i) => ({ ...star, t: i * 2.5 })) }
    const before = findPeople(faces).people
    const someoneNew = Float32Array.from({ length: 128 }, (_, i) => (i % 2 ? 0.09 : -0.09))
    faces.added = { step: 0.75, sightings: Array.from({ length: 5 }, (_, i) => ({ ...star, t: i * 0.75, descriptor: someoneNew })) }
    const after = findPeople(faces, before).people
    expect(after).toHaveLength(before.length + 1)
    expect(after.some((p) => p.clipIds.includes('added'))).toBe(true)
  })

  /** People found in some footage, with its faces marked as theirs. */
  const known = (faces: Record<string, ClipFaces>) => {
    const { people, personOf } = findPeople(faces)
    return { people, faces: markFaces(faces, personOf) }
  }

  it('keeps names and roles when more footage comes in', () => {
    const { people, faces } = known(footage())
    const [first] = people
    const picked = { ...first, name: 'Red corner', role: 'star' as const, decidedIn: first.clipIds }
    const again = findPeople({ ...faces, more: footage().b }, [picked, ...people.slice(1)]).people
    expect(again).toHaveLength(3)
    expect(again[0]).toMatchObject({ id: first.id, name: 'Red corner', role: 'star', sightings: 54 })
  })

  it('knows people when their clip is searched again', () => {
    const [first, ...rest] = known(footage()).people
    const picked = { ...first, role: 'cut' as const, decidedIn: first.clipIds }
    expect(findPeople(footage(), [picked, ...rest]).people[0]).toMatchObject({ id: first.id, role: 'cut' })
  })

  it('never takes someone new for someone found before because they look alike', () => {
    // Blurry faces: each is far from the next, which makes their averages nearer than one person's can be
    // in two lights. Face by face, these are two people.
    const r = rng(3)
    const blurry = (look: number[]) =>
      footage()
        .a.sightings.slice(0, 30)
        .map((f) => ({ ...f, descriptor: Float32Array.from(look, (v) => v + (r() - 0.5) * 0.1186) }))
    const look = [...footage().a.sightings[0].descriptor]
    const lookalike = look.map((v, i) => v + (i % 2 ? 0.03 : -0.03))
    const { people, faces } = known({ old: { step: 0.5, sightings: blurry(look) } })
    const [cut] = people
    const picked = { ...cut, name: 'Kept out', role: 'cut' as const, decidedIn: ['old'], thumb: 'blob:old' }
    const both = { ...faces, new: { step: 0.5, sightings: blurry(lookalike) } }
    const found = findPeople(both, [picked])
    const someone = found.people.find((p) => p.id === found.personOf.get('new#0'))!
    expect(distance(someone.centroids[0], cut.centroids[0])).toBeLessThan(0.4)
    expect(someone).toMatchObject({ name: '', role: null, clipIds: ['new'] })
    expect(found.people.find((p) => p.id === cut.id)).toMatchObject({ role: 'cut', clipIds: ['old'] })
  })

  it('remembers people merged by hand as one person', () => {
    const { people, faces } = known(footage())
    const [, b, c] = people
    const merged = { ...b, name: 'Same person', decidedIn: b.clipIds }
    for (const { sightings } of Object.values(faces)) for (const f of sightings) if (f.personId === c.id) f.personId = b.id
    const again = findPeople(faces, [people[0], merged]).people
    expect(again).toHaveLength(2)
    expect(again.find((p) => p.id === b.id)).toMatchObject({ name: 'Same person', sightings: b.sightings + c.sightings })
  })
})

describe('the cast of the clips in the bin', () => {
  const found = findPeople(footage())
  const before = { people: found.people, faces: markFaces(footage(), found.personOf) }
  const named = before.people.map((p, i) => ({ ...p, name: `Person ${i}`, decidedIn: ['a'], thumb: `blob:${p.best.clipId}` }))
  const { b, ...left } = before.faces
  const after = { people: recount(left, named) }

  it('marks every face with the person it belongs to', () => {
    expect(b.sightings[0].personId).toBe(before.people[0].id)
  })

  it('drops people who were only in a clip that was taken out', () => {
    const onlyInB = named.filter((p) => p.clipIds.every((id) => id === 'b'))
    expect(onlyInB).toHaveLength(1)
    expect(after.people.map((p) => p.id)).not.toContain(onlyInB[0].id)
    expect(after.people).toHaveLength(2)
  })

  it('keeps the rest, counted without that clip and without portraits from it', () => {
    expect(after.people[0]).toMatchObject({ id: named[0].id, name: 'Person 0', clipIds: ['a'], sightings: 30 })
    expect(after.people[0].best.clipId).toBe('a')
    expect(after.people.every((p) => p.thumb !== 'blob:b')).toBe(true)
  })

  it('forgets what was decided about someone along with the clips it was decided on', () => {
    const decided = named.map((p) => ({ ...p, role: 'cut' as const, decidedIn: ['b'] }))
    expect(recount(left, decided)[0]).toMatchObject({ id: named[0].id, name: '', role: null, thumb: undefined })
    expect(recount(before.faces, decided)[0].role).toBe('cut')
  })

  it('has nobody in it once every clip is gone', () => {
    expect(recount({}, named)).toEqual([])
  })
})

describe('where the cast is on screen', () => {
  const analysis = (n: number): ClipAnalysis => {
    const times = Array.from({ length: n }, (_, i) => i * 0.2)
    const half = times.map(() => 0.5)
    return {
      duration: n * 0.2,
      width: 1920,
      height: 1080,
      fps: 30,
      times,
      motion: half,
      brightness: half,
      sharpness: half,
      loudness: half,
      focusX: half,
      focusY: half,
      interest: half,
      cuts: [],
    }
  }

  it('marks the moments a star is on screen and pulls the framing onto them', () => {
    const faces = footage()
    const { personOf } = findPeople(faces)
    faces.b.sightings.forEach((s, i) => (s.personId = personOf.get(`b#${i}`)))
    const starId = faces.b.sightings[0].personId!
    const a = analysis(80)
    const p = presence(a, faces.b, new Map([[starId, 1]]), new Set())!
    // The star is in the first six seconds of clip b, and someone else after that.
    expect(p.star[5]).toBeGreaterThan(0.9)
    expect(p.star[60]).toBe(0)
    const framed = framedOn(a, faceFocus(a, faces.b, new Map([[starId, 1]])))
    expect(framed.focusX[10]).toBeGreaterThan(0.5)
    expect(framed.focusX[70]).toBeCloseTo(0.5)
  })

  it('keeps a shot with whoever is in it while they face away, up to the cut', () => {
    const a = { ...analysis(50), cuts: [6] }
    const [who] = footage().a.sightings
    const faces: ClipFaces = {
      step: 0.5,
      sightings: [
        { ...who, t: 1, personId: 'lead' },
        { ...who, t: 5, personId: 'stranger' },
      ],
    }
    const p = presence(a, faces, new Map([['lead', 1]]), new Set())!
    const at = (xs: number[], t: number) => xs[Math.round(t / 0.2)]
    expect(at(p.star, 1)).toBeGreaterThan(at(p.star, 2.4))
    expect(at(p.star, 2.4)).toBeGreaterThan(0)
    expect(at(p.others, 5.8)).toBeGreaterThan(0)
    // A new shot, with nobody known in it.
    expect([at(p.star, 6.4), at(p.others, 6.4)]).toEqual([0, 0])
  })

  it('has nothing to go on without main people, or anyone cut', () => {
    expect(presence(analysis(10), footage().a, new Map(), new Set())).toBeNull()
  })
})

describe('framing on faces', () => {
  const times = Array.from({ length: 10 }, (_, i) => i * 0.5)
  const a = { times, duration: 5, cuts: [2.8] } as ClipAnalysis
  const face = (t: number, x: number, h: number, personId?: string): FaceSighting => ({
    t,
    box: [x - h * 0.4, 0.3, h * 0.8, h],
    score: 0.9,
    descriptor: new Float32Array(128),
    personId,
  })

  it('frames on the biggest face, or between two of about the same size', () => {
    const faces: ClipFaces = { step: 0.5, sightings: [face(0, 0.2, 0.3), face(0, 0.8, 0.1), face(2, 0.3, 0.2), face(2, 0.7, 0.19)] }
    const f = faceFocus(a, faces, new Map())!
    expect(f[0]!.x).toBeCloseTo(0.2, 2)
    // Two faces of a size, facing off: frame between them.
    expect(f[4]!.x).toBeCloseTo(0.5, 2)
    // No face, no opinion: framing follows the action there.
    expect(f[9]).toBeNull()
  })

  it('ignores small faces in the background, so the action stays in frame', () => {
    // A wide shot: the crowd behind the cage, nobody close to camera.
    const faces: ClipFaces = { step: 0.5, sightings: [face(0, 0.2, 0.08), face(0, 0.3, 0.07), face(1, 0.8, 0.25)] }
    const f = faceFocus(a, faces, new Map())!
    expect(f[0]).toBeNull()
    expect(f[2]!.x).toBeCloseTo(0.8, 2)
  })

  it('frames on your star even when someone else is bigger', () => {
    const faces: ClipFaces = { step: 0.5, sightings: [face(0, 0.2, 0.4), face(0, 0.85, 0.15, 'star')] }
    expect(faceFocus(a, faces, new Map([['star', 1]]))![0]!.x).toBeCloseTo(0.85, 2)
  })

  it('stays with one of two leads through a scene, and may change at the cut', () => {
    const main = new Map([
      ['one', 1],
      ['two', 0.95],
    ])
    // The second leans in for a moment, and has the next scene to themselves.
    const sizes = [
      [0.3, 0.2],
      [0.3, 0.35],
      [0.3, 0.2],
      [0, 0.3],
      [0, 0.3],
    ]
    const sightings = sizes.flatMap(([one, two], t) => [...(one ? [face(t, 0.25, one, 'one')] : []), face(t, 0.75, two, 'two')])
    const xs = faceFocus(a, { step: 1, sightings }, main)!.map((f) => Math.round(f!.x * 100) / 100)
    expect(xs.slice(0, 6)).toEqual(Array(6).fill(0.25))
    expect(xs.slice(8)).toEqual([0.75, 0.75])
  })
})

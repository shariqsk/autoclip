import { describe, expect, it } from 'vitest'
import { getStyle } from '../edit/presets'
import type { Hit, Shot } from '../types'
import { STYLES, TRANSITION_NAMES } from '../edit/presets'
import { EFFECT_IDS, EFFECTS, VFX_IDS } from './catalog'
import { frameNeedsPerson, NO_VFX, shotsNeedPerson, vfxAt } from './levels'
import { UNREAD, type Reason, type ShotRead } from './moments'
import { direct, getPack, PACKS } from './packs'
import { applyStack, effectLevel, type PackChoice } from './stack'

const hero: Shot = {
  id: 'h',
  clipId: 'c',
  start: 4,
  end: 6,
  srcStart: 0,
  speed: { kind: 'constant', speed: 1 },
  transition: { type: 'cut', duration: 0 },
  fx: { pulse: 0.05, shake: 0.5, rgb: 0, flash: 0.5, push: 0 },
  phase: 'hero',
  reason: '',
  energy: 1,
}
const style = getStyle('cinematic')
const stack = (levels: Parameters<typeof applyStack>[1]['levels'], shot = hero, intensity = 1, pack: PackChoice = 'raw') =>
  applyStack([shot], { style, pack, levels, intensity, hits: [{ time: shot.start, strength: 1, kind: 'drop' }] })[0]

describe('the effect stack', () => {
  it('adds an effect the style leaves out, and removes one it has', () => {
    expect(stack({}).vfx!.lightning).toBeUndefined()
    expect(stack({ lightning: 0.8 }).vfx!.lightning).toBeCloseTo(0.8)
    expect(stack({ rgb: 1, shake: 0, flash: 0 }).fx).toMatchObject({ rgb: expect.any(Number), shake: 0, flash: 0 })
    expect(stack({ rgb: 1 }).fx.rgb).toBeGreaterThan(0.5)
  })

  it('gives an effect you add a moment, and weather the whole shot', () => {
    const shot = stack({ butterflies: 1, rain: 0.5 })
    expect(shot.vfx).toMatchObject({ butterflies: 1, rain: 0.5 })
    expect(shot.cue).toMatchObject({ ids: ['butterflies'], at: 4 })
  })

  it('leaves what was set by hand on a shot alone', () => {
    const own = { ...hero, fxByHand: true, vfx: { rain: 0.4, shockwave: 0 } }
    const out = stack({ shake: 0, shockwave: 1, rain: 1 }, own, 0.5)
    expect(out.fx).toEqual(own.fx)
    expect(out.vfx!.rain).toBe(0.4)
    expect(out.vfx!.shockwave).toBeUndefined()
  })

  it('goes quiet with the strength at zero', () => {
    expect(stack({ shockwave: 1, aura: 1 }, hero, 0).vfx).toEqual({})
  })
})

describe('packs', () => {
  /** A drop, then a run of shots that each hold for a second and a half. */
  const run = (mood?: Shot['mood']) => [
    { ...hero, phase: 'intro' as const, start: 0, end: 4 },
    hero,
    ...Array.from({ length: 12 }, (_, i) => ({
      ...hero,
      id: `r${i}`,
      phase: 'ride' as const,
      mood,
      start: 6 + i * 1.5,
      end: 7.5 + i * 1.5,
    })),
  ]

  it('only use effects and transitions that exist, within range', () => {
    for (const p of PACKS) {
      for (const scene of [p.base, p.signature, p.close, ...p.ideas, ...(p.openings ?? [])])
        for (const [id, level] of Object.entries(scene ?? {})) {
          expect(EFFECTS).toHaveProperty(id)
          expect(level).toBeGreaterThan(0)
          expect(level).toBeLessThanOrEqual(1)
        }
      for (const t of p.transitions) expect(TRANSITION_NAMES).toHaveProperty(t)
    }
    for (const s of STYLES) expect(PACKS.map((p) => p.id)).toContain(s.pack)
  })

  const shots = run('aura')
  const hits: Hit[] = shots.map((s, i) => ({ time: s.start, strength: 0.9, kind: i === 1 ? 'drop' : 'downbeat' }))
  const nothing: Record<Reason, number> = { stare: 0, strike: 0, triumph: 0, quiet: 0 }
  const showing = (fits: Partial<Record<Reason, number>>, movement = 0.1): ShotRead => ({
    fits: { ...nothing, ...fits },
    movement,
    person: 0.9,
    peak: null,
  })
  const ideasOf = (id: Parameters<typeof getPack>[0], reads: ShotRead[], on = hits) =>
    direct(shots, getPack(id), { hits: on, reads }).map((s) => s.idea)

  it('are rare: each idea once, with room around it', () => {
    for (const pack of PACKS.filter((p) => p.ideas.length > 1)) {
      const seen = ideasOf(
        pack.id,
        shots.map(() => showing({ stare: 0.8, strike: 0.8, triumph: 0.6, quiet: 0.6 })),
      ).flatMap((i) => i ?? [])
      const names = seen.filter((i) => i.levels !== pack.close).map((i) => Object.keys(i.levels).join())
      expect(names.length).toBeGreaterThan(1)
      expect(new Set(names).size).toBe(names.length)
      expect(seen.length).toBeLessThan(shots.length / 2)
      seen.slice(1).forEach((i, k) => expect(i.at - seen[k].until).toBeGreaterThan(2))
    }
  })

  it('need the footage: nothing happens over shots with nobody in them', () => {
    const empty = shots.map(() => ({ ...showing({}), person: 0.1 }))
    expect(ideasOf('metamorphosis', empty).every((i) => !i)).toBe(true)
  })

  it('need the song: nothing happens where no beat lands', () => {
    const reads = shots.map(() => ({ ...showing({ stare: 0.9 }), person: 0.2 }))
    expect(ideasOf('metamorphosis', reads, []).every((i) => !i)).toBe(true)
  })

  it('go on the shot that suits them, not on the drop for its own sake', () => {
    const reads = shots.map((_, i) => (i === 6 ? showing({ stare: 0.9 }) : showing({ strike: 0.9 }, 0.8)))
    const ideas = ideasOf('metamorphosis', reads)
    expect(ideas[6]?.levels).toHaveProperty('butterflies')
    expect(ideas.filter((i) => i?.levels.butterflies)).toHaveLength(1)
  })

  it('hold back until the drop', () => {
    const reads = shots.map(() => showing({ stare: 0.9 }))
    expect(ideasOf('divine', reads)[0]).toBeUndefined()
  })

  it('open shots the way Matchday cuts, most of the time', () => {
    const scenes = direct(shots, getPack('matchday'), { hits, reads: shots.map(() => UNREAD) })
    expect(scenes.slice(1).every((s) => s.levels.blackout || s.levels.floodlight || s.levels.focus)).toBe(true)
  })

  it('follow your changes, and None is nothing at all', () => {
    const dress = { style: getStyle('phonk'), pack: 'phantom' as const, levels: { crows: 0, rain: 0.5 } }
    expect(effectLevel(dress, 'crows')).toBe(0)
    expect(effectLevel(dress, 'rain')).toBe(0.5)
    expect(stack({ crows: 0 }, hero, 1, 'phantom').vfx).not.toHaveProperty('crows')
    expect(EFFECT_IDS.every((id) => effectLevel({ style: getStyle('phonk'), pack: 'clean', levels: {} }, id) === 0)).toBe(true)
  })

  it('move the camera differently from one shot to the next', () => {
    const shots = applyStack(run(), { style, pack: 'raw', levels: {}, intensity: 1, hits: [] }).slice(2, 6)
    expect(new Set(shots.map((s) => `${s.fx.pulse.toFixed(3)} ${s.fx.push.toFixed(3)}`)).size).toBe(4)
  })
})

describe('effects over time', () => {
  const shot = { ...hero, vfx: { shockwave: 1, embers: 0.5 } }
  const drop: Hit = { time: 4, strength: 1, kind: 'drop' }
  const level = (t: number, id: (typeof VFX_IDS)[number], hits = [drop]) => vfxAt(shot, hits, t).levels[VFX_IDS.indexOf(id)]

  it('fires on the drop and is gone a moment later', () => {
    expect(level(4.03, 'shockwave')).toBe(1)
    expect(level(4.7, 'shockwave')).toBe(0)
    expect(level(5.5, 'embers')).toBe(0.5)
  })

  it('ignores quiet hits, and keeps the opening frame clean', () => {
    expect(level(5.02, 'shockwave', [{ time: 5, strength: 0.4, kind: 'downbeat' }])).toBe(0)
    expect(level(0.02, 'shockwave', [{ time: 0, strength: 1, kind: 'drop' }])).toBe(0)
  })

  it('starts a moment on the music, and lets it go', () => {
    const cued: Shot = { ...hero, end: 10, vfx: { butterflies: 1, rain: 0.5 }, cue: { ids: ['butterflies'], at: 5, until: 7 } }
    const at = (t: number, id: (typeof VFX_IDS)[number]) => vfxAt(cued, [], t).levels[VFX_IDS.indexOf(id)]
    expect([at(4.9, 'butterflies'), at(5.5, 'butterflies'), at(7.1, 'butterflies')]).toEqual([0, 1, 0])
    expect(at(6.75, 'butterflies')).toBeCloseTo(0.5)
    expect(at(4.9, 'rain')).toBe(0.5)
    expect(vfxAt(cued, [], 5.5).since).toBeCloseTo(0.5)
    expect(vfxAt(cued, [], 5.5).shot[0]).toBeCloseTo(1.5)
  })

  it('looks for the person only when something needs them', () => {
    expect(frameNeedsPerson(NO_VFX)).toBe(false)
    expect(frameNeedsPerson(vfxAt({ ...hero, vfx: { aura: 0.5 } }, [], 4.5))).toBe(true)
    expect(shotsNeedPerson([hero, { ...hero, vfx: { rain: 1 } }])).toBe(false)
    expect(shotsNeedPerson([hero, { ...hero, vfx: { butterflies: 0.3 } }])).toBe(true)
  })

  it('brings what is tied to the person in after a transition and out before the next', () => {
    const worn = { ...hero, vfx: { butterflies: 1, embers: 1 } }
    const at = (t: number, id: (typeof VFX_IDS)[number]) => vfxAt(worn, [], t, [4.2, 5.8]).levels[VFX_IDS.indexOf(id)]
    expect(at(4.1, 'butterflies')).toBe(0)
    expect(at(4.1, 'embers')).toBe(1)
    expect(at(5, 'butterflies')).toBe(1)
    expect(at(5.9, 'butterflies')).toBe(0)
    // On a hard cut they're simply there.
    expect(vfxAt(worn, [], 4.01).levels[VFX_IDS.indexOf('butterflies')]).toBe(1)
  })
})

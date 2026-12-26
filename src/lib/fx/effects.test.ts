import { describe, expect, it } from 'vitest'
import { getStyle } from '../edit/presets'
import type { Hit, Shot } from '../types'
import { STYLES, TRANSITION_NAMES } from '../edit/presets'
import { EFFECT_IDS, EFFECTS, VFX, VFX_IDS } from './catalog'
import { frameNeeds, NO_VFX, shotsNeed, vfxAt } from './levels'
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
  applyStack([shot], { style, pack, levels, intensity })[0]

describe('the effect stack', () => {
  it('adds an effect the style leaves out, and removes one it has', () => {
    expect(stack({}).vfx!.lightning).toBeUndefined()
    expect(stack({ lightning: 0.8 }).vfx!.lightning).toBeCloseTo(0.8)
    expect(stack({ rgb: 1, shake: 0, flash: 0 }).fx).toMatchObject({ rgb: expect.any(Number), shake: 0, flash: 0 })
    expect(stack({ rgb: 1 }).fx.rgb).toBeGreaterThan(0.5)
  })

  it('keeps effects to the parts of the arc they belong in', () => {
    expect(stack({ shockwave: 1 }).vfx!.shockwave).toBe(1)
    expect(stack({ shockwave: 1 }, { ...hero, phase: 'intro' }).vfx!.shockwave).toBeUndefined()
  })

  it('burns brighter on a pose than on someone beaten', () => {
    const at = (mood: Shot['mood']) => stack({ aura: 0.5 }, { ...hero, mood }).vfx!.aura ?? 0
    expect(at('aura')).toBeGreaterThan(at('fight'))
    expect(at('low')).toBe(0)
  })

  it('gives an effect you add time to be seen', () => {
    const quick = { ...hero, phase: 'flurry' as const, end: hero.start + 0.4 }
    expect(stack({ butterflies: 1 }, quick).vfx!.butterflies).toBeUndefined()
    expect(stack({ butterflies: 1 }, { ...quick, end: hero.start + 1.2 }).vfx!.butterflies).toBeGreaterThan(0.5)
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
      for (const scene of [p.base, p.open, p.drop, p.close, ...p.poses, ...p.action])
        for (const [id, level] of Object.entries(scene ?? {})) {
          expect(EFFECTS).toHaveProperty(id)
          expect(level).toBeGreaterThan(0)
          expect(level).toBeLessThanOrEqual(1)
        }
      for (const t of p.transitions) expect(TRANSITION_NAMES).toHaveProperty(t)
    }
    for (const s of STYLES) expect(PACKS.map((p) => p.id)).toContain(s.pack)
  })

  it('never play the same idea twice running, and rest in between', () => {
    for (const pack of PACKS.filter((p) => p.id !== 'clean' && p.id !== 'raw' && p.id !== 'tape')) {
      const big = VFX_IDS.filter((id) => VFX[id].needs && !pack.base[id])
      const ideas = direct(run('aura'), pack).map((s) => big.filter((id) => s[id]).join('+'))
      const shown = ideas.slice(1, -1).filter(Boolean)
      expect(new Set(shown).size).toBeGreaterThan(2)
      shown.slice(1).forEach((idea, i) => expect(idea).not.toBe(shown[i]))
      expect(ideas.slice(1, -1).filter((idea) => !idea).length).toBeGreaterThan(3)
    }
  })

  it('leave someone beaten alone', () => {
    const scenes = direct(run('low'), getPack('divine')).slice(2, -1)
    expect(scenes.every((s) => !s.wings && !s.gold && !s.halo)).toBe(true)
  })

  it('follow your changes, and None is nothing at all', () => {
    const dress = { style: getStyle('phonk'), pack: 'phantom' as const, levels: { crows: 0, rain: 0.5 } }
    expect(effectLevel(dress, 'crows')).toBe(0)
    expect(effectLevel(dress, 'rain')).toBe(0.5)
    expect(stack({ crows: 0 }, hero, 1, 'phantom').vfx).toMatchObject({ shadow: 1, eyes: 1 })
    expect(EFFECT_IDS.every((id) => effectLevel({ style: getStyle('phonk'), pack: 'clean', levels: {} }, id) === 0)).toBe(true)
  })

  it('move the camera differently from one shot to the next', () => {
    const shots = applyStack(run(), { style, pack: 'raw', levels: {}, intensity: 1 }).slice(2, 6)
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

  it('looks for the person, and their body, only when something needs it', () => {
    const none = { matte: false, pose: false }
    expect(frameNeeds(NO_VFX)).toEqual(none)
    expect(frameNeeds(vfxAt({ ...hero, vfx: { aura: 0.5 } }, [], 4.5))).toEqual({ matte: true, pose: false })
    expect(shotsNeed([hero, { ...hero, vfx: { rain: 1 } }])).toEqual(none)
    expect(shotsNeed([hero, { ...hero, vfx: { wings: 0.3 } }])).toEqual({ matte: true, pose: true })
  })

  it('brings what is tied to the person in after a transition and out before the next', () => {
    const worn = { ...hero, vfx: { wings: 1, embers: 1 } }
    const at = (t: number, id: (typeof VFX_IDS)[number]) => vfxAt(worn, [], t, [4.2, 5.8]).levels[VFX_IDS.indexOf(id)]
    expect(at(4.1, 'wings')).toBe(0)
    expect(at(4.1, 'embers')).toBe(1)
    expect(at(5, 'wings')).toBe(1)
    expect(at(5.9, 'wings')).toBe(0)
    // On a hard cut they're simply there.
    expect(vfxAt(worn, [], 4.01).levels[VFX_IDS.indexOf('wings')]).toBe(1)
  })
})

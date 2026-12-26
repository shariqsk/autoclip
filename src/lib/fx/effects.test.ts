import { describe, expect, it } from 'vitest'
import { getStyle } from '../edit/presets'
import type { Hit, Shot } from '../types'
import { EFFECT_IDS, EFFECT_PACKS, EFFECTS, packLevels, packOf, VFX_IDS } from './catalog'
import { needsMatte, NO_VFX, shotsNeedMatte, vfxAt } from './levels'
import { applyStack, effectLevel } from './stack'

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
const stack = (levels: Parameters<typeof applyStack>[1]['levels'], shot = hero, intensity = 1) =>
  applyStack([shot], { style, levels, intensity })[0]

describe('the effect stack', () => {
  it('adds an effect the style leaves out, and removes one it has', () => {
    expect(style.vfx?.lightning).toBeUndefined()
    expect(stack({ lightning: 0.8 }).vfx!.lightning).toBeCloseTo(0.8)
    expect(stack({ rgb: 1, shake: 0, flash: 0 }).fx).toMatchObject({ rgb: expect.any(Number), shake: 0, flash: 0 })
    expect(stack({ rgb: 1 }).fx.rgb).toBeGreaterThan(0.5)
  })

  it('keeps effects to the parts of the arc they belong in', () => {
    expect(stack({ impact: 1 }).vfx!.impact).toBe(1)
    expect(stack({ impact: 1 }, { ...hero, phase: 'intro' }).vfx!.impact).toBeUndefined()
  })

  it('burns brighter on a pose than on someone beaten', () => {
    const at = (mood: Shot['mood']) => stack({ aura: 0.5 }, { ...hero, mood }).vfx!.aura ?? 0
    expect(at('aura')).toBeGreaterThan(at('fight'))
    expect(at('low')).toBe(0)
  })

  it('leaves what was set by hand on a shot alone', () => {
    const own = { ...hero, fxByHand: true, vfx: { rain: 0.4, impact: 0 } }
    const out = stack({ shake: 0, impact: 1, rain: 1 }, own, 0.5)
    expect(out.fx).toEqual(own.fx)
    expect(out.vfx!.rain).toBe(0.4)
    expect(out.vfx!.impact).toBeUndefined()
  })

  it('goes quiet with the strength at zero', () => {
    expect(stack({ impact: 1, aura: 1 }, hero, 0).vfx).toEqual({})
  })
})

describe('effect packs', () => {
  it('only name effects that exist, within range', () => {
    for (const p of EFFECT_PACKS)
      for (const [id, level] of Object.entries(p.levels ?? {})) {
        expect(EFFECTS).toHaveProperty(id)
        expect(level).toBeGreaterThan(0)
        expect(level).toBeLessThanOrEqual(1)
      }
  })

  it('replace everything else, and are recognised until something changes', () => {
    for (const p of EFFECT_PACKS) expect(packOf(packLevels(p))?.id).toBe(p.id)
    const anime = packLevels(EFFECT_PACKS.find((p) => p.id === 'anime')!)
    expect(effectLevel(getStyle('phonk'), anime, 'rain')).toBe(0)
    expect(packOf({ ...anime, rain: 0.5 })).toBeUndefined()
    const clean = packLevels(EFFECT_PACKS.find((p) => p.id === 'clean')!)
    expect(EFFECT_IDS.every((id) => effectLevel(getStyle('phonk'), clean, id) === 0)).toBe(true)
  })
})

describe('effects over time', () => {
  const shot = { ...hero, vfx: { impact: 1, embers: 0.5 } }
  const drop: Hit = { time: 4, strength: 1, kind: 'drop' }
  const level = (t: number, id: (typeof VFX_IDS)[number], hits = [drop]) => vfxAt(shot, hits, t).levels[VFX_IDS.indexOf(id)]

  it('fires on the drop and is gone a moment later', () => {
    expect(level(4.03, 'impact')).toBe(1)
    expect(level(4.4, 'impact')).toBe(0)
    expect(level(5.5, 'embers')).toBe(0.5)
  })

  it('ignores quiet hits, and keeps the opening frame clean', () => {
    expect(level(5.02, 'impact', [{ time: 5, strength: 0.4, kind: 'downbeat' }])).toBe(0)
    expect(level(0.02, 'impact', [{ time: 0, strength: 1, kind: 'drop' }])).toBe(0)
  })

  it('asks for the person cut out only when something needs it', () => {
    expect(needsMatte(NO_VFX)).toBe(false)
    expect(needsMatte(vfxAt({ ...hero, vfx: { aura: 0.5 } }, [], 4.5))).toBe(true)
    expect(shotsNeedMatte([hero, { ...hero, vfx: { rain: 1 } }])).toBe(false)
    expect(shotsNeedMatte([hero, { ...hero, vfx: { spotlight: 0.3 } }])).toBe(true)
  })
})

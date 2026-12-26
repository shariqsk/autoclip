import { describe, expect, it } from 'vitest'
import type { EditPlan, Shot } from '../types'
import { STYLES, TRANSITION_NAMES } from './presets'
import { chooseTransitions, PICKABLE, sameMoment, styleTransitions, transitionLength } from './transitions'

const shot = (i: number, patch: Partial<Shot> = {}): Shot => ({
  id: `s${i}`,
  clipId: `c${i % 3}`,
  start: i,
  end: i + 1,
  srcStart: i * 5,
  speed: { kind: 'constant', speed: 1 },
  transition: { type: 'cut', duration: 0 },
  fx: { pulse: 0, shake: 0, rgb: 0, flash: 0, push: 0 },
  phase: 'intro',
  reason: '',
  energy: 0.5,
  ...patch,
})
const plan = (shots: Shot[]): EditPlan => ({ songStart: 0, songEnd: shots.length, shots, hits: [], captions: [], seed: 5, bpm: 120 })
const many = plan(Array.from({ length: 40 }, (_, i) => shot(i)))
const used = (shots: Shot[]) => new Set(shots.map((s) => s.transition.type).filter((t) => t !== 'cut'))

describe('choosing transitions', () => {
  it('uses every one picked and nothing else, never twice running', () => {
    const shots = chooseTransitions(many, ['burn', 'shatter', 'whip'])
    expect(used(shots)).toEqual(new Set(['burn', 'shatter', 'whip']))
    const seq = shots.map((s) => s.transition.type).filter((t) => t !== 'cut')
    seq.slice(1).forEach((t, i) => expect(t).not.toBe(seq[i]))
  })

  it('is hard cuts only when nothing is picked', () => expect(used(chooseTransitions(many, [])).size).toBe(0))

  it('leaves locked shots and ones set by hand alone', () => {
    const own = { type: 'spin', duration: 0.3, byHand: true } as const
    const shots = chooseTransitions(plan([shot(0), shot(1, { transition: own }), shot(2, { locked: true })]), ['fade'])
    expect(shots[1].transition).toEqual(own)
    expect(shots[2].transition.type).toBe('cut')
  })

  it('never blends a moment into itself', () => {
    const run = plan(Array.from({ length: 20 }, (_, i) => shot(i, { clipId: 'one', srcStart: i })))
    expect(used(chooseTransitions(run, ['fade'])).size).toBe(0)
    expect(sameMoment({ source: 'a', at: 1 }, { source: 'b', at: 1 })).toBe(false)
  })

  it('fits inside the shots on both sides', () => {
    expect(transitionLength('burn', 0.4, { start: 0, end: 0.5 }, { start: 0.5, end: 4 })).toBeLessThanOrEqual(0.3)
    expect(transitionLength('cut', 0.4, { start: 0, end: 5 }, { start: 5, end: 9 })).toBe(0)
  })

  it('offers everything the styles use', () => {
    expect(new Set([...PICKABLE, 'cut', 'panels'])).toEqual(new Set(Object.keys(TRANSITION_NAMES)))
    for (const s of STYLES) for (const t of styleTransitions(s)) expect(PICKABLE).toContain(t)
  })
})

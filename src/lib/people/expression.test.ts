import { describe, expect, it } from 'vitest'
import type { ClipAnalysis, ClipFaces, Expression, FaceSighting } from '../types'
import { faceMoods, foldExpression } from './expression'

const face = (t: number, height: number, expression?: Expression, personId?: string): FaceSighting => ({
  t,
  box: [0.4, 0.2, height * 0.6, height],
  score: 0.9,
  descriptor: new Float32Array(128),
  expression,
  personId,
})
const analysis = { times: [0, 0.5, 1, 1.5, 2, 2.5, 3] } as ClipAnalysis
const SAD: Expression = { sad: 1, happy: 0, steely: 0 }
const HAPPY: Expression = { sad: 0, happy: 1, steely: 0 }
const moods = (sightings: FaceSighting[], main: string[] = []) =>
  faceMoods(analysis, { step: 0.75, sightings } as ClipFaces, new Map(main.map((id) => [id, 1])))

describe('reading faces', () => {
  it('folds seven expressions into three', () => {
    const none = { neutral: 0, happy: 0, sad: 0, angry: 0, fearful: 0, disgusted: 0, surprised: 0 }
    expect(foldExpression({ ...none, neutral: 1 })).toEqual({ sad: 0, happy: 0, steely: 1 })
    expect(foldExpression({ ...none, sad: 0.8, fearful: 0.2 }).sad).toBeCloseTo(0.94)
    expect(foldExpression({ ...none, sad: 1, fearful: 1 }).sad).toBe(1)
  })

  it('follows the biggest face at each moment', () => {
    const m = moods([face(0.4, 0.4, SAD), face(0.4, 0.1, HAPPY), face(2.6, 0.2, HAPPY)])!
    expect([m.sad[1], m.happy[1], m.size[1]]).toEqual([1, 0, 1])
    expect(m.happy[5]).toBe(1)
    // Nobody in shot around 1.5 s.
    expect(m.size[3]).toBe(0)
  })

  it('only reads the main people once there are any', () => {
    const m = moods([face(0.4, 0.4, SAD, 'rival'), face(0.4, 0.2, HAPPY, 'star')], ['star'])!
    expect([m.sad[1], m.happy[1]]).toEqual([0, 1])
  })

  it('feels nothing from strangers, but still says somebody is there', () => {
    const m = moods([face(0.4, 0.4, SAD, 'stranger')], ['star'])!
    expect([m.sad[1], m.size[1], m.anyone[1]]).toEqual([0, 0, 1])
  })

  it('has nothing to say without expressions', () => {
    expect(moods([face(0.4, 0.4)])).toBeNull()
    expect(faceMoods(analysis, undefined, new Map())).toBeNull()
  })
})

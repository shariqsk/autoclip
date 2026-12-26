import { describe, expect, it } from 'vitest'
import type { Clip, ClipAnalysis } from '../lib/types'
import { analyzedClips } from './useFootage'

const clip = (id: string, patch: Partial<Clip> = {}): Clip =>
  ({ id, name: id, kind: 'video', url: `blob:${id}`, thumbs: [], analysis: null, status: 'analyzing', progress: 0, ...patch }) as Clip
const analysis = { duration: 10 } as ClipAnalysis

describe('analyzed clips', () => {
  it('stays the same list while another clip is being read', () => {
    const read = clip('a', { analysis, status: 'ready' })
    const first = analyzedClips([read, clip('b')], [])
    expect(first.map((c) => c.id)).toEqual(['a'])
    expect(analyzedClips([{ ...read, pin: 'hero' }, clip('b', { progress: 0.5 })], first)).toBe(first)
  })

  it('changes when a clip arrives, leaves or is read again', () => {
    const a = clip('a', { analysis })
    const b = clip('b', { analysis })
    const first = analyzedClips([a, b], [])
    expect(analyzedClips([a], first)).not.toBe(first)
    expect(analyzedClips([a, { ...b, analysis: { ...analysis } }], first)).not.toBe(first)
  })
})

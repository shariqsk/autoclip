import { describe, expect, it } from 'vitest'
import type { AssignableClip } from './assign'
import { suits } from './suits'

function clip(kind: 'video' | 'image', duration: number, motion: number, face = 0, cuts: number[] = []): AssignableClip {
  const times = Array.from({ length: Math.max(1, Math.round(duration / 0.5)) }, (_, i) => i * 0.5)
  const flat = (v: number) => times.map(() => v)
  return {
    id: `${kind}${duration}${motion}`,
    kind,
    analysis: {
      duration,
      width: 1920,
      height: 1080,
      fps: 30,
      times,
      motion: flat(motion),
      brightness: flat(0.5),
      sharpness: flat(0.5),
      loudness: flat(0),
      focusX: flat(0.5),
      focusY: flat(0.5),
      interest: flat(0.5),
      cuts,
    },
    faces: { anyone: flat(face), size: flat(face), sad: flat(0.3), happy: flat(0), steely: flat(0) },
  }
}

describe('the packs footage suits', () => {
  it('is a slideshow for a bin of photos', () => {
    expect(suits([clip('image', 0, 0), clip('image', 0, 0), clip('image', 0, 0), clip('video', 20, 0.5)])[0]).toBe('repeat')
  })
  it('is a quiet one for a scene', () => {
    expect(suits([clip('video', 90, 0.1, 0.7)])[0]).toBe('quiet')
  })
  it('is one play for a short clip with a long take in it, and highlights for a whole match', () => {
    expect(suits([clip('video', 25, 0.6, 0, [9, 13, 17])])[0]).toBe('matchday')
    expect(suits([clip('video', 600, 0.6)])[0]).toBe('hype')
  })
  it('says nothing without footage, or about benched clips', () => {
    expect(suits([])).toEqual([])
    expect(suits([{ ...clip('video', 90, 0.1), pin: 'skip' }])).toEqual([])
  })
})

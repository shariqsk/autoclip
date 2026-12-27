import { describe, expect, it } from 'vitest'
import { analyzeSong } from '../audio/analyze'
import { synthesizeDemoSong } from '../demo/song'
import type { CaptionWord, ClipAnalysis } from '../types'
import type { AssignableClip } from './assign'
import { lineFrom, sentencesOf } from './line'
import { makePlan } from './plan'

const song = analyzeSong(synthesizeDemoSong(22050).samples, { sampleRate: 22050 })

const analysis = (duration: number, cuts: number[] = []): ClipAnalysis => {
  const times = Array.from({ length: Math.round(duration / 0.2) }, (_, i) => i * 0.2)
  const flat = (v: number) => times.map(() => v)
  return {
    duration,
    width: 1280,
    height: 720,
    fps: 24,
    times,
    motion: flat(0.2),
    brightness: flat(0.5),
    sharpness: flat(0.6),
    loudness: flat(0.5),
    focusX: flat(0.5),
    focusY: flat(0.5),
    interest: times.map((t) => 0.4 + 0.3 * Math.sin(t)),
    cuts,
  }
}
const video = (id: string, duration: number, cuts?: number[]): AssignableClip => ({ id, kind: 'video', analysis: analysis(duration, cuts) })

/** Words a third of a second long, one after another. */
const say = (text: string, from: number): CaptionWord[] =>
  text.split(' ').map((w, i) => ({ text: w, start: from + i / 3, end: from + (i + 0.9) / 3 }))

describe('what is said in a clip', () => {
  it('is split into sentences, at full stops and at silences', () => {
    const said = sentencesOf([...say('Hello friend. Are you there?', 10), ...say('nobody answered', 16)])
    expect(said.map((s) => s.text)).toEqual(['Hello friend.', 'Are you there?', 'nobody answered'])
  })

  it('never runs on for ever when nobody pauses', () => {
    const said = sentencesOf(say(Array.from({ length: 120 }, () => 'and').join(' '), 0))
    for (const s of said) expect(s.end - s.start).toBeLessThanOrEqual(14)
  })
})

describe('an edit led by a line', () => {
  const words = say('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen.', 20)
  const line = lineFrom('scene', sentencesOf(words))
  const clips = [video('scene', 60), video('other', 60)]
  const make = (from = clips) =>
    makePlan(song, from, { style: 'monologue', story: 'auto', length: 30, flow: 'peaks', variety: 0.3, seed: 2, line })
  const speaking = (p: ReturnType<typeof make>) => p.shots.filter((s) => s.reason === 'Saying the line')

  it('finishes just before the drop', () => {
    const p = make()
    const drop = p.shots.find((s) => s.phase === 'hero')!.start
    const end = p.line!.at + line.end - line.start
    expect(drop - end).toBeGreaterThanOrEqual(0)
    expect(drop - end).toBeLessThan(2)
  })

  it('shows whoever is speaking in sync, and cuts away between', () => {
    const p = make()
    const shots = speaking(p)
    expect(shots.length).toBeGreaterThan(0)
    for (const s of shots) {
      expect(s.clipId).toBe('scene')
      expect(s.speed).toEqual({ kind: 'constant', speed: 1 })
      expect(s.srcStart - line.start).toBeCloseTo(s.start - p.line!.at, 5)
    }
    p.shots.forEach((s, i) => expect(shots.includes(s) && shots.includes(p.shots[i + 1])).toBe(false))
    expect(p.shots.some((s) => s.reason.startsWith('A cutaway'))).toBe(true)
  })

  it('stays off the speaker where the scene itself cuts', () => {
    const cuts = Array.from({ length: 119 }, (_, i) => (i + 1) / 2)
    expect(speaking(make([video('scene', 60, cuts), video('other', 60)]))).toEqual([])
  })

  it('goes back to the music when the clip is gone or benched', () => {
    expect(make([clips[1]]).line).toBeUndefined()
    expect(make([{ ...clips[0], pin: 'skip' }, clips[1]]).line).toBeUndefined()
  })
})

import { describe, expect, it, vi } from 'vitest'
import { catchUpRate, Decks, type Cue, type NextCue } from './decks'

/** A <video> that takes until `arrive()` to reach the frame it was sent to. */
class FakeVideo {
  paused = true
  seeking = false
  readyState = 0
  playbackRate = 1
  src = ''
  position = 0
  seeks: number[] = []
  private listeners: Record<string, () => void> = {}
  get currentTime() {
    return this.position
  }
  set currentTime(t: number) {
    this.position = t
    this.seeking = true
    this.seeks.push(t)
  }
  addEventListener(type: string, run: unknown) {
    this.listeners[type] = run as () => void
  }
  private onFrame: ((now: number, frame: { mediaTime: number }) => void) | null = null
  requestVideoFrameCallback(run: (now: number, frame: { mediaTime: number }) => void) {
    this.onFrame = run
    return 1
  }
  /** Show the next picture. */
  show(mediaTime = this.position) {
    this.onFrame?.(0, { mediaTime })
  }
  arrive() {
    this.seeking = false
    this.readyState = 4
    this.listeners.seeked()
  }
  play = vi.fn(async () => void (this.paused = false))
  pause = vi.fn(() => void (this.paused = true))
  load() {}
  removeAttribute() {}
}

function setup() {
  const videos: FakeVideo[] = []
  let time = 0
  const decks = new Decks(
    () => {
      videos.push(new FakeVideo())
      return videos.at(-1)! as unknown as HTMLVideoElement
    },
    () => {},
    () => time,
  )
  return { decks, videos, wait: (s: number) => (time += s) }
}

const cue = (shot: number, at: number, clip = 'one'): Cue => ({ shotId: `s${shot}`, clipId: clip, url: `blob:${clip}`, at })

const next = (shot: number, at: number, patch: Partial<NextCue> = {}): NextCue => ({
  ...cue(shot, at),
  from: 0,
  rate: 1,
  wait: 2,
  ...patch,
})

describe('decks', () => {
  it('has the next shots waiting just before their first frame while one plays', () => {
    const { decks, videos } = setup()
    decks.assign([cue(1, 3)], [next(2, 40), next(3, 12)])
    // The one on screen comes first.
    expect(videos.map((v) => v.position)).toEqual([3])
    videos[0].arrive()
    decks.assign([cue(1, 3)], [next(2, 40), next(3, 12, { from: 12 })])
    expect(videos.map((v) => v.position)).toEqual([3, 39.82, 11.82])
    expect(decks.picture(cue(2, 40))).toBeNull()
    videos.forEach((v) => v.arrive())
    decks.roll(cue(1, 3), 1)
    expect(videos.map((v) => v.paused)).toEqual([false, true, true])
    expect(decks.picture(cue(2, 40))).toBe(videos[1])
  })

  it('has the next shot moving by the time it is on screen', () => {
    const { decks, videos, wait } = setup()
    const at = (left: number) => next(2, 40, { wait: left })
    decks.assign([cue(1, 3)])
    videos[0].arrive()
    decks.assign([cue(1, 3)], [at(1)])
    videos[1].arrive()
    decks.prepare(at(1))
    expect(videos[1].paused).toBe(true)
    // A run-up of 0.18 s, and a little for the player's clock to get going.
    decks.prepare(at(0.2))
    expect(videos[1].paused).toBe(false)
    wait(0.1)
    videos[1].position = 39.86
    videos[1].show()
    decks.prepare(at(0.14))
    expect(videos[1].playbackRate).toBe(1)
    decks.assign([at(0)])
    videos[1].position = 40
    decks.roll(cue(2, 40), 1)
    expect(videos[1].seeks).toEqual([39.82])
  })

  it('never shows the scene before while a shot runs up through it', () => {
    const { decks, videos } = setup()
    const shot = { ...cue(2, 40), from: 39.95 }
    decks.assign([shot])
    videos[0].arrive()
    videos[0].show(39.9)
    expect(decks.picture(shot)).toBeNull()
    videos[0].show(39.95)
    expect(decks.picture(shot)).toBe(videos[0])
  })

  it('numbers the pictures, so a repaint of the same one can be told from a new one', () => {
    const { decks, videos } = setup()
    const shot = cue(1, 3)
    decks.assign([shot])
    videos[0].arrive()
    const first = decks.frame(shot)
    expect(decks.frame(shot)).toBe(first)
    videos[0].show()
    expect(decks.frame(shot)).not.toBe(first)
  })

  it('never opens more than a handful of players, however many clips there are', () => {
    const { decks, videos } = setup()
    for (let i = 0; i < 30; i++) {
      decks.assign([0, 1, 2, 3].map((k) => cue(i + k, i, `clip${i + k}`)))
      videos.forEach((v) => v.arrive())
      expect(decks.picture(cue(i, i, `clip${i}`))).not.toBeNull()
    }
    expect(videos.length).toBeLessThanOrEqual(5)
  })

  it('catches up on a small delay without jumping', () => {
    const { decks, videos } = setup()
    decks.assign([cue(1, 5)])
    videos[0].arrive()
    decks.roll(cue(1, 5), 1)
    videos[0].position = 5.02
    videos[0].show()
    decks.roll(cue(1, 5.2), 1)
    expect(videos[0].seeks).toEqual([5])
    expect(videos[0].playbackRate).toBeGreaterThan(1)
    videos[0].position = 5.4
    decks.roll(cue(1, 5.4), 1)
    expect(videos[0].playbackRate).toBe(1)
  })

  it('jumps once when far behind, aiming for where the edit will be by then', () => {
    const { decks, videos, wait } = setup()
    decks.assign([cue(1, 0)])
    videos[0].arrive()
    // Teach it that jumps take half a second here.
    for (let i = 1; i <= 20; i++) {
      decks.hold(cue(1, i * 10))
      wait(0.5)
      videos[0].arrive()
    }
    const before = videos[0].seeks.length
    decks.roll(cue(1, 300), 1)
    decks.roll(cue(1, 300.1), 1)
    expect(videos[0].seeks.length).toBe(before + 1)
    expect(videos[0].seeks.at(-1)).toBeCloseTo(300.5, 1)
  })

  it('stops the shots that have left the screen and closes clips that have left the project', () => {
    const { decks, videos } = setup()
    decks.assign([cue(1, 0, 'one'), cue(2, 0, 'two')])
    videos.forEach((v) => v.arrive())
    decks.roll(cue(1, 0, 'one'), 1)
    decks.assign([cue(2, 0, 'two')])
    expect(videos[0].paused).toBe(true)
    decks.keepOnly((id) => id === 'one')
    expect(decks.picture(cue(2, 0, 'two'))).toBeNull()
  })
})

describe('catching up', () => {
  it('leaves a shot in sync at its own speed', () => {
    expect(catchUpRate(1, 0.01)).toBe(1)
    expect(catchUpRate(0.5, -0.02)).toBe(0.5)
  })

  it('speeds up by at most half and drops back gently, within what browsers can play', () => {
    expect(catchUpRate(1, 0.39)).toBe(1.5)
    expect(catchUpRate(1, -5)).toBe(0.85)
    expect(catchUpRate(0.05, 0)).toBe(0.0625)
    expect(catchUpRate(14, 5)).toBe(16)
  })
})

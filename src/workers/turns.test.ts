import { afterEach, describe, expect, it, vi } from 'vitest'
import { heardPlaying, pacer, whenNotPlaying } from './turns'

afterEach(() => {
  heardPlaying(false)
  vi.useRealTimers()
})

const settled = async (p: Promise<void>) => {
  let done = false
  void p.then(() => (done = true))
  await Promise.resolve()
  await Promise.resolve()
  return () => done
}

describe('taking turns with playback', () => {
  it('holds heavy work until the edit stops', async () => {
    expect((await settled(whenNotPlaying()))()).toBe(true)
    heardPlaying(true)
    const waiting = whenNotPlaying()
    const done = await settled(waiting)
    expect(done()).toBe(false)
    heardPlaying(false)
    await waiting
    expect(done()).toBe(true)
  })

  it('keeps waiting when the edit stops and starts again straight away', async () => {
    heardPlaying(true)
    const done = await settled(whenNotPlaying())
    heardPlaying(false)
    heardPlaying(true)
    await Promise.resolve()
    await Promise.resolve()
    expect(done()).toBe(false)
  })

  it('rests light work in proportion to each step, and only while playing', async () => {
    vi.useFakeTimers()
    const rest = pacer()
    heardPlaying(true)
    vi.advanceTimersByTime(30)
    const done = await settled(rest())
    await vi.advanceTimersByTimeAsync(59)
    expect(done()).toBe(false)
    await vi.advanceTimersByTimeAsync(2)
    expect(done()).toBe(true)
    heardPlaying(false)
    expect((await settled(rest()))()).toBe(true)
  })
})

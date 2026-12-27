import { describe, expect, it } from 'vitest'
import { ShotReader } from './shot-reader'

function reader(frames: (string | null)[]) {
  const log = { decoded: 0, closed: false }
  async function* decode() {
    try {
      for (const canvas of frames) {
        log.decoded++
        yield canvas === null ? null : { canvas }
      }
    } finally {
      log.closed = true
    }
  }
  return { log, reader: new ShotReader<string>(decode()) }
}

describe('shot reader', () => {
  it('hands back the frame asked for, and the same one again', async () => {
    const { reader: r } = reader(['a', 'b', 'c', 'd'])
    expect(await r.at(0)).toBe('a')
    expect(await r.at(0)).toBe('a')
    expect(await r.at(2)).toBe('c')
  })

  it('says which picture of the clip it handed back', async () => {
    async function* decode() {
      yield { canvas: 'a', timestamp: 1 }
      yield { canvas: 'a', timestamp: 1 }
      yield { canvas: 'b', timestamp: 1.04 }
    }
    const r = new ShotReader<string>(decode())
    const seen: (number | undefined)[] = []
    for (const i of [0, 1, 2]) {
      await r.at(i)
      seen.push(r.timestamp)
    }
    expect(seen).toEqual([1, 1, 1.04])
  })

  it('decodes one frame ahead, and no further', async () => {
    const { reader: r, log } = reader(['a', 'b', 'c', 'd'])
    r.prefetch()
    r.prefetch()
    expect(log.decoded).toBe(1)
    await r.at(0)
    expect(log.decoded).toBe(2)
  })

  it('holds the last good frame over gaps and past the end', async () => {
    const { reader: r } = reader(['a', null])
    expect(await r.at(1)).toBe('a')
    expect(await r.at(5)).toBe('a')
  })

  it('stops the decoder when closed', async () => {
    const { reader: r, log } = reader(['a', 'b'])
    await r.at(0)
    await r.close()
    expect(log.closed).toBe(true)
  })
})

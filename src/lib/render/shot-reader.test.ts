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

import { describe, expect, it } from 'vitest'
import { createSearcher, isSearchKind, mentions, mergeResults, searchTargets, toResult } from './search.mjs'

const id = (n) => `video${String(n).padStart(6, '0')}`
const video = (n, title, o = {}) => ({ id: id(n), title, channel: 'Channel', duration: 240, view_count: 1000, ...o })

describe('search by name', () => {
  it('phrases a name the way editors look for footage', () => {
    expect(searchTargets('  Marlon   Vantresse ', 'packs')).toEqual([
      'ytsearch20:Marlon Vantresse scenepack',
      'ytsearch20:Marlon Vantresse clips for edits',
    ])
    expect(searchTargets('Money $& Power', 'song')).toEqual(['ytsearch20:Money $& Power'])
    expect(searchTargets('   ', 'packs')).toEqual([])
  })

  it('uses the Creative Commons filter for footage that is free to reuse', () => {
    const [target] = searchTargets('A & B', 'any', true)
    const url = new URL(target)
    expect(url.origin + url.pathname).toBe('https://www.youtube.com/results')
    expect(url.searchParams.get('search_query')).toBe('A & B')
    expect(url.searchParams.get('sp')).toBe('EgQQATAB')
  })

  it('knows its own kinds only', () => {
    expect(isSearchKind('packs')).toBe(true)
    expect(isSearchKind('constructor')).toBe(false)
    expect(isSearchKind(undefined)).toBe(false)
  })

  it('drops channels, live streams, full events and long mixes', () => {
    expect(toResult({ id: 'UCabc', title: 'A channel' }, 'any')).toBeNull()
    expect(toResult(video(1, 'Live now', { live_status: 'is_live' }), 'any')).toBeNull()
    expect(toResult(video(1, 'Full event', { duration: 3 * 3600 }), 'any')).toBeNull()
    expect(toResult(video(1, 'Half an hour', { duration: 1800 }), 'any')).not.toBeNull()
    expect(toResult(video(1, 'One hour mix', { duration: 3000 }), 'song')).toBeNull()
  })

  it('puts scene packs first and finished edits and talk shows last', () => {
    const titles = mergeResults(
      [
        [
          video(1, 'Vantresse podcast appearance'),
          video(2, 'Vantresse edit'),
          video(3, 'Vantresse in training'),
          video(4, 'Vantresse scenepack 4K'),
          video(5, 'Vantresse clips for edits'),
        ],
      ],
      'packs',
      'Marlon Vantresse',
    ).map((r) => r.title)
    expect(titles.slice(0, 3)).toEqual(['Vantresse scenepack 4K', 'Vantresse clips for edits', 'Vantresse in training'])
  })

  it('falls back to other footage of them before a scene pack of someone else', () => {
    const lists = [[video(1, 'Dario Kolbeck scenepack')], [video(2, 'Marlon Vantresse best knockouts')]]
    expect(mergeResults(lists, 'packs', 'Marlon Vantresse').map((r) => r.id)).toEqual([id(2), id(1)])
  })

  it('looks for highlights and b-roll next to scene packs by default', () => {
    expect(searchTargets('Name', 'mix').map((t) => t.split(':')[1])).toEqual([
      'Name scenepack',
      'Name clips for edits',
      'Name highlights',
      'Name b roll',
    ])
  })

  it('recognizes a name through a misspelling, an accent or half of it', () => {
    const titled = (title) => ({ title, channel: '' })
    expect(mentions('Marlon Vantrisce', titled('VANTRESSE vs Kolbeck'))).toBe(true)
    expect(mentions('Rene Sorel', titled('René Sorel leg kicks'))).toBe(true)
    expect(mentions('Marlon Vantresse', titled('Dario Kolbeck scenepack'))).toBe(false)
  })

  it('lists a video found twice once, and higher', () => {
    const merged = mergeResults(
      [
        [video(1, 'One'), video(2, 'Both')],
        [video(3, 'Three'), video(2, 'Both')],
      ],
      'any',
      'both one three',
    )
    expect(merged.map((r) => r.title)).toEqual(['Both', 'One', 'Three'])
  })

  it('keeps going when one phrasing fails, and fails when they all do', async () => {
    const some = createSearcher({
      run: async (args) => {
        if (args.at(-1).includes('scenepack')) throw new Error('HTTP Error 429')
        return JSON.stringify({ entries: [video(1, 'Clips for edits'), null] })
      },
    })
    expect(await some({ query: 'Name', kind: 'packs' })).toHaveLength(1)
    const none = createSearcher({
      run: async () => {
        throw new Error('Offline')
      },
    })
    await expect(none({ query: 'Name', kind: 'packs' })).rejects.toThrow('Offline')
  })
})

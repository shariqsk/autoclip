// Finding footage and songs by name (desktop only). A name is searched on YouTube through yt-dlp,
// phrased the way editors look for footage: "scenepack" and "clips for edits" for a scene pack,
// "walkout" and "face off" for the still shots. Not everyone has a scene pack, so the default looks for
// highlights and b-roll next to them. The searches for one kind run side by side and their
// results are merged into one list, best source footage first.
//
// Only listings are read here. Nothing is downloaded until a result is picked (see links.mjs).

/** What to look for, and the searches each one runs. `%` is the name. */
const SEARCHES = {
  mix: ['% scenepack', '% clips for edits', '% highlights', '% b roll'],
  packs: ['% scenepack', '% clips for edits'],
  highlights: ['% highlights', '% best moments'],
  broll: ['% b roll', '% training footage', '% behind the scenes'],
  scenes: ['% best scenes', '% scenes 4k no music'],
  walkouts: ['% walkout', '% face off stare down'],
  emotional: ['% emotional moment', '% interview after loss'],
  any: ['%'],
  song: ['%'],
}

const PER_SEARCH = 20
const MAX_RESULTS = 30
const MAX_QUERY = 120
/** Longer than this is a podcast or a stream. A whole card or game is fine: only its best parts are watched. */
const MAX_FOOTAGE = 2 * 60 * 60
/** The importer turns down songs longer than this. */
const MAX_SONG = 20 * 60

/** YouTube's own search filter for videos under a Creative Commons licence. */
const REUSABLE_FILTER = 'EgQQATAB'

const PACK = /scene ?packs?|\b(clips?|footage) for edit(s|ing)?\b|\b(raw|free) (clips?|footage)\b|\bno (watermark|text|music)\b/i
const TALK = /\b(podcast|reacts?|reaction|breakdown|explained|predictions?|full (episode|interview|press conference))\b/i
const FINISHED = /\bedits?\b|\bamv\b|\btribute\b|#shorts/i

/** How much a scene pack counts for, by what was asked for. */
const PACK_WEIGHT = { packs: 2.5, mix: 1.5 }

export function isSearchKind(kind) {
  return typeof kind === 'string' && Object.hasOwn(SEARCHES, kind)
}

/** The yt-dlp targets for a search: one per phrasing. */
export function searchTargets(query, kind, reusable = false) {
  const name = query.replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY)
  if (!name) return []
  return SEARCHES[kind].map((phrase) => {
    const words = phrase.replace('%', () => name)
    if (!reusable) return `ytsearch${PER_SEARCH}:${words}`
    return `https://www.youtube.com/results?${new URLSearchParams({ search_query: words, sp: REUSABLE_FILTER })}`
  })
}

/** One listing as the app shows it, or null for channels, live streams and anything unusable. */
export function toResult(entry, kind) {
  if (!entry || !/^[\w-]{11}$/.test(entry.id ?? '') || !entry.title) return null
  if (entry.live_status === 'is_live' || entry.live_status === 'is_upcoming') return null
  const duration = Number(entry.duration) || 0
  if (!duration || duration > (kind === 'song' ? MAX_SONG : MAX_FOOTAGE)) return null
  return {
    id: entry.id,
    url: `https://www.youtube.com/watch?v=${entry.id}`,
    title: String(entry.title),
    channel: String(entry.channel ?? entry.uploader ?? ''),
    duration,
    views: Number.isFinite(entry.view_count) ? entry.view_count : null,
    thumbnail: `https://i.ytimg.com/vi/${entry.id}/mqdefault.jpg`,
    pack: kind !== 'song' && PACK.test(entry.title),
  }
}

const wordsOf = (text) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? []

/** How many letters to change, add or drop to turn one word into the other. */
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

/** Whether a title or channel has any of the name's words in it, allowing for a misspelling. */
export function mentions(name, { title, channel }) {
  const there = wordsOf(`${title} ${channel}`)
  const words = wordsOf(name)
  const telling = words.filter((w) => w.length > 2)
  return (telling.length ? telling : words).some((w) => {
    const slack = w.length > 7 ? 2 : w.length > 4 ? 1 : 0
    return there.some((t) => Math.abs(t.length - w.length) <= slack && distance(w, t) <= slack)
  })
}

/**
 * Merge the lists of one search. YouTube's order is the base (it knows the name, typos included); a
 * video found by several phrasings moves up, and so do scene packs when they're wanted. Talk shows,
 * finished edits (someone else's cuts, music and text) and videos of somebody else move down.
 */
export function mergeResults(lists, kind, name) {
  const found = new Map()
  for (const list of lists)
    list.forEach((entry, place) => {
      const result = toResult(entry, kind)
      if (!result) return
      const score = 1 / (place + 5)
      const seen = found.get(result.id)
      if (seen) seen.score += score
      else found.set(result.id, { result, score })
    })
  const weight = ({ title, channel, pack }) => {
    if (kind === 'song') return 1
    const about = mentions(name, { title, channel }) ? 1 : 0.35
    if (pack) return about * (PACK_WEIGHT[kind] ?? 1)
    if (TALK.test(title)) return about * (kind === 'emotional' ? 0.8 : 0.4)
    return about * (FINISHED.test(title) ? 0.5 : 1)
  }
  return [...found.values()]
    .map(({ result, score }) => ({ result, score: score * weight(result) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_RESULTS)
    .map(({ result }) => result)
}

/** `run` calls yt-dlp with arguments and resolves with what it printed. */
export function createSearcher({ run }) {
  return async function search({ query, kind, reusable }, signal) {
    const targets = searchTargets(query, kind, reusable)
    if (!targets.length) return []
    const answers = await Promise.allSettled(
      targets.map(async (target) => {
        const out = await run(['--flat-playlist', '--playlist-end', String(PER_SEARCH), '-J', target], { signal })
        return JSON.parse(out).entries ?? []
      }),
    )
    // One phrasing failing still leaves the others' results.
    const lists = answers.filter((a) => a.status === 'fulfilled').map((a) => a.value)
    if (!lists.length) throw answers[0].reason
    return mergeResults(lists, kind, query)
  }
}

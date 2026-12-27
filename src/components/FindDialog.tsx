// Find by name (desktop app): search for someone, tick the scene packs and clips to use, pick a song
// the same way, and the edit is cut from them.

import { Check, ExternalLink, Music2, Search, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { desktop, type SearchKind, type SearchResult } from '../lib/desktop'
import { desktopError } from '../lib/links'
import { importPicks } from '../state/actions'
import { setState, useApp } from '../state/store'
import { cx, fmtCount, fmtLength } from './format'
import { Modal } from './Modal'
import { Progress, Seg, Toggle } from './ui'

type Target = 'footage' | 'song'
type FootageKind = Exclude<SearchKind, 'song'>

const KINDS: { value: FootageKind; label: string; title: string }[] = [
  { value: 'mix', label: 'Best mix', title: 'Scene packs, highlights and b-roll together' },
  { value: 'packs', label: 'Scene packs', title: 'Compilations of clips made for editors' },
  { value: 'highlights', label: 'Highlights', title: 'The biggest moments' },
  { value: 'broll', label: 'B-roll', title: 'Training, behind the scenes and in between' },
  { value: 'scenes', label: 'Scenes', title: 'The best scenes of a character, from a show or a film' },
  { value: 'walkouts', label: 'Walkouts', title: 'Walkouts, face-offs and still shots, for the intro' },
  { value: 'emotional', label: 'Emotional', title: 'Losses, tears and interviews, for a comeback story' },
  { value: 'any', label: 'Anything', title: 'Exactly what you type' },
]

interface Search {
  query: string
  results: SearchResult[] | null
  busy: boolean
  error: string | null
}

const close = () => setState({ finder: null })

const BLANK: Search = { query: '', results: null, busy: false, error: null }

function ResultCard({ result, on, added, onPick }: { result: SearchResult; on: boolean; added: boolean; onPick: () => void }) {
  return (
    <li className={cx('relative overflow-hidden border border-line', on && 'outline-2 -outline-offset-2 outline-signal')}>
      <button className="block w-full text-left disabled:opacity-50" disabled={added} aria-pressed={on} onClick={onPick}>
        <div className="relative aspect-video bg-black">
          <img src={result.thumbnail} alt="" className="size-full object-cover" loading="lazy" />
          {(on || added) && (
            <span className="absolute top-1.5 left-1.5 grid size-5 place-items-center bg-signal text-signal-ink">
              <Check className="size-3" />
            </span>
          )}
          {result.pack && (
            <span className="absolute bottom-1.5 left-1.5 bg-signal px-1 text-[0.65rem] font-semibold text-signal-ink">Scene pack</span>
          )}
          <span className="mono absolute right-1.5 bottom-1.5 bg-black/75 px-1 text-[0.65rem] text-white">
            {fmtLength(result.duration)}
          </span>
        </div>
        <div className="p-2 pr-8">
          <div className="line-clamp-2 text-xs leading-snug font-semibold" title={result.title}>
            {result.title}
          </div>
          <div className="mt-1 truncate text-[0.68rem] text-ink-3">
            {added
              ? 'In your footage'
              : [result.channel, result.views !== null && `${fmtCount(result.views)} views`].filter(Boolean).join(' · ')}
          </div>
        </div>
      </button>
      <a
        className="absolute right-1.5 bottom-1.5 p-1 text-ink-3 hover:text-ink"
        href={result.url}
        target="_blank"
        rel="noreferrer"
        title="Watch it on YouTube first"
        aria-label={`Watch ${result.title} on YouTube`}
      >
        <ExternalLink className="size-3.5" />
      </a>
    </li>
  )
}

/** Stays mounted while closed, so a search and its picks are still there when it's opened again. */
export function FindDialog() {
  const target = useApp((s) => s.finder?.target ?? null)
  const songName = useApp((s) => s.song?.name ?? null)
  const clips = useApp((s) => s.clips)
  const [searches, setSearches] = useState<Record<Target, Search>>({ footage: BLANK, song: BLANK })
  const [kind, setKind] = useState<FootageKind>('mix')
  const [reusable, setReusable] = useState(false)
  const [picks, setPicks] = useState<SearchResult[]>([])
  const [song, setSong] = useState<SearchResult | null>(null)
  const latest = useRef(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!target) return
    const t = setTimeout(() => inputRef.current?.focus(), 30)
    return () => clearTimeout(t)
  }, [target])

  if (!target || !desktop) return null
  const shell = desktop
  const search = searches[target]
  const patch = (of: Target, next: Partial<Search>) => setSearches((s) => ({ ...s, [of]: { ...s[of], ...next } }))

  const run = async (next: { kind?: FootageKind; reusable?: boolean } = {}) => {
    const query = search.query.trim()
    if (!query) return
    const turn = ++latest.current
    // Only one search runs at a time, so starting this one stops the other tab's.
    patch(target === 'footage' ? 'song' : 'footage', { busy: false })
    patch(target, { busy: true, error: null, results: null })
    try {
      const results = await shell.search(
        target === 'song'
          ? { query, kind: 'song', reusable: false }
          : { query, kind: next.kind ?? kind, reusable: next.reusable ?? reusable },
      )
      if (turn === latest.current) patch(target, { busy: false, results })
    } catch (err) {
      if (turn === latest.current) patch(target, { busy: false, error: desktopError(err) })
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run()
  }
  const toggle = (r: SearchResult) => {
    if (target === 'song') setSong(song?.id === r.id ? null : r)
    else setPicks(picks.some((p) => p.id === r.id) ? picks.filter((p) => p.id !== r.id) : [...picks, r])
  }
  const isOn = (r: SearchResult) => (target === 'song' ? song?.id === r.id : picks.some((p) => p.id === r.id))
  const isAdded = (r: SearchResult) => target === 'footage' && clips.some((c) => c.link === r.url)

  const haveSong = !!song || !!songName
  const haveFootage = picks.length > 0 || clips.length > 0
  const nothing = !picks.length && !song
  const go = () => {
    void importPicks(picks, song)
    setPicks([])
    setSong(null)
    close()
  }

  return (
    <Modal onClose={close} title={target === 'song' ? 'Find the song' : 'Find footage'} kicker="Search by name" wide>
      <div className="space-y-4">
        <Seg<Target>
          value={target}
          options={[
            { value: 'footage', label: picks.length ? `Footage · ${picks.length}` : 'Footage' },
            { value: 'song', label: song ? 'Song · 1' : 'Song' },
          ]}
          onChange={(t) => setState({ finder: { target: t } })}
        />
        <form className="flex gap-2" onSubmit={submit}>
          <input
            ref={inputRef}
            className="field min-w-0 flex-1"
            value={search.query}
            maxLength={120}
            onChange={(e) => patch(target, { query: e.target.value })}
            placeholder={target === 'song' ? 'Song and artist' : 'A fighter, a player, an actor, anyone'}
            aria-label={target === 'song' ? 'Song to find' : 'Who to find'}
          />
          <button className="btn btn-signal" disabled={!search.query.trim() || search.busy}>
            <Search className="size-3.5" /> Search
          </button>
        </form>
        {target === 'footage' && (
          <>
            <Seg<FootageKind>
              value={kind}
              options={KINDS}
              onChange={(k) => {
                setKind(k)
                void run({ kind: k })
              }}
            />
            <Toggle
              label="Free to reuse only"
              hint="Videos their uploader marked Creative Commons. Far fewer results, and still worth checking who owns the footage."
              checked={reusable}
              onChange={(v) => {
                setReusable(v)
                void run({ reusable: v })
              }}
            />
          </>
        )}

        <div aria-live="polite">
          {search.busy && (
            <div className="space-y-1.5">
              <div className="tag">Searching…</div>
              <Progress value={null} />
            </div>
          )}
          {search.error && <p className="text-sm text-signal">{search.error}</p>}
          {search.results?.length === 0 && (
            <p className="text-sm text-ink-2">
              Nothing found. Check the spelling
              {target === 'footage' && (reusable ? ', or turn off Free to reuse only' : ', or try Best mix')}.
            </p>
          )}
        </div>
        {!!search.results?.length && (
          <ul className="grid max-h-[46vh] grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3 overflow-y-auto">
            {search.results.map((r) => (
              <ResultCard key={r.id} result={r} on={isOn(r)} added={isAdded(r)} onPick={() => toggle(r)} />
            ))}
          </ul>
        )}

        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <div className="flex min-w-0 flex-1 items-center gap-2 text-xs text-ink-2">
            <Music2 className="size-3.5 shrink-0 text-signal" />
            <span className="truncate">{song?.title ?? songName ?? 'No song yet'}</span>
            {song ? (
              <button className="btn btn-bare btn-sm btn-sq" onClick={() => setSong(null)} aria-label="Don't use this song">
                <X className="size-3.5" />
              </button>
            ) : (
              target === 'footage' && (
                <button className="btn btn-sm" onClick={() => setState({ finder: { target: 'song' } })}>
                  {songName ? 'Change the song' : 'Pick a song'}
                </button>
              )
            )}
          </div>
          <button className="slab text-base" disabled={nothing} onClick={go}>
            {haveSong && haveFootage
              ? 'Make the edit'
              : picks.length
                ? `Add ${picks.length} clip${picks.length === 1 ? '' : 's'}`
                : song
                  ? 'Use this song'
                  : 'Pick some clips'}
          </button>
        </div>
        <p className="text-xs leading-snug text-ink-3">
          Results come from YouTube, and picks are downloaded to this computer. Fight, match and film footage usually belongs to a league or
          studio, whoever uploaded it, and YouTube's terms don't allow downloads without permission. Only use what you have the rights to.
        </p>
      </div>
    </Modal>
  )
}

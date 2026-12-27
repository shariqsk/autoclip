// 02 FOOTAGE: the bin, as an editor's list. Each row shows the clip, how long it is, where the action
// is (the line) and which moments are on screen in the current take (the blocks).

import { ArrowDown, ArrowUp, Ban, Crown, Link2, Plus, Scissors, Search, Trash2, TriangleAlert } from 'lucide-react'
import { useRef } from 'react'
import { footageShares, STILL } from '../lib/edit/shares'
import { sourceDuration } from '../lib/edit/speed'
import { MOMENT_MIN_CLIP } from '../lib/video/moments'
import { watchedSeconds } from '../lib/video/watched'
import type { Clip } from '../lib/types'
import { desktop } from '../lib/desktop'
import { addClips, moveClip, openFinder, openLinkDialog, pinClip, removeClip, setShare } from '../state/actions'
import { activeDraft, setState, useApp } from '../state/store'
import { cx, fmtLength, outline } from './format'
import { MainPeople } from './MainPeople'
import { Progress } from './ui'

/** The row is a couple of hundred pixels wide: more detail than this only slows it down. */
const LINE_POINTS = 240
const MAX_CUT_MARKS = 60

function ActionLine({ clip, used }: { clip: Clip; used: [number, number][] }) {
  const a = clip.analysis
  if (!a || a.times.length < 2) return <div className="h-4" />
  const w = 100
  const h = 16
  const line = outline(a.interest, LINE_POINTS)
  const pts = line.map((v, i) => `${(i / (line.length - 1)) * w},${h - v * (h - 2) - 1}`).join(' ')
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="mt-1 h-4 w-full">
      {used.map(([s, e], i) => (
        <rect
          key={i}
          x={(s / a.duration) * w}
          width={Math.max(0.8, ((e - s) / a.duration) * w)}
          y={0}
          height={h}
          fill="var(--signal)"
          opacity={0.35}
        />
      ))}
      {a.cuts.length <= MAX_CUT_MARKS &&
        a.cuts.map((c) => (
          <line key={c} x1={(c / a.duration) * w} x2={(c / a.duration) * w} y1={0} y2={h} stroke="var(--ink-3)" strokeWidth={0.6} />
        ))}
      <polyline points={pts} fill="none" stroke="var(--ink)" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

/**
 * How much of the edit comes from this clip: drag to set it, tap the number to hand it back. The
 * number is what the clip really gets, which is less than you asked for when it runs out of footage.
 */
function Share({ clip, share }: { clip: Clip; share: number }) {
  const set = clip.share !== undefined
  const percent = Math.round(share * 100)
  return (
    <div className="mt-0.5 flex items-center gap-2">
      <input
        type="range"
        className={cx('slider min-w-0 flex-1', !set && 'opacity-50')}
        min={0}
        max={100}
        step={5}
        value={clip.share ?? percent}
        style={{ ['--fill' as string]: `${clip.share ?? percent}%` }}
        aria-label={`Share of the edit from ${clip.name}`}
        title="How much of the edit comes from this clip"
        onChange={(e) => setShare(clip.id, Number(e.target.value))}
      />
      <button
        className={cx('mono w-9 shrink-0 text-right text-[0.62rem]', set ? 'text-signal hover:underline' : 'text-ink-3')}
        disabled={!set}
        title={set ? 'Back to the automatic split' : 'Split automatically by how much footage there is'}
        onClick={() => setShare(clip.id, undefined)}
      >
        {percent}%
      </button>
    </div>
  )
}

const clipLength = (seconds: number) => (seconds < 60 ? `${seconds.toFixed(1)}s` : fmtLength(seconds))

function Row({ clip, index, count, used, share }: { clip: Clip; index: number; count: number; used: [number, number][]; share?: number }) {
  const thumb = clip.thumbs[Math.min(1, clip.thumbs.length - 1)]
  return (
    <li className={cx('clip-row group relative flex gap-3 border-b border-line px-4 py-2.5', clip.pin === 'skip' && 'opacity-40')}>
      {clip.pin === 'hero' && <span className="absolute inset-y-0 left-0 w-1 bg-signal" />}
      <div className="relative h-11 w-[4.4rem] shrink-0 overflow-hidden bg-bg-3">
        {thumb ? <img src={thumb} alt="" className="size-full object-cover" draggable={false} /> : <div className="halftone size-full" />}
        <span className="mono absolute right-0 bottom-0 bg-black/80 px-1 text-[0.55rem] text-white">
          {clip.kind === 'image' ? 'IMG' : clip.analysis ? clipLength(clip.analysis.duration) : '–'}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate text-[0.82rem] font-semibold">{clip.name}</span>
          {clip.momentOf && <span className="tag">Moment</span>}
          {clip.analysis?.watched && (
            <span
              className="tag"
              title={`A long one: AutoClip skimmed all of it and cuts from the best ${fmtLength(watchedSeconds(clip.analysis))}. Moments lets you add any other part.`}
            >
              Best parts
            </span>
          )}
          {clip.pin === 'hero' && <span className="tag text-signal">Hero</span>}
          {clip.pin === 'skip' && <span className="tag">Benched</span>}
          {clip.status === 'ready' && clip.kind === 'video' && !clip.momentOf && (clip.analysis?.duration ?? 0) >= MOMENT_MIN_CLIP && (
            <button
              className="clip-moments tag flex shrink-0 items-center gap-1 text-signal hover:underline"
              title="Find the best moments in this clip and pick which to use"
              onClick={() => setState({ moments: { clipId: clip.id } })}
            >
              <Scissors className="size-3" /> Moments
            </button>
          )}
        </div>
        {clip.status === 'ready' ? (
          <>
            <ActionLine clip={clip} used={used} />
            {share !== undefined && <Share clip={clip} share={share} />}
          </>
        ) : clip.status === 'error' ? (
          <div className="tag mt-1 flex items-center gap-1 text-signal" title={clip.error}>
            <TriangleAlert className="size-3" /> Can't read this file
          </div>
        ) : (
          <div className="mt-2.5">
            <Progress value={clip.status === 'queued' ? null : clip.progress} />
          </div>
        )}
      </div>
      <div className="absolute top-1.5 right-2 flex bg-bg opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        {[
          { icon: Crown, title: 'Hero: save this clip for the drop', on: clip.pin === 'hero', act: () => pinClip(clip.id, 'hero') },
          { icon: Ban, title: "Bench: don't use this clip", on: clip.pin === 'skip', act: () => pinClip(clip.id, 'skip') },
          { icon: ArrowUp, title: 'Earlier in the edit', on: false, act: () => moveClip(clip.id, -1), hide: index === 0 },
          { icon: ArrowDown, title: 'Later in the edit', on: false, act: () => moveClip(clip.id, 1), hide: index === count - 1 },
          { icon: Trash2, title: 'Remove', on: false, act: () => removeClip(clip.id) },
        ]
          .filter((b) => !b.hide)
          .map(({ icon: Icon, title, on, act }) => (
            <button
              key={title}
              title={title}
              aria-label={title}
              onClick={act}
              className={cx(
                '-ml-px grid size-6 place-items-center border border-line-2 text-ink-2 hover:bg-ink hover:text-bg',
                on && 'border-signal bg-signal text-signal-ink',
              )}
            >
              <Icon className="size-3" />
            </button>
          ))}
      </div>
    </li>
  )
}

export function ClipBin() {
  const clips = useApp((s) => s.clips)
  const demo = useApp((s) => s.demoLoading)
  const draft = useApp((s) => activeDraft(s))
  const inputRef = useRef<HTMLInputElement>(null)
  const watching = clips.filter((c) => c.status === 'analyzing' || c.status === 'queued').length

  // Shares only mean something once there are two clips to split the edit between.
  const sharing = clips.filter((c) => c.status === 'ready' && c.analysis && c.pin !== 'skip')
  const shares = footageShares(
    sharing.map((c) => ({ duration: c.kind === 'image' ? STILL : watchedSeconds(c.analysis!), share: c.share })),
    draft ? draft.plan.songEnd - draft.plan.songStart : undefined,
  )
  const shareOf = (c: Clip) => (sharing.length > 1 && sharing.includes(c) ? shares[sharing.indexOf(c)] : undefined)

  const usedBy = (id: string): [number, number][] =>
    draft?.plan.shots
      .filter((s) => s.clipId === id)
      .map((s) => [s.srcStart, s.srcStart + sourceDuration(s.speed, s.end - s.start)] as [number, number]) ?? []

  return (
    <section className="pane block-footage flex min-h-0 flex-col">
      <div className="block-top flex items-center gap-2">
        <div className="block-head flex-1">
          <span className="block-num">02</span>
          <h2 className="block-title">Footage</h2>
          <span className="tag" title={watching ? `Watching ${watching} of ${clips.length}` : undefined}>
            {watching ? `${clips.length - watching}/${clips.length}` : clips.length}
          </span>
        </div>
        {desktop && (
          <>
            <button
              className="btn btn-sm -mr-1 shrink-0"
              onClick={() => openFinder('footage')}
              title="Find scene packs and footage by name"
              aria-label="Find footage by name"
            >
              <Search className="size-3" /> <span className="find-label">Find</span>
            </button>
            <button
              className="btn btn-sm btn-sq -mr-1 shrink-0"
              onClick={() => openLinkDialog('', 'video')}
              title="Footage from links: YouTube, TikTok, Instagram, X…"
              aria-label="Footage from links"
            >
              <Link2 className="size-3" />
            </button>
          </>
        )}
        <button
          className={cx('btn btn-sm shrink-0', desktop && 'btn-sq')}
          onClick={() => inputRef.current?.click()}
          title="Add videos or photos"
          aria-label="Add videos or photos"
        >
          <Plus className="size-3" /> {!desktop && 'Add'}
        </button>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="video/*,image/*"
          hidden
          onChange={(e) => {
            if (e.target.files?.length) addClips([...e.target.files])
            e.target.value = ''
          }}
        />
      </div>
      {demo !== null && (
        <div className="space-y-1.5 px-4 pb-3">
          <div className="tag">Shooting demo footage · {Math.round(demo * 100)}%</div>
          <Progress value={demo} />
        </div>
      )}
      <MainPeople />
      <ul className="clip-list min-h-0 overflow-y-auto border-t border-line">
        {clips.map((c, i) => (
          <Row key={c.id} clip={c} index={i} count={clips.length} used={usedBy(c.id)} share={shareOf(c)} />
        ))}
        <li>
          <button
            onClick={() => inputRef.current?.click()}
            className="tag flex w-full items-center justify-center gap-2 border-b border-dashed border-line-2 px-4 py-4 text-ink-3 hover:bg-bg-2 hover:text-ink"
          >
            <Plus className="size-3" /> Drop videos or photos
          </button>
        </li>
      </ul>
    </section>
  )
}

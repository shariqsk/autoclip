// A line from a scene, to lead the edit: what's said in the footage, sentence by sentence. Tap one to
// use it, or a later one in the same clip to run on to it.

import { Ear } from 'lucide-react'
import { useMemo } from 'react'
import { describeStatus, useModelStatus } from '../../hooks/useModelStatus'
import { sentencesOf } from '../../lib/edit/line'
import type { ModelStatus } from '../../lib/ml/client'
import { hearClips, hearingStatus, leadWith, unheardClips } from '../../state/lines'
import { useApp } from '../../state/store'
import { fmtTime } from '../format'
import { Progress } from '../ui'

/** As long as a line can run and still leave the music an edit of its own, in seconds. */
const LONGEST = 20

function Said({ clipId, name }: { clipId: string; name: string }) {
  const words = useApp((s) => s.heard[clipId])
  const line = useApp((s) => (s.line?.clipId === clipId ? s.line : null))
  const sentences = useMemo(() => sentencesOf(words ?? []), [words])
  const chosen = sentences.map((s) => !!line && s.start >= line.start && s.end <= line.end)
  const first = chosen.indexOf(true)
  const count = chosen.filter(Boolean).length

  const pick = (i: number) => {
    if (count === 1 && i === first) return leadWith(clipId, null)
    const runsOn = first >= 0 && i > first && sentences[i].end - sentences[first].start <= LONGEST
    leadWith(clipId, runsOn ? sentences.slice(first, i + 1) : [sentences[i]])
  }

  if (!sentences.length) return null
  return (
    <div className="space-y-1">
      <div className="tag truncate">{name}</div>
      <ul className="max-h-56 space-y-1 overflow-y-auto">
        {sentences.map((s, i) => (
          <li key={s.start}>
            <button
              className="opt h-auto w-full justify-start gap-2 py-1 text-left normal-case"
              data-on={chosen[i]}
              aria-pressed={chosen[i]}
              onClick={() => pick(i)}
            >
              <span className="mono shrink-0 opacity-60">{fmtTime(s.start)}</span>
              <span className="min-w-0 flex-1 whitespace-normal">{s.text}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function LinePanel() {
  const clips = useApp((s) => s.clips)
  const heard = useApp((s) => s.heard)
  const line = useApp((s) => s.line)
  const unheard = useApp((s) => unheardClips(s).length)
  const status = useModelStatus(hearingStatus) as (ModelStatus & { clip: string }) | null
  const talking = clips.filter((c) => heard[c.id]?.length)

  return (
    <>
      {talking.map((c) => (
        <Said key={c.id} clipId={c.id} name={c.name} />
      ))}
      {talking.length > 0 && (
        <p className="text-xs leading-snug text-ink-3">
          {line
            ? `${(line.end - line.start).toFixed(1)}s, timed to end on the drop when there's room. Tap a later sentence to run on to it.`
            : 'Tap a sentence to cut the edit to it.'}
        </p>
      )}
      {line && (
        <button className="btn w-full" onClick={() => leadWith(line.clipId, null)}>
          Music only
        </button>
      )}
      {status ? (
        <div className="space-y-1.5">
          <Progress value={status.phase === 'loading' ? status.fraction : null} />
          <p className="tag truncate">{describeStatus(status, `Listening to ${status.clip}…`)}</p>
        </div>
      ) : (
        unheard > 0 && (
          <button className="btn w-full" onClick={() => void hearClips()}>
            <Ear className="size-3.5" /> Hear what's said in {unheard} clip{unheard === 1 ? '' : 's'}
          </button>
        )
      )}
      {!status && !clips.some((c) => c.kind === 'video') && <p className="text-xs text-ink-3">Add a clip with someone talking in it.</p>}
    </>
  )
}

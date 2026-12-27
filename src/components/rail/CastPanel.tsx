// Cast: the people in your footage. Who the edit is about is worked out from it: the leads, and the
// people around them. Tap anyone to put them in or take them out; the edit and its framing follow.

import { Ban, Check, Combine, RotateCcw, Star, Users } from 'lucide-react'
import { useState } from 'react'
import type { Person } from '../../lib/types'
import {
  addLead,
  currentCast,
  dropMain,
  findPeopleInFootage,
  mergePeople,
  pickMainPeople,
  renamePerson,
  toggleCut,
  unscannedClips,
} from '../../state/people'
import { usePlayhead } from '../../state/playhead'
import { useApp } from '../../state/store'
import { cx } from '../format'
import { Progress } from '../ui'

type Part = 'lead' | 'crew' | 'other'

function PersonCard({
  p,
  part,
  picking,
  picked,
  onPick,
}: {
  p: Person
  part: Part
  picking: boolean
  picked: boolean
  onPick: () => void
}) {
  const who = p.name || 'this person'
  const main = part !== 'other'
  return (
    <li
      className={cx(
        'cast-card relative overflow-hidden',
        part === 'lead' && 'cast-card-star',
        part === 'crew' && 'cast-card-crew',
        p.role === 'cut' && 'cast-card-cut',
        picked && 'cast-card-picked',
      )}
    >
      <div className="cast-portrait relative aspect-square bg-bg-3">
        {p.thumb && <img src={p.thumb} alt={p.name || 'A person in your footage'} className="size-full object-cover" />}
        {picking ? (
          <button
            className="absolute inset-0 grid place-items-start p-1.5"
            role="checkbox"
            aria-checked={picked}
            aria-label={`Pick ${who} to merge`}
            onClick={onPick}
          >
            <span className={cx('cast-pick grid size-6 place-items-center', picked && 'cast-pick-on')}>
              {picked && <Check className="size-3.5" />}
            </span>
          </button>
        ) : (
          <>
            <button
              className="absolute inset-0"
              aria-pressed={main}
              aria-label={main ? `The edit isn't about ${who}` : `Make the edit about ${who}`}
              title={main ? "Tap if the edit isn't about them" : 'Tap to make the edit about them'}
              onClick={() => (main ? dropMain(p.id) : addLead(p.id))}
            />
            <div className="absolute top-1.5 right-1.5 flex gap-1">
              {part === 'crew' && (
                <button
                  className="cast-role grid size-7 place-items-center"
                  title="Make them a lead"
                  aria-label={`Make ${who} a lead`}
                  onClick={() => addLead(p.id)}
                >
                  <Star className="size-3.5" />
                </button>
              )}
              {!main && (
                <button
                  className={cx('cast-role grid size-7 place-items-center', p.role === 'cut' && 'cast-role-on')}
                  title="Keep them out of the edit"
                  aria-label={`Keep ${who} out`}
                  aria-pressed={p.role === 'cut'}
                  onClick={() => toggleCut(p.id)}
                >
                  <Ban className="size-3.5" />
                </button>
              )}
            </div>
          </>
        )}
      </div>
      <div className="space-y-0.5 p-2">
        <input
          className="cast-name w-full bg-transparent text-sm font-semibold outline-none placeholder:text-ink-3"
          placeholder={part === 'lead' ? 'Name them' : 'Name'}
          value={p.name}
          maxLength={32}
          onChange={(e) => renamePerson(p.id, e.target.value)}
          onBlur={(e) => e.target.value !== e.target.value.trim() && renamePerson(p.id, e.target.value.trim())}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        <div className="text-[0.68rem] text-ink-3">
          {part === 'lead' ? `${p.seconds}s on screen · ${p.clipIds.length} clip${p.clipIds.length === 1 ? '' : 's'}` : `${p.seconds}s`}
        </div>
      </div>
    </li>
  )
}

export function CastPanel() {
  const people = useApp((s) => s.people)
  const scan = useApp((s) => s.peopleScan)
  const { playing } = usePlayhead(1)
  const hasVideo = useApp((s) => s.clips.some((c) => c.kind === 'video' && c.status === 'ready'))
  const newClips = useApp((s) => unscannedClips(s).length)
  const scanned = useApp((s) => Object.keys(s.faces).length > 0)
  const [all, setAll] = useState(false)
  const [picking, setPicking] = useState<string[] | null>(null)
  const cast = useApp((s) => currentCast(s))
  const byId = new Map(people.map((p) => [p.id, p]))
  const listed = (ids: string[]) => ids.flatMap((id) => byId.get(id) ?? [])
  const leads = listed(cast.leads)
  const crew = listed(cast.crew)
  const others = people.filter((p) => !leads.includes(p) && !crew.includes(p))
  const groups: { part: Part; title: string; people: Person[] }[] = [
    { part: 'lead', title: leads.length > 1 ? 'Leads' : 'Lead', people: leads },
    { part: 'crew', title: 'Around them', people: crew },
    { part: 'other', title: leads.length ? 'Everyone else' : 'People', people: all ? others : others.slice(0, 6) },
  ]
  const byHand = people.some((p) => p.role)
  // Most screen time first.
  const keptOut = people[0]?.role === 'cut' || people[0]?.role === 'side'

  if (!hasVideo) return <p className="text-sm text-ink-3">Add some footage, then find the people in it here.</p>

  if (scan)
    return (
      <div className="space-y-2">
        <div className="text-sm font-semibold">{playing ? 'Looking for faces when you pause' : 'Looking for faces…'}</div>
        <Progress value={scan.fraction} />
        <div className="tag truncate">
          {scan.fraction === 0
            ? 'Warming up the face models · the first time takes up to half a minute'
            : `${scan.clip} · ${Math.min(scan.done + 1, scan.total)} of ${scan.total}`}
        </div>
      </div>
    )

  if (!scanned)
    return (
      <div className="space-y-3">
        <p className="text-sm leading-relaxed text-ink-2">
          Find everyone in your footage. AutoClip works out who it's about, puts them on screen, gives them the drop and frames on their
          face.
        </p>
        <button className="btn btn-signal w-full" onClick={() => void findPeopleInFootage()}>
          <Users className="size-3.5" /> Find people
        </button>
        <p className="tag">Runs on this device: a few seconds per minute of footage.</p>
      </div>
    )

  return (
    <div className="space-y-3">
      {newClips > 0 && (
        <button className="btn w-full" onClick={() => void findPeopleInFootage()}>
          <Users className="size-3.5" /> Look in {newClips} new clip{newClips === 1 ? '' : 's'}
        </button>
      )}
      {people.length ? (
        <>
          <p className="text-xs leading-snug text-ink-2">
            {!leads.length
              ? keptOut
                ? "You've kept out whoever is on screen the most. Tap them to make it about them, or let AutoClip pick again."
                : "Nobody stands out, so the edit isn't about anyone in particular. Tap whoever it should be about."
              : `${cast.chosen ? 'The edit is about who you picked' : 'This is who your footage is about'}. Tap anyone to put them in or take them out.`}
          </p>
          {groups.map(
            ({ part, title, people: list }) =>
              list.length > 0 && (
                <div key={part} className="space-y-1.5">
                  <h4 className="tag">{title}</h4>
                  <ul className={cx('grid gap-2', part === 'lead' ? 'grid-cols-2' : 'grid-cols-3')}>
                    {list.map((p) => (
                      <PersonCard
                        key={p.id}
                        p={p}
                        part={part}
                        picking={!!picking}
                        picked={!!picking?.includes(p.id)}
                        onPick={() => setPicking((ids) => (ids?.includes(p.id) ? ids.filter((x) => x !== p.id) : [...(ids ?? []), p.id]))}
                      />
                    ))}
                  </ul>
                </div>
              ),
          )}
          {others.length > 6 && (
            <button className="tag w-full text-center hover:text-ink" onClick={() => setAll(!all)}>
              {all ? 'Show fewer' : `Show all ${people.length}`}
            </button>
          )}
          {byHand && (
            <button className="btn btn-sm w-full" onClick={pickMainPeople}>
              <RotateCcw className="size-3.5" /> Pick them for me again
            </button>
          )}
          {people.length > 1 &&
            (picking ? (
              <div className="flex gap-2">
                <button
                  className="btn btn-signal flex-1"
                  disabled={picking.length < 2}
                  onClick={() => {
                    mergePeople(picking)
                    setPicking(null)
                  }}
                >
                  <Combine className="size-3.5" /> Same person{picking.length > 1 ? ` (${picking.length})` : ''}
                </button>
                <button className="btn btn-bare" onClick={() => setPicking(null)}>
                  Cancel
                </button>
              </div>
            ) : (
              <button
                className="btn btn-bare btn-sm w-full"
                onClick={() => setPicking([])}
                title="When one person shows up twice (side-on, or half hidden)"
              >
                <Combine className="size-3.5" /> Same person twice? Merge
              </button>
            ))}
        </>
      ) : (
        <p className="text-sm text-ink-3">No faces were big enough to recognize. Close-ups work best.</p>
      )}
    </div>
  )
}

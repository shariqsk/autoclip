// Who the edit is about, always in view above the footage. Tap it to change them.

import { ChevronRight } from 'lucide-react'
import { openRail } from '../state/actions'
import { currentCast } from '../state/people'
import { useApp } from '../state/store'
import { cx } from './format'

/** More faces than this don't fit next to the names. */
const MOST = 6

export function MainPeople() {
  const people = useApp((s) => s.people)
  const cast = useApp((s) => currentCast(s))
  const main = [...cast.leads, ...cast.crew].flatMap((id) => people.find((p) => p.id === id) ?? [])
  if (!main.length) return null
  const named = main.filter((p) => p.name && cast.leads.includes(p.id)).map((p) => p.name)
  return (
    <button className="main-people" onClick={() => openRail('footage')} title="Who the edit is about. Tap to change.">
      <span className="tag">About</span>
      <span className="main-people-faces">
        {main.slice(0, MOST).map((p) => (
          <span key={p.id} className={cx('main-people-face', cast.leads.includes(p.id) && 'main-people-lead')}>
            {p.thumb && <img src={p.thumb} alt={p.name || 'One of the main people'} />}
          </span>
        ))}
      </span>
      <span className="min-w-0 flex-1 truncate text-left text-xs">{named.join(', ')}</span>
      <span className="tag">Change</span>
      <ChevronRight className="size-3 text-ink-3" />
    </button>
  )
}

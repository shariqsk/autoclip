// Every creative choice, one tab at a time: a nav bar across the top, the chosen section below.

import { Aperture, AudioLines, BookOpen, Clapperboard, Crop, Film, Type, WandSparkles, type LucideIcon } from 'lucide-react'
import { openRail } from '../../state/actions'
import type { RailTab } from '../../state/rail'
import { useApp } from '../../state/store'
import { cx } from '../format'
import { EffectsPanel } from './EffectsPanel'
import { FootagePanel } from './FootagePanel'
import { FormatPanel } from './FormatPanel'
import { LookPanel } from './LookPanel'
import { SoundPanel } from './SoundPanel'
import { StoryPanel } from './StoryPanel'
import { StyleList } from './StyleList'
import { TextPanel } from './TextPanel'

const TABS: { id: RailTab; label: string; icon: LucideIcon; body: () => React.ReactNode }[] = [
  { id: 'style', label: 'Packs', icon: Clapperboard, body: () => <StyleList /> },
  { id: 'story', label: 'Story', icon: BookOpen, body: () => <StoryPanel /> },
  { id: 'effects', label: 'Effects', icon: WandSparkles, body: () => <EffectsPanel /> },
  { id: 'footage', label: 'Clips', icon: Film, body: () => <FootagePanel /> },
  { id: 'format', label: 'Frame', icon: Crop, body: () => <FormatPanel /> },
  { id: 'look', label: 'Look', icon: Aperture, body: () => <LookPanel /> },
  { id: 'text', label: 'Text', icon: Type, body: () => <TextPanel /> },
  { id: 'sound', label: 'Sound', icon: AudioLines, body: () => <SoundPanel /> },
]

export function Rail({ className }: { className?: string }) {
  const tab = useApp((s) => s.railTab)
  const current = TABS.find((t) => t.id === tab)!
  return (
    <div className={cx('rail flex min-h-0 flex-col', className)}>
      <nav className="rail-nav" role="tablist" aria-label="Edit settings">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            role="tab"
            id={`rail-tab-${id}`}
            aria-selected={tab === id}
            aria-controls="rail-panel"
            data-on={tab === id}
            className="rail-tab"
            onClick={() => openRail(id)}
          >
            <Icon className="rail-tab-icon" />
            <span className="rail-tab-label">{label}</span>
          </button>
        ))}
      </nav>
      <div
        id="rail-panel"
        role="tabpanel"
        aria-labelledby={`rail-tab-${tab}`}
        className={cx('rail-body space-y-3.5', `rail-body-${tab}`)}
        key={tab}
      >
        {current.body()}
      </div>
    </div>
  )
}

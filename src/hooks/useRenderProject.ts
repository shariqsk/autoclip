// The active draft as it will render: captions and intensity applied, look and caption options resolved.

import { useMemo } from 'react'
import { captionOptionsFor, lookFor, renderPlan } from '../state/derive'
import { activeDraft, useApp } from '../state/store'

export function useRenderProject() {
  const draft = useApp((s) => activeDraft(s))
  const settings = useApp((s) => s.settings)
  const words = useApp((s) => s.words)
  const fileCaptions = useApp((s) => s.fileCaptions)
  const song = useApp((s) => s.song)
  const plan = useMemo(
    () => (draft ? renderPlan(draft, { settings, words, fileCaptions, song }) : null),
    // Naming, starring or picturing a take doesn't change what plays.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft?.plan, draft?.style, draft?.captionsOverride, settings, words, fileCaptions, song],
  )
  const style = draft?.style
  const look = useMemo(() => (style ? lookFor(style, settings) : null), [style, settings])
  const captions = useMemo(() => (style ? captionOptionsFor(style, settings) : null), [style, settings])
  return { draft, plan, look, captions }
}

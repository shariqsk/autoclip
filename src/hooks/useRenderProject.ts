// The active draft as it will render: captions and intensity applied, look and caption options resolved.

import { useMemo } from 'react'
import { captionOptionsFor, lookFor, renderPlan } from '../state/derive'
import { activeDraft, getState, useApp } from '../state/store'

export function useRenderProject() {
  const draft = useApp((s) => activeDraft(s))
  const settings = useApp((s) => s.settings)
  const words = useApp((s) => s.words)
  const fileCaptions = useApp((s) => s.fileCaptions)
  const song = useApp((s) => s.song)
  // Which clips are ready to look at: their progress and thumbnails don't change what plays.
  const ready = useApp((s) => s.clips.flatMap((c) => (c.analysis ? c.id : [])).join())
  const faces = useApp((s) => s.faces)
  const people = useApp((s) => s.people)
  const content = useApp((s) => s.content)
  const plan = useMemo(
    () => (draft ? renderPlan(draft, { settings, words, fileCaptions, song, clips: getState().clips, faces, people, content }) : null),
    // Naming, starring or picturing a take doesn't change what plays.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft?.plan, draft?.style, draft?.captionsOverride, settings, words, fileCaptions, song, ready, faces, people, content],
  )
  const style = draft?.style
  const look = useMemo(() => (style ? lookFor(style, settings) : null), [style, settings])
  const captions = useMemo(() => (style ? captionOptionsFor(style, settings) : null), [style, settings])
  return { draft, plan, look, captions }
}

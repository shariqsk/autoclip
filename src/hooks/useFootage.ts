// The clips an edit can use, as a list that only changes when they do. The clips in the store are replaced
// on every step of progress while new footage is read; the preview and the soundtrack shouldn't be rebuilt
// for that.

import { useApp } from '../state/store'
import type { Clip, ClipAnalysis } from '../lib/types'

export type Footage = Pick<Clip, 'id' | 'kind' | 'url' | 'file' | 'offset'> & { analysis: ClipAnalysis }

const FIELDS = ['id', 'kind', 'url', 'file', 'offset', 'analysis'] as const

/** The clips that have been read: `last` itself when nothing about them is different. */
export function analyzedClips(clips: Clip[], last: Footage[]): Footage[] {
  const next = clips.filter((c): c is Clip & Footage => !!c.analysis)
  const same = next.length === last.length && next.every((c, i) => FIELDS.every((f) => c[f] === last[i][f]))
  return same ? last : next
}

let footage: Footage[] = []

export function useFootage(): Footage[] {
  return useApp((s) => (footage = analyzedClips(s.clips, footage)))
}

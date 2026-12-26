// Faces along a clip as the moods they carry, aligned with its analysis samples.

import type { FaceMoods } from '../edit/mood'
import type { ClipAnalysis, ClipFaces, Expression } from '../types'

/** A face this tall, as a share of the frame, fills it as far as the viewer is concerned. */
const CLOSE_UP = 0.4

/** The seven-way reading of a face, folded into the three things an edit cares about. */
export function foldExpression(
  e: Record<'neutral' | 'happy' | 'sad' | 'angry' | 'fearful' | 'disgusted' | 'surprised', number>,
): Expression {
  const round = (v: number) => Math.round(Math.min(1, v) * 100) / 100
  return { sad: round(e.sad + 0.7 * e.fearful + 0.4 * e.disgusted), happy: round(e.happy), steely: round(e.neutral + 0.9 * e.angry) }
}

/** `starIds`: when anyone is starred, only their faces count. Null without any expressions to go on. */
export function faceMoods(a: ClipAnalysis, faces: ClipFaces | undefined, starIds: Set<string>): FaceMoods | null {
  const known = faces?.sightings.filter((f) => f.expression)
  if (!faces || !known?.length) return null
  const starred = known.filter((f) => f.personId && starIds.has(f.personId))
  const list = (starred.length ? starred : known).sort((x, y) => x.t - y.t)
  const reach = faces.step * 0.75 + 0.05
  const out: FaceMoods = { size: [], sad: [], happy: [], steely: [] }
  let k = 0
  for (const t of a.times) {
    while (k < list.length && list[k].t < t - reach) k++
    let best: (typeof list)[number] | null = null
    for (let j = k; j < list.length && list[j].t <= t + reach; j++) if (!best || list[j].box[3] > best.box[3]) best = list[j]
    out.size.push(best ? Math.min(1, best.box[3] / CLOSE_UP) : 0)
    out.sad.push(best?.expression!.sad ?? 0)
    out.happy.push(best?.expression!.happy ?? 0)
    out.steely.push(best?.expression!.steely ?? 0)
  }
  return out
}

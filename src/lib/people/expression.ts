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

/**
 * `main`: the people the edit is about. When there are any, only their faces say what a moment feels like:
 * a stranger's tears aren't the story. Null without any expressions to go on.
 */
export function faceMoods(a: ClipAnalysis, faces: ClipFaces | undefined, main: ReadonlyMap<string, number>): FaceMoods | null {
  const known = faces?.sightings.filter((f) => f.expression)
  if (!faces || !known?.length) return null
  const list = known.sort((x, y) => x.t - y.t)
  const counts = (f: (typeof list)[number]) => !main.size || (!!f.personId && main.has(f.personId))
  const reach = faces.step * 0.75 + 0.05
  const out: FaceMoods = { anyone: [], size: [], sad: [], happy: [], steely: [] }
  let k = 0
  for (const t of a.times) {
    while (k < list.length && list[k].t < t - reach) k++
    let best: (typeof list)[number] | null = null
    let anyone = 0
    for (let j = k; j < list.length && list[j].t <= t + reach; j++) {
      anyone = Math.max(anyone, list[j].box[3])
      if (counts(list[j]) && (!best || list[j].box[3] > best.box[3])) best = list[j]
    }
    out.anyone.push(Math.min(1, anyone / CLOSE_UP))
    out.size.push(best ? Math.min(1, best.box[3] / CLOSE_UP) : 0)
    out.sad.push(best?.expression!.sad ?? 0)
    out.happy.push(best?.expression!.happy ?? 0)
    out.steely.push(best?.expression!.steely ?? 0)
  }
  return out
}

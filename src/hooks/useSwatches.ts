// One painter for every effect and transition swatch on screen, fed with frames of the footage in the
// bin (or a drawn stand-in before there is any).

import { useEffect, useState } from 'react'
import { SwatchPainter, SWATCH_SIZE } from '../lib/fx/swatches'
import { useApp } from '../state/store'

/** Two evening skies with someone standing in them, for an empty bin. */
async function standIn(top: string, bottom: string): Promise<Blob> {
  const { width, height } = SWATCH_SIZE
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d')!
  const sky = ctx.createLinearGradient(0, 0, 0, height)
  sky.addColorStop(0, top)
  sky.addColorStop(1, bottom)
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = '#fff4d6'
  ctx.beginPath()
  ctx.arc(width * 0.72, height * 0.34, 13, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#17131c'
  ctx.beginPath()
  ctx.arc(width / 2, height * 0.42, 20, 0, Math.PI * 2)
  ctx.ellipse(width / 2, height * 1.02, 46, 62, 0, 0, Math.PI * 2)
  ctx.fill()
  return canvas.convertToBlob()
}

/** The painter once its pictures are in; null while it loads or where WebGL2 is missing. */
export function useSwatches(): SwatchPainter | null {
  // Any clip will do, so only a change of the first two matters.
  const first = useApp((s) => s.clips.find((c) => c.thumbs.length)?.thumbs.at(1) ?? s.clips.find((c) => c.thumbs.length)?.thumbs[0])
  const second = useApp((s) =>
    s.clips
      .filter((c) => c.thumbs.length)
      .at(-1)
      ?.thumbs.at(-1),
  )
  const [ready, setReady] = useState<{ painter: SwatchPainter; first?: string } | null>(null)

  useEffect(() => {
    let live = true
    let painter: SwatchPainter
    try {
      painter = new SwatchPainter()
    } catch {
      return
    }
    const picture = (url: string | undefined, colours: [string, string]) => (url ? fetch(url).then((r) => r.blob()) : standIn(...colours))
    Promise.all([picture(first, ['#2b1d52', '#ff7a4d']), picture(second, ['#0c3b5c', '#5fd0b5'])])
      .then(([a, b]) => painter.setPictures(a, b))
      .then(() => live && setReady({ painter, first }))
      .catch(() => {})
    return () => {
      live = false
      setReady(null)
      painter.dispose()
    }
  }, [first, second])

  return ready?.painter ?? null
}

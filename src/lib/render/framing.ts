// Framing helpers shared by the live preview and the exporter.

import type { Layer } from '../edit/timeline'
import type { ClipAnalysis, ClipKind, FitMode } from '../types'

/** Focus point for smart cropping, read from the clip analysis at a source time. */
export function focusAt(a: ClipAnalysis, t: number): { x: number; y: number } {
  if (a.times.length < 2) return { x: a.focusX[0] ?? 0.5, y: a.focusY[0] ?? 0.5 }
  const dt = a.times[1] - a.times[0]
  const i = Math.min(a.times.length - 2, Math.max(0, Math.floor(t / dt)))
  const k = Math.min(1, Math.max(0, t / dt - i))
  return { x: a.focusX[i] * (1 - k) + a.focusX[i + 1] * k, y: a.focusY[i] * (1 - k) + a.focusY[i + 1] * k }
}

/** How much is moving in a clip at a source time, 0–1. */
export function motionAt(a: ClipAnalysis, t: number): number {
  if (a.times.length < 2) return a.motion[0] ?? 0
  const dt = a.times[1] - a.times[0]
  const i = Math.min(a.times.length - 1, Math.max(0, Math.round(t / dt)))
  return a.motion[i] ?? 0
}

/** How big a whole shot is drawn, in fractions of the frame. On a page there's paper left all the way round. */
export function fittedBox(fit: FitMode, srcAspect: number, outAspect: number): { width: number; height: number } {
  const room = fit !== 'page' ? [1, 1] : outAspect > 1 ? [0.7, 0.84] : [0.9, 0.62]
  const height = Math.min(room[1], (room[0] * outAspect) / srcAspect)
  return { width: (height * srcAspect) / outAspect, height }
}

/** Pictures on a page come in different sizes, so a run of them looks laid out by hand. The opening keeps to one. */
const PRINTS = [1, 0.8, 0.92, 0.72, 0.86]

/** How far into a layer's picture the camera is: 1 is as framed. */
export function layerZoom(layer: Layer, fit: FitMode, kind: ClipKind): number {
  if (fit === 'page') return layer.shot.phase === 'intro' ? 1 : PRINTS[Math.round(layer.shot.start * 100) % PRINTS.length]
  return kind === 'image' ? stillZoom(layer) : 1
}

/**
 * Where the picture sits in the frame, as fractions of the height: all of it when cropped to fill;
 * a band between bars when a wider shot is shown whole.
 */
export function pictureArea(fit: FitMode, src: { width: number; height: number } | null, out: { width: number; height: number }) {
  if (fit === 'fill' || !src) return { top: 0, height: 1 }
  const { height } = fittedBox(fit, src.width / src.height, out.width / out.height)
  return { top: (1 - height) / 2, height }
}

/** Stills get a slow Ken Burns push so they never sit dead on screen. */
function stillZoom(layer: Layer): number {
  return 1.02 + 0.1 * layer.progress
}

/**
 * Where a point of the source (fractions from the top-left) ends up in the frame, in frame heights from
 * the bottom-left: the way round from how the edit shader reads the picture.
 */
export function toFrame(
  src: { width: number; height: number; focusX: number; focusY: number; zoom: number },
  view: { fit: FitMode; aspect: number; zoom: number },
): (p: { x: number; y: number }) => { x: number; y: number } {
  const { aspect } = view
  const zoom = src.zoom * view.zoom
  if (view.fit !== 'fill') {
    const { width: w, height: h } = fittedBox(view.fit, src.width / src.height, aspect)
    return (p) => ({ x: ((p.x - 0.5) * w * zoom + 0.5) * aspect, y: (0.5 - p.y) * h * zoom + 0.5 })
  }
  const wide = src.width / src.height / aspect
  const [w, h] = wide > 1 ? [1 / wide / zoom, 1 / zoom] : [1 / zoom, wide / zoom]
  const hold = (c: number, size: number) => Math.min(1 - size / 2, Math.max(size / 2, c))
  const [cx, cy] = [hold(src.focusX, w), hold(src.focusY, h)]
  return (p) => ({ x: ((p.x - cx) / w + 0.5) * aspect, y: (cy - p.y) / h + 0.5 })
}

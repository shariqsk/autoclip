// The playhead lives outside the main store: it changes every frame, and only a few things (the time
// readout, scrubbers, waveform cursor) need it.

import { useSyncExternalStore } from 'react'
import { setPlaying } from '../lib/background'
import type { PreviewEngine } from '../lib/render/preview'

let time = 0
let playing = false
const listeners = new Set<() => void>()
let engine: PreviewEngine | null = null
const afterPlaying: (() => void)[] = []

export const playhead = {
  get time() {
    return time
  },
  get playing() {
    return playing
  },
  set(t: number, isPlaying: boolean) {
    if (t === time && isPlaying === playing) return
    time = t
    playing = isPlaying
    setPlaying(isPlaying)
    for (const l of listeners) l()
    if (!isPlaying) for (const run of afterPlaying.splice(0)) run()
  },
  subscribe(l: () => void) {
    listeners.add(l)
    return () => listeners.delete(l)
  },
  attach(e: PreviewEngine | null) {
    engine = e
    // A player that's gone isn't playing any more.
    if (!e) playhead.set(time, false)
  },
  seek(t: number) {
    engine?.seek(t)
  },
  toggle() {
    engine?.toggle()
  },
  pause() {
    engine?.pause()
  },
  play() {
    void engine?.play()
  },
  /** Do this now, or once the edit stops: for changes nobody asked for, which shouldn't swap the edit mid-watch. */
  whenStopped(run: () => void) {
    if (playing) afterPlaying.push(run)
    else run()
  },
  get engine() {
    return engine
  },
}

/** Re-render with the playhead, rounded to `step` seconds to keep updates cheap. */
export function usePlayhead(step = 0.1): { time: number; playing: boolean } {
  const t = useSyncExternalStore(playhead.subscribe, () => Math.floor(time / step) * step)
  const p = useSyncExternalStore(playhead.subscribe, () => playing)
  return { time: t, playing: p }
}

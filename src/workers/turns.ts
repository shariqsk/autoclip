// The worker's side of lib/background: jobs call these between steps, so an edit that's playing gets
// the machine first.

import type { PlayingMessage } from '../lib/background'

/** While an edit plays, rest this many times as long as the last step took… */
const REST = 2
/** …but never longer than this at once, in ms. */
const MAX_REST = 400

let playing = false
let resume: (() => void)[] = []

export function heardPlaying(next: boolean) {
  playing = next
  if (playing) return
  for (const go of resume) go()
  resume = []
}

/** Waits for as long as an edit is playing. For work on the graphics card or every core. */
export async function whenNotPlaying(): Promise<void> {
  while (playing) await new Promise<void>((go) => resume.push(go))
}

/**
 * For lighter work that should still get there: call what this returns after each step, and the work
 * slows down while an edit is playing. Work running side by side takes a pacer each.
 */
export function pacer(): () => Promise<void> {
  let steppedAt = performance.now()
  return async () => {
    if (playing) await new Promise((go) => setTimeout(go, Math.min(MAX_REST, REST * (performance.now() - steppedAt))))
    steppedAt = performance.now()
  }
}

/** Take jobs from the main thread, and word of an edit playing, on the worker's one message channel. */
export function takeJobs<Job extends object>(run: (job: Job) => void) {
  self.onmessage = (e: MessageEvent<Job | PlayingMessage>) => {
    if ('playing' in e.data) heardPlaying(e.data.playing)
    else run(e.data)
  }
}

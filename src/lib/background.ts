// Keeping background work out of the way of the picture. Reading clips, finding faces and naming shot
// types run in workers, but they share the video decoder, the graphics card and the CPU cores with the
// preview. While an edit plays, the workers registered here are told so, and make room for it (see
// workers/turns.ts).

const workers = new Set<Worker>()
let playing = false

export type PlayingMessage = { playing: boolean }

/** Have a worker told when an edit starts and stops playing. Returns the worker. */
export function yieldsToPlayback(worker: Worker): Worker {
  workers.add(worker)
  worker.postMessage({ playing } satisfies PlayingMessage)
  return worker
}

export function setPlaying(next: boolean) {
  if (next === playing) return
  playing = next
  for (const worker of workers) worker.postMessage({ playing } satisfies PlayingMessage)
}

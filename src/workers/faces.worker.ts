/// <reference lib="webworker" />
// Finding faces off the main thread.

import { scanFaces } from '../lib/people/scan'
import type { FaceSighting } from '../lib/types'
import type { Range } from '../lib/video/watched'
import { takeJobs } from './turns'

declare const self: DedicatedWorkerGlobalScope

export type FacesWorkerRequest = { id: number; file: File; offset: number; ranges: Range[]; modelUrl: string } | { stop: number }
export type FacesWorkerResponse =
  | { id: number; type: 'progress'; fraction: number }
  | { id: number; type: 'done'; step: number; sightings: FaceSighting[] }
  | { id: number; type: 'error'; message: string }

/** The scan nobody needs any more. */
let stopped = 0

takeJobs<FacesWorkerRequest>(async (job) => {
  if ('stop' in job) {
    stopped = job.stop
    return
  }
  const { id, file, offset, ranges, modelUrl } = job
  const post = (msg: FacesWorkerResponse) => self.postMessage(msg)
  try {
    const r = await scanFaces(file, { offset, ranges, modelUrl, stopped: () => stopped === id }, (fraction) =>
      post({ id, type: 'progress', fraction }),
    )
    post({ id, type: 'done', ...r })
  } catch (err) {
    post({ id, type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
})

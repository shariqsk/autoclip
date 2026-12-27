/// <reference lib="webworker" />
// Finding faces, and grouping them into people, off the main thread.

import { scanFaces } from '../lib/people/scan'
import { findPeople } from '../lib/people/cluster'
import type { ClipFaces, FaceSighting, Person } from '../lib/types'
import type { Range } from '../lib/video/watched'
import { takeJobs, whenNotPlaying } from './turns'

declare const self: DedicatedWorkerGlobalScope

export type FacesWorkerRequest =
  | { id: number; file: File; offset: number; ranges: Range[]; modelUrl: string }
  | { id: number; group: Record<string, ClipFaces>; known: Person[] }
  | { stop: number }
export type FacesWorkerResponse =
  | { id: number; type: 'progress'; fraction: number }
  | { id: number; type: 'done'; step: number; sightings: FaceSighting[] }
  | { id: number; type: 'grouped'; people: Person[]; personOf: Map<string, string> }
  | { id: number; type: 'error'; message: string }

/** The scan nobody needs any more. */
let stopped = 0

takeJobs<FacesWorkerRequest>(async (job) => {
  if ('stop' in job) {
    stopped = job.stop
    return
  }
  const { id } = job
  const post = (msg: FacesWorkerResponse) => self.postMessage(msg)
  try {
    if ('group' in job) {
      await whenNotPlaying()
      return post({ id, type: 'grouped', ...findPeople(job.group, job.known) })
    }
    const { file, offset, ranges, modelUrl } = job
    const r = await scanFaces(file, { offset, ranges, modelUrl, stopped: () => stopped === id }, (fraction) =>
      post({ id, type: 'progress', fraction }),
    )
    post({ id, type: 'done', ...r })
  } catch (err) {
    post({ id, type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
})

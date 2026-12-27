// Main-thread side of the face worker: one worker, one clip at a time.

import type { FacesWorkerRequest, FacesWorkerResponse } from '../../workers/faces.worker'
import { yieldsToPlayback } from '../background'
import type { ClipFaces, Person } from '../types'
import type { Range } from '../video/watched'

let worker: Worker | null = null
let nextId = 1

// A path, not a full URL: face-api only understands http(s) addresses and mangles app:// (the desktop
// app's) into app:/, so the worker resolves the path against its own origin instead.
const modelUrl = () => `${import.meta.env.BASE_URL}models/face/`

type Answer = Exclude<FacesWorkerResponse, { type: 'progress' | 'error' }>

/** Send the worker a job and wait for its answer. `job` is given the id to send it under. */
function ask(
  job: (id: number) => FacesWorkerRequest,
  opts: { signal?: AbortSignal; onProgress?: (f: number) => void } = {},
): Promise<Answer> {
  worker ??= yieldsToPlayback(new Worker(new URL('../../workers/faces.worker.ts', import.meta.url), { type: 'module' }))
  const w = worker
  const id = nextId++
  return new Promise((resolve, reject) => {
    const onMessage = (e: MessageEvent<FacesWorkerResponse>) => {
      const msg = e.data
      if (msg.id !== id) return
      if (msg.type === 'progress') return opts.onProgress?.(msg.fraction)
      w.removeEventListener('message', onMessage)
      opts.signal?.removeEventListener('abort', onAbort)
      if (msg.type === 'error') reject(new Error(msg.message))
      else resolve(msg)
    }
    const onAbort = () => w.postMessage({ stop: id } satisfies FacesWorkerRequest)
    opts.signal?.addEventListener('abort', onAbort)
    w.addEventListener('message', onMessage)
    w.postMessage(job(id))
  })
}

export async function scanClipFaces(
  file: File,
  { offset, ranges, signal }: { offset: number; ranges: Range[]; signal: AbortSignal },
  onProgress: (f: number) => void,
): Promise<ClipFaces> {
  const found = await ask((id) => ({ id, file, offset, ranges, modelUrl: modelUrl() }), { signal, onProgress })
  if (found.type !== 'done') throw new Error('The face search answered something else')
  return { step: found.step, sightings: found.sightings }
}

/** Group every face into people. `known` are the ones found before, who keep their names and roles. */
export async function groupFaces(faces: Record<string, ClipFaces>, known: Person[]) {
  const grouped = await ask((id) => ({ id, group: faces, known }))
  if (grouped.type !== 'grouped') throw new Error('The face search answered something else')
  return { people: grouped.people, personOf: grouped.personOf }
}

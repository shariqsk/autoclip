// Main-thread side of the face worker: one worker, one clip at a time.

import type { FacesWorkerRequest, FacesWorkerResponse } from '../../workers/faces.worker'
import { yieldsToPlayback } from '../background'
import type { ClipFaces } from '../types'
import type { Range } from '../video/watched'

let worker: Worker | null = null
let nextId = 1

// A path, not a full URL: face-api only understands http(s) addresses and mangles app:// (the desktop
// app's) into app:/, so the worker resolves the path against its own origin instead.
const modelUrl = () => `${import.meta.env.BASE_URL}models/face/`

export function scanClipFaces(
  file: File,
  opts: { offset: number; ranges: Range[]; signal: AbortSignal },
  onProgress: (f: number) => void,
): Promise<ClipFaces> {
  const { offset, ranges, signal } = opts
  worker ??= yieldsToPlayback(new Worker(new URL('../../workers/faces.worker.ts', import.meta.url), { type: 'module' }))
  const w = worker
  const id = nextId++
  return new Promise((resolve, reject) => {
    const onMessage = (e: MessageEvent<FacesWorkerResponse>) => {
      const msg = e.data
      if (msg.id !== id) return
      if (msg.type === 'progress') onProgress(msg.fraction)
      else {
        w.removeEventListener('message', onMessage)
        signal.removeEventListener('abort', onAbort)
        if (msg.type === 'done') resolve({ step: msg.step, sightings: msg.sightings })
        else reject(new Error(msg.message))
      }
    }
    const onAbort = () => w.postMessage({ stop: id } satisfies FacesWorkerRequest)
    signal.addEventListener('abort', onAbort)
    w.addEventListener('message', onMessage)
    w.postMessage({ id, file, offset, ranges, modelUrl: modelUrl() } satisfies FacesWorkerRequest)
  })
}

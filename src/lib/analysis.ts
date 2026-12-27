// Client side of the analysis workers: a small pool for clips and one worker for songs.

import type { ClipWorkerRequest, ClipWorkerResponse } from '../workers/clip.worker'
import type { SongWorkerRequest, SongWorkerResponse } from '../workers/song.worker'
import { yieldsToPlayback } from './background'
import type { ClipResult } from './video/analyzeClip'
import type { SongAnalysis } from './types'

let nextId = 1

/** How many clips to read at once: more on machines with the cores for it, leaving some for the app. */
export const CLIP_WORKERS = Math.min(4, Math.max(2, Math.floor((globalThis.navigator?.hardwareConcurrency ?? 4) * 0.6)))
const clipWorkers: Worker[] = []
let rr = 0

function clipWorker(): Worker {
  if (clipWorkers.length < CLIP_WORKERS) {
    const w = yieldsToPlayback(new Worker(new URL('../workers/clip.worker.ts', import.meta.url), { type: 'module' }))
    clipWorkers.push(w)
    return w
  }
  return clipWorkers[rr++ % clipWorkers.length]
}

/** A quick, rough read of a video (or all of a photo): enough for a first cut while the videos are watched. */
export const glanceAtClip = (file: File, kind: 'video' | 'image') => readClip({ file, kind, pass: 'glance', wantPosters: true }, () => {})

export const watchClip = (file: File, wantPosters: boolean, onProgress: (f: number) => void) =>
  readClip({ file, kind: 'video', pass: 'watch', wantPosters }, onProgress)

function readClip(job: Omit<ClipWorkerRequest, 'id'>, onProgress: (f: number) => void): Promise<ClipResult> {
  const id = nextId++
  const worker = clipWorker()
  return new Promise((resolve, reject) => {
    const onMessage = (e: MessageEvent<ClipWorkerResponse>) => {
      const msg = e.data
      if (msg.id !== id) return
      if (msg.type === 'progress') onProgress(msg.fraction)
      else {
        worker.removeEventListener('message', onMessage)
        if (msg.type === 'done') resolve(msg.result)
        else reject(new Error(msg.message))
      }
    }
    worker.addEventListener('message', onMessage)
    worker.postMessage({ id, ...job } satisfies ClipWorkerRequest)
  })
}

let songWorker: Worker | null = null

export function analyzeSongPcm(
  samples: Float32Array,
  sampleRate: number,
  onProgress: (f: number, stage: string) => void,
): Promise<SongAnalysis> {
  songWorker ??= new Worker(new URL('../workers/song.worker.ts', import.meta.url), { type: 'module' })
  const worker = songWorker
  const id = nextId++
  return new Promise((resolve, reject) => {
    const onMessage = (e: MessageEvent<SongWorkerResponse>) => {
      const msg = e.data
      if (msg.id !== id) return
      if (msg.type === 'progress') onProgress(msg.fraction, msg.stage)
      else {
        worker.removeEventListener('message', onMessage)
        if (msg.type === 'done') resolve(msg.analysis)
        else reject(new Error(msg.message))
      }
    }
    worker.addEventListener('message', onMessage)
    worker.postMessage({ id, samples, sampleRate } satisfies SongWorkerRequest)
  })
}

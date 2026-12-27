/// <reference lib="webworker" />
// Clip analysis off the main thread, so the UI stays smooth while footage is being watched.

import { analyzeImage, analyzeVideo, glanceAtVideo, type ClipResult } from '../lib/video/analyzeClip'
import { takeJobs } from './turns'

declare const self: DedicatedWorkerGlobalScope

/** `glance` is quick and rough; `watch` reads the whole clip, with new poster frames if it has none. */
export type ClipPass = 'glance' | 'watch'
export type ClipWorkerRequest = { id: number; file: File; kind: 'video' | 'image'; pass: ClipPass; wantPosters: boolean }
export type ClipWorkerResponse =
  | { id: number; type: 'progress'; fraction: number }
  | { id: number; type: 'done'; result: ClipResult }
  | { id: number; type: 'error'; message: string }

takeJobs<ClipWorkerRequest>(async (job) => {
  const { id, file, kind, pass, wantPosters } = job
  const post = (msg: ClipWorkerResponse) => self.postMessage(msg)
  try {
    const watch = () => analyzeVideo(file, wantPosters, (fraction) => post({ id, type: 'progress', fraction }))
    const result = await (kind === 'image' ? analyzeImage(file) : pass === 'glance' ? glanceAtVideo(file) : watch())
    post({ id, type: 'done', result })
  } catch (err) {
    post({ id, type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
})

/// <reference lib="webworker" />
// Reading shot types off the main thread.

import { scanContent } from '../lib/content/scan'
import type { ClipContent } from '../lib/types'
import type { Range } from '../lib/video/watched'
import { takeJobs } from './turns'

declare const self: DedicatedWorkerGlobalScope

export type ContentWorkerRequest = { id: number; file: File; offset: number; ranges: Range[]; cuts: number[] }
export type ContentWorkerResponse =
  | { id: number; type: 'progress'; fraction: number; stage: 'download' | 'scan' }
  | { id: number; type: 'done'; content: ClipContent }
  | { id: number; type: 'error'; message: string }

takeJobs<ContentWorkerRequest>(async (job) => {
  const { id, file, offset, ranges, cuts } = job
  const post = (msg: ContentWorkerResponse) => self.postMessage(msg)
  try {
    const content = await scanContent(file, { offset, ranges, cuts }, (fraction, stage) => post({ id, type: 'progress', fraction, stage }))
    post({ id, type: 'done', content })
  } catch (err) {
    post({ id, type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
})

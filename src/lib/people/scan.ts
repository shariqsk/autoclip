// Finding faces in a clip: decode frames a couple of times a second, detect every face with
// SSD-MobileNet, give each one a 128-number identity fingerprint (face-api's recognition net) and read
// its expression, all on this device. Runs in a worker; the models ship with the app under models/face/.

import * as faceapi from '@vladmandic/face-api'
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny'
import { whenNotPlaying } from '../../workers/turns'
import type { FaceSighting } from '../types'
import { rangeSeconds, type Range } from '../video/watched'
import { foldExpression } from './expression'

const WIDTH = 640
/** Faces smaller than this share of the frame height are crowd, not cast. */
const MIN_FACE = 0.045

// The bundled tfjs typings leave out the backend calls; these are the few used here.
const tf = faceapi.tf as unknown as {
  env(): { set(flag: string, value: boolean): void }
  setBackend(name: string): Promise<boolean>
  ready(): Promise<void>
  browser: { fromPixels(pixels: ImageData): { dispose(): void } }
}

let ready: Promise<void> | null = null

function load(modelUrl: string): Promise<void> {
  ready ??= (async () => {
    // face-api only knows browsers and Node. In a worker it gets OffscreenCanvas for its canvases;
    // frames reach it as tensors, so images and videos are never used (stubs keep its checks happy).
    class Never {}
    faceapi.env.setEnv({
      Canvas: OffscreenCanvas,
      CanvasRenderingContext2D: OffscreenCanvasRenderingContext2D,
      Image: Never,
      ImageData,
      Video: Never,
      createCanvasElement: () => new OffscreenCanvas(1, 1),
      createImageElement: () => new Never(),
      fetch: (input: RequestInfo, init?: RequestInit) => fetch(input, init),
      readFile: () => {
        throw new Error('No file system in a worker')
      },
    } as unknown as Parameters<typeof faceapi.env.setEnv>[0])
    // Every face box is a different size, and by default WebGL compiles a new GPU program for every
    // new tensor shape, so a fresh video spent most of its time compiling. Passing shapes as uniforms
    // lets one program serve every size: about 3.5× faster on a new montage, same faces found.
    tf.env().set('WEBGL_USE_SHAPES_UNIFORMS', true)
    await tf.setBackend('webgl').catch(() => tf.setBackend('cpu'))
    await tf.ready()
    await Promise.all([
      faceapi.nets.ssdMobilenetv1.loadFromUri(modelUrl),
      faceapi.nets.faceLandmark68Net.loadFromUri(modelUrl),
      faceapi.nets.faceRecognitionNet.loadFromUri(modelUrl),
      faceapi.nets.faceExpressionNet.loadFromUri(modelUrl),
    ])
  })()
  ready.catch(() => (ready = null))
  return ready
}

/**
 * How often to look: every three quarters of a second for short clips, less for long ones (about
 * 240 looks at most). Screen time doesn't need more, and even fast montages hold a shot that long.
 */
export const scanStep = (duration: number) => Math.max(0.75, Math.round((duration / 240) * 10) / 10)

export async function scanFaces(
  file: Blob,
  opts: { offset: number; ranges: Range[]; modelUrl: string; stopped: () => boolean },
  onProgress: (fraction: number) => void,
): Promise<{ step: number; sightings: FaceSighting[] }> {
  await whenNotPlaying()
  await load(opts.modelUrl)
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track) throw new Error('No video in this clip')
    const width = await track.getDisplayWidth()
    const height = await track.getDisplayHeight()
    const h = Math.max(2, Math.round((height / width) * WIDTH))
    const step = scanStep(rangeSeconds(opts.ranges))
    const times = opts.ranges.flatMap(([start, end]) => {
      const looks: number[] = []
      for (let t = start + step / 2; t < end - 0.05; t += step) looks.push(Math.round(t * 1000) / 1000)
      return looks
    })
    const sink = new CanvasSink(track, { width: WIDTH, height: h, fit: 'fill', poolSize: 2 })
    const scratch = new OffscreenCanvas(WIDTH, h)
    const ctx = scratch.getContext('2d', { willReadFrequently: true })!
    const detector = new faceapi.SsdMobilenetv1Options({ minConfidence: 0.5, maxResults: 12 })
    const sightings: FaceSighting[] = []
    let i = 0
    for await (const wrapped of sink.canvasesAtTimestamps(times.map((t) => t + opts.offset))) {
      const t = times[i++]
      if (i % 5 === 0) onProgress(i / times.length)
      if (!wrapped) continue
      await whenNotPlaying()
      if (opts.stopped()) throw new Error('Stopped')
      ctx.drawImage(wrapped.canvas, 0, 0)
      const pixels = tf.browser.fromPixels(ctx.getImageData(0, 0, WIDTH, h))
      try {
        const found = await faceapi
          .detectAllFaces(pixels as unknown as faceapi.TNetInput, detector)
          .withFaceLandmarks()
          .withFaceExpressions()
          .withFaceDescriptors()
        for (const f of found) {
          const b = f.detection.box
          if (b.height / h < MIN_FACE) continue
          sightings.push({
            t,
            box: [b.x / WIDTH, b.y / h, b.width / WIDTH, b.height / h].map((v) => Math.round(v * 1000) / 1000) as FaceSighting['box'],
            score: Math.round(f.detection.score * 100) / 100,
            descriptor: f.descriptor,
            expression: foldExpression(f.expressions),
          })
        }
      } finally {
        pixels.dispose()
      }
    }
    onProgress(1)
    return { step, sightings }
  } finally {
    input.dispose()
  }
}

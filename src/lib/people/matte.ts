// Finding the person in a frame, so things can sit behind them, wrap around them and stick to them.
// MediaPipe's selfie segmenter says which pixels are a person, and its pose landmarker where their
// shoulders, eyes and hands are. Both run on the GPU in a few milliseconds a frame. Loaded the first
// time they're needed; everything stays on this device.

import type { ImageSegmenter, NormalizedLandmark, PoseLandmarker } from '@mediapipe/tasks-vision'

export interface Matte {
  /** 0–255 per pixel, rows from the top: how much of each pixel is a person. */
  data: Uint8Array
  width: number
  height: number
}

const base = () => new URL(`${import.meta.env.BASE_URL}models/segment/`, location.href).href
const wasm = () => ({ wasmLoaderPath: `${base()}vision_wasm_internal.js`, wasmBinaryPath: `${base()}vision_wasm_internal.wasm` })
/** Models are fetched here rather than by URL: MediaPipe can't read the desktop app's own scheme. */
const model = async (file: string) => new Uint8Array(await (await fetch(`${base()}${file}`)).arrayBuffer())

/** A model that loads once, on first use, and can be tried again if that fails. */
function lazy<T>(load: () => Promise<T>) {
  let loading: Promise<T> | null = null
  const self = {
    ready: null as T | null,
    load(): Promise<T> {
      loading ??= load()
        .then((it) => (self.ready = it))
        .catch((err) => {
          loading = null
          throw err
        })
      return loading
    },
  }
  return self
}

const segmenter = lazy<ImageSegmenter>(async () => {
  const { ImageSegmenter } = await import('@mediapipe/tasks-vision')
  return ImageSegmenter.createFromOptions(wasm(), {
    baseOptions: { modelAssetBuffer: await model('selfie_segmenter.tflite'), delegate: 'GPU' },
    runningMode: 'IMAGE',
    outputConfidenceMasks: true,
    outputCategoryMask: false,
  })
})

const landmarker = lazy<PoseLandmarker>(async () => {
  const { PoseLandmarker } = await import('@mediapipe/tasks-vision')
  return PoseLandmarker.createFromOptions(wasm(), {
    baseOptions: { modelAssetBuffer: await model('pose_landmarker_lite.task'), delegate: 'GPU' },
    runningMode: 'IMAGE',
    numPoses: 2,
  })
})

/** Load what an edit needs to find people. Resolves when it can. */
export async function loadPeople({ pose }: { pose: boolean }): Promise<void> {
  // Without the landmarker, effects that hang on the shoulders go by the outline instead.
  await Promise.all([segmenter.load(), pose ? landmarker.load().catch(() => null) : null])
}

/** Which pixels are a person, or null if the segmenter isn't loaded yet. */
export function matteFrame(source: TexImageSource): Matte | null {
  if (!segmenter.ready) return null
  const result = segmenter.ready.segment(source as Parameters<ImageSegmenter['segment']>[0])
  try {
    const mask = result.confidenceMasks?.[0]
    if (!mask) return null
    const f = mask.getAsFloat32Array()
    const data = new Uint8Array(f.length)
    for (let i = 0; i < f.length; i++) data[i] = Math.round(Math.min(1, Math.max(0, f[i])) * 255)
    return { data, width: mask.width, height: mask.height }
  } finally {
    result.close()
  }
}

/** The body landmarks of each person found, as fractions of the frame from the top-left. */
export function posesIn(source: TexImageSource): NormalizedLandmark[][] {
  if (!landmarker.ready) return []
  const result = landmarker.ready.detect(source as Parameters<PoseLandmarker['detect']>[0])
  try {
    return result.landmarks
  } finally {
    result.close()
  }
}

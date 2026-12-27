// Finding the person in a frame, so things can sit behind them, wrap around them and come from them.
// MediaPipe's selfie segmenter says which pixels are a person, on the GPU in a few milliseconds a
// frame. Loaded the first time it's needed; everything stays on this device.

import type { ImageSegmenter } from '@mediapipe/tasks-vision'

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
  const it = await ImageSegmenter.createFromOptions(wasm(), {
    baseOptions: { modelAssetBuffer: await model('selfie_segmenter.tflite'), delegate: 'GPU' },
    runningMode: 'IMAGE',
    outputConfidenceMasks: true,
    outputCategoryMask: false,
  })
  // The first look builds its shaders, which can hold everything up: get that done here, not in the middle of an edit.
  const blank = new OffscreenCanvas(256, 256)
  blank.getContext('2d')
  it.segment(blank as unknown as HTMLCanvasElement).close()
  return it
})

/** Load what an edit needs to find people. Resolves when it can. */
export async function loadPeople(): Promise<void> {
  await segmenter.load()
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

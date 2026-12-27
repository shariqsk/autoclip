// Small brightness pictures straight from decoded frames. Video is stored with its brightness on a plane
// of its own, so it can be averaged down in place; drawing the frame on a canvas and reading that back
// goes by way of the graphics card and takes many times longer than decoding it did.

import type { VideoSample } from 'mediabunny'
import { toGray, type Gray } from './metrics'

/** 8-bit formats that start with a full-size plane of brightness. */
const PLANAR = new Set<string | null>(['I420', 'I420A', 'I422', 'I422A', 'I444', 'I444A', 'NV12'])
/** Looks across each averaged block, per side: more doesn't change the picture. */
const LOOKS = 8

export interface Plane {
  data: Uint8Array
  offset: number
  stride: number
  width: number
  height: number
  /** Brightness runs 0–255; otherwise 16–235, as in nearly all video. */
  fullRange: boolean
}

/** Average a brightness plane down to `width` × `height`, 0–1. */
export function shrink(plane: Plane, width: number, height: number): Gray {
  const { data, offset, stride, fullRange } = plane
  const out = new Float32Array(width * height)
  const black = fullRange ? 0 : 16
  const range = fullRange ? 255 : 219
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor((y * plane.height) / height)
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * plane.height) / height))
    const dy = Math.max(1, Math.floor((y1 - y0) / LOOKS))
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor((x * plane.width) / width)
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * plane.width) / width))
      const dx = Math.max(1, Math.floor((x1 - x0) / LOOKS))
      let sum = 0
      let n = 0
      for (let sy = y0; sy < y1; sy += dy) {
        const row = offset + sy * stride
        for (let sx = x0; sx < x1; sx += dx) {
          sum += data[row + sx]
          n++
        }
      }
      out[y * width + x] = Math.min(1, Math.max(0, (sum / n - black) / range))
    }
  }
  return { data: out, width, height }
}

/** Turn a picture clockwise, as phones ask for with footage filmed upright. */
export function turn(g: Gray, degrees: 0 | 90 | 180 | 270): Gray {
  if (degrees === 0) return g
  const { width: w, height: h } = g
  const [width, height] = degrees === 180 ? [w, h] : [h, w]
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [tx, ty] = degrees === 90 ? [h - 1 - y, x] : degrees === 180 ? [w - 1 - x, h - 1 - y] : [y, w - 1 - x]
      data[ty * width + tx] = g.data[y * w + x]
    }
  }
  return { data, width, height }
}

/** Reads decoded frames as brightness pictures of one size, reusing its buffers. One per decoder. */
export class LumaReader {
  private buffer = new Uint8Array(0)
  private ctx: OffscreenCanvasRenderingContext2D | null = null
  private readonly width: number
  private readonly height: number

  constructor(width: number, height: number) {
    this.width = width
    this.height = height
  }

  async read(sample: VideoSample): Promise<Gray> {
    if (PLANAR.has(sample.format) && !sample.flip) {
      try {
        return await this.fromPlane(sample)
      } catch {
        // Some decoders won't hand over their frames; those can still be drawn.
      }
    }
    return this.fromCanvas(sample)
  }

  private async fromPlane(sample: VideoSample): Promise<Gray> {
    const size = sample.allocationSize()
    if (this.buffer.length < size) this.buffer = new Uint8Array(size)
    const [luma] = await sample.copyTo(this.buffer)
    const sideways = sample.rotation % 180 !== 0
    const plane = {
      data: this.buffer,
      offset: luma.offset,
      stride: luma.stride,
      width: sample.visibleRect.width,
      height: sample.visibleRect.height,
      fullRange: sample.colorSpace.fullRange === true,
    }
    return turn(shrink(plane, sideways ? this.height : this.width, sideways ? this.width : this.height), sample.rotation)
  }

  private fromCanvas(sample: VideoSample): Gray {
    this.ctx ??= new OffscreenCanvas(this.width, this.height).getContext('2d', { willReadFrequently: true })!
    sample.draw(this.ctx, 0, 0, this.width, this.height)
    return toGray(this.ctx.getImageData(0, 0, this.width, this.height).data, this.width, this.height)
  }
}

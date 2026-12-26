import { describe, expect, it } from 'vitest'
import { toFrame } from '../render/framing'
import { bodyFromMatte, mapBody, pickBody, steady, type Body } from './body'
import { pixelsOf, regionOf } from './subject'

const body: Body = {
  neck: { x: 0.5, y: 0.3 },
  head: { x: 0.5, y: 0.2 },
  hips: { x: 0.5, y: 0.6 },
  shoulders: [
    { x: 0.42, y: 0.3 },
    { x: 0.58, y: 0.3 },
  ],
  eyes: [
    { x: 0.48, y: 0.19 },
    { x: 0.52, y: 0.19 },
  ],
  hands: [
    { x: 0.35, y: 0.6 },
    { x: 0.65, y: 0.6 },
  ],
  seen: { eyes: 1, hands: [1, 1] },
}

const wide = { width: 1920, height: 1080, focusX: 0.5, focusY: 0.5 }

describe('the part of the picture the models look at', () => {
  it('is what a cropped shot shows, with a little room around it', () => {
    const r = regionOf(wide, 'fill', 9 / 16)
    expect(r.height).toBe(1)
    expect(r.width).toBeGreaterThan(0.316)
    expect(r.width).toBeLessThan(0.4)
    expect(r.x + r.width / 2).toBeCloseTo(0.5)
  })

  it('stays inside the picture when the action is at its edge', () => {
    const r = regionOf({ ...wide, focusX: 0.98 }, 'fill', 9 / 16)
    expect(r.x + r.width).toBeCloseTo(1)
  })

  it('is all of it when the whole shot is on screen', () => {
    expect(regionOf(wide, 'bars', 9 / 16)).toEqual({ x: 0, y: 0, width: 1, height: 1 })
  })

  it('is measured in the pixels a frame has, not the size of its clip', () => {
    const small = { width: 640, height: 360 } as unknown as OffscreenCanvas
    expect(pixelsOf({ source: small, width: 1920, height: 1080 })).toEqual([640, 360])
    const video = { width: 0, height: 0, videoWidth: 1280, videoHeight: 720 } as unknown as HTMLVideoElement
    expect(pixelsOf({ source: video, width: 1920, height: 1080 })).toEqual([1280, 720])
  })
})

describe('placing a point of the picture in the frame', () => {
  const view = { fit: 'fill' as const, aspect: 9 / 16, zoom: 1 }

  it('puts what the crop is centred on in the middle', () => {
    const p = toFrame({ ...wide, zoom: 1 }, view)({ x: 0.5, y: 0.5 })
    expect(p.x).toBeCloseTo(9 / 32)
    expect(p.y).toBeCloseTo(0.5)
  })

  it('counts up from the bottom, and spreads out as the shot zooms in', () => {
    const at = (zoom: number) => toFrame({ ...wide, zoom }, view)({ x: 0.5, y: 0.25 }).y
    expect(at(1)).toBeCloseTo(0.75)
    expect(at(2)).toBeCloseTo(1)
  })
})

describe('following a body', () => {
  const at = (x: number): Body => mapBody(body, (p) => ({ x: p.x + x, y: p.y }))

  it('stays with the person it was following', () => {
    const found = [at(0.3), at(0.02)]
    expect(pickBody(found, body, { x: 0.8, y: 0.5 })).toBe(found[1])
  })

  it('smooths small jitters, and catches up with real movement', () => {
    const jitter = steady(body, at(0.004), 1 / 30).neck.x - body.neck.x
    expect(jitter).toBeLessThan(0.003)
    let b = body
    for (let i = 0; i < 15; i++) b = steady(b, at(0.3), 1 / 30)
    expect(b.neck.x - body.neck.x).toBeGreaterThan(0.25)
  })

  it('makes a rough one out of the outline when there is no pose to go by', () => {
    const [width, height] = [40, 40]
    const data = new Uint8Array(width * height)
    for (let y = 8; y < 40; y++) for (let x = 14; x < 26; x++) data[y * width + x] = 255
    const found = bodyFromMatte({ data, width, height }, 1)!
    expect(found.neck.x).toBeCloseTo(0.49, 1)
    expect(found.head.y).toBeLessThan(found.neck.y)
    expect(found.hips.y).toBeGreaterThan(found.neck.y)
    expect(bodyFromMatte({ data: new Uint8Array(width * height), width, height }, 1)).toBeNull()
  })
})

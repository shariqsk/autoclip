// Following the person on screen through a shot. The models look at one frame at a time and change their
// minds between them; this keeps what they say consistent, so effects stay stuck to the person.

import type { FitMode } from '../types'
import { bodyFrom, bodyFromMatte, mapBody, pickBody, steady, type Body, type Point } from './body'
import { matteFrame, posesIn, type Matte } from './matte'

/** Part of the source picture, in fractions from the top-left. */
export interface Region {
  x: number
  y: number
  width: number
  height: number
}

export interface Subject {
  matte: Matte
  /** The part of the picture the matte covers. */
  region: Region
  body: Body | null
  /** 0–1: rises when someone is found and falls when they're gone, so effects fade instead of popping. */
  presence: number
  /** Seconds since the look before this one, or 0 when this doesn't carry on from it. */
  dt: number
  /** Goes up with each look: the same number means nothing has changed. */
  look: number
}

export interface Sight {
  source: TexImageSource
  width: number
  height: number
  focusX: number
  focusY: number
  /** Which shot this is: nothing carries over from another. */
  key?: string
  /** Which frame of the footage this is, when that's known: each one is looked at once. */
  frame?: number
}

/** Room around what's on screen, so shakes and the edges of an effect stay inside the matte. */
const MARGIN = 1.12
/** The segmenter sees squares of 256; a little more than that keeps the picture sharp as it's cut down. */
const LOOK_AT = 384
/** How long the last good cut-out stands in when the person drops out of one. */
const HOLD = 0.25

const WHOLE: Region = { x: 0, y: 0, width: 1, height: 1 }

/** The part of the picture that's on screen: that's where the model's few pixels should go. */
export function regionOf(sight: Omit<Sight, 'source'>, fit: FitMode, outAspect: number): Region {
  if (fit !== 'fill') return WHOLE
  const aspect = sight.width / sight.height
  const width = Math.min(1, (aspect > outAspect ? outAspect / aspect : 1) * MARGIN)
  const height = Math.min(1, (aspect > outAspect ? 1 : aspect / outAspect) * MARGIN)
  const at = (focus: number, size: number) => Math.min(1 - size, Math.max(0, focus - size / 2))
  return { x: at(sight.focusX, width), y: at(sight.focusY, height), width, height }
}

/** How many pixels a frame really has, whatever size its clip is. */
export function pixelsOf({ source, width, height }: Pick<Sight, 'source' | 'width' | 'height'>): [number, number] {
  if ('videoWidth' in source) return [source.videoWidth, source.videoHeight]
  if ('naturalWidth' in source) return [source.naturalWidth, source.naturalHeight]
  if ('displayWidth' in source) return [source.displayWidth, source.displayHeight]
  return 'width' in source ? [source.width, source.height] : [width, height]
}

const coverage = ({ data }: Matte) => {
  let n = 0
  // Every seventh pixel is plenty to tell whether someone is there.
  for (let i = 0; i < data.length; i += 7) if (data[i] > 128) n++
  return n / (data.length / 7)
}

interface Look extends Pick<Sight, 'key' | 'frame'> {
  time: number
  subject: Subject
  area: number
  /** When the cut-out was last a good one. */
  goodAt: number
  /** Whether the body comes from the pose model, and whether it was asked this time. */
  posed: boolean
  looked: boolean
}

export class SubjectTracker {
  private canvas: OffscreenCanvas | null = null
  private last: Look | null = null
  private looks = 0

  /** Find the person in this frame. Null until the models are loaded. */
  track(sight: Sight, view: { fit: FitMode; aspect: number }, time: number, wants: { pose: boolean }): Subject | null {
    const before = this.last?.key === sight.key ? this.last : null
    // A frame that's still showing has nothing new in it.
    if (before && sight.frame !== undefined && before.frame === sight.frame && (!wants.pose || before.looked)) return before.subject
    const last = before && time >= before.time && time - before.time < 0.25 ? before : null
    const dt = last ? time - last.time : 0
    const region = regionOf(sight, view.fit, view.aspect)
    const picture = this.crop(sight, region)
    const matte = matteFrame(picture)
    if (!matte) return null

    let area = coverage(matte)
    let shown: Pick<Subject, 'matte' | 'region'> = { matte, region }
    let goodAt = time
    // Half the person gone between two frames is the model blinking, not them leaving.
    if (last && area < last.area * 0.55 && time - last.goodAt < HOLD) {
      shown = last.subject
      area = last.area
      goodAt = last.goodAt
    }

    const toSource = (p: Point): Point => ({ x: region.x + p.x * region.width, y: region.y + p.y * region.height })
    let body: Body | null = last?.subject.body ?? null
    let posed = last?.posed ?? false
    if (wants.pose) {
      const found = posesIn(picture).map((l) => mapBody(bodyFrom(l), toSource))
      const next = pickBody(found, posed ? body : null, { x: sight.focusX, y: sight.focusY })
      if (next) {
        body = body && posed ? steady(body, next, dt) : next
        posed = true
      }
    }
    if (!posed && area > 0.01) {
      const aspect = (region.width * sight.width) / (region.height * sight.height)
      const rough = bodyFromMatte(shown.matte, aspect)
      const next = rough && mapBody(rough, toSource)
      if (next) body = body ? steady(body, next, dt) : next
    }

    const there = Math.min(1, Math.max(0, (area - 0.008) / 0.02))
    const was = last?.subject.presence ?? there
    const presence = was + (there - was) * (1 - Math.exp(-dt / (there > was ? 0.08 : 0.2)))
    const subject: Subject = { ...shown, body, presence, dt, look: ++this.looks }
    this.last = { key: sight.key, frame: sight.frame, time, subject, area, goodAt, posed, looked: wants.pose }
    return subject
  }

  private crop(sight: Sight, r: Region): TexImageSource {
    this.canvas ??= new OffscreenCanvas(LOOK_AT, LOOK_AT)
    const w = r.width * sight.width
    const h = r.height * sight.height
    const scale = LOOK_AT / Math.max(w, h)
    const [cw, ch] = [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))]
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw
      this.canvas.height = ch
    }
    const ctx = this.canvas.getContext('2d', { alpha: false })!
    // The frame itself can be smaller than the clip: exports decode no more than they need.
    const [fw, fh] = pixelsOf(sight)
    ctx.drawImage(sight.source as CanvasImageSource, r.x * fw, r.y * fh, r.width * fw, r.height * fh, 0, 0, cw, ch)
    return this.canvas
  }
}

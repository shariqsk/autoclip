// Export: decode every frame the edit needs with WebCodecs (frame-accurate, not the <video> element),
// composite it on the GPU with the same shader as the preview, and encode H.264 + AAC into an MP4,
// all in the browser. Nothing is uploaded anywhere.

import {
  ALL_FORMATS,
  AudioBufferSource,
  BlobSource,
  BufferTarget,
  CanvasSink,
  CanvasSource,
  canEncodeAudio,
  getFirstEncodableVideoCodec,
  Input,
  Mp4OutputFormat,
  Output,
  type InputVideoTrack,
} from 'mediabunny'
import { drawBehind, drawCaptions, type CaptionOptions } from '../captions/render'
import { frameAt, type Layer } from '../edit/timeline'
import type { ClipAnalysis, EditPlan } from '../types'
import { Compositor, holdsPerson, type LayerInput, type Look } from './compositor'
import { focusAt, motionAt, layerZoom, pictureArea } from './framing'
import { frameNeeds, shotsNeed } from '../fx/levels'
import { loadPeople } from '../people/matte'
import { SubjectTracker } from '../people/subject'
import { ShotReader } from './shot-reader'
import { openStill } from './still'

export interface ExportClip {
  id: string
  kind: 'video' | 'image'
  file: File
  analysis: ClipAnalysis
  /** Seconds into the file where this clip starts (moments cut from a longer clip). */
  offset?: number
}

export interface ExportOptions {
  plan: EditPlan
  clips: ExportClip[]
  look: Look
  captions: CaptionOptions | null
  width: number
  height: number
  fps: number
  /** Megabits per second. */
  bitrate: number
  /** Kilobits per second for the sound (192 unless a size limit needs it smaller). */
  audioBitrate?: number
  audio: AudioBuffer
  signal?: AbortSignal
  onProgress?: (fraction: number, stage: string) => void
}

export class ExportCancelled extends Error {
  constructor() {
    super('Export cancelled')
    this.name = 'ExportCancelled'
  }
}

interface FrameNeed {
  a: { shot: string; idx: number } | null
  b: { shot: string; idx: number } | null
}

/** How far ahead of the cut the next shot's decoder is opened, in seconds. */
const READ_AHEAD = 0.5

/** The value under `key`, opened the first time it's asked for and shared by everyone after. */
function once<T>(cache: Map<string, Promise<T>>, key: string, open: () => Promise<T>): Promise<T> {
  let value = cache.get(key)
  if (!value) {
    value = open()
    cache.set(key, value)
  }
  return value
}

/** Clean up whatever did open. */
async function settle<T>(cache: Map<string, Promise<T>>, close: (value: T) => unknown) {
  for (const value of cache.values()) await value.then(close).catch(() => {})
}

export async function exportEdit(opts: ExportOptions): Promise<Blob> {
  const { plan, width, height, fps, signal } = opts
  const progress = opts.onProgress ?? (() => {})
  const check = () => {
    if (signal?.aborted) throw new ExportCancelled()
  }
  const duration = plan.songEnd - plan.songStart
  const frameCount = Math.max(1, Math.round(duration * fps))
  const clipById = new Map(opts.clips.map((c) => [c.id, c]))
  const durations = Object.fromEntries(opts.clips.map((c) => [c.id, c.kind === 'image' ? Infinity : c.analysis.duration]))

  progress(0, 'Planning frames')
  // Pass 1: which source frames each output frame needs, so each shot can be decoded in one sweep.
  const states = Array.from({ length: frameCount }, (_, f) => frameAt(plan, f / fps, durations))
  const perShot = new Map<string, number[]>()
  const needs: FrameNeed[] = states.map((s) => {
    const want = (l: Layer | null) => {
      if (!l) return null
      const list = perShot.get(l.shot.id) ?? []
      // Decoding needs non-decreasing timestamps; a frame never steps back within a shot.
      const ts = Math.max(l.srcTime + (clipById.get(l.shot.clipId)?.offset ?? 0), list.at(-1) ?? 0)
      list.push(ts)
      perShot.set(l.shot.id, list)
      return { shot: l.shot.id, idx: list.length - 1 }
    }
    return { a: want(s.a), b: want(s.b) }
  })
  const firstUse = new Map<string, number>()
  const lastUse = new Map<string, number>()
  needs.forEach((n, f) => {
    for (const use of [n.a, n.b]) {
      if (!use) continue
      if (!firstUse.has(use.shot)) firstUse.set(use.shot, f)
      lastUse.set(use.shot, f)
    }
  })
  const opening = [...firstUse].sort((x, y) => x[1] - y[1])

  // Decoders: one input per clip file, one reader per shot, opened shortly before it is needed.
  const inputs = new Map<string, Promise<{ input: Input; track: InputVideoTrack }>>()
  const stills = new Map<string, Promise<OffscreenCanvas>>()
  const readers = new Map<string, Promise<ShotReader>>()
  const shotById = new Map(plan.shots.map((s) => [s.id, s]))

  const openTrack = async (clipId: string) => {
    const clip = clipById.get(clipId)!
    const input = new Input({ source: new BlobSource(clip.file), formats: ALL_FORMATS })
    const track = await input.getPrimaryVideoTrack()
    if (!track) throw new Error(`${clip.file.name} has no video track`)
    return { input, track }
  }

  const openReader = async (shotId: string) => {
    const clip = clipById.get(shotById.get(shotId)!.clipId)!
    const { track } = await once(inputs, clip.id, () => openTrack(clip.id))
    const a = clip.analysis
    // Decode just big enough to cover the output with headroom for zoom punches.
    const scale = Math.min(1, Math.max(width / a.width, height / a.height) * 1.3)
    const sink = new CanvasSink(track, {
      width: Math.max(2, Math.round((a.width * scale) / 2) * 2),
      height: Math.max(2, Math.round((a.height * scale) / 2) * 2),
      fit: 'fill',
      // One on screen, one being drawn, one spare.
      poolSize: 3,
    })
    return new ShotReader(sink.canvasesAtTimestamps(perShot.get(shotId)!))
  }

  const still = (clip: ExportClip) => once(stills, clip.id, () => openStill(clip.file))
  const reader = (shotId: string) => once(readers, shotId, () => openReader(shotId))

  /** Start decoding every shot that comes up in the next moment, so a cut never waits for a seek. */
  const readAhead = (f: number) => {
    while (opening.length && opening[0][1] <= f + READ_AHEAD * fps) {
      const [shotId] = opening.shift()!
      const clip = clipById.get(shotById.get(shotId)!.clipId)!
      // A failure here comes up again, with somewhere to go, when the frame is asked for.
      const ready = clip.kind === 'image' ? still(clip) : reader(shotId).then((r) => r.prefetch())
      ready.catch(() => {})
    }
  }

  const frameFor = async (need: { shot: string; idx: number }): Promise<Pick<LayerInput, 'source' | 'frame'> | null> => {
    const clip = clipById.get(shotById.get(need.shot)!.clipId)!
    if (clip.kind === 'image') return { source: await still(clip), frame: 0 }
    const shot = await reader(need.shot)
    const source = await shot.at(need.idx)
    return source && { source, frame: shot.timestamp }
  }

  const canvas = new OffscreenCanvas(width, height)
  const compositor = new Compositor(canvas)
  const captionCanvas = new OffscreenCanvas(width, height)
  const captionCtx = captionCanvas.getContext('2d')!
  let captionShown = false
  const behindCanvas = new OffscreenCanvas(width, height)
  const behindCtx = behindCanvas.getContext('2d')!
  let behindShown = false
  // Effects and text that work around the person need them cut out of the frame. If the segmenter can't
  // load, those effects sit out and the title is drawn over people instead of behind them.
  const behind = !!opts.captions?.titleBehind && plan.captions.some((l) => l.title)
  const people = shotsNeed(plan.shots)
  if (behind || people.matte || plan.shots.some((s) => holdsPerson(s.transition.type))) await loadPeople(people).catch(() => {})
  const tracker = new SubjectTracker()

  const format = new Mp4OutputFormat({ fastStart: 'in-memory' })
  const codec = await getFirstEncodableVideoCodec(format.getSupportedVideoCodecs(), { width, height })
  if (!codec) throw new Error("This browser can't encode video. Try Chrome, Edge or the desktop app.")
  const target = new BufferTarget()
  const output = new Output({ format, target })
  const videoSource = new CanvasSource(canvas, { codec, bitrate: opts.bitrate * 1e6, keyFrameInterval: 2 })
  output.addVideoTrack(videoSource, { frameRate: fps })
  const audioCodec = (await canEncodeAudio('aac')) ? 'aac' : 'opus'
  const audioSource = new AudioBufferSource({ codec: audioCodec, bitrate: (opts.audioBitrate ?? 192) * 1e3 })
  output.addAudioTrack(audioSource)

  try {
    await output.start()
    progress(0.01, 'Mixing audio')
    await audioSource.add(opts.audio)
    audioSource.close()

    for (let f = 0; f < frameCount; f++) {
      check()
      const t = f / fps
      const state = states[f]
      const need = needs[f]
      const toInput = async (layer: Layer | null, n: FrameNeed['a']): Promise<LayerInput | null> => {
        if (!layer || !n) return null
        const picture = await frameFor(n)
        if (!picture) return null
        const clip = clipById.get(layer.shot.clipId)!
        const focus = clip.kind === 'image' ? { x: 0.5, y: 0.5 } : focusAt(clip.analysis, layer.srcTime)
        return {
          ...picture,
          width: clip.analysis.width,
          height: clip.analysis.height,
          focusX: focus.x,
          focusY: focus.y,
          zoom: layerZoom(layer, opts.look.fit, clip.kind),
          motion: clip.kind === 'image' ? 0 : motionAt(clip.analysis, layer.srcTime),
          key: layer.shot.id,
        }
      }
      readAhead(f)
      const [a, b] = await Promise.all([toInput(state.a, need.a), toInput(state.b, need.b)])

      if (opts.captions && plan.captions.length) {
        const shown = drawCaptions(captionCtx, plan.captions, t, opts.captions, width, height)
        if (shown || captionShown) compositor.setCaption(shown ? captionCanvas : null)
        captionShown = shown
      }
      const wants = frameNeeds(state.fx.vfx)
      let cutOut = wants.matte
      if (behind) {
        const shown = drawBehind(
          behindCtx,
          plan.captions,
          t,
          opts.captions!,
          width,
          height,
          pictureArea(opts.look.fit, a, { width, height }),
        )
        if (shown || behindShown) compositor.setBehind(shown ? behindCanvas : null)
        behindShown = shown
        cutOut ||= shown
      }
      const follow = a && (state.transition ? holdsPerson(state.transition.type) : cutOut)
      compositor.setSubject(follow ? tracker.track(a, { fit: opts.look.fit, aspect: width / height }, t, wants) : null)
      compositor.render({ a, b, transition: state.transition, fx: state.fx, look: opts.look, time: t })
      await videoSource.add(t, 1 / fps)

      // Free decoders for shots that are finished.
      for (const n of [need.a, need.b]) {
        if (n && lastUse.get(n.shot) === f) {
          await (await readers.get(n.shot))?.close()
          readers.delete(n.shot)
        }
      }
      if (f % 5 === 0) progress(0.02 + 0.95 * (f / frameCount), 'Rendering frames')
    }

    videoSource.close()
    progress(0.98, 'Finishing the file')
    await output.finalize()
    progress(1, 'Done')
    return new Blob([target.buffer!], { type: 'video/mp4' })
  } catch (err) {
    await output.cancel().catch(() => {})
    throw err
  } finally {
    await settle(readers, (r) => r.close())
    await settle(inputs, ({ input }) => input.dispose())
    compositor.dispose()
  }
}

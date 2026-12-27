// Live preview: plays the edit in real time. Frames come from <video> elements (see decks.ts), the clock
// is the audio output, and the compositor and captions are the same ones the exporter uses.

import { drawBehind, drawCaptions, type CaptionOptions } from '../captions/render'
import { loadPeople } from '../people/matte'
import { SubjectTracker } from '../people/subject'
import { speedAt } from '../edit/speed'
import { frameNeedsPerson, shotsNeedPerson } from '../fx/levels'
import { frameAt, layerAt, shotIndexAt, type Layer } from '../edit/timeline'
import type { ClipAnalysis, EditPlan } from '../types'
import { Compositor, holdsPerson, type LayerInput, type Look } from './compositor'
import { Decks, SLOWEST, type Cue, type NextCue } from './decks'
import { focusAt, motionAt, layerZoom, pictureArea } from './framing'

export interface PreviewClip {
  id: string
  kind: 'video' | 'image'
  url: string
  analysis: ClipAnalysis
  /** Seconds into the file where this clip starts (moments cut from a longer clip). */
  offset?: number
}

export interface PreviewProject {
  plan: EditPlan
  clips: PreviewClip[]
  look: Look
  captions: CaptionOptions | null
  audio: AudioBuffer | null
}

/** Playing starts without the picture if it takes longer than this to find. */
const LONGEST_START_MS = 1500
/** How long after the last seek the next shots are cued. */
const SETTLE_MS = 250
/** How many shots ahead are cued. */
const SHOTS_AHEAD = 3
/** Drawing more often than about 60 times a second only heats up machines with faster screens. */
const MIN_FRAME_MS = 12.5

function openPlayer(): HTMLVideoElement {
  const v = document.createElement('video')
  v.muted = true
  v.playsInline = true
  v.preload = 'auto'
  v.crossOrigin = 'anonymous'
  return v
}

export class PreviewEngine {
  private compositor: Compositor
  private tracker = new SubjectTracker()
  private captionCanvas: OffscreenCanvas
  private captionCtx: OffscreenCanvasRenderingContext2D
  private captionShown = false
  private behindCanvas: OffscreenCanvas
  private behindCtx: OffscreenCanvasRenderingContext2D
  private behindShown = false
  private project: PreviewProject | null = null
  private warm = false
  private clips = new Map<string, PreviewClip>()
  private decks = new Decks(openPlayer, () => (this.dirty = true))
  private images = new Map<string, HTMLImageElement>()
  private durations: Record<string, number> = {}
  private ctx: AudioContext
  private gain: GainNode
  private source: AudioBufferSourceNode | null = null
  private startedAt = 0
  private offset = 0
  private raf = 0
  private dirty = true
  private drawnAt = 0
  /** Where to go back to once the poster frame being taken has rendered. */
  private returnTo: number | null = null
  /** Play was pressed, but it hasn't started yet. */
  private starting = false
  /** The picture for where the playhead is hasn't been found yet. */
  private waiting = true
  /** Whether the playhead has been left alone for a moment. */
  private settled = true
  private settling: ReturnType<typeof setTimeout> | undefined
  private captures: ((dataUrl: string) => void)[] = []
  playing = false
  loop = true
  onTime: (t: number) => void = () => {}
  onEnded: () => void = () => {}

  readonly canvas: HTMLCanvasElement

  constructor(canvas: HTMLCanvasElement, audioContext: AudioContext) {
    this.canvas = canvas
    this.compositor = new Compositor(canvas, { patient: false })
    this.captionCanvas = new OffscreenCanvas(canvas.width, canvas.height)
    this.captionCtx = this.captionCanvas.getContext('2d')!
    this.behindCanvas = new OffscreenCanvas(canvas.width, canvas.height)
    this.behindCtx = this.behindCanvas.getContext('2d')!
    this.ctx = audioContext
    this.gain = this.ctx.createGain()
    this.gain.connect(this.ctx.destination)
    this.raf = requestAnimationFrame(this.tick)
  }

  get duration(): number {
    return this.project ? this.project.plan.songEnd - this.project.plan.songStart : 0
  }

  get currentTime(): number {
    if (!this.playing) return this.offset
    return Math.min(this.duration, this.offset + (this.ctx.currentTime - this.startedAt))
  }

  setVolume(v: number) {
    this.gain.gain.value = v
  }

  resize(width: number, height: number) {
    this.compositor.resize(width, height)
    this.captionCanvas.width = width
    this.captionCanvas.height = height
    this.captionShown = false
    this.compositor.setCaption(null)
    this.behindCanvas.width = width
    this.behindCanvas.height = height
    this.behindShown = false
    this.compositor.setBehind(null)
    this.dirty = true
  }

  setProject(project: PreviewProject) {
    const audioChanged = project.audio !== this.project?.audio
    this.project = project
    this.clips = new Map(project.clips.map((c) => [c.id, c]))
    this.durations = Object.fromEntries(project.clips.map((c) => [c.id, c.kind === 'image' ? Infinity : c.analysis.duration]))
    this.decks.keepOnly((id, url) => this.clips.get(id)?.url === url)
    if (this.offset > this.duration) this.offset = 0
    // Effects and text that work around the person need the segmenter: start loading it now, so it's
    // ready when they come up.
    if (
      shotsNeedPerson(project.plan.shots) ||
      project.plan.shots.some((s) => holdsPerson(s.transition.type)) ||
      (project.captions?.titleBehind && project.plan.captions.some((l) => l.title))
    )
      void loadPeople()
        .then(() => (this.dirty = true))
        .catch(() => {})
    if (audioChanged && this.playing) this.startAudio(this.currentTime)
    this.dirty = true
  }

  private image(clipId: string): HTMLImageElement {
    let img = this.images.get(clipId)
    if (!img) {
      img = new Image()
      img.src = this.clips.get(clipId)!.url
      img.onload = () => (this.dirty = true)
      this.images.set(clipId, img)
    }
    return img
  }

  private startAudio(at: number) {
    this.source?.stop()
    this.source?.disconnect()
    this.source = null
    const audio = this.project?.audio
    if (!audio) return
    const src = this.ctx.createBufferSource()
    src.buffer = audio
    src.connect(this.gain)
    src.start(0, at)
    this.source = src
  }

  async play() {
    if (!this.project || this.playing || this.starting) return
    this.starting = true
    if (this.ctx.state === 'suspended') await this.ctx.resume()
    // The song doesn't run off ahead of a picture that's still being found.
    const giveUp = performance.now() + LONGEST_START_MS
    while (this.starting && this.waiting && performance.now() < giveUp) await new Promise(requestAnimationFrame)
    if (!this.starting) return
    this.starting = false
    if (this.returnTo !== null) this.offset = this.returnTo
    this.returnTo = null
    if (this.offset >= this.duration - 0.05) this.offset = 0
    this.startedAt = this.ctx.currentTime
    this.startAudio(this.offset)
    this.playing = true
  }

  pause() {
    this.starting = false
    if (!this.playing) return
    this.offset = this.currentTime
    this.playing = false
    this.source?.stop()
    this.source = null
    this.decks.pause()
    this.dirty = true
  }

  toggle() {
    if (this.playing || this.starting) this.pause()
    else void this.play()
  }

  seek(t: number) {
    const clamped = Math.max(0, Math.min(this.duration, t))
    this.returnTo = null
    this.offset = clamped
    this.waiting = true
    this.settled = false
    clearTimeout(this.settling)
    this.settling = setTimeout(() => {
      this.settled = true
      this.dirty = true
    }, SETTLE_MS)
    if (this.playing) {
      this.startedAt = this.ctx.currentTime
      this.startAudio(clamped)
    }
    this.dirty = true
    this.onTime(clamped)
  }

  private layerInput(layer: Layer | null): LayerInput | null | 'pending' {
    if (!layer) return null
    const clip = this.clips.get(layer.shot.clipId)
    if (!clip) return null
    const { fit } = this.project!.look
    if (clip.kind === 'image') {
      const img = this.image(clip.id)
      if (!img.complete || !img.naturalWidth) return 'pending'
      return {
        source: img,
        width: img.naturalWidth,
        height: img.naturalHeight,
        focusX: 0.5,
        focusY: 0.5,
        zoom: layerZoom(layer, fit, clip.kind),
        key: layer.shot.id,
        frame: 0,
      }
    }
    const cue = this.cue(clip, layer)
    const rate = speedAt(layer.shot.speed, layer.progress)
    if (!this.playing) this.decks.hold(cue)
    else if (rate > SLOWEST) this.decks.roll(cue, rate)
    // A freeze-frame: near enough will do, so it isn't spent looking for the exact frame.
    else this.decks.hold(cue, 0.15)
    const v = this.decks.picture(cue)
    if (!v) return 'pending'
    const focus = focusAt(clip.analysis, layer.srcTime)
    return {
      source: v,
      width: v.videoWidth,
      height: v.videoHeight,
      focusX: focus.x,
      focusY: focus.y,
      zoom: layerZoom(layer, fit, clip.kind),
      motion: motionAt(clip.analysis, layer.srcTime),
      key: layer.shot.id,
      frame: this.decks.frame(cue),
    }
  }

  private cue(clip: PreviewClip, layer: Layer): Cue {
    const offset = clip.offset ?? 0
    const { id, scene } = layer.shot
    return { shotId: id, clipId: clip.id, url: clip.url, at: layer.srcTime + offset, from: scene && scene[0] + offset }
  }

  /** Put the shots on screen and the ones coming up on the video players. */
  private cueShots(t: number, onScreen: (Layer | null)[]) {
    const { shots } = this.project!.plan
    const cued = new Set<string>()
    const add = (layer: Layer) => {
      const clip = this.clips.get(layer.shot.clipId)
      if (clip?.kind !== 'video' || cued.has(layer.shot.id)) return []
      cued.add(layer.shot.id)
      return [this.cue(clip, layer)]
    }
    const showing = onScreen.flatMap((layer) => (layer ? add(layer) : []))
    const coming: NextCue[] = []
    // Ahead of play too, so it starts without a wait, but not while someone is dragging through the edit.
    if (this.playing || this.settled) {
      const now = shotIndexAt(shots, t)
      for (let k = 1; k <= SHOTS_AHEAD; k++) {
        const i = now + k
        if (i >= shots.length && !this.loop) break
        const shot = shots[i % shots.length]
        // Its first frame on screen: a transition starts before the cut.
        const early = i % shots.length ? shot.transition.duration / 2 : 0
        const layer = layerAt(shot, shot.start - early, this.durations[shot.clipId])
        const wait = shot.start - early - t + (i >= shots.length ? this.duration : 0)
        coming.push(
          ...add(layer).map((cue) => ({
            ...cue,
            rate: speedAt(shot.speed, 0),
            wait,
          })),
        )
      }
    }
    this.decks.assign(showing, coming)
    for (const cue of coming) this.decks.prepare(this.playing ? cue : { ...cue, wait: Infinity })
  }

  private tick = (now = performance.now()) => {
    this.raf = requestAnimationFrame(this.tick)
    const project = this.project
    if (!project || (!this.playing && !this.dirty)) return
    if (this.playing && now - this.drawnAt < MIN_FRAME_MS) return
    this.drawnAt = now
    let t = this.currentTime
    if (this.playing && t >= this.duration - 0.001) {
      if (this.loop) {
        this.offset = 0
        this.startedAt = this.ctx.currentTime
        this.startAudio(0)
        t = 0
      } else {
        this.pause()
        this.offset = this.duration
        this.onEnded()
      }
    }

    const plan = project.plan
    const state = frameAt(plan, t, this.durations)
    this.cueShots(t, [state.a, state.b])
    const from = this.layerInput(state.a)
    const to = this.layerInput(state.b)
    // Rather than freeze through a transition, show the side of it that's ready.
    const oneSided = this.playing && !!state.transition && (from === 'pending') !== (to === 'pending')
    if (oneSided) state.transition = null
    const a = oneSided && from === 'pending' ? to : from
    const b = oneSided ? null : to

    this.waiting = a === 'pending' || b === 'pending'
    if (a === 'pending' || b === 'pending') {
      this.onTime(t)
      return
    }

    const { width, height } = this.canvas
    if (project.captions && plan.captions.length) {
      const shown = drawCaptions(this.captionCtx, plan.captions, t, project.captions, width, height)
      if (shown || this.captionShown) this.compositor.setCaption(shown ? this.captionCanvas : null)
      this.captionShown = shown
    } else if (this.captionShown) {
      this.compositor.setCaption(null)
      this.captionShown = false
    }
    const behind = this.drawBehind(t, a)
    const cutOut = !!a && (state.transition ? holdsPerson(state.transition.type) : behind || frameNeedsPerson(state.fx.vfx))
    this.compositor.setSubject(cutOut ? this.tracker.track(a, { fit: project.look.fit, aspect: width / height }, t) : null)
    this.compositor.render({ a, b, transition: state.transition, fx: state.fx, look: project.look, time: t })
    this.dirty = this.compositor.unfinished
    if (!this.warm && this.compositor.ready) {
      this.warm = true
      this.compositor.warmUp()
      this.dirty = true
    }
    if (this.captures.length && a && !this.compositor.unfinished) {
      const shot = this.snapshot()
      for (const resolve of this.captures.splice(0)) resolve(shot)
    }
    this.onTime(t)
  }

  /** The text-behind-people layer. Returns whether there's anything on it. */
  private drawBehind(t: number, a: LayerInput | null): boolean {
    const project = this.project!
    const shown =
      !!project.captions?.titleBehind &&
      drawBehind(
        this.behindCtx,
        project.plan.captions,
        t,
        project.captions,
        this.canvas.width,
        this.canvas.height,
        pictureArea(project.look.fit, a, this.canvas),
      )
    if (shown || this.behindShown) this.compositor.setBehind(shown ? this.behindCanvas : null)
    this.behindShown = shown
    return shown
  }

  /** Grab the current frame as an image (for draft thumbnails). */
  snapshot(maxWidth = 240): string {
    const scale = Math.min(1, maxWidth / this.canvas.width)
    const c = document.createElement('canvas')
    c.width = Math.round(this.canvas.width * scale)
    c.height = Math.round(this.canvas.height * scale)
    c.getContext('2d')!.drawImage(this.canvas, 0, 0, c.width, c.height)
    return c.toDataURL('image/jpeg', 0.75)
  }

  /**
   * A poster frame at time `t`, taken once that frame has really rendered (videos seeked and
   * decoded). While playing, the next rendered frame is used instead so playback isn't disturbed.
   */
  capture(t: number): Promise<string> {
    if (!this.playing) {
      const back = this.returnTo ?? this.offset
      this.seek(t)
      this.returnTo = back
    }
    return new Promise((resolve) =>
      this.captures.push((img) => {
        const back = this.returnTo
        if (back !== null) this.seek(back)
        resolve(img)
      }),
    )
  }

  invalidate() {
    this.dirty = true
  }

  dispose() {
    this.starting = false
    cancelAnimationFrame(this.raf)
    clearTimeout(this.settling)
    this.source?.stop()
    this.decks.dispose()
    this.compositor.dispose()
  }
}

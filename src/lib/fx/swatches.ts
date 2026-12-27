// Small moving samples of every effect and transition, drawn on a frame of your own footage by the same
// compositor that renders the edit, so what you pick is what you get.

import type { FrameFx } from '../edit/timeline'
import { loadPeople } from '../people/matte'
import { SubjectTracker, type Subject } from '../people/subject'
import { Compositor, type LayerInput, type Look } from '../render/compositor'
import { openStill } from '../render/still'
import type { TransitionType } from '../types'
import { CORE_FX, LOOK_FX, VFX, VFX_IDS, type EffectId } from './catalog'
import { NO_VFX } from './levels'

export const SWATCH_SIZE = { width: 192, height: 144 }
/** Effects that fire on a hit repeat this often, in seconds. */
const BEAT = 0.9
/** Things that arrive with the shot start over this often. */
const LOOP = 4 * BEAT
/** The instant a still swatch shows: just after the hit, where every effect is visible. */
const STILL = 2 * BEAT + 0.09
/** Effects that only show when the picture moves. */
const NEEDS_MOTION: EffectId[] = ['echo', 'blur']

const LOOK: Look = {
  grade: 'none',
  grain: 0,
  vignette: 0,
  letterbox: false,
  fit: 'fill',
  glow: 0,
  leaks: 0,
  blur: 0,
  tint: null,
}
const STEADY: FrameFx = { zoom: 0, shakeX: 0, shakeY: 0, rotate: 0, flash: 0, rgb: 0, mono: 0, dim: 0, leak: 0, vfx: NO_VFX }

/** What an effect at full strength does to one instant of the sample. */
function sample(id: EffectId, t: number): { fx: FrameFx; look: Look } {
  const hitAge = t % BEAT
  const beat = Math.exp(-hitAge / 0.16)
  if (id in VFX) {
    const levels = VFX_IDS.map((v) => (v === id ? 1 : 0))
    return { fx: { ...STEADY, vfx: { levels, hitAge, beat, since: t % LOOP, left: 10, shot: [1, 1] } }, look: LOOK }
  }
  if (id in LOOK_FX) return { fx: STEADY, look: { ...LOOK, [id]: 1 } }
  const fx = { ...STEADY }
  switch (id) {
    case 'pulse':
      fx.zoom = 0.2 * beat
      break
    case 'shake':
      fx.shakeX = Math.sin(t * 61) * 0.035 * beat
      fx.shakeY = Math.cos(t * 47) * 0.035 * beat
      fx.rotate = Math.sin(t * 39) * 0.06 * beat
      fx.zoom = 0.06
      break
    case 'rgb':
      fx.rgb = beat
      break
    case 'flash':
      fx.flash = 0.9 * beat
      break
    case 'strobe':
      fx.dim = (t / 0.12) % 2 > 1 ? 0.6 : 0
      break
    case 'push':
      fx.zoom = CORE_FX.push.max * 2 * ((t % (3 * BEAT)) / (3 * BEAT))
      break
    case 'mono':
      fx.mono = 1
      break
  }
  return { fx, look: LOOK }
}

export class SwatchPainter {
  private canvas = new OffscreenCanvas(SWATCH_SIZE.width, SWATCH_SIZE.height)
  private compositor = new Compositor(this.canvas)
  private pictures: [OffscreenCanvas, OffscreenCanvas] | null = null
  private subject: Subject | null = null

  /** The two pictures to draw on: effects use the first, transitions go from one to the other. */
  async setPictures(first: Blob, second: Blob): Promise<void> {
    const next = await Promise.all([openStill(first), openStill(second)])
    this.pictures = next
    this.subject = null
    // Without the segmenter the effects that need it show the plain picture.
    await loadPeople({ pose: true }).catch(() => {})
    if (this.pictures !== next) return
    const view = { fit: LOOK.fit, aspect: SWATCH_SIZE.width / SWATCH_SIZE.height }
    this.subject = new SubjectTracker().track(this.layer(next[0], 'sample'), view, 0, { pose: true })
  }

  private layer(source: OffscreenCanvas, key: string, sway = 0): LayerInput {
    return { source, width: source.width, height: source.height, focusX: 0.5 + sway, focusY: 0.4, zoom: sway ? 1.3 : 1, key, motion: 1 }
  }

  /** Draw an effect at time `t`, or a still of it. */
  effect(id: EffectId, tint: string | null, ctx: CanvasRenderingContext2D, t = STILL) {
    if (!this.pictures) return
    const moving = NEEDS_MOTION.includes(id)
    // A trail needs the frames before it.
    const from = moving && t === STILL ? t - 6 / 30 : t
    for (let at = from; at <= t + 1e-6; at += 1 / 30) {
      const { fx, look } = sample(id, at)
      const a = this.layer(this.pictures[0], id, moving ? 0.16 * Math.sin(at * 3.6) || 1e-4 : 0)
      this.compositor.setSubject(this.subject)
      this.compositor.render({ a, b: null, transition: null, fx, look: { ...look, tint }, time: at })
    }
    this.copy(ctx)
  }

  /** Draw a transition as it stands at `progress`. */
  transition(type: TransitionType, ctx: CanvasRenderingContext2D, progress = 0.45) {
    if (!this.pictures) return
    const [a, b] = this.pictures
    this.compositor.setSubject(null)
    this.compositor.render({
      a: this.layer(a, 'a'),
      b: this.layer(b, 'b'),
      transition: { type, progress },
      fx: STEADY,
      look: LOOK,
      time: 1 + progress,
    })
    this.copy(ctx)
  }

  private copy(ctx: CanvasRenderingContext2D) {
    ctx.drawImage(this.canvas, 0, 0, ctx.canvas.width, ctx.canvas.height)
  }

  dispose() {
    this.compositor.dispose()
  }
}

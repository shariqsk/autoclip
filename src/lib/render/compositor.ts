// WebGL2 compositor: uploads up to two frames plus the caption layer and runs the edit shader.
// Used by the live preview (frames from <video> elements) and the exporter (frames decoded by
// WebCodecs), so both look identical.

import type { FrameFx } from '../edit/timeline'
import { VFX_IDS } from '../fx/catalog'
import { OBJECTS, SWARMS, type Scene } from '../fx/objects'
import { backOf, torso } from '../fx/objects/scene'
import type { FitMode, Grade, TransitionType } from '../types'
import { mapBody, type Body } from '../people/body'
import type { Subject } from '../people/subject'
import { toFrame } from './framing'
import { ObjectsPass } from './objects-pass'
import { PersonMask } from './person-mask'
import { fragment, VERTEX } from './shader'
import { TRANSITION_CODE } from './shader-transitions'

/** Transitions that carry the person from one shot into the next, and so need to know where they are. */
export const holdsPerson = (type: TransitionType) => type === 'stepout'

export type FrameSource = TexImageSource

export interface LayerInput {
  source: FrameSource
  width: number
  height: number
  /** Where the action is, 0–1 from the top-left. */
  focusX: number
  focusY: number
  /** Extra zoom for this layer (slow push on stills), 1 = none. */
  zoom: number
  /** 0–1: how much is moving in the source right now (for motion blur). */
  motion?: number
  /** Which shot this frame belongs to: motion blur never carries across a cut. */
  key?: string
  /**
   * Which frame of the footage this is. The picture and the person in it are read together, once per
   * frame, so what's drawn around them always belongs to the picture it's drawn on. Absent when unknown.
   */
  frame?: number
}

export interface Look {
  grade: Grade
  grain: number
  vignette: number
  letterbox: boolean
  fit: FitMode
  /** 0–1 bloom on the bright parts. */
  glow: number
  /** 0–1 light leaks drifting over the picture. */
  leaks: number
  /** 0–1 motion blur on fast movement. */
  blur: number
  /** The colour of the aura, sparks and lightning (#rrggbb), or null for each effect's own. */
  tint: string | null
}

export interface RenderInput {
  a: LayerInput | null
  b: LayerInput | null
  transition: { type: TransitionType; progress: number } | null
  fx: FrameFx
  look: Look
  time: number
}

/** What the shader calls each way of framing. */
const FIT_CODE: Record<FitMode, number> = { fill: 0, blur: 1, bars: 2, page: 3 }

const ECHO = VFX_IDS.indexOf('echo')

interface GradeParams {
  contrast: number
  saturation: number
  lift: [number, number, number]
  shadow: [number, number, number]
  highlight: [number, number, number]
  mono: boolean
}

export const GRADES: Record<Grade, GradeParams & { name: string }> = {
  none: { name: 'Natural', contrast: 1, saturation: 1, lift: [0, 0, 0], shadow: [0, 0, 0], highlight: [0, 0, 0], mono: false },
  punch: {
    name: 'Punchy',
    contrast: 1.16,
    saturation: 1.28,
    lift: [0, 0, 0],
    shadow: [0, 0, 0.015],
    highlight: [0.02, 0.01, 0],
    mono: false,
  },
  'teal-orange': {
    name: 'Teal & orange',
    contrast: 1.12,
    saturation: 1.12,
    lift: [0, 0, 0],
    shadow: [-0.03, 0.04, 0.07],
    highlight: [0.07, 0.025, -0.04],
    mono: false,
  },
  mono: { name: 'Black & white', contrast: 1.32, saturation: 0, lift: [0, 0, 0], shadow: [0, 0, 0], highlight: [0, 0, 0], mono: true },
  warm: {
    name: 'Golden hour',
    contrast: 1.05,
    saturation: 1.08,
    lift: [0.01, 0.005, 0],
    shadow: [0.02, 0.005, -0.02],
    highlight: [0.06, 0.03, -0.03],
    mono: false,
  },
  cold: {
    name: 'Ice',
    contrast: 1.1,
    saturation: 0.9,
    lift: [0, 0, 0.01],
    shadow: [-0.02, 0.01, 0.05],
    highlight: [-0.02, 0.01, 0.04],
    mono: false,
  },
  vintage: {
    name: 'Faded film',
    contrast: 0.92,
    saturation: 0.78,
    lift: [0.07, 0.06, 0.05],
    shadow: [0.0, 0.03, 0.02],
    highlight: [0.06, 0.03, -0.02],
    mono: false,
  },
  bleach: {
    name: 'Bleach',
    contrast: 1.28,
    saturation: 0.42,
    lift: [0, 0, 0],
    shadow: [-0.015, -0.01, 0],
    highlight: [0.01, 0.01, 0.01],
    mono: false,
  },
  onyx: {
    name: 'Onyx',
    contrast: 1.3,
    saturation: 0.46,
    lift: [0, 0, 0],
    shadow: [-0.04, -0.03, -0.01],
    highlight: [0.045, 0.025, -0.02],
    mono: false,
  },
  dusk: {
    name: 'Dusk',
    contrast: 1.12,
    saturation: 0.72,
    lift: [0, 0, 0.012],
    shadow: [0.03, -0.03, 0.13],
    highlight: [0.07, -0.005, 0.045],
    mono: false,
  },
  night: {
    name: 'Night',
    contrast: 1.18,
    saturation: 0.62,
    lift: [0, 0, 0],
    shadow: [-0.05, 0.0, 0.13],
    highlight: [-0.03, 0.02, 0.07],
    mono: false,
  },
  ember: {
    name: 'Ember',
    contrast: 1.2,
    saturation: 0.66,
    lift: [0, 0, 0],
    shadow: [0.05, -0.01, -0.05],
    highlight: [0.1, 0.03, -0.07],
    mono: false,
  },
  mist: {
    name: 'Mist',
    contrast: 0.94,
    saturation: 0.68,
    lift: [0.035, 0.035, 0.045],
    shadow: [0.015, 0.01, 0.03],
    highlight: [0.045, 0.025, 0.015],
    mono: false,
  },
  neon: {
    name: 'Neon',
    contrast: 1.12,
    saturation: 1.55,
    lift: [0, 0, 0],
    shadow: [0.04, -0.02, 0.07],
    highlight: [0.02, 0.03, 0.05],
    mono: false,
  },
}

const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)

/** The shader's textures, in the order of their units. */
const SAMPLERS = ['uA', 'uB', 'uCaption', 'uPrev', 'uMatte', 'uBehind', 'uHalo', 'uObjectsBack', 'uObjectsFront']
const unitOf = (sampler: string) => SAMPLERS.indexOf(sampler)
/** Where the one vertex attribute lives, in both programs. */
const POSITION = 0

interface Program {
  handle: WebGLProgram
  shaders: WebGLShader[]
  uniforms: Map<string, WebGLUniformLocation | null>
  /** Built, checked and ready to draw with. */
  finished: boolean
}

export class Compositor {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas
  private gl: WebGL2RenderingContext
  private plain: Program
  private full: Program
  private program: Program
  private textures: WebGLTexture[]
  private captionDirty = false
  private captionSource: TexImageSource | null = null
  private prevSize = [0, 0]
  private behindDirty = false
  private behindSource: TexImageSource | null = null
  private subject: Subject | null = null
  private mask: PersonMask | null = null
  private objects: ObjectsPass | null = null
  /** The pictures in the first two textures, so a frame that's still showing isn't sent again. */
  private uploaded: (Pick<LayerInput, 'key' | 'frame'> | null)[] = [null, null]
  /** Where the person has been since the effects on this shot began, in the picture's own terms. */
  private path: { since: number; body: Body }[] = []
  private pathOf: string | undefined
  private last: { key?: string; time: number; width: number; height: number; kept: boolean } | null = null

  /** Set when a frame had to be drawn without its effects because their shader is still being built. */
  unfinished = false
  private patient: boolean
  private parallel: { COMPLETION_STATUS_KHR: number } | null

  /**
   * `patient` waits for the effects shader whenever a frame needs it. The preview would rather keep
   * moving: it draws without effects until the driver is done.
   */
  constructor(canvas: HTMLCanvasElement | OffscreenCanvas, { patient = true } = {}) {
    this.canvas = canvas
    const gl = canvas.getContext('webgl2', {
      preserveDrawingBuffer: true,
      antialias: false,
      alpha: false,
      premultipliedAlpha: false,
    }) as WebGL2RenderingContext | null
    if (!gl) throw new Error('WebGL2 is not available in this browser.')
    this.gl = gl
    this.patient = patient
    this.parallel = gl.getExtension('KHR_parallel_shader_compile')
    this.plain = this.link(fragment(false))
    this.full = this.link(fragment(true))
    this.program = this.plain

    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(POSITION)
    gl.vertexAttribPointer(POSITION, 2, gl.FLOAT, false, 0, 0)

    this.textures = SAMPLERS.map((_, unit) => {
      const tex = gl.createTexture()!
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]))
      return tex
    })
    this.use(this.plain)
  }

  /** Whether the effects shader is built. Asking doesn't hold anything up. */
  get ready(): boolean {
    const { handle, finished } = this.full
    return finished || !this.parallel || !!this.gl.getProgramParameter(handle, this.parallel.COMPLETION_STATUS_KHR)
  }

  /**
   * Draw one pixel with the effects shader, for the next frame to cover. Some drivers leave the last of the
   * work until its first frame, which is usually the drop: the worst moment to stall. They build it for the
   * exact way it draws, so a masked draw wouldn't do.
   */
  warmUp() {
    const gl = this.gl
    this.use(this.full)
    gl.viewport(0, 0, 1, 1)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  private use(program: Program) {
    const gl = this.gl
    const first = !program.finished
    if (first) this.finish(program)
    this.program = program
    gl.useProgram(program.handle)
    if (first) SAMPLERS.forEach((name, unit) => gl.uniform1i(this.u(name), unit))
  }

  /** Start building a program. Nothing here waits for the driver. */
  private link(source: string): Program {
    const gl = this.gl
    const compile = (type: number, src: string) => {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, src)
      gl.compileShader(shader)
      return shader
    }
    const shaders = [compile(gl.VERTEX_SHADER, VERTEX), compile(gl.FRAGMENT_SHADER, source)]
    const handle = gl.createProgram()!
    for (const shader of shaders) gl.attachShader(handle, shader)
    gl.bindAttribLocation(handle, POSITION, 'aPos')
    gl.linkProgram(handle)
    return { handle, shaders, uniforms: new Map(), finished: false }
  }

  private finish(program: Program) {
    const gl = this.gl
    if (!gl.getProgramParameter(program.handle, gl.LINK_STATUS)) {
      const log = program.shaders.map((shader) => gl.getShaderInfoLog(shader)).join('') || gl.getProgramInfoLog(program.handle)
      throw new Error(`Shader error: ${log}`)
    }
    for (const shader of program.shaders) gl.deleteShader(shader)
    program.finished = true
  }

  private u(name: string): WebGLUniformLocation | null {
    const { handle, uniforms } = this.program
    if (!uniforms.has(name)) uniforms.set(name, this.gl.getUniformLocation(handle, name))
    return uniforms.get(name)!
  }

  resize(width: number, height: number) {
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width
      this.canvas.height = height
    }
  }

  /** The caption layer (a transparent 2D canvas the size of the output). Pass null to clear it. */
  setCaption(source: TexImageSource | null) {
    this.captionSource = source
    this.captionDirty = true
  }

  /** Text drawn behind the people (a transparent canvas the size of the output), or null for none. */
  setBehind(source: TexImageSource | null) {
    this.behindSource = source
    this.behindDirty = true
  }

  /** The person in the next frame (see lib/people/subject), or null when unknown or not needed. */
  setSubject(subject: Subject | null) {
    this.subject = subject
  }

  private upload(unit: number, source: TexImageSource, flip: boolean, premultiply: boolean) {
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, this.textures[unit])
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
  }

  /** Put a layer's picture in its texture, unless it's there already. */
  private show(unit: 0 | 1, { source, key, frame }: LayerInput) {
    const there = this.uploaded[unit]
    if (there && frame !== undefined && there.frame === frame && there.key === key) return
    this.upload(unit, source, true, false)
    this.uploaded[unit] = { key, frame }
  }

  render(input: RenderInput) {
    const gl = this.gl
    const { width, height } = this.canvas
    const dressed = !!input.transition || input.fx.vfx.levels.some((v) => v > 0)
    this.unfinished = dressed && !this.patient && !this.ready
    if (input.a) this.show(0, input.a)
    if (input.b) this.show(1, input.b)
    const step = this.sinceLast(input)
    const subject = !input.transition || holdsPerson(input.transition.type) ? this.subject : null
    if (subject && input.a) {
      this.mask ??= new PersonMask(gl)
      this.mask.update(subject, input.a, { matte: unitOf('uMatte'), halo: unitOf('uHalo') })
    }
    const scene = this.unfinished ? null : this.stage(input, subject)
    if (scene) {
      this.objects ??= new ObjectsPass(gl)
      this.objects.draw(scene.back, scene.front, width, height, { back: unitOf('uObjectsBack'), front: unitOf('uObjectsFront') })
    }
    gl.viewport(0, 0, width, height)
    this.use(dressed && !this.unfinished ? this.full : this.plain)
    gl.uniform2f(this.u('uOut'), width, height)
    gl.uniform1i(this.u('uHasMatte'), subject ? 1 : 0)
    gl.uniform1i(this.u('uHasObjects'), scene ? 1 : 0)
    gl.uniform1f(this.u('uPresence'), subject?.presence ?? 0)
    gl.uniform1f(this.u('uScale'), scene?.scale ?? 0.3)
    if (subject) {
      const r = subject.region
      gl.uniform4f(this.u('uRegion'), r.x, 1 - r.y - r.height, r.width, r.height)
    }

    const setLayer = (layer: LayerInput | null, suffix: 'A' | 'B') => {
      gl.uniform1i(this.u(`uHas${suffix}`), layer ? 1 : 0)
      if (!layer) return
      gl.uniform2f(this.u(`uSize${suffix}`), layer.width, layer.height)
      gl.uniform2f(this.u(`uFocus${suffix}`), layer.focusX, layer.focusY)
      gl.uniform1f(this.u(`uZoom${suffix}`), layer.zoom)
    }
    setLayer(input.a, 'A')
    setLayer(input.b, 'B')

    if (this.captionDirty) {
      if (this.captionSource) this.upload(2, this.captionSource, false, true)
      this.captionDirty = false
    }
    gl.uniform1i(this.u('uHasCaption'), this.captionSource ? 1 : 0)
    if (this.behindDirty) {
      if (this.behindSource) this.upload(5, this.behindSource, false, true)
      this.behindDirty = false
    }
    gl.uniform1i(this.u('uHasBehind'), this.behindSource ? 1 : 0)

    gl.uniform1i(this.u('uTrans'), input.transition ? TRANSITION_CODE[input.transition.type] : 0)
    gl.uniform1f(this.u('uProg'), input.transition?.progress ?? 0)
    const fx = input.fx
    gl.uniform2f(this.u('uShake'), fx.shakeX, fx.shakeY)
    gl.uniform1f(this.u('uRot'), fx.rotate)
    gl.uniform1f(this.u('uZoom'), fx.zoom)
    gl.uniform1f(this.u('uFlash'), fx.flash)
    gl.uniform1f(this.u('uRgb'), fx.rgb)
    gl.uniform1f(this.u('uMonoMix'), fx.mono)
    gl.uniform1f(this.u('uDim'), fx.dim)
    gl.uniform1i(this.u('uFit'), FIT_CODE[input.look.fit])
    gl.uniform1f(this.u('uTime'), input.time)

    const g = GRADES[input.look.grade]
    gl.uniform1f(this.u('uContrast'), g.contrast)
    gl.uniform1f(this.u('uSaturation'), g.saturation)
    gl.uniform3f(this.u('uLift'), ...g.lift)
    gl.uniform3f(this.u('uShadowTint'), ...g.shadow)
    gl.uniform3f(this.u('uHighlightTint'), ...g.highlight)
    gl.uniform1i(this.u('uMono'), g.mono ? 1 : 0)
    gl.uniform1f(this.u('uGrain'), input.look.grain)
    gl.uniform1f(this.u('uVignette'), input.look.vignette)
    const aspect = width / height
    gl.uniform1f(this.u('uLetterbox'), input.look.letterbox ? (aspect >= 1 ? Math.max(0, (1 - aspect / 2.39) / 2) : 0.1) : 0)
    gl.uniform1f(this.u('uGlow'), input.look.glow)
    gl.uniform1f(this.u('uLeaks'), input.look.leaks)
    gl.uniform1f(this.u('uLeakBurst'), input.look.leaks > 0 ? fx.leak : 0)
    gl.uniform1fv(this.u('uV'), fx.vfx.levels)
    gl.uniform1f(this.u('uHitAge'), fx.vfx.hitAge)
    gl.uniform1f(this.u('uBeat'), fx.vfx.beat)
    gl.uniform1f(this.u('uSince'), fx.vfx.since)
    gl.uniform1f(this.u('uLeft'), fx.vfx.left)
    gl.uniform2f(this.u('uShot'), ...fx.vfx.shot)
    const tint = input.look.tint
    gl.uniform1i(this.u('uHasTint'), tint ? 1 : 0)
    if (tint) gl.uniform3fv(this.u('uTint'), rgbOf(tint))
    const smear = this.last?.kept ? step : 0
    gl.uniform1f(this.u('uTrail'), this.trail(input, smear))
    // Each ghost fades by the same amount a second, whatever the frame rate.
    const echo = fx.vfx.levels[ECHO]
    gl.uniform1f(this.u('uEcho'), smear && echo > 0 ? Math.pow(0.55 + 0.33 * echo, smear * 30) : 0)

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    const kept = input.look.blur > 0 || echo > 0
    if (kept) this.keepFrame(width, height)
    this.last = { key: input.a?.key, time: input.time, width, height, kept }
  }

  /** Everything flying around the person this instant, or null when nothing is. */
  private stage({ a, fx, look, time, transition }: RenderInput, subject: Subject | null): Scene | null {
    const { width, height } = this.canvas
    const aspect = width / height
    const place = a && toFrame(a, { fit: look.fit, aspect, zoom: 1 + fx.zoom })
    const body = subject?.body && place ? mapBody(subject.body, place) : null
    const { since } = fx.vfx
    this.follow(subject?.body ?? null, since, a?.key)

    const { levels, beat } = fx.vfx
    const on = OBJECTS.filter(([id]) => levels[VFX_IDS.indexOf(id)] > 0.005)
    const swarm = transition && SWARMS[transition.type]
    if ((!on.length && !swarm) || !a) return null
    const scene: Scene = {
      since,
      time,
      beat,
      aspect,
      body,
      scale: body ? torso(body) : 0.25,
      from: (born) => {
        const then = this.path.findLast((p) => p.since <= born) ?? this.path[0]
        const was = then && place ? mapBody(then.body, place) : null
        return was && { ...backOf(was), scale: torso(was) }
      },
      tint: look.tint ? (rgbOf(look.tint) as [number, number, number]) : null,
      back: [],
      front: [],
    }
    for (const [id, draw] of on) draw(scene, levels[VFX_IDS.indexOf(id)] * (subject ? subject.presence : 0))
    if (swarm) swarm(scene, transition.progress)
    return scene
  }

  /** Remember where the person was, a few times a second: things that left them then came from there. */
  private follow(body: Body | null, since: number, key?: string) {
    if (since <= 0 || key !== this.pathOf || since < (this.path.at(-1)?.since ?? 0)) this.path = []
    this.pathOf = key
    if (body && since - (this.path.at(-1)?.since ?? -Infinity) >= 0.1) this.path.push({ since, body })
  }

  /**
   * Seconds since the last frame drawn, when this one carries on from it; zero on a cut, a seek or a
   * repaint of the same instant, where nothing should smear across.
   */
  private sinceLast(input: RenderInput): number {
    const last = this.last
    if (!last || !input.a || input.a.key !== last.key) return 0
    if (last.width !== this.canvas.width || last.height !== this.canvas.height) return 0
    const step = input.time - last.time
    return step > 0 && step <= 0.1 ? step : 0
  }

  /**
   * How much of the last frame to blend in: more for fast movement, punches and whips. Weighted for
   * the time since that frame, so the preview (60 Hz) and an export (24–60 fps) smear alike.
   */
  private trail(input: RenderInput, step: number): number {
    const blur = input.look.blur
    if (blur <= 0 || !input.a || !step) return 0
    const fx = input.fx
    const moving =
      // Motion is relative to the clip; only the busier half of it smears.
      Math.max(0, (input.a.motion ?? 0) - 0.35) * 1.4 + fx.zoom * 3 + Math.hypot(fx.shakeX, fx.shakeY) * 12
    // The new frame always stays the stronger one; the smear trails behind it.
    const perFrame = blur * Math.min(0.55, moving)
    return Math.pow(perFrame, step * 30)
  }

  /** Copy what was just drawn into the motion-blur texture. */
  private keepFrame(width: number, height: number) {
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_2D, this.textures[3])
    if (this.prevSize[0] !== width || this.prevSize[1] !== height) {
      // RGB, like the canvas itself (it has no alpha), or the copy is refused.
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, width, height, 0, gl.RGB, gl.UNSIGNED_BYTE, null)
      this.prevSize = [width, height]
    }
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height)
  }

  dispose() {
    this.mask?.dispose()
    this.objects?.dispose()
    for (const t of this.textures) this.gl.deleteTexture(t)
    for (const p of [this.plain, this.full]) this.gl.deleteProgram(p.handle)
  }
}

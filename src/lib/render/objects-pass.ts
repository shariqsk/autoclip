// Draws the things that fly around the person (see fx/objects) into two pictures: what's behind them and
// what's in front. The edit shader puts the person between the two. Each picture is one instanced draw,
// so a hundred butterflies cost about as much as one.

import type { Quad } from '../fx/objects'
import { cellOf, drawSheet, SPRITES, type Sprite } from '../fx/objects/sprites'
import { buildProgram, Target, type SmallProgram } from './gl'

const VERTEX = /* glsl */ `#version 300 es
in vec2 aPos;
in vec4 aAxes;
in vec4 aPlace;  // centre, light, blur
in vec4 aCell;
in vec4 aColour;
uniform float uAspect;
out vec2 vUv;
out vec4 vColour;
out vec2 vLook;
void main() {
  vec2 at = aPlace.xy + aAxes.xy * aPos.x * 0.5 + aAxes.zw * aPos.y * 0.5;
  gl_Position = vec4(at.x / uAspect * 2.0 - 1.0, at.y * 2.0 - 1.0, 0.0, 1.0);
  vUv = vec2(mix(aCell.x, aCell.z, aPos.x * 0.5 + 0.5), mix(aCell.w, aCell.y, aPos.y * 0.5 + 0.5));
  vColour = aColour;
  vLook = aPlace.zw;
}
`

const FRAGMENT = /* glsl */ `#version 300 es
precision mediump float;
in vec2 vUv;
in vec4 vColour;
in vec2 vLook;
uniform sampler2D uSheet;
out vec4 outColor;
void main() {
  // The sheet is premultiplied, and so is what comes out: light has no cover, only colour.
  vec4 s = texture(uSheet, vUv, vLook.y * 4.0) * vColour.a;
  outColor = vec4(s.rgb * vColour.rgb, s.a * (1.0 - vLook.x));
}
`

const FLOATS = 16
const ATTRIBUTES = ['aPos', 'aAxes', 'aPlace', 'aCell', 'aColour']
/** How long the shutter is open, in seconds, and how far something moves in that time before it smears. */
const SHUTTER = 1 / 60
const SHARP = 0.003
/** The furthest a smear reaches, as a share of the thing's size: past this its copies come apart. */
const REACH = 0.3
/** How many times a smeared thing is drawn along its way. */
const SMEAR = [-0.5, 0, 0.5]
/** A texture unit the compositor doesn't use. */
const SCRATCH = 13

/** Motion blur: a quick thing drawn a few times along the way it's going, fainter each time. */
function smeared(quads: Quad[]): Quad[] {
  return quads.flatMap((q) => {
    const [x, y] = q.moving ?? [0, 0]
    const far = Math.hypot(x, y) * SHUTTER
    if (far < SHARP) return [q]
    const open = SHUTTER * Math.min(1, (REACH * Math.hypot(...q.up)) / far)
    // Laid over each other they come out about as solid as the one they stand for.
    const alpha = 1 - (1 - 0.96 * q.alpha) ** (1 / SMEAR.length)
    return SMEAR.map((k) => ({ ...q, x: q.x + x * open * k, y: q.y + y * open * k, alpha }))
  })
}

export class ObjectsPass {
  private gl: WebGL2RenderingContext
  private program: SmallProgram
  private sheet: WebGLTexture
  private vao: WebGLVertexArrayObject
  private corners: WebGLBuffer
  private buffer: WebGLBuffer
  private data = new Float32Array(FLOATS * 256)
  private layers: [Target, Target]
  private cells = new Map<Sprite, [number, number, number, number]>(SPRITES.map((s) => [s, cellOf(s)]))

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl
    this.program = buildProgram(gl, VERTEX, FRAGMENT, ATTRIBUTES)
    this.layers = [new Target(gl), new Target(gl)]
    this.sheet = gl.createTexture()!
    gl.activeTexture(gl.TEXTURE0 + SCRATCH)
    gl.bindTexture(gl.TEXTURE_2D, this.sheet)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, drawSheet())
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LOD, 5)

    this.vao = gl.createVertexArray()!
    gl.bindVertexArray(this.vao)
    this.corners = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corners)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    this.buffer = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
    for (let i = 1; i < ATTRIBUTES.length; i++) {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, FLOATS * 4, (i - 1) * 16)
      gl.vertexAttribDivisor(i, 1)
    }
    gl.bindVertexArray(null)
  }

  /** Draw both layers for a frame of this size, and leave them in the units given. */
  draw(back: Quad[], front: Quad[], width: number, height: number, units: { back: number; front: number }) {
    const gl = this.gl
    gl.bindVertexArray(this.vao)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.clearColor(0, 0, 0, 0)
    ;[back, front].forEach((quads, i) => {
      this.layers[i].begin(width, height, SCRATCH)
      gl.clear(gl.COLOR_BUFFER_BIT)
      if (!quads.length) return
      this.program.use()
      gl.activeTexture(gl.TEXTURE0 + SCRATCH)
      gl.bindTexture(gl.TEXTURE_2D, this.sheet)
      gl.uniform1i(this.program.u('uSheet'), SCRATCH)
      gl.uniform1f(this.program.u('uAspect'), width / height)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
      const drawn = smeared(quads)
      gl.bufferData(gl.ARRAY_BUFFER, this.pack(drawn), gl.DYNAMIC_DRAW)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, drawn.length)
    })
    gl.disable(gl.BLEND)
    gl.bindVertexArray(null)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    this.layers[0].bind(units.back)
    this.layers[1].bind(units.front)
  }

  private pack(quads: Quad[]): Float32Array {
    const need = quads.length * FLOATS
    if (this.data.length < need) this.data = new Float32Array(need * 2)
    quads.forEach((q, i) => {
      this.data.set([...q.right, ...q.up, q.x, q.y, q.light, q.blur, ...this.cells.get(q.sprite)!, ...q.colour, q.alpha], i * FLOATS)
    })
    return this.data.subarray(0, need)
  }

  dispose() {
    const gl = this.gl
    this.program.dispose()
    gl.deleteTexture(this.sheet)
    gl.deleteBuffer(this.corners)
    gl.deleteBuffer(this.buffer)
    gl.deleteVertexArray(this.vao)
    for (const l of this.layers) l.dispose()
  }
}

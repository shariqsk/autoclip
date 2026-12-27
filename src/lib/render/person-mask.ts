// From the segmenter's rough cut-out to one that effects can lean on. The model works at 256 pixels and
// redraws the outline a little differently every frame, which shows up as glow that jumps about. Here
// the outline is pulled onto the edges in the picture and held where the picture hasn't changed, then
// blurred at two widths, which is what glows, flames and rim light are made of.

import type { Region, Subject } from '../people/subject'
import { buildProgram, Target, type SmallProgram } from './gl'

const VERTEX = /* glsl */ `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }
`

const REFINE = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uRaw;      // rows from the top
uniform sampler2D uPicture;
uniform sampler2D uLast;     // the refined matte before this one: person, brightness
uniform vec4 uRegion;        // the part of the picture this covers: x, y (from the bottom), width, height
uniform vec4 uLastRegion;
uniform vec2 uRawStep;
uniform float uKeep;         // how much of the last matte stays where nothing changed

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

void main() {
  vec3 here = texture(uPicture, uRegion.xy + vUv * uRegion.zw).rgb;
  // Average the cut-out over nearby pixels that look like this one, so it stops where the picture does.
  float sum = 0.0;
  float total = 0.0;
  float bright = 0.0;
  for (int y = -2; y <= 2; y++) {
    for (int x = -2; x <= 2; x++) {
      vec2 o = vec2(float(x), float(y));
      vec2 at = clamp(vUv + o * uRawStep, 0.0, 1.0);
      vec3 c = texture(uPicture, uRegion.xy + at * uRegion.zw).rgb;
      vec3 d = c - here;
      float w = exp(-dot(d, d) * 45.0 - dot(o, o) * 0.16);
      sum += w * texture(uRaw, vec2(at.x, 1.0 - at.y)).r;
      total += w;
      bright += luma(c);
    }
  }
  float person = smoothstep(0.12, 0.88, sum / total);
  bright /= 25.0;
  vec2 back = (uRegion.xy + vUv * uRegion.zw - uLastRegion.xy) / uLastRegion.zw;
  if (uKeep > 0.0 && all(greaterThanEqual(back, vec2(0.0))) && all(lessThanEqual(back, vec2(1.0)))) {
    vec2 last = texture(uLast, back).rg;
    // Where the picture is the same as a moment ago, so is the person.
    float changed = smoothstep(0.015, 0.09, abs(bright - last.g));
    person = mix(person, last.r, uKeep * (1.0 - 0.8 * changed));
  }
  outColor = vec4(person, bright, 0.0, 1.0);
}
`

const BLUR = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uFrom;
uniform sampler2D uNear;
uniform vec2 uStep;
uniform bool uPack;  // the last pass: keep the narrow blur beside the wide one
void main() {
  float s = 0.0;
  float total = 0.0;
  for (int i = -7; i <= 7; i++) {
    float w = exp(-float(i * i) / 18.0);
    s += w * texture(uFrom, vUv + uStep * float(i)).r;
    total += w;
  }
  s /= total;
  outColor = uPack ? vec4(texture(uNear, vUv).r, s, 0.0, 1.0) : vec4(s, 0.0, 0.0, 1.0);
}
`

/** Rows in the refined matte: enough for a crisp edge in a full-size export. */
const ROWS = 480
/** The blurs don't need detail. */
const SOFT_ROWS = 160
/** How wide each blur is, as a share of the frame's height. */
const NEAR = 0.014
const WIDE = 0.07
/** Share of the last matte kept per 30th of a second where the picture holds still. */
const KEEP = 0.84

/** Texture units these passes may use without upsetting the compositor's. */
const SCRATCH = [10, 11, 12] as const

export class PersonMask {
  private gl: WebGL2RenderingContext
  private refine: SmallProgram
  private blur: SmallProgram
  private raw: WebGLTexture
  private mattes: [Target, Target]
  private soft: [Target, Target, Target]
  private lastRegion: Region | null = null
  private look = 0

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl
    this.refine = buildProgram(gl, VERTEX, REFINE)
    this.blur = buildProgram(gl, VERTEX, BLUR)
    this.raw = gl.createTexture()!
    this.mattes = [new Target(gl), new Target(gl)]
    this.soft = [new Target(gl), new Target(gl), new Target(gl)]
  }

  /**
   * Work out the matte for the picture in texture unit 0, and leave it in unit `matte` with its blurs in
   * unit `halo`. A frame that's still showing keeps the one it has.
   */
  update(subject: Subject, picture: { width: number; height: number }, units: { matte: number; halo: number }) {
    const gl = this.gl
    const { region, matte, dt } = subject
    if (subject.look === this.look) {
      this.mattes[0].bind(units.matte)
      this.soft[1].bind(units.halo)
      return
    }
    this.look = subject.look
    const [unitA, unitB, spare] = SCRATCH
    const aspect = (region.width * picture.width) / (region.height * picture.height)
    const size = (rows: number) => [Math.max(8, Math.round(Math.min(2, aspect) * rows)), rows] as const

    gl.activeTexture(gl.TEXTURE0 + unitA)
    gl.bindTexture(gl.TEXTURE_2D, this.raw)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, matte.width, matte.height, 0, gl.RED, gl.UNSIGNED_BYTE, matte.data)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
    for (const [name, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D, name, value)

    const [next, last] = [this.mattes[1], this.mattes[0]]
    const keep = dt > 0 && this.lastRegion && last.width ? Math.pow(KEEP, dt * 30) : 0
    const flipped = (r: Region) => [r.x, 1 - r.y - r.height, r.width, r.height] as const
    next.begin(...size(ROWS), spare)
    last.bind(unitB)
    this.refine.use()
    gl.uniform1i(this.refine.u('uPicture'), 0)
    gl.uniform1i(this.refine.u('uRaw'), unitA)
    gl.uniform1i(this.refine.u('uLast'), unitB)
    gl.uniform4f(this.refine.u('uRegion'), ...flipped(region))
    gl.uniform4f(this.refine.u('uLastRegion'), ...flipped(this.lastRegion ?? region))
    gl.uniform2f(this.refine.u('uRawStep'), 1.1 / matte.width, 1.1 / matte.height)
    gl.uniform1f(this.refine.u('uKeep'), keep)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    this.mattes = [next, last]
    this.lastRegion = region

    // Blur widths are for the whole frame's height, whatever part of the picture fills it.
    const [w, h] = size(SOFT_ROWS)
    const pass = (from: Target, to: Target, step: [number, number], pack = false) => {
      to.begin(w, h, spare)
      from.bind(unitA)
      if (pack) this.soft[0].bind(unitB)
      this.blur.use()
      gl.uniform1i(this.blur.u('uFrom'), unitA)
      gl.uniform1i(this.blur.u('uNear'), unitB)
      gl.uniform2f(this.blur.u('uStep'), ...step)
      gl.uniform1i(this.blur.u('uPack'), pack ? 1 : 0)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    const across = (spread: number): [number, number] => [spread / 3 / aspect, 0]
    const down = (spread: number): [number, number] => [0, spread / 3]
    const [near, halo, middle] = this.soft
    pass(next, middle, across(NEAR))
    pass(middle, near, down(NEAR))
    pass(near, middle, across(WIDE))
    pass(middle, halo, down(WIDE), true)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    next.bind(units.matte)
    halo.bind(units.halo)
  }

  dispose() {
    this.refine.dispose()
    this.blur.dispose()
    this.gl.deleteTexture(this.raw)
    for (const t of [...this.mattes, ...this.soft]) t.dispose()
  }
}

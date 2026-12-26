// The little WebGL the compositor's helper passes share: small programs, and textures to draw into.

export interface SmallProgram {
  use(): void
  u(name: string): WebGLUniformLocation | null
  dispose(): void
}

/** Build a small program on the spot. The big edit shader has its own, patient way (see compositor.ts). */
export function buildProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string, attributes: string[] = ['aPos']): SmallProgram {
  const handle = gl.createProgram()!
  const shaders = [[gl.VERTEX_SHADER, vertex] as const, [gl.FRAGMENT_SHADER, fragment] as const].map(([type, source]) => {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(handle, shader)
    return shader
  })
  attributes.forEach((name, i) => gl.bindAttribLocation(handle, i, name))
  gl.linkProgram(handle)
  if (!gl.getProgramParameter(handle, gl.LINK_STATUS))
    throw new Error(`Shader error: ${shaders.map((s) => gl.getShaderInfoLog(s)).join('') || gl.getProgramInfoLog(handle)}`)
  for (const s of shaders) gl.deleteShader(s)
  const uniforms = new Map<string, WebGLUniformLocation | null>()
  return {
    use: () => gl.useProgram(handle),
    u(name) {
      if (!uniforms.has(name)) uniforms.set(name, gl.getUniformLocation(handle, name))
      return uniforms.get(name)!
    },
    dispose: () => gl.deleteProgram(handle),
  }
}

/** A texture that can be drawn into. */
export class Target {
  readonly texture: WebGLTexture
  private frame: WebGLFramebuffer
  width = 0
  height = 0
  private gl: WebGL2RenderingContext

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl
    this.texture = gl.createTexture()!
    this.frame = gl.createFramebuffer()!
  }

  /** Point drawing at this target, sized as asked. `unit` is a texture unit nothing else is using. */
  begin(width: number, height: number, unit: number) {
    const gl = this.gl
    if (this.width !== width || this.height !== height) {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, this.texture)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0)
      gl.bindTexture(gl.TEXTURE_2D, null)
      this.width = width
      this.height = height
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame)
    gl.viewport(0, 0, width, height)
  }

  bind(unit: number) {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit)
    this.gl.bindTexture(this.gl.TEXTURE_2D, this.texture)
  }

  dispose() {
    this.gl.deleteFramebuffer(this.frame)
    this.gl.deleteTexture(this.texture)
  }
}

// The GLSL behind the effects in fx/catalog.ts. Each reads its strength from `uV`, whose slots follow
// the catalog's order, and costs nothing while that is zero.

import { VFX_IDS } from '../fx/catalog'

const slots = VFX_IDS.map((id, i) => `const int V_${id.toUpperCase()} = ${i};`).join('\n')

const off = VFX_IDS.map(() => '0.0').join(', ')

/**
 * Uniforms, noise and colour helpers. Goes near the top: transitions use the noise too. Without
 * `effects` the levels are a constant zero, so the compiler drops all of their code.
 */
export const vfxHead = (effects: boolean) => /* glsl */ `
${effects ? `uniform float uV[${VFX_IDS.length}];` : `const float uV[${VFX_IDS.length}] = float[${VFX_IDS.length}](${off});`}
uniform float uHitAge;   // seconds since the last big hit
uniform float uBeat;     // jumps to 1 on every beat and falls away
uniform vec3 uTint;      // your effect colour
uniform bool uHasTint;
${slots}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * noise(p);
    p = p * 2.03 + 17.1;
    a *= 0.5;
  }
  return s;
}

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 screen(vec3 c, vec3 light) { return 1.0 - (1.0 - c) * (1.0 - clamp(light, 0.0, 1.0)); }
vec3 tinted(vec3 own) { return uHasTint ? uTint : own; }
`

/** The effects themselves. Goes after the picture can be sampled (composite, matteAt). */
export const VFX_BODY = /* glsl */ `
// ——— Bending the picture ———

vec2 warp(vec2 p) {
  float aspect = uOut.x / uOut.y;
  vec2 d = vec2((p.x - 0.5) * aspect, p.y - 0.5);
  float r = length(d);
  if (uV[V_MIRROR] > 0.01) p.x = 0.5 - abs(p.x - 0.5) * mix(1.0, 0.9, uV[V_MIRROR]);
  if (uV[V_BULGE] > 0.01) {
    float k = uV[V_BULGE] * exp(-uHitAge / 0.1) * 0.55;
    p = 0.5 + (p - 0.5) * (1.0 - k * exp(-r * r * 5.0));
  }
  if (uV[V_SHOCKWAVE] > 0.01) {
    float front = uHitAge * 2.4;
    float ring = exp(-pow((r - front) / 0.07, 2.0)) * uV[V_SHOCKWAVE] * exp(-uHitAge * 4.0);
    p -= (r > 0.001 ? d / r : vec2(0.0)) * vec2(1.0 / aspect, 1.0) * ring * 0.09;
  }
  if (uV[V_VHS] > 0.01) {
    float line = floor(p.y * 240.0);
    float wobble = (noise(vec2(line * 0.09, uTime * 9.0)) - 0.5) * 0.006;
    float tear = step(0.985, noise(vec2(floor(p.y * 14.0), floor(uTime * 7.0)))) * 0.05;
    p.x += (wobble + tear) * uV[V_VHS];
  }
  return p;
}

// The picture with the effects that sample it more than once.
vec3 picture(vec2 q) {
  if (uV[V_BURST] > 0.01 && uTrans == 0) {
    float reach = uV[V_BURST] * exp(-uHitAge / 0.1) * 0.35;
    vec3 s = vec3(0.0);
    float jitter = hash(gl_FragCoord.xy) * 0.1;
    for (int i = 0; i < 10; i++) s += layerA(0.5 + (q - 0.5) * (1.0 - reach * (float(i) / 10.0 + jitter)), 1.0 + uZoom, uRgb);
    return s / 10.0;
  }
  vec3 c = composite(q);
  if (uV[V_VHS] > 0.01 && uTrans == 0) {
    // Tape keeps brightness sharp and lets colour smear to the right.
    vec3 bleed = (layerA(q - vec2(0.006, 0.0), 1.0 + uZoom, 0.0) + layerA(q - vec2(0.012, 0.0), 1.0 + uZoom, 0.0)) * 0.5;
    c = mix(c, vec3(luma(c)) + (bleed - vec3(luma(bleed))) * 1.25, uV[V_VHS]);
  }
  return c;
}

// ——— Around the person ———

vec3 behindPerson(vec3 c, vec2 q, float person) {
  if (uV[V_SPOTLIGHT] > 0.01) {
    vec2 d = (q - vec2(0.5, 0.55)) * vec2(uOut.x / uOut.y, 0.75);
    float lit = uHasMatte ? person : smoothstep(0.55, 0.15, length(d));
    c *= mix(1.0, 0.16 + 0.84 * lit, uV[V_SPOTLIGHT]);
  }
  if (uV[V_ISOLATE] > 0.01 && uHasMatte) c = mix(c, mix(vec3(luma(c)) * 0.85, c * 1.06, person), uV[V_ISOLATE]);
  return c;
}

vec3 aura(vec3 c, vec2 q, float person) {
  float k = uV[V_AURA];
  if (k < 0.01 || !uHasMatte || uTrans != 0) return c;
  vec3 col = tinted(vec3(1.0, 0.69, 0.13));
  float aspect = uOut.x / uOut.y;
  // Flames lick upward: look for the person a little below, with the path bent by rising noise.
  vec2 rise = vec2((fbm(vec2(q.x * 7.0, q.y * 5.0 - uTime * 1.9)) - 0.47) * 0.09, 0.0);
  float near = 0.0;
  float far = 0.0;
  // A spiral of samples, turned per pixel so the falloff comes out smooth instead of in rings.
  float turn = hash(gl_FragCoord.xy) * 6.2832;
  for (int i = 0; i < 14; i++) {
    float a = float(i) * 2.39996 + turn;
    vec2 dir = vec2(cos(a) / aspect, sin(a)) * sqrt((float(i) + 0.5) / 14.0);
    near += matteAt(q + dir * 0.016);
    far += matteAt(q + rise + dir * 0.07 - vec2(0.0, 0.045));
  }
  near /= 14.0;
  far /= 14.0;
  float flame = far * (0.55 + 0.9 * fbm(vec2(q.x * 11.0, q.y * 8.0 - uTime * 3.2)));
  float rim = near * (1.0 - near) * 4.0;
  float power = k * (0.75 + 0.5 * uBeat);
  vec3 light = col * flame * (1.0 - person) * 1.7 + mix(col, vec3(1.0), 0.65) * rim * (0.35 + 0.65 * (1.0 - person));
  // Light can't add to a white wall, so the wall takes on the colour too.
  c *= mix(vec3(1.0), col, clamp(flame * (1.0 - person) * power * 1.3, 0.0, 0.85));
  return screen(c, light * power);
}

// ——— In the air ———

vec3 lightning(vec2 p) {
  vec3 acc = vec3(0.0);
  vec3 col = tinted(vec3(0.56, 0.72, 1.0));
  float aspect = uOut.x / uOut.y;
  float strike = floor(uTime * 7.0);
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float seed = hash(vec2(strike, fi * 3.7));
    float on = step(0.62 - 0.4 * uBeat, seed);
    if (on < 0.5) continue;
    // Keep to the sides, where the action isn't.
    float side = i == 1 ? 0.86 : 0.14;
    float x = side + (seed - 0.8) * 0.3;
    float path = x + (fbm(vec2(p.y * 3.5 + seed * 90.0, strike)) - 0.47) * 0.42 + (noise(vec2(p.y * 38.0, strike + fi)) - 0.5) * 0.03;
    float reach = smoothstep(0.1 + 0.5 * hash(vec2(seed, 2.0)), 0.25 + 0.5 * hash(vec2(seed, 2.0)), p.y);
    float d = abs(p.x - path) * aspect;
    acc += (vec3(1.0) * smoothstep(0.004, 0.0, d) + col * 0.0035 / (d + 0.004) + col * 0.06) * reach;
  }
  return acc;
}

vec3 embers(vec2 p) {
  vec3 col = tinted(vec3(1.0, 0.48, 0.12));
  float aspect = uOut.x / uOut.y;
  float s = 0.0;
  for (int layer = 0; layer < 3; layer++) {
    float fl = float(layer);
    float scale = 7.0 + 5.0 * fl;
    vec2 g = vec2(p.x * aspect, p.y) * scale;
    g.y -= uTime * (1.5 + 0.7 * fl);
    g.x += sin(uTime * 0.9 + g.y * 0.5 + fl) * 0.4;
    vec2 cell = floor(g);
    float h = hash(cell + fl * 31.0);
    if (h < 0.62) continue;
    vec2 at = vec2(0.25 + 0.5 * hash(cell + 5.3), 0.25 + 0.5 * hash(cell + 9.1));
    float d = length((fract(g) - at) * vec2(1.0, 0.7));
    float size = 0.035 + 0.05 * hash(cell + 2.2);
    float flicker = 0.6 + 0.4 * sin(uTime * (9.0 + 11.0 * h) + h * 40.0);
    s += (smoothstep(size, size * 0.2, d) + 0.35 * smoothstep(size * 4.0, 0.0, d)) * flicker;
  }
  return mix(col, vec3(1.0, 0.95, 0.8), clamp(s - 0.75, 0.0, 0.7)) * s * (1.1 - 0.5 * p.y);
}

float smoke(vec2 p) {
  vec2 g = vec2(p.x * uOut.x / uOut.y, p.y) * 2.6;
  float drift = fbm(g + vec2(uTime * 0.16, -uTime * 0.05));
  float body = fbm(g * 1.7 + drift * 1.8 + vec2(-uTime * 0.11, 0.0));
  return smoothstep(0.26, 0.72, body) * mix(0.95, 0.16, smoothstep(0.0, 0.75, p.y));
}

float rain(vec2 p) {
  float s = 0.0;
  for (int layer = 0; layer < 3; layer++) {
    float fl = float(layer);
    vec2 g = vec2((p.x * uOut.x / uOut.y + p.y * 0.12) * (26.0 + 16.0 * fl), p.y * (2.2 + fl * 0.8) + uTime * (6.5 + 1.5 * fl));
    vec2 cell = vec2(floor(g.x), 0.0);
    g.y += hash(cell + fl) * 9.0;
    float h = hash(vec2(cell.x + fl * 13.0, floor(g.y)));
    float streak = smoothstep(0.5, 0.1, abs(fract(g.x) - 0.5) * 2.4) * smoothstep(0.0, 0.5, fract(g.y)) * step(fract(g.y), 0.62);
    s += streak * step(0.55, h) * (0.5 - 0.1 * fl);
  }
  return s;
}

vec3 flare(vec2 q) {
  if (!uHasA) return vec3(0.0);
  vec3 s = vec3(0.0);
  for (int i = -6; i <= 6; i++) {
    float o = float(i) / 6.0;
    vec3 x = sampleLayer(uA, q + vec2(o * 0.36, 0.0), uSizeA, uFocusA, uZoomA * (1.0 + uZoom));
    s += smoothstep(0.55, 0.95, luma(x)) * exp(-abs(o) * 2.6);
  }
  return tinted(vec3(0.35, 0.63, 1.0)) * s / 3.4;
}

// Lines race in from the edges and leave the middle clear. Redrawn on twos, like animation.
float speedLines(vec2 p) {
  vec2 d = vec2((p.x - 0.5) * uOut.x / uOut.y, p.y - 0.5);
  float a = atan(d.y, d.x) / PI;
  float frame = floor(uTime * 12.0);
  float slice = floor(a * 70.0);
  float h = hash(vec2(slice, frame));
  float edge = abs(fract(a * 70.0) - 0.5) * 2.0;
  float inner = 0.3 + 0.3 * hash(vec2(slice, frame + 7.0));
  return step(0.45, h) * smoothstep(1.0, 0.55, edge + 0.35 * (1.0 - smoothstep(inner, 0.95, length(d)))) * smoothstep(inner, inner + 0.12, length(d));
}

vec3 inTheAir(vec3 c, vec2 p, vec2 q) {
  if (uV[V_SMOKE] > 0.01) c = mix(c, vec3(0.62, 0.64, 0.68), smoke(p) * uV[V_SMOKE] * 0.75);
  if (uV[V_FLARE] > 0.01) c = screen(c, flare(q) * uV[V_FLARE]);
  if (uV[V_RAIN] > 0.01) c = screen(c * (1.0 - 0.18 * uV[V_RAIN]), vec3(0.75, 0.82, 0.95) * rain(p) * uV[V_RAIN]);
  if (uV[V_EMBERS] > 0.01) c = screen(c, embers(p) * uV[V_EMBERS]);
  if (uV[V_LIGHTNING] > 0.01) c = screen(c, lightning(p) * uV[V_LIGHTNING]);
  return c;
}

// ——— Printing the picture ———

vec3 printed(vec3 c, vec2 p) {
  if (uV[V_DUOTONE] > 0.01) {
    float l = clamp((luma(c) - 0.5) * 1.35 + 0.5, 0.0, 1.0);
    vec3 ink = tinted(vec3(1.0, 0.08, 0.12));
    c = mix(c, mix(ink * smoothstep(0.0, 0.75, l), vec3(1.0), smoothstep(0.82, 1.0, l) * 0.8), uV[V_DUOTONE]);
  }
  if (uV[V_HALFTONE] > 0.01) {
    float pitch = uOut.y / 150.0;
    vec2 g = mat2(0.866, -0.5, 0.5, 0.866) * gl_FragCoord.xy / pitch;
    float l = luma(c);
    float dot_ = length(fract(g) - 0.5);
    float size = sqrt(clamp(1.0 - l, 0.0, 1.0)) * 0.72;
    vec3 flat_ = floor(clamp(c * 1.15 + 0.06, 0.0, 1.0) * 4.0 + 0.5) / 4.0;
    vec3 ink = mix(flat_, flat_ * 0.28, smoothstep(size + 0.08, size - 0.08, dot_) * smoothstep(0.85, 0.55, l));
    c = mix(c, l < 0.07 ? vec3(0.03, 0.03, 0.06) : ink, uV[V_HALFTONE]);
  }
  if (uV[V_SPEEDLINES] > 0.01) c = mix(c, vec3(1.0), speedLines(p) * uV[V_SPEEDLINES] * smoothstep(0.4, 0.15, uHitAge));
  // Halfway through a flash or a dip there's no picture to draw.
  if (uV[V_IMPACT] > 0.01 && uHitAge < 0.13 && uTrans != T_FLASH && uTrans != T_DIP) {
    // White on black, then black on white, then gone: two drawings, each held for a couple of frames.
    // The line between them follows the picture, so a dark scene doesn't come out blank.
    float level = 0.0;
    for (int i = 0; i < 6; i++) level += luma(layerA(vec2(0.3 + 0.4 * float(i % 2), 0.2 + 0.3 * float(i / 2)), uZoom, 0.0));
    level = clamp(level / 6.0 * 1.15, 0.14, 0.5);
    float stark = smoothstep(level * 0.88, level * 1.12, luma(c) + (speedLines(p) - 0.2) * 0.3);
    c = mix(c, vec3(uHitAge < 0.065 ? 1.0 - stark : stark), clamp(uV[V_IMPACT] * 3.0, 0.0, 1.0));
  }
  return c;
}

vec3 tape(vec3 c, vec2 p) {
  float k = uV[V_VHS];
  if (k < 0.01) return c;
  c *= 1.0 - 0.16 * k * step(0.5, fract(p.y * uOut.y / 4.0));
  float band = exp(-pow((fract(p.y + uTime * 0.09) - 0.5) / 0.05, 2.0));
  float snow = hash(vec2(floor(p.x * 260.0), floor(p.y * 240.0)) + fract(uTime * 3.1) * 50.0);
  c += (snow - 0.45) * (0.07 + 0.3 * band) * k;
  return mix(c, c * vec3(1.05, 0.98, 1.06) + 0.025, k);
}
`

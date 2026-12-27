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
uniform float uSince;    // seconds since what's happening in the shot started, and until it's over
uniform float uLeft;
uniform vec2 uShot;      // the same for the shot itself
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
  if (uV[V_FOCUS] > 0.01 && uTrans == 0) {
    float soft = uV[V_FOCUS] * max(1.0 - smoothstep(0.0, 0.24, uShot.x), 0.5 * (1.0 - smoothstep(0.0, 0.07, uShot.y)));
    if (soft > 0.01) {
      vec3 s = vec3(0.0);
      float turn = hash(gl_FragCoord.xy) * 6.2832;
      vec2 reach = vec2(uOut.y / uOut.x, 1.0) * 0.035 * soft;
      for (int i = 0; i < 20; i++) {
        float a = float(i) * 2.3998 + turn;
        s += layerA(q + vec2(cos(a), sin(a)) * sqrt((float(i) + 0.5) / 20.0) * reach, 1.0 + uZoom, uRgb);
      }
      return s / 20.0;
    }
  }
  vec3 c = composite(q);
  if (uV[V_VHS] > 0.01 && uTrans == 0) {
    // Tape keeps brightness sharp and lets colour smear to the right.
    vec3 bleed = (layerA(q - vec2(0.006, 0.0), 1.0 + uZoom, 0.0) + layerA(q - vec2(0.012, 0.0), 1.0 + uZoom, 0.0)) * 0.5;
    c = mix(c, vec3(luma(c)) + (bleed - vec3(luma(bleed))) * 1.25, uV[V_VHS]);
  }
  return c;
}

// ——— Behind the person ———

vec3 behindPerson(vec3 c, vec2 q, float person) {
  if (uV[V_SPOTLIGHT] > 0.01) {
    vec2 d = (q - vec2(0.5, 0.55)) * vec2(uOut.x / uOut.y, 0.75);
    float lit = uHasMatte ? person : smoothstep(0.55, 0.15, length(d));
    c *= mix(1.0, 0.16 + 0.84 * lit, uV[V_SPOTLIGHT]);
  }
  if (uV[V_ISOLATE] > 0.01 && uHasMatte) c = mix(c, vec3(luma(c)) * 0.85, uV[V_ISOLATE]);
  return c;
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

vec3 inTheAir(vec3 c, vec2 p, vec2 q) {
  if (uV[V_SMOKE] > 0.01) c = mix(c, vec3(0.62, 0.64, 0.68), smoke(p) * uV[V_SMOKE] * 0.75);
  if (uV[V_FLARE] > 0.01) c = screen(c, flare(q) * uV[V_FLARE]);
  if (uV[V_RAIN] > 0.01) c = screen(c * (1.0 - 0.18 * uV[V_RAIN]), vec3(0.75, 0.82, 0.95) * rain(p) * uV[V_RAIN]);
  if (uV[V_EMBERS] > 0.01) c = screen(c, embers(p) * uV[V_EMBERS]);
  if (uV[V_LIGHTNING] > 0.01) c = screen(c, lightning(p) * uV[V_LIGHTNING]);
  return c;
}

// ——— Whole screen ———

// ——— Out of the light, out of the dark ———

// How bright it gets around q: highlights swell as the light takes over.
float swell(vec2 q, float reach) {
  vec2 r = vec2(uOut.y / uOut.x, 1.0) * reach;
  float l = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.7854;
    l = max(l, luma(dressed(q + vec2(cos(a), sin(a)) * r)));
  }
  return l;
}

vec3 exposed(vec3 c, vec2 q) {
  if (uTrans != 0) return c;
  float flood = uV[V_FLOODLIGHT] * pow(1.0 - smoothstep(0.0, 0.42, uShot.x), 1.5);
  if (flood > 0.01) {
    float l = max(luma(c), swell(q, 0.012 * flood));
    c = screen(c, vec3(1.0, 0.99, 0.94) * flood * smoothstep(0.12, 0.62, l));
  }
  float dark = uV[V_BLACKOUT] * (1.0 - smoothstep(0.08, 0.4, uShot.x));
  if (dark > 0.01) {
    float l = max(luma(c), 0.85 * swell(q, 0.008 * dark));
    float lit = smoothstep(0.42, 0.72, l);
    c = mix(c, max(c, vec3(l)) * lit, dark);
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

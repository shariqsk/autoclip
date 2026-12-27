// The whole look of an AutoClip edit is one fragment shader: framing (smart crop, blurred fill or black
// bars), transitions between two shots, beat punches and shakes, chromatic aberration, glow, light
// leaks, motion blur, color grade, the effects in fx/catalog.ts, grain, vignette, letterbox, and the
// caption layer on top. The newer transitions and the effects have files of their own.

import { TRANSITIONS_GLSL } from './shader-transitions'
import { PERSON_GLSL } from './shader-person'
import { VFX_BODY, vfxHead } from './shader-vfx'

export const VERTEX = /* glsl */ `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`

/**
 * The edit shader. Most frames are one shot with no effects on it, so there's a version without any of
 * the code for effects and transitions, and the `full` one for the frames that need it.
 */
export const fragment = (full: boolean) => /* glsl */ `#version 300 es
precision highp float;
out vec4 outColor;

uniform vec2 uOut;
uniform sampler2D uA;
uniform sampler2D uB;
uniform sampler2D uCaption;
uniform sampler2D uPrev;  // the last frame drawn, for motion blur
uniform sampler2D uMatte; // where the people are in shot A (see person-mask.ts)
uniform sampler2D uHalo;  // the matte blurred: a little, and a lot
uniform vec4 uRegion;     // the part of shot A those cover: x, y, width, height
uniform float uPresence;  // 0–1: how sure it is that someone's there
uniform float uScale;     // how big they are: shoulders to hips, in frame heights
uniform sampler2D uObjectsBack;  // things flying behind the people, and in front (see objects-pass.ts)
uniform sampler2D uObjectsFront;
uniform bool uHasObjects;
uniform sampler2D uBehind; // text that goes behind the people
uniform bool uHasMatte;
uniform bool uHasBehind;
uniform vec2 uSizeA;
uniform vec2 uSizeB;
uniform vec2 uFocusA;
uniform vec2 uFocusB;
uniform float uZoomA;
uniform float uZoomB;
uniform bool uHasA;
uniform bool uHasB;
uniform bool uHasCaption;
${full ? 'uniform int uTrans;' : 'const int uTrans = 0;'}      // see shader-transitions.ts
uniform float uProg;
uniform vec2 uShake;
uniform float uRot;
uniform float uZoom;
uniform float uFlash;
uniform float uRgb;
uniform float uMonoMix;
uniform float uDim;
uniform int uFit;        // 0 fill (smart crop), 1 blurred background, 2 black bars, 3 on a page
const int FIT_PAGE = 3;
const vec3 PAGE = vec3(0.99);
uniform float uTime;
// Grade
uniform float uContrast;
uniform float uSaturation;
uniform vec3 uLift;
uniform vec3 uShadowTint;
uniform vec3 uHighlightTint;
uniform bool uMono;
uniform float uGrain;
uniform float uVignette;
uniform float uLetterbox;
uniform float uGlow;
uniform float uLeaks;
uniform float uLeakBurst;
uniform float uTrail;
uniform float uEcho;

const float PI = 3.14159265;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
${vfxHead(full)}

// Where output point p (0–1, y up) lands in a source of the given size, framed to cover the output,
// centered on the action and kept inside the frame.
vec2 coverUV(vec2 p, vec2 size, vec2 focus, float zoom) {
  float outAspect = uOut.x / uOut.y;
  float srcAspect = size.x / size.y;
  vec2 vis = srcAspect > outAspect ? vec2(outAspect / srcAspect, 1.0) : vec2(1.0, srcAspect / outAspect);
  vis /= zoom;
  vec2 f = vec2(focus.x, 1.0 - focus.y);
  vec2 c = clamp(f, vis * 0.5, 1.0 - vis * 0.5);
  return c + (p - 0.5) * vis;
}

// Fit the whole source inside the output; returns uv and whether p is inside the picture.
vec2 containUV(vec2 p, vec2 size, float zoom, out bool inside) {
  float outAspect = uOut.x / uOut.y;
  float srcAspect = size.x / size.y;
  // Keep in step with fittedBox in framing.ts.
  vec2 room = uFit == FIT_PAGE ? (outAspect > 1.0 ? vec2(0.7, 0.84) : vec2(0.9, 0.62)) : vec2(1.0);
  float high = min(room.y, room.x * outAspect / srcAspect);
  vec2 box = vec2(high * srcAspect / outAspect, high) * zoom;
  vec2 uv = (p - 0.5) / box + 0.5;
  inside = all(greaterThanEqual(uv, vec2(0.0))) && all(lessThanEqual(uv, vec2(1.0)));
  return uv;
}

vec3 tapBlur(sampler2D tex, vec2 uv, float r) {
  vec3 s = vec3(0.0);
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 2.3998;
    float d = sqrt(float(i) + 0.5) / sqrt(12.0);
    s += texture(tex, clamp(uv + vec2(cos(a), sin(a)) * d * r, 0.0, 1.0)).rgb;
  }
  return s / 12.0;
}

vec3 sampleLayer(sampler2D tex, vec2 p, vec2 size, vec2 focus, float zoom) {
  if (uFit != 0) {
    bool inside;
    vec2 uv = containUV(p, size, zoom, inside);
    if (inside) return texture(tex, uv).rgb;
    if (uFit == 2) return vec3(0.0);
    if (uFit == FIT_PAGE) return PAGE;
    vec2 bg = coverUV(p, size, vec2(0.5), 1.15);
    return tapBlur(tex, bg, 0.06) * 0.55;
  }
  vec2 uv = coverUV(p, size, focus, zoom);
  return texture(tex, clamp(uv, 0.0, 1.0)).rgb;
}

vec3 sampleRgb(sampler2D tex, vec2 p, vec2 size, vec2 focus, float zoom, float amount) {
  if (amount < 0.002) return sampleLayer(tex, p, size, focus, zoom);
  vec2 dir = (p - 0.5) * amount * 0.035 + vec2(amount * 0.006, 0.0);
  return vec3(
    sampleLayer(tex, p + dir, size, focus, zoom).r,
    sampleLayer(tex, p, size, focus, zoom).g,
    sampleLayer(tex, p - dir, size, focus, zoom).b
  );
}

vec3 layerA(vec2 p, float zoom, float rgb) {
  if (!uHasA) return vec3(0.0);
  return sampleRgb(uA, p, uSizeA, uFocusA, uZoomA * zoom, rgb);
}
vec3 layerB(vec2 p, float zoom, float rgb) {
  if (!uHasB) return layerA(p, zoom, rgb);
  return sampleRgb(uB, p, uSizeB, uFocusB, uZoomB * zoom, rgb);
}

float easeInOut(float t) { return t < 0.5 ? 4.0 * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 3.0) / 2.0; }

vec2 rotateAround(vec2 p, float a) {
  float aspect = uOut.x / uOut.y;
  vec2 d = p - 0.5;
  d.x *= aspect;
  d = mat2(cos(a), -sin(a), sin(a), cos(a)) * d;
  d.x /= aspect;
  return d + 0.5;
}

// A panel of a different shape from the frame shows a crop of the shot, not a squashed copy.
vec2 panelCrop(vec2 size) {
  float pa = size.x / max(size.y, 1e-4);
  return vec2(min(1.0, pa), min(1.0, 1.0 / pa));
}

// Where output point p falls in the matte, read through the same framing as the picture. False outside it.
bool intoMatte(vec2 p, out vec2 at) {
  float zoom = uZoomA * (1.0 + uZoom);
  vec2 uv;
  if (uFit != 0) {
    bool inside;
    uv = containUV(p, uSizeA, zoom, inside);
    if (!inside) return false;
  } else {
    uv = coverUV(p, uSizeA, uFocusA, zoom);
  }
  at = clamp((uv - uRegion.xy) / uRegion.zw, 0.0, 1.0);
  return true;
}

// How much of output point p is a person in shot A.
float matteAt(vec2 p) {
  vec2 at;
  return intoMatte(p, at) ? texture(uMatte, at).r : 0.0;
}

// The matte around p, blurred a little and a lot.
vec2 haloAt(vec2 p) {
  vec2 at;
  return intoMatte(p, at) ? texture(uHalo, at).rg : vec2(0.0);
}

${TRANSITIONS_GLSL}
vec3 composite(vec2 p) {
  float z = 1.0 + uZoom;
  if (uTrans == 0 || !uHasB) return layerA(p, z, uRgb);
  float t = clamp(uProg, 0.0, 1.0);
  if (uTrans == T_FADE) return mix(layerA(p, z, uRgb), layerB(p, z, uRgb), smoothstep(0.0, 1.0, t));
  if (uTrans == T_FLASH || uTrans == T_DIP) {
    vec3 c = t < 0.5 ? layerA(p, z, uRgb) : layerB(p, z, uRgb);
    float w = pow(1.0 - abs(t - 0.5) * 2.0, 1.6);
    return mix(c, uTrans == T_FLASH ? vec3(1.0) : vec3(0.0), w);
  }
  if (uTrans == T_PANELS) {
    // Picture in picture: the next shot opens in a panel over this one, a second panel joins it,
    // then the first grows to fill the frame.
    vec3 c = layerA(p, z, uRgb) * 0.8;
    float grow = easeInOut(clamp((t - 0.72) / 0.28, 0.0, 1.0));
    float in1 = easeInOut(clamp(t / 0.22, 0.0, 1.0));
    vec2 size1 = mix(vec2(0.0), vec2(0.62, 0.5), in1);
    vec2 lo1 = mix(vec2(0.08, 0.36) + (vec2(0.62, 0.5) - size1) * 0.5, vec2(0.0), grow);
    vec2 hi1 = mix(lo1 + size1, vec2(1.0), grow);
    float in2 = easeInOut(clamp((t - 0.3) / 0.22, 0.0, 1.0)) * (1.0 - grow);
    vec2 size2 = vec2(0.46, 0.34) * in2;
    vec2 lo2 = vec2(0.47, 0.12) + (vec2(0.46, 0.34) - size2) * 0.5;
    vec2 hi2 = lo2 + size2;
    if (in2 > 0.0 && all(greaterThanEqual(p, lo2)) && all(lessThanEqual(p, hi2))) {
      vec2 q = (p - lo2) / max(size2, vec2(1e-4));
      c = layerB(0.5 + (q - 0.5) * panelCrop(size2) / 1.5, z, uRgb);
    }
    if (in1 > 0.0 && all(greaterThanEqual(p, lo1)) && all(lessThanEqual(p, hi1))) {
      vec2 q = (p - lo1) / max(hi1 - lo1, vec2(1e-4));
      c = layerB(0.5 + (q - 0.5) * panelCrop(hi1 - lo1), z, uRgb);
    }
    return c;
  }
  return modernTransition(uTrans, p, z, t);
}

// Bloom: the bright parts of the picture bleed a soft glow into their surroundings.
vec3 glow(vec2 p) {
  if (!uHasA || uGlow < 0.01) return vec3(0.0);
  float z = uZoomA * (1.0 + uZoom);
  vec3 s = vec3(0.0);
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 2.3998;
    float d = 0.006 + 0.03 * sqrt(float(i) / 12.0);
    vec3 x = sampleLayer(uA, p + vec2(cos(a), sin(a)) * d, uSizeA, uFocusA, z);
    s += max(x - 0.55, 0.0);
  }
  return s / 12.0 * 2.2;
}

// Light leaks: warm and cool washes drifting in from the edges, a few soft bokeh orbs, and a band of
// light that sweeps across on each new shot.
vec3 leaks(vec2 p, float t) {
  float aspect = uOut.x / uOut.y;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    // Each wash hugs the edge of the frame and drifts along it.
    float a = t * (0.13 + 0.04 * fi) + fi * 2.1;
    vec2 c = vec2(0.5 + 0.62 * cos(a), 0.5 + 0.62 * sin(a * 1.3));
    vec2 d = p - c;
    d.x *= aspect;
    float r = 0.32 + 0.1 * sin(t * 0.3 + fi);
    vec3 col = i == 0 ? vec3(1.0, 0.45, 0.15) : i == 1 ? vec3(1.0, 0.22, 0.45) : vec3(0.15, 0.6, 1.0);
    acc += col * exp(-dot(d, d) / (r * r)) * 0.5;
  }
  for (int i = 0; i < 7; i++) {
    float fi = float(i);
    vec2 c = vec2(fract(0.17 + fi * 0.37 + t * 0.012 * (1.0 + fi * 0.3)), fract(0.61 + fi * 0.23 + sin(t * 0.2 + fi) * 0.04));
    vec2 d = p - c;
    d.x *= aspect;
    float rad = 0.025 + 0.035 * hash(vec2(fi, 3.1));
    float dist = length(d);
    float orb = smoothstep(rad, rad * 0.8, dist) * (0.55 + 0.45 * smoothstep(rad * 0.3, rad * 0.95, dist));
    acc += vec3(1.0, 0.9, 0.85) * orb * 0.22;
  }
  float x = p.x + (p.y - 0.5) * 0.35;
  float band = exp(-pow((x - (1.4 - 1.9 * (1.0 - uLeakBurst))) / 0.28, 2.0)) * uLeakBurst;
  acc += vec3(1.0, 0.55, 0.25) * band * 1.4;
  return acc;
}

vec3 grade(vec3 c) {
  c = c + uLift * (1.0 - c);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  if (uMono) c = vec3(l);
  c = mix(vec3(l), c, uSaturation);
  c = (c - 0.5) * uContrast + 0.5;
  float lum = clamp(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
  c += uShadowTint * (1.0 - lum) * (1.0 - lum) + uHighlightTint * lum * lum;
  return clamp(c, 0.0, 1.0);
}

// Per-shot black and white, with a little extra contrast so it reads as a choice, not a fault.
vec3 drain(vec3 c, float amount) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return mix(c, vec3(clamp((l - 0.5) * 1.15 + 0.5, 0.0, 1.0)), clamp(amount, 0.0, 1.0));
}

// Another point of the picture, coloured like the rest of it.
vec3 dressed(vec2 p) { return drain(grade(layerA(p, 1.0 + uZoom, 0.0)), uMonoMix); }

${VFX_BODY}
${PERSON_GLSL}
void main() {
  vec2 p = gl_FragCoord.xy / uOut;
  vec2 q = warp(rotateAround(p, uRot) + uShake);
  float person = uHasMatte && uTrans == T_CUT ? matteAt(q) : 0.0;
  vec3 c = picture(q);
  c += glow(q) * uGlow * vec3(1.0, 0.92, 0.85);
  c = grade(c);
  if (uLeaks > 0.01) c = 1.0 - (1.0 - c) * (1.0 - clamp(leaks(p, uTime) * uLeaks, 0.0, 1.0));
  // With colour pop on, the person keeps theirs.
  c = drain(c, uMonoMix * (1.0 - person * uV[V_ISOLATE]));
  c = staged(c, p, q, person);
  c = exposed(c, q);
  c = inTheAir(c, p, q);
  c *= 1.0 - clamp(uDim, 0.0, 1.0);
  c = mix(c, vec3(1.0), clamp(uFlash, 0.0, 1.0) * 0.85);

  vec2 d = p - 0.5;
  d.x *= uOut.x / uOut.y;
  float v = smoothstep(0.85, 0.2, length(d) * (uOut.x > uOut.y ? 0.9 : 1.15));
  c *= mix(1.0, v, uVignette);

  float g = hash(gl_FragCoord.xy + fract(uTime * 7.13) * 100.0) - 0.5;
  c += g * uGrain * 0.22;

  c = tape(c, p);

  // Motion blur: fast movement smears into the last frame.
  if (uTrail > 0.0) c = mix(c, texture(uPrev, p).rgb, uTrail);
  // Ghost trails: what was bright a moment ago lingers over what's here now.
  if (uEcho > 0.0) c = mix(c, max(c, texture(uPrev, 0.5 + (p - 0.5) * 0.985).rgb), uEcho);

  // The page is paper: colour, grain and light belong to the pictures on it.
  if (uFit == FIT_PAGE && uTrans == 0 && uHasA) {
    bool inside;
    containUV(q, uSizeA, uZoomA * (1.0 + uZoom), inside);
    if (!inside) c = PAGE * (1.0 - clamp(uDim, 0.0, 1.0));
  }

  if (p.y < uLetterbox || p.y > 1.0 - uLetterbox) c = vec3(0.0);

  if (uHasCaption) {
    vec4 cap = texture(uCaption, vec2(p.x, 1.0 - p.y));
    c = c * (1.0 - cap.a) + cap.rgb;
  }
  outColor = vec4(c, 1.0);
}
`

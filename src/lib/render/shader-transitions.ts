// The GLSL for the transitions between two shots. Each case takes the outgoing picture (layerA) to the
// incoming one (layerB) as `t` runs from 0 to 1. `TRANSITIONS` gives each its number in the shader.

import type { TransitionType } from '../types'

const ORDER: TransitionType[] = [
  'cut',
  'fade',
  'flash',
  'zoom',
  'whip',
  'glitch',
  'dip',
  'spin',
  'panels',
  'push',
  'burn',
  'luma',
  'stepout',
  'butterflies',
  'crows',
]

export const TRANSITION_CODE = Object.fromEntries(ORDER.map((t, i) => [t, i])) as Record<TransitionType, number>

const names = ORDER.map((t, i) => `const int T_${t.toUpperCase()} = ${i};`).join('\n')

export const TRANSITIONS_GLSL = /* glsl */ `
${names}

// Beyond the edge of a shot there's a reflection of it, not a smear of its last column.
vec2 mirrored(vec2 p) { return 1.0 - abs(1.0 - mod(p, 2.0)); }
vec3 fromA(vec2 p, float z) { return layerA(mirrored(p), z, uRgb); }
vec3 fromB(vec2 p, float z) { return layerB(mirrored(p), z, uRgb); }

const int SMEAR = 18;

// Both shots on one long strip that slides past: this one at 0, the next at 1 along 'way'.
vec3 slide(vec2 p, vec2 way, float z, float t) {
  // Slow away, fast through the middle, and it lands with a little weight.
  float at = t < 0.5 ? 16.0 * pow(t, 5.0) : 1.0 - pow(1.0 - t, 3.2) * 4.594793;
  float speed = pow(sin(PI * clamp(t * 1.04, 0.0, 1.0)), 2.0);
  float jitter = hash(gl_FragCoord.xy) - 0.5;
  vec3 s = vec3(0.0);
  for (int i = 0; i < SMEAR; i++) {
    float o = at + ((float(i) + jitter) / float(SMEAR) - 0.5) * 0.42 * speed;
    vec2 q = p + way * o;
    bool next = dot(q, way) > max(0.0, way.x + way.y);
    s += next ? fromB(q - way, z) : fromA(q, z);
  }
  return s / float(SMEAR);
}

// Fly into this shot and out the other side into the next, without a seam.
vec3 rush(vec2 p, float z, float t) {
  float jitter = hash(gl_FragCoord.xy);
  bool next = t >= 0.5;
  float k = next ? 1.0 - (t - 0.5) * 2.0 : t * 2.0;
  float near = pow(k, 2.6);
  float size = next ? 1.0 - 0.55 * near : 1.0 + 2.4 * near;
  vec2 d = p - 0.5;
  vec3 s = vec3(0.0);
  for (int i = 0; i < SMEAR; i++) {
    float o = 1.0 + ((float(i) + jitter) / float(SMEAR) - 0.5) * 0.5 * near;
    vec2 q = 0.5 + d / (size * o);
    s += next ? fromB(q, z) : fromA(q, z);
  }
  return s / float(SMEAR) + vec3(1.0) * 0.16 * pow(k, 8.0);
}

// The camera whirls round, and stops on the next shot.
vec3 whirl(vec2 p, float z, float t) {
  float jitter = hash(gl_FragCoord.xy);
  bool next = t >= 0.5;
  float k = next ? 1.0 - (t - 0.5) * 2.0 : t * 2.0;
  float near = pow(k, 2.4);
  float turn = (next ? -1.0 : 1.0) * near * 1.9;
  vec3 s = vec3(0.0);
  for (int i = 0; i < SMEAR; i++) {
    float o = ((float(i) + jitter) / float(SMEAR) - 0.5) * 0.55 * near;
    vec2 q = 0.5 + (rotateAround(p, turn + o) - 0.5) / (1.0 + 0.7 * near);
    s += next ? fromB(q, z) : fromA(q, z);
  }
  return s / float(SMEAR);
}

// A video losing its keyframes: the old picture is dragged about by the new one's movement, block by
// block, until the new one breaks through.
vec3 mosh(vec2 p, float z, float t) {
  float tick = floor(t * 7.0) / 7.0;
  vec2 grid = vec2(uOut.x / uOut.y, 1.0) * 26.0;
  vec2 block = (floor(p * grid) + 0.5) / grid;
  vec2 big = (floor(p * grid / 4.0) + 0.5) * 4.0 / grid;
  vec2 e = 1.5 / grid;
  float along = dot(fromB(block + vec2(e.x, 0.0), z) - fromB(block - vec2(e.x, 0.0), z), vec3(0.33));
  float up = dot(fromB(block + vec2(0.0, e.y), z) - fromB(block - vec2(0.0, e.y), z), vec3(0.33));
  vec2 pull = vec2(along, up) * 0.5 + (vec2(fbm(big * 3.0 + 2.0), fbm(big * 3.0 + 31.0)) - 0.47) * 0.5;
  float strength = sin(PI * min(1.0, t * 1.15)) * 0.55;
  vec3 a = vec3(0.0);
  for (int i = 0; i < 5; i++) a += fromA(p - pull * strength * (0.4 + 0.15 * float(i)), z);
  a /= 5.0;
  // The new shot shows first where it's brightest, in clumps.
  vec3 b = fromB(p - pull * strength * 0.35 * (1.0 - t), z);
  float when = 0.2 + 0.42 * hash(big + 3.0) + 0.14 * hash(block + 7.0) + 0.16 * (1.0 - dot(fromB(block, z), vec3(0.33)));
  return mix(a, b, step(when, tick + 0.08));
}

// The world changes behind them while they stay, then they step out past the camera.
vec3 stepOut(vec2 p, float z, float t) {
  float leave = clamp((t - 0.42) / 0.58, 0.0, 1.0);
  float open = easeInOut(clamp(t / 0.5, 0.0, 1.0));
  vec2 d = (p - vec2(0.5, 0.5)) * vec2(uOut.x / uOut.y, 1.0);
  float edge = length(d) + (fbm(d * 5.0 + 3.0) - 0.47) * 0.3 - open * 1.35 + 0.12;
  vec3 a = fromA(0.5 + (p - 0.5) * (1.0 - 0.1 * open), z);
  vec3 b = fromB(0.5 + (p - 0.5) / (1.3 - 0.3 * easeInOut(clamp(t * 1.15, 0.0, 1.0))), z);
  vec3 c = mix(b, a, smoothstep(-0.03, 0.03, edge));
  c += vec3(1.0, 0.95, 0.85) * exp(-abs(edge) * 26.0) * 0.8 * (1.0 - open);
  // Nobody to hold on to: the wipe does the work by itself.
  if (!uHasMatte) return c;
  float grow = 1.0 + 1.5 * leave * leave * leave;
  vec3 them = vec3(0.0);
  float cover = 0.0;
  float jitter = hash(gl_FragCoord.xy);
  for (int i = 0; i < 10; i++) {
    float o = 1.0 + (float(i) + jitter) / 10.0 * 0.28 * leave * leave;
    vec2 q = 0.5 + (p - 0.5) / (grow * o);
    float m = matteAt(q);
    them += layerA(q, z, uRgb) * m;
    cover += m;
  }
  float seen = cover / 10.0 * smoothstep(1.0, 0.55, leave) * uPresence;
  return mix(c, them / max(cover, 0.001), seen);
}

// Hidden behind a swarm crossing the frame (drawn by the objects pass), one shot becomes the next.
vec3 behindSwarm(vec2 p, float z, float t) {
  vec2 d = (p - 0.5) * vec2(uOut.x / uOut.y, 1.0);
  float across = dot(d, normalize(vec2(0.45, 1.0))) + (fbm(p * 5.0) - 0.47) * 0.35;
  return mix(layerB(p, z, uRgb), layerA(p, z, uRgb), smoothstep(-0.03, 0.03, across - mix(-1.35, 1.35, t)));
}

vec3 modernTransition(int kind, vec2 p, float z, float t) {
  if (kind == T_ZOOM) return rush(p, z, t);
  if (kind == T_WHIP) return slide(p, vec2(1.0, 0.0), z, t);
  if (kind == T_PUSH) return slide(p, vec2(0.0, -1.0), z, t);
  if (kind == T_SPIN) return whirl(p, z, t);
  if (kind == T_GLITCH) return mosh(p, z, t);
  if (kind == T_STEPOUT) return stepOut(p, z, t);
  if (kind == T_BUTTERFLIES || kind == T_CROWS) return behindSwarm(p, z, t);
  if (kind == T_BURN) {
    // Film catching fire: a ragged hole opens, charred at the edge and glowing at the rim.
    float n = fbm(p * vec2(uOut.x / uOut.y, 1.0) * 4.0 + 3.0) * 0.75 + 0.25 * length(p - 0.5);
    float hole = t * 1.3 - 0.2 - n;
    vec3 c = hole > 0.0 ? layerB(p, z, uRgb) : layerA(p, z, uRgb) * mix(0.2, 1.0, smoothstep(0.0, 0.14, -hole));
    vec3 fire = vec3(1.0, 0.45, 0.08) * exp(-abs(hole) * 22.0) * 1.6 + vec3(1.0, 0.9, 0.6) * exp(-abs(hole) * 70.0);
    return clamp(c, 0.0, 1.0) + fire * smoothstep(0.0, 0.1, t) * smoothstep(1.0, 0.85, t);
  }
  // Luma: the next shot rises through this one's shadows first, its highlights last.
  vec3 a = layerA(p, z, uRgb);
  float l = dot(a, vec3(0.2126, 0.7152, 0.0722));
  return mix(a, layerB(p, z, uRgb), smoothstep(-0.12, 0.12, t * 1.24 - 0.12 - l));
}
`

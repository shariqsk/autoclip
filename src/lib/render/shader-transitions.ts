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
  'slices',
  'iris',
  'burn',
  'pixels',
  'liquid',
  'shatter',
  'luma',
]

export const TRANSITION_CODE = Object.fromEntries(ORDER.map((t, i) => [t, i])) as Record<TransitionType, number>

const names = ORDER.map((t, i) => `const int T_${t.toUpperCase()} = ${i};`).join('\n')

export const TRANSITIONS_GLSL = /* glsl */ `
${names}

// The nearest and second-nearest of a scatter of points: which shard p is in, and how near its edge.
vec4 shard(vec2 p, float scale) {
  vec2 g = p * vec2(uOut.x / uOut.y, 1.0) * scale;
  vec2 cell = floor(g);
  float d1 = 9.0;
  float d2 = 9.0;
  vec2 id = vec2(0.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 c = cell + vec2(float(x), float(y));
      vec2 at = c + 0.15 + 0.7 * vec2(hash(c + 1.7), hash(c + 8.3));
      float d = distance(g, at);
      if (d < d1) { d2 = d1; d1 = d; id = c; } else if (d < d2) d2 = d;
    }
  }
  return vec4(id, d1, d2 - d1);
}

vec3 modernTransition(int kind, vec2 p, float z, float t) {
  float e = easeInOut(t);
  if (kind == T_PUSH) {
    // The next shot shoves this one up and out, smearing as it goes.
    float blur = sin(PI * t) * 0.1;
    vec3 s = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      float y = p.y - e + (float(i) / 7.0 - 0.5) * blur;
      s += y >= 0.0 ? layerA(vec2(p.x, y), z, uRgb) : layerB(vec2(p.x, y + 1.0), z, uRgb);
    }
    return s / 8.0;
  }
  if (kind == T_SLICES) {
    // Bands of the frame slide off in turns, left and right.
    float band = floor(p.y * 7.0);
    float own = easeInOut(clamp(t * 1.6 - 0.6 * hash(vec2(band, 4.0)), 0.0, 1.0));
    float dir = mod(band, 2.0) < 0.5 ? 1.0 : -1.0;
    float x = p.x + dir * own;
    return x >= 0.0 && x <= 1.0 ? layerA(vec2(x, p.y), z, uRgb) : layerB(vec2(x - dir, p.y), z, uRgb);
  }
  if (kind == T_IRIS) {
    vec2 d = (p - 0.5) * vec2(uOut.x / uOut.y, 1.0);
    float r = e * 1.2 * length(vec2(uOut.x / uOut.y, 1.0)) * 0.5;
    float edge = length(d) - r;
    vec3 c = edge < 0.0 ? layerB(p, z * (1.0 + 0.25 * (1.0 - e)), uRgb) : layerA(p, z * (1.0 + 0.15 * e), uRgb);
    return c + vec3(1.0) * exp(-abs(edge) * 90.0) * sin(PI * t);
  }
  if (kind == T_BURN) {
    // Film catching fire: a ragged hole opens and its rim glows.
    float n = fbm(p * vec2(uOut.x / uOut.y, 1.0) * 4.0 + 3.0) * 0.75 + 0.25 * length(p - 0.5);
    float hole = t * 1.3 - 0.2 - n;
    vec3 c = hole > 0.0 ? layerB(p, z, uRgb) : layerA(p, z, uRgb) * smoothstep(-0.3, -0.05, -abs(hole) - 0.02 + 0.1);
    vec3 fire = vec3(1.0, 0.45, 0.08) * exp(-abs(hole) * 22.0) * 1.6 + vec3(1.0, 0.9, 0.6) * exp(-abs(hole) * 70.0);
    return clamp(c, 0.0, 1.0) + fire * smoothstep(0.0, 0.1, t) * smoothstep(1.0, 0.85, t);
  }
  if (kind == T_PIXELS) {
    float cells = mix(320.0, 14.0, sin(PI * t));
    vec2 grid = vec2(cells * uOut.x / uOut.y, cells);
    vec2 q = (floor(p * grid) + 0.5) / grid;
    return t < 0.5 ? layerA(q, z, uRgb) : layerB(q, z, uRgb);
  }
  if (kind == T_LIQUID) {
    float k = sin(PI * t);
    vec2 bend = vec2(fbm(p * 3.0 + uTime * 0.4), fbm(p * 3.0 + 40.0 - uTime * 0.4)) - 0.47;
    vec2 q = p + bend * k * 0.55;
    return mix(layerA(q, z * (1.0 + 0.2 * k), uRgb), layerB(q, z * (1.0 + 0.2 * k), uRgb), smoothstep(0.35, 0.65, t));
  }
  if (kind == T_SHATTER) {
    // This shot cracks like glass from the middle, and the pieces fall away from the next one.
    vec4 s = shard(p, 7.0);
    vec2 r = vec2(hash(s.xy + 2.0), hash(s.xy + 6.0));
    float own = clamp((t - 0.12 - 0.35 * r.x) / 0.5, 0.0, 1.0);
    vec2 fall = vec2((r.y - 0.5) * 0.35, 0.5 * own) * own;
    vec3 a = layerA(p + fall + (r - 0.5) * 0.035 * smoothstep(0.0, 0.12, t), z, uRgb);
    float crack = smoothstep(0.05, 0.0, s.w) * smoothstep(0.0, 0.1, t);
    a = a * (1.0 - 0.35 * own) + crack * (0.35 + 0.5 * r.y);
    return own > 0.35 + 0.65 * smoothstep(0.0, 0.6, s.w) ? layerB(p, z, uRgb) : a;
  }
  // Luma: the next shot rises through this one's shadows first, its highlights last.
  vec3 a = layerA(p, z, uRgb);
  float l = dot(a, vec3(0.2126, 0.7152, 0.0722));
  return mix(a, layerB(p, z, uRgb), smoothstep(-0.12, 0.12, t * 1.24 - 0.12 - l));
}
`

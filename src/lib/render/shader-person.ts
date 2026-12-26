// The GLSL for effects that change the person or the world around them: light on their outline, copies
// stepping out of them, turning to gold, shadow or dust, and another sky behind. They lean on the matte
// and its two blurs (see person-mask.ts), so nothing here has to search for the outline itself.

export const PERSON_GLSL = /* glsl */ `
// ——— Light on the outline ———

vec3 litEdge(vec3 c, vec3 col, float person, float near, float strength) {
  // The side of them that faces the light catches some of it.
  return screen(c, col * person * pow(1.0 - near, 1.4) * 2.2 * strength);
}

vec3 aura(vec3 c, vec2 q, float person, vec2 halo) {
  float k = uV[V_AURA] * uPresence;
  vec3 col = tinted(vec3(1.0, 0.6, 0.1));
  float aspect = uOut.x / uOut.y;
  vec2 g = vec2(q.x * aspect, q.y);
  // Flames lick upward: look for the person below, along a path bent by rising noise.
  float slow = fbm(vec2(g.x * 6.0, g.y * 3.5 - uTime * 1.5));
  float fast = fbm(vec2(g.x * 13.0 + slow * 2.0, g.y * 6.0 - uTime * 3.6));
  float heat = haloAt(q - vec2((slow - 0.47) * 0.09 / aspect, 0.02 + 0.13 * fast)).g;
  float body = heat * 1.35 - (fast - 0.3) * 0.75;
  float flame = smoothstep(0.02, 0.62, body);
  float core = smoothstep(0.42, 0.95, body);
  float power = k * (0.85 + 0.45 * uBeat);
  float out_ = 1.0 - person;
  vec3 light = (col * flame * 1.25 + mix(col, vec3(1.0, 0.97, 0.85), 0.8) * core) * out_;
  light += mix(col, vec3(1.0), 0.55) * smoothstep(0.1, 0.5, halo.r) * smoothstep(0.95, 0.5, halo.r) * 0.9;
  // Light can't add to a white wall, so the wall takes on the colour too.
  c *= mix(vec3(1.0), col, clamp(flame * out_ * power, 0.0, 0.8));
  return litEdge(screen(c, light * power), col, person, halo.r, power);
}

vec3 outline(vec3 c, vec2 q, float person, vec2 halo) {
  float k = uV[V_OUTLINE] * uPresence;
  vec3 col = tinted(vec3(0.25, 0.65, 1.0));
  float aspect = uOut.x / uOut.y;
  // The current running round the line.
  float run = noise(vec2(q.x * aspect * 5.0 + uTime * 1.3, q.y * 5.0 - uTime * 2.1));
  float power = k * (0.8 + 0.5 * uBeat) * (0.7 + 0.6 * run);
  float tube = smoothstep(0.1, 0.34, halo.r) * smoothstep(0.72, 0.46, halo.r);
  float bloom = pow(clamp(halo.g * 1.25, 0.0, 1.0), 1.6) * (1.0 - person);
  c *= mix(vec3(1.0), vec3(0.35) + 0.4 * col, clamp(bloom * k * 1.4, 0.0, 0.85));
  c = screen(c, col * bloom * 1.1 * power);
  c = screen(c, mix(col, vec3(1.0), 0.72 * smoothstep(0.35, 0.95, tube)) * tube * 1.35 * power);
  return litEdge(c, col, person, halo.r, power * 0.8);
}

// ——— Other bodies ———

// Copies of them step out to both sides and hang back behind.
vec3 clones(vec3 c, vec2 q) {
  float k = uV[V_CLONES] * uPresence;
  float open = 1.0 - exp(-uSince * 3.2);
  float aspect = uOut.x / uOut.y;
  for (int i = 3; i >= 1; i--) {
    float fi = float(i);
    float apart = (0.17 * fi * open + 0.012 * fi * uBeat) / aspect * (0.75 + 0.6 * uScale * 2.0);
    float shrink = 1.0 + 0.07 * fi;
    for (int s = 0; s < 2; s++) {
      vec2 at = vec2((q.x - 0.5) * shrink + 0.5 + (s == 0 ? apart : -apart), (q.y - 0.4) * shrink + 0.4);
      // Past the edge of the picture there's no more of them to copy: fade out before it.
      float them = matteAt(at) * smoothstep(0.0, 0.12, at.x) * smoothstep(1.0, 0.88, at.x) * smoothstep(0.0, 0.03, at.y);
      if (them < 0.01) continue;
      vec3 look = dressed(at);
      vec3 cool = luma(look) * tinted(vec3(0.45, 0.62, 1.0)) * 1.5;
      look = mix(look, cool, 0.25 + 0.2 * fi) * (1.0 - 0.17 * fi);
      c = mix(c, look, them * k * (1.0 - 0.2 * fi) * smoothstep(0.0, 0.15, open));
    }
  }
  return c;
}

// Brightness around a point, without the grain: metal is smooth.
float form(vec2 q, vec2 r) {
  float z = 1.0 + uZoom;
  float s = luma(layerA(q, z, 0.0)) * 2.0;
  for (int i = 0; i < 6; i++) {
    float a = float(i) * 1.0472;
    s += luma(layerA(q + r * vec2(cos(a), sin(a)), z, 0.0));
  }
  return s / 8.0;
}

// Polished metal: the shading of the picture bent into reflections. It sweeps up the body.
vec3 metal(vec3 c, vec2 q) {
  float aspect = uOut.x / uOut.y;
  vec2 e = vec2(0.006 / aspect, 0.006);
  float l = form(q, e);
  float lx = form(q + vec2(e.x, 0.0), e) - form(q - vec2(e.x, 0.0), e);
  float ly = form(q + vec2(0.0, e.y), e) - form(q - vec2(0.0, e.y), e);
  vec2 w = 5.0 * e;
  vec2 limb = vec2(haloAt(q + vec2(w.x, 0.0)).r - haloAt(q - vec2(w.x, 0.0)).r, haloAt(q + vec2(0.0, w.y)).r - haloAt(q - vec2(0.0, w.y)).r);
  vec3 n = normalize(vec3(-lx * 2.6 - limb.x * 1.5, -ly * 2.6 - limb.y * 1.5, 1.0));
  // A studio with a bright strip overhead, a softer one to the side and a dark floor.
  float r = 0.5 + n.y * 0.5 + n.x * 0.2 + (l - 0.4) * 0.85;
  float strip = smoothstep(0.58, 0.8, r) * smoothstep(1.12, 0.86, r) + 0.35 * smoothstep(0.24, 0.38, r) * smoothstep(0.54, 0.4, r);
  vec3 col = tinted(vec3(1.0, 0.7, 0.2));
  vec3 m = mix(col * col * 0.07, col * 0.8, smoothstep(0.12, 0.95, r));
  m += mix(col, vec3(1.0), 0.5) * strip * 0.6;
  m *= 0.8 + 0.4 * luma(c) / max(l, 0.08) * 0.6;
  float glint = pow(clamp(1.0 - abs(fract(uTime * 0.35) * 2.4 - 0.4 - (q.x * aspect + q.y * 0.5)) * 5.0, 0.0, 1.0), 2.0);
  m += vec3(1.0, 0.95, 0.8) * glint * 0.45 * smoothstep(0.3, 0.8, r);
  float reach = uSince * 1.7 + 0.15 * fbm(q * 9.0);
  float turned = smoothstep(q.y - 0.02, q.y + 0.02, reach);
  float seam = exp(-pow((reach - q.y) / 0.02, 2.0));
  return mix(c, m, turned * uV[V_GOLD]) + col * seam * 1.2 * uV[V_GOLD];
}

vec3 shadowed(vec3 c) {
  // Nearly black, with only the brightest edges left to say who it is.
  vec3 dark = vec3(0.012, 0.012, 0.02) + luma(c) * luma(c) * 0.09;
  return mix(c, dark, uV[V_SHADOW]);
}

// Black smoke coming off the shadow, with an edge of cold light.
vec3 shadowSmoke(vec3 c, vec2 q, float person, vec2 halo) {
  float k = uV[V_SHADOW] * uPresence;
  float aspect = uOut.x / uOut.y;
  vec2 g = vec2(q.x * aspect, q.y);
  float n = fbm(g * 7.0 + vec2(0.0, -uTime * 0.9) + fbm(g * 4.0 - uTime * 0.3) * 1.5);
  float wisp = smoothstep(0.12, 0.6, haloAt(q - vec2((n - 0.47) * 0.12 / aspect, 0.09 * n)).g * 1.3 - (n - 0.35) * 0.9);
  c = mix(c, vec3(0.01, 0.01, 0.018), wisp * (1.0 - person) * 0.9 * k);
  vec3 rim = tinted(vec3(0.55, 0.62, 0.85));
  float edge = person * smoothstep(0.95, 0.55, halo.r);
  return screen(c, rim * edge * (0.55 + 0.5 * uBeat) * k);
}

// ——— Dust ———

// 0 whole, 1 gone: they blow away at the end of the shot, and gather out of dust at the start of a long one.
float scattered() {
  float length_ = uSince + uLeft;
  float going = min(1.1, length_ * 0.65);
  float arriving = length_ > 2.6 ? 1.0 - uSince / 0.75 : 0.0;
  return max(max(arriving, 1.0 - uLeft / going), 0.0) * step(0.01, uV[V_DUST]);
}

float holdsUntil(vec2 at) { return 0.12 + 0.62 * at.x + 0.26 * fbm(at * vec2(uOut.x / uOut.y, 1.0) * 9.0); }

// What's behind them, guessed from the picture around.
vec3 plate(vec2 q) {
  vec3 s = vec3(0.0);
  float total = 0.0001;
  for (int i = 0; i < 36; i++) {
    float fi = float(i) + 0.5;
    float a = fi * 2.39996;
    vec2 at = q + vec2(cos(a) * uOut.y / uOut.x, sin(a) * 0.6) * 0.45 * fi / 36.0;
    float w = pow(1.0 - haloAt(at).g, 2.0) * (1.0 - matteAt(at)) + 0.001;
    s += dressed(clamp(at, 0.0, 1.0)) * w;
    total += w;
  }
  return s / total;
}

vec3 dust(vec3 c, vec3 behind, vec2 q, float person) {
  float gone = scattered() * 1.15;
  float whole = smoothstep(gone - 0.03, gone + 0.03, holdsUntil(q));
  vec3 col = tinted(vec3(1.0, 0.62, 0.28));
  vec3 o = mix(behind, c, 1.0 - person * (1.0 - whole));
  // A burning edge where they're coming apart.
  o += col * person * exp(-pow((holdsUntil(q) - gone) / 0.035, 2.0)) * 1.1;
  float aspect = uOut.x / uOut.y;
  for (int i = 1; i <= 14; i++) {
    float age = float(i) / 14.0;
    // Upwind, to where a speck passing here would have come from.
    vec2 from = q - vec2(-0.34 / aspect, 0.2) * age * age - 0.07 * age * (vec2(fbm(q * 7.0 + uTime * 0.6), fbm(q * 7.0 + 30.0)) - 0.47) * 2.0;
    vec2 grid = vec2(aspect, 1.0) * 210.0;
    vec2 cell = floor(from * grid);
    vec2 home = (cell + 0.5) / grid;
    float since = (gone - holdsUntil(home)) * 1.6;
    float h = hash(cell);
    if (since <= 0.0 || abs(since - age) > 0.05 || h < 0.35 || matteAt(home) < 0.5) continue;
    vec2 sit = 0.3 + 0.4 * vec2(hash(cell + 4.0), hash(cell + 6.0));
    float speck = smoothstep(0.55, 0.2, length(fract(from * grid) - sit) / (0.45 + 0.75 * h - 0.6 * age));
    o = mix(o, mix(dressed(home) * 1.2, col, 0.25 + 0.5 * h * age), speck * (1.0 - age * age));
  }
  return o;
}

// ——— Another world behind them ———

vec3 stars(vec2 p, float scale, float drift) {
  vec2 g = p * scale + vec2(uTime * drift, uTime * drift * 0.4);
  vec2 cell = floor(g);
  float h = hash(cell);
  if (h < 0.72) return vec3(0.0);
  vec2 at = 0.2 + 0.6 * vec2(hash(cell + 3.1), hash(cell + 7.7));
  vec2 d = fract(g) - at;
  float size = 0.05 + 0.09 * pow(hash(cell + 1.3), 6.0);
  float twinkle = 0.65 + 0.35 * sin(uTime * (1.5 + 4.0 * h) + h * 60.0);
  float cross_ = max(0.0, 1.0 - abs(d.x * d.y) * 900.0) * smoothstep(0.32, 0.0, length(d)) * step(0.1, size);
  return mix(vec3(0.65, 0.78, 1.0), vec3(1.0, 0.85, 0.7), hash(cell + 9.0)) * (smoothstep(size, 0.0, length(d)) + 0.6 * cross_) * twinkle;
}

vec3 galaxy(vec2 p) {
  vec2 g = vec2((p.x - 0.5) * uOut.x / uOut.y, p.y - 0.55);
  float a = 0.5 + uTime * 0.012;
  vec2 r = mat2(cos(a), -sin(a), sin(a), cos(a)) * g;
  vec2 bend = vec2(fbm(r * 2.2 + uTime * 0.03), fbm(r * 2.2 + 9.0));
  float cloud = fbm(r * 2.6 + bend * 1.8);
  float lanes = fbm(r * 5.5 + bend * 2.6 + 20.0);
  // The band of the galaxy crosses behind the shoulders, brightest in the middle.
  float band = exp(-pow((r.y + (bend.x - 0.47) * 0.35) / 0.24, 2.0));
  vec3 hue = tinted(vec3(0.42, 0.24, 0.95));
  vec3 other = uHasTint ? mix(uTint, vec3(1.0), 0.35) : vec3(1.0, 0.36, 0.62);
  vec3 c = vec3(0.006, 0.006, 0.022) + hue * 0.05;
  c += hue * pow(smoothstep(0.28, 0.9, cloud), 1.4) * (0.22 + 0.95 * band);
  c += other * pow(smoothstep(0.4, 0.95, fbm(r * 3.4 - bend * 2.0 + 5.0)), 1.6) * (0.12 + 0.75 * band);
  c += vec3(1.0, 0.84, 0.72) * pow(band, 3.0) * exp(-dot(r, r) * 7.0) * (0.3 + 0.3 * uBeat);
  c *= 1.0 - 0.8 * smoothstep(0.46, 0.76, lanes) * band;
  return c + stars(g, 13.0, 0.02) * 1.3 + stars(g + 4.0, 30.0, 0.05) * 1.1 + stars(g + 9.0, 62.0, 0.03);
}

vec3 inferno(vec3 c, vec2 p) {
  vec2 g = vec2(p.x * uOut.x / uOut.y, p.y);
  float t = uTime * 1.15;
  vec2 bend = vec2(fbm(g * vec2(3.0, 2.0) + vec2(0.0, -t * 1.1)), fbm(g * vec2(3.0, 2.0) + vec2(5.2, -t * 1.4)));
  float n = fbm(g * vec2(4.2, 1.9) + bend * vec2(1.5, 0.9) + vec2(0.0, -t * 2.1));
  float fine = fbm(g * vec2(11.0, 4.5) + bend * 2.4 + vec2(0.0, -t * 4.2));
  float heat = n * 1.25 + (fine - 0.45) * 0.45 + 0.3 - p.y * (0.62 - 0.2 * uBeat);
  vec3 hot = tinted(vec3(1.0, 0.36, 0.05));
  vec3 fire = hot * hot * smoothstep(0.32, 0.62, heat) * 0.75;
  fire += hot * smoothstep(0.52, 0.86, heat);
  fire += mix(hot, vec3(1.0, 0.93, 0.6), 0.75) * smoothstep(0.86, 1.3, heat);
  // The room goes dark, lit by the fire.
  return screen(c * mix(vec3(0.2), hot * 0.45, 0.5), fire);
}

vec3 world(vec3 c, vec2 p, vec2 q) {
  if (uV[V_GALAXY] > 0.01) c = mix(c, galaxy(p + (q - p) * 0.4) + luma(c) * luma(c) * 0.05, uV[V_GALAXY] * uPresence);
  if (uV[V_INFERNO] > 0.01) c = mix(c, inferno(c, q), uV[V_INFERNO]);
  return c;
}

// The new world's light falls on them too, or they look pasted on.
vec3 lightWrap(vec3 c, float near) {
  float edge = pow(1.0 - near, 1.2) * 1.5;
  if (uV[V_GALAXY] > 0.01) {
    vec3 cool = tinted(vec3(0.5, 0.4, 1.0));
    c = mix(c, c * (0.62 + 0.5 * cool), 0.6 * uV[V_GALAXY]);
    c = screen(c, cool * edge * 0.75 * uV[V_GALAXY]);
  }
  if (uV[V_INFERNO] > 0.01) {
    vec3 hot = tinted(vec3(1.0, 0.42, 0.1));
    c = mix(c, c * (0.6 + 0.6 * hot), 0.65 * uV[V_INFERNO]);
    c = screen(c, hot * edge * (0.95 + 0.4 * uBeat) * uV[V_INFERNO]);
  }
  return c;
}

// The person and everything around them, back to front.
vec3 staged(vec3 c, vec2 p, vec2 q, float person) {
  vec2 halo = uHasMatte ? haloAt(q) : vec2(0.0);
  vec3 you = c;
  vec3 under = behindPerson(world(c, p, q), q, person);
  bool holes = uHasMatte && uV[V_DUST] > 0.01 && scattered() > 0.001;
  if (holes) under = mix(under, behindPerson(world(plate(q), p, q), q, 0.0), person);
  if (uHasMatte) {
    if (uV[V_ISOLATE] > 0.01) you = mix(you, you * 1.06, uV[V_ISOLATE]);
    if (uV[V_GOLD] > 0.01) you = mix(you, metal(you, q), uPresence);
    if (uV[V_SHADOW] > 0.01) you = shadowed(you);
    you = lightWrap(you, halo.r);
  }
  if (uHasBehind) {
    vec4 text = texture(uBehind, vec2(p.x, 1.0 - p.y));
    under = under * (1.0 - text.a) + text.rgb;
  }
  if (uHasObjects) {
    vec4 back = texture(uObjectsBack, q);
    under = under * (1.0 - back.a) + back.rgb;
  }
  if (uV[V_CLONES] > 0.01 && uHasMatte) under = clones(under, q);
  c = holes ? dust(mix(under, you, person), under, q, person) : mix(under, you, person);
  if (uHasMatte) {
    if (uV[V_SHADOW] > 0.01) c = shadowSmoke(c, q, person, halo);
    if (uV[V_AURA] > 0.01) c = aura(c, q, person, halo);
    if (uV[V_OUTLINE] > 0.01) c = outline(c, q, person, halo);
  }
  if (uHasObjects) {
    vec4 front = texture(uObjectsFront, q);
    c = c * (1.0 - front.a) + front.rgb;
  }
  return c;
}
`

// The GLSL for effects that change the person or the world around them: light on their outline, copies
// stepping out of them, and another sky behind. They lean on the matte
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
  float power = 0.7 * k * (0.85 + 0.45 * uBeat);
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
  if (uHasMatte) {
    if (uV[V_ISOLATE] > 0.01) you = mix(you, you * 1.06, uV[V_ISOLATE]);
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
  c = mix(under, you, person);
  if (uHasMatte) {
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

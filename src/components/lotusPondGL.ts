/**
 * Lotus Pond — Real-time WebGL2 3D Engine.
 *
 * Renders the full lotus pond switch scene in linear HDR with ACES filmic tone
 * mapping and sRGB output:
 *   - Sunlit ivory plaster deck with drifting blurred botanical leaf shadows
 *     transitioning through dusty-rose/slate twilight into midnight navy.
 *   - Sculpted porcelain/bronze oval basin with brushed double-gold inner bezel.
 *   - Animated domain-warped emerald-teal water caustics & canopy shadows (day),
 *     deep glossy navy water reflecting a wave-distorted cratered moon (night),
 *     and expanding concentric ripple rings on toggle or click.
 *   - 6 radial-pleated notched green lily pads with contact shadows.
 *   - True 3D 46-petal cupped ribbed lotus flower (plus pitted golden seed pod,
 *     72 3D orange-tipped stamens, and spherical water dewdrops) that physically
 *     glides across the pond and curls tightly upward into a plump translucent
 *     amber-lit glowing lantern bud at night.
 *   - HDR orbiting golden transition spark vortex & soft night bokeh fireflies.
 */

export interface LotusPondGLOptions {
  initialNight: boolean;
  onPhaseChange?: (label: string) => void;
  onAtmosphere?: (nightBlend: number) => void;
}

export interface LotusPondGL {
  setNight(night: boolean, playRipple?: boolean): void;
  snapNight(night: boolean): void;
  replay(night: boolean): void;
  addRipple(normX: number, normY: number): void;
  setPointer(normX: number, normY: number, active: boolean): void;
  setVisible(visible: boolean): void;
  destroy(): void;
}

const TAU = Math.PI * 2;
const TRANSITION_SEC = 2.15;

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smoother = (u: number) => {
  const x = clamp(u);
  return x * x * x * (x * (6 * x - 15) + 10);
};
const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
};

// ---------------------------------------------------------------------------
// Shaders (GLSL 300 es)
// ---------------------------------------------------------------------------

const ACES_GLSL = /* glsl */ `
vec3 aces(vec3 x) {
  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}
vec3 toSrgb(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}
`;

const NOISE_GLSL = /* glsl */ `
float h21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x),
    mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.52;
  mat2 m = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 3; i++) {
    v += a * vnoise(p);
    p = m * p * 2.04 + vec2(1.7, 9.2);
    a *= 0.48;
  }
  return v;
}
// Fast liquid caustic ridge field (smooth organic water filaments, 10x faster than 3x3 Voronoi!)
float causticWave(vec2 p, float t) {
  vec2 uv = p * 2.2;
  float a = sin(uv.x * 1.7 + sin(uv.y * 1.9 + t * 0.55) * 1.25 + t * 0.35);
  float b = sin(uv.y * 2.1 - cos(uv.x * 1.5 - t * 0.48) * 1.15 - t * 0.28);
  float c = sin((uv.x + uv.y) * 1.45 + cos((uv.x - uv.y) * 1.8 + t * 0.42) * 1.2);
  float d = abs(a + b * 0.72) * 0.55 + abs(b - c * 0.68) * 0.45;
  return pow(clamp(1.0 - d, 0.0, 1.0), 2.15);
}
`;

// Fullscreen background: deck + canopy shadows + sculpted basin + animated water + moon + lily pads
const BG_VERT = /* glsl */ `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.99, 1.0);
}
`;

const BG_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform vec2 uRes;
uniform float uTime;
uniform float uNight;
uniform float uRose;
uniform float uMoonAlpha;
uniform float uLanternGlow;
uniform float uBloomOpen;
uniform vec2 uLotusPos; // scene coords (pill height = 2.0)
uniform float uSlideVel; // signed glide speed for bow wake wave during toggle
uniform vec2 uRipples[4]; // xy = scene pos
uniform vec2 uRippleData[4]; // x = age, y = maxAge
uniform float uHalfSpan; // straight half length of pill in scene coords
uniform float uSceneScale; // pixels per scene unit

${NOISE_GLSL}
${ACES_GLSL}

float sdCapsule(vec2 p, float halfSpan, float r) {
  vec2 q = vec2(clamp(p.x, -halfSpan, halfSpan), 0.0);
  return length(p - q) - r;
}

// Soft organic branching leaf canopy shadow
float singleLeaf(vec2 p, vec2 c, vec2 sc, float ang) {
  vec2 d = p - c;
  float ca = cos(ang), sa = sin(ang);
  d = vec2(d.x * ca + d.y * sa, -d.x * sa + d.y * ca) / sc;
  float pinch = 1.0 - 0.35 * clamp(abs(d.x), 0.0, 1.0);
  float r = length(vec2(d.x, d.y / max(0.35, pinch) * 1.65));
  return smoothstep(1.08, 0.32, r);
}

float leafSpray(vec2 p, vec2 origin, float baseAng, float scale) {
  float s = 0.0;
  float ca = cos(baseAng), sa = sin(baseAng);
  vec2 lp = vec2((p.x - origin.x) * ca + (p.y - origin.y) * sa,
                 -(p.x - origin.x) * sa + (p.y - origin.y) * ca) / scale;
  float twig = smoothstep(0.08, 0.015, abs(lp.y - sin(lp.x * 1.6) * 0.14))
             * smoothstep(-0.1, 0.25, lp.x) * smoothstep(2.6, 1.9, lp.x);
  s += twig * 0.42;
  s += 0.65 * singleLeaf(lp, vec2(0.45, 0.32), vec2(0.42, 0.34), 0.55);
  s += 0.62 * singleLeaf(lp, vec2(0.55, -0.32), vec2(0.38, 0.32), -0.62);
  s += 0.70 * singleLeaf(lp, vec2(1.08, 0.38), vec2(0.48, 0.36), 0.42);
  s += 0.68 * singleLeaf(lp, vec2(1.18, -0.28), vec2(0.44, 0.34), -0.48);
  s += 0.64 * singleLeaf(lp, vec2(1.68, 0.28), vec2(0.40, 0.32), 0.35);
  s += 0.60 * singleLeaf(lp, vec2(1.78, -0.24), vec2(0.36, 0.30), -0.38);
  s += 0.58 * singleLeaf(lp, vec2(2.22, 0.08), vec2(0.42, 0.30), 0.08);
  return clamp(s, 0.0, 1.0);
}

float canopyShadow(vec2 p, float t) {
  vec2 drift = vec2(sin(t * 0.32) * 0.085, cos(t * 0.24) * 0.05);
  vec2 q = p - drift;
  float warp = (fbm(q * 2.1 + vec2(1.2, 4.7)) - 0.5) * 0.34;
  vec2 wq = q + vec2(warp, warp * 0.7);
  float s = 0.0;
  s += leafSpray(wq, vec2(-4.4, 2.3), -0.58, 1.15) * 0.72;
  s += leafSpray(wq, vec2(-3.8, 0.8), -0.22, 0.92) * 0.55;
  s += leafSpray(wq, vec2(-4.3, -2.1), 0.46, 1.05) * 0.68;
  s += leafSpray(wq, vec2(4.4, 2.2), -2.52, 1.25) * 0.86;
  s += leafSpray(wq, vec2(4.2, 0.6), -2.92, 1.08) * 0.70;
  s += leafSpray(wq, vec2(4.3, -2.0), 2.52, 1.12) * 0.74;
  s += 0.38 * fbm(q * 1.9 + vec2(7.1, 3.2)) * smoothstep(2.8, 0.4, length(q - vec2(3.3, 1.1)));
  s += 0.30 * fbm(q * 2.2 + vec2(2.4, 5.1)) * smoothstep(2.5, 0.4, length(q - vec2(-3.1, 1.5)));
  return clamp(smoothstep(0.08, 0.78, s), 0.0, 1.0);
}

// Staggered Kyoto travertine flagstone layout with soft mossy grout
void evalFlagstones(vec2 p, out float grout, out float tileId, out float edgeBevel) {
  vec2 sc = vec2(1.18, 0.92);
  float row = floor(p.y / sc.y);
  float xOff = mod(abs(row), 2.0) * 0.52 + h21(vec2(row, 11.3)) * 0.24;
  vec2 sp = vec2(p.x + xOff, p.y) / sc;
  vec2 cell = floor(sp);
  vec2 f = fract(sp);
  // Subtle hand-hewn organic wobble along stone seams
  float wob = (vnoise(p * 7.2) - 0.5) * 0.042;
  float dx = min(f.x, 1.0 - f.x) * sc.x + wob;
  float dy = min(f.y, 1.0 - f.y) * sc.y + wob;
  float dEdge = min(dx, dy);
  grout = smoothstep(0.032, 0.008, dEdge);
  edgeBevel = smoothstep(0.012, 0.085, dEdge);
  tileId = h21(cell + vec2(3.7, 9.1));
}

// Multi-octave directional capillary wave height field + gliding lotus bow wake + ripples
float waterHeight(vec2 p, float t) {
  float h = 0.0;
  // 6 non-harmonic rotated wave trains for natural living pond surface
  vec2 d1 = vec2(0.86, 0.51);
  vec2 d2 = vec2(-0.62, 0.78);
  vec2 d3 = vec2(0.28, -0.96);
  vec2 d4 = vec2(-0.92, -0.39);
  vec2 d5 = vec2(0.71, -0.70);
  vec2 d6 = vec2(-0.18, 0.98);
  h += sin(dot(p, d1) * 5.2 + t * 0.95) * 0.011;
  h += sin(dot(p, d2) * 7.8 - t * 0.82 + 1.4) * 0.0085;
  h += sin(dot(p, d3) * 11.4 + t * 1.18 + 2.7) * 0.0052;
  h += sin(dot(p, d4) * 15.8 - t * 1.45 + 0.6) * 0.0034;
  h += sin(dot(p, d5) * 21.5 + t * 1.85 + 3.9) * 0.0020;
  h += sin(dot(p, d6) * 29.0 - t * 2.15 + 5.1) * 0.0012;

  // Dynamic sweeping bow wave & trailing slosh wake as lotus glides between Day & Night!
  float absVel = abs(uSlideVel);
  if (absVel > 0.01) {
    vec2 rel = p - uLotusPos;
    float dL = length(rel);
    float bowWave = sin(dL * 20.0 - t * 8.5) * exp(-dL * 1.45) * absVel * 0.036;
    float dirSgn = sign(uSlideVel);
    float trail = exp(-pow(rel.x * dirSgn + 0.65, 2.0) * 1.2) * exp(-abs(rel.y) * 2.1);
    float wakeRib = sin((rel.x * dirSgn * 10.0) + abs(rel.y) * 14.0 + t * 6.5) * trail * absVel * 0.028;
    h += bowWave + wakeRib;
  }

  for (int i = 0; i < 4; i++) {
    float age = uRippleData[i].x;
    float maxAge = uRippleData[i].y;
    if (maxAge > 0.01 && age < maxAge) {
      float u = age / maxAge;
      float d = length(p - uRipples[i]);
      float front = u * 2.85;
      float env = exp(-abs(d - front) * 7.8) * (1.0 - u) * smoothstep(0.0, 0.06, u);
      h += sin((d - front) * 42.0) * env * 0.068;
      // Secondary slower trailing ring for realistic water dispersion
      float front2 = u * 2.05;
      float env2 = exp(-abs(d - front2) * 9.5) * (1.0 - u) * smoothstep(0.08, 0.22, u);
      h += sin((d - front2) * 32.0) * env2 * 0.028;
    }
  }
  return h;
}

// Organic domain-warped sunlit caustic filament layer
float causticLayer(vec2 p, float t) {
  float n = fbm(p * 1.8 + vec2(t * 0.11, -t * 0.08));
  float n2 = fbm(p * 3.1 - vec2(t * 0.07, t * 0.09));
  vec2 q = p + vec2(n - 0.5, n2 - 0.5) * 0.42;
  float cA = causticWave(q * 1.15, t);
  float cB = causticWave(q * 1.68 + vec2(2.3, -1.7), -t * 0.92);
  // Natural bright crisp thin optical web filaments instead of blobby glow
  float web = pow(clamp(cA * 0.62 + cB * 0.56, 0.0, 1.25), 2.35);
  return web * 1.45;
}

// Procedural smooth submerged river pebble bed refracted through live water normals
vec3 evalRiverbed(vec2 p, float depth, float night) {
  // Subtle organic domain warp breaks up cellular Voronoi regularity into natural tumbled river stones
  vec2 w = vec2(fbm(p * 3.1 + vec2(1.4, 2.7)) - 0.5, fbm(p * 3.1 + vec2(6.3, 1.9)) - 0.5) * 0.28;
  vec2 gp = (p + w) * 4.8;
  vec2 cell = floor(gp);
  vec2 f = fract(gp);

  float minDist = 8.0;
  float min2 = 8.0;
  vec2 bestId = vec2(0.0);
  vec2 bestVec = vec2(0.0);

  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 nb = vec2(float(x), float(y));
      vec2 id = cell + nb;
      vec2 rnd = vec2(h21(id + vec2(1.3, 5.7)), h21(id + vec2(9.1, 2.4)));
      vec2 pt = nb + 0.14 + rnd * 0.72;
      vec2 diff = pt - f;
      float stretch = 0.78 + rnd.x * 0.48;
      float ang = rnd.y * 6.28318;
      float ca = cos(ang), sa = sin(ang);
      vec2 rd = vec2(diff.x * ca - diff.y * sa, (diff.x * sa + diff.y * ca) * stretch);
      float d = length(rd) * mix(0.86, 1.24, rnd.x);
      if (d < minDist) {
        min2 = minDist;
        minDist = d;
        bestId = id;
        bestVec = rd;
      } else if (d < min2) {
        min2 = d;
      }
    }
  }

  float pEdge = clamp((min2 - minDist) * 1.65, 0.0, 1.0);
  float dome = sqrt(max(0.0, 1.0 - clamp(minDist * 1.5, 0.0, 1.0) * clamp(minDist * 1.5, 0.0, 1.0)));
  vec3 pN = normalize(vec3(-bestVec * 1.55, dome + 0.35));
  float lit = 0.46 + 0.56 * max(0.0, dot(pN, normalize(vec3(-0.45, 0.55, 0.72))));

  float hTone = h21(bestId + vec2(4.2, 8.9));
  vec3 pJade = vec3(0.065, 0.19, 0.175);
  vec3 pSlate = vec3(0.095, 0.145, 0.15);
  vec3 pOchre = vec3(0.20, 0.165, 0.105);
  vec3 pBasalt = vec3(0.024, 0.058, 0.072);
  vec3 stone = mix(pBasalt, pJade, smoothstep(0.0, 0.45, hTone));
  stone = mix(stone, pSlate, smoothstep(0.45, 0.72, hTone));
  stone = mix(stone, pOchre, smoothstep(0.72, 1.0, hTone) * 0.65);

  float grain = 0.88 + 0.22 * vnoise(p * 32.0);
  vec3 sandBed = vec3(0.018, 0.068, 0.072);
  vec3 dayBed = mix(sandBed, stone * lit * grain, smoothstep(0.10, 0.56, pEdge));
  dayBed *= mix(vec3(1.16, 1.12, 0.96), vec3(0.32, 0.68, 0.70), depth);

  vec3 nightBed = mix(vec3(0.004, 0.014, 0.032), stone * lit * vec3(0.12, 0.24, 0.44), smoothstep(0.10, 0.55, pEdge));
  return mix(dayBed, nightBed, night);
}

// Realistic curved-spine undulating swimming koi (0 = Kohaku, 1 = Golden Ogon, 2 = Sanke Calico)
void compositeKoi(
  inout vec3 waterCol,
  vec2 p,
  vec2 headPos,
  float heading,
  float turnCurve,
  float fishLen,
  float swimPhase,
  int species,
  float causticAmt,
  float night
) {
  vec2 rel = p - headPos;
  if (length(rel) > fishLen * 1.48) return;

  // Rotate into fish local frame: +X = nose forward, -X = tail
  float ca = cos(-heading), sa = sin(-heading);
  vec2 fp = vec2(rel.x * ca - rel.y * sa, rel.x * sa + rel.y * ca);
  float u = -fp.x / fishLen; // 0 = nose, 1 = tail tip

  // Organic C-turn bending + graceful traveling carangiform S-wave!
  float sWave = sin(clamp(u, -0.05, 1.32) * 5.6 - swimPhase) * (0.018 + 0.145 * pow(max(0.0, u), 1.62)) * fishLen;
  float cBend = turnCurve * (u * u) * fishLen * 0.42;
  float spineY = sWave + cBend;

  // Soft cast shadow on riverbed offset slightly down-right by sun angle
  vec2 sRel = (p - vec2(0.065, -0.088)) - headPos;
  vec2 sp = vec2(sRel.x * ca - sRel.y * sa, sRel.x * sa + sRel.y * ca);
  float su = -sp.x / fishLen;
  if (su > -0.04 && su < 1.15) {
    float shWave = sin(clamp(su, 0.0, 1.2) * 5.6 - swimPhase) * (0.018 + 0.145 * pow(max(0.0, su), 1.62)) * fishLen + turnCurve * su * su * fishLen * 0.42;
    float sBodyW = fishLen * 0.188 * pow(max(0.0, sin(clamp(su, 0.0, 1.0) * 3.14159)), 0.78) * mix(1.0, 0.30, smoothstep(0.45, 0.98, su));
    float sDist = abs(sp.y - shWave) - sBodyW * 0.92;
    float sMask = smoothstep(0.068, -0.018, sDist) * smoothstep(-0.04, 0.08, su) * smoothstep(1.15, 0.76, su);
    waterCol *= mix(1.0, mix(0.40, 0.50, night), sMask * 0.72);
  }

  float lat = fp.y - spineY;
  float uBody = clamp(u, 0.0, 1.0);
  // Broad muscular Nishikigoi shoulders tapering fluidly into slender caudal peduncle
  float bodyW = fishLen * 0.222 * pow(max(0.0, sin(pow(uBody, 0.66) * 3.14159)), 0.80) * mix(1.06, 0.26, smoothstep(0.48, 1.0, uBody));
  float inBody = smoothstep(bodyW + 0.008, bodyW - 0.006, abs(lat))
               * smoothstep(-0.018, 0.028, u) * smoothstep(1.01, 0.84, u);

  // Delicate pair of sensory barbels (whiskers) flanking snout
  float barbelMask = 0.0;
  if (u > -0.055 && u < 0.09) {
    for (int sgn = -1; sgn <= 1; sgn += 2) {
      float fSide = float(sgn);
      float bx = (u - 0.015) * fishLen;
      float by = abs(lat) - (0.048 + max(0.0, -u) * 0.9) * fishLen;
      float bWave = sin(u * 35.0 + swimPhase * 0.7) * 0.008 * fishLen;
      float bd = abs(by - bWave) + max(0.0, bx * 0.6);
      barbelMask = max(barbelMask, smoothstep(0.012, 0.003, bd) * step(0.0, fSide * lat + 0.001));
    }
  }

  // Sweeping broad translucent pectoral fins with delicate radial rays near shoulder
  float pecMask = 0.0;
  float pecRay = 1.0;
  if (u > 0.16 && u < 0.56) {
    float side = sign(lat);
    float flutter = sin(swimPhase * 0.82 + side * 0.55) * 0.036;
    vec2 pLocal = vec2(u - 0.31, abs(lat) - bodyW * 0.78 - flutter * fishLen);
    vec2 pRot = vec2(pLocal.x * 0.84 + pLocal.y * 0.54, -pLocal.x * 0.54 + pLocal.y * 0.84);
    float pd = length(vec2(pRot.x / 0.165, pRot.y / (fishLen * 0.185)));
    pecRay = 0.56 + 0.44 * pow(0.5 + 0.5 * cos(atan(pRot.y, pRot.x) * 32.0), 1.6);
    pecMask = smoothstep(1.06, 0.48, pd) * pecRay * 0.68;
  }

  // Smaller trailing pelvic fins near mid-belly
  float pelvMask = 0.0;
  if (u > 0.48 && u < 0.76) {
    vec2 pLocal = vec2(u - 0.60, abs(lat) - bodyW * 0.68);
    vec2 pRot = vec2(pLocal.x * 0.80 + pLocal.y * 0.60, -pLocal.x * 0.60 + pLocal.y * 0.80);
    float pd = length(vec2(pRot.x / 0.11, pRot.y / (fishLen * 0.115)));
    pelvMask = smoothstep(1.05, 0.48, pd) * (0.55 + 0.45 * cos(pRot.x * 80.0)) * 0.50;
  }

  // Flowing forked translucent caudal tail fin trailing past u=0.80..1.30
  float tailU = (u - 0.80) / 0.46;
  float tailMask = 0.0;
  if (tailU > 0.0 && tailU < 1.06) {
    float tW = fishLen * (0.042 + 0.23 * pow(tailU, 0.82));
    float fork = smoothstep(0.42, 0.94, tailU) * fishLen * 0.105;
    float edgeT = smoothstep(tW + 0.012, tW - 0.009, abs(lat));
    float forkCut = smoothstep(fork - 0.018, fork + 0.032, abs(lat) + (1.0 - tailU) * 0.22);
    float fanRay = 0.54 + 0.46 * pow(0.5 + 0.5 * cos((lat / max(0.01, tW)) * 22.0), 1.4);
    tailMask = edgeT * forkCut * smoothstep(0.0, 0.14, tailU) * smoothstep(1.06, 0.68, tailU) * fanRay * 0.74;
  }

  // Composite paired & caudal fins beneath body
  float finAlpha = clamp(max(tailMask, max(pecMask, pelvMask)), 0.0, 0.78);
  if (finAlpha > 0.005) {
    vec3 finCol = species == 1 ? vec3(0.98, 0.82, 0.40) : vec3(0.95, 0.94, 0.90);
    finCol = mix(finCol, finCol * vec3(0.30, 0.44, 0.65), night * 0.76);
    // Faint warm salmon-pink fin base blush on Kohaku & Sanke
    if (species != 1) finCol = mix(finCol, vec3(0.92, 0.56, 0.42), smoothstep(0.35, 0.0, tailU) * 0.22 * (1.0 - night));
    waterCol = mix(waterCol, finCol, finAlpha * mix(0.72, 0.44, night));
  }

  // Whisker barbels right at snout
  if (barbelMask > 0.02) {
    vec3 bCol = mix(species == 1 ? vec3(0.82, 0.56, 0.16) : vec3(0.86, 0.76, 0.66), vec3(0.24, 0.34, 0.48), night);
    waterCol = mix(waterCol, bCol, barbelMask * 0.68);
  }

  // Composite 3D rounded dorsal body with glistening overlapping scale mesh & organic markings
  if (inBody > 0.005) {
    float nLat = clamp(lat / max(0.001, bodyW), -1.0, 1.0);
    float z = sqrt(max(0.0, 1.0 - nLat * nLat));
    float dorsalLit = 0.52 + 0.56 * z + 0.22 * clamp(-nLat, -1.0, 1.0);

    // Authentic overlapping diamond nishikigoi scale mesh (stronger behind gill plate)
    float scaleZone = smoothstep(0.21, 0.28, u) * smoothstep(0.98, 0.78, u);
    vec2 scUv = vec2(u * 28.0, (lat / max(0.015, fishLen * 0.22)) * 9.5);
    float sRow = floor(scUv.x);
    vec2 scF = fract(vec2(scUv.x, scUv.y + mod(sRow, 2.0) * 0.5)) - 0.5;
    float scArch = 1.0 - length(scF * vec2(1.45, 1.15));
    float scaleRim = smoothstep(0.18, 0.52, scArch) * scaleZone;
    float scaleShine = pow(max(0.0, scArch), 3.0) * scaleZone;

    // Gentle gill plate (operculum) arc with breathing pulse
    float breathe = sin(swimPhase * 0.55) * 0.006;
    float gillArc = abs((u - (0.20 + breathe)) - pow(abs(nLat), 1.65) * 0.065);
    float gillShadow = smoothstep(0.018, 0.004, gillArc) * smoothstep(0.18, 0.78, abs(nLat));

    // Feathered organic markings using fbm domain warp (no plastic oval stickers!)
    float mWarp = fbm(vec2(u * 7.2, lat / fishLen * 9.0) + float(species) * 3.7);
    vec3 bodyCol;
    if (species == 1) {
      // Golden Ogon / Yamabuki metallic champagne-gold koi
      vec3 gDeep = vec3(0.76, 0.34, 0.03);
      vec3 gMid = vec3(1.06, 0.68, 0.14);
      vec3 gPearl = vec3(1.22, 0.94, 0.42);
      bodyCol = mix(gDeep, gMid, clamp(z * 0.85 + 0.15, 0.0, 1.0));
      bodyCol = mix(bodyCol, gPearl, scaleShine * 0.65);
      bodyCol *= mix(0.86, 1.08, scaleRim);
    } else if (species == 2) {
      // Sanke / Showa calico: warm ivory pearl + vermilion-amber + velvet sumi-ink charcoal
      bodyCol = vec3(0.95, 0.93, 0.89) * mix(0.90, 1.04, scaleRim);
      float hi1 = smoothstep(0.30, 0.18, length(vec2((u - 0.19) * 1.15, lat / fishLen * 2.1)) + (mWarp - 0.5) * 0.18);
      float hi2 = smoothstep(0.28, 0.15, length(vec2((u - 0.62) * 1.10, (lat / fishLen + 0.025) * 2.2)) + (mWarp - 0.5) * 0.20);
      bodyCol = mix(bodyCol, vec3(0.92, 0.20, 0.06), max(hi1, hi2) * 0.94);
      float sumi1 = smoothstep(0.22, 0.13, length(vec2((u - 0.38) * 1.4, (lat / fishLen - 0.03) * 2.4)) + (mWarp - 0.5) * 0.16);
      float sumi2 = smoothstep(0.18, 0.10, length(vec2((u - 0.78) * 1.6, (lat / fishLen + 0.015) * 2.8)) + (mWarp - 0.5) * 0.14);
      bodyCol = mix(bodyCol, vec3(0.06, 0.065, 0.08), max(sumi1, sumi2) * 0.92);
      bodyCol += vec3(0.95, 0.92, 0.86) * scaleShine * 0.24;
    } else {
      // Classic Kohaku: pearlescent porcelain cream + rich organic vermilion-crimson hi-saddles
      bodyCol = vec3(0.97, 0.95, 0.90) * mix(0.89, 1.04, scaleRim);
      float p1 = smoothstep(0.28, 0.15, length(vec2((u - 0.16) * 1.05, lat / fishLen * 2.0)) + (mWarp - 0.5) * 0.18);
      float p2 = smoothstep(0.32, 0.17, length(vec2((u - 0.48) * 0.98, (lat / fishLen + 0.02) * 1.95)) + (mWarp - 0.5) * 0.22);
      float p3 = smoothstep(0.24, 0.12, length(vec2((u - 0.78) * 1.28, (lat / fishLen - 0.015) * 2.2)) + (mWarp - 0.5) * 0.18);
      float spot = clamp(max(p1, max(p2, p3)), 0.0, 1.0);
      vec3 hiCol = mix(vec3(0.82, 0.10, 0.03), vec3(0.98, 0.26, 0.07), z * 0.6 + 0.4);
      bodyCol = mix(bodyCol, hiCol, spot * 0.95);
      bodyCol += vec3(1.0, 0.97, 0.90) * scaleShine * 0.26;
    }

    // Subtle darkened gill operculum seam
    bodyCol *= mix(1.0, 0.64, gillShadow * 0.75);

    // Translucent flowing dorsal fin ridge waving gently along spine
    if (u > 0.32 && u < 0.76) {
      float dWave = sin(u * 18.0 - swimPhase * 1.15) * 0.014 * fishLen;
      float dDist = abs(lat - dWave);
      float dMask = smoothstep(0.022 * fishLen, 0.004 * fishLen, dDist) * smoothstep(0.32, 0.42, u) * smoothstep(0.76, 0.66, u);
      float dSh = smoothstep(0.030 * fishLen, 0.005 * fishLen, abs(lat - dWave + 0.018 * fishLen)) * smoothstep(0.32, 0.42, u) * smoothstep(0.76, 0.66, u);
      bodyCol *= mix(1.0, 0.74, dSh * 0.45);
      bodyCol = mix(bodyCol, vec3(0.96, 0.95, 0.92), dMask * 0.42);
    }

    // Glossy obsidian eyes with delicate metallic silver iris ring
    for (int sgn = -1; sgn <= 1; sgn += 2) {
      float ed = length(vec2(u - 0.105, (lat / fishLen) - float(sgn) * 0.108));
      float iris = smoothstep(0.032, 0.020, ed);
      float pupil = smoothstep(0.020, 0.009, ed);
      bodyCol = mix(bodyCol, vec3(0.74, 0.78, 0.80), iris * 0.78);
      bodyCol = mix(bodyCol, vec3(0.03, 0.03, 0.04), pupil * 0.96);
    }

    bodyCol *= dorsalLit;
    // Live dappled sunlight caustics sliding directly over wet iridescent scales
    bodyCol += mix(vec3(0.45, 0.82, 0.78), vec3(0.18, 0.42, 0.78), night) * causticAmt * 0.20;

    // Night spirit glow beneath deep sapphire moonlit water
    vec3 nightKoi = species == 1
      ? bodyCol * vec3(0.42, 0.34, 0.18) + vec3(0.08, 0.04, 0.01)
      : bodyCol * vec3(0.32, 0.39, 0.56) + vec3(0.02, 0.03, 0.06);
    bodyCol = mix(bodyCol, nightKoi, night * 0.84);
    // Natural shallow optical water absorption tint over fish body
    vec3 waterTint = mix(vec3(0.025, 0.18, 0.175), vec3(0.008, 0.026, 0.072), night);
    bodyCol = mix(bodyCol, waterTint, 0.16);

    waterCol = mix(waterCol, bodyCol, inBody * mix(0.92, 0.72, night));
  }
}

// Delicate fallen drifting pink blossom petal on water surface
void compositeFloatingPetal(inout vec3 waterCol, vec2 p, vec2 c, float ang, float size, float night) {
  vec2 d = p - c;
  if (length(d) > size * 1.4) return;
  float ca = cos(-ang), sa = sin(-ang);
  vec2 lp = vec2(d.x * ca - d.y * sa, d.x * sa + d.y * ca) / size;
  float pinch = smoothstep(1.0, -0.2, lp.x);
  float r = length(vec2(lp.x * 0.82, lp.y * (1.55 - pinch * 0.35)));
  float mask = smoothstep(0.98, 0.76, r);
  if (mask > 0.005) {
    vec3 dayP = mix(vec3(1.0, 0.92, 0.88), vec3(0.92, 0.42, 0.58), smoothstep(-0.6, 0.8, lp.x));
    vec3 nightP = dayP * vec3(0.30, 0.24, 0.44);
    waterCol *= mix(1.0, 0.68, smoothstep(1.18, 0.68, length(lp - vec2(0.18, -0.22))) * 0.55);
    waterCol = mix(waterCol, mix(dayP, nightP, night), mask * 0.92);
  }
}

// Botanical Nymphaea lily pad: dichotomous forked veins, meniscus halo, mottled patina & lens water beads
void compositeLilyPad(
  inout vec3 waterCol,
  vec2 p,
  vec2 center,
  float radius,
  float notchAng,
  float tint,
  float night,
  bool hasDroplets
) {
  vec2 d = p - center;
  if (length(d) > radius * 1.65) return;

  float ca = cos(-notchAng), sa = sin(-notchAng);
  vec2 lp = vec2(d.x * ca - d.y * sa, d.x * sa + d.y * ca);
  float ang = atan(lp.y, lp.x);

  // Subtle submerged curving green stem trailing away under the notch
  if (lp.x < radius * 0.08 && lp.x > -radius * 1.55) {
    float stemCurve = sin(lp.x * 6.5 + tint * 5.0) * 0.038;
    float sDist = abs(lp.y - stemCurve);
    float sFade = smoothstep(-radius * 1.55, -radius * 0.08, lp.x) * smoothstep(radius * 0.1, -radius * 0.04, lp.x);
    float stemMask = smoothstep(0.020, 0.005, sDist) * sFade;
    if (stemMask > 0.005) {
      vec3 stemCol = mix(vec3(0.035, 0.14, 0.085), vec3(0.01, 0.035, 0.045), night);
      waterCol = mix(waterCol, stemCol, stemMask * 0.46);
    }
  }

  // Contact shadow underneath on deeper water
  vec2 sd = p - (center + vec2(0.055, -0.072));
  vec2 slp = vec2(sd.x * ca - sd.y * sa, sd.x * sa + sd.y * ca);
  float sang = atan(slp.y, slp.x);
  float sR = radius * (1.03 + 0.024 * sin(sang * 7.0 + tint * 9.0));
  float sMask = smoothstep(sR + 0.068, sR - 0.042, length(sd))
              * smoothstep(0.11, 0.27, abs(sang));
  waterCol *= mix(1.0, mix(0.38, 0.26, night), sMask * 0.88);

  float dist = length(d);
  float rMod = radius * (1.0 + 0.035 * sin(ang * 7.0 + tint * 12.0) + 0.020 * cos(ang * 11.0 - tint * 4.0) + 0.012 * sin(ang * 17.0));
  float notchHalf = 0.20;
  float edge = smoothstep(rMod + 0.012, rMod - 0.009, dist);
  float notchMask = smoothstep(notchHalf - 0.028, notchHalf + 0.028, abs(ang));

  // Delicate surface-tension water meniscus glint hugging the outer floating rim!
  float meniscusRing = smoothstep(0.038, 0.0, abs(dist - rMod - 0.010)) * notchMask * (1.0 - edge);
  if (meniscusRing > 0.01) {
    vec2 gOut = normalize(d + vec2(0.0001));
    float mSpec = max(0.0, dot(gOut, normalize(vec2(-0.55, 0.72))));
    waterCol += mix(vec3(0.42, 0.66, 0.64), vec3(0.22, 0.42, 0.66), night) * meniscusRing * (0.28 + 0.62 * mSpec) * 0.48;
  }

  float mask = edge * notchMask;
  if (mask <= 0.001) return;

  float uR = clamp(dist / rMod, 0.0, 1.0);
  // Dichotomously branching forked botanical veins!
  float forkFreq = uR < 0.56 ? 13.0 : 26.0;
  float forkBlend = smoothstep(0.46, 0.68, uR);
  float v1 = pow(max(0.0, cos(ang * 13.0 + sin(uR * 4.2 + tint * 5.0) * 0.14)), 14.0);
  float v2 = pow(max(0.0, cos(ang * 26.0 + sin(uR * 6.0) * 0.18 + 0.12)), 16.0);
  float veins = mix(v1, max(v1, v2 * 0.88), forkBlend) * smoothstep(0.05, 0.18, uR);
  float veinGroove = mix(
    abs(sin(ang * 13.0 + sin(uR * 4.2) * 0.14)),
    abs(sin(ang * 26.0 + 0.12)),
    forkBlend
  );
  // Subtle cross-cell reticulation
  float leafCells = fbm(lp * 28.0 + tint * 6.1);
  float mottle = fbm(lp * 9.5 + tint * 3.7);
  float pleatShade = 0.76 + 0.24 * smoothstep(0.0, 0.88, veinGroove);
  vec2 nApprox = normalize(d + vec2(0.0001)) * (0.26 + 0.12 * smoothstep(0.7, 1.0, uR)) + vec2(-0.42, 0.46);
  float dirLit = 0.80 + 0.36 * dot(normalize(nApprox), vec2(-0.55, 0.65));

  // Rich natural olive-jade chlorophyll (ZERO cartoon neon green!)
  vec3 youngOlive = vec3(0.11, 0.22, 0.062);
  vec3 matureJade = vec3(0.042, 0.145, 0.056);
  vec3 centerGold = vec3(0.20, 0.31, 0.105);
  vec3 dayBase = mix(matureJade, youngOlive, tint * 0.85 + mottle * 0.25);
  dayBase = mix(centerGold, dayBase, smoothstep(0.04, 0.90, uR));
  dayBase *= pleatShade * dirLit * (0.90 + 0.20 * leafCells);

  // Subtle pale chartreuse-sage raised vein ribs
  dayBase += vec3(0.13, 0.21, 0.08) * veins * (1.0 - uR * 0.26) * 0.65;

  // Natural tiny weathered plum-brown patina flecks near older rims
  float speck = smoothstep(0.76, 0.86, fbm(lp * 22.0 + vec2(4.2, -3.1))) * smoothstep(0.35, 0.92, uR);
  dayBase = mix(dayBase, vec3(0.18, 0.10, 0.045), speck * 0.55);

  // Subtle upturned anthocyanin bronze-burgundy botanical margin!
  float rimBand = smoothstep(0.83, 0.99, uR);
  dayBase = mix(dayBase, vec3(0.26, 0.11, 0.075), rimBand * 0.48);
  float rimCurl = smoothstep(rMod - 0.024, rMod - 0.004, dist) * (1.0 - smoothstep(rMod - 0.004, rMod + 0.007, dist));
  dayBase += vec3(0.30, 0.36, 0.20) * rimCurl * 0.65 * max(0.2, dot(normalize(d + vec2(0.0001)), normalize(vec2(-0.5, 0.7))));

  // Faint waxy lotus-leaf sky sheen grazing sunlit half
  float waxySheen = smoothstep(0.1, 0.9, dot(normalize(nApprox), vec2(-0.45, 0.72))) * 0.09;
  dayBase += vec3(0.45, 0.56, 0.52) * waxySheen;

  // Photorealistic mercury-like lotus-effect water droplets with lens rim & inverted caustic!
  if (hasDroplets) {
    vec2 drop1 = (lp / radius) - vec2(-0.28, 0.28);
    vec2 drop2 = (lp / radius) - vec2(0.16, -0.32);
    vec2 drop3 = (lp / radius) - vec2(0.02, 0.14);
    float radii[3] = float[3](0.105, 0.068, 0.044);
    vec2 drops[3] = vec2[3](drop1, drop2, drop3);
    for (int di = 0; di < 3; di++) {
      vec2 dp = drops[di];
      float dr = radii[di];
      float dd = length(dp);
      if (dd < dr * 1.65) {
        // Dark cast shadow & focused golden-jade inverted caustic spot on opposite side
        float shD = length(dp - vec2(dr * 0.42, -dr * 0.44));
        dayBase *= mix(1.0, 0.42, smoothstep(dr * 1.35, dr * 0.25, shD));
        float cSpot = smoothstep(dr * 0.48, 0.0, length(dp - vec2(dr * 0.24, -dr * 0.26)));
        dayBase += vec3(0.32, 0.50, 0.26) * cSpot * 0.65;
        // Glass bead body with dark refractive rim
        float bead = smoothstep(dr, dr * 0.80, dd);
        float rimDark = smoothstep(dr * 0.62, dr * 0.98, dd) * bead;
        vec3 beadCol = dayBase * 1.18 + vec3(0.16, 0.28, 0.26) * (1.0 - dd / dr);
        beadCol = mix(beadCol, beadCol * 0.35, rimDark * 0.65);
        // Tiny sky reflection & sharp pinpoint sun highlight
        float spSun = smoothstep(dr * 0.26, 0.0, length(dp - vec2(-dr * 0.32, dr * 0.34)));
        float spSky = smoothstep(dr * 0.46, 0.0, length(dp - vec2(dr * 0.24, -dr * 0.22))) * 0.38;
        dayBase = mix(dayBase, beadCol, bead * 0.88);
        dayBase += vec3(1.55, 1.62, 1.58) * (spSun + spSky) * bead;
      }
    }
  }

  vec3 nightBase = dayBase * vec3(0.12, 0.24, 0.28) + vec3(0.002, 0.011, 0.016);
  waterCol = mix(waterCol, mix(dayBase, nightBase, night), mask);
}

void main() {
  vec2 px = (vUv - 0.5) * uRes;
  vec2 p = px / uSceneScale;

  // 1. Warm Cream Kyoto Travertine Flagstone Deck with subtle mossy joints
  float grout, tileId, edgeBevel;
  evalFlagstones(p, grout, tileId, edgeBevel);
  float stoneTex = fbm(p * 3.8 + tileId * 4.1) * 0.046 + vnoise(p * 26.0) * 0.015;
  float travVein = sin(p.x * 6.5 + fbm(p * 3.2) * 3.5 + tileId * 6.28) * 0.5 + 0.5;
  vec3 tileTint = mix(vec3(0.78, 0.72, 0.60), vec3(0.86, 0.80, 0.68), tileId);
  vec3 dayDeck = tileTint + stoneTex - pow(travVein, 5.0) * 0.025;
  dayDeck *= mix(0.94, 1.03, edgeBevel);
  // Soft sunlit falloff from upper-left
  dayDeck *= 1.06 - 0.11 * clamp(length((p - vec2(-0.6, 0.5)) * vec2(0.22, 0.30)), 0.0, 1.0);
  // Subtle damp mossy grout (gentle warm contrast, never harsh grey grid lines)
  vec3 mossCol = vec3(0.38, 0.43, 0.25) + (fbm(p * 14.0) - 0.5) * 0.06;
  float mossPatch = smoothstep(0.36, 0.80, fbm(p * 2.4 + vec2(3.1, -1.7)));
  vec3 dayGrout = mix(vec3(0.58, 0.53, 0.43), mossCol, mossPatch * 0.68);
  dayDeck = mix(dayDeck, dayGrout, grout * 0.62);

  // Dappled swaying canopy shadow framing the stone courtyard
  float cSh = canopyShadow(p, uTime);
  vec3 dayShadowed = mix(dayDeck, vec3(0.27, 0.31, 0.35), cSh * 0.62);

  // Night: moonlit basalt stone flagstones with silver-blue grout & warm lantern glow
  vec3 nStone = mix(vec3(0.014, 0.028, 0.058), vec3(0.026, 0.044, 0.084), tileId) + stoneTex * 0.12;
  nStone *= mix(0.75, 1.04, edgeBevel);
  vec3 nightDeck = mix(nStone, vec3(0.006, 0.014, 0.032), grout * 0.92);
  float nVig = smoothstep(0.7, 5.2, length(p * vec2(0.84, 1.0)));
  nightDeck *= mix(1.22, 0.52, nVig);
  // Soft warm amber reflection on wet basalt beside the glowing night lantern bud!
  if (uLanternGlow > 0.01) {
    float lDeckD = length(p - (uLotusPos + vec2(0.0, -0.05)));
    nightDeck += vec3(0.28, 0.09, 0.06) * exp(-lDeckD * lDeckD * 0.85) * 0.38 * uLanternGlow;
  }

  vec3 deck = mix(dayShadowed, nightDeck, uNight);

  // Radiating twilight prism sky wash sweeping outward from the gliding lotus mid-transition!
  if (uRose > 0.002) {
    float waveDist = length((p - uLotusPos) * vec2(0.8, 1.0));
    float prismBand = exp(-pow(abs(waveDist - 1.85), 2.0) * 0.45);
    float rightFade = smoothstep(-2.4, 2.8, p.x);
    vec3 roseCol = mix(vec3(0.20, 0.30, 0.50), vec3(0.82, 0.36, 0.46), rightFade);
    vec3 opalRim = vec3(0.95, 0.62, 0.36) * prismBand * 0.34;
    deck = mix(deck, mix(deck, roseCol, 0.56) * (1.0 - cSh * 0.22 * (1.0 - rightFade)) + opalRim, uRose * 0.82);
  }

  // 2. Carved Limestone Stadium Pill Basin SDF
  float dPill = sdCapsule(p, uHalfSpan, 1.0);
  float collarOut = 0.165;
  float dCollar = dPill - collarOut;

  // Soft outer deck contact shadow underneath carved stone collar
  float outerSh = smoothstep(0.40, -0.02, sdCapsule(p - vec2(0.06, -0.11), uHalfSpan, 1.0 + collarOut));
  deck *= mix(1.0, mix(0.64, 0.34, uNight), outerSh * 0.68);

  if (dCollar < 0.04) {
    float collarMask = smoothstep(0.025, -0.01, dCollar);
    float uC = clamp(dPill / collarOut, 0.0, 1.0);
    float ridge = sin(uC * 3.14159);
    vec2 gPos = vec2(clamp(p.x, -uHalfSpan, uHalfSpan), 0.0);
    vec2 outN = normalize(p - gPos + vec2(0.0001));
    float lit = 0.5 + 0.5 * dot(outN, normalize(vec2(-0.45, 0.85)));
    float rimGrain = (fbm(p * 11.5) - 0.5) * 0.06;

    // Honed limestone collar (day) / damp basalt collar (night) with darkened wet inner edge
    float wetLip = smoothstep(0.28, 0.0, uC);
    vec3 dayCollar = mix(vec3(0.64, 0.60, 0.51), vec3(0.96, 0.93, 0.86), 0.50 + 0.50 * lit) + ridge * 0.09 + rimGrain;
    dayCollar = mix(dayCollar, dayCollar * vec3(0.68, 0.72, 0.64), wetLip * 0.48);
    vec3 nightCollar = mix(vec3(0.012, 0.020, 0.040), vec3(0.050, 0.068, 0.102), 0.35 + 0.65 * lit) + ridge * 0.015;
    vec3 collar = mix(dayCollar, nightCollar, uNight);

    // 3 tiny organic velvet moss tufts hugging carved stone crevices around perimeter
    float m1 = smoothstep(0.22, 0.04, length(p - vec2(-1.62, -1.03))) * fbm(p * 18.0 + 1.2);
    float m2 = smoothstep(0.18, 0.03, length(p - vec2(-0.78, 1.07))) * fbm(p * 20.0 + 5.4);
    float m3 = smoothstep(0.19, 0.03, length(p - vec2(1.42, 1.04))) * fbm(p * 19.0 + 9.1);
    float mossTuft = clamp(max(m1, max(m2, m3)) * 1.45, 0.0, 1.0) * smoothstep(0.02, 0.08, uC);
    vec3 tuftCol = mix(vec3(0.14, 0.28, 0.09), vec3(0.02, 0.06, 0.04), uNight);
    collar = mix(collar, tuftCol, mossTuft * 0.86);

    collar = mix(collar, collar + vec3(0.20, 0.08, 0.10) * smoothstep(-1.5, 2.5, p.x), uRose * 0.55);
    deck = mix(deck, collar, collarMask);
  }

  // 3. Recessed Animated Water Interior
  if (dPill < 0.012) {
    float waterMask = smoothstep(0.008, -0.008, dPill);

    float eps = 0.018;
    float hC = waterHeight(p, uTime);
    float hX = waterHeight(p + vec2(eps, 0.0), uTime);
    float hY = waterHeight(p + vec2(0.0, eps), uTime);
    vec3 wN = normalize(vec3(-(hX - hC) / eps * 0.90, -(hY - hC) / eps * 0.90, 1.0));

    // Refracted coordinates for underwater riverbed & swimming koi!
    vec2 refrP = p + wN.xy * 0.145;
    float poolDepth = smoothstep(-0.02, -0.78, dPill);
    vec3 bedCol = evalRiverbed(refrP, poolDepth, uNight);

    // Caustic filaments dancing over river pebbles & koi
    float c1 = causticLayer(p + wN.xy * 0.20, uTime);
    float caustic = clamp(c1, 0.0, 1.55);

    // ---- DAY WATER: realistic Kyoto springwater with Beer-Lambert absorption & Fresnel sky ----
    float poolSun = smoothstep(2.15, -0.35, length((p - vec2(-0.58, -0.06)) * vec2(0.84, 1.02)));
    float shadowBand = fbm(p * 1.85 + vec2(uTime * 0.04, 0.0) + vec2(2.1, -0.8));
    float darkPatch = smoothstep(0.28, 0.68, shadowBand) * smoothstep(-1.35, 0.55, p.x) * smoothstep(-0.88, 0.42, p.y);

    // Beer-Lambert optical attenuation tinted natural jade-emerald (never flat neon cyan!)
    vec3 optDepth = vec3(2.25, 0.85, 0.72) * mix(0.28, 1.45, poolDepth);
    vec3 beer = exp(-optDepth);
    vec3 deepSpring = vec3(0.014, 0.062, 0.064);
    vec3 midSpring = vec3(0.045, 0.175, 0.162);
    vec3 waterAbsorb = mix(deepSpring, midSpring, 0.25 + 0.75 * poolSun);
    waterAbsorb = mix(waterAbsorb, deepSpring * 0.62, darkPatch * 0.78);
    vec3 dayWater = mix(waterAbsorb, bedCol * beer * 1.38, mix(0.76, 0.34, poolDepth));

    // ---- NIGHT WATER: deep glossy sapphire-navy over dimly visible stones & cratered moon ----
    float nightRippleCaustic = pow(max(0.0, causticLayer(p * 1.15 + wN.xy * 0.24, uTime * 0.65)), 1.5);
    vec3 nightTint = mix(vec3(0.006, 0.018, 0.052), vec3(0.018, 0.054, 0.128), 0.3 + 0.7 * fbm(p * 1.6 + wN.xy * 0.3));
    vec3 nightWater = mix(bedCol, nightTint, 0.76);
    nightWater += vec3(0.048, 0.155, 0.32) * nightRippleCaustic * 0.42;

    // 3 Living Curved-Spine Swimming Koi with real path curvature!
    vec3 waterWithBed = mix(dayWater, nightWater, uNight);
    float dtSample = 0.06;
    // Koi 1: Classic Kohaku
    float t1 = uTime * 0.38;
    vec2 k1Pos = vec2(-0.56 + sin(t1) * 0.82, sin(t1 * 2.0) * 0.34 - 0.10);
    vec2 k1Next = vec2(-0.56 + sin(t1 + dtSample) * 0.82, sin((t1 + dtSample) * 2.0) * 0.34 - 0.10);
    vec2 k1Prev = vec2(-0.56 + sin(t1 - dtSample) * 0.82, sin((t1 - dtSample) * 2.0) * 0.34 - 0.10);
    vec2 k1Vel = k1Next - k1Pos;
    float k1Head = atan(k1Vel.y, k1Vel.x);
    float k1Curve = clamp((atan(k1Pos.y - k1Prev.y, k1Pos.x - k1Prev.x) - k1Head) * 1.4, -0.55, 0.55);
    compositeKoi(waterWithBed, refrP, k1Pos, k1Head, k1Curve, 0.70, uTime * 7.4, 0, caustic, uNight);

    // Koi 2: Golden Ogon (kept gracefully clear of the night moon disc)
    float t2 = uTime * 0.32 + 2.65;
    vec2 k2Pos = vec2(-0.20 + sin(t2) * 0.86, -0.45 + cos(t2) * 0.25);
    vec2 k2Next = vec2(-0.20 + sin(t2 + dtSample) * 0.86, -0.45 + cos(t2 + dtSample) * 0.25);
    vec2 k2Prev = vec2(-0.20 + sin(t2 - dtSample) * 0.86, -0.45 + cos(t2 - dtSample) * 0.25);
    vec2 k2Vel = k2Next - k2Pos;
    float k2Head = atan(k2Vel.y, k2Vel.x);
    float k2Curve = clamp((atan(k2Pos.y - k2Prev.y, k2Pos.x - k2Prev.x) - k2Head) * 1.4, -0.55, 0.55);
    compositeKoi(waterWithBed, refrP, k2Pos, k2Head, k2Curve, 0.58, uTime * 6.6 + 1.8, 1, caustic, uNight);

    // Koi 3: Smaller Sanke/Showa Calico drifting smoothly through deeper left pool
    float t3 = uTime * 0.28 + 4.4;
    vec2 k3Pos = vec2(-1.05 + sin(t3) * 0.48, 0.16 + sin(t3 * 1.6) * 0.30);
    vec2 k3Next = vec2(-1.05 + sin(t3 + dtSample) * 0.48, 0.16 + sin((t3 + dtSample) * 1.6) * 0.30);
    vec2 k3Prev = vec2(-1.05 + sin(t3 - dtSample) * 0.48, 0.16 + sin((t3 - dtSample) * 1.6) * 0.30);
    vec2 k3Vel = k3Next - k3Pos;
    float k3Head = atan(k3Vel.y, k3Vel.x);
    float k3Curve = clamp((atan(k3Pos.y - k3Prev.y, k3Pos.x - k3Prev.x) - k3Head) * 1.4, -0.55, 0.55);
    compositeKoi(waterWithBed, refrP, k3Pos, k3Head, k3Curve, 0.46, uTime * 7.0 + 3.4, 2, caustic, uNight);

    // Subtle chromatic-dispersion sunlit caustics over pebbles & koi backs!
    float sunFactor = mix(0.24, 1.32, poolSun * (1.0 - darkPatch * 0.68));
    float cR = causticLayer(p + wN.xy * 0.195 + vec2(0.012, 0.0), uTime);
    float cG = caustic;
    float cB = causticLayer(p + wN.xy * 0.205 - vec2(0.012, 0.0), uTime);
    vec3 dispCaustic = vec3(cR, cG, cB) * vec3(0.46, 0.72, 0.66);
    vec3 surfCausticDay = dispCaustic * 0.44 * sunFactor
                        + vec3(0.92, 0.99, 0.96) * pow(max(0.0, caustic - 0.54), 1.75) * 0.72 * sunFactor;

    // Realistic Schlick Fresnel sky & subtle swaying canopy reflection across water surface!
    vec3 viewV = vec3(0.0, 0.0, 1.0);
    float ndv = clamp(dot(wN, viewV), 0.0, 1.0);
    float fresnel = 0.04 + 0.96 * pow(1.0 - ndv, 4.2);
    vec3 reflDir = reflect(-viewV, wN);
    vec3 skyDay = mix(vec3(0.66, 0.78, 0.79), vec3(0.94, 0.96, 0.92), clamp(reflDir.y * 0.5 + 0.5, 0.0, 1.0));
    skyDay *= mix(1.0, 0.56, canopyShadow(p + reflDir.xy * 1.4, uTime) * 0.68);
    vec3 skyNight = mix(vec3(0.02, 0.05, 0.12), vec3(0.08, 0.16, 0.30), clamp(reflDir.y * 0.5 + 0.5, 0.0, 1.0));
    vec3 skyRefl = mix(skyDay, skyNight, uNight);

    float specDay = pow(max(0.0, dot(reflect(-normalize(vec3(-0.38, 0.46, 0.80)), wN), viewV)), 44.0);
    surfCausticDay += vec3(0.95, 1.0, 0.98) * specDay * 1.08;

    vec3 waterCol = waterWithBed + surfCausticDay * (1.0 - uNight);
    waterCol = mix(waterCol, skyRefl, fresnel * mix(0.65, 0.48, uNight));

    // Tiny subtle crisp surface pollen/duckweed glints catching daylight ripples
    float speckSeed = h21(floor((p + wN.xy * 0.04) * 18.0));
    if (speckSeed > 0.985) {
      vec2 spF = fract((p + wN.xy * 0.04) * 18.0) - 0.5;
      float spDot = smoothstep(0.18, 0.05, length(spF));
      waterCol = mix(waterCol, mix(vec3(0.42, 0.54, 0.24), vec3(0.14, 0.20, 0.16), uNight), spDot * 0.52);
    }

    if (uMoonAlpha > 0.005) {
      vec2 moonCenter = vec2(uHalfSpan * 0.58, 0.14);
      float moonR = 0.42;
      vec2 mp = (p - moonCenter) + wN.xy * 0.165;
      float md = length(mp);

      float mHalo = exp(-md * md * 2.5) * 0.46;
      waterCol += vec3(0.10, 0.30, 0.70) * mHalo * uMoonAlpha;

      float discEdge = smoothstep(moonR + 0.028, moonR - 0.018, md);
      if (discEdge > 0.001) {
        vec2 mUv = mp / moonR;
        float maria = fbm(mUv * 3.1 + vec2(3.1, 1.9));
        float craters = vnoise(mUv * 8.5 + vec2(1.4, 5.2)) * 0.42 + vnoise(mUv * 18.0) * 0.25;
        float shade = smoothstep(1.04, 0.08, md / moonR);
        float texVal = clamp(0.32 + (maria - 0.38) * 1.15 - craters * 0.45 + shade * 0.28, 0.0, 1.0);
        vec3 moonCol = mix(vec3(0.16, 0.46, 0.88), vec3(0.92, 0.98, 1.0), texVal);
        waterCol = mix(waterCol, moonCol * 1.10, discEdge * uMoonAlpha);
      }

      float yBelow = moonCenter.y - p.y;
      if (yBelow > -0.10 && yBelow < 1.15) {
        float colWidth = mix(moonR * 0.95, moonR * 0.34, clamp(yBelow / 1.0, 0.0, 1.0));
        float horizMask = exp(-pow(abs(p.x - moonCenter.x + wN.x * 0.16) / max(0.08, colWidth), 1.95));
        float vertFade = smoothstep(-0.10, 0.16, yBelow) * smoothstep(1.15, 0.16, yBelow);
        float waveBand = sin((p.y * 22.0 + wN.y * 3.2) + uTime * 1.4 + sin(p.x * 6.5 + uTime * 0.8) * 1.4) * 0.5 + 0.5;
        float sparkle = smoothstep(0.35, 0.92, abs(wN.y) * 2.2 + waveBand * 0.72);
        waterCol += vec3(0.36, 0.76, 1.16) * horizMask * vertFade * sparkle * 1.15 * uMoonAlpha;
      }
    }

    // Warm rose-amber reflection beneath closed glowing lantern bud
    if (uLanternGlow > 0.005) {
      vec2 ld = (p - (uLotusPos + vec2(0.0, -0.10))) + wN.xy * 0.12;
      float lDist = length(ld * vec2(0.92, 0.82));
      float lGlow = exp(-lDist * lDist * 2.2);
      float rippleMod = 0.72 + 0.28 * fbm(ld * 5.2 + vec2(uTime * 0.12, 0.0));
      waterCol += mix(vec3(0.46, 0.10, 0.14), vec3(0.96, 0.38, 0.14), exp(-lDist * 2.5))
                * lGlow * rippleMod * 0.54 * uLanternGlow;
    }

    // Subtle drifting fallen pink blossom petals floating on surface ripples
    float pBob = sin(uTime * 0.7) * 0.015;
    compositeFloatingPetal(waterCol, p, vec2(-0.74 + sin(uTime * 0.18) * 0.08, -0.44 + pBob), 0.7 + uTime * 0.06, 0.10, uNight);
    compositeFloatingPetal(waterCol, p, vec2(-1.18 + cos(uTime * 0.15) * 0.06, -0.58 - pBob), 2.1 - uTime * 0.05, 0.085, uNight);
    compositeFloatingPetal(waterCol, p, vec2(-0.24 + sin(uTime * 0.14 + 1.0) * 0.07, 0.54 + pBob), 1.3 + uTime * 0.04, 0.09, uNight);
    compositeFloatingPetal(waterCol, p, vec2(0.86 + cos(uTime * 0.16) * 0.05, -0.56 - pBob), 3.4 + uTime * 0.05, 0.08, uNight);

    // 4. Composite 8 Pleated Notched Lily Pads with submerged stems & sparkling droplets
    float bob = sin(uTime * 0.85) * 0.012;
    compositeLilyPad(waterCol, p, mix(vec2(-1.40, 0.34), vec2(-1.48, 0.44), uNight) + vec2(0.0, bob), 0.33, -0.58, 0.42, uNight, true);
    compositeLilyPad(waterCol, p, mix(vec2(-1.02, 0.62), vec2(-1.08, 0.66), uNight) + vec2(0.0, -bob * 0.8), 0.18, 2.35, 0.68, uNight, false);
    compositeLilyPad(waterCol, p, mix(vec2(-1.46, -0.18), vec2(-1.58, 0.02), uNight) + vec2(0.0, bob * 0.7), 0.17, 0.95, 0.32, uNight, false);
    compositeLilyPad(waterCol, p, mix(vec2(-0.18, -0.70), vec2(-0.28, -0.72), uNight) + vec2(0.0, -bob), 0.22, 1.55, 0.55, uNight, true);
    compositeLilyPad(waterCol, p, mix(vec2(0.14, -0.78), vec2(0.04, -0.80), uNight) + vec2(0.0, bob * 0.5), 0.11, -1.1, 0.62, uNight, false);
    compositeLilyPad(waterCol, p, mix(vec2(0.45, 0.66), vec2(0.38, 0.76), uNight) + vec2(0.0, bob), 0.14, -2.0, 0.48, uNight, false);
    compositeLilyPad(waterCol, p, mix(vec2(1.48, -0.34), vec2(1.66, -0.44), uNight) + vec2(0.0, -bob), mix(0.29, 0.24, uNight), 2.25, 0.38, uNight, true);
    compositeLilyPad(waterCol, p, mix(vec2(1.68, -0.02), vec2(1.80, -0.08), uNight) + vec2(0.0, bob * 0.6), 0.13, -0.7, 0.64, uNight, false);

    // Subtle soft ambient occlusion shadow cast by the lotus flower onto the water & pads
    float lShD = length((p - (uLotusPos + vec2(0.14, -0.18))) * vec2(0.95, 0.98));
    float lShR = mix(0.84, 1.42, uBloomOpen);
    float lotusSh = smoothstep(lShR, lShR * 0.25, lShD);
    waterCol *= mix(1.0, mix(0.42, 0.26, uNight), lotusSh * 0.78);

    // Recessed inner pond wall drop shadow + wet shimmer glint along rim
    float wallAO = smoothstep(-0.22, 0.0, dPill);
    waterCol *= mix(1.0, 0.22, wallAO * 0.88);
    float rimGlint = smoothstep(-0.08, -0.015, dPill) * smoothstep(0.0, -0.015, dPill);
    waterCol += mix(vec3(0.24, 0.58, 0.55), vec3(0.16, 0.30, 0.48), uNight) * rimGlint * 0.38;

    deck = mix(deck, waterCol, waterMask);
  }

  // Soft shadow cast onto surrounding limestone deck by overhanging wide day lotus petals
  if (dPill > -0.02 && uBloomOpen > 0.05) {
    float deckLotusD = length(p - (uLotusPos + vec2(0.18, -0.22)));
    float deckSh = smoothstep(mix(0.85, 1.60, uBloomOpen), 0.46, deckLotusD) * uBloomOpen;
    deck *= mix(1.0, mix(0.50, 0.30, uNight), deckSh * 0.84);
  }

  // 5. Razor-crisp Double Brushed Gold Metallic Bezel around the pond rim
  float bzDist = abs(dPill - 0.008);
  if (bzDist < 0.065) {
    vec2 gPos = vec2(clamp(p.x, -uHalfSpan, uHalfSpan), 0.0);
    vec2 outN = normalize(p - gPos + vec2(0.0001));
    float sheen = pow(max(0.0, abs(dot(outN, normalize(vec2(-0.55, 0.82))))), 1.4);
    float sheen2 = pow(max(0.0, abs(dot(outN, normalize(vec2(0.62, -0.78))))), 1.8);
    vec3 goldLight = vec3(1.22, 0.96, 0.54);
    vec3 goldMid = vec3(0.56, 0.40, 0.16);
    vec3 goldDark = vec3(0.18, 0.12, 0.06);
    vec3 metal = mix(goldMid, goldLight, clamp(sheen * 0.9 + sheen2 * 0.65, 0.0, 1.0));
    float groove = smoothstep(0.008, 0.020, abs(dPill - 0.012));
    metal = mix(goldDark, metal, mix(0.45, 1.0, groove));
    metal = mix(metal, mix(vec3(0.06, 0.05, 0.04), vec3(1.06, 0.80, 0.36), clamp(sheen * 0.85 + sheen2 * 0.55, 0.0, 1.0)), uNight * 0.76);
    float outerBezel = smoothstep(0.042, 0.026, abs(dPill - 0.010));
    deck = mix(deck, metal, outerBezel);
    float wire = exp(-pow(abs(dPill - 0.036) / 0.008, 2.0));
    deck += mix(vec3(0.65, 0.52, 0.28), vec3(0.45, 0.38, 0.24), uNight) * wire * 0.42;
  }

  vec3 col = toSrgb(aces(deck));
  fragColor = vec4(col, 1.0);
}
`;

// 3D Lotus Petal Shader — sculpted cupped petals with day pink-cream veins + night molten amber subsurface glow!
const PETAL_VERT = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec2 aUV; // x in [0..1] base->tip, y in [-1..1] edge->edge
layout(location = 1) in vec4 aInst0; // x = baseAngle, y = whorlNorm [0..1], z = lengthScale, w = widthScale
layout(location = 2) in vec4 aInst1; // x = tint, y = asym, z = seed, w = tiltBase

uniform vec2 uRes;
uniform float uSceneScale;
uniform float uTime;
uniform vec2 uLotusPos;
uniform float uBloomOpen; // 1 = open star bloom, 0 = closed upright lantern bud
uniform float uSpin;
uniform float uNight;
uniform vec2 uPointer;

out vec2 vUV;
out vec3 vNormal;
out vec3 vWorld;
out float vWhorl;
out float vTint;
out float vSeed;
out float vOpen;
out float vIsSepal;

// Computes a single petal surface point for accurate finite-difference normals
vec3 evalPetalPos(
  float u, float v, float baseAngle, float whorl, float lenS, float widS,
  float asym, float seed, float rollVar, float isSepal
) {
  float uCl = clamp(u, 0.0, 1.0);
  // Night bud: smooth plump rounded boat-shaped petals wrapping tightly upward & inward into a glowing dome!
  float sinUClosed = sin(pow(uCl, 0.66) * 3.14159265);
  float tipPinchClosed = 1.0 - pow(uCl, 2.8) * 0.62;
  float halfWClosed = (0.375 * widS) * pow(max(0.0001, sinUClosed), 0.48) * tipPinchClosed * 1.18;

  // Day bloom: botanical Nelumbo nucifera obovate spoon silhouette with plush rounded shoulders & gentle mucronate tip
  float obovate = sin(pow(uCl, 0.60) * 3.14159265);
  float upperFull = smoothstep(0.0, 0.40, uCl) * (1.0 - smoothstep(0.80, 1.0, uCl) * 0.14);
  float apexPinch = 1.0 - smoothstep(0.82, 1.0, uCl) * 0.62 - pow(uCl, 6.2) * 0.28;
  float edgeRuffle = 0.016 * sin(uCl * 11.0 + seed * 2.1) * abs(v) * smoothstep(0.28, 0.90, uCl);
  float halfWOpen = (0.485 * widS) * mix(0.92, 1.05, isSepal)
                  * pow(max(0.0001, obovate), 0.40) * mix(0.88, 1.06, upperFull) * apexPinch + edgeRuffle;

  // Staggered outer-to-inner bloom wave: inner petals unfold first, outer petals fold inward first!
  float wLag = (1.0 - whorl) * 0.24;
  float petalOpen = clamp((uBloomOpen - wLag * 0.55) / (1.0 - wLag * 0.55), 0.0, 1.0);
  petalOpen = petalOpen * petalOpen * (3.0 - 2.0 * petalOpen);

  float halfW = mix(halfWClosed, halfWOpen, petalOpen);

  // Petal dimensions: lush overlapping curved petals by day; extra outer sepal collar hides neatly beneath night bud
  float sepalHideNight = mix(1.0, 0.001, isSepal * (1.0 - smoothstep(0.06, 0.45, uBloomOpen)));
  float lengthOpen = mix(0.82, 1.24, 1.0 - whorl) * lenS * mix(1.0, 1.08, isSepal);
  float lengthClosed = mix(0.72, 0.88, 1.0 - whorl) * (0.94 + 0.06 * lenS);
  float pLen = mix(lengthClosed, lengthOpen, petalOpen) * sepalHideNight;

  // Elevation tilt angle: 0 = flat horizontal, PI/2 = straight upright
  float openTiltBase = mix(0.10, 0.76, whorl) + mix(0.0, -0.06, isSepal);
  float openTilt = openTiltBase + rollVar * 0.08 + 0.032 * sin(uTime * 1.05 + seed);
  float closedTilt = mix(1.08, 1.44, whorl);
  float tilt = mix(closedTilt, openTilt, petalOpen);

  // Along-petal arch curvature: graceful relaxed spoon by day, tight inward dome curl at night!
  float curlOpen = mix(0.18, 0.48, whorl) * pow(uCl, 1.48)
                 - (1.0 - whorl) * 0.22 * pow(smoothstep(0.60, 1.0, uCl), 1.6);
  float curlClosed = mix(1.52, 1.88, whorl) * pow(uCl, 1.48);
  float curl = mix(curlClosed, curlOpen, petalOpen);

  // Cupped spoon cross-section (deep concave bowl when curled into night lantern bud!)
  float cupProfileOpen = sin(uCl * 3.14159265) * (1.0 - 0.32 * uCl);
  float cupProfileClosed = sin(uCl * 3.14159265);
  float cupDepthOpen = mix(0.135, 0.175, whorl) * max(0.0, cupProfileOpen);
  float cupDepthClosed = 0.26 * max(0.0, cupProfileClosed);
  float cup = mix(cupDepthClosed, cupDepthOpen, petalOpen) * (v * v);

  // Delicate margin wave along open petal edges + subtle midrib keel
  float marginWave = petalOpen * 0.024 * sin(uCl * 9.5 + v * 2.2 + seed * 1.7) * (v * v) * smoothstep(0.25, 0.95, uCl);
  float keel = mix(0.012 * cos(v * 9.0) * sinUClosed, -0.016 * exp(-v * v * 12.0) * sin(uCl * 3.14159265) + 0.008 * cos(v * 14.0) * obovate, petalOpen);

  float rBase = mix(mix(0.30, 0.14, whorl), mix(0.24, 0.14, whorl), petalOpen);
  float theta = tilt + curl;
  float rAlong = rBase + pLen * (uCl - 0.03 * uCl * uCl) * cos(tilt + curl * 0.56);
  float zBaseOpen = 0.03 + whorl * 0.135 - isSepal * 0.045;
  float zBaseClosed = 0.08 + whorl * 0.095;
  float zAlong = mix(zBaseClosed, zBaseOpen, petalOpen) + pLen * uCl * sin(tilt + curl * 0.50) + cup + marginWave + keel;

  // Closed lantern bud draws tips smoothly inward around the glowing crown aperture!
  float inwardPull = (1.0 - petalOpen) * pow(uCl, 1.45) * mix(0.52, 0.34, whorl);
  rAlong = max(0.04 + (1.0 - whorl) * 0.04, rAlong - inwardPull);

  // Gentle organic asymmetry + subtle roll twist per petal in open Day bloom
  float yLat = v * halfW + asym * mix(sinUClosed, obovate, petalOpen) * 0.045;
  float twist = petalOpen * rollVar * 0.16 * uCl;
  float zTwist = yLat * twist;

  float ca = cos(baseAngle), sa = sin(baseAngle);
  return vec3(
    rAlong * ca - yLat * sa,
    rAlong * sa + yLat * ca,
    zAlong + zTwist
  );
}

void main() {
  float u = aUV.x;
  float v = aUV.y;
  float baseAngle = aInst0.x + uSpin;
  float whorl = aInst0.y; // 0 = outermost, 1 = innermost
  float lenS = aInst0.z;
  float widS = aInst0.w;
  float tint = aInst1.x;
  float asym = aInst1.y;
  float seed = aInst1.z;
  // Pack sepal flag cleanly in tiltBase > 0.5 (extra outer collar hidden neatly at night)
  float isSepal = step(0.5, aInst1.w);
  float rollVar = isSepal > 0.5 ? (aInst1.w - 1.0) : aInst1.w;

  // Hide outer sepal collar completely when closed at night to preserve dark-mode bud silhouette
  if (isSepal > 0.5 && uBloomOpen < 0.08) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  vec3 pos = evalPetalPos(u, v, baseAngle, whorl, lenS, widS, asym, seed, rollVar, isSepal);

  // Accurate finite-difference normal capturing real spoon cupping, curls & ruffled margins!
  float du = 0.015;
  float dv = 0.03;
  vec3 posU = evalPetalPos(min(1.0, u + du), v, baseAngle, whorl, lenS, widS, asym, seed, rollVar, isSepal);
  vec3 posV = evalPetalPos(u, clamp(v + dv, -1.0, 1.0), baseAngle, whorl, lenS, widS, asym, seed, rollVar, isSepal);
  vec3 tU = posU - pos;
  vec3 tV = posV - pos;
  vec3 nrm = normalize(cross(tU, tV) + vec3(0.0, 0.0, 0.0001));
  if (nrm.z < 0.0) nrm = -nrm;

  // Gentle subtle tilt tracking cursor
  pos.x += (uPointer.x - 0.5) * pos.z * 0.06;
  pos.y -= (uPointer.y - 0.5) * pos.z * 0.06;

  vec3 world = vec3(pos.xy + uLotusPos, pos.z);
  float eye = 14.0;
  float persp = eye / max(1.0, eye - world.z);
  vec2 screenPx = world.xy * uSceneScale * persp;
  vec2 ndc = screenPx / (uRes * 0.5);
  float depthZ = clamp(0.85 - world.z * 0.42, 0.02, 0.96);

  gl_Position = vec4(ndc, depthZ, 1.0);
  vUV = aUV;
  vNormal = nrm;
  vWorld = world;
  vWhorl = whorl;
  vTint = tint;
  vSeed = seed;
  vOpen = uBloomOpen;
  vIsSepal = isSepal;
}
`;

const PETAL_FRAG = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUV;
in vec3 vNormal;
in vec3 vWorld;
in float vWhorl;
in float vTint;
in float vSeed;
in float vOpen;
in float vIsSepal;

out vec4 fragColor;

uniform float uNight;
uniform float uLanternGlow;
uniform vec2 uLotusPos;
uniform float uTime;

${ACES_GLSL}

void main() {
  float u = vUV.x;
  float v = vUV.y;
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(vec3(0.0, 0.0, 1.0));
  vec3 L = normalize(vec3(-0.46, 0.58, 0.78));

  // Branching curved longitudinal raised veins + ultra-fine silk cross-striations
  float vFan = v * (1.0 - 0.30 * u) * (1.0 + 0.14 * sin(u * 3.14159));
  float veinMain = pow(sin(vFan * 28.0 + sin(u * 6.0) * 0.18) * 0.5 + 0.5, 4.0);
  float veinSub = pow(sin(vFan * 58.0 - u * 1.4) * 0.5 + 0.5, 5.0) * 0.42;
  float veins = (veinMain + veinSub) * smoothstep(0.02, 0.20, u) * (1.0 - u * 0.18);
  float microSilk = sin(u * 135.0 + v * 12.0) * 0.5 + 0.5;
  float centerKeel = exp(-v * v * 28.0) * smoothstep(0.04, 0.35, u);

  // Subtle normal perturbation along raised longitudinal veins for authentic satin petal sheen!
  vec3 dVein = normalize(vec3(cos(vFan * 28.0) * 0.09, sin(u * 18.0) * 0.02, 1.0));
  vec3 Nd = normalize(N + (dVein - vec3(0.0, 0.0, 1.0)) * (0.45 * (1.0 - uNight)));

  // ---- DAY COLOR: rich photographic Nelumbo nucifera buttercream base -> lush sakura blush -> velvety carmine-rose tips ----
  vec3 buttercream = vec3(1.0, 0.94, 0.82);
  vec3 innerBlush = vec3(0.96, 0.56, 0.66);
  vec3 midBlush = mix(vec3(0.84, 0.16, 0.36), innerBlush, pow(vWhorl, 0.88));
  vec3 tipRose = mix(vec3(0.48, 0.025, 0.14), vec3(0.72, 0.075, 0.25), vTint * 0.8 + 0.12);

  // Outermost guard sepals carry a whisper of translucent celadon-sage near their base!
  vec3 baseCol = mix(buttercream, vec3(0.82, 0.88, 0.64), vIsSepal * (1.0 - smoothstep(0.0, 0.52, u)) * 0.68);
  float blushStart = mix(0.08, 0.44, vWhorl);
  float tipStart = mix(0.40, 0.72, vWhorl);
  float midGrad = smoothstep(0.04, blushStart + 0.24, u);
  float tipGrad = smoothstep(tipStart, 0.96, u);
  vec3 dayAlbedo = mix(baseCol, midBlush, midGrad);
  dayAlbedo = mix(dayAlbedo, tipRose, tipGrad * mix(0.96, 0.74, vWhorl));

  // Soft blush halo feathering along curved lateral edges
  float rimFeather = smoothstep(0.62, 1.0, abs(v)) * smoothstep(0.18, 0.90, u);
  dayAlbedo = mix(dayAlbedo, mix(tipRose, vec3(0.96, 0.66, 0.74), 0.32), rimFeather * 0.42);

  // Delicate translucent sunlit edge hairline
  float edgeGlow = smoothstep(0.88, 1.0, abs(v)) * smoothstep(0.12, 0.85, u);
  dayAlbedo = mix(dayAlbedo, vec3(1.0, 0.85, 0.88), edgeGlow * 0.22);

  // Botanical vein tint (deeper rose capillaries inside translucent blush + cream highlights along keel)
  vec3 veinTint = mix(vec3(0.56, 0.08, 0.22), vec3(0.90, 0.48, 0.58), vWhorl * 0.55);
  dayAlbedo = mix(dayAlbedo, veinTint, veins * 0.34 * smoothstep(0.08, 0.52, u));
  dayAlbedo = mix(dayAlbedo, mix(buttercream, vec3(1.0, 0.78, 0.82), u * 0.65), centerKeel * 0.18);
  dayAlbedo *= 0.96 + 0.05 * microSilk;

  // Sculptural studio lighting + DEEP warm-burgundy inter-petal crevice AO + yellow stamen bounce!
  float ndl = max(0.0, dot(Nd, L));
  float wrap = clamp((dot(Nd, L) + 0.36) / 1.36, 0.0, 1.0);
  // Stronger sculpted contact AO tucked under overlapping whorls
  float baseAO = mix(0.18, 1.04, smoothstep(0.0, 0.64, u));
  float whorlAO = mix(0.60, 1.04, vWhorl) * mix(1.0, 0.82, vIsSepal);
  // Subtle lateral overlap darkening along the tucked side of adjacent petals
  float sideTuck = mix(0.68, 1.0, smoothstep(-0.98, -0.28, v));
  // Soft inner-bowl shadow cast lower-right beneath the yellow seed pod
  float podDist = length(vWorld.xy - (uLotusPos + vec2(0.09, -0.11)));
  float podSh = smoothstep(0.66, 0.22, podDist) * smoothstep(0.45, 1.0, vWhorl);
  float ao = baseAO * whorlAO * sideTuck * mix(1.0, 0.48, podSh * 0.78);

  // Warm buttery golden bounce light from the yellow stamen crown onto inner creamy petal walls!
  float coreBounce = exp(-length(vWorld.xy - uLotusPos) * 2.5) * smoothstep(0.42, 1.0, vWhorl) * (1.0 - smoothstep(0.50, 0.95, u));
  // Satin specular ridge catching curved raised veins
  float specBroad = pow(max(0.0, dot(Nd, normalize(L + V))), 18.0) * 0.12;
  float specSharp = pow(max(0.0, dot(Nd, normalize(L + V))), 48.0) * 0.20;
  float fres = pow(1.0 - max(0.0, dot(Nd, V)), 2.8) * 0.18;
  // Soft backlit velvety translucency through thin pink petal tissue
  float sss = pow(1.0 - abs(v) * 0.75, 1.4) * smoothstep(0.18, 0.90, u) * 0.24;

  vec3 shadowTint = mix(vec3(0.36, 0.08, 0.16), vec3(0.68, 0.48, 0.46), vWhorl * 0.5);
  vec3 lightCol = mix(shadowTint, vec3(1.02, 0.96, 0.92), wrap);
  vec3 dayLit = dayAlbedo * (0.22 + 0.80 * lightCol + 0.22 * ndl) * ao
              + vec3(1.0, 0.80, 0.24) * coreBounce * 0.26
              + vec3(1.0, 0.95, 0.90) * (specBroad + specSharp + fres * 0.30)
              + vec3(0.92, 0.16, 0.36) * sss * (1.0 - vWhorl * 0.35);

  // Clean refracting spherical morning water dewdrops on open outer/mid petals
  if (vOpen > 0.35 && vWhorl < 0.82 && fract(vSeed * 3.7) > 0.32) {
    vec2 dropC = vec2(0.38 + fract(vSeed * 7.1) * 0.38, (fract(vSeed * 5.3) - 0.5) * 1.06);
    vec2 dRel = (vUV - dropC) * vec2(1.0, 0.52);
    float dDrop = length(dRel);
    float dR = 0.062 + fract(vSeed * 11.3) * 0.046;
    if (dDrop < dR * 1.50) {
      // Soft offset contact shadow down-right beneath droplet
      float sh = smoothstep(dR * 1.45, dR * 0.35, length((vUV - (dropC + vec2(-0.026, 0.036))) * vec2(1.0, 0.52)));
      dayLit *= mix(1.0, 0.48, sh * vOpen);
      float bead = smoothstep(dR, dR * 0.80, dDrop);
      float dN = clamp(dDrop / dR, 0.0, 1.0);
      // Warm caustic lens glow gathered inside the bottom-right side of the bead
      float caustic = smoothstep(dR * 0.88, dR * 0.12, length((vUV - (dropC + vec2(-0.018, 0.020))) * vec2(1.0, 0.52)));
      float meniscus = smoothstep(0.62, 0.96, dN) * bead;
      float hSpec = smoothstep(dR * 0.24, 0.0, length((vUV - (dropC + vec2(0.022, -0.022))) * vec2(1.0, 0.52)));
      float hSpec2 = smoothstep(dR * 0.14, 0.0, length((vUV - (dropC + vec2(-0.018, 0.020))) * vec2(1.0, 0.52))) * 0.45;
      vec3 glass = dayLit * mix(0.84, 1.24, caustic) + vec3(0.18, 0.12, 0.14) * caustic;
      glass = mix(glass, dayLit * 0.62 + vec3(0.32, 0.22, 0.26), meniscus * 0.52);
      glass += vec3(2.9, 2.9, 3.0) * (hSpec + hSpec2);
      dayLit = mix(dayLit, glass, bead * 0.94 * vOpen);
    }
  }

  // ---- NIGHT LANTERN: rich coral-pink velvety closed bud glowing amber-gold STRICTLY inside center crown! ----
  vec3 corePos = vec3(uLotusPos.x, uLotusPos.y, 0.62);
  float distCore = length(vWorld - corePos);
  float flicker = 0.94 + 0.06 * sin(uTime * 2.6 + vSeed * 5.0);
  // Focused molten golden-amber core light radiating from inside the crown aperture
  float innerGlow = exp(-distCore * 3.6) * (0.45 + 0.55 * vWhorl) * flicker * uLanternGlow;
  float tipCatch = pow(u, 2.2) * mix(0.12, 0.42, vWhorl) * uLanternGlow;

  // Rich saturated rose-plum base -> warm coral-salmon belly (NEVER blown-out flat white!)
  vec3 nightBase = mix(vec3(0.22, 0.035, 0.085), vec3(0.76, 0.16, 0.24), smoothstep(0.12, 0.85, u));
  nightBase = mix(nightBase, vec3(0.92, 0.34, 0.32), smoothstep(0.45, 0.98, u) * vWhorl);
  // Soft warm coral-amber subsurface scattering strongest near upper inner crown
  vec3 sssLantern = mix(vec3(0.95, 0.26, 0.20), vec3(1.55, 0.88, 0.22), clamp(innerGlow * 1.45, 0.0, 1.0));
  vec3 nightLit = nightBase * (0.32 + 0.58 * wrap) * mix(0.68, 1.02, smoothstep(0.0, 0.55, u))
                + sssLantern * (innerGlow * 0.72 + tipCatch * 0.36);
  // Soft golden edge rim catching internal firelight between overlapping petals
  float seamRim = smoothstep(0.76, 1.0, abs(v)) * smoothstep(0.25, 0.95, u);
  nightLit += vec3(0.95, 0.42, 0.16) * seamRim * 0.24 * uLanternGlow;
  // Soft cool moonlit rim on outer-right base petals
  nightLit += vec3(0.14, 0.28, 0.52) * fres * max(0.0, dot(N, vec3(0.7, 0.2, 0.7))) * 0.55;
  // Darker deep plum base shadow grounding bud on dark water
  nightLit *= mix(0.38, 1.02, smoothstep(0.0, 0.48, u));

  vec3 col = toSrgb(aces(mix(dayLit, nightLit, uNight)));
  fragColor = vec4(col, 1.0);
}
`;

// 3D Center Seed Pod + Golden Stamen Crown Shader
const CORE_VERT = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos; // quad [-1..1]
uniform vec2 uRes;
uniform float uSceneScale;
uniform vec2 uLotusPos;
uniform float uBloomOpen;

out vec2 vLocal;

void main() {
  float r = mix(0.20, 0.38, uBloomOpen);
  vec3 world = vec3(uLotusPos + aPos * r, mix(0.68, 0.56, uBloomOpen));
  float eye = 14.0;
  float persp = eye / max(1.0, eye - world.z);
  vec2 ndc = (world.xy * uSceneScale * persp) / (uRes * 0.5);
  // When closed at night, nestle core behind curled outer crown tips so ember glows softly from inside!
  gl_Position = vec4(ndc, mix(0.55, 0.14, uBloomOpen), 1.0);
  vLocal = aPos;
}
`;

const CORE_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vLocal;
out vec4 fragColor;

uniform float uNight;
uniform float uLanternGlow;
uniform float uTime;

${ACES_GLSL}

void main() {
  float r = length(vLocal);
  if (r > 1.0) discard;

  float a = atan(vLocal.y, vLocal.x);
  vec3 col = vec3(0.0);
  float alpha = 0.0;

  // Flat-topped yellow-chartreuse lotus seed pod center
  float podR = 0.46;
  if (r < podR) {
    float pN = r / podR;
    // Soft upper-left 3D dome shading for Day seed pod
    vec2 pn = vLocal / podR;
    float pZ = sqrt(max(0.0, 1.0 - dot(pn, pn) * 0.65));
    vec3 pNorm = normalize(vec3(pn * 0.55, pZ));
    float podLit = 0.58 + 0.52 * max(0.0, dot(pNorm, normalize(vec3(-0.45, 0.56, 0.70))));
    vec3 dayPod = mix(vec3(1.10, 0.96, 0.22), vec3(0.76, 0.58, 0.08), pN * pN) * podLit;
    vec3 nightPod = mix(vec3(1.22, 0.98, 0.12), vec3(0.84, 0.54, 0.05), pN * pN);
    vec3 podCol = mix(dayPod, nightPod, uNight);

    // Subtle organic cellular texture on flat receptacle top
    float cell = 0.94 + 0.08 * sin(vLocal.x * 58.0) * cos(vLocal.y * 58.0);
    podCol *= mix(cell, 1.0, uNight);

    // Concentric rings of dark amber recessed seed pores cradling glossy young green-gold seed nubs!
    float pores = 0.0;
    float nubs = 0.0;
    float d0 = length(vLocal);
    pores = max(pores, smoothstep(0.105, 0.046, d0));
    nubs = max(nubs, smoothstep(0.042, 0.015, length(vLocal - vec2(-0.008, 0.010))));
    for (int i = 0; i < 6; i++) {
      float ang = float(i) * 1.0471975;
      vec2 pc = vec2(cos(ang), sin(ang)) * 0.175;
      pores = max(pores, smoothstep(0.082, 0.036, length(vLocal - pc)));
      nubs = max(nubs, smoothstep(0.032, 0.010, length(vLocal - (pc + vec2(-0.007, 0.009)))));
    }
    for (int i = 0; i < 12; i++) {
      float ang = float(i) * 0.5235988 + 0.15;
      vec2 pc = vec2(cos(ang), sin(ang)) * 0.335;
      pores = max(pores, smoothstep(0.072, 0.030, length(vLocal - pc)));
      nubs = max(nubs, smoothstep(0.026, 0.008, length(vLocal - (pc + vec2(-0.006, 0.008)))));
    }
    podCol = mix(podCol, vec3(0.28, 0.16, 0.03), pores * 0.90);
    // Young glossy pale olive-gold seed nubs peeking inside Day pores
    podCol = mix(podCol, vec3(0.76, 0.84, 0.24), nubs * 0.78 * (1.0 - uNight));
    col = podCol;
    alpha = 1.0;
  }

  // Lush delicate curved golden filaments + plump elongated amber-orange anther caps!
  if (r >= podR * 0.86 && r <= 1.0) {
    float stMask = 0.0;
    float tipHighlight = 0.0;

    // Arching curved golden filaments radiating outward (Day refinement)
    float fRing = smoothstep(0.41, 0.48, r) * smoothstep(0.95, 0.56, r);
    float fCurve = sin((r - 0.44) * 9.5) * 0.08;
    float fWaveDay = pow(max(0.0, cos((a + fCurve) * 44.0)), 4.0);
    float fWaveNight = pow(max(0.0, cos(a * 38.0 + sin(r * 14.0) * 0.25)), 3.2);
    float fWave = mix(fWaveDay, fWaveNight, uNight);
    stMask = max(stMask, fRing * (mix(0.32, 0.45, uNight) + mix(0.68, 0.55, uNight) * fWave));

    // Inner & outer plump slightly elongated amber-orange anther caps with sunlit cream glints
    for (int j = 0; j < 26; j++) {
      float fj = float(j);
      float ang = fj * 0.24166 + 0.08;
      float rr = 0.61 + 0.045 * sin(fj * 3.7);
      vec2 dir = vec2(cos(ang), sin(ang));
      vec2 bp = dir * rr;
      vec2 rel = vLocal - bp;
      float ax = dot(rel, dir) * 0.72;
      float ay = dot(rel, vec2(-dir.y, dir.x)) * 1.15;
      float bd = mix(length(vec2(ax, ay)), length(rel), uNight);
      float b = smoothstep(0.056, 0.022, bd);
      stMask = max(stMask, b);
      float capSpec = smoothstep(0.028, 0.004, length(rel - vec2(-0.012, 0.014)));
      tipHighlight = max(tipHighlight, b * 0.78 + capSpec * 0.45 * (1.0 - uNight));
    }
    for (int j = 0; j < 36; j++) {
      float fj = float(j);
      float ang = fj * 0.17453 + 0.04;
      float rr = 0.79 + 0.072 * cos(fj * 5.3);
      vec2 dir = vec2(cos(ang), sin(ang));
      vec2 bp = dir * rr;
      vec2 rel = vLocal - bp;
      float ax = dot(rel, dir) * 0.68;
      float ay = dot(rel, vec2(-dir.y, dir.x)) * 1.18;
      float bd = mix(length(vec2(ax, ay)), length(rel), uNight);
      float b = smoothstep(0.054, 0.020, bd);
      stMask = max(stMask, b);
      float capSpec = smoothstep(0.026, 0.004, length(rel - vec2(-0.011, 0.013)));
      tipHighlight = max(tipHighlight, b * 0.90 + capSpec * 0.50 * (1.0 - uNight));
    }
    vec3 baseStCol = mix(vec3(0.84, 0.34, 0.02), vec3(1.24, 0.76, 0.08), smoothstep(0.44, 0.88, r));
    vec3 beadCol = mix(vec3(0.96, 0.48, 0.04), vec3(1.36, 0.95, 0.24), clamp(tipHighlight, 0.0, 1.0));
    vec3 stCol = mix(baseStCol, beadCol, clamp(tipHighlight, 0.0, 1.0));
    // Soft warm cup shadow right below seed pod rim in Day mode
    float innerRimSh = smoothstep(0.45, 0.58, r);
    stCol *= mix(mix(0.68, 1.0, innerRimSh), 1.0, uNight);

    if (r >= podR) {
      col = stCol;
      alpha = clamp(stMask, 0.0, 1.0);
    } else {
      col = mix(col, stCol, clamp(stMask * 0.55, 0.0, 1.0));
    }
  }

  // Incandescent warm lantern flame glow inside the open night bud crown
  float flicker = 0.94 + 0.06 * sin(uTime * 3.1);
  float nightBoost = mix(1.0, 2.2 * flicker, uLanternGlow);
  col *= nightBoost;
  if (uNight > 0.02) {
    col += vec3(1.6, 0.95, 0.28) * exp(-r * r * 3.2) * 0.65 * uLanternGlow;
  }

  if (alpha < 0.02) discard;
  fragColor = vec4(toSrgb(aces(col)), alpha);
}
`;

// HDR Spark Vortex & Night Fireflies Shader
const SPARK_VERT = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos; // quad [-1..1]
layout(location = 1) in vec4 aInst0; // x = homeX, y = homeY, z = orbitAngle, w = orbitRx
layout(location = 2) in vec4 aInst1; // x = orbitRy, y = speed, z = radius, w = phase

uniform vec2 uRes;
uniform float uTime;
uniform float uSwirl;
uniform float uFirefly;
uniform float uProgress;
uniform float uDir; // +1 toNight, -1 toDay
uniform float uSceneScale;

out vec2 vQuad;
out float vAlpha;
out float vWarmth;
out float vStreak;

void main() {
  float homeX = aInst0.x;
  float homeY = aInst0.y;
  float orbA = aInst0.z;
  float rx = aInst0.w;
  float ry = aInst1.x;
  float spd = aInst1.y;
  float rad = aInst1.z;
  float phase = aInst1.w;

  float pulse = 0.62 + 0.38 * sin(uTime * 2.5 + phase);
  vec2 ffPos = (vec2(homeX, homeY) - 0.5) * uRes;
  ffPos += vec2(sin(uTime * 0.42 + phase), cos(uTime * 0.36 + phase * 1.3)) * 18.0;

  float ang = orbA + uProgress * 4.6 * spd * uDir;
  vec2 swPos = vec2(cos(ang) * rx * uSceneScale * 2.8, sin(ang) * ry * uSceneScale * 1.9);

  float blendSwirl = smoothstep(0.05, 0.35, uSwirl);
  vec2 center = mix(ffPos, swPos, blendSwirl);

  float alpha = max(uFirefly * pulse * 0.92, uSwirl * pulse * 1.15);
  float sizePx = rad * mix(2.2, 1.45, blendSwirl) * (uRes.y / 540.0);
  // Subtle tangential stretch when swirling mid-flight
  float streak = 1.0 + blendSwirl * uSwirl * 2.8;
  vec2 tangent = normalize(vec2(-sin(ang), cos(ang)) + vec2(0.0001));
  vec2 perp = vec2(-tangent.y, tangent.x);

  vec2 offset = mix(
    aPos * sizePx,
    tangent * (aPos.x * sizePx * streak) + perp * (aPos.y * sizePx * 0.55),
    blendSwirl
  );

  vec2 ndc = (center + offset) / (uRes * 0.5);
  gl_Position = vec4(ndc, 0.01, 1.0);
  vQuad = aPos;
  vAlpha = alpha;
  vWarmth = fract(phase * 3.17);
  vStreak = blendSwirl * uSwirl;
}
`;

const SPARK_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vQuad;
in float vAlpha;
in float vWarmth;
in float vStreak;
out vec4 fragColor;

void main() {
  float d = length(vQuad);
  if (d > 1.0 || vAlpha < 0.005) discard;
  float core = exp(-d * d * mix(5.5, 4.2, vStreak));
  float halo = exp(-d * d * 2.2) * 0.45;
  vec3 c = mix(vec3(1.0, 0.62, 0.18), vec3(1.0, 0.92, 0.58), vWarmth * 0.65 + core * 0.35);
  fragColor = vec4(c * (core * 1.4 + halo) * vAlpha, clamp((core + halo) * vAlpha, 0.0, 1.0));
}
`;

// ---------------------------------------------------------------------------
// Geometry & WebGL Helpers
// ---------------------------------------------------------------------------

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error(`Lotus GL shader error: ${info}`);
  }
  return s;
}

function linkProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const p = gl.createProgram()!;
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(p);
    gl.deleteProgram(p);
    throw new Error(`Lotus GL link error: ${info}`);
  }
  return p;
}

function buildPetalGrid(uSegs = 22, vSegs = 12): { verts: Float32Array; indices: Uint16Array } {
  const verts: number[] = [];
  for (let i = 0; i <= uSegs; i++) {
    const u = i / uSegs;
    for (let j = 0; j <= vSegs; j++) {
      const v = (j / vSegs) * 2 - 1;
      verts.push(u, v);
    }
  }
  const indices: number[] = [];
  const stride = vSegs + 1;
  for (let i = 0; i < uSegs; i++) {
    for (let j = 0; j < vSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  return { verts: new Float32Array(verts), indices: new Uint16Array(indices) };
}

function buildPetalInstances(): { data: Float32Array; count: number } {
  // 4 core staggered whorls (48 petals — shared with Night lantern bud) + 12 outer guard sepals (Day only -> 60 total!)
  const tiers = [
    { whorl: 0.0, count: 12, offset: 0.22, lenMin: 1.00, lenMax: 1.10, widMin: 1.00, widMax: 1.10, isSepal: true },
    { whorl: 0.0, count: 12, offset: 0.08, lenMin: 0.98, lenMax: 1.08, widMin: 0.98, widMax: 1.08, isSepal: false },
    { whorl: 0.34, count: 13, offset: 0.34, lenMin: 0.90, lenMax: 1.01, widMin: 0.94, widMax: 1.04, isSepal: false },
    { whorl: 0.67, count: 12, offset: 0.19, lenMin: 0.80, lenMax: 0.90, widMin: 0.86, widMax: 0.96, isSepal: false },
    { whorl: 1.0, count: 11, offset: 0.45, lenMin: 0.68, lenMax: 0.78, widMin: 0.80, widMax: 0.90, isSepal: false },
  ];
  const rows: number[] = [];
  let idx = 0;
  for (const t of tiers) {
    for (let i = 0; i < t.count; i++) {
      const h1 = hash(idx * 3.17 + 14.2);
      const h2 = hash(idx * 7.53 + 42.8);
      const h3 = hash(idx * 5.91 + 98.1);
      const h4 = hash(idx * 11.13 + 7.4);
      const h5 = hash(idx * 8.47 + 29.6);
      const angle = t.offset + (i / t.count) * TAU + (h1 - 0.5) * 0.09;
      const rollVar = (h5 - 0.5) * 0.72;
      // Encode sepal flag cleanly as >= 0.5 offset in aInst1.w (1.0 + rollVar)
      const packedW = t.isSepal ? 1.0 + rollVar : rollVar * 0.6;
      rows.push(
        angle,
        t.whorl,
        mix(t.lenMin, t.lenMax, h2),
        mix(t.widMin, t.widMax, h3),
        h1,
        (h4 - 0.5) * 1.0,
        idx * 1.37 + 4.1,
        packedW
      );
      idx++;
    }
  }
  return { data: new Float32Array(rows), count: idx };
}

function buildSparkInstances(count = 88): Float32Array {
  const rows: number[] = [];
  const cols = 11;
  const rowsN = Math.ceil(count / cols);
  for (let i = 0; i < count; i++) {
    const h1 = hash(i * 4.71 + 19.3);
    const h2 = hash(i * 8.23 + 63.1);
    const h3 = hash(i * 2.39 + 112.7);
    const h4 = hash(i * 9.87 + 31.9);
    const h5 = hash(i * 6.13 + 77.5);
    const cx = i % cols;
    const cy = Math.floor(i / cols);
    const homeX = clamp((cx + 0.12 + h1 * 0.76) / cols, 0.03, 0.97);
    const homeY = clamp((cy + 0.14 + h2 * 0.72) / rowsN, 0.04, 0.96);
    rows.push(
      homeX,
      homeY,
      h1 * TAU,
      mix(0.32, 1.35, Math.pow(h3, 0.78)),
      mix(0.45, 1.65, Math.pow(h4, 0.8)),
      mix(0.75, 1.65, h5) * (i % 5 === 0 ? -0.55 : 1),
      mix(2.2, 6.2, Math.pow(h2, 1.2)),
      h3 * TAU
    );
  }
  return new Float32Array(rows);
}

// ---------------------------------------------------------------------------
// Public Engine Factory
// ---------------------------------------------------------------------------

export function createLotusPondGL(
  canvas: HTMLCanvasElement,
  options: LotusPondGLOptions
): LotusPondGL | null {
  const gl = canvas.getContext('webgl2', {
    antialias: true,
    alpha: false,
    depth: true,
    premultipliedAlpha: false,
    powerPreference: 'high-performance',
  });
  if (!gl) return null;

  // Detect software WebGL (SwiftShader / llvmpipe) to pace ambient frames cleanly without starving compositor
  let isSoftwareGl = false;
  try {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const rStr = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
      isSoftwareGl = /swiftshader|llvmpipe|software/i.test(rStr);
    }
  } catch {
    isSoftwareGl = false;
  }

  let bgProg: WebGLProgram;
  let petalProg: WebGLProgram;
  let coreProg: WebGLProgram;
  let sparkProg: WebGLProgram;
  try {
    bgProg = linkProgram(gl, BG_VERT, BG_FRAG);
    petalProg = linkProgram(gl, PETAL_VERT, PETAL_FRAG);
    coreProg = linkProgram(gl, CORE_VERT, CORE_FRAG);
    sparkProg = linkProgram(gl, SPARK_VERT, SPARK_FRAG);
  } catch (err) {
    console.error(err);
    return null;
  }

  // Uniform locations
  const bgU = {
    res: gl.getUniformLocation(bgProg, 'uRes'),
    time: gl.getUniformLocation(bgProg, 'uTime'),
    night: gl.getUniformLocation(bgProg, 'uNight'),
    rose: gl.getUniformLocation(bgProg, 'uRose'),
    moonAlpha: gl.getUniformLocation(bgProg, 'uMoonAlpha'),
    lanternGlow: gl.getUniformLocation(bgProg, 'uLanternGlow'),
    bloomOpen: gl.getUniformLocation(bgProg, 'uBloomOpen'),
    lotusPos: gl.getUniformLocation(bgProg, 'uLotusPos'),
    slideVel: gl.getUniformLocation(bgProg, 'uSlideVel'),
    ripples: gl.getUniformLocation(bgProg, 'uRipples[0]'),
    rippleData: gl.getUniformLocation(bgProg, 'uRippleData[0]'),
    halfSpan: gl.getUniformLocation(bgProg, 'uHalfSpan'),
    sceneScale: gl.getUniformLocation(bgProg, 'uSceneScale'),
  };

  const pU = {
    res: gl.getUniformLocation(petalProg, 'uRes'),
    sceneScale: gl.getUniformLocation(petalProg, 'uSceneScale'),
    time: gl.getUniformLocation(petalProg, 'uTime'),
    lotusPos: gl.getUniformLocation(petalProg, 'uLotusPos'),
    bloomOpen: gl.getUniformLocation(petalProg, 'uBloomOpen'),
    spin: gl.getUniformLocation(petalProg, 'uSpin'),
    night: gl.getUniformLocation(petalProg, 'uNight'),
    lanternGlow: gl.getUniformLocation(petalProg, 'uLanternGlow'),
    pointer: gl.getUniformLocation(petalProg, 'uPointer'),
  };

  const cU = {
    res: gl.getUniformLocation(coreProg, 'uRes'),
    sceneScale: gl.getUniformLocation(coreProg, 'uSceneScale'),
    lotusPos: gl.getUniformLocation(coreProg, 'uLotusPos'),
    bloomOpen: gl.getUniformLocation(coreProg, 'uBloomOpen'),
    night: gl.getUniformLocation(coreProg, 'uNight'),
    lanternGlow: gl.getUniformLocation(coreProg, 'uLanternGlow'),
    time: gl.getUniformLocation(coreProg, 'uTime'),
  };

  const sU = {
    res: gl.getUniformLocation(sparkProg, 'uRes'),
    time: gl.getUniformLocation(sparkProg, 'uTime'),
    swirl: gl.getUniformLocation(sparkProg, 'uSwirl'),
    firefly: gl.getUniformLocation(sparkProg, 'uFirefly'),
    progress: gl.getUniformLocation(sparkProg, 'uProgress'),
    dir: gl.getUniformLocation(sparkProg, 'uDir'),
    sceneScale: gl.getUniformLocation(sparkProg, 'uSceneScale'),
  };

  // VAOs & Buffers
  const bgVao = gl.createVertexArray()!;

  const petalGrid = buildPetalGrid(22, 12);
  const petalInst = buildPetalInstances();
  const petalVao = gl.createVertexArray()!;
  gl.bindVertexArray(petalVao);
  const petalVbo = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, petalVbo);
  gl.bufferData(gl.ARRAY_BUFFER, petalGrid.verts, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const petalIbo = gl.createBuffer()!;
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, petalIbo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, petalGrid.indices, gl.STATIC_DRAW);
  const petalInstVbo = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, petalInstVbo);
  gl.bufferData(gl.ARRAY_BUFFER, petalInst.data, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 0);
  gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16);
  gl.vertexAttribDivisor(2, 1);

  const quadVerts = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
  const quadVbo = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, quadVbo);
  gl.bufferData(gl.ARRAY_BUFFER, quadVerts, gl.STATIC_DRAW);

  const coreVao = gl.createVertexArray()!;
  gl.bindVertexArray(coreVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadVbo);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const sparkData = buildSparkInstances(88);
  const sparkVao = gl.createVertexArray()!;
  gl.bindVertexArray(sparkVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadVbo);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const sparkInstVbo = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, sparkInstVbo);
  gl.bufferData(gl.ARRAY_BUFFER, sparkData, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 0);
  gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16);
  gl.vertexAttribDivisor(2, 1);

  gl.bindVertexArray(null);

  // State
  const HALF_SPAN = 1.48; // pill total width = 2 * (1.48 + 1.0) = 4.96 => ~2.48:1 aspect matching reference!
  let isNight = options.initialNight;
  let direction: 'toNight' | 'toDay' = isNight ? 'toNight' : 'toDay';
  let transitioning = false;
  let elapsed = TRANSITION_SEC;
  let time = 0;
  let visible = false;
  let pointerX = 0.5;
  let pointerY = 0.5;
  let viewW = 960;
  let viewH = 540;
  let lastPhase = '';
  let lastAtmoCall = 0;
  let rafId = 0;
  let lastNow = performance.now();

  const ripples: Array<{ x: number; y: number; age: number; maxAge: number }> = [];
  let wakeAccum = 0;
  const pushRipple = (sx: number, sy: number) => {
    ripples.push({ x: sx, y: sy, age: 0, maxAge: 2.0 });
    if (ripples.length > 4) ripples.shift();
  };

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    viewW = Math.max(320, Math.round(rect.width * dpr));
    viewH = Math.max(180, Math.round(rect.height * dpr));
    if (canvas.width !== viewW || canvas.height !== viewH) {
      canvas.width = viewW;
      canvas.height = viewH;
    }
  };

  const obs = new ResizeObserver(resize);
  obs.observe(canvas);
  resize();

  const render = () => {
    const u = transitioning ? clamp(elapsed / TRANSITION_SEC, 0, 1) : 1;

    let slideT: number;
    let bloomOpen: number;
    let nightBlend: number;
    let twilightRose: number;
    let swirlSparks: number;
    let fireflyAlpha: number;
    let moonAlpha: number;
    let lanternGlow: number;
    let phaseLabel: string;

    if (direction === 'toNight') {
      slideT = smoother(clamp((u - 0.05) / 0.68, 0, 1));
      bloomOpen = 1 - smoother(clamp((u - 0.03) / 0.66, 0, 1));
      nightBlend = smoother(clamp((u - 0.08) / 0.76, 0, 1));
      twilightRose = Math.pow(Math.sin(clamp((u - 0.08) / 0.68, 0, 1) * Math.PI), 1.1);
      swirlSparks = Math.pow(Math.sin(clamp((u - 0.10) / 0.70, 0, 1) * Math.PI), 0.92);
      fireflyAlpha = smoother(clamp((u - 0.56) / 0.36, 0, 1));
      moonAlpha = smoother(clamp((u - 0.24) / 0.48, 0, 1));
      lanternGlow = smoother(clamp((u - 0.18) / 0.54, 0, 1));
      phaseLabel = u >= 0.92 ? 'Moonlit Lantern' : u >= 0.48 ? 'Twilight Folding' : u > 0.01 ? 'Golden Dusk' : 'Lotus Bloom';
    } else {
      slideT = 1 - smoother(clamp((u - 0.08) / 0.68, 0, 1));
      bloomOpen = smoother(clamp((u - 0.12) / 0.68, 0, 1));
      nightBlend = 1 - smoother(clamp((u - 0.12) / 0.72, 0, 1));
      twilightRose = Math.pow(Math.sin(clamp((u - 0.10) / 0.68, 0, 1) * Math.PI), 1.1);
      swirlSparks = Math.pow(Math.sin(clamp((u - 0.08) / 0.66, 0, 1) * Math.PI), 0.94);
      fireflyAlpha = 1 - smoother(clamp((u - 0.12) / 0.42, 0, 1));
      moonAlpha = 1 - smoother(clamp((u - 0.18) / 0.48, 0, 1));
      lanternGlow = 1 - smoother(clamp((u - 0.18) / 0.52, 0, 1));
      phaseLabel = u >= 0.92 ? 'Lotus Bloom' : u >= 0.42 ? 'Morning Unfurl' : u > 0.01 ? 'Dawn Ripples' : 'Moonlit Lantern';
    }

    if (phaseLabel !== lastPhase) {
      lastPhase = phaseLabel;
      options.onPhaseChange?.(phaseLabel);
    }
    const nowMs = performance.now();
    if (nowMs - lastAtmoCall > 60 || !transitioning) {
      lastAtmoCall = nowMs;
      options.onAtmosphere?.(nightBlend);
    }

    const sceneScale = Math.min(viewH * 0.255, viewW * 0.125);
    const lotusX = mix(HALF_SPAN * 0.94, -HALF_SPAN * 0.88, slideT);
    const arcSign = direction === 'toNight' ? 1 : -1;
    const buoyantArc = transitioning ? Math.sin(u * Math.PI) * 0.14 * arcSign : 0;
    const lotusY = Math.sin(time * 0.9) * 0.022 + buoyantArc;
    const spin = mix(-0.22, 0.04, bloomOpen) + Math.sin(time * 0.55) * 0.018 + (transitioning ? Math.sin(u * Math.PI) * 0.34 * arcSign : 0);

    const ripplePos = new Float32Array(8);
    const rippleDat = new Float32Array(8);
    for (let i = 0; i < 4; i++) {
      if (i < ripples.length) {
        ripplePos[i * 2] = ripples[i].x;
        ripplePos[i * 2 + 1] = ripples[i].y;
        rippleDat[i * 2] = ripples[i].age;
        rippleDat[i * 2 + 1] = ripples[i].maxAge;
      }
    }

    gl.viewport(0, 0, viewW, viewH);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 1. Fullscreen Deck, Canopy Shadows, Sculpted Basin, Animated Water, Moon & Lily Pads
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(bgProg);
    gl.uniform2f(bgU.res, viewW, viewH);
    gl.uniform1f(bgU.time, time);
    gl.uniform1f(bgU.night, nightBlend);
    gl.uniform1f(bgU.rose, twilightRose);
    gl.uniform1f(bgU.moonAlpha, moonAlpha);
    gl.uniform1f(bgU.lanternGlow, lanternGlow);
    gl.uniform1f(bgU.bloomOpen, bloomOpen);
    const slideVel = transitioning
      ? Math.sin(u * Math.PI) * (direction === 'toNight' ? -1.15 : 1.15)
      : 0;
    gl.uniform2f(bgU.lotusPos, lotusX, lotusY);
    gl.uniform1f(bgU.slideVel, slideVel);
    gl.uniform2fv(bgU.ripples, ripplePos);
    gl.uniform2fv(bgU.rippleData, rippleDat);
    gl.uniform1f(bgU.halfSpan, HALF_SPAN);
    gl.uniform1f(bgU.sceneScale, sceneScale);
    gl.bindVertexArray(bgVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 2. Real 3D 46-petal cupped & ribbed Lotus flower (or plump glowing closed lantern bud!)
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.useProgram(petalProg);
    gl.uniform2f(pU.res, viewW, viewH);
    gl.uniform1f(pU.sceneScale, sceneScale);
    gl.uniform1f(pU.time, time);
    gl.uniform2f(pU.lotusPos, lotusX, lotusY);
    gl.uniform1f(pU.bloomOpen, bloomOpen);
    gl.uniform1f(pU.spin, spin);
    gl.uniform1f(pU.night, nightBlend);
    gl.uniform1f(pU.lanternGlow, lanternGlow);
    gl.uniform2f(pU.pointer, pointerX, pointerY);
    gl.bindVertexArray(petalVao);
    gl.drawElementsInstanced(gl.TRIANGLES, petalGrid.indices.length, gl.UNSIGNED_SHORT, 0, petalInst.count);

    // 3. Seed Pod + Golden Stamen Crown peeking from center (visible brightly at day & through crown at night!)
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.useProgram(coreProg);
    gl.uniform2f(cU.res, viewW, viewH);
    gl.uniform1f(cU.sceneScale, sceneScale);
    gl.uniform2f(cU.lotusPos, lotusX, lotusY);
    gl.uniform1f(cU.bloomOpen, bloomOpen);
    gl.uniform1f(cU.night, nightBlend);
    gl.uniform1f(cU.lanternGlow, lanternGlow);
    gl.uniform1f(cU.time, time);
    gl.bindVertexArray(coreVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // 4. HDR Golden Transition Spark Vortex & Night Bokeh Fireflies
    if (swirlSparks > 0.005 || fireflyAlpha > 0.005) {
      gl.disable(gl.DEPTH_TEST);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.useProgram(sparkProg);
      gl.uniform2f(sU.res, viewW, viewH);
      gl.uniform1f(sU.time, time);
      gl.uniform1f(sU.swirl, swirlSparks);
      gl.uniform1f(sU.firefly, fireflyAlpha);
      gl.uniform1f(sU.progress, u);
      gl.uniform1f(sU.dir, direction === 'toNight' ? 1.0 : -1.0);
      gl.uniform1f(sU.sceneScale, sceneScale);
      gl.bindVertexArray(sparkVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 88);
    }

    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  };

  let lastSwDraw = 0;
  const tick = (now: number) => {
    rafId = requestAnimationFrame(tick);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;
    if (!visible) return;
    if (isSoftwareGl && !transitioning && ripples.length === 0 && now - lastSwDraw < 320) {
      return;
    }
    if (isSoftwareGl && (transitioning || ripples.length > 0) && now - lastSwDraw < 180) {
      return;
    }
    lastSwDraw = now;
    time += dt;
    if (transitioning) {
      elapsed += dt;
      wakeAccum += dt;
      if (wakeAccum > 0.34 && elapsed < TRANSITION_SEC * 0.82) {
        wakeAccum = 0;
        const uWake = clamp(elapsed / TRANSITION_SEC, 0, 1);
        const sWake = direction === 'toNight'
          ? smoother(clamp((uWake - 0.05) / 0.68, 0, 1))
          : 1 - smoother(clamp((uWake - 0.08) / 0.68, 0, 1));
        const wx = mix(HALF_SPAN * 0.94, -HALF_SPAN * 0.88, sWake);
        const wy = Math.sin(uWake * Math.PI) * 0.14 * (direction === 'toNight' ? 1 : -1);
        pushRipple(wx, wy);
      }
      if (elapsed >= TRANSITION_SEC) {
        elapsed = TRANSITION_SEC;
        transitioning = false;
      }
    }
    for (let i = ripples.length - 1; i >= 0; i--) {
      ripples[i].age += dt;
      if (ripples[i].age >= ripples[i].maxAge) {
        ripples.splice(i, 1);
      }
    }
    render();
  };

  render();
  rafId = requestAnimationFrame(tick);

  return {
    setNight(night: boolean, playRipple = true) {
      isNight = night;
      direction = night ? 'toNight' : 'toDay';
      transitioning = true;
      elapsed = 0;
      if (playRipple) pushRipple(night ? -0.45 : -0.35, 0.04);
    },
    snapNight(night: boolean) {
      isNight = night;
      direction = night ? 'toNight' : 'toDay';
      transitioning = false;
      elapsed = TRANSITION_SEC;
      render();
    },
    replay(night: boolean) {
      isNight = night;
      direction = night ? 'toNight' : 'toDay';
      transitioning = true;
      elapsed = 0;
      pushRipple(-0.35, 0.0);
    },
    addRipple(normX: number, normY: number) {
      const sceneScale = Math.min(viewH * 0.255, viewW * 0.125);
      const sx = ((normX - 0.5) * viewW) / sceneScale;
      const sy = ((0.5 - normY) * viewH) / sceneScale;
      pushRipple(clamp(sx, -HALF_SPAN, HALF_SPAN), clamp(sy, -0.8, 0.8));
    },
    setPointer(normX: number, normY: number, active: boolean) {
      pointerX = active ? normX : 0.5;
      pointerY = active ? normY : 0.5;
    },
    setVisible(v: boolean) {
      visible = v;
    },
    destroy() {
      cancelAnimationFrame(rafId);
      obs.disconnect();
      gl.deleteBuffer(petalVbo);
      gl.deleteBuffer(petalIbo);
      gl.deleteBuffer(petalInstVbo);
      gl.deleteBuffer(quadVbo);
      gl.deleteBuffer(sparkInstVbo);
      gl.deleteVertexArray(bgVao);
      gl.deleteVertexArray(petalVao);
      gl.deleteVertexArray(coreVao);
      gl.deleteVertexArray(sparkVao);
      gl.deleteProgram(bgProg);
      gl.deleteProgram(petalProg);
      gl.deleteProgram(coreProg);
      gl.deleteProgram(sparkProg);
    },
  };
}

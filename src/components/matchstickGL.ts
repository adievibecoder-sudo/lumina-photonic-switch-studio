/**
 * Matchstick Light/Dark Toggle — Photographic WebGL2 PBR Shader Engine
 * + Crisp FX Particle Overlay (curved strike sparks, golden bokeh, smoke).
 *
 * Replicates reference frames m_01_off -> m_02_strike -> m_03_lit -> m_04_smoke:
 *   - Matte deep indigo-navy slate with subtle grain & cool steel bevel lip.
 *   - Dense fine-grained embossed oxide-brown diamond striker strip (~17 rows
 *     vertically across pill diameter) with per-pixel bump-mapped GGX lighting.
 *   - Slim square-cut birchwood shaft tilting from -24 deg (unlit, left) to
 *     +12 deg (lit, right), with high-frequency fibrous wood grain, scorched
 *     black neck collar, and glowing crimson ember front.
 *   - Asymmetric hand-dipped porous pumice match head with multi-octave coral
 *     bump normal, crevice AO, powdery matte crimson coating (unlit) -> charred
 *     obsidian crust veined with incandescent molten magma cracks (lit).
 *   - True volumetric fBm flame shader leaning gently right with blinding
 *     yellow-white core, fiery tangerine veil, and distinctive rosy-magenta /
 *     violet ionized oxygen fringes hugging both lower cheeks of the head.
 */

import { evaluateMatchstickChoreography } from '../engine/matchstick';

export interface MatchstickEngineOptions {
  initialLit: boolean;
  onPhaseChange?: (label: string) => void;
  onAtmosphere?: (litBlend: number) => void;
}

export interface MatchstickEngine {
  setLit(lit: boolean): void;
  snapLit(lit: boolean): void;
  replay(lit: boolean): void;
  setPointer(normX: number, normY: number, active: boolean): void;
  setVisible(visible: boolean): void;
  destroy(): void;
}

const VERT_SRC = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uRes;
uniform float uTime;
uniform float uSlideT;
uniform float uTiltRad;
uniform float uFlameAlpha;
uniform float uGustBend;
uniform float uStickDrop;
uniform float uEmberGlow;
uniform float uCharAmount;
uniform float uWarmLight;
uniform float uDraft;
uniform float uSparkBurst;
uniform float uSmokeAlpha;
uniform float uSmokeAge;
uniform vec2 uSmokeOrigin;
uniform float uSmokeDetach;

const float PI = 3.14159265;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i + vec2(0.0, 0.0)), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = rot * p * 2.03 + vec2(17.1, 9.3);
    a *= 0.5;
  }
  return v;
}

float sdCapsule(vec2 p, vec2 a, vec2 b, float r) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - r;
}

// Asymmetric hand-dipped pear/capsule match head SDF (slightly wider rounded upper crown)
float sdMatchHead(vec2 lp, float rx, float ry) {
  // Subtle organic irregularity
  float ang = atan(lp.y, lp.x);
  float lump = 1.0 + 0.032 * sin(ang * 3.0 + 1.1) + 0.021 * cos(ang * 5.0 - 0.7);
  // Narrow slightly near base collar where wood meets dip
  float t = clamp((lp.y / ry) * 0.5 + 0.5, 0.0, 1.0);
  float widthScale = mix(0.82, 1.08, smoothstep(0.0, 0.68, t)) * mix(1.0, 0.88, smoothstep(0.76, 1.0, t));
  vec2 q = vec2(lp.x / (rx * widthScale * lump), lp.y / (ry * lump));
  // Flatten crown subtly for realistic dipped sulfur cap
  float d = (length(q) - 1.0) * min(rx, ry);
  return d;
}

// High-frequency dense diamond striker strip heightfield (~17 rows across pill diameter)
float strikerHeight(vec2 sp, float pillR) {
  float freq = 17.2 / (pillR * 2.0);
  vec2 g = sp * freq;
  // Rotate 45 deg for crisp diagonal matchbox crosshatch
  vec2 r = vec2(g.x + g.y, g.x - g.y) * 0.70710678;
  vec2 f = abs(fract(r) - 0.5);
  // Subtle fine recessed groove separating textured grit diamonds
  float edge = max(f.x, f.y);
  float cushion = 1.0 - smoothstep(0.36, 0.495, edge);
  float grit = noise(sp * 1.75) * 0.22 + noise(sp * 3.8) * 0.16 + hash21(floor(sp * 420.0)) * 0.08;
  return cushion * 0.74 + grit * 0.58;
}

void main() {
  vec2 uv = vUv;
  float aspect = uRes.x / max(uRes.y, 1.0);
  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y - 0.5);

  // Pill proportions calibrated tightly to m_01_off.png & m_03_lit.png
  float pillR = 0.162;
  float halfSpan = 0.242;
  vec2 pillC = vec2(0.0, 0.015);
  vec2 pp = p - pillC;
  float dPill = sdCapsule(pp, vec2(-halfSpan, 0.0), vec2(halfSpan, 0.0), pillR);

  // Match head position, vertical drop-off reset cycle & rotation
  float headX = mix(-halfSpan * 0.72, halfSpan * 0.74, uSlideT);
  float headY = pillC.y - 0.012 - uStickDrop * 0.88;
  vec2 headPos = vec2(headX, headY);
  // In Y-up GL coords, positive tilt angle leans bottom shaft LEFT (lit state matching m_03_lit)
  float cT = cos(-uTiltRad);
  float sT = sin(-uTiltRad);
  vec2 lp = vec2(cT * (p.x - headPos.x) - sT * (p.y - headPos.y),
                 sT * (p.x - headPos.x) + cT * (p.y - headPos.y));

  // Flicker & flame light source position right above head
  float flicker = 0.94 + 0.035 * sin(uTime * 13.7) + 0.025 * sin(uTime * 27.3 + 1.1);
  float lightInt = uWarmLight * flicker;
  vec2 flameLightPos = headPos + vec2(0.015 + uDraft * 0.03, pillR * 0.58);

  // Matchstick dimensions
  float headRx = pillR * 0.345;
  float headRy = pillR * 0.49;
  float stickHalfW = pillR * 0.132;

  // Matchstick shaft shadow & head contact shadow (computed in world coords)
  vec2 shOff = vec2(0.028, -0.028);
  vec2 shp = p - shOff - headPos;
  vec2 lsh = vec2(cT * shp.x - sT * shp.y, sT * shp.x + cT * shp.y);
  float dHeadSh = sdMatchHead(lsh, headRx, headRy);
  float dStickSh = max(abs(lsh.x) - stickHalfW * 1.12, lsh.y + headRy * 0.45);
  float castShadow = smoothstep(0.036, -0.018, min(dHeadSh, dStickSh));

  // -------------------------------------------------------------------------
  // 1. Matte Indigo-Charcoal Slate Background
  // -------------------------------------------------------------------------
  float vig = length(vec2(p.x / (0.68 * aspect), p.y / 0.62));
  vec3 slateBase = mix(vec3(0.082, 0.098, 0.138), vec3(0.024, 0.031, 0.052), smoothstep(0.05, 1.08, vig));
  float microGrain = (noise(p * 310.0) - 0.5) * 0.014 + (noise(p * 65.0) - 0.5) * 0.01;
  slateBase += microGrain;

  // Subtle cool steel-blue outer rim bevel around pill perimeter
  float outerRim = exp(-pow(max(dPill, 0.0) / 0.0085, 2.0)) * smoothstep(0.08, -0.1, pp.y / pillR);
  float outerLip = smoothstep(0.0055, 0.0, abs(dPill - 0.002));
  slateBase += vec3(0.11, 0.13, 0.17) * outerLip * 0.32 + vec3(0.14, 0.18, 0.25) * outerRim * 0.22;

  // Warm inverse-square amber light wash flooding the slate from active flame
  float distLight = length(p - flameLightPos);
  float slateFlood = 1.0 / (1.0 + distLight * distLight * 7.8);
  float wideHalo = exp(-distLight * 2.1);
  vec3 warmWash = (vec3(1.0, 0.54, 0.14) * slateFlood * 0.44 +
                   vec3(0.62, 0.25, 0.06) * wideHalo * 0.26) * lightInt;
  // Subtle rose-warm bounce right around match head
  float nearBounce = exp(-length(p - headPos) * 8.5) * lightInt;
  warmWash += vec3(0.95, 0.36, 0.18) * nearBounce * 0.22;

  vec3 col = slateBase + warmWash;

  // Slight outer dark chamfer AO right under pill lip
  float outerAO = smoothstep(0.016, 0.0, dPill) * smoothstep(-0.001, 0.004, dPill);
  col *= mix(1.0, 0.42, outerAO * 0.72);

  // Subtle soft matchstick shadow on slate outside cavity
  col *= mix(1.0, 0.58, castShadow * 0.48 * (1.0 - smoothstep(0.0, 0.01, -dPill)));

  // -------------------------------------------------------------------------
  // 2. Sculpted Recessed Pill Cavity + Dense Embossed Oxide Diamond Striker
  // -------------------------------------------------------------------------
  float pillMask = smoothstep(0.0025, -0.002, dPill);
  if (pillMask > 0.001) {
    float eps = 0.0014;
    float h0 = strikerHeight(pp, pillR);
    float hx = strikerHeight(pp + vec2(eps, 0.0), pillR);
    float hy = strikerHeight(pp + vec2(0.0, eps), pillR);
    vec3 sn = normalize(vec3((h0 - hx) * 18.0, (h0 - hy) * 18.0, 1.0));

    // Base rich dark burnt-umber red-oxide sandpaper color
    float patchN = fbm(pp * 18.0);
    float gritSpark = pow(hash21(floor(pp * 380.0)), 14.0);
    vec3 ridgeCol = mix(vec3(0.16, 0.088, 0.056), vec3(0.24, 0.132, 0.082), patchN);
    vec3 grooveCol = vec3(0.052, 0.025, 0.015);
    vec3 stripAlbedo = mix(grooveCol, ridgeCol, smoothstep(0.12, 0.72, h0));

    // Subtle cool ambient skylight from top-left
    vec3 Lkey = normalize(vec3(-0.45, 0.68, 0.58));
    float diffKey = max(dot(sn, Lkey), 0.0);
    vec3 stripCol = stripAlbedo * (0.42 + 0.72 * diffKey);

    // Dynamic fiery amber-copper illumination raking across the dense diamond grid!
    vec3 toFlame = vec3(flameLightPos - p, 0.095);
    float dF = length(toFlame);
    vec3 Lflame = toFlame / max(dF, 0.001);
    float attenF = (1.0 / (1.0 + dF * dF * 18.0)) * lightInt;
    float diffF = max(dot(sn, Lflame), 0.0);
    vec3 H = normalize(Lflame + vec3(0.0, 0.0, 1.0));
    float specF = pow(max(dot(sn, H), 0.0), 26.0);
    stripCol += stripAlbedo * vec3(1.55, 0.88, 0.42) * diffF * attenF * 2.15;
    stripCol += vec3(1.0, 0.68, 0.34) * (specF * 0.65 + gritSpark * 0.55) * attenF;

    // Sharp white-hot friction spark glow directly under head during strike drag
    float strikeGlow = exp(-length(p - headPos - vec2(-0.036, 0.004)) * 15.0) * uSparkBurst;
    float strikeCore = exp(-length(p - headPos - vec2(-0.030, 0.002)) * 38.0) * uSparkBurst;
    stripCol += (vec3(1.0, 0.56, 0.16) * strikeGlow * 2.2 + vec3(1.0, 0.94, 0.72) * strikeCore * 1.4);

    // Deep curved cast shadow inside upper lip & left/right ends
    vec2 outN = normalize(vec2(
      sdCapsule(pp + vec2(0.002, 0.0), vec2(-halfSpan, 0.0), vec2(halfSpan, 0.0), pillR) -
      sdCapsule(pp - vec2(0.002, 0.0), vec2(-halfSpan, 0.0), vec2(halfSpan, 0.0), pillR),
      sdCapsule(pp + vec2(0.0, 0.002), vec2(-halfSpan, 0.0), vec2(halfSpan, 0.0), pillR) -
      sdCapsule(pp - vec2(0.0, 0.002), vec2(-halfSpan, 0.0), vec2(halfSpan, 0.0), pillR)
    ) + 1e-5);
    float topWall = smoothstep(-0.04, 0.0, dPill) * smoothstep(-0.1, 0.85, outN.y);
    float rimAO = smoothstep(-0.022, 0.0, dPill) * 0.45;
    stripCol *= mix(1.0, 0.14, clamp(topWall * 0.82 + rimAO * 0.55, 0.0, 0.88));

    // Matchstick contact shadow cast across diamond strip
    stripCol *= mix(1.0, 0.25, castShadow * 0.72);

    col = mix(col, stripCol, pillMask);
  }

  // -------------------------------------------------------------------------
  // 3. Slim Square-Cut Birchwood Matchstick Shaft
  // -------------------------------------------------------------------------
  float dStick = abs(lp.x) - stickHalfW;
  float stickTop = lp.y + headRy * 0.48;
  float stickMask = smoothstep(0.0018, -0.0015, dStick) * smoothstep(0.005, -0.005, stickTop);
  if (stickMask > 0.001) {
    // High-frequency longitudinal birchwood fibrous grain
    float uW = lp.x / stickHalfW; // -1..+1
    float fiber = fbm(vec2(uW * 11.0, lp.y * 16.0)) * 0.55 +
                  noise(vec2(uW * 28.0, lp.y * 42.0)) * 0.28 +
                  sin(uW * 24.0 + noise(vec2(uW * 4.0, lp.y * 8.0)) * 4.5) * 0.08;
    // Square prism face bevel: bright pale left face, warm darker right bevel
    float bevel = smoothstep(0.28, 0.42, uW);
    vec3 rawLeft = mix(vec3(0.72, 0.58, 0.41), vec3(0.89, 0.77, 0.58), clamp(fiber, 0.0, 1.0));
    vec3 rawRight = mix(vec3(0.38, 0.28, 0.19), vec3(0.54, 0.41, 0.29), clamp(fiber, 0.0, 1.0));
    vec3 woodCol = mix(rawLeft, rawRight, bevel);

    // Subtle crisp bevel edge ridge highlight
    float ridge = exp(-pow((uW - 0.35) / 0.09, 2.0));
    woodCol += vec3(0.14, 0.11, 0.07) * ridge * (1.0 - uCharAmount * 0.5);

    // Top-down soft shadow right below head collar
    float collarAO = smoothstep(-headRy * 1.15, -headRy * 0.52, lp.y);
    woodCol *= mix(1.0, 0.48, collarAO * 0.65);

    // Warm flame illumination blazing down the upper shaft when lit!
    float shaftLit = exp(lp.y * 1.85) * lightInt;
    vec3 flameWood = mix(vec3(1.0, 0.90, 0.62), vec3(0.98, 0.62, 0.28), bevel);
    woodCol = mix(woodCol, woodCol * vec3(1.30, 1.02, 0.68) + flameWood * 0.52, clamp(shaftLit * 0.84, 0.0, 0.90));

    // Scorched dark black charred neck + glowing crimson-orange ember transition line
    if (uCharAmount > 0.01) {
      float charEdge = -headRy * 1.92 - noise(vec2(uW * 5.5, 3.1)) * 0.028;
      float charMask = smoothstep(charEdge - 0.055, charEdge + 0.02, lp.y) * uCharAmount;
      // Longitudinal cracked charcoal texture
      float charGrain = fbm(vec2(uW * 16.0, lp.y * 32.0));
      vec3 charCol = mix(vec3(0.018, 0.012, 0.01), vec3(0.09, 0.045, 0.03), charGrain);
      woodCol = mix(woodCol, charCol, charMask);

      // Razor incandescent ember band right where charred wood meets unburned birch
      float band = exp(-pow((lp.y - charEdge) / 0.022, 2.0)) * uCharAmount * (0.55 + 0.45 * uEmberGlow);
      float emberNoise = 0.5 + 0.5 * sin(uW * 26.0 + uTime * 3.0);
      woodCol += vec3(1.0, 0.28, 0.04) * band * (0.65 + 0.7 * emberNoise) * (0.5 + 0.5 * lightInt);
    }

    // Subtle soft ambient occlusion right at edge of stick
    float edgeFade = smoothstep(1.0, 0.86, abs(uW));
    woodCol *= mix(0.68, 1.0, edgeFade);

    col = mix(col, woodCol, stickMask);
  }

  // -------------------------------------------------------------------------
  // 4. Porous Hand-Dipped Pumice Match Head (Crimson -> Molten Charred Ember)
  // -------------------------------------------------------------------------
  float dHead = sdMatchHead(lp, headRx, headRy);
  float headMask = smoothstep(0.0022, -0.0018, dHead);
  if (headMask > 0.001) {
    vec2 hNormBase = vec2(lp.x / headRx, lp.y / headRy);
    float zBase = sqrt(max(1.0 - dot(hNormBase, hNormBase) * 0.86, 0.06));
    // Multi-octave coral/sponge porous bump relief
    vec2 texP = lp * 115.0;
    float bump0 = fbm(texP) * 0.65 + noise(texP * 2.4) * 0.35;
    float bumpX = fbm(texP + vec2(0.45, 0.0)) * 0.65 + noise((texP + vec2(0.45, 0.0)) * 2.4) * 0.35;
    float bumpY = fbm(texP + vec2(0.0, 0.45)) * 0.65 + noise((texP + vec2(0.0, 0.45)) * 2.4) * 0.35;
    vec3 hn = normalize(vec3(hNormBase.x * 0.85 + (bump0 - bumpX) * 2.6,
                             hNormBase.y * 0.68 + (bump0 - bumpY) * 2.6,
                             zBase));

    // Matte powdery vermilion-crimson phosphorus unlit material
    float cavity = smoothstep(0.20, 0.78, bump0);
    vec3 crimLit = mix(vec3(0.50, 0.052, 0.042), vec3(0.92, 0.145, 0.112), cavity);
    vec3 Lhead = normalize(vec3(-0.52, 0.62, 0.58));
    float diffH = max(dot(hn, Lhead), 0.0);
    float rimH = pow(1.0 - max(hn.z, 0.0), 2.8);
    vec3 headUnlit = crimLit * (0.40 + 0.86 * diffH) + vec3(1.0, 0.42, 0.34) * rimH * 0.30;

    // Charred porous volcanic obsidian + glowing molten magma cracks when lit!
    float topHeat = smoothstep(-headRy * 0.55, headRy * 0.68, lp.y);
    float cracks = smoothstep(0.26, 0.68, 1.0 - abs(bump0 * 2.0 - 1.0));
    float pulse = 0.88 + 0.12 * sin(uTime * 11.5 + bump0 * 9.0);
    // Keep crisp deep charred obsidian center contrast matching match_grid.png
    vec3 charBase = mix(vec3(0.024, 0.012, 0.012), vec3(0.11, 0.036, 0.020), cavity);
    vec3 magma = mix(vec3(0.98, 0.22, 0.025), vec3(1.0, 0.74, 0.18), clamp(topHeat * 1.18 + cracks * 0.50, 0.0, 1.0));
    float emberMask = clamp(topHeat * (0.36 + 0.66 * cracks) + rimH * 0.68 * smoothstep(-headRy * 0.6, headRy * 0.7, lp.y), 0.0, 1.0);
    vec3 headLit = mix(charBase, magma, emberMask * uEmberGlow * pulse);
    // Warm golden crown lip catching direct flame radiation without washing out porous relief
    float crownHot = smoothstep(headRy * 0.26, headRy * 0.96, lp.y) * uEmberGlow * (0.42 + 0.58 * uFlameAlpha);
    headLit += vec3(1.0, 0.84, 0.36) * crownHot * (0.16 + 0.52 * rimH);
    // Pinpoint glowing orange ember tip dot where the smoke wisp curls up post-extinguish!
    float tipDot = exp(-pow(length((lp - vec2(-headRx * 0.15, headRy * 0.78)) / 0.016), 2.0)) * uEmberGlow * (1.0 - uFlameAlpha);
    headLit += vec3(1.0, 0.65, 0.18) * tipDot * 2.8;

    // Hotter white-orange friction ignition flare during drag on striker strip
    float rubHot = exp(-length(lp - vec2(-headRx * 0.82, -headRy * 0.06)) * 16.0) * uSparkBurst;
    float rubCore = exp(-length(lp - vec2(-headRx * 0.86, -headRy * 0.06)) * 38.0) * uSparkBurst;
    headLit += vec3(1.0, 0.62, 0.18) * rubHot * 1.9 + vec3(1.0, 0.96, 0.78) * rubCore * 1.4;

    vec3 headCol = mix(headUnlit, headLit, uCharAmount);
    col = mix(col, headCol, headMask);
  }

  // -------------------------------------------------------------------------
  // 5. True Volumetric Advection Flame + Rosy-Magenta Ionized Cheeks
  // -------------------------------------------------------------------------
  if (uFlameAlpha > 0.008) {
    float fA = uFlameAlpha;
    vec2 fpRaw = p - (headPos + vec2(0.004, headRy * 0.08));
    // Breath-gust horizontal flame whip (~82 deg leftward bend!) matching match_grid.png row 4 col 1
    float whipAng = -uGustBend * 1.42;
    float cw = cos(whipAng);
    float sw = sin(whipAng);
    vec2 fp = vec2(cw * fpRaw.x - sw * fpRaw.y, sw * fpRaw.x + cw * fpRaw.y);
    // Stretch tail slightly thinner when blown sideways
    fp.y /= (1.0 + uGustBend * 0.22);
    fp.x /= (1.0 - uGustBend * 0.28);

    // Tall graceful S-curved teardrop flame matching m_03_lit.png + pointer draft
    float hNorm = fp.y / (pillR * 2.48);
    float hSafe = clamp(hNorm, 0.0, 1.25);
    float lean = (0.30 + uDraft * 0.42 - uGustBend * 0.18) * pow(hSafe, 1.38) * (pillR * 1.95)
               + sin(hSafe * PI * 1.35) * 0.012;
    float flutter = (fbm(vec2(fp.x * 15.0, fp.y * 11.0 - uTime * 9.5)) - 0.5) * (0.052 + uGustBend * 0.06) * smoothstep(0.0, 0.92, hNorm);
    float xF = fp.x - lean - flutter;

    // Strict finite Y envelope tapering cleanly to a fine slender golden tip (zero vertical lines!)
    float yGate = smoothstep(-0.18, 0.08, hNorm) * (1.0 - smoothstep(0.84, 1.04, hNorm));
    float yEnv = clamp(sin(clamp((hNorm + 0.18) / 1.22, 0.0, 1.0) * PI), 0.0, 1.0);
    float tipTaper = mix(1.0, 0.22, smoothstep(0.32, 0.98, hNorm));
    float flameHalfW = max(pillR * 0.54 * pow(yEnv, 0.68) * tipTaper * (0.62 + 0.38 * fA), 0.016);
    float radF = length(vec2(xF / flameHalfW, (hNorm - 0.28) * 0.92));

    // Advected fire density strictly gated inside Y bounds
    float turb = fbm(vec2(xF * 18.0, fp.y * 13.0 - uTime * 11.2));
    float dOuter = smoothstep(1.30, 0.16, radF - (turb - 0.48) * 0.38) * yGate;
    float dMid   = smoothstep(0.92, 0.10, radF - (turb - 0.46) * 0.22) * yGate;
    float dCore  = smoothstep(0.58, 0.05, radF - (turb - 0.48) * 0.12) * yGate;

    // Keep the entire craggy molten pumice match head sharp & legible during both lit flame and gust whip!
    float headCut = 1.0 - headMask * max(smoothstep(headRy * 0.96, -headRy * 0.28, lp.y) * 0.96, uGustBend * 0.95);
    float fireMask = clamp(headCut, 0.0, 1.0);

    vec3 outerCol = vec3(1.0, 0.38, 0.035) * dOuter * 0.98;
    vec3 midCol   = vec3(1.0, 0.86, 0.24) * dMid * 1.18;
    vec3 coreCol  = vec3(1.0, 0.99, 0.88) * dCore * 1.28;
    vec3 fireCol = (outerCol + midCol + coreCol) * fireMask;

    // Unmistakable rosy-magenta / pale-violet ionized oxygen cheeks wrapping match head (m_03_lit signature!)
    float cheekFade = 1.0 - uGustBend;
    float cheekL = exp(-pow(length((lp - vec2(-headRx * 0.98, headRy * 0.04)) / vec2(0.022, 0.052)), 1.55));
    float cheekR = exp(-pow(length((lp - vec2(headRx * 0.98, headRy * 0.08)) / vec2(0.022, 0.054)), 1.55));
    vec3 ionGlow = (vec3(1.0, 0.28, 0.60) * 1.05 + vec3(0.86, 0.66, 1.0) * 0.52) * (cheekL + cheekR) * (1.0 - headMask * 0.78) * cheekFade;

    // Soft bright white-gold hot bloom behind upper flame
    float flameBloom = exp(-length(fpRaw - vec2(0.052 - uGustBend * 0.14, pillR * 0.72 * (1.0 - uGustBend * 0.7))) * 3.9) * 0.58;

    col += (fireCol + ionGlow + vec3(1.0, 0.60, 0.16) * flameBloom) * fA;
  }

  // -------------------------------------------------------------------------
  // 6. Photorealistic Volumetric Curled Smoke Plume (Continuous Segment SDF)
  // -------------------------------------------------------------------------
  if (uSmokeAlpha > 0.005) {
    vec2 spRaw = p - uSmokeOrigin;
    // Generous bbox so the curling hook & rising trail never clip at the edge
    if (spRaw.x > -0.32 && spRaw.x < 0.14 && spRaw.y > -0.04 && spRaw.y < 0.48) {
      float age = uSmokeAge;
      float growLen = clamp(0.18 + age * 0.58, 0.18, 0.96);
      float driftUp = max(0.0, age - 0.72) * 0.052 + uSmokeDetach * 0.036;
      float curlAmt = smoothstep(0.10, 1.15, age);

      // Smooth flow-advected domain warp for silky laminar-to-turbulent breakup
      vec2 flowP = spRaw * vec2(1.0, 0.88) - vec2(-age * 0.022, age * 0.16);
      vec2 qWarp = vec2(
        noise(flowP * 9.5 + vec2(1.3, 4.7)) * 0.62 + noise(flowP * 19.5 + vec2(3.9, 1.2)) * 0.38,
        noise(flowP * 9.5 + vec2(8.2, -2.6)) * 0.62 + noise(flowP * 19.5 + vec2(-2.1, 6.4)) * 0.38
      ) - 0.5;

      // Continuous polyline segment SDF along the Kelvin-Helmholtz hook (ZERO beads!)
      float bestDist = 10.0;
      float bestT = 0.0;
      float bestRadius = 0.02;
      vec2 prevPt = vec2(0.0, 0.0);

      for (int i = 0; i <= 10; i++) {
        float t = float(i) / 10.0;
        float s = t * growLen;
        float sx = -0.058 * smoothstep(0.0, 0.42, s);
        float sy = 0.285 * s + driftUp * mix(0.65, 1.05, s);
        sx += sin(s * 5.8 - age * 1.25) * 0.015 * smoothstep(0.08, 0.66, s);
        float hookU = smoothstep(0.44, 1.0, s);
        float hookAng = hookU * (1.22 * PI) * (0.45 + 0.55 * curlAmt);
        float hookR = 0.070 * (0.58 + 0.48 * curlAmt) * hookU;
        sx += -sin(hookAng) * hookR - hookU * 0.020 * curlAmt;
        sy += (1.0 - cos(hookAng)) * hookR * -0.44 + hookU * 0.012;

        vec2 curPt = vec2(sx, sy);
        if (i > 0) {
          float tPrev = float(i - 1) / 10.0;
          float tMid = (tPrev + t) * 0.5;
          vec2 warpShift = qWarp * (0.054 * smoothstep(0.04, 0.82, tMid));
          vec2 qp = spRaw - warpShift;
          vec2 pa = qp - prevPt;
          vec2 ba = curPt - prevPt;
          float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
          float d = length(pa - ba * h);
          float tSeg = mix(tPrev, t, h);
          float sSeg = tSeg * growLen;
          float hU = smoothstep(0.44, 1.0, sSeg);
          float rad = mix(0.0075, 0.036, pow(sSeg, 0.85)) * (1.0 + hU * 0.48) * (1.0 + age * 0.10);
          rad *= mix(1.0, 0.68, smoothstep(0.84, 1.0, tSeg));
          float score = d / max(rad, 0.0025);
          if (score < bestDist) {
            bestDist = score;
            bestT = tSeg;
            bestRadius = rad;
          }
        }
        prevPt = curPt;
      }

      // Soft envelope guard fades any pixel near bbox borders smoothly to zero (zero clipped lines!)
      float boxFade = smoothstep(-0.32, -0.25, spRaw.x) *
                      smoothstep(0.14, 0.08, spRaw.x) *
                      smoothstep(-0.04, 0.01, spRaw.y) *
                      smoothstep(0.48, 0.39, spRaw.y);

      if (bestDist < 1.85 && boxFade > 0.001) {
        // Silky multi-scale fluid wisps evaluated ONLY inside the smoke plume!
        vec2 rWarp = vec2(
          noise(flowP * 24.0 + qWarp * 2.2 + vec2(3.1, -5.4)),
          noise(flowP * 24.0 + qWarp * 2.2 + vec2(-6.3, 1.9))
        ) - 0.5;
        float tStart = uSmokeDetach * 0.24 + smoothstep(1.20, 2.50, age) * 0.48;
        float baseFade = smoothstep(tStart - 0.05, tStart + 0.16 + rWarp.y * 0.08, bestT);
        float tipFade = 1.0 - smoothstep(0.72, 1.00, bestT + qWarp.x * 0.12);
        float stemMask = baseFade * tipFade * boxFade;

        float turb = noise(flowP * 16.0 + qWarp * 2.4) * 0.65 + noise(flowP * 32.0 - rWarp * 1.6) * 0.35;
        float wispTex = noise(flowP * 28.0 - rWarp * 1.9 + vec2(0.0, -age * 0.42));
        float breakAmt = smoothstep(0.14, 0.88, bestT) * 0.52 + uSmokeDetach * 0.22;

        // Ultra-soft Gaussian-like feathered cross-section (zero sharp edges or beads!)
        float outerDensity = exp(-pow(max(bestDist - (turb - 0.5) * 0.48 * breakAmt, 0.0) / 0.88, 2.0)) *
                             mix(0.68, 1.0, turb) * stemMask;
        float coreDensity  = exp(-pow(max(bestDist - (wispTex - 0.5) * 0.30, 0.0) / 0.38, 2.0)) *
                             mix(0.58, 1.08, wispTex) * stemMask;

        // Authentic Rayleigh-scattered cool blue-slate outer veil -> airy silver-white inner silk
        vec3 outerTint = vec3(0.46, 0.53, 0.65);
        vec3 midTint   = vec3(0.68, 0.74, 0.84);
        vec3 coreTint  = vec3(0.88, 0.92, 0.98);
        vec3 smokeCol = mix(outerTint, midTint, clamp(outerDensity * 0.82 + turb * 0.22, 0.0, 1.0));
        smokeCol = mix(smokeCol, coreTint, clamp(coreDensity * 0.78 * (1.0 - bestT * 0.32), 0.0, 1.0));

        // Warm peach-orange ember glow scattering into the base wisps right above the hot crown!
        float hotBase = exp(-pow(bestT / 0.14, 2.0)) * uEmberGlow * (1.0 - uSmokeDetach) * (1.0 - uFlameAlpha);
        smokeCol = mix(smokeCol, vec3(1.0, 0.54, 0.28), hotBase * 0.52);

        float densityFade = mix(0.76, 0.42, smoothstep(0.24, 0.96, bestT)) * (1.0 - uSmokeDetach * 0.18);
        float smokeA = clamp((outerDensity * 0.44 + coreDensity * 0.42) * densityFade * uSmokeAlpha, 0.0, 0.76);
        float rimLit = clamp(0.92 + 0.14 * (1.0 - bestRadius * 8.0) + (wispTex - 0.5) * 0.18, 0.82, 1.12);
        col = mix(col, smokeCol * rimLit, smokeA);
      }
    }
  }

  // Subtle filmic tone curve preserving punchy highlights & rich velvet shadows
  col = col / (1.0 + col * 0.18);
  col = pow(max(col, 0.0), vec3(0.98));

  fragColor = vec4(col, 1.0);
}
`;

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  len: number;
  size: number;
}

interface BokehOrb {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  phase: number;
  isStar: boolean;
}

const TAU = Math.PI * 2;
const IGNITE_SEC = 1.15;
const EXTINGUISH_SEC = 2.55;

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const rand = (seed: number) => {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
};

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    console.error('Matchstick GL shader error:', gl.getShaderInfoLog(s));
    gl.deleteShader(s);
    return null;
  }
  return s;
}

export function createMatchstickEngine(
  glCanvas: HTMLCanvasElement,
  fxCanvas: HTMLCanvasElement,
  options: MatchstickEngineOptions
): MatchstickEngine | null {
  const gl = glCanvas.getContext('webgl2', { antialias: true, alpha: false });
  const fx = fxCanvas.getContext('2d');
  if (!gl || !fx) return null;

  const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
  if (!vs || !fs) return null;

  const prog = gl.createProgram()!;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.error('Matchstick GL link error:', gl.getProgramInfoLog(prog));
    return null;
  }

  const vao = gl.createVertexArray()!;
  gl.bindVertexArray(vao);
  const buf = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, 'aPos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const uni = (name: string) => gl.getUniformLocation(prog, name);
  const uRes = uni('uRes');
  const uTime = uni('uTime');
  const uSlideT = uni('uSlideT');
  const uTiltRad = uni('uTiltRad');
  const uFlameAlpha = uni('uFlameAlpha');
  const uGustBend = uni('uGustBend');
  const uStickDrop = uni('uStickDrop');
  const uEmberGlow = uni('uEmberGlow');
  const uCharAmount = uni('uCharAmount');
  const uWarmLight = uni('uWarmLight');
  const uDraft = uni('uDraft');
  const uSparkBurst = uni('uSparkBurst');
  const uSmokeAlpha = uni('uSmokeAlpha');
  const uSmokeAge = uni('uSmokeAge');
  const uSmokeOrigin = uni('uSmokeOrigin');
  const uSmokeDetach = uni('uSmokeDetach');

  const sparks: Spark[] = [];
  const orbs: BokehOrb[] = [];
  for (let i = 0; i < 82; i++) {
    const isStar = rand(i * 4.3 + 2.7) > 0.34;
    orbs.push({
      x: rand(i * 3.1 + 11.4),
      y: rand(i * 8.3 + 4.7),
      vx: (rand(i * 2.7 + 19.1) - 0.5) * 0.015,
      vy: -(0.008 + rand(i * 6.9 + 3.2) * (isStar ? 0.022 : 0.012)),
      r: isStar ? mix(1.4, 3.6, rand(i * 5.2)) : mix(7.5, 19.5, rand(i * 9.4)),
      phase: rand(i * 12.1) * TAU,
      isStar,
    });
  }

  let isLit = options.initialLit;
  let direction: 'ignite' | 'extinguish' = isLit ? 'ignite' : 'extinguish';
  let transitioning = false;
  let elapsed = isLit ? IGNITE_SEC : EXTINGUISH_SEC;
  let time = 0;
  let visible = true;
  let pointerX = 0.5;
  let pointerActive = false;
  let smoothDraft = 0;
  let lastNow = performance.now();
  let lastPhase = '';
  let lastAtmoCall = 0;
  let viewW = 960;
  let viewH = 720;
  let rafId = 0;
  let burstFired = false;
  let smokeOriginWx = 0.242 * 0.74 - 0.004;
  let smokeOriginWy = 0.015 - 0.012 + 0.162 * 0.49 * 0.78;
  let smokeAge = 0;

  const resize = () => {
    const rect = glCanvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    viewW = Math.max(320, Math.round(rect.width * dpr));
    viewH = Math.max(240, Math.round(rect.height * dpr));
    if (glCanvas.width !== viewW || glCanvas.height !== viewH) {
      glCanvas.width = viewW;
      glCanvas.height = viewH;
      fxCanvas.width = viewW;
      fxCanvas.height = viewH;
    }
    gl.viewport(0, 0, viewW, viewH);
  };
  const obs = new ResizeObserver(resize);
  obs.observe(glCanvas);
  resize();

  const worldToPx = (wx: number, wy: number): [number, number] => [
    viewW * 0.5 + wx * viewH,
    viewH * 0.5 - wy * viewH,
  ];

  const emitStrikeSparks = (hx: number, hy: number, count: number, ext = false) => {
    for (let i = 0; i < count; i++) {
      // Dramatic leftward fan mirroring m_02_strike & m_04_smoke
      const ang = ext
        ? Math.PI * 0.78 + (Math.random() - 0.5) * 1.15
        : Math.PI + (Math.random() - 0.45) * 1.85;
      const spd = (ext ? 180 + Math.random() * 440 : 280 + Math.random() * 680) * (viewH / 720);
      sparks.push({
        x: hx + (Math.random() - 0.5) * 12,
        y: hy + (Math.random() - 0.5) * 12,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - (ext ? 90 : 40),
        life: 0,
        maxLife: 0.25 + Math.random() * 0.48,
        len: (ext ? 16 : 22) + Math.random() * 38,
        size: (1.2 + Math.random() * 2.2) * (viewH / 720),
      });
    }
  };

  const emitIgnitionStarburst = (hx: number, hy: number) => {
    const s = viewH / 720;
    for (let i = 0; i < 64; i++) {
      // Full 360-degree fiery starburst matching match_grid.png row 2 panel 1!
      const ang = (i / 64) * TAU + (Math.random() - 0.5) * 0.25;
      const spd = (240 + Math.random() * 680) * s;
      sparks.push({
        x: hx + Math.cos(ang) * 14 * s,
        y: hy + Math.sin(ang) * 14 * s,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 60 * s,
        life: 0,
        maxLife: 0.26 + Math.random() * 0.44,
        len: 20 + Math.random() * 34,
        size: (1.2 + Math.random() * 2.1) * s,
      });
    }
  };

  const triggerSmoke = () => {
    smokeOriginWx = 0.242 * 0.74 - 0.008;
    smokeOriginWy = 0.015 - 0.012 + 0.162 * 0.49 * 0.78;
    smokeAge = 0;
  };

  const renderFrame = (dt: number) => {
    const dur = direction === 'ignite' ? IGNITE_SEC : EXTINGUISH_SEC;
    const u = transitioning ? clamp(elapsed / dur, 0, 1) : 1;
    const state = evaluateMatchstickChoreography(u, direction);

    if (state.phaseLabel !== lastPhase) {
      lastPhase = state.phaseLabel;
      options.onPhaseChange?.(state.phaseLabel);
    }

    const nowMs = performance.now();
    if (nowMs - lastAtmoCall > 60 || !transitioning) {
      lastAtmoCall = nowMs;
      options.onAtmosphere?.(state.slideT);
    }

    const targetDraft = pointerActive ? clamp((pointerX - 0.5) * 1.1, -0.5, 0.5) : 0;
    smoothDraft += (targetDraft - smoothDraft) * clamp(dt * 4.5, 0, 1);

    // GL match head world coord -> screen pixel coord for aligned sparks & smoke
    const headWx = mix(-0.242 * 0.72, 0.242 * 0.74, state.slideT);
    const headWy = 0.015 - 0.012 - state.stickDrop * 0.88;
    const [headPx, headPy] = worldToPx(headWx, headWy);

    // Advance volumetric smoke age only while active during extinguish
    if (state.smokeAlpha > 0.005) {
      smokeAge += dt;
    }

    // 1. WebGL2 PBR Shader Render (includes volumetric curled smoke plume)
    gl.useProgram(prog);
    gl.bindVertexArray(vao);
    gl.uniform2f(uRes, viewW, viewH);
    gl.uniform1f(uTime, time);
    gl.uniform1f(uSlideT, state.slideT);
    gl.uniform1f(uTiltRad, state.tiltRad);
    gl.uniform1f(uFlameAlpha, state.flameAlpha);
    gl.uniform1f(uGustBend, state.gustBend);
    gl.uniform1f(uStickDrop, state.stickDrop);
    gl.uniform1f(uEmberGlow, state.emberGlow);
    gl.uniform1f(uCharAmount, state.charAmount);
    gl.uniform1f(uWarmLight, state.warmLight);
    gl.uniform1f(uDraft, smoothDraft);
    gl.uniform1f(uSparkBurst, state.sparkBurst);
    gl.uniform1f(uSmokeAlpha, state.smokeAlpha);
    gl.uniform1f(uSmokeAge, smokeAge);
    gl.uniform2f(uSmokeOrigin, smokeOriginWx, smokeOriginWy);
    gl.uniform1f(uSmokeDetach, clamp(state.stickDrop * 1.15 + (state.slideT < 0.5 ? 1 : 0), 0, 1));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // 2. FX Particle Overlay (crisp bokeh orbs, pinpoint stars, motion-blurred spark streaks)
    fx.clearRect(0, 0, viewW, viewH);
    const s = viewH / 720;

    if (transitioning && direction === 'ignite' && u > 0.08 && u < 0.56) {
      emitStrikeSparks(headPx - 24 * s, headPy + 4 * s, 9, false);
    }
    if (transitioning && direction === 'ignite' && u >= 0.44 && !burstFired) {
      burstFired = true;
      emitIgnitionStarburst(headPx + 6 * s, headPy - 24 * s);
    }

    for (let i = orbs.length - 1; i >= 0; i--) {
      const o = orbs[i];
      o.x += (o.vx + Math.sin(time * 0.7 + o.phase) * 0.006) * dt;
      o.y += o.vy * dt;
      if (o.y < -0.06) {
        o.y = 1.06;
        o.x = Math.random();
      }
      if (o.x < -0.06) o.x = 1.06;
      if (o.x > 1.06) o.x = -0.06;
    }

    if (state.warmLight > 0.03) {
      fx.save();
      fx.globalCompositeOperation = 'lighter';
      const glowA = state.warmLight;
      for (let i = 0; i < orbs.length; i++) {
        const o = orbs[i];
        const tw = 0.52 + 0.48 * Math.sin(time * 3.1 + o.phase);
        const alpha = glowA * tw * (o.isStar ? 1.0 : 0.72);
        const ox = o.x * viewW;
        const oy = o.y * viewH;
        const rr = o.r * s * (o.isStar ? 1.45 : 1.18);
        const g = fx.createRadialGradient(ox, oy, 0, ox, oy, rr);
        if (o.isStar) {
          g.addColorStop(0, `rgba(255, 255, 250, ${alpha})`);
          g.addColorStop(0.26, `rgba(255, 224, 108, ${alpha * 0.92})`);
          g.addColorStop(1, 'rgba(255, 118, 14, 0)');
        } else {
          // Crisp dreamy glowing golden bokeh circles mirroring m_03_lit
          g.addColorStop(0, `rgba(255, 248, 200, ${alpha})`);
          g.addColorStop(0.45, `rgba(255, 174, 58, ${alpha * 0.62})`);
          g.addColorStop(1, 'rgba(255, 92, 16, 0)');
        }
        fx.fillStyle = g;
        fx.beginPath();
        fx.arc(ox, oy, rr, 0, TAU);
        fx.fill();
      }
      fx.restore();
    }

    // Volumetric smoke plume is now rendered directly inside the WebGL2 shader above.

    // Razor-sharp curved strike/extinguish spark streaks
    if (sparks.length > 0) {
      fx.save();
      fx.globalCompositeOperation = 'lighter';
      fx.lineCap = 'round';
      for (let i = sparks.length - 1; i >= 0; i--) {
        const sp = sparks[i];
        sp.life += dt;
        if (sp.life >= sp.maxLife) {
          sparks.splice(i, 1);
          continue;
        }
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vx *= Math.pow(0.24, dt);
        sp.vy += 220 * s * dt;

        const ul = clamp(sp.life / sp.maxLife, 0, 1);
        const alpha = 1 - ul * ul;
        const spd = Math.hypot(sp.vx, sp.vy) || 1;
        const tx = sp.x - (sp.vx / spd) * sp.len * s * (0.5 + 0.5 * (1 - ul));
        const ty = sp.y - (sp.vy / spd) * sp.len * s * (0.5 + 0.5 * (1 - ul));
        const lg = fx.createLinearGradient(tx, ty, sp.x, sp.y);
        lg.addColorStop(0, 'rgba(255, 86, 10, 0)');
        lg.addColorStop(0.62, `rgba(255, 168, 42, ${alpha * 0.9})`);
        lg.addColorStop(1, `rgba(255, 252, 224, ${alpha})`);
        fx.strokeStyle = lg;
        fx.lineWidth = sp.size * (0.55 + 0.45 * (1 - ul));
        fx.beginPath();
        fx.moveTo(tx, ty);
        fx.lineTo(sp.x, sp.y);
        fx.stroke();
      }
      fx.restore();
    }
  };

  const tick = (now: number) => {
    rafId = requestAnimationFrame(tick);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;
    if (!visible) return;
    time += dt;
    if (transitioning) {
      elapsed += dt;
      const dur = direction === 'ignite' ? IGNITE_SEC : EXTINGUISH_SEC;
      if (elapsed >= dur) {
        elapsed = dur;
        transitioning = false;
      }
    }
    renderFrame(dt);
  };

  renderFrame(0.016);
  rafId = requestAnimationFrame(tick);

  return {
    setLit(lit: boolean) {
      const prevLit = isLit;
      isLit = lit;
      direction = lit ? 'ignite' : 'extinguish';
      transitioning = true;
      elapsed = 0;
      burstFired = false;
      const [hx, hy] = worldToPx(mix(-0.242 * 0.72, 0.242 * 0.74, prevLit ? 1 : 0), 0.003);
      if (!lit && prevLit) {
        triggerSmoke();
        emitStrikeSparks(hx, hy - 14 * (viewH / 720), 64, true);
      }
    },
    snapLit(lit: boolean) {
      isLit = lit;
      direction = lit ? 'ignite' : 'extinguish';
      transitioning = false;
      elapsed = lit ? IGNITE_SEC : EXTINGUISH_SEC;
      burstFired = lit;
      sparks.length = 0;
      smokeAge = 0;
      renderFrame(0.016);
    },
    replay(lit: boolean) {
      isLit = lit;
      direction = lit ? 'ignite' : 'extinguish';
      transitioning = true;
      elapsed = 0;
      burstFired = false;
      sparks.length = 0;
      if (!lit) {
        const [hx, hy] = worldToPx(0.242 * 0.74, 0.003);
        triggerSmoke();
        emitStrikeSparks(hx, hy - 14 * (viewH / 720), 64, true);
      }
    },
    setPointer(normX: number, _normY: number, active: boolean) {
      pointerX = normX;
      pointerActive = active;
    },
    setVisible(v: boolean) {
      visible = v;
    },
    destroy() {
      cancelAnimationFrame(rafId);
      obs.disconnect();
      gl.deleteBuffer(buf);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    },
  };
}

/**
 * Dandelion Day/Night Breeze Toggle — Real-time WebGL2 3D Engine.
 *
 * Pure Light / Dark mode switch with tactile botanical physics:
 *   - Day (Light, LEFT): Sunlit olive-meadow cotton felt with golden-hour light
 *     shafts and a lush 260-floret geodesic white dandelion clock sphere casting
 *     a lacy fibrous shadow down-right across the sculpted pill trough.
 *   - Night (Dark, RIGHT): The flower head glides smoothly across the recessed
 *     channel as a molten sunset-amber wind wave triggers a spiraling launch of
 *     120+ 3D-tumbling feathered parachutes across three bokeh depth planes,
 *     settling into a sculpted twilight receptacle crowned by 14 luminous
 *     remaining curved seeds, dual reflexed bract whorls, and 48 spiral pits.
 *   - Real-time cursor breeze parts and swirls airborne seeds interactively.
 */

export interface DandelionGLOptions {
  initialNight: boolean;
  onPhaseChange?: (label: string) => void;
  onAtmosphere?: (nightBlend: number) => void;
  onLabelUpdate?: (text: 'Light' | 'Dark', xPercent: number, alpha: number) => void;
}

export interface DandelionGL {
  setNight(night: boolean): void;
  snapNight(night: boolean): void;
  replay(night: boolean): void;
  setPointer(normX: number, normY: number, active: boolean): void;
  setVisible(visible: boolean): void;
  destroy(): void;
}

const TAU = Math.PI * 2;
const TRANSITION_SEC = 1.75;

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
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x),
    mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.52;
  mat2 m = mat2(0.82, 0.57, -0.57, 0.82);
  for (int i = 0; i < 3; i++) {
    v += a * vnoise(p);
    p = m * p * 2.07 + vec2(3.1, 7.4);
    a *= 0.48;
  }
  return v;
}
float feltHeight(vec2 p) {
  float macro = vnoise(p * 4.2) * 0.45 + vnoise(p * 9.8) * 0.25;
  float fiber = vnoise(vec2(p.x * 42.0 + p.y * 10.0, p.y * 84.0)) * 0.16
              + vnoise(vec2(p.x * 78.0, p.y * 32.0 - p.x * 14.0)) * 0.14;
  return macro + fiber;
}
`;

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
uniform float uSceneScale;
uniform float uHalfSpan;
uniform float uNight;
uniform float uScatter;
uniform float uGustWave; // 0..1 wave surge sweeping along trough mid-slide
uniform float uTime;
uniform vec2 uHeadPos;

${NOISE_GLSL}
${ACES_GLSL}

float sdCapsule(vec2 p, float halfSpan, float r) {
  vec2 q = vec2(clamp(p.x, -halfSpan, halfSpan), 0.0);
  return length(p - q) - r;
}

// Lush asymmetric spiky calyx silhouette shared by sculpted bracts & palm cast shadow
float calyxMask(vec2 lp, float headR, float softness) {
  float r = length(lp);
  if (r > headR * 1.65) return 0.0;
  float ang = atan(lp.y, lp.x);
  float lenVarA = 0.85 + 0.17 * sin(ang * 3.0 + 0.7) + 0.11 * cos(ang * 5.0 - 0.9);
  float lenVarB = 0.88 + 0.14 * cos(ang * 4.0 - 0.4) + 0.10 * sin(ang * 2.0 + 1.3);
  float bend = 0.10 * sin(r * 2.5 + ang * 2.0);
  float waveA = pow(max(0.0, cos((ang + bend) * 9.0 + 0.28)), 2.1) * lenVarA;
  float waveB = pow(max(0.0, cos((ang - bend * 0.7) * 9.0 + 0.64)), 2.5) * 0.90 * lenVarB;
  float reach = headR * (0.50 + max(waveA * 0.88, waveB * 0.72));
  return smoothstep(reach + softness, reach - softness * 0.85, r);
}

void main() {
  vec2 px = (vUv - 0.5) * uRes;
  vec2 p = px / uSceneScale;

  // 1. Directional bump-mapped tactile cotton-felt substrate
  float eps = 0.012;
  float hC = feltHeight(p);
  float hX = feltHeight(p + vec2(eps, 0.0));
  float hY = feltHeight(p + vec2(0.0, eps));
  vec3 bumpN = normalize(vec3(-(hX - hC) / eps * 0.038, -(hY - hC) / eps * 0.038, 1.0));
  vec3 L = normalize(vec3(-0.56, 0.62, 0.55));
  float diffuse = 0.78 + 0.35 * max(0.0, dot(bumpN, L));

  float sunGrad = smoothstep(6.0, 0.0, length(p - vec2(-2.2, 1.8)));
  float vig = smoothstep(1.3, 6.4, length(p * vec2(0.80, 1.02)));
  float mottle = (fbm(p * 1.45) - 0.5) * 0.085;

  // Warm sunlit olive-meadow felt (Day) -> deep atmospheric midnight-teal felt (Night)
  vec3 dayFelt = vec3(0.325, 0.378, 0.165) + mottle * vec3(0.14, 0.16, 0.09);
  vec3 nightFelt = vec3(0.036, 0.108, 0.128) + mottle * vec3(0.04, 0.08, 0.09);
  vec3 bgBase = mix(dayFelt, nightFelt, uNight);
  vec3 col = bgBase * diffuse * mix(0.70, 1.24, sunGrad) * mix(1.06, 0.62, vig);

  // Diagonal golden-hour sunlight shaft sweeping gently across Day felt
  if (uNight < 0.98) {
    float shaftCoord = p.x * 0.72 + p.y * 0.68 + sin(uTime * 0.25) * 0.12;
    float shaft1 = exp(-pow(shaftCoord + 1.1, 2.0) * 0.55) * 0.16;
    float shaft2 = exp(-pow(shaftCoord - 1.6, 2.0) * 0.85) * 0.11;
    col += vec3(0.95, 0.86, 0.48) * (shaft1 + shaft2) * (1.0 - uNight);
  }

  // Soft twilight moonlight & warm ember bounce halo behind resting Night dandelion crown
  if (uNight > 0.02) {
    float moonWash = exp(-length((p - vec2(uHalfSpan * 0.7, 1.1)) * vec2(0.45, 0.55)) * 0.75);
    col += vec3(0.06, 0.18, 0.26) * moonWash * 0.45 * uNight;
    float emberBounce = exp(-length(p - uHeadPos) * 0.62);
    col += vec3(0.38, 0.09, 0.025) * emberBounce * 0.32 * uNight;
  }

  // 2. Sculpted Recessed Horizontal Capsule Trough
  float dPill = sdCapsule(p, uHalfSpan, 1.0);
  vec2 hCenter = uHeadPos;

  // Lacy organic fibrous shadow of the lush intact Day dandelion sphere
  if (uScatter < 0.94) {
    float puffR = 1.24;
    vec2 shP = p - (hCenter + vec2(0.76, -0.78));
    vec2 ell = vec2(shP.x * 0.88 - shP.y * 0.24, shP.x * 0.24 + shP.y * 0.88) / vec2(1.16, 0.98);
    float shDist = length(ell);
    if (shDist < puffR * 1.28) {
      float rawSh = smoothstep(puffR * 1.15, puffR * 0.18, shDist);
      float ang = atan(ell.y, ell.x);
      float radSpokes = 0.68 + 0.32 * sin(ang * 19.0 + fbm(shP * 4.2) * 3.8);
      float fineFibers = fbm(shP * 6.5 + vec2(1.3, -2.7));
      float porous = mix(0.58, 1.0, smoothstep(0.18, 0.82, radSpokes * 0.55 + fineFibers * 0.55));
      float hub = smoothstep(puffR * 0.56, 0.0, shDist) * 0.72;
      float shAmt = clamp(rawSh * (porous * 0.82 + hub), 0.0, 1.0) * (1.0 - uScatter) * 0.88;
      col *= mix(1.0, 0.09, shAmt);
    }
  }

  // Subtle soft glow from outside edge of bevel lip
  float bevelLip = smoothstep(0.14, 0.0, dPill) * smoothstep(-0.02, 0.03, dPill);
  vec2 gPos = vec2(clamp(p.x, -uHalfSpan, uHalfSpan), 0.0);
  vec2 outN = normalize(p - gPos + vec2(0.0001));
  float bottomRightLit = smoothstep(-0.1, 0.85, dot(outN, normalize(vec2(0.5, -0.86))));
  col += mix(vec3(0.24, 0.28, 0.12), vec3(0.14, 0.26, 0.30), uNight) * bevelLip * bottomRightLit * 0.68;

  // Inside the recessed capsule trough
  if (dPill < 0.015) {
    float mask = smoothstep(0.012, -0.012, dPill);
    vec3 floorCol = bgBase * diffuse * mix(0.58, 0.96, sunGrad) * 0.92;

    // Rich molten sunset-copper / burnt-vermilion twilight trough bed sweeping in with Night!
    if (uNight > 0.002) {
      float sweepX = mix(-uHalfSpan - 1.1, uHalfSpan + 1.1, uNight);
      float fillMask = smoothstep(sweepX + 0.55, sweepX - 0.55, p.x);
      float oGrain = 0.86 + 0.24 * diffuse;
      vec3 duskDeep = vec3(0.32, 0.038, 0.018);
      vec3 duskWarm = vec3(0.76, 0.145, 0.018);
      vec3 duskGold = vec3(0.95, 0.42, 0.06);
      float nearHead = exp(-length(p - hCenter) * 0.62);
      vec3 nightFloor = mix(duskDeep, duskWarm, smoothstep(-uHalfSpan, uHalfSpan * 0.7, p.x) * 0.78 + 0.22);
      nightFloor = mix(nightFloor, duskGold, nearHead * 0.28) * oGrain;
      // Subtle molten shimmer wave ribbon surging through trough mid-transition
      float waveX = mix(-uHalfSpan - 0.6, uHalfSpan + 0.6, clamp(uNight, 0.0, 1.0));
      float waveGlow = exp(-pow(p.x - waveX, 2.0) * 1.4) * uGustWave;
      nightFloor += vec3(1.25, 0.58, 0.14) * waveGlow * 0.75;
      floorCol = mix(floorCol, nightFloor, max(fillMask * smoothstep(0.0, 0.35, uNight), waveGlow * 0.55));
    }

    // Soft feathered burnt-crimson palm shadow cast left-down beneath Night calyx crown
    if (uScatter > 0.04) {
      vec2 cp = p - (hCenter + vec2(-0.56, -0.62));
      vec2 cpSkew = vec2(cp.x * 0.86 + cp.y * 0.22, cp.y * 0.94);
      float palmCore = calyxMask(cpSkew, 1.04, 0.22);
      float palmPen = calyxMask(cpSkew, 1.12, 0.36) * 0.46;
      float palmSh = clamp(max(palmCore, palmPen), 0.0, 1.0) * smoothstep(0.04, 0.55, uScatter);
      floorCol = mix(floorCol, vec3(0.08, 0.008, 0.004), palmSh * 0.84);
    }

    // Organic sphere shadow inside pill floor for Day dandelion
    if (uScatter < 0.94) {
      vec2 shIn = p - (hCenter + vec2(0.76, -0.68));
      float sD = length(vec2(shIn.x * 0.86, shIn.y * 1.02));
      if (sD < 1.32) {
        float angIn = atan(shIn.y, shIn.x);
        float texIn = 0.65 + 0.35 * fbm(shIn * 5.8 + vec2(sin(angIn * 14.0) * 0.4));
        float coreIn = smoothstep(1.24, 0.22, sD) * texIn * (1.0 - uScatter) * 0.88;
        floorCol *= mix(1.0, 0.08, coreIn);
      }
    }

    // Soft sculpted recessed shadow along upper straight wall & curved ends (olive-moss on Day, deep ember on Night)
    float topWall = smoothstep(0.50, 0.98, p.y);
    float topLip = smoothstep(0.56, 0.64, p.y);
    float wallDist = smoothstep(-0.44, -0.02, dPill);
    float upperCast = smoothstep(-0.46, 0.0, dPill) * smoothstep(-0.12, 0.58, dot(outN, normalize(vec2(-0.32, 0.94))));
    float innerAO = max(topLip * 0.66 + topWall * 0.30, upperCast * 0.72) + wallDist * 0.12;
    vec3 aoTint = mix(vec3(0.28, 0.34, 0.17), vec3(0.16, 0.08, 0.04), uScatter);
    floorCol = mix(floorCol, floorCol * aoTint, clamp(innerAO, 0.0, 0.86));

    col = mix(col, floorCol, mask);
  }

  // ---- OVERHAULED NIGHT HERO FLOWER (rendered OVER pill lip so bracts never clip horizontally!) ----
  float calyxShow = smoothstep(0.08, 0.72, uScatter);
  if (calyxShow > 0.01) {
    vec2 hp = p - hCenter;
    float r = length(hp);
    float headR = 0.96;
    if (r < headR * 1.85) {
      // Soft ambient drop shadow floating beneath bracts over lower rim & felt!
      vec2 bShP = p - (hCenter + vec2(-0.14, -0.22));
      float bSh = calyxMask(bShP, headR * 1.05, 0.24) * calyxShow;
      col *= mix(1.0, 0.28, bSh * 0.65);

      float ang = atan(hp.y, hp.x);
      float lenVarA = 0.82 + 0.19 * sin(ang * 3.0 + 0.7) + 0.11 * cos(ang * 5.0 - 0.9);
      float lenVarB = 0.86 + 0.15 * cos(ang * 4.0 - 0.4) + 0.10 * sin(ang * 2.0 + 1.3);
      float bend = 0.14 * sin(r * 2.6 + ang * 2.0);
      float leafA = pow(max(0.0, cos((ang + bend) * 9.0 + 0.28)), 2.5) * lenVarA;
      float leafB = pow(max(0.0, cos((ang - bend * 0.7) * 9.0 + 0.64)), 2.9) * 0.88 * lenVarB;
      float reachA = headR * (0.48 + leafA * 0.86);
      float reachB = headR * (0.44 + leafB * 0.72);
      float maskA = smoothstep(reachA + 0.022, reachA - 0.018, r);
      float maskB = smoothstep(reachB + 0.022, reachB - 0.018, r);
      float bractMask = max(maskA, maskB);

      if (bractMask > 0.001) {
        vec2 dirH = normalize(hp + vec2(0.0001));
        float moonLit = clamp(0.45 + 0.55 * dot(dirH, normalize(vec2(0.55, 0.78))), 0.0, 1.0);
        float isUpper = step(maskB * 0.92, maskA);
        float midrib = mix(
          pow(max(0.0, abs(cos((ang - bend * 0.7) * 9.0 + 0.64))), 8.0),
          pow(max(0.0, abs(cos((ang + bend) * 9.0 + 0.28))), 8.0),
          isUpper
        );
        float fuzz = (fbm(hp * 15.0) - 0.5) * 0.045;
        float microHair = pow(max(0.0, sin(ang * 105.0 + fbm(hp * 24.0) * 2.2)), 10.0) * smoothstep(headR * 0.72, headR * 1.18, r) * 0.22;
        // Rich velvety dark-olive & deep moss-emerald reflexed bracts
        vec3 bractDeep = vec3(0.014, 0.042, 0.032);
        vec3 bractLit = vec3(0.105, 0.225, 0.155);
        vec3 bractCol = mix(bractDeep, bractLit, moonLit * 0.70 + midrib * 0.36 + microHair) + fuzz;
        bractCol *= mix(0.66, 1.08, isUpper);
        float tipEdge = smoothstep(headR * 0.60, headR * 1.24, r);
        float rimLine = smoothstep(0.030, 0.0, abs(r - (isUpper > 0.5 ? reachA : reachB) + 0.016));
        bractCol += vec3(0.78, 0.29, 0.06) * tipEdge * smoothstep(0.32, -0.78, dirH.y) * 0.48;
        bractCol += vec3(0.72, 0.92, 0.96) * rimLine * moonLit * 0.38;
        float domeAO = smoothstep(0.39, 0.69, r);
        bractCol *= mix(0.22, 1.0, domeAO);
        col = mix(col, bractCol, bractMask * calyxShow);
      }

      // Sculpted organic warm olive-sage & champagne-ivory receptacle cushion (NO flat golf-ball polka dots!)
      float domeR = 0.445;
      if (r < domeR + 0.03) {
        float dMask = smoothstep(domeR + 0.016, domeR - 0.016, r);
        vec2 nXY = hp / domeR;
        float nZ = sqrt(max(0.0, 1.0 - dot(nXY, nXY)));
        vec3 dN = normalize(vec3(nXY, nZ));
        float dLit = 0.24 + 0.78 * max(0.0, dot(dN, normalize(vec3(-0.48, 0.60, 0.64))));
        float domeGrain = 0.90 + 0.16 * fbm(hp * 22.0);

        // Organic recessed cellular honeycomb dimples across the curved cushion
        float pit = 0.0;
        float pitRim = 0.0;
        for (int i = 0; i < 48; i++) {
          float fi = float(i) + 0.5;
          float rad = sqrt(fi / 48.0) * domeR * 0.86;
          float th = fi * 2.39996323;
          vec2 dp = vec2(cos(th), sin(th)) * rad;
          float d = length(hp - dp);
          pit = max(pit, smoothstep(0.044, 0.014, d));
          float lip = smoothstep(0.052, 0.028, length(hp - (dp + vec2(0.010, -0.012)))) * (1.0 - smoothstep(0.028, 0.014, d));
          pitRim = max(pitRim, lip);
        }
        // Rich botanical warm olive-moss -> cream-parchment sunlit cushion dome
        vec3 domeBase = mix(vec3(0.30, 0.34, 0.22), vec3(0.76, 0.73, 0.58), dLit) * domeGrain;
        float rimCollar = smoothstep(0.55, 1.0, length(nXY));
        domeBase *= mix(1.0, 0.56, rimCollar);
        // Sculptural golden-amber socket shading blending smoothly into cushion
        domeBase += vec3(0.24, 0.22, 0.14) * pitRim * 0.52;
        domeBase = mix(domeBase, vec3(0.18, 0.11, 0.045), pit * 0.68);
        // Warm sunset-copper rim bounce wrapping lower-left edge facing glowing trough
        float emberWrap = pow(1.0 - nZ, 1.45) * clamp(dot(normalize(nXY + vec2(0.0001)), normalize(vec2(-0.78, -0.45))) * 0.5 + 0.55, 0.0, 1.0);
        domeBase += vec3(0.84, 0.28, 0.05) * emberWrap * 0.68;
        // Cool moonlit silver-cyan rim grazing upper-right crown
        float moonRim = pow(1.0 - nZ, 2.0) * smoothstep(-0.15, 0.85, nXY.x) * smoothstep(-0.1, 0.85, nXY.y);
        domeBase += vec3(0.38, 0.68, 0.82) * moonRim * 0.52;
        col = mix(col, domeBase, dMask * calyxShow);
      }
    }
  }

  fragColor = vec4(toSrgb(aces(col)), 1.0);
}
`;

// Geodesic Intact Dandelion Sphere + 14-Seed Night Crown + 3D-Tumbling Airborne Parachutes
const PAPPUS_VERT = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 aInst0; // x = dx, y = dy, z = dz, w = stalkLen
layout(location = 2) in vec4 aInst1; // x = scatterX, y = scatterY, z = depth, w = launchLag
layout(location = 3) in vec4 aInst2; // x = rotOffset, y = spinRate, z = driftPhase, w = seed

uniform vec2 uRes;
uniform float uSceneScale;
uniform float uTime;
uniform float uScatter; // 0 = Day intact sphere, 1 = Night scattered + crown
uniform vec2 uHeadPos;
uniform vec2 uDayHeadPos;
uniform vec2 uPointer; // scene coords
uniform float uPointerActive;
uniform float uPass; // 0 = intact sphere, 1 = airborne shadows, 2 = airborne parachutes & crown seeds

out vec2 vQuad;
out float vDepth;
out float vMode;
out float vAlpha;
out float vSeed;
out float vShade;
out vec2 vWorldPos;
out float vIsCrown;
out float vTilt; // 3D tumbling foreshortening factor in [0.45..1.0]

void main() {
  vec3 dir = aInst0.xyz;
  float stalkLen = aInst0.w;
  float scX = aInst1.x;
  float scY = aInst1.y;
  float depth = aInst1.z;
  float launchLag = aInst1.w;
  float rotOff = aInst2.x;
  float spinRate = aInst2.y;
  float phase = aInst2.z;
  float seed = aInst2.w;

  float puffR = 1.24;

  // Staggered spiraling release timing per seed
  float pSc = clamp((uScatter - launchLag * 0.28) / (1.0 - launchLag * 0.28), 0.0, 1.0);
  pSc = pSc * pSc * (3.0 - 2.0 * pSc);

  if (uPass < 0.5) {
    // ---- PASS 0: Lush 260-floret intact Day dandelion sphere ----
    if (pSc > 0.92) {
      gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
      return;
    }
    float alpha = 1.0 - smoothstep(0.18, 0.90, pSc);
    vec2 localSphere = dir.xy * puffR * stalkLen * mix(1.0, 1.26, pSc);
    vec2 center = uHeadPos + localSphere;
    float qSize = mix(0.32, 0.42, fract(seed * 4.7)) * mix(0.94, 1.12, (dir.z + 1.0) * 0.5);
    float ang = rotOff + uTime * 0.04;
    float ca = cos(ang), sa = sin(ang);
    vec2 off = vec2(aPos.x * ca - aPos.y * sa, aPos.x * sa + aPos.y * ca) * qSize;
    vec2 ndc = ((center + off) * uSceneScale) / (uRes * 0.5);
    gl_Position = vec4(ndc, clamp(0.5 - dir.z * 0.3, 0.05, 0.95), 1.0);
    vQuad = aPos;
    vDepth = 0.5;
    vMode = 0.0;
    vAlpha = alpha;
    vSeed = seed;
    vShade = mix(0.62, 1.15, clamp((dir.z + 0.55) / 1.55, 0.0, 1.0))
           * mix(0.84, 1.14, clamp(dot(normalize(dir + vec3(0.0001)), normalize(vec3(-0.55, 0.58, 0.60))) * 0.5 + 0.5, 0.0, 1.0));
    vWorldPos = center;
    vIsCrown = 0.0;
    vTilt = 1.0;
    return;
  }

  // ---- PASS 1 & 2: 14 Luminous Partial-Crown Seeds clinging gracefully to the Night receptacle ----
  int idx = gl_InstanceID;
  bool isCrown = (idx < 14);
  if (isCrown) {
    if (uPass < 1.5 || uScatter < 0.22) {
      gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
      return;
    }
    // Asymmetric crescent crown arching gracefully around the upper, right & lower rim of the twilight dome!
    float slotNorm = float(idx) / 13.0;
    float rAng = mix(-1.55, 2.35, slotNorm) + sin(float(idx) * 2.1) * 0.12;
    float sway = sin(uTime * 1.1 + float(idx) * 1.7) * 0.055;
    vec2 outDir = vec2(cos(rAng + sway), sin(rAng + sway));
    float qSize = mix(0.56, 0.72, fract(seed * 3.7));
    float distOut = mix(0.42, 0.50, fract(seed * 2.9)) + qSize * 0.68;
    vec2 center = uHeadPos + outDir * distOut;
    float alignAng = (rAng + sway) - 1.5707963;
    float ca = cos(alignAng), sa = sin(alignAng);
    vec2 off = vec2(aPos.x * ca - aPos.y * sa, aPos.x * sa + aPos.y * ca) * qSize;
    vec2 ndc = ((center + off) * uSceneScale) / (uRes * 0.5);
    gl_Position = vec4(ndc, 0.04, 1.0);
    vQuad = aPos;
    vDepth = 0.14;
    vMode = 1.0;
    vAlpha = smoothstep(0.24, 0.72, uScatter) * mix(0.86, 0.99, fract(seed * 5.3));
    vSeed = seed;
    vShade = 1.0;
    vWorldPos = center;
    vIsCrown = 1.0;
    vTilt = 0.90 + 0.10 * sin(uTime * 0.9 + phase);
    return;
  }

  // ---- Airborne 3D-tumbling feathered parachutes across 3 depth planes ----
  if (pSc <= 0.01) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    return;
  }
  // Keep ~120 balanced airborne specimens so sky reads rich, dreamy & atmospheric
  if (fract(seed * 1.91) > 0.54) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    return;
  }

  vec2 aspectHalf = (uRes * 0.5) / uSceneScale;
  vec2 startP = uDayHeadPos + dir.xy * puffR;
  vec2 endP = vec2((scX * 2.0 - 1.0) * aspectHalf.x * 0.96, (scY * 2.0 - 1.0) * aspectHalf.y * 0.94);
  endP += vec2(sin(uTime * 0.50 + phase), cos(uTime * 0.42 + phase * 1.25)) * (0.16 + depth * 0.22);

  // Gently clear hero Night receptacle crown so it remains dramatically unobstructed!
  vec2 dRec = endP - uHeadPos;
  float rRec = length(dRec);
  if (rRec < 1.72 && rRec > 0.001) {
    endP += (dRec / rRec) * (1.72 - rRec) * 1.02;
  }

  // Interactive real-time cursor breeze parting!
  if (uPointerActive > 0.5) {
    vec2 toSeed = endP - uPointer;
    float dPtr = length(toSeed);
    float breezePush = exp(-dPtr * dPtr * 0.72) * (0.48 + depth * 0.46);
    vec2 dirPtr = dPtr > 0.001 ? toSeed / dPtr : vec2(1.0, 0.0);
    vec2 swirlPtr = vec2(-dirPtr.y, dirPtr.x) * 0.28;
    endP += (dirPtr * 0.95 + swirlPtr) * breezePush * pSc;
  }

  // Graceful curved Fibonacci spiral gust arc mid-flight
  float arcY = sin(pSc * 3.14159) * (fract(seed * 7.3) - 0.42) * 1.65;
  float arcX = sin(pSc * 3.14159) * (0.45 + 0.55 * fract(seed * 3.9));
  vec2 center = mix(startP, endP, pSc) + vec2(arcX, arcY);

  float scale = mix(0.54, 1.06, depth) * mix(0.62, 1.0, pSc);
  float qSize = 0.70 * scale;
  float ang = rotOff + pSc * 1.75 * spinRate + sin(uTime * 0.65 + phase) * 0.20;
  // True 3D tumbling foreshortening!
  float tilt = 0.52 + 0.48 * abs(cos(uTime * (0.35 + fract(seed * 4.1) * 0.42) + phase + pSc * 2.2));
  float ca = cos(ang), sa = sin(ang);
  vec2 localP = vec2(aPos.x * tilt, aPos.y);
  vec2 off = vec2(localP.x * ca - localP.y * sa, localP.x * sa + localP.y * ca) * qSize;

  if (uPass < 1.5) {
    if (depth > 0.65) {
      gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
      return;
    }
    vec2 shCenter = center + vec2(-0.28, -0.32);
    vec2 ndc = ((shCenter + off * 1.05) * uSceneScale) / (uRes * 0.5);
    gl_Position = vec4(ndc, 0.88, 1.0);
    vMode = 2.0;
    vAlpha = clamp(pSc * 2.2, 0.0, 1.0) * 0.22 * (1.0 - depth);
  } else {
    vec2 ndc = ((center + off) * uSceneScale) / (uRes * 0.5);
    gl_Position = vec4(ndc, clamp(0.4 - depth * 0.3, 0.02, 0.85), 1.0);
    vMode = 1.0;
    // Keep typography crystal clear directly over the DARK label!
    float labelClear = smoothstep(0.4, 1.45, length((center - vec2(-0.82, 0.0)) * vec2(0.85, 1.35)));
    vAlpha = clamp(pSc * 2.6, 0.0, 1.0) * mix(0.96, 0.64, depth * 0.68) * mix(0.18, 1.0, labelClear);
  }

  vQuad = aPos;
  vDepth = depth;
  vSeed = seed;
  vShade = 1.0;
  vWorldPos = center;
  vIsCrown = 0.0;
  vTilt = tilt;
}
`;

const PAPPUS_FRAG = /* glsl */ `#version 300 es
precision highp float;

in vec2 vQuad;
in float vDepth;
in float vMode;
in float vAlpha;
in float vSeed;
in float vShade;
in vec2 vWorldPos;
in float vIsCrown;
in float vTilt;

uniform float uHalfSpan;
uniform float uScatter;

out vec4 fragColor;

void main() {
  if (vAlpha <= 0.005) discard;

  if (vMode < 0.5) {
    // ---- Intact geodesic star umbrella hub ----
    float r = length(vQuad);
    if (r > 1.0) discard;
    float a = atan(vQuad.y, vQuad.x);
    float spokes = pow(max(0.0, cos(a * 12.0 + vSeed * 3.1)), 9.5);
    float spokes2 = pow(max(0.0, cos(a * 24.0 + vSeed * 5.7)), 14.0) * 0.65;
    float rays = max(spokes, spokes2) * smoothstep(1.0, 0.22, r) * smoothstep(0.0, 0.12, r);
    float hub = exp(-r * r * 68.0);
    float mask = clamp((rays + hub) * vAlpha, 0.0, 1.0);
    if (mask < 0.02) discard;
    vec3 col = mix(vec3(0.96, 0.95, 0.90), vec3(1.0, 0.99, 0.96), hub * 0.55 + 0.45) * clamp(vShade, 0.78, 1.15);
    fragColor = vec4(col, mask);
    return;
  }

  if (vMode > 1.5) {
    // ---- Soft parachute cast shadow ----
    vec2 uc = vQuad - vec2(0.0, 0.24);
    float d = length(uc);
    if (d > 0.72) discard;
    float s = exp(-d * d * 5.2) * vAlpha;
    fragColor = vec4(0.02, 0.05, 0.06, s);
    return;
  }

  // ---- Curved feathery shuttlecock parachute + bowed straw stem + ribbed amber-mahogany achene ----
  vec2 uc = vQuad - vec2(0.0, 0.22);
  float r = length(uc);
  float a = atan(uc.y, uc.x);

  float bendDir = (fract(vSeed * 4.3) > 0.5) ? 1.0 : -1.0;
  float aCurved = a + r * r * 0.28 * bendDir;
  float sharpness = mix(20.0, 4.4, clamp((vDepth - 0.56) / 0.44, 0.0, 1.0));
  float fanClip = vIsCrown > 0.5 ? smoothstep(-0.56, 0.36, uc.y) : 1.0;
  float lenMod = 0.88 + 0.15 * sin(aCurved * 5.0 + vSeed * 7.1);
  // Primary silk rays + fine secondary feather barbs
  float spokeWave = max(
    pow(max(0.0, cos(aCurved * 13.0 + vSeed * 1.9)), sharpness),
    pow(max(0.0, cos(aCurved * 26.0 + 0.24 + vSeed * 2.7)), sharpness * 1.15) * 0.62
  );
  float umbrellaR = (vIsCrown > 0.5 ? 0.68 : 0.70) * lenMod;
  float radialFade = smoothstep(umbrellaR + mix(0.02, 0.14, vDepth * 0.6), umbrellaR * 0.34, r)
                   * smoothstep(0.0, 0.05, r) * fanClip;
  float silkyHalo = exp(-r * r * mix(13.5, 5.4, vDepth * 0.6)) * mix(0.26, 0.40, vDepth) * fanClip;
  float fluffMask = clamp(spokeWave * radialFade * 0.96 + silkyHalo, 0.0, 1.0);
  float pin = exp(-r * r * 115.0) * (vIsCrown > 0.5 ? 0.55 : 0.88);
  fluffMask = clamp(fluffMask + pin, 0.0, 1.0);

  // Dual environmental bounce: sunset-copper over trough + cool moonlit silver-cyan across felt!
  vec2 qPill = vec2(clamp(vWorldPos.x, -uHalfSpan, uHalfSpan), 0.0);
  float dPill = length(vWorldPos - qPill) - 1.0;
  float overTrough = smoothstep(0.95, -0.35, dPill) * smoothstep(0.22, 0.82, uScatter);

  vec3 silkPearl = vec3(0.98, 0.96, 0.92);
  vec3 coolMoon = vec3(0.70, 0.88, 0.96);
  vec3 warmAmber = vec3(1.0, 0.64, 0.30);
  vec3 col = mix(coolMoon, silkPearl, smoothstep(-0.65, 0.55, uc.y) * 0.64 + 0.36);
  float underBounce = smoothstep(0.38, -0.56, uc.y) * 0.68 + 0.32;
  col = mix(col, warmAmber, max(overTrough * underBounce * 0.58, vIsCrown * 0.38));
  // Subtle luminous amber-ivory rim glow through clinging twilight crown parachutes
  if (vIsCrown > 0.5) {
    col += vec3(0.42, 0.24, 0.10) * exp(-r * r * 5.8) * 0.55;
  }
  // Subtle glinting highlight along tilted edge
  col += vec3(0.24, 0.22, 0.18) * (1.0 - vTilt) * fluffMask;
  col = mix(col, vec3(1.0, 0.98, 0.92), pin * 0.62);
  float alpha = fluffMask;

  // Slender bowed straw-ivory beak stem connecting parachute knot to ribbed amber achene
  if (vQuad.y < 0.22 && vQuad.y > -0.78) {
    float tStem = (0.22 - vQuad.y) / 0.94;
    float stemX = -sin(tStem * 1.15) * 0.072;
    float dStem = abs(vQuad.x - stemX);
    float stemMask = smoothstep(mix(0.022, 0.044, vDepth * 0.5), 0.004, dStem) * step(tStem, 0.96);
    if (stemMask > 0.02) {
      vec3 stemCol = mix(vec3(0.86, 0.78, 0.58), warmAmber, overTrough * 0.30);
      col = mix(col, stemCol, stemMask);
      alpha = max(alpha, stemMask * 0.92);
    }

    vec2 seedPos = vec2(-sin(0.96 * 1.15) * 0.072, -0.71);
    vec2 sd = vQuad - seedPos;
    vec2 srd = vec2(sd.x * 0.96 - sd.y * 0.26, sd.x * 0.26 + sd.y * 0.96) / vec2(0.052, 0.108);
    srd.x *= mix(1.18, 0.86, smoothstep(0.9, -0.9, srd.y));
    float sLen = length(srd);
    float seedMask = smoothstep(1.0 + vDepth * 0.24, 0.62, sLen);
    if (seedMask > 0.02) {
      float ribLit = smoothstep(-0.6, 0.7, -srd.x) * 0.55 + 0.45 * (0.5 + 0.5 * cos(srd.x * 11.0));
      vec3 acheneDark = vec3(0.24, 0.10, 0.032);
      vec3 acheneHi = mix(vec3(0.62, 0.38, 0.14), vec3(0.88, 0.38, 0.12), overTrough * 0.45);
      col = mix(col, mix(acheneDark, acheneHi, ribLit * 0.70), seedMask);
      alpha = max(alpha, seedMask * 0.98);
    }
  }

  alpha *= vAlpha;
  if (alpha < 0.015) discard;
  fragColor = vec4(col, alpha);
}
`;

// Soft backlit creamy backing veil + golden seed core + crisp outer fuzz bristles for Day sphere
const CORE_VERT = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
uniform vec2 uRes;
uniform float uSceneScale;
uniform vec2 uHeadPos;
out vec2 vLocal;
void main() {
  float r = 1.46;
  vec2 ndc = ((uHeadPos + aPos * r) * uSceneScale) / (uRes * 0.5);
  gl_Position = vec4(ndc, 0.65, 1.0);
  vLocal = aPos;
}
`;

const CORE_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vLocal;
out vec4 fragColor;
uniform float uScatter;

void main() {
  float alpha = clamp(1.0 - uScatter * 1.45, 0.0, 1.0);
  if (alpha <= 0.01) discard;
  float r = length(vLocal);
  if (r > 1.0) discard;

  // Softly feathered airy backing veil (ZERO hard circular disc halo edge!)
  float veil = smoothstep(0.88, 0.14, r) * 0.48;
  // Rich warm golden-ochre botanical seed center clearly peeking behind delicate white pappus spokes!
  float core = exp(-r * r * 8.2) * 0.78;
  float coreRim = exp(-pow(r - 0.34, 2.0) * 32.0) * 0.24;
  float a = atan(vLocal.y, vLocal.x);
  float fuzz1 = pow(max(0.0, cos(a * 78.0 + sin(r * 11.0) * 0.6)), 7.5);
  float fuzz2 = pow(max(0.0, cos(a * 43.0 - r * 3.8)), 11.5) * 0.88;
  float fuzz = max(fuzz1, fuzz2) * smoothstep(1.0, 0.66, r) * smoothstep(0.54, 0.80, r) * 0.98;
  float rimMist = exp(-pow(r - 0.83, 2.0) * 24.0) * 0.24;

  vec3 col = mix(vec3(0.94, 0.92, 0.86), vec3(0.42, 0.24, 0.08), core * 0.82);
  col += vec3(0.88, 0.68, 0.32) * coreRim;
  col = mix(col, vec3(1.0, 0.99, 0.95), clamp(fuzz + rimMist, 0.0, 1.0));
  float outA = clamp((veil + fuzz + rimMist + core * 0.42) * alpha, 0.0, 1.0);
  if (outA < 0.01) discard;
  fragColor = vec4(col, outA);
}
`;

// Ambient floating wind-mote dust / pollen specks catching golden & silver light
const MOTE_VERT = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 aInst; // x = hx, y = hy, z = size, w = phase
uniform vec2 uRes;
uniform float uTime;
uniform float uNight;
out vec2 vQ;
out float vA;
out float vWarm;
void main() {
  vec2 pos = (aInst.xy - 0.5) * uRes;
  pos.x += sin(uTime * 0.36 + aInst.w) * 28.0 + uTime * 8.0 * (0.4 + fract(aInst.w));
  pos.x = mod(pos.x + uRes.x * 0.55, uRes.x * 1.1) - uRes.x * 0.55;
  pos.y += cos(uTime * 0.28 + aInst.w * 1.4) * 22.0;
  float sz = aInst.z * (uRes.y / 540.0);
  vec2 ndc = (pos + aPos * sz) / (uRes * 0.5);
  gl_Position = vec4(ndc, 0.01, 1.0);
  vQ = aPos;
  vA = (0.35 + 0.45 * sin(uTime * 1.9 + aInst.w)) * mix(0.45, 0.85, uNight);
  vWarm = fract(aInst.w * 2.13);
}
`;

const MOTE_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vQ;
in float vA;
in float vWarm;
uniform float uNight;
out vec4 fragColor;
void main() {
  float d = length(vQ);
  if (d > 1.0) discard;
  float glow = exp(-d * d * 4.0) * vA;
  vec3 dayCol = vec3(1.0, 0.94, 0.68);
  vec3 nightCol = mix(vec3(0.76, 0.92, 1.0), vec3(1.0, 0.72, 0.38), vWarm);
  fragColor = vec4(mix(dayCol, nightCol, uNight) * glow, glow);
}
`;

// ---------------------------------------------------------------------------
// Helpers & Buffers
// ---------------------------------------------------------------------------

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error(`Dandelion GL shader error: ${info}`);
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
    throw new Error(`Dandelion GL link error: ${info}`);
  }
  return p;
}

function buildFloretInstances(count = 260): Float32Array {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const data: number[] = [];
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const z = 1 - 1.56 * t;
    const cz = clamp(z, -0.58, 0.99);
    const r = Math.sqrt(Math.max(0, 1 - cz * cz));
    const th = golden * i;
    const dx = Math.cos(th) * r;
    const dy = Math.sin(th) * r;

    const h1 = hash(i * 3.19 + 11.7);
    const h2 = hash(i * 7.41 + 47.3);
    const h3 = hash(i * 2.83 + 89.9);
    const h4 = hash(i * 11.17 + 23.1);
    const h5 = hash(i * 5.63 + 131.4);

    // Outer-right florets release slightly earlier as wind wave strikes
    const launchLag = clamp((1 - (dx * 0.5 + 0.5)) * 0.65 + h3 * 0.35, 0, 1);
    const scX = clamp(0.03 + h1 * 0.94, 0.02, 0.98);
    const scY = clamp(0.04 + h2 * 0.92, 0.03, 0.97);
    const depth = h4 > 0.78 ? mix(0.72, 1.0, h5) : h4 < 0.26 ? mix(0.05, 0.28, h5) : mix(0.30, 0.70, h5);

    data.push(
      dx,
      dy,
      cz,
      mix(0.84, 1.08, h1),
      scX,
      scY,
      depth,
      launchLag,
      h1 * TAU,
      (h2 - 0.5) * 1.5,
      h4 * TAU,
      h3 + i * 0.013
    );
  }
  return new Float32Array(data);
}

function buildMoteInstances(count = 44): Float32Array {
  const data: number[] = [];
  for (let i = 0; i < count; i++) {
    data.push(
      hash(i * 5.13 + 7.2),
      hash(i * 8.41 + 19.3),
      mix(1.8, 5.2, hash(i * 3.77 + 31.1)),
      hash(i * 9.29 + 43.7) * TAU
    );
  }
  return new Float32Array(data);
}

// ---------------------------------------------------------------------------
// Public Engine Factory
// ---------------------------------------------------------------------------

export function createDandelionGL(
  canvas: HTMLCanvasElement,
  options: DandelionGLOptions
): DandelionGL | null {
  const gl = canvas.getContext('webgl2', {
    antialias: true,
    alpha: false,
    depth: true,
    premultipliedAlpha: false,
    powerPreference: 'high-performance',
  });
  if (!gl) return null;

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
  let coreProg: WebGLProgram;
  let pappusProg: WebGLProgram;
  let moteProg: WebGLProgram;
  try {
    bgProg = linkProgram(gl, BG_VERT, BG_FRAG);
    coreProg = linkProgram(gl, CORE_VERT, CORE_FRAG);
    pappusProg = linkProgram(gl, PAPPUS_VERT, PAPPUS_FRAG);
    moteProg = linkProgram(gl, MOTE_VERT, MOTE_FRAG);
  } catch (err) {
    console.error(err);
    return null;
  }

  const bgU = {
    res: gl.getUniformLocation(bgProg, 'uRes'),
    sceneScale: gl.getUniformLocation(bgProg, 'uSceneScale'),
    halfSpan: gl.getUniformLocation(bgProg, 'uHalfSpan'),
    night: gl.getUniformLocation(bgProg, 'uNight'),
    scatter: gl.getUniformLocation(bgProg, 'uScatter'),
    gustWave: gl.getUniformLocation(bgProg, 'uGustWave'),
    time: gl.getUniformLocation(bgProg, 'uTime'),
    headPos: gl.getUniformLocation(bgProg, 'uHeadPos'),
  };
  const cU = {
    res: gl.getUniformLocation(coreProg, 'uRes'),
    sceneScale: gl.getUniformLocation(coreProg, 'uSceneScale'),
    headPos: gl.getUniformLocation(coreProg, 'uHeadPos'),
    scatter: gl.getUniformLocation(coreProg, 'uScatter'),
  };
  const pU = {
    res: gl.getUniformLocation(pappusProg, 'uRes'),
    sceneScale: gl.getUniformLocation(pappusProg, 'uSceneScale'),
    time: gl.getUniformLocation(pappusProg, 'uTime'),
    scatter: gl.getUniformLocation(pappusProg, 'uScatter'),
    headPos: gl.getUniformLocation(pappusProg, 'uHeadPos'),
    dayHeadPos: gl.getUniformLocation(pappusProg, 'uDayHeadPos'),
    pointer: gl.getUniformLocation(pappusProg, 'uPointer'),
    pointerActive: gl.getUniformLocation(pappusProg, 'uPointerActive'),
    pass: gl.getUniformLocation(pappusProg, 'uPass'),
    halfSpan: gl.getUniformLocation(pappusProg, 'uHalfSpan'),
  };
  const mU = {
    res: gl.getUniformLocation(moteProg, 'uRes'),
    time: gl.getUniformLocation(moteProg, 'uTime'),
    night: gl.getUniformLocation(moteProg, 'uNight'),
  };

  const bgVao = gl.createVertexArray()!;
  const quadVerts = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
  const quadVbo = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, quadVbo);
  gl.bufferData(gl.ARRAY_BUFFER, quadVerts, gl.STATIC_DRAW);

  const coreVao = gl.createVertexArray()!;
  gl.bindVertexArray(coreVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadVbo);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const FLORET_COUNT = 260;
  const floretData = buildFloretInstances(FLORET_COUNT);
  const pappusVao = gl.createVertexArray()!;
  gl.bindVertexArray(pappusVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadVbo);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const instVbo = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, instVbo);
  gl.bufferData(gl.ARRAY_BUFFER, floretData, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 48, 0);
  gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 48, 16);
  gl.vertexAttribDivisor(2, 1);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 48, 32);
  gl.vertexAttribDivisor(3, 1);

  const MOTE_COUNT = 44;
  const moteData = buildMoteInstances(MOTE_COUNT);
  const moteVao = gl.createVertexArray()!;
  gl.bindVertexArray(moteVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadVbo);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const moteVbo = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, moteVbo);
  gl.bufferData(gl.ARRAY_BUFFER, moteData, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 16, 0);
  gl.vertexAttribDivisor(1, 1);
  gl.bindVertexArray(null);

  const HALF_SPAN = 2.42;
  let isNight = options.initialNight;
  let transitioning = false;
  let elapsed = TRANSITION_SEC;
  let fromNight = isNight ? 1 : 0;
  let toNight = isNight ? 1 : 0;
  let time = 0;
  let visible = false;
  let pointerX = 0.5;
  let pointerY = 0.5;
  let pointerActive = false;
  let viewW = 960;
  let viewH = 720;
  let lastNow = performance.now();
  let lastPhase = '';
  let lastAtmoCall = 0;
  let rafId = 0;
  // Declared before resize() to prevent TDZ ReferenceError
  let dirty = true;

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    viewW = Math.max(320, Math.round(rect.width * dpr));
    viewH = Math.max(240, Math.round(rect.height * dpr));
    if (canvas.width !== viewW || canvas.height !== viewH) {
      canvas.width = viewW;
      canvas.height = viewH;
      dirty = true;
    }
  };
  const obs = new ResizeObserver(resize);
  obs.observe(canvas);
  resize();

  const render = () => {
    const u = transitioning ? clamp(elapsed / TRANSITION_SEC, 0, 1) : 1;
    const eased = smoother(u);
    const nightBlend = mix(fromNight, toNight, eased);
    const scatterT = nightBlend;
    const gustWave = transitioning ? Math.sin(u * Math.PI) : 0;

    const headX = mix(-HALF_SPAN, HALF_SPAN, nightBlend);
    const headY = transitioning ? Math.sin(u * Math.PI) * 0.08 * (toNight > fromNight ? 1 : -1) : 0;

    const phaseLabel = transitioning
      ? toNight > fromNight
        ? 'Wind Gust · Scattering'
        : 'Breeze Rewind · Gathering'
      : nightBlend >= 0.5
        ? 'Twilight Crown'
        : 'Sunlit Meadow';
    if (phaseLabel !== lastPhase) {
      lastPhase = phaseLabel;
      options.onPhaseChange?.(phaseLabel);
    }

    const labelText: 'Light' | 'Dark' = nightBlend >= 0.5 ? 'Dark' : 'Light';
    const labelX = nightBlend >= 0.5 ? -22 : 14;
    const labelAlpha = clamp(1 - gustWave * 0.72, 0.25, 1);
    options.onLabelUpdate?.(labelText, labelX, labelAlpha);

    const nowMs = performance.now();
    if (nowMs - lastAtmoCall > 60 || !transitioning) {
      lastAtmoCall = nowMs;
      options.onAtmosphere?.(nightBlend);
    }

    const sceneScale = Math.min(viewH * 0.148, viewW * 0.105);
    const ptrSceneX = ((pointerX - 0.5) * viewW) / sceneScale;
    const ptrSceneY = ((0.5 - pointerY) * viewH) / sceneScale;

    gl.viewport(0, 0, viewW, viewH);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 1. Felt substrate, golden-hour shafts, trough, sunset-copper wave, shadows & twilight hero calyx
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(bgProg);
    gl.uniform2f(bgU.res, viewW, viewH);
    gl.uniform1f(bgU.sceneScale, sceneScale);
    gl.uniform1f(bgU.halfSpan, HALF_SPAN);
    gl.uniform1f(bgU.night, nightBlend);
    gl.uniform1f(bgU.scatter, scatterT);
    gl.uniform1f(bgU.gustWave, gustWave);
    gl.uniform1f(bgU.time, time);
    gl.uniform2f(bgU.headPos, headX, headY);
    gl.bindVertexArray(bgVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    // 2. Lush sunlit halo veil & core behind intact Day dandelion sphere
    if (scatterT < 0.72) {
      gl.useProgram(coreProg);
      gl.uniform2f(cU.res, viewW, viewH);
      gl.uniform1f(cU.sceneScale, sceneScale);
      gl.uniform2f(cU.headPos, headX, headY);
      gl.uniform1f(cU.scatter, scatterT);
      gl.bindVertexArray(coreVao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    // 3. Pappus Instanced Passes
    gl.useProgram(pappusProg);
    gl.uniform2f(pU.res, viewW, viewH);
    gl.uniform1f(pU.sceneScale, sceneScale);
    gl.uniform1f(pU.time, time);
    gl.uniform1f(pU.scatter, scatterT);
    gl.uniform2f(pU.headPos, headX, headY);
    gl.uniform2f(pU.dayHeadPos, -HALF_SPAN, 0);
    gl.uniform2f(pU.pointer, ptrSceneX, ptrSceneY);
    gl.uniform1f(pU.pointerActive, pointerActive ? 1.0 : 0.0);
    gl.uniform1f(pU.halfSpan, HALF_SPAN);
    gl.bindVertexArray(pappusVao);

    if (scatterT > 0.01) {
      gl.uniform1f(pU.pass, 1.0);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, FLORET_COUNT);
    }
    if (scatterT < 0.94) {
      gl.uniform1f(pU.pass, 0.0);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, FLORET_COUNT);
    }
    if (scatterT > 0.01) {
      gl.uniform1f(pU.pass, 2.0);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, FLORET_COUNT);
    }

    // 4. Ambient floating wind-mote dust specks
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.useProgram(moteProg);
    gl.uniform2f(mU.res, viewW, viewH);
    gl.uniform1f(mU.time, time);
    gl.uniform1f(mU.night, nightBlend);
    gl.bindVertexArray(moteVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, MOTE_COUNT);

    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  };

  let lastSwDraw = 0;
  const tick = (now: number) => {
    rafId = requestAnimationFrame(tick);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;
    if (!visible) return;
    if (isSoftwareGl && !transitioning && !pointerActive && now - lastSwDraw < 280 && !dirty) {
      return;
    }
    if (isSoftwareGl && transitioning && now - lastSwDraw < 140) {
      return;
    }
    lastSwDraw = now;
    dirty = false;
    time += dt;

    if (transitioning) {
      elapsed += dt;
      if (elapsed >= TRANSITION_SEC) {
        elapsed = TRANSITION_SEC;
        transitioning = false;
        dirty = true;
      }
    }

    render();
  };

  render();
  rafId = requestAnimationFrame(tick);

  return {
    setNight(night: boolean) {
      isNight = night;
      fromNight = transitioning ? mix(fromNight, toNight, smoother(clamp(elapsed / TRANSITION_SEC, 0, 1))) : (night ? 0 : 1);
      toNight = night ? 1 : 0;
      transitioning = true;
      elapsed = 0;
      dirty = true;
    },
    snapNight(night: boolean) {
      isNight = night;
      fromNight = night ? 1 : 0;
      toNight = night ? 1 : 0;
      transitioning = false;
      elapsed = TRANSITION_SEC;
      dirty = true;
      render();
    },
    replay(night: boolean) {
      isNight = night;
      fromNight = night ? 0 : 1;
      toNight = night ? 1 : 0;
      transitioning = true;
      elapsed = 0;
      dirty = true;
    },
    setPointer(normX: number, normY: number, active: boolean) {
      pointerX = normX;
      pointerY = normY;
      pointerActive = active;
    },
    setVisible(v: boolean) {
      visible = v;
    },
    destroy() {
      cancelAnimationFrame(rafId);
      obs.disconnect();
      gl.deleteBuffer(quadVbo);
      gl.deleteBuffer(instVbo);
      gl.deleteBuffer(moteVbo);
      gl.deleteVertexArray(bgVao);
      gl.deleteVertexArray(coreVao);
      gl.deleteVertexArray(pappusVao);
      gl.deleteVertexArray(moteVao);
      gl.deleteProgram(bgProg);
      gl.deleteProgram(coreProg);
      gl.deleteProgram(pappusProg);
      gl.deleteProgram(moteProg);
    },
  };
}

/**
 * Snowflake Crystal Light/Dark Toggle — Photographic WebGL2 Refractive Ice Engine
 * + Paired FX Overlay (crisp 6-point micro-snowflakes, angular glass shards,
 *   bright pinpoint stars, soft circular bokeh orbs, melt wind streaks).
 *
 * Replicates reference frames s_01_day -> s_02_freeze_pre -> s_03_night -> s_04_thaw_mid:
 *   - Day (LEFT): Buttery cream Venetian plaster with subtle trowel texture,
 *     deep taupe upper-left cast shadow inside pill track, sculpted matte
 *     porcelain-white concave medallion puck with crisp recessed 6-point
 *     snowflake intaglio SDF & sparkling shattered glass frost rim specks.
 *   - Night (RIGHT): Deep midnight sapphire-indigo frozen glass, organic
 *     domain-warped Voronoi crystalline hoarfrost cave border (zero twigs!),
 *     crisp snowdrift ridge clinging inside track bottom lip & viewport floor,
 *     and a colossal 3D refractive glass dendritic ice crystal shaded from a
 *     768px sculpted bevel heightfield with Fresnel sky reflection, IOR 1.31
 *     background refraction, chromatic dispersion & blinding chamfer glints.
 */

import {
  createSnowBankState,
  DEFAULT_GROUND_BINS,
  DEFAULT_TRACK_BINS,
  evaluateSnowflakeChoreography,
  scoopSnowBank,
  stepSnowBanks,
} from '../engine/snowflake';

export interface SnowflakeEngineOptions {
  initialNight: boolean;
  onPhaseChange?: (label: string) => void;
  onAtmosphere?: (nightBlend: number) => void;
}

export interface SnowflakeEngine {
  setNight(night: boolean): void;
  snapNight(night: boolean): void;
  replay(night: boolean): void;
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
uniform float uNightBlend;
uniform float uFreezeWave;
uniform float uThawWave;
uniform float uCrystalScale;
uniform float uCrystalSpin;
uniform float uMedallionScale;
uniform float uThawFlash;
uniform float uThawSwirl;
uniform float uHoverFrost;
uniform float uMeltRipple;
uniform float uSnowAlpha;
uniform float uDirection; // 1.0 = freeze, 0.0 = thaw
uniform vec2 uPtr;
uniform sampler2D uCrystalTex;
uniform sampler2D uSnowMapTex;

const float PI = 3.14159265;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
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
    p = rot * p * 2.03 + vec2(13.7, 7.1);
    a *= 0.5;
  }
  return v;
}

// Fast faceted Voronoi edge noise for authentic crystalline frost rime clusters
float voronoiEdge(vec2 x) {
  vec2 n = floor(x);
  vec2 f = fract(x);
  float md = 8.0;
  float md2 = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash22(n + g);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < md) {
        md2 = md;
        md = d;
      } else if (d < md2) {
        md2 = d;
      }
    }
  }
  return sqrt(md2) - sqrt(md);
}

float sdCapsule(vec2 p, vec2 a, vec2 b, float r) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - r;
}

float sdSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}

// Delicate 6-point snowflake intaglio SDF carved into porcelain Day medallion
float sdSnowflakeIntaglio(vec2 p, float r) {
  float ang = atan(p.y, p.x);
  float sector = PI / 3.0;
  float a = mod(ang + sector * 0.5, sector) - sector * 0.5;
  vec2 q = vec2(cos(a), abs(sin(a))) * length(p);
  float d = sdSegment(q, vec2(0.0, 0.0), vec2(r, 0.0));
  d = min(d, sdSegment(q, vec2(r * 0.36, 0.0), vec2(r * 0.60, r * 0.24)));
  d = min(d, sdSegment(q, vec2(r * 0.56, 0.0), vec2(r * 0.78, r * 0.22)));
  d = min(d, sdSegment(q, vec2(r * 0.74, 0.0), vec2(r * 0.90, r * 0.14)));
  // Inner hexagonal ring fillet
  float hexD = sdSegment(q, vec2(r * 0.28, 0.0), vec2(r * 0.28 * 0.5, r * 0.28 * 0.866));
  return min(d, hexD);
}

// Shared pill & knob geometry calibrated tightly to s_01_day.png & s_03_night.png
const float PILL_R = 0.188;
const float HALF_SPAN = 0.268;

vec3 renderDayWorld(vec2 p, float knobX, float meltRipple) {
  float dPill = sdCapsule(p, vec2(-HALF_SPAN, 0.0), vec2(HALF_SPAN, 0.0), PILL_R);
  // Subtle buttery cream Venetian plaster trowel wash
  float plaster = fbm(p * 3.8 + fbm(p * 1.9) * 0.65);
  float fineGrit = (noise(p * 240.0) - 0.5) * 0.012;
  vec3 wallCol = mix(vec3(0.922, 0.888, 0.816), vec3(0.968, 0.946, 0.892), plaster) + fineGrit;
  // Ultra-subtle warm perimeter framing matching s_01_day.png
  float cornerV = length(p * vec2(0.75, 1.05));
  wallCol *= mix(1.015, 0.945, smoothstep(0.35, 1.15, cornerV));

  vec3 col = wallCol;

  // Razor-crisp bright lower-right chamfer highlight around carved pill opening
  vec2 outN = normalize(vec2(
    sdCapsule(p + vec2(0.002, 0.0), vec2(-HALF_SPAN, 0.0), vec2(HALF_SPAN, 0.0), PILL_R) -
    sdCapsule(p - vec2(0.002, 0.0), vec2(-HALF_SPAN, 0.0), vec2(HALF_SPAN, 0.0), PILL_R),
    sdCapsule(p + vec2(0.0, 0.002), vec2(-HALF_SPAN, 0.0), vec2(HALF_SPAN, 0.0), PILL_R) -
    sdCapsule(p - vec2(0.0, 0.002), vec2(-HALF_SPAN, 0.0), vec2(HALF_SPAN, 0.0), PILL_R)
  ) + 1e-5);
  float botBevel = smoothstep(0.009, 0.0, dPill) * smoothstep(-0.002, 0.003, dPill) * smoothstep(0.15, -0.85, outN.y);
  col = mix(col, vec3(0.99, 0.98, 0.95), botBevel * 0.65);

  float pillMask = smoothstep(0.0022, -0.002, dPill);
  if (pillMask > 0.001) {
    // Warm sunlit recessed ivory floor
    vec3 floorCol = mix(vec3(0.96, 0.93, 0.865), vec3(0.905, 0.868, 0.792), clamp((p.y + PILL_R) / (PILL_R * 2.0), 0.0, 1.0));
    floorCol += (fbm(p * 7.5) - 0.5) * 0.02 + fineGrit * 0.6;

    // Deep soft warm-taupe cast shadow down from top-left inner wall (signature of s_01_day.png)
    vec2 sp = p - vec2(0.018, -0.024);
    float dSh = sdCapsule(sp, vec2(-HALF_SPAN, 0.0), vec2(HALF_SPAN, 0.0), PILL_R);
    float topWallAO = smoothstep(-0.08, 0.012, dSh) * smoothstep(-0.1, 0.75, outN.y + (-outN.x * 0.25));
    float innerEdgeAO = smoothstep(-0.036, 0.0, dPill) * 0.28;
    vec3 shTint = vec3(0.56, 0.49, 0.40);
    floorCol = mix(floorCol, floorCol * shTint, clamp(topWallAO * 0.88 + innerEdgeAO * 0.45, 0.0, 0.82));

    // Soft cast shadow from porcelain medallion falling down-right inside pill
    float kR = PILL_R * 0.855;
    float dKnobSh = length(p - vec2(knobX + 0.018, -0.022)) - kR;
    floorCol = mix(floorCol, floorCol * vec3(0.58, 0.52, 0.44), smoothstep(0.045, -0.01, dKnobSh) * 0.45);

    col = mix(col, floorCol, pillMask);
  }

  // Soft liquid defrost ripple rings gliding across cream plaster on thaw
  if (meltRipple > 0.01) {
    float dr = length(p - vec2(knobX, 0.0));
    float ring = sin(dr * 36.0 - (1.0 - meltRipple) * 14.0) * exp(-dr * 2.2);
    col += vec3(0.05, 0.045, 0.035) * ring * meltRipple * 0.65;
  }

  return col;
}

vec3 renderNightBackdrop(vec2 p, float aspect, float crystalX, float snowAlpha, bool withSnowBanks) {
  float dPill = sdCapsule(p, vec2(-HALF_SPAN, 0.0), vec2(HALF_SPAN, 0.0), PILL_R);

  // Deep midnight sapphire-indigo glass substrate matching s_03_night.png
  float centerGlow = exp(-length((p - vec2(crystalX * 0.6, -0.05)) * vec2(1.0, 1.35)) * 2.15);
  float lowCenterGlow = exp(-length((p - vec2(0.08, -0.38)) * vec2(1.05, 2.2)) * 2.8);
  vec3 bg = mix(vec3(0.068, 0.118, 0.212), vec3(0.145, 0.228, 0.375), centerGlow * 0.85);
  bg += vec3(0.24, 0.34, 0.52) * lowCenterGlow * 0.55;

  // Fine frozen glass micro-grain
  bg += (noise(p * 210.0) - 0.5) * 0.018;

  // Authentic moody deep-steel crystalline HOARFROST CAVE BORDER (matching s_03_night.png!)
  vec2 wp = p * vec2(1.0 / (0.54 * aspect), 1.0 / 0.49);
  float warpA = fbm(p * 4.8 + vec2(1.4, -0.8));
  float warpB = fbm(p * 11.5 + vec2(-2.1, 3.3) + warpA * 0.92);
  float caveDist = length(wp * vec2(0.95, 1.05) + (vec2(warpA, warpB) - 0.5) * 0.24);
  // Wide dark sapphire-navy clear halo hugging the recessed switch track
  float frostMask = smoothstep(0.68, 1.08, caveDist + (warpA - 0.45) * 0.28);

  // Feathery dendritic hoarfrost texture (NOT bright puffy clouds!)
  float rimeCoarse = fbm(p * 16.0 + warpA * 1.6);
  float rimeFine = fbm(p * 42.0 + warpB * 2.1);
  float rimeMicro = noise(p * 118.0 + rimeFine * 2.5);
  float ridgeFern = pow(1.0 - abs(fbm(p * 28.0 + warpA * 1.4) * 2.0 - 1.0), 3.6);
  float ridgeFine = pow(1.0 - abs(fbm(p * 56.0 - warpB * 1.6) * 2.0 - 1.0), 4.0);
  float frostTex = clamp(rimeCoarse * 0.26 + rimeFine * 0.28 + ridgeFern * 0.34 + ridgeFine * 0.24 + rimeMicro * 0.14, 0.0, 1.0);
  // Crisp delicate sub-pixel frost needle glints using smooth radial cells
  vec2 sCell = p * 64.0;
  vec2 sId = floor(sCell);
  vec2 sF = fract(sCell) - hash22(sId);
  float sparkFrost = exp(-dot(sF, sF) * 34.0) * step(0.84, hash21(sId + 3.1)) * frostMask;

  vec3 frostDark = vec3(0.115, 0.175, 0.288);
  vec3 frostBright = vec3(0.46, 0.57, 0.72);
  vec3 frostCol = mix(frostDark, frostBright, frostTex) + vec3(0.92, 0.97, 1.0) * sparkFrost * 0.85;
  // Subtle lower frost bounce catching snowbank light
  frostCol += vec3(0.12, 0.19, 0.32) * lowCenterGlow;
  bg = mix(bg, frostCol, frostMask * clamp(0.28 + 0.58 * frostTex, 0.0, 0.84));

  vec3 col = bg;

  // Crisp abyssal dark navy carved pill cavity + inner bottom snowbank
  float pillMask = smoothstep(0.0024, -0.002, dPill);
  if (pillMask > 0.001) {
    float tY = clamp((p.y + PILL_R) / (PILL_R * 2.0), 0.0, 1.0);
    vec3 trk = mix(vec3(0.115, 0.198, 0.345), vec3(0.020, 0.040, 0.088), smoothstep(0.0, 0.95, tY));
    // Soft sapphire illumination glowing behind crystal on right
    trk += vec3(0.16, 0.28, 0.48) * exp(-length(p - vec2(crystalX, 0.0)) * 3.8) * 0.68;

    // Deep dramatic inner wall occlusion shadow on upper-left arc
    vec2 outN = normalize(vec2(
      sdCapsule(p + vec2(0.002, 0.0), vec2(-HALF_SPAN, 0.0), vec2(HALF_SPAN, 0.0), PILL_R) -
      sdCapsule(p - vec2(0.002, 0.0), vec2(-HALF_SPAN, 0.0), vec2(HALF_SPAN, 0.0), PILL_R),
      sdCapsule(p + vec2(0.0, 0.002), vec2(-HALF_SPAN, 0.0), vec2(HALF_SPAN, 0.0), PILL_R) -
      sdCapsule(p - vec2(0.0, 0.002), vec2(-HALF_SPAN, 0.0), vec2(HALF_SPAN, 0.0), PILL_R)
    ) + 1e-5);
    float wallAO = smoothstep(-0.048, 0.0, dPill) * smoothstep(-0.18, 0.78, outN.y - outN.x * 0.35);
    trk *= mix(1.0, 0.10, wallAO * 0.86);

    // Sculpted 3D inner pill track snowbank driven by live interactive heightfield (Row 1 of uSnowMapTex)
    if (withSnowBanks) {
      float trkU = clamp((p.x - (-HALF_SPAN - PILL_R)) / (2.0 * (HALF_SPAN + PILL_R)), 0.0, 1.0);
      vec2 trkData = texture(uSnowMapTex, vec2(trkU, 0.75)).rg;
      float trkH = trkData.r;
      float trkFluff = trkData.g;
      float trkMicro = fbm(vec2(p.x * 38.0 - uTime * 0.08, 2.3)) * 0.006 + noise(vec2(p.x * 84.0, 1.7)) * 0.0022;
      float ridgeH = -PILL_R + trkH * 0.052 + trkMicro * smoothstep(0.05, 0.35, trkH);
      float endMask = smoothstep(-HALF_SPAN - PILL_R * 0.98, -HALF_SPAN - PILL_R * 0.32, p.x);
      float bankMask = smoothstep(ridgeH + 0.0045, ridgeH - 0.0022, p.y) * endMask * smoothstep(0.015, 0.14, trkH);
      if (bankMask > 0.002) {
        float depthIn = clamp((ridgeH - p.y) / max(trkH * 0.052, 0.008), 0.0, 1.0);
        float topCrest = smoothstep(0.32, 0.0, depthIn);
        // Slope normal from neighboring texels for realistic 3D sunlit rim vs shaded trough
        float hL = texture(uSnowMapTex, vec2(clamp(trkU - 0.025, 0.0, 1.0), 0.75)).r;
        float hR = texture(uSnowMapTex, vec2(clamp(trkU + 0.025, 0.0, 1.0), 0.75)).r;
        float slope = clamp((hL - hR) * 5.2, -1.0, 1.0);
        vec3 snowShade = vec3(0.42, 0.56, 0.76);
        vec3 snowBody  = vec3(0.76, 0.85, 0.96);
        vec3 snowCrest = vec3(0.97, 0.99, 1.0);
        vec3 snowCol = mix(snowBody, snowShade, smoothstep(0.25, 0.95, depthIn));
        snowCol = mix(snowCol, snowCrest, clamp(topCrest * (0.78 + 0.25 * slope) + trkFluff * 0.32, 0.0, 1.0));
        // Diamond-dust crystalline glints twinkling along freshly drifted powder
        vec2 spCell = p * 92.0;
        vec2 spId = floor(spCell);
        vec2 spF = fract(spCell) - hash22(spId);
        float glitter = exp(-dot(spF, spF) * 28.0) * pow(0.5 + 0.5 * sin(uTime * 5.2 + hash21(spId) * 24.0), 5.0) * step(0.74, hash21(spId + 7.3));
        snowCol += vec3(1.0) * glitter * (0.75 + trkFluff * 0.85);
        // Warm amber bounce during early thaw flash
        snowCol += vec3(1.0, 0.78, 0.44) * topCrest * uThawFlash * 0.65;
        trk = mix(trk, snowCol, bankMask);
      }

      // Soft skimming spindrift powder wisp drifting across inner track snow crest
      float trkDriftDist = p.y - ridgeH;
      if (trkDriftDist > -0.002 && trkDriftDist < 0.022 && trkH > 0.14) {
        float sd = fbm(vec2(p.x * 16.0 - uTime * 1.15, p.y * 52.0)) *
                   exp(-pow(trkDriftDist / 0.009, 2.0)) * endMask;
        trk += vec3(0.84, 0.92, 1.0) * smoothstep(0.38, 0.86, sd) * 0.26 * snowAlpha;
      }
    }

    // Thin razor icy lip catch along bottom-left inner curve
    float lipRim = smoothstep(-0.009, 0.0, dPill) * smoothstep(-0.1, -0.85, outN.y);
    trk += vec3(0.58, 0.72, 0.88) * lipRim * 0.34;

    col = mix(col, trk, pillMask);
  }

  if (withSnowBanks && p.y < -0.36) {
    // -------------------------------------------------------------------------
    // Lush Sculpted 3D Ground Snowbank (Viewport Floor, Row 0 of uSnowMapTex)
    // -------------------------------------------------------------------------
    float gU = clamp((p.x / (0.5 * aspect)) * 0.5 + 0.5, 0.0, 1.0);
    vec2 gData = texture(uSnowMapTex, vec2(gU, 0.25)).rg;
    float gH = gData.r;
    float gFluff = gData.g;
    // Crisp micro-dune texture on top of real-time interactive snow heightfield
    float gMicro = fbm(vec2(p.x * 14.0 - uTime * 0.04, 1.1)) * 0.012 +
                   noise(vec2(p.x * 46.0, 3.7)) * 0.003;
    float floorBank = -0.502 + gH * 0.086 + gMicro * smoothstep(0.06, 0.35, gH);
    float fBankMask = smoothstep(floorBank + 0.0055, floorBank - 0.0025, p.y) * smoothstep(0.015, 0.14, gH);

    // Airy wind-swept ground spindrift sheets gliding just above the rolling snow dunes
    float aboveFloor = p.y - floorBank;
    if (aboveFloor > -0.004 && aboveFloor < 0.062 && gH > 0.14) {
      float windX = p.x * 5.8 - uTime * 0.72;
      float driftA = fbm(vec2(windX, p.y * 30.0 + sin(uTime * 0.45) * 0.3));
      float driftB = fbm(vec2(windX * 1.9 + 4.1 - uTime * 0.35, p.y * 44.0));
      float wisp = smoothstep(0.42, 0.88, driftA * 0.65 + driftB * 0.35) *
                   exp(-pow(max(aboveFloor, 0.0) / 0.025, 1.65));
      col = mix(col, vec3(0.84, 0.91, 1.0), wisp * 0.36 * snowAlpha);
    }

    if (fBankMask > 0.002) {
      float gDepth = clamp((floorBank - p.y) / max(gH * 0.086, 0.014), 0.0, 1.0);
      float gCrest = smoothstep(0.28, 0.0, gDepth);
      float gL = texture(uSnowMapTex, vec2(clamp(gU - 0.016, 0.0, 1.0), 0.25)).r;
      float gR = texture(uSnowMapTex, vec2(clamp(gU + 0.016, 0.0, 1.0), 0.25)).r;
      float gSlope = clamp((gL - gR) * 5.8, -1.0, 1.0);
      // Subtle rolling shadow drifts across the snowbank surface
      float duneShade = fbm(vec2(p.x * 11.0, p.y * 18.0));
      vec3 fDeep  = vec3(0.30, 0.43, 0.62);
      vec3 fMid   = vec3(0.66, 0.77, 0.90);
      vec3 fTop   = vec3(0.96, 0.985, 1.0);
      vec3 floorSnow = mix(fMid, fDeep, smoothstep(0.20, 0.95, gDepth));
      floorSnow *= mix(0.86, 1.06, duneShade);
      floorSnow = mix(floorSnow, fTop, clamp(gCrest * (0.76 + 0.26 * gSlope) + gFluff * 0.34, 0.0, 1.0));
      // Soft sparkling powder crystals glittering on the ground snow
      vec2 gc = p * 78.0;
      vec2 gId = floor(gc);
      vec2 gF = fract(gc) - hash22(gId);
      float gGlint = exp(-dot(gF, gF) * 24.0) * pow(0.5 + 0.5 * sin(uTime * 4.4 + hash21(gId) * 29.0), 4.0) * step(0.68, hash21(gId + 11.7));
      floorSnow += vec3(1.0) * gGlint * (0.72 + gFluff * 0.95);
      // Warm golden rim reflection as thaw sunlight breaks overhead
      floorSnow += vec3(1.0, 0.76, 0.42) * gCrest * uThawFlash * 0.78;
      // Soft blue AO shadow just under bottom rim edge
      floorSnow *= mix(1.0, 0.78, smoothstep(0.76, 1.0, gDepth));
      col = mix(col, floorSnow, fBankMask);
    }
  }

  return col;
}

void main() {
  vec2 uv = vUv;
  float aspect = uRes.x / max(uRes.y, 1.0);
  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y - 0.5);

  float knobX = mix(-HALF_SPAN, HALF_SPAN, uSlideT);
  float crystalX = HALF_SPAN;

  // Render Day & Night worlds (Day gets refracted if needed only during transition)
  vec3 dayCol = vec3(0.0);
  vec3 nightBg = vec3(0.0);
  vec3 col = vec3(0.0);

  if (uNightBlend < 0.998) {
    dayCol = renderDayWorld(p, knobX, uMeltRipple);
  }
  if (uNightBlend > 0.002) {
    nightBg = renderNightBackdrop(p, aspect, crystalX, uSnowAlpha, true);
  }

  // -------------------------------------------------------------------------
  // Organic Multi-Beat Flash-Freeze / Warm-Thaw Shockwave Composite
  // -------------------------------------------------------------------------
  if (uNightBlend <= 0.002) {
    col = dayCol;
  } else if (uNightBlend >= 0.998) {
    col = nightBg;
  } else {
    float maxDiag = length(vec2(aspect, 1.0)) * 0.88;
    if (uDirection > 0.5) {
      // FREEZE: dark sapphire jagged frost circle explodes OUTWARD from RIGHT crystal center (snow_grid_1 row 2!)
      vec2 origin = vec2(HALF_SPAN, 0.0);
      float dist = length(p - origin);
      float jag = 1.0 + 0.125 * fbm(p * 14.0 + vec2(uTime * 0.3, -uTime * 0.2))
                + 0.042 * sin(atan(p.y, p.x - origin.x) * 16.0);
      float wRad = uFreezeWave * maxDiag;
      float blend = smoothstep(wRad + 0.024, wRad - 0.022, dist * jag);
      col = mix(dayCol, nightBg, blend);
      // Crisp feathery icy-white crystalline frost rim ring hugging expanding circle!
      float ringNoise = 0.55 + 0.90 * fbm(p * 26.0 + uTime * 0.6);
      float crest = exp(-pow((dist * jag - wRad) / (0.028 * ringNoise), 2.0));
      float outerMist = exp(-pow((dist * jag - (wRad + 0.018)) / 0.048, 2.0)) * 0.42;
      col = mix(col, vec3(0.95, 0.985, 1.0), clamp((crest * 0.92 + outerMist * 0.45) * smoothstep(0.0, 0.06, uFreezeWave), 0.0, 1.0));
    } else {
      // THAW: lush billowing warm cream-gold heat wave expands OUTWARD from LEFT knob (snow_ground_zoom2 row 3!)
      vec2 origin = vec2(-HALF_SPAN, 0.0);
      float dist = length(p - origin);
      float cloudJag = 1.0 + 0.145 * fbm(p * 8.8 - vec2(uTime * 0.45, 0.0)) + 0.055 * fbm(p * 20.0 + vec2(0.0, uTime * 0.3));
      float wRad = uThawWave * maxDiag;
      float blend = smoothstep(wRad + 0.115, wRad - 0.095, dist * cloudJag);
      col = mix(nightBg, dayCol, blend);
      // Billowing warm golden-amber vapor rim glowing around expanding thaw cloud
      float cloudNoise = 0.6 + 0.8 * fbm(p * 18.0 - vec2(uTime * 0.4, 0.0));
      float heatEdge = exp(-pow((dist * cloudJag - wRad) / (0.088 * cloudNoise), 2.0)) * smoothstep(0.02, 0.14, uThawWave);
      col += mix(vec3(0.92, 0.70, 0.40), vec3(1.0, 0.93, 0.76), cloudNoise * 0.55) * heatEdge * 0.52;
    }
  }

  // Silky concentric white vapor/liquid swirl arcs sweeping cream plaster during thaw (snow_grid_2 row 5 panels 2-4!)
  if (uThawSwirl > 0.01) {
    vec2 sp = p - vec2(-HALF_SPAN, 0.0);
    float sr = length(sp);
    float ang = atan(sp.y, sp.x);
    float swirlArc = pow(0.5 + 0.5 * sin(sr * 34.0 - uTime * 9.0 + sin(ang * 3.0) * 1.4), 3.0);
    float arcMask = smoothstep(0.08, 0.36, fbm(vec2(ang * 2.4 + sr * 4.0, sr * 8.0 - uTime * 1.8)));
    float falloff = smoothstep(0.11, 0.22, sr) * exp(-sr * 2.1);
    col += vec3(1.0, 0.99, 0.96) * swirlArc * arcMask * falloff * uThawSwirl * 0.44;
  }

  // Blinding warm golden sunlight orb flashing straight behind the crystal as thaw starts (snow_grid_2 row 5 panel 1!)
  if (uThawFlash > 0.01) {
    float dFlash = length(p - vec2(knobX - 0.01, 0.0));
    float core = exp(-pow(dFlash / 0.115, 2.0));
    float halo = exp(-pow(dFlash / 0.28, 1.55));
    col += (vec3(1.0, 0.96, 0.80) * core * 1.65 + vec3(1.0, 0.72, 0.34) * halo * 0.92) * uThawFlash;
  }

  // -------------------------------------------------------------------------
  // Day Matte Porcelain-White Concave Medallion Knob + Recessed Intaglio SDF
  // -------------------------------------------------------------------------
  float discAlpha = clamp(uMedallionScale * 1.15, 0.0, 1.0);
  if (discAlpha > 0.005) {
    float kR = PILL_R * 0.855 * mix(0.24, 1.0, clamp(uMedallionScale, 0.0, 1.06));
    vec2 kp = p - vec2(knobX, 0.0);
    float kr = length(kp);
    float discMask = smoothstep(kR + 0.0025, kR - 0.002, kr);
    if (discMask > 0.001) {
      float rn = kr / kR; // 0..1
      // Thick rounded rim descending gently into a shallow satin concave dish!
      float hProfile = rn < 0.72 ? (0.48 + 0.22 * smoothstep(0.0, 0.72, rn * rn)) :
                       0.70 + 0.14 * sin(clamp((rn - 0.72) / 0.28, 0.0, 1.0) * PI);
      // Carve crisp delicate 6-point snowflake intaglio inside the shallow dish
      float dIntaglio = sdSnowflakeIntaglio(kp, kR * 0.50);
      float groove = smoothstep(0.0042, 0.0008, dIntaglio);

      vec2 epsX = vec2(0.002, 0.0);
      vec2 epsY = vec2(0.0, 0.002);
      float gR = smoothstep(0.0042, 0.0008, sdSnowflakeIntaglio(kp + epsX, kR * 0.50));
      float gU = smoothstep(0.0042, 0.0008, sdSnowflakeIntaglio(kp + epsY, kR * 0.50));
      vec2 dishSlope = (kp / max(kr, 0.001)) * (rn < 0.72 ? 0.58 * rn : (rn < 0.86 ? 0.35 : -1.55 * (rn - 0.84)));
      vec3 kn = normalize(vec3(-dishSlope.x * 0.65 + (gR - groove) * 1.4,
                               -dishSlope.y * 0.65 + (gU - groove) * 1.4,
                               1.0));

      vec3 L = normalize(vec3(-0.55, 0.65, 0.52));
      float diff = max(dot(kn, L), 0.0);
      float spec = pow(max(dot(kn, normalize(L + vec3(0.0, 0.0, 1.0))), 0.0), 34.0);
      // Warm matte porcelain-ivory concave puck blending seamlessly with cream plaster (s_01_day!)
      vec3 porc = mix(vec3(0.908, 0.884, 0.840), vec3(0.982, 0.974, 0.952), 0.42 + 0.58 * diff);
      porc *= mix(1.0, 0.915, groove * 0.78);
      porc += vec3(1.0, 0.99, 0.96) * spec * 0.22;
      // Soft organic translucent silver-ice rim frost patches + reactive hover frost shimmer (snow_grid_1 row 1!)
      float patchMask = smoothstep(0.42, 0.78, fbm(kp * 26.0 + vec2(2.3, -1.7)));
      float hoverBoost = uHoverFrost * smoothstep(0.76, 0.99, rn) * (0.45 + 0.75 * patchMask);
      float rimCrystal = clamp(
        smoothstep(0.86, 0.99, rn) * smoothstep(0.10, -0.58, kp.y / kR - kp.x / kR * 0.28) * (0.35 + 0.85 * patchMask) +
        hoverBoost * 0.85,
        0.0, 1.0
      );
      float crack = pow(1.0 - smoothstep(0.0, 0.22, voronoiEdge(kp * 38.0)), 2.8) * patchMask;
      porc = mix(porc, vec3(0.78, 0.85, 0.94), rimCrystal * 0.52);
      porc += vec3(0.98, 0.99, 1.0) * rimCrystal * crack * 0.52;
      // Subtle soft edge bevel AO darkening
      porc *= mix(1.0, 0.74, smoothstep(0.92, 1.0, rn) * (1.0 - max(kn.y, 0.0) * 0.52));
      col = mix(col, porc, discMask * discAlpha);
    }
  }

  // -------------------------------------------------------------------------
  // Colossal 3D Refractive Glass Dendritic Ice Crystal (Night Hero!)
  // -------------------------------------------------------------------------
  if (uCrystalScale > 0.015) {
    float cSize = PILL_R * 3.32 * uCrystalScale;
    float rot = sin(uTime * 0.34) * 0.022 + (uPtr.x - 0.5) * 0.045 + uCrystalSpin;
    float cR = cos(-rot);
    float sR = sin(-rot);

    // 1. Soft crystal-shaped cast drop shadow onto dark track behind-right
    vec2 shp = p - vec2(knobX + 0.018, -0.024);
    vec2 shUv = vec2(cR * shp.x - sR * shp.y, sR * shp.x + cR * shp.y) / cSize + 0.5;
    if (shUv.x > 0.0 && shUv.x < 1.0 && shUv.y > 0.0 && shUv.y < 1.0) {
      float shA = texture(uCrystalTex, shUv).a;
      col *= mix(1.0, 0.40, shA * clamp(uCrystalScale, 0.0, 1.0) * 0.68);
    }

    // 2. Sculpted translucent dark-sapphire refractive glass ice shading from 768px heightfield!
    vec2 cp = p - vec2(knobX, 0.0);
    vec2 cUv = vec2(cR * cp.x - sR * cp.y, sR * cp.x + cR * cp.y) / cSize + 0.5;
    if (cUv.x > 0.0 && cUv.x < 1.0 && cUv.y > 0.0 && cUv.y < 1.0) {
      vec4 hSample = texture(uCrystalTex, cUv);
      float cAlpha = hSample.a * clamp(uCrystalScale * 1.12, 0.0, 1.0);
      if (cAlpha > 0.01) {
        float eps = 1.6 / 768.0;
        float hL = texture(uCrystalTex, cUv - vec2(eps, 0.0)).r;
        float hR = texture(uCrystalTex, cUv + vec2(eps, 0.0)).r;
        float hD = texture(uCrystalTex, cUv - vec2(0.0, eps)).r;
        float hU = texture(uCrystalTex, cUv + vec2(0.0, eps)).r;
        // Steep faceted quartz-ice bevel normal
        vec3 N = normalize(vec3((hL - hR) * 7.6, (hD - hU) * 7.6, 0.48));

        // Fast single-sample background refraction + chromatic dispersion tint (3x faster than triple backdrop eval!)
        vec2 refractOff = N.xy * 0.048;
        vec3 bgRefr = renderNightBackdrop(p + refractOff, aspect, crystalX, uSnowAlpha, false);
        vec3 refracted = vec3(
          col.r * 0.68 + bgRefr.r * 0.34,
          col.g * 0.62 + bgRefr.g * 0.38,
          col.b * 0.54 + bgRefr.b * 0.46
        );

        // Deeper smoky indigo crystal interior so midnight blue shines vividly through facets!
        float ridge = smoothstep(0.48, 0.96, hSample.r);
        vec3 iceTint = mix(vec3(0.11, 0.17, 0.29), vec3(0.56, 0.71, 0.90), ridge * 0.52);
        vec3 V = vec3(0.0, 0.0, 1.0);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4);

        // Twin macro studio lights creating razor-sharp white ice facet specular glints
        vec3 L1 = normalize(vec3(-0.64, 0.70, 0.36) + vec3((uPtr.x - 0.5) * 0.22, (0.5 - uPtr.y) * 0.16, 0.0));
        vec3 L2 = normalize(vec3(0.60, -0.32, 0.72));
        float spec1 = pow(max(dot(N, normalize(L1 + V)), 0.0), 54.0);
        float specSharp = pow(max(dot(N, normalize(L1 + V)), 0.0), 190.0);
        float spec2 = pow(max(dot(N, normalize(L2 + V)), 0.0), 36.0);
        float diffIce = max(dot(N, L1), 0.0);

        vec3 glassCol = mix(refracted * 0.80, iceTint, 0.22 + 0.30 * fresnel);
        glassCol += vec3(0.52, 0.68, 0.88) * diffIce * 0.32;
        glassCol += vec3(0.78, 0.90, 1.0) * fresnel * 0.85;
        glassCol += vec3(1.0, 1.0, 1.0) * (spec1 * 1.05 + specSharp * 1.85 + spec2 * 0.48);
        // Razor crisp icy white chamfer rim tracing silhouette
        float edgeRim = smoothstep(0.05, 0.36, cAlpha) * (1.0 - smoothstep(0.68, 0.98, cAlpha));
        glassCol += vec3(0.86, 0.94, 1.0) * edgeRim * 0.56;

        col = mix(col, glassCol, cAlpha);
      }
    }
  }

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

interface Flake {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vrot: number;
  depth: number; // 0 = sharp crystal, 1 = soft bokeh orb
  kind: number; // 0 = 6-point snowflake, 1 = bright pinpoint star, 2 = angular ice shard, 3 = soft bokeh orb
  phase: number;
}

interface BurstShard {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  size: number;
  life: number;
  maxLife: number;
  streak: boolean;
  puff?: boolean;
}

const TAU = Math.PI * 2;
const FREEZE_SEC = 1.45;
const THAW_SEC = 1.65;

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const rand = (seed: number) => {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
};

/**
 * Generates a high-resolution 768×768 sculpted 3D bevel heightfield (R = height, A = alpha)
 * modeling an organic macro-photographed dendritic ice snowflake with thick refractive ribs,
 * feathered crystalline side fronds, jagged diamond platelets, and central hexagonal prism.
 */
function buildCrystalHeightfield(size = 768): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d')!;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const R = size * 0.455;

  g.clearRect(0, 0, size, size);
  g.save();
  g.translate(cx, cy);

  /** Paint a beveled 3D prism ridge (dark sloping outer skirt rising to bright central ridge!) */
  const drawBeveledBlade = (length: number, halfW: number, seed: number, ridgeH = 255) => {
    const segs = 12;
    const layers = [
      { wMul: 1.0, val: Math.round(ridgeH * 0.34), alpha: 0.96 },
      { wMul: 0.72, val: Math.round(ridgeH * 0.58), alpha: 0.96 },
      { wMul: 0.46, val: Math.round(ridgeH * 0.80), alpha: 0.96 },
      { wMul: 0.22, val: Math.round(ridgeH * 0.98), alpha: 1.0 },
    ];
    for (const ly of layers) {
      g.beginPath();
      g.moveTo(0, 0);
      for (let s = 1; s < segs; s++) {
        const t = s / segs;
        const env = Math.sin(Math.pow(t, 0.56) * Math.PI * 0.94);
        const ser = 0.74 + 0.52 * rand(seed + s * 3.1);
        g.lineTo(-halfW * ly.wMul * env * ser, -length * t);
      }
      g.lineTo(0, -length);
      for (let s = segs - 1; s >= 1; s--) {
        const t = s / segs;
        const env = Math.sin(Math.pow(t, 0.56) * Math.PI * 0.94);
        const ser = 0.74 + 0.52 * rand(seed + s * 5.7 + 19);
        g.lineTo(halfW * ly.wMul * env * ser, -length * t);
      }
      g.closePath();
      g.fillStyle = `rgba(${ly.val}, ${ly.val}, ${ly.val}, ${ly.alpha})`;
      g.fill();
    }
  };

  for (let i = 0; i < 6; i++) {
    g.save();
    g.rotate((i * Math.PI) / 3);
    const armSeed = i * 53.1 + 7.7;

    // 1. Subtle crystalline shoulder wings bridging adjacent arms near hub
    g.fillStyle = 'rgba(135, 135, 135, 0.34)';
    g.beginPath();
    g.moveTo(0, -R * 0.10);
    g.lineTo(R * 0.18, -R * 0.22);
    g.lineTo(R * 0.13, -R * 0.32);
    g.lineTo(0, -R * 0.25);
    g.lineTo(-R * 0.13, -R * 0.32);
    g.lineTo(-R * 0.18, -R * 0.22);
    g.closePath();
    g.fill();

    // 2. Airy delicate feathered dendritic side fronds + rime barbs (negative space lets midnight indigo shine through!)
    const tiers = [
      { y: -R * 0.24, len: R * 0.24, w: R * 0.025, sub: 2 },
      { y: -R * 0.38, len: R * 0.34, w: R * 0.028, sub: 3 },
      { y: -R * 0.52, len: R * 0.38, w: R * 0.027, sub: 3 },
      { y: -R * 0.66, len: R * 0.28, w: R * 0.022, sub: 2 },
      { y: -R * 0.79, len: R * 0.19, w: R * 0.017, sub: 1 },
      { y: -R * 0.89, len: R * 0.10, w: R * 0.012, sub: 0 },
    ];
    tiers.forEach((tier, tIdx) => {
      for (const side of [-1, 1]) {
        const len = tier.len * (0.86 + 0.26 * rand(armSeed + tIdx * 9 + side * 4));
        g.save();
        g.translate(0, tier.y);
        g.rotate(side * (1.03 + 0.05 * (rand(armSeed + tIdx * 3 + side) - 0.5)));
        drawBeveledBlade(len, tier.w, armSeed + tIdx * 11 + side * 5, 232);

        for (let k = 1; k <= tier.sub; k++) {
          const frac = k / (tier.sub + 1.15);
          const sLen = len * (0.36 - frac * 0.12) * (0.82 + 0.34 * rand(armSeed + k * 7 + tIdx));
          for (const s2 of [-1, 1]) {
            g.save();
            g.translate(0, -len * frac);
            g.rotate(s2 * 1.02);
            drawBeveledBlade(sLen, tier.w * 0.48, armSeed + k * 13 + s2 * 7, 215);
            g.restore();
          }
        }
        g.restore();
      }
    });

    // 3. Thick central sculpted arm shaft with crisp V-ridge crown
    drawBeveledBlade(R, R * 0.058, armSeed + 99, 255);

    // 4. Sculpted mid-shaft diamond crystal knot platelet
    const ky = -R * 0.44;
    g.fillStyle = 'rgba(202, 202, 202, 0.92)';
    g.beginPath();
    g.moveTo(0, ky - R * 0.085);
    g.lineTo(R * 0.075, ky);
    g.lineTo(0, ky + R * 0.068);
    g.lineTo(-R * 0.075, ky);
    g.closePath();
    g.fill();

    g.restore();
  }

  // Central thick sculpted hexagonal star hub
  const hubR = R * 0.155;
  const hubSteps = [
    { m: 1.0, val: 165 },
    { m: 0.72, val: 215 },
    { m: 0.38, val: 255 },
  ];
  for (const hs of hubSteps) {
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI * 0.5;
      const px = Math.cos(a) * hubR * hs.m;
      const py = Math.sin(a) * hubR * hs.m;
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.closePath();
    g.fillStyle = `rgba(${hs.val}, ${hs.val}, ${hs.val}, 1)`;
    g.fill();
  }

  g.restore();
  return c;
}

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    console.error('Snowflake GL shader error:', gl.getShaderInfoLog(s));
    gl.deleteShader(s);
    return null;
  }
  return s;
}

function drawMicroFlake(
  fx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rot: number,
  alpha: number
) {
  fx.save();
  fx.translate(x, y);
  fx.rotate(rot);
  fx.strokeStyle = `rgba(238, 248, 255, ${alpha})`;
  fx.lineWidth = Math.max(0.85, r * 0.15);
  fx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    fx.beginPath();
    fx.moveTo(0, 0);
    fx.lineTo(0, -r);
    fx.stroke();
    if (r > 3.8) {
      fx.beginPath();
      fx.moveTo(-r * 0.28, -r * 0.52);
      fx.lineTo(0, -r * 0.72);
      fx.lineTo(r * 0.28, -r * 0.52);
      fx.stroke();
    }
    fx.rotate(Math.PI / 3);
  }
  fx.restore();
}

export function createSnowflakeEngine(
  glCanvas: HTMLCanvasElement,
  fxCanvas: HTMLCanvasElement,
  options: SnowflakeEngineOptions
): SnowflakeEngine | null {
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
    console.error('Snowflake GL link error:', gl.getProgramInfoLog(prog));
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

  // Upload sculpted 768px dendritic crystal heightfield texture
  const crystalCanvas = buildCrystalHeightfield(768);
  const crystalTex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, crystalTex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, crystalCanvas);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.generateMipmap(gl.TEXTURE_2D);

  const uni = (name: string) => gl.getUniformLocation(prog, name);
  const uRes = uni('uRes');
  const uTime = uni('uTime');
  const uSlideT = uni('uSlideT');
  const uNightBlend = uni('uNightBlend');
  const uFreezeWave = uni('uFreezeWave');
  const uThawWave = uni('uThawWave');
  const uCrystalScale = uni('uCrystalScale');
  const uCrystalSpin = uni('uCrystalSpin');
  const uMedallionScale = uni('uMedallionScale');
  const uThawFlash = uni('uThawFlash');
  const uThawSwirl = uni('uThawSwirl');
  const uHoverFrost = uni('uHoverFrost');
  const uMeltRipple = uni('uMeltRipple');
  const uSnowAlpha = uni('uSnowAlpha');
  const uDirection = uni('uDirection');
  const uPtr = uni('uPtr');
  const uCrystalTex = uni('uCrystalTex');
  const uSnowMapTex = uni('uSnowMapTex');

  // Dynamic 1D heightfield texture (Row 0 = bottom ground snow, Row 1 = inner pill track snow)
  const snowMapW = DEFAULT_GROUND_BINS;
  const snowMapBytes = new Uint8Array(snowMapW * 2 * 4);
  const snowMapTex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, snowMapTex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, snowMapW, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, snowMapBytes);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const snowBank = createSnowBankState(DEFAULT_GROUND_BINS, DEFAULT_TRACK_BINS, options.initialNight ? 1 : 0);

  const uploadSnowMap = () => {
    for (let i = 0; i < snowMapW; i++) {
      const idx = i * 4;
      snowMapBytes[idx] = Math.round(clamp(snowBank.ground[i], 0, 1) * 255);
      snowMapBytes[idx + 1] = Math.round(clamp(snowBank.groundFluff[i], 0, 1) * 255);
      snowMapBytes[idx + 2] = 0;
      snowMapBytes[idx + 3] = 255;
    }
    const trackLen = snowBank.track.length;
    for (let i = 0; i < snowMapW; i++) {
      const tx = (i / (snowMapW - 1)) * (trackLen - 1);
      const i0 = Math.floor(tx);
      const i1 = Math.min(trackLen - 1, i0 + 1);
      const f = tx - i0;
      const h = snowBank.track[i0] * (1 - f) + snowBank.track[i1] * f;
      const fl = snowBank.trackFluff[i0] * (1 - f) + snowBank.trackFluff[i1] * f;
      const idx = (snowMapW + i) * 4;
      snowMapBytes[idx] = Math.round(clamp(h, 0, 1) * 255);
      snowMapBytes[idx + 1] = Math.round(clamp(fl, 0, 1) * 255);
      snowMapBytes[idx + 2] = 0;
      snowMapBytes[idx + 3] = 255;
    }
    gl.bindTexture(gl.TEXTURE_2D, snowMapTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, snowMapW, 2, gl.RGBA, gl.UNSIGNED_BYTE, snowMapBytes);
  };

  // Cached soft Gaussian powder puff sprite (created once — zero per-frame gradient allocation & zero soap-bubble edges!)
  const puffSprite = document.createElement('canvas');
  puffSprite.width = 64;
  puffSprite.height = 64;
  {
    const pg = puffSprite.getContext('2d')!;
    const grad = pg.createRadialGradient(32, 32, 0, 32, 32, 31);
    grad.addColorStop(0, 'rgba(248, 252, 255, 0.92)');
    grad.addColorStop(0.28, 'rgba(226, 239, 255, 0.56)');
    grad.addColorStop(0.62, 'rgba(196, 220, 248, 0.18)');
    grad.addColorStop(1, 'rgba(170, 202, 242, 0)');
    pg.fillStyle = grad;
    pg.fillRect(0, 0, 64, 64);
  }

  // Rich depth mix matching s_03_night.png: micro-snowflakes, sharp star dots, angular glass triangles, bokeh orbs
  const flakes: Flake[] = [];
  for (let i = 0; i < 145; i++) {
    const pick = rand(i * 5.3 + 1.9);
    const kind = pick < 0.28 ? 0 : pick < 0.64 ? 1 : pick < 0.80 ? 2 : 3;
    const depth = kind === 3 ? mix(0.6, 1.0, rand(i * 9.1)) : mix(0.05, 0.55, rand(i * 4.2));
    flakes.push({
      x: rand(i * 2.1 + 7.4),
      y: rand(i * 5.3 + 2.9),
      vx: (rand(i * 7.7 + 11.2) - 0.5) * 0.015,
      vy: mix(0.036, 0.012, depth),
      size:
        kind === 0
          ? mix(4.2, 9.8, rand(i * 8.4))
          : kind === 1
            ? mix(1.4, 3.2, rand(i * 6.1))
            : kind === 2
              ? mix(3.2, 7.2, rand(i * 3.9))
              : mix(11.0, 26.0, rand(i * 7.2)),
      rot: rand(i * 3.3) * TAU,
      vrot: (rand(i * 11.1) - 0.5) * 1.4,
      depth,
      kind,
      phase: rand(i * 6.9) * TAU,
    });
  }

  const bursts: BurstShard[] = [];

  let isNight = options.initialNight;
  let direction: 'freeze' | 'thaw' = isNight ? 'freeze' : 'thaw';
  let transitioning = false;
  let elapsed = isNight ? FREEZE_SEC : THAW_SEC;
  let time = 0;
  let visible = true;
  let pointerX = 0.5;
  let pointerY = 0.5;
  let pointerActive = false;
  let lastPtrX = 0.5;
  let lastPtrY = 0.5;
  let smoothHoverFrost = 0;
  let thawStreaksFired = false;
  let lastNow = performance.now();
  let lastPhase = '';
  let lastAtmoCall = 0;
  let viewW = 960;
  let viewH = 540;
  let rafId = 0;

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

  const emitPowderPuff = (cx: number, cy: number, count: number, vxBias = 0) => {
    const s = viewH / 540;
    for (let i = 0; i < count; i++) {
      const isPuff = i % 3 === 0;
      const ang = -Math.PI * 0.5 + (Math.random() - 0.5) * 1.9;
      const spd = (isPuff ? 70 + Math.random() * 145 : 140 + Math.random() * 290) * s;
      bursts.push({
        x: cx + (Math.random() - 0.5) * 24 * s,
        y: cy + (Math.random() - 0.5) * 8 * s,
        vx: Math.cos(ang) * spd + vxBias * 0.35,
        vy: Math.sin(ang) * spd - (isPuff ? 35 : 85) * s,
        rot: Math.random() * TAU,
        vrot: (Math.random() - 0.5) * 6.5,
        size: (isPuff ? 7.5 + Math.random() * 11.5 : 1.6 + Math.random() * 2.8) * s,
        life: 0,
        maxLife: isPuff ? 0.58 + Math.random() * 0.48 : 0.48 + Math.random() * 0.56,
        streak: false,
        puff: isPuff,
      });
    }
  };

  const emitBurst = (cx: number, cy: number, count: number, streak = false, vortex = false) => {
    const s = viewH / 540;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * TAU;
      const distOff = vortex ? (55 + Math.random() * 340) * s : (Math.random() * 20) * s;
      const spd = vortex
        ? 440 + Math.random() * 540
        : (streak ? 380 + Math.random() * 520 : 120 + Math.random() * 440) * s;
      const outAng = vortex ? ang + 0.34 : ang;
      bursts.push({
        x: cx + Math.cos(ang) * distOff,
        y: cy + Math.sin(ang) * distOff,
        vx: Math.cos(outAng) * spd * (vortex ? s : 1),
        vy: Math.sin(outAng) * spd * (vortex ? s : 1) - (streak || vortex ? 0 : 120 * s),
        rot: outAng,
        vrot: streak || vortex ? 0 : (Math.random() - 0.5) * 9.5,
        size: (streak || vortex ? 0.8 + Math.random() * 0.85 : 1.4 + Math.random() * 2.8) * s,
        life: 0,
        maxLife: vortex ? 0.34 + Math.random() * 0.32 : streak ? 0.32 + Math.random() * 0.32 : 0.44 + Math.random() * 0.62,
        streak: streak || vortex,
      });
    }
  };

  const renderFrame = (dt: number) => {
    const dur = direction === 'freeze' ? FREEZE_SEC : THAW_SEC;
    const u = transitioning ? clamp(elapsed / dur, 0, 1) : 1;
    const state = evaluateSnowflakeChoreography(u, direction);

    if (state.phaseLabel !== lastPhase) {
      lastPhase = state.phaseLabel;
      options.onPhaseChange?.(state.phaseLabel);
    }

    const nowMs = performance.now();
    if (nowMs - lastAtmoCall > 60 || !transitioning) {
      lastAtmoCall = nowMs;
      options.onAtmosphere?.(state.nightBlend);
    }

    // Smooth reactive hover frost rim on Day porcelain medallion (snow_grid_1 row 1!)
    const aspect = viewW / Math.max(viewH, 1);
    const pNormX = (pointerX - 0.5) * aspect;
    const pNormY = (0.5 - pointerY);
    const distMed = Math.hypot(pNormX - (-0.268), pNormY);
    const targetFrost = pointerActive && state.nightBlend < 0.3 && distMed < 0.32 ? clamp(1 - distMed / 0.32, 0, 1) : 0;
    smoothHoverFrost += (targetFrost - smoothHoverFrost) * clamp(dt * 6.5, 0, 1);

    // Advance real-time snowbank accumulation, avalanche smoothing & thaw slump
    stepSnowBanks(snowBank, dt, state.snowAlpha, time, direction === 'thaw' && transitioning);

    // Living cursor snow-scooping on both the ground snowbank AND inner pill track snowbank!
    if (pointerActive && state.nightBlend > 0.42) {
      const mdX = pointerX - lastPtrX;
      const mdY = pointerY - lastPtrY;
      const md = Math.hypot(mdX, mdY);
      if (md > 0.0022) {
        const vxBias = mdX * viewW * 8;
        // 1) Check bottom ground snowbank hit zone (lower ~16% of viewport)
        if (pNormY < -0.34) {
          const disp = scoopSnowBank(snowBank, 'ground', pointerX, 0.055, 0.68);
          emitPowderPuff(pointerX * viewW, Math.max(pointerY, 0.84) * viewH, 7 + Math.round(disp * 12), vxBias);
        }
        // 2) Check inner pill track snowbank hit zone (snow_ground_zoom1 row 2 panel 4!)
        if (Math.abs(pNormX) < 0.45 && pNormY > -0.22 && pNormY < -0.09) {
          const trackU = clamp((pNormX + 0.456) / 0.912, 0, 1);
          const disp = scoopSnowBank(snowBank, 'track', trackU, 0.085, 0.72);
          emitPowderPuff(pointerX * viewW, pointerY * viewH, 8 + Math.round(disp * 14), vxBias);
        } else {
          emitBurst(pointerX * viewW, pointerY * viewH, 4, false, false);
        }
      }
    }
    lastPtrX = pointerX;
    lastPtrY = pointerY;

    uploadSnowMap();

    // 1. WebGL2 Refractive Ice & Venetian Plaster Render
    gl.useProgram(prog);
    gl.bindVertexArray(vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, crystalTex);
    gl.uniform1i(uCrystalTex, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, snowMapTex);
    gl.uniform1i(uSnowMapTex, 1);
    gl.uniform2f(uRes, viewW, viewH);
    gl.uniform1f(uTime, time);
    gl.uniform1f(uSlideT, state.slideT);
    gl.uniform1f(uNightBlend, state.nightBlend);
    gl.uniform1f(uFreezeWave, state.freezeWave);
    gl.uniform1f(uThawWave, state.thawWave);
    gl.uniform1f(uCrystalScale, state.crystalScale);
    gl.uniform1f(uCrystalSpin, state.crystalSpin);
    gl.uniform1f(uMedallionScale, state.medallionScale);
    gl.uniform1f(uThawFlash, state.thawFlash);
    gl.uniform1f(uThawSwirl, state.thawSwirl);
    gl.uniform1f(uHoverFrost, smoothHoverFrost);
    gl.uniform1f(uMeltRipple, state.meltRipple);
    gl.uniform1f(uSnowAlpha, state.snowAlpha);
    gl.uniform1f(uDirection, direction === 'freeze' ? 1.0 : 0.0);
    gl.uniform2f(uPtr, pointerX, pointerY);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // 2. Crisp FX Particle Overlay
    fx.clearRect(0, 0, viewW, viewH);
    const s = viewH / 540;

    // Delicate tapered vortex ice wind streaks during thaw beat A (snow_grid_2 bottom-left panel!)
    if (transitioning && direction === 'thaw' && u > 0.06 && !thawStreaksFired) {
      thawStreaksFired = true;
      emitBurst(viewW * 0.5 - 0.14 * viewH, viewH * 0.5, 88, true, true);
      // Warm ground steam/powder puff lifted as snowbank starts melting
      for (let gx = 0.18; gx <= 0.82; gx += 0.16) {
        emitPowderPuff(gx * viewW, viewH * 0.94, 4, 40);
      }
    }

    // Blustery multi-depth winter snowstorm with gentle sweeping wind gusts & ground landing sparkles!
    const windGust = Math.sin(time * 0.48) * 0.022 + Math.sin(time * 1.15) * 0.008;
    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      f.x += (f.vx + windGust * mix(1.3, 0.45, f.depth) + Math.sin(time * 0.72 + f.phase) * 0.012) * dt;
      f.y += f.vy * dt * (1 + Math.abs(windGust) * 14);
      f.rot += f.vrot * dt;
      if (f.y > 0.955 && state.snowAlpha > 0.5 && f.depth < 0.42 && Math.random() < 0.18) {
        // Tiny delicate powder glint puff right where flake lands on the snowbank
        bursts.push({
          x: f.x * viewW,
          y: viewH * 0.945,
          vx: (windGust * 200 + (Math.random() - 0.5) * 40) * s,
          vy: -(18 + Math.random() * 34) * s,
          rot: Math.random() * TAU,
          vrot: 2,
          size: (2.6 + Math.random() * 3.4) * s,
          life: 0,
          maxLife: 0.36,
          streak: false,
          puff: true,
        });
      }
      if (f.y > 1.02) {
        f.y = -0.05;
        f.x = Math.random();
      }
      if (f.x < -0.05) f.x = 1.05;
      if (f.x > 1.05) f.x = -0.05;
    }

    if (state.snowAlpha > 0.02) {
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        const px = f.x * viewW;
        const py = f.y * viewH;
        const rad = f.size * s;
        const tw = 0.62 + 0.38 * Math.sin(time * 2.8 + f.phase);
        const alpha = state.snowAlpha * mix(0.92, 0.24, f.depth) * tw;

        if (f.kind === 0) {
          drawMicroFlake(fx, px, py, rad, f.rot, alpha * 0.88);
        } else if (f.kind === 1) {
          // Sharp pinpoint star glint
          const g = fx.createRadialGradient(px, py, 0, px, py, rad * 1.9);
          g.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
          g.addColorStop(0.45, `rgba(196, 224, 255, ${alpha * 0.45})`);
          g.addColorStop(1, 'rgba(150, 195, 255, 0)');
          fx.fillStyle = g;
          fx.beginPath();
          fx.arc(px, py, rad * 1.9, 0, TAU);
          fx.fill();
        } else if (f.kind === 2) {
          // Tiny angular shattered glass triangle shard
          fx.save();
          fx.translate(px, py);
          fx.rotate(f.rot);
          fx.fillStyle = `rgba(218, 238, 255, ${alpha * 0.72})`;
          fx.beginPath();
          fx.moveTo(0, -rad);
          fx.lineTo(rad * 0.68, rad * 0.42);
          fx.lineTo(-rad * 0.48, rad * 0.62);
          fx.closePath();
          fx.fill();
          fx.restore();
        } else {
          // Subtle soft out-of-focus bokeh orb matching s_03_night.png
          const g = fx.createRadialGradient(px, py, 0, px, py, rad * 0.85);
          g.addColorStop(0, `rgba(216, 232, 255, ${alpha * 0.46})`);
          g.addColorStop(0.68, `rgba(176, 204, 238, ${alpha * 0.22})`);
          g.addColorStop(1, 'rgba(150, 182, 225, 0)');
          fx.fillStyle = g;
          fx.beginPath();
          fx.arc(px, py, rad * 0.85, 0, TAU);
          fx.fill();
        }
      }
    }

    // Burst shards, soft feathery powder puffs & explosive thaw radial wind streaks
    if (bursts.length > 0) {
      // Pass 1: Soft feathery powder puffs rendered in normal alpha blend (NO harsh soap bubbles!)
      fx.save();
      for (let i = bursts.length - 1; i >= 0; i--) {
        const b = bursts[i];
        b.life += dt;
        if (b.life >= b.maxLife) {
          bursts.splice(i, 1);
          continue;
        }
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.vx *= Math.pow(0.32, dt);
        b.vy *= Math.pow(0.38, dt);
        if (!b.streak) b.vy += (b.puff ? 115 : 260) * s * dt;
        b.rot += b.vrot * dt;

        if (b.puff) {
          const ul = clamp(b.life / b.maxLife, 0, 1);
          const alpha = Math.sin(clamp(ul / 0.25, 0, 1) * Math.PI * 0.5) * (1 - ul * ul) * 0.38;
          const r = b.size * (0.95 + ul * 1.45);
          fx.globalAlpha = alpha;
          fx.drawImage(puffSprite, b.x - r, b.y - r, r * 2, r * 2);
        }
      }
      fx.restore();

      // Pass 2: Sharp crystalline ice shards & luminous thaw streaks
      fx.save();
      fx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < bursts.length; i++) {
        const b = bursts[i];
        if (b.puff) continue;
        const ul = clamp(b.life / b.maxLife, 0, 1);
        const alpha = (1 - ul * ul) * 0.9;
        if (b.streak) {
          const spd = Math.hypot(b.vx, b.vy) || 1;
          const nx = b.vx / spd;
          const ny = b.vy / spd;
          const len = (10 + Math.min(26, spd * 0.032)) * s;
          fx.lineCap = 'round';
          fx.strokeStyle = `rgba(210, 234, 255, ${alpha * 0.28})`;
          fx.lineWidth = b.size * 0.7;
          fx.beginPath();
          fx.moveTo(b.x - nx * len, b.y - ny * len);
          fx.lineTo(b.x - nx * len * 0.35, b.y - ny * len * 0.35);
          fx.stroke();
          fx.strokeStyle = `rgba(248, 252, 255, ${alpha * 0.78})`;
          fx.lineWidth = b.size;
          fx.beginPath();
          fx.moveTo(b.x - nx * len * 0.35, b.y - ny * len * 0.35);
          fx.lineTo(b.x, b.y);
          fx.stroke();
        } else {
          fx.save();
          fx.translate(b.x, b.y);
          fx.rotate(b.rot);
          fx.fillStyle = `rgba(232, 246, 255, ${alpha})`;
          fx.beginPath();
          fx.moveTo(0, -b.size);
          fx.lineTo(b.size * 0.6, 0);
          fx.lineTo(0, b.size * 0.85);
          fx.lineTo(-b.size * 0.45, 0);
          fx.closePath();
          fx.fill();
          fx.restore();
        }
      }
      fx.restore();
    }

    // Occasional twinkling glint right on the crystal's 6 sharp tips
    if (state.crystalScale > 0.72) {
      const cX = viewW * 0.5 + 0.268 * viewH;
      const cY = viewH * 0.5;
      const tipR = 0.188 * 3.32 * 0.455 * viewH * state.crystalScale;
      const rot = sin(time * 0.34) * 0.022 + (pointerX - 0.5) * 0.045;
      fx.save();
      fx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 6; i++) {
        const tw = Math.pow(0.5 + 0.5 * Math.sin(time * 2.9 + i * 1.9), 8);
        if (tw < 0.25) continue;
        const a = (i * Math.PI) / 3 - Math.PI * 0.5 + rot;
        const tx = cX + Math.cos(a) * tipR;
        const ty = cY + Math.sin(a) * tipR;
        const fg = fx.createRadialGradient(tx, ty, 0, tx, ty, 14 * s);
        fg.addColorStop(0, `rgba(255, 255, 255, ${tw * 0.95})`);
        fg.addColorStop(0.4, `rgba(182, 222, 255, ${tw * 0.45})`);
        fg.addColorStop(1, 'rgba(130, 185, 255, 0)');
        fx.fillStyle = fg;
        fx.beginPath();
        fx.arc(tx, ty, 14 * s, 0, TAU);
        fx.fill();
      }
      fx.restore();
    }
  };

  const sin = Math.sin;

  const tick = (now: number) => {
    rafId = requestAnimationFrame(tick);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;
    if (!visible) return;
    time += dt;
    if (transitioning) {
      elapsed += dt;
      const dur = direction === 'freeze' ? FREEZE_SEC : THAW_SEC;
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
    setNight(night: boolean) {
      isNight = night;
      direction = night ? 'freeze' : 'thaw';
      transitioning = true;
      elapsed = 0;
      thawStreaksFired = false;
      if (night) {
        emitBurst(viewW * 0.5 + 0.268 * viewH, viewH * 0.5, 68, false, false);
        for (let gx = 0.20; gx <= 0.85; gx += 0.22) emitPowderPuff(gx * viewW, viewH * 0.94, 5, 65);
      } else {
        emitBurst(viewW * 0.5 + 0.1 * viewH, viewH * 0.5, 58, true, true);
      }
    },
    snapNight(night: boolean) {
      isNight = night;
      direction = night ? 'freeze' : 'thaw';
      transitioning = false;
      elapsed = night ? FREEZE_SEC : THAW_SEC;
      thawStreaksFired = true;
      bursts.length = 0;
      const fill = night ? 1 : 0;
      snowBank.driftFill = fill;
      stepSnowBanks(snowBank, 0.05, fill, time, !night);
      for (let k = 0; k < 24; k++) stepSnowBanks(snowBank, 0.05, fill, time, !night);
      renderFrame(0.016);
    },
    replay(night: boolean) {
      isNight = night;
      direction = night ? 'freeze' : 'thaw';
      transitioning = true;
      elapsed = 0;
      thawStreaksFired = false;
      bursts.length = 0;
      if (night) {
        snowBank.driftFill = 0;
        snowBank.ground.fill(0);
        snowBank.track.fill(0);
        emitBurst(viewW * 0.5 + 0.268 * viewH, viewH * 0.5, 68, false, false);
        for (let gx = 0.20; gx <= 0.85; gx += 0.22) emitPowderPuff(gx * viewW, viewH * 0.94, 5, 65);
      } else {
        emitBurst(viewW * 0.5 + 0.1 * viewH, viewH * 0.5, 58, true, true);
      }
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
      gl.deleteTexture(snowMapTex);
      gl.deleteTexture(crystalTex);
      gl.deleteBuffer(buf);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    },
  };
}

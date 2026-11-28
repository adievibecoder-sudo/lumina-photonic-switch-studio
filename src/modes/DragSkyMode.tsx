import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import {
  applyAtmosphereCssVars,
  clamp,
  DEFAULT_SWITCH_SPRING,
  lerp,
  lerpRgb,
  RGB,
  rgbToCss,
  smootherstep,
  stepSpring,
} from '../engine/spring';
import { acousticEngine } from '../engine/sound';

interface ModeProps {
  targetPhi: number;
  onChangeTarget: (next: number) => void;
  soundEnabled: boolean;
}

const TIME_PRESETS = [
  { label: 'High Noon', time: '12:00', value: 0 },
  { label: 'Golden Hour', time: '17:30', value: 0.3 },
  { label: 'Rose Dusk', time: '20:10', value: 0.55 },
  { label: 'Moonrise', time: '22:30', value: 0.78 },
  { label: 'Aurora', time: '00:00', value: 1 },
];

// Deterministic 1D fBm noise for naturalistic fractal alpine mountain ridgelines (zero cartoonish zigzags!)
function hash1D(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function noise1D(x: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return lerp(hash1D(i), hash1D(i + 1), u);
}

function ridgeFbm(x: number, seed: number): number {
  let val = 0;
  let amp = 0.54;
  let freq = 1.0;
  for (let o = 0; o < 5; o++) {
    // Ridged multifractal peak shaping: 1 - |2*n - 1| produces authentic craggy alpine summits!
    const n = 1 - Math.abs(noise1D(x * freq + seed * 17.3 + o * 9.7) * 2 - 1);
    val += Math.pow(n, 1.45) * amp;
    freq *= 2.12;
    amp *= 0.48;
  }
  return val;
}

// Precompute smooth fractal alpine profiles (140 samples across width) for 60fps silky rendering
const RIDGE_SAMPLES = 140;

interface RidgeProfile {
  yNorm: number[];
  slope: number[];
}

function buildRidgeProfile(
  seed: number,
  freqScale: number,
  envelopeFn: (u: number) => number
): RidgeProfile {
  const yNorm: number[] = [];
  for (let i = 0; i <= RIDGE_SAMPLES; i++) {
    const u = i / RIDGE_SAMPLES;
    const h = ridgeFbm(u * freqScale, seed) * envelopeFn(u);
    yNorm.push(h);
  }
  const slope: number[] = [];
  for (let i = 0; i <= RIDGE_SAMPLES; i++) {
    const prev = yNorm[Math.max(0, i - 1)];
    const next = yNorm[Math.min(RIDGE_SAMPLES, i + 1)];
    slope.push(next - prev);
  }
  return { yNorm, slope };
}

// 3 natural alpine mountain depth layers with dramatic fjord valley dip in the center!
const FAR_ALPS = buildRidgeProfile(
  1.7,
  4.6,
  (u) => 0.42 + 0.58 * Math.pow(Math.sin(u * Math.PI * 1.15 + 0.15), 2) + (u > 0.2 && u < 0.44 ? 0.36 : 0) + (u > 0.62 && u < 0.85 ? 0.28 : 0)
);
const MID_FJORD = buildRidgeProfile(
  4.3,
  5.8,
  (u) => 0.28 + 0.72 * Math.pow(Math.abs(u - 0.5) * 1.75, 1.15)
);
const NEAR_COVE = buildRidgeProfile(
  8.9,
  6.5,
  (u) => {
    const leftShore = Math.max(0, 1 - u / 0.28);
    const rightShore = Math.max(0, (u - 0.68) / 0.32);
    return (leftShore * leftShore * 0.85 + rightShore * rightShore * 1.05);
  }
);

// 150 stars + diagonal Milky Way stellar concentration
const STARS = Array.from({ length: 150 }, (_, i) => {
  const s1 = hash1D(i * 3.1 + 11.4);
  const s2 = hash1D(i * 7.7 + 41.9);
  const s3 = hash1D(i * 13.3 + 87.2);
  const tints = ['248,251,255', '202,226,255', '255,238,210', '186,244,255'];
  const isMW = i >= 95;
  const x = s1;
  const mwY = clamp(0.45 - x * 0.35 + (s2 - 0.5) * 0.14, 0.02, 0.52);
  return {
    x,
    y: isMW ? mwY : s2 * 0.54,
    r: isMW ? 0.5 + s3 * 0.75 : 0.6 + s3 * 1.35,
    phase: (i * 1.37) % (Math.PI * 2),
    speed: 0.9 + (i % 7) * 0.32,
    tint: tints[i % tints.length],
    milkyWay: isMW,
  };
});

// Multi-puff organic volumetric cloud banks (painted with feathered soft-puff radial gradients, ZERO hard circles!)
const CLOUD_BANKS = [
  { offset: 0.14, yFrac: 0.18, scale: 1.25, speed: 4.4, puffs: [[-56, 8, 34], [-22, -4, 46], [22, -8, 52], [62, 2, 40], [92, 10, 28]] },
  { offset: 0.56, yFrac: 0.13, scale: 1.05, speed: 3.1, puffs: [[-48, 6, 30], [-14, -6, 42], [28, -4, 44], [64, 6, 32]] },
  { offset: 0.84, yFrac: 0.25, scale: 0.88, speed: 3.9, puffs: [[-40, 4, 26], [0, -6, 38], [38, 2, 30], [66, 8, 22]] },
  { offset: 0.36, yFrac: 0.29, scale: 0.72, speed: 5.2, puffs: [[-34, 4, 22], [2, -4, 30], [34, 4, 24]] },
];

// High-altitude wispy cirrus streaks
const CIRRUS_WISPS = [
  { offset: 0.08, yFrac: 0.11, len: 190, tilt: -0.05, speed: 2.2 },
  { offset: 0.44, yFrac: 0.08, len: 240, tilt: -0.03, speed: 1.8 },
  { offset: 0.74, yFrac: 0.16, len: 165, tilt: -0.06, speed: 2.5 },
];

// Naturalistic depth-varied bird flock (swept curved wings + individual wingbeat phase)
const BIRDS = Array.from({ length: 8 }, (_, i) => ({
  baseX: 0.18 + i * 0.028 + (i % 2) * 0.014,
  baseY: 0.22 + (i % 4) * 0.026 + Math.abs(i - 3.5) * 0.012,
  scale: 0.58 + (i % 3) * 0.26,
  speed: 18 + (i % 4) * 2.8,
  phase: i * 1.15,
}));

// Shoreline fireflies drifting above the pine meadow at dusk & midnight
const FIREFLIES = Array.from({ length: 24 }, (_, i) => ({
  x: 0.05 + hash1D(i * 4.3 + 9.2) * 0.9,
  y: 0.57 + hash1D(i * 9.7 + 21.1) * 0.28,
  phase: i * 0.92,
  r: 1.2 + (i % 3) * 0.45,
}));

function smoothStepRange(x: number, edge0: number, edge1: number): number {
  return smootherstep((x - edge0) / (edge1 - edge0));
}

function blendStops(stops: Array<{ at: number; rgb: RGB }>, t: number): RGB {
  const u = clamp(t, 0, 1);
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (u >= a.at && u <= b.at) {
      const local = smootherstep((u - a.at) / Math.max(0.0001, b.at - a.at));
      return lerpRgb(a.rgb, b.rgb, local);
    }
  }
  return stops[stops.length - 1].rgb;
}

// Painterly National-Geographic atmospheric palettes across 5 solar/lunar chapters
const SKY_TOP_STOPS: Array<{ at: number; rgb: RGB }> = [
  { at: 0.0, rgb: { r: 34, g: 102, b: 196 } },
  { at: 0.3, rgb: { r: 38, g: 68, b: 136 } },
  { at: 0.55, rgb: { r: 22, g: 22, b: 64 } },
  { at: 0.78, rgb: { r: 8, g: 15, b: 42 } },
  { at: 1.0, rgb: { r: 3, g: 7, b: 20 } },
];

const SKY_MID_STOPS: Array<{ at: number; rgb: RGB }> = [
  { at: 0.0, rgb: { r: 104, g: 174, b: 235 } },
  { at: 0.3, rgb: { r: 214, g: 132, b: 106 } },
  { at: 0.55, rgb: { r: 112, g: 54, b: 108 } },
  { at: 0.78, rgb: { r: 20, g: 34, b: 78 } },
  { at: 1.0, rgb: { r: 8, g: 20, b: 42 } },
];

const SKY_HORIZON_STOPS: Array<{ at: number; rgb: RGB }> = [
  { at: 0.0, rgb: { r: 208, g: 234, b: 248 } },
  { at: 0.3, rgb: { r: 255, g: 196, b: 122 } },
  { at: 0.55, rgb: { r: 248, g: 126, b: 112 } },
  { at: 0.78, rgb: { r: 54, g: 78, b: 130 } },
  { at: 1.0, rgb: { r: 16, g: 40, b: 66 } },
];

const MTN_FAR_STOPS: Array<{ at: number; rgb: RGB }> = [
  { at: 0.0, rgb: { r: 102, g: 142, b: 184 } },
  { at: 0.3, rgb: { r: 112, g: 82, b: 112 } },
  { at: 0.55, rgb: { r: 52, g: 36, b: 74 } },
  { at: 0.78, rgb: { r: 20, g: 32, b: 66 } },
  { at: 1.0, rgb: { r: 11, g: 22, b: 44 } },
];

const MTN_MID_STOPS: Array<{ at: number; rgb: RGB }> = [
  { at: 0.0, rgb: { r: 62, g: 98, b: 132 } },
  { at: 0.3, rgb: { r: 68, g: 46, b: 74 } },
  { at: 0.55, rgb: { r: 30, g: 22, b: 48 } },
  { at: 0.78, rgb: { r: 12, g: 20, b: 42 } },
  { at: 1.0, rgb: { r: 7, g: 14, b: 28 } },
];

const MTN_NEAR_STOPS: Array<{ at: number; rgb: RGB }> = [
  { at: 0.0, rgb: { r: 30, g: 56, b: 68 } },
  { at: 0.3, rgb: { r: 34, g: 26, b: 40 } },
  { at: 0.55, rgb: { r: 16, g: 13, b: 28 } },
  { at: 0.78, rgb: { r: 7, g: 11, b: 24 } },
  { at: 1.0, rgb: { r: 4, g: 8, b: 16 } },
];

const WATER_TOP_STOPS: Array<{ at: number; rgb: RGB }> = [
  { at: 0.0, rgb: { r: 64, g: 136, b: 194 } },
  { at: 0.3, rgb: { r: 162, g: 108, b: 102 } },
  { at: 0.55, rgb: { r: 96, g: 52, b: 88 } },
  { at: 0.78, rgb: { r: 18, g: 34, b: 72 } },
  { at: 1.0, rgb: { r: 8, g: 22, b: 42 } },
];

const WATER_BOT_STOPS: Array<{ at: number; rgb: RGB }> = [
  { at: 0.0, rgb: { r: 22, g: 58, b: 96 } },
  { at: 0.3, rgb: { r: 36, g: 28, b: 48 } },
  { at: 0.55, rgb: { r: 18, g: 14, b: 36 } },
  { at: 0.78, rgb: { r: 6, g: 11, b: 26 } },
  { at: 1.0, rgb: { r: 3, g: 7, b: 16 } },
];

function computeRichSkyMeta(phi: number) {
  const t = clamp(phi, 0, 1);
  const clockKnots: Array<[number, number]> = [
    [0.0, 12 * 60],
    [0.3, 17 * 60 + 30],
    [0.55, 20 * 60 + 10],
    [0.78, 22 * 60 + 30],
    [1.0, 24 * 60],
  ];
  let minutes = 12 * 60;
  for (let i = 0; i < clockKnots.length - 1; i++) {
    const [t0, m0] = clockKnots[i];
    const [t1, m1] = clockKnots[i + 1];
    if (t >= t0 && t <= t1) {
      minutes = lerp(m0, m1, (t - t0) / Math.max(0.0001, t1 - t0));
      break;
    }
  }
  const totalMinutes = Math.round(minutes) % (24 * 60);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const timeFormatted = `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;

  let phaseName = 'High Noon';
  if (t >= 0.88) phaseName = 'Aurora Midnight';
  else if (t >= 0.68) phaseName = 'Lunar Moonrise';
  else if (t >= 0.44) phaseName = 'Rose Dusk';
  else if (t >= 0.18) phaseName = 'Golden Hour';

  return {
    phaseName,
    timeFormatted,
    skyTop: blendStops(SKY_TOP_STOPS, t),
    skyMid: blendStops(SKY_MID_STOPS, t),
    skyHorizon: blendStops(SKY_HORIZON_STOPS, t),
    mtnFar: blendStops(MTN_FAR_STOPS, t),
    mtnMid: blendStops(MTN_MID_STOPS, t),
    mtnNear: blendStops(MTN_NEAR_STOPS, t),
    waterTop: blendStops(WATER_TOP_STOPS, t),
    waterBot: blendStops(WATER_BOT_STOPS, t),
    starOpacity: smoothStepRange(t, 0.46, 0.78),
    milkyWayOpacity: smoothStepRange(t, 0.62, 0.88),
    auroraOpacity: smoothStepRange(t, 0.78, 0.96),
    duskBell: Math.exp(-Math.pow((t - 0.55) / 0.14, 2)),
    moonriseBell: Math.exp(-Math.pow((t - 0.78) / 0.14, 2)),
    cabinGlow: smoothStepRange(t, 0.34, 0.62),
    goldenBell: Math.exp(-Math.pow((t - 0.3) / 0.17, 2)),
    backdropPhi: smootherstep(clamp((t - 0.08) / 0.84, 0, 1)),
  };
}

export const DragSkyMode: React.FC<ModeProps> = ({
  targetPhi,
  onChangeTarget,
  soundEnabled,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseLabelRef = useRef<HTMLSpanElement | null>(null);
  const timeLabelRef = useRef<HTMLSpanElement | null>(null);

  const [autoPlay, setAutoPlay] = useState<boolean>(false);
  const autoPlayRef = useRef(autoPlay);
  useEffect(() => {
    autoPlayRef.current = autoPlay;
  }, [autoPlay]);

  const onChangeTargetRef = useRef(onChangeTarget);
  useEffect(() => {
    onChangeTargetRef.current = onChangeTarget;
  }, [onChangeTarget]);

  const targetRef = useRef(targetPhi);
  useEffect(() => {
    targetRef.current = targetPhi;
  }, [targetPhi]);

  const springRef = useRef({ value: targetPhi, velocity: 0 });
  const pointerRef = useRef({ nx: 0, ny: 0, targetNx: 0, targetNy: 0, active: false });
  const isDraggingRef = useRef(false);
  const dragMovedRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragStartPhiRef = useRef(targetPhi);
  const handledPointerRef = useRef(false);
  const autoDirRef = useRef(1);

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;
    let lastDocPhi = -1;
    let lastDark: boolean | null = null;
    let lastCaptionKey = '';
    let lastDraw = 0;

    // Naturalistic flat-bottomed wind-sheared cumulus/stratus cloud renderer (soft painterly depth!)
    const drawVolumetricCloud = (
      ctx: CanvasRenderingContext2D,
      cx: number,
      cy: number,
      scale: number,
      puffs: number[][],
      topRgb: RGB,
      bellyRgb: RGB,
      rimRgb: RGB | null,
      alpha: number
    ) => {
      if (alpha <= 0.02) return;
      ctx.save();

      // Compute cloud span for a unified soft atmospheric flat base & sunlit crown envelope
      let minX = Infinity;
      let maxX = -Infinity;
      for (let i = 0; i < puffs.length; i++) {
        const [ox, , r] = puffs[i];
        minX = Math.min(minX, ox - r * 1.4);
        maxX = Math.max(maxX, ox + r * 1.4);
      }
      const spanRx = Math.max(36, ((maxX - minX) * 0.52) * scale);
      const midX = cx + ((minX + maxX) * 0.5) * scale;
      const baseY = cy + 9 * scale;

      // Pass 1: Continuous wind-sheared stratus base shadow (eliminates cotton-ball separation!)
      const baseG = ctx.createRadialGradient(midX, baseY - 4 * scale, spanRx * 0.1, midX, baseY, spanRx * 1.15);
      baseG.addColorStop(0, rgbToCss(bellyRgb, alpha * 0.62));
      baseG.addColorStop(0.58, rgbToCss(bellyRgb, alpha * 0.26));
      baseG.addColorStop(1, rgbToCss(bellyRgb, 0));
      ctx.fillStyle = baseG;
      ctx.beginPath();
      ctx.ellipse(midX, baseY, spanRx * 1.18, 22 * scale, 0, 0, Math.PI * 2);
      ctx.fill();

      // Pass 2: Overlapping elongated cumulus lobes (shaded under-belly)
      for (let i = 0; i < puffs.length; i++) {
        const [ox, oy, r] = puffs[i];
        const px = cx + ox * scale;
        const py = cy + (oy + 5) * scale;
        const pr = r * scale;
        const g = ctx.createRadialGradient(px, py - pr * 0.1, pr * 0.08, px, py, pr * 1.35);
        g.addColorStop(0, rgbToCss(bellyRgb, alpha * 0.44));
        g.addColorStop(0.55, rgbToCss(bellyRgb, alpha * 0.18));
        g.addColorStop(1, rgbToCss(bellyRgb, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(px, py, pr * 1.62, pr * 0.62, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Pass 3: Luminous sunlit billowing upper crests (wind-stretched ellipses for natural atmospheric perspective)
      for (let i = 0; i < puffs.length; i++) {
        const [ox, oy, r] = puffs[i];
        const px = cx + (ox + 3) * scale;
        const py = cy + (oy - 3.5) * scale;
        const pr = r * scale;
        const g = ctx.createRadialGradient(px - pr * 0.12, py - pr * 0.28, pr * 0.05, px, py, pr * 1.25);
        g.addColorStop(0, rgbToCss(topRgb, alpha * 0.82));
        g.addColorStop(0.45, rgbToCss(topRgb, alpha * 0.36));
        g.addColorStop(1, rgbToCss(topRgb, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(px, py, pr * 1.54, pr * 0.66, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Pass 4: Warm backlit golden/coral/silver atmospheric horizon rim along the cloud base
      if (rimRgb) {
        ctx.globalCompositeOperation = 'screen';
        const rimG = ctx.createRadialGradient(midX, baseY + 2 * scale, 4, midX, baseY + 2 * scale, spanRx * 1.05);
        rimG.addColorStop(0, rgbToCss(rimRgb, alpha * 0.56));
        rimG.addColorStop(0.52, rgbToCss(rimRgb, alpha * 0.2));
        rimG.addColorStop(1, rgbToCss(rimRgb, 0));
        ctx.fillStyle = rimG;
        ctx.beginPath();
        ctx.ellipse(midX, baseY + 1 * scale, spanRx * 1.06, 13 * scale, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.restore();
    };

    // Organic feathered conifer silhouette (varied irregular pine boughs, never stacked plain triangles!)
    const drawNaturalConifer = (
      ctx: CanvasRenderingContext2D,
      x: number,
      baseY: number,
      height: number,
      color: string,
      seed: number
    ) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x, baseY - height);
      const boughs = 7;
      for (let i = 1; i <= boughs; i++) {
        const f = i / boughs;
        const w = height * 0.24 * Math.pow(f, 0.82) * (0.85 + hash1D(seed + i * 3.1) * 0.3);
        const y = baseY - height * (1 - f);
        ctx.lineTo(x + w, y);
        ctx.lineTo(x + w * 0.48, y - height * 0.03);
      }
      ctx.lineTo(x + height * 0.05, baseY + 2);
      ctx.lineTo(x - height * 0.05, baseY + 2);
      for (let i = boughs; i >= 1; i--) {
        const f = i / boughs;
        const w = height * 0.24 * Math.pow(f, 0.82) * (0.85 + hash1D(seed + i * 5.7) * 0.3);
        const y = baseY - height * (1 - f);
        ctx.lineTo(x - w * 0.48, y - height * 0.03);
        ctx.lineTo(x - w, y);
      }
      ctx.closePath();
      ctx.fill();
    };

    // Flowing organic silk-ribbon Aurora Borealis with fine geomagnetic vertical ray curtains!
    const drawSilkAurora = (
      ctx: CanvasRenderingContext2D,
      w: number,
      h: number,
      elapsed: number,
      opacity: number,
      ribbonIdx: number,
      mirrored: boolean,
      horizonY: number
    ) => {
      const segs = 42;
      const startX = ribbonIdx === 0 ? -w * 0.04 : ribbonIdx === 1 ? w * 0.06 : w * 0.16;
      const endX = ribbonIdx === 0 ? w * 1.04 : ribbonIdx === 1 ? w * 0.96 : w * 0.88;
      const baseYFrac = ribbonIdx === 0 ? 0.34 : ribbonIdx === 1 ? 0.26 : 0.2;
      const speed = 0.38 + ribbonIdx * 0.12;
      const phase = ribbonIdx * 2.15;

      const bottomPts: Array<[number, number]> = [];
      const topPts: Array<[number, number]> = [];

      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const x = lerp(startX, endX, u);
        const sway =
          Math.sin(u * 4.8 + elapsed * speed + phase) * (28 - ribbonIdx * 4) +
          Math.sin(u * 9.2 - elapsed * (speed * 0.7) + phase * 1.4) * 11 +
          Math.cos(u * 2.1 + elapsed * 0.22) * 18;
        const arch = Math.sin(u * Math.PI) * -28;
        const by = h * baseYFrac + sway + arch;
        const edgeTaper = Math.pow(Math.sin(u * Math.PI), 1.45);
        const curtainH =
          (105 + ribbonIdx * 18 + Math.sin(u * 7.2 + elapsed * 0.82 + phase) * 24) * edgeTaper;

        if (!mirrored) {
          bottomPts.push([x, by]);
          topPts.push([x + Math.sin(u * 5 + elapsed * 0.34) * 14, by - curtainH]);
        } else {
          const refBy = horizonY + (horizonY - by) * 0.58;
          const refTy = horizonY + (horizonY - (by - curtainH)) * 0.58;
          const rippleX = Math.sin(elapsed * 2.4 + i * 0.75) * 8;
          bottomPts.push([x + rippleX, refBy]);
          topPts.push([x + rippleX * 1.45, refTy]);
        }
      }

      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      ctx.beginPath();
      ctx.moveTo(bottomPts[0][0], bottomPts[0][1]);
      for (let i = 1; i < bottomPts.length; i++) {
        const prev = bottomPts[i - 1];
        const curr = bottomPts[i];
        ctx.quadraticCurveTo(prev[0], prev[1], (prev[0] + curr[0]) * 0.5, (prev[1] + curr[1]) * 0.5);
      }
      ctx.lineTo(bottomPts[segs][0], bottomPts[segs][1]);
      for (let i = segs; i >= 1; i--) {
        const curr = topPts[i];
        const prev = topPts[i - 1];
        ctx.quadraticCurveTo(curr[0], curr[1], (curr[0] + prev[0]) * 0.5, (curr[1] + prev[1]) * 0.5);
      }
      ctx.closePath();

      const minY = mirrored ? horizonY : h * 0.02;
      const maxY = mirrored ? h : h * 0.48;
      const grad = ctx.createLinearGradient(0, mirrored ? minY : maxY, 0, mirrored ? maxY : minY);
      const strength = opacity * (mirrored ? 0.28 : ribbonIdx === 0 ? 0.58 : ribbonIdx === 1 ? 0.42 : 0.3);

      if (ribbonIdx === 0) {
        grad.addColorStop(0, 'rgba(34, 255, 178, 0)');
        grad.addColorStop(0.16, `rgba(42, 248, 176, ${strength.toFixed(3)})`);
        grad.addColorStop(0.45, `rgba(56, 218, 232, ${(strength * 0.76).toFixed(3)})`);
        grad.addColorStop(0.75, `rgba(138, 92, 246, ${(strength * 0.45).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(192, 74, 224, 0)');
      } else if (ribbonIdx === 1) {
        grad.addColorStop(0, 'rgba(56, 238, 206, 0)');
        grad.addColorStop(0.2, `rgba(64, 242, 214, ${strength.toFixed(3)})`);
        grad.addColorStop(0.56, `rgba(124, 118, 255, ${(strength * 0.72).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(214, 88, 216, 0)');
      } else {
        grad.addColorStop(0, 'rgba(84, 255, 184, 0)');
        grad.addColorStop(0.24, `rgba(74, 250, 188, ${strength.toFixed(3)})`);
        grad.addColorStop(0.68, `rgba(72, 188, 255, ${(strength * 0.56).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(136, 98, 255, 0)');
      }
      ctx.fillStyle = grad;
      ctx.fill();

      // Shimmering vertical geomagnetic aurora curtain rays + delicate 557.7nm lower oxygen hem
      if (!mirrored) {
        for (let i = 3; i < segs - 2; i += 2) {
          const u = i / segs;
          const edgeEnv = Math.pow(Math.sin(u * Math.PI), 1.6);
          const shimmer = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(u * 26 + elapsed * 1.9 + phase), 2);
          const rayA = opacity * edgeEnv * shimmer * (ribbonIdx === 0 ? 0.24 : 0.16);
          if (rayA < 0.015) continue;
          const bx = bottomPts[i][0];
          const by = bottomPts[i][1];
          const tx = topPts[i][0];
          const ty = topPts[i][1];
          const rayG = ctx.createLinearGradient(bx, by, tx, ty);
          rayG.addColorStop(0, `rgba(116, 255, 204, ${rayA.toFixed(3)})`);
          rayG.addColorStop(0.55, `rgba(104, 198, 255, ${(rayA * 0.5).toFixed(3)})`);
          rayG.addColorStop(1, 'rgba(176, 112, 255, 0)');
          ctx.strokeStyle = rayG;
          ctx.lineWidth = 5.5;
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(tx, ty);
          ctx.stroke();
        }

        ctx.beginPath();
        ctx.moveTo(bottomPts[0][0], bottomPts[0][1]);
        for (let i = 1; i < bottomPts.length; i++) {
          const prev = bottomPts[i - 1];
          const curr = bottomPts[i];
          ctx.quadraticCurveTo(prev[0], prev[1], (prev[0] + curr[0]) * 0.5, (prev[1] + curr[1]) * 0.5);
        }
        const hemG = ctx.createLinearGradient(startX, 0, endX, 0);
        hemG.addColorStop(0, 'rgba(84, 255, 198, 0)');
        hemG.addColorStop(0.25, `rgba(110, 255, 206, ${(opacity * 0.58).toFixed(3)})`);
        hemG.addColorStop(0.6, `rgba(96, 244, 232, ${(opacity * 0.64).toFixed(3)})`);
        hemG.addColorStop(1, 'rgba(164, 146, 255, 0)');
        ctx.strokeStyle = hemG;
        ctx.lineWidth = ribbonIdx === 0 ? 3.2 : 1.8;
        ctx.stroke();
      }
      ctx.restore();
    };

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.04, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const elapsed = Math.max(0, (now - startTime) / 1000);

      if (autoPlayRef.current && !isDraggingRef.current) {
        let nextVal = springRef.current.value + autoDirRef.current * 0.085 * dt;
        if (nextVal >= 1) {
          nextVal = 1;
          autoDirRef.current = -1;
        } else if (nextVal <= 0) {
          nextVal = 0;
          autoDirRef.current = 1;
        }
        springRef.current = { value: nextVal, velocity: 0 };
        targetRef.current = nextVal;
      } else if (!isDraggingRef.current) {
        springRef.current = stepSpring(
          springRef.current,
          targetRef.current,
          dt,
          DEFAULT_SWITCH_SPRING
        );
      }

      const ptr = pointerRef.current;
      ptr.nx = lerp(ptr.nx, ptr.active ? ptr.targetNx : 0, clamp(dt * 6, 0, 1));
      ptr.ny = lerp(ptr.ny, ptr.active ? ptr.targetNy : 0, clamp(dt * 6, 0, 1));

      const phi = clamp(springRef.current.value, 0, 1);
      const sky = computeRichSkyMeta(phi);

      if (Math.abs(sky.backdropPhi - lastDocPhi) > 0.0012) {
        lastDocPhi = sky.backdropPhi;
        const tokens = applyAtmosphereCssVars(document.documentElement, sky.backdropPhi, true);
        if (lastDark !== tokens.isDark) {
          lastDark = tokens.isDark;
          document.documentElement.classList.toggle('dark', tokens.isDark);
        }
      }

      const captionKey = `${sky.phaseName}|${sky.timeFormatted}`;
      if (captionKey !== lastCaptionKey) {
        lastCaptionKey = captionKey;
        if (phaseLabelRef.current) phaseLabelRef.current.textContent = sky.phaseName;
        if (timeLabelRef.current) timeLabelRef.current.textContent = sky.timeFormatted;
      }

      const ptrMoving =
        ptr.active &&
        (Math.abs(ptr.nx - ptr.targetNx) > 0.004 || Math.abs(ptr.ny - ptr.targetNy) > 0.004);
      const isActive =
        autoPlayRef.current ||
        isDraggingRef.current ||
        ptrMoving ||
        Math.abs(springRef.current.velocity) > 0.002 ||
        Math.abs(phi - targetRef.current) > 0.002;
      if (!isActive && now - lastDraw < 65 && lastDraw > 0) {
        return;
      }
      lastDraw = now;

      const canvas = canvasRef.current;
      const stage = stageRef.current;
      if (!canvas || !stage) return;

      const w = Math.max(320, stage.clientWidth || 1040);
      const h = Math.max(520, stage.clientHeight || 580);
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const tw = Math.round(w * dpr);
      const th = Math.round(h * dpr);
      if (canvas.width !== tw || canvas.height !== th) {
        canvas.width = tw;
        canvas.height = th;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const horizonY = h * 0.615;
      const parallax = (phi - 0.5) * 38 + ptr.nx * 18;

      // =========================================================================
      // 1. NATURALISTIC MULTI-STOP ATMOSPHERIC SKY DOME
      // =========================================================================
      const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY + 14);
      skyGrad.addColorStop(0, rgbToCss(sky.skyTop));
      skyGrad.addColorStop(0.54, rgbToCss(sky.skyMid));
      skyGrad.addColorStop(1, rgbToCss(sky.skyHorizon));
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, w, horizonY + 16);

      // Golden Hour warm Mie atmospheric scattering bloom
      if (sky.goldenBell > 0.02) {
        const gg = ctx.createRadialGradient(w * 0.66, horizonY, 10, w * 0.66, horizonY, w * 0.58);
        gg.addColorStop(0, `rgba(255, 206, 118, ${(sky.goldenBell * 0.66).toFixed(3)})`);
        gg.addColorStop(0.42, `rgba(255, 134, 92, ${(sky.goldenBell * 0.28).toFixed(3)})`);
        gg.addColorStop(1, 'rgba(255, 118, 86, 0)');
        ctx.fillStyle = gg;
        ctx.fillRect(0, 0, w, horizonY + 14);
      }

      // Rose Dusk Coral Ember Afterglow + Belt of Venus Twilight Arch
      if (sky.duskBell > 0.02) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const eg = ctx.createRadialGradient(w * 0.72, horizonY + 4, 8, w * 0.72, horizonY + 4, w * 0.58);
        eg.addColorStop(0, `rgba(255, 152, 94, ${(sky.duskBell * 0.68).toFixed(3)})`);
        eg.addColorStop(0.34, `rgba(238, 98, 136, ${(sky.duskBell * 0.42).toFixed(3)})`);
        eg.addColorStop(0.7, `rgba(132, 68, 180, ${(sky.duskBell * 0.22).toFixed(3)})`);
        eg.addColorStop(1, 'rgba(92, 46, 138, 0)');
        ctx.fillStyle = eg;
        ctx.fillRect(0, 0, w, horizonY + 14);
        ctx.restore();
      }

      // Moonrise Silver-Sapphire Mist Horizon Glow
      if (sky.moonriseBell > 0.02) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const mg = ctx.createRadialGradient(w * 0.28, horizonY - 12, 12, w * 0.28, horizonY - 12, w * 0.56);
        mg.addColorStop(0, `rgba(176, 214, 255, ${(sky.moonriseBell * 0.34).toFixed(3)})`);
        mg.addColorStop(0.48, `rgba(98, 142, 224, ${(sky.moonriseBell * 0.16).toFixed(3)})`);
        mg.addColorStop(1, 'rgba(56, 86, 162, 0)');
        ctx.fillStyle = mg;
        ctx.fillRect(0, 0, w, horizonY + 14);
        ctx.restore();
      }

      // =========================================================================
      // 2. MILKY WAY GALACTIC BAND + 150 TWINKLING STARS + SHOOTING STAR
      // =========================================================================
      if (sky.milkyWayOpacity > 0.02) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.translate(w * 0.52, h * 0.25);
        ctx.rotate(-0.34);
        ctx.scale(1.5, 0.24);
        const mwG = ctx.createRadialGradient(0, 0, 12, 0, 0, w * 0.46);
        mwG.addColorStop(0, `rgba(164, 192, 252, ${(sky.milkyWayOpacity * 0.17).toFixed(3)})`);
        mwG.addColorStop(0.45, `rgba(128, 148, 226, ${(sky.milkyWayOpacity * 0.09).toFixed(3)})`);
        mwG.addColorStop(1, 'rgba(84, 108, 192, 0)');
        ctx.fillStyle = mwG;
        ctx.beginPath();
        ctx.arc(0, 0, w * 0.46, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (sky.starOpacity > 0.01) {
        ctx.save();
        for (let i = 0; i < STARS.length; i++) {
          const st = STARS[i];
          const tw = 0.42 + 0.58 * Math.sin(elapsed * st.speed + st.phase);
          const mult = st.milkyWay ? sky.milkyWayOpacity * 0.72 : sky.starOpacity;
          const alpha = mult * tw * 0.94;
          if (alpha < 0.02) continue;
          const sx = (st.x * w + parallax * 0.12 + w) % w;
          const sy = st.y * h;
          ctx.fillStyle = `rgba(${st.tint}, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, Math.max(0.5, st.r), 0, Math.PI * 2);
          ctx.fill();
        }

        // Occasional delicate shooting star streaking across the deep night sky
        const meteorCycle = (elapsed * 0.22) % 1;
        if (meteorCycle < 0.11 && sky.starOpacity > 0.45) {
          const mt = meteorCycle / 0.11;
          const mx = lerp(w * 0.82, w * 0.48, mt);
          const my = lerp(h * 0.08, h * 0.3, mt);
          const mAlpha = Math.sin(mt * Math.PI) * sky.starOpacity * 0.92;
          const tailG = ctx.createLinearGradient(mx, my, mx + 74, my - 42);
          tailG.addColorStop(0, `rgba(255, 255, 255, ${mAlpha.toFixed(3)})`);
          tailG.addColorStop(0.35, `rgba(174, 224, 255, ${(mAlpha * 0.55).toFixed(3)})`);
          tailG.addColorStop(1, 'rgba(174, 224, 255, 0)');
          ctx.strokeStyle = tailG;
          ctx.lineWidth = 1.8;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(mx, my);
          ctx.lineTo(mx + 74, my - 42);
          ctx.stroke();
        }
        ctx.restore();
      }

      // =========================================================================
      // 3. FLOWING SILK-RIBBON AURORA BOREALIS (POLAR MIDNIGHT)
      // =========================================================================
      if (sky.auroraOpacity > 0.01) {
        drawSilkAurora(ctx, w, h, elapsed, sky.auroraOpacity, 2, false, horizonY);
        drawSilkAurora(ctx, w, h, elapsed, sky.auroraOpacity, 1, false, horizonY);
        drawSilkAurora(ctx, w, h, elapsed, sky.auroraOpacity, 0, false, horizonY);
      }

      // =========================================================================
      // 4. PHOTOREALISTIC SUN (WITH VOLUMETRIC CREPUSCULAR GOD-RAYS!) & CRATERED MOON
      // =========================================================================
      const sunProgress = clamp(phi / 0.6, 0, 1);
      const sunAngle = lerp(-Math.PI * 0.38, -Math.PI * 0.03, smootherstep(sunProgress));
      const sunX = w * 0.46 + Math.cos(sunAngle) * (w * 0.34);
      const sunY = horizonY + 24 + Math.sin(sunAngle) * (h * 0.52);
      const sunVis = clamp(1 - smoothStepRange(phi, 0.44, 0.62), 0, 1);

      if (sunVis > 0.01) {
        const sunColor = lerpRgb(
          { r: 255, g: 252, b: 230 },
          { r: 255, g: 136, b: 74 },
          clamp(phi * 2.0, 0, 1)
        );

        // Volumetric Crepuscular God-Rays fanning gently from the Sun!
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        for (let r = 0; r < 7; r++) {
          const rayA = lerp(0.55, 2.55, r / 6) + Math.sin(elapsed * 0.25 + r) * 0.04;
          const rayLen = h * 0.85;
          const spread = 0.08 + (r % 2) * 0.04;
          const rx1 = sunX + Math.cos(rayA - spread) * rayLen;
          const ry1 = sunY + Math.sin(rayA - spread) * rayLen;
          const rx2 = sunX + Math.cos(rayA + spread) * rayLen;
          const ry2 = sunY + Math.sin(rayA + spread) * rayLen;
          const rg = ctx.createLinearGradient(sunX, sunY, (rx1 + rx2) * 0.5, (ry1 + ry2) * 0.5);
          const ra = sunVis * lerp(0.08, 0.14, sky.goldenBell);
          rg.addColorStop(0, rgbToCss(sunColor, ra));
          rg.addColorStop(0.55, rgbToCss(sunColor, ra * 0.32));
          rg.addColorStop(1, rgbToCss(sunColor, 0));
          ctx.fillStyle = rg;
          ctx.beginPath();
          ctx.moveTo(sunX, sunY);
          ctx.lineTo(rx1, ry1);
          ctx.lineTo(rx2, ry2);
          ctx.closePath();
          ctx.fill();
        }

        // Wide atmospheric Mie corona + crisp incandescent solar disc
        const glowR = lerp(155, 225, clamp(phi * 1.9, 0, 1));
        const sg = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, glowR);
        sg.addColorStop(0, rgbToCss({ r: 255, g: 254, b: 244 }, 0.96 * sunVis));
        sg.addColorStop(0.22, rgbToCss(sunColor, 0.52 * sunVis));
        sg.addColorStop(0.55, rgbToCss(sunColor, 0.16 * sunVis));
        sg.addColorStop(1, rgbToCss(sunColor, 0));
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(sunX, sunY, glowR, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = rgbToCss({ r: 255, g: 254, b: 245 }, sunVis);
        ctx.beginPath();
        ctx.arc(sunX, sunY, 26, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Photorealistic Pearl-Silver Moon with Subtle Cratered Maria & 22° Atmospheric Ice Halo
      const moonT = clamp((phi - 0.44) / 0.56, 0, 1);
      const moonAngle = lerp(-Math.PI * 0.92, -Math.PI * 0.66, smootherstep(moonT));
      const moonX = w * 0.5 + Math.cos(moonAngle) * (w * 0.34);
      const moonY = horizonY + 14 + Math.sin(moonAngle) * (h * 0.5);
      const moonVis = smoothStepRange(phi, 0.46, 0.68);
      const moonR = 24;

      if (moonVis > 0.01) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const mGlow = ctx.createRadialGradient(moonX, moonY, 10, moonX, moonY, 155);
        mGlow.addColorStop(0, `rgba(238, 246, 255, ${(0.56 * moonVis).toFixed(3)})`);
        mGlow.addColorStop(0.3, `rgba(164, 204, 255, ${(0.24 * moonVis).toFixed(3)})`);
        mGlow.addColorStop(0.68, `rgba(116, 162, 245, ${(0.07 * moonVis).toFixed(3)})`);
        mGlow.addColorStop(1, 'rgba(116, 162, 245, 0)');
        ctx.fillStyle = mGlow;
        ctx.beginPath();
        ctx.arc(moonX, moonY, 155, 0, Math.PI * 2);
        ctx.fill();

        if (sky.moonriseBell > 0.06) {
          ctx.strokeStyle = `rgba(196, 224, 255, ${(sky.moonriseBell * 0.14).toFixed(3)})`;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(moonX, moonY, 72, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();

        // Naturalistic shaded gibbous/crescent lunar globe with delicate maria shading
        ctx.save();
        ctx.globalAlpha = moonVis;
        ctx.beginPath();
        ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
        ctx.clip();

        // Dark earthshine hemisphere
        ctx.fillStyle = 'rgba(26, 38, 68, 0.58)';
        ctx.fillRect(moonX - moonR, moonY - moonR, moonR * 2, moonR * 2);

        // Sunlit pearl lunar face
        const mFace = ctx.createRadialGradient(moonX - 7, moonY - 6, 2, moonX, moonY, moonR * 1.15);
        mFace.addColorStop(0, '#FFFFFF');
        mFace.addColorStop(0.68, '#E3ECF8');
        mFace.addColorStop(1, '#AEBFD8');
        ctx.fillStyle = mFace;
        ctx.beginPath();
        ctx.arc(moonX - 4, moonY - 1, moonR * 0.98, 0, Math.PI * 2);
        ctx.fill();

        // Subtle shaded lunar maria patches for authentic telescope realism
        ctx.fillStyle = 'rgba(112, 130, 162, 0.22)';
        for (const [cxOff, cyOff, cr] of [
          [-7, -5, 6.2],
          [-2, 3, 5.2],
          [5, -4, 4.4],
          [-9, 6, 3.8],
        ] as const) {
          ctx.beginPath();
          ctx.arc(moonX + cxOff, moonY + cyOff, cr, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // =========================================================================
      // 5. NATURALISTIC HIGH-ALTITUDE CIRRUS WISPS + VOLUMETRIC CUMULUS CLOUDS
      // =========================================================================
      const cloudTopRgb = blendStops(
        [
          { at: 0.0, rgb: { r: 255, g: 255, b: 255 } },
          { at: 0.3, rgb: { r: 255, g: 224, b: 176 } },
          { at: 0.55, rgb: { r: 212, g: 120, b: 146 } },
          { at: 0.78, rgb: { r: 98, g: 126, b: 184 } },
          { at: 1.0, rgb: { r: 36, g: 58, b: 88 } },
        ],
        phi
      );
      const cloudBellyRgb = blendStops(
        [
          { at: 0.0, rgb: { r: 176, g: 204, b: 232 } },
          { at: 0.3, rgb: { r: 174, g: 108, b: 112 } },
          { at: 0.55, rgb: { r: 68, g: 40, b: 84 } },
          { at: 0.78, rgb: { r: 24, g: 36, b: 70 } },
          { at: 1.0, rgb: { r: 14, g: 24, b: 44 } },
        ],
        phi
      );
      const cloudRimRgb =
        sky.duskBell > 0.08
          ? { r: 255, g: 146, b: 114 }
          : sky.goldenBell > 0.08
            ? { r: 255, g: 212, b: 132 }
            : sky.moonriseBell > 0.12
              ? { r: 176, g: 214, b: 255 }
              : null;

      // Delicate high-altitude wispy cirrus streaks
      ctx.save();
      const cirrusAlpha = lerp(0.42, 0.14, smootherstep(phi));
      for (let i = 0; i < CIRRUS_WISPS.length; i++) {
        const cw = CIRRUS_WISPS[i];
        const wx = ((elapsed * cw.speed + w * cw.offset + parallax * 0.2) % (w + 300)) - 150;
        const wy = h * cw.yFrac;
        const cg = ctx.createLinearGradient(wx - cw.len * 0.5, wy, wx + cw.len * 0.5, wy);
        cg.addColorStop(0, rgbToCss(cloudTopRgb, 0));
        cg.addColorStop(0.45, rgbToCss(cloudTopRgb, cirrusAlpha));
        cg.addColorStop(1, rgbToCss(cloudTopRgb, 0));
        ctx.strokeStyle = cg;
        ctx.lineWidth = 4.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(wx - cw.len * 0.5, wy + cw.len * cw.tilt);
        ctx.quadraticCurveTo(wx, wy - 7, wx + cw.len * 0.5, wy - cw.len * cw.tilt);
        ctx.stroke();
      }
      ctx.restore();

      const cloudAlpha = lerp(0.92, 0.28, smootherstep(phi));
      for (let i = 0; i < CLOUD_BANKS.length; i++) {
        const c = CLOUD_BANKS[i];
        const cx = ((elapsed * c.speed + w * c.offset + parallax * 0.35) % (w + 280)) - 140;
        drawVolumetricCloud(
          ctx,
          cx,
          h * c.yFrac,
          c.scale,
          c.puffs,
          cloudTopRgb,
          cloudBellyRgb,
          cloudRimRgb,
          cloudAlpha
        );
      }

      // =========================================================================
      // 6. NATURALISTIC SOARING ALPINE BIRDS (CURVED SWEPT WINGS + DEPTH)
      // =========================================================================
      const birdAlpha = clamp(1 - smoothStepRange(phi, 0.36, 0.58), 0, 1);
      if (birdAlpha > 0.02) {
        ctx.save();
        for (let i = 0; i < BIRDS.length; i++) {
          const b = BIRDS[i];
          const bx = ((w * b.baseX + elapsed * b.speed) % (w + 120)) - 60;
          const by = h * b.baseY + Math.sin(elapsed * 1.4 + b.phase) * 7;
          const wingBeat = Math.sin(elapsed * 5.8 + b.phase);
          const span = 11 * b.scale;
          const lift = wingBeat * 5.2 * b.scale;

          ctx.strokeStyle =
            phi > 0.25
              ? `rgba(48, 30, 44, ${(birdAlpha * 0.68 * b.scale).toFixed(3)})`
              : `rgba(28, 44, 68, ${(birdAlpha * 0.62 * b.scale).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.0, 1.8 * b.scale);
          ctx.lineCap = 'round';
          ctx.beginPath();
          // Swept gull-wing silhouette with arched inner wing & drooping outer tip
          ctx.moveTo(bx - span, by + lift);
          ctx.quadraticCurveTo(bx - span * 0.45, by - 3.6 * b.scale + lift * 0.2, bx, by);
          ctx.quadraticCurveTo(bx + span * 0.45, by - 3.6 * b.scale + lift * 0.2, bx + span, by + lift);
          ctx.stroke();
        }
        ctx.restore();
      }

      // =========================================================================
      // 7. PHOTOREALISTIC 3-DEPTH FRACTAL ALPINE MOUNTAINS + SNOWFIELDS + VALLEY FOG
      // =========================================================================
      const drawFractalRange = (
        profile: RidgeProfile,
        maxH: number,
        pShift: number,
        baseRgb: RGB,
        snowRgb: RGB | null,
        snowAlpha: number,
        lightFromRight: boolean
      ) => {
        // Main mountain silhouette with atmospheric aerial-perspective gradient
        const mG = ctx.createLinearGradient(0, horizonY - maxH, 0, horizonY + 4);
        mG.addColorStop(0, rgbToCss(baseRgb));
        mG.addColorStop(0.75, rgbToCss(lerpRgb(baseRgb, sky.skyHorizon, 0.28)));
        mG.addColorStop(1, rgbToCss(lerpRgb(baseRgb, sky.skyHorizon, 0.45)));

        ctx.fillStyle = mG;
        ctx.beginPath();
        ctx.moveTo(-20, horizonY + 4);
        for (let i = 0; i <= RIDGE_SAMPLES; i++) {
          const px = (i / RIDGE_SAMPLES) * (w + 80) - 40 + pShift;
          const py = horizonY - profile.yNorm[i] * maxH;
          ctx.lineTo(px, py);
        }
        ctx.lineTo(w + 20, horizonY + 4);
        ctx.closePath();
        ctx.fill();

        // Naturalistic tapered diagonal alpine snowfields & glacial couloirs following the ridge geometry!
        if (snowRgb && snowAlpha > 0.02) {
          ctx.save();
          // Clip strictly inside the mountain silhouette so snow tapers organically across faces!
          ctx.beginPath();
          ctx.moveTo(-20, horizonY + 4);
          for (let i = 0; i <= RIDGE_SAMPLES; i++) {
            const px = (i / RIDGE_SAMPLES) * (w + 80) - 40 + pShift;
            const py = horizonY - profile.yNorm[i] * maxH;
            ctx.lineTo(px, py);
          }
          ctx.lineTo(w + 20, horizonY + 4);
          ctx.closePath();
          ctx.clip();

          for (let i = 2; i < RIDGE_SAMPLES - 3; i++) {
            const hVal = profile.yNorm[i];
            if (hVal < 0.44) continue;
            const sl = profile.slope[i];
            const lit = lightFromRight ? sl > 0.0012 : sl < -0.0012;
            if (!lit) continue;

            const px = (i / RIDGE_SAMPLES) * (w + 80) - 40 + pShift;
            const py = horizonY - hVal * maxH;
            const pNextX = ((i + 1) / RIDGE_SAMPLES) * (w + 80) - 40 + pShift;
            const pNextY = horizonY - profile.yNorm[i + 1] * maxH;
            const drop = Math.pow(clamp((hVal - 0.38) / 0.62, 0, 1), 1.15) * maxH * 0.68;
            const skewX = (lightFromRight ? -1 : 1) * drop * 0.54;

            const intensity = clamp(Math.abs(sl) * 34, 0.22, 0.96) * snowAlpha;
            const sg = ctx.createLinearGradient(px, py, px + skewX, py + drop);
            sg.addColorStop(0, rgbToCss(snowRgb, intensity));
            sg.addColorStop(0.58, rgbToCss(snowRgb, intensity * 0.52));
            sg.addColorStop(1, rgbToCss(snowRgb, 0));

            ctx.fillStyle = sg;
            ctx.beginPath();
            ctx.moveTo(px, py - 0.5);
            ctx.lineTo(pNextX + 0.8, pNextY - 0.5);
            ctx.lineTo(pNextX + skewX * 1.05, pNextY + drop);
            ctx.lineTo(px + skewX * 0.72, py + drop * 0.78);
            ctx.closePath();
            ctx.fill();
          }
          ctx.restore();
        }
      };

      const snowFacetRgb = blendStops(
        [
          { at: 0.0, rgb: { r: 244, g: 250, b: 255 } },
          { at: 0.3, rgb: { r: 255, g: 206, b: 152 } },
          { at: 0.55, rgb: { r: 248, g: 138, b: 146 } },
          { at: 0.78, rgb: { r: 162, g: 200, b: 255 } },
          { at: 1.0, rgb: { r: 86, g: 186, b: 192 } },
        ],
        phi
      );
      const lightFromRight = phi < 0.64;

      // Range 1: Distant Glaciated Alpine Peaks
      drawFractalRange(FAR_ALPS, h * 0.27, parallax * 0.28, sky.mtnFar, snowFacetRgb, lerp(0.76, 0.36, phi), lightFromRight);

      // Soft Valley Mist veil between distant & mid alpine ridges
      const valleyMist1 = ctx.createLinearGradient(0, horizonY - 72, 0, horizonY + 4);
      valleyMist1.addColorStop(0, rgbToCss(sky.skyHorizon, 0));
      valleyMist1.addColorStop(1, rgbToCss(sky.skyHorizon, lerp(0.46, 0.24, phi)));
      ctx.fillStyle = valleyMist1;
      ctx.fillRect(0, horizonY - 72, w, 76);

      // Range 2: Mid Fjord Cliffs
      drawFractalRange(MID_FJORD, h * 0.175, parallax * 0.55, sky.mtnMid, snowFacetRgb, lerp(0.32, 0.16, phi), lightFromRight);

      // Subtle low lakeside mist ribbon
      const valleyMist2 = ctx.createLinearGradient(0, horizonY - 34, 0, horizonY + 4);
      valleyMist2.addColorStop(0, rgbToCss(sky.skyHorizon, 0));
      valleyMist2.addColorStop(1, rgbToCss(sky.skyHorizon, lerp(0.3, 0.16, phi)));
      ctx.fillStyle = valleyMist2;
      ctx.fillRect(0, horizonY - 34, w, 38);

      // Range 3: Near Foregrounds (Left & Right Fjord Promontories)
      drawFractalRange(NEAR_COVE, h * 0.085, 0, sky.mtnNear, null, 0, lightFromRight);

      // Organic Layered Conifer Forest along both shorelines
      const nearCss = rgbToCss(sky.mtnNear);
      const midForestCss = rgbToCss(lerpRgb(sky.mtnNear, sky.mtnMid, 0.38));
      for (let i = 0; i < 28; i++) {
        const isLeft = i < 14;
        const frac = isLeft ? 0.015 + (i / 13) * 0.22 : 0.72 + ((i - 14) / 13) * 0.265;
        const px = w * frac;
        const th = 22 + hash1D(i * 9.3) * 28;
        drawNaturalConifer(ctx, px, horizonY + 3, th, i % 3 === 0 ? midForestCss : nearCss, i * 2.1);
      }

      // =========================================================================
      // 8. COZY NORDIC TIMBER CABIN, CHIMNEY SMOKE & LANTERN BOAT PIER
      // =========================================================================
      const cabinX = w * 0.825;
      const cabinY = horizonY + 1;

      // Drifting soft hearth smoke plume
      ctx.save();
      for (let s = 0; s < 7; s++) {
        const st = ((elapsed * 0.25 + s / 7) % 1 + 1) % 1;
        const sx = cabinX + 12 + Math.sin(st * 4.5 + s) * 6 + st * 18;
        const sy = cabinY - 32 - st * 44;
        const sr = Math.max(1, 3 + st * 8.5);
        const sa = Math.sin(st * Math.PI) * lerp(0.26, 0.14, phi);
        ctx.fillStyle = `rgba(236, 242, 252, ${sa.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Nordic A-frame cabin silhouette
      ctx.fillStyle = nearCss;
      ctx.fillRect(cabinX + 8, cabinY - 32, 5.5, 14);
      ctx.beginPath();
      ctx.moveTo(cabinX - 24, cabinY + 2);
      ctx.lineTo(cabinX, cabinY - 34);
      ctx.lineTo(cabinX + 24, cabinY + 2);
      ctx.closePath();
      ctx.fill();

      if (sky.cabinGlow > 0.02) {
        const wg = ctx.createRadialGradient(cabinX, cabinY - 12, 2, cabinX, cabinY - 12, 52);
        wg.addColorStop(0, `rgba(255, 212, 108, ${(sky.cabinGlow * 0.82).toFixed(3)})`);
        wg.addColorStop(0.45, `rgba(255, 162, 68, ${(sky.cabinGlow * 0.26).toFixed(3)})`);
        wg.addColorStop(1, 'rgba(255, 162, 68, 0)');
        ctx.fillStyle = wg;
        ctx.beginPath();
        ctx.arc(cabinX, cabinY - 12, 52, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle =
        sky.cabinGlow > 0.05
          ? `rgba(255, 232, 152, ${lerp(0.4, 1, sky.cabinGlow).toFixed(2)})`
          : 'rgba(202, 224, 242, 0.45)';
      ctx.beginPath();
      ctx.moveTo(cabinX, cabinY - 24);
      ctx.lineTo(cabinX - 7, cabinY - 14);
      ctx.lineTo(cabinX + 7, cabinY - 14);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(cabinX - 8.5, cabinY - 11, 6.8, 7.5);
      ctx.fillRect(cabinX + 1.8, cabinY - 11, 6.8, 7.5);

      // =========================================================================
      // 9. PHOTOREALISTIC MIRROR ALPINE FJORD LAKE & RIPPLED REFLECTIONS
      // =========================================================================
      const waterG = ctx.createLinearGradient(0, horizonY, 0, h);
      waterG.addColorStop(0, rgbToCss(sky.waterTop));
      waterG.addColorStop(0.55, rgbToCss(lerpRgb(sky.waterTop, sky.waterBot, 0.6)));
      waterG.addColorStop(1, rgbToCss(sky.waterBot));
      ctx.fillStyle = waterG;
      ctx.fillRect(0, horizonY, w, h - horizonY);

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, horizonY, w, h - horizonY);
      ctx.clip();

      // Mirrored inverted fractal mountain reflection
      ctx.globalAlpha = lerp(0.24, 0.34, phi);
      ctx.fillStyle = rgbToCss(sky.mtnFar);
      ctx.beginPath();
      ctx.moveTo(-20, horizonY);
      for (let i = 0; i <= RIDGE_SAMPLES; i++) {
        const px = (i / RIDGE_SAMPLES) * (w + 80) - 40 + parallax * 0.28;
        const ry = horizonY + FAR_ALPS.yNorm[i] * h * 0.16;
        ctx.lineTo(px, ry);
      }
      ctx.lineTo(w + 20, horizonY);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = rgbToCss(sky.mtnMid);
      ctx.beginPath();
      ctx.moveTo(-20, horizonY);
      for (let i = 0; i <= RIDGE_SAMPLES; i++) {
        const px = (i / RIDGE_SAMPLES) * (w + 80) - 40 + parallax * 0.55;
        const ry = horizonY + MID_FJORD.yNorm[i] * h * 0.1;
        ctx.lineTo(px, ry);
      }
      ctx.lineTo(w + 20, horizonY);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;

      // Rose Dusk / Golden Hour warm lake afterglow reflection
      if (sky.duskBell > 0.03 || sky.goldenBell > 0.03) {
        const glowX = sky.duskBell > sky.goldenBell ? w * 0.72 : w * 0.66;
        const glowPow = Math.max(sky.duskBell, sky.goldenBell);
        const wr = ctx.createRadialGradient(glowX, horizonY, 6, glowX, horizonY + 26, w * 0.48);
        wr.addColorStop(0, `rgba(255, 168, 112, ${(glowPow * 0.42).toFixed(3)})`);
        wr.addColorStop(0.45, `rgba(224, 102, 138, ${(glowPow * 0.2).toFixed(3)})`);
        wr.addColorStop(1, 'rgba(130, 62, 148, 0)');
        ctx.fillStyle = wr;
        ctx.fillRect(0, horizonY, w, h - horizonY);
      }

      // Mirrored Silk Aurora Ribbons rippling on the midnight fjord!
      if (sky.auroraOpacity > 0.03) {
        drawSilkAurora(ctx, w, h, elapsed, sky.auroraOpacity, 1, true, horizonY);
        drawSilkAurora(ctx, w, h, elapsed, sky.auroraOpacity, 0, true, horizonY);
      }

      // Gentle horizontal wind-ripple bands across the lake surface
      for (let row = 0; row < 26; row++) {
        const rt = row / 25;
        const ry = lerp(horizonY + 4, h - 4, Math.pow(rt, 1.35));
        const shift = Math.sin(elapsed * 1.4 + row * 1.9) * 18;
        ctx.strokeStyle = `rgba(255, 255, 255, ${(lerp(0.06, 0.025, rt)).toFixed(3)})`;
        ctx.lineWidth = lerp(0.8, 1.6, rt);
        ctx.beginPath();
        ctx.moveTo(shift, ry);
        ctx.lineTo(w + shift, ry);
        ctx.stroke();
      }
      ctx.restore();

      // Timber Boat Pier + Glowing Warm Dock Lantern
      const pierX = w * 0.725;
      const pierY = horizonY + 12;
      ctx.fillStyle = nearCss;
      ctx.fillRect(pierX, pierY, 44, 3.5);
      ctx.fillRect(pierX + 5, pierY + 2, 3, 14);
      ctx.fillRect(pierX + 22, pierY + 2, 3, 14);
      ctx.fillRect(pierX + 38, pierY + 2, 3, 14);
      ctx.fillRect(pierX + 2, pierY - 15, 2.2, 16);
      ctx.fillRect(pierX - 4, pierY - 15, 7, 1.8);
      const lanternX = pierX - 3;
      const lanternY = pierY - 11;
      if (sky.cabinGlow > 0.04) {
        const lg = ctx.createRadialGradient(lanternX, lanternY, 1, lanternX, lanternY, 28);
        lg.addColorStop(0, `rgba(255, 226, 132, ${(sky.cabinGlow * 0.94).toFixed(3)})`);
        lg.addColorStop(0.42, `rgba(255, 182, 76, ${(sky.cabinGlow * 0.36).toFixed(3)})`);
        lg.addColorStop(1, 'rgba(255, 182, 76, 0)');
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.arc(lanternX, lanternY, 28, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = sky.cabinGlow > 0.08 ? '#FFE89A' : 'rgba(220,232,245,0.5)';
      ctx.beginPath();
      ctx.arc(lanternX, lanternY, 2.5, 0, Math.PI * 2);
      ctx.fill();

      // Naturalistic Specular Glitter Path (Sunpath / Dusk Coral Path / Silver Moonpath!)
      const isMoonDom = moonVis >= sunVis;
      const reflX = isMoonDom ? moonX : sunX;
      const reflRgb = isMoonDom
        ? { r: 222, g: 238, b: 255 }
        : blendStops(
            [
              { at: 0.0, rgb: { r: 255, g: 250, b: 220 } },
              { at: 0.3, rgb: { r: 255, g: 192, b: 112 } },
              { at: 0.55, rgb: { r: 255, g: 142, b: 132 } },
            ],
            phi
          );
      const reflStrength = Math.max(sunVis, moonVis * 0.96, sky.duskBell * 0.72);

      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let r = 0; r < 34; r++) {
        const rt = r / 33;
        const ry = lerp(horizonY + 4, h - 10, Math.pow(rt, 1.25));
        const spread = lerp(16, 118, rt);
        const rw = lerp(12, 46, rt) * (0.55 + 0.45 * Math.sin(elapsed * 2.6 + r * 2.1));
        const rx = reflX + Math.sin(elapsed * 1.6 + r * 1.45) * spread * 0.36 + (hash1D(r * 7.1) - 0.5) * spread * 0.45;
        const alpha = (0.56 - rt * 0.38) * reflStrength;
        ctx.fillStyle = rgbToCss(reflRgb, clamp(alpha, 0, 0.72));
        ctx.beginPath();
        ctx.roundRect(rx - rw * 0.5, ry, Math.max(4, rw), lerp(1.4, 2.8, rt), 1.4);
        ctx.fill();
      }

      // Cabin & Dock Lantern shimmering golden water reflections
      if (sky.cabinGlow > 0.04) {
        for (let r = 0; r < 9; r++) {
          const ry = horizonY + 8 + r * 8;
          const rw = 20 - r * 1.8 + Math.sin(elapsed * 3.1 + r) * 3.5;
          ctx.fillStyle = `rgba(255, 212, 108, ${((0.54 - r * 0.05) * sky.cabinGlow).toFixed(3)})`;
          ctx.fillRect(cabinX - rw * 0.5, ry, rw, 2);

          const lrw = 11 - r * 0.9 + Math.cos(elapsed * 3.3 + r) * 2.2;
          ctx.fillRect(lanternX - lrw * 0.5, ry + 6, lrw, 1.8);
        }
      }
      ctx.restore();

      // =========================================================================
      // 10. NATURALISTIC WOODEN SLOOP SAILBOAT + WATER REFLECTION + FOAMY V-WAKE
      // =========================================================================
      const boatX = w * 0.31 + Math.sin(elapsed * 0.22) * 26;
      const boatY = horizonY + (h - horizonY) * 0.28 + Math.sin(elapsed * 2.1) * 2.0;
      const boatTilt = Math.sin(elapsed * 1.7) * 0.032;

      const sailRgb = blendStops(
        [
          { at: 0.0, rgb: { r: 255, g: 254, b: 250 } },
          { at: 0.3, rgb: { r: 255, g: 224, b: 184 } },
          { at: 0.55, rgb: { r: 244, g: 164, b: 176 } },
          { at: 0.78, rgb: { r: 176, g: 208, b: 248 } },
          { at: 1.0, rgb: { r: 124, g: 192, b: 208 } },
        ],
        phi
      );
      const sailShadowRgb = lerpRgb(sailRgb, { r: 28, g: 42, b: 74 }, 0.34);
      const hullRgb = blendStops(
        [
          { at: 0.0, rgb: { r: 82, g: 48, b: 36 } },
          { at: 0.3, rgb: { r: 64, g: 36, b: 34 } },
          { at: 0.55, rgb: { r: 30, g: 22, b: 42 } },
          { at: 1.0, rgb: { r: 12, g: 18, b: 34 } },
        ],
        phi
      );

      // Soft rippled inverted reflection of the sailboat on the water!
      ctx.save();
      ctx.globalAlpha = 0.26;
      ctx.translate(boatX, boatY + 6);
      ctx.scale(1, -0.58);
      ctx.fillStyle = rgbToCss(sailRgb, 0.7);
      ctx.beginPath();
      ctx.moveTo(0, -44);
      ctx.quadraticCurveTo(18, -24, 22, -6);
      ctx.lineTo(0, -6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Delicate foamy V-shaped wake behind the hull
      ctx.save();
      const wakeG = ctx.createLinearGradient(boatX - 24, boatY + 5, boatX - 96, boatY + 14);
      wakeG.addColorStop(0, `rgba(255, 255, 255, ${lerp(0.42, 0.2, phi).toFixed(2)})`);
      wakeG.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.strokeStyle = wakeG;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(boatX - 20, boatY + 5);
      ctx.quadraticCurveTo(boatX - 54, boatY + 8, boatX - 96, boatY + 14);
      ctx.moveTo(boatX - 18, boatY + 4);
      ctx.quadraticCurveTo(boatX - 48, boatY + 2, boatX - 84, boatY + 4);
      ctx.stroke();
      ctx.restore();

      // Detailed curved sailboat hull, mast, stays & billowing sails
      ctx.save();
      ctx.translate(boatX, boatY);
      ctx.rotate(boatTilt);

      // Mast & forestay rigging
      ctx.strokeStyle = rgbToCss(lerpRgb(hullRgb, { r: 220, g: 225, b: 235 }, 0.35), 0.85);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -46);
      ctx.lineTo(0, -2);
      ctx.stroke();

      // Billowing sunlit mainsail (curved luff & leech!)
      ctx.fillStyle = rgbToCss(sailRgb, 0.96);
      ctx.beginPath();
      ctx.moveTo(1, -44);
      ctx.quadraticCurveTo(16, -24, 22, -7);
      ctx.quadraticCurveTo(10, -5, 1, -7);
      ctx.closePath();
      ctx.fill();

      // Shaded foresail (jib)
      ctx.fillStyle = rgbToCss(sailShadowRgb, 0.9);
      ctx.beginPath();
      ctx.moveTo(-1.5, -36);
      ctx.quadraticCurveTo(-11, -20, -17, -7);
      ctx.quadraticCurveTo(-8, -5.5, -1.5, -7);
      ctx.closePath();
      ctx.fill();

      // Curved mahogany hull + bright sheer waterline trim
      ctx.fillStyle = rgbToCss(hullRgb);
      ctx.beginPath();
      ctx.moveTo(-23, -3);
      ctx.quadraticCurveTo(0, -1.5, 25, -4);
      ctx.quadraticCurveTo(21, 5, 14, 5.5);
      ctx.lineTo(-16, 5.5);
      ctx.quadraticCurveTo(-21, 3.5, -23, -3);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = rgbToCss(sailRgb, 0.65);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-21, -2.5);
      ctx.quadraticCurveTo(0, -1, 23, -3.2);
      ctx.stroke();

      // Tiny warm stern cabin navigation lantern at dusk & night!
      if (sky.cabinGlow > 0.08) {
        const bg = ctx.createRadialGradient(-10, -4, 0.5, -10, -4, 12);
        bg.addColorStop(0, `rgba(255, 228, 140, ${(sky.cabinGlow * 0.92).toFixed(3)})`);
        bg.addColorStop(1, 'rgba(255, 180, 72, 0)');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(-10, -4, 12, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // =========================================================================
      // 11. DRIFTING GOLDEN SHORELINE FIREFLIES (DUSK & NIGHT)
      // =========================================================================
      if (sky.cabinGlow > 0.06) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        for (let i = 0; i < FIREFLIES.length; i++) {
          const ff = FIREFLIES[i];
          const fx = ff.x * w + Math.sin(elapsed * 0.85 + ff.phase) * 14;
          const fy = ff.y * h + Math.cos(elapsed * 1.15 + ff.phase * 1.4) * 7;
          const pulse = 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(elapsed * 2.5 + ff.phase));
          const fa = sky.cabinGlow * pulse;
          const fg = ctx.createRadialGradient(fx, fy, 0.5, fx, fy, ff.r * 5);
          fg.addColorStop(0, `rgba(255, 240, 152, ${fa.toFixed(3)})`);
          fg.addColorStop(1, 'rgba(255, 200, 82, 0)');
          ctx.fillStyle = fg;
          ctx.beginPath();
          ctx.arc(fx, fy, ff.r * 5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const stopAuto = () => {
    if (autoPlayRef.current) setAutoPlay(false);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    stopAuto();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (soundEnabled) acousticEngine.playPressDown();
    isDraggingRef.current = true;
    dragMovedRef.current = false;
    dragStartXRef.current = e.clientX;
    dragStartPhiRef.current = springRef.current.value;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (rect) {
      pointerRef.current.targetNx = clamp((e.clientX - (rect.left + rect.width * 0.5)) / (rect.width * 0.5), -1, 1);
      pointerRef.current.targetNy = clamp((e.clientY - (rect.top + rect.height * 0.5)) / (rect.height * 0.5), -1, 1);
      pointerRef.current.active = true;
    }
    if (!isDraggingRef.current || !rect) return;
    const dx = e.clientX - dragStartXRef.current;
    if (Math.abs(dx) > 4) dragMovedRef.current = true;
    const nextPhi = clamp(dragStartPhiRef.current - dx / (rect.width * 0.65), 0, 1);
    springRef.current = { value: nextPhi, velocity: 0 };
  };

  const finishDrag = (cancelled: boolean) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    if (cancelled) return;
    handledPointerRef.current = true;
    if (dragMovedRef.current) {
      const settled = Number(clamp(springRef.current.value, 0, 1).toFixed(3));
      if (soundEnabled) acousticEngine.playDetent(settled >= 0.45);
      onChangeTarget(settled);
    } else {
      const next = targetPhi < 0.2 ? 0.3 : targetPhi < 0.45 ? 0.55 : targetPhi < 0.7 ? 0.78 : targetPhi < 0.92 ? 1 : 0;
      if (soundEnabled) acousticEngine.playDetent(next >= 0.45);
      onChangeTarget(next);
    }
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    if (handledPointerRef.current) {
      handledPointerRef.current = false;
      return;
    }
    stopAuto();
    const next = targetPhi < 0.2 ? 0.3 : targetPhi < 0.45 ? 0.55 : targetPhi < 0.7 ? 0.78 : targetPhi < 0.92 ? 1 : 0;
    if (soundEnabled) acousticEngine.playDetent(next >= 0.45);
    onChangeTarget(next);
  };

  const activePresetIdx =
    targetPhi < 0.16 ? 0 : targetPhi < 0.42 ? 1 : targetPhi < 0.68 ? 2 : targetPhi < 0.9 ? 3 : 4;

  return (
    <div
      ref={stageRef}
      role="slider"
      tabIndex={0}
      aria-label="Drag horizontally across the alpine fjord sky to scrub from High Noon through Golden Hour, Rose Dusk, Moonrise, and Aurora Midnight"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(targetPhi * 100)}
      data-testid="drag-sky-diorama"
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={() => finishDrag(false)}
      onPointerCancel={() => finishDrag(true)}
      onPointerLeave={() => {
        pointerRef.current.active = false;
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          stopAuto();
          onChangeTarget(clamp(targetPhi + 0.12, 0, 1));
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          stopAuto();
          onChangeTarget(clamp(targetPhi - 0.12, 0, 1));
        }
      }}
      className="relative flex min-h-[580px] w-full cursor-grab flex-col justify-between overflow-hidden rounded-3xl border atmo-border p-6 select-none touch-none active:cursor-grabbing sm:p-8 outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
    >
      {/* Full-Bleed High-DPI Naturalistic Alpine Fjord Canvas */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
      />

      {/* Minimal Floating Top Atmospheric Clock Header */}
      <div className="relative z-10 flex items-start justify-between gap-4">
        <div style={{ textShadow: '0 2px 14px rgba(0, 0, 0, 0.34)' }}>
          <p className="font-mono-tabular text-[11px] tracking-[0.16em] text-white/85 uppercase">
            Alpine Fjord · Drag Sky
          </p>
          <h2 className="font-editorial mt-1 text-2xl font-medium tracking-tight text-white sm:text-3xl">
            <span ref={phaseLabelRef}>High Noon</span>
          </h2>
        </div>

        <div
          style={{ textShadow: '0 2px 14px rgba(0, 0, 0, 0.36)' }}
          className="font-mono-tabular text-right text-2xl font-medium tracking-tight text-white/95 sm:text-3xl"
        >
          <span ref={timeLabelRef}>12:00</span>
        </div>
      </div>

      {/* Floating Glass 5-Chapter Bottom Dock with Gliding Active Highlight + 24h Time-Lapse */}
      <div className="relative z-10 flex flex-wrap items-center justify-center gap-2.5">
        <div
          role="group"
          aria-label="Time of day atmospheric stops"
          className="relative grid grid-cols-5 rounded-xl border border-white/20 bg-black/42 p-1 backdrop-blur-md"
        >
          <span
            aria-hidden="true"
            style={{
              width: 'calc(20% - 1.6px)',
              transform: `translate3d(${activePresetIdx * 100}%, 0, 0)`,
              transition: 'transform 360ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            className="pointer-events-none absolute top-1 bottom-1 left-1 rounded-lg bg-white shadow-sm"
          />
          {TIME_PRESETS.map((preset, idx) => {
            const active = idx === activePresetIdx;
            return (
              <button
                key={preset.label}
                type="button"
                data-testid={`sky-preset-${idx}`}
                onClick={(e) => {
                  e.stopPropagation();
                  stopAuto();
                  if (soundEnabled) acousticEngine.playDetent(preset.value >= 0.45);
                  onChangeTarget(preset.value);
                }}
                className={`relative z-10 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-200 ${
                  active ? 'text-slate-950' : 'text-white/85 hover:text-white'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          data-testid="sky-play-btn"
          onClick={(e) => {
            e.stopPropagation();
            if (soundEnabled) acousticEngine.playPressDown();
            setAutoPlay((prev) => {
              const next = !prev;
              if (!next) {
                onChangeTargetRef.current(
                  Number(clamp(springRef.current.value, 0, 1).toFixed(3))
                );
              }
              return next;
            });
          }}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-white px-3.5 py-2 text-xs font-medium text-slate-950 whitespace-nowrap shrink-0 backdrop-blur-md transition-all duration-200 hover:scale-[1.02] active:scale-[0.98]"
        >
          {autoPlay ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          <span>{autoPlay ? 'Pause' : '24h'}</span>
        </button>
      </div>
    </div>
  );
};

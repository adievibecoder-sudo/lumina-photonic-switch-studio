import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import {
  DEFAULT_SWITCH_SPRING,
  RGB,
  applyAtmosphereCssVars,
  clamp,
  lerp,
  lerpRgb,
  rgbToCss,
  shouldSuppressSyntheticClick,
  smootherstep,
  stepSpring,
} from '../engine/spring';
import { acousticEngine } from '../engine/sound';
interface ModeProps {
  targetPhi: number;
  themeVersion?: number;
  onChangeTarget: (next: number) => void;
  soundEnabled: boolean;
}

interface SkyStop {
  label: string;
  value: number;
}

const SKY_STOPS: SkyStop[] = [
  { label: 'High Noon', value: 0.0 },
  { label: 'Golden Hour', value: 0.26 },
  { label: 'Rose Dusk', value: 0.5 },
  { label: 'Moonrise', value: 0.76 },
  { label: 'Aurora', value: 1.0 },
];

// Deterministic seeded PRNG for consistent alpine geology, forest & starfield
function seeded(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

interface Star {
  x: number;
  y: number;
  r: number;
  phase: number;
  speed: number;
  color: [number, number, number];
  bright: boolean;
}

const STARS: Star[] = Array.from({ length: 240 }, (_, i) => {
  const tintPick = seeded(i * 19 + 3);
  const color: [number, number, number] =
    tintPick < 0.22
      ? [186, 218, 255]
      : tintPick < 0.36
        ? [255, 234, 198]
        : tintPick < 0.44
          ? [214, 196, 255]
          : [246, 250, 255];
  return {
    x: seeded(i * 3 + 1),
    y: Math.pow(seeded(i * 3 + 2), 1.32) * 0.54,
    r: 0.45 + Math.pow(seeded(i * 7 + 5), 2.4) * 1.55,
    phase: seeded(i * 11 + 9) * Math.PI * 2,
    speed: 1.1 + seeded(i * 13 + 7) * 2.6,
    color,
    bright: seeded(i * 23 + 1) > 0.91,
  };
});

interface CloudCluster {
  baseX: number;
  yFrac: number;
  scaleX: number;
  scaleY: number;
  speed: number;
  layer: number; // 0 = high cirrus, 1 = mid cumulus, 2 = low valley puff
  puffs: Array<{ dx: number; dy: number; rx: number; ry: number }>;
}

const CLOUDS: CloudCluster[] = Array.from({ length: 11 }, (_, i) => {
  const layer = i < 4 ? 0 : i < 8 ? 1 : 2;
  const puffCount = layer === 0 ? 5 : 7;
  const puffs = Array.from({ length: puffCount }, (__, p) => {
    const u = (p / (puffCount - 1)) * 2 - 1;
    const arch = Math.cos(u * Math.PI * 0.5);
    return {
      dx: u * (layer === 0 ? 0.92 : 0.78) + (seeded(i * 31 + p * 7) - 0.5) * 0.18,
      dy: -arch * (layer === 0 ? 0.16 : 0.34) + (seeded(i * 17 + p * 11) - 0.5) * 0.12,
      rx: (0.28 + arch * 0.26) * (0.85 + seeded(i * 29 + p * 5) * 0.32),
      ry: (layer === 0 ? 0.18 : 0.34 + arch * 0.24) * (0.85 + seeded(i * 37 + p * 3) * 0.3),
    };
  });
  return {
    baseX: (i / 11) * 1.32 - 0.16,
    yFrac: layer === 0 ? 0.09 + (i % 3) * 0.045 : layer === 1 ? 0.18 + (i % 3) * 0.052 : 0.29 + (i % 2) * 0.045,
    scaleX: layer === 0 ? 0.17 + seeded(i * 5) * 0.09 : 0.11 + seeded(i * 7) * 0.075,
    scaleY: layer === 0 ? 0.028 + seeded(i * 9) * 0.015 : 0.044 + seeded(i * 11) * 0.024,
    speed: layer === 0 ? 0.0042 + seeded(i * 13) * 0.0025 : 0.007 + seeded(i * 17) * 0.004,
    layer,
    puffs,
  };
});

interface Conifer {
  xFrac: number;
  yOffset: number;
  h: number;
  w: number;
  side: 'left' | 'right';
  depth: number; // 0 = back mist, 1 = crisp foreground
  lean: number;
  tiers: number;
  seed: number;
}

const CONIFERS: Conifer[] = [
  // Left rocky pine headland (back -> front)
  ...Array.from({ length: 42 }, (_, i) => {
    const t = i / 41;
    const xFrac = -0.02 + Math.pow(t, 0.88) * 0.31;
    const depth = clamp(1 - xFrac * 2.5 + (seeded(i * 13) - 0.5) * 0.25, 0.2, 1);
    const shoreLift = (1 - clamp(xFrac / 0.31, 0, 1)) * 0.15;
    return {
      xFrac,
      yOffset: -shoreLift + (seeded(i * 19 + 2) - 0.5) * 0.026,
      h: (26 + seeded(i * 7 + 1) * 44) * (0.52 + depth * 0.65),
      w: (10 + seeded(i * 11 + 3) * 14) * (0.52 + depth * 0.65),
      side: 'left' as const,
      depth,
      lean: (seeded(i * 23) - 0.5) * 0.08,
      tiers: 5 + Math.floor(seeded(i * 29) * 3),
      seed: i * 1.73,
    };
  }),
  // Right cabin & pine headland (back -> front)
  ...Array.from({ length: 46 }, (_, i) => {
    const t = i / 45;
    const xFrac = 0.66 + t * 0.36;
    const depth = clamp((xFrac - 0.64) * 2.6 + (seeded(i * 17 + 4) - 0.5) * 0.24, 0.22, 1);
    const shoreLift = clamp((xFrac - 0.66) / 0.36, 0, 1) * 0.13;
    // Leave small architectural clearing right in front of the cabin facade (0.785 - 0.865)
    const inCabinClearing = xFrac > 0.785 && xFrac < 0.868 && depth > 0.62;
    return {
      xFrac,
      yOffset: -shoreLift + (seeded(i * 21 + 5) - 0.5) * 0.024,
      h: (inCabinClearing ? 14 : 24 + seeded(i * 9 + 2) * 46) * (0.5 + depth * 0.66),
      w: (inCabinClearing ? 7 : 10 + seeded(i * 13 + 7) * 14) * (0.5 + depth * 0.66),
      side: 'right' as const,
      depth,
      lean: (seeded(i * 31 + 1) - 0.5) * 0.08,
      tiers: 5 + Math.floor(seeded(i * 37) * 3),
      seed: 100 + i * 1.91,
    };
  }),
].sort((a, b) => a.depth - b.depth);

interface Firefly {
  x: number;
  y: number;
  phase: number;
  speed: number;
  radius: number;
}

const FIREFLIES: Firefly[] = Array.from({ length: 24 }, (_, i) => ({
  x: i < 16 ? 0.67 + seeded(i * 17 + 1) * 0.31 : 0.02 + seeded(i * 19 + 3) * 0.24,
  y: 0.54 + seeded(i * 23 + 2) * 0.28,
  phase: seeded(i * 29 + 5) * Math.PI * 2,
  speed: 0.65 + seeded(i * 31 + 7) * 1.05,
  radius: 1.3 + seeded(i * 37 + 11) * 1.5,
}));

interface SoaringBird {
  baseX: number;
  baseY: number;
  speed: number;
  size: number;
  phase: number;
}

const BIRDS: SoaringBird[] = [
  { baseX: 0.24, baseY: 0.23, speed: 0.015, size: 7.2, phase: 0.2 },
  { baseX: 0.29, baseY: 0.26, speed: 0.014, size: 5.8, phase: 1.6 },
  { baseX: 0.34, baseY: 0.21, speed: 0.016, size: 6.4, phase: 3.0 },
  { baseX: 0.61, baseY: 0.19, speed: 0.012, size: 5.0, phase: 4.4 },
  { baseX: 0.65, baseY: 0.22, speed: 0.013, size: 4.5, phase: 5.7 },
];

// Multi-stop smooth color interpolation across 5 keyframe time-of-day palettes
// Stops: 0.00 Noon, 0.26 Golden, 0.50 Rose Dusk, 0.76 Moonrise, 1.00 Aurora
const STOP_POSITIONS = [0.0, 0.26, 0.5, 0.76, 1.0];

function samplePalette5(stops: [RGB, RGB, RGB, RGB, RGB], phi: number): RGB {
  const t = clamp(phi, 0, 1);
  for (let i = 0; i < 4; i++) {
    if (t <= STOP_POSITIONS[i + 1] || i === 3) {
      const span = STOP_POSITIONS[i + 1] - STOP_POSITIONS[i];
      const u = smootherstep(clamp((t - STOP_POSITIONS[i]) / span, 0, 1));
      return lerpRgb(stops[i], stops[i + 1], u);
    }
  }
  return stops[4];
}

function formatClock(phi: number): string {
  const totalMinutes = Math.round(lerp(12 * 60 + 30, 24 * 60, clamp(phi, 0, 1)));
  const hh = Math.floor(totalMinutes / 60) % 24;
  const mm = totalMinutes % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function describePhase(phi: number): { title: string; subtitle: string } {
  if (phi < 0.15) return { title: 'High Noon', subtitle: 'Sunlit Fjord · Clear Glacial Turquoise' };
  if (phi < 0.38) return { title: 'Golden Hour', subtitle: 'Low Alpine Sun · Warm Crepuscular Rays' };
  if (phi < 0.63) return { title: 'Rose Dusk', subtitle: 'Belt of Venus · Alpenglow & Cabin Hearth' };
  if (phi < 0.88) return { title: 'Moonrise', subtitle: 'Cratered Full Moon · Silver Lake Glitter' };
  return { title: 'Aurora Midnight', subtitle: 'Polar Borealis · Starlit Mirror Fjord' };
}

// Helper: Draw a detailed faceted alpine mountain ridge with lit & shadowed slopes + snow couloirs
interface PeakDef {
  x: number;
  y: number;
  leftFoot: number;
  rightFoot: number;
  snowLine: number;
  subRidges?: Array<[number, number]>;
}

function drawMountainMassif(
  ctx: CanvasRenderingContext2D,
  w: number,
  horizonY: number,
  peaks: PeakDef[],
  litColor: RGB,
  shadowColor: RGB,
  snowLitColor: RGB,
  snowShadowColor: RGB,
  mistColor: RGB,
  mistAlpha: number,
  auroraBounce: number,
  px: number
) {
  for (let i = 0; i < peaks.length; i++) {
    const pk = peaks[i];
    const apexX = pk.x * w + px;
    const apexY = horizonY - pk.y * horizonY;
    const leftX = pk.leftFoot * w + px;
    const rightX = pk.rightFoot * w + px;
    // Fixed geological ridge spine — granite peaks NEVER flip or mirror across time-of-day!
    const ridgeMidX = apexX + (rightX - leftX) * 0.04;
    const ridgeBaseY = horizonY + 3;

    // Right shaded slope gently catches subtle emerald-teal aurora skylight at midnight
    const shadedRock =
      auroraBounce > 0.01
        ? lerpRgb(shadowColor, { r: 22, g: 58, b: 68 }, auroraBounce * 0.28)
        : shadowColor;
    const shadedSnow =
      auroraBounce > 0.01
        ? lerpRgb(snowShadowColor, { r: 62, g: 132, b: 144 }, auroraBounce * 0.32)
        : snowShadowColor;

    // 1. Base mountain silhouette (right shaded slope)
    ctx.beginPath();
    ctx.moveTo(leftX, ridgeBaseY);
    ctx.lineTo(lerp(leftX, apexX, 0.36), lerp(ridgeBaseY, apexY, 0.42));
    ctx.lineTo(lerp(leftX, apexX, 0.62), lerp(ridgeBaseY, apexY, 0.72));
    ctx.lineTo(lerp(leftX, apexX, 0.79), lerp(ridgeBaseY, apexY, 0.84));
    ctx.lineTo(apexX, apexY);
    ctx.lineTo(lerp(apexX, rightX, 0.24), lerp(apexY, ridgeBaseY, 0.22));
    ctx.lineTo(lerp(apexX, rightX, 0.48), lerp(apexY, ridgeBaseY, 0.54));
    ctx.lineTo(lerp(apexX, rightX, 0.76), lerp(apexY, ridgeBaseY, 0.78));
    ctx.lineTo(rightX, ridgeBaseY);
    ctx.closePath();

    const baseG = ctx.createLinearGradient(0, apexY, 0, ridgeBaseY);
    baseG.addColorStop(0, rgbToCss(shadedRock));
    baseG.addColorStop(0.75, rgbToCss(lerpRgb(shadedRock, mistColor, mistAlpha * 0.65)));
    baseG.addColorStop(1, rgbToCss(lerpRgb(shadedRock, mistColor, mistAlpha)));
    ctx.fillStyle = baseG;
    ctx.fill();

    // 2. Directional sky-lit left rock facet (continuous across Sun, Alpenglow, Moon & Aurora)
    ctx.beginPath();
    ctx.moveTo(apexX, apexY);
    ctx.lineTo(lerp(leftX, apexX, 0.79), lerp(ridgeBaseY, apexY, 0.84));
    ctx.lineTo(lerp(leftX, apexX, 0.62), lerp(ridgeBaseY, apexY, 0.72));
    ctx.lineTo(lerp(leftX, apexX, 0.36), lerp(ridgeBaseY, apexY, 0.42));
    ctx.lineTo(leftX, ridgeBaseY);
    ctx.lineTo(ridgeMidX + 18, ridgeBaseY);
    ctx.lineTo(lerp(apexX, ridgeMidX, 0.64) + 6, lerp(apexY, ridgeBaseY, 0.62));
    ctx.lineTo(lerp(apexX, ridgeMidX, 0.32) - 5, lerp(apexY, ridgeBaseY, 0.34));
    ctx.closePath();

    const litG = ctx.createLinearGradient(0, apexY, 0, ridgeBaseY);
    litG.addColorStop(0, rgbToCss(litColor));
    litG.addColorStop(0.72, rgbToCss(lerpRgb(litColor, mistColor, mistAlpha * 0.55)));
    litG.addColorStop(1, rgbToCss(lerpRgb(litColor, mistColor, mistAlpha * 0.9)));
    ctx.fillStyle = litG;
    ctx.fill();

    // 3. Glacial Snow Caps & Couloir Snow Fields (Lit left face + Cool shadowed right face)
    if (pk.snowLine > 0.05) {
      const sH = (ridgeBaseY - apexY) * pk.snowLine;
      const snowBotY = apexY + sH;

      // Lit snow face
      ctx.beginPath();
      ctx.moveTo(apexX, apexY);
      const lEdgeX = lerp(apexX, leftX, pk.snowLine * 0.92);
      const lEdgeY = lerp(apexY, ridgeBaseY, pk.snowLine * 0.88);
      ctx.lineTo(lEdgeX, lEdgeY);
      ctx.lineTo(lerp(lEdgeX, apexX, 0.36), snowBotY - sH * 0.16);
      ctx.lineTo(lerp(lEdgeX, apexX, 0.68), snowBotY + sH * 0.09);
      ctx.lineTo(lerp(apexX, ridgeMidX, pk.snowLine * 0.82), snowBotY - sH * 0.08);
      ctx.closePath();
      ctx.fillStyle = rgbToCss(snowLitColor, 0.94);
      ctx.fill();

      // Shadowed snow face (cool alpine ice blue / violet / faint aurora tint)
      ctx.beginPath();
      ctx.moveTo(apexX, apexY);
      const sEdgeX = lerp(apexX, rightX, pk.snowLine * 0.84);
      const sEdgeY = lerp(apexY, ridgeBaseY, pk.snowLine * 0.82);
      ctx.lineTo(sEdgeX, sEdgeY);
      ctx.lineTo(lerp(sEdgeX, apexX, 0.42), snowBotY - sH * 0.12);
      ctx.lineTo(lerp(apexX, ridgeMidX, pk.snowLine * 0.82), snowBotY - sH * 0.08);
      ctx.closePath();
      ctx.fillStyle = rgbToCss(shadedSnow, 0.86);
      ctx.fill();
    }
  }
}

function drawConiferTree(
  ctx: CanvasRenderingContext2D,
  x: number,
  baseY: number,
  h: number,
  w: number,
  tiers: number,
  sway: number,
  bodyColor: string,
  rimColor: string,
  rimAlpha: number
) {
  ctx.save();
  ctx.translate(x, baseY);

  // Subtle dark pine trunk at base
  ctx.fillStyle = bodyColor;
  ctx.fillRect(-w * 0.09, -h * 0.16, w * 0.18, h * 0.18);

  // Layered Nordic spruce bough tiers
  for (let t = 0; t < tiers; t++) {
    const u = t / tiers; // 0 = bottom wide tier, 1 = top needle spire
    const tierY = -h * (0.1 + u * 0.78);
    const tierTopY = tierY - h * (0.34 - u * 0.12);
    const halfW = w * (0.58 - u * 0.42);
    const tipSway = sway * (0.25 + u * 0.95);

    ctx.beginPath();
    ctx.moveTo(tipSway, tierTopY);
    ctx.lineTo(halfW + tipSway * 0.4, tierY + h * 0.03);
    ctx.quadraticCurveTo(halfW * 0.4, tierY - h * 0.02, 0, tierY);
    ctx.quadraticCurveTo(-halfW * 0.4, tierY - h * 0.02, -halfW + tipSway * 0.4, tierY + h * 0.03);
    ctx.closePath();
    ctx.fillStyle = bodyColor;
    ctx.fill();

    // Consistent sky-facing left edge highlight (continuous, zero Moonrise snap)
    if (rimAlpha > 0.04) {
      ctx.beginPath();
      ctx.moveTo(tipSway, tierTopY);
      ctx.lineTo(-halfW + tipSway * 0.4, tierY + h * 0.03);
      ctx.lineTo(-halfW * 0.25 + tipSway * 0.55, tierY - h * 0.03);
      ctx.closePath();
      ctx.fillStyle = rimColor;
      ctx.globalAlpha = rimAlpha * (0.55 + u * 0.45);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  ctx.restore();
}

export const DragSkyMode: React.FC<ModeProps> = ({
  targetPhi,
  themeVersion = 0,
  onChangeTarget,
  soundEnabled,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const clockRef = useRef<HTMLSpanElement | null>(null);
  const phaseTitleRef = useRef<HTMLSpanElement | null>(null);
  const phaseSubRef = useRef<HTMLSpanElement | null>(null);

  const [autoPlay, setAutoPlay] = useState<boolean>(false);
  const autoPlayRef = useRef(autoPlay);
  useEffect(() => {
    autoPlayRef.current = autoPlay;
  }, [autoPlay]);

  const targetRef = useRef(targetPhi);
  const lastExternalVersionRef = useRef(themeVersion);
  useEffect(() => {
    if (themeVersion !== lastExternalVersionRef.current) {
      lastExternalVersionRef.current = themeVersion;
      if (autoPlayRef.current) {
        autoPlayRef.current = false;
        setAutoPlay(false);
      }
    }
    targetRef.current = targetPhi;
  }, [targetPhi, themeVersion]);

  const springRef = useRef({ value: targetPhi, velocity: 0 });
  const pointerRef = useRef({ nx: 0, ny: 0, targetNx: 0, targetNy: 0, active: false });
  const isDraggingRef = useRef(false);
  const dragMovedRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragStartPhiRef = useRef(targetPhi);
  const lastPointerCommitRef = useRef(0);
  const autoDirRef = useRef(1);

  const stopAuto = () => {
    if (autoPlayRef.current) {
      autoPlayRef.current = false;
      setAutoPlay(false);
    }
  };

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;
    let lastDocPhi = -1;
    let lastDark: boolean | null = null;
    let lastHud = '';

    // Pre-defined multi-range alpine fjord peaks (iconic Norwegian fjord framing)
    const farPeaks: PeakDef[] = [
      { x: 0.14, y: 0.56, leftFoot: -0.04, rightFoot: 0.34, snowLine: 0.44 },
      { x: 0.35, y: 0.62, leftFoot: 0.18, rightFoot: 0.54, snowLine: 0.52 },
      { x: 0.54, y: 0.54, leftFoot: 0.38, rightFoot: 0.72, snowLine: 0.46 },
      { x: 0.76, y: 0.6, leftFoot: 0.56, rightFoot: 0.96, snowLine: 0.48 },
    ];

    const heroPeaks: PeakDef[] = [
      { x: 0.23, y: 0.51, leftFoot: 0.02, rightFoot: 0.44, snowLine: 0.46 },
      { x: 0.44, y: 0.58, leftFoot: 0.25, rightFoot: 0.63, snowLine: 0.54 },
      { x: 0.67, y: 0.47, leftFoot: 0.48, rightFoot: 0.87, snowLine: 0.42 },
    ];

    const nearFlanks: PeakDef[] = [
      { x: 0.06, y: 0.46, leftFoot: -0.14, rightFoot: 0.32, snowLine: 0.26 },
      { x: 0.93, y: 0.44, leftFoot: 0.68, rightFoot: 1.14, snowLine: 0.24 },
    ];

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.04, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const elapsed = Math.max(0, (now - startTime) / 1000);

      if (autoPlayRef.current && !isDraggingRef.current) {
        let nextVal = springRef.current.value + autoDirRef.current * 0.088 * dt;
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
        springRef.current = stepSpring(springRef.current, targetRef.current, dt, {
          ...DEFAULT_SWITCH_SPRING,
          stiffness: 195,
          damping: 24,
        });
      }

      const ptr = pointerRef.current;
      ptr.nx = lerp(ptr.nx, ptr.active ? ptr.targetNx : 0, clamp(dt * 4.8, 0, 1));
      ptr.ny = lerp(ptr.ny, ptr.active ? ptr.targetNy : 0, clamp(dt * 4.8, 0, 1));

      const phi = clamp(springRef.current.value, 0, 1);

      // Sync global studio atmosphere smoothly
      if (Math.abs(phi - lastDocPhi) > 0.0025) {
        const tokens = applyAtmosphereCssVars(document.documentElement, phi, true);
        if (lastDark !== tokens.isDark) {
          document.documentElement.classList.toggle('dark', tokens.isDark);
          lastDark = tokens.isDark;
        }
        lastDocPhi = phi;
      }

      // Update HUD text refs with zero React re-renders
      const phase = describePhase(phi);
      const clockStr = formatClock(phi);
      const hudKey = `${clockStr}|${phase.title}`;
      if (hudKey !== lastHud) {
        if (clockRef.current) clockRef.current.textContent = clockStr;
        if (phaseTitleRef.current) phaseTitleRef.current.textContent = phase.title;
        if (phaseSubRef.current) phaseSubRef.current.textContent = phase.subtitle;
        lastHud = hudKey;
      }

      const canvas = canvasRef.current;
      const stage = stageRef.current;
      if (!canvas || !stage) return;

      const w = stage.clientWidth || 1040;
      const h = stage.clientHeight || 590;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const tw = Math.round(w * dpr);
      const th = Math.round(h * dpr);
      if (canvas.width !== tw || canvas.height !== th) {
        canvas.width = tw;
        canvas.height = th;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const horizonY = h * 0.625;
      const px = -ptr.nx * 14;
      const py = -ptr.ny * 6;

      // Phase weights for continuous physically grounded lighting
      const dayWeight = clamp(1 - phi * 2.15, 0, 1);
      const goldenWeight = Math.exp(-Math.pow((phi - 0.26) / 0.15, 2));
      const duskWeight = Math.exp(-Math.pow((phi - 0.5) / 0.16, 2));
      const moonWeight = smootherstep(clamp((phi - 0.56) / 0.22, 0, 1)) * (1 - smootherstep(clamp((phi - 0.84) / 0.16, 0, 1)) * 0.55);
      const starWeight = smootherstep(clamp((phi - 0.48) / 0.24, 0, 1));
      const auroraWeight = smootherstep(clamp((phi - 0.78) / 0.2, 0, 1));
      const nightWeight = smootherstep(clamp((phi - 0.54) / 0.34, 0, 1));
      const cabinGlow = smootherstep(clamp((phi - 0.33) / 0.24, 0, 1));

      // =========================================================================
      // 1. CONTINUOUS RAYLEIGH / MIE ATMOSPHERIC SKY DOME
      // =========================================================================
      const skyZenith = samplePalette5(
        [
          { r: 38, g: 108, b: 196 }, // Noon
          { r: 46, g: 88, b: 152 },  // Golden
          { r: 44, g: 48, b: 92 },   // Rose Dusk
          { r: 12, g: 22, b: 54 },   // Moonrise
          { r: 5, g: 11, b: 28 },    // Aurora Midnight
        ],
        phi
      );
      const skyMid = samplePalette5(
        [
          { r: 102, g: 172, b: 230 },
          { r: 158, g: 152, b: 178 },
          { r: 146, g: 92, b: 128 },
          { r: 24, g: 44, b: 86 },
          { r: 11, g: 26, b: 52 },
        ],
        phi
      );
      const skyHorizon = samplePalette5(
        [
          { r: 204, g: 232, b: 248 },
          { r: 252, g: 192, b: 122 },
          { r: 246, g: 144, b: 132 },
          { r: 52, g: 82, b: 126 },
          { r: 18, g: 48, b: 68 },
        ],
        phi
      );

      const skyG = ctx.createLinearGradient(0, 0, 0, horizonY);
      skyG.addColorStop(0, rgbToCss(skyZenith));
      skyG.addColorStop(0.56, rgbToCss(skyMid));
      skyG.addColorStop(1, rgbToCss(skyHorizon));
      ctx.fillStyle = skyG;
      ctx.fillRect(0, 0, w, horizonY + 2);

      // Belt of Venus / Golden Horizon Band glow
      if (goldenWeight + duskWeight > 0.04) {
        const glowX = w * lerp(0.32, 0.44, phi * 2) + px * 0.2;
        const glowY = horizonY * lerp(0.76, 0.92, phi * 2);
        const hGlow = ctx.createRadialGradient(glowX, glowY, 10, glowX, glowY, w * 0.62);
        const glowRgb = lerpRgb({ r: 255, g: 214, b: 128 }, { r: 255, g: 124, b: 138 }, duskWeight / Math.max(0.01, goldenWeight + duskWeight));
        hGlow.addColorStop(0, rgbToCss(glowRgb, 0.56 * clamp(goldenWeight + duskWeight, 0, 1)));
        hGlow.addColorStop(0.45, rgbToCss(glowRgb, 0.22 * clamp(goldenWeight + duskWeight, 0, 1)));
        hGlow.addColorStop(1, rgbToCss(glowRgb, 0));
        ctx.fillStyle = hGlow;
        ctx.fillRect(0, 0, w, horizonY);
      }

      // =========================================================================
      // 2. MILKY WAY, 240 TWINKLING STARS & SHOOTING STAR (Dusk -> Midnight)
      // =========================================================================
      if (starWeight > 0.02) {
        ctx.save();
        // Subtle diagonal Milky Way galactic dust ribbon
        if (auroraWeight > 0.05 || moonWeight > 0.2) {
          ctx.save();
          ctx.translate(w * 0.52, horizonY * 0.34);
          ctx.rotate(-0.46);
          const mwG = ctx.createRadialGradient(0, 0, 10, 0, 0, w * 0.42);
          mwG.addColorStop(0, `rgba(176, 206, 255, ${(0.12 * starWeight).toFixed(3)})`);
          mwG.addColorStop(0.45, `rgba(138, 166, 232, ${(0.055 * starWeight).toFixed(3)})`);
          mwG.addColorStop(1, 'rgba(138, 166, 232, 0)');
          ctx.scale(1.6, 0.32);
          ctx.fillStyle = mwG;
          ctx.beginPath();
          ctx.arc(0, 0, w * 0.42, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        for (let i = 0; i < STARS.length; i++) {
          const st = STARS[i];
          const sx = st.x * w + px * 0.14;
          const sy = st.y * h + py * 0.1;
          const tw = 0.45 + 0.55 * Math.sin(elapsed * st.speed + st.phase);
          const a = starWeight * tw * (st.bright ? 0.96 : 0.72);
          ctx.fillStyle = `rgba(${st.color[0]}, ${st.color[1]}, ${st.color[2]}, ${a.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, st.r, 0, Math.PI * 2);
          ctx.fill();

          // Delicate 4-point diffraction cross on brightest stars
          if (st.bright && a > 0.48) {
            ctx.strokeStyle = `rgba(${st.color[0]}, ${st.color[1]}, ${st.color[2]}, ${(a * 0.42).toFixed(3)})`;
            ctx.lineWidth = 0.7;
            const arm = st.r * 3.8;
            ctx.beginPath();
            ctx.moveTo(sx - arm, sy);
            ctx.lineTo(sx + arm, sy);
            ctx.moveTo(sx, sy - arm);
            ctx.lineTo(sx, sy + arm);
            ctx.stroke();
          }
        }

        // Occasional delicate shooting star gliding across polar sky
        const meteorCycle = elapsed % 9.5;
        if (meteorCycle < 0.75 && starWeight > 0.45) {
          const mT = meteorCycle / 0.75;
          const mx = lerp(w * 0.74, w * 0.52, mT);
          const my = lerp(h * 0.08, h * 0.25, mT);
          const tail = 58 * Math.sin(mT * Math.PI);
          const mFade = Math.sin(mT * Math.PI) * starWeight;
          const mg = ctx.createLinearGradient(mx, my, mx + tail * 0.92, my - tail * 0.65);
          mg.addColorStop(0, `rgba(255, 255, 255, ${(0.95 * mFade).toFixed(3)})`);
          mg.addColorStop(0.35, `rgba(176, 232, 255, ${(0.48 * mFade).toFixed(3)})`);
          mg.addColorStop(1, 'rgba(176, 232, 255, 0)');
          ctx.strokeStyle = mg;
          ctx.lineWidth = 1.6;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(mx, my);
          ctx.lineTo(mx + tail * 0.92, my - tail * 0.65);
          ctx.stroke();
        }
        ctx.restore();
      }

      // =========================================================================
      // 3. VOLUMETRIC SILK POLAR AURORA BOREALIS CURTAINS (phi > 0.76)
      // =========================================================================
      if (auroraWeight > 0.015) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';

        // Soft wide atmospheric aurora glow canopy behind the ribbons
        const canopyG = ctx.createRadialGradient(
          w * 0.52 + px * 0.2,
          h * 0.2,
          12,
          w * 0.52 + px * 0.2,
          h * 0.24,
          w * 0.52
        );
        canopyG.addColorStop(0, `rgba(42, 240, 184, ${(0.22 * auroraWeight).toFixed(3)})`);
        canopyG.addColorStop(0.45, `rgba(74, 168, 246, ${(0.12 * auroraWeight).toFixed(3)})`);
        canopyG.addColorStop(0.8, `rgba(148, 86, 244, ${(0.07 * auroraWeight).toFixed(3)})`);
        canopyG.addColorStop(1, 'rgba(148, 86, 244, 0)');
        ctx.fillStyle = canopyG;
        ctx.fillRect(0, 0, w, horizonY);

        // 3 continuous feathered silk aurora curtains (soft radial ellipses + glowing bottom ribbon spine)
        for (let ribbon = 0; ribbon < 3; ribbon++) {
          const baseY = h * (0.17 + ribbon * 0.068);
          const curtainH = h * (0.21 - ribbon * 0.024);
          const steps = 64;

          // Build continuous wave spine for this curtain
          const spine: Array<{ x: number; y: number; amp: number }> = [];
          for (let s = 0; s < steps; s++) {
            const u = s / (steps - 1);
            const x = w * lerp(0.05, 0.95, u) + px * (0.22 + ribbon * 0.04);
            const wave =
              Math.sin(u * 4.8 + elapsed * (0.38 + ribbon * 0.11) + ribbon * 2.1) * 28 +
              Math.cos(u * 8.4 - elapsed * 0.55 + ribbon * 1.4) * 11;
            const fold =
              Math.pow(0.5 + 0.5 * Math.sin(u * 9.2 + elapsed * 0.72 + ribbon * 1.8), 1.35) *
              Math.sin(u * Math.PI);
            spine.push({ x, y: baseY + wave, amp: fold });
          }

          // Feathered vertical-oval plasma puffs (zero rectangular box seams!)
          for (let s = 0; s < steps; s += 2) {
            const pt = spine[s];
            const a = auroraWeight * (0.045 + 0.11 * pt.amp);
            if (a < 0.008) continue;
            const rx = w * 0.046;
            const ry = curtainH * (0.72 + 0.34 * pt.amp);
            ctx.save();
            ctx.translate(pt.x, pt.y - ry * 0.12);
            ctx.scale(1, ry / Math.max(1, rx));
            const pg = ctx.createRadialGradient(0, rx * 0.25, rx * 0.05, 0, 0, rx);
            if (ribbon === 0) {
              pg.addColorStop(0, `rgba(42, 246, 186, ${(a * 1.35).toFixed(3)})`);
              pg.addColorStop(0.42, `rgba(48, 212, 226, ${(a * 0.78).toFixed(3)})`);
              pg.addColorStop(0.75, `rgba(156, 92, 248, ${(a * 0.42).toFixed(3)})`);
              pg.addColorStop(1, 'rgba(156, 92, 248, 0)');
            } else if (ribbon === 1) {
              pg.addColorStop(0, `rgba(52, 242, 174, ${(a * 1.15).toFixed(3)})`);
              pg.addColorStop(0.5, `rgba(56, 189, 248, ${(a * 0.65).toFixed(3)})`);
              pg.addColorStop(1, 'rgba(56, 189, 248, 0)');
            } else {
              pg.addColorStop(0, `rgba(98, 240, 214, ${(a * 0.92).toFixed(3)})`);
              pg.addColorStop(0.52, `rgba(176, 114, 252, ${(a * 0.48).toFixed(3)})`);
              pg.addColorStop(1, 'rgba(176, 114, 252, 0)');
            }
            ctx.fillStyle = pg;
            ctx.beginPath();
            ctx.arc(0, 0, rx, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          // Delicate luminous lower curtain edge ribbon (signature physics of polar aurora!)
          ctx.beginPath();
          for (let s = 0; s < spine.length; s++) {
            const p = spine[s];
            const ey = p.y + curtainH * 0.34;
            if (s === 0) ctx.moveTo(p.x, ey);
            else ctx.lineTo(p.x, ey);
          }
          const edgeG = ctx.createLinearGradient(w * 0.08, 0, w * 0.92, 0);
          edgeG.addColorStop(0, 'rgba(52, 246, 184, 0)');
          edgeG.addColorStop(0.25, `rgba(74, 248, 196, ${(0.34 * auroraWeight).toFixed(3)})`);
          edgeG.addColorStop(0.55, `rgba(96, 232, 255, ${(0.42 * auroraWeight).toFixed(3)})`);
          edgeG.addColorStop(0.82, `rgba(176, 128, 255, ${(0.26 * auroraWeight).toFixed(3)})`);
          edgeG.addColorStop(1, 'rgba(176, 128, 255, 0)');
          ctx.strokeStyle = edgeG;
          ctx.lineWidth = ribbon === 0 ? 4.5 : 2.8;
          ctx.lineCap = 'round';
          ctx.stroke();
        }
        ctx.restore();
      }

      // =========================================================================
      // 4. CELESTIAL BODIES: HIGH-ALTITUDE SUN + PHOTOGRAPHIC CRATERED FULL MOON
      // =========================================================================
      // Solar arc (visible Noon -> Rose Dusk; cleanly clear of the top-left HUD badge!)
      const sunAlpha = clamp(1 - smootherstep(clamp((phi - 0.36) / 0.18, 0, 1)), 0, 1);
      const sunX = w * lerp(0.41, 0.51, clamp(phi / 0.52, 0, 1)) + px * 0.22;
      const sunY = h * lerp(0.15, 0.49, smootherstep(clamp(phi / 0.52, 0, 1))) + py * 0.15;

      if (sunAlpha > 0.02) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const sunCoreRgb = lerpRgb({ r: 255, g: 253, b: 242 }, { r: 255, g: 186, b: 108 }, clamp(phi * 2.2, 0, 1));
        const sunHaloR = lerp(120, 220, goldenWeight);
        const sunHalo = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, sunHaloR);
        sunHalo.addColorStop(0, `rgba(255, 255, 248, ${(0.95 * sunAlpha).toFixed(3)})`);
        sunHalo.addColorStop(0.16, rgbToCss(sunCoreRgb, 0.62 * sunAlpha));
        sunHalo.addColorStop(0.48, rgbToCss(sunCoreRgb, 0.18 * sunAlpha));
        sunHalo.addColorStop(1, rgbToCss(sunCoreRgb, 0));
        ctx.fillStyle = sunHalo;
        ctx.beginPath();
        ctx.arc(sunX, sunY, sunHaloR, 0, Math.PI * 2);
        ctx.fill();

        // Crisp solar disc
        const discR = lerp(17, 24, goldenWeight);
        ctx.fillStyle = `rgba(255, 254, 246, ${(0.96 * sunAlpha).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sunX, sunY, discR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Photographic Full Moon with Maria Craters & Atmospheric Ice-Halo (Moonrise -> Aurora)
      const moonRiseT = smootherstep(clamp((phi - 0.56) / 0.24, 0, 1));
      const moonX = w * lerp(0.41, 0.36, smootherstep(clamp((phi - 0.56) / 0.44, 0, 1))) + px * 0.2;
      const moonY = h * lerp(0.52, 0.24, moonRiseT) + py * 0.14;
      const moonR = Math.min(w, h) * lerp(0.072, 0.056, smootherstep(clamp((phi - 0.76) / 0.24, 0, 1)));

      if (moonWeight > 0.02) {
        ctx.save();
        // Soft natural atmospheric lunar glow (zero hard outer circle ring)
        ctx.globalCompositeOperation = 'screen';
        const mHalo = ctx.createRadialGradient(moonX, moonY, moonR * 0.65, moonX, moonY, moonR * 3.8);
        mHalo.addColorStop(0, `rgba(232, 242, 255, ${(0.52 * moonWeight).toFixed(3)})`);
        mHalo.addColorStop(0.28, `rgba(176, 206, 248, ${(0.22 * moonWeight).toFixed(3)})`);
        mHalo.addColorStop(0.62, `rgba(128, 168, 232, ${(0.06 * moonWeight).toFixed(3)})`);
        mHalo.addColorStop(1, 'rgba(128, 168, 232, 0)');
        ctx.fillStyle = mHalo;
        ctx.beginPath();
        ctx.arc(moonX, moonY, moonR * 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Detailed cratered lunar disc (clipped sphere with realistic maria shading & limb darkening)
        ctx.save();
        ctx.globalAlpha = clamp(moonWeight * 1.15, 0, 1);
        ctx.beginPath();
        ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
        ctx.clip();

        // Base sunlit regolith sphere with soft spherical limb darkening
        const mBodyG = ctx.createRadialGradient(
          moonX - moonR * 0.26,
          moonY - moonR * 0.24,
          moonR * 0.08,
          moonX,
          moonY,
          moonR * 1.05
        );
        mBodyG.addColorStop(0, '#FDFDF9');
        mBodyG.addColorStop(0.58, '#E6E9F0');
        mBodyG.addColorStop(0.88, '#BCC4D4');
        mBodyG.addColorStop(1, '#8E99AF');
        ctx.fillStyle = mBodyG;
        ctx.fillRect(moonX - moonR, moonY - moonR, moonR * 2, moonR * 2);

        // Authentic Lunar Maria basins (Mare Imbrium, Serenitatis, Tranquillitatis, Oceanus Procellarum)
        const maria: Array<[number, number, number, number, number, number]> = [
          [-0.24, -0.22, 0.36, 0.28, -0.2, 0.24],
          [0.18, -0.18, 0.26, 0.22, 0.3, 0.22],
          [0.32, 0.06, 0.24, 0.19, 0.1, 0.26],
          [-0.36, 0.12, 0.28, 0.32, 0.4, 0.2],
          [0.08, 0.24, 0.21, 0.15, -0.3, 0.18],
          [-0.08, -0.02, 0.18, 0.14, 0.15, 0.15],
        ];
        for (let m = 0; m < maria.length; m++) {
          const [dx, dy, rx, ry, rot, op] = maria[m];
          const mx = moonX + dx * moonR;
          const my = moonY + dy * moonR;
          ctx.save();
          ctx.translate(mx, my);
          ctx.rotate(rot);
          const mg = ctx.createRadialGradient(0, 0, 1, 0, 0, rx * moonR);
          mg.addColorStop(0, `rgba(92, 102, 124, ${op})`);
          mg.addColorStop(0.7, `rgba(112, 122, 144, ${op * 0.55})`);
          mg.addColorStop(1, 'rgba(112, 122, 144, 0)');
          ctx.scale(1, ry / rx);
          ctx.fillStyle = mg;
          ctx.beginPath();
          ctx.arc(0, 0, rx * moonR, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Bright Tycho crater highland glint near southern pole
        const tychoG = ctx.createRadialGradient(
          moonX - moonR * 0.06,
          moonY + moonR * 0.52,
          0.5,
          moonX - moonR * 0.06,
          moonY + moonR * 0.52,
          moonR * 0.18
        );
        tychoG.addColorStop(0, 'rgba(255, 255, 255, 0.55)');
        tychoG.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = tychoG;
        ctx.beginPath();
        ctx.arc(moonX - moonR * 0.06, moonY + moonR * 0.52, moonR * 0.18, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // =========================================================================
      // 5. SCULPTED VOLUMETRIC RIM-LIT CLOUDS (Cirrus + Painterly Cumulus Decks)
      // =========================================================================
      const cloudTopRgb = samplePalette5(
        [
          { r: 255, g: 255, b: 255 },
          { r: 255, g: 232, b: 196 },
          { r: 252, g: 174, b: 162 },
          { r: 122, g: 146, b: 186 },
          { r: 44, g: 76, b: 96 },
        ],
        phi
      );
      const cloudBaseRgb = samplePalette5(
        [
          { r: 176, g: 202, b: 226 },
          { r: 166, g: 138, b: 158 },
          { r: 96, g: 64, b: 98 },
          { r: 28, g: 44, b: 78 },
          { r: 14, g: 26, b: 48 },
        ],
        phi
      );
      const cloudUnderGlowRgb = lerpRgb({ r: 255, g: 192, b: 112 }, { r: 255, g: 114, b: 126 }, duskWeight / Math.max(0.01, goldenWeight + duskWeight));
      const cloudAlphaGlobal = lerp(0.86, 0.42, auroraWeight);

      for (let c = 0; c < CLOUDS.length; c++) {
        const cl = CLOUDS[c];
        const driftX = ((cl.baseX + elapsed * cl.speed) % 1.38) - 0.19;
        const cx = driftX * w + px * (0.28 + cl.layer * 0.14);
        const cy = cl.yFrac * h + py * (0.14 + cl.layer * 0.08);
        const cw = cl.scaleX * w;
        const ch = cl.scaleY * h;
        const layerAlpha = cl.layer === 0 ? 0.52 : cl.layer === 1 ? 0.82 : 0.62;

        for (let p = 0; p < cl.puffs.length; p++) {
          const pf = cl.puffs[p];
          const pfx = cx + pf.dx * cw;
          const pfy = cy + pf.dy * ch;
          const prx = pf.rx * cw;
          const pry = pf.ry * ch;

          // Shadowed soft volumetric underside puff
          ctx.save();
          ctx.translate(pfx, pfy + pry * 0.18);
          ctx.scale(1, pry / Math.max(1, prx));
          const baseG = ctx.createRadialGradient(0, 0, prx * 0.06, 0, 0, prx);
          baseG.addColorStop(0, rgbToCss(cloudBaseRgb, layerAlpha * cloudAlphaGlobal * 0.72));
          baseG.addColorStop(0.58, rgbToCss(cloudBaseRgb, layerAlpha * cloudAlphaGlobal * 0.34));
          baseG.addColorStop(1, rgbToCss(cloudBaseRgb, 0));
          ctx.fillStyle = baseG;
          ctx.beginPath();
          ctx.arc(0, 0, prx, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          // Sunlit / rim-lit volumetric upper puff
          ctx.save();
          ctx.translate(pfx - prx * 0.08, pfy - pry * 0.1);
          ctx.scale(1, (pry * 0.9) / Math.max(1, prx));
          const topG = ctx.createRadialGradient(-prx * 0.14, -prx * 0.14, prx * 0.04, 0, 0, prx * 0.94);
          topG.addColorStop(0, rgbToCss(cloudTopRgb, layerAlpha * cloudAlphaGlobal * 0.92));
          topG.addColorStop(0.54, rgbToCss(cloudTopRgb, layerAlpha * cloudAlphaGlobal * 0.44));
          topG.addColorStop(1, rgbToCss(cloudTopRgb, 0));
          ctx.fillStyle = topG;
          ctx.beginPath();
          ctx.arc(0, 0, prx * 0.94, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          // Golden Hour / Rose Dusk glowing cloud underside rim
          if (goldenWeight + duskWeight > 0.08 && cl.layer > 0) {
            ctx.save();
            ctx.globalCompositeOperation = 'screen';
            ctx.translate(pfx, pfy + pry * 0.34);
            ctx.scale(1, (pry * 0.44) / Math.max(1, prx));
            const rimG = ctx.createRadialGradient(0, 0, prx * 0.05, 0, 0, prx * 0.82);
            const ra = clamp(goldenWeight + duskWeight, 0, 1) * 0.46;
            rimG.addColorStop(0, rgbToCss(cloudUnderGlowRgb, ra));
            rimG.addColorStop(1, rgbToCss(cloudUnderGlowRgb, 0));
            ctx.fillStyle = rimG;
            ctx.beginPath();
            ctx.arc(0, 0, prx * 0.82, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
      }

      // =========================================================================
      // 6. 6-LAYER ATMOSPHERIC ALPINE FJORD MOUNTAINS + VALLEY GLACIER MIST
      // =========================================================================
      const mistRgb = samplePalette5(
        [
          { r: 194, g: 222, b: 238 },
          { r: 238, g: 186, b: 144 },
          { r: 198, g: 126, b: 138 },
          { r: 52, g: 76, b: 112 },
          { r: 22, g: 56, b: 74 },
        ],
        phi
      );

      // Layer 6A: Far Atmospheric Glacier Range
      const farLit = samplePalette5(
        [
          { r: 138, g: 168, b: 198 },
          { r: 166, g: 134, b: 146 },
          { r: 148, g: 94, b: 118 },
          { r: 42, g: 62, b: 96 },
          { r: 22, g: 44, b: 68 },
        ],
        phi
      );
      const farShadow = samplePalette5(
        [
          { r: 96, g: 128, b: 164 },
          { r: 102, g: 92, b: 122 },
          { r: 74, g: 58, b: 92 },
          { r: 24, g: 38, b: 68 },
          { r: 13, g: 26, b: 46 },
        ],
        phi
      );
      const snowLit = samplePalette5(
        [
          { r: 246, g: 251, b: 255 },
          { r: 255, g: 224, b: 176 },
          { r: 252, g: 164, b: 158 }, // Authentic Rose Dusk Alpenglow on snow peaks!
          { r: 178, g: 204, b: 236 }, // Moonlit silver snow!
          { r: 116, g: 188, b: 192 }, // Aurora-tinted snow!
        ],
        phi
      );
      const snowShadow = samplePalette5(
        [
          { r: 164, g: 194, b: 224 },
          { r: 156, g: 142, b: 174 },
          { r: 112, g: 88, b: 132 },
          { r: 68, g: 92, b: 134 },
          { r: 34, g: 62, b: 94 },
        ],
        phi
      );

      drawMountainMassif(
        ctx,
        w,
        horizonY,
        farPeaks,
        farLit,
        farShadow,
        lerpRgb(snowLit, mistRgb, 0.28),
        lerpRgb(snowShadow, mistRgb, 0.34),
        mistRgb,
        0.58,
        auroraWeight,
        px * 0.32
      );

      // Soft glacial valley mist separating far peaks from hero massif
      const valleyMist1 = ctx.createLinearGradient(0, horizonY * 0.68, 0, horizonY);
      valleyMist1.addColorStop(0, rgbToCss(mistRgb, 0));
      valleyMist1.addColorStop(1, rgbToCss(mistRgb, lerp(0.42, 0.24, nightWeight)));
      ctx.fillStyle = valleyMist1;
      ctx.fillRect(0, horizonY * 0.68, w, horizonY * 0.34);

      // Layer 6B: Hero Central Alpine Massif (Sharp Faceted Granite + Alpenglow Snow)
      const heroLit = samplePalette5(
        [
          { r: 108, g: 132, b: 156 },
          { r: 142, g: 104, b: 108 },
          { r: 124, g: 72, b: 94 },
          { r: 34, g: 52, b: 84 },
          { r: 17, g: 36, b: 56 },
        ],
        phi
      );
      const heroShadow = samplePalette5(
        [
          { r: 64, g: 88, b: 118 },
          { r: 66, g: 60, b: 88 },
          { r: 46, g: 38, b: 68 },
          { r: 16, g: 26, b: 50 },
          { r: 9, g: 18, b: 34 },
        ],
        phi
      );

      drawMountainMassif(
        ctx,
        w,
        horizonY,
        heroPeaks,
        heroLit,
        heroShadow,
        snowLit,
        snowShadow,
        mistRgb,
        0.38,
        auroraWeight,
        px * 0.56
      );

      // Golden Hour Soft Atmospheric Crepuscular Light Shafts (smooth bell-curve fade, zero hard edges!)
      if (goldenWeight > 0.04) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';

        // Warm golden atmospheric scatter halo softly wrapping the sun behind the alpine ridge
        const sunScatterR = Math.min(w, h) * 0.46;
        const scatterG = ctx.createRadialGradient(sunX, sunY, 12, sunX, sunY, sunScatterR);
        scatterG.addColorStop(0, `rgba(255, 232, 174, ${(0.22 * goldenWeight).toFixed(3)})`);
        scatterG.addColorStop(0.38, `rgba(255, 198, 122, ${(0.11 * goldenWeight).toFixed(3)})`);
        scatterG.addColorStop(0.75, `rgba(248, 168, 98, ${(0.035 * goldenWeight).toFixed(3)})`);
        scatterG.addColorStop(1, 'rgba(248, 168, 98, 0)');
        ctx.fillStyle = scatterG;
        ctx.beginPath();
        ctx.arc(sunX, sunY, sunScatterR, 0, Math.PI * 2);
        ctx.fill();

        // Five ultra-soft, feathered crepuscular shafts fanning radially from sun center (0 -> peak -> 0)
        const shaftAngles = [0.22, 0.44, 0.68, 0.92, 1.18];
        for (let i = 0; i < shaftAngles.length; i++) {
          const ang = shaftAngles[i] + Math.sin(elapsed * 0.22 + i * 1.4) * 0.014;
          const totalLen = h * (0.48 + (i % 3) * 0.08);
          const steps = 7;
          ctx.save();
          ctx.translate(sunX, sunY);
          ctx.rotate(ang);
          for (let s = 0; s < steps; s++) {
            const u = (s + 0.5) / steps;
            // Smooth bell envelope: 0 at sun center (zero flat line!), softly peaking through valley saddles, 0 at fjord
            const env = Math.pow(Math.sin(u * Math.PI), 1.5) * (1 - u * 0.35);
            const alpha = 0.058 * goldenWeight * env * (i === 1 || i === 2 ? 1.15 : 0.82);
            if (alpha <= 0.002) continue;
            const dist = u * totalLen;
            const rx = totalLen * 0.24;
            const ry = lerp(18, 54, u);
            const g = ctx.createRadialGradient(dist, 0, 1, dist, 0, ry);
            g.addColorStop(0, `rgba(255, 224, 154, ${alpha.toFixed(3)})`);
            g.addColorStop(0.55, `rgba(255, 190, 114, ${(alpha * 0.42).toFixed(3)})`);
            g.addColorStop(1, 'rgba(255, 178, 102, 0)');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.ellipse(dist, 0, rx, ry, 0, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
        ctx.restore();
      }

      // Layer 6C: Near Flanking Fjord Walls
      const nearLit = samplePalette5(
        [
          { r: 68, g: 96, b: 92 },
          { r: 84, g: 72, b: 68 },
          { r: 62, g: 44, b: 62 },
          { r: 22, g: 38, b: 56 },
          { r: 12, g: 28, b: 40 },
        ],
        phi
      );
      const nearShadow = samplePalette5(
        [
          { r: 36, g: 58, b: 66 },
          { r: 42, g: 40, b: 54 },
          { r: 30, g: 26, b: 46 },
          { r: 12, g: 20, b: 36 },
          { r: 7, g: 14, b: 25 },
        ],
        phi
      );

      drawMountainMassif(
        ctx,
        w,
        horizonY + 4,
        nearFlanks,
        nearLit,
        nearShadow,
        lerpRgb(snowLit, nearLit, 0.25),
        lerpRgb(snowShadow, nearShadow, 0.3),
        mistRgb,
        0.18,
        auroraWeight,
        px * 0.78
      );

      // =========================================================================
      // 7. NATURALISTIC MIRROR FJORD WATER (True Sky, Peak, Aurora & Light Reflections)
      // =========================================================================
      const waterTopRgb = samplePalette5(
        [
          { r: 42, g: 134, b: 158 }, // Crystal glacial turquoise
          { r: 124, g: 112, b: 116 },
          { r: 116, g: 78, b: 104 },
          { r: 24, g: 46, b: 78 },
          { r: 12, g: 36, b: 52 },
        ],
        phi
      );
      const waterMidRgb = samplePalette5(
        [
          { r: 18, g: 88, b: 112 },
          { r: 58, g: 64, b: 84 },
          { r: 48, g: 40, b: 68 },
          { r: 14, g: 28, b: 52 },
          { r: 7, g: 20, b: 34 },
        ],
        phi
      );
      const waterDeepRgb = samplePalette5(
        [
          { r: 9, g: 48, b: 66 },
          { r: 24, g: 32, b: 48 },
          { r: 20, g: 18, b: 36 },
          { r: 7, g: 14, b: 28 },
          { r: 4, g: 10, b: 18 },
        ],
        phi
      );

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, horizonY, w, h - horizonY);
      ctx.clip();

      const waterG = ctx.createLinearGradient(0, horizonY, 0, h);
      waterG.addColorStop(0, rgbToCss(waterTopRgb));
      waterG.addColorStop(0.45, rgbToCss(waterMidRgb));
      waterG.addColorStop(1, rgbToCss(waterDeepRgb));
      ctx.fillStyle = waterG;
      ctx.fillRect(0, horizonY, w, h - horizonY);

      // Inverted mirrored alpine massif shadows cast into the calm fjord surface
      ctx.save();
      ctx.translate(0, horizonY * 2);
      ctx.scale(1, -0.54);
      ctx.globalAlpha = lerp(0.3, 0.44, nightWeight);
      drawMountainMassif(
        ctx,
        w,
        horizonY,
        heroPeaks,
        lerpRgb(heroLit, waterMidRgb, 0.38),
        lerpRgb(heroShadow, waterDeepRgb, 0.46),
        lerpRgb(snowLit, waterTopRgb, 0.34),
        lerpRgb(snowShadow, waterMidRgb, 0.44),
        waterTopRgb,
        0.22,
        auroraWeight,
        px * 0.56
      );
      ctx.restore();

      // Smooth deep-fjord water depth veil so mirrored mountain peaks dissolve naturally near bottom edge
      const depthFadeG = ctx.createLinearGradient(0, horizonY + (h - horizonY) * 0.34, 0, h);
      depthFadeG.addColorStop(0, rgbToCss(waterMidRgb, 0));
      depthFadeG.addColorStop(0.58, rgbToCss(waterDeepRgb, 0.62));
      depthFadeG.addColorStop(1, rgbToCss(waterDeepRgb, 0.96));
      ctx.fillStyle = depthFadeG;
      ctx.fillRect(0, horizonY, w, h - horizonY);

      // Silky Rippling Emerald / Cyan / Violet Aurora Reflection dancing organically across fjord swells!
      if (auroraWeight > 0.02) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';

        // Wide feathered radial aurora sheen floating softly on the dark mirror water
        const waterSheenPositions = [
          { xf: 0.34, yf: 0.24, r: w * 0.26, c0: '42, 242, 184', c1: '56, 189, 248', a: 0.22 },
          { xf: 0.58, yf: 0.32, r: w * 0.28, c0: '52, 234, 206', c1: '156, 92, 248', a: 0.19 },
          { xf: 0.74, yf: 0.22, r: w * 0.22, c0: '56, 189, 248', c1: '168, 85, 247', a: 0.14 },
        ];
        for (let p = 0; p < waterSheenPositions.length; p++) {
          const sp = waterSheenPositions[p];
          const sx = w * sp.xf + Math.sin(elapsed * 0.5 + p * 2) * 18 + px * 0.25;
          const sy = horizonY + (h - horizonY) * sp.yf;
          ctx.save();
          ctx.translate(sx, sy);
          ctx.scale(1.45, 0.42);
          const sg = ctx.createRadialGradient(0, 0, 8, 0, 0, sp.r);
          sg.addColorStop(0, `rgba(${sp.c0}, ${(sp.a * auroraWeight).toFixed(3)})`);
          sg.addColorStop(0.55, `rgba(${sp.c1}, ${(sp.a * 0.48 * auroraWeight).toFixed(3)})`);
          sg.addColorStop(1, `rgba(${sp.c1}, 0)`);
          ctx.fillStyle = sg;
          ctx.beginPath();
          ctx.arc(0, 0, sp.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Delicate horizontal aurora water ripple bands (perspective-foreshortened, zero blocky vertical bars!)
        for (let row = 0; row < 24; row++) {
          const v = row / 23;
          const ry = horizonY + 8 + Math.pow(v, 1.38) * (h - horizonY - 26);
          const sway = Math.sin(elapsed * 1.1 + row * 0.85) * (16 + v * 22);
          const cx = w * (0.26 + ((row * 37) % 52) / 100) + sway + px * 0.28;
          const halfW = lerp(52, 168, v) * (0.7 + 0.3 * Math.sin(elapsed * 0.8 + row * 1.7));
          const bandH = lerp(1.8, 4.4, v);
          const pulse = 0.55 + 0.45 * Math.sin(elapsed * 1.6 + row * 1.3);
          const a = auroraWeight * pulse * lerp(0.26, 0.06, v);
          const col = row % 3 === 0 ? '45, 244, 186' : row % 3 === 1 ? '64, 208, 248' : '164, 108, 250';
          const bg = ctx.createLinearGradient(cx - halfW, ry, cx + halfW, ry);
          bg.addColorStop(0, `rgba(${col}, 0)`);
          bg.addColorStop(0.5, `rgba(${col}, ${a.toFixed(3)})`);
          bg.addColorStop(1, `rgba(${col}, 0)`);
          ctx.fillStyle = bg;
          ctx.fillRect(cx - halfW, ry, halfW * 2, bandH);
        }
        ctx.restore();
      }

      // Shimmering Solar / Lunar Glitter Path across the water swells!
      const glitterX = sunAlpha > 0.2 ? sunX : moonWeight > 0.1 ? moonX : w * 0.44 + px * 0.2;
      const glitterStrength = Math.max(
        dayWeight * 0.55 + goldenWeight * 0.95 + duskWeight * 0.8,
        moonWeight * 0.92
      );
      if (glitterStrength > 0.05) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const gColor: RGB =
          moonWeight > 0.35
            ? { r: 222, g: 236, b: 255 }
            : duskWeight > 0.35
              ? { r: 255, g: 176, b: 148 }
              : { r: 255, g: 240, b: 186 };
        const strips = 36;
        for (let s = 0; s < strips; s++) {
          const v = s / (strips - 1); // 0 = near horizon, 1 = foreground
          const y = horizonY + 4 + Math.pow(v, 1.55) * (h - horizonY - 10);
          const spreadW = lerp(18, 128, Math.pow(v, 1.15));
          const drift = Math.sin(elapsed * (1.8 + (s % 5) * 0.35) + s * 1.9) * (6 + v * 14);
          const stripH = lerp(1.1, 3.4, v);
          const pulse = 0.45 + 0.55 * Math.sin(elapsed * 2.6 + s * 2.7);
          const a = glitterStrength * pulse * lerp(0.55, 0.18, v);
          const sg = ctx.createLinearGradient(glitterX + drift - spreadW, y, glitterX + drift + spreadW, y);
          sg.addColorStop(0, rgbToCss(gColor, 0));
          sg.addColorStop(0.5, rgbToCss(gColor, a));
          sg.addColorStop(1, rgbToCss(gColor, 0));
          ctx.fillStyle = sg;
          ctx.fillRect(glitterX + drift - spreadW, y, spreadW * 2, stripH);
        }
        ctx.restore();
      }

      // Perspective-foreshortened subtle horizontal fjord wind ripples across the whole lake
      ctx.save();
      const ripColor = lerpRgb(skyHorizon, { r: 255, g: 255, b: 255 }, 0.3);
      for (let row = 0; row < 28; row++) {
        const v = row / 27;
        const ry = horizonY + 5 + Math.pow(v, 1.68) * (h - horizonY - 8);
        const segW = lerp(34, 150, v);
        const phase = (seeded(row * 17 + 3) + elapsed * (0.012 + v * 0.018) * (row % 2 === 0 ? 1 : -0.7)) % 1.25;
        const rx = (phase - 0.12) * w;
        const a = lerp(0.08, 0.18, v) * (0.65 + 0.35 * Math.sin(elapsed * 1.4 + row));
        ctx.strokeStyle = rgbToCss(ripColor, a);
        ctx.lineWidth = lerp(0.7, 1.7, v);
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx + segW, ry);
        ctx.stroke();
      }
      ctx.restore();

      ctx.restore(); // End water clip

      // =========================================================================
      // 8. CLASSIC WOODEN SCANDINAVIAN SAILBOAT (Center-Left Fjord + Water Reflection)
      // =========================================================================
      const boatX = w * 0.365 + px * 0.72 + Math.sin(elapsed * 0.35) * 5;
      const boatY = horizonY + (h - horizonY) * 0.25 + Math.sin(elapsed * 1.45) * 1.8;
      const boatTilt = Math.sin(elapsed * 1.15) * 0.022;
      const boatScale = Math.min(w, h) / 620;

      const drawSailboat = (isReflection: boolean) => {
        ctx.save();
        ctx.translate(boatX, boatY);
        if (isReflection) {
          ctx.scale(boatScale, -boatScale * 0.62);
          ctx.globalAlpha = lerp(0.32, 0.24, nightWeight);
        } else {
          ctx.scale(boatScale, boatScale);
        }
        ctx.rotate(boatTilt);

        // Warm sunlit / dusk-tinted / moonlit canvas sails
        const sailLit = samplePalette5(
          [
            { r: 252, g: 249, b: 242 },
            { r: 255, g: 222, b: 174 },
            { r: 242, g: 164, b: 158 },
            { r: 126, g: 152, b: 192 },
            { r: 62, g: 102, b: 124 },
          ],
          phi
        );
        const sailShade = samplePalette5(
          [
            { r: 204, g: 214, b: 224 },
            { r: 194, g: 152, b: 138 },
            { r: 144, g: 92, b: 112 },
            { r: 58, g: 78, b: 112 },
            { r: 28, g: 48, b: 68 },
          ],
          phi
        );

        // Mainsail (billowing gentle curve)
        const mainG = ctx.createLinearGradient(-4, -84, 42, -16);
        mainG.addColorStop(0, rgbToCss(sailLit));
        mainG.addColorStop(1, rgbToCss(sailShade));
        ctx.fillStyle = mainG;
        ctx.beginPath();
        ctx.moveTo(2, -92);
        ctx.quadraticCurveTo(32, -52, 46, -15);
        ctx.quadraticCurveTo(22, -17, 2, -14);
        ctx.closePath();
        ctx.fill();

        // Foresail / Jib
        const jibG = ctx.createLinearGradient(-34, -22, 0, -78);
        jibG.addColorStop(0, rgbToCss(lerpRgb(sailLit, sailShade, 0.25)));
        jibG.addColorStop(1, rgbToCss(sailLit));
        ctx.fillStyle = jibG;
        ctx.beginPath();
        ctx.moveTo(-1, -86);
        ctx.quadraticCurveTo(-22, -46, -38, -14);
        ctx.quadraticCurveTo(-18, -16, -1, -15);
        ctx.closePath();
        ctx.fill();

        // Spruce mast, boom & stays
        ctx.strokeStyle = rgbToCss(lerpRgb({ r: 112, g: 76, b: 48 }, { r: 26, g: 34, b: 48 }, nightWeight));
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(0, -96);
        ctx.lineTo(0, -8);
        ctx.moveTo(0, -14);
        ctx.lineTo(47, -15);
        ctx.stroke();

        // Clinker-built varnished mahogany hull
        const hullTop = lerpRgb({ r: 174, g: 102, b: 54 }, { r: 42, g: 34, b: 44 }, nightWeight);
        const hullBot = lerpRgb({ r: 92, g: 48, b: 26 }, { r: 18, g: 18, b: 28 }, nightWeight);
        const hullG = ctx.createLinearGradient(0, -12, 0, 3);
        hullG.addColorStop(0, rgbToCss(hullTop));
        hullG.addColorStop(1, rgbToCss(hullBot));
        ctx.fillStyle = hullG;
        ctx.beginPath();
        ctx.moveTo(-42, -10);
        ctx.quadraticCurveTo(-6, -6, 48, -11);
        ctx.lineTo(39, 1);
        ctx.quadraticCurveTo(0, 3, -34, 1);
        ctx.closePath();
        ctx.fill();

        // Cream gunwale sheer stripe
        ctx.strokeStyle = rgbToCss(lerpRgb({ r: 248, g: 242, b: 226 }, { r: 140, g: 158, b: 182 }, nightWeight), 0.78);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(-40, -9.2);
        ctx.quadraticCurveTo(-4, -5.5, 46, -10.2);
        ctx.stroke();

        // Warm cabin lantern & masthead light at Dusk / Night
        if (cabinGlow > 0.05) {
          ctx.fillStyle = `rgba(255, 206, 118, ${(0.95 * cabinGlow).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(8, -5, 2.1, 0, Math.PI * 2);
          ctx.arc(0, -96, 1.8, 0, Math.PI * 2);
          ctx.fill();

          if (!isReflection) {
            ctx.save();
            ctx.globalCompositeOperation = 'screen';
            const lg = ctx.createRadialGradient(8, -5, 1, 8, -5, 18);
            lg.addColorStop(0, `rgba(255, 204, 108, ${(0.65 * cabinGlow).toFixed(3)})`);
            lg.addColorStop(1, 'rgba(255, 168, 64, 0)');
            ctx.fillStyle = lg;
            ctx.beginPath();
            ctx.arc(8, -5, 18, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
        ctx.restore();
      };

      drawSailboat(true);
      drawSailboat(false);

      // Gentle silver wake ripples around boat hull
      ctx.save();
      ctx.strokeStyle = rgbToCss(lerpRgb(skyHorizon, { r: 255, g: 255, b: 255 }, 0.45), 0.32);
      ctx.lineWidth = 1.1;
      for (let wv = 0; wv < 3; wv++) {
        const expand = ((elapsed * 0.45 + wv * 0.33) % 1);
        const alpha = (1 - expand) * 0.35;
        ctx.strokeStyle = rgbToCss(lerpRgb(skyHorizon, { r: 255, g: 255, b: 255 }, 0.5), alpha);
        ctx.beginPath();
        ctx.ellipse(
          boatX,
          boatY + 2 + expand * 5,
          (42 + expand * 28) * boatScale,
          (2.5 + expand * 3.5) * boatScale,
          0,
          0,
          Math.PI * 2
        );
        ctx.stroke();
      }
      ctx.restore();

      // =========================================================================
      // 9. FOREGROUND ROCKY FJORD HEADLANDS + 88 ARTICULATED NORDIC SPRUCE TREES
      // =========================================================================
      const rockLitRgb = samplePalette5(
        [
          { r: 86, g: 98, b: 92 },
          { r: 88, g: 72, b: 64 },
          { r: 58, g: 44, b: 56 },
          { r: 22, g: 34, b: 48 },
          { r: 12, g: 24, b: 34 },
        ],
        phi
      );
      const rockDarkRgb = samplePalette5(
        [
          { r: 28, g: 44, b: 44 },
          { r: 32, g: 28, b: 36 },
          { r: 22, g: 18, b: 30 },
          { r: 9, g: 16, b: 28 },
          { r: 5, g: 10, b: 18 },
        ],
        phi
      );

      // Left Rocky Shoreline Bank
      const drawBank = (side: 'left' | 'right') => {
        ctx.save();
        const bankG = ctx.createLinearGradient(0, horizonY - 26, 0, horizonY + 84);
        bankG.addColorStop(0, rgbToCss(rockLitRgb));
        bankG.addColorStop(1, rgbToCss(rockDarkRgb));
        ctx.fillStyle = bankG;
        ctx.beginPath();
        if (side === 'left') {
          ctx.moveTo(-20 + px * 0.9, horizonY - 68);
          ctx.quadraticCurveTo(w * 0.11 + px * 0.9, horizonY - 24, w * 0.275 + px * 0.9, horizonY + 18);
          ctx.quadraticCurveTo(w * 0.21 + px * 0.9, horizonY + 36, w * 0.11 + px * 0.9, horizonY + 54);
          ctx.lineTo(-20 + px * 0.9, horizonY + 82);
        } else {
          ctx.moveTo(w + 20 + px * 0.9, horizonY - 62);
          ctx.quadraticCurveTo(w * 0.86 + px * 0.9, horizonY - 20, w * 0.68 + px * 0.9, horizonY + 14);
          ctx.quadraticCurveTo(w * 0.74 + px * 0.9, horizonY + 42, w * 0.88 + px * 0.9, horizonY + 68);
          ctx.lineTo(w + 20 + px * 0.9, horizonY + 96);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      };

      drawBank('left');
      drawBank('right');

      // Render back-half conifers BEFORE cabin so trees naturally surround the Nordic boathouse!
      const treeBackRgb = samplePalette5(
        [
          { r: 34, g: 68, b: 56 },
          { r: 44, g: 52, b: 48 },
          { r: 32, g: 30, b: 44 },
          { r: 14, g: 26, b: 40 },
          { r: 8, g: 20, b: 28 },
        ],
        phi
      );
      const treeFrontRgb = samplePalette5(
        [
          { r: 18, g: 46, b: 36 },
          { r: 24, g: 30, b: 28 },
          { r: 16, g: 16, b: 26 },
          { r: 7, g: 14, b: 24 },
          { r: 4, g: 10, b: 16 },
        ],
        phi
      );
      const treeRimRgb = samplePalette5(
        [
          { r: 118, g: 172, b: 118 },
          { r: 224, g: 164, b: 92 },
          { r: 214, g: 112, b: 122 },
          { r: 116, g: 158, b: 214 },
          { r: 58, g: 188, b: 156 },
        ],
        phi
      );

      const renderConiferBatch = (minD: number, maxD: number) => {
        for (let i = 0; i < CONIFERS.length; i++) {
          const tr = CONIFERS[i];
          if (tr.depth < minD || tr.depth >= maxD) continue;
          const parallax = lerp(0.76, 1.04, tr.depth);
          const tx = tr.xFrac * w + px * parallax;
          const ty = horizonY + 14 + tr.yOffset * h + (tr.depth - 0.5) * 28;
          const sway = Math.sin(elapsed * 1.15 + tr.seed) * (1.2 + tr.depth * 1.1);
          const col = rgbToCss(lerpRgb(treeBackRgb, treeFrontRgb, tr.depth));
          drawConiferTree(
            ctx,
            tx,
            ty,
            tr.h * (h / 590),
            tr.w * (w / 1040),
            tr.tiers,
            sway,
            col,
            rgbToCss(treeRimRgb),
            lerp(0.16, 0.34, tr.depth)
          );
        }
      };

      renderConiferBatch(0, 0.68);

      // =========================================================================
      // 10. ARCHITECTURAL NORDIC FJORD CHALET, PERSPECTIVE TIMBER JETTY & HARBOR LAMP
      // =========================================================================
      const cabX = w * 0.818 + px * 0.94;
      const cabY = horizonY + 14;
      const cabS = Math.min(w, h) / 585;

      // 10A. Warm Harbor Lamp & Chalet Window Shimmer Reflections on the Fjord Water
      if (cabinGlow > 0.03) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const lanternWorldX = cabX - 104 * cabS;
        const lanternWorldY = cabY + 52 * cabS;

        // Rippling vertical amber reflection beneath harbor post lamp
        for (let s = 0; s < 16; s++) {
          const v = s / 15;
          const ry = lanternWorldY + 10 * cabS + Math.pow(v, 1.15) * 76 * cabS;
          const sw = lerp(14, 48, v) * cabS;
          const wobble = Math.sin(elapsed * 2.6 + s * 1.6) * (2.2 + v * 5.2);
          const a = cabinGlow * lerp(0.58, 0.06, v) * (0.84 + 0.16 * Math.sin(elapsed * 3.8 + s));
          const rg = ctx.createLinearGradient(
            lanternWorldX + wobble - sw,
            ry,
            lanternWorldX + wobble + sw,
            ry
          );
          rg.addColorStop(0, 'rgba(255, 174, 68, 0)');
          rg.addColorStop(0.5, `rgba(255, 204, 104, ${a.toFixed(3)})`);
          rg.addColorStop(1, 'rgba(255, 174, 68, 0)');
          ctx.fillStyle = rg;
          ctx.fillRect(lanternWorldX + wobble - sw, ry, sw * 2, lerp(2.0, 4.0, v));
        }

        // Soft warm hearth sheen reflecting from chalet windows & veranda
        for (let s = 0; s < 11; s++) {
          const v = s / 10;
          const ry = cabY + 54 * cabS + v * 58 * cabS;
          const sw = lerp(30, 66, v) * cabS;
          const wobble = Math.sin(elapsed * 2.1 + s * 1.3) * (2 + v * 4);
          const a = cabinGlow * lerp(0.32, 0.04, v);
          const rg = ctx.createLinearGradient(cabX - 8 * cabS + wobble - sw, ry, cabX - 8 * cabS + wobble + sw, ry);
          rg.addColorStop(0, 'rgba(255, 166, 66, 0)');
          rg.addColorStop(0.5, `rgba(255, 192, 96, ${a.toFixed(3)})`);
          rg.addColorStop(1, 'rgba(255, 166, 66, 0)');
          ctx.fillStyle = rg;
          ctx.fillRect(cabX - 8 * cabS + wobble - sw, ry, sw * 2, 2.6);
        }
        ctx.restore();
      }

      // 10B. Perspective-True Scandinavian Timber Jetty & Shoreline Footbridge
      ctx.save();
      ctx.translate(cabX, cabY);
      ctx.scale(cabS, cabS);

      const timberDark = samplePalette5(
        [
          { r: 72, g: 55, b: 43 },
          { r: 66, g: 47, b: 39 },
          { r: 46, g: 34, b: 42 },
          { r: 19, g: 26, b: 38 },
          { r: 11, g: 18, b: 28 },
        ],
        phi
      );
      const timberMid = samplePalette5(
        [
          { r: 118, g: 94, b: 74 },
          { r: 116, g: 82, b: 62 },
          { r: 76, g: 54, b: 58 },
          { r: 32, g: 44, b: 62 },
          { r: 19, g: 32, b: 46 },
        ],
        phi
      );
      const timberLit = samplePalette5(
        [
          { r: 162, g: 136, b: 110 },
          { r: 168, g: 122, b: 86 },
          { r: 114, g: 78, b: 78 },
          { r: 52, g: 70, b: 96 },
          { r: 30, g: 52, b: 68 },
        ],
        phi
      );
      const stoneLit = samplePalette5(
        [
          { r: 132, g: 136, b: 134 },
          { r: 136, g: 112, b: 98 },
          { r: 92, g: 72, b: 84 },
          { r: 38, g: 52, b: 72 },
          { r: 22, g: 38, b: 52 },
        ],
        phi
      );
      const stoneDark = samplePalette5(
        [
          { r: 64, g: 70, b: 72 },
          { r: 62, g: 52, b: 54 },
          { r: 42, g: 34, b: 48 },
          { r: 16, g: 24, b: 38 },
          { r: 9, g: 16, b: 28 },
        ],
        phi
      );

      // Perspective deck geometry: shore landing (-18, 34..43) tapering naturally out to fjord tip (-114, 44..51)
      const deckShoreX = -14;
      const deckTipX = -114;
      const deckFrontY = (u: number) => lerp(44, 52, u) - Math.sin(u * Math.PI) * 2.2;
      const deckBackY = (u: number) => lerp(34, 45.5, u) - Math.sin(u * Math.PI) * 1.8;

      // Water reflections & wet dark pilings plunging cleanly into the fjord
      const pilingUs = [0.06, 0.28, 0.52, 0.76, 0.96];
      // Back-row pilings (slightly behind deck for genuine 3D width!)
      for (let i = 0; i < pilingUs.length; i++) {
        const u = pilingUs[i];
        const px0 = lerp(deckShoreX, deckTipX, u) + 3;
        const topY = deckBackY(u) + 1;
        const waterLineY = lerp(52, 61, u);
        const postW = lerp(4.2, 3.2, u);

        // Submerged dark reflection shadow in water
        ctx.fillStyle = 'rgba(4, 12, 22, 0.28)';
        ctx.fillRect(px0 - postW * 0.45, waterLineY, postW * 0.9, 13);

        // Back piling shaft (weathered timber -> dark wet wood at waterline)
        const pG = ctx.createLinearGradient(px0, topY, px0, waterLineY);
        pG.addColorStop(0, rgbToCss(timberDark));
        pG.addColorStop(0.72, rgbToCss(timberDark));
        pG.addColorStop(1, 'rgb(14, 20, 26)');
        ctx.fillStyle = pG;
        ctx.fillRect(px0 - postW * 0.5, topY, postW, waterLineY - topY);
      }

      // Horizontal under-deck structural timber stringer beam + subtle diagonal cross-braces
      ctx.strokeStyle = rgbToCss(timberDark);
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      for (let i = 0; i < pilingUs.length - 1; i++) {
        const u0 = pilingUs[i];
        const u1 = pilingUs[i + 1];
        const x0 = lerp(deckShoreX, deckTipX, u0);
        const x1 = lerp(deckShoreX, deckTipX, u1);
        ctx.moveTo(x0, deckFrontY(u0) + 2);
        ctx.lineTo(x1, deckFrontY(u1) + 9);
      }
      ctx.stroke();

      // Front-row timber pilings + waterline ripples + mooring bollards rising cleanly above deck
      for (let i = 0; i < pilingUs.length; i++) {
        const u = pilingUs[i];
        const px0 = lerp(deckShoreX, deckTipX, u);
        const topY = deckFrontY(u) - (i === 0 || i === 4 ? 7 : 4.5);
        const waterLineY = lerp(55, 65, u);
        const postW = lerp(5.0, 3.8, u);

        // Subtle dark water reflection below piling
        ctx.fillStyle = 'rgba(4, 12, 24, 0.36)';
        ctx.fillRect(px0 - postW * 0.45, waterLineY, postW * 0.9, 16);

        // Piling timber body with vertical cylindrical shading & wet waterline
        const pG = ctx.createLinearGradient(px0 - postW * 0.5, topY, px0 + postW * 0.5, topY);
        pG.addColorStop(0, rgbToCss(timberLit, 0.9));
        pG.addColorStop(0.45, rgbToCss(timberMid));
        pG.addColorStop(1, rgbToCss(timberDark));
        ctx.fillStyle = pG;
        ctx.fillRect(px0 - postW * 0.5, topY, postW, waterLineY - topY);

        // Dark wet algae/waterline collar right at lake contact
        ctx.fillStyle = 'rgba(10, 18, 24, 0.72)';
        ctx.fillRect(px0 - postW * 0.5, waterLineY - 3.5, postW, 3.5);

        // Delicate lapping water ring around piling entry point
        const lap = 0.5 + 0.5 * Math.sin(elapsed * 2.2 + i * 1.4);
        ctx.strokeStyle = rgbToCss(lerpRgb(skyHorizon, { r: 255, g: 255, b: 255 }, 0.42), 0.24 + lap * 0.14);
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.ellipse(px0, waterLineY + 0.4, postW * (1.25 + lap * 0.35), 1.4, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Side timber fascia girder along front face of the jetty deck
      ctx.fillStyle = rgbToCss(timberDark);
      ctx.beginPath();
      ctx.moveTo(deckShoreX, deckFrontY(0));
      ctx.quadraticCurveTo(lerp(deckShoreX, deckTipX, 0.5), deckFrontY(0.5), deckTipX, deckFrontY(1));
      ctx.lineTo(deckTipX, deckFrontY(1) + 4.0);
      ctx.quadraticCurveTo(lerp(deckShoreX, deckTipX, 0.5), deckFrontY(0.5) + 4.4, deckShoreX, deckFrontY(0) + 4.8);
      ctx.closePath();
      ctx.fill();

      // Perspective-foreshortened individual weathered wooden deck planks (18 planks with subtle grain & gaps)
      const plankCount = 18;
      for (let k = 0; k < plankCount; k++) {
        const u0 = k / plankCount;
        const u1 = (k + 0.86) / plankCount;
        const x0 = lerp(deckShoreX, deckTipX, u0);
        const x1 = lerp(deckShoreX, deckTipX, u1);
        const f0 = deckFrontY(u0);
        const f1 = deckFrontY(u1);
        const b0 = deckBackY(u0);
        const b1 = deckBackY(u1);

        // Warm downward lantern glow cast onto the outer jetty planks at Dusk / Night!
        const lanternProximity = clamp(1 - Math.abs(u0 - 0.88) * 3.2, 0, 1) * cabinGlow;
        const plankTone = lerpRgb(
          k % 2 === 0 ? timberLit : timberMid,
          { r: 255, g: 204, b: 122 },
          lanternProximity * 0.55
        );

        ctx.fillStyle = rgbToCss(plankTone);
        ctx.beginPath();
        ctx.moveTo(x0, b0);
        ctx.lineTo(x1, b1);
        ctx.lineTo(x1, f1);
        ctx.lineTo(x0, f0);
        ctx.closePath();
        ctx.fill();

        // Thin shadow gap between planks
        ctx.strokeStyle = rgbToCss(timberDark, 0.55);
        ctx.lineWidth = 0.65;
        ctx.beginPath();
        ctx.moveTo(x1, b1);
        ctx.lineTo(x1, f1);
        ctx.stroke();
      }

      // Draped weathered hemp mooring rope connecting shoreline bollards along back edge
      ctx.strokeStyle = rgbToCss(lerpRgb(timberLit, { r: 196, g: 174, b: 142 }, 0.4), 0.78);
      ctx.lineWidth = 1.15;
      for (let i = 0; i < pilingUs.length - 1; i++) {
        const u0 = pilingUs[i];
        const u1 = pilingUs[i + 1];
        const x0 = lerp(deckShoreX, deckTipX, u0);
        const x1 = lerp(deckShoreX, deckTipX, u1);
        const y0 = deckFrontY(u0) - (i === 0 ? 5.5 : 3.5);
        const y1 = deckFrontY(u1) - (i + 1 === 4 ? 5.5 : 3.5);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo((x0 + x1) * 0.5, (y0 + y1) * 0.5 + 4.8, x1, y1);
        ctx.stroke();
      }

      // Shoreline dressed-stone landing abutment grounding jetty seamlessly into the rocky bank
      ctx.fillStyle = rgbToCss(stoneDark);
      ctx.beginPath();
      ctx.moveTo(-24, 33);
      ctx.lineTo(-4, 28);
      ctx.lineTo(4, 44);
      ctx.lineTo(-22, 47);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = rgbToCss(stoneLit, 0.75);
      ctx.beginPath();
      ctx.moveTo(-22, 34);
      ctx.lineTo(-6, 30);
      ctx.lineTo(-5, 36);
      ctx.lineTo(-20, 39);
      ctx.closePath();
      ctx.fill();

      // Architectural Wrought-Iron Harbor Post Lamp at Tip of Jetty
      const lampPostX = -108;
      const lampBaseY = deckBackY(0.94);
      const ironColor = rgbToCss(lerpRgb({ r: 36, g: 42, b: 48 }, { r: 10, g: 14, b: 22 }, nightWeight));
      // Tapered wrought-iron post + scrolled arm
      ctx.fillStyle = ironColor;
      ctx.fillRect(lampPostX - 1.4, lampBaseY - 26, 2.8, 28);
      ctx.strokeStyle = ironColor;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(lampPostX, lampBaseY - 24);
      ctx.quadraticCurveTo(lampPostX + 4, lampBaseY - 29, lampPostX + 8.5, lampBaseY - 24.5);
      ctx.stroke();

      // Hexagonal copper-capped harbor lantern housing
      const lanX = lampPostX + 8.5;
      const lanY = lampBaseY - 20.5;
      ctx.fillStyle = ironColor;
      ctx.beginPath();
      ctx.moveTo(lanX - 4.2, lanY - 2.6);
      ctx.lineTo(lanX, lanY - 5.8);
      ctx.lineTo(lanX + 4.2, lanY - 2.6);
      ctx.closePath();
      ctx.fill();

      // Glass lantern panes (cool reflective glass by day -> glowing warm amber flame at Dusk/Night)
      const lGlowPulse = 0.9 + 0.1 * Math.sin(elapsed * 4.4);
      ctx.fillStyle =
        cabinGlow > 0.08
          ? `rgba(255, 224, 134, ${(0.96 * cabinGlow).toFixed(3)})`
          : 'rgba(186, 212, 226, 0.76)';
      ctx.beginPath();
      ctx.moveTo(lanX - 3.0, lanY - 2.5);
      ctx.lineTo(lanX + 3.0, lanY - 2.5);
      ctx.lineTo(lanX + 2.2, lanY + 3.2);
      ctx.lineTo(lanX - 2.2, lanY + 3.2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = ironColor;
      ctx.lineWidth = 0.85;
      ctx.stroke();

      // Downward warm light cone & soft atmospheric halo from harbor lamp
      if (cabinGlow > 0.03) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        // Soft downward directional cone kissing the wooden jetty deck
        const coneG = ctx.createLinearGradient(lanX, lanY + 2, lanX, lanY + 28);
        coneG.addColorStop(0, `rgba(255, 218, 124, ${(0.34 * cabinGlow * lGlowPulse).toFixed(3)})`);
        coneG.addColorStop(1, 'rgba(255, 178, 72, 0)');
        ctx.fillStyle = coneG;
        ctx.beginPath();
        ctx.moveTo(lanX - 3, lanY + 2);
        ctx.lineTo(lanX + 3, lanY + 2);
        ctx.lineTo(lanX + 22, lanY + 28);
        ctx.lineTo(lanX - 18, lanY + 28);
        ctx.closePath();
        ctx.fill();

        const lanG = ctx.createRadialGradient(lanX, lanY, 0.8, lanX, lanY, 40 * lGlowPulse);
        lanG.addColorStop(0, `rgba(255, 240, 178, ${(0.9 * cabinGlow * lGlowPulse).toFixed(3)})`);
        lanG.addColorStop(0.28, `rgba(255, 182, 76, ${(0.4 * cabinGlow * lGlowPulse).toFixed(3)})`);
        lanG.addColorStop(1, 'rgba(255, 148, 42, 0)');
        ctx.fillStyle = lanG;
        ctx.beginPath();
        ctx.arc(lanX, lanY, 40 * lGlowPulse, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 10C. Gently Curling Woodsmoke rising from River-Stone Chimney
      ctx.save();
      for (let sm = 0; sm < 10; sm++) {
        const u = (elapsed * 0.13 + sm / 10) % 1;
        const sx = 24 + Math.sin(u * 4.2 + elapsed * 0.85) * (5 + u * 15) + u * 24;
        const sy = -52 - u * 64;
        const sr = 3.2 + u * 13.5;
        const sa = Math.sin(u * Math.PI) * lerp(0.15, 0.24, cabinGlow);
        const smG = ctx.createRadialGradient(sx, sy, 0.5, sx, sy, sr);
        smG.addColorStop(
          0,
          rgbToCss(lerpRgb({ r: 238, g: 244, b: 250 }, { r: 162, g: 184, b: 214 }, nightWeight), sa)
        );
        smG.addColorStop(1, 'rgba(220, 232, 245, 0)');
        ctx.fillStyle = smG;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 10D. Architectural Scandinavian Fjord Chalet (Stone Foundation, Timber Cladding, Covered Porch & Slate Roof)
      // 1) Dressed Granite Stone Plinth Foundation grounding cabin into shoreline slope
      ctx.fillStyle = rgbToCss(stoneDark);
      ctx.beginPath();
      ctx.moveTo(-40, 20);
      ctx.lineTo(18, 20);
      ctx.lineTo(52, 24);
      ctx.lineTo(52, 34);
      ctx.lineTo(18, 33);
      ctx.lineTo(-40, 31);
      ctx.closePath();
      ctx.fill();

      // Stone masonry courses on foundation front
      ctx.fillStyle = rgbToCss(stoneLit, 0.55);
      const stones: Array<[number, number, number, number]> = [
        [-36, 22, 11, 4],
        [-22, 23, 13, 4],
        [-6, 22, 10, 4],
        [7, 23, 9, 4],
        [-31, 27, 12, 3.5],
        [-16, 27, 14, 3.5],
        [1, 27, 12, 3.5],
      ];
      for (let st = 0; st < stones.length; st++) {
        const [sx, sy, sw, sh] = stones[st];
        ctx.fillRect(sx, sy, sw, sh);
      }

      // 2) Tapered River-Stone Fireplace Chimney
      const chimG = ctx.createLinearGradient(17, -50, 29, -50);
      chimG.addColorStop(0, rgbToCss(stoneLit));
      chimG.addColorStop(1, rgbToCss(stoneDark));
      ctx.fillStyle = chimG;
      ctx.beginPath();
      ctx.moveTo(19, -52);
      ctx.lineTo(28, -52);
      ctx.lineTo(30, -24);
      ctx.lineTo(17, -24);
      ctx.closePath();
      ctx.fill();
      // Chimney coping cap
      ctx.fillStyle = rgbToCss(stoneDark);
      ctx.fillRect(17.5, -54, 12, 2.5);

      // 3) Main Nordic Cedar Timber Walls (Front Gable Wall + Perspective Side Wall)
      const wallFrontRgb = samplePalette5(
        [
          { r: 124, g: 84, b: 58 }, // Warm oiled Scandinavian cedar
          { r: 128, g: 76, b: 50 },
          { r: 84, g: 52, b: 54 },
          { r: 30, g: 38, b: 52 },
          { r: 18, g: 26, b: 38 },
        ],
        phi
      );
      const wallSideRgb = samplePalette5(
        [
          { r: 78, g: 54, b: 40 },
          { r: 74, g: 46, b: 36 },
          { r: 48, g: 32, b: 40 },
          { r: 16, g: 22, b: 34 },
          { r: 10, g: 16, b: 26 },
        ],
        phi
      );
      const trimRgb = samplePalette5(
        [
          { r: 234, g: 228, b: 216 }, // Crisp Nordic birch trim
          { r: 238, g: 212, b: 182 },
          { r: 196, g: 152, b: 148 },
          { r: 92, g: 112, b: 142 },
          { r: 58, g: 82, b: 102 },
        ],
        phi
      );

      // Front gable facade (including full triangular gable peak!)
      ctx.fillStyle = rgbToCss(wallFrontRgb);
      ctx.beginPath();
      ctx.moveTo(-36, -13);
      ctx.lineTo(-9, -42);
      ctx.lineTo(18, -13);
      ctx.lineTo(18, 21);
      ctx.lineTo(-36, 21);
      ctx.closePath();
      ctx.fill();

      // Perspective right timber side wall
      ctx.fillStyle = rgbToCss(wallSideRgb);
      ctx.beginPath();
      ctx.moveTo(18, -13);
      ctx.lineTo(49, -6);
      ctx.lineTo(49, 25);
      ctx.lineTo(18, 21);
      ctx.closePath();
      ctx.fill();

      // Subtle horizontal cedar clapboard siding lines
      ctx.strokeStyle = rgbToCss(wallSideRgb, 0.55);
      ctx.lineWidth = 0.7;
      for (let row = -10; row <= 18; row += 4) {
        ctx.beginPath();
        ctx.moveTo(-36, row);
        ctx.lineTo(18, row);
        ctx.stroke();
      }
      // Corner birch trim posts
      ctx.fillStyle = rgbToCss(trimRgb, 0.78);
      ctx.fillRect(-36, -13, 2.2, 34);
      ctx.fillRect(16.2, -13, 2.4, 34);
      ctx.fillRect(47.2, -6, 2.0, 31);

      // 4) Overhanging Standing-Seam Slate Gable Roof + Snow/Frost Ridge Trim
      const roofSideRgb = samplePalette5(
        [
          { r: 68, g: 80, b: 92 },
          { r: 72, g: 64, b: 74 },
          { r: 52, g: 46, b: 64 },
          { r: 22, g: 34, b: 54 },
          { r: 12, g: 24, b: 40 },
        ],
        phi
      );
      const roofHighlightRgb = samplePalette5(
        [
          { r: 226, g: 236, b: 244 },
          { r: 246, g: 214, b: 174 },
          { r: 218, g: 158, b: 162 },
          { r: 112, g: 146, b: 186 },
          { r: 64, g: 124, b: 142 },
        ],
        phi
      );

      // Deep eave underside shadow casting onto front wall
      ctx.fillStyle = 'rgba(6, 10, 18, 0.38)';
      ctx.beginPath();
      ctx.moveTo(-43, -9);
      ctx.lineTo(-9, -43);
      ctx.lineTo(25, -9);
      ctx.lineTo(18, -7);
      ctx.lineTo(-9, -36);
      ctx.lineTo(-36, -7);
      ctx.closePath();
      ctx.fill();

      // Main right pitched slate roof plane
      const roofG = ctx.createLinearGradient(-9, -46, 55, -4);
      roofG.addColorStop(0, rgbToCss(lerpRgb(roofSideRgb, roofHighlightRgb, 0.25)));
      roofG.addColorStop(1, rgbToCss(roofSideRgb));
      ctx.fillStyle = roofG;
      ctx.beginPath();
      ctx.moveTo(-9, -46);
      ctx.lineTo(24, -39);
      ctx.lineTo(55, -3);
      ctx.lineTo(24, -8);
      ctx.closePath();
      ctx.fill();

      // Subtle standing-seam metal/slate roof ribs
      ctx.strokeStyle = rgbToCss(roofHighlightRgb, 0.22);
      ctx.lineWidth = 0.75;
      for (let r = 1; r <= 5; r++) {
        const f = r / 6;
        ctx.beginPath();
        ctx.moveTo(lerp(-9, 24, f), lerp(-46, -39, f));
        ctx.lineTo(lerp(24, 55, f), lerp(-8, -3, f));
        ctx.stroke();
      }

      // Sculpted overhanging Nordic gable bargeboards (fascia)
      ctx.strokeStyle = rgbToCss(trimRgb, 0.92);
      ctx.lineWidth = 2.6;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-43, -10);
      ctx.lineTo(-9, -45.5);
      ctx.lineTo(24, -8.5);
      ctx.stroke();

      // Crisp rooftop snow/frost ridge catch-light
      ctx.strokeStyle = rgbToCss(roofHighlightRgb, 0.82);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-9, -46);
      ctx.lineTo(24, -39);
      ctx.stroke();

      // 5) Covered Lakeside Veranda Porch (overhanging shed roof, timber columns, railing & oak door)
      // Porch wooden deck floor
      ctx.fillStyle = rgbToCss(timberMid);
      ctx.fillRect(-40, 17, 26, 3.2);
      // Porch sloped canopy roof
      ctx.fillStyle = rgbToCss(roofSideRgb);
      ctx.beginPath();
      ctx.moveTo(-42, 0.5);
      ctx.lineTo(-13, -2.5);
      ctx.lineTo(-13, 1.5);
      ctx.lineTo(-42, 3.5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = rgbToCss(trimRgb, 0.7);
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(-42, 3.2);
      ctx.lineTo(-13, 1.2);
      ctx.stroke();

      // Recessed paneled oak cabin door under veranda
      ctx.fillStyle = rgbToCss(timberDark);
      ctx.fillRect(-31, 4, 8.5, 14);
      ctx.strokeStyle = rgbToCss(trimRgb, 0.62);
      ctx.lineWidth = 0.85;
      ctx.strokeRect(-31, 4, 8.5, 14);

      // Porch columns & balustrade railing
      ctx.fillStyle = rgbToCss(trimRgb, 0.85);
      ctx.fillRect(-39.5, 3, 1.8, 15);
      ctx.fillRect(-16.5, 1.5, 1.8, 16.5);
      ctx.fillRect(-39.5, 11.5, 24.5, 1.3);
      for (let b = -36; b <= -19; b += 3.4) {
        ctx.fillRect(b, 12.2, 0.9, 5.2);
      }

      // 6) Recessed Multi-Pane Norwegian Windows (Sky-reflective by Day -> Rich Layered Hearth Glow by Night!)
      const drawArchitecturalWindow = (wx: number, wy: number, ww: number, wh: number, panesX = 2, panesY = 2) => {
        // Exterior birch frame casing + projecting windowsill
        ctx.fillStyle = rgbToCss(trimRgb, 0.9);
        ctx.fillRect(wx - 1.3, wy - 1.3, ww + 2.6, wh + 2.4);
        ctx.fillRect(wx - 2.0, wy + wh + 0.6, ww + 4.0, 1.5);

        // Glass interior fill (cool sky reflection by day -> warm amber depth gradient by night)
        if (cabinGlow > 0.06) {
          const wG = ctx.createLinearGradient(wx, wy, wx, wy + wh);
          wG.addColorStop(
            0,
            rgbToCss(lerpRgb({ r: 102, g: 146, b: 178 }, { r: 238, g: 152, b: 64 }, cabinGlow))
          );
          wG.addColorStop(
            0.55,
            rgbToCss(lerpRgb({ r: 146, g: 186, b: 214 }, { r: 255, g: 214, b: 112 }, cabinGlow))
          );
          wG.addColorStop(
            1,
            rgbToCss(lerpRgb({ r: 172, g: 204, b: 224 }, { r: 255, g: 236, b: 156 }, cabinGlow))
          );
          ctx.fillStyle = wG;
        } else {
          const dayWinG = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
          dayWinG.addColorStop(0, 'rgba(92, 138, 174, 0.88)');
          dayWinG.addColorStop(0.55, 'rgba(156, 196, 222, 0.86)');
          dayWinG.addColorStop(1, 'rgba(62, 92, 118, 0.9)');
          ctx.fillStyle = dayWinG;
        }
        ctx.fillRect(wx, wy, ww, wh);

        // Crisp birch mullions
        ctx.strokeStyle = rgbToCss(trimRgb, 0.92);
        ctx.lineWidth = 0.95;
        ctx.beginPath();
        for (let px1 = 1; px1 < panesX; px1++) {
          const mx = wx + (ww * px1) / panesX;
          ctx.moveTo(mx, wy);
          ctx.lineTo(mx, wy + wh);
        }
        for (let py1 = 1; py1 < panesY; py1++) {
          const my = wy + (wh * py1) / panesY;
          ctx.moveTo(wx, my);
          ctx.lineTo(wx + ww, my);
        }
        ctx.stroke();
      };

      // Panoramic ground-floor fjord window (right of porch)
      drawArchitecturalWindow(-9, 1, 19, 12.5, 3, 2);
      // Warm triangular/arched loft attic window under gable
      drawArchitecturalWindow(-14.5, -28, 11, 10, 2, 2);
      // Two perspective side-wall bedroom windows
      drawArchitecturalWindow(24, 1.5, 8.5, 10.5, 2, 2);
      drawArchitecturalWindow(36.5, 3.5, 8.0, 10.0, 2, 2);

      // Soft warm hearth glow & porch sconce halo at Dusk & Night
      if (cabinGlow > 0.04) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        // Porch wall sconce point light beside front door
        const sconceG = ctx.createRadialGradient(-20.5, 7, 0.6, -20.5, 9, 24);
        sconceG.addColorStop(0, `rgba(255, 242, 186, ${(0.88 * cabinGlow).toFixed(3)})`);
        sconceG.addColorStop(0.4, `rgba(255, 186, 82, ${(0.38 * cabinGlow).toFixed(3)})`);
        sconceG.addColorStop(1, 'rgba(255, 156, 52, 0)');
        ctx.fillStyle = sconceG;
        ctx.beginPath();
        ctx.arc(-20.5, 9, 24, 0, Math.PI * 2);
        ctx.fill();

        // Ambient golden hearth bloom across chalet windows & stone foundation
        const hearthG = ctx.createRadialGradient(2, 6, 3, 2, 8, 62);
        hearthG.addColorStop(0, `rgba(255, 212, 118, ${(0.52 * cabinGlow).toFixed(3)})`);
        hearthG.addColorStop(0.45, `rgba(255, 166, 72, ${(0.22 * cabinGlow).toFixed(3)})`);
        hearthG.addColorStop(1, 'rgba(255, 140, 48, 0)');
        ctx.fillStyle = hearthG;
        ctx.beginPath();
        ctx.arc(2, 8, 62, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Grounding shoreline boulders nestled around stone foundation & jetty approach
      ctx.fillStyle = rgbToCss(stoneDark);
      ctx.beginPath();
      ctx.ellipse(-45, 28, 9, 5, -0.15, 0, Math.PI * 2);
      ctx.ellipse(-34, 33, 6.5, 3.8, 0.1, 0, Math.PI * 2);
      ctx.ellipse(54, 29, 8.5, 4.5, 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = rgbToCss(stoneLit, 0.45);
      ctx.beginPath();
      ctx.ellipse(-46.5, 26.8, 5.5, 2.4, -0.15, 0, Math.PI * 2);
      ctx.ellipse(52.5, 27.6, 5.0, 2.1, 0.15, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      // Render crisp foreground conifers framing the extreme left & right shores
      renderConiferBatch(0.68, 1.05);

      // =========================================================================
      // 11. LIVING NATURAL FAUNA: SOARING FJORD BIRDS (Day) & FIREFLIES (Dusk/Night)
      // =========================================================================
      const birdVis = clamp(1 - smootherstep(clamp((phi - 0.34) / 0.22, 0, 1)), 0, 1);
      if (birdVis > 0.04) {
        ctx.save();
        ctx.strokeStyle = rgbToCss(
          lerpRgb({ r: 34, g: 52, b: 74 }, { r: 74, g: 46, b: 56 }, goldenWeight),
          0.68 * birdVis
        );
        ctx.lineWidth = 1.4;
        ctx.lineCap = 'round';
        for (let b = 0; b < BIRDS.length; b++) {
          const bd = BIRDS[b];
          const bx = ((bd.baseX + elapsed * bd.speed) % 1.16 - 0.08) * w + px * 0.45;
          const by = bd.baseY * h + Math.sin(elapsed * 1.4 + bd.phase) * 9 + py * 0.2;
          const flap = Math.sin(elapsed * 5.8 + bd.phase) * bd.size * 0.52;
          ctx.beginPath();
          ctx.moveTo(bx - bd.size, by - flap);
          ctx.quadraticCurveTo(bx - bd.size * 0.45, by - Math.abs(flap) * 0.55 - 1.5, bx, by);
          ctx.quadraticCurveTo(bx + bd.size * 0.45, by - Math.abs(flap) * 0.55 - 1.5, bx + bd.size, by - flap);
          ctx.stroke();
        }
        ctx.restore();
      }

      if (cabinGlow > 0.08) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        for (let f = 0; f < FIREFLIES.length; f++) {
          const ff = FIREFLIES[f];
          const fx = ff.x * w + Math.sin(elapsed * ff.speed + ff.phase) * 16 + px * 0.9;
          const fy = ff.y * h + Math.cos(elapsed * ff.speed * 0.8 + ff.phase) * 10 + py * 0.6;
          const pulse = Math.pow(0.5 + 0.5 * Math.sin(elapsed * 2.4 + ff.phase * 2), 2.1);
          const a = cabinGlow * pulse * 0.86;
          if (a < 0.03) continue;
          const fg = ctx.createRadialGradient(fx, fy, 0.3, fx, fy, ff.radius * 5.2);
          fg.addColorStop(0, `rgba(255, 246, 178, ${a.toFixed(3)})`);
          fg.addColorStop(0.4, `rgba(255, 206, 86, ${(a * 0.44).toFixed(3)})`);
          fg.addColorStop(1, 'rgba(255, 186, 62, 0)');
          ctx.fillStyle = fg;
          ctx.beginPath();
          ctx.arc(fx, fy, ff.radius * 5.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Subtle cinematic edge vignette for gallery focus
      const vigG = ctx.createRadialGradient(w * 0.5, h * 0.48, w * 0.28, w * 0.5, h * 0.5, w * 0.72);
      vigG.addColorStop(0, 'rgba(0,0,0,0)');
      vigG.addColorStop(1, `rgba(4, 9, 18, ${lerp(0.16, 0.44, nightWeight).toFixed(3)})`);
      ctx.fillStyle = vigG;
      ctx.fillRect(0, 0, w, h);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    stopAuto();
    isDraggingRef.current = true;
    dragMovedRef.current = false;
    dragStartXRef.current = e.clientX;
    dragStartPhiRef.current = springRef.current.value;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    pointerRef.current.active = true;
    pointerRef.current.targetNx = clamp(((e.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
    pointerRef.current.targetNy = clamp(((e.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);

    if (!isDraggingRef.current) return;
    const dx = e.clientX - dragStartXRef.current;
    if (Math.abs(dx) > 4) dragMovedRef.current = true;
    const next = clamp(dragStartPhiRef.current + dx / Math.max(260, rect.width * 0.72), 0, 1);
    springRef.current = { value: next, velocity: 0 };
    targetRef.current = next;
  };

  const finishDrag = (cancelled: boolean) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    lastPointerCommitRef.current = performance.now();
    if (cancelled) return;

    if (dragMovedRef.current) {
      const committed = Number(clamp(springRef.current.value, 0, 1).toFixed(3));
      if (soundEnabled) acousticEngine.playDetent(committed >= 0.5);
      onChangeTarget(committed);
    } else {
      const next =
        targetPhi < 0.15
          ? 0.26
          : targetPhi < 0.38
            ? 0.5
            : targetPhi < 0.63
              ? 0.76
              : targetPhi < 0.88
                ? 1
                : 0;
      if (soundEnabled) acousticEngine.playDetent(next >= 0.5);
      onChangeTarget(next);
    }
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    if (shouldSuppressSyntheticClick(lastPointerCommitRef.current, performance.now())) {
      return;
    }
    stopAuto();
    const next =
      targetPhi < 0.15
        ? 0.26
        : targetPhi < 0.38
          ? 0.5
          : targetPhi < 0.63
            ? 0.76
            : targetPhi < 0.88
              ? 1
              : 0;
    if (soundEnabled) acousticEngine.playDetent(next >= 0.5);
    onChangeTarget(next);
  };

  const activeStopIndex =
    targetPhi < 0.15
      ? 0
      : targetPhi < 0.38
        ? 1
        : targetPhi < 0.63
          ? 2
          : targetPhi < 0.88
            ? 3
            : 4;

  return (
    <div
      ref={stageRef}
      role="slider"
      tabIndex={0}
      aria-label="Drag across the alpine fjord illustration to scrub from High Noon through Golden Hour, Rose Dusk, and Moonrise into Aurora Midnight"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(targetPhi * 100)}
      data-testid="drag-sky-stage"
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={() => finishDrag(false)}
      onPointerCancel={() => finishDrag(true)}
      onPointerLeave={() => {
        pointerRef.current.active = false;
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          stopAuto();
          onChangeTarget(clamp(targetPhi + 0.12, 0, 1));
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          stopAuto();
          onChangeTarget(clamp(targetPhi - 0.12, 0, 1));
        }
      }}
      className="relative min-h-[590px] w-full cursor-grab select-none touch-none overflow-hidden rounded-3xl border atmo-border shadow-2xl active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
    >
      {/* 100% Procedural Film-Grade Alpine Fjord Canvas */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
      />

      {/* Minimal Top HUD: Phase Title + Live Solar Clock */}
      <div className="pointer-events-none relative z-20 flex items-start justify-between gap-4 px-6 pt-5 sm:px-8 sm:pt-6">
        <div className="rounded-2xl border border-white/15 bg-black/30 px-4 py-2.5 backdrop-blur-md">
          <div className="flex items-center gap-2.5">
            <span
              ref={phaseTitleRef}
              className="font-editorial text-lg font-medium tracking-tight text-white"
            >
              High Noon
            </span>
            <span className="h-1 w-1 rounded-full bg-white/50" />
            <span
              ref={clockRef}
              className="font-mono-tabular text-xs font-medium tracking-[0.12em] text-amber-200/95"
            >
              12:30
            </span>
          </div>
          <span
            ref={phaseSubRef}
            className="mt-0.5 block font-mono-tabular text-[10px] tracking-[0.12em] text-white/75 uppercase"
          >
            Sunlit Fjord · Clear Glacial Turquoise
          </span>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (soundEnabled) acousticEngine.playPressDown();
            setAutoPlay((prev) => {
              const next = !prev;
              if (!next) {
                onChangeTarget(Number(clamp(springRef.current.value, 0, 1).toFixed(3)));
              }
              return next;
            });
          }}
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/38 px-3.5 py-2 text-xs font-medium text-white backdrop-blur-md transition-all hover:bg-black/55 active:scale-95"
        >
          {autoPlay ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          <span>{autoPlay ? 'Pause Cycle' : '24h Cycle'}</span>
        </button>
      </div>

      {/* Bottom Naturalistic Phase Dock */}
      <div className="pointer-events-none absolute inset-x-0 bottom-5 z-20 flex justify-center px-4">
        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1 rounded-2xl border border-white/16 bg-black/42 p-1.5 backdrop-blur-xl">
          {SKY_STOPS.map((stop, idx) => {
            const active = idx === activeStopIndex;
            return (
              <button
                key={stop.label}
                type="button"
                data-testid={`drag-sky-stop-${stop.label.toLowerCase().replace(/\s+/g, '-')}`}
                onClick={(e) => {
                  e.stopPropagation();
                  stopAuto();
                  if (soundEnabled) acousticEngine.playDetent(stop.value >= 0.5);
                  onChangeTarget(stop.value);
                }}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-all duration-200 active:scale-95 ${
                  active
                    ? 'bg-white text-slate-950 shadow-[0_2px_12px_rgba(255,255,255,0.35)]'
                    : 'text-white/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                {stop.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

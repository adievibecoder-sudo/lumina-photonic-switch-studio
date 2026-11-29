import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import {
  applyAtmosphereCssVars,
  clamp,
  DEFAULT_SWITCH_SPRING,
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

type PrismGlass = 'flint' | 'crown' | 'diamond';
type OpticsView = 'volumetric' | 'waves' | 'dual';

interface GlassCompound {
  id: PrismGlass;
  label: string;
  nLabel: string;
  cauchyA: number;
  cauchyB: number; // dispersion strength
  causticBoost: number;
  tintDay: [number, number, number];
  tintNight: [number, number, number];
}

const GLASS_COMPOUNDS: Record<PrismGlass, GlassCompound> = {
  flint: {
    id: 'flint',
    label: 'Flint SF11',
    nLabel: '1.785',
    cauchyA: 1.72,
    cauchyB: 0.044,
    causticBoost: 1.05,
    tintDay: [222, 238, 255],
    tintNight: [82, 148, 255],
  },
  crown: {
    id: 'crown',
    label: 'Crown BK7',
    nLabel: '1.517',
    cauchyA: 1.49,
    cauchyB: 0.022,
    causticBoost: 0.86,
    tintDay: [240, 246, 252],
    tintNight: [134, 178, 240],
  },
  diamond: {
    id: 'diamond',
    label: 'Diamond C',
    nLabel: '2.417',
    cauchyA: 2.34,
    cauchyB: 0.072,
    causticBoost: 1.4,
    tintDay: [232, 248, 255],
    tintNight: [130, 224, 255],
  },
};

const OPTICS_VIEWS: Array<{ id: OpticsView; label: string }> = [
  { id: 'volumetric', label: 'Volumetric' },
  { id: 'waves', label: 'EM Waves' },
  { id: 'dual', label: 'Dual Beam' },
];

const PRISM_PRESETS = [
  { label: 'Solar White', value: 0 },
  { label: 'Spectral Mist', value: 0.48 },
  { label: 'Deep Fire', value: 0.74 },
  { label: 'Obsidian TIR', value: 1 },
];

/**
 * Vivid CIE-calibrated visible optical spectrum (390nm Luminous Violet -> 700nm Deep Ruby).
 */
function wavelengthToRgb(nm: number): [number, number, number] {
  let r = 0;
  let g = 0;
  let b = 0;
  if (nm < 435) {
    const t = clamp((nm - 385) / 50, 0, 1);
    r = lerp(0.56, 0.22, t);
    g = lerp(0.08, 0.14, t);
    b = 1.0;
  } else if (nm < 478) {
    const t = (nm - 435) / 43;
    r = lerp(0.22, 0.0, t);
    g = lerp(0.14, 0.72, t);
    b = 1.0;
  } else if (nm < 512) {
    const t = (nm - 478) / 34;
    r = 0.0;
    g = lerp(0.72, 1.0, t);
    b = lerp(1.0, 0.34, t);
  } else if (nm < 562) {
    const t = (nm - 512) / 50;
    r = lerp(0.0, 0.94, t);
    g = 1.0;
    b = lerp(0.34, 0.02, t);
  } else if (nm < 612) {
    const t = (nm - 562) / 50;
    r = 1.0;
    g = lerp(0.96, 0.42, t);
    b = 0.02;
  } else {
    const t = clamp((nm - 612) / 88, 0, 1);
    r = 1.0;
    g = lerp(0.42, 0.08, t);
    b = lerp(0.02, 0.16, t);
  }
  return [
    Math.round(clamp(Math.pow(clamp(r, 0, 1), 0.84) * 255, 0, 255)),
    Math.round(clamp(Math.pow(clamp(g, 0, 1), 0.84) * 255, 0, 255)),
    Math.round(clamp(Math.pow(clamp(b, 0, 1), 0.84) * 255, 0, 255)),
  ];
}

// 36 ultra-smooth continuous visible-spectrum wavelengths (700nm Ruby -> 390nm Luminous Violet)
const SPECTRAL_RAYS = Array.from({ length: 36 }, (_, i) => {
  const u = i / 35; // 0 = 700nm red, 1 = 390nm violet
  const nm = lerp(700, 390, u);
  const lambdaUm = nm / 1000;
  return {
    u,
    nm,
    invLambdaSq: 1 / (lambdaUm * lambdaUm),
    rgb: wavelengthToRgb(nm),
  };
});

// 54 deterministic atmospheric dust motes drifting across the optical chamber
const CHAMBER_MOTES = Array.from({ length: 54 }, (_, i) => {
  const s1 = Math.sin(i * 127.1 + 19.3) * 43758.5453;
  const s2 = Math.sin(i * 269.5 + 43.7) * 43758.5453;
  const s3 = Math.sin(i * 419.2 + 91.1) * 43758.5453;
  return {
    t: s1 - Math.floor(s1),
    u: s2 - Math.floor(s2),
    kind: i < 12 ? 'in' : i < 42 ? 'fan' : 'ambient',
    r: 0.65 + (s3 - Math.floor(s3)) * 1.45,
    speed: 0.04 + (i % 5) * 0.02,
    phase: i * 1.37,
  };
});

interface PhotonPulse {
  startSec: number;
  strength: number;
}

interface Vec2 {
  x: number;
  y: number;
}

/** Ray-segment intersection: returns t > 0 along ray (ro + rd * t) hitting segment (a -> b) */
function intersectRaySegment(
  ro: Vec2,
  rd: Vec2,
  a: Vec2,
  b: Vec2
): { t: number; s: number; point: Vec2 } | null {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const denom = rd.x * vy - rd.y * vx;
  if (Math.abs(denom) < 1e-6) return null;
  const dx = a.x - ro.x;
  const dy = a.y - ro.y;
  const t = (dx * vy - dy * vx) / denom;
  const s = (dx * rd.y - dy * rd.x) / denom;
  if (t > 0.5 && s >= -0.02 && s <= 1.02) {
    return { t, s, point: { x: ro.x + rd.x * t, y: ro.y + rd.y * t } };
  }
  return null;
}

/** 2D Snell's Law refraction of unit incident vector `I` across unit normal `N` (pointing against I) */
function refract2D(ix: number, iy: number, nx: number, ny: number, eta: number): Vec2 | null {
  const cosI = -(nx * ix + ny * iy);
  const sinT2 = eta * eta * Math.max(0, 1 - cosI * cosI);
  if (sinT2 > 0.995) return null; // Total Internal Reflection!
  const cosT = Math.sqrt(Math.max(0, 1 - sinT2));
  const rx = eta * ix + (eta * cosI - cosT) * nx;
  const ry = eta * iy + (eta * cosI - cosT) * ny;
  const len = Math.max(1e-6, Math.hypot(rx, ry));
  return { x: rx / len, y: ry / len };
}

/** Draws a living sinusoidal electromagnetic wave train along segment (x0,y0) -> (x1,y1) */
function drawEMWaveAlongSegment(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  wavelengthPx: number,
  amplitude: number,
  phaseOffset: number,
  color: string,
  lineWidth: number
) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 6) return;
  const ux = dx / dist;
  const uy = dy / dist;
  const px = -uy;
  const py = ux;
  const steps = Math.max(18, Math.min(90, Math.floor(dist / 5)));

  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const d = t * dist;
    const env = Math.sin(t * Math.PI);
    const amp = amplitude * (0.28 + 0.72 * env);
    const wave = Math.sin((d / Math.max(6, wavelengthPx)) * Math.PI * 2 - phaseOffset) * amp;
    const wx = x0 + ux * d + px * wave;
    const wy = y0 + uy * d + py * wave;
    if (i === 0) ctx.moveTo(wx, wy);
    else ctx.lineTo(wx, wy);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.stroke();
}

export const ChromaticPrismMode: React.FC<ModeProps> = ({
  targetPhi,
  themeVersion = 0,
  onChangeTarget,
  soundEnabled,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const angleReadoutRef = useRef<HTMLSpanElement | null>(null);
  const spreadReadoutRef = useRef<HTMLSpanElement | null>(null);
  const stateTitleRef = useRef<HTMLSpanElement | null>(null);

  const [glass, setGlass] = useState<PrismGlass>('flint');
  const [opticsView, setOpticsView] = useState<OpticsView>('volumetric');
  const [autoSweep, setAutoSweep] = useState<boolean>(false);

  const glassRef = useRef<PrismGlass>(glass);
  useEffect(() => {
    glassRef.current = glass;
  }, [glass]);

  const opticsViewRef = useRef<OpticsView>(opticsView);
  useEffect(() => {
    opticsViewRef.current = opticsView;
  }, [opticsView]);

  const autoSweepRef = useRef(autoSweep);
  useEffect(() => {
    autoSweepRef.current = autoSweep;
  }, [autoSweep]);

  const onChangeTargetRef = useRef(onChangeTarget);
  useEffect(() => {
    onChangeTargetRef.current = onChangeTarget;
  }, [onChangeTarget]);

  const targetRef = useRef(targetPhi);
  const lastExternalVersionRef = useRef(themeVersion);
  useEffect(() => {
    if (themeVersion !== lastExternalVersionRef.current) {
      lastExternalVersionRef.current = themeVersion;
      if (autoSweepRef.current) {
        autoSweepRef.current = false;
        setAutoSweep(false);
      }
    }
    targetRef.current = targetPhi;
  }, [targetPhi, themeVersion]);

  const springRef = useRef({ value: targetPhi, velocity: 0 });
  const pointerRef = useRef({ nx: 0, ny: 0, targetNx: 0, targetNy: 0, active: false });
  const pulsesRef = useRef<PhotonPulse[]>([]);
  const elapsedRef = useRef(0);
  const isDraggingRef = useRef(false);
  const dragMovedRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragStartPhiRef = useRef(targetPhi);
  const lastPointerCommitRef = useRef(0);
  const sweepDirRef = useRef(1);

  const triggerPulse = (strength: number = 1) => {
    pulsesRef.current.push({ startSec: elapsedRef.current, strength });
    if (pulsesRef.current.length > 5) pulsesRef.current.shift();
  };

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;
    let lastDocPhi = -1;
    let lastDark: boolean | null = null;
    let lastHud = '';
    let lastDraw = 0;

    pulsesRef.current = [{ startSec: 0.08, strength: 0.9 }];

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.04, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const elapsed = Math.max(0, (now - startTime) / 1000);
      elapsedRef.current = elapsed;

      if (autoSweepRef.current && !isDraggingRef.current) {
        const nearSpectrum = Math.abs(springRef.current.value - 0.55);
        const speed = lerp(0.065, 0.14, clamp(nearSpectrum * 2.4, 0, 1));
        let nextVal = springRef.current.value + sweepDirRef.current * speed * dt;
        if (nextVal >= 1) {
          nextVal = 1;
          sweepDirRef.current = -1;
          triggerPulse(0.95);
        } else if (nextVal <= 0) {
          nextVal = 0;
          sweepDirRef.current = 1;
          triggerPulse(0.95);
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
      ptr.nx = lerp(
        ptr.nx,
        ptr.active ? ptr.targetNx : Math.sin(elapsed * 0.42) * 0.08,
        clamp(dt * 7.5, 0, 1)
      );
      ptr.ny = lerp(
        ptr.ny,
        ptr.active ? ptr.targetNy : Math.cos(elapsed * 0.35) * 0.06,
        clamp(dt * 7.5, 0, 1)
      );

      const phi = clamp(springRef.current.value, 0, 1);
      const smooth = smootherstep(phi);
      const compound = GLASS_COMPOUNDS[glassRef.current];
      const viewMode = opticsViewRef.current;

      if (pulsesRef.current.length > 0) {
        pulsesRef.current = pulsesRef.current.filter((p) => elapsed - p.startSec < 1.0);
      }

      if (Math.abs(phi - lastDocPhi) > 0.0012) {
        lastDocPhi = phi;
        const tokens = applyAtmosphereCssVars(document.documentElement, phi, true);
        if (lastDark !== tokens.isDark) {
          lastDark = tokens.isDark;
          document.documentElement.classList.toggle('dark', tokens.isDark);
        }
      }

      const spectrumPower = clamp(
        Math.pow(Math.sin(phi * Math.PI), 0.65) * 1.15 + smooth * 0.45,
        0,
        1
      );
      const tirStrength = smootherstep((phi - 0.66) / 0.34);

      const deg = clamp(Math.round(lerp(18, 76, smooth) + ptr.ny * 8), 10, 84);
      const spreadDeg = (
        lerp(2.2, 24.5, spectrumPower) * (compound.cauchyB / 0.044)
      ).toFixed(1);
      const title =
        phi < 0.2
          ? 'Collimated Solar White'
          : phi < 0.62
            ? 'Spectral Mist Dispersion'
            : phi < 0.86
              ? 'Chromatic Crystal Fire'
              : 'Obsidian Total Internal Reflection';
      const hudKey = `${deg}|${spreadDeg}|${title}`;
      if (hudKey !== lastHud) {
        lastHud = hudKey;
        if (angleReadoutRef.current) angleReadoutRef.current.textContent = `${deg}°`;
        if (spreadReadoutRef.current) spreadReadoutRef.current.textContent = `${spreadDeg}°`;
        if (stateTitleRef.current) stateTitleRef.current.textContent = title;
      }

      // Optical chamber darkbox maintains high-contrast chiaroscuro HUD legibility across all 4 stops.

      const ptrMoving =
        ptr.active &&
        (Math.abs(ptr.nx - ptr.targetNx) > 0.004 ||
          Math.abs(ptr.ny - ptr.targetNy) > 0.004);
      const isActive =
        autoSweepRef.current ||
        isDraggingRef.current ||
        ptrMoving ||
        pulsesRef.current.length > 0 ||
        Math.abs(springRef.current.velocity) > 0.002 ||
        Math.abs(phi - targetRef.current) > 0.002;
      if (!isActive && now - lastDraw < 68 && lastDraw > 0) {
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

      const cx = w * 0.435;
      const cy = h * 0.485;
      const prismR = Math.min(w, h) * 0.238;
      const benchHorizonY = cy + prismR * 0.64;
      const screenX = w * 0.895;

      // =========================================================================
      // 1. ARCHITECTURAL OPTICAL CYCLORAMA CHAMBER & NATURALISTIC STUDIO LIGHTING
      // Smoothly transitions from warm charcoal-slate museum atelier (Solar White)
      // through titanium optical bay (Spectral Mist) into velvety obsidian darkroom (TIR).
      // =========================================================================
      const dayKey = smootherstep(clamp(1 - phi * 1.45, 0, 1));
      const midKey = Math.exp(-Math.pow((phi - 0.48) / 0.24, 2));

      const wallTop =
        phi <= 0.5
          ? lerpRgb({ r: 34, g: 39, b: 50 }, { r: 17, g: 21, b: 32 }, smootherstep(phi * 2))
          : lerpRgb({ r: 17, g: 21, b: 32 }, { r: 4, g: 6, b: 12 }, smootherstep((phi - 0.5) * 2));
      const wallMid =
        phi <= 0.5
          ? lerpRgb({ r: 26, g: 31, b: 42 }, { r: 13, g: 17, b: 28 }, smootherstep(phi * 2))
          : lerpRgb({ r: 13, g: 17, b: 28 }, { r: 5, g: 8, b: 15 }, smootherstep((phi - 0.5) * 2));
      const wallBot =
        phi <= 0.5
          ? lerpRgb({ r: 18, g: 22, b: 32 }, { r: 9, g: 12, b: 22 }, smootherstep(phi * 2))
          : lerpRgb({ r: 9, g: 12, b: 22 }, { r: 3, g: 5, b: 10 }, smootherstep((phi - 0.5) * 2));

      const wallG = ctx.createLinearGradient(0, 0, 0, benchHorizonY + 4);
      wallG.addColorStop(0, rgbToCss(wallTop));
      wallG.addColorStop(0.58, rgbToCss(wallMid));
      wallG.addColorStop(1, rgbToCss(wallBot));
      ctx.fillStyle = wallG;
      ctx.fillRect(0, 0, w, benchHorizonY + 4);

      // Soft architectural overhead museum studio softbox falloff centered over the crystal
      const softboxG = ctx.createRadialGradient(
        cx,
        -h * 0.08,
        16,
        cx,
        cy * 0.56,
        w * 0.62
      );
      softboxG.addColorStop(
        0,
        `rgba(${lerp(255, 168, smooth) | 0}, ${lerp(248, 196, smooth) | 0}, ${lerp(236, 255, smooth) | 0}, ${(lerp(0.24, 0.075, smooth)).toFixed(3)})`
      );
      softboxG.addColorStop(
        0.42,
        `rgba(${lerp(208, 92, smooth) | 0}, ${lerp(220, 128, smooth) | 0}, ${lerp(244, 214, smooth) | 0}, ${(lerp(0.11, 0.036, smooth)).toFixed(3)})`
      );
      softboxG.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = softboxG;
      ctx.fillRect(0, 0, w, benchHorizonY + 4);

      // Subtle cyclorama infinity-cove curvature shadow right above the optical bench seam
      const coveG = ctx.createLinearGradient(0, benchHorizonY - 64, 0, benchHorizonY + 2);
      coveG.addColorStop(0, 'rgba(0, 0, 0, 0)');
      coveG.addColorStop(0.7, `rgba(2, 4, 10, ${(lerp(0.22, 0.44, smooth)).toFixed(3)})`);
      coveG.addColorStop(1, `rgba(1, 2, 6, ${(lerp(0.36, 0.62, smooth)).toFixed(3)})`);
      ctx.fillStyle = coveG;
      ctx.fillRect(0, benchHorizonY - 64, w, 66);

      // =========================================================================
      // 2. PERSPECTIVE SATIN-ANODIZED OPTICAL BENCH TABLE SURFACE
      // =========================================================================
      const floorTop =
        phi <= 0.5
          ? lerpRgb({ r: 24, g: 28, b: 38 }, { r: 12, g: 15, b: 24 }, smootherstep(phi * 2))
          : lerpRgb({ r: 12, g: 15, b: 24 }, { r: 5, g: 7, b: 14 }, smootherstep((phi - 0.5) * 2));
      const floorBot =
        phi <= 0.5
          ? lerpRgb({ r: 12, g: 15, b: 22 }, { r: 6, g: 8, b: 14 }, smootherstep(phi * 2))
          : lerpRgb({ r: 6, g: 8, b: 14 }, { r: 2, g: 3, b: 7 }, smootherstep((phi - 0.5) * 2));

      const floorG = ctx.createLinearGradient(0, benchHorizonY, 0, h);
      floorG.addColorStop(0, rgbToCss(floorTop));
      floorG.addColorStop(0.45, rgbToCss(lerpRgb(floorTop, floorBot, 0.55)));
      floorG.addColorStop(1, rgbToCss(floorBot));
      ctx.fillStyle = floorG;
      ctx.fillRect(0, benchHorizonY, w, h - benchHorizonY);

      // Subtle overhead specular reflection band gliding softly along the brushed bench surface
      const benchSheenG = ctx.createRadialGradient(
        cx + ptr.nx * 24,
        benchHorizonY + 28,
        18,
        cx,
        benchHorizonY + 56,
        w * 0.46
      );
      benchSheenG.addColorStop(0, `rgba(218, 230, 250, ${(lerp(0.11, 0.045, smooth)).toFixed(3)})`);
      benchSheenG.addColorStop(0.55, `rgba(142, 168, 214, ${(lerp(0.04, 0.015, smooth)).toFixed(3)})`);
      benchSheenG.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = benchSheenG;
      ctx.fillRect(0, benchHorizonY, w, h - benchHorizonY);

      // Precision anodized horizon edge bevel
      const seamG = ctx.createLinearGradient(0, benchHorizonY, w, benchHorizonY);
      seamG.addColorStop(0, 'rgba(182, 206, 255, 0.03)');
      seamG.addColorStop(0.44, `rgba(216, 232, 255, ${lerp(0.28, 0.14, smooth).toFixed(3)})`);
      seamG.addColorStop(0.86, `rgba(196, 218, 255, ${lerp(0.18, 0.1, smooth).toFixed(3)})`);
      seamG.addColorStop(1, 'rgba(182, 206, 255, 0.03)');
      ctx.strokeStyle = seamG;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, benchHorizonY);
      ctx.lineTo(w, benchHorizonY);
      ctx.stroke();

      // Delicate machined optical breadboard grid (quiet, refined, never distracting)
      ctx.save();
      const vanishX = cx;
      ctx.strokeStyle = `rgba(176, 200, 244, ${lerp(0.055, 0.032, smooth).toFixed(3)})`;
      ctx.lineWidth = 0.75;
      for (let i = -7; i <= 7; i++) {
        const bx = cx + i * (w * 0.11);
        const tx = lerp(vanishX, bx, 0.44);
        ctx.beginPath();
        ctx.moveTo(tx, benchHorizonY);
        ctx.lineTo(bx, h);
        ctx.stroke();
      }
      const rowFracs = [0.12, 0.28, 0.48, 0.72];
      for (let r = 0; r < rowFracs.length; r++) {
        const rf = rowFracs[r];
        const ry = lerp(benchHorizonY, h, rf);
        ctx.strokeStyle = `rgba(176, 200, 244, ${(lerp(0.03, 0.055, rf)).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(0, ry);
        ctx.lineTo(w, ry);
        ctx.stroke();
      }
      ctx.restore();

      // =========================================================================
      // 3. EXACT 3D CRYSTAL GEOMETRY & RAY-TRACED SNELL'S LAW OPTICS (COMPUTED FIRST
      //    SO ALL CHAMBER BOUNCE LIGHTING, CAUSTICS & REFLECTIONS ARE 100% PHYSICALLY SYNCED!)
      // =========================================================================
      const rot = lerp(-0.14, 0.14, smooth) + ptr.nx * 0.13;
      const verts: Vec2[] = [];
      for (let k = 0; k < 3; k++) {
        const a = -Math.PI / 2 + (k * Math.PI * 2) / 3 + rot;
        verts.push({ x: cx + Math.cos(a) * prismR, y: cy + Math.sin(a) * prismR });
      }
      const extX = 32 - ptr.nx * 24;
      const extY = 15 - ptr.ny * 12;
      const backVerts: Vec2[] = verts.map((v) => ({ x: v.x + extX, y: v.y + extY }));

      const faceNormalOut = (a: Vec2, b: Vec2): Vec2 => {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.max(1e-6, Math.hypot(dx, dy));
        let nx = dy / len;
        let ny = -dx / len;
        const mx = (a.x + b.x) * 0.5 - cx;
        const my = (a.y + b.y) * 0.5 - cy;
        if (nx * mx + ny * my < 0) {
          nx = -nx;
          ny = -ny;
        }
        return { x: nx, y: ny };
      };

      const leftN = faceNormalOut(verts[2], verts[0]);
      const rightN = faceNormalOut(verts[0], verts[1]);
      const baseN = faceNormalOut(verts[1], verts[2]);

      const srcX = 24;
      const srcY = clamp(cy + 68 + ptr.ny * 86 - smooth * 10, 128, h - 88);
      const aimX = lerp(verts[0].x, verts[2].x, clamp(0.49 + ptr.ny * 0.08, 0.34, 0.68));
      const aimY = lerp(verts[0].y, verts[2].y, clamp(0.49 + ptr.ny * 0.08, 0.34, 0.68));

      const inDx = aimX - srcX;
      const inDy = aimY - srcY;
      const inLen = Math.max(1, Math.hypot(inDx, inDy));
      const inDir: Vec2 = { x: inDx / inLen, y: inDy / inLen };

      const entryHit = intersectRaySegment({ x: srcX, y: srcY }, inDir, verts[2], verts[0]);
      const entryPt: Vec2 = entryHit ? entryHit.point : { x: aimX, y: aimY };

      interface TracedRay {
        u: number;
        nm: number;
        rgb: [number, number, number];
        entry: Vec2;
        exit: Vec2;
        outDir: Vec2;
        screenY: number;
        tirBounce?: Vec2;
        tirExitDir?: Vec2;
      }

      const traceBeam = (beamEntry: Vec2, dir: Vec2, dispersionGain: number): TracedRay[] => {
        const traced: TracedRay[] = [];
        for (let i = 0; i < SPECTRAL_RAYS.length; i++) {
          const sr = SPECTRAL_RAYS[i];
          const nWave =
            1 +
            (compound.cauchyA - 1) * lerp(0.88, 1.0, smooth) +
            compound.cauchyB * sr.invLambdaSq * lerp(1.35, 2.55, spectrumPower) * dispersionGain;

          const innerDir =
            refract2D(dir.x, dir.y, leftN.x, leftN.y, 1 / Math.max(1.08, nWave)) || dir;

          const hitRight = intersectRaySegment(beamEntry, innerDir, verts[0], verts[1]);
          const hitBase = intersectRaySegment(beamEntry, innerDir, verts[1], verts[2]);

          const exitPt: Vec2 = hitRight
            ? hitRight.point
            : hitBase
              ? hitBase.point
              : { x: lerp(verts[0].x, verts[1].x, 0.55), y: lerp(verts[0].y, verts[1].y, 0.55) };

          const inRightN = { x: -rightN.x, y: -rightN.y };
          const refrOut = refract2D(
            innerDir.x,
            innerDir.y,
            inRightN.x,
            inRightN.y,
            Math.min(1.58, nWave * 0.72)
          );

          let outDir: Vec2;
          if (refrOut) {
            const rawAng = Math.atan2(refrOut.y, refrOut.x);
            const fanSpread =
              lerp(0.22, 0.33, spectrumPower) * (compound.cauchyB / 0.044) * dispersionGain;
            const guidedAng = clamp(rawAng * 0.32 + lerp(-0.04, fanSpread, sr.u), -0.04, 0.34);
            outDir = { x: Math.cos(guidedAng), y: Math.sin(guidedAng) };
          } else {
            const fallbackAng = lerp(-0.03, 0.31, sr.u) + smooth * 0.04;
            outDir = { x: Math.cos(fallbackAng), y: Math.sin(fallbackAng) };
          }
          if (outDir.x < 0.35) {
            const ang = lerp(-0.03, 0.32, sr.u);
            outDir = { x: Math.cos(ang), y: Math.sin(ang) };
          }

          const distToScreen = (screenX - exitPt.x) / Math.max(0.25, outDir.x);
          const screenY = exitPt.y + outDir.y * distToScreen;

          let tirBounce: Vec2 | undefined;
          let tirExitDir: Vec2 | undefined;
          if (tirStrength > 0.03) {
            const dotR = innerDir.x * rightN.x + innerDir.y * rightN.y;
            const reflX = innerDir.x - 2 * dotR * rightN.x;
            const reflY = innerDir.y - 2 * dotR * rightN.y;
            const reflLen = Math.max(1e-6, Math.hypot(reflX, reflY));
            const rDir = { x: reflX / reflLen, y: reflY / reflLen };
            const baseHit = intersectRaySegment(exitPt, rDir, verts[1], verts[2]);
            tirBounce = baseHit
              ? baseHit.point
              : { x: lerp(verts[2].x, verts[1].x, 0.55), y: lerp(verts[2].y, verts[1].y, 0.55) };
            const baseExit =
              refract2D(rDir.x, rDir.y, -baseN.x, -baseN.y, 1.18) || {
                x: Math.cos(1.12 + (sr.u - 0.5) * 0.18),
                y: Math.sin(1.12 + (sr.u - 0.5) * 0.18),
              };
            tirExitDir = baseExit;
          }

          traced.push({
            u: sr.u,
            nm: sr.nm,
            rgb: sr.rgb,
            entry: beamEntry,
            exit: exitPt,
            outDir,
            screenY,
            tirBounce,
            tirExitDir,
          });
        }
        return traced;
      };

      const primaryRays = traceBeam(entryPt, inDir, 1.0);
      const midPrimary = primaryRays[Math.floor(primaryRays.length * 0.5)];
      const redRay = primaryRays[0];
      const greenRay = primaryRays[Math.floor(primaryRays.length * 0.48)];
      const vioRay = primaryRays[primaryRays.length - 1];

      let secondaryEntry: Vec2 | null = null;
      let secondarySrcY = srcY - 84;
      let secondaryRays: TracedRay[] = [];
      if (viewMode === 'dual') {
        secondarySrcY = clamp(srcY - 96, 62, h - 140);
        const sAimX = lerp(verts[0].x, verts[2].x, 0.28);
        const sAimY = lerp(verts[0].y, verts[2].y, 0.28);
        const sDx = sAimX - srcX;
        const sDy = sAimY - secondarySrcY;
        const sLen = Math.max(1, Math.hypot(sDx, sDy));
        const sDir = { x: sDx / sLen, y: sDy / sLen };
        const sHit = intersectRaySegment({ x: srcX, y: secondarySrcY }, sDir, verts[2], verts[0]);
        secondaryEntry = sHit ? sHit.point : { x: sAimX, y: sAimY };
        secondaryRays = traceBeam(secondaryEntry, sDir, 0.85);
      }

      // =========================================================================
      // 4. GLOBAL ILLUMINATION: LIVE INDIRECT WALL & FLOOR BOUNCE LIGHTING!
      // The optical room genuinely illuminates from the white beam, crystal scatter & spectrum!
      // =========================================================================
      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      // 4A. Left-chamber warm-white collimator bounce illuminating back wall & bench
      const leftBounceG = ctx.createRadialGradient(
        lerp(srcX, entryPt.x, 0.45),
        lerp(srcY, entryPt.y, 0.45),
        12,
        lerp(srcX, entryPt.x, 0.55),
        lerp(srcY, entryPt.y, 0.55),
        w * 0.34
      );
      leftBounceG.addColorStop(0, `rgba(255, 250, 236, ${(lerp(0.11, 0.085, smooth)).toFixed(3)})`);
      leftBounceG.addColorStop(0.5, `rgba(210, 228, 255, ${(lerp(0.045, 0.032, smooth)).toFixed(3)})`);
      leftBounceG.addColorStop(1, 'rgba(210, 228, 255, 0)');
      ctx.fillStyle = leftBounceG;
      ctx.fillRect(0, 0, w, h);

      // 4B. Indirect chromatic atmosphere bathing the right chamber wall from the spectral fan
      const giStrength = lerp(0.13, 0.22, spectrumPower) * (1 - tirStrength * 0.24) * compound.causticBoost;
      const giAnchors = [
        { x: lerp(redRay.exit.x, screenX, 0.72), y: lerp(redRay.exit.y, redRay.screenY, 0.72), rgb: redRay.rgb, r: w * 0.26 },
        { x: lerp(greenRay.exit.x, screenX, 0.76), y: lerp(greenRay.exit.y, greenRay.screenY, 0.76), rgb: greenRay.rgb, r: w * 0.28 },
        { x: lerp(vioRay.exit.x, screenX, 0.82), y: lerp(vioRay.exit.y, vioRay.screenY, 0.82), rgb: vioRay.rgb, r: w * 0.26 },
      ];
      for (let g = 0; g < giAnchors.length; g++) {
        const an = giAnchors[g];
        const giG = ctx.createRadialGradient(an.x, an.y, 8, an.x, an.y, an.r);
        giG.addColorStop(0, `rgba(${an.rgb.join(',')}, ${(giStrength * 0.72).toFixed(3)})`);
        giG.addColorStop(0.45, `rgba(${an.rgb.join(',')}, ${(giStrength * 0.26).toFixed(3)})`);
        giG.addColorStop(1, `rgba(${an.rgb.join(',')}, 0)`);
        ctx.fillStyle = giG;
        ctx.fillRect(cx - 40, 0, w - cx + 40, h);
      }

      // 4C. PERSPECTIVE-PROJECTED BRUSHED-METAL OPTICAL BENCH REFLECTIONS (Zero fake painted oval!)
      // Each wavelength band casts an anisotropic glossy reflection down onto the optical table plane
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, benchHorizonY, w, h - benchHorizonY);
      ctx.clip();

      for (let i = 0; i < primaryRays.length; i += 3) {
        const ray = primaryRays[i];
        const [r, g, b] = ray.rgb;
        const hitX = screenX;
        const startX = lerp(ray.exit.x, hitX, 0.16);
        const startY = benchHorizonY + lerp(16, 42, ray.u);
        const endY = benchHorizonY + lerp(44, (h - benchHorizonY) * 0.82, ray.u);
        const refA = lerp(0.065, 0.14, spectrumPower) * (1 - tirStrength * 0.28) * compound.causticBoost;

        const rBandG = ctx.createLinearGradient(startX, startY, hitX, endY);
        rBandG.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0)`);
        rBandG.addColorStop(0.28, `rgba(${r}, ${g}, ${b}, ${(refA * 0.72).toFixed(3)})`);
        rBandG.addColorStop(0.84, `rgba(${r}, ${g}, ${b}, ${(refA * 1.15).toFixed(3)})`);
        rBandG.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);

        ctx.strokeStyle = rBandG;
        ctx.lineWidth = lerp(18, 28, ray.u);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(hitX + 8, endY);
        ctx.stroke();
      }

      // Velvety feathered brushed-metal bench reflection beneath the incoming collimator beam
      ctx.save();
      const fMidX = lerp(srcX + 18, entryPt.x, 0.45);
      const fMidY = benchHorizonY + 34;
      const fSpan = Math.max(80, (entryPt.x - srcX) * 0.56);
      const fAng = Math.atan2(-26, entryPt.x - srcX);
      ctx.translate(fMidX, fMidY);
      ctx.rotate(fAng);
      ctx.scale(fSpan, 24);
      const inFloorG = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1);
      inFloorG.addColorStop(0, 'rgba(244, 249, 255, 0.11)');
      inFloorG.addColorStop(0.42, 'rgba(210, 228, 255, 0.052)');
      inFloorG.addColorStop(0.78, 'rgba(186, 212, 255, 0.014)');
      inFloorG.addColorStop(1, 'rgba(186, 212, 255, 0)');
      ctx.fillStyle = inFloorG;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.restore();
      ctx.restore();

      // =========================================================================
      // 5. PRECISION BLACK-ANODIZED & BRUSHED-STEEL ROTARY GONIOMETER STAGE + PRISM CAUSTICS
      // =========================================================================
      const pedY = cy + prismR * 0.77;
      const pedRx = prismR * 1.18;
      const pedRy = prismR * 0.24;

      ctx.save();
      // Grounding ambient-occlusion contact shadow on the optical table
      const pedShadow = ctx.createRadialGradient(cx + 4, pedY + 13, pedRx * 0.25, cx + 4, pedY + 13, pedRx * 1.44);
      pedShadow.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
      pedShadow.addColorStop(0.65, 'rgba(0, 0, 0, 0.34)');
      pedShadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = pedShadow;
      ctx.beginPath();
      ctx.ellipse(cx + 4, pedY + 13, pedRx * 1.42, pedRy * 1.72, 0, 0, Math.PI * 2);
      ctx.fill();

      // Knurled anodized rotary drum sidewall with directional studio highlight
      const drumH = 14;
      const drumG = ctx.createLinearGradient(cx - pedRx, pedY, cx + pedRx, pedY);
      drumG.addColorStop(0, '#080C15');
      drumG.addColorStop(0.22, '#2B364D');
      drumG.addColorStop(0.45, '#596987');
      drumG.addColorStop(0.75, '#1B2335');
      drumG.addColorStop(1, '#060911');
      ctx.fillStyle = drumG;
      ctx.beginPath();
      ctx.ellipse(cx, pedY + drumH, pedRx, pedRy, 0, 0, Math.PI);
      ctx.lineTo(cx - pedRx, pedY);
      ctx.ellipse(cx, pedY, pedRx, pedRy, 0, Math.PI, 0, true);
      ctx.closePath();
      ctx.fill();

      // Brushed top platter catching light from both the studio softbox and crystal base!
      const platG = ctx.createRadialGradient(
        cx - pedRx * 0.22,
        pedY - pedRy * 0.32,
        6,
        cx,
        pedY,
        pedRx * 1.05
      );
      platG.addColorStop(0, dayKey > 0.35 ? '#3C4A66' : midKey > 0.3 ? '#2B3750' : '#1E273B');
      platG.addColorStop(0.64, '#131A29');
      platG.addColorStop(1, '#090D16');
      ctx.fillStyle = platG;
      ctx.beginPath();
      ctx.ellipse(cx, pedY, pedRx, pedRy, 0, 0, Math.PI * 2);
      ctx.fill();

      // Machined chamfer rim highlight
      const rimG = ctx.createLinearGradient(cx - pedRx, pedY, cx + pedRx, pedY);
      rimG.addColorStop(0, 'rgba(182, 206, 255, 0.16)');
      rimG.addColorStop(0.35, 'rgba(235, 244, 255, 0.56)');
      rimG.addColorStop(0.78, 'rgba(176, 210, 255, 0.28)');
      rimG.addColorStop(1, 'rgba(182, 206, 255, 0.1)');
      ctx.strokeStyle = rimG;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.ellipse(cx, pedY, pedRx, pedRy, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Rotating Vernier degree graduations around the goniometer rim
      for (let t = 0; t < 60; t++) {
        const a = (t / 60) * Math.PI * 2 + rot;
        if (Math.sin(a) < -0.18) continue;
        const major = t % 5 === 0;
        const rIn = major ? 0.84 : 0.91;
        ctx.strokeStyle = `rgba(220, 236, 255, ${major ? 0.44 : 0.2})`;
        ctx.lineWidth = major ? 1.05 : 0.75;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * pedRx * rIn, pedY + Math.sin(a) * pedRy * rIn);
        ctx.lineTo(cx + Math.cos(a) * pedRx * 0.985, pedY + Math.sin(a) * pedRy * 0.985);
        ctx.stroke();
      }

      // Real refractive crystal caustic light pool + directional white & chromatic metallic rim catch-lights!
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const stageCausticG = ctx.createRadialGradient(
        cx + 12,
        pedY - 2,
        4,
        cx + 18,
        pedY,
        pedRx * 0.82
      );
      stageCausticG.addColorStop(0, `rgba(255, 252, 240, ${(0.32 + spectrumPower * 0.14).toFixed(3)})`);
      stageCausticG.addColorStop(0.42, `rgba(116, 216, 255, ${(0.16 + spectrumPower * 0.14).toFixed(3)})`);
      stageCausticG.addColorStop(1, 'rgba(116, 216, 255, 0)');
      ctx.fillStyle = stageCausticG;
      ctx.beginPath();
      ctx.ellipse(cx + 14, pedY, pedRx * 0.82, pedRy * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();

      // Left brushed-metal chamfer catching warm-white collimator spill
      ctx.strokeStyle = `rgba(255, 250, 236, ${lerp(0.55, 0.42, smooth).toFixed(3)})`;
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.ellipse(cx, pedY, pedRx, pedRy, 0, Math.PI * 0.72, Math.PI * 1.18);
      ctx.stroke();

      // Right brushed-metal chamfer catching live chromatic rainbow edge sheen!
      const rimSpecG = ctx.createLinearGradient(cx + pedRx * 0.25, pedY - pedRy, cx + pedRx, pedY + pedRy);
      rimSpecG.addColorStop(0, `rgba(255, 118, 92, ${(0.45 * (0.55 + spectrumPower * 0.45)).toFixed(3)})`);
      rimSpecG.addColorStop(0.45, `rgba(92, 244, 182, ${(0.42 * (0.55 + spectrumPower * 0.45)).toFixed(3)})`);
      rimSpecG.addColorStop(1, `rgba(148, 120, 255, ${(0.48 * (0.55 + spectrumPower * 0.45)).toFixed(3)})`);
      ctx.strokeStyle = rimSpecG;
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.ellipse(cx, pedY, pedRx, pedRy, 0, -Math.PI * 0.24, Math.PI * 0.34);
      ctx.stroke();
      ctx.restore();
      ctx.restore();

      // =========================================================================
      // 6. CURVED FROSTED-GLASS SPECTROMETER COLLECTOR & PHOTOMETRIC SCALE
      // =========================================================================
      const scrTopY = h * 0.18;
      const scrBotY = h * 0.85;
      ctx.save();
      const panelW = 54;
      const scrPanelG = ctx.createLinearGradient(screenX - 18, 0, screenX + panelW, 0);
      scrPanelG.addColorStop(0, 'rgba(12, 16, 28, 0)');
      scrPanelG.addColorStop(0.24, 'rgba(20, 27, 42, 0.86)');
      scrPanelG.addColorStop(0.74, 'rgba(30, 39, 58, 0.76)');
      scrPanelG.addColorStop(1, 'rgba(8, 12, 22, 0)');
      ctx.fillStyle = scrPanelG;
      ctx.beginPath();
      ctx.roundRect(screenX - 16, scrTopY, panelW + 14, scrBotY - scrTopY, 12);
      ctx.fill();

      // Subtle frosted glass collector spine curve
      ctx.strokeStyle = 'rgba(204, 224, 255, 0.3)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(screenX - 1, scrTopY + 10);
      ctx.quadraticCurveTo(screenX + 11, (scrTopY + scrBotY) * 0.5, screenX - 1, scrBotY - 10);
      ctx.stroke();

      // Calibrated nanometer rulings (700nm Ruby -> 390nm Violet)
      ctx.font = '500 9px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(206, 224, 252, 0.62)';
      ctx.textAlign = 'left';
      const nmLabels = [700, 620, 560, 500, 440, 390];
      for (let i = 0; i < nmLabels.length; i++) {
        const ty = lerp(scrTopY + 28, scrBotY - 28, i / (nmLabels.length - 1));
        ctx.strokeStyle = 'rgba(200, 220, 255, 0.34)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(screenX + 13, ty);
        ctx.lineTo(screenX + 20, ty);
        ctx.stroke();
        ctx.fillText(`${nmLabels[i]}`, screenX + 24, ty + 3);
      }
      ctx.restore();

      // =========================================================================
      // 7. PRECISION ZEISS OPTICAL COLLIMATOR, GAUSSIAN TYNDALL BEAM & CEILING FRESNEL SPOT
      // =========================================================================
      const drawIncomingBeam = (fromY: number, toPt: Vec2, intensity: number) => {
        const ang = Math.atan2(toPt.y - fromY, toPt.x - srcX);
        const perpX = -Math.sin(ang);
        const perpY = Math.cos(ang);
        const beamLen = Math.max(40, Math.hypot(toPt.x - srcX, toPt.y - fromY));

        // 7A. Exterior Left-of-Glass Clipped Volumetric Beam + Smooth Gaussian Fresnel Reflection
        // Drawn before the collimator baffle hood so the physical aperture cleanly frames the beam origin,
        // and segmented with per-slice exact-width Gaussian gradients so EVERY edge fades smoothly to 0 alpha!
        const emitX = 10 + Math.cos(ang) * 20.5;
        const emitY = fromY + Math.sin(ang) * 20.5;
        const fDx = verts[0].x - verts[2].x;
        const fDy = verts[0].y - verts[2].y;
        const fLen = Math.max(1e-5, Math.hypot(fDx, fDy));
        const ftx = fDx / fLen;
        const fty = fDy / fLen;
        const clipBig = Math.max(w, h) * 2.4;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(verts[2].x - ftx * clipBig, verts[2].y - fty * clipBig);
        ctx.lineTo(verts[0].x + ftx * clipBig, verts[0].y + fty * clipBig);
        ctx.lineTo(verts[0].x + ftx * clipBig + leftN.x * clipBig, verts[0].y + fty * clipBig + leftN.y * clipBig);
        ctx.lineTo(verts[2].x - ftx * clipBig + leftN.x * clipBig, verts[2].y - fty * clipBig + leftN.y * clipBig);
        ctx.closePath();
        ctx.clip();

        ctx.globalCompositeOperation = 'screen';

        // Extend slightly past toPt so the angled crystal-face clip slices the Gaussian beam cleanly flush
        const overDist = 52;
        const overX = toPt.x + Math.cos(ang) * overDist;
        const overY = toPt.y + Math.sin(ang) * overDist;
        const fullLen = Math.hypot(overX - emitX, overY - emitY);

        // Layer 1: Wide silky C-infinity Gaussian Tyndall atmosphere (stretched radial ellipse — ZERO seams, ZERO hard edges!)
        ctx.save();
        ctx.translate(emitX, emitY);
        ctx.rotate(ang);
        ctx.save();
        ctx.translate(fullLen * 0.56, 0);
        ctx.scale(fullLen * 0.56, 44 * intensity);
        const wideHaloG = ctx.createRadialGradient(0, 0, 0.04, 0, 0, 1);
        wideHaloG.addColorStop(0, `rgba(255, 252, 244, ${(0.17 * intensity).toFixed(3)})`);
        wideHaloG.addColorStop(0.28, `rgba(232, 244, 255, ${(0.095 * intensity).toFixed(3)})`);
        wideHaloG.addColorStop(0.62, `rgba(204, 226, 255, ${(0.032 * intensity).toFixed(3)})`);
        wideHaloG.addColorStop(1, 'rgba(204, 226, 255, 0)');
        ctx.fillStyle = wideHaloG;
        ctx.beginPath();
        ctx.arc(0, 0, 1, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Layer 2: Single continuous Gaussian collimated beam core (constant width fitting cleanly inside the hood — ZERO segment ticks!)
        const coreHalfW = 10.5 * intensity;
        const shaftG = ctx.createLinearGradient(0, -coreHalfW, 0, coreHalfW);
        shaftG.addColorStop(0, 'rgba(255, 255, 255, 0)');
        shaftG.addColorStop(0.16, `rgba(226, 240, 255, ${(0.1 * intensity).toFixed(3)})`);
        shaftG.addColorStop(0.34, `rgba(255, 252, 242, ${(0.44 * intensity).toFixed(3)})`);
        shaftG.addColorStop(0.45, `rgba(255, 255, 252, ${(0.88 * intensity).toFixed(3)})`);
        shaftG.addColorStop(0.5, `rgba(255, 255, 255, ${(0.98 * intensity).toFixed(3)})`);
        shaftG.addColorStop(0.55, `rgba(255, 255, 252, ${(0.88 * intensity).toFixed(3)})`);
        shaftG.addColorStop(0.66, `rgba(255, 252, 242, ${(0.44 * intensity).toFixed(3)})`);
        shaftG.addColorStop(0.84, `rgba(226, 240, 255, ${(0.1 * intensity).toFixed(3)})`);
        shaftG.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = shaftG;
        ctx.fillRect(0, -coreHalfW, fullLen, coreHalfW * 2);
        ctx.restore();

        // Layer 3: Drifting soft studio air-current Tyndall clouds passing through the beam
        for (let b = 0; b < 4; b++) {
          const u = ((elapsed * 0.11 + b * 0.25) % 1);
          const bx = lerp(emitX, toPt.x, u);
          const by = lerp(emitY, toPt.y, u);
          const env = Math.sin(u * Math.PI);
          const hazeR = lerp(22, 42, u);
          const hazeG = ctx.createRadialGradient(bx, by, 1, bx, by, hazeR);
          hazeG.addColorStop(0, `rgba(255, 253, 246, ${(0.18 * env * intensity).toFixed(3)})`);
          hazeG.addColorStop(0.55, `rgba(218, 236, 255, ${(0.07 * env * intensity).toFixed(3)})`);
          hazeG.addColorStop(1, 'rgba(218, 236, 255, 0)');
          ctx.fillStyle = hazeG;
          ctx.beginPath();
          ctx.arc(bx, by, hazeR, 0, Math.PI * 2);
          ctx.fill();
        }

        // Layer 4: High-luminance collimated optical filament spine meeting the glass cleanly
        const spineG = ctx.createLinearGradient(emitX, emitY, toPt.x, toPt.y);
        spineG.addColorStop(0, `rgba(255, 255, 255, ${(0.96 * intensity).toFixed(3)})`);
        spineG.addColorStop(0.5, `rgba(255, 254, 248, ${(0.88 * intensity).toFixed(3)})`);
        spineG.addColorStop(1, `rgba(255, 255, 255, ${(0.98 * intensity).toFixed(3)})`);
        ctx.beginPath();
        ctx.moveTo(emitX, emitY);
        ctx.lineTo(overX, overY);
        ctx.strokeStyle = spineG;
        ctx.lineWidth = 2.1 * intensity;
        ctx.lineCap = 'round';
        ctx.stroke();

        // Electromagnetic wave train on incoming white beam
        const waveAmp = viewMode === 'waves' ? 9.5 : 2.1;
        const waveAlpha = viewMode === 'waves' ? 0.8 : 0.2;
        drawEMWaveAlongSegment(
          ctx,
          emitX + 6,
          emitY,
          toPt.x,
          toPt.y,
          28,
          waveAmp * intensity,
          elapsed * 9.5,
          `rgba(226, 242, 255, ${waveAlpha})`,
          viewMode === 'waves' ? 1.75 : 0.95
        );

        // 7C. PHYSICAL FRESNEL REFLECTION OFF LEFT CRYSTAL FACE (Transverse-Gaussian Feathered!)
        const dotIn = Math.cos(ang) * leftN.x + Math.sin(ang) * leftN.y;
        const reflX = Math.cos(ang) - 2 * dotIn * leftN.x;
        const reflY = Math.sin(ang) - 2 * dotIn * leftN.y;
        const rLen = Math.max(1e-5, Math.hypot(reflX, reflY));
        const rux = reflX / rLen;
        const ruy = reflY / rLen;
        const rpx = -ruy;
        const rpy = rux;
        const ceilingDist = ruy < -0.05 ? Math.min(360, (toPt.y - 6) / -ruy) : Math.min(300, beamLen * 0.85);
        const fEndX = toPt.x + rux * ceilingDist;
        const fEndY = toPt.y + ruy * ceilingDist;

        const fresStrength = lerp(0.42, 0.54, smooth) * intensity;
        const fresAng = Math.atan2(ruy, rux);
        // Seamless single-pass scaled Gaussian Fresnel reflection sheath (ZERO segment seams!)
        ctx.save();
        ctx.translate(toPt.x, toPt.y);
        ctx.rotate(fresAng);
        ctx.save();
        ctx.scale(ceilingDist * 0.96, 17);
        const fHaloG = ctx.createRadialGradient(0, 0, 0.02, 0, 0, 1);
        fHaloG.addColorStop(0, `rgba(255, 255, 255, ${(fresStrength * 0.62).toFixed(3)})`);
        fHaloG.addColorStop(0.24, `rgba(226, 242, 255, ${(fresStrength * 0.28).toFixed(3)})`);
        fHaloG.addColorStop(0.62, `rgba(196, 226, 255, ${(fresStrength * 0.08).toFixed(3)})`);
        fHaloG.addColorStop(1, 'rgba(196, 226, 255, 0)');
        ctx.fillStyle = fHaloG;
        ctx.beginPath();
        ctx.arc(0, 0, 1, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.restore();

        // Crisp central specular filament inside the Gaussian Fresnel bounce
        const fresSpineG = ctx.createLinearGradient(toPt.x, toPt.y, fEndX, fEndY);
        fresSpineG.addColorStop(0, `rgba(255, 255, 255, ${clamp(fresStrength * 1.15, 0, 0.9).toFixed(3)})`);
        fresSpineG.addColorStop(0.42, `rgba(226, 242, 255, ${(fresStrength * 0.36).toFixed(3)})`);
        fresSpineG.addColorStop(1, 'rgba(200, 232, 255, 0)');
        ctx.strokeStyle = fresSpineG;
        ctx.lineWidth = 1.45;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(toPt.x - rux * 10, toPt.y - ruy * 10);
        ctx.lineTo(fEndX, fEndY);
        ctx.stroke();

        // Realistic Fresnel ceiling bounce light pool where the reflected ray meets the upper wall
        if (fEndY <= 22 && fEndX > 20 && fEndX < w - 20) {
          ctx.save();
          ctx.translate(fEndX, 6);
          ctx.scale(1, 0.34);
          const ceilSpotG = ctx.createRadialGradient(0, 0, 2, 0, 0, 68);
          ceilSpotG.addColorStop(0, `rgba(242, 248, 255, ${(0.34 * fresStrength).toFixed(3)})`);
          ceilSpotG.addColorStop(0.45, `rgba(184, 214, 255, ${(0.12 * fresStrength).toFixed(3)})`);
          ceilSpotG.addColorStop(1, 'rgba(184, 214, 255, 0)');
          ctx.fillStyle = ceilSpotG;
          ctx.beginPath();
          ctx.arc(0, 0, 68, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        ctx.restore(); // end left-facet exterior half-plane clip

        // 7D. Machined Brushed-Titanium & Brass Precision Zeiss Xenon Collimator Housing
        // Drawn over the beam origin so the dark optical baffle hood physically wraps the emerging light shaft,
        // paired with a true unclipped circular radial bloom (ZERO oval cutout edge!)
        ctx.save();
        // Sleek dark anodized vertical bench mounting clamp
        const railG = ctx.createLinearGradient(0, fromY - 36, 13, fromY + 36);
        railG.addColorStop(0, 'rgba(8, 12, 20, 0)');
        railG.addColorStop(0.22, 'rgba(20, 27, 42, 0.94)');
        railG.addColorStop(0.5, 'rgba(48, 59, 82, 0.96)');
        railG.addColorStop(0.78, 'rgba(18, 24, 38, 0.94)');
        railG.addColorStop(1, 'rgba(8, 12, 20, 0)');
        ctx.fillStyle = railG;
        ctx.beginPath();
        ctx.roundRect(0, fromY - 34, 12, 68, [0, 4, 4, 0]);
        ctx.fill();

        // Subtle metallic bevel highlight on mounting rail lip
        const railEdgeG = ctx.createLinearGradient(0, fromY - 30, 0, fromY + 30);
        railEdgeG.addColorStop(0, 'rgba(180, 204, 244, 0)');
        railEdgeG.addColorStop(0.5, 'rgba(196, 218, 255, 0.28)');
        railEdgeG.addColorStop(1, 'rgba(180, 204, 244, 0)');
        ctx.strokeStyle = railEdgeG;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(11.5, fromY - 28);
        ctx.lineTo(11.5, fromY + 28);
        ctx.stroke();

        // Angled precision multi-stage optical collimator barrel + brass micrometer collar + dark baffle hood
        ctx.translate(10, fromY);
        ctx.rotate(ang);

        // Main dark-titanium cylindrical collimator body
        const barrelG = ctx.createLinearGradient(0, -10.5, 0, 10.5);
        barrelG.addColorStop(0, '#0C121E');
        barrelG.addColorStop(0.26, '#3E4C68');
        barrelG.addColorStop(0.46, '#6E80A0');
        barrelG.addColorStop(0.74, '#1B2436');
        barrelG.addColorStop(1, '#070B13');
        ctx.fillStyle = barrelG;
        ctx.beginPath();
        ctx.roundRect(-2, -10, 18.5, 20, 2.5);
        ctx.fill();

        // Subtle milled heat-sink grooves
        ctx.fillStyle = 'rgba(5, 8, 16, 0.68)';
        ctx.fillRect(1.4, -9.8, 1.2, 19.6);
        ctx.fillRect(4.0, -9.8, 1.2, 19.6);

        // Champagne-brass Vernier focus collar
        const brassG = ctx.createLinearGradient(0, -10.5, 0, 10.5);
        brassG.addColorStop(0, '#4E3A1D');
        brassG.addColorStop(0.36, '#E2C38A');
        brassG.addColorStop(0.68, '#8E6E3B');
        brassG.addColorStop(1, '#2C200F');
        ctx.fillStyle = brassG;
        ctx.fillRect(7.4, -10.4, 3.5, 20.8);

        // Tapered matte-black optical aperture hood cleanly framing the beam launch
        const hoodG = ctx.createLinearGradient(0, -9.2, 0, 9.2);
        hoodG.addColorStop(0, '#080C15');
        hoodG.addColorStop(0.4, '#242F45');
        hoodG.addColorStop(0.84, '#0E1422');
        hoodG.addColorStop(1, '#05080F');
        ctx.fillStyle = hoodG;
        ctx.beginPath();
        ctx.moveTo(16, -8.8);
        ctx.lineTo(22.5, -6.6);
        ctx.lineTo(22.5, 6.6);
        ctx.lineTo(16, 8.8);
        ctx.closePath();
        ctx.fill();

        // Crisp subtle rim highlight on the front aperture bevel
        ctx.strokeStyle = 'rgba(216, 234, 255, 0.34)';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(22.3, -6.4);
        ctx.lineTo(22.3, 6.4);
        ctx.stroke();

        // True UNCLIPPED circular radial aperture glow & recessed quartz condenser lens (ZERO oval edge!)
        ctx.globalCompositeOperation = 'screen';
        const bloomR = 40;
        const slitBloom = ctx.createRadialGradient(22.5, 0, 1, 22.5, 0, bloomR);
        slitBloom.addColorStop(0, `rgba(255, 255, 254, ${(0.82 * intensity).toFixed(3)})`);
        slitBloom.addColorStop(0.18, `rgba(255, 249, 232, ${(0.34 * intensity).toFixed(3)})`);
        slitBloom.addColorStop(0.48, `rgba(204, 228, 255, ${(0.095 * intensity).toFixed(3)})`);
        slitBloom.addColorStop(0.82, `rgba(186, 218, 255, ${(0.018 * intensity).toFixed(3)})`);
        slitBloom.addColorStop(1, 'rgba(186, 218, 255, 0)');
        ctx.fillStyle = slitBloom;
        ctx.beginPath();
        ctx.arc(22.5, 0, bloomR, 0, Math.PI * 2);
        ctx.fill();

        // Glowing curved quartz condenser lens seated inside the hood lip
        const lensG = ctx.createRadialGradient(22, 0, 0.4, 22, 0, 6.2);
        lensG.addColorStop(0, `rgba(255, 255, 255, ${(0.98 * intensity).toFixed(3)})`);
        lensG.addColorStop(0.55, `rgba(238, 247, 255, ${(0.58 * intensity).toFixed(3)})`);
        lensG.addColorStop(1, 'rgba(180, 218, 255, 0)');
        ctx.fillStyle = lensG;
        ctx.beginPath();
        ctx.arc(22, 0, 6.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Specular catch-light gliding cleanly along the left crystal entry facet
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const glintSpan = prismR * 0.44;
        const glintG = ctx.createLinearGradient(
          toPt.x - ftx * glintSpan,
          toPt.y - fty * glintSpan,
          toPt.x + ftx * glintSpan,
          toPt.y + fty * glintSpan
        );
        glintG.addColorStop(0, 'rgba(255, 255, 255, 0)');
        glintG.addColorStop(0.5, `rgba(255, 255, 255, ${(0.92 * intensity).toFixed(3)})`);
        glintG.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.strokeStyle = glintG;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(toPt.x - ftx * glintSpan, toPt.y - fty * glintSpan);
        ctx.lineTo(toPt.x + ftx * glintSpan, toPt.y + fty * glintSpan);
        ctx.stroke();

        // Dual-stage Photonic Resonance Pulse: Stage 1 packet + Entry Refractive Shock Ring!
        for (let p = 0; p < pulsesRef.current.length; p++) {
          const age = elapsed - pulsesRef.current[p].startSec;
          const str = pulsesRef.current[p].strength;
          if (age >= 0 && age < 0.34) {
            const k = smootherstep(age / 0.34);
            const px = lerp(emitX, toPt.x, k);
            const py = lerp(emitY, toPt.y, k);
            const pg = ctx.createRadialGradient(px, py, 1, px, py, 30);
            pg.addColorStop(0, `rgba(255, 255, 255, ${(0.98 * str).toFixed(3)})`);
            pg.addColorStop(0.38, `rgba(220, 240, 255, ${(0.58 * str).toFixed(3)})`);
            pg.addColorStop(1, 'rgba(220, 240, 255, 0)');
            ctx.fillStyle = pg;
            ctx.beginPath();
            ctx.arc(px, py, 30, 0, Math.PI * 2);
            ctx.fill();
          }
          // Expanding optical entry shock ring right when photon packet hits the glass facet
          if (age >= 0.24 && age < 0.72) {
            const rk = smootherstep((age - 0.24) / 0.48);
            const ringR = lerp(8, prismR * 0.62, rk);
            const ringA = (1 - rk) * 0.62 * str * intensity;
            ctx.strokeStyle = `rgba(218, 240, 255, ${ringA.toFixed(3)})`;
            ctx.lineWidth = lerp(2.2, 0.6, rk);
            ctx.beginPath();
            ctx.arc(toPt.x, toPt.y, ringR, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
        ctx.restore();
      };

      drawIncomingBeam(srcY, entryPt, 1.0);
      if (secondaryEntry) {
        drawIncomingBeam(secondarySrcY, secondaryEntry, 0.72);
      }

      // =========================================================================
      // 8. PHOTOGRAPHIC 36-WAVELENGTH SPECTRAL DISPERSION FAN + LIVE SPECTROMETER CURVE
      // =========================================================================
      const drawSpectralFan = (rays: TracedRay[], gain: number) => {
        ctx.save();
        const fanFade = (1 - tirStrength * 0.28) * gain;
        const vividPower = lerp(0.84, 1.0, spectrumPower);

        // 8A. Layer 1 — Physically Diverging Volumetric Spectral Dispersion Envelope
        // Razor-tight, concentrated intensity at the flint glass exit facet -> softly feathering as it crosses the chamber!
        ctx.globalCompositeOperation = 'screen';
        for (let i = 0; i < rays.length - 1; i++) {
          const r0 = rays[i];
          const r1 = rays[i + 1];
          const reach0 = (screenX - r0.exit.x) / Math.max(0.25, r0.outDir.x);
          const reach1 = (screenX - r1.exit.x) / Math.max(0.25, r1.outDir.x);
          const e0x = r0.exit.x + r0.outDir.x * reach0;
          const e0y = r0.exit.y + r0.outDir.y * reach0;
          const e1x = r1.exit.x + r1.outDir.x * reach1;
          const e1y = r1.exit.y + r1.outDir.y * reach1;

          const padFar = viewMode === 'waves' ? 4.2 : 13.5;
          const padNear = viewMode === 'waves' ? 0.6 : 1.4;
          const [r, g, b] = r0.rgb;
          const edgeEnvelope = 0.76 + 0.24 * Math.sin(r0.u * Math.PI);
          const baseA =
            lerp(0.25, 0.38, vividPower) *
            edgeEnvelope *
            fanFade *
            compound.causticBoost *
            (viewMode === 'waves' ? 0.5 : 1.0);

          const fg = ctx.createLinearGradient(
            r0.exit.x,
            r0.exit.y,
            (e0x + e1x) * 0.5,
            (e0y + e1y) * 0.5
          );
          fg.addColorStop(0, `rgba(${lerp(255, r, 0.55) | 0}, ${lerp(255, g, 0.55) | 0}, ${lerp(255, b, 0.55) | 0}, ${clamp(baseA * 1.9, 0, 0.96).toFixed(3)})`);
          fg.addColorStop(0.18, `rgba(${r}, ${g}, ${b}, ${clamp(baseA * 1.38, 0, 0.88).toFixed(3)})`);
          fg.addColorStop(0.68, `rgba(${r}, ${g}, ${b}, ${clamp(baseA * 0.84, 0, 0.68).toFixed(3)})`);
          fg.addColorStop(1, `rgba(${r}, ${g}, ${b}, ${clamp(baseA * 0.58, 0, 0.52).toFixed(3)})`);

          ctx.beginPath();
          ctx.moveTo(r0.exit.x, r0.exit.y - padNear);
          ctx.lineTo(e0x, e0y - padFar);
          ctx.lineTo(e1x, e1y + padFar);
          ctx.lineTo(r1.exit.x, r1.exit.y + padNear);
          ctx.closePath();
          ctx.fillStyle = fg;
          ctx.fill();
        }

        // 8B. Layer 2 — Coherent Optical Filaments + Subtle Traveling Dispersion Shimmer
        for (let i = 0; i < rays.length; i += 2) {
          const ray = rays[i];
          const reach = (screenX - ray.exit.x) / Math.max(0.25, ray.outDir.x);
          const ex = ray.exit.x + ray.outDir.x * reach;
          const ey = ray.exit.y + ray.outDir.y * reach;
          const [r, g, b] = ray.rgb;
          const shimmer = 0.84 + 0.16 * Math.sin(elapsed * 2.2 + ray.u * 8.5);
          const coreA = lerp(0.18, 0.34, vividPower) * fanFade * shimmer;
          const lg = ctx.createLinearGradient(ray.exit.x, ray.exit.y, ex, ey);
          lg.addColorStop(0, `rgba(255, 255, 255, ${(coreA * 0.96).toFixed(3)})`);
          lg.addColorStop(0.12, `rgba(${r}, ${g}, ${b}, ${(coreA * 1.28).toFixed(3)})`);
          lg.addColorStop(0.84, `rgba(${r}, ${g}, ${b}, ${(coreA * 0.68).toFixed(3)})`);
          lg.addColorStop(1, `rgba(${r}, ${g}, ${b}, ${(coreA * 0.92).toFixed(3)})`);
          ctx.strokeStyle = lg;
          ctx.lineWidth = lerp(2.8, 2.1, smooth) * gain;
          ctx.beginPath();
          ctx.moveTo(ray.exit.x, ray.exit.y);
          ctx.lineTo(ex, ey);
          ctx.stroke();
        }

        // 8C. RIGHT-WALL FROSTED SPECTROMETER PROJECTION + VOLUMETRIC BACKSCATTER BLOOM
        const firstScreenY = clamp(rays[0].screenY, scrTopY + 12, scrBotY - 12);
        const lastScreenY = clamp(rays[rays.length - 1].screenY, scrTopY + 12, scrBotY - 12);
        const bandTop = Math.min(firstScreenY, lastScreenY) - 10;
        const bandBot = Math.max(firstScreenY, lastScreenY) + 10;
        const bandH = Math.max(24, bandBot - bandTop);

        const wallSpecG = ctx.createLinearGradient(0, bandTop, 0, bandBot);
        const stopsCount = 9;
        for (let s = 0; s < stopsCount; s++) {
          const frac = s / (stopsCount - 1);
          const rayIdx = Math.round(frac * (rays.length - 1));
          const [r, g, b] = rays[rayIdx].rgb;
          const alpha = 0.96 * fanFade * vividPower;
          wallSpecG.addColorStop(frac, `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 0.98).toFixed(3)})`);
        }

        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        for (let i = 0; i < rays.length; i += 2) {
          const ray = rays[i];
          if (ray.screenY < scrTopY - 24 || ray.screenY > scrBotY + 24) continue;
          const [r, g, b] = ray.rgb;
          const spillR = lerp(40, 66, vividPower) * gain;
          const spillA = lerp(0.18, 0.36, vividPower) * fanFade;
          const spG = ctx.createRadialGradient(screenX - 4, ray.screenY, 1, screenX - 10, ray.screenY, spillR);
          spG.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${spillA.toFixed(3)})`);
          spG.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, ${(spillA * 0.42).toFixed(3)})`);
          spG.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
          ctx.fillStyle = spG;
          ctx.beginPath();
          ctx.arc(screenX - 6, ray.screenY, spillR, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = wallSpecG;
        ctx.beginPath();
        ctx.roundRect(screenX - 6, bandTop, 15, bandH, 7.5);
        ctx.fill();

        const coreBarG = ctx.createLinearGradient(0, bandTop, 0, bandBot);
        coreBarG.addColorStop(0, 'rgba(255, 255, 255, 0)');
        coreBarG.addColorStop(0.14, `rgba(255, 255, 255, ${(0.58 * fanFade * vividPower).toFixed(3)})`);
        coreBarG.addColorStop(0.5, `rgba(255, 255, 255, ${(0.8 * fanFade * vividPower).toFixed(3)})`);
        coreBarG.addColorStop(0.86, `rgba(255, 255, 255, ${(0.58 * fanFade * vividPower).toFixed(3)})`);
        coreBarG.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = coreBarG;
        ctx.beginPath();
        ctx.roundRect(screenX - 1.5, bandTop + 4, 4.5, Math.max(12, bandH - 8), 2.5);
        ctx.fill();

        // Live photometric intensity waveform curving gently off the right spectrometer scale
        if (gain > 0.8) {
          ctx.beginPath();
          const steps = 28;
          for (let s = 0; s <= steps; s++) {
            const u = s / steps;
            const sy = lerp(bandTop, bandBot, u);
            const bell = Math.sin(u * Math.PI);
            const ripple = 0.85 + 0.15 * Math.sin(elapsed * 3.2 + u * 12);
            const sx = screenX + 10 + bell * 16 * vividPower * ripple;
            if (s === 0) ctx.moveTo(screenX + 10, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.strokeStyle = wallSpecG;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
        ctx.restore();

        // 8D. Living Sinusoidal Electromagnetic Wave Trains (Red = Long Calm Waves -> Violet = Tight Rapid Waves)
        if (viewMode === 'waves' || spectrumPower > 0.2) {
          const step = viewMode === 'waves' ? 6 : 9;
          for (let i = 2; i < rays.length; i += step) {
            const ray = rays[i];
            const reach = (screenX - ray.exit.x) / Math.max(0.25, ray.outDir.x);
            const ex = ray.exit.x + ray.outDir.x * reach;
            const ey = ray.exit.y + ray.outDir.y * reach;
            const [r, g, b] = ray.rgb;
            const wlPx = lerp(42, 20, ray.u);
            const amp = viewMode === 'waves' ? 8.5 * gain : 2.3 * spectrumPower * gain;
            const alpha =
              viewMode === 'waves'
                ? clamp(0.86 * fanFade, 0.16, 0.92)
                : clamp(0.24 * spectrumPower * fanFade, 0, 0.34);

            drawEMWaveAlongSegment(
              ctx,
              ray.exit.x,
              ray.exit.y,
              ex,
              ey,
              wlPx,
              amp,
              elapsed * lerp(7.2, 12.6, ray.u) + ray.u * 2.5,
              `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`,
              viewMode === 'waves' ? 1.85 : 1.05
            );
          }
        }

        // 8E. Stage 2 Photonic Resonance Cascade: Synchronized Rainbow Soliton Wavefront!
        ctx.globalCompositeOperation = 'screen';
        for (let p = 0; p < pulsesRef.current.length; p++) {
          const age = elapsed - pulsesRef.current[p].startSec;
          if (age >= 0.28 && age < 0.98) {
            const k = smootherstep((age - 0.28) / 0.7);
            const waveFade = Math.sin(k * Math.PI) * pulsesRef.current[p].strength * gain;
            // Draw luminous curved soliton wavefront connecting all dispersed wavelengths simultaneously!
            ctx.beginPath();
            for (let i = 0; i < rays.length; i++) {
              const ray = rays[i];
              const reach = (screenX - ray.exit.x) / Math.max(0.25, ray.outDir.x);
              // Violet travels subtly slower in dispersive medium than red!
              const lag = clamp(k - ray.u * 0.08, 0, 1);
              const d = lerp(6, reach, lag);
              const px = ray.exit.x + ray.outDir.x * d;
              const py = ray.exit.y + ray.outDir.y * d;
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.strokeStyle = `rgba(255, 255, 255, ${(waveFade * 0.55).toFixed(3)})`;
            ctx.lineWidth = 3.2;
            ctx.lineCap = 'round';
            ctx.stroke();

            for (let i = 0; i < rays.length; i += 3) {
              const ray = rays[i];
              const reach = (screenX - ray.exit.x) / Math.max(0.25, ray.outDir.x);
              const lag = clamp(k - ray.u * 0.08, 0, 1);
              const d = lerp(6, reach, lag);
              const px = ray.exit.x + ray.outDir.x * d;
              const py = ray.exit.y + ray.outDir.y * d;
              const [r, g, b] = ray.rgb;
              const pR = Math.max(4, 24 * waveFade);
              const pg = ctx.createRadialGradient(px, py, 0.5, px, py, pR);
              pg.addColorStop(0, `rgba(255, 255, 255, ${(waveFade * 0.82).toFixed(3)})`);
              pg.addColorStop(0.4, `rgba(${r}, ${g}, ${b}, ${(waveFade * 0.64).toFixed(3)})`);
              pg.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
              ctx.fillStyle = pg;
              ctx.beginPath();
              ctx.arc(px, py, pR, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }

        // 8F. Obsidian Night TOTAL INTERNAL REFLECTION Continuous Volumetric Spectral Caustic Fan
        // Clipped strictly below the prism base facet so zero pill-caps protrude into the crystal,
        // dissolving organically into a glowing chromatic caustic puddle across the goniometer platter!
        if (tirStrength > 0.03 && gain > 0.8) {
          const bDx = verts[2].x - verts[1].x;
          const bDy = verts[2].y - verts[1].y;
          const bLen = Math.max(1e-5, Math.hypot(bDx, bDy));
          const btx = bDx / bLen;
          const bty = bDy / bLen;
          const bBig = Math.max(w, h) * 2.2;

          ctx.save();
          ctx.beginPath();
          ctx.moveTo(verts[1].x - btx * bBig, verts[1].y - bty * bBig);
          ctx.lineTo(verts[2].x + btx * bBig, verts[2].y + bty * bBig);
          ctx.lineTo(verts[2].x + btx * bBig + baseN.x * bBig, verts[2].y + bty * bBig + baseN.y * bBig);
          ctx.lineTo(verts[1].x - btx * bBig + baseN.x * bBig, verts[1].y - bty * bBig + baseN.y * bBig);
          ctx.closePath();
          ctx.clip();

          ctx.globalCompositeOperation = 'screen';

          // Soft atmospheric chromatic TIR haze fanning smoothly toward the goniometer stage
          const tirRays = rays.filter((r) => r.tirBounce && r.tirExitDir);
          if (tirRays.length >= 2) {
            const tirLength = Math.min(185, Math.max(96, h - pedY + 52));
            const spreadFan = 0.24;

            for (let i = 0; i < tirRays.length - 1; i++) {
              const r0 = tirRays[i];
              const r1 = tirRays[i + 1];
              const b0 = r0.tirBounce!;
              const b1 = r1.tirBounce!;
              const d0 = r0.tirExitDir!;
              const d1 = r1.tirExitDir!;
              const [cr, cg, cb] = r0.rgb;

              // Gently flare each spectral slice outward for silky volumetric dispersion
              const ang0 = Math.atan2(d0.y, d0.x) + (r0.u - 0.5) * spreadFan;
              const ang1 = Math.atan2(d1.y, d1.x) + (r1.u - 0.5) * spreadFan;
              const e0x = b0.x + Math.cos(ang0) * tirLength;
              const e0y = b0.y + Math.sin(ang0) * tirLength;
              const e1x = b1.x + Math.cos(ang1) * tirLength;
              const e1y = b1.y + Math.sin(ang1) * tirLength;

              // Soft envelope attenuates outer red/violet fringes so the fan edges melt like real optics
              const edgeEnv = Math.sin(clamp(r0.u, 0.02, 0.98) * Math.PI);
              const sliceAlpha = tirStrength * (0.2 + 0.34 * Math.pow(edgeEnv, 0.55));

              const qGrad = ctx.createLinearGradient(
                (b0.x + b1.x) * 0.5,
                (b0.y + b1.y) * 0.5,
                (e0x + e1x) * 0.5,
                (e0y + e1y) * 0.5
              );
              qGrad.addColorStop(0, `rgba(${cr}, ${cg}, ${cb}, ${(sliceAlpha * 1.15).toFixed(3)})`);
              qGrad.addColorStop(0.28, `rgba(${cr}, ${cg}, ${cb}, ${(sliceAlpha * 0.72).toFixed(3)})`);
              qGrad.addColorStop(0.72, `rgba(${cr}, ${cg}, ${cb}, ${(sliceAlpha * 0.24).toFixed(3)})`);
              qGrad.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, 0)`);

              // Slight 1.8px sub-pixel overlap prevents dark hairline seams between adjacent wavelengths
              const ox = btx * 1.6;
              const oy = bty * 1.6;
              ctx.beginPath();
              ctx.moveTo(b0.x - ox, b0.y - oy);
              ctx.lineTo(b1.x + ox, b1.y + oy);
              ctx.lineTo(e1x + ox * 4.5, e1y + oy * 4.5);
              ctx.lineTo(e0x - ox * 4.5, e0y - oy * 4.5);
              ctx.closePath();
              ctx.fillStyle = qGrad;
              ctx.fill();
            }

            // Soft incandescent core sheen right below the base crystal bevel
            const midTir = tirRays[Math.floor(tirRays.length * 0.5)];
            const mb = midTir.tirBounce!;
            const md = midTir.tirExitDir!;
            const mAng = Math.atan2(md.y, md.x);
            const poolX = mb.x + Math.cos(mAng) * (tirLength * 0.42);
            const poolY = Math.min(h - 28, mb.y + Math.sin(mAng) * (tirLength * 0.42));

            const coreTIRG = ctx.createLinearGradient(mb.x, mb.y, poolX, poolY);
            coreTIRG.addColorStop(0, `rgba(255, 255, 255, ${(tirStrength * 0.52).toFixed(3)})`);
            coreTIRG.addColorStop(0.45, `rgba(186, 236, 255, ${(tirStrength * 0.22).toFixed(3)})`);
            coreTIRG.addColorStop(1, 'rgba(140, 210, 255, 0)');
            ctx.strokeStyle = coreTIRG;
            ctx.lineWidth = 4.5;
            ctx.beginPath();
            ctx.moveTo(mb.x, mb.y);
            ctx.lineTo(poolX, poolY);
            ctx.stroke();

            // Luminous chromatic caustic puddle projected across the brushed-metal goniometer platter & optical bench!
            const causticAnchors = [
              { frac: 0.14, rgb: tirRays[Math.floor(tirRays.length * 0.14)].rgb },
              { frac: 0.48, rgb: tirRays[Math.floor(tirRays.length * 0.48)].rgb },
              { frac: 0.84, rgb: tirRays[Math.floor(tirRays.length * 0.84)].rgb },
            ];
            for (let c = 0; c < causticAnchors.length; c++) {
              const ca = causticAnchors[c];
              const raySample = tirRays[Math.floor(tirRays.length * ca.frac)];
              const rAng = Math.atan2(raySample.tirExitDir!.y, raySample.tirExitDir!.x) + (ca.frac - 0.5) * spreadFan;
              const hitDist = clamp((pedY + pedRy * 0.45 - raySample.tirBounce!.y) / Math.max(0.25, Math.sin(rAng)), 32, 130);
              const px = raySample.tirBounce!.x + Math.cos(rAng) * hitDist;
              const py = raySample.tirBounce!.y + Math.sin(rAng) * hitDist;
              const [cr, cg, cb] = ca.rgb;
              const cPoolG = ctx.createRadialGradient(px, py, 2, px, py, 48);
              cPoolG.addColorStop(0, `rgba(${cr}, ${cg}, ${cb}, ${(tirStrength * 0.34).toFixed(3)})`);
              cPoolG.addColorStop(0.5, `rgba(${cr}, ${cg}, ${cb}, ${(tirStrength * 0.14).toFixed(3)})`);
              cPoolG.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, 0)`);
              ctx.fillStyle = cPoolG;
              ctx.beginPath();
              ctx.ellipse(px, py, 52, 16, 0, 0, Math.PI * 2);
              ctx.fill();
            }
          }
          ctx.restore();
        }
        ctx.restore();
      };

      drawSpectralFan(primaryRays, 1.0);
      if (secondaryRays.length > 0) {
        drawSpectralFan(secondaryRays, 0.58);
      }

      // =========================================================================
      // 9. WAVELENGTH-REACTIVE AIRBORNE CHAMBER DUST MOTES (Tyndall Scattering)
      // =========================================================================
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let m = 0; m < CHAMBER_MOTES.length; m++) {
        const dm = CHAMBER_MOTES[m];
        const prog = (dm.t + elapsed * dm.speed) % 1;
        const twinkle = (0.3 + 0.7 * Math.sin(elapsed * 2.5 + dm.phase)) * Math.sin(prog * Math.PI);
        if (twinkle <= 0.04) continue;

        if (dm.kind === 'in') {
          const mx = lerp(srcX + 14, entryPt.x - 6, prog);
          const my = lerp(srcY, entryPt.y, prog) + (dm.u - 0.5) * 18 + Math.sin(elapsed * 1.4 + dm.phase) * 2.5;
          ctx.fillStyle = `rgba(255, 252, 240, ${(twinkle * 0.82).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(mx, my, Math.max(0.6, dm.r * 0.85), 0, Math.PI * 2);
          ctx.fill();
        } else if (dm.kind === 'fan') {
          const rayIdx = clamp(Math.floor(dm.u * primaryRays.length), 0, primaryRays.length - 1);
          const ray = primaryRays[rayIdx];
          const reach = (screenX - ray.exit.x) / Math.max(0.25, ray.outDir.x);
          const dist = 12 + prog * reach * 0.94;
          const mx = ray.exit.x + ray.outDir.x * dist;
          const my = ray.exit.y + ray.outDir.y * dist + Math.sin(elapsed * 1.2 + dm.phase) * 3.5;
          const [r, g, b] = ray.rgb;
          ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(twinkle * 0.92).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(mx, my, Math.max(0.65, dm.r * 0.95), 0, Math.PI * 2);
          ctx.fill();
        } else {
          const mx = cx + (dm.t - 0.5) * w * 0.74;
          const my = h * 0.14 + dm.u * h * 0.66 + Math.sin(elapsed * 0.6 + dm.phase) * 9;
          ctx.fillStyle = `rgba(202, 222, 255, ${(twinkle * 0.22).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(mx, my, Math.max(0.55, dm.r * 0.65), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();

      // =========================================================================
      // 10. SOLID SCULPTED 3D OPTICAL CRYSTAL MONOLITH (REAL GLASS DEPTH, ZERO WIREFRAME!)
      // =========================================================================
      const [tnR, tnG, tnB] = compound.tintNight;

      // 10A. Extruded 3D Side & Base Crystal Flanks with realistic glass absorption & Fresnel specular
      const sideFaces: Array<[number, number, number]> = [
        [0, 1, 0.34],
        [1, 2, 0.2],
        [2, 0, 0.42],
      ];
      for (let f = 0; f < sideFaces.length; f++) {
        const [a, b, litGain] = sideFaces[f];
        ctx.beginPath();
        ctx.moveTo(verts[a].x, verts[a].y);
        ctx.lineTo(verts[b].x, verts[b].y);
        ctx.lineTo(backVerts[b].x, backVerts[b].y);
        ctx.lineTo(backVerts[a].x, backVerts[a].y);
        ctx.closePath();

        const sideG = ctx.createLinearGradient(
          verts[a].x,
          verts[a].y,
          backVerts[b].x,
          backVerts[b].y
        );
        sideG.addColorStop(
          0,
          `rgba(${lerp(224, tnR, 0.35) | 0}, ${lerp(238, tnG, 0.35) | 0}, 255, ${(litGain * 0.72).toFixed(3)})`
        );
        sideG.addColorStop(0.52, 'rgba(28, 42, 74, 0.46)');
        sideG.addColorStop(1, 'rgba(8, 14, 30, 0.64)');
        ctx.fillStyle = sideG;
        ctx.fill();

        ctx.strokeStyle = `rgba(216, 236, 255, ${(litGain * 0.85).toFixed(3)})`;
        ctx.lineWidth = 0.85;
        ctx.stroke();
      }

      // 10B. Front Optical Crystal Face + Clipped Internal Dispersion Wedge & Caustic Glass Body
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(verts[0].x, verts[0].y);
      ctx.lineTo(verts[1].x, verts[1].y);
      ctx.lineTo(verts[2].x, verts[2].y);
      ctx.closePath();

      // Solid optical glass interior body (clear crown/flint/diamond depth, brighter near upper-left softbox)
      const faceG = ctx.createLinearGradient(
        verts[0].x - prismR * 0.42,
        verts[0].y - prismR * 0.1,
        verts[1].x,
        verts[1].y
      );
      faceG.addColorStop(
        0,
        `rgba(${lerp(234, tnR + 50, 0.35) | 0}, ${lerp(244, tnG + 40, 0.35) | 0}, 255, 0.32)`
      );
      faceG.addColorStop(0.38, 'rgba(32, 46, 78, 0.38)');
      faceG.addColorStop(0.78, 'rgba(14, 22, 42, 0.54)');
      faceG.addColorStop(1, 'rgba(10, 16, 32, 0.64)');
      ctx.fillStyle = faceG;
      ctx.fill();

      ctx.clip();

      // Subtle dark internal glass thickness gradient along bottom edge (refracted dark pedestal!)
      const baseDepthG = ctx.createLinearGradient(0, verts[1].y - 34, 0, verts[1].y + 4);
      baseDepthG.addColorStop(0, 'rgba(4, 8, 18, 0)');
      baseDepthG.addColorStop(1, 'rgba(4, 8, 18, 0.56)');
      ctx.fillStyle = baseDepthG;
      ctx.fillRect(cx - prismR * 1.4, cy - prismR * 1.4, prismR * 2.8, prismR * 2.8);

      // Internal white-to-spectral dispersion wedge & crystal caustics
      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      const entrySubG = ctx.createRadialGradient(entryPt.x, entryPt.y, 1, entryPt.x, entryPt.y, prismR * 0.46);
      entrySubG.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
      entrySubG.addColorStop(0.3, 'rgba(232, 245, 255, 0.44)');
      entrySubG.addColorStop(1, 'rgba(210, 234, 255, 0)');
      ctx.fillStyle = entrySubG;
      ctx.beginPath();
      ctx.arc(entryPt.x, entryPt.y, prismR * 0.46, 0, Math.PI * 2);
      ctx.fill();

      const topExit = primaryRays[0].exit;
      const botExit = primaryRays[primaryRays.length - 1].exit;
      const wedgeG = ctx.createLinearGradient(
        entryPt.x,
        entryPt.y,
        (topExit.x + botExit.x) * 0.5,
        (topExit.y + botExit.y) * 0.5
      );
      wedgeG.addColorStop(0, 'rgba(255, 255, 255, 0.68)');
      wedgeG.addColorStop(0.45, 'rgba(235, 246, 255, 0.3)');
      wedgeG.addColorStop(1, 'rgba(212, 236, 255, 0.16)');
      ctx.fillStyle = wedgeG;
      ctx.beginPath();
      ctx.moveTo(entryPt.x, entryPt.y - 3.5);
      ctx.lineTo(topExit.x, topExit.y - 4.5);
      ctx.lineTo(botExit.x, botExit.y + 4.5);
      ctx.lineTo(entryPt.x, entryPt.y + 3.5);
      ctx.closePath();
      ctx.fill();

      const drawInternalFan = (rays: TracedRay[], gain: number) => {
        for (let i = 0; i < rays.length; i += 2) {
          const ray = rays[i];
          const [r, g, b] = ray.rgb;
          const ig = ctx.createLinearGradient(ray.entry.x, ray.entry.y, ray.exit.x, ray.exit.y);
          ig.addColorStop(0, `rgba(255, 255, 255, ${(0.62 * gain).toFixed(3)})`);
          ig.addColorStop(
            0.36,
            `rgba(${lerp(255, r, 0.65) | 0}, ${lerp(255, g, 0.65) | 0}, ${lerp(255, b, 0.65) | 0}, ${(lerp(0.26, 0.48, spectrumPower) * gain).toFixed(3)})`
          );
          ig.addColorStop(1, `rgba(${r}, ${g}, ${b}, ${(lerp(0.36, 0.6, spectrumPower) * gain).toFixed(3)})`);
          ctx.strokeStyle = ig;
          ctx.lineWidth = viewMode === 'waves' ? 3.0 : 5.4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(ray.entry.x, ray.entry.y);
          ctx.lineTo(ray.exit.x, ray.exit.y);
          ctx.stroke();

          if (viewMode === 'waves' && i % 6 === 0) {
            drawEMWaveAlongSegment(
              ctx,
              ray.entry.x,
              ray.entry.y,
              ray.exit.x,
              ray.exit.y,
              lerp(22, 12, ray.u),
              4.0 * gain,
              elapsed * lerp(7.2, 12.2, ray.u),
              `rgba(${r}, ${g}, ${b}, ${(0.86 * gain).toFixed(3)})`,
              1.35
            );
          }
        }
      };

      drawInternalFan(primaryRays, 1.0);
      if (secondaryRays.length > 0) drawInternalFan(secondaryRays, 0.62);

      // Continuous multi-wavelength internal glass reflection bouncing off right facet toward base!
      const tirInternalRays = primaryRays.filter((r) => r.tirBounce);
      if (tirStrength > 0.03 && tirInternalRays.length >= 2) {
        for (let i = 0; i < tirInternalRays.length - 1; i++) {
          const r0 = tirInternalRays[i];
          const r1 = tirInternalRays[i + 1];
          const b0 = r0.tirBounce!;
          const b1 = r1.tirBounce!;
          const [cr, cg, cb] = r0.rgb;
          const edgeEnv = Math.sin(clamp(r0.u, 0.03, 0.97) * Math.PI);
          const intA = tirStrength * (0.14 + 0.24 * edgeEnv);
          const intG = ctx.createLinearGradient(
            (r0.exit.x + r1.exit.x) * 0.5,
            (r0.exit.y + r1.exit.y) * 0.5,
            (b0.x + b1.x) * 0.5,
            (b0.y + b1.y) * 0.5
          );
          intG.addColorStop(0, `rgba(${cr}, ${cg}, ${cb}, ${(intA * 1.15).toFixed(3)})`);
          intG.addColorStop(0.55, `rgba(${cr}, ${cg}, ${cb}, ${(intA * 0.85).toFixed(3)})`);
          intG.addColorStop(1, `rgba(${lerp(cr, 255, 0.35) | 0}, ${lerp(cg, 255, 0.35) | 0}, ${lerp(cb, 255, 0.35) | 0}, ${(intA * 1.05).toFixed(3)})`);
          ctx.beginPath();
          ctx.moveTo(r0.exit.x, r0.exit.y);
          ctx.lineTo(r1.exit.x, r1.exit.y);
          ctx.lineTo(b1.x, b1.y);
          ctx.lineTo(b0.x, b0.y);
          ctx.closePath();
          ctx.fillStyle = intG;
          ctx.fill();
        }
      } else {
        // Subtle atmospheric glass internal bounce even at lower incident angles
        const ghostTarget = {
          x: lerp(verts[2].x, verts[1].x, 0.58),
          y: lerp(verts[2].y, verts[1].y, 0.58),
        };
        const ghostG = ctx.createLinearGradient(midPrimary.exit.x, midPrimary.exit.y, ghostTarget.x, ghostTarget.y);
        ghostG.addColorStop(0, 'rgba(176, 224, 255, 0.14)');
        ghostG.addColorStop(1, 'rgba(130, 198, 255, 0.04)');
        ctx.strokeStyle = ghostG;
        ctx.lineWidth = 6.5;
        ctx.beginPath();
        ctx.moveTo(midPrimary.exit.x, midPrimary.exit.y);
        ctx.lineTo(ghostTarget.x, ghostTarget.y);
        ctx.stroke();
      }

      // Internal photonic resonance crystal bloom flash
      for (let p = 0; p < pulsesRef.current.length; p++) {
        const age = elapsed - pulsesRef.current[p].startSec;
        if (age >= 0.24 && age < 0.62) {
          const flash = Math.sin(((age - 0.24) / 0.38) * Math.PI) * pulsesRef.current[p].strength;
          const fx = (entryPt.x + midPrimary.exit.x) * 0.5;
          const fy = (entryPt.y + midPrimary.exit.y) * 0.5;
          const fg = ctx.createRadialGradient(fx, fy, 2, fx, fy, prismR * 0.96);
          fg.addColorStop(0, `rgba(255, 255, 255, ${(flash * 0.64).toFixed(3)})`);
          fg.addColorStop(0.48, `rgba(164, 226, 255, ${(flash * 0.3).toFixed(3)})`);
          fg.addColorStop(1, 'rgba(164, 226, 255, 0)');
          ctx.fillStyle = fg;
          ctx.fillRect(cx - prismR * 1.4, cy - prismR * 1.4, prismR * 2.8, prismR * 2.8);
        }
      }

      // Sweeping glass Fresnel studio-softbox specular sheen steered by cursor
      const sheenX = cx + ptr.nx * 56;
      const sheenY = cy + ptr.ny * 42;
      const sheenG = ctx.createLinearGradient(sheenX - 108, sheenY - 108, sheenX + 108, sheenY + 108);
      sheenG.addColorStop(0, 'rgba(255, 255, 255, 0)');
      sheenG.addColorStop(0.38, 'rgba(255, 255, 255, 0.26)');
      sheenG.addColorStop(0.49, 'rgba(255, 255, 255, 0.06)');
      sheenG.addColorStop(0.62, 'rgba(216, 240, 255, 0.14)');
      sheenG.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = sheenG;
      ctx.fillRect(cx - prismR * 1.5, cy - prismR * 1.5, prismR * 3, prismR * 3);
      ctx.restore();
      ctx.restore(); // end crystal clip

      // 10C. SCULPTED BEVELED GLASS EDGES (Photographic solid-crystal highlights, zero wireframe clutter!)
      ctx.save();
      const rimGrad = ctx.createLinearGradient(verts[0].x, verts[0].y, verts[1].x, verts[1].y);
      rimGrad.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
      rimGrad.addColorStop(0.5, 'rgba(214, 236, 255, 0.78)');
      rimGrad.addColorStop(1, 'rgba(168, 206, 255, 0.56)');
      ctx.strokeStyle = rimGrad;
      ctx.lineWidth = 1.65;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(verts[0].x, verts[0].y);
      ctx.lineTo(verts[1].x, verts[1].y);
      ctx.lineTo(verts[2].x, verts[2].y);
      ctx.closePath();
      ctx.stroke();

      // Delicate inner chamfer bevel catch-light along the two upper faces only
      const innerScale = 0.955;
      const innerVerts = verts.map((v) => ({
        x: cx + (v.x - cx) * innerScale,
        y: cy + (v.y - cy) * innerScale,
      }));
      ctx.strokeStyle = 'rgba(235, 246, 255, 0.24)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(innerVerts[2].x, innerVerts[2].y);
      ctx.lineTo(innerVerts[0].x, innerVerts[0].y);
      ctx.lineTo(innerVerts[1].x, innerVerts[1].y);
      ctx.stroke();
      ctx.restore();

      // 10D. ILLUMINATED CRYSTAL EXIT-FACET SPECTRUM RIBBON + CINEMATOGRAPHIC ANAMORPHIC LENS GLINTS!
      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      // Rainbow luminescent edge strip directly where the dispersed light breaks out of the right glass bevel
      const exitFacetG = ctx.createLinearGradient(
        primaryRays[0].exit.x,
        primaryRays[0].exit.y - 6,
        primaryRays[primaryRays.length - 1].exit.x,
        primaryRays[primaryRays.length - 1].exit.y + 6
      );
      exitFacetG.addColorStop(0, 'rgba(255, 118, 92, 0.92)');
      exitFacetG.addColorStop(0.32, 'rgba(255, 232, 112, 0.94)');
      exitFacetG.addColorStop(0.58, 'rgba(92, 248, 198, 0.92)');
      exitFacetG.addColorStop(0.82, 'rgba(96, 178, 255, 0.94)');
      exitFacetG.addColorStop(1, 'rgba(176, 118, 255, 0.9)');
      ctx.strokeStyle = exitFacetG;
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(primaryRays[0].exit.x, primaryRays[0].exit.y - 3);
      ctx.lineTo(primaryRays[primaryRays.length - 1].exit.x, primaryRays[primaryRays.length - 1].exit.y + 3);
      ctx.stroke();

      // Subtle cinematographic horizontal anamorphic optical streak at the white entry impact
      const drawAnamorphicStreak = (ax: number, ay: number, halfSpan: number, alpha: number, rgb: string) => {
        const ag = ctx.createLinearGradient(ax - halfSpan, ay, ax + halfSpan, ay);
        ag.addColorStop(0, `rgba(${rgb}, 0)`);
        ag.addColorStop(0.32, `rgba(${rgb}, ${(alpha * 0.28).toFixed(3)})`);
        ag.addColorStop(0.5, `rgba(255, 255, 255, ${clamp(alpha * 0.95, 0, 1).toFixed(3)})`);
        ag.addColorStop(0.68, `rgba(${rgb}, ${(alpha * 0.28).toFixed(3)})`);
        ag.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.strokeStyle = ag;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(ax - halfSpan, ay);
        ctx.lineTo(ax + halfSpan, ay);
        ctx.stroke();

        // Soft spherical bloom core
        const bg = ctx.createRadialGradient(ax, ay, 0.8, ax, ay, halfSpan * 0.34);
        bg.addColorStop(0, `rgba(255, 255, 255, ${clamp(alpha * 0.96, 0, 1).toFixed(3)})`);
        bg.addColorStop(0.38, `rgba(${rgb}, ${(alpha * 0.42).toFixed(3)})`);
        bg.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(ax, ay, halfSpan * 0.34, 0, Math.PI * 2);
        ctx.fill();
      };

      drawAnamorphicStreak(entryPt.x, entryPt.y, lerp(68, 92, compound.causticBoost - 0.35), 0.92, '210, 236, 255');
      drawAnamorphicStreak(
        midPrimary.exit.x,
        midPrimary.exit.y,
        lerp(56, 82, spectrumPower) * compound.causticBoost,
        lerp(0.72, 0.9, spectrumPower),
        '178, 232, 255'
      );
      if (secondaryEntry) {
        drawAnamorphicStreak(secondaryEntry.x, secondaryEntry.y, 48, 0.72, '210, 236, 255');
      }
      ctx.restore();

      // Refined diamond apex shimmer + base-bevel TIR chromatic ribbon (zero rigid '+' crosshairs!)
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const apexSparkle =
        0.34 + 0.42 * Math.pow(0.5 + 0.5 * Math.sin(elapsed * 2.2 + ptr.nx * 5), 2);
      const apexR = 11 * compound.causticBoost;
      const apexG = ctx.createRadialGradient(verts[0].x, verts[0].y, 0.5, verts[0].x, verts[0].y, apexR);
      apexG.addColorStop(0, `rgba(255, 255, 255, ${(apexSparkle * 0.86).toFixed(3)})`);
      apexG.addColorStop(0.38, `rgba(216, 238, 255, ${(apexSparkle * 0.36).toFixed(3)})`);
      apexG.addColorStop(1, 'rgba(216, 238, 255, 0)');
      ctx.fillStyle = apexG;
      ctx.beginPath();
      ctx.arc(verts[0].x, verts[0].y, apexR, 0, Math.PI * 2);
      ctx.fill();

      const tb0 = primaryRays[0]?.tirBounce;
      const tb1 = primaryRays[primaryRays.length - 1]?.tirBounce;
      if (tirStrength > 0.08 && tb0 && tb1) {
        const tbMid = midPrimary.tirBounce || { x: (tb0.x + tb1.x) * 0.5, y: (tb0.y + tb1.y) * 0.5 };
        // Glowing prismatic ribbon directly along the base glass bevel where the TIR fan emerges
        const baseRibbonG = ctx.createLinearGradient(tb0.x, tb0.y, tb1.x, tb1.y);
        baseRibbonG.addColorStop(0, `rgba(255, 118, 92, ${(tirStrength * 0.82).toFixed(3)})`);
        baseRibbonG.addColorStop(0.32, `rgba(255, 232, 118, ${(tirStrength * 0.86).toFixed(3)})`);
        baseRibbonG.addColorStop(0.58, `rgba(92, 248, 202, ${(tirStrength * 0.88).toFixed(3)})`);
        baseRibbonG.addColorStop(0.84, `rgba(96, 178, 255, ${(tirStrength * 0.86).toFixed(3)})`);
        baseRibbonG.addColorStop(1, `rgba(176, 118, 255, ${(tirStrength * 0.82).toFixed(3)})`);
        ctx.strokeStyle = baseRibbonG;
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tb0.x, tb0.y);
        ctx.lineTo(tb1.x, tb1.y);
        ctx.stroke();

        // Soft ambient chromatic refraction bloom along the bevel (no crosshair lines!)
        const tirBloomG = ctx.createRadialGradient(tbMid.x, tbMid.y, 1, tbMid.x, tbMid.y, 28);
        tirBloomG.addColorStop(0, `rgba(255, 255, 255, ${(tirStrength * 0.68).toFixed(3)})`);
        tirBloomG.addColorStop(0.38, `rgba(148, 226, 255, ${(tirStrength * 0.34).toFixed(3)})`);
        tirBloomG.addColorStop(1, 'rgba(116, 198, 255, 0)');
        ctx.fillStyle = tirBloomG;
        ctx.beginPath();
        ctx.ellipse(tbMid.x, tbMid.y, 28, 12, rot, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Subtle architectural vignette keeping eyes locked on the optical bench & prism
      const vigG = ctx.createRadialGradient(w * 0.48, h * 0.48, w * 0.28, w * 0.5, h * 0.5, w * 0.74);
      vigG.addColorStop(0, 'rgba(0,0,0,0)');
      vigG.addColorStop(1, `rgba(2, 4, 10, ${lerp(0.28, 0.52, smooth).toFixed(3)})`);
      ctx.fillStyle = vigG;
      ctx.fillRect(0, 0, w, h);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const stopAuto = () => {
    if (autoSweepRef.current) setAutoSweep(false);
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
      pointerRef.current.targetNx = clamp(
        (e.clientX - (rect.left + rect.width * 0.5)) / (rect.width * 0.45),
        -1,
        1
      );
      pointerRef.current.targetNy = clamp(
        (e.clientY - (rect.top + rect.height * 0.5)) / (rect.height * 0.45),
        -1,
        1
      );
      pointerRef.current.active = true;
    }
    if (!isDraggingRef.current) return;
    const dx = e.clientX - dragStartXRef.current;
    if (Math.abs(dx) > 4) dragMovedRef.current = true;
    const nextPhi = clamp(dragStartPhiRef.current + dx / 230, 0, 1);
    springRef.current = { value: nextPhi, velocity: 0 };
  };

  const finishDrag = (cancelled: boolean) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    if (cancelled) return;
    lastPointerCommitRef.current = performance.now();
    triggerPulse(1);
    if (dragMovedRef.current) {
      const settled = Number(clamp(springRef.current.value, 0, 1).toFixed(3));
      if (soundEnabled) acousticEngine.playDetent(settled >= 0.45);
      onChangeTarget(settled);
    } else {
      const next = targetPhi < 0.24 ? 0.48 : targetPhi < 0.62 ? 0.74 : targetPhi < 0.9 ? 1 : 0;
      if (soundEnabled) acousticEngine.playDetent(next >= 0.45);
      onChangeTarget(next);
    }
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    if (shouldSuppressSyntheticClick(lastPointerCommitRef.current, performance.now())) {
      return;
    }
    stopAuto();
    triggerPulse(1);
    const next = targetPhi < 0.24 ? 0.48 : targetPhi < 0.62 ? 0.74 : targetPhi < 0.9 ? 1 : 0;
    if (soundEnabled) acousticEngine.playDetent(next >= 0.45);
    onChangeTarget(next);
  };

  const isDarkUi = true;
  const activePresetIdx =
    targetPhi < 0.24 ? 0 : targetPhi < 0.62 ? 1 : targetPhi < 0.88 ? 2 : 3;
  const compoundList: GlassCompound[] = [
    GLASS_COMPOUNDS.flint,
    GLASS_COMPOUNDS.crown,
    GLASS_COMPOUNDS.diamond,
  ];
  const activeCompoundIdx = compoundList.findIndex((c) => c.id === glass);
  const activeOpticsIdx = OPTICS_VIEWS.findIndex((v) => v.id === opticsView);

  return (
    <div
      ref={stageRef}
      role="slider"
      tabIndex={0}
      aria-label="Move pointer to tilt the 3D optical crystal prism and steer the collimator beam, or drag horizontally to sweep from Solar White through Spectral Mist to Obsidian TIR"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(targetPhi * 100)}
      data-testid="chromatic-prism-stage"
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
          triggerPulse(0.9);
          onChangeTarget(clamp(targetPhi + 0.16, 0, 1));
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          stopAuto();
          triggerPulse(0.9);
          onChangeTarget(clamp(targetPhi - 0.16, 0, 1));
        }
      }}
      className="relative flex min-h-[580px] w-full cursor-grab flex-col justify-between overflow-hidden rounded-3xl border atmo-border p-6 select-none touch-none active:cursor-grabbing sm:p-8 outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
      />

      {/* Top Optical Bench Controls & Telemetry */}
      <div className="relative z-10 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p
            className={`font-mono-tabular text-[11px] tracking-[0.16em] uppercase transition-colors duration-300 ${
              isDarkUi ? 'text-cyan-200/75' : 'text-stone-600'
            }`}
          >
            Snell Optical Chamber · n = {GLASS_COMPOUNDS[glass].nLabel}
          </p>
          <h2
            className={`font-editorial mt-1 text-2xl font-medium tracking-tight transition-colors duration-300 sm:text-3xl ${
              isDarkUi ? 'text-white' : 'text-stone-900'
            }`}
          >
            <span ref={stateTitleRef}>Collimated Solar White</span>
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Gliding 3-Compound Crystal Selector */}
          <div
            role="group"
            aria-label="Optical crystal glass compound"
            className={`relative grid grid-cols-3 rounded-xl border p-0.5 text-xs font-medium backdrop-blur-md transition-colors duration-300 ${
              isDarkUi
                ? 'border-white/15 bg-black/45 text-slate-200'
                : 'border-black/10 bg-white/75 text-stone-700'
            }`}
          >
            <span
              aria-hidden="true"
              style={{
                width: 'calc((100% - 4px) / 3)',
                transform: `translate3d(${activeCompoundIdx * 100}%, 0, 0)`,
                transition: 'transform 340ms cubic-bezier(0.22, 1.1, 0.36, 1)',
              }}
              className={`pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 rounded-lg shadow-sm ${
                isDarkUi ? 'bg-white' : 'bg-stone-900'
              }`}
            />
            {compoundList.map((opt) => {
              const active = glass === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`prism-glass-${opt.id}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (soundEnabled) acousticEngine.playPressDown();
                    setGlass(opt.id);
                    triggerPulse(1);
                  }}
                  className={`relative z-10 rounded-lg px-2.5 py-1 whitespace-nowrap shrink-0 transition-colors duration-200 ${
                    active
                      ? isDarkUi
                        ? 'text-slate-950'
                        : 'text-white'
                      : isDarkUi
                        ? 'text-slate-200/80 hover:text-white'
                        : 'text-stone-700 hover:text-stone-950'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Gliding Beam Optics Mode Selector: Volumetric · EM Waves · Dual Beam */}
          <div
            role="group"
            aria-label="Beam optics visualization mode"
            className={`relative grid grid-cols-3 rounded-xl border p-0.5 text-xs font-medium backdrop-blur-md transition-colors duration-300 ${
              isDarkUi
                ? 'border-white/15 bg-black/45 text-slate-200'
                : 'border-black/10 bg-white/75 text-stone-700'
            }`}
          >
            <span
              aria-hidden="true"
              style={{
                width: 'calc((100% - 4px) / 3)',
                transform: `translate3d(${activeOpticsIdx * 100}%, 0, 0)`,
                transition: 'transform 340ms cubic-bezier(0.22, 1.1, 0.36, 1)',
              }}
              className={`pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 rounded-lg shadow-sm ${
                isDarkUi ? 'bg-cyan-300' : 'bg-stone-900'
              }`}
            />
            {OPTICS_VIEWS.map((opt) => {
              const active = opticsView === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`prism-optics-${opt.id}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (soundEnabled) acousticEngine.playPressDown();
                    setOpticsView(opt.id);
                    triggerPulse(0.95);
                  }}
                  className={`relative z-10 rounded-lg px-2.5 py-1 whitespace-nowrap shrink-0 transition-colors duration-200 ${
                    active
                      ? isDarkUi
                        ? 'text-slate-950'
                        : 'text-white'
                      : isDarkUi
                        ? 'text-slate-200/80 hover:text-white'
                        : 'text-stone-700 hover:text-stone-950'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="hidden items-center gap-4 text-right xl:flex">
            <div>
              <p className={`text-[11px] ${isDarkUi ? 'text-slate-300/70' : 'text-stone-500'}`}>
                Incident θ
              </p>
              <p
                className={`font-mono-tabular text-sm font-semibold ${
                  isDarkUi ? 'text-[#F5CA7E]' : 'text-stone-900'
                }`}
              >
                <span ref={angleReadoutRef}>18°</span>
              </p>
            </div>
            <div>
              <p className={`text-[11px] ${isDarkUi ? 'text-slate-300/70' : 'text-stone-500'}`}>
                Spread Δλ
              </p>
              <p
                className={`font-mono-tabular text-sm font-semibold ${
                  isDarkUi ? 'text-cyan-200' : 'text-stone-800'
                }`}
              >
                <span ref={spreadReadoutRef}>2.2°</span>
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Floating Glass Dispersion Dock with Gliding Active Pill + Auto-Sweep */}
      <div className="relative z-10 flex flex-wrap items-center justify-center gap-2.5">
        <div
          role="group"
          aria-label="Optical prism dispersion presets"
          className={`relative grid grid-cols-4 rounded-xl border p-1 backdrop-blur-md transition-colors duration-300 ${
            isDarkUi
              ? 'border-white/15 bg-black/50'
              : 'border-black/10 bg-white/80'
          }`}
        >
          <span
            aria-hidden="true"
            style={{
              width: 'calc((100% - 8px) / 4)',
              transform: `translate3d(${activePresetIdx * 100}%, 0, 0)`,
              transition: 'transform 360ms cubic-bezier(0.22, 1.1, 0.36, 1)',
            }}
            className={`pointer-events-none absolute top-1 bottom-1 left-1 rounded-lg shadow-sm ${
              isDarkUi ? 'bg-white' : 'bg-stone-900'
            }`}
          />

          {PRISM_PRESETS.map((preset, idx) => {
            const active = idx === activePresetIdx;
            return (
              <button
                key={preset.label}
                type="button"
                data-testid={`prism-preset-${idx}`}
                onClick={(e) => {
                  e.stopPropagation();
                  stopAuto();
                  triggerPulse(1);
                  if (soundEnabled) acousticEngine.playDetent(preset.value >= 0.45);
                  onChangeTarget(preset.value);
                }}
                className={`relative z-10 rounded-lg px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-200 ${
                  active
                    ? isDarkUi
                      ? 'text-slate-950'
                      : 'text-white'
                    : isDarkUi
                      ? 'text-slate-200/80 hover:text-white'
                      : 'text-stone-700 hover:text-stone-950'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          data-testid="prism-play-btn"
          onClick={(e) => {
            e.stopPropagation();
            if (soundEnabled) acousticEngine.playPressDown();
            triggerPulse(0.95);
            setAutoSweep((prev) => {
              const next = !prev;
              if (!next) {
                onChangeTargetRef.current(
                  Number(clamp(springRef.current.value, 0, 1).toFixed(3))
                );
              }
              return next;
            });
          }}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 backdrop-blur-md transition-all duration-200 hover:scale-[1.02] active:scale-[0.98] ${
            isDarkUi
              ? 'border-white/20 bg-white text-slate-950'
              : 'border-black/10 bg-stone-900 text-white'
          }`}
        >
          {autoSweep ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          <span>{autoSweep ? 'Pause' : 'Sweep'}</span>
        </button>
      </div>
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import {
  applyAtmosphereCssVars,
  clamp,
  DEFAULT_SWITCH_SPRING,
  lerp,
  lerpRgb,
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
 * Photographically balanced CIE-inspired visible spectrum (400nm Violet -> 700nm Ruby Crimson).
 */
function wavelengthToRgb(nm: number): [number, number, number] {
  let r = 0;
  let g = 0;
  let b = 0;
  if (nm < 440) {
    r = -(nm - 440) / (440 - 392);
    g = 0.06;
    b = 1;
  } else if (nm < 490) {
    r = 0;
    g = (nm - 440) / (490 - 440);
    b = 1;
  } else if (nm < 515) {
    r = 0;
    g = 1;
    b = -(nm - 515) / (515 - 490);
  } else if (nm < 580) {
    r = (nm - 515) / (580 - 515);
    g = 1;
    b = 0;
  } else if (nm < 645) {
    r = 1;
    g = -(nm - 645) / (645 - 580);
    b = 0.04;
  } else {
    r = 1;
    g = 0.06;
    b = 0.14;
  }
  return [
    Math.round(clamp(Math.pow(clamp(r, 0, 1), 0.78) * 255, 0, 255)),
    Math.round(clamp(Math.pow(clamp(g, 0, 1), 0.78) * 255, 0, 255)),
    Math.round(clamp(Math.pow(clamp(b, 0, 1), 0.78) * 255, 0, 255)),
  ];
}

// 22 continuous visible-spectrum wavelengths (690nm Crimson -> 400nm Violet)
const SPECTRAL_RAYS = Array.from({ length: 22 }, (_, i) => {
  const u = i / 21; // 0 = 690nm red, 1 = 400nm violet
  const nm = lerp(690, 400, u);
  const lambdaUm = nm / 1000;
  return {
    u,
    nm,
    invLambdaSq: 1 / (lambdaUm * lambdaUm), // real Cauchy 1/lambda^2 dispersion term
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

function drawStarGlint(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  alpha: number,
  tint: string = '255, 255, 255'
) {
  if (alpha <= 0.02 || radius < 1) return;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  const glow = ctx.createRadialGradient(x, y, 0.5, x, y, radius * 1.45);
  glow.addColorStop(0, `rgba(255, 255, 255, ${clamp(alpha, 0, 1).toFixed(3)})`);
  glow.addColorStop(0.28, `rgba(${tint}, ${(alpha * 0.54).toFixed(3)})`);
  glow.addColorStop(1, `rgba(${tint}, 0)`);
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, Math.max(1, radius * 1.45), 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = `rgba(255, 255, 255, ${(alpha * 0.92).toFixed(3)})`;
  ctx.lineWidth = 1.15;
  ctx.lineCap = 'round';
  const angles = [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4];
  for (let i = 0; i < angles.length; i++) {
    const a = angles[i];
    const len = i < 2 ? radius * 1.25 : radius * 0.52;
    ctx.beginPath();
    ctx.moveTo(x - Math.cos(a) * len, y - Math.sin(a) * len);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  ctx.restore();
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
  const [canvasDarkUi, setCanvasDarkUi] = useState<boolean>(targetPhi >= 0.28);
  const canvasDarkRef = useRef<boolean>(targetPhi >= 0.28);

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
  useEffect(() => {
    targetRef.current = targetPhi;
  }, [targetPhi]);

  const springRef = useRef({ value: targetPhi, velocity: 0 });
  const pointerRef = useRef({ nx: 0, ny: 0, targetNx: 0, targetNy: 0, active: false });
  const pulsesRef = useRef<PhotonPulse[]>([]);
  const elapsedRef = useRef(0);
  const isDraggingRef = useRef(false);
  const dragMovedRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragStartPhiRef = useRef(targetPhi);
  const handledPointerRef = useRef(false);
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

      const liveDark = phi >= 0.28;
      if (liveDark !== canvasDarkRef.current) {
        canvasDarkRef.current = liveDark;
        setCanvasDarkUi(liveDark);
      }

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
      const cy = h * 0.49;
      const prismR = Math.min(w, h) * 0.24;
      const benchHorizonY = cy + prismR * 0.62;
      const screenX = w * 0.925;

      // =========================================================================
      // 1. ARCHITECTURAL 3D OPTICAL LABORATORY CHAMBER (WALL + PERSPECTIVE BREADBOARD FLOOR)
      // =========================================================================
      // Upper chamber wall gradient (Sunlit Travertine Atelier -> Graphite Darkroom -> Deep Laser Vault)
      const wallTop =
        phi <= 0.5
          ? lerpRgb({ r: 243, g: 240, b: 232 }, { r: 26, g: 30, b: 40 }, smootherstep(phi * 2))
          : lerpRgb({ r: 26, g: 30, b: 40 }, { r: 4, g: 6, b: 12 }, smootherstep((phi - 0.5) * 2));
      const wallBot =
        phi <= 0.5
          ? lerpRgb({ r: 229, g: 224, b: 213 }, { r: 38, g: 43, b: 56 }, smootherstep(phi * 2))
          : lerpRgb({ r: 38, g: 43, b: 56 }, { r: 8, g: 11, b: 20 }, smootherstep((phi - 0.5) * 2));

      const wallG = ctx.createLinearGradient(0, 0, 0, benchHorizonY);
      wallG.addColorStop(0, rgbToCss(wallTop));
      wallG.addColorStop(1, rgbToCss(wallBot));
      ctx.fillStyle = wallG;
      ctx.fillRect(0, 0, w, benchHorizonY + 2);

      // Overhead grazing museum spotlight illuminating the crystal zone from above
      const keyG = ctx.createRadialGradient(cx, 0, 12, cx, cy * 0.65, w * 0.56);
      if (phi < 0.34) {
        const dayK = 1 - phi / 0.34;
        keyG.addColorStop(0, `rgba(255, 253, 245, ${(0.72 * dayK).toFixed(3)})`);
        keyG.addColorStop(0.5, `rgba(255, 242, 214, ${(0.22 * dayK).toFixed(3)})`);
        keyG.addColorStop(1, 'rgba(255, 240, 210, 0)');
      } else {
        keyG.addColorStop(0, `rgba(128, 168, 255, ${(lerp(0.18, 0.11, smooth)).toFixed(3)})`);
        keyG.addColorStop(0.45, `rgba(62, 86, 152, ${(lerp(0.08, 0.04, smooth)).toFixed(3)})`);
        keyG.addColorStop(1, 'rgba(0, 0, 0, 0)');
      }
      ctx.fillStyle = keyG;
      ctx.fillRect(0, 0, w, benchHorizonY + 2);

      // Perspective 3D Optical Breadboard Floor Plane
      const floorTop =
        phi <= 0.5
          ? lerpRgb({ r: 218, g: 213, b: 202 }, { r: 22, g: 25, b: 34 }, smootherstep(phi * 2))
          : lerpRgb({ r: 22, g: 25, b: 34 }, { r: 6, g: 8, b: 15 }, smootherstep((phi - 0.5) * 2));
      const floorBot =
        phi <= 0.5
          ? lerpRgb({ r: 196, g: 190, b: 178 }, { r: 11, g: 13, b: 19 }, smootherstep(phi * 2))
          : lerpRgb({ r: 11, g: 13, b: 19 }, { r: 2, g: 3, b: 7 }, smootherstep((phi - 0.5) * 2));

      const floorG = ctx.createLinearGradient(0, benchHorizonY, 0, h);
      floorG.addColorStop(0, rgbToCss(floorTop));
      floorG.addColorStop(1, rgbToCss(floorBot));
      ctx.fillStyle = floorG;
      ctx.fillRect(0, benchHorizonY, w, h - benchHorizonY);

      // Machined horizon seam highlight between back chamber wall & optical bench
      const seamG = ctx.createLinearGradient(0, benchHorizonY, w, benchHorizonY);
      const seamColor = phi > 0.3 ? '168, 198, 255' : '64, 58, 48';
      seamG.addColorStop(0, `rgba(${seamColor}, 0.04)`);
      seamG.addColorStop(0.45, `rgba(${seamColor}, ${phi > 0.3 ? '0.26' : '0.18'})`);
      seamG.addColorStop(1, `rgba(${seamColor}, 0.04)`);
      ctx.strokeStyle = seamG;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, benchHorizonY);
      ctx.lineTo(w, benchHorizonY);
      ctx.stroke();

      // Perspective Thorlabs/Newport optical breadboard grid + machined threaded mounting sockets!
      ctx.save();
      const gridColor = phi > 0.3 ? '156, 184, 240' : '46, 42, 36';
      const vanishX = cx;
      const vanishY = benchHorizonY - 125;

      // Converging depth lines
      ctx.strokeStyle = `rgba(${gridColor}, ${phi > 0.3 ? '0.075' : '0.065'})`;
      ctx.lineWidth = 0.85;
      for (let i = -8; i <= 8; i++) {
        const bx = cx + i * (w * 0.105);
        const tx = lerp(vanishX, bx, 0.42);
        ctx.beginPath();
        ctx.moveTo(tx, benchHorizonY);
        ctx.lineTo(bx, h);
        ctx.stroke();
      }

      // Horizontal perspective rows + subtle tapped breadboard mounting holes
      const rowFracs = [0.1, 0.23, 0.4, 0.62, 0.88];
      for (let r = 0; r < rowFracs.length; r++) {
        const rf = rowFracs[r];
        const ry = lerp(benchHorizonY, h, rf);
        ctx.strokeStyle = `rgba(${gridColor}, ${(lerp(0.05, 0.1, rf)).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(0, ry);
        ctx.lineTo(w, ry);
        ctx.stroke();

        // Threaded sockets along the optical table
        const holeScale = lerp(0.55, 1.35, rf);
        ctx.fillStyle = `rgba(${phi > 0.3 ? '0, 0, 0' : '64, 58, 48'}, ${(lerp(0.14, 0.26, rf)).toFixed(3)})`;
        for (let i = -6; i <= 6; i++) {
          const bx = cx + i * (w * 0.105);
          const hx = lerp(lerp(vanishX, bx, 0.42), bx, rf);
          if (hx < 24 || hx > w - 24) continue;
          ctx.beginPath();
          ctx.ellipse(hx, ry, 2.2 * holeScale, 0.9 * holeScale, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();

      // Architectural studio corner vignette for deep cinematic focus
      const vigG = ctx.createRadialGradient(w * 0.5, h * 0.46, w * 0.24, w * 0.5, h * 0.5, w * 0.72);
      vigG.addColorStop(0, 'rgba(0,0,0,0)');
      vigG.addColorStop(1, `rgba(2, 4, 10, ${lerp(0.14, 0.58, smooth).toFixed(3)})`);
      ctx.fillStyle = vigG;
      ctx.fillRect(0, 0, w, h);

      // =========================================================================
      // 2. SCULPTED ANODIZED ROTARY GONIOMETER PEDESTAL BENEATH THE PRISM
      // =========================================================================
      const pedY = cy + prismR * 0.76;
      const pedRx = prismR * 1.18;
      const pedRy = prismR * 0.24;

      ctx.save();
      // Pedestal grounded cast shadow on optical bench
      const pedShadow = ctx.createRadialGradient(cx + 6, pedY + 12, pedRx * 0.2, cx + 6, pedY + 12, pedRx * 1.38);
      pedShadow.addColorStop(0, `rgba(0, 0, 0, ${lerp(0.24, 0.72, smooth).toFixed(3)})`);
      pedShadow.addColorStop(0.68, `rgba(0, 0, 0, ${lerp(0.08, 0.32, smooth).toFixed(3)})`);
      pedShadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = pedShadow;
      ctx.beginPath();
      ctx.ellipse(cx + 6, pedY + 12, pedRx * 1.35, pedRy * 1.65, 0, 0, Math.PI * 2);
      ctx.fill();

      // Machined cylindrical base drum
      const drumH = 14;
      const drumG = ctx.createLinearGradient(cx - pedRx, pedY, cx + pedRx, pedY);
      if (phi > 0.3) {
        drumG.addColorStop(0, '#0D111A');
        drumG.addColorStop(0.26, '#283247');
        drumG.addColorStop(0.52, '#475569');
        drumG.addColorStop(0.8, '#1B2233');
        drumG.addColorStop(1, '#090C14');
      } else {
        drumG.addColorStop(0, '#8E8A80');
        drumG.addColorStop(0.28, '#D7D2C6');
        drumG.addColorStop(0.52, '#F3F0E8');
        drumG.addColorStop(0.78, '#ABA599');
        drumG.addColorStop(1, '#757067');
      }
      ctx.fillStyle = drumG;
      ctx.beginPath();
      ctx.ellipse(cx, pedY + drumH, pedRx, pedRy, 0, 0, Math.PI);
      ctx.lineTo(cx - pedRx, pedY);
      ctx.ellipse(cx, pedY, pedRx, pedRy, 0, Math.PI, 0, true);
      ctx.closePath();
      ctx.fill();

      // Top platter face of the rotary goniometer stage
      const platG = ctx.createRadialGradient(cx - pedRx * 0.22, pedY - pedRy * 0.25, 6, cx, pedY, pedRx);
      if (phi > 0.3) {
        platG.addColorStop(0, '#2B3448');
        platG.addColorStop(0.7, '#151B28');
        platG.addColorStop(1, '#0D111A');
      } else {
        platG.addColorStop(0, '#F6F4EE');
        platG.addColorStop(0.7, '#D8D3C7');
        platG.addColorStop(1, '#B8B2A5');
      }
      ctx.fillStyle = platG;
      ctx.beginPath();
      ctx.ellipse(cx, pedY, pedRx, pedRy, 0, 0, Math.PI * 2);
      ctx.fill();

      // Engraved angular vernier ticks around the goniometer rim
      ctx.strokeStyle = phi > 0.3 ? 'rgba(186, 212, 255, 0.35)' : 'rgba(42, 40, 36, 0.28)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(cx, pedY, pedRx, pedRy, 0, 0, Math.PI * 2);
      ctx.stroke();

      const rot = lerp(-0.14, 0.14, smooth) + ptr.nx * 0.12;
      for (let t = 0; t < 48; t++) {
        const a = (t / 48) * Math.PI * 2 + rot;
        if (Math.sin(a) < -0.15) continue; // front-facing etched vernier ticks
        const major = t % 4 === 0;
        const rIn = major ? 0.85 : 0.91;
        ctx.strokeStyle =
          phi > 0.3
            ? `rgba(218, 232, 255, ${major ? 0.42 : 0.22})`
            : `rgba(42, 40, 36, ${major ? 0.38 : 0.2})`;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * pedRx * rIn, pedY + Math.sin(a) * pedRy * rIn);
        ctx.lineTo(cx + Math.cos(a) * pedRx * 0.98, pedY + Math.sin(a) * pedRy * 0.98);
        ctx.stroke();
      }
      ctx.restore();

      // =========================================================================
      // 3. RIGHT-WALL CURVED SPECTROMETER COLLECTOR SCREEN
      // =========================================================================
      const scrTopY = h * 0.16;
      const scrBotY = h * 0.84;
      ctx.save();
      const scrBackG = ctx.createLinearGradient(screenX - 18, 0, screenX + 26, 0);
      scrBackG.addColorStop(0, 'rgba(255,255,255,0)');
      scrBackG.addColorStop(0.5, phi > 0.3 ? 'rgba(22, 28, 44, 0.72)' : 'rgba(255, 253, 248, 0.76)');
      scrBackG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = scrBackG;
      ctx.fillRect(screenX - 14, scrTopY, 34, scrBotY - scrTopY);

      ctx.strokeStyle = phi > 0.3 ? 'rgba(186, 212, 255, 0.22)' : 'rgba(42, 38, 34, 0.16)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(screenX, scrTopY);
      ctx.quadraticCurveTo(screenX + 14, (scrTopY + scrBotY) * 0.5, screenX, scrBotY);
      ctx.stroke();

      // Nanometer calibration ticks along the collector wall
      ctx.font = '500 9px "JetBrains Mono", monospace';
      ctx.fillStyle = phi > 0.3 ? 'rgba(186, 206, 240, 0.45)' : 'rgba(54, 50, 44, 0.42)';
      ctx.textAlign = 'left';
      const nmLabels = [700, 620, 560, 500, 440, 400];
      for (let i = 0; i < nmLabels.length; i++) {
        const ty = lerp(scrTopY + 34, scrBotY - 34, i / (nmLabels.length - 1));
        ctx.beginPath();
        ctx.moveTo(screenX + 2, ty);
        ctx.lineTo(screenX + 8, ty);
        ctx.stroke();
        ctx.fillText(`${nmLabels[i]}`, screenX + 12, ty + 3);
      }
      ctx.restore();

      // =========================================================================
      // 4. REAL 3D CRYSTAL VERTICES & EXACT RAY-TRACED SNELL'S LAW OPTICS!
      // =========================================================================
      const verts: Vec2[] = [];
      for (let k = 0; k < 3; k++) {
        const a = -Math.PI / 2 + (k * Math.PI * 2) / 3 + rot;
        verts.push({ x: cx + Math.cos(a) * prismR, y: cy + Math.sin(a) * prismR });
      }
      const extX = 28 - ptr.nx * 22;
      const extY = 14 - ptr.ny * 12;
      const backVerts: Vec2[] = verts.map((v) => ({ x: v.x + extX, y: v.y + extY }));

      // Left entry face: verts[2] -> verts[0]; Right exit face: verts[0] -> verts[1]; Base face: verts[1] -> verts[2]
      const faceNormalOut = (a: Vec2, b: Vec2): Vec2 => {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.max(1e-6, Math.hypot(dx, dy));
        // Outward normal relative to triangle center (cx, cy)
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

      // Primary beam source on left optical collimator cannon
      const srcX = 30;
      const srcY = clamp(cy + 34 + ptr.ny * 115 - smooth * 18, 84, h - 84);
      const aimX = lerp(verts[0].x, verts[2].x, clamp(0.46 + ptr.ny * 0.08, 0.3, 0.7));
      const aimY = lerp(verts[0].y, verts[2].y, clamp(0.46 + ptr.ny * 0.08, 0.3, 0.7));

      const inDx = aimX - srcX;
      const inDy = aimY - srcY;
      const inLen = Math.max(1, Math.hypot(inDx, inDy));
      const inDir: Vec2 = { x: inDx / inLen, y: inDy / inLen };
      const inAngle = Math.atan2(inDir.y, inDir.x);

      const entryHit = intersectRaySegment({ x: srcX, y: srcY }, inDir, verts[2], verts[0]);
      const entryPt: Vec2 = entryHit ? entryHit.point : { x: aimX, y: aimY };

      // Helper: Trace a single coherent beam through the crystal using real Cauchy + Snell's Law!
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
          // Dynamic dispersion modulation: tight Solar White near phi=0 -> wide vivid Snell dispersion in Mist/Fire/TIR
          const nWave =
            1 +
            (compound.cauchyA - 1) * lerp(0.28, 1.0, smooth) +
            compound.cauchyB * sr.invLambdaSq * lerp(0.18, 2.35, spectrumPower) * dispersionGain;

          // Refract air (1.0) -> glass (nWave) across left entry facet
          const innerDir =
            refract2D(dir.x, dir.y, leftN.x, leftN.y, 1 / Math.max(1.05, nWave)) || dir;

          // Intersect internal ray with right face (verts[0] -> verts[1])
          const hitRight = intersectRaySegment(beamEntry, innerDir, verts[0], verts[1]);
          const hitBase = intersectRaySegment(beamEntry, innerDir, verts[1], verts[2]);

          const exitPt: Vec2 = hitRight
            ? hitRight.point
            : hitBase
              ? hitBase.point
              : { x: lerp(verts[0].x, verts[1].x, 0.55), y: lerp(verts[0].y, verts[1].y, 0.55) };

          // Outward refraction glass -> air across right face (flip normal inward for exiting ray!)
          const inRightN = { x: -rightN.x, y: -rightN.y };
          const refrOut = refract2D(innerDir.x, innerDir.y, inRightN.x, inRightN.y, Math.min(1.56, nWave * 0.71));

          let outDir: Vec2;
          if (refrOut) {
            // Gently elevate exit beam so the full 700nm->400nm dispersion sweeps right across the spectrometer wall
            const rawAng = Math.atan2(refrOut.y, refrOut.x);
            const guidedAng = clamp(rawAng - 0.14, -0.36, 0.48);
            outDir = { x: Math.cos(guidedAng), y: Math.sin(guidedAng) };
          } else {
            // Grazing fallback angle smoothly fanned by wavelength
            const fallbackAng = lerp(-0.08, 0.34, sr.u) + smooth * 0.08;
            outDir = { x: Math.cos(fallbackAng), y: Math.sin(fallbackAng) };
          }
          // Ensure exiting beam sweeps gracefully rightward toward spectrometer screen
          if (outDir.x < 0.3) {
            const ang = lerp(-0.18, 0.38, sr.u) + smooth * 0.08;
            outDir = { x: Math.cos(ang), y: Math.sin(ang) };
          }

          const distToScreen = (screenX - exitPt.x) / Math.max(0.25, outDir.x);
          const screenY = exitPt.y + outDir.y * distToScreen;

          // Total Internal Reflection secondary bounce off right facet down through base in Obsidian Night!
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

      // Optional Dual-Beam upper harmonic ray when user selects "Dual Beam"
      let secondaryEntry: Vec2 | null = null;
      let secondarySrcY = srcY - 82;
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
      // 5. PROJECTED FLOOR RAINBOW CAUSTIC POOL ON THE 3D OPTICAL TABLE
      // =========================================================================
      if (spectrumPower > 0.04) {
        ctx.save();
        ctx.globalCompositeOperation = phi > 0.24 ? 'screen' : 'multiply';
        const redRay = primaryRays[0];
        const midRay = primaryRays[Math.floor(primaryRays.length * 0.5)];
        const vioRay = primaryRays[primaryRays.length - 1];

        const poolX = lerp(midRay.exit.x, screenX, 0.54);
        const poolY = benchHorizonY + (h - benchHorizonY) * 0.36;
        const poolRx = (screenX - midRay.exit.x) * 0.52;
        const poolRy = (h - benchHorizonY) * 0.38;

        const floorCausticG = ctx.createLinearGradient(poolX - poolRx * 0.4, poolY - poolRy, poolX + poolRx * 0.5, poolY + poolRy);
        const cA = lerp(0.08, 0.28, spectrumPower) * (phi > 0.24 ? 1.0 : 0.42) * compound.causticBoost;
        floorCausticG.addColorStop(0, `rgba(${redRay.rgb.join(',')}, ${(cA * 0.55).toFixed(3)})`);
        floorCausticG.addColorStop(0.35, `rgba(255, 212, 86, ${(cA * 0.65).toFixed(3)})`);
        floorCausticG.addColorStop(0.62, `rgba(52, 224, 210, ${(cA * 0.8).toFixed(3)})`);
        floorCausticG.addColorStop(0.88, `rgba(${vioRay.rgb.join(',')}, ${(cA * 0.72).toFixed(3)})`);
        floorCausticG.addColorStop(1, 'rgba(130, 80, 255, 0)');

        ctx.fillStyle = floorCausticG;
        ctx.beginPath();
        ctx.ellipse(poolX, poolY, Math.max(40, poolRx), Math.max(20, poolRy), 0.08, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // =========================================================================
      // 6. PRECISION COLLIMATOR CANNON + INCOMING BEAM + FRESNEL ENTRY BOUNCE
      // =========================================================================
      const drawIncomingBeam = (fromY: number, toPt: Vec2, intensity: number) => {
        const ang = Math.atan2(toPt.y - fromY, toPt.x - srcX);
        const perpX = -Math.sin(ang);
        const perpY = Math.cos(ang);

        // Precision machined brass/titanium collimator optical barrel
        ctx.save();
        ctx.translate(srcX, fromY);
        ctx.rotate(ang);
        const barrelG = ctx.createLinearGradient(0, -15, 0, 15);
        if (phi > 0.3) {
          barrelG.addColorStop(0, '#1E293B');
          barrelG.addColorStop(0.38, '#64748B');
          barrelG.addColorStop(0.55, '#CBD5E1');
          barrelG.addColorStop(1, '#0F172A');
        } else {
          barrelG.addColorStop(0, '#78716C');
          barrelG.addColorStop(0.35, '#D6D3D1');
          barrelG.addColorStop(0.55, '#FAF8F5');
          barrelG.addColorStop(1, '#57534E');
        }
        ctx.fillStyle = barrelG;
        ctx.beginPath();
        ctx.roundRect(-34, -13, 38, 26, 5);
        ctx.fill();

        // Brass focusing ring collar
        ctx.fillStyle = phi > 0.3 ? '#D4A857' : '#B4883E';
        ctx.fillRect(-10, -13.5, 4, 27);

        // Glowing convex condenser lens front
        const lensG = ctx.createRadialGradient(5, 0, 0.5, 4, 0, 11);
        lensG.addColorStop(0, '#FFFFFF');
        lensG.addColorStop(0.55, 'rgba(255, 240, 198, 0.9)');
        lensG.addColorStop(1, 'rgba(255, 224, 150, 0)');
        ctx.fillStyle = lensG;
        ctx.beginPath();
        ctx.arc(4, 0, 9, -Math.PI * 0.5, Math.PI * 0.5);
        ctx.fill();
        ctx.restore();

        // Volumetric Gaussian incoming beam halo + collimated core
        ctx.save();
        ctx.globalCompositeOperation = phi > 0.22 ? 'screen' : 'source-over';
        const midX = (srcX + toPt.x) * 0.5;
        const midY = (fromY + toPt.y) * 0.5;
        const haloW = lerp(38, 30, smooth) * intensity;

        const haloG = ctx.createLinearGradient(
          midX - perpX * haloW,
          midY - perpY * haloW,
          midX + perpX * haloW,
          midY + perpY * haloW
        );
        haloG.addColorStop(0, 'rgba(255, 252, 240, 0)');
        haloG.addColorStop(0.32, `rgba(255, 245, 218, ${(lerp(0.18, 0.14, smooth) * intensity).toFixed(3)})`);
        haloG.addColorStop(0.5, `rgba(255, 255, 252, ${(lerp(0.56, 0.48, smooth) * intensity).toFixed(3)})`);
        haloG.addColorStop(0.68, `rgba(255, 245, 218, ${(lerp(0.18, 0.14, smooth) * intensity).toFixed(3)})`);
        haloG.addColorStop(1, 'rgba(255, 252, 240, 0)');

        ctx.beginPath();
        ctx.moveTo(srcX + perpX * haloW, fromY + perpY * haloW);
        ctx.lineTo(toPt.x + perpX * haloW, toPt.y + perpY * haloW);
        ctx.lineTo(toPt.x - perpX * haloW, toPt.y - perpY * haloW);
        ctx.lineTo(srcX - perpX * haloW, fromY - perpY * haloW);
        ctx.closePath();
        ctx.fillStyle = haloG;
        ctx.fill();

        // Razor collimated light spine
        ctx.beginPath();
        ctx.moveTo(srcX + 4, fromY);
        ctx.lineTo(toPt.x, toPt.y);
        ctx.strokeStyle =
          phi > 0.26
            ? `rgba(255, 253, 246, ${(0.95 * intensity).toFixed(3)})`
            : `rgba(255, 216, 128, ${(0.96 * intensity).toFixed(3)})`;
        ctx.lineWidth = lerp(6.4, 4.4, smooth) * intensity;
        ctx.lineCap = 'round';
        ctx.stroke();

        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.98 * intensity).toFixed(3)})`;
        ctx.lineWidth = 2.1 * intensity;
        ctx.stroke();

        // Subtle flowing EM phase wave on incoming white light (dramatic in EM Waves view, subtle whisper always)
        const waveAmp = viewMode === 'waves' ? 9.5 : 3.2;
        const waveAlpha = viewMode === 'waves' ? 0.72 : 0.22;
        drawEMWaveAlongSegment(
          ctx,
          srcX + 10,
          fromY,
          toPt.x,
          toPt.y,
          28,
          waveAmp * intensity,
          elapsed * 9.5,
          phi > 0.25
            ? `rgba(220, 242, 255, ${waveAlpha})`
            : `rgba(255, 196, 86, ${waveAlpha * 1.15})`,
          viewMode === 'waves' ? 1.8 : 1.1
        );

        // REAL FRESNEL PARTIAL SURFACE REFLECTION bouncing gently upward off the entry crystal facet!
        const dotIn = Math.cos(ang) * leftN.x + Math.sin(ang) * leftN.y;
        const reflX = Math.cos(ang) - 2 * dotIn * leftN.x;
        const reflY = Math.sin(ang) - 2 * dotIn * leftN.y;
        const fEndX = toPt.x + reflX * 260;
        const fEndY = toPt.y + reflY * 260;
        const fresG = ctx.createLinearGradient(toPt.x, toPt.y, fEndX, fEndY);
        const fresA = lerp(0.18, 0.34, smooth) * intensity;
        fresG.addColorStop(0, `rgba(240, 248, 255, ${fresA.toFixed(3)})`);
        fresG.addColorStop(0.5, `rgba(186, 224, 255, ${(fresA * 0.36).toFixed(3)})`);
        fresG.addColorStop(1, 'rgba(186, 224, 255, 0)');
        ctx.strokeStyle = fresG;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(toPt.x, toPt.y);
        ctx.lineTo(fEndX, fEndY);
        ctx.stroke();

        // Traveling photonic pulse packets along incoming beam
        for (let p = 0; p < pulsesRef.current.length; p++) {
          const age = elapsed - pulsesRef.current[p].startSec;
          if (age >= 0 && age < 0.36) {
            const k = smootherstep(age / 0.36);
            const px = lerp(srcX + 6, toPt.x, k);
            const py = lerp(fromY, toPt.y, k);
            const pg = ctx.createRadialGradient(px, py, 1, px, py, 28);
            pg.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
            pg.addColorStop(0.4, 'rgba(255, 236, 184, 0.62)');
            pg.addColorStop(1, 'rgba(255, 224, 150, 0)');
            ctx.fillStyle = pg;
            ctx.beginPath();
            ctx.arc(px, py, 28, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      };

      drawIncomingBeam(srcY, entryPt, 1.0);
      if (secondaryEntry) {
        drawIncomingBeam(secondarySrcY, secondaryEntry, 0.72);
      }

      // =========================================================================
      // 7. EXITED VOLUMETRIC 22-WAVELENGTH SNELL RAINBOW FAN + EM WAVES + SPECTROMETER PAINTING
      // =========================================================================
      const drawSpectralFan = (rays: TracedRay[], gain: number) => {
        ctx.save();
        ctx.globalCompositeOperation = phi > 0.22 ? 'screen' : 'multiply';
        const fanFade = (1 - tirStrength * 0.42) * gain;

        // 7A. Wide silky volumetric spectral mist cone (zero harsh seams!)
        for (let i = 0; i < rays.length - 1; i++) {
          const r0 = rays[i];
          const r1 = rays[i + 1];
          const reach0 = (screenX - r0.exit.x) / Math.max(0.25, r0.outDir.x);
          const reach1 = (screenX - r1.exit.x) / Math.max(0.25, r1.outDir.x);
          const e0x = r0.exit.x + r0.outDir.x * reach0;
          const e0y = r0.exit.y + r0.outDir.y * reach0;
          const e1x = r1.exit.x + r1.outDir.x * reach1;
          const e1y = r1.exit.y + r1.outDir.y * reach1;

          // Expand polygon slightly vertically for silky Gaussian overlap between adjacent rays
          const pad = viewMode === 'waves' ? 6 : 16;
          const [r, g, b] = r0.rgb;
          const weight = 0.72 + 0.28 * Math.sin(r0.u * Math.PI);
          const baseA =
            lerp(0.08, 0.24, spectrumPower) *
            weight *
            fanFade *
            (phi > 0.22 ? 1.08 : 0.78) *
            compound.causticBoost *
            (viewMode === 'waves' ? 0.56 : 1.0);

          const fg = ctx.createLinearGradient(
            r0.exit.x,
            r0.exit.y,
            (e0x + e1x) * 0.5,
            (e0y + e1y) * 0.5
          );
          fg.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${clamp(baseA * 1.48, 0, 0.88).toFixed(3)})`);
          fg.addColorStop(0.42, `rgba(${r}, ${g}, ${b}, ${clamp(baseA * 0.96, 0, 0.76).toFixed(3)})`);
          fg.addColorStop(0.86, `rgba(${r}, ${g}, ${b}, ${clamp(baseA * 0.62, 0, 0.58).toFixed(3)})`);
          fg.addColorStop(1, `rgba(${r}, ${g}, ${b}, ${clamp(baseA * 0.22, 0, 0.3).toFixed(3)})`);

          ctx.beginPath();
          ctx.moveTo(r0.exit.x, r0.exit.y);
          ctx.lineTo(e0x, e0y - pad);
          ctx.lineTo(e1x, e1y + pad);
          ctx.lineTo(r1.exit.x, r1.exit.y);
          ctx.closePath();
          ctx.fillStyle = fg;
          ctx.fill();
        }

        // 7B. Radiant Spectrometer Projection Band painted right onto the right-wall collector screen!
        ctx.globalCompositeOperation = 'screen';
        for (let i = 0; i < rays.length; i++) {
          const ray = rays[i];
          if (ray.screenY < scrTopY - 20 || ray.screenY > scrBotY + 20) continue;
          const [r, g, b] = ray.rgb;
          const spotR = lerp(10, 26, spectrumPower) * gain;
          const sg = ctx.createRadialGradient(screenX, ray.screenY, 0.5, screenX, ray.screenY, spotR);
          const sA = lerp(0.18, 0.62, spectrumPower) * fanFade;
          sg.addColorStop(0, `rgba(255, 255, 255, ${(sA * 0.55).toFixed(3)})`);
          sg.addColorStop(0.35, `rgba(${r}, ${g}, ${b}, ${sA.toFixed(3)})`);
          sg.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
          ctx.fillStyle = sg;
          ctx.beginPath();
          ctx.arc(screenX, ray.screenY, spotR, 0, Math.PI * 2);
          ctx.fill();
        }

        // 7C. Living Sinusoidal Electromagnetic Wave Trains (Red = Long Calm Waves -> Violet = Tight Rapid Waves!)
        if (viewMode === 'waves' || spectrumPower > 0.25) {
          const step = viewMode === 'waves' ? 3 : 4;
          for (let i = 1; i < rays.length; i += step) {
            const ray = rays[i];
            const reach = (screenX - ray.exit.x) / Math.max(0.25, ray.outDir.x);
            const ex = ray.exit.x + ray.outDir.x * reach;
            const ey = ray.exit.y + ray.outDir.y * reach;
            const [r, g, b] = ray.rgb;
            // True physical wavelength scaling: 690nm red has ~1.7x longer wavelength than 400nm violet!
            const wlPx = lerp(42, 22, ray.u);
            const amp = viewMode === 'waves' ? 8.5 * gain : 2.6 * spectrumPower * gain;
            const alpha =
              viewMode === 'waves'
                ? clamp(0.76 * fanFade, 0.12, 0.88)
                : clamp(0.24 * spectrumPower * fanFade, 0, 0.32);

            drawEMWaveAlongSegment(
              ctx,
              ray.exit.x,
              ray.exit.y,
              ex,
              ey,
              wlPx,
              amp,
              elapsed * lerp(7.2, 12.2, ray.u) + ray.u * 2.5,
              `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`,
              viewMode === 'waves' ? 1.9 : 1.15
            );
          }
        }

        // 7D. Intense Collimated Solar White core near Day (phi -> 0)
        if (phi < 0.34 && gain > 0.8) {
          const dayK = smootherstep(1 - phi / 0.34);
          ctx.globalCompositeOperation = 'source-over';
          const mid = rays[Math.floor(rays.length * 0.5)];
          const reach = (screenX - mid.exit.x) / Math.max(0.25, mid.outDir.x);
          const wx = mid.exit.x + mid.outDir.x * reach;
          const wy = mid.exit.y + mid.outDir.y * reach;
          const wg = ctx.createLinearGradient(mid.exit.x, mid.exit.y, wx, wy);
          wg.addColorStop(0, `rgba(255, 253, 240, ${(dayK * 0.95).toFixed(3)})`);
          wg.addColorStop(0.5, `rgba(255, 232, 166, ${(dayK * 0.45).toFixed(3)})`);
          wg.addColorStop(1, 'rgba(255, 224, 150, 0)');
          ctx.strokeStyle = wg;
          ctx.lineWidth = 22;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(mid.exit.x, mid.exit.y);
          ctx.lineTo(wx, wy);
          ctx.stroke();

          ctx.strokeStyle = `rgba(255, 255, 255, ${(dayK * 0.96).toFixed(3)})`;
          ctx.lineWidth = 3.8;
          ctx.beginPath();
          ctx.moveTo(mid.exit.x, mid.exit.y);
          ctx.lineTo(wx, wy);
          ctx.stroke();
        }

        // 7E. Click-Triggered Photonic Soliton Pulse racing across the rainbow & striking the collector wall!
        ctx.globalCompositeOperation = 'screen';
        for (let p = 0; p < pulsesRef.current.length; p++) {
          const age = elapsed - pulsesRef.current[p].startSec;
          if (age >= 0.3 && age < 0.98) {
            const k = smootherstep((age - 0.3) / 0.68);
            const waveFade = Math.sin(k * Math.PI) * pulsesRef.current[p].strength * gain;
            for (let i = 0; i < rays.length; i += 2) {
              const ray = rays[i];
              const reach = (screenX - ray.exit.x) / Math.max(0.25, ray.outDir.x);
              const d = lerp(8, reach, k);
              const px = ray.exit.x + ray.outDir.x * d;
              const py = ray.exit.y + ray.outDir.y * d;
              const [r, g, b] = ray.rgb;
              const pR = Math.max(4, 20 * waveFade);
              const pg = ctx.createRadialGradient(px, py, 0.5, px, py, pR);
              pg.addColorStop(0, `rgba(255, 255, 255, ${(waveFade * 0.72).toFixed(3)})`);
              pg.addColorStop(0.42, `rgba(${r}, ${g}, ${b}, ${(waveFade * 0.56).toFixed(3)})`);
              pg.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
              ctx.fillStyle = pg;
              ctx.beginPath();
              ctx.arc(px, py, pR, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }

        // 7F. Obsidian Night TOTAL INTERNAL REFLECTION Secondary Chromatic Laser Fan exiting through base!
        if (tirStrength > 0.03 && gain > 0.8) {
          ctx.globalCompositeOperation = 'screen';
          for (let i = 0; i < rays.length; i += 4) {
            const ray = rays[i];
            if (!ray.tirBounce || !ray.tirExitDir) continue;
            const tLen = Math.max(200, h - ray.tirBounce.y + 60);
            const tx = ray.tirBounce.x + ray.tirExitDir.x * tLen;
            const ty = ray.tirBounce.y + ray.tirExitDir.y * tLen;
            const [r, g, b] = ray.rgb;
            const tg = ctx.createLinearGradient(ray.tirBounce.x, ray.tirBounce.y, tx, ty);
            tg.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${(tirStrength * 0.52).toFixed(3)})`);
            tg.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, ${(tirStrength * 0.2).toFixed(3)})`);
            tg.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
            ctx.strokeStyle = tg;
            ctx.lineWidth = 10;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(ray.tirBounce.x, ray.tirBounce.y);
            ctx.lineTo(tx, ty);
            ctx.stroke();
          }
          const midTir = primaryRays[Math.floor(primaryRays.length * 0.5)];
          if (midTir.tirBounce && midTir.tirExitDir) {
            const tLen = Math.max(200, h - midTir.tirBounce.y + 60);
            ctx.strokeStyle = `rgba(226, 248, 255, ${(tirStrength * 0.94).toFixed(3)})`;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(midTir.tirBounce.x, midTir.tirBounce.y);
            ctx.lineTo(
              midTir.tirBounce.x + midTir.tirExitDir.x * tLen,
              midTir.tirBounce.y + midTir.tirExitDir.y * tLen
            );
            ctx.stroke();
          }
        }
        ctx.restore();
      };

      drawSpectralFan(primaryRays, 1.0);
      if (secondaryRays.length > 0) {
        drawSpectralFan(secondaryRays, 0.58);
      }

      // =========================================================================
      // 8. 54 WAVELENGTH-TINTED FLOATING OPTICAL CHAMBER DUST MOTES
      // =========================================================================
      ctx.save();
      ctx.globalCompositeOperation = phi > 0.24 ? 'screen' : 'source-over';
      for (let m = 0; m < CHAMBER_MOTES.length; m++) {
        const dm = CHAMBER_MOTES[m];
        const prog = (dm.t + elapsed * dm.speed) % 1;
        const twinkle = (0.3 + 0.7 * Math.sin(elapsed * 2.5 + dm.phase)) * Math.sin(prog * Math.PI);
        if (twinkle <= 0.04) continue;

        if (dm.kind === 'in') {
          const mx = lerp(srcX + 14, entryPt.x - 6, prog);
          const my = lerp(srcY, entryPt.y, prog) + (dm.u - 0.5) * 20 + Math.sin(elapsed * 1.4 + dm.phase) * 3;
          ctx.fillStyle = `rgba(255, 252, 236, ${(twinkle * 0.76).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(mx, my, Math.max(0.55, dm.r * 0.85), 0, Math.PI * 2);
          ctx.fill();
        } else if (dm.kind === 'fan') {
          const rayIdx = clamp(Math.floor(dm.u * primaryRays.length), 0, primaryRays.length - 1);
          const ray = primaryRays[rayIdx];
          const reach = (screenX - ray.exit.x) / Math.max(0.25, ray.outDir.x);
          const dist = 14 + prog * reach * 0.94;
          const mx = ray.exit.x + ray.outDir.x * dist;
          const my = ray.exit.y + ray.outDir.y * dist + Math.sin(elapsed * 1.2 + dm.phase) * 4;
          const [r, g, b] = ray.rgb;
          ctx.fillStyle =
            phi < 0.18
              ? `rgba(255, 246, 214, ${(twinkle * 0.65).toFixed(3)})`
              : `rgba(${r}, ${g}, ${b}, ${(twinkle * 0.88).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(mx, my, Math.max(0.6, dm.r), 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Subtle ambient dust floating in the studio spotlight
          const mx = cx + (dm.t - 0.5) * w * 0.7;
          const my = h * 0.15 + dm.u * h * 0.65 + Math.sin(elapsed * 0.6 + dm.phase) * 10;
          ctx.fillStyle =
            phi > 0.3
              ? `rgba(186, 210, 255, ${(twinkle * 0.22).toFixed(3)})`
              : `rgba(255, 246, 224, ${(twinkle * 0.34).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(mx, my, Math.max(0.55, dm.r * 0.7), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();

      // =========================================================================
      // 9. HEAVY PHOTOREALISTIC 3D SCULPTED OPTICAL GLASS CRYSTAL BLOCK
      // =========================================================================
      // 9A. 3D Extruded Thick Crystal Side Walls with realistic internal optical depth
      const [tdR, tdG, tdB] = compound.tintDay;
      const [tnR, tnG, tnB] = compound.tintNight;
      const sideFaces: Array<[number, number]> = [
        [0, 1],
        [1, 2],
        [2, 0],
      ];
      for (let f = 0; f < sideFaces.length; f++) {
        const [a, b] = sideFaces[f];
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
          rgbToCss(
            lerpRgb({ r: 255, g: 255, b: 255 }, { r: tnR, g: tnG, b: tnB }, smooth),
            lerp(0.38, 0.26, smooth)
          )
        );
        sideG.addColorStop(
          0.55,
          rgbToCss(
            lerpRgb({ r: tdR, g: tdG, b: tdB }, { r: 24, g: 42, b: 82 }, smooth),
            lerp(0.28, 0.38, smooth)
          )
        );
        sideG.addColorStop(
          1,
          rgbToCss(
            lerpRgb({ r: 164, g: 184, b: 210 }, { r: 10, g: 16, b: 34 }, smooth),
            lerp(0.3, 0.56, smooth)
          )
        );
        ctx.fillStyle = sideG;
        ctx.fill();

        ctx.strokeStyle = rgbToCss(
          lerpRgb({ r: 255, g: 255, b: 255 }, { r: 174, g: 222, b: 255 }, smooth),
          lerp(0.5, 0.38, smooth)
        );
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // 9B. Front Optical Crystal Face + TRUE INTERNAL SNELL BENDING FAN & COMPRESSED EM WAVES!
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(verts[0].x, verts[0].y);
      ctx.lineTo(verts[1].x, verts[1].y);
      ctx.lineTo(verts[2].x, verts[2].y);
      ctx.closePath();

      const faceG = ctx.createLinearGradient(
        verts[0].x - prismR * 0.35,
        verts[0].y,
        verts[1].x,
        verts[1].y
      );
      faceG.addColorStop(
        0,
        rgbToCss(
          lerpRgb({ r: 255, g: 255, b: 255 }, { r: tnR + 48, g: tnG + 40, b: 255 }, smooth),
          lerp(0.68, 0.26, smooth)
        )
      );
      faceG.addColorStop(
        0.48,
        rgbToCss(
          lerpRgb({ r: tdR, g: tdG, b: tdB }, { r: 26, g: 42, b: 82 }, smooth),
          lerp(0.32, 0.28, smooth)
        )
      );
      faceG.addColorStop(
        1,
        rgbToCss(
          lerpRgb({ r: 255, g: 244, b: 222 }, { r: 110, g: 92, b: 218 }, smooth),
          lerp(0.38, 0.22, smooth)
        )
      );
      ctx.fillStyle = faceG;
      ctx.fill();

      ctx.clip();

      // Internal refracted multi-wavelength ray fan bending smoothly across the glass crystal!
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const drawInternalFan = (rays: TracedRay[], gain: number) => {
        for (let i = 0; i < rays.length; i += 2) {
          const ray = rays[i];
          const [r, g, b] = ray.rgb;
          const ig = ctx.createLinearGradient(ray.entry.x, ray.entry.y, ray.exit.x, ray.exit.y);
          ig.addColorStop(0, `rgba(255, 255, 255, ${(0.55 * gain).toFixed(3)})`);
          ig.addColorStop(
            0.36,
            `rgba(${lerp(255, r, 0.55) | 0}, ${lerp(255, g, 0.55) | 0}, ${lerp(255, b, 0.55) | 0}, ${(lerp(0.16, 0.34, spectrumPower) * gain).toFixed(3)})`
          );
          ig.addColorStop(1, `rgba(${r}, ${g}, ${b}, ${(lerp(0.18, 0.42, spectrumPower) * gain).toFixed(3)})`);
          ctx.strokeStyle = ig;
          ctx.lineWidth = viewMode === 'waves' ? 3.2 : 5.4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(ray.entry.x, ray.entry.y);
          ctx.lineTo(ray.exit.x, ray.exit.y);
          ctx.stroke();

          // Compressed shorter-wavelength EM wave inside dense glass (lambda_glass = lambda_air / n)!
          if (viewMode === 'waves' && i % 4 === 0) {
            drawEMWaveAlongSegment(
              ctx,
              ray.entry.x,
              ray.entry.y,
              ray.exit.x,
              ray.exit.y,
              lerp(22, 12, ray.u),
              4.2 * gain,
              elapsed * lerp(7.2, 12.2, ray.u),
              `rgba(${r}, ${g}, ${b}, ${(0.82 * gain).toFixed(3)})`,
              1.4
            );
          }
        }
      };

      drawInternalFan(primaryRays, 1.0);
      if (secondaryRays.length > 0) drawInternalFan(secondaryRays, 0.62);

      // Internal TIR reflection ray bouncing from right exit facet down to crystal base in Obsidian Night!
      const midPrimary = primaryRays[Math.floor(primaryRays.length * 0.5)];
      if (tirStrength > 0.04 && midPrimary.tirBounce) {
        ctx.strokeStyle = `rgba(96, 224, 255, ${(tirStrength * 0.56).toFixed(3)})`;
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.moveTo(midPrimary.exit.x, midPrimary.exit.y);
        ctx.lineTo(midPrimary.tirBounce.x, midPrimary.tirBounce.y);
        ctx.stroke();

        ctx.strokeStyle = `rgba(232, 250, 255, ${(tirStrength * 0.96).toFixed(3)})`;
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }

      // Internal photonic pulse crystal bloom
      for (let p = 0; p < pulsesRef.current.length; p++) {
        const age = elapsed - pulsesRef.current[p].startSec;
        if (age >= 0.26 && age < 0.6) {
          const flash = Math.sin(((age - 0.26) / 0.34) * Math.PI) * pulsesRef.current[p].strength;
          const fx = (entryPt.x + midPrimary.exit.x) * 0.5;
          const fy = (entryPt.y + midPrimary.exit.y) * 0.5;
          const fg = ctx.createRadialGradient(fx, fy, 2, fx, fy, prismR * 0.95);
          fg.addColorStop(0, `rgba(255, 255, 255, ${(flash * 0.58).toFixed(3)})`);
          fg.addColorStop(0.5, `rgba(148, 226, 255, ${(flash * 0.28).toFixed(3)})`);
          fg.addColorStop(1, 'rgba(148, 226, 255, 0)');
          ctx.fillStyle = fg;
          ctx.fillRect(cx - prismR * 1.4, cy - prismR * 1.4, prismR * 2.8, prismR * 2.8);
        }
      }

      // Sweeping Fresnel glass reflection ribbon steered smoothly by cursor
      const sheenX = cx + ptr.nx * 50;
      const sheenY = cy + ptr.ny * 36;
      const sheenG = ctx.createLinearGradient(sheenX - 96, sheenY - 96, sheenX + 96, sheenY + 96);
      sheenG.addColorStop(0, 'rgba(255, 255, 255, 0)');
      sheenG.addColorStop(0.42, `rgba(255, 255, 255, ${lerp(0.56, 0.32, smooth).toFixed(3)})`);
      sheenG.addColorStop(0.52, `rgba(255, 255, 255, ${lerp(0.16, 0.08, smooth).toFixed(3)})`);
      sheenG.addColorStop(0.64, `rgba(216, 240, 255, ${lerp(0.24, 0.16, smooth).toFixed(3)})`);
      sheenG.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = sheenG;
      ctx.fillRect(cx - prismR * 1.5, cy - prismR * 1.5, prismR * 3, prismR * 3);
      ctx.restore();
      ctx.restore(); // end crystal clip

      // 9C. DOUBLE-BEVELED CHAMFERED CRYSTAL EDGES + IRIDESCENT OUTER RIM
      ctx.save();
      const innerScale = 0.91;
      const innerVerts = verts.map((v) => ({
        x: cx + (v.x - cx) * innerScale,
        y: cy + (v.y - cy) * innerScale,
      }));

      ctx.strokeStyle = rgbToCss(
        lerpRgb({ r: 255, g: 255, b: 255 }, { r: 162, g: 214, b: 255 }, smooth),
        lerp(0.52, 0.36, smooth)
      );
      ctx.lineWidth = 1;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(innerVerts[0].x, innerVerts[0].y);
      ctx.lineTo(innerVerts[1].x, innerVerts[1].y);
      ctx.lineTo(innerVerts[2].x, innerVerts[2].y);
      ctx.closePath();
      ctx.stroke();

      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.moveTo(verts[k].x, verts[k].y);
        ctx.lineTo(innerVerts[k].x, innerVerts[k].y);
        ctx.stroke();
      }

      const rimGrad = ctx.createLinearGradient(verts[2].x, verts[2].y, verts[1].x, verts[1].y);
      rimGrad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
      rimGrad.addColorStop(0.45, phi > 0.3 ? 'rgba(116, 236, 255, 0.92)' : 'rgba(251, 200, 74, 0.8)');
      rimGrad.addColorStop(1, phi > 0.3 ? 'rgba(204, 142, 255, 0.94)' : 'rgba(255, 255, 255, 0.95)');
      ctx.strokeStyle = rimGrad;
      ctx.lineWidth = 2.2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(verts[0].x, verts[0].y);
      ctx.lineTo(verts[1].x, verts[1].y);
      ctx.lineTo(verts[2].x, verts[2].y);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();

      // 9D. DIAMOND OPTICAL STAR-GLINTS AT ENTRY, EXIT, TOP APEX & TIR BOUNCE NODES
      drawStarGlint(
        ctx,
        entryPt.x,
        entryPt.y,
        lerp(18, 24, compound.causticBoost - 0.35),
        0.95,
        phi > 0.25 ? '186, 238, 255' : '255, 234, 174'
      );
      drawStarGlint(
        ctx,
        midPrimary.exit.x,
        midPrimary.exit.y,
        lerp(18, 28, spectrumPower) * compound.causticBoost,
        lerp(0.75, 0.96, spectrumPower),
        phi > 0.25 ? '138, 230, 255' : '255, 226, 152'
      );
      if (secondaryEntry) {
        drawStarGlint(ctx, secondaryEntry.x, secondaryEntry.y, 15, 0.8, '196, 236, 255');
      }
      const apexSparkle =
        0.4 + 0.45 * Math.pow(0.5 + 0.5 * Math.sin(elapsed * 2.4 + ptr.nx * 5), 2);
      drawStarGlint(
        ctx,
        verts[0].x,
        verts[0].y,
        14 * compound.causticBoost,
        apexSparkle * lerp(0.55, 0.92, smooth),
        '218, 240, 255'
      );
      if (tirStrength > 0.1 && midPrimary.tirBounce) {
        drawStarGlint(
          ctx,
          midPrimary.tirBounce.x,
          midPrimary.tirBounce.y,
          21 * tirStrength,
          tirStrength * 0.96,
          '92, 224, 255'
        );
      }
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
    handledPointerRef.current = true;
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
    if (handledPointerRef.current) {
      handledPointerRef.current = false;
      return;
    }
    stopAuto();
    triggerPulse(1);
    const next = targetPhi < 0.24 ? 0.48 : targetPhi < 0.62 ? 0.74 : targetPhi < 0.9 ? 1 : 0;
    if (soundEnabled) acousticEngine.playDetent(next >= 0.45);
    onChangeTarget(next);
  };

  const isDarkUi = canvasDarkUi;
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
                width: 'calc(33.333% - 1.33px)',
                transform: `translate3d(${activeCompoundIdx * 100}%, 0, 0)`,
                transition: 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1)',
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
                width: 'calc(33.333% - 1.33px)',
                transform: `translate3d(${activeOpticsIdx * 100}%, 0, 0)`,
                transition: 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1)',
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
              width: 'calc(25% - 2px)',
              transform: `translate3d(${activePresetIdx * 100}%, 0, 0)`,
              transition: 'transform 360ms cubic-bezier(0.22, 1, 0.36, 1)',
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

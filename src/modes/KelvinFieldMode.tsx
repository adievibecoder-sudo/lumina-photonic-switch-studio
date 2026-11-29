import React, { useEffect, useRef } from 'react';
import { Moon, Sun } from 'lucide-react';
import {
  applyAtmosphereCssVars,
  clamp,
  DEFAULT_SWITCH_SPRING,
  kelvinToRgb,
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

interface Ripple {
  x: number;
  y: number;
  born: number;
  kelvin: number;
}

interface BokehMote {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  phase: number;
}

const BOKEH_MOTES: BokehMote[] = Array.from({ length: 20 }, (_, i) => {
  const s1 = Math.sin(i * 71.3 + 9.2) * 43758.5453;
  const s2 = Math.sin(i * 193.7 + 53.1) * 43758.5453;
  return {
    x: s1 - Math.floor(s1),
    y: s2 - Math.floor(s2),
    r: 10 + (i % 5) * 6,
    vx: ((i % 2 === 0 ? 1 : -1) * (4 + (i % 4) * 2)) / 1000,
    vy: -((3 + (i % 3) * 2) / 1000),
    phase: i * 1.13,
  };
});

const MIN_KELVIN = 2100;
const MAX_KELVIN = 10500;

const KELVIN_PRESETS = [
  { label: 'Candle', k: 2100, phi: 0 },
  { label: 'Golden', k: 3400, phi: (3400 - MIN_KELVIN) / (MAX_KELVIN - MIN_KELVIN) },
  { label: 'Daylight', k: 5600, phi: (5600 - MIN_KELVIN) / (MAX_KELVIN - MIN_KELVIN) },
  { label: 'Overcast', k: 7400, phi: (7400 - MIN_KELVIN) / (MAX_KELVIN - MIN_KELVIN) },
  { label: 'Moonlight', k: 10500, phi: 1 },
];

function phiToKelvin(phi: number): number {
  return Math.round(lerp(MIN_KELVIN, MAX_KELVIN, clamp(phi, 0, 1)));
}

function describeKelvin(kelvin: number): string {
  if (kelvin < 2800) return 'incandescent amber · candle & hearth';
  if (kelvin < 4300) return 'golden hour · warm directional sun';
  if (kelvin < 6400) return 'balanced D55 · architectural daylight';
  if (kelvin < 8400) return 'open skylight · high-altitude overcast';
  return 'lunar zenith · crisp starlit blue';
}

export const KelvinFieldMode: React.FC<ModeProps> = ({
  targetPhi,
  themeVersion = 0,
  onChangeTarget,
  soundEnabled,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const gridCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const trackRef = useRef<HTMLButtonElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const spectrumRef = useRef<HTMLDivElement | null>(null);
  const markerRef = useRef<HTMLDivElement | null>(null);
  const kelvinValueRef = useRef<HTMLSpanElement | null>(null);
  const kelvinDescRef = useRef<HTMLSpanElement | null>(null);
  const swatchRef = useRef<HTMLSpanElement | null>(null);
  const miredRef = useRef<HTMLSpanElement | null>(null);
  const moonAuraRef = useRef<HTMLButtonElement | null>(null);
  const sunAuraRef = useRef<HTMLButtonElement | null>(null);

  const targetRef = useRef(targetPhi);
  const ripplesRef = useRef<Ripple[]>([]);
  const springRef = useRef({ value: targetPhi, velocity: 0 });
  const pointerRef = useRef({ x: 0.5, y: 0.44, active: false });
  const isDraggingSwitchRef = useRef(false);
  const dragMovedRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragStartPhiRef = useRef(targetPhi);
  const lastPointerCommitRef = useRef(0);
  const isScrubbingBarRef = useRef(false);

  const TRACK_W = 264;
  const TRACK_H = 108;
  const THUMB_SIZE = 86;
  const PAD = 11;
  const TRAVEL = TRACK_W - THUMB_SIZE - PAD * 2;

  const emitRipple = (normX: number, normY: number, phiVal: number) => {
    ripplesRef.current.push({
      x: normX,
      y: normY,
      born: performance.now(),
      kelvin: phiToKelvin(phiVal),
    });
    if (ripplesRef.current.length > 6) {
      ripplesRef.current.shift();
    }
  };

  useEffect(() => {
    const prev = targetRef.current;
    targetRef.current = targetPhi;
    if (Math.abs(prev - targetPhi) > 0.04) {
      emitRipple(lerp(0.58, 0.42, targetPhi), 0.42, targetPhi);
    }
  }, [targetPhi, themeVersion]);

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;
    let lastDocPhi = -1;
    let lastDomPhi = -1;
    let lastDark: boolean | null = null;
    let lastKelvinShown = -1;
    let lastCanvasDraw = 0;

    const drawHexagon = (
      ctx: CanvasRenderingContext2D,
      cx: number,
      cy: number,
      r: number
    ) => {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i - Math.PI / 6;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    };

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.04, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const elapsed = Math.max(0, (now - startTime) / 1000);

      if (!isDraggingSwitchRef.current && !isScrubbingBarRef.current) {
        springRef.current = stepSpring(
          springRef.current,
          targetRef.current,
          dt,
          DEFAULT_SWITCH_SPRING
        );
      }

      const phi = clamp(springRef.current.value, 0, 1);
      const smooth = smootherstep(phi);
      const kelvin = phiToKelvin(phi);
      const bbRgb = kelvinToRgb(kelvin);
      const mired = Math.round(1_000_000 / kelvin);

      if (Math.abs(phi - lastDocPhi) > 0.0012) {
        lastDocPhi = phi;
        const tokens = applyAtmosphereCssVars(document.documentElement, phi, true);
        if (lastDark !== tokens.isDark) {
          lastDark = tokens.isDark;
          document.documentElement.classList.toggle('dark', tokens.isDark);
        }
      }

      if (kelvin !== lastKelvinShown) {
        lastKelvinShown = kelvin;
        if (kelvinValueRef.current) {
          kelvinValueRef.current.textContent = `${kelvin.toLocaleString()} K`;
        }
        if (kelvinDescRef.current) {
          kelvinDescRef.current.textContent = describeKelvin(kelvin);
        }
        if (miredRef.current) {
          miredRef.current.textContent = `${mired} MK⁻¹ · CRI 98`;
        }
        if (swatchRef.current) {
          swatchRef.current.style.backgroundColor = rgbToCss(bbRgb);
          swatchRef.current.style.boxShadow = `0 0 14px ${rgbToCss(bbRgb, 0.72)}`;
        }
      }

      if (Math.abs(phi - lastDomPhi) > 0.0008) {
        lastDomPhi = phi;

        const thumbX = lerp(PAD + TRAVEL, PAD, phi);
        if (thumbRef.current) {
          thumbRef.current.style.transform = `translate3d(${thumbX.toFixed(2)}px, ${PAD}px, 0)`;
          thumbRef.current.style.background = `radial-gradient(circle at 34% 28%, #FFFFFF 0%, ${rgbToCss(bbRgb)} 66%, ${rgbToCss(lerpRgb(bbRgb, { r: 22, g: 26, b: 42 }, 0.38))} 100%)`;
          thumbRef.current.style.boxShadow = `0 0 34px ${rgbToCss(bbRgb, 0.78)}, 0 0 0 1px rgba(255,255,255,0.6), inset 0 3px 6px rgba(255,255,255,0.9)`;
        }

        if (trackRef.current) {
          trackRef.current.style.background = `linear-gradient(180deg, ${rgbToCss(lerpRgb({ r: 218, g: 210, b: 198 }, { r: 15, g: 19, b: 36 }, smooth), 0.92)} 0%, ${rgbToCss(lerpRgb({ r: 242, g: 237, b: 228 }, { r: 9, g: 12, b: 24 }, smooth), 0.96)} 100%)`;
          trackRef.current.style.boxShadow = `inset 0 8px 20px rgba(0,0,0,${lerp(0.16, 0.72, smooth).toFixed(2)}), 0 22px 54px ${rgbToCss(bbRgb, lerp(0.24, 0.36, smooth))}`;
        }

        if (markerRef.current) {
          const pct = (1 - phi) * 100;
          markerRef.current.style.left = `${pct.toFixed(2)}%`;
        }

        if (moonAuraRef.current) {
          const coolStrength = lerp(0.32, 1, smooth);
          moonAuraRef.current.style.boxShadow = `0 0 ${Math.round(lerp(12, 42, smooth))}px rgba(154, 192, 255, ${(coolStrength * 0.56).toFixed(2)})`;
          moonAuraRef.current.style.opacity = `${lerp(0.52, 1, smooth).toFixed(2)}`;
        }
        if (sunAuraRef.current) {
          const warmStrength = lerp(1, 0.32, smooth);
          sunAuraRef.current.style.boxShadow = `0 0 ${Math.round(lerp(42, 12, smooth))}px rgba(255, 174, 72, ${(warmStrength * 0.6).toFixed(2)})`;
          sunAuraRef.current.style.opacity = `${lerp(1, 0.52, smooth).toFixed(2)}`;
        }
      }

      // Full-Stage Reactive Spacetime Dot-Matrix + Cursor Gravity + Dual Shockwaves + Photon Filaments
      const isActive =
        isDraggingSwitchRef.current ||
        isScrubbingBarRef.current ||
        pointerRef.current.active ||
        ripplesRef.current.length > 0 ||
        Math.abs(springRef.current.velocity) > 0.002 ||
        Math.abs(phi - targetRef.current) > 0.002;
      if (!isActive && now - lastCanvasDraw < 42 && lastCanvasDraw > 0) {
        return;
      }
      lastCanvasDraw = now;

      const canvas = gridCanvasRef.current;
      const stage = stageRef.current;
      if (!canvas || !stage) return;

      const w = Math.max(320, stage.clientWidth || 960);
      const h = Math.max(460, stage.clientHeight || 580);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const centerX = w * 0.5;
      const centerY = h * 0.4;
      const focusX = centerX + lerp(66, -66, phi);

      // Ambient Blackbody Radial Field Glow
      const bgGlow = ctx.createRadialGradient(focusX, centerY, 18, focusX, centerY, Math.max(w, h) * 0.58);
      bgGlow.addColorStop(0, rgbToCss(bbRgb, lerp(0.3, 0.26, smooth)));
      bgGlow.addColorStop(0.45, rgbToCss(bbRgb, 0.1));
      bgGlow.addColorStop(1, rgbToCss(bbRgb, 0));
      ctx.fillStyle = bgGlow;
      ctx.fillRect(0, 0, w, h);

      // Clean expired shockwave ripples
      const activeRipples = ripplesRef.current.filter((rp) => now - rp.born < 1750);
      ripplesRef.current = activeRipples;

      const ptr = pointerRef.current;
      const ptrX = ptr.x * w;
      const ptrY = ptr.y * h;

      // 1. Spacetime Dot-Matrix Grid (fast batched calm path + excited gravitational/ripple dots)
      const spacing = 28;
      const cols = Math.ceil(w / spacing) + 1;
      const rows = Math.ceil(h / spacing) + 1;
      const offsetX = (w - (cols - 1) * spacing) / 2;
      const offsetY = (h - (rows - 1) * spacing) / 2;
      const idleRgb = smooth > 0.5 ? { r: 152, g: 166, b: 204 } : { r: 94, g: 96, b: 110 };
      const baseAlpha = lerp(0.16, 0.22, smooth);
      const hasRipples = activeRipples.length > 0;

      ctx.fillStyle = rgbToCss(idleRgb, baseAlpha);
      ctx.beginPath();
      const excitedDots: Array<{ x: number; y: number; r: number; boost: number; alpha: number; nearPtr: boolean }> = [];

      for (let r = 0; r < rows; r++) {
        const gy = offsetY + r * spacing;
        const dy = gy - centerY;
        const dy2 = dy * dy;
        const pdy = gy - ptrY;
        const pdy2 = pdy * pdy;
        for (let c = 0; c < cols; c++) {
          const gx = offsetX + c * spacing;
          const dx = gx - focusX;
          const dist2 = dx * dx + dy2;

          let ptrDist2 = 999999;
          if (ptr.active) {
            const pdx = gx - ptrX;
            ptrDist2 = pdx * pdx + pdy2;
          }

          let waveBoost = 0;
          if (hasRipples) {
            for (let k = 0; k < activeRipples.length; k++) {
              const rp = activeRipples[k];
              const age = (now - rp.born) / 1000;
              // Primary shockwave + harmonic echo ring
              const rDist = Math.hypot(gx - rp.x * w, gy - rp.y * h);
              const wave1 = rDist - age * 450;
              if (Math.abs(wave1) < 110) {
                waveBoost += Math.exp(-(wave1 * wave1) / 1600) * Math.max(0, 1 - age / 1.6);
              }
              const wave2 = rDist - Math.max(0, age - 0.14) * 340;
              if (age > 0.14 && Math.abs(wave2) < 90) {
                waveBoost += Math.exp(-(wave2 * wave2) / 1100) * Math.max(0, 1 - age / 1.7) * 0.55;
              }
            }
          }

          if (dist2 > 138000 && ptrDist2 > 22000 && waveBoost < 0.03) {
            ctx.moveTo(gx + 1.15, gy);
            ctx.arc(gx, gy, 1.15, 0, Math.PI * 2);
          } else {
            const dist = Math.sqrt(dist2);
            const pull = Math.exp(-dist2 / 58000);
            let px = gx - (dx / (dist + 22)) * pull * 8.5;
            let py = gy - (dy / (dist + 22)) * pull * 8.5;

            let ptrBoost = 0;
            if (ptr.active && ptrDist2 < 22000) {
              const pDist = Math.sqrt(ptrDist2);
              const pPull = Math.exp(-ptrDist2 / 7800);
              px -= ((gx - ptrX) / (pDist + 16)) * pPull * 9;
              py -= ((gy - ptrY) / (pDist + 16)) * pPull * 9;
              ptrBoost = pPull * 0.8;
            }

            const totalBoost = clamp(pull * 0.92 + waveBoost + ptrBoost, 0, 1);
            const dotR = 1.15 + pull * 1.65 + waveBoost * 2.2 + ptrBoost * 1.5;
            const alpha = clamp(baseAlpha + pull * 0.48 + waveBoost * 0.58 + ptrBoost * 0.42, 0.12, 0.96);
            excitedDots.push({
              x: px,
              y: py,
              r: dotR,
              boost: totalBoost,
              alpha,
              nearPtr: ptr.active && ptrDist2 < 7200,
            });
          }
        }
      }
      ctx.fill();

      // Subtle magnetic field lines to pointer gravity well
      if (ptr.active) {
        ctx.save();
        ctx.strokeStyle = rgbToCss(bbRgb, 0.22);
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        for (let i = 0; i < excitedDots.length; i++) {
          const d = excitedDots[i];
          if (d.nearPtr) {
            ctx.moveTo(d.x, d.y);
            ctx.lineTo(ptrX, ptrY);
          }
        }
        ctx.stroke();
        ctx.restore();
      }

      // Pass B: Luminous excited blackbody dots
      for (let i = 0; i < excitedDots.length; i++) {
        const d = excitedDots[i];
        const dotColor = lerpRgb(idleRgb, bbRgb, d.boost);
        ctx.fillStyle = rgbToCss(dotColor, d.alpha);
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Curved Glowing Plasma Filaments & Photon Stream between Active Emitter and Orb
      const emitterX = smooth > 0.5 ? centerX - 192 : centerX + 192;
      const emitterY = centerY;
      ctx.save();
      for (let f = 0; f < 3; f++) {
        const bend = (f - 1) * 34 + Math.sin(elapsed * 1.6 + f * 2.1) * 14;
        const grad = ctx.createLinearGradient(emitterX, emitterY, focusX, centerY);
        grad.addColorStop(0, rgbToCss(bbRgb, 0.05));
        grad.addColorStop(0.5, rgbToCss(bbRgb, 0.38));
        grad.addColorStop(1, rgbToCss(bbRgb, 0.1));
        ctx.strokeStyle = grad;
        ctx.lineWidth = f === 1 ? 1.8 : 1.1;
        ctx.beginPath();
        ctx.moveTo(emitterX, emitterY);
        ctx.quadraticCurveTo((emitterX + focusX) / 2, centerY + bend, focusX, centerY);
        ctx.stroke();
      }

      for (let i = 0; i < 16; i++) {
        const pt = ((elapsed * 0.62 + i / 16) % 1 + 1) % 1;
        const lane = (i % 3) - 1;
        const ctrlX = (emitterX + focusX) / 2;
        const ctrlY = centerY + lane * 34 + Math.sin(elapsed * 1.6 + (i % 3) * 2.1) * 14;
        const inv = 1 - pt;
        const sx = inv * inv * emitterX + 2 * inv * pt * ctrlX + pt * pt * focusX;
        const sy = inv * inv * emitterY + 2 * inv * pt * ctrlY + pt * pt * centerY;
        const sinPt = Math.max(0, Math.sin(pt * Math.PI));
        const sa = sinPt * 0.86;
        ctx.fillStyle = rgbToCss(lerpRgb(bbRgb, { r: 255, g: 255, b: 255 }, 0.35), sa);
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(0.5, 1.7 + sinPt * 1.9), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 3. Warm Golden Hexagonal Bokeh (warm Kelvin) / Cool 4-Point Starlight (cool Kelvin)
      ctx.save();
      const warmWeight = clamp(1 - phi * 1.5, 0, 1);
      const coolWeight = clamp((phi - 0.35) * 1.6, 0, 1);

      for (let i = 0; i < BOKEH_MOTES.length; i++) {
        const m = BOKEH_MOTES[i];
        const mx = ((m.x + elapsed * m.vx + 10) % 1) * w;
        const my = ((m.y + elapsed * m.vy + 10) % 1) * h;
        const pulse = 0.45 + 0.55 * Math.sin(elapsed * 1.7 + m.phase);

        if (warmWeight > 0.04) {
          ctx.fillStyle = rgbToCss(bbRgb, warmWeight * pulse * 0.14);
          drawHexagon(ctx, mx, my, m.r);
          ctx.fill();
        }

        if (coolWeight > 0.04) {
          const spR = 3.8 + (i % 3) * 1.7;
          ctx.strokeStyle = `rgba(218, 234, 255, ${(coolWeight * pulse * 0.48).toFixed(3)})`;
          ctx.lineWidth = 1.15;
          ctx.beginPath();
          ctx.moveTo(mx - spR, my);
          ctx.lineTo(mx + spR, my);
          ctx.moveTo(mx, my - spR);
          ctx.lineTo(mx, my + spR);
          ctx.stroke();
        }
      }
      ctx.restore();
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [TRAVEL]);

  const handleSwitchPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (soundEnabled) acousticEngine.playPressDown();
    isDraggingSwitchRef.current = true;
    dragMovedRef.current = false;
    dragStartXRef.current = e.clientX;
    dragStartPhiRef.current = springRef.current.value;
  };

  const handleSwitchPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!isDraggingSwitchRef.current) return;
    const dx = e.clientX - dragStartXRef.current;
    if (Math.abs(dx) > 4) dragMovedRef.current = true;
    const nextPhi = clamp(dragStartPhiRef.current - dx / TRAVEL, 0, 1);
    springRef.current = { value: nextPhi, velocity: 0 };
  };

  const finishSwitchDrag = (cancelled: boolean) => {
    if (!isDraggingSwitchRef.current) return;
    isDraggingSwitchRef.current = false;
    if (cancelled) return;
    lastPointerCommitRef.current = performance.now();
    if (dragMovedRef.current) {
      const settled = Number(clamp(springRef.current.value, 0, 1).toFixed(3));
      if (soundEnabled) acousticEngine.playDetent(settled >= 0.5);
      emitRipple(lerp(0.58, 0.42, settled), 0.4, settled);
      onChangeTarget(settled);
    } else {
      const next = targetPhi >= 0.5 ? 0 : 1;
      if (soundEnabled) acousticEngine.playDetent(next >= 0.5);
      emitRipple(lerp(0.58, 0.42, next), 0.4, next);
      onChangeTarget(next);
    }
  };

  const handleSwitchClick = () => {
    if (shouldSuppressSyntheticClick(lastPointerCommitRef.current, performance.now())) {
      return;
    }
    const next = targetPhi >= 0.5 ? 0 : 1;
    if (soundEnabled) acousticEngine.playDetent(next >= 0.5);
    emitRipple(lerp(0.58, 0.42, next), 0.4, next);
    onChangeTarget(next);
  };

  const scrubSpectrumFromClientX = (clientX: number, commit: boolean) => {
    const bar = spectrumRef.current;
    if (!bar) return;
    const rect = bar.getBoundingClientRect();
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    const nextPhi = Number((1 - ratio).toFixed(3));
    springRef.current = { value: nextPhi, velocity: 0 };
    if (commit) {
      if (soundEnabled) acousticEngine.playDetent(nextPhi >= 0.5);
      emitRipple(lerp(0.32, 0.68, ratio), 0.72, nextPhi);
      onChangeTarget(nextPhi);
    }
  };

  return (
    <div
      ref={stageRef}
      onPointerMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        pointerRef.current = {
          x: clamp((e.clientX - rect.left) / rect.width, 0, 1),
          y: clamp((e.clientY - rect.top) / rect.height, 0, 1),
          active: true,
        };
      }}
      onPointerLeave={() => {
        pointerRef.current.active = false;
      }}
      className="relative flex min-h-[580px] w-full flex-col items-center justify-center overflow-hidden rounded-3xl border atmo-border px-4 py-10 sm:px-8"
    >
      {/* Full-Stage Gravitational Dot-Matrix Field, Cursor Gravity & Plasma Filaments */}
      <canvas
        ref={gridCanvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
      />

      {/* Center Assembly: Moon Emitter — Milled Kelvin Switch — Sun Emitter */}
      <div className="relative z-10 flex items-center justify-center gap-5 sm:gap-9">
        <button
          ref={moonAuraRef}
          type="button"
          aria-label="Set cool moonlight 10,500 Kelvin"
          onClick={() => {
            if (soundEnabled) acousticEngine.playDetent(true);
            emitRipple(0.32, 0.4, 1);
            onChangeTarget(1);
          }}
          className="flex h-14 w-14 flex-col items-center justify-center rounded-full border border-indigo-300/45 bg-indigo-400/15 text-indigo-300 backdrop-blur-sm transition-transform hover:scale-105"
        >
          <Moon className="h-5 w-5" />
          <span className="font-mono-tabular mt-0.5 text-[9px] opacity-80">10.5K</span>
        </button>

        <button
          ref={trackRef}
          type="button"
          role="switch"
          aria-checked={targetPhi >= 0.5}
          aria-label="Toggle or drag Kelvin color temperature switch"
          data-testid="kelvin-field-switch"
          onClick={handleSwitchClick}
          onPointerDown={handleSwitchPointerDown}
          onPointerMove={handleSwitchPointerMove}
          onPointerUp={() => finishSwitchDrag(false)}
          onPointerCancel={() => finishSwitchDrag(true)}
          style={{
            width: TRACK_W,
            height: TRACK_H,
            borderRadius: 999,
          }}
          className="relative select-none touch-none cursor-grab active:cursor-grabbing border border-white/25 outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
        >
          {/* Recessed calibration track ticks */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-10 top-1/2 flex -translate-y-1/2 items-center justify-between opacity-25"
          >
            {Array.from({ length: 9 }).map((_, idx) => (
              <span
                key={idx}
                className={`w-[1.5px] rounded-full bg-current ${
                  idx % 4 === 0 ? 'h-4' : 'h-2'
                }`}
              />
            ))}
          </span>

          <div
            ref={thumbRef}
            aria-hidden="true"
            style={{
              width: THUMB_SIZE,
              height: THUMB_SIZE,
              transform: `translate3d(${lerp(PAD + TRAVEL, PAD, targetPhi)}px, ${PAD}px, 0)`,
              willChange: 'transform',
            }}
            className="pointer-events-none absolute top-0 left-0 rounded-full"
          />
        </button>

        <button
          ref={sunAuraRef}
          type="button"
          aria-label="Set warm sunlight 2,100 Kelvin"
          onClick={() => {
            if (soundEnabled) acousticEngine.playDetent(false);
            emitRipple(0.68, 0.4, 0);
            onChangeTarget(0);
          }}
          className="flex h-14 w-14 flex-col items-center justify-center rounded-full border border-amber-400/45 bg-amber-400/15 text-amber-400 backdrop-blur-sm transition-transform hover:scale-105"
        >
          <Sun className="h-5 w-5" />
          <span className="font-mono-tabular mt-0.5 text-[9px] opacity-80">2.1K</span>
        </button>
      </div>

      {/* Live Blackbody Kelvin Readout + Radiant Swatch + Mired Telemetry */}
      <div className="relative z-10 mt-9 flex flex-col items-center text-center">
        <div className="flex items-center gap-3">
          <span
            ref={swatchRef}
            aria-hidden="true"
            className="h-4 w-4 rounded-full border border-white/60"
            style={{ backgroundColor: '#FF9E42' }}
          />
          <p className="font-mono-tabular atmo-fg text-3xl font-medium tracking-tight sm:text-4xl">
            <span ref={kelvinValueRef}>2,100 K</span>
          </p>
        </div>
        <p className="atmo-fg-secondary mt-1.5 text-xs tracking-wide">
          <span ref={kelvinDescRef}>incandescent amber · candle &amp; hearth</span>
        </p>
        <p className="font-mono-tabular atmo-fg-muted mt-1 text-[11px] opacity-75">
          <span ref={miredRef}>476 MK⁻¹ · CRI 98</span>
        </p>
      </div>

      {/* Interactive Blackbody Kelvin Spectrum Scrubber Bar */}
      <div className="relative z-10 mt-6 w-full max-w-[440px]">
        <div
          ref={spectrumRef}
          role="slider"
          tabIndex={0}
          aria-label="Scrub Kelvin color temperature from 10,500K cool moonlight to 2,100K warm candle"
          aria-valuemin={MIN_KELVIN}
          aria-valuemax={MAX_KELVIN}
          aria-valuenow={phiToKelvin(targetPhi)}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            isScrubbingBarRef.current = true;
            scrubSpectrumFromClientX(e.clientX, false);
          }}
          onPointerMove={(e) => {
            if (!isScrubbingBarRef.current) return;
            scrubSpectrumFromClientX(e.clientX, false);
          }}
          onPointerUp={(e) => {
            if (!isScrubbingBarRef.current) return;
            isScrubbingBarRef.current = false;
            scrubSpectrumFromClientX(e.clientX, true);
          }}
          onPointerCancel={() => {
            isScrubbingBarRef.current = false;
          }}
          className="relative h-7 w-full cursor-ew-resize select-none touch-none py-2.5 outline-none"
        >
          <div
            style={{
              background:
                'linear-gradient(90deg, #8FB8FF 0%, #CEE2FF 28%, #FFFFFF 52%, #FFD69C 76%, #FF8E34 100%)',
            }}
            className="h-2 w-full rounded-full shadow-inner"
          />
          <div
            ref={markerRef}
            style={{ left: `${(1 - targetPhi) * 100}%` }}
            className="pointer-events-none absolute top-0.5 -ml-2.5 flex flex-col items-center"
          >
            <div className="h-6 w-5 rounded-lg border-2 border-white/90 bg-zinc-950/90 shadow-lg dark:bg-white" />
          </div>
        </div>

        <div className="font-mono-tabular atmo-fg-muted mt-1 flex items-center justify-between text-[11px]">
          <span>10,500 K · cool</span>
          <span>5,600 K · D55</span>
          <span>2,100 K · warm</span>
        </div>
      </div>

      {/* 5 Clickable Blackbody Scenario Presets */}
      <div
        role="group"
        aria-label="Blackbody Kelvin presets"
        className="atmo-control-track relative z-10 mt-6 inline-flex flex-wrap items-center justify-center gap-1 rounded-xl border p-1"
      >
        {KELVIN_PRESETS.map((preset) => {
          const active = Math.abs(targetPhi - preset.phi) < 0.08;
          return (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                if (soundEnabled) acousticEngine.playDetent(preset.phi >= 0.5);
                emitRipple(lerp(0.62, 0.38, preset.phi), 0.4, preset.phi);
                onChangeTarget(preset.phi);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-opacity ${
                active
                  ? 'atmo-btn-active'
                  : 'atmo-fg-secondary hover:opacity-100 opacity-80'
              }`}
            >
              {preset.label}
              <span className="font-mono-tabular ml-1.5 opacity-65">
                {(preset.k / 1000).toFixed(1)}K
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

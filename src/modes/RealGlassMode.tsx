import React, { useEffect, useRef, useState } from 'react';
import {
  applyAtmosphereCssVars,
  clamp,
  DEFAULT_SWITCH_SPRING,
  interpolateAtmosphere,
  lerp,
  lerpRgb,
  resolveSnapTarget,
  rgbToCss,
  shouldSuppressSyntheticClick,
  smootherstep,
  stepSpring,
} from '../engine/spring';
import { evaluateParticleField } from '../engine/glyphs';
import { acousticEngine } from '../engine/sound';

interface ModeProps {
  targetPhi: number;
  themeVersion?: number;
  onChangeTarget: (next: number) => void;
  soundEnabled: boolean;
}

type GlassPreset = 'crown' | 'prism' | 'smoked';

const GLASS_PRESETS: Record<
  GlassPreset,
  { label: string; ior: number; dispersion: number; tintDay: string; tintNight: string }
> = {
  crown: {
    label: 'Crown Crystal',
    ior: 1.52,
    dispersion: 1.0,
    tintDay: 'rgba(255, 250, 240, 0.14)',
    tintNight: 'rgba(130, 165, 255, 0.14)',
  },
  prism: {
    label: 'Flint Prism',
    ior: 1.72,
    dispersion: 1.75,
    tintDay: 'rgba(255, 244, 224, 0.12)',
    tintNight: 'rgba(110, 195, 255, 0.16)',
  },
  smoked: {
    label: 'Smoked Quartz',
    ior: 1.58,
    dispersion: 1.15,
    tintDay: 'rgba(40, 44, 54, 0.14)',
    tintNight: 'rgba(18, 24, 48, 0.28)',
  },
};

const SPECTRUM_BANDS = [
  '#F43F5E',
  '#F97316',
  '#FACC15',
  '#22C55E',
  '#06B6D4',
  '#3B82F6',
  '#A855F7',
];

function drawSquircle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * Signed distance field for a rounded rectangle (squircle-like optical lens)
 * centered at (0,0) with half-extents (hx, hy) and corner radius r.
 * Negative inside, 0 at edge, positive outside.
 */
function sdRoundedBox(px: number, py: number, hx: number, hy: number, r: number): number {
  const qx = Math.abs(px) - hx + r;
  const qy = Math.abs(py) - hy + r;
  return (
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
    Math.min(Math.max(qx, qy), 0) -
    r
  );
}

interface LensLUT {
  size: number;
  mask: Uint8Array; // 0..255 alpha anti-aliased edge
  nx: Float32Array; // surface normal X
  ny: Float32Array; // surface normal Y
  nz: Float32Array; // surface normal Z
  bevelWeight: Float32Array; // 0 in flat center dome, 1 along 22% curved bevel edge
}

function buildLensLUT(size: number, cornerRadius: number): LensLUT {
  const total = size * size;
  const mask = new Uint8Array(total);
  const nx = new Float32Array(total);
  const ny = new Float32Array(total);
  const nz = new Float32Array(total);
  const bevelWeight = new Float32Array(total);

  const half = size / 2;
  const bevelPx = size * 0.22; // True 22% circular-profile optical bevel

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const px = x + 0.5 - half;
      const py = y + 0.5 - half;
      const d = sdRoundedBox(px, py, half - 1, half - 1, cornerRadius);

      if (d > 1.2) {
        mask[idx] = 0;
        continue;
      }

      // Smooth 1.5px anti-aliased alpha edge
      mask[idx] = Math.round(clamp((0.8 - d) / 1.6, 0, 1) * 255);

      // Compute exact SDF gradient via central finite differences for curved bevel normal
      const eps = 1.0;
      const gx =
        sdRoundedBox(px + eps, py, half - 1, half - 1, cornerRadius) -
        sdRoundedBox(px - eps, py, half - 1, half - 1, cornerRadius);
      const gy =
        sdRoundedBox(px, py + eps, half - 1, half - 1, cornerRadius) -
        sdRoundedBox(px, py - eps, half - 1, half - 1, cornerRadius);
      const glen = Math.hypot(gx, gy) || 1;
      const sdx = gx / glen;
      const sdy = gy / glen;

      // Depth inside the lens boundary (0 at rim -> bevelPx at inner bevel transition)
      const depth = Math.max(0, -d);
      if (depth < bevelPx) {
        // Circular quarter-arc bevel profile (exact Snell surface slope!)
        const u = clamp(1 - depth / bevelPx, 0, 1); // 1 at rim, 0 at inner edge
        const sinTheta = u * 0.94;
        const cosTheta = Math.sqrt(Math.max(0.04, 1 - sinTheta * sinTheta));
        nx[idx] = sdx * sinTheta;
        ny[idx] = sdy * sinTheta;
        nz[idx] = cosTheta;
        bevelWeight[idx] = u * u;
      } else {
        // Gentle 0.72x optical convex dome across the inner aperture
        const rx = px / half;
        const ry = py / half;
        nx[idx] = rx * 0.22;
        ny[idx] = ry * 0.22;
        nz[idx] = Math.sqrt(Math.max(0.2, 1 - nx[idx] * nx[idx] - ny[idx] * ny[idx]));
        bevelWeight[idx] = 0;
      }
    }
  }

  return { size, mask, nx, ny, nz, bevelWeight };
}

export const RealGlassMode: React.FC<ModeProps> = ({
  targetPhi,
  themeVersion = 0,
  onChangeTarget,
  soundEnabled,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const trackBtnRef = useRef<HTMLButtonElement | null>(null);
  const thumbWrapRef = useRef<HTMLDivElement | null>(null);
  const lensCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const backdropWordRef = useRef<HTMLDivElement | null>(null);
  const gridBgRef = useRef<HTMLDivElement | null>(null);

  const [preset, setPreset] = useState<GlassPreset>('prism');
  const presetRef = useRef<GlassPreset>(preset);
  useEffect(() => {
    presetRef.current = preset;
  }, [preset]);

  const targetRef = useRef(targetPhi);
  useEffect(() => {
    targetRef.current = targetPhi;
  }, [targetPhi, themeVersion]);

  const springRef = useRef({ value: targetPhi, velocity: 0 });
  const isDraggingRef = useRef(false);
  const dragMovedRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragStartPhiRef = useRef(targetPhi);
  const dragVelRef = useRef(0);
  const lastDragPhiRef = useRef(targetPhi);
  const lastDragTimeRef = useRef(0);
  const pointerRef = useRef({ active: false, nx: 0.42, ny: -0.35 });
  const lastPointerCommitRef = useRef(0);

  const TRACK_W = 468;
  const TRACK_H = 198;
  const THUMB_SIZE = 174;
  const PAD = 12;
  const TRAVEL = TRACK_W - THUMB_SIZE - PAD * 2;

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;
    let lastDocPhi = -1;
    let lastDomPhi = -1;
    let lastDark: boolean | null = null;
    let lastBufPhi = -1;
    let lastRefractKey = '';

    // Precompute exact 1:1 Snell's-law squircle bevel normal LUT once (cached via lastRefractKey = zero idle cost)
    const LUT_SIZE = THUMB_SIZE;
    const LUT_TO_SCENE = 1;
    const lut = buildLensLUT(LUT_SIZE, 48);

    // Offscreen scene buffer matching the backdrop behind the switch (blueprint grid + spectrum bars + "glass" wordmark)
    const bufW = 640;
    const bufH = 300;
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = bufW;
    srcCanvas.height = bufH;
    const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });

    // Dedicated pixel-refraction output buffer for the crystal lens interior
    const refractCanvas = document.createElement('canvas');
    refractCanvas.width = LUT_SIZE;
    refractCanvas.height = LUT_SIZE;
    const refractCtx = refractCanvas.getContext('2d');
    const outImg = refractCtx ? refractCtx.createImageData(LUT_SIZE, LUT_SIZE) : null;

    let srcPixels: Uint8ClampedArray | null = null;

    const rebuildBackdropBuffer = (phiVal: number) => {
      if (!srcCtx) return;
      const smooth = smootherstep(phiVal);
      const bgRgb = lerpRgb({ r: 236, g: 236, b: 232 }, { r: 14, g: 16, b: 24 }, smooth);
      srcCtx.fillStyle = rgbToCss(bgRgb);
      srcCtx.fillRect(0, 0, bufW, bufH);

      // Subtle spectral prism stripes behind the glass bench so the curved bevel bends vivid color bands!
      const bandW = 54;
      const totalBandsW = SPECTRUM_BANDS.length * bandW;
      const startBX = (bufW - totalBandsW) / 2;
      srcCtx.save();
      srcCtx.globalAlpha = lerp(0.16, 0.22, smooth);
      for (let i = 0; i < SPECTRUM_BANDS.length; i++) {
        const g = srcCtx.createLinearGradient(0, 20, 0, bufH - 20);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(0.5, SPECTRUM_BANDS[i]);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        srcCtx.fillStyle = g;
        srcCtx.fillRect(startBX + i * bandW, 18, bandW, bufH - 36);
      }
      srcCtx.restore();

      // Precision blueprint grid lines (visibly curve inside the 22% bevel!)
      srcCtx.strokeStyle =
        smooth > 0.5 ? 'rgba(255,255,255,0.11)' : 'rgba(18,20,28,0.11)';
      srcCtx.lineWidth = 1;
      for (let gx = 0; gx <= bufW; gx += 24) {
        srcCtx.beginPath();
        srcCtx.moveTo(gx + 0.5, 0);
        srcCtx.lineTo(gx + 0.5, bufH);
        srcCtx.stroke();
      }
      for (let gy = 0; gy <= bufH; gy += 24) {
        srcCtx.beginPath();
        srcCtx.moveTo(0, gy + 0.5);
        srcCtx.lineTo(bufW, gy + 0.5);
        srcCtx.stroke();
      }

      // Crisp micro-tick optical calibration ruler along top & bottom edges of track
      srcCtx.fillStyle = smooth > 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(18,20,28,0.24)';
      for (let rx = 80; rx <= bufW - 80; rx += 12) {
        const h = rx % 48 === 0 ? 10 : 5;
        srcCtx.fillRect(rx, bufH / 2 - 84, 1, h);
        srcCtx.fillRect(rx, bufH / 2 + 84 - h, 1, h);
      }

      // Giant razor-sharp "glass" wordmark (etched obsidian in Day, cool optical silver in Night so crystal glyph gleams cleanly)
      const ink = rgbToCss(lerpRgb({ r: 22, g: 24, b: 30 }, { r: 164, g: 178, b: 206 }, smooth));
      srcCtx.fillStyle = ink;
      srcCtx.font = '700 176px "Plus Jakarta Sans", -apple-system, sans-serif';
      srcCtx.textAlign = 'center';
      srcCtx.textBaseline = 'middle';
      srcCtx.fillText('glass', bufW / 2, bufH / 2 + 6);

      srcPixels = srcCtx.getImageData(0, 0, bufW, bufH).data;
    };

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.04, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const elapsed = (now - startTime) / 1000;

      if (!isDraggingRef.current) {
        springRef.current = stepSpring(springRef.current, targetRef.current, dt, DEFAULT_SWITCH_SPRING);
      }

      const phi = clamp(springRef.current.value, 0, 1);
      const smooth = smootherstep(phi);
      const vel = springRef.current.velocity;
      const activePreset = GLASS_PRESETS[presetRef.current];

      // Update whole-document continuous theme
      if (Math.abs(phi - lastDocPhi) > 0.0012) {
        lastDocPhi = phi;
        const tokens = applyAtmosphereCssVars(document.documentElement, phi, true);
        if (lastDark !== tokens.isDark) {
          lastDark = tokens.isDark;
          document.documentElement.classList.toggle('dark', tokens.isDark);
        }
      }

      if (Math.abs(phi - lastBufPhi) > 0.055 || !srcPixels) {
        lastBufPhi = phi;
        rebuildBackdropBuffer(phi);
      }

      const thumbX = lerp(PAD + TRAVEL, PAD, phi);

      if (Math.abs(phi - lastDomPhi) > 0.0008) {
        lastDomPhi = phi;

        if (thumbWrapRef.current) {
          thumbWrapRef.current.style.transform = `translate3d(${thumbX.toFixed(2)}px, ${PAD}px, 0)`;
        }

        if (trackBtnRef.current) {
          const trTop = rgbToCss(
            lerpRgb({ r: 214, g: 214, b: 210 }, { r: 18, g: 21, b: 32 }, smooth),
            lerp(0.36, 0.54, smooth)
          );
          const trBot = rgbToCss(
            lerpRgb({ r: 244, g: 244, b: 240 }, { r: 10, g: 12, b: 20 }, smooth),
            lerp(0.28, 0.44, smooth)
          );
          trackBtnRef.current.style.background = `linear-gradient(180deg, ${trTop} 0%, ${trBot} 100%)`;
          trackBtnRef.current.style.boxShadow = `inset 0 10px 26px rgba(0,0,0,${lerp(0.14, 0.72, smooth).toFixed(2)}), inset 0 -1.5px 2px rgba(255,255,255,${lerp(0.92, 0.16, smooth).toFixed(2)}), 0 24px 60px rgba(0,0,0,${lerp(0.08, 0.55, smooth).toFixed(2)})`;
        }

        if (backdropWordRef.current) {
          backdropWordRef.current.style.color = rgbToCss(
            lerpRgb({ r: 22, g: 24, b: 30 }, { r: 242, g: 246, b: 255 }, smooth),
            lerp(0.88, 0.9, smooth)
          );
        }

        if (gridBgRef.current) {
          const lineCol =
            smooth > 0.5
              ? `rgba(255,255,255,${lerp(0.045, 0.068, smooth).toFixed(3)})`
              : `rgba(18,20,28,${lerp(0.068, 0.045, smooth).toFixed(3)})`;
          gridBgRef.current.style.backgroundImage = `linear-gradient(to right, ${lineCol} 1px, transparent 1px), linear-gradient(to bottom, ${lineCol} 1px, transparent 1px)`;
        }
      }

      // TRUE PER-PIXEL SNELL'S LAW REFRACTION + R/G/B CHROMATIC DISPERSION
      const canvas = lensCanvasRef.current;
      if (canvas && srcPixels && outImg && refractCtx) {
        const bleed = 54;
        const cw = THUMB_SIZE + bleed * 2;
        const ch = THUMB_SIZE + bleed * 2;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const tw = Math.round(cw * dpr);
        const th = Math.round(ch * dpr);
        if (canvas.width !== tw || canvas.height !== th) {
          canvas.width = tw;
          canvas.height = th;
        }
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const atmo = interpolateAtmosphere(phi, true);
        const lx = pointerRef.current.active ? pointerRef.current.nx : lerp(0.55, -0.55, smooth);
        const ly = pointerRef.current.active ? pointerRef.current.ny : lerp(-0.42, -0.35, smooth);
        const lLen = Math.hypot(lx, ly, 0.72) || 1;
        const ldx = lx / lLen;
        const ldy = ly / lLen;
        const ldz = 0.72 / lLen;
        const lightAngle = Math.atan2(ly, lx);

        const refractKey = `${phi.toFixed(3)}|${lx.toFixed(2)}|${ly.toFixed(2)}|${presetRef.current}`;
        if (refractKey !== lastRefractKey) {
          lastRefractKey = refractKey;

          // Compute lens origin inside offscreen backdrop buffer
          const thumbCenterTrackX = thumbX + THUMB_SIZE / 2;
          const offsetFromCenter = thumbCenterTrackX - TRACK_W / 2;
          const srcOriginX = bufW / 2 + offsetFromCenter - THUMB_SIZE / 2;
          const srcOriginY = bufH / 2 - THUMB_SIZE / 2;

          // Per-pixel Snell refraction + RGB chromatic aberration + Fresnel specular
          const dst = outImg.data;
          const refractionScale = 34 * (activePreset.ior - 1.0);
          const disp = 0.22 * activePreset.dispersion;
          const rScale = refractionScale * (1 - disp);
          const gScale = refractionScale;
          const bScale = refractionScale * (1 + disp);
          const maxX = bufW - 1;
          const maxY = bufH - 1;

          for (let y = 0; y < LUT_SIZE; y++) {
            const rowOff = y * LUT_SIZE;
            const syBase = srcOriginY + y * LUT_TO_SCENE;
            for (let x = 0; x < LUT_SIZE; x++) {
              const idx = rowOff + x;
              const alpha = lut.mask[idx];
              const o = idx * 4;
              if (alpha === 0) {
                dst[o + 3] = 0;
                continue;
              }

              const nX = lut.nx[idx];
              const nY = lut.ny[idx];
              const nZ = lut.nz[idx];
              const bW = lut.bevelWeight[idx];
              const sxBase = srcOriginX + x * LUT_TO_SCENE;

              const rx = clamp(Math.round(sxBase - nX * rScale), 0, maxX);
              const ry = clamp(Math.round(syBase - nY * rScale), 0, maxY);
              const gx = clamp(Math.round(sxBase - nX * gScale), 0, maxX);
              const gy = clamp(Math.round(syBase - nY * gScale), 0, maxY);
              const bx = clamp(Math.round(sxBase - nX * bScale), 0, maxX);
              const by = clamp(Math.round(syBase - nY * bScale), 0, maxY);

              let r = srcPixels[(ry * bufW + rx) * 4];
              let g = srcPixels[(gy * bufW + gx) * 4 + 1];
              let b = srcPixels[(by * bufW + bx) * 4 + 2];

              const ndotl = Math.max(0, nX * ldx + nY * ldy + nZ * ldz);
              const fresnel = Math.pow(1 - nZ, 2.6);
              const spec = Math.pow(ndotl, 16) * (0.28 + bW * 0.95);

              const warmLift = bW * lerp(1, 0, smooth) * (0.24 + ndotl * 0.42);
              const coolLift = bW * smooth * (0.18 + ndotl * 0.42);

              const specBoost = spec * lerp(165, 130, smooth) + fresnel * lerp(72, 78, smooth);
              r = clamp(r + specBoost + warmLift * 88 + coolLift * 28, 0, 255);
              g = clamp(g + specBoost + warmLift * 48 + coolLift * 58, 0, 255);
              b = clamp(b + specBoost + warmLift * 6 + coolLift * 116, 0, 255);

              dst[o] = r;
              dst[o + 1] = g;
              dst[o + 2] = b;
              dst[o + 3] = alpha;
            }
          }

          refractCtx.putImageData(outImg, 0, 0);
        }

        // Composite onto high-DPI display canvas with external caustic puddle + dot-matrix particles + razor rim
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cw, ch);

        // 1. Focused Caustic Light Projection bleeding smoothly onto the optical bench opposite the light direction
        const causticX = cw / 2 - Math.cos(lightAngle) * (THUMB_SIZE * 0.16);
        const causticY = ch / 2 - Math.sin(lightAngle) * (THUMB_SIZE * 0.14) + 10;
        const causticGrad = ctx.createRadialGradient(causticX, causticY, 6, causticX, causticY, THUMB_SIZE * 0.66);
        causticGrad.addColorStop(0, atmo.accentRim);
        causticGrad.addColorStop(0.42, atmo.ambientGlow);
        causticGrad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.save();
        ctx.globalAlpha = lerp(0.34, 0.36, smooth);
        ctx.fillStyle = causticGrad;
        ctx.beginPath();
        ctx.arc(causticX, causticY, THUMB_SIZE * 0.66, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // 2. Soft physical drop shadow under the solid crystal block (fast radial gradient, zero ctx.filter overhead)
        const shadowGrad = ctx.createRadialGradient(
          cw / 2,
          ch / 2 + 16,
          THUMB_SIZE * 0.28,
          cw / 2,
          ch / 2 + 16,
          THUMB_SIZE * 0.64
        );
        shadowGrad.addColorStop(0, smooth > 0.5 ? 'rgba(0,0,0,0.68)' : 'rgba(15,18,28,0.22)');
        shadowGrad.addColorStop(0.65, smooth > 0.5 ? 'rgba(0,0,0,0.28)' : 'rgba(15,18,28,0.08)');
        shadowGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = shadowGrad;
        ctx.beginPath();
        ctx.arc(cw / 2, ch / 2 + 16, THUMB_SIZE * 0.64, 0, Math.PI * 2);
        ctx.fill();

        // 3. Draw the Per-Pixel Refracted Crystal Body
        ctx.drawImage(refractCanvas, bleed, bleed, THUMB_SIZE, THUMB_SIZE);

        // 4. Subtle glass material body tint & curved studio window glint
        ctx.save();
        drawSquircle(ctx, bleed, bleed, THUMB_SIZE, THUMB_SIZE, 48);
        ctx.clip();

        ctx.fillStyle = smooth > 0.5 ? activePreset.tintNight : activePreset.tintDay;
        ctx.fillRect(bleed, bleed, THUMB_SIZE, THUMB_SIZE);

        // Crisp upper specular studio reflection arc
        const glintGrad = ctx.createLinearGradient(
          bleed + THUMB_SIZE * (0.2 + lx * 0.2),
          bleed,
          bleed + THUMB_SIZE * 0.65,
          bleed + THUMB_SIZE * 0.58
        );
        glintGrad.addColorStop(0, 'rgba(255,255,255,0.52)');
        glintGrad.addColorStop(0.28, 'rgba(255,255,255,0.12)');
        glintGrad.addColorStop(0.55, 'rgba(255,255,255,0)');
        ctx.fillStyle = glintGrad;
        ctx.fillRect(bleed, bleed, THUMB_SIZE, THUMB_SIZE);

        // 5. Suspended Dot-Matrix Sun <-> Moon particle glyph inside the lens focal plane
        const samples = evaluateParticleField('sun', 'moon', phi, vel, elapsed, {
          enableCurlTurbulence: true,
          enableLivingIdle: true,
        });
        const gCenterX = bleed + THUMB_SIZE / 2;
        const gCenterY = bleed + THUMB_SIZE / 2;
        const glyphScale = THUMB_SIZE * 0.29;
        const dotRgb = lerpRgb({ r: 20, g: 22, b: 28 }, { r: 248, g: 251, b: 255 }, smooth);
        const glowRgb = lerpRgb({ r: 255, g: 184, b: 48 }, { r: 128, g: 176, b: 255 }, smooth);

        // Subtle dark/light optical focal vignette behind suspended glyph so Sun/Moon always reads sharply over refracted ink
        const focalHalo = ctx.createRadialGradient(gCenterX, gCenterY, 8, gCenterX, gCenterY, glyphScale * 1.45);
        focalHalo.addColorStop(
          0,
          smooth > 0.5 ? 'rgba(9, 12, 24, 0.58)' : 'rgba(252, 250, 246, 0.42)'
        );
        focalHalo.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = focalHalo;
        ctx.beginPath();
        ctx.arc(gCenterX, gCenterY, glyphScale * 1.45, 0, Math.PI * 2);
        ctx.fill();

        for (let i = 0; i < samples.length; i++) {
          const s = samples[i];
          const px = gCenterX + s.x * glyphScale;
          const py = gCenterY + s.y * glyphScale;
          const r = 2.05 * s.size;
          // Soft luminous dot backing so glyph reads crisply over refracted dark typography
          ctx.beginPath();
          ctx.arc(px, py, r * 2.1, 0, Math.PI * 2);
          ctx.fillStyle = rgbToCss(glowRgb, clamp(s.luminance * 0.28, 0.08, 0.32));
          ctx.fill();

          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fillStyle = rgbToCss(dotRgb, clamp(s.luminance * 0.96, 0.4, 1));
          ctx.fill();
        }

        ctx.restore();

        // 6. Precision Dual-Layer Prismatic Rim Stroke (inner diamond edge + chromatic outer sheen)
        ctx.save();
        drawSquircle(ctx, bleed + 0.75, bleed + 0.75, THUMB_SIZE - 1.5, THUMB_SIZE - 1.5, 47.5);
        const rimGrad = ctx.createConicGradient(lightAngle - Math.PI * 0.5, cw / 2, ch / 2);
        rimGrad.addColorStop(0, 'rgba(255,255,255,0.22)');
        rimGrad.addColorStop(0.14, '#38BDF8');
        rimGrad.addColorStop(0.24, '#FFFFFF');
        rimGrad.addColorStop(0.35, atmo.accentRim);
        rimGrad.addColorStop(0.46, '#FB7185');
        rimGrad.addColorStop(0.64, 'rgba(255,255,255,0.14)');
        rimGrad.addColorStop(0.84, 'rgba(255,255,255,0.42)');
        rimGrad.addColorStop(1, 'rgba(255,255,255,0.22)');
        ctx.strokeStyle = rimGrad;
        ctx.lineWidth = 2.2;
        ctx.stroke();

        // Inner micro-chamfer highlight
        drawSquircle(ctx, bleed + 3, bleed + 3, THUMB_SIZE - 6, THUMB_SIZE - 6, 45);
        ctx.strokeStyle = smooth > 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.68)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [TRAVEL]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (rect) {
      pointerRef.current = {
        active: true,
        nx: ((e.clientX - rect.left) / rect.width) * 2 - 1,
        ny: ((e.clientY - rect.top) / rect.height) * 2 - 1,
      };
    }

    if (isDraggingRef.current) {
      const dx = e.clientX - dragStartXRef.current;
      if (Math.abs(dx) > 4) dragMovedRef.current = true;
      const nextPhi = clamp(dragStartPhiRef.current - dx / TRAVEL, 0, 1);
      const now = performance.now();
      const dt = Math.max(0.004, (now - lastDragTimeRef.current) / 1000);
      dragVelRef.current = (nextPhi - lastDragPhiRef.current) / dt;
      lastDragPhiRef.current = nextPhi;
      lastDragTimeRef.current = now;
      springRef.current = { value: nextPhi, velocity: dragVelRef.current * 0.35 };
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (soundEnabled) acousticEngine.playPressDown();
    isDraggingRef.current = true;
    dragMovedRef.current = false;
    dragStartXRef.current = e.clientX;
    dragStartPhiRef.current = springRef.current.value;
    lastDragPhiRef.current = springRef.current.value;
    lastDragTimeRef.current = performance.now();
    dragVelRef.current = 0;
  };

  const finishDrag = (cancelled: boolean) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    if (cancelled) return;
    const nextTarget = dragMovedRef.current
      ? resolveSnapTarget(springRef.current.value, dragVelRef.current, 2)
      : targetPhi >= 0.5
        ? 0
        : 1;
    if (soundEnabled) acousticEngine.playDetent(nextTarget >= 0.5);
    lastPointerCommitRef.current = performance.now();
    onChangeTarget(nextTarget);
  };

  const handleClick = () => {
    if (shouldSuppressSyntheticClick(lastPointerCommitRef.current, performance.now())) {
      return;
    }
    const next = targetPhi >= 0.5 ? 0 : 1;
    if (soundEnabled) acousticEngine.playDetent(next >= 0.5);
    onChangeTarget(next);
  };

  const activePresetInfo = GLASS_PRESETS[preset];

  return (
    <div
      ref={stageRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={() => {
        pointerRef.current.active = false;
      }}
      className="relative flex min-h-[560px] w-full flex-col items-center justify-center overflow-hidden rounded-3xl border atmo-border px-4 py-10"
    >
      {/* Precision architectural blueprint grid */}
      <div
        ref={gridBgRef}
        aria-hidden="true"
        style={{ backgroundSize: '24px 24px' }}
        className="pointer-events-none absolute inset-0"
      />

      {/* Soft spectral calibration light bands behind the optical bench */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-25"
      >
        <div className="flex h-[260px] w-[420px] max-w-full blur-2xl">
          {SPECTRUM_BANDS.map((hex) => (
            <div key={hex} style={{ backgroundColor: hex }} className="flex-1" />
          ))}
        </div>
      </div>

      {/* Architectural Callout Labels (Desktop — cleanly framed outside captions) */}
      <svg
        viewBox="0 0 960 480"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 hidden h-full w-full lg:block"
      >
        <g stroke="currentColor" strokeOpacity="0.28" strokeWidth="1" fill="none">
          <polyline points="236,78 352,78 394,136" />
          <polyline points="724,78 608,78 566,136" />
          <polyline points="232,306 296,306 336,262" />
          <polyline points="728,306 664,306 624,262" />
        </g>
        <g className="atmo-fg-muted fill-current font-mono-tabular" fontSize="10.5" letterSpacing="0.09em">
          <text x="46" y="82">SNELL BEVEL 22% · CIRCULAR</text>
          <text x="734" y="82">IOR {activePresetInfo.ior.toFixed(2)} · 0.72× MAG</text>
          <text x="52" y="310">CAUSTIC · FOCUSED GLOW</text>
          <text x="738" y="310">RGB DISPERSION · ±{Math.round(22 * activePresetInfo.dispersion)}%</text>
        </g>
      </svg>

      {/* Center Optical Assembly: Giant "glass" wordmark behind real per-pixel refractive crystal lens */}
      <div className="relative z-10 flex w-full max-w-[560px] flex-col items-center">
        <div className="relative flex items-center justify-center py-4 scale-[0.64] sm:scale-[0.88] md:scale-100 origin-center">
          {/* Giant bold wordmark behind the translucent pill */}
          <div
            ref={backdropWordRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex select-none items-center justify-center text-[168px] font-bold tracking-[-0.045em]"
          >
            glass
          </div>

          {/* Interactive Refractive Pill Switch */}
          <button
            ref={trackBtnRef}
            type="button"
            role="switch"
            aria-checked={targetPhi >= 0.5}
            aria-label="Drag or click real optical glass light and dark switch"
            data-testid="real-glass-switch"
            onClick={handleClick}
            onPointerDown={handlePointerDown}
            onPointerUp={() => finishDrag(false)}
            onPointerCancel={() => finishDrag(true)}
            style={{
              width: TRACK_W,
              height: TRACK_H,
              borderRadius: 68,
            }}
            className="relative select-none touch-none cursor-grab active:cursor-grabbing border border-white/35 dark:border-white/15 backdrop-blur-[2px] outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          >
            <div
              ref={thumbWrapRef}
              aria-hidden="true"
              style={{
                width: THUMB_SIZE,
                height: THUMB_SIZE,
                transform: `translate3d(${lerp(PAD + TRAVEL, PAD, targetPhi)}px, ${PAD}px, 0)`,
                willChange: 'transform',
              }}
              className="pointer-events-none absolute top-0 left-0"
            >
              <canvas
                ref={lensCanvasRef}
                style={{
                  width: THUMB_SIZE + 108,
                  height: THUMB_SIZE + 108,
                  top: -54,
                  left: -54,
                }}
                className="pointer-events-none absolute"
              />
            </div>
          </button>
        </div>

        {/* Spectrum Calibration Beads */}
        <div className="mt-7 flex items-center gap-3">
          {SPECTRUM_BANDS.map((hex) => (
            <span
              key={hex}
              aria-hidden="true"
              style={{ backgroundColor: hex, boxShadow: `0 0 12px ${hex}66` }}
              className="h-3 w-3 rounded-full"
            />
          ))}
        </div>

        {/* Glass Material Selector */}
        <div
          role="group"
          aria-label="Optical glass compound"
          className="atmo-control-track mt-5 inline-flex items-center gap-1 rounded-xl border p-1"
        >
          {(Object.keys(GLASS_PRESETS) as GlassPreset[]).map((key) => {
            const active = preset === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setPreset(key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-opacity ${
                  active
                    ? 'atmo-btn-active'
                    : 'atmo-fg-secondary hover:opacity-100 opacity-80'
                }`}
              >
                {GLASS_PRESETS[key].label}
              </button>
            );
          })}
        </div>

        <p className="atmo-fg-muted mt-3 text-center text-xs">
          Real per-pixel Snell refraction · Drag the crystal lens slowly across the letters &amp; steer light with your cursor
        </p>
      </div>
    </div>
  );
};

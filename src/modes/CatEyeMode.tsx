import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  applyAtmosphereCssVars,
  clamp,
  lerp,
  shouldSuppressSyntheticClick,
} from '../engine/spring';
import {
  catHash,
  evaluateCatEyeChoreography,
} from '../engine/catEye';
import { acousticEngine } from '../engine/sound';

export interface CatEyeModeProps {
  targetPhi: number;
  themeVersion?: number;
  onChangeTarget: (next: number, origin?: { x: number; y: number }) => void;
  soundEnabled: boolean;
  syncDocumentTheme?: boolean;
  variant?: 'stage' | 'section';
  testIdPrefix?: string;
}

const BLINK_DURATION_SEC = 0.86;

function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function drawCapsulePath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const r = h * 0.5;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(x + r, y + h);
  ctx.arc(x + r, y + r, r, Math.PI / 2, Math.PI * 1.5);
  ctx.closePath();
}

/** Computes signed approximate distance from pill capsule surface & outward unit normal. */
function pillDistanceAndNormal(
  px: number,
  py: number,
  cx: number,
  cy: number,
  halfSpan: number,
  r: number
): { dist: number; nx: number; ny: number } {
  const qx = clamp(px, cx - halfSpan, cx + halfSpan);
  const dx = px - qx;
  const dy = py - cy;
  const len = Math.hypot(dx, dy);
  if (len < 0.0001) {
    return { dist: -r, nx: 0, ny: -1 };
  }
  return { dist: len - r, nx: dx / len, ny: dy / len };
}

/** Smooth 2D value noise for organic mottled tabby fur markings (fast deterministic). */
function smoothNoise2D(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const n00 = catHash(xi * 127.1 + yi * 311.7 + seed);
  const n10 = catHash((xi + 1) * 127.1 + yi * 311.7 + seed);
  const n01 = catHash(xi * 127.1 + (yi + 1) * 311.7 + seed);
  const n11 = catHash((xi + 1) * 127.1 + (yi + 1) * 311.7 + seed);
  return lerp(lerp(n00, n10, u), lerp(n01, n11, u), v);
}

function fbm2D(x: number, y: number, seed: number): number {
  let val = 0;
  let amp = 0.52;
  let freq = 1;
  for (let o = 0; o < 4; o++) {
    val += smoothNoise2D(x * freq, y * freq, seed + o * 37.2) * amp;
    freq *= 2.05;
    amp *= 0.48;
  }
  return val;
}

/** Paints high-resolution cached tabby (day) or midnight velvet (night) clumped photographic fur coat. */
function buildFurCoatCanvas(
  w: number,
  h: number,
  isNight: boolean,
  trackW: number,
  trackH: number
): HTMLCanvasElement {
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d')!;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const halfSpan = (trackW - trackH) * 0.5;
  const pillR = trackH * 0.5;

  // 1. Pixel-level FBM tabby blotches computed at 0.25x res and smoothly upscaled (blazing fast & photorealistic!)
  const mw = Math.max(96, Math.round(w * 0.25));
  const mh = Math.max(54, Math.round(h * 0.25));
  const mapCanvas = createCanvas(mw, mh);
  const mctx = mapCanvas.getContext('2d')!;
  const img = mctx.createImageData(mw, mh);
  const smoothstep = (e0: number, e1: number, x: number) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };

  for (let y = 0; y < mh; y++) {
    for (let x = 0; x < mw; x++) {
      const px = (x / mw) * w;
      const py = (y / mh) * h;
      const pd = pillDistanceAndNormal(px, py, cx, cy, halfSpan, pillR);
      const u = (px - cx) / Math.max(1, h);
      const v = (py - cy) / Math.max(1, h);

      const warp = fbm2D(u * 2.4, v * 2.4, 11.4) * 0.55;
      const mottle = fbm2D(u * 4.8 + warp, v * 4.8 - warp, 53.9);
      const clumpNoise = fbm2D(u * 10.5, v * 10.5, 87.3);

      // Broad asymmetrical sweeping macro ginger tabby blotches (matching refs/cat/day.png — NO radial spokes!)
      const pRightUpper = Math.exp(-Math.pow((u - 0.68) / 0.34, 2) - Math.pow((v + 0.28) / 0.38, 2));
      const pRightLower = Math.exp(-Math.pow((u - 0.62) / 0.28, 2) - Math.pow((v - 0.36) / 0.26, 2));
      const pLeftLower = Math.exp(-Math.pow((u + 0.66) / 0.30, 2) - Math.pow((v - 0.30) / 0.28, 2));
      const pLeftUpper = Math.exp(-Math.pow((u + 0.58) / 0.28, 2) - Math.pow((v + 0.38) / 0.24, 2));
      const pTopSweep = Math.exp(-Math.pow((u - 0.14) / 0.36, 2) - Math.pow((v + 0.46) / 0.18, 2));
      const patchField = Math.max(pRightUpper * 1.15, pRightLower * 0.85, pLeftLower * 0.92, pLeftUpper * 0.72, pTopSweep * 0.55);
      // Organic wavy blotch threshold (suppressing right next to the eye collar)
      const nearEye = smoothstep(0.0, 0.28, pd.dist / Math.max(1, trackH));
      const blotch = clamp((patchField * (0.65 + mottle * 0.95) - 0.34) * 2.15, 0, 1) * nearEye;

      let r = 0;
      let g = 0;
      let b = 0;
      if (isNight) {
        // Deep obsidian-sapphire velvet coat kissed by indigo-violet nebula upper-left & emerald-teal aurora upper-right
        const moonBias = clamp(1 - Math.hypot(u + 0.56, v + 0.42) * 0.72, 0, 1);
        const auroraBias = clamp(1 - Math.hypot(u - 0.52, v + 0.48) * 0.80, 0, 1);
        const rimGlow = Math.pow(moonBias, 1.5);
        const aurGlow = Math.pow(auroraBias, 1.65);
        const base = lerp(6, 15, mottle) + rimGlow * 18 + aurGlow * 11;
        const dark = lerp(2, 6, blotch) + rimGlow * 7;
        r = lerp(base, dark, blotch * 0.62) + rimGlow * 8 + (clumpNoise - 0.5) * 4;
        g = lerp(base + 3, dark + 3, blotch * 0.62) + rimGlow * 6 + aurGlow * 16 + (clumpNoise - 0.5) * 4;
        b = lerp(base + 12, dark + 10, blotch * 0.62) + rimGlow * 24 + aurGlow * 14 + (clumpNoise - 0.5) * 6;
      } else {
        // Warm luminous golden-apricot base coat + rich cinnamon-chestnut tabby blotches
        const baseR = lerp(218, 244, mottle * 0.7 + clumpNoise * 0.3);
        const baseG = lerp(168, 200, mottle * 0.7 + clumpNoise * 0.3);
        const baseB = lerp(108, 140, mottle * 0.7 + clumpNoise * 0.3);
        const strR = lerp(124, 158, clumpNoise);
        const strG = lerp(68, 96, clumpNoise);
        const strB = lerp(30, 48, clumpNoise);
        const boldBlotch = clamp((blotch - 0.05) * 1.18, 0, 1);
        r = lerp(baseR, strR, boldBlotch);
        g = lerp(baseG, strG, boldBlotch);
        b = lerp(baseB, strB, boldBlotch);

        // Soft velvety alabaster-cream ring hugging the recessed eye capsule
        const collar = Math.pow(clamp(1 - pd.dist / (trackH * 0.32), 0, 1), 1.4) * (0.85 + clumpNoise * 0.22);
        r = lerp(r, 248, collar * 0.92);
        g = lerp(g, 240, collar * 0.92);
        b = lerp(b, 224, collar * 0.92);
      }

      const idx = (y * mw + x) * 4;
      img.data[idx] = clamp(Math.round(r), 0, 255);
      img.data[idx + 1] = clamp(Math.round(g), 0, 255);
      img.data[idx + 2] = clamp(Math.round(b), 0, 255);
      img.data[idx + 3] = 255;
    }
  }
  mctx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(mapCanvas, 0, 0, w, h);

  // Sample underlying mottled coat so every tuft inherits exact patch color
  const sampleW = mw;
  const sampleH = mh;
  const sampleData = img.data;

  // 2. Silky macro feline fur coat flowing organically horizontally/diagonally around the eye (NO starburst!)
  const tuftCount = 12000;
  const baseLen = Math.max(16, Math.min(w, h) * 0.052);
  ctx.lineCap = 'round';

  for (let i = 0; i < tuftCount; i++) {
    const h1 = catHash(i * 1.73 + 5.1);
    const h2 = catHash(i * 4.29 + 19.7);
    const h3 = catHash(i * 8.11 + 53.3);
    const h4 = catHash(i * 3.17 + 101.9);

    const sx = h1 * w;
    const sy = h2 * h;
    const pd = pillDistanceAndNormal(sx, sy, cx, cy, halfSpan, pillR);
    if (pd.dist < -pillR * 0.04) continue;

    // Sweeping horizontal-diagonal brow flow parting softly above/below the eye!
    const nx = (sx - cx) / Math.max(1, h);
    const ny = (sy - cy) / Math.max(1, h);
    const flowSwirl = (smoothNoise2D(nx * 2.2, ny * 2.2, 21.7) - 0.5) * 0.55;
    // Sweep outward LEFT on left side, RIGHT on right side, gently parting vertically along center brow
    const sweepAng = Math.atan2(ny * 0.55, nx * 1.25 + (nx >= 0 ? 0.25 : -0.25));
    const nearRim = clamp(1 - pd.dist / (trackH * 0.26), 0, 1);
    const normalAng = Math.atan2(pd.ny, pd.nx);
    const baseAngle = lerp(sweepAng, normalAng, nearRim * 0.62);
    const angle = baseAngle + flowSwirl + (h3 - 0.5) * 0.22;
    const len = baseLen * lerp(0.55, 1.32, h4) * lerp(1.0, 0.54, nearRim);

    const xi = clamp(Math.floor((sx / w) * sampleW), 0, sampleW - 1);
    const yi = clamp(Math.floor((sy / h) * sampleH), 0, sampleH - 1);
    const idx = (yi * sampleW + xi) * 4;
    let r = sampleData[idx];
    let g = sampleData[idx + 1];
    let b = sampleData[idx + 2];

    // Subtle silky sheen & depth contrast — plush velvety obsidian panther fur on Night coat!
    let contrast = h4 > 0.68 ? (isNight ? 14 : 30) : h4 < 0.30 ? (isNight ? -10 : -26) : 0;
    if (isNight) {
      const moonCatch = clamp(1 - Math.hypot((sx / w) - 0.14, (sy / h) - 0.16) * 1.15, 0, 1);
      const catchBoost = h4 > 0.58 ? moonCatch * 22 : 0;
      r = clamp(Math.round(r + contrast * 0.65 + catchBoost * 0.52), 0, 255);
      g = clamp(Math.round(g + contrast * 0.72 + catchBoost * 0.66), 0, 255);
      b = clamp(Math.round(b + contrast * 0.95 + catchBoost * 0.92), 0, 255);
    } else {
      r = clamp(Math.round(r + contrast), 0, 255);
      g = clamp(Math.round(g + contrast * 0.92), 0, 255);
      b = clamp(Math.round(b + contrast * 0.72), 0, 255);
    }

    const ex = sx + Math.cos(angle) * len;
    const ey = sy + Math.sin(angle) * len;
    const curl = (h3 - 0.5) * len * 0.28;
    const mx = (sx + ex) * 0.5 - Math.sin(angle) * curl;
    const my = (sy + ey) * 0.5 + Math.cos(angle) * curl;

    ctx.strokeStyle = `rgba(${r},${g},${b},${isNight ? lerp(0.18, 0.42, h3) : lerp(0.34, 0.76, h3)})`;
    ctx.lineWidth = isNight ? lerp(0.65, 1.45, h4) : lerp(0.55, 1.25, h4);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(mx, my, ex, ey);
    ctx.stroke();
  }

  // 3. Soft velvety plush collar wisps gently parting around the eye rim (NO comb bristles!)
  const rimTufts = Math.round(trackW * (isNight ? 0.75 : 1.45));
  const lineLen = halfSpan * 2;
  const arcLen = Math.PI * pillR;
  const perim = lineLen * 2 + arcLen * 2;

  for (let i = 0; i < rimTufts; i++) {
    const h1 = catHash(i * 9.31 + 211.7);
    const h2 = catHash(i * 5.77 + 83.2);
    const h3 = catHash(i * 2.49 + 19.4);
    const d = h1 * perim;
    let bx = cx;
    let by = cy;
    let nx = 0;
    let ny = -1;
    if (d < lineLen) {
      bx = cx - halfSpan + d;
      by = cy - pillR;
      nx = 0;
      ny = -1;
    } else if (d < lineLen + arcLen) {
      const a = -Math.PI * 0.5 + ((d - lineLen) / arcLen) * Math.PI;
      bx = cx + halfSpan + Math.cos(a) * pillR;
      by = cy + Math.sin(a) * pillR;
      nx = Math.cos(a);
      ny = Math.sin(a);
    } else if (d < lineLen * 2 + arcLen) {
      bx = cx + halfSpan - (d - lineLen - arcLen);
      by = cy + pillR;
      nx = 0;
      ny = 1;
    } else {
      const a = Math.PI * 0.5 + ((d - lineLen * 2 - arcLen) / arcLen) * Math.PI;
      bx = cx - halfSpan + Math.cos(a) * pillR;
      by = cy + Math.sin(a) * pillR;
      nx = Math.cos(a);
      ny = Math.sin(a);
    }

    // Angle rim tufts organically sideways like real soft eyelids/brow fur instead of rigid spikes!
    const sideLean = (bx - cx) / Math.max(1, trackW * 0.5);
    const angle = Math.atan2(ny, nx) + sideLean * 0.35 + (h2 - 0.5) * 0.42;
    const len = trackH * (isNight ? lerp(0.025, 0.06, h3) : lerp(0.04, 0.11, h3));
    if (isNight) {
      const v = Math.round(lerp(16, 32, h2));
      ctx.strokeStyle = `rgba(${v},${v + 4},${v + 12},0.72)`;
    } else {
      const light = lerp(0.86, 1.0, h2);
      ctx.strokeStyle = `rgba(${Math.round(248 * light)},${Math.round(238 * light)},${Math.round(220 * light)},0.64)`;
    }
    ctx.lineWidth = lerp(0.55, 1.15, h3);
    ctx.beginPath();
    ctx.moveTo(bx - nx * 2.5, by - ny * 2.5);
    ctx.lineTo(bx + Math.cos(angle) * len, by + Math.sin(angle) * len);
    ctx.stroke();
  }

  // 4. Cinematic lens vignette
  const vig = ctx.createRadialGradient(
    cx,
    cy,
    Math.min(w, h) * 0.28,
    cx,
    cy,
    Math.max(w, h) * 0.72
  );
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, isNight ? 'rgba(2, 5, 10, 0.56)' : 'rgba(92, 52, 22, 0.22)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  return canvas;
}

/** Draws the curved 4-pane window reflection (Day) or luminous crescent moon + starlight cornea reflection (Night). */
function drawWindowReflection(
  ctx: CanvasRenderingContext2D,
  eyeX: number,
  eyeY: number,
  eyeR: number,
  isNight: boolean,
  parallaxX: number,
  parallaxY: number
): void {
  ctx.save();
  const wx = eyeX - eyeR * (isNight ? 0.20 : 0.28) + parallaxX;
  const wy = eyeY - eyeR * (isNight ? 0.22 : 0.22) + parallaxY;
  ctx.translate(wx, wy);

  if (isNight) {
    // Delicate optical crescent moon cornea glint nestled naturally over the swirling nebula pupil
    const mr = eyeR * 0.135;
    const moonHalo = ctx.createRadialGradient(0, 0, mr * 0.1, 0, 0, mr * 3.4);
    moonHalo.addColorStop(0, 'rgba(218, 240, 255, 0.42)');
    moonHalo.addColorStop(0.35, 'rgba(126, 182, 245, 0.14)');
    moonHalo.addColorStop(0.75, 'rgba(68, 120, 206, 0.04)');
    moonHalo.addColorStop(1, 'rgba(130, 185, 245, 0)');
    ctx.fillStyle = moonHalo;
    ctx.beginPath();
    ctx.arc(0, 0, mr * 3.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.rotate(-0.48);
    ctx.shadowColor = 'rgba(195, 228, 255, 0.65)';
    ctx.shadowBlur = Math.max(4, eyeR * 0.085);
    ctx.beginPath();
    ctx.arc(0, 0, mr, 0.36 * Math.PI, 1.64 * Math.PI, false);
    ctx.arc(mr * 0.48, 0, mr * 0.84, 1.52 * Math.PI, 0.48 * Math.PI, true);
    ctx.closePath();
    const mc = ctx.createLinearGradient(-mr, -mr, mr * 0.6, mr);
    mc.addColorStop(0, 'rgba(248, 252, 255, 0.82)');
    mc.addColorStop(0.7, 'rgba(192, 222, 255, 0.62)');
    mc.addColorStop(1, 'rgba(145, 192, 240, 0.36)');
    ctx.fillStyle = mc;
    ctx.fill();
    ctx.restore();

    // Delicate soft-bloomed starlight glints on wet lower cornea
    const drawGlint = (gx: number, gy: number, gr: number, col: string) => {
      const gg = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr * 3.2);
      gg.addColorStop(0, col);
      gg.addColorStop(0.35, col.replace(/[\d.]+\)$/, '0.35)'));
      gg.addColorStop(1, 'rgba(200, 230, 255, 0)');
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.arc(gx, gy, gr * 3.2, 0, Math.PI * 2);
      ctx.fill();
    };
    drawGlint(eyeR * 0.46, eyeR * 0.36, Math.max(1.2, eyeR * 0.032), 'rgba(225, 246, 255, 0.82)');
    drawGlint(eyeR * 0.30, eyeR * 0.56, Math.max(1, eyeR * 0.022), 'rgba(198, 252, 168, 0.42)');

    ctx.restore();
    return;
  }

  ctx.rotate(-0.22);

  const w = eyeR * 0.34;
  const h = eyeR * 0.32;
  const gap = w * 0.1;
  const pw = (w - gap) * 0.5;
  const ph = (h - gap) * 0.5;

  // Soft outer cornea bloom glow
  const glow = ctx.createRadialGradient(0, 0, w * 0.05, 0, 0, w * 1.15);
  glow.addColorStop(0, 'rgba(255, 255, 245, 0.50)');
  glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, w * 1.15, 0, Math.PI * 2);
  ctx.fill();

  const paneCoords = [
    [-w * 0.5, -h * 0.5, -0.05],
    [gap * 0.5, -h * 0.5 - h * 0.03, 0.02],
    [-w * 0.5 - w * 0.03, gap * 0.5, -0.04],
    [gap * 0.5, gap * 0.5 - h * 0.02, 0.03],
  ];

  ctx.fillStyle = 'rgba(255, 255, 250, 0.96)';
  for (const [px, py, skew] of paneCoords) {
    ctx.beginPath();
    ctx.moveTo(px + skew * pw, py);
    ctx.lineTo(px + pw, py - skew * ph);
    ctx.lineTo(px + pw - skew * pw, py + ph);
    ctx.lineTo(px, py + ph + skew * ph);
    ctx.closePath();
    ctx.fill();
  }

  // Secondary faint specular pinhole dot lower-right of reflection
  ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
  ctx.beginPath();
  ctx.arc(eyeR * 0.44, eyeR * 0.52, eyeR * 0.05, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/** Draws the hyper-detailed layered feline iris, cosmic nebula night pupil, limbal ring, and glossy cornea. */
function drawCatEyeKnob(
  ctx: CanvasRenderingContext2D,
  eyeX: number,
  eyeY: number,
  eyeR: number,
  isNight: boolean,
  pupilWidthRatio: number,
  pupilHeightRatio: number,
  lookX: number,
  lookY: number,
  ambientTime: number
): void {
  ctx.save();

  // Subtle recessed cast shadow onto trough floor
  const shadow = ctx.createRadialGradient(
    eyeX + eyeR * (isNight ? -0.08 : 0.08),
    eyeY + eyeR * 0.05,
    eyeR * 0.65,
    eyeX + eyeR * (isNight ? -0.08 : 0.08),
    eyeY + eyeR * 0.05,
    eyeR * 1.18
  );
  shadow.addColorStop(0, isNight ? 'rgba(0,0,0,0.68)' : 'rgba(54,48,38,0.34)');
  shadow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = shadow;
  ctx.beginPath();
  ctx.arc(eyeX + eyeR * (isNight ? -0.08 : 0.08), eyeY + eyeR * 0.05, eyeR * 1.18, 0, Math.PI * 2);
  ctx.fill();

  // Clip eyeball disk
  ctx.beginPath();
  ctx.arc(eyeX, eyeY, eyeR, 0, Math.PI * 2);
  ctx.clip();

  // 1. Base iris radial gradient (lime-emerald outer -> golden-amber inner for Day; glowing chartreuse ring for Night)
  const irisGrad = ctx.createRadialGradient(eyeX, eyeY, eyeR * 0.14, eyeX, eyeY, eyeR);
  if (isNight) {
    irisGrad.addColorStop(0, '#070b12');
    irisGrad.addColorStop(0.62, '#0a1019');
    irisGrad.addColorStop(0.70, '#cce64a');
    irisGrad.addColorStop(0.84, '#92c930');
    irisGrad.addColorStop(0.95, '#3b5816');
    irisGrad.addColorStop(1, '#101809');
  } else {
    irisGrad.addColorStop(0, '#d68216');
    irisGrad.addColorStop(0.24, '#e9b024');
    irisGrad.addColorStop(0.45, '#d6cf34');
    irisGrad.addColorStop(0.72, '#8cd148');
    irisGrad.addColorStop(0.89, '#4c882c');
    irisGrad.addColorStop(0.96, '#233616');
    irisGrad.addColorStop(1, '#16210e');
  }
  ctx.fillStyle = irisGrad;
  ctx.fillRect(eyeX - eyeR, eyeY - eyeR, eyeR * 2, eyeR * 2);

  // 2. Intricate dense radial iris crypt fibers (240 razor-fine macro feline threads!)
  const fiberCount = 240;
  for (let i = 0; i < fiberCount; i++) {
    const a = (i / fiberCount) * Math.PI * 2 + (catHash(i * 3.1 + 7) - 0.5) * 0.035;
    const h1 = catHash(i * 5.7 + 19);
    const h2 = catHash(i * 2.3 + 41);
    const r0 = eyeR * (isNight ? lerp(0.67, 0.72, h1) : lerp(0.09, 0.21, h1));
    const r1 = eyeR * lerp(0.86, 0.96, h2);
    const wave = (h1 - 0.5) * 0.08;

    ctx.beginPath();
    ctx.moveTo(eyeX + Math.cos(a) * r0, eyeY + Math.sin(a) * r0);
    ctx.quadraticCurveTo(
      eyeX + Math.cos(a + wave) * (r0 + r1) * 0.5,
      eyeY + Math.sin(a + wave) * (r0 + r1) * 0.5,
      eyeX + Math.cos(a) * r1,
      eyeY + Math.sin(a) * r1
    );
    ctx.lineWidth = lerp(0.6, 1.85, h2);
    if (isNight) {
      ctx.strokeStyle =
        h1 > 0.5
          ? `rgba(225, 250, 96, ${lerp(0.28, 0.62, h2)})`
          : `rgba(52, 84, 18, ${lerp(0.22, 0.55, h1)})`;
    } else {
      const goldBias = h1 > 0.58;
      ctx.strokeStyle = goldBias
        ? `rgba(255, 224, 92, ${lerp(0.24, 0.52, h2)})`
        : `rgba(38, 72, 18, ${lerp(0.18, 0.42, h1)})`;
    }
    ctx.stroke();
  }

  // Warm inner amber collar around Day slit pupil
  if (!isNight) {
    const collar = ctx.createRadialGradient(eyeX, eyeY, eyeR * 0.06, eyeX, eyeY, eyeR * 0.42);
    collar.addColorStop(0, 'rgba(255, 168, 22, 0.62)');
    collar.addColorStop(0.55, 'rgba(244, 196, 48, 0.34)');
    collar.addColorStop(1, 'rgba(244, 196, 48, 0)');
    ctx.fillStyle = collar;
    ctx.beginPath();
    ctx.arc(eyeX, eyeY, eyeR * 0.42, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Pupil (Razor-sharp vertical almond slit in Day, deep dilated sapphire-black orb at Night)
  const px = eyeX + lookX * eyeR * 0.06;
  const py = eyeY + lookY * eyeR * 0.05;
  const pw = eyeR * pupilWidthRatio;
  const ph = eyeR * pupilHeightRatio;

  if (isNight) {
    // Deep sapphire-obsidian dilated orb housing a living miniature galaxy nebula!
    const pGrad = ctx.createRadialGradient(
      px - pw * 0.14,
      py - ph * 0.18,
      pw * 0.04,
      px,
      py,
      Math.max(pw, ph) * 0.68
    );
    pGrad.addColorStop(0, '#02050d');
    pGrad.addColorStop(0.55, '#071426');
    pGrad.addColorStop(0.84, '#0c2334');
    pGrad.addColorStop(1, '#183f3a');
    ctx.fillStyle = pGrad;
    ctx.beginPath();
    ctx.ellipse(px, py, pw, ph, 0, 0, Math.PI * 2);
    ctx.fill();

    // Clip to pupil orb to paint swirling cosmic nebula clouds & twinkling micro-stars inside the eye!
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(px, py, pw * 0.96, ph * 0.96, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.globalCompositeOperation = 'screen';

    // Swirling nebula filaments rotating slowly inside the pupil
    const nebRot = ambientTime * 0.16;
    for (let n = 0; n < 3; n++) {
      const ang = nebRot + n * 2.094 + lookX * 0.25;
      const nx = px + Math.cos(ang) * pw * 0.22;
      const ny = py + Math.sin(ang) * ph * 0.20;
      const nr = Math.max(pw, ph) * (0.48 + n * 0.08);
      const ng = ctx.createRadialGradient(nx, ny, 0, nx, ny, nr);
      if (n === 0) {
        ng.addColorStop(0, 'rgba(56, 178, 172, 0.30)');
        ng.addColorStop(0.45, 'rgba(32, 92, 168, 0.16)');
        ng.addColorStop(1, 'rgba(0, 0, 0, 0)');
      } else if (n === 1) {
        ng.addColorStop(0, 'rgba(132, 94, 240, 0.28)');
        ng.addColorStop(0.5, 'rgba(58, 72, 178, 0.12)');
        ng.addColorStop(1, 'rgba(0, 0, 0, 0)');
      } else {
        ng.addColorStop(0, 'rgba(184, 236, 92, 0.20)');
        ng.addColorStop(0.48, 'rgba(64, 152, 98, 0.09)');
        ng.addColorStop(1, 'rgba(0, 0, 0, 0)');
      }
      ctx.fillStyle = ng;
      ctx.beginPath();
      ctx.arc(nx, ny, nr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fine swirling stardust spiral arcs inside the pupil
    ctx.strokeStyle = 'rgba(170, 224, 255, 0.14)';
    ctx.lineWidth = Math.max(0.8, eyeR * 0.015);
    for (let s = 0; s < 2; s++) {
      ctx.beginPath();
      const baseA = nebRot * 1.4 + s * Math.PI;
      for (let k = 0; k <= 16; k++) {
        const kt = k / 16;
        const rr = pw * (0.14 + kt * 0.62);
        const aa = baseA + kt * 2.3;
        const sx = px + Math.cos(aa) * rr;
        const sy = py + Math.sin(aa) * rr * 0.92;
        if (k === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }

    // 26 tiny twinkling interior stars orbiting softly in the deep pupil sky
    for (let i = 0; i < 26; i++) {
      const h1 = catHash(i * 4.31 + 12.7);
      const h2 = catHash(i * 7.83 + 55.2);
      const h3 = catHash(i * 2.91 + 88.9);
      const sa = h1 * Math.PI * 2 + ambientTime * (0.04 + h3 * 0.05);
      const sr = Math.sqrt(h2) * pw * 0.72;
      const sx = px + Math.cos(sa) * sr + lookX * eyeR * 0.025 * h3;
      const sy = py + Math.sin(sa) * sr * 0.96 + lookY * eyeR * 0.025 * h3;
      const tw = 0.28 + 0.72 * Math.pow(Math.sin(ambientTime * (1.8 + h3 * 2.2) + h2 * 12.0) * 0.5 + 0.5, 2);
      const rad = Math.max(0.7, (h3 > 0.8 ? 2.1 : 1.15) * (eyeR / 100));
      ctx.fillStyle = h1 > 0.7 ? `rgba(220, 255, 168, ${tw * 0.85})` : `rgba(216, 238, 255, ${tw * 0.92})`;
      ctx.beginPath();
      ctx.arc(sx, sy, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else {
    // Tapered feline vertical slit
    ctx.fillStyle = '#070605';
    ctx.beginPath();
    ctx.moveTo(px, py - ph);
    ctx.bezierCurveTo(px + pw * 1.15, py - ph * 0.42, px + pw * 1.15, py + ph * 0.42, px, py + ph);
    ctx.bezierCurveTo(px - pw * 1.15, py + ph * 0.42, px - pw * 1.15, py - ph * 0.42, px, py - ph);
    ctx.closePath();
    ctx.fill();

    // Subtle dark amber anti-aliased edge on slit
    ctx.strokeStyle = 'rgba(130, 68, 12, 0.35)';
    ctx.lineWidth = Math.max(1, eyeR * 0.015);
    ctx.stroke();
  }

  // 4. Spherical cornea dome shading (upper eyelid shadow + crisp outer rim bounce)
  const domeShade = ctx.createRadialGradient(eyeX, eyeY - eyeR * 0.25, eyeR * 0.15, eyeX, eyeY, eyeR * 1.04);
  domeShade.addColorStop(0, 'rgba(255,255,255,0.06)');
  domeShade.addColorStop(0.75, 'rgba(0,0,0,0)');
  domeShade.addColorStop(1, isNight ? 'rgba(0,0,0,0.68)' : 'rgba(18,28,10,0.52)');
  ctx.fillStyle = domeShade;
  ctx.fillRect(eyeX - eyeR, eyeY - eyeR, eyeR * 2, eyeR * 2);

  // Subtle top eyelid cast shadow across upper cornea
  const lidShadow = ctx.createLinearGradient(eyeX, eyeY - eyeR, eyeX, eyeY - eyeR * 0.2);
  lidShadow.addColorStop(0, isNight ? 'rgba(0,0,0,0.62)' : 'rgba(32,26,18,0.42)');
  lidShadow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = lidShadow;
  ctx.fillRect(eyeX - eyeR, eyeY - eyeR, eyeR * 2, eyeR * 0.85);

  // 5. Curved 4-pane window reflection
  drawWindowReflection(ctx, eyeX, eyeY, eyeR, isNight, lookX * eyeR * 0.05, lookY * eyeR * 0.04);

  // Crisp subtle green-white lower rim caustics inside cornea
  ctx.strokeStyle = isNight ? 'rgba(184, 240, 88, 0.32)' : 'rgba(224, 255, 168, 0.28)';
  ctx.lineWidth = Math.max(1.2, eyeR * 0.025);
  ctx.beginPath();
  ctx.arc(eyeX, eyeY, eyeR * 0.94, Math.PI * 0.16, Math.PI * 0.84);
  ctx.stroke();

  ctx.restore();
}

export const CatEyeMode: React.FC<CatEyeModeProps> = ({
  targetPhi,
  themeVersion = 0,
  onChangeTarget,
  soundEnabled,
  syncDocumentTheme = false,
  variant = 'section',
  testIdPrefix = 'cat-eye',
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseLabelRef = useRef<HTMLSpanElement | null>(null);

  const [localNight, setLocalNight] = useState<boolean>(targetPhi >= 0.5);
  const onChangeTargetRef = useRef(onChangeTarget);
  onChangeTargetRef.current = onChangeTarget;
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const syncDocRef = useRef(syncDocumentTheme);
  syncDocRef.current = syncDocumentTheme;

  const animRef = useRef({
    isNight: targetPhi >= 0.5,
    transitioning: false,
    direction: 'toNight' as 'toNight' | 'toDay',
    u: 1,
    elapsed: 0,
    ambientTime: 0,
    lastThemeVersion: themeVersion,
  });

  const pointerRef = useRef({ x: 0.5, y: 0.5, active: false });
  const visibleRef = useRef(false);

  const launchBlink = useCallback((nextNight: boolean, playSound = true) => {
    const a = animRef.current;
    a.direction = nextNight ? 'toNight' : 'toDay';
    a.isNight = nextNight;
    a.transitioning = true;
    a.u = 0;
    a.elapsed = 0;
    setLocalNight(nextNight);
    if (playSound && soundEnabledRef.current) {
      acousticEngine.playCatBlink(nextNight);
    }
  }, []);

  useEffect(() => {
    if (themeVersion !== animRef.current.lastThemeVersion) {
      animRef.current.lastThemeVersion = themeVersion;
      const desiredNight = targetPhi >= 0.5;
      if (desiredNight !== animRef.current.isNight) {
        if (visibleRef.current) {
          launchBlink(desiredNight, false);
        } else {
          const a = animRef.current;
          a.direction = desiredNight ? 'toNight' : 'toDay';
          a.isNight = desiredNight;
          a.transitioning = false;
          a.u = 1;
          a.elapsed = 1;
          setLocalNight(desiredNight);
        }
      }
    }
  }, [targetPhi, themeVersion, launchBlink]);

  useEffect(() => {
    const stageEl = stageRef.current;
    const canvas = canvasRef.current;
    if (!stageEl || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let viewW = 800;
    let viewH = 450;
    let dayFur: HTMLCanvasElement | null = null;
    let nightFur: HTMLCanvasElement | null = null;
    let cachedW = 0;
    let cachedH = 0;

    let cachedTrackW = 0;
    let cachedTrackH = 0;

    const ensureFur = (needNight: boolean): HTMLCanvasElement => {
      if (needNight) {
        if (!nightFur) {
          nightFur = buildFurCoatCanvas(cachedW, cachedH, true, cachedTrackW, cachedTrackH);
        }
        return nightFur;
      }
      if (!dayFur) {
        dayFur = buildFurCoatCanvas(cachedW, cachedH, false, cachedTrackW, cachedTrackH);
      }
      return dayFur;
    };

    const rebuildSize = () => {
      const rect = stageEl.getBoundingClientRect();
      viewW = Math.max(320, Math.round(rect.width));
      viewH = Math.max(240, Math.round(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(viewW * dpr);
      canvas.height = Math.round(viewH * dpr);
      const trackH = Math.min(viewH * 0.40, viewW * 0.235);
      const trackW = trackH * 2.42;
      if (viewW !== cachedW || viewH !== cachedH) {
        cachedW = viewW;
        cachedH = viewH;
        cachedTrackW = trackW;
        cachedTrackH = trackH;
        dayFur = null;
        nightFur = null;
        ensureFur(animRef.current.isNight);
      }
    };

    const obs = new ResizeObserver(rebuildSize);
    obs.observe(stageEl);
    rebuildSize();

    const visObs = new IntersectionObserver(
      (entries) => {
        visibleRef.current = entries.some((e) => e.isIntersecting);
      },
      { threshold: 0.05 }
    );
    visObs.observe(stageEl);

    const drawScene = () => {
      const a = animRef.current;
      const choreo = a.transitioning
        ? evaluateCatEyeChoreography(a.u, a.direction)
        : evaluateCatEyeChoreography(1, a.isNight ? 'toNight' : 'toDay');

      const isNight = choreo.isNightWorld;
      const activeFur = ensureFur(isNight);
      if (syncDocRef.current) {
        applyAtmosphereCssVars(document.documentElement, isNight ? 1 : 0, isNight);
      }
      if (phaseLabelRef.current && phaseLabelRef.current.textContent !== choreo.phaseLabel) {
        phaseLabelRef.current.textContent = choreo.phaseLabel;
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const cx = viewW * 0.5;
      const cy = viewH * 0.5;
      const trackH = Math.min(viewH * 0.40, viewW * 0.235);
      const trackW = trackH * 2.42;
      const trackX = cx - trackW * 0.5;
      const trackY = cy - trackH * 0.5;
      const pillR = trackH * 0.5;
      const eyeR = trackH * 0.452;
      const eyeMinX = trackX + pillR;
      const eyeMaxX = trackX + trackW - pillR;
      const eyeX = lerp(eyeMinX, eyeMaxX, choreo.slideT);
      const eyeY = cy;

      const lookX = pointerRef.current.active ? clamp((pointerRef.current.x - 0.5) * 1.8, -1, 1) : 0;
      const lookY = pointerRef.current.active ? clamp((pointerRef.current.y - 0.5) * 1.8, -1, 1) : 0;

      // 1. Base fur coat (Day ginger tabby or Night charcoal-black)
      ctx.drawImage(activeFur, 0, 0, viewW, viewH);

      // 2. Cosmic Aurora Silk Curtains & Bioluminescent Eye-Glow Bounce (Night) / Sunlit Window Beam (Day)
      if (isNight) {
        const breathe = 0.88 + 0.12 * Math.sin(a.ambientTime * 1.35);

        // Ultra-soft feathered atmospheric aurora silk glows (ZERO hard polygon edges!)
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const beamShift = lookX * viewW * 0.04;
        const auroraBlooms = [
          {
            x: 0.22 + Math.sin(a.ambientTime * 0.34) * 0.06,
            y: 0.18 + Math.cos(a.ambientTime * 0.28) * 0.04,
            rx: 0.52,
            c0: 'rgba(116, 86, 232, 0.19)',
            c1: 'rgba(54, 98, 196, 0.08)',
          },
          {
            x: 0.76 + Math.cos(a.ambientTime * 0.30) * 0.05,
            y: 0.26 + Math.sin(a.ambientTime * 0.24) * 0.04,
            rx: 0.50,
            c0: 'rgba(42, 206, 168, 0.18)',
            c1: 'rgba(32, 118, 152, 0.07)',
          },
          {
            x: 0.48 + Math.sin(a.ambientTime * 0.22 + 1.4) * 0.08,
            y: 0.84 + Math.cos(a.ambientTime * 0.26) * 0.03,
            rx: 0.56,
            c0: 'rgba(136, 204, 88, 0.10)',
            c1: 'rgba(42, 112, 164, 0.04)',
          },
        ];
        for (const ab of auroraBlooms) {
          const ax = viewW * ab.x + beamShift * 0.4;
          const ay = viewH * ab.y;
          const ar = Math.max(viewW, viewH) * ab.rx;
          const ag = ctx.createRadialGradient(ax, ay, ar * 0.05, ax, ay, ar);
          ag.addColorStop(0, ab.c0);
          ag.addColorStop(0.42, ab.c1);
          ag.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = ag;
          ctx.fillRect(0, 0, viewW, viewH);
        }

        // Ultra-soft feathered atmospheric moonlight wash from upper-left
        const moonWash = ctx.createRadialGradient(
          viewW * 0.14 + beamShift,
          -viewH * 0.12,
          viewW * 0.02,
          viewW * 0.24 + beamShift * 0.6,
          viewH * 0.22,
          viewW * 0.72
        );
        moonWash.addColorStop(0, 'rgba(154, 198, 250, 0.17)');
        moonWash.addColorStop(0.32, 'rgba(104, 146, 206, 0.08)');
        moonWash.addColorStop(0.68, 'rgba(48, 76, 126, 0.025)');
        moonWash.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = moonWash;
        ctx.fillRect(0, 0, viewW, viewH);

        // Soft chartreuse-emerald bioluminescent bounce kissing surrounding velvet fur strands
        const auraSoft = ctx.createRadialGradient(eyeX, eyeY, eyeR * 0.5, eyeX, eyeY, trackH * 1.9);
        auraSoft.addColorStop(0, `rgba(164, 218, 72, ${0.38 * breathe})`);
        auraSoft.addColorStop(0.32, `rgba(92, 168, 86, ${0.17 * breathe})`);
        auraSoft.addColorStop(0.66, `rgba(42, 76, 86, ${0.07 * breathe})`);
        auraSoft.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = auraSoft;
        ctx.fillRect(0, 0, viewW, viewH);
        ctx.restore();
      } else {
        // Warm golden sunlit shaft sweeping across ginger coat in Day mode
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const sunG = ctx.createRadialGradient(
          viewW * 0.22 + lookX * 18,
          viewH * 0.08,
          viewW * 0.02,
          viewW * 0.26,
          viewH * 0.24,
          viewW * 0.56
        );
        sunG.addColorStop(0, 'rgba(255, 240, 198, 0.18)');
        sunG.addColorStop(0.45, 'rgba(255, 224, 160, 0.06)');
        sunG.addColorStop(1, 'rgba(255, 224, 160, 0)');
        ctx.fillStyle = sunG;
        ctx.fillRect(0, 0, viewW, viewH);
        ctx.restore();
      }

      // 3. Recessed glossy capsule trough (clipped + eyelid aperture vertical squeeze during blink!)
      const openH = Math.max(2, trackH * choreo.eyelidOpen);
      const pinch = choreo.blinkPinch;
      const smileCurve = pinch * trackH * 0.09;

      // Soft outer eyelid shadow crease
      ctx.save();
      drawCapsulePath(ctx, trackX, trackY, trackW, trackH);
      ctx.clip();

      // Inner trough base surface (Cooler pearlescent ceramic silver-ivory in Day, glassy smoky obsidian at Night)
      const troughGrad = ctx.createLinearGradient(trackX, trackY, trackX, trackY + trackH);
      if (isNight) {
        troughGrad.addColorStop(0, '#070b0f');
        troughGrad.addColorStop(0.24, '#182228');
        troughGrad.addColorStop(0.58, '#202b30');
        troughGrad.addColorStop(1, '#090f13');
      } else {
        troughGrad.addColorStop(0, '#bcbcb9');
        troughGrad.addColorStop(0.16, '#e2e1de');
        troughGrad.addColorStop(0.48, '#efeeeb');
        troughGrad.addColorStop(0.84, '#d1d0cc');
        troughGrad.addColorStop(1, '#9e9c98');
      }
      ctx.fillStyle = troughGrad;
      ctx.fillRect(trackX, trackY, trackW, trackH);

      // Soft feathered pearlescent highlight band stretching naturally across ceramic trough
      const barGrad = ctx.createLinearGradient(trackX, trackY + trackH * 0.14, trackX, trackY + trackH * 0.44);
      barGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
      barGrad.addColorStop(0.35, isNight ? 'rgba(180, 210, 220, 0.14)' : 'rgba(255, 255, 255, 0.65)');
      barGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = barGrad;
      ctx.fillRect(trackX + trackW * 0.04, trackY + trackH * 0.14, trackW * 0.92, trackH * 0.30);

      // Inner green-gold light cast from Night eye into trough floor
      if (isNight) {
        const innerGlow = ctx.createRadialGradient(eyeX, eyeY, eyeR * 0.4, eyeX, eyeY, trackW * 0.56);
        innerGlow.addColorStop(0, 'rgba(162, 206, 62, 0.28)');
        innerGlow.addColorStop(0.5, 'rgba(84, 114, 34, 0.08)');
        innerGlow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = innerGlow;
        ctx.fillRect(trackX, trackY, trackW, trackH);
      }

      // Real-time feline pupillary light reflex: hovering near the eye gently narrows pupil!
      const ptrPxX = pointerRef.current.active ? pointerRef.current.x * viewW : -9999;
      const ptrPxY = pointerRef.current.active ? pointerRef.current.y * viewH : -9999;
      const distEyePtr = Math.hypot(ptrPxX - eyeX, ptrPxY - eyeY);
      const reflex = pointerRef.current.active ? clamp(1 - distEyePtr / (eyeR * 2.4), 0, 1) * 0.16 : 0;

      // Subtle trailing liquid-glass sheen comet across trough while gliding mid-blink
      if (a.transitioning && choreo.slideT > 0.04 && choreo.slideT < 0.96) {
        const comet = ctx.createLinearGradient(
          eyeX - trackW * 0.25,
          trackY,
          eyeX + trackW * 0.25,
          trackY + trackH
        );
        comet.addColorStop(0, 'rgba(130, 232, 206, 0)');
        comet.addColorStop(0.5, isNight ? 'rgba(176, 248, 128, 0.22)' : 'rgba(255, 244, 210, 0.34)');
        comet.addColorStop(1, 'rgba(130, 232, 206, 0)');
        ctx.fillStyle = comet;
        ctx.fillRect(trackX, trackY, trackW, trackH);
      }

      // Draw photorealistic Cat Eye Knob inside trough
      drawCatEyeKnob(
        ctx,
        eyeX,
        eyeY,
        eyeR,
        isNight,
        choreo.pupilWidthRatio * (1 - reflex),
        choreo.pupilHeightRatio * (1 - reflex * 0.12),
        lookX,
        lookY,
        a.ambientTime
      );

      // Deep inner rim bevel occlusion around capsule interior
      drawCapsulePath(ctx, trackX, trackY, trackW, trackH);
      ctx.strokeStyle = isNight ? 'rgba(0, 0, 0, 0.72)' : 'rgba(82, 66, 48, 0.34)';
      ctx.lineWidth = Math.max(4, trackH * 0.058);
      ctx.stroke();

      // 4. Blinking Fur Eyelids closing vertically from top and bottom!
      if (choreo.eyelidOpen < 0.998) {
        const upperBottomY = cy - openH * 0.5 + smileCurve;
        const lowerTopY = cy + openH * 0.5 + smileCurve;

        // Top furry eyelid
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(trackX - 8, trackY - 8);
        ctx.lineTo(trackX + trackW + 8, trackY - 8);
        ctx.lineTo(trackX + trackW + 8, upperBottomY - smileCurve * 0.45);
        ctx.quadraticCurveTo(cx, upperBottomY + smileCurve * 0.65, trackX - 8, upperBottomY - smileCurve * 0.45);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(activeFur, 0, -(cy - upperBottomY) * 0.48, viewW, viewH);
        const topLidShade = ctx.createLinearGradient(0, upperBottomY - trackH * 0.14, 0, upperBottomY + 4);
        topLidShade.addColorStop(0, 'rgba(0,0,0,0)');
        topLidShade.addColorStop(1, isNight ? 'rgba(0,0,0,0.68)' : 'rgba(72,44,24,0.34)');
        ctx.fillStyle = topLidShade;
        ctx.fillRect(trackX - 8, trackY - 8, trackW + 16, trackH);
        ctx.restore();

        // Bottom furry eyelid
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(trackX - 8, trackY + trackH + 8);
        ctx.lineTo(trackX + trackW + 8, trackY + trackH + 8);
        ctx.lineTo(trackX + trackW + 8, lowerTopY - smileCurve * 0.45);
        ctx.quadraticCurveTo(cx, lowerTopY + smileCurve * 0.65, trackX - 8, lowerTopY - smileCurve * 0.45);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(activeFur, 0, (lowerTopY - cy) * 0.48, viewW, viewH);
        const botLidShade = ctx.createLinearGradient(0, lowerTopY + trackH * 0.14, 0, lowerTopY - 4);
        botLidShade.addColorStop(0, 'rgba(0,0,0,0)');
        botLidShade.addColorStop(1, isNight ? 'rgba(0,0,0,0.58)' : 'rgba(72,44,24,0.28)');
        ctx.fillStyle = botLidShade;
        ctx.fillRect(trackX - 8, lowerTopY - 10, trackW + 16, trackH);
        ctx.restore();
      }
      ctx.restore();

      // 5. Crisp dark eyelid crease seam framing the capsule (+ luminous bioluminescent pulse flash at blink peak!)
      ctx.save();
      if (choreo.eyelidOpen <= 0.04) {
        const halfW = trackW * 0.485;
        ctx.beginPath();
        ctx.moveTo(cx - halfW, cy - smileCurve * 0.52);
        ctx.quadraticCurveTo(cx, cy + smileCurve * 1.15, cx + halfW, cy - smileCurve * 0.52);
        ctx.strokeStyle = isNight ? '#05080d' : '#2d1c10';
        ctx.lineWidth = Math.max(2.5, trackH * 0.022);
        ctx.lineCap = 'round';
        ctx.stroke();

        // Bioluminescent seam flash rippling outward across closed eyelids
        const seamGlow = ctx.createLinearGradient(cx - halfW, cy, cx + halfW, cy);
        seamGlow.addColorStop(0, 'rgba(120, 224, 188, 0)');
        seamGlow.addColorStop(0.5, isNight ? 'rgba(186, 252, 134, 0.85)' : 'rgba(255, 228, 168, 0.80)');
        seamGlow.addColorStop(1, 'rgba(120, 224, 188, 0)');
        ctx.strokeStyle = seamGlow;
        ctx.lineWidth = Math.max(1.8, trackH * 0.015);
        ctx.stroke();
      } else {
        drawCapsulePath(ctx, trackX, trackY, trackW, trackH);
        ctx.strokeStyle = isNight ? 'rgba(6, 10, 14, 0.85)' : 'rgba(62, 46, 32, 0.48)';
        ctx.lineWidth = Math.max(1.2, trackH * 0.008);
        ctx.stroke();

        // Crisp subtle rim light on bottom edge in Night mode
        if (isNight) {
          ctx.beginPath();
          ctx.arc(trackX + pillR, cy, pillR, Math.PI * 0.52, Math.PI * 1.15);
          ctx.strokeStyle = 'rgba(164, 218, 228, 0.34)';
          ctx.lineWidth = Math.max(1.2, trackH * 0.008);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(trackX + pillR, trackY + trackH);
          ctx.lineTo(trackX + trackW - pillR, trackY + trackH);
          ctx.strokeStyle = 'rgba(164, 214, 172, 0.28)';
          ctx.stroke();
        }
      }
      ctx.restore();

      // 6. Interactive Feline Constellations, Whiskers with Dew Droplets & Floating Motes
      if (choreo.ambientEyesAlpha > 0.005) {
        const noctAlpha = choreo.ambientEyesAlpha;
        const swayX = lookX * 9 + Math.sin(a.ambientTime * 0.65) * 3;
        const swayY = lookY * 5 + Math.cos(a.ambientTime * 0.52) * 2;

        // Delicate celestial star-constellations flanking the eye (softly parallaxing & brightening with cursor)
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const constellations = [
          {
            pts: [
              [0.09, 0.24],
              [0.145, 0.17],
              [0.215, 0.215],
              [0.265, 0.12],
              [0.18, 0.30],
            ],
            edges: [[0, 1], [1, 2], [2, 3], [1, 4], [2, 4]],
            warm: false,
          },
          {
            pts: [
              [0.77, 0.16],
              [0.83, 0.24],
              [0.91, 0.19],
              [0.86, 0.31],
            ],
            edges: [[0, 1], [1, 2], [1, 3]],
            warm: true,
          },
          {
            pts: [
              [0.13, 0.78],
              [0.20, 0.85],
              [0.27, 0.77],
            ],
            edges: [[0, 1], [1, 2]],
            warm: true,
          },
        ];
        const drawStar4 = (sx: number, sy: number, r: number, col: string) => {
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.moveTo(sx, sy - r);
          ctx.lineTo(sx + r * 0.26, sy - r * 0.26);
          ctx.lineTo(sx + r, sy);
          ctx.lineTo(sx + r * 0.26, sy + r * 0.26);
          ctx.lineTo(sx, sy + r);
          ctx.lineTo(sx - r * 0.26, sy + r * 0.26);
          ctx.lineTo(sx - r, sy);
          ctx.lineTo(sx - r * 0.26, sy - r * 0.26);
          ctx.closePath();
          ctx.fill();
        };
        for (let ci = 0; ci < constellations.length; ci++) {
          const con = constellations[ci];
          const pxOff = lookX * (10 + ci * 3);
          const pyOff = lookY * (7 + ci * 2);
          const nodes = con.pts.map(([u, v]) => [u * viewW + pxOff, v * viewH + pyOff] as const);
          // Proximity boost if cursor sweeps near constellation
          const cMidX = nodes.reduce((s, p) => s + p[0], 0) / nodes.length;
          const cMidY = nodes.reduce((s, p) => s + p[1], 0) / nodes.length;
          const nearBoost = pointerRef.current.active
            ? 0.7 + 0.85 * clamp(1 - Math.hypot(pointerRef.current.x * viewW - cMidX, pointerRef.current.y * viewH - cMidY) / (viewW * 0.28), 0, 1)
            : 0.75;

          ctx.strokeStyle = con.warm
            ? `rgba(196, 238, 128, ${0.18 * noctAlpha * nearBoost})`
            : `rgba(176, 218, 255, ${0.20 * noctAlpha * nearBoost})`;
          ctx.lineWidth = Math.max(0.65, viewH / 900);
          ctx.beginPath();
          for (const [i0, i1] of con.edges) {
            ctx.moveTo(nodes[i0][0], nodes[i0][1]);
            ctx.lineTo(nodes[i1][0], nodes[i1][1]);
          }
          ctx.stroke();

          for (let ni = 0; ni < nodes.length; ni++) {
            const [sx, sy] = nodes[ni];
            const tw = 0.55 + 0.45 * Math.sin(a.ambientTime * (1.8 + ni * 0.5) + ci * 3.1);
            const sr = Math.max(3.0, (ni === 1 ? 6.4 : 4.6) * (viewH / 540));
            const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr * 2.2);
            sg.addColorStop(0, con.warm ? `rgba(244, 255, 190, ${0.65 * tw * noctAlpha * nearBoost})` : `rgba(224, 244, 255, ${0.72 * tw * noctAlpha * nearBoost})`);
            sg.addColorStop(0.45, con.warm ? `rgba(154, 224, 96, ${0.18 * tw * noctAlpha})` : `rgba(116, 178, 248, ${0.20 * tw * noctAlpha})`);
            sg.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = sg;
            ctx.beginPath();
            ctx.arc(sx, sy, sr * 2.2, 0, Math.PI * 2);
            ctx.fill();
            drawStar4(sx, sy, sr * tw, con.warm ? `rgba(248, 255, 206, ${0.88 * noctAlpha})` : `rgba(235, 248, 255, ${0.92 * noctAlpha})`);
          }
        }
        ctx.restore();

        // Organic irregular moonlit feline whiskers + glowing dew droplets on 2 lower whisker tips!
        ctx.save();
        ctx.lineCap = 'round';
        const drawWhiskerSet = (side: -1 | 1) => {
          const specs = [
            { ox: -0.02, oy: 0.42, ang: 0.07, len: 0.62, droop: 0.24, thick: 1.35, op: 0.46, dew: false },
            { ox: 0.01, oy: 0.56, ang: 0.19, len: 0.72, droop: 0.32, thick: 1.50, op: 0.52, dew: true },
            { ox: -0.01, oy: 0.66, ang: 0.34, len: 0.54, droop: 0.28, thick: 1.05, op: 0.36, dew: false },
            { ox: 0.03, oy: 0.80, ang: 0.46, len: 0.44, droop: 0.22, thick: 0.88, op: 0.28, dew: false },
          ];
          const baseOriginX = cx + side * (trackW * 0.49);
          for (let i = 0; i < specs.length; i++) {
            const sp = specs[i];
            const j = catHash(i * 11.3 + (side === 1 ? 7 : 31)) - 0.5;
            const sx = baseOriginX + side * (sp.ox * trackW + j * 14);
            const sy = cy + (sp.oy + j * 0.08) * trackH;
            const len = trackW * (sp.len + j * 0.09);
            const ang = sp.ang + j * 0.08;
            const cpx = sx + side * len * 0.44 + swayX * 0.38;
            const cpy = sy + Math.sin(ang) * len * 0.10 - trackH * 0.03 + swayY * 0.30;
            const ex = sx + side * Math.cos(ang) * len + swayX * 0.82;
            const ey = sy + Math.sin(ang) * len * (0.58 + sp.droop) + swayY * 0.55;

            const wGrad = ctx.createLinearGradient(sx, sy, ex, ey);
            if (side === 1) {
              wGrad.addColorStop(0, `rgba(148, 186, 86, 0)`);
              wGrad.addColorStop(0.16, `rgba(198, 232, 126, ${sp.op * 0.86 * noctAlpha})`);
              wGrad.addColorStop(0.45, `rgba(210, 232, 245, ${sp.op * 0.68 * noctAlpha})`);
              wGrad.addColorStop(1, 'rgba(140, 178, 220, 0)');
            } else {
              wGrad.addColorStop(0, `rgba(130, 168, 218, 0)`);
              wGrad.addColorStop(0.16, `rgba(186, 214, 246, ${sp.op * 0.82 * noctAlpha})`);
              wGrad.addColorStop(0.50, `rgba(220, 238, 255, ${sp.op * 0.66 * noctAlpha})`);
              wGrad.addColorStop(1, 'rgba(160, 198, 242, 0)');
            }
            ctx.strokeStyle = wGrad;
            ctx.lineWidth = Math.max(0.65, sp.thick * (trackH / 195));
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.quadraticCurveTo(cpx, cpy, ex, ey);
            ctx.stroke();

            // Delicate iridescent moonlit dewdrop beaded along the whisker mid-span!
            if (sp.dew) {
              const dt = 0.42;
              const inv = 1 - dt;
              const dx = inv * inv * sx + 2 * inv * dt * cpx + dt * dt * ex;
              const dy = inv * inv * sy + 2 * inv * dt * cpy + dt * dt * ey;
              const dr = Math.max(2.6, 3.8 * (trackH / 195));
              const dg = ctx.createRadialGradient(dx - dr * 0.25, dy - dr * 0.25, dr * 0.1, dx, dy, dr * 2.2);
              dg.addColorStop(0, `rgba(255, 255, 252, ${0.95 * noctAlpha})`);
              dg.addColorStop(0.28, side === 1 ? `rgba(196, 246, 130, ${0.72 * noctAlpha})` : `rgba(166, 224, 255, ${0.72 * noctAlpha})`);
              dg.addColorStop(1, 'rgba(0,0,0,0)');
              ctx.fillStyle = dg;
              ctx.beginPath();
              ctx.arc(dx, dy, dr * 2.2, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        };
        drawWhiskerSet(-1);
        drawWhiskerSet(1);
        ctx.restore();

        // Delicate drifting nocturnal dust motes & warm golden-chartreuse bokeh firefly specks
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const moteCount = 38;
        for (let i = 0; i < moteCount; i++) {
          const h1 = catHash(i * 3.71 + 9.2);
          const h2 = catHash(i * 7.13 + 27.5);
          const h3 = catHash(i * 2.19 + 64.1);
          const h4 = catHash(i * 5.47 + 112.8);

          const driftSpeed = 0.012 + h3 * 0.022;
          const mx = (((h1 + a.ambientTime * driftSpeed * (h4 > 0.5 ? 1 : -0.6)) % 1) + 1) % 1;
          const my = (((h2 - a.ambientTime * (0.008 + h4 * 0.014) + Math.sin(a.ambientTime * 0.7 + i) * 0.018) % 1) + 1) % 1;
          const px = mx * viewW + lookX * (14 * h3);
          const py = my * viewH + lookY * (10 * h3);

          // Gently avoid covering the center crisp eye iris
          const dEye = Math.hypot(px - eyeX, py - eyeY);
          if (dEye < eyeR * 1.15) continue;

          const twinkle = 0.42 + 0.58 * Math.sin(a.ambientTime * (1.2 + h3 * 1.8) + h4 * Math.PI * 2);
          const warm = h4 > 0.70;
          const radius = (h3 > 0.84 ? lerp(5.5, 12.0, h2) : lerp(1.6, 4.2, h3)) * (viewH / 540);
          const intensity = (h3 > 0.84 ? 0.36 : 0.76) * twinkle * noctAlpha;

          const mg = ctx.createRadialGradient(px, py, 0, px, py, radius);
          if (warm) {
            mg.addColorStop(0, `rgba(244, 255, 168, ${intensity})`);
            mg.addColorStop(0.32, `rgba(176, 224, 86, ${intensity * 0.55})`);
            mg.addColorStop(1, 'rgba(92, 136, 36, 0)');
          } else {
            mg.addColorStop(0, `rgba(232, 244, 255, ${intensity * 0.9})`);
            mg.addColorStop(0.35, `rgba(148, 192, 242, ${intensity * 0.48})`);
            mg.addColorStop(1, 'rgba(72, 112, 180, 0)');
          }
          ctx.fillStyle = mg;
          ctx.beginPath();
          ctx.arc(px, py, radius, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      } else {
        // Warm golden pollen dust motes drifting softly in Day window sunlight
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        for (let i = 0; i < 18; i++) {
          const h1 = catHash(i * 6.13 + 17.4);
          const h2 = catHash(i * 9.41 + 41.2);
          const h3 = catHash(i * 3.29 + 73.8);
          const px = (((h1 + a.ambientTime * (0.006 + h3 * 0.01)) % 1) + 1) % 1 * viewW;
          const py = (((h2 + a.ambientTime * 0.004 + Math.sin(a.ambientTime * 0.6 + i) * 0.012) % 1) + 1) % 1 * viewH;
          if (Math.hypot(px - eyeX, py - eyeY) < eyeR * 1.1) continue;
          const r = lerp(1.5, 4.5, h3) * (viewH / 540);
          const g = ctx.createRadialGradient(px, py, 0, px, py, r);
          g.addColorStop(0, `rgba(255, 246, 206, ${0.42 * (0.5 + 0.5 * Math.sin(a.ambientTime + i))})`);
          g.addColorStop(1, 'rgba(255, 224, 150, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      ctx.restore();
    };

    let lastDrawTime = 0;
    let lastPtrX = pointerRef.current.x;
    let lastPtrY = pointerRef.current.y;
    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      if (!visibleRef.current) {
        lastTime = now;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const a = animRef.current;
      a.ambientTime += dt;
      if (a.transitioning) {
        a.elapsed += dt;
        a.u = clamp(a.elapsed / BLINK_DURATION_SEC, 0, 1);
        if (a.u >= 1) {
          a.transitioning = false;
        }
        lastDrawTime = now;
        drawScene();
        return;
      }
      const ptrMoved =
        Math.abs(pointerRef.current.x - lastPtrX) > 0.002 ||
        Math.abs(pointerRef.current.y - lastPtrY) > 0.002;
      if (!a.isNight) {
        if (!ptrMoved && now - lastDrawTime < 1000) return;
      } else if (!ptrMoved && now - lastDrawTime < 140) {
        return;
      }
      lastPtrX = pointerRef.current.x;
      lastPtrY = pointerRef.current.y;
      lastDrawTime = now;
      drawScene();
    };

    drawScene();
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      obs.disconnect();
      visObs.disconnect();
    };
  }, []);

  const handleToggle = useCallback(
    (origin?: { x: number; y: number }) => {
      const nextNight = !animRef.current.isNight;
      launchBlink(nextNight, true);
      onChangeTargetRef.current(nextNight ? 1 : 0, origin);
    },
    [launchBlink]
  );

  const lastPointerCommitRef = useRef(0);
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    pointerRef.current = {
      x: clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1),
      y: clamp((e.clientY - rect.top) / Math.max(1, rect.height), 0, 1),
      active: true,
    };
  };

  const onSwitchClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (shouldSuppressSyntheticClick(lastPointerCommitRef.current, performance.now())) return;
    handleToggle({ x: e.clientX, y: e.clientY });
  };

  const heightClass =
    variant === 'section'
      ? 'aspect-[16/9] max-h-[640px] min-h-[340px]'
      : 'aspect-[16/9] max-h-[560px] min-h-[320px]';

  return (
    <div className="flex w-full flex-col">
      <div
        ref={stageRef}
        onPointerMove={onPointerMove}
        onPointerLeave={() => {
          pointerRef.current.active = false;
        }}
        data-testid={`${testIdPrefix}-stage`}
        data-state={localNight ? 'night' : 'day'}
        className={`relative w-full ${heightClass} cursor-pointer select-none overflow-hidden rounded-3xl transition-shadow duration-500 ${
          localNight
            ? 'shadow-[0_32px_84px_-20px_rgba(3,7,14,0.78)]'
            : 'shadow-[0_26px_70px_-24px_rgba(128,82,40,0.34)]'
        }`}
      >
        <canvas ref={canvasRef} aria-hidden="true" className="block h-full w-full" />

        <button
          type="button"
          role="switch"
          aria-checked={localNight}
          aria-label="Toggle cat eye day and night mode"
          data-testid={`${testIdPrefix}-toggle`}
          onClick={onSwitchClick}
          className="absolute inset-0 h-full w-full cursor-pointer bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-lime-400 focus-visible:ring-inset"
        />

        <div
          className={`pointer-events-none absolute right-6 bottom-5 left-6 flex items-center justify-between text-[11px] font-medium transition-colors duration-300 ${
            localNight ? 'text-lime-200/65' : 'text-amber-950/65'
          }`}
        >
          <span ref={phaseLabelRef} className="font-mono-tabular tracking-[0.06em]">
            {localNight ? 'Nocturne Dilation' : 'Daylight Slit'}
          </span>
          <span className="hidden sm:inline opacity-75">
            Click to blink · Cursor gaze tracking
          </span>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="atmo-fg-muted flex items-center gap-2 text-xs">
          <span>{localNight ? 'Night mode' : 'Day mode'}</span>
          <span aria-hidden="true">·</span>
          <span>
            {localNight
              ? 'Cosmic nebula iris, aurora silk, constellations & dew-tipped whiskers'
              : 'Ginger tabby fur, sunlit dust motes & reactive slit iris'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid={`${testIdPrefix}-replay-btn`}
            onClick={() => launchBlink(animRef.current.isNight, true)}
            className="atmo-border atmo-fg-secondary inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 opacity-85 transition-all duration-150 hover:opacity-100 active:scale-[0.97]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Replay Blink</span>
          </button>
          <button
            type="button"
            data-testid={`${testIdPrefix}-switch-btn`}
            onClick={(e) => handleToggle({ x: e.clientX, y: e.clientY })}
            className="atmo-btn-active rounded-lg px-4 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-all duration-150 hover:opacity-92 active:scale-[0.97]"
          >
            {localNight ? 'Wake to Day' : 'Blink to Night'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default CatEyeMode;

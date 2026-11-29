import React, { useEffect, useRef } from 'react';
import {
  applyAtmosphereCssVars,
  clamp,
  computeLightVector,
  DEFAULT_SWITCH_SPRING,
  interpolateAtmosphere,
  lerp,
  lerpRgb,
  PRESS_SPRING,
  resolveSnapTarget,
  RGB,
  rgbToCss,
  shouldSuppressSyntheticClick,
  smootherstep,
  stepSpring,
} from '../engine/spring';
import { evaluateParticleField, GlyphId } from '../engine/glyphs';
import { acousticEngine } from '../engine/sound';
import { ElevationFlags, MaterialPreset } from '../data/elevations';

export interface PhotonicTelemetry {
  phi: number;
  velocity: number;
  lightAngleDeg: number;
  dispersion: number;
}

interface PhotonicSwitchProps {
  /** Target scalar: 0 = Day (right), 1 = Night (left) */
  targetPhi: number;
  /** Optional monotonic version counter to guarantee re-sync even when targetPhi value repeats */
  themeVersion?: number;
  onChangeTarget: (nextTarget: number) => void;
  /** Optional continuous live callback (driven inside rAF; consumer should write DOM refs, not setState) */
  onLiveFieldChange?: (telemetry: PhotonicTelemetry) => void;
  /** When true, drives document.documentElement continuous CSS theme variables directly at 60fps */
  syncDocumentTheme?: boolean;
  fromGlyph?: GlyphId;
  toGlyph?: GlyphId;
  material?: MaterialPreset;
  flags: ElevationFlags;
  soundEnabled?: boolean;
  size?: 'hero' | 'compact';
  ariaLabel?: string;
  testId?: string;
}

const DIMENSIONS = {
  hero: {
    trackW: 296,
    trackH: 156,
    trackRadius: 54,
    thumbSize: 136,
    thumbRadius: 42,
    pad: 10,
    canvasScale: 136,
    dotBaseRadius: 2.35,
    bleed: 62,
  },
  compact: {
    trackW: 168,
    trackH: 90,
    trackRadius: 32,
    thumbSize: 78,
    thumbRadius: 24,
    pad: 6,
    canvasScale: 78,
    dotBaseRadius: 1.45,
    bleed: 38,
  },
};

interface MaterialPalette {
  trackTop: [RGB, RGB];
  trackBot: [RGB, RGB];
  thumbHighlight: [RGB, RGB];
  thumbMid: [RGB, RGB];
  thumbEdge: [RGB, RGB];
  thumbAlpha: number;
  useBackdropBlur: boolean;
}

const MATERIAL_PALETTES: Record<MaterialPreset, MaterialPalette> = {
  ceramic: {
    trackTop: [{ r: 217, g: 217, b: 214 }, { r: 13, g: 15, b: 21 }],
    trackBot: [{ r: 237, g: 237, b: 234 }, { r: 22, g: 24, b: 33 }],
    thumbHighlight: [{ r: 255, g: 255, b: 254 }, { r: 52, g: 56, b: 72 }],
    thumbMid: [{ r: 244, g: 243, b: 239 }, { r: 31, g: 34, b: 46 }],
    thumbEdge: [{ r: 232, g: 230, b: 224 }, { r: 20, g: 22, b: 31 }],
    thumbAlpha: 1,
    useBackdropBlur: false,
  },
  titanium: {
    trackTop: [{ r: 199, g: 202, b: 210 }, { r: 15, g: 17, b: 23 }],
    trackBot: [{ r: 219, g: 222, b: 229 }, { r: 26, g: 30, b: 39 }],
    thumbHighlight: [{ r: 242, g: 244, b: 248 }, { r: 46, g: 51, b: 64 }],
    thumbMid: [{ r: 220, g: 224, b: 231 }, { r: 29, g: 32, b: 42 }],
    thumbEdge: [{ r: 204, g: 210, b: 219 }, { r: 19, g: 22, b: 30 }],
    thumbAlpha: 1,
    useBackdropBlur: false,
  },
  frosted: {
    trackTop: [{ r: 245, g: 246, b: 248 }, { r: 26, g: 29, b: 40 }],
    trackBot: [{ r: 226, g: 229, b: 235 }, { r: 14, g: 16, b: 24 }],
    thumbHighlight: [{ r: 255, g: 255, b: 255 }, { r: 66, g: 74, b: 100 }],
    thumbMid: [{ r: 246, g: 245, b: 242 }, { r: 30, g: 34, b: 48 }],
    thumbEdge: [{ r: 235, g: 233, b: 228 }, { r: 18, g: 21, b: 32 }],
    thumbAlpha: 0.84,
    useBackdropBlur: true,
  },
};

function drawSquirclePath(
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

export const PhotonicSwitch: React.FC<PhotonicSwitchProps> = ({
  targetPhi,
  themeVersion = 0,
  onChangeTarget,
  onLiveFieldChange,
  syncDocumentTheme = false,
  fromGlyph = 'sun',
  toGlyph = 'moon',
  material = 'ceramic',
  flags,
  soundEnabled = true,
  size = 'hero',
  ariaLabel = 'Toggle luminous day and night atmosphere',
  testId = 'photonic-switch',
}) => {
  const dim = DIMENSIONS[size];
  const travel = dim.trackW - dim.thumbSize - dim.pad * 2;

  const containerRef = useRef<HTMLButtonElement | null>(null);
  const pulseRingRef = useRef<HTMLDivElement | null>(null);
  const particleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rimCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const causticRef = useRef<HTMLDivElement | null>(null);
  const subsurfaceRef = useRef<HTMLDivElement | null>(null);
  const chamferRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const thumbBodyRef = useRef<HTMLDivElement | null>(null);
  const leftDetentRef = useRef<HTMLSpanElement | null>(null);
  const rightDetentRef = useRef<HTMLSpanElement | null>(null);

  // Store latest props in refs so the single rAF loop never tears down
  const targetRef = useRef(targetPhi);
  const flagsRef = useRef(flags);
  const materialRef = useRef(material);
  const glyphsRef = useRef<{ from: GlyphId; to: GlyphId }>({ from: fromGlyph, to: toGlyph });
  const liveCbRef = useRef(onLiveFieldChange);
  const syncDocRef = useRef(syncDocumentTheme);
  const isVisibleRef = useRef(true);

  const triggerPulse = (nextPhi: number) => {
    const el = pulseRingRef.current;
    if (!el) return;
    const ringColor =
      nextPhi < 0.28
        ? 'rgba(245, 179, 66, 0.58)'
        : nextPhi > 0.72
          ? 'rgba(124, 152, 255, 0.62)'
          : 'rgba(205, 194, 174, 0.54)';
    el.style.borderColor = ringColor;
    el.style.boxShadow = `0 0 28px ${ringColor}`;
    el.animate(
      [
        { opacity: 0.9, transform: 'scale(0.96)' },
        { opacity: 0, transform: 'scale(1.16)' },
      ],
      { duration: 540, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
    );
  };

  useEffect(() => {
    const prev = targetRef.current;
    targetRef.current = targetPhi;
    if (Math.abs(prev - targetPhi) > 0.02) {
      triggerPulse(targetPhi);
    }
  }, [targetPhi, themeVersion]);

  useEffect(() => {
    flagsRef.current = flags;
  }, [flags]);

  useEffect(() => {
    materialRef.current = material;
  }, [material]);

  useEffect(() => {
    glyphsRef.current = { from: fromGlyph, to: toGlyph };
  }, [fromGlyph, toGlyph]);

  useEffect(() => {
    liveCbRef.current = onLiveFieldChange;
  }, [onLiveFieldChange]);

  useEffect(() => {
    syncDocRef.current = syncDocumentTheme;
  }, [syncDocumentTheme]);

  // Physics mutable refs (ZERO React setState inside rAF!)
  const springRef = useRef({ value: targetPhi, velocity: 0 });
  const docThemeSpringRef = useRef({ value: targetPhi, velocity: 0 });
  const pressSpringRef = useRef({ value: 0, velocity: 0 });
  const pressTargetRef = useRef(0);
  const isDraggingRef = useRef(false);
  const dragMovedRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragStartPhiRef = useRef(targetPhi);
  const lastDragPhiRef = useRef(targetPhi);
  const lastDragTimeRef = useRef(0);
  const dragVelocityRef = useRef(0);
  const hoverStateRef = useRef({ active: false, nx: 0.4, ny: -0.4 });
  const smoothAngleRef = useRef(18);
  const smoothTiltRef = useRef({ x: 0, y: 0 });
  const lastDarkClassRef = useRef<boolean | null>(null);
  const lastPointerCommitRef = useRef(0);

  // Dirty-check caches so settled idle frames do ZERO DOM mutations and ZERO rim redraws
  const lastDocPhiRef = useRef(-1);
  const lastDocTwilightRef = useRef<boolean | null>(null);
  const lastVisualKeyRef = useRef('');
  const lastRimKeyRef = useRef('');
  const lastParticleIdleTimeRef = useRef(-1);

  // Pause offscreen switches automatically to save CPU/GPU budget
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        isVisibleRef.current = entries[0]?.isIntersecting ?? true;
      },
      { rootMargin: '120px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Main 60fps hardware-friendly physics & 2x DPR Canvas rendering loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const setupCanvas = (canvas: HTMLCanvasElement, w: number, h: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(w * dpr);
      const targetH = Math.round(h * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      return ctx;
    };

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);

      const dt = Math.min(0.04, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      // Skip rendering when scrolled completely out of view (unless syncing document theme)
      if (!isVisibleRef.current && !syncDocRef.current) {
        return;
      }

      const elapsedSec = (now - startTime) / 1000;
      const activeFlags = flagsRef.current;

      // 1. Step position spring (unless actively dragging)
      if (!isDraggingRef.current) {
        if (prefersReducedMotion) {
          springRef.current = { value: targetRef.current, velocity: 0 };
        } else {
          springRef.current = stepSpring(
            springRef.current,
            targetRef.current,
            dt,
            DEFAULT_SWITCH_SPRING
          );
        }
      }

      // 2. Step physical press detent spring
      pressSpringRef.current = stepSpring(
        pressSpringRef.current,
        activeFlags.pressDetentAudio ? pressTargetRef.current : 0,
        dt,
        PRESS_SPRING
      );

      const phi = clamp(springRef.current.value, 0, 1);
      const smoothPhi = smootherstep(phi);
      const vel = springRef.current.velocity;
      const press = clamp(pressSpringRef.current.value, 0, 1);

      // 3. Synchronize whole-document continuous CSS variables ONLY when docPhi changes (ZERO idle style recalc!)
      if (syncDocRef.current && typeof document !== 'undefined') {
        const docPhi = activeFlags.ambientCoupling
          ? phi
          : (() => {
              const binaryTarget = targetRef.current >= 0.5 ? 1 : 0;
              docThemeSpringRef.current = stepSpring(
                docThemeSpringRef.current,
                binaryTarget,
                dt,
                { stiffness: 140, damping: 23, mass: 1, precision: 0.001 }
              );
              return clamp(docThemeSpringRef.current.value, 0, 1);
            })();

        const needsDocUpdate =
          Math.abs(docPhi - lastDocPhiRef.current) > 0.0012 ||
          lastDocTwilightRef.current !== activeFlags.continuousScrub;

        if (needsDocUpdate) {
          lastDocPhiRef.current = docPhi;
          lastDocTwilightRef.current = activeFlags.continuousScrub;
          const docTokens = applyAtmosphereCssVars(
            document.documentElement,
            docPhi,
            activeFlags.continuousScrub
          );

          if (lastDarkClassRef.current !== docTokens.isDark) {
            lastDarkClassRef.current = docTokens.isDark;
            document.documentElement.classList.toggle('dark', docTokens.isDark);
          }
        }
      }

      // 4. Smoothly interpolate light vector & subtle 3D tilt (exponential damping = silky pointer follow)
      const hover = hoverStateRef.current;
      const lightVec = activeFlags.cursorRimLight
        ? computeLightVector(hover.nx, hover.ny, hover.active, phi)
        : {
            angleRad: ((18 - smoothPhi * 180 + Math.sin(elapsedSec * 0.85) * 14 + 360) % 360) * (Math.PI / 180),
            angleDeg: (18 - smoothPhi * 180 + Math.sin(elapsedSec * 0.85) * 14 + 360) % 360,
            tiltX: 0,
            tiltY: 0,
            intensity: 0.85,
          };

      const angleFactor = 1 - Math.exp(-dt * 9.5);
      const angleDelta = ((lightVec.angleDeg - smoothAngleRef.current + 540) % 360) - 180;
      if (Math.abs(angleDelta) > 0.04) {
        smoothAngleRef.current = (smoothAngleRef.current + angleDelta * angleFactor + 360) % 360;
      } else {
        smoothAngleRef.current = (lightVec.angleDeg + 360) % 360;
      }
      const smoothRad = (smoothAngleRef.current * Math.PI) / 180;

      const tiltFactor = 1 - Math.exp(-dt * 10);
      const targetTiltX = activeFlags.cursorRimLight ? lightVec.tiltX * (1 - press * 0.65) : 0;
      const targetTiltY = activeFlags.cursorRimLight ? lightVec.tiltY * (1 - press * 0.65) : 0;
      if (Math.abs(targetTiltX - smoothTiltRef.current.x) > 0.01) {
        smoothTiltRef.current.x += (targetTiltX - smoothTiltRef.current.x) * tiltFactor;
      } else {
        smoothTiltRef.current.x = targetTiltX;
      }
      if (Math.abs(targetTiltY - smoothTiltRef.current.y) > 0.01) {
        smoothTiltRef.current.y += (targetTiltY - smoothTiltRef.current.y) * tiltFactor;
      } else {
        smoothTiltRef.current.y = targetTiltY;
      }

      // 5. Dirty-checked DOM materiality & transform update (zero idle DOM churn)
      const effectiveMaterial: MaterialPreset = activeFlags.materialitySurface
        ? materialRef.current
        : 'ceramic';
      const visualKey = `${phi.toFixed(4)}|${press.toFixed(3)}|${smoothAngleRef.current.toFixed(1)}|${smoothTiltRef.current.x.toFixed(2)}|${smoothTiltRef.current.y.toFixed(2)}|${effectiveMaterial}|${activeFlags.troughCaustics}|${activeFlags.continuousScrub}`;
      const atmo = interpolateAtmosphere(phi, activeFlags.continuousScrub);

      if (visualKey !== lastVisualKeyRef.current) {
        lastVisualKeyRef.current = visualKey;
        const pal = MATERIAL_PALETTES[effectiveMaterial];
        const trackTop = rgbToCss(lerpRgb(pal.trackTop[0], pal.trackTop[1], smoothPhi));
        const trackBot = rgbToCss(lerpRgb(pal.trackBot[0], pal.trackBot[1], smoothPhi));

        if (containerRef.current) {
          const insetShadowAlpha = lerp(0.15, 0.86, smoothPhi).toFixed(3);
          const rimHighlightAlpha = lerp(0.92, 0.09, smoothPhi).toFixed(3);
          const dropShadowAlpha = lerp(0.11, 0.56, smoothPhi).toFixed(3);
          containerRef.current.style.background = `linear-gradient(180deg, ${trackTop} 0%, ${trackBot} 100%)`;
          containerRef.current.style.boxShadow = `inset 0 6px 18px rgba(0,0,0,${insetShadowAlpha}), inset 0 -1.5px 1.5px rgba(255,255,255,${rimHighlightAlpha}), 0 18px 42px rgba(0,0,0,${dropShadowAlpha})`;
        }

        if (thumbBodyRef.current) {
          const thHi = rgbToCss(lerpRgb(pal.thumbHighlight[0], pal.thumbHighlight[1], smoothPhi), pal.thumbAlpha);
          const thMid = rgbToCss(lerpRgb(pal.thumbMid[0], pal.thumbMid[1], smoothPhi), pal.thumbAlpha);
          const thEdge = rgbToCss(lerpRgb(pal.thumbEdge[0], pal.thumbEdge[1], smoothPhi), pal.thumbAlpha);

          const pressLift = 1 - press * 0.45;
          const shY = (lerp(12, 14, smoothPhi) * pressLift).toFixed(1);
          const shBlur = (lerp(24, 30, smoothPhi) * pressLift).toFixed(1);
          const shAlpha = lerp(0.17, 0.72, smoothPhi).toFixed(3);
          const topSpec = lerp(0.96, 0.18, smoothPhi).toFixed(3);
          const borderAlpha = lerp(0.55, 0.14, smoothPhi).toFixed(3);

          thumbBodyRef.current.style.background = `radial-gradient(circle at 28% 24%, ${thHi} 0%, ${thMid} 54%, ${thEdge} 100%)`;
          thumbBodyRef.current.style.boxShadow = `0 ${shY}px ${shBlur}px rgba(0,0,0,${shAlpha}), inset 0 1.5px 2px rgba(255,255,255,${topSpec})`;
          thumbBodyRef.current.style.borderColor = `rgba(255,255,255,${borderAlpha})`;
          thumbBodyRef.current.style.backdropFilter = pal.useBackdropBlur ? 'blur(14px)' : 'none';
        }

        if (chamferRef.current) {
          const specAlpha = lerp(0.78, 0.14, smoothPhi).toFixed(3);
          chamferRef.current.style.background = `linear-gradient(135deg, rgba(255,255,255,${specAlpha}) 0%, transparent 48%)`;
        }

        if (leftDetentRef.current && rightDetentRef.current) {
          leftDetentRef.current.style.opacity = clamp((1 - phi * 1.6) * 0.35, 0, 0.35).toFixed(3);
          rightDetentRef.current.style.opacity = clamp((phi * 1.6 - 0.6) * 0.35, 0, 0.35).toFixed(3);
        }

        const thumbX = lerp(dim.pad + travel, dim.pad, phi);
        const scale = 1 - press * 0.032;

        if (thumbRef.current) {
          thumbRef.current.style.transform = `translate3d(${thumbX.toFixed(2)}px, ${dim.pad}px, 0) perspective(560px) rotateX(${smoothTiltRef.current.x.toFixed(2)}deg) rotateY(${smoothTiltRef.current.y.toFixed(2)}deg) scale(${scale.toFixed(4)})`;
        }

        if (causticRef.current) {
          const thumbCenterX = thumbX + dim.thumbSize / 2;
          const glowX = thumbCenterX + Math.cos(smoothRad) * (dim.thumbSize * 0.44);
          const glowY = dim.trackH / 2 + Math.sin(smoothRad) * (dim.thumbSize * 0.44);
          const opacity = activeFlags.troughCaustics ? 0.92 : 0.2;
          causticRef.current.style.opacity = opacity.toFixed(3);
          causticRef.current.style.background = `radial-gradient(${dim.thumbSize * 1.65}px circle at ${glowX.toFixed(1)}px ${glowY.toFixed(1)}px, ${atmo.ambientGlow} 0%, transparent 72%)`;
        }

        if (subsurfaceRef.current) {
          const sx = 50 + Math.cos(smoothRad) * 48;
          const sy = 50 + Math.sin(smoothRad) * 48;
          subsurfaceRef.current.style.background = `radial-gradient(circle at ${sx.toFixed(1)}% ${sy.toFixed(1)}%, ${atmo.ambientGlow} 0%, transparent 66%)`;
        }
      }

      // 6. Pure contour-hugging concentric squircle volumetric rim glow (ZERO clipping, ZERO shadowBlur!)
      const rimKey = `${phi.toFixed(3)}|${smoothAngleRef.current.toFixed(1)}|${lightVec.intensity.toFixed(2)}|${activeFlags.chromaticDispersion}|${activeFlags.continuousScrub}`;
      const rimCanvas = rimCanvasRef.current;
      if (rimCanvas && rimKey !== lastRimKeyRef.current) {
        lastRimKeyRef.current = rimKey;
        const bleed = dim.bleed;
        const cw = dim.thumbSize + bleed * 2;
        const ch = dim.thumbSize + bleed * 2;
        const ctx = setupCanvas(rimCanvas, cw, ch);
        if (ctx) {
          ctx.clearRect(0, 0, cw, ch);

          const cx = cw / 2;
          const cy = ch / 2;
          const primaryGlow = atmo.accentRim;
          const secondaryGlow = activeFlags.chromaticDispersion
            ? atmo.accentSecondary
            : atmo.accentRim;
          const whiteHot = phi > 0.5 ? '#FFFFFF' : '#FFF9EA';

          const rimGrad = ctx.createConicGradient(smoothRad - Math.PI * 0.6, cx, cy);
          rimGrad.addColorStop(0.0, 'rgba(255,255,255,0)');
          rimGrad.addColorStop(0.10, secondaryGlow);
          rimGrad.addColorStop(0.21, primaryGlow);
          rimGrad.addColorStop(0.30, whiteHot);
          rimGrad.addColorStop(0.40, primaryGlow);
          rimGrad.addColorStop(0.51, secondaryGlow);
          rimGrad.addColorStop(0.61, 'rgba(255,255,255,0)');
          rimGrad.addColorStop(1.0, 'rgba(255,255,255,0)');

          ctx.save();
          drawSquirclePath(ctx, bleed, bleed, dim.thumbSize, dim.thumbSize, dim.thumbRadius);
          ctx.strokeStyle = rimGrad;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';

          // 6 silky concentric contour passes — max radius 20px << bleed 62px (impossible to clip!)
          const layers =
            size === 'hero'
              ? [
                  { width: 40, alpha: 0.055 },
                  { width: 28, alpha: 0.095 },
                  { width: 18, alpha: 0.16 },
                  { width: 11, alpha: 0.28 },
                  { width: 5.5, alpha: 0.54 },
                  { width: 2.3, alpha: 0.96 },
                ]
              : [
                  { width: 24, alpha: 0.06 },
                  { width: 16, alpha: 0.11 },
                  { width: 10, alpha: 0.2 },
                  { width: 5.5, alpha: 0.36 },
                  { width: 2.8, alpha: 0.62 },
                  { width: 1.5, alpha: 0.96 },
                ];

          for (let l = 0; l < layers.length; l++) {
            ctx.lineWidth = layers[l].width;
            ctx.globalAlpha = layers[l].alpha * lightVec.intensity;
            ctx.stroke();
          }

          // Razor-sharp incandescent white-hot inner filament along peak arc
          const hotGrad = ctx.createConicGradient(smoothRad - Math.PI * 0.6, cx, cy);
          hotGrad.addColorStop(0.21, 'rgba(255,255,255,0)');
          hotGrad.addColorStop(0.30, whiteHot);
          hotGrad.addColorStop(0.39, 'rgba(255,255,255,0)');
          ctx.strokeStyle = hotGrad;
          ctx.lineWidth = size === 'hero' ? 1.5 : 1.1;
          ctx.globalAlpha = 0.96;
          ctx.stroke();
          ctx.restore();
        }
      }

      // 7. Render 128-dot optimal-transport particle glyph (skip redundant idle redraws if livingIdle is off)
      const isSettled = Math.abs(vel) < 0.0005 && Math.abs(phi - targetRef.current) < 0.0005 && !isDraggingRef.current;
      const shouldDrawParticles =
        !isSettled ||
        (activeFlags.livingIdle && !prefersReducedMotion) ||
        lastParticleIdleTimeRef.current < 0 ||
        Math.abs(lastParticleIdleTimeRef.current - phi) > 0.0005;

      const pCanvas = particleCanvasRef.current;
      if (pCanvas && shouldDrawParticles) {
        lastParticleIdleTimeRef.current = isSettled && (!activeFlags.livingIdle || prefersReducedMotion) ? phi : -1;
        const ctx = setupCanvas(pCanvas, dim.canvasScale, dim.canvasScale);
        if (ctx) {
          ctx.clearRect(0, 0, dim.canvasScale, dim.canvasScale);

          const effectiveFrom = activeFlags.multiGlyphMorph ? glyphsRef.current.from : 'sun';
          const effectiveTo = activeFlags.multiGlyphMorph ? glyphsRef.current.to : 'moon';

          const samples = evaluateParticleField(
            effectiveFrom,
            effectiveTo,
            phi,
            vel,
            elapsedSec,
            {
              enableCurlTurbulence: activeFlags.curlTurbulence,
              enableLivingIdle: activeFlags.livingIdle && !prefersReducedMotion,
            }
          );

          const center = dim.canvasScale / 2;
          const radiusScale = dim.canvasScale * 0.34;
          let maxDisp = 0;

          const rDot = Math.round(lerp(24, 244, smoothPhi));
          const gDot = Math.round(lerp(25, 247, smoothPhi));
          const bDot = Math.round(lerp(30, 255, smoothPhi));

          if (smoothPhi > 0.25) {
            const moonHalo = ctx.createRadialGradient(center, center, 2, center, center, radiusScale * 1.15);
            moonHalo.addColorStop(0, `rgba(190, 212, 255, ${(smoothPhi * 0.16).toFixed(3)})`);
            moonHalo.addColorStop(1, 'rgba(190, 212, 255, 0)');
            ctx.fillStyle = moonHalo;
            ctx.fillRect(0, 0, dim.canvasScale, dim.canvasScale);
          }

          for (let i = 0; i < samples.length; i++) {
            const s = samples[i];
            if (s.dispersion > maxDisp) maxDisp = s.dispersion;

            const px = center + s.x * radiusScale;
            const py = center + s.y * radiusScale;
            const dotR = dim.dotBaseRadius * s.size;

            const emberMix = s.dispersion * 0.55;
            const cr = Math.round(lerp(rDot, phi > 0.5 ? 202 : 228, emberMix));
            const cg = Math.round(lerp(gDot, phi > 0.5 ? 218 : 138, emberMix));
            const cb = Math.round(lerp(bDot, phi > 0.5 ? 255 : 52, emberMix));
            const alpha = clamp(s.luminance * (0.95 - s.dispersion * 0.12), 0.28, 1);

            if (activeFlags.curlTurbulence && s.dispersion > 0.04) {
              const ppx = center + s.prevX * radiusScale;
              const ppy = center + s.prevY * radiusScale;
              ctx.beginPath();
              ctx.moveTo(ppx, ppy);
              ctx.lineTo(px, py);
              ctx.strokeStyle = `rgba(${cr}, ${cg}, ${cb}, ${(alpha * 0.36).toFixed(2)})`;
              ctx.lineWidth = Math.max(0.9, dotR * 1.1);
              ctx.lineCap = 'round';
              ctx.stroke();
            }

            ctx.beginPath();
            ctx.arc(px, py, dotR, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(${cr}, ${cg}, ${cb}, ${alpha.toFixed(3)})`;
            ctx.fill();
          }

          if (liveCbRef.current) {
            liveCbRef.current({
              phi,
              velocity: vel,
              lightAngleDeg: smoothAngleRef.current,
              dispersion: maxDisp,
            });
          }
        }
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [dim, size, travel]);

  // Pointer interactions: click toggle + continuous drag-to-scrub + cursor light tracking
  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    hoverStateRef.current = { active: true, nx, ny };

    if (isDraggingRef.current && flags.continuousScrub) {
      const dx = e.clientX - dragStartXRef.current;
      if (Math.abs(dx) > 5) {
        dragMovedRef.current = true;
      }
      // Day (0) is RIGHT, Night (1) is LEFT
      const nextPhi = clamp(dragStartPhiRef.current - dx / Math.max(1, travel), 0, 1);
      const now = performance.now();
      const dt = Math.max(0.004, (now - lastDragTimeRef.current) / 1000);
      dragVelocityRef.current = (nextPhi - lastDragPhiRef.current) / dt;
      lastDragPhiRef.current = nextPhi;
      lastDragTimeRef.current = now;
      springRef.current = { value: nextPhi, velocity: dragVelocityRef.current * 0.35 };
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pressTargetRef.current = 1;

    if (flags.pressDetentAudio && soundEnabled) {
      acousticEngine.playPressDown();
    }

    isDraggingRef.current = true;
    dragMovedRef.current = false;
    dragStartXRef.current = e.clientX;
    dragStartPhiRef.current = springRef.current.value;
    lastDragPhiRef.current = springRef.current.value;
    lastDragTimeRef.current = performance.now();
    dragVelocityRef.current = 0;
  };

  const finishInteraction = (cancelled: boolean) => {
    pressTargetRef.current = 0;

    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;

    if (cancelled) return;

    let nextTarget: number;
    if (dragMovedRef.current && flags.continuousScrub) {
      nextTarget = resolveSnapTarget(springRef.current.value, dragVelocityRef.current, 2);
      const nearCenter = Math.abs(springRef.current.value - 0.5) < 0.14;
      const slowRelease = Math.abs(dragVelocityRef.current) < 0.35;
      if (nearCenter && slowRelease) {
        nextTarget = 0.5;
      }
    } else {
      nextTarget = targetPhi >= 0.5 ? 0 : 1;
    }

    if (flags.pressDetentAudio && soundEnabled) {
      acousticEngine.playDetent(nextTarget >= 0.5);
    }
    lastPointerCommitRef.current = performance.now();
    triggerPulse(nextTarget);
    onChangeTarget(nextTarget);
  };

  const handleClick = () => {
    if (shouldSuppressSyntheticClick(lastPointerCommitRef.current, performance.now())) {
      return;
    }
    const next = targetPhi >= 0.5 ? 0 : 1;
    if (flags.pressDetentAudio && soundEnabled) {
      acousticEngine.playDetent(next >= 0.5);
    }
    triggerPulse(next);
    onChangeTarget(next);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      const next = targetPhi >= 0.5 ? 0 : 1;
      if (flags.pressDetentAudio && soundEnabled) {
        acousticEngine.playDetent(next >= 0.5);
      }
      onChangeTarget(next);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (flags.pressDetentAudio && soundEnabled) acousticEngine.playDetent(true);
      onChangeTarget(1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (flags.pressDetentAudio && soundEnabled) acousticEngine.playDetent(false);
      onChangeTarget(0);
    }
  };

  const isNight = targetPhi >= 0.5;
  const bleed = dim.bleed;

  return (
    <button
      ref={containerRef}
      type="button"
      role="switch"
      aria-checked={isNight}
      aria-label={ariaLabel}
      data-testid={testId}
      data-state={targetPhi === 0.5 ? 'twilight' : isNight ? 'night' : 'day'}
      onClick={handleClick}
      onPointerMove={handlePointerMove}
      onPointerLeave={() => {
        hoverStateRef.current.active = false;
      }}
      onPointerDown={handlePointerDown}
      onPointerUp={() => finishInteraction(false)}
      onPointerCancel={() => finishInteraction(true)}
      onKeyDown={handleKeyDown}
      style={{
        width: dim.trackW,
        height: dim.trackH,
        borderRadius: dim.trackRadius,
      }}
      className="relative select-none touch-none cursor-grab active:cursor-grabbing outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:focus-visible:ring-indigo-400 focus-visible:ring-offset-4 focus-visible:ring-offset-transparent"
    >
      {/* Expanding photonic pulse ring on toggle commit */}
      <div
        ref={pulseRingRef}
        aria-hidden="true"
        style={{ borderRadius: dim.trackRadius + 4 }}
        className="pointer-events-none absolute -inset-1 border-2 opacity-0"
      />

      {/* Track inner recessed hairline rim */}
      <div
        aria-hidden="true"
        style={{ borderRadius: dim.trackRadius }}
        className="atmo-border pointer-events-none absolute inset-0 border"
      />

      {/* Real-time trough caustic light spill onto concave inner walls */}
      <div
        ref={causticRef}
        aria-hidden="true"
        style={{ borderRadius: dim.trackRadius }}
        className="pointer-events-none absolute inset-0 overflow-hidden"
      />

      {/* Subtle recessed detent guides inside empty side of track */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-between px-10"
      >
        <span
          ref={leftDetentRef}
          className={`block rounded-full bg-stone-500 ${
            size === 'hero' ? 'h-1.5 w-1.5' : 'h-1 w-1'
          }`}
        />
        <span
          ref={rightDetentRef}
          className={`block rounded-full bg-indigo-200 ${
            size === 'hero' ? 'h-1.5 w-1.5' : 'h-1 w-1'
          }`}
        />
      </div>

      {/* Sliding physical thumb with hardware-fast volumetric rim canvas & 128-dot particle matrix */}
      <div
        ref={thumbRef}
        aria-hidden="true"
        style={{
          width: dim.thumbSize,
          height: dim.thumbSize,
          borderRadius: dim.thumbRadius,
          transform: `translate3d(${lerp(dim.pad + travel, dim.pad, targetPhi)}px, ${dim.pad}px, 0)`,
          willChange: 'transform',
        }}
        className="pointer-events-none absolute top-0 left-0"
      >
        {/* Ambient Volumetric Rim Light & Chromatic Dispersion Canvas */}
        <canvas
          ref={rimCanvasRef}
          style={{
            width: dim.thumbSize + bleed * 2,
            height: dim.thumbSize + bleed * 2,
            top: -bleed,
            left: -bleed,
          }}
          className="pointer-events-none absolute"
        />

        {/* Physical thumb body — smoothly interpolated every frame via rAF */}
        <div
          ref={thumbBodyRef}
          style={{ borderRadius: dim.thumbRadius }}
          className="relative h-full w-full overflow-hidden border"
        >
          {/* Dynamic internal subsurface corner wash driven by rim light vector */}
          <div
            ref={subsurfaceRef}
            className="pointer-events-none absolute inset-0 opacity-70"
          />

          {/* Smooth top-left chamfer specular reflection */}
          <div
            ref={chamferRef}
            className="pointer-events-none absolute inset-0"
          />

          {/* 2x DPR Dot-Matrix Particle Field Canvas */}
          <canvas
            ref={particleCanvasRef}
            style={{ width: dim.canvasScale, height: dim.canvasScale }}
            className="relative z-10 block h-full w-full"
          />
        </div>
      </div>
    </button>
  );
};

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { applyAtmosphereCssVars, clamp, lerpRgb, rgbToCss, type RGB } from '../engine/spring';
import { acousticEngine } from '../engine/sound';
import { SunflowerToggle } from '../components/SunflowerToggle';

export interface SunflowerModeProps {
  targetPhi: number;
  themeVersion?: number;
  onChangeTarget: (next: number, origin?: { x: number; y: number }) => void;
  soundEnabled: boolean;
  /** Only the active exhibition stage writes global document CSS vars. */
  syncDocumentTheme?: boolean;
  /** Compact height variant for dedicated page section vs hero stage. */
  variant?: 'stage' | 'section';
  testIdPrefix?: string;
}

// Matching daylight porcelain & deep twilight navy tones from the reference video
const DAY_CENTER: RGB = { r: 243, g: 235, b: 223 };
const DAY_EDGE: RGB = { r: 234, g: 224, b: 210 };
const NIGHT_CENTER: RGB = { r: 22, g: 31, b: 49 };
const NIGHT_EDGE: RGB = { r: 12, g: 18, b: 31 };

function computeStageSize(width: number, height: number): number {
  const byWidth = width / 4.2;
  const byHeight = height / 3.4;
  const raw = Math.min(byWidth, byHeight);
  // Quantize to 16px steps so subtle resize jitter doesn't rebuild the WebGL2 context
  return clamp(Math.round(raw / 16) * 16, 88, 176);
}

export const SunflowerBloomMode: React.FC<SunflowerModeProps> = ({
  targetPhi,
  themeVersion = 0,
  onChangeTarget,
  soundEnabled,
  syncDocumentTheme = false,
  variant = 'section',
  testIdPrefix = 'sunflower',
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const bgLayerRef = useRef<HTMLDivElement | null>(null);
  const phaseLabelRef = useRef<HTMLSpanElement | null>(null);
  const replayTimerRef = useRef<number | null>(null);

  const [localDark, setLocalDark] = useState<boolean>(targetPhi >= 0.5);
  const [toggleSize, setToggleSize] = useState<number>(variant === 'section' ? 160 : 144);
  const lastThemeVersionRef = useRef<number>(themeVersion);
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const syncDocRef = useRef<boolean>(syncDocumentTheme);
  syncDocRef.current = syncDocumentTheme;
  const sizeRef = useRef<number>(toggleSize);
  sizeRef.current = toggleSize;
  const localDarkRef = useRef<boolean>(localDark);
  localDarkRef.current = localDark;
  const lastDocLightRef = useRef<number>(targetPhi >= 0.5 ? 0 : 1);
  const lastLightRef = useRef<number>(targetPhi >= 0.5 ? 0 : 1);
  const lastOffsetXRef = useRef<number>(
    (targetPhi >= 0.5 ? -0.65 : 0.65) * toggleSize
  );

  const paintBackdrop = useCallback((light: number, offsetX: number) => {
    lastLightRef.current = light;
    lastOffsetXRef.current = offsetX;

    const bg = bgLayerRef.current;
    if (bg) {
      // Exact match to the WebGL2 shader daylight(p):
      // smoothstep(0, 1, uDay * 2.05 - 1.05 * min(dist / (2.6 * size), 1))
      const smooth01 = (x: number) => {
        const u = clamp(x, 0, 1);
        return u * u * (3 - 2 * u);
      };
      const centerLight = smooth01(light * 2.05);
      const midLight = smooth01(light * 2.05 - 0.525);
      const edgeLight = smooth01(light * 2.05 - 1.05);

      const c0 = rgbToCss(lerpRgb(NIGHT_CENTER, DAY_CENTER, centerLight));
      const c1 = rgbToCss(lerpRgb(NIGHT_CENTER, DAY_CENTER, midLight));
      const c2 = rgbToCss(lerpRgb(NIGHT_EDGE, DAY_EDGE, edgeLight));

      const radiusPx = Math.round(sizeRef.current * 2.6);
      const centerX = `calc(50% + ${offsetX.toFixed(1)}px)`;
      bg.style.background = `radial-gradient(${radiusPx}px circle at ${centerX} 50%, ${c0} 0%, ${c1} 50%, ${c2} 100%)`;
    }

    if (phaseLabelRef.current) {
      const nextLabel =
        light <= 0.08
          ? 'Nocturne Firefly'
          : light >= 0.92
            ? 'Heliotrope Day'
            : localDarkRef.current
              ? 'Petals Scattering'
              : 'Dawn Returning';
      if (phaseLabelRef.current.textContent !== nextLabel) {
        phaseLabelRef.current.textContent = nextLabel;
      }
    }

    if (syncDocRef.current) {
      const isEndpoint = light <= 0.005 || light >= 0.995;
      if (isEndpoint || Math.abs(light - lastDocLightRef.current) >= 0.015) {
        lastDocLightRef.current = light;
        applyAtmosphereCssVars(document.documentElement, 1 - light, light < 0.5);
      }
    }
  }, []);

  // Measure container responsively without thrashing WebGL2 context creation
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const next = computeStageSize(rect.width, rect.height);
      setToggleSize((prev) => (prev === next ? prev : next));
    };
    measure();
    const obs = new ResizeObserver(measure);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Keep synchronized with the global Day / Gray / Night switcher
  useEffect(() => {
    if (themeVersion !== lastThemeVersionRef.current) {
      lastThemeVersionRef.current = themeVersion;
      const desiredDark = targetPhi >= 0.5;
      setLocalDark(desiredDark);
    }
  }, [targetPhi, themeVersion]);

  // Re-apply current radial radius only when stage size changes (never snap mid-flight)
  useEffect(() => {
    paintBackdrop(lastLightRef.current, lastOffsetXRef.current);
  }, [toggleSize, paintBackdrop]);

  useEffect(() => {
    return () => {
      if (replayTimerRef.current !== null) {
        window.clearTimeout(replayTimerRef.current);
      }
    };
  }, []);

  const commitToggle = useCallback(
    (nextDark: boolean, origin?: { x: number; y: number }) => {
      if (replayTimerRef.current !== null) {
        window.clearTimeout(replayTimerRef.current);
        replayTimerRef.current = null;
      }
      setLocalDark(nextDark);
      if (soundEnabledRef.current) {
        if (nextDark) acousticEngine.playSunflowerToNight();
        else acousticEngine.playSunflowerToDay();
      }
      onChangeTarget(nextDark ? 1 : 0, origin);
    },
    [onChangeTarget]
  );

  const handleReplay = useCallback(() => {
    if (replayTimerRef.current !== null) {
      window.clearTimeout(replayTimerRef.current);
      replayTimerRef.current = null;
    }
    const targetDark = localDark;
    const interimDark = !targetDark;
    setLocalDark(interimDark);
    if (soundEnabledRef.current) {
      if (interimDark) acousticEngine.playSunflowerToNight();
      else acousticEngine.playSunflowerToDay();
    }
    replayTimerRef.current = window.setTimeout(() => {
      setLocalDark(targetDark);
      if (soundEnabledRef.current) {
        if (targetDark) acousticEngine.playSunflowerToNight();
        else acousticEngine.playSunflowerToDay();
      }
      replayTimerRef.current = null;
    }, 1550);
  }, [localDark]);

  const heightClass =
    variant === 'section'
      ? 'h-[480px] sm:h-[560px] lg:h-[640px]'
      : 'h-[440px] sm:h-[510px] lg:h-[560px]';

  return (
    <div className="flex w-full flex-col">
      <div
        ref={stageRef}
        data-testid={`${testIdPrefix}-stage`}
        data-state={localDark ? 'night' : 'day'}
        className={`relative isolate flex w-full items-center justify-center ${heightClass} select-none touch-none overflow-hidden rounded-3xl transition-shadow duration-500 ${
          localDark
            ? 'shadow-[0_32px_84px_-20px_rgba(4,9,18,0.72)]'
            : 'shadow-[0_26px_70px_-24px_rgba(92,78,60,0.28)]'
        }`}
      >
        {/* Radial daylight / twilight backdrop drained from the sunflower head */}
        <div
          ref={bgLayerRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
        />

        {/* Real-time WebGL2 sunflower toggle (shadow-mapped 3D petals, seeds & fireflies) */}
        <div className="relative z-10">
          <SunflowerToggle
            checked={localDark}
            onChange={(nextDark) => commitToggle(nextDark)}
            size={toggleSize}
            roam={stageRef}
            onLight={paintBackdrop}
            label="Toggle sunflower day and night mode"
            testId={`${testIdPrefix}-toggle`}
          />
        </div>

        {/* Quiet unboxed phase caption in bottom corner (zero pill clutter) */}
        <div
          className={`pointer-events-none absolute right-6 bottom-5 left-6 z-20 flex items-center justify-between text-[11px] font-medium transition-colors duration-300 ${
            localDark ? 'text-amber-100/65' : 'text-stone-700/65'
          }`}
        >
          <span ref={phaseLabelRef} className="font-mono-tabular tracking-[0.06em]">
            {localDark ? 'Nocturne Firefly' : 'Heliotrope Day'}
          </span>
          <span className="hidden sm:inline opacity-75">
            Click sunflower · Real-time WebGL2 petals &amp; fireflies
          </span>
        </div>
      </div>

      {/* Minimal functional control bar below the stage (single-line, plain language) */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="atmo-fg-muted flex items-center gap-2 text-xs">
          <span>{localDark ? 'Night mode' : 'Day mode'}</span>
          <span aria-hidden="true">·</span>
          <span>
            {localDark
              ? 'Folded calyx leaves, fireflies & moonlight'
              : 'Shadow-mapped 3D petals & phyllotaxis seeds'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid={`${testIdPrefix}-replay-btn`}
            onClick={handleReplay}
            className="atmo-border atmo-fg-secondary inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 opacity-85 transition-all duration-150 hover:opacity-100 active:scale-[0.97]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Replay Animation</span>
          </button>
          <button
            type="button"
            data-testid={`${testIdPrefix}-switch-btn`}
            onClick={(e) => commitToggle(!localDark, { x: e.clientX, y: e.clientY })}
            className="atmo-btn-active rounded-lg px-4 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-all duration-150 hover:opacity-92 active:scale-[0.97]"
          >
            {localDark ? 'Bloom to Day' : 'Scatter to Night'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default SunflowerBloomMode;

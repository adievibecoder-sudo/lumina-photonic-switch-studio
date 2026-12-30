import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  applyAtmosphereCssVars,
  clamp,
  shouldSuppressSyntheticClick,
} from '../engine/spring';
import { acousticEngine } from '../engine/sound';
import { createLotusPondGL, type LotusPondGL } from '../components/lotusPondGL';

export interface LotusPondModeProps {
  targetPhi: number;
  themeVersion?: number;
  onChangeTarget: (next: number, origin?: { x: number; y: number }) => void;
  soundEnabled: boolean;
  syncDocumentTheme?: boolean;
  variant?: 'stage' | 'section';
  testIdPrefix?: string;
}

export const LotusPondMode: React.FC<LotusPondModeProps> = ({
  targetPhi,
  themeVersion = 0,
  onChangeTarget,
  soundEnabled,
  syncDocumentTheme = false,
  variant = 'section',
  testIdPrefix = 'lotus-pond',
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const glRef = useRef<LotusPondGL | null>(null);
  const phaseLabelRef = useRef<HTMLSpanElement | null>(null);

  const [localNight, setLocalNight] = useState<boolean>(targetPhi >= 0.5);
  const localNightRef = useRef(localNight);
  localNightRef.current = localNight;
  const onChangeTargetRef = useRef(onChangeTarget);
  onChangeTargetRef.current = onChangeTarget;
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const syncDocRef = useRef(syncDocumentTheme);
  syncDocRef.current = syncDocumentTheme;
  const lastThemeVersionRef = useRef(themeVersion);
  const visibleRef = useRef(true);

  useEffect(() => {
    const stageEl = stageRef.current;
    const canvas = canvasRef.current;
    if (!stageEl || !canvas) return;

    const engine = createLotusPondGL(canvas, {
      initialNight: localNightRef.current,
      onPhaseChange: (label) => {
        if (phaseLabelRef.current && phaseLabelRef.current.textContent !== label) {
          phaseLabelRef.current.textContent = label;
        }
      },
      onAtmosphere: (nightBlend) => {
        if (syncDocRef.current) {
          applyAtmosphereCssVars(document.documentElement, nightBlend, nightBlend > 0.5);
        }
      },
    });
    glRef.current = engine;

    const visObs = new IntersectionObserver(
      (entries) => {
        const isVis = entries.some((e) => e.isIntersecting);
        visibleRef.current = isVis;
        engine?.setVisible(isVis);
      },
      { threshold: 0.05 }
    );
    visObs.observe(stageEl);

    return () => {
      visObs.disconnect();
      engine?.destroy();
      glRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (themeVersion !== lastThemeVersionRef.current) {
      lastThemeVersionRef.current = themeVersion;
      const desiredNight = targetPhi >= 0.5;
      if (desiredNight !== localNightRef.current) {
        setLocalNight(desiredNight);
        if (visibleRef.current) {
          glRef.current?.setNight(desiredNight, true);
        } else {
          glRef.current?.snapNight(desiredNight);
        }
      }
    }
  }, [targetPhi, themeVersion]);

  const handleToggle = useCallback((origin?: { x: number; y: number }) => {
    const nextNight = !localNightRef.current;
    setLocalNight(nextNight);
    glRef.current?.setNight(nextNight, true);
    if (soundEnabledRef.current) {
      acousticEngine.playLotusToggle(nextNight);
    }
    onChangeTargetRef.current(nextNight ? 1 : 0, origin);
  }, []);

  const lastPointerCommitRef = useRef(0);
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const ny = clamp((e.clientY - rect.top) / Math.max(1, rect.height), 0, 1);
    glRef.current?.setPointer(nx, ny, true);
  };

  const onSwitchClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (shouldSuppressSyntheticClick(lastPointerCommitRef.current, performance.now())) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const ny = clamp((e.clientY - rect.top) / Math.max(1, rect.height), 0, 1);
    glRef.current?.addRipple(nx, ny);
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
          glRef.current?.setPointer(0.5, 0.5, false);
        }}
        data-testid={`${testIdPrefix}-stage`}
        data-state={localNight ? 'night' : 'day'}
        className={`relative w-full ${heightClass} cursor-pointer select-none overflow-hidden rounded-3xl transition-shadow duration-500 ${
          localNight
            ? 'shadow-[0_32px_84px_-20px_rgba(4,12,28,0.82)]'
            : 'shadow-[0_26px_70px_-24px_rgba(92,80,62,0.28)]'
        }`}
      >
        <canvas ref={canvasRef} aria-hidden="true" className="block h-full w-full" />

        <button
          type="button"
          role="switch"
          aria-checked={localNight}
          aria-label="Toggle lotus pond day and night mode"
          data-testid={`${testIdPrefix}-toggle`}
          onClick={onSwitchClick}
          className="absolute inset-0 h-full w-full cursor-pointer bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-rose-300 focus-visible:ring-inset"
        />

        <div
          className={`pointer-events-none absolute right-6 bottom-5 left-6 flex items-center justify-between text-[11px] font-medium transition-colors duration-300 ${
            localNight ? 'text-sky-100/65' : 'text-stone-700/65'
          }`}
        >
          <span ref={phaseLabelRef} className="font-mono-tabular tracking-[0.06em]">
            {localNight ? 'Moonlit Lantern' : 'Lotus Bloom'}
          </span>
          <span className="hidden sm:inline opacity-75">
            Click anywhere to ripple &amp; glide · 60 3D petals · 3 living koi
          </span>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="atmo-fg-muted flex items-center gap-2 text-xs">
          <span>{localNight ? 'Night mode' : 'Day mode'}</span>
          <span aria-hidden="true">·</span>
          <span>
            {localNight
              ? 'Moonlit basalt, glowing lantern bud & spirit koi'
              : 'Fresnel springwater, forked lily pads & curved-spine koi'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid={`${testIdPrefix}-replay-btn`}
            onClick={() => {
              glRef.current?.replay(localNightRef.current);
              if (soundEnabledRef.current) {
                acousticEngine.playLotusToggle(localNightRef.current);
              }
            }}
            className="atmo-border atmo-fg-secondary inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 opacity-85 transition-all duration-150 hover:opacity-100 active:scale-[0.97]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Replay Ripple</span>
          </button>
          <button
            type="button"
            data-testid={`${testIdPrefix}-switch-btn`}
            onClick={(e) => handleToggle({ x: e.clientX, y: e.clientY })}
            className="atmo-btn-active rounded-lg px-4 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-all duration-150 hover:opacity-92 active:scale-[0.97]"
          >
            {localNight ? 'Bloom to Day' : 'Fold to Night'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default LotusPondMode;

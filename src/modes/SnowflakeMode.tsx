import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { applyAtmosphereCssVars, clamp } from '../engine/spring';
import { acousticEngine } from '../engine/sound';
import { createSnowflakeEngine, type SnowflakeEngine } from '../components/snowflakeGL';

export interface SnowflakeModeProps {
  targetPhi: number;
  themeVersion?: number;
  onChangeTarget: (next: number, origin?: { x: number; y: number }) => void;
  soundEnabled: boolean;
  syncDocumentTheme?: boolean;
  variant?: 'stage' | 'section';
  testIdPrefix?: string;
}

export const SnowflakeMode: React.FC<SnowflakeModeProps> = ({
  targetPhi,
  themeVersion = 0,
  onChangeTarget,
  soundEnabled,
  syncDocumentTheme = false,
  variant = 'section',
  testIdPrefix = 'snowflake',
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fxCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<SnowflakeEngine | null>(null);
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
    const fxCanvas = fxCanvasRef.current;
    if (!stageEl || !canvas || !fxCanvas) return;

    const engine = createSnowflakeEngine(canvas, fxCanvas, {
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
    engineRef.current = engine;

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
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (themeVersion !== lastThemeVersionRef.current) {
      lastThemeVersionRef.current = themeVersion;
      const desired = targetPhi >= 0.5;
      if (desired !== localNightRef.current) {
        setLocalNight(desired);
        if (visibleRef.current) {
          engineRef.current?.setNight(desired);
        } else {
          engineRef.current?.snapNight(desired);
        }
      }
    }
  }, [targetPhi, themeVersion]);

  const handleToggle = useCallback((origin?: { x: number; y: number }) => {
    const nextNight = !localNightRef.current;
    setLocalNight(nextNight);
    engineRef.current?.setNight(nextNight);
    if (soundEnabledRef.current) {
      if (nextNight) acousticEngine.playSnowFreeze();
      else acousticEngine.playSnowThaw();
    }
    onChangeTargetRef.current(nextNight ? 1 : 0, origin);
  }, []);

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const ny = clamp((e.clientY - rect.top) / Math.max(1, rect.height), 0, 1);
    engineRef.current?.setPointer(nx, ny, true);
  };

  const heightClass =
    variant === 'section'
      ? 'aspect-[16/9] max-h-[640px] min-h-[340px]'
      : 'aspect-[16/9] max-h-[560px] min-h-[320px]';

  return (
    <div className="flex w-full flex-col items-center">
      <div
        ref={stageRef}
        onPointerMove={onPointerMove}
        onPointerLeave={() => {
          engineRef.current?.setPointer(0.5, 0.5, false);
        }}
        data-testid={`${testIdPrefix}-stage`}
        data-state={localNight ? 'night' : 'day'}
        className={`relative w-full ${heightClass} cursor-pointer select-none overflow-hidden rounded-3xl transition-shadow duration-500 ${
          localNight
            ? 'shadow-[0_32px_84px_-20px_rgba(6,16,38,0.88)]'
            : 'shadow-[0_26px_70px_-24px_rgba(118,104,80,0.32)]'
        }`}
      >
        <canvas ref={canvasRef} aria-hidden="true" className="block h-full w-full" />
        <canvas
          ref={fxCanvasRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 block h-full w-full"
        />

        <button
          type="button"
          role="switch"
          aria-checked={localNight}
          aria-label="Toggle snowflake freeze and thaw day and night mode"
          data-testid={`${testIdPrefix}-toggle`}
          onClick={(e) => handleToggle({ x: e.clientX, y: e.clientY })}
          className="absolute inset-0 h-full w-full cursor-pointer bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-inset"
        />

        <div
          className={`pointer-events-none absolute right-6 bottom-9 left-6 flex items-center justify-between text-[11px] font-medium transition-colors duration-300 ${
            localNight ? 'text-sky-50/90' : 'text-stone-700/70'
          }`}
        >
          <span
            ref={phaseLabelRef}
            className={`font-mono-tabular rounded-full px-2.5 py-0.5 tracking-[0.06em] ${
              localNight ? 'bg-slate-950/35 backdrop-blur-[2px]' : ''
            }`}
          >
            {localNight ? 'Crystal Snowflake' : 'Frosted Medallion'}
          </span>
          <span
            className={`hidden sm:inline rounded-full px-2.5 py-0.5 ${
              localNight ? 'bg-slate-950/35 opacity-90 backdrop-blur-[2px]' : 'opacity-75'
            }`}
          >
            Click to freeze &amp; thaw · Hover to kick frost sparkles
          </span>
        </div>
      </div>

      <div className="mt-4 flex w-full flex-wrap items-center justify-between gap-3 px-1">
        <div className="atmo-fg-muted flex items-center gap-2 text-xs">
          <span>{localNight ? 'Winter mode' : 'Warm mode'}</span>
          <span aria-hidden="true">·</span>
          <span>
            {localNight
              ? 'Arctic frosted glass, snowdrifts & 3D hexagonal ice crystal'
              : 'Ivory plaster track & embossed frosted snowflake medallion'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid={`${testIdPrefix}-replay-btn`}
            onClick={() => {
              engineRef.current?.replay(localNightRef.current);
              if (soundEnabledRef.current) {
                if (localNightRef.current) acousticEngine.playSnowFreeze();
                else acousticEngine.playSnowThaw();
              }
            }}
            className="atmo-border atmo-fg-secondary inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 opacity-85 transition-all duration-150 hover:opacity-100 active:scale-[0.97]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{localNight ? 'Replay Freeze' : 'Replay Thaw'}</span>
          </button>
          <button
            type="button"
            data-testid={`${testIdPrefix}-switch-btn`}
            onClick={(e) => handleToggle({ x: e.clientX, y: e.clientY })}
            className="atmo-btn-active rounded-lg px-4 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-all duration-150 hover:opacity-92 active:scale-[0.97]"
          >
            {localNight ? 'Thaw to Warm' : 'Freeze to Winter'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default SnowflakeMode;

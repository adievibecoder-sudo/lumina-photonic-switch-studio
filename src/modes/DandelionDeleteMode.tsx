import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { applyAtmosphereCssVars, clamp } from '../engine/spring';
import { acousticEngine } from '../engine/sound';
import { createDandelionGL, type DandelionGL } from '../components/dandelionGL';

export interface DandelionDeleteModeProps {
  targetPhi: number;
  themeVersion?: number;
  onChangeTarget: (next: number, origin?: { x: number; y: number }) => void;
  soundEnabled: boolean;
  syncDocumentTheme?: boolean;
  variant?: 'stage' | 'section';
  testIdPrefix?: string;
}

export const DandelionDeleteMode: React.FC<DandelionDeleteModeProps> = ({
  targetPhi,
  themeVersion = 0,
  onChangeTarget,
  soundEnabled,
  syncDocumentTheme = false,
  variant = 'section',
  testIdPrefix = 'dandelion-delete',
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const glRef = useRef<DandelionGL | null>(null);
  const phaseLabelRef = useRef<HTMLSpanElement | null>(null);
  const pillLabelRef = useRef<HTMLSpanElement | null>(null);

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

    const engine = createDandelionGL(canvas, {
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
      onLabelUpdate: (text, xPct, alpha) => {
        if (pillLabelRef.current) {
          if (pillLabelRef.current.textContent !== text) {
            pillLabelRef.current.textContent = text;
          }
          pillLabelRef.current.style.transform = `translateX(${xPct}%)`;
          pillLabelRef.current.style.opacity = alpha.toFixed(3);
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
      const wantNight = targetPhi >= 0.5;
      if (wantNight !== localNightRef.current) {
        setLocalNight(wantNight);
        if (visibleRef.current) {
          glRef.current?.setNight(wantNight);
        } else {
          glRef.current?.snapNight(wantNight);
        }
      }
    }
  }, [targetPhi, themeVersion]);

  const handleToggle = useCallback((origin?: { x: number; y: number }) => {
    const nextNight = !localNightRef.current;
    setLocalNight(nextNight);
    glRef.current?.setNight(nextNight);
    if (soundEnabledRef.current) {
      if (nextNight) acousticEngine.playDandelionBlast();
      else acousticEngine.playDandelionUndo();
    }
    onChangeTargetRef.current(nextNight ? 1 : 0, origin);
  }, []);

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const ny = clamp((e.clientY - rect.top) / Math.max(1, rect.height), 0, 1);
    glRef.current?.setPointer(nx, ny, true);
  };

  const heightClass =
    variant === 'section'
      ? 'aspect-[4/3] max-h-[640px] min-h-[340px]'
      : 'aspect-[4/3] max-h-[560px] min-h-[320px]';

  return (
    <div className="flex w-full flex-col items-center">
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
            ? 'shadow-[0_32px_84px_-20px_rgba(12,38,44,0.78)]'
            : 'shadow-[0_26px_70px_-24px_rgba(58,72,46,0.42)]'
        }`}
      >
        <canvas ref={canvasRef} aria-hidden="true" className="block h-full w-full" />

        {/* Subtle sliding Light / Dark label gliding smoothly opposite the dandelion head */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <span
            ref={pillLabelRef}
            style={{ transform: `translateX(${localNight ? -14 : 14}%)` }}
            className="font-sans text-[clamp(1.15rem,3.4vw,2.45rem)] font-medium tracking-[0.06em] uppercase text-[#f6f4ec]/90 drop-shadow-[0_2px_10px_rgba(16,10,4,0.34)] transition-colors duration-300"
          >
            {localNight ? 'Dark' : 'Light'}
          </span>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={localNight}
          aria-label="Toggle dandelion day and night mode"
          data-testid={`${testIdPrefix}-toggle`}
          onClick={(e) => handleToggle({ x: e.clientX, y: e.clientY })}
          className="absolute inset-0 h-full w-full cursor-pointer bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-inset"
        />

        <div className="pointer-events-none absolute right-6 bottom-5 left-6 flex items-center justify-between text-[11px] font-medium text-white/75">
          <span ref={phaseLabelRef} className="font-mono-tabular tracking-[0.06em]">
            {localNight ? 'Twilight Crown' : 'Sunlit Meadow'}
          </span>
          <span className="hidden sm:inline opacity-80">
            Click to toggle · Hover to part breeze · 260 florets
          </span>
        </div>
      </div>

      <div className="mt-4 flex w-full flex-wrap items-center justify-between gap-3 px-1">
        <div className="atmo-fg-muted flex items-center gap-2 text-xs">
          <span>{localNight ? 'Dark mode' : 'Light mode'}</span>
          <span aria-hidden="true">·</span>
          <span>
            {localNight
              ? 'Sculpted twilight crown, amber wave & 3D tumbling seeds'
              : 'Sunlit meadow felt, golden shafts & feathered clock'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid={`${testIdPrefix}-replay-btn`}
            onClick={() => {
              glRef.current?.replay(localNightRef.current);
              if (soundEnabledRef.current) {
                if (localNightRef.current) acousticEngine.playDandelionBlast();
                else acousticEngine.playDandelionUndo();
              }
            }}
            className="atmo-border atmo-fg-secondary inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 opacity-85 transition-all duration-150 hover:opacity-100 active:scale-[0.97]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Replay Breeze</span>
          </button>
          <button
            type="button"
            data-testid={`${testIdPrefix}-switch-btn`}
            onClick={(e) => handleToggle({ x: e.clientX, y: e.clientY })}
            className="atmo-btn-active rounded-lg px-4 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-all duration-150 hover:opacity-92 active:scale-[0.97]"
          >
            {localNight ? 'Gather to Day' : 'Scatter to Night'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default DandelionDeleteMode;

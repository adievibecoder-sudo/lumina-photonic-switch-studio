import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { applyAtmosphereCssVars, clamp } from '../engine/spring';
import { acousticEngine } from '../engine/sound';
import { createMatchstickEngine, type MatchstickEngine } from '../components/matchstickGL';

export interface MatchstickModeProps {
  targetPhi: number;
  themeVersion?: number;
  onChangeTarget: (next: number, origin?: { x: number; y: number }) => void;
  soundEnabled: boolean;
  syncDocumentTheme?: boolean;
  variant?: 'stage' | 'section';
  testIdPrefix?: string;
}

export const MatchstickMode: React.FC<MatchstickModeProps> = ({
  targetPhi,
  themeVersion = 0,
  onChangeTarget,
  soundEnabled,
  syncDocumentTheme = false,
  variant = 'section',
  testIdPrefix = 'matchstick',
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fxCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<MatchstickEngine | null>(null);
  const phaseLabelRef = useRef<HTMLSpanElement | null>(null);

  const [localLit, setLocalLit] = useState<boolean>(targetPhi >= 0.5);
  const localLitRef = useRef(localLit);
  localLitRef.current = localLit;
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

    const engine = createMatchstickEngine(canvas, fxCanvas, {
      initialLit: localLitRef.current,
      onPhaseChange: (label) => {
        if (phaseLabelRef.current && phaseLabelRef.current.textContent !== label) {
          phaseLabelRef.current.textContent = label;
        }
      },
      onAtmosphere: (litBlend) => {
        if (syncDocRef.current) {
          applyAtmosphereCssVars(document.documentElement, litBlend, litBlend > 0.5);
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
      if (desired !== localLitRef.current) {
        setLocalLit(desired);
        if (visibleRef.current) {
          engineRef.current?.setLit(desired);
        } else {
          engineRef.current?.snapLit(desired);
        }
      }
    }
  }, [targetPhi, themeVersion]);

  const handleToggle = useCallback((origin?: { x: number; y: number }) => {
    const nextLit = !localLitRef.current;
    setLocalLit(nextLit);
    engineRef.current?.setLit(nextLit);
    if (soundEnabledRef.current) {
      if (nextLit) acousticEngine.playMatchStrike();
      else acousticEngine.playMatchExtinguish();
    }
    onChangeTargetRef.current(nextLit ? 1 : 0, origin);
  }, []);

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const ny = clamp((e.clientY - rect.top) / Math.max(1, rect.height), 0, 1);
    engineRef.current?.setPointer(nx, ny, true);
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
          engineRef.current?.setPointer(0.5, 0.5, false);
        }}
        data-testid={`${testIdPrefix}-stage`}
        data-state={localLit ? 'lit' : 'unlit'}
        className={`relative w-full ${heightClass} cursor-pointer select-none overflow-hidden rounded-3xl transition-shadow duration-500 ${
          localLit
            ? 'shadow-[0_32px_84px_-20px_rgba(24,8,0,0.88)]'
            : 'shadow-[0_26px_70px_-24px_rgba(10,14,24,0.68)]'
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
          aria-checked={localLit}
          aria-label="Toggle matchstick flame light and dark mode"
          data-testid={`${testIdPrefix}-toggle`}
          onClick={(e) => handleToggle({ x: e.clientX, y: e.clientY })}
          className="absolute inset-0 h-full w-full cursor-pointer bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-inset"
        />

        <div className="pointer-events-none absolute right-6 bottom-5 left-6 flex items-center justify-between text-[11px] font-medium text-amber-100/65">
          <span ref={phaseLabelRef} className="font-mono-tabular tracking-[0.06em]">
            {localLit ? 'Ignited Flame' : 'Unlit Match'}
          </span>
          <span className="hidden sm:inline opacity-75">
            Click to strike &amp; extinguish · Hover for flame draft
          </span>
        </div>
      </div>

      <div className="mt-4 flex w-full flex-wrap items-center justify-between gap-3 px-1">
        <div className="atmo-fg-muted flex items-center gap-2 text-xs">
          <span>{localLit ? 'Lit mode' : 'Unlit mode'}</span>
          <span aria-hidden="true">·</span>
          <span>
            {localLit
              ? 'Dancing flame halo, ember head & rising bokeh sparks'
              : 'Diamond striker strip, crimson sulfur head & birchwood shaft'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid={`${testIdPrefix}-replay-btn`}
            onClick={() => {
              engineRef.current?.replay(localLitRef.current);
              if (soundEnabledRef.current) {
                if (localLitRef.current) acousticEngine.playMatchStrike();
                else acousticEngine.playMatchExtinguish();
              }
            }}
            className="atmo-border atmo-fg-secondary inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 opacity-85 transition-all duration-150 hover:opacity-100 active:scale-[0.97]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Replay Strike</span>
          </button>
          <button
            type="button"
            data-testid={`${testIdPrefix}-switch-btn`}
            onClick={(e) => handleToggle({ x: e.clientX, y: e.clientY })}
            className="atmo-btn-active rounded-lg px-4 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-all duration-150 hover:opacity-92 active:scale-[0.97]"
          >
            {localLit ? 'Extinguish Match' : 'Strike Match'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default MatchstickMode;

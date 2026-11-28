import React, { useEffect, useId, useRef, useState } from 'react';
import { Bookmark, Sun, Moon } from 'lucide-react';
import { applyAtmosphereCssVars, clamp, smootherstep } from '../engine/spring';
import { acousticEngine } from '../engine/sound';

interface ModeProps {
  targetPhi: number;
  onChangeTarget: (next: number) => void;
  soundEnabled: boolean;
}

const ESSAYS = [
  {
    id: 'dusk',
    title: 'The colour of dusk',
    meta: 'Design · 6 min',
    accent: '#D87556',
    dots: [1, 1, 0, 1, 1, 1, 1, 0, 1],
  },
  {
    id: 'glass',
    title: 'Why glass bends light',
    meta: 'Physics · 9 min',
    accent: '#4F8AE8',
    dots: [0, 1, 0, 1, 1, 1, 0, 1, 0],
  },
  {
    id: 'pixel',
    title: 'Notes on pixel fonts',
    meta: 'Type · 7 min',
    accent: '#C99B3B',
    dots: [1, 1, 1, 0, 1, 0, 0, 1, 0],
  },
  {
    id: 'stars',
    title: 'A field guide to stars',
    meta: 'Sky · 10 min',
    accent: '#7D63DB',
    dots: [1, 0, 1, 0, 1, 0, 1, 0, 1],
  },
];

interface ReadingLayerProps {
  theme: 'light' | 'dark';
  bookmarked: Record<string, boolean>;
  interactive?: boolean;
  onToggleBookmark?: (id: string) => void;
}

const ReadingListLayer: React.FC<ReadingLayerProps> = ({
  theme,
  bookmarked,
  interactive = false,
  onToggleBookmark,
}) => {
  const isDark = theme === 'dark';

  return (
    <div
      className={`h-full w-full p-6 sm:p-10 ${
        isDark
          ? 'bg-[#10121A] text-slate-100'
          : 'bg-[#EBEAE5] text-stone-900'
      }`}
    >
      <div className="mx-auto max-w-3xl">
        {/* Top Header + Reserved Slot for Persistent Non-Blinking Switch */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-editorial text-2xl font-medium tracking-tight sm:text-3xl">
              Tonight&apos;s reading
            </h2>
            <p className={`mt-1.5 text-sm ${isDark ? 'text-slate-400' : 'text-stone-500'}`}>
              4 essays · 32 min · saved for later
            </p>
          </div>

          <div aria-hidden="true" className="h-12 w-24 shrink-0" />
        </div>

        {/* Essay Cards */}
        <div className="mt-8 space-y-3.5">
          {ESSAYS.map((essay) => {
            const saved = !!bookmarked[essay.id];
            return (
              <div
                key={essay.id}
                className={`flex items-center justify-between gap-4 rounded-2xl border p-4 sm:p-5 ${
                  isDark
                    ? 'border-white/8 bg-[#181B27]'
                    : 'border-black/8 bg-white/90 shadow-sm'
                }`}
              >
                <div className="flex items-center gap-4">
                  <div
                    style={{ backgroundColor: essay.accent }}
                    className="grid h-12 w-12 shrink-0 grid-cols-3 gap-1 rounded-xl p-2.5"
                  >
                    {essay.dots.map((on, i) => (
                      <span
                        key={i}
                        className={`rounded-full bg-white ${on ? 'opacity-90' : 'opacity-20'}`}
                      />
                    ))}
                  </div>

                  <div>
                    <h3 className="text-base font-semibold tracking-tight">{essay.title}</h3>
                    <p className={`mt-0.5 text-xs ${isDark ? 'text-slate-400' : 'text-stone-500'}`}>
                      {essay.meta}
                    </p>
                  </div>
                </div>

                {interactive ? (
                  <button
                    type="button"
                    onClick={() => onToggleBookmark?.(essay.id)}
                    aria-label={`${saved ? 'Remove bookmark for' : 'Bookmark'} ${essay.title}`}
                    aria-pressed={saved}
                    className={`flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors ${
                      saved
                        ? isDark
                          ? 'text-indigo-400'
                          : 'text-amber-500'
                        : isDark
                          ? 'text-slate-500 hover:text-slate-300'
                          : 'text-stone-400 hover:text-stone-700'
                    }`}
                  >
                    <Bookmark className={`h-4 w-4 ${saved ? 'fill-current' : ''}`} />
                  </button>
                ) : (
                  <div
                    aria-hidden="true"
                    className={`flex h-9 w-9 shrink-0 items-center justify-center ${
                      saved
                        ? isDark
                          ? 'text-indigo-400'
                          : 'text-amber-500'
                        : isDark
                          ? 'text-slate-500'
                          : 'text-stone-400'
                    }`}
                  >
                    <Bookmark className={`h-4 w-4 ${saved ? 'fill-current' : ''}`} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export const LiquidInkMode: React.FC<ModeProps> = ({
  targetPhi,
  onChangeTarget,
  soundEnabled,
}) => {
  const clipId = useId().replace(/:/g, '');
  const stageRef = useRef<HTMLDivElement | null>(null);
  const switchBtnRef = useRef<HTMLButtonElement | null>(null);
  const clipPathRef = useRef<SVGPathElement | null>(null);
  const rimCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const isTargetDark = targetPhi >= 0.5;
  const [baseTheme, setBaseTheme] = useState<'light' | 'dark'>(isTargetDark ? 'dark' : 'light');
  const [incomingTheme, setIncomingTheme] = useState<'light' | 'dark' | null>(null);
  const [bookmarked, setBookmarked] = useState<Record<string, boolean>>({
    dusk: false,
    glass: true,
    pixel: false,
    stars: false,
  });

  const waveRef = useRef({
    active: false,
    toDark: isTargetDark,
    startTime: 0,
    seed: 1,
    ox: 820,
    oy: 64,
  });

  const prevDarkRef = useRef(isTargetDark);

  useEffect(() => {
    const nextDark = targetPhi >= 0.5;
    if (nextDark === prevDarkRef.current) {
      applyAtmosphereCssVars(document.documentElement, nextDark ? 1 : 0, true);
      document.documentElement.classList.toggle('dark', nextDark);
      return;
    }

    prevDarkRef.current = nextDark;

    // Measure exact live origin from the switch thumb
    let ox = 820;
    let oy = 64;
    if (stageRef.current && switchBtnRef.current) {
      const sRect = stageRef.current.getBoundingClientRect();
      const bRect = switchBtnRef.current.getBoundingClientRect();
      ox = bRect.left - sRect.left + bRect.width * (nextDark ? 0.28 : 0.72);
      oy = bRect.top - sRect.top + bRect.height * 0.5;
    }

    setIncomingTheme(nextDark ? 'dark' : 'light');
    waveRef.current = {
      active: true,
      toDark: nextDark,
      startTime: performance.now(),
      seed: Math.random() * 10,
      ox,
      oy,
    };
  }, [targetPhi]);

  // 60fps Organic Multi-Harmonic Viscous Ink Wavefront + Glossy Meniscus Rim
  useEffect(() => {
    let rafId = 0;

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const wave = waveRef.current;
      const stage = stageRef.current;
      const pathEl = clipPathRef.current;
      const canvas = rimCanvasRef.current;

      if (!wave.active || !stage || !canvas) return;

      const sw = stage.clientWidth || 1000;
      const sh = stage.clientHeight || 560;
      const elapsed = Math.max(0, (now - wave.startTime) / 1000);
      const duration = 1.08;
      const rawP = clamp(elapsed / duration, 0, 1);
      const p = smootherstep(rawP);

      const outerPhi = wave.toDark ? p : 1 - p;
      const tokens = applyAtmosphereCssVars(document.documentElement, outerPhi, true);
      document.documentElement.classList.toggle('dark', tokens.isDark);

      const ox = wave.ox;
      const oy = wave.oy;
      const maxR = Math.hypot(sw, sh) * 1.18;
      const baseR = p * maxR;

      // Multi-harmonic organic fluid perturbation (silky 80-point spline)
      const wobbleAmp = Math.sin(rawP * Math.PI) * Math.min(68, baseR * 0.17 + 16);
      const steps = 80;
      const pts: Array<[number, number]> = [];

      for (let i = 0; i < steps; i++) {
        const theta = (i / steps) * Math.PI * 2;
        const harmonic =
          Math.sin(theta * 3 + wave.seed + elapsed * 2.2) * 0.44 +
          Math.sin(theta * 5 - wave.seed * 1.35 - elapsed * 2.9) * 0.31 +
          Math.cos(theta * 8 + elapsed * 1.65) * 0.17 +
          Math.sin(theta * 11 - elapsed * 2.1) * 0.08;
        const r = Math.max(0, baseR + harmonic * wobbleAmp);
        pts.push([ox + Math.cos(theta) * r, oy + Math.sin(theta) * r]);
      }

      let d = '';
      for (let i = 0; i < steps; i++) {
        const curr = pts[i];
        const next = pts[(i + 1) % steps];
        const midX = (curr[0] + next[0]) / 2;
        const midY = (curr[1] + next[1]) / 2;
        if (i === 0) {
          const prev = pts[steps - 1];
          d += `M ${((prev[0] + curr[0]) / 2).toFixed(1)} ${((prev[1] + curr[1]) / 2).toFixed(1)} `;
        }
        d += `Q ${curr[0].toFixed(1)} ${curr[1].toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)} `;
      }
      d += 'Z';

      if (pathEl) {
        pathEl.setAttribute('d', d);
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const tw = Math.round(sw * dpr);
      const th = Math.round(sh * dpr);
      if (canvas.width !== tw || canvas.height !== th) {
        canvas.width = tw;
        canvas.height = th;
      }
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, sw, sh);

        const rimFade = Math.sin(rawP * Math.PI);
        if (rimFade > 0.02) {
          ctx.save();
          ctx.beginPath();
          for (let i = 0; i < steps; i++) {
            const curr = pts[i];
            const next = pts[(i + 1) % steps];
            const midX = (curr[0] + next[0]) / 2;
            const midY = (curr[1] + next[1]) / 2;
            if (i === 0) {
              const prev = pts[steps - 1];
              ctx.moveTo((prev[0] + curr[0]) / 2, (prev[1] + curr[1]) / 2);
            }
            ctx.quadraticCurveTo(curr[0], curr[1], midX, midY);
          }
          ctx.closePath();

          // Soft viscous shadow outer collar
          ctx.strokeStyle = wave.toDark
            ? `rgba(116, 152, 255, ${(0.36 * rimFade).toFixed(2)})`
            : `rgba(245, 178, 68, ${(0.46 * rimFade).toFixed(2)})`;
          ctx.lineWidth = 11;
          ctx.stroke();

          // Crisp glossy liquid meniscus specular catchlight
          ctx.strokeStyle = wave.toDark
            ? `rgba(226, 238, 255, ${(0.82 * rimFade).toFixed(2)})`
            : `rgba(255, 250, 232, ${(0.88 * rimFade).toFixed(2)})`;
          ctx.lineWidth = 2.2;
          ctx.stroke();

          // Surface-tension detached droplets with tiny white specular highlights
          for (let j = 0; j < 28; j++) {
            const idx = (j * 3 + 1) % steps;
            const [bx, by] = pts[idx];
            const theta = (idx / steps) * Math.PI * 2;
            const radialDrift = ((j % 5) - 2) * 14 * rimFade;
            const dx = bx + Math.cos(theta) * radialDrift;
            const dy = by + Math.sin(theta) * radialDrift;
            const dropR = Math.max(1.2, 1.8 + (j % 4) * 1.25);

            ctx.beginPath();
            ctx.arc(dx, dy, dropR, 0, Math.PI * 2);
            ctx.fillStyle = wave.toDark
              ? `rgba(24, 30, 52, ${(0.84 * rimFade).toFixed(2)})`
              : `rgba(255, 244, 218, ${(0.92 * rimFade).toFixed(2)})`;
            ctx.fill();
            ctx.strokeStyle = wave.toDark
              ? `rgba(176, 204, 255, ${(0.62 * rimFade).toFixed(2)})`
              : `rgba(255, 178, 62, ${(0.62 * rimFade).toFixed(2)})`;
            ctx.lineWidth = 1;
            ctx.stroke();

            // Tiny specular highlight dot inside larger droplets
            if (dropR > 2.8) {
              ctx.beginPath();
              ctx.arc(dx - dropR * 0.3, dy - dropR * 0.3, dropR * 0.28, 0, Math.PI * 2);
              ctx.fillStyle = `rgba(255,255,255,${(0.75 * rimFade).toFixed(2)})`;
              ctx.fill();
            }
          }

          ctx.restore();
        }
      }

      if (rawP >= 1) {
        wave.active = false;
        if (ctx) ctx.clearRect(0, 0, sw, sh);
        setBaseTheme(wave.toDark ? 'dark' : 'light');
        setIncomingTheme(null);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const handleToggle = () => {
    const next = targetPhi >= 0.5 ? 0 : 1;
    if (soundEnabled) acousticEngine.playDetent(next >= 0.5);
    onChangeTarget(next);
  };

  return (
    <div
      ref={stageRef}
      className="relative min-h-[560px] w-full overflow-hidden rounded-3xl border atmo-border shadow-xl"
    >
      <div className="relative z-10 h-full w-full">
        <ReadingListLayer
          theme={baseTheme}
          bookmarked={bookmarked}
          interactive
          onToggleBookmark={(id) => setBookmarked((prev) => ({ ...prev, [id]: !prev[id] }))}
        />
      </div>

      {incomingTheme && (
        <>
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full"
            width="100%"
            height="100%"
          >
            <defs>
              <clipPath id={`liquid-clip-${clipId}`}>
                <path ref={clipPathRef} d="M 0 0 Z" />
              </clipPath>
            </defs>
          </svg>

          <div
            style={{
              clipPath: `url(#liquid-clip-${clipId})`,
              WebkitClipPath: `url(#liquid-clip-${clipId})`,
            }}
            className="pointer-events-none absolute inset-0 z-20"
          >
            <ReadingListLayer theme={incomingTheme} bookmarked={bookmarked} />
          </div>
        </>
      )}

      <canvas
        ref={rimCanvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-30 h-full w-full"
      />

      {/* Unified Persistent Liquid Ink Switch Overlay (zero blink on wave completion!) */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-40 p-6 sm:p-10">
        <div className="mx-auto flex max-w-3xl justify-end">
          <button
            ref={switchBtnRef}
            type="button"
            role="switch"
            aria-checked={isTargetDark}
            aria-label="Trigger organic liquid ink light and dark reveal"
            data-testid="liquid-ink-switch"
            onClick={handleToggle}
            style={{
              transition: 'background-color 420ms ease, border-color 420ms ease, box-shadow 420ms ease',
            }}
            className={`pointer-events-auto relative flex h-12 w-24 shrink-0 cursor-pointer items-center rounded-full border p-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
              isTargetDark
                ? 'border-indigo-400/40 bg-[#171A26] shadow-[inset_0_2px_10px_rgba(0,0,0,0.85),0_0_22px_rgba(129,140,248,0.28)]'
                : 'border-black/12 bg-[#DFDDD6] shadow-[inset_0_2px_8px_rgba(0,0,0,0.12)]'
            }`}
          >
            <span
              style={{
                transform: isTargetDark ? 'translate3d(0px, 0, 0)' : 'translate3d(44px, 0, 0)',
                transition: 'transform 460ms cubic-bezier(0.22, 1.15, 0.36, 1), background 420ms ease, box-shadow 420ms ease',
              }}
              className={`relative flex h-9 w-9 items-center justify-center rounded-full ${
                isTargetDark
                  ? 'bg-gradient-to-br from-slate-700 to-slate-900 text-indigo-200 shadow-[0_0_16px_rgba(148,178,255,0.7)]'
                  : 'bg-gradient-to-br from-white to-amber-50 text-amber-600 shadow-[0_2px_12px_rgba(245,158,11,0.48)]'
              }`}
            >
              <Moon
                style={{
                  transition: 'transform 400ms ease, opacity 260ms ease',
                  transform: isTargetDark ? 'rotate(0deg) scale(1)' : 'rotate(-90deg) scale(0.45)',
                  opacity: isTargetDark ? 1 : 0,
                }}
                className="absolute h-4 w-4"
              />
              <Sun
                style={{
                  transition: 'transform 400ms ease, opacity 260ms ease',
                  transform: isTargetDark ? 'rotate(90deg) scale(0.45)' : 'rotate(0deg) scale(1)',
                  opacity: isTargetDark ? 0 : 1,
                }}
                className="absolute h-4 w-4"
              />
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

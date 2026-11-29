import React, { useEffect, useId, useRef, useState } from 'react';
import { Bookmark, Sun, Moon, Contrast } from 'lucide-react';
import {
  applyAtmosphereCssVars,
  clamp,
  lerp,
  phiToThemeRegime,
  resolveToggleNextPhi,
  smootherstep,
  ThemeRegime,
} from '../engine/spring';
import { acousticEngine } from '../engine/sound';

interface ModeProps {
  targetPhi: number;
  themeVersion?: number;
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
  theme: ThemeRegime;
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
  const isGray = theme === 'gray';

  const bgClass = isDark
    ? 'bg-[#10121A] text-slate-100'
    : isGray
      ? 'bg-[#2C2F39] text-[#F1EFE9]'
      : 'bg-[#EBEAE5] text-stone-900';

  const mutedClass = isDark
    ? 'text-slate-400'
    : isGray
      ? 'text-[#B5B8C4]'
      : 'text-stone-500';

  const cardClass = isDark
    ? 'border-white/8 bg-[#181B27]'
    : isGray
      ? 'border-white/12 bg-[#373B47]/95 shadow-sm'
      : 'border-black/8 bg-white/90 shadow-sm';

  const savedClass = isDark
    ? 'text-indigo-400'
    : isGray
      ? 'text-[#DFC29B]'
      : 'text-amber-500';

  const unsavedClass = isDark
    ? 'text-slate-500 hover:text-slate-300'
    : isGray
      ? 'text-slate-400 hover:text-slate-200'
      : 'text-stone-400 hover:text-stone-700';

  return (
    <div className={`h-full w-full p-6 sm:p-10 ${bgClass}`}>
      <div className="mx-auto max-w-3xl">
        {/* Top Header + Reserved Slot for Persistent Non-Blinking Switch */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-editorial text-2xl font-medium tracking-tight sm:text-3xl">
              Tonight&apos;s reading
            </h2>
            <p className={`mt-1.5 text-sm ${mutedClass}`}>
              4 essays · 32 min · {isGray ? 'titanium paper' : isDark ? 'nocturnal ink' : 'warm daylight'}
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
                className={`flex items-center justify-between gap-4 rounded-2xl border p-4 sm:p-5 ${cardClass}`}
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
                    <p className={`mt-0.5 text-xs ${mutedClass}`}>{essay.meta}</p>
                  </div>
                </div>

                {interactive ? (
                  <button
                    type="button"
                    onClick={() => onToggleBookmark?.(essay.id)}
                    aria-label={`${saved ? 'Remove bookmark for' : 'Bookmark'} ${essay.title}`}
                    aria-pressed={saved}
                    className={`flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors ${
                      saved ? savedClass : unsavedClass
                    }`}
                  >
                    <Bookmark className={`h-4 w-4 ${saved ? 'fill-current' : ''}`} />
                  </button>
                ) : (
                  <div
                    aria-hidden="true"
                    className={`flex h-9 w-9 shrink-0 items-center justify-center ${
                      saved ? savedClass : unsavedClass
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

function regimeToPhi(regime: ThemeRegime): number {
  return regime === 'light' ? 0 : regime === 'dark' ? 1 : 0.5;
}

export const LiquidInkMode: React.FC<ModeProps> = ({
  targetPhi,
  themeVersion = 0,
  onChangeTarget,
  soundEnabled,
}) => {
  const clipId = useId().replace(/:/g, '');
  const stageRef = useRef<HTMLDivElement | null>(null);
  const switchBtnRef = useRef<HTMLButtonElement | null>(null);
  const pulseRef = useRef<HTMLSpanElement | null>(null);
  const clipPathRef = useRef<SVGPathElement | null>(null);
  const rimCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const targetTheme: ThemeRegime = phiToThemeRegime(targetPhi);
  const [baseTheme, setBaseTheme] = useState<ThemeRegime>(targetTheme);
  const [incomingTheme, setIncomingTheme] = useState<ThemeRegime | null>(null);
  const [bookmarked, setBookmarked] = useState<Record<string, boolean>>({
    dusk: false,
    glass: true,
    pixel: false,
    stars: false,
  });

  const waveRef = useRef({
    active: false,
    toTheme: targetTheme,
    fromPhi: targetPhi,
    toPhi: targetPhi,
    currentPhi: targetPhi,
    startTime: 0,
    seed: 1,
    ox: 820,
    oy: 64,
  });

  const prevThemeRef = useRef<ThemeRegime>(targetTheme);
  const incomingThemeRef = useRef<ThemeRegime | null>(null);

  const fireSwitchPulse = (regime: ThemeRegime) => {
    const el = pulseRef.current;
    if (!el) return;
    const color =
      regime === 'dark'
        ? 'rgba(129, 156, 255, 0.7)'
        : regime === 'gray'
          ? 'rgba(218, 194, 158, 0.72)'
          : 'rgba(245, 179, 66, 0.75)';
    el.style.borderColor = color;
    el.style.boxShadow = `0 0 22px ${color}`;
    el.animate(
      [
        { opacity: 0.92, transform: 'scale(0.92)' },
        { opacity: 0, transform: 'scale(1.42)' },
      ],
      { duration: 520, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
    );
  };

  useEffect(() => {
    const nextTheme = phiToThemeRegime(targetPhi);
    const nextPhi = clamp(targetPhi, 0, 1);

    if (nextTheme === prevThemeRef.current && !waveRef.current.active) {
      waveRef.current.currentPhi = nextPhi;
      const tokens = applyAtmosphereCssVars(document.documentElement, nextPhi, true);
      document.documentElement.classList.toggle('dark', tokens.isDark);
      return;
    }

    // If re-toggled mid-wave, promote the currently expanding layer to base so there is zero blink
    if (waveRef.current.active && incomingThemeRef.current && incomingThemeRef.current !== nextTheme) {
      setBaseTheme(incomingThemeRef.current);
    }

    const fromPhi = waveRef.current.active ? waveRef.current.currentPhi : regimeToPhi(prevThemeRef.current);
    prevThemeRef.current = nextTheme;
    incomingThemeRef.current = nextTheme;

    // Measure exact live origin from the switch thumb
    let ox = 820;
    let oy = 64;
    if (stageRef.current && switchBtnRef.current) {
      const sRect = stageRef.current.getBoundingClientRect();
      const bRect = switchBtnRef.current.getBoundingClientRect();
      const thumbBias = nextTheme === 'dark' ? 0.25 : nextTheme === 'gray' ? 0.5 : 0.75;
      ox = bRect.left - sRect.left + bRect.width * thumbBias;
      oy = bRect.top - sRect.top + bRect.height * 0.5;
    }

    fireSwitchPulse(nextTheme);
    setIncomingTheme(nextTheme);
    waveRef.current = {
      active: true,
      toTheme: nextTheme,
      fromPhi,
      toPhi: nextPhi,
      currentPhi: fromPhi,
      startTime: performance.now(),
      seed: Math.random() * 10,
      ox,
      oy,
    };
  }, [targetPhi, themeVersion]);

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
      const duration = 1.06;
      const rawP = clamp(elapsed / duration, 0, 1);
      const p = smootherstep(rawP);

      const outerPhi = lerp(wave.fromPhi, wave.toPhi, p);
      wave.currentPhi = outerPhi;
      const tokens = applyAtmosphereCssVars(document.documentElement, outerPhi, true);
      document.documentElement.classList.toggle('dark', tokens.isDark);

      const ox = wave.ox;
      const oy = wave.oy;
      const maxR = Math.hypot(sw, sh) * 1.18;
      const baseR = p * maxR;

      // Multi-harmonic organic fluid perturbation (silky 80-point spline)
      const wobbleAmp = Math.sin(rawP * Math.PI) * Math.min(72, baseR * 0.17 + 16);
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
          const isToDark = wave.toTheme === 'dark';
          const isToGray = wave.toTheme === 'gray';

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
          ctx.strokeStyle = isToDark
            ? `rgba(116, 152, 255, ${(0.38 * rimFade).toFixed(2)})`
            : isToGray
              ? `rgba(218, 194, 158, ${(0.44 * rimFade).toFixed(2)})`
              : `rgba(245, 178, 68, ${(0.48 * rimFade).toFixed(2)})`;
          ctx.lineWidth = 11.5;
          ctx.stroke();

          // Crisp glossy liquid meniscus specular catchlight
          ctx.strokeStyle = isToDark
            ? `rgba(226, 238, 255, ${(0.84 * rimFade).toFixed(2)})`
            : isToGray
              ? `rgba(246, 240, 228, ${(0.86 * rimFade).toFixed(2)})`
              : `rgba(255, 250, 232, ${(0.9 * rimFade).toFixed(2)})`;
          ctx.lineWidth = 2.3;
          ctx.stroke();

          // Surface-tension detached droplets with tiny white specular highlights
          for (let j = 0; j < 30; j++) {
            const idx = (j * 3 + 1) % steps;
            const [bx, by] = pts[idx];
            const theta = (idx / steps) * Math.PI * 2;
            const radialDrift = ((j % 5) - 2) * 14 * rimFade;
            const dx = bx + Math.cos(theta) * radialDrift;
            const dy = by + Math.sin(theta) * radialDrift;
            const dropR = Math.max(1.2, 1.8 + (j % 4) * 1.25);

            ctx.beginPath();
            ctx.arc(dx, dy, dropR, 0, Math.PI * 2);
            ctx.fillStyle = isToDark
              ? `rgba(24, 30, 52, ${(0.86 * rimFade).toFixed(2)})`
              : isToGray
                ? `rgba(58, 62, 74, ${(0.88 * rimFade).toFixed(2)})`
                : `rgba(255, 244, 218, ${(0.92 * rimFade).toFixed(2)})`;
            ctx.fill();
            ctx.strokeStyle = isToDark
              ? `rgba(176, 204, 255, ${(0.64 * rimFade).toFixed(2)})`
              : isToGray
                ? `rgba(224, 202, 168, ${(0.66 * rimFade).toFixed(2)})`
                : `rgba(255, 178, 62, ${(0.64 * rimFade).toFixed(2)})`;
            ctx.lineWidth = 1;
            ctx.stroke();

            if (dropR > 2.8) {
              ctx.beginPath();
              ctx.arc(dx - dropR * 0.3, dy - dropR * 0.3, dropR * 0.28, 0, Math.PI * 2);
              ctx.fillStyle = `rgba(255,255,255,${(0.78 * rimFade).toFixed(2)})`;
              ctx.fill();
            }
          }

          ctx.restore();
        }
      }

      if (rawP >= 1) {
        wave.active = false;
        if (ctx) ctx.clearRect(0, 0, sw, sh);
        incomingThemeRef.current = null;
        setBaseTheme(wave.toTheme);
        setIncomingTheme(null);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const handleToggle = () => {
    const next = resolveToggleNextPhi(targetPhi);
    if (soundEnabled) acousticEngine.playDetent(next >= 0.5);
    onChangeTarget(next);
  };

  const thumbOffsetPx = targetTheme === 'dark' ? 0 : targetTheme === 'gray' ? 22 : 44;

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

      {/* Unified Persistent Liquid Ink Switch Overlay (3-regime accurate + expanding ink halo!) */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-40 p-6 sm:p-10">
        <div className="mx-auto flex max-w-3xl justify-end">
          <button
            ref={switchBtnRef}
            type="button"
            role="switch"
            aria-checked={targetTheme === 'dark'}
            aria-label="Trigger organic liquid ink light, gray, and dark reveal"
            data-testid="liquid-ink-switch"
            onClick={handleToggle}
            style={{
              transition: 'background-color 420ms ease, border-color 420ms ease, box-shadow 420ms ease, transform 180ms ease',
            }}
            className={`pointer-events-auto relative flex h-12 w-24 shrink-0 cursor-pointer items-center rounded-full border p-1.5 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
              targetTheme === 'dark'
                ? 'border-indigo-400/45 bg-[#171A26] shadow-[inset_0_2px_10px_rgba(0,0,0,0.85),0_0_24px_rgba(129,140,248,0.32)]'
                : targetTheme === 'gray'
                  ? 'border-[#DFC29B]/45 bg-[#262934] shadow-[inset_0_2px_10px_rgba(0,0,0,0.55),0_0_22px_rgba(218,194,158,0.24)]'
                  : 'border-black/12 bg-[#DFDDD6] shadow-[inset_0_2px_8px_rgba(0,0,0,0.12),0_0_18px_rgba(245,178,68,0.18)]'
            }`}
          >
            <span
              ref={pulseRef}
              aria-hidden="true"
              className="pointer-events-none absolute -inset-1 rounded-full border-2 opacity-0"
            />
            <span
              style={{
                transform: `translate3d(${thumbOffsetPx}px, 0, 0)`,
                transition:
                  'transform 480ms cubic-bezier(0.22, 1.16, 0.36, 1), background 420ms ease, box-shadow 420ms ease',
              }}
              className={`relative flex h-9 w-9 items-center justify-center rounded-full ${
                targetTheme === 'dark'
                  ? 'bg-gradient-to-br from-slate-700 to-slate-900 text-indigo-200 shadow-[0_0_16px_rgba(148,178,255,0.72)]'
                  : targetTheme === 'gray'
                    ? 'bg-gradient-to-br from-[#646978] to-[#3B3F4C] text-[#F1DFC2] shadow-[0_0_14px_rgba(224,198,158,0.55)]'
                    : 'bg-gradient-to-br from-white to-amber-50 text-amber-600 shadow-[0_2px_12px_rgba(245,158,11,0.5)]'
              }`}
            >
              <Moon
                style={{
                  transition: 'transform 400ms ease, opacity 260ms ease',
                  transform: targetTheme === 'dark' ? 'rotate(0deg) scale(1)' : 'rotate(-90deg) scale(0.4)',
                  opacity: targetTheme === 'dark' ? 1 : 0,
                }}
                className="absolute h-4 w-4"
              />
              <Contrast
                style={{
                  transition: 'transform 400ms ease, opacity 260ms ease',
                  transform: targetTheme === 'gray' ? 'rotate(0deg) scale(1)' : 'rotate(-45deg) scale(0.4)',
                  opacity: targetTheme === 'gray' ? 1 : 0,
                }}
                className="absolute h-4 w-4"
              />
              <Sun
                style={{
                  transition: 'transform 400ms ease, opacity 260ms ease',
                  transform: targetTheme === 'light' ? 'rotate(0deg) scale(1)' : 'rotate(90deg) scale(0.4)',
                  opacity: targetTheme === 'light' ? 1 : 0,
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

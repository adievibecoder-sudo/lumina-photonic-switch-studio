import React, { useEffect, useId, useRef, useState } from 'react';
import { Home, Sun, Moon, Search, Sliders, Compass, Bookmark, Layers, Sparkles } from 'lucide-react';
import { applyAtmosphereCssVars, clamp, lerp, smootherstep } from '../engine/spring';
import { acousticEngine } from '../engine/sound';

interface ModeProps {
  targetPhi: number;
  onChangeTarget: (next: number) => void;
  soundEnabled: boolean;
}

type SwarmChoreography = 'spiral' | 'meteor' | 'vortex' | 'lightning' | 'prism' | 'supernova';
type WorkspaceTheme = 'light' | 'gray' | 'dark';

interface SwarmParticle {
  startX: number;
  startY: number;
  ctrl1X: number;
  ctrl1Y: number;
  ctrl2X: number;
  ctrl2Y: number;
  endX: number;
  endY: number;
  launchDelay: number;
  flightDur: number;
  maxRadius: number;
  size: number;
  hueShift: number;
  lobeAngle: number;
  lobeAngle2: number;
  seed: number;
  spinSpeed: number;
}

const CHART_BARS = [
  0.34, 0.44, 0.56, 0.68, 0.78, 0.86, 0.94, 0.98, 1.0, 0.97, 0.92, 0.85, 0.78, 0.68, 0.54, 0.42,
];

const ACTIVITY_ITEMS = [
  { name: 'Ana', action: 'Opened the north skylight louvers', time: '2m', color: '#E8633A' },
  { name: 'Noor', action: 'Calibrated studio colour temperature to 5,200 K', time: '9m', color: '#3E73E8' },
  { name: 'Ravi', action: 'Scheduled dusk twilight scene transition', time: '1h', color: '#38B35B' },
];

const CHOREOGRAPHY_OPTIONS: Array<{ id: SwarmChoreography; label: string }> = [
  { id: 'spiral', label: 'Spiral' },
  { id: 'meteor', label: 'Meteor' },
  { id: 'vortex', label: 'Vortex' },
  { id: 'lightning', label: 'Tesla Arc' },
  { id: 'prism', label: 'Prism Shards' },
  { id: 'supernova', label: 'Supernova' },
];

const PRISM_SPECTRUM = [
  '251, 113, 133', // rose-crimson
  '251, 191, 36',  // solar gold
  '52, 211, 153',  // emerald
  '56, 189, 248',  // cyan-sky
  '167, 139, 250', // electric violet
];

const SUPERNOVA_PALETTE_DARK = [
  '103, 232, 249', // ionized cyan
  '251, 191, 36',  // solar core gold
  '244, 114, 182', // hydrogen-alpha rose
  '167, 139, 250', // nebula violet
  '56, 189, 248',  // relativistic blue
];

const SUPERNOVA_PALETTE_LIGHT = [
  '249, 115, 22',  // solar flare orange
  '245, 158, 11',  // corona gold
  '236, 72, 153',  // prominence magenta
  '14, 165, 233',  // shockfront azure
  '139, 92, 246',  // spectral violet
];

function phiToWorkspaceTheme(phi: number): WorkspaceTheme {
  if (phi < 0.28) return 'light';
  if (phi > 0.72) return 'dark';
  return 'gray';
}

function themeToPhi(theme: WorkspaceTheme): number {
  return theme === 'light' ? 0 : theme === 'gray' ? 0.5 : 1;
}

interface WorkspaceLayerProps {
  theme: WorkspaceTheme;
  interactive?: boolean;
  choreography: SwarmChoreography;
  onSelectChoreography?: (c: SwarmChoreography) => void;
}

const LumenWorkspaceLayer: React.FC<WorkspaceLayerProps> = ({
  theme,
  interactive = false,
  choreography,
  onSelectChoreography,
}) => {
  const isDark = theme === 'dark';
  const isGray = theme === 'gray';

  const bgClass = isDark
    ? 'bg-[#0C0F1A] text-slate-100'
    : isGray
      ? 'bg-[#363B46] text-[#F8F7F3]'
      : 'bg-[#EEEEE9] text-stone-900';

  const cardClass = isDark
    ? 'border-white/10 bg-[#131726]'
    : isGray
      ? 'border-white/14 bg-[#454B59] shadow-md'
      : 'border-black/8 bg-white/95 shadow-sm';

  const mutedText = isDark
    ? 'text-slate-400'
    : isGray
      ? 'text-[#CED4E0]'
      : 'text-stone-500';

  return (
    <div className={`h-full w-full p-5 sm:p-7 ${bgClass}`}>
      {/* Top App Bar inside Lumen Workspace */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 shrink-0">
          <span
            className={`h-5 w-5 rounded-full ${
              isDark
                ? 'bg-gradient-to-tr from-indigo-500 to-cyan-300 shadow-[0_0_16px_rgba(129,140,248,0.8)]'
                : isGray
                  ? 'bg-gradient-to-tr from-amber-300 to-slate-200 shadow-[0_0_14px_rgba(245,202,126,0.55)]'
                  : 'bg-gradient-to-tr from-amber-500 to-yellow-300 shadow-[0_0_14px_rgba(245,158,11,0.6)]'
            }`}
          />
          <span className="text-base font-semibold tracking-tight">Lumen Studio</span>
        </div>

        <div
          className={`hidden max-w-[205px] flex-1 items-center gap-2 rounded-full border px-3 py-1.5 text-xs xl:flex ${
            isDark
              ? 'border-white/10 bg-[#151929] text-slate-400'
              : isGray
                ? 'border-white/15 bg-[#3F4552] text-slate-300'
                : 'border-black/10 bg-white/75 text-stone-500'
          }`}
        >
          <Search className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Search scenes or logs...</span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* 6-Pattern Choreography Selector (Spiral, Meteor, Vortex, Tesla Arc, Prism Shards, Supernova) */}
          <div
            role="group"
            aria-label="Repaint swarm choreography"
            className={`inline-flex flex-wrap items-center gap-0.5 rounded-xl border p-0.5 text-[11px] font-medium ${
              isDark
                ? 'border-white/10 bg-[#151929]'
                : isGray
                  ? 'border-white/16 bg-[#2F343E]'
                  : 'border-black/10 bg-black/[0.04]'
            }`}
          >
            {CHOREOGRAPHY_OPTIONS.map((pat) => {
              const active = choreography === pat.id;
              return (
                <button
                  key={pat.id}
                  type="button"
                  disabled={!interactive}
                  data-testid={interactive ? `swarm-pattern-${pat.id}` : undefined}
                  onClick={() => onSelectChoreography?.(pat.id)}
                  className={`rounded-lg px-2 py-1 whitespace-nowrap shrink-0 transition-all duration-200 ${
                    active
                      ? pat.id === 'supernova'
                        ? isDark
                          ? 'bg-gradient-to-r from-cyan-300 via-indigo-300 to-fuchsia-300 text-slate-950 shadow-[0_0_12px_rgba(103,232,249,0.5)]'
                          : isGray
                            ? 'bg-gradient-to-r from-[#FCE1A6] to-[#F5CA7E] text-slate-950 shadow-[0_0_12px_rgba(245,202,126,0.45)]'
                            : 'bg-gradient-to-r from-stone-900 via-indigo-950 to-stone-900 text-amber-200 shadow-sm'
                        : isDark
                          ? 'bg-indigo-400 text-slate-950'
                          : isGray
                            ? 'bg-[#F5CA7E] text-slate-950'
                            : 'bg-stone-900 text-white'
                      : 'opacity-70 hover:opacity-100'
                  }`}
                >
                  {pat.label}
                </button>
              );
            })}
          </div>

          {/* Exact-size spacer reserved for the unified persistent switch overlay (zero blink!) */}
          <div aria-hidden="true" className="h-11 w-[88px] shrink-0" />
        </div>
      </div>

      {/* Main Workspace Grid */}
      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left Compact Icon Rail */}
        <div className="hidden flex-col gap-3 lg:col-span-1 lg:flex">
          {[Home, Sliders, Compass, Bookmark, Layers].map((Icon, idx) => (
            <div
              key={idx}
              className={`flex h-11 w-11 items-center justify-center rounded-xl border ${
                idx === 0
                  ? isDark
                    ? 'border-indigo-400/40 bg-indigo-500/25 text-indigo-200 shadow-[0_0_16px_rgba(99,102,241,0.28)]'
                    : isGray
                      ? 'border-amber-200/45 bg-[#F5CA7E]/20 text-[#F5CA7E]'
                      : 'border-amber-400/50 bg-amber-500 text-white shadow-sm'
                  : isDark
                    ? 'border-white/8 bg-[#141826] text-slate-400'
                    : isGray
                      ? 'border-white/12 bg-[#454B59] text-slate-200'
                      : 'border-black/8 bg-white/85 text-stone-500'
              }`}
            >
              <Icon className="h-4 w-4" />
            </div>
          ))}
        </div>

        {/* Center Daylight Bar Chart */}
        <div className={`rounded-2xl border p-5 lg:col-span-7 ${cardClass}`}>
          <div className="flex items-start justify-between">
            <div>
              <h3 className="text-base font-semibold">Daylight Harvest</h3>
              <p className={`text-xs ${mutedText}`}>
                last 24 hours · 6 kinetic repaint engines
              </p>
            </div>
            <span
              className={`font-mono-tabular text-xs font-semibold ${
                isDark ? 'text-cyan-300' : isGray ? 'text-[#F5CA7E]' : 'text-amber-600'
              }`}
            >
              +14.8%
            </span>
          </div>

          <div className="mt-6 flex h-44 items-end gap-2">
            {CHART_BARS.map((h, i) => (
              <div
                key={i}
                style={{ height: `${Math.round(h * 100)}%` }}
                className={`flex-1 rounded-t-md ${
                  isDark
                    ? 'bg-gradient-to-t from-indigo-950 via-indigo-500 to-cyan-300'
                    : isGray
                      ? 'bg-gradient-to-t from-[#5C6475] via-[#C9B38C] to-[#F5CA7E]'
                      : 'bg-gradient-to-t from-amber-100 via-amber-400 to-orange-500'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Right Side Metrics: Sunrise + Lux */}
        <div className="flex flex-col gap-4 lg:col-span-4">
          <div className={`flex flex-1 items-center justify-between rounded-2xl border p-5 ${cardClass}`}>
            <div>
              <p className={`text-xs ${mutedText}`}>Sunrise</p>
              <p className="font-mono-tabular mt-1 text-2xl font-semibold">06:12</p>
            </div>
            <svg viewBox="0 0 64 36" className="h-9 w-16" aria-hidden="true">
              <line
                x1="4"
                y1="30"
                x2="60"
                y2="30"
                stroke={isDark ? '#475569' : isGray ? '#94A3B8' : '#D6D3D1'}
                strokeWidth="2"
              />
              <path
                d="M 14 30 A 18 18 0 0 1 50 30"
                fill="none"
                stroke={isDark ? '#67E8F9' : isGray ? '#F5CA7E' : '#F59E0B'}
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            </svg>
          </div>

          <div className={`flex flex-1 items-center justify-between rounded-2xl border p-5 ${cardClass}`}>
            <div>
              <p className={`text-xs ${mutedText}`}>Peak Lux</p>
              <p className="font-mono-tabular mt-1 text-2xl font-semibold">84.2k</p>
            </div>
            <svg viewBox="0 0 48 48" className="h-12 w-12 -rotate-90" aria-hidden="true">
              <circle
                cx="24"
                cy="24"
                r="18"
                fill="none"
                stroke={isDark || isGray ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)'}
                strokeWidth="4"
              />
              <circle
                cx="24"
                cy="24"
                r="18"
                fill="none"
                stroke={isDark ? '#818CF8' : isGray ? '#F5CA7E' : '#F97316'}
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray="88 114"
              />
            </svg>
          </div>
        </div>

        {/* Bottom Activity Feed */}
        <div className={`rounded-2xl border p-5 lg:col-span-12 ${cardClass}`}>
          <div className={`divide-y ${isDark || isGray ? 'divide-white/8' : 'divide-black/5'}`}>
            {ACTIVITY_ITEMS.map((item) => (
              <div
                key={item.name}
                className="flex items-center justify-between py-3 first:pt-0 last:pb-0"
              >
                <div className="flex items-center gap-3.5">
                  <span
                    style={{ backgroundColor: item.color }}
                    className="h-8 w-8 rounded-full"
                  />
                  <div>
                    <p className="text-sm font-medium">{item.name}</p>
                    <p className={`text-xs ${mutedText}`}>{item.action}</p>
                  </div>
                </div>
                <span className={`font-mono-tabular text-xs ${mutedText}`}>{item.time}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export const ParticleSwarmMode: React.FC<ModeProps> = ({
  targetPhi,
  onChangeTarget,
  soundEnabled,
}) => {
  const maskId = useId().replace(/:/g, '');
  const stageRef = useRef<HTMLDivElement | null>(null);
  const switchBtnRef = useRef<HTMLButtonElement | null>(null);
  const particleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const maskGroupRef = useRef<SVGGElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const progressTextRef = useRef<HTMLSpanElement | null>(null);
  const progressFillRef = useRef<HTMLDivElement | null>(null);

  const [choreography, setChoreography] = useState<SwarmChoreography>('spiral');
  const choreoRef = useRef<SwarmChoreography>(choreography);
  useEffect(() => {
    choreoRef.current = choreography;
  }, [choreography]);

  const targetTheme = phiToWorkspaceTheme(targetPhi);
  const [baseTheme, setBaseTheme] = useState<WorkspaceTheme>(targetTheme);
  const [incomingTheme, setIncomingTheme] = useState<WorkspaceTheme | null>(null);

  const animRef = useRef<{
    active: boolean;
    fromPhi: number;
    toPhi: number;
    targetTheme: WorkspaceTheme;
    pattern: SwarmChoreography;
    startTime: number;
    originX: number;
    originY: number;
    particles: SwarmParticle[];
  }>({
    active: false,
    fromPhi: themeToPhi(targetTheme),
    toPhi: themeToPhi(targetTheme),
    targetTheme,
    pattern: 'spiral',
    startTime: 0,
    originX: 900,
    originY: 48,
    particles: [],
  });

  const prevThemeRef = useRef<WorkspaceTheme>(targetTheme);

  useEffect(() => {
    const nextTheme = phiToWorkspaceTheme(targetPhi);
    if (nextTheme === prevThemeRef.current) {
      applyAtmosphereCssVars(document.documentElement, targetPhi, true);
      document.documentElement.classList.toggle('dark', targetPhi >= 0.36);
      return;
    }

    const fromPhi = themeToPhi(prevThemeRef.current);
    const toPhi = themeToPhi(nextTheme);
    prevThemeRef.current = nextTheme;

    const stage = stageRef.current;
    const sw = stage?.clientWidth || 1000;
    const sh = stage?.clientHeight || 580;

    let originX = sw - 74;
    let originY = 48;
    if (stage && switchBtnRef.current) {
      const sRect = stage.getBoundingClientRect();
      const bRect = switchBtnRef.current.getBoundingClientRect();
      originX = bRect.left - sRect.left + bRect.width * (toPhi >= 0.5 ? 0.72 : 0.28);
      originY = bRect.top - sRect.top + bRect.height * 0.5;
    }

    const particles: SwarmParticle[] = [];
    const mode = choreoRef.current;

    const cols = 12;
    const rows = 7;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const hash1 = ((idx * 9301 + 49297) % 233280) / 233280;
        const hash2 = ((idx * 49297 + 9301) % 233280) / 233280;
        const endX = clamp(((c + 0.5) / cols) * sw + (hash1 - 0.5) * (sw / cols) * 0.72, 12, sw - 12);
        const endY = clamp(((r + 0.5) / rows) * sh + (hash2 - 0.5) * (sh / rows) * 0.72, 12, sh - 12);
        const distNorm = Math.hypot(endX - originX, endY - originY) / Math.hypot(sw, sh);
        const angle = Math.atan2(endY - originY, endX - originX);

        let startX = originX;
        let startY = originY;
        let ctrl1X = (originX + endX) * 0.5;
        let ctrl1Y = Math.min(originY, endY) - 85;
        let ctrl2X = endX + Math.cos(angle + 1.2) * 80;
        let ctrl2Y = endY + Math.sin(angle + 1.2) * 80;
        let launchDelay = distNorm * 0.34 + (idx % 6) * 0.02;
        let flightDur = 0.4 + distNorm * 0.28;

        if (mode === 'spiral') {
          const swing = (idx % 2 === 0 ? 1 : -1) * (88 + hash1 * 95);
          ctrl1X = originX + (endX - originX) * 0.3 + Math.cos(angle + Math.PI / 2) * swing;
          ctrl1Y = originY + (endY - originY) * 0.3 + Math.sin(angle + Math.PI / 2) * swing;
          ctrl2X = originX + (endX - originX) * 0.72 - Math.cos(angle + Math.PI / 2) * (swing * 0.44);
          ctrl2Y = originY + (endY - originY) * 0.72 - Math.sin(angle + Math.PI / 2) * (swing * 0.44);
        } else if (mode === 'meteor') {
          ctrl1X = originX - 75 + hash2 * 40;
          ctrl1Y = originY - 125 - hash1 * 90;
          ctrl2X = endX + 95;
          ctrl2Y = endY - 88;
          launchDelay = (1 - c / cols) * 0.28 + (r / rows) * 0.14;
        } else if (mode === 'vortex') {
          const cx = sw * 0.5;
          const cy = sh * 0.5;
          const aCenter = Math.atan2(endY - cy, endX - cx);
          const radial = Math.hypot(endX - cx, endY - cy);
          ctrl1X = cx + Math.cos(aCenter - 1.25) * Math.max(150, radial * 0.88);
          ctrl1Y = cy + Math.sin(aCenter - 1.25) * Math.max(110, radial * 0.74);
          ctrl2X = cx + Math.cos(aCenter - 0.42) * Math.max(120, radial * 0.94);
          ctrl2Y = cy + Math.sin(aCenter - 0.42) * Math.max(95, radial * 0.85);
          launchDelay = ((aCenter + Math.PI) / (Math.PI * 2)) * 0.36;
        } else if (mode === 'lightning') {
          // High-voltage Tesla Arc: rapid radial discharge cascading outward from switch
          const perp = angle + Math.PI / 2;
          const kink = (hash1 - 0.5) * 95;
          ctrl1X = originX + (endX - originX) * 0.38 + Math.cos(perp) * kink;
          ctrl1Y = originY + (endY - originY) * 0.38 + Math.sin(perp) * kink;
          ctrl2X = originX + (endX - originX) * 0.74 - Math.cos(perp) * kink * 0.7;
          ctrl2Y = originY + (endY - originY) * 0.74 - Math.sin(perp) * kink * 0.7;
          launchDelay = distNorm * 0.42 + (idx % 4) * 0.015;
          flightDur = 0.24 + distNorm * 0.18;
        } else if (mode === 'supernova') {
          // MODE 6: SUPERNOVA — Singularity implodes at stage core, then detonates relativistic curved ejecta outward!
          const coreX = sw * 0.5;
          const coreY = sh * 0.48;
          const coreDist = Math.hypot(endX - coreX, endY - coreY);
          const maxCoreDist = Math.hypot(sw * 0.5, sh * 0.52);
          const coreDistNorm = clamp(coreDist / Math.max(1, maxCoreDist), 0, 1);
          const coreAngle = Math.atan2(endY - coreY, endX - coreX);
          const swirlSign = idx % 2 === 0 ? 1 : -1;
          const swirlAmp = 0.52 + hash1 * 0.38;

          startX = coreX;
          startY = coreY;
          ctrl1X = coreX + Math.cos(coreAngle + swirlSign * swirlAmp) * Math.max(46, coreDist * 0.42);
          ctrl1Y = coreY + Math.sin(coreAngle + swirlSign * swirlAmp) * Math.max(38, coreDist * 0.42);
          ctrl2X = coreX + Math.cos(coreAngle + swirlSign * swirlAmp * 0.32) * Math.max(76, coreDist * 0.78);
          ctrl2Y = coreY + Math.sin(coreAngle + swirlSign * swirlAmp * 0.32) * Math.max(64, coreDist * 0.78);
          launchDelay = 0.35 + coreDistNorm * 0.14 + (idx % 5) * 0.011;
          flightDur = 0.34 + coreDistNorm * 0.38;
        } else {
          // Prism Shards: twin crystalline diagonal refraction waves sweeping cleanly from upper-right to lower-left
          const diag = ((cols - 1 - c) / cols + r / rows) * 0.5;
          const waveSign = (r + c) % 2 === 0 ? 1 : -1;
          ctrl1X = originX + (endX - originX) * 0.42 + waveSign * 42;
          ctrl1Y = originY + (endY - originY) * 0.24 - waveSign * 38;
          ctrl2X = endX + waveSign * 26;
          ctrl2Y = endY - waveSign * 26;
          launchDelay = diag * 0.44 + (idx % 3) * 0.018;
          flightDur = 0.42 + hash1 * 0.16;
        }

        particles.push({
          startX,
          startY,
          ctrl1X,
          ctrl1Y,
          ctrl2X,
          ctrl2Y,
          endX,
          endY,
          launchDelay,
          flightDur,
          maxRadius: Math.max(sw / cols, sh / rows) * 1.58,
          size: 1.9 + (idx % 3) * 0.85,
          hueShift: (idx % 5) - 2,
          lobeAngle: hash2 * Math.PI * 2,
          lobeAngle2: hash1 * Math.PI * 2 + 2.1,
          seed: idx * 1.618 + hash1 * 10,
          spinSpeed: (idx % 2 === 0 ? 1 : -1) * (4.5 + hash2 * 5),
        });
      }
    }

    setIncomingTheme(nextTheme);
    animRef.current = {
      active: true,
      fromPhi,
      toPhi,
      targetTheme: nextTheme,
      pattern: mode,
      startTime: performance.now(),
      originX,
      originY,
      particles,
    };
  }, [targetPhi]);

  const evalCubic = (p0: number, p1: number, p2: number, p3: number, t: number) => {
    const inv = 1 - t;
    return inv * inv * inv * p0 + 3 * inv * inv * t * p1 + 3 * inv * t * t * p2 + t * t * t * p3;
  };

  useEffect(() => {
    let rafId = 0;

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const anim = animRef.current;
      const canvas = particleCanvasRef.current;
      const stage = stageRef.current;
      const maskG = maskGroupRef.current;

      if (!anim.active || !canvas || !stage) return;

      const sw = stage.clientWidth || 1000;
      const sh = stage.clientHeight || 580;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const tw = Math.round(sw * dpr);
      const th = Math.round(sh * dpr);
      if (canvas.width !== tw || canvas.height !== th) {
        canvas.width = tw;
        canvas.height = th;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, sw, sh);

      const elapsed = Math.max(0, (now - anim.startTime) / 1000);
      const totalDuration =
        anim.pattern === 'lightning' ? 1.32 : anim.pattern === 'supernova' ? 1.68 : 1.48;
      const globalProgress = clamp(elapsed / totalDuration, 0, 1);

      const outerPhi = lerp(anim.fromPhi, anim.toPhi, smootherstep(globalProgress));
      const tokens = applyAtmosphereCssVars(document.documentElement, outerPhi, true);
      document.documentElement.classList.toggle('dark', tokens.isDark);

      if (maskG) {
        const needed = anim.particles.length * 3 + 1;
        while (maskG.childNodes.length < needed) {
          const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
          c.setAttribute('fill', 'white');
          maskG.appendChild(c);
        }
      }

      const toDark = anim.targetTheme === 'dark';
      const toGray = anim.targetTheme === 'gray';

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // Initial Ignition Energy Shockwave pulsing right out of the switch thumb
      if (elapsed < 0.44) {
        const pInit = clamp(elapsed / 0.44, 0, 1);
        const ringR = Math.max(2, smootherstep(pInit) * 124);
        const ringAlpha = (1 - pInit) * 0.76;
        ctx.beginPath();
        ctx.arc(anim.originX, anim.originY, ringR, 0, Math.PI * 2);
        ctx.strokeStyle = toDark
          ? `rgba(125, 211, 252, ${ringAlpha.toFixed(3)})`
          : toGray
            ? `rgba(245, 202, 126, ${ringAlpha.toFixed(3)})`
            : `rgba(251, 191, 36, ${ringAlpha.toFixed(3)})`;
        ctx.lineWidth = 2.5 * (1 - pInit * 0.55);
        ctx.stroke();
      }

      // MODE 6: SUPERNOVA — Pre-Detonation Singularity Implosion + Anamorphic Flare + Triple Relativistic Shockwave
      const coreX = sw * 0.5;
      const coreY = sh * 0.48;
      if (maskG) {
        const coreMaskCircle = maskG.childNodes[anim.particles.length * 3] as SVGCircleElement | undefined;
        if (coreMaskCircle) {
          if (anim.pattern === 'supernova' && elapsed >= 0.34) {
            const coreWaveT = clamp((elapsed - 0.34) / 0.62, 0, 1);
            const coreMaskR = smootherstep(coreWaveT) * Math.hypot(sw * 0.52, sh * 0.52) * 0.68;
            coreMaskCircle.setAttribute('cx', coreX.toFixed(1));
            coreMaskCircle.setAttribute('cy', coreY.toFixed(1));
            coreMaskCircle.setAttribute('r', coreMaskR.toFixed(1));
          } else {
            coreMaskCircle.setAttribute('r', '0');
          }
        }
      }

      if (anim.pattern === 'supernova') {
        const novaPalette = toDark ? SUPERNOVA_PALETTE_DARK : SUPERNOVA_PALETTE_LIGHT;

        // ACT 1 (0.00s → 0.38s): Singularity seed rockets from switch to workspace core + inward accretion spiral collapse!
        if (elapsed < 0.40) {
          const seedT = clamp(elapsed / 0.27, 0, 1);
          const sSeed = smootherstep(seedT);
          const seedX = lerp(anim.originX, coreX, sSeed);
          const seedY = lerp(anim.originY, coreY, sSeed) - Math.sin(sSeed * Math.PI) * 52;

          // Luminous plasma tether from switch to flying seed
          if (seedT < 0.99) {
            const tetherGrad = ctx.createLinearGradient(anim.originX, anim.originY, seedX, seedY);
            tetherGrad.addColorStop(0, 'rgba(255,255,255,0)');
            tetherGrad.addColorStop(0.5, `rgba(${novaPalette[1]}, 0.42)`);
            tetherGrad.addColorStop(1, 'rgba(255,255,255,0.95)');
            ctx.strokeStyle = tetherGrad;
            ctx.lineWidth = 2.6;
            ctx.beginPath();
            ctx.moveTo(anim.originX, anim.originY);
            ctx.quadraticCurveTo(
              (anim.originX + coreX) * 0.5,
              Math.min(anim.originY, coreY) - 60,
              seedX,
              seedY
            );
            ctx.stroke();
          }

          // Collapse progress (0 -> 1 as core reaches critical density at 0.36s)
          const collapseT = clamp(elapsed / 0.36, 0, 1);
          const sCollapse = smootherstep(collapseT);
          const implosionFade = elapsed > 0.34 ? clamp(1 - (elapsed - 0.34) / 0.06, 0, 1) : 1;

          // Concentric Einstein gravitational lensing rings contracting rapidly inward
          for (let lr = 0; lr < 3; lr++) {
            const rNorm = clamp(1 - sCollapse * 0.88 + lr * 0.14, 0.06, 1.2);
            const lensR = Math.max(4, rNorm * (145 + lr * 58));
            ctx.beginPath();
            ctx.arc(coreX, coreY, lensR, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(${novaPalette[lr]}, ${(0.28 * collapseT * implosionFade).toFixed(3)})`;
            ctx.lineWidth = 1.4 + (1 - lr * 0.3);
            ctx.stroke();
          }

          // 28 orbital accretion stardust streams spiraling inward into the singularity
          const spiralCount = 28;
          for (let k = 0; k < spiralCount; k++) {
            const baseAng = (k / spiralCount) * Math.PI * 2;
            const spinAng = baseAng + sCollapse * 3.1 + (k % 3) * 0.25;
            const rOuter = (1 - sCollapse * 0.86) * (250 + (k % 5) * 48);
            const rInner = Math.max(3, rOuter - 52 * (1 - sCollapse * 0.55));
            const x1 = coreX + Math.cos(spinAng - 0.34) * rOuter;
            const y1 = coreY + Math.sin(spinAng - 0.34) * rOuter * 0.72;
            const x2 = coreX + Math.cos(spinAng) * rInner;
            const y2 = coreY + Math.sin(spinAng) * rInner * 0.72;
            const colRgb = novaPalette[k % novaPalette.length];

            const accGrad = ctx.createLinearGradient(x1, y1, x2, y2);
            accGrad.addColorStop(0, `rgba(${colRgb}, 0)`);
            accGrad.addColorStop(0.65, `rgba(${colRgb}, ${(0.55 * collapseT * implosionFade).toFixed(3)})`);
            accGrad.addColorStop(1, `rgba(255,255,255,${(0.92 * collapseT * implosionFade).toFixed(3)})`);
            ctx.strokeStyle = accGrad;
            ctx.lineWidth = 1.8;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
          }

          // Super-dense singularity pinch orb
          const orbR = Math.max(4, lerp(10, 34, sCollapse) * (1 - clamp((elapsed - 0.32) / 0.08, 0, 0.55)));
          const orbGrad = ctx.createRadialGradient(seedX, seedY, 1, seedX, seedY, orbR * 2.2);
          orbGrad.addColorStop(0, `rgba(255, 255, 255, ${(0.98 * implosionFade).toFixed(3)})`);
          orbGrad.addColorStop(0.32, `rgba(${novaPalette[1]}, ${(0.82 * implosionFade).toFixed(3)})`);
          orbGrad.addColorStop(0.68, `rgba(${novaPalette[0]}, ${(0.36 * implosionFade).toFixed(3)})`);
          orbGrad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = orbGrad;
          ctx.beginPath();
          ctx.arc(seedX, seedY, orbR * 2.2, 0, Math.PI * 2);
          ctx.fill();
        }

        // ACT 2 (0.34s → 1.06s): Core Supernova Detonation, Anamorphic Cinema Flare & Triple Relativistic Shockwave!
        if (elapsed >= 0.34 && elapsed < 1.08) {
          const detT = clamp((elapsed - 0.34) / 0.74, 0, 1);
          const sDet = smootherstep(detT);
          const maxBlastR = Math.hypot(sw, sh) * 0.74;

          // Radiant central core bloom flash
          const flashEnv = Math.sin(clamp((elapsed - 0.34) / 0.24, 0, 1) * Math.PI * 0.5) * Math.pow(1 - detT, 1.55);
          if (flashEnv > 0.01) {
            const flashR = Math.max(12, lerp(44, 240, Math.sqrt(detT)));
            const coreBloom = ctx.createRadialGradient(coreX, coreY, 2, coreX, coreY, flashR);
            coreBloom.addColorStop(0, `rgba(255, 255, 255, ${(0.98 * flashEnv).toFixed(3)})`);
            coreBloom.addColorStop(0.28, `rgba(${novaPalette[1]}, ${(0.72 * flashEnv).toFixed(3)})`);
            coreBloom.addColorStop(0.62, `rgba(${novaPalette[2]}, ${(0.34 * flashEnv).toFixed(3)})`);
            coreBloom.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = coreBloom;
            ctx.beginPath();
            ctx.arc(coreX, coreY, flashR, 0, Math.PI * 2);
            ctx.fill();

            // Razor-crisp Anamorphic Horizontal Optical Flare sweeping full workspace width
            const flareHalfW = Math.max(40, sw * (0.28 + sDet * 0.44));
            const flareH = Math.max(2, 16 * flashEnv);
            const anamGrad = ctx.createLinearGradient(coreX - flareHalfW, coreY, coreX + flareHalfW, coreY);
            anamGrad.addColorStop(0, 'rgba(0,0,0,0)');
            anamGrad.addColorStop(0.22, `rgba(${novaPalette[0]}, ${(0.45 * flashEnv).toFixed(3)})`);
            anamGrad.addColorStop(0.44, `rgba(${novaPalette[1]}, ${(0.82 * flashEnv).toFixed(3)})`);
            anamGrad.addColorStop(0.5, `rgba(255, 255, 255, ${(0.98 * flashEnv).toFixed(3)})`);
            anamGrad.addColorStop(0.56, `rgba(${novaPalette[1]}, ${(0.82 * flashEnv).toFixed(3)})`);
            anamGrad.addColorStop(0.78, `rgba(${novaPalette[3]}, ${(0.45 * flashEnv).toFixed(3)})`);
            anamGrad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = anamGrad;
            ctx.fillRect(coreX - flareHalfW, coreY - flareH * 0.5, flareHalfW * 2, flareH);

            // Fine white-hot horizontal & vertical cross-spike
            const spikeGrad = ctx.createLinearGradient(coreX - flareHalfW * 0.72, coreY, coreX + flareHalfW * 0.72, coreY);
            spikeGrad.addColorStop(0, 'rgba(255,255,255,0)');
            spikeGrad.addColorStop(0.5, `rgba(255,255,255,${(0.95 * flashEnv).toFixed(3)})`);
            spikeGrad.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = spikeGrad;
            ctx.fillRect(coreX - flareHalfW * 0.72, coreY - 1.2, flareHalfW * 1.44, 2.4);

            const vHalf = Math.max(20, sh * 0.34 * flashEnv);
            const vGrad = ctx.createLinearGradient(coreX, coreY - vHalf, coreX, coreY + vHalf);
            vGrad.addColorStop(0, 'rgba(255,255,255,0)');
            vGrad.addColorStop(0.5, `rgba(255,255,255,${(0.76 * flashEnv).toFixed(3)})`);
            vGrad.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = vGrad;
            ctx.fillRect(coreX - 1.1, coreY - vHalf, 2.2, vHalf * 2);
          }

          // Triple Concentric Chromatic Relativistic Shockwave Rings (organic harmonic plasma front)
          const ringConfigs = [
            { scale: 1.04, width: 6.5, rgb: novaPalette[0], alpha: 0.68, wobble: 6 },
            { scale: 0.94, width: 2.6, rgb: '255, 255, 255', alpha: 0.94, wobble: 3.5 },
            { scale: 0.80, width: 4.5, rgb: novaPalette[2], alpha: 0.54, wobble: 8 },
          ];
          const ringFade = Math.pow(1 - detT, 1.15);
          for (const rc of ringConfigs) {
            const baseR = Math.max(6, sDet * maxBlastR * rc.scale);
            ctx.beginPath();
            const segs = 72;
            for (let s = 0; s <= segs; s++) {
              const theta = (s / segs) * Math.PI * 2;
              const rip =
                Math.sin(theta * 9 + elapsed * 7.5) * rc.wobble * (1 - detT * 0.4) +
                Math.cos(theta * 15 - elapsed * 5.2) * (rc.wobble * 0.45);
              const rr = Math.max(2, baseR + rip);
              const rx = coreX + Math.cos(theta) * rr;
              const ry = coreY + Math.sin(theta) * rr;
              if (s === 0) ctx.moveTo(rx, ry);
              else ctx.lineTo(rx, ry);
            }
            ctx.closePath();
            ctx.strokeStyle = `rgba(${rc.rgb}, ${(rc.alpha * ringFade).toFixed(3)})`;
            ctx.lineWidth = Math.max(0.8, rc.width * (1 - detT * 0.45));
            ctx.stroke();
          }

          // Translucent Nebula Plasma Clouds expanding radially behind the shockfront
          for (let n = 0; n < 8; n++) {
            const nAng = (n / 8) * Math.PI * 2 + detT * 0.35;
            const nDist = sDet * maxBlastR * (0.42 + (n % 2) * 0.14);
            const nx = coreX + Math.cos(nAng) * nDist;
            const ny = coreY + Math.sin(nAng) * nDist;
            const nRad = Math.max(14, 48 + sDet * 74);
            const nRgb = novaPalette[(n + 2) % novaPalette.length];
            const nebGrad = ctx.createRadialGradient(nx, ny, 2, nx, ny, nRad);
            nebGrad.addColorStop(0, `rgba(${nRgb}, ${(0.22 * ringFade).toFixed(3)})`);
            nebGrad.addColorStop(0.55, `rgba(${nRgb}, ${(0.08 * ringFade).toFixed(3)})`);
            nebGrad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = nebGrad;
            ctx.beginPath();
            ctx.arc(nx, ny, nRad, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      let landedCount = 0;

      for (let i = 0; i < anim.particles.length; i++) {
        const p = anim.particles[i];
        const tFlight = clamp((elapsed - p.launchDelay) / p.flightDur, 0, 1);
        const sFlight = smootherstep(tFlight);

        const px = evalCubic(p.startX, p.ctrl1X, p.ctrl2X, p.endX, sFlight);
        const py = evalCubic(p.startY, p.ctrl1Y, p.ctrl2Y, p.endY, sFlight);

        const landTime = p.launchDelay + p.flightDur;
        const bloomT = clamp((elapsed - landTime) / 0.46, 0, 1);
        const bloomR = smootherstep(bloomT) * p.maxRadius;

        if (bloomT > 0.12) landedCount++;

        if (maskG) {
          const c1 = maskG.childNodes[i * 3] as SVGCircleElement | undefined;
          const c2 = maskG.childNodes[i * 3 + 1] as SVGCircleElement | undefined;
          const c3 = maskG.childNodes[i * 3 + 2] as SVGCircleElement | undefined;
          if (c1) {
            c1.setAttribute('cx', p.endX.toFixed(1));
            c1.setAttribute('cy', p.endY.toFixed(1));
            c1.setAttribute('r', bloomR.toFixed(1));
          }
          if (c2) {
            const ox = Math.cos(p.lobeAngle) * bloomR * 0.34;
            const oy = Math.sin(p.lobeAngle) * bloomR * 0.34;
            c2.setAttribute('cx', (p.endX + ox).toFixed(1));
            c2.setAttribute('cy', (p.endY + oy).toFixed(1));
            c2.setAttribute('r', (bloomR * 0.74).toFixed(1));
          }
          if (c3) {
            const ox2 = Math.cos(p.lobeAngle2) * bloomR * 0.28;
            const oy2 = Math.sin(p.lobeAngle2) * bloomR * 0.28;
            c3.setAttribute('cx', (p.endX + ox2).toFixed(1));
            c3.setAttribute('cy', (p.endY + oy2).toFixed(1));
            c3.setAttribute('r', (bloomR * 0.62).toFixed(1));
          }
        }

        const rgbStr =
          anim.pattern === 'prism'
            ? PRISM_SPECTRUM[i % PRISM_SPECTRUM.length]
            : anim.pattern === 'supernova'
              ? (toDark ? SUPERNOVA_PALETTE_DARK : SUPERNOVA_PALETTE_LIGHT)[i % 5]
              : toDark
                ? p.hueShift > 0
                  ? '103, 232, 249'
                  : p.hueShift < 0
                    ? '167, 139, 250'
                    : '129, 140, 248'
                : toGray
                  ? p.hueShift > 0
                    ? '245, 202, 126'
                    : '214, 222, 238'
                  : p.hueShift > 0
                    ? '251, 191, 36'
                    : p.hueShift < 0
                      ? '251, 113, 133'
                      : '245, 158, 11';

        const coreColor = toDark ? '#F0F9FF' : '#FFFBEB';

        if (anim.pattern === 'lightning') {
          // MODE 4: FRACTAL TESLA ARC LIGHTNING — jagged high-voltage bolts branching from switch to node hubs!
          const arcWindow = elapsed >= p.launchDelay && bloomT < 0.42;
          if (arcWindow) {
            const boltAlpha =
              tFlight < 1
                ? 0.92
                : clamp(1 - bloomT / 0.42, 0, 1) * 0.85;

            const segs = 7;
            const reachT = Math.min(1, sFlight);
            const tipX = lerp(p.startX, p.endX, reachT);
            const tipY = lerp(p.startY, p.endY, reachT);
            const dx = tipX - p.startX;
            const dy = tipY - p.startY;
            const len = Math.max(1, Math.hypot(dx, dy));
            const nx = -dy / len;
            const ny = dx / len;

            // Only draw full main bolts for every 2nd particle to keep lightning razor-crisp & electric (not muddy!)
            if (i % 2 === 0 || tFlight < 0.98) {
              const jitterTick = Math.floor(elapsed * 26);
              ctx.beginPath();
              ctx.moveTo(p.startX, p.startY);
              let forkX = tipX;
              let forkY = tipY;
              for (let s = 1; s < segs; s++) {
                const frac = s / segs;
                const env = Math.sin(frac * Math.PI);
                const jag = Math.sin(p.seed * 7.3 + s * 13.7 + jitterTick * 2.1) * 26 * env;
                const bx = p.startX + dx * frac + nx * jag;
                const by = p.startY + dy * frac + ny * jag;
                ctx.lineTo(bx, by);
                if (s === 4) {
                  forkX = bx;
                  forkY = by;
                }
              }
              ctx.lineTo(tipX, tipY);

              // Outer electric plasma corona
              ctx.strokeStyle = `rgba(${rgbStr}, ${(boltAlpha * 0.46).toFixed(3)})`;
              ctx.lineWidth = 4.2;
              ctx.lineCap = 'round';
              ctx.lineJoin = 'round';
              ctx.stroke();

              // White-hot high-voltage filament core
              ctx.strokeStyle = `rgba(255, 255, 255, ${(boltAlpha * 0.96).toFixed(3)})`;
              ctx.lineWidth = 1.35;
              ctx.stroke();

              // Forked secondary branch off mid-bolt
              if (i % 3 === 0 && reachT > 0.55) {
                const fAng = Math.atan2(dy, dx) + (i % 2 === 0 ? 0.55 : -0.55);
                const fLen = 34 + (i % 4) * 10;
                ctx.beginPath();
                ctx.moveTo(forkX, forkY);
                ctx.lineTo(forkX + Math.cos(fAng) * fLen * 0.55, forkY + Math.sin(fAng) * fLen * 0.55 + 7);
                ctx.lineTo(forkX + Math.cos(fAng) * fLen, forkY + Math.sin(fAng) * fLen);
                ctx.strokeStyle = `rgba(${rgbStr}, ${(boltAlpha * 0.72).toFixed(3)})`;
                ctx.lineWidth = 1.1;
                ctx.stroke();
              }
            }

            // Crackling terminal node arc flash
            const tipR = Math.max(2, 11 * boltAlpha);
            const tipGlow = ctx.createRadialGradient(tipX, tipY, 0.5, tipX, tipY, tipR);
            tipGlow.addColorStop(0, `rgba(255,255,255,${boltAlpha.toFixed(3)})`);
            tipGlow.addColorStop(0.45, `rgba(${rgbStr},${(boltAlpha * 0.65).toFixed(3)})`);
            tipGlow.addColorStop(1, `rgba(${rgbStr},0)`);
            ctx.fillStyle = tipGlow;
            ctx.beginPath();
            ctx.arc(tipX, tipY, tipR, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (anim.pattern === 'prism') {
          // MODE 5: CRYSTALLINE PRISM SHARDS — tumbling faceted diamonds with chromatic rainbow edge trails!
          if (elapsed >= p.launchDelay && tFlight < 0.996) {
            const spin = elapsed * p.spinSpeed + p.seed;
            const shardSize = 6.5 + p.size * 2.6;

            // Chromatic split trail (3 offset spectral ribbons)
            const prevT = clamp(sFlight - 0.16, 0, 1);
            const prevX = evalCubic(p.startX, p.ctrl1X, p.ctrl2X, p.endX, prevT);
            const prevY = evalCubic(p.startY, p.ctrl1Y, p.ctrl2Y, p.endY, prevT);

            const grad = ctx.createLinearGradient(prevX, prevY, px, py);
            grad.addColorStop(0, `rgba(${rgbStr}, 0)`);
            grad.addColorStop(0.7, `rgba(${rgbStr}, 0.58)`);
            grad.addColorStop(1, 'rgba(255, 255, 255, 0.95)');
            ctx.strokeStyle = grad;
            ctx.lineWidth = p.size * 1.45;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(prevX, prevY);
            ctx.lineTo(px, py);
            ctx.stroke();

            // Rotating faceted diamond crystal body with spectral refraction rim
            ctx.save();
            ctx.translate(px, py);
            ctx.rotate(spin);

            ctx.beginPath();
            ctx.moveTo(0, -shardSize);
            ctx.lineTo(shardSize * 0.62, 0);
            ctx.lineTo(0, shardSize);
            ctx.lineTo(-shardSize * 0.62, 0);
            ctx.closePath();
            ctx.fillStyle = `rgba(${rgbStr}, 0.42)`;
            ctx.fill();
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
            ctx.lineWidth = 1.25;
            ctx.stroke();

            // Internal crystal facet spine
            ctx.beginPath();
            ctx.moveTo(0, -shardSize * 0.85);
            ctx.lineTo(0, shardSize * 0.85);
            ctx.strokeStyle = `rgba(${rgbStr}, 0.85)`;
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.restore();
          }

          // Geometric expanding rotating crystal diamond bloom on landing!
          if (bloomT > 0.01 && bloomT < 0.72) {
            const fade = 1 - clamp(bloomT / 0.72, 0, 1);
            const diaR = Math.max(2, smootherstep(bloomT) * 46);
            ctx.save();
            ctx.translate(p.endX, p.endY);
            ctx.rotate(p.seed + bloomT * 1.2);
            ctx.beginPath();
            ctx.moveTo(0, -diaR);
            ctx.lineTo(diaR * 0.78, 0);
            ctx.lineTo(0, diaR);
            ctx.lineTo(-diaR * 0.78, 0);
            ctx.closePath();
            ctx.strokeStyle = `rgba(${rgbStr}, ${(fade * 0.82).toFixed(3)})`;
            ctx.lineWidth = 1.6;
            ctx.stroke();
            ctx.restore();
          }
        } else if (anim.pattern === 'supernova') {
          // ACT 3 (0.35s → 1.66s): SUPERNOVA RELATIVISTIC EJECTA COMETS + SPARK EMBERS + 8-POINT STARBURSTS
          if (elapsed >= p.launchDelay && tFlight < 0.996) {
            const tailSteps = 10;
            const tailSpan = 0.34;
            ctx.beginPath();
            let started = false;
            for (let s = tailSteps; s >= 0; s--) {
              const tt = clamp(sFlight - (s / tailSteps) * tailSpan, 0, 1);
              const tx = evalCubic(p.startX, p.ctrl1X, p.ctrl2X, p.endX, tt);
              const ty = evalCubic(p.startY, p.ctrl1Y, p.ctrl2Y, p.endY, tt);
              if (!started) {
                ctx.moveTo(tx, ty);
                started = true;
              } else {
                ctx.lineTo(tx, ty);
              }
            }
            const t0 = clamp(sFlight - tailSpan, 0, 1);
            const tx0 = evalCubic(p.startX, p.ctrl1X, p.ctrl2X, p.endX, t0);
            const ty0 = evalCubic(p.startY, p.ctrl1Y, p.ctrl2Y, p.endY, t0);

            // Wide chromatic plasma envelope
            const outerGrad = ctx.createLinearGradient(tx0, ty0, px, py);
            outerGrad.addColorStop(0, `rgba(${rgbStr}, 0)`);
            outerGrad.addColorStop(0.5, `rgba(${rgbStr}, 0.32)`);
            outerGrad.addColorStop(1, `rgba(${rgbStr}, 0.72)`);
            ctx.strokeStyle = outerGrad;
            ctx.lineWidth = p.size * 3.2;
            ctx.lineCap = 'round';
            ctx.stroke();

            // White-hot relativistic ion filament
            const innerGrad = ctx.createLinearGradient(tx0, ty0, px, py);
            innerGrad.addColorStop(0, `rgba(${rgbStr}, 0)`);
            innerGrad.addColorStop(0.6, `rgba(${rgbStr}, 0.78)`);
            innerGrad.addColorStop(1, 'rgba(255, 255, 255, 0.98)');
            ctx.strokeStyle = innerGrad;
            ctx.lineWidth = p.size * 1.1;
            ctx.stroke();

            // Incandescent ejecta head + micro-ember spark shedding
            const headR = Math.max(2.5, p.size * 4.8);
            const headGlow = ctx.createRadialGradient(px, py, 0.5, px, py, headR);
            headGlow.addColorStop(0, 'rgba(255,255,255,0.98)');
            headGlow.addColorStop(0.35, `rgba(${rgbStr}, 0.68)`);
            headGlow.addColorStop(1, `rgba(${rgbStr}, 0)`);
            ctx.fillStyle = headGlow;
            ctx.beginPath();
            ctx.arc(px, py, headR, 0, Math.PI * 2);
            ctx.fill();

            // Micro-spark glittering off the tail
            if (i % 2 === 0 && sFlight > 0.14) {
              const tSpark = clamp(sFlight - 0.12, 0, 1);
              const sx = evalCubic(p.startX, p.ctrl1X, p.ctrl2X, p.endX, tSpark) + Math.sin(elapsed * 22 + p.seed) * 7;
              const sy = evalCubic(p.startY, p.ctrl1Y, p.ctrl2Y, p.endY, tSpark) + Math.cos(elapsed * 19 + p.seed) * 7;
              ctx.fillStyle = 'rgba(255,255,255,0.88)';
              ctx.beginPath();
              ctx.arc(sx, sy, 1.35, 0, Math.PI * 2);
              ctx.fill();
            }
          }

          // Supernova landing: 8-point stellar diamond burst + expanding ionized halo
          if (bloomT > 0.01 && bloomT < 0.76) {
            const impactFade = 1 - clamp(bloomT / 0.76, 0, 1);
            const ringR = Math.max(1.5, smootherstep(bloomT) * 62);

            ctx.beginPath();
            ctx.arc(p.endX, p.endY, ringR, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(${rgbStr}, ${(impactFade * 0.72).toFixed(3)})`;
            ctx.lineWidth = 1.65;
            ctx.stroke();

            const starLen = (11 + p.size * 4.2) * Math.sin(clamp(bloomT * 2.5, 0, 1) * Math.PI);
            if (starLen > 0.9) {
              const diagLen = starLen * 0.56;
              ctx.strokeStyle = coreColor;
              ctx.globalAlpha = impactFade * 0.94;
              ctx.lineWidth = 1.35;
              ctx.beginPath();
              ctx.moveTo(p.endX - starLen, p.endY);
              ctx.lineTo(p.endX + starLen, p.endY);
              ctx.moveTo(p.endX, p.endY - starLen);
              ctx.lineTo(p.endX, p.endY + starLen);
              ctx.moveTo(p.endX - diagLen, p.endY - diagLen);
              ctx.lineTo(p.endX + diagLen, p.endY + diagLen);
              ctx.moveTo(p.endX + diagLen, p.endY - diagLen);
              ctx.lineTo(p.endX - diagLen, p.endY + diagLen);
              ctx.stroke();
              ctx.globalAlpha = 1;
            }
          }
        } else {
          // MODES 1–3: SPIRAL / METEOR / VORTEX — Silky 10-segment tapered Bezier plasma comet trails
          if (elapsed >= p.launchDelay && tFlight < 0.996) {
            const tailSteps = 10;
            const tailSpan = 0.25;
            ctx.beginPath();
            let started = false;
            for (let s = tailSteps; s >= 0; s--) {
              const tt = clamp(sFlight - (s / tailSteps) * tailSpan, 0, 1);
              const tx = evalCubic(p.startX, p.ctrl1X, p.ctrl2X, p.endX, tt);
              const ty = evalCubic(p.startY, p.ctrl1Y, p.ctrl2Y, p.endY, tt);
              if (!started) {
                ctx.moveTo(tx, ty);
                started = true;
              } else {
                ctx.lineTo(tx, ty);
              }
            }
            const t0 = clamp(sFlight - tailSpan, 0, 1);
            const tx0 = evalCubic(p.startX, p.ctrl1X, p.ctrl2X, p.endX, t0);
            const ty0 = evalCubic(p.startY, p.ctrl1Y, p.ctrl2Y, p.endY, t0);

            const outerGrad = ctx.createLinearGradient(tx0, ty0, px, py);
            outerGrad.addColorStop(0, `rgba(${rgbStr}, 0)`);
            outerGrad.addColorStop(0.55, `rgba(${rgbStr}, 0.22)`);
            outerGrad.addColorStop(1, `rgba(${rgbStr}, 0.55)`);
            ctx.strokeStyle = outerGrad;
            ctx.lineWidth = p.size * 2.8;
            ctx.lineCap = 'round';
            ctx.stroke();

            const innerGrad = ctx.createLinearGradient(tx0, ty0, px, py);
            innerGrad.addColorStop(0, `rgba(${rgbStr}, 0)`);
            innerGrad.addColorStop(0.65, `rgba(${rgbStr}, 0.62)`);
            innerGrad.addColorStop(1, 'rgba(255, 255, 255, 0.96)');
            ctx.strokeStyle = innerGrad;
            ctx.lineWidth = p.size * 0.95;
            ctx.stroke();

            const headR = Math.max(2, p.size * 4.2);
            const headGlow = ctx.createRadialGradient(px, py, 0.5, px, py, headR);
            headGlow.addColorStop(0, 'rgba(255,255,255,0.95)');
            headGlow.addColorStop(0.35, `rgba(${rgbStr}, 0.55)`);
            headGlow.addColorStop(1, `rgba(${rgbStr}, 0)`);
            ctx.fillStyle = headGlow;
            ctx.beginPath();
            ctx.arc(px, py, headR, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Impact Starburst Diamond Flare + Soft Expanding Frontier Halo (for Spiral, Meteor, Vortex, and Lightning)
        if (anim.pattern !== 'prism' && anim.pattern !== 'supernova' && bloomT > 0.01 && bloomT < 0.72) {
          const impactFade = 1 - clamp(bloomT / 0.72, 0, 1);
          const ringR = Math.max(1, smootherstep(bloomT) * 58);

          ctx.beginPath();
          ctx.arc(p.endX, p.endY, ringR, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${rgbStr}, ${(impactFade * 0.65).toFixed(3)})`;
          ctx.lineWidth = 1.5;
          ctx.stroke();

          const starLen = (9 + p.size * 3.4) * Math.sin(clamp(bloomT * 2.6, 0, 1) * Math.PI);
          if (starLen > 0.8) {
            ctx.strokeStyle = coreColor;
            ctx.globalAlpha = impactFade * 0.9;
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            ctx.moveTo(p.endX - starLen, p.endY);
            ctx.lineTo(p.endX + starLen, p.endY);
            ctx.moveTo(p.endX, p.endY - starLen);
            ctx.lineTo(p.endX, p.endY + starLen);
            ctx.stroke();
            ctx.globalAlpha = 1;
          }
        }
      }
      ctx.restore();

      const pct = Math.min(100, Math.round((landedCount / anim.particles.length) * 100));
      if (progressBarRef.current && progressTextRef.current && progressFillRef.current) {
        progressBarRef.current.style.opacity = '1';
        progressTextRef.current.textContent = `repainting ${pct}% · ${landedCount}/84`;
        progressFillRef.current.style.width = `${pct}%`;
      }

      if (globalProgress >= 1) {
        anim.active = false;
        ctx.clearRect(0, 0, sw, sh);
        if (progressBarRef.current) {
          progressBarRef.current.style.opacity = '0';
        }
        setBaseTheme(anim.targetTheme);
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

  const isSwitchDark = targetPhi >= 0.5;
  const isSwitchGray = targetTheme === 'gray';

  return (
    <div
      ref={stageRef}
      className="relative min-h-[580px] w-full overflow-hidden rounded-3xl border atmo-border shadow-xl"
    >
      {/* Base Workspace Layer */}
      <div className="relative z-10 h-full w-full">
        <LumenWorkspaceLayer
          theme={baseTheme}
          interactive
          choreography={choreography}
          onSelectChoreography={setChoreography}
        />
      </div>

      {/* Incoming Theme Layer Revealed Organically via Multi-Lobed Swarm Impact Mask */}
      {incomingTheme && (
        <>
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full"
            width="100%"
            height="100%"
          >
            <defs>
              <mask id={`swarm-mask-${maskId}`}>
                <rect width="100%" height="100%" fill="black" />
                <g ref={maskGroupRef} />
              </mask>
            </defs>
          </svg>

          <div
            style={{
              mask: `url(#swarm-mask-${maskId})`,
              WebkitMask: `url(#swarm-mask-${maskId})`,
            }}
            className="pointer-events-none absolute inset-0 z-20"
          >
            <LumenWorkspaceLayer
              theme={incomingTheme}
              choreography={choreography}
            />
          </div>
        </>
      )}

      {/* 84 Kinetic Sparks / Tesla Arcs / Prism Shards Overlay Canvas */}
      <canvas
        ref={particleCanvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-30 h-full w-full"
      />

      {/* Unified Persistent Spring-Animated Switch (Zero Blink + Instant Kinetic Slide & Sun/Moon Morph!) */}
      <div className="absolute top-5 right-5 z-40 sm:top-7 sm:right-7">
        <button
          ref={switchBtnRef}
          type="button"
          role="switch"
          aria-checked={isSwitchDark}
          aria-label="Trigger particle swarm theme repaint"
          data-testid="swarm-toggle-switch"
          onClick={handleToggle}
          style={{
            transition: 'background-color 420ms cubic-bezier(0.22, 1, 0.36, 1), border-color 420ms ease, box-shadow 420ms ease',
          }}
          className={`relative flex h-11 w-[88px] cursor-pointer items-center rounded-full border p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
            isSwitchGray
              ? 'border-[#F5CA7E]/45 bg-[#2B303A] shadow-[inset_0_2px_10px_rgba(0,0,0,0.6),0_0_20px_rgba(245,202,126,0.28)]'
              : isSwitchDark
                ? 'border-indigo-400/55 bg-[#121728] shadow-[inset_0_2px_10px_rgba(0,0,0,0.85),0_0_24px_rgba(129,140,248,0.38)]'
                : 'border-amber-500/35 bg-[#E6E2D8] shadow-[inset_0_2px_8px_rgba(0,0,0,0.12),0_0_18px_rgba(245,158,11,0.25)]'
          }`}
        >
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute left-3 text-amber-500 transition-opacity duration-300 ${
              isSwitchDark ? 'opacity-30' : 'opacity-0'
            }`}
          >
            <Sun className="h-3.5 w-3.5" />
          </span>
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute right-3 text-indigo-400 transition-opacity duration-300 ${
              isSwitchDark ? 'opacity-0' : 'opacity-35'
            }`}
          >
            <Moon className="h-3.5 w-3.5" />
          </span>

          <span
            style={{
              transform: isSwitchGray
                ? 'translate3d(21px, 0, 0)'
                : isSwitchDark
                  ? 'translate3d(42px, 0, 0)'
                  : 'translate3d(0px, 0, 0)',
              transition:
                'transform 480ms cubic-bezier(0.22, 1.18, 0.36, 1), background 420ms ease, box-shadow 420ms ease',
            }}
            className={`relative flex h-9 w-9 items-center justify-center rounded-full ${
              isSwitchGray
                ? 'bg-gradient-to-br from-[#FFF6E5] via-[#F5CA7E] to-[#A68449] text-slate-950 shadow-[0_0_18px_rgba(245,202,126,0.7),inset_0_1px_1px_rgba(255,255,255,0.85)]'
                : isSwitchDark
                  ? 'bg-gradient-to-br from-cyan-300 via-indigo-500 to-indigo-700 text-white shadow-[0_0_20px_rgba(103,232,249,0.85),inset_0_1px_1px_rgba(255,255,255,0.65)]'
                  : 'bg-gradient-to-br from-white via-amber-50 to-amber-200 text-amber-600 shadow-[0_2px_16px_rgba(245,158,11,0.6),inset_0_1px_1px_rgba(255,255,255,0.95)]'
            }`}
          >
            <Sun
              style={{
                transition: 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 260ms ease',
                transform: isSwitchDark && !isSwitchGray ? 'rotate(90deg) scale(0.45)' : 'rotate(0deg) scale(1)',
                opacity: isSwitchDark && !isSwitchGray ? 0 : 1,
              }}
              className="absolute h-4 w-4"
            />
            <Moon
              style={{
                transition: 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 260ms ease',
                transform: isSwitchDark && !isSwitchGray ? 'rotate(0deg) scale(1)' : 'rotate(-90deg) scale(0.45)',
                opacity: isSwitchDark && !isSwitchGray ? 1 : 0,
              }}
              className="absolute h-4 w-4"
            />
          </span>
        </button>
      </div>

      {/* Quiet Live Repainting Telemetry Bar */}
      <div
        ref={progressBarRef}
        style={{ opacity: 0 }}
        className="pointer-events-none absolute right-5 bottom-5 z-40 flex items-center gap-3 rounded-full border border-white/15 bg-black/82 px-4 py-1.5 text-white backdrop-blur-md transition-opacity duration-300"
      >
        <Sparkles className="h-3.5 w-3.5 text-cyan-300" />
        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-white/20">
          <div
            ref={progressFillRef}
            style={{ width: '0%' }}
            className="h-full rounded-full bg-gradient-to-r from-indigo-400 to-cyan-300"
          />
        </div>
        <span ref={progressTextRef} className="font-mono-tabular text-[11px]">
          repainting 0%
        </span>
      </div>
    </div>
  );
};

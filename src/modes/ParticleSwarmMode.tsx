import React, { useEffect, useId, useRef, useState } from 'react';
import {
  Home,
  Sun,
  Moon,
  Contrast,
  Search,
  Sliders,
  Compass,
  Bookmark,
  Layers,
  Sparkles,
} from 'lucide-react';
import { applyAtmosphereCssVars, clamp, lerp, smootherstep } from '../engine/spring';
import { acousticEngine } from '../engine/sound';

interface ModeProps {
  targetPhi: number;
  themeVersion?: number;
  onChangeTarget: (next: number) => void;
  soundEnabled: boolean;
}

type SwarmChoreography =
  | 'spiral'
  | 'meteor'
  | 'vortex'
  | 'lightning'
  | 'prism'
  | 'supernova'
  | 'kintsugi'
  | 'stormbolt';
type StormboltFormation = 'supercell' | 'bifurcated' | 'spider' | 'vortex' | 'megabolt';
type StormboltModeOption = 'auto' | StormboltFormation;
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
  { id: 'kintsugi', label: 'Kintsugi' },
  { id: 'stormbolt', label: 'Stormbolt' },
];

const STORMBOLT_FORMATIONS: StormboltFormation[] = [
  'supercell',
  'bifurcated',
  'spider',
  'vortex',
  'megabolt',
];

const STORMBOLT_OPTIONS: Array<{ id: StormboltModeOption; label: string }> = [
  { id: 'auto', label: 'Auto Mix' },
  { id: 'supercell', label: 'Supercell' },
  { id: 'bifurcated', label: 'Twin-Fork' },
  { id: 'spider', label: 'Spider Web' },
  { id: 'vortex', label: 'Ion Vortex' },
  { id: 'megabolt', label: 'Megabolt' },
];

const STORMBOLT_LABEL_MAP: Record<StormboltFormation, string> = {
  supercell: 'supercell crown',
  bifurcated: 'twin-fork arc',
  spider: 'anvil spider',
  vortex: 'ion vortex',
  megabolt: 'upward megabolt',
};

const PRISM_SPECTRUM = [
  '251, 113, 133', // rose-crimson
  '251, 191, 36',  // solar gold
  '52, 211, 153',  // emerald
  '56, 189, 248',  // cyan-sky
  '167, 139, 250', // electric violet
];

const SKYSHOT_PAIRS_DARK: Array<[string, string]> = [
  ['255, 224, 130', '56, 242, 255'],  // Champagne Gold -> Electric Cyan
  ['255, 206, 118', '244, 114, 182'], // Warm Gold -> Sakura Magenta
  ['255, 238, 178', '167, 139, 250'], // Titanium Spark -> Nebula Violet
  ['255, 214, 102', '251, 146, 60'],  // Brocade Crown Gold -> Molten Amber
  ['196, 236, 255', '96, 165, 250'],  // Ice Silver -> Royal Sapphire
];

const SKYSHOT_PAIRS_GRAY: Array<[string, string]> = [
  ['255, 244, 214', '245, 202, 126'], // Platinum -> Champagne Gold
  ['255, 224, 160', '251, 146, 60'],  // Pearl Gold -> Warm Amber
  ['226, 232, 240', '125, 211, 252'], // Liquid Silver -> Glacial Cyan
  ['254, 215, 170', '244, 114, 182'], // Rose Gold -> Dusk Blossom
  ['255, 236, 179', '196, 181, 253'], // Warm Ivory -> Soft Lavender
];

const SKYSHOT_PAIRS_LIGHT: Array<[string, string]> = [
  ['245, 158, 11', '225, 29, 72'],   // Solar Gold -> Crimson Ruby
  ['249, 115, 22', '124, 58, 237'],  // Tangerine -> Royal Violet
  ['234, 179, 8', '2, 132, 199'],    // Champagne -> Cobalt Cerulean
  ['236, 72, 153', '245, 158, 11'],  // Magenta -> Liquid Gold
  ['14, 165, 233', '79, 70, 229'],   // Azure -> Deep Indigo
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
    <div className={`h-full w-full p-5 sm:p-7 ${choreography === 'stormbolt' ? 'pb-16 sm:pb-16' : ''} ${bgClass}`}>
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
          {/* 8-Pattern Choreography Selector (Spiral, Meteor, Vortex, Tesla Arc, Prism Shards, Supernova, Kintsugi, Stormbolt) */}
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
                      ? pat.id === 'stormbolt'
                        ? isDark
                          ? 'bg-gradient-to-r from-[#E0F2FE] via-[#60A5FA] to-[#A78BFA] text-slate-950 shadow-[0_0_16px_rgba(96,165,250,0.68)]'
                          : isGray
                            ? 'bg-gradient-to-r from-[#BAE6FD] via-[#60A5FA] to-[#818CF8] text-slate-950 shadow-[0_0_14px_rgba(96,165,250,0.52)]'
                            : 'bg-gradient-to-r from-[#0F172A] via-[#1E3A8A] to-[#312E81] text-[#E0F2FE] shadow-sm'
                        : pat.id === 'kintsugi'
                          ? isDark
                            ? 'bg-gradient-to-r from-[#FEF08A] via-[#F59E0B] to-[#FBBF24] text-slate-950 shadow-[0_0_14px_rgba(245,158,11,0.58)]'
                            : isGray
                              ? 'bg-gradient-to-r from-[#FEF3C7] via-[#F59E0B] to-[#D97706] text-slate-950 shadow-[0_0_12px_rgba(245,158,11,0.48)]'
                              : 'bg-gradient-to-r from-[#292524] via-[#78350F] to-[#292524] text-[#FDE68A] shadow-sm'
                          : pat.id === 'supernova'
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
                last 24 hours · 8 kinetic repaint engines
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
  themeVersion = 0,
  onChangeTarget,
  soundEnabled,
}) => {
  const maskId = useId().replace(/:/g, '');
  const stageRef = useRef<HTMLDivElement | null>(null);
  const switchBtnRef = useRef<HTMLButtonElement | null>(null);
  const switchPulseRef = useRef<HTMLSpanElement | null>(null);
  const particleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const maskGroupRef = useRef<SVGGElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const progressTextRef = useRef<HTMLSpanElement | null>(null);
  const progressFillRef = useRef<HTMLDivElement | null>(null);

  const [choreography, setChoreography] = useState<SwarmChoreography>('spiral');
  const [stormMode, setStormMode] = useState<StormboltModeOption>('auto');
  const [activeStormName, setActiveStormName] = useState<StormboltFormation>('supercell');
  const choreoRef = useRef<SwarmChoreography>(choreography);
  const stormModeRef = useRef<StormboltModeOption>(stormMode);
  const stormCycleIdxRef = useRef<number>(0);
  useEffect(() => {
    choreoRef.current = choreography;
  }, [choreography]);
  useEffect(() => {
    stormModeRef.current = stormMode;
  }, [stormMode]);

  const targetTheme = phiToWorkspaceTheme(targetPhi);
  const [baseTheme, setBaseTheme] = useState<WorkspaceTheme>(targetTheme);
  const [incomingTheme, setIncomingTheme] = useState<WorkspaceTheme | null>(null);

  const animRef = useRef<{
    active: boolean;
    fromPhi: number;
    toPhi: number;
    currentPhi: number;
    targetTheme: WorkspaceTheme;
    pattern: SwarmChoreography;
    stormFormation: StormboltFormation;
    stormSeed: number;
    startTime: number;
    originX: number;
    originY: number;
    particles: SwarmParticle[];
  }>({
    active: false,
    fromPhi: themeToPhi(targetTheme),
    toPhi: themeToPhi(targetTheme),
    currentPhi: themeToPhi(targetTheme),
    targetTheme,
    pattern: 'spiral',
    stormFormation: 'supercell',
    stormSeed: 3.1,
    startTime: 0,
    originX: 900,
    originY: 48,
    particles: [],
  });

  const prevThemeRef = useRef<WorkspaceTheme>(targetTheme);
  const incomingThemeRef = useRef<WorkspaceTheme | null>(null);

  const triggerSwitchPulse = (nextTheme: WorkspaceTheme) => {
    const el = switchPulseRef.current;
    if (!el) return;
    const col =
      choreoRef.current === 'kintsugi'
        ? 'rgba(245, 185, 58, 0.85)'
        : nextTheme === 'dark'
          ? 'rgba(129, 140, 248, 0.78)'
          : nextTheme === 'gray'
            ? 'rgba(245, 202, 126, 0.78)'
            : 'rgba(245, 158, 11, 0.8)';
    el.style.borderColor = col;
    el.style.boxShadow = `0 0 22px ${col}`;
    el.animate(
      [
        { opacity: 0.92, transform: 'scale(0.92)' },
        { opacity: 0, transform: 'scale(1.42)' },
      ],
      { duration: 500, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
    );
  };

  useEffect(() => {
    const nextTheme = phiToWorkspaceTheme(targetPhi);
    if (nextTheme === prevThemeRef.current && !animRef.current.active) {
      applyAtmosphereCssVars(document.documentElement, targetPhi, true);
      document.documentElement.classList.toggle('dark', targetPhi >= 0.36);
      return;
    }

    // If user re-toggles mid-animation, commit active incoming layer to base cleanly (zero blink!)
    if (animRef.current.active && incomingThemeRef.current && incomingThemeRef.current !== nextTheme) {
      setBaseTheme(incomingThemeRef.current);
    }

    const fromPhi = animRef.current.active ? animRef.current.currentPhi : themeToPhi(prevThemeRef.current);
    const toPhi = themeToPhi(nextTheme);
    prevThemeRef.current = nextTheme;
    incomingThemeRef.current = nextTheme;
    triggerSwitchPulse(nextTheme);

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
          // MODE 6: SKYSHOT SUPERNOVA — Launches from bottom mortar to upper-sky apex, then explodes in weeping Hanabi arcs!
          const apexX = sw * 0.5;
          const apexY = sh * 0.30;
          const burstDist = Math.hypot(endX - apexX, endY - apexY);
          const maxBurstDist = Math.hypot(sw * 0.55, sh * 0.72);
          const burstDistNorm = clamp(burstDist / Math.max(1, maxBurstDist), 0, 1);
          const burstAng = Math.atan2(endY - apexY, endX - apexX);
          const loft = 54 + hash1 * 48 + Math.max(0, Math.sin(burstAng)) * 42;
          const spreadJitter = (hash2 - 0.5) * 0.22;

          startX = apexX;
          startY = apexY;
          // Explosive straight-outward high-velocity launch lofting slightly upward before gravity bends it into a willow!
          ctrl1X = apexX + Math.cos(burstAng + spreadJitter) * Math.max(62, burstDist * 0.58);
          ctrl1Y = apexY + Math.sin(burstAng + spreadJitter) * Math.max(54, burstDist * 0.56) - loft;
          // Graceful gravity-droop willow shoulder hovering right above target landing zone
          ctrl2X = lerp(apexX, endX, 0.86) + Math.cos(burstAng) * 18;
          ctrl2Y = endY - (26 + hash2 * 34);
          // Simultaneous aerial detonation at 0.43s with tight organic shell spread
          launchDelay = 0.43 + burstDistNorm * 0.08 + (idx % 4) * 0.012;
          flightDur = 0.58 + burstDistNorm * 0.44 + hash1 * 0.1;
        } else if (mode === 'kintsugi') {
          // MODE 7: KINTSUGI — Molten-gold fracture wave radiating from the switch, flipping 84 3D crystal-porcelain tiles!
          startX = endX;
          startY = endY;
          ctrl1X = endX + Math.cos(angle) * 28;
          ctrl1Y = endY + Math.sin(angle) * 28 - 22;
          ctrl2X = endX - Math.cos(angle) * 14;
          ctrl2Y = endY - Math.sin(angle) * 14 - 12;
          // Radial tectonic crack arrival delay from switch origin
          launchDelay = 0.16 + distNorm * 0.72 + (hash1 - 0.5) * 0.08;
          flightDur = 0.38 + hash2 * 0.14;
        } else if (mode === 'stormbolt') {
          // MODE 8: STORMBOLT — 5-Formation Meteorological Lightning Choreographies!
          const chosenStorm: StormboltFormation =
            stormModeRef.current === 'auto'
              ? STORMBOLT_FORMATIONS[stormCycleIdxRef.current % STORMBOLT_FORMATIONS.length]
              : stormModeRef.current;

          if (chosenStorm === 'bifurcated') {
            // Twin-Fork Arc: ignites outward from flanking twin impact zones (22% and 78%)!
            const leftDist = Math.hypot(endX - sw * 0.22, endY - sh * 0.62) / Math.hypot(sw * 0.45, sh * 0.6);
            const rightDist = Math.hypot(endX - sw * 0.78, endY - sh * 0.62) / Math.hypot(sw * 0.45, sh * 0.6);
            const nearestX = leftDist < rightDist ? sw * 0.22 : sw * 0.78;
            const dMin = Math.min(leftDist, rightDist);
            startX = nearestX + (hash1 - 0.5) * 44;
            startY = clamp(endY - 56 - hash2 * 36, 0, sh);
            ctrl1X = lerp(startX, endX, 0.45) + (hash2 - 0.5) * 62;
            ctrl1Y = lerp(startY, endY, 0.45) + (hash1 - 0.5) * 40;
            ctrl2X = lerp(startX, endX, 0.8) - (hash2 - 0.5) * 32;
            ctrl2Y = lerp(startY, endY, 0.8) + (hash1 - 0.5) * 24;
            launchDelay = 0.22 + dMin * 0.42 + hash1 * 0.05;
            flightDur = 0.22 + hash2 * 0.12;
          } else if (chosenStorm === 'spider') {
            // Anvil Spider Web: races horizontally across the top canopy, then rains down dart leaders!
            const canopyProgress = Math.abs(c / (cols - 1) - 0.5) * 2;
            startX = endX + (hash1 - 0.5) * 58;
            startY = sh * 0.08 + hash2 * 34;
            ctrl1X = lerp(startX, endX, 0.36) + (hash2 - 0.5) * 68;
            ctrl1Y = lerp(startY, endY, 0.38) + (hash1 - 0.5) * 28;
            ctrl2X = lerp(startX, endX, 0.76) + (hash1 - 0.5) * 34;
            ctrl2Y = lerp(startY, endY, 0.74) - (hash2 - 0.5) * 24;
            launchDelay = 0.2 + canopyProgress * 0.22 + (r / rows) * 0.28 + hash1 * 0.04;
            flightDur = 0.24 + hash2 * 0.12;
          } else if (chosenStorm === 'vortex') {
            // Ball Ion Vortex: detonates radially outward in a 360-degree coronal surge from stage center!
            const cxS = sw * 0.5;
            const cyS = sh * 0.48;
            const ang = Math.atan2(endY - cyS, endX - cxS);
            const radNorm = Math.hypot(endX - cxS, endY - cyS) / Math.hypot(sw * 0.55, sh * 0.55);
            startX = cxS + Math.cos(ang + 0.55) * 26;
            startY = cyS + Math.sin(ang + 0.55) * 26;
            ctrl1X = lerp(startX, endX, 0.42) + Math.cos(ang + Math.PI * 0.5) * 56;
            ctrl1Y = lerp(startY, endY, 0.42) + Math.sin(ang + Math.PI * 0.5) * 56;
            ctrl2X = lerp(startX, endX, 0.78) + Math.cos(ang - Math.PI * 0.5) * 26;
            ctrl2Y = lerp(startY, endY, 0.78) + Math.sin(ang - Math.PI * 0.5) * 26;
            launchDelay = 0.24 + radNorm * 0.44 + hash1 * 0.05;
            flightDur = 0.24 + hash2 * 0.12;
          } else if (chosenStorm === 'megabolt') {
            // Upward Ground-to-Cloud Megabolt: erupts BOTTOM-TO-TOP from the ground horizon ridge!
            const invRow = 1 - r / Math.max(1, rows - 1);
            const horizSpread = Math.abs(endX - sw * 0.52) / (sw * 0.55);
            startX = lerp(sw * 0.52, endX, 0.42) + (hash1 - 0.5) * 42;
            startY = clamp(endY + 76 + hash2 * 48, 0, sh);
            ctrl1X = lerp(startX, endX, 0.42) + (hash2 - 0.5) * 64;
            ctrl1Y = lerp(startY, endY, 0.42) - (hash1 - 0.5) * 34;
            ctrl2X = lerp(startX, endX, 0.8) - (hash2 - 0.5) * 36;
            ctrl2Y = lerp(startY, endY, 0.8) - (hash1 - 0.5) * 24;
            launchDelay = 0.22 + invRow * 0.34 + horizSpread * 0.22 + hash1 * 0.05;
            flightDur = 0.23 + hash2 * 0.12;
          } else {
            // Supercell Crown: cloud-to-ground megavolt strike corridors top-to-bottom
            const strikeCorridors = [sw * 0.24, sw * 0.52, sw * 0.78];
            const nearestX = strikeCorridors.reduce((best, sx) =>
              Math.abs(endX - sx) < Math.abs(endX - best) ? sx : best
            );
            const corrDist = Math.abs(endX - nearestX) / (sw * 0.32);
            startX = nearestX + (hash1 - 0.5) * 32;
            startY = clamp(endY - 68 - hash2 * 45, 0, sh);
            ctrl1X = lerp(startX, endX, 0.42) + (hash2 - 0.5) * 58;
            ctrl1Y = lerp(startY, endY, 0.42) + (hash1 - 0.5) * 42;
            ctrl2X = lerp(startX, endX, 0.78) - (hash2 - 0.5) * 36;
            ctrl2Y = lerp(startY, endY, 0.78) + (hash1 - 0.5) * 26;
            launchDelay = 0.23 + (r / rows) * 0.16 + corrDist * 0.34 + hash1 * 0.05;
            flightDur = 0.22 + hash2 * 0.12;
          }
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

    let resolvedFormation: StormboltFormation = 'supercell';
    let resolvedStormSeed = 3.1;
    if (mode === 'stormbolt') {
      resolvedFormation =
        stormModeRef.current === 'auto'
          ? STORMBOLT_FORMATIONS[stormCycleIdxRef.current % STORMBOLT_FORMATIONS.length]
          : stormModeRef.current;
      stormCycleIdxRef.current += 1;
      resolvedStormSeed = 2.4 + (stormCycleIdxRef.current * 4.73) % 29.3;
      setActiveStormName(resolvedFormation);
    }

    setIncomingTheme(nextTheme);
    animRef.current = {
      active: true,
      fromPhi,
      toPhi,
      currentPhi: fromPhi,
      targetTheme: nextTheme,
      pattern: mode,
      stormFormation: resolvedFormation,
      stormSeed: resolvedStormSeed,
      startTime: performance.now(),
      originX,
      originY,
      particles,
    };
  }, [targetPhi, themeVersion]);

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
        anim.pattern === 'lightning'
          ? 1.32
          : anim.pattern === 'supernova'
            ? 2.02
            : anim.pattern === 'kintsugi'
              ? 1.84
              : anim.pattern === 'stormbolt'
                ? 1.76
                : 1.48;
      const globalProgress = clamp(elapsed / totalDuration, 0, 1);

      // Authentic damped thunderclap micro-shake on stage during Stormbolt primary & secondary return-strokes!
      if (anim.pattern === 'stormbolt') {
        const shake1 = elapsed >= 0.21 && elapsed < 0.5 ? Math.exp(-(elapsed - 0.21) * 11) * 4.2 : 0;
        const shake2 = elapsed >= 0.35 && elapsed < 0.62 ? Math.exp(-(elapsed - 0.35) * 13) * 3.0 : 0;
        const amp = shake1 + shake2;
        if (amp > 0.12) {
          const sx = Math.sin(elapsed * 98) * amp;
          const sy = Math.cos(elapsed * 124) * amp * 0.72;
          stage.style.transform = `translate3d(${sx.toFixed(2)}px, ${sy.toFixed(2)}px, 0)`;
        } else if (stage.style.transform) {
          stage.style.transform = '';
        }
      } else if (stage.style.transform) {
        stage.style.transform = '';
      }

      const outerPhi = lerp(anim.fromPhi, anim.toPhi, smootherstep(globalProgress));
      anim.currentPhi = outerPhi;
      const tokens = applyAtmosphereCssVars(document.documentElement, outerPhi, true);
      document.documentElement.classList.toggle('dark', tokens.isDark);

      if (maskG) {
        const needed = anim.particles.length * 3 + 7;
        while (maskG.childNodes.length < needed) {
          const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
          c.setAttribute('fill', 'white');
          maskG.appendChild(c);
        }
      }

      const toDark = anim.targetTheme === 'dark';
      const toGray = anim.targetTheme === 'gray';
      const overLightBase = anim.fromPhi < 0.35;
      const isSkyshotLight = anim.pattern === 'supernova' && !toDark && !toGray;
      const isKintsugi = anim.pattern === 'kintsugi';
      const isStormbolt = anim.pattern === 'stormbolt';

      ctx.save();
      ctx.globalCompositeOperation = isSkyshotLight || isKintsugi || isStormbolt ? 'source-over' : 'lighter';

      // Initial Ignition Energy Shockwave pulsing right out of the switch thumb
      if (elapsed < 0.44) {
        const pInit = clamp(elapsed / 0.44, 0, 1);
        const ringR = Math.max(2, smootherstep(pInit) * 124);
        const ringAlpha = (1 - pInit) * 0.76;
        ctx.beginPath();
        ctx.arc(anim.originX, anim.originY, ringR, 0, Math.PI * 2);
        ctx.strokeStyle = toDark
          ? `rgba(99, 102, 241, ${ringAlpha.toFixed(3)})`
          : toGray
            ? `rgba(245, 202, 126, ${ringAlpha.toFixed(3)})`
            : `rgba(245, 158, 11, ${ringAlpha.toFixed(3)})`;
        ctx.lineWidth = 2.5 * (1 - pInit * 0.55);
        ctx.stroke();
      }

      // MODE 6: SKYSHOT SUPERNOVA — 4-Act Mortar Launch, Zenith Hanabi Chrysanthemum Burst, Inner Pistil & Satellite Peonies
      const apexX = sw * 0.5;
      const apexY = sh * 0.31;
      const launchX = sw * 0.5;
      const launchY = sh - 8;

      if (maskG) {
        const baseCoreIdx = anim.particles.length * 3;
        if (anim.pattern === 'supernova' && elapsed >= 0.43) {
          const coreWaveT = clamp((elapsed - 0.43) / 0.78, 0, 1);
          const easeOutWave = 1 - Math.pow(1 - coreWaveT, 2.35);
          const baseR = easeOutWave * Math.hypot(sw * 0.52, sh * 0.68) * 0.50;
          const centerC = maskG.childNodes[baseCoreIdx] as SVGCircleElement | undefined;
          if (centerC) {
            centerC.setAttribute('cx', apexX.toFixed(1));
            centerC.setAttribute('cy', apexY.toFixed(1));
            centerC.setAttribute('r', baseR.toFixed(1));
          }
          // 6 organic chrysanthemum petal lobes so the burst frontier ripples like a firework bloom (never a rigid circle!)
          for (let l = 0; l < 6; l++) {
            const lobeC = maskG.childNodes[baseCoreIdx + 1 + l] as SVGCircleElement | undefined;
            if (!lobeC) continue;
            const ang = (l / 6) * Math.PI * 2 + 0.35 + coreWaveT * 0.18;
            const lobeDist = baseR * (0.48 + (l % 2) * 0.18);
            const lobeR = baseR * (0.58 + (l % 3) * 0.08);
            lobeC.setAttribute('cx', (apexX + Math.cos(ang) * lobeDist).toFixed(1));
            lobeC.setAttribute('cy', (apexY + Math.sin(ang) * lobeDist).toFixed(1));
            lobeC.setAttribute('r', lobeR.toFixed(1));
          }
        } else {
          for (let l = 0; l < 7; l++) {
            const c = maskG.childNodes[baseCoreIdx + l] as SVGCircleElement | undefined;
            if (c) c.setAttribute('r', '0');
          }
        }
      }

      const skyshotPairs = toDark
        ? SKYSHOT_PAIRS_DARK
        : toGray
          ? SKYSHOT_PAIRS_GRAY
          : SKYSHOT_PAIRS_LIGHT;

      if (anim.pattern === 'supernova') {
        // ACT 1 (0.00s → 0.45s): Ground Mortar Ignition + Gravity-Decelerating Screaming Skyshot Comet Ascent!
        if (elapsed < 0.46) {
          ctx.save();
          // Use source-over when launching over bright Light Mode so the fiery rocket & smoke trail pop unmistakably!
          ctx.globalCompositeOperation = overLightBase ? 'source-over' : 'lighter';
          const riseT = clamp(elapsed / 0.42, 0, 1);
          const riseFrac = 1 - Math.pow(1 - riseT, 2.35);
          const wobble = Math.sin(riseT * 13.5) * 6.5 * (1 - riseT);
          const rocketX = launchX + wobble;
          const rocketY = lerp(launchY, apexY, riseFrac);
          const rocketFade = elapsed > 0.42 ? clamp(1 - (elapsed - 0.42) / 0.04, 0, 1) : 1;

          // Quick golden ignition fuse pulse zipping from switch thumb down into launch mortar (0.00s -> 0.16s)
          if (elapsed < 0.18) {
            const fuseT = clamp(elapsed / 0.16, 0, 1);
            const fx = lerp(anim.originX, launchX, smootherstep(fuseT));
            const fy = lerp(anim.originY, launchY, smootherstep(fuseT));
            const fuseGrad = ctx.createLinearGradient(anim.originX, anim.originY, fx, fy);
            fuseGrad.addColorStop(0, 'rgba(249, 115, 22, 0)');
            fuseGrad.addColorStop(0.6, overLightBase ? `rgba(234, 88, 12, ${(0.78 * (1 - fuseT * 0.35)).toFixed(3)})` : `rgba(${skyshotPairs[0][0]}, ${(0.7 * (1 - fuseT * 0.4)).toFixed(3)})`);
            fuseGrad.addColorStop(1, overLightBase ? `rgba(245, 158, 11, ${(0.95 * (1 - fuseT * 0.3)).toFixed(3)})` : `rgba(255, 255, 255, ${(0.95 * (1 - fuseT * 0.35)).toFixed(3)})`);
            ctx.strokeStyle = fuseGrad;
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.moveTo(anim.originX, anim.originY);
            ctx.lineTo(fx, fy);
            ctx.stroke();
          }

          // Bottom Mortar Muzzle Flash Bloom (0.00s -> 0.28s)
          if (elapsed < 0.28) {
            const mT = clamp(elapsed / 0.28, 0, 1);
            const mFade = Math.pow(1 - mT, 1.45);
            const mR = Math.max(10, lerp(36, 108, Math.sqrt(mT)));
            const muzG = ctx.createRadialGradient(launchX, launchY, 2, launchX, launchY, mR);
            muzG.addColorStop(0, `rgba(255, 252, 232, ${(0.96 * mFade).toFixed(3)})`);
            muzG.addColorStop(0.32, overLightBase ? `rgba(245, 158, 11, ${(0.85 * mFade).toFixed(3)})` : `rgba(${skyshotPairs[0][0]}, ${(0.68 * mFade).toFixed(3)})`);
            muzG.addColorStop(0.68, overLightBase ? `rgba(225, 29, 72, ${(0.38 * mFade).toFixed(3)})` : `rgba(249, 115, 22, ${(0.28 * mFade).toFixed(3)})`);
            muzG.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = muzG;
            ctx.beginPath();
            ctx.arc(launchX, launchY, mR, 0, Math.PI * 2);
            ctx.fill();
          }

          // Translucent warm-lit pyrotechnic smoke puffs drifting gently along the ascent track
          ctx.save();
          ctx.globalCompositeOperation = 'source-over';
          for (let sm = 0; sm < 10; sm++) {
            const smFrac = clamp(riseFrac - (sm + 1) * 0.08, 0, 1);
            if (smFrac <= 0.02) continue;
            const sy = lerp(launchY, apexY, smFrac);
            const sx = launchX + Math.sin(sm * 2.1 + elapsed * 3.2) * (5 + sm * 2.2);
            const sRad = Math.max(5, 11 + sm * 3.6);
            const sAlpha = (1 - sm / 10) * (overLightBase ? 0.24 : 0.15) * rocketFade;
            const smG = ctx.createRadialGradient(sx, sy, 1, sx, sy, sRad);
            smG.addColorStop(0, overLightBase ? `rgba(71, 85, 105, ${sAlpha.toFixed(3)})` : `rgba(218, 226, 244, ${sAlpha.toFixed(3)})`);
            smG.addColorStop(1, 'rgba(148, 163, 184, 0)');
            ctx.fillStyle = smG;
            ctx.beginPath();
            ctx.arc(sx, sy, sRad, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();

          // Blazing Tapered Titanium-Gold Ascent Tail
          const tailStartT = clamp(riseT - 0.36, 0, 1);
          const tailStartFrac = 1 - Math.pow(1 - tailStartT, 2.35);
          const tailY = lerp(launchY, apexY, tailStartFrac);
          const tailX = launchX + Math.sin(tailStartT * 13.5) * 6.5 * (1 - tailStartT);

          ctx.beginPath();
          for (let s = 0; s <= 14; s++) {
            const st = lerp(tailStartT, riseT, s / 14);
            const sf = 1 - Math.pow(1 - st, 2.35);
            const tx = launchX + Math.sin(st * 13.5) * 6.5 * (1 - st);
            const ty = lerp(launchY, apexY, sf);
            if (s === 0) ctx.moveTo(tx, ty);
            else ctx.lineTo(tx, ty);
          }

          if (overLightBase) {
            const shadowGrad = ctx.createLinearGradient(tailX, tailY, rocketX, rocketY);
            shadowGrad.addColorStop(0, 'rgba(30, 41, 59, 0)');
            shadowGrad.addColorStop(0.55, `rgba(194, 65, 12, ${(0.42 * rocketFade).toFixed(3)})`);
            shadowGrad.addColorStop(1, `rgba(225, 29, 72, ${(0.58 * rocketFade).toFixed(3)})`);
            ctx.strokeStyle = shadowGrad;
            ctx.lineWidth = 10.5;
            ctx.lineCap = 'round';
            ctx.stroke();
          }

          const plumeGrad = ctx.createLinearGradient(tailX, tailY, rocketX, rocketY);
          plumeGrad.addColorStop(0, 'rgba(249, 115, 22, 0)');
          plumeGrad.addColorStop(0.45, `rgba(249, 115, 22, ${(0.82 * rocketFade).toFixed(3)})`);
          plumeGrad.addColorStop(0.82, `rgba(251, 191, 36, ${(0.96 * rocketFade).toFixed(3)})`);
          plumeGrad.addColorStop(1, `rgba(255, 255, 255, ${(0.99 * rocketFade).toFixed(3)})`);
          ctx.strokeStyle = plumeGrad;
          ctx.lineWidth = 5.4;
          ctx.lineCap = 'round';
          ctx.stroke();

          ctx.strokeStyle = `rgba(255, 255, 255, ${(0.98 * rocketFade).toFixed(3)})`;
          ctx.lineWidth = 1.9;
          ctx.stroke();

          // 24 Trailing Charcoal-Gold Gravity Spark Embers cascading off the ascending skyshot shell!
          for (let sp = 0; sp < 24; sp++) {
            const age = (elapsed * 2.6 + sp * 0.13) % 0.42;
            const spawnT = clamp(riseT - age * 0.85, 0, 1);
            if (spawnT <= 0.02) continue;
            const spawnFrac = 1 - Math.pow(1 - spawnT, 2.35);
            const driftX = Math.sin(sp * 7.3) * (12 + age * 46);
            const gravityDrop = age * age * 145;
            const spX = launchX + Math.sin(spawnT * 13.5) * 6.5 * (1 - spawnT) + driftX;
            const spY = lerp(launchY, apexY, spawnFrac) + gravityDrop;
            const spAlpha = clamp(1 - age / 0.42, 0, 1) * 0.94 * rocketFade;
            const spR = Math.max(0.8, (2.0 + (sp % 3) * 0.6) * (1 - age * 1.3));
            ctx.fillStyle = overLightBase
              ? sp % 2 === 0
                ? `rgba(234, 88, 12, ${spAlpha.toFixed(3)})`
                : `rgba(217, 119, 6, ${spAlpha.toFixed(3)})`
              : sp % 3 === 0
                ? `rgba(255, 255, 255, ${spAlpha.toFixed(3)})`
                : `rgba(255, 212, 102, ${spAlpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(spX, spY, spR, 0, Math.PI * 2);
            ctx.fill();
          }

          // Incandescent Rising Skyshot Shell Head (swells dramatically during apogee hang-time!)
          const apogeePinch = riseT > 0.85 ? 1 + ((riseT - 0.85) / 0.15) * 0.9 : 1;
          const headR = Math.max(6, 22 * apogeePinch);
          const shellG = ctx.createRadialGradient(rocketX, rocketY, 1, rocketX, rocketY, headR);
          shellG.addColorStop(0, `rgba(255, 255, 255, ${(0.99 * rocketFade).toFixed(3)})`);
          shellG.addColorStop(0.32, overLightBase ? `rgba(245, 158, 11, ${(0.95 * rocketFade).toFixed(3)})` : `rgba(255, 224, 130, ${(0.9 * rocketFade).toFixed(3)})`);
          shellG.addColorStop(0.68, overLightBase ? `rgba(225, 29, 72, ${(0.45 * rocketFade).toFixed(3)})` : `rgba(249, 115, 22, ${(0.38 * rocketFade).toFixed(3)})`);
          shellG.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = shellG;
          ctx.beginPath();
          ctx.arc(rocketX, rocketY, headR, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // ACT 2A (0.43s → 1.55s): Background Aerial Concussion Shockwave Rings + Twin Festival Peonies (drawn behind foreground star flash)
        if (elapsed >= 0.43 && elapsed < 1.55) {
          const detT = clamp((elapsed - 0.43) / 0.96, 0, 1);
          const easeBlast = 1 - Math.pow(1 - detT, 2.75);
          const maxBlastR = Math.hypot(sw, sh) * 0.72;

          if (detT < 0.72) {
            const shockFade = Math.pow(1 - detT / 0.72, 1.45);
            const ring1R = Math.max(8, easeBlast * maxBlastR * 0.95);
            ctx.beginPath();
            ctx.arc(apexX, apexY, ring1R, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(${skyshotPairs[0][0]}, ${(0.52 * shockFade).toFixed(3)})`;
            ctx.lineWidth = Math.max(0.8, 3.0 * shockFade);
            ctx.stroke();

            const ring2R = Math.max(6, easeBlast * maxBlastR * 0.74);
            ctx.beginPath();
            ctx.arc(apexX, apexY, ring2R, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(${skyshotPairs[0][1]}, ${(0.4 * shockFade).toFixed(3)})`;
            ctx.lineWidth = Math.max(0.8, 1.9 * shockFade);
            ctx.stroke();
          }

          // Inner Hanabi Pistil Shell — 28 crisp symmetric jewel-stars expanding & drooping inside main crown!
          const pistilT = clamp((elapsed - 0.43) / 0.74, 0, 1);
          if (pistilT < 0.99) {
            const pEase = 1 - Math.pow(1 - pistilT, 2.6);
            const pTailEase = 1 - Math.pow(1 - clamp(pistilT - 0.14, 0, 1), 2.6);
            const pFade = pistilT > 0.58 ? clamp(1 - (pistilT - 0.58) / 0.42, 0, 1) : 1;
            const pGravity = pistilT * pistilT * 46;
            const pTailGravity = Math.pow(clamp(pistilT - 0.14, 0, 1), 2) * 46;
            const pistilMaxR = Math.min(sw, sh) * 0.22;

            for (let k = 0; k < 28; k++) {
              const ang = (k / 28) * Math.PI * 2 + 0.08;
              const ringScale = k % 2 === 0 ? 1.0 : 0.72;
              const rNow = pEase * pistilMaxR * ringScale;
              const rOld = pTailEase * pistilMaxR * ringScale;
              const x1 = apexX + Math.cos(ang) * rOld;
              const y1 = apexY + Math.sin(ang) * rOld + pTailGravity;
              const x2 = apexX + Math.cos(ang) * rNow;
              const y2 = apexY + Math.sin(ang) * rNow + pGravity;
              const pRgb = k % 2 === 0 ? skyshotPairs[0][1] : skyshotPairs[1][1];
              const twinkle = 0.72 + 0.28 * Math.sin(elapsed * 42 + k * 2.3);

              const pGrad = ctx.createLinearGradient(x1, y1, x2, y2);
              pGrad.addColorStop(0, `rgba(${pRgb}, 0)`);
              pGrad.addColorStop(0.65, `rgba(${pRgb}, ${(0.76 * pFade * twinkle).toFixed(3)})`);
              pGrad.addColorStop(1, `rgba(255, 255, 255, ${(0.96 * pFade * twinkle).toFixed(3)})`);
              ctx.strokeStyle = pGrad;
              ctx.lineWidth = k % 2 === 0 ? 2.1 : 1.45;
              ctx.lineCap = 'round';
              ctx.beginPath();
              ctx.moveTo(x1, y1);
              ctx.lineTo(x2, y2);
              ctx.stroke();

              ctx.fillStyle = `rgba(255, 255, 255, ${(0.96 * pFade * twinkle).toFixed(3)})`;
              ctx.beginPath();
              ctx.arc(x2, y2, Math.max(0.8, 2.0 * pFade), 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }

        // Twin Secondary Harmonic Festival Peony Skyshots (Left @ 0.58s & Right @ 0.74s)
        const satellites = [
          { x: sw * 0.20, y: sh * 0.34, t0: 0.58, maxR: 122, pair: skyshotPairs[1] },
          { x: sw * 0.80, y: sh * 0.32, t0: 0.74, maxR: 116, pair: skyshotPairs[2] },
        ];
        for (let sb = 0; sb < satellites.length; sb++) {
          const sat = satellites[sb];
          const sElapsed = elapsed - sat.t0;
          if (sElapsed <= 0 || sElapsed > 0.94) continue;
          const sT = clamp(sElapsed / 0.94, 0, 1);
          const sEase = 1 - Math.pow(1 - sT, 2.5);
          const sTailEase = 1 - Math.pow(1 - clamp(sT - 0.18, 0, 1), 2.5);
          const sFade = sT > 0.55 ? clamp(1 - (sT - 0.55) / 0.45, 0, 1) : 1;

          // Mini peony ignition flash
          if (sT < 0.26) {
            const mf = 1 - sT / 0.26;
            const mr = Math.max(6, lerp(18, 72, sT / 0.26));
            const mg = ctx.createRadialGradient(sat.x, sat.y, 1, sat.x, sat.y, mr);
            mg.addColorStop(0, `rgba(255, 255, 255, ${(0.95 * mf).toFixed(3)})`);
            mg.addColorStop(0.38, `rgba(${sat.pair[0]}, ${(0.64 * mf).toFixed(3)})`);
            mg.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = mg;
            ctx.beginPath();
            ctx.arc(sat.x, sat.y, mr, 0, Math.PI * 2);
            ctx.fill();
          }

          // 22 radial weeping golden-to-jewel satellite peony streaks
          const sGrav = sT * sT * 42;
          const sTailGrav = Math.pow(clamp(sT - 0.18, 0, 1), 2) * 42;
          for (let k = 0; k < 22; k++) {
            const ang = (k / 22) * Math.PI * 2 + sb * 0.35;
            const rScale = 0.78 + ((k * 37) % 10) * 0.032;
            const x1 = sat.x + Math.cos(ang) * (sTailEase * sat.maxR * rScale);
            const y1 = sat.y + Math.sin(ang) * (sTailEase * sat.maxR * rScale) + sTailGrav;
            const x2 = sat.x + Math.cos(ang) * (sEase * sat.maxR * rScale);
            const y2 = sat.y + Math.sin(ang) * (sEase * sat.maxR * rScale) + sGrav;
            const tipRgb = sT < 0.35 ? sat.pair[0] : sat.pair[1];
            const strobe = 0.7 + 0.3 * Math.sin(elapsed * 46 + k * 3.1 + sb);

            const sg = ctx.createLinearGradient(x1, y1, x2, y2);
            sg.addColorStop(0, `rgba(${sat.pair[0]}, 0)`);
            sg.addColorStop(0.62, `rgba(${tipRgb}, ${(0.82 * sFade * strobe).toFixed(3)})`);
            sg.addColorStop(1, `rgba(255, 255, 255, ${(0.96 * sFade * strobe).toFixed(3)})`);
            ctx.strokeStyle = sg;
            ctx.lineWidth = 1.8;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();

            ctx.fillStyle = `rgba(255, 255, 255, ${(0.92 * sFade * strobe).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(x2, y2, Math.max(0.7, 1.7 * sFade), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      let landedCount = 0;

      for (let i = 0; i < anim.particles.length; i++) {
        const p = anim.particles[i];
        const tFlight = clamp((elapsed - p.launchDelay) / p.flightDur, 0, 1);
        // Explosive air-drag ease-out for Skyshot Supernova (bursts fast out of shell, hangs & weeps gracefully!)
        const sFlight =
          anim.pattern === 'supernova'
            ? 1 - Math.pow(1 - tFlight, 2.55)
            : smootherstep(tFlight);

        const px = evalCubic(p.startX, p.ctrl1X, p.ctrl2X, p.endX, sFlight);
        const py = evalCubic(p.startY, p.ctrl1Y, p.ctrl2Y, p.endY, sFlight);

        const landTime = p.launchDelay + p.flightDur;
        const bloomT = clamp((elapsed - landTime) / (anim.pattern === 'supernova' ? 0.56 : 0.46), 0, 1);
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

        const skyPair = skyshotPairs[i % skyshotPairs.length];
        const rgbStr =
          anim.pattern === 'prism'
            ? PRISM_SPECTRUM[i % PRISM_SPECTRUM.length]
            : anim.pattern === 'supernova'
              ? tFlight < 0.38
                ? skyPair[0]
                : skyPair[1]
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
          // ACT 3 (0.43s → 1.98s): SKYSHOT HANABI BROCADE WILLOW STREAMERS + GRAVITY GOLD-DUST + CRACKLING CROSSETTE FINALE!
          if (elapsed >= p.launchDelay && tFlight < 0.996) {
            const tailSteps = 12;
            const tailSpan = 0.42;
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
            const strobe = 0.74 + 0.26 * Math.sin(elapsed * 42 + p.seed);

            // Razor-fine, luminous Hanabi Silk Brocade Willow Envelope (zero muddy overlap at zenith!)
            const outerGrad = ctx.createLinearGradient(tx0, ty0, px, py);
            outerGrad.addColorStop(0, `rgba(${skyPair[0]}, 0)`);
            outerGrad.addColorStop(0.38, `rgba(${skyPair[0]}, ${(0.38 * strobe).toFixed(3)})`);
            outerGrad.addColorStop(0.8, `rgba(${skyPair[1]}, ${(0.88 * strobe).toFixed(3)})`);
            outerGrad.addColorStop(1, `rgba(255, 255, 255, ${(0.98 * strobe).toFixed(3)})`);
            ctx.strokeStyle = outerGrad;
            ctx.lineWidth = Math.max(1.3, p.size * 1.45);
            ctx.lineCap = 'round';
            ctx.stroke();

            // Incandescent burning magnesium needle core
            const innerGrad = ctx.createLinearGradient(tx0, ty0, px, py);
            innerGrad.addColorStop(0, `rgba(${skyPair[0]}, 0)`);
            innerGrad.addColorStop(0.55, `rgba(${skyPair[1]}, ${(0.86 * strobe).toFixed(3)})`);
            innerGrad.addColorStop(1, 'rgba(255, 255, 255, 0.99)');
            ctx.strokeStyle = innerGrad;
            ctx.lineWidth = Math.max(0.8, p.size * 0.65);
            ctx.stroke();

            // Twinkling Incandescent Skyshot Star Head
            const headR = Math.max(2.6, p.size * 4.0 * strobe);
            const headGlow = ctx.createRadialGradient(px, py, 0.4, px, py, headR);
            headGlow.addColorStop(0, 'rgba(255, 255, 255, 0.99)');
            headGlow.addColorStop(0.34, `rgba(${rgbStr}, 0.85)`);
            headGlow.addColorStop(0.72, `rgba(${skyPair[0]}, 0.25)`);
            headGlow.addColorStop(1, `rgba(${rgbStr}, 0)`);
            ctx.fillStyle = headGlow;
            ctx.beginPath();
            ctx.arc(px, py, headR, 0, Math.PI * 2);
            ctx.fill();

            // Cascading gold-dust micro-embers drifting downward with gravity off the willow trail!
            if (sFlight > 0.16) {
              for (let e = 0; e < 2; e++) {
                const lag = 0.1 + e * 0.14;
                const tSpark = clamp(sFlight - lag, 0, 1);
                const sx =
                  evalCubic(p.startX, p.ctrl1X, p.ctrl2X, p.endX, tSpark) +
                  Math.sin(elapsed * 20 + p.seed + e * 4.1) * (5 + e * 4);
                const sy =
                  evalCubic(p.startY, p.ctrl1Y, p.ctrl2Y, p.endY, tSpark) +
                  (6 + e * 9) +
                  Math.cos(elapsed * 18 + p.seed) * 3;
                const sFlicker = 0.45 + 0.55 * Math.sin(elapsed * 52 + p.seed + e * 3.7);
                ctx.fillStyle =
                  e === 0
                    ? `rgba(255, 245, 210, ${(0.92 * sFlicker).toFixed(3)})`
                    : `rgba(${skyPair[0]}, ${(0.76 * sFlicker).toFixed(3)})`;
                ctx.beginPath();
                ctx.arc(sx, sy, Math.max(0.75, 1.45 - e * 0.35), 0, Math.PI * 2);
                ctx.fill();
              }
            }
          }

          // ACT 4 FINALE: Secondary Crackling Crossette Micro-Bursts + Sparkling Strobe Willow Embers!
          if (bloomT > 0.01 && bloomT < 0.88) {
            const subT = clamp(bloomT / 0.88, 0, 1);
            const subEase = 1 - Math.pow(1 - subT, 2.3);
            const subFade = Math.pow(1 - subT, 1.25);
            const gravDrop = subT * subT * 26;

            if (i % 2 === 0) {
              // 6-ray miniature crackling Crossette sub-firework popping at the willow tip!
              const rayCount = 6;
              const maxRayR = 24 + p.size * 9.5;
              const rNow = subEase * maxRayR;
              const rTail = Math.max(0, (subEase - 0.32) * maxRayR);
              for (let r = 0; r < rayCount; r++) {
                const rAng = (r / rayCount) * Math.PI * 2 + p.seed;
                const rx1 = p.endX + Math.cos(rAng) * rTail;
                const ry1 = p.endY + Math.sin(rAng) * rTail + gravDrop * 0.55;
                const rx2 = p.endX + Math.cos(rAng) * rNow;
                const ry2 = p.endY + Math.sin(rAng) * rNow + gravDrop;
                const crackle = 0.55 + 0.45 * Math.sin(elapsed * 64 + p.seed + r * 2.1);

                const cg = ctx.createLinearGradient(rx1, ry1, rx2, ry2);
                cg.addColorStop(0, `rgba(${skyPair[0]}, 0)`);
                cg.addColorStop(0.55, `rgba(${skyPair[1]}, ${(0.82 * subFade * crackle).toFixed(3)})`);
                cg.addColorStop(1, `rgba(255, 255, 255, ${(0.98 * subFade * crackle).toFixed(3)})`);
                ctx.strokeStyle = cg;
                ctx.lineWidth = Math.max(0.8, 1.75 * subFade);
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.moveTo(rx1, ry1);
                ctx.lineTo(rx2, ry2);
                ctx.stroke();

                // Tiny sparkling crackle ember tip
                ctx.fillStyle = `rgba(255, 255, 255, ${(0.95 * subFade * crackle).toFixed(3)})`;
                ctx.beginPath();
                ctx.arc(rx2, ry2, Math.max(0.6, 1.4 * subFade), 0, Math.PI * 2);
                ctx.fill();
              }
            } else {
              // Shimmering Silver-Gold Strobe Glint Starburst + Delicate Halo
              const ringR = Math.max(1.5, subEase * 44);
              ctx.beginPath();
              ctx.arc(p.endX, p.endY + gravDrop * 0.3, ringR, 0, Math.PI * 2);
              ctx.strokeStyle = `rgba(${skyPair[1]}, ${(subFade * 0.48).toFixed(3)})`;
              ctx.lineWidth = 1.25;
              ctx.stroke();

              const strobeOn = Math.sin(elapsed * 56 + p.seed) > -0.25;
              const starLen = (8 + p.size * 3.8) * Math.sin(clamp(subT * 2.1, 0, 1) * Math.PI);
              if (strobeOn && starLen > 0.8) {
                ctx.strokeStyle = isSkyshotLight ? `rgba(${skyPair[1]}, ${(subFade * 0.92).toFixed(3)})` : coreColor;
                ctx.globalAlpha = subFade * 0.95;
                ctx.lineWidth = 1.3;
                ctx.beginPath();
                ctx.moveTo(p.endX - starLen, p.endY + gravDrop * 0.5);
                ctx.lineTo(p.endX + starLen, p.endY + gravDrop * 0.5);
                ctx.moveTo(p.endX, p.endY + gravDrop * 0.5 - starLen);
                ctx.lineTo(p.endX, p.endY + gravDrop * 0.5 + starLen);
                ctx.stroke();
                ctx.globalAlpha = 1;
              }
            }
          }
        } else if (anim.pattern === 'kintsugi') {
          // MODE 7: KINTSUGI — 3D Floating Faceted Porcelain/Obsidian Tiles + Liquid 24K Gold Veins!
          const tileT = clamp((elapsed - p.launchDelay) / p.flightDur, 0, 1);
          if (tileT > 0 && tileT < 1) {
            const flipAngle = tileT * Math.PI;
            const cosFlip = Math.cos(flipAngle);
            const sinFlip = Math.sin(flipAngle);
            const liftY = -Math.sin(tileT * Math.PI) * (18 + p.size * 5);
            const tileR = 24 + (p.seed % 11) * 1.4;
            const scaleY = Math.max(0.08, Math.abs(cosFlip));
            const fade = Math.sin(tileT * Math.PI);

            // Tile body shifts from outgoing ceramic/obsidian to incoming forged material right at 90deg edge-on!
            const showingNewFace = cosFlip < 0;
            const bodyFill = showingNewFace
              ? toDark
                ? `rgba(22, 28, 48, ${(0.88 * fade).toFixed(3)})`
                : toGray
                  ? `rgba(66, 72, 86, ${(0.88 * fade).toFixed(3)})`
                  : `rgba(248, 245, 236, ${(0.92 * fade).toFixed(3)})`
              : overLightBase
                ? `rgba(234, 229, 218, ${(0.88 * fade).toFixed(3)})`
                : `rgba(26, 31, 48, ${(0.88 * fade).toFixed(3)})`;

            const goldRgb = toDark ? '251, 191, 36' : toGray ? '245, 202, 126' : '217, 119, 6';
            const goldCore = toDark ? '255, 247, 204' : '255, 244, 198';

            ctx.save();
            ctx.translate(p.endX, p.endY + liftY);
            ctx.rotate(p.lobeAngle * 0.45 + sinFlip * 0.28);
            ctx.scale(1, scaleY);

            // Soft floating drop shadow under lifted crystal tile
            ctx.fillStyle = `rgba(8, 10, 18, ${(0.22 * fade).toFixed(3)})`;
            ctx.beginPath();
            for (let v = 0; v < 6; v++) {
              const va = (v / 6) * Math.PI * 2 + p.lobeAngle * 0.2;
              const vr = tileR * (0.86 + ((v * 3 + Math.floor(p.seed)) % 3) * 0.12);
              const vx = Math.cos(va) * vr + 4;
              const vy = Math.sin(va) * vr + 7;
              if (v === 0) ctx.moveTo(vx, vy);
              else ctx.lineTo(vx, vy);
            }
            ctx.closePath();
            ctx.fill();

            // Faceted hexagonal porcelain/obsidian shard
            ctx.beginPath();
            for (let v = 0; v < 6; v++) {
              const va = (v / 6) * Math.PI * 2 + p.lobeAngle * 0.2;
              const vr = tileR * (0.86 + ((v * 3 + Math.floor(p.seed)) % 3) * 0.12);
              const vx = Math.cos(va) * vr;
              const vy = Math.sin(va) * vr;
              if (v === 0) ctx.moveTo(vx, vy);
              else ctx.lineTo(vx, vy);
            }
            ctx.closePath();
            ctx.fillStyle = bodyFill;
            ctx.fill();

            // Incandescent 24K Molten Gold Kintsugi Soldered Rim!
            ctx.strokeStyle = `rgba(${goldRgb}, ${(0.92 * fade).toFixed(3)})`;
            ctx.lineWidth = 3.2;
            ctx.stroke();

            ctx.strokeStyle = `rgba(${goldCore}, ${(0.95 * fade).toFixed(3)})`;
            ctx.lineWidth = 1.1;
            ctx.stroke();

            // Specular glint flash right as the shard turns edge-on to catch studio light
            const edgeFlash = Math.pow(Math.max(0, 1 - Math.abs(cosFlip) * 2.2), 2);
            if (edgeFlash > 0.05) {
              ctx.fillStyle = `rgba(255, 251, 232, ${(0.88 * edgeFlash).toFixed(3)})`;
              ctx.fill();
            }
            ctx.restore();

            // Molten gold leaf sparks flinging off the rotating seam
            for (let sp = 0; sp < 3; sp++) {
              const spAng = p.lobeAngle + sp * 2.1 + tileT * 2.4;
              const spDist = tileR * (0.7 + tileT * 1.15);
              const sx = p.endX + Math.cos(spAng) * spDist;
              const sy = p.endY + liftY + Math.sin(spAng) * spDist + tileT * tileT * 16;
              ctx.fillStyle = `rgba(${goldCore}, ${(0.88 * fade).toFixed(3)})`;
              ctx.beginPath();
              ctx.arc(sx, sy, Math.max(0.8, 1.9 * fade), 0, Math.PI * 2);
              ctx.fill();
            }
          }
        } else if (anim.pattern === 'stormbolt') {
          // MODE 8: STORMBOLT — Refined ionized ozone embers & micro-sparks (zero vertical stick clutter over hero bolts!)
          if (elapsed >= p.launchDelay && bloomT < 0.72) {
            const sparkT = clamp((elapsed - p.launchDelay) / (p.flightDur + 0.34), 0, 1);
            const fade = Math.sin(sparkT * Math.PI) * (1 - sparkT * 0.45);
            if (fade > 0.05) {
              const boltBlue = toDark ? '96, 165, 250' : toGray ? '125, 211, 252' : '59, 130, 246';
              const boltViolet = toDark ? '167, 139, 250' : '129, 140, 248';

              // Soft localized ionized plasma ember drifting along the electromagnetic wavefront
              const emberR = Math.max(2, (5.5 + p.size * 1.4) * fade);
              const eg = ctx.createRadialGradient(px, py, 0.4, px, py, emberR);
              eg.addColorStop(0, `rgba(255, 255, 255, ${(fade * 0.85).toFixed(3)})`);
              eg.addColorStop(0.42, `rgba(${boltBlue}, ${(fade * 0.48).toFixed(3)})`);
              eg.addColorStop(1, `rgba(${boltViolet}, 0)`);
              ctx.fillStyle = eg;
              ctx.beginPath();
              ctx.arc(px, py, emberR, 0, Math.PI * 2);
              ctx.fill();

              // Crisp tiny forked static discharge micro-spark on select landing nodes (no long vertical sticks!)
              if (i % 4 === 0 && bloomT > 0.02 && bloomT < 0.58) {
                const microFade = Math.sin(clamp(bloomT / 0.58, 0, 1) * Math.PI) * fade;
                const spLen = 10 + (p.seed % 9);
                const spAng = p.lobeAngle + Math.sin(elapsed * 26 + p.seed) * 0.4;
                const mx = p.endX + Math.cos(spAng) * spLen * 0.52 + Math.sin(p.seed * 3.1) * 4;
                const my = p.endY + Math.sin(spAng) * spLen * 0.52 + Math.cos(p.seed * 2.7) * 4;
                const ex = p.endX + Math.cos(spAng) * spLen;
                const ey = p.endY + Math.sin(spAng) * spLen;
                ctx.beginPath();
                ctx.moveTo(p.endX, p.endY);
                ctx.lineTo(mx, my);
                ctx.lineTo(ex, ey);
                ctx.strokeStyle = `rgba(${boltBlue}, ${(microFade * 0.62).toFixed(3)})`;
                ctx.lineWidth = 1.6;
                ctx.lineCap = 'round';
                ctx.stroke();
                ctx.strokeStyle = `rgba(240, 249, 255, ${(microFade * 0.88).toFixed(3)})`;
                ctx.lineWidth = 0.75;
                ctx.stroke();
              }

              // Delicate drifting electrostatic ozone sparks
              const spAng = p.lobeAngle + sparkT * 2.1;
              const d = smootherstep(sparkT) * 26;
              const sx = p.endX + Math.cos(spAng) * d;
              const sy = p.endY + Math.sin(spAng) * d;
              ctx.fillStyle = `rgba(224, 242, 254, ${(fade * 0.82).toFixed(3)})`;
              ctx.beginPath();
              ctx.arc(sx, sy, Math.max(0.65, 1.45 * fade), 0, Math.PI * 2);
              ctx.fill();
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
        if (
          anim.pattern !== 'prism' &&
          anim.pattern !== 'supernova' &&
          anim.pattern !== 'kintsugi' &&
          anim.pattern !== 'stormbolt' &&
          bloomT > 0.01 &&
          bloomT < 0.72
        ) {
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

      // KINTSUGI ACT 1 & ACT 3 OVERLAY: Branching Molten 24K Gold Tectonic Fracture Veins + Annealing Shockwave!
      if (anim.pattern === 'kintsugi') {
        const crackProgress = clamp(elapsed / 0.88, 0, 1);
        const crackFade =
          elapsed < 0.14
            ? elapsed / 0.14
            : elapsed < 1.28
              ? 1
              : clamp(1 - (elapsed - 1.28) / 0.56, 0, 1);

        if (crackFade > 0.01) {
          ctx.save();
          ctx.globalCompositeOperation = toDark ? 'lighter' : 'source-over';
          const maxReach = Math.hypot(sw, sh) * 1.12;
          const veinCount = 14;
          const goldOuter = toDark ? '245, 178, 52' : '217, 119, 6';
          const goldInner = '255, 248, 212';

          for (let v = 0; v < veinCount; v++) {
            const baseAng = (v / veinCount) * Math.PI * 2 + 0.19;
            const reach = smootherstep(crackProgress) * maxReach * (0.78 + (v % 3) * 0.12);
            const segs = 9;
            let cxPrev = anim.originX;
            let cyPrev = anim.originY;

            ctx.beginPath();
            ctx.moveTo(cxPrev, cyPrev);
            let tipX = cxPrev;
            let tipY = cyPrev;

            for (let s = 1; s <= segs; s++) {
              const frac = s / segs;
              const d = frac * reach;
              const jitter = Math.sin(v * 7.3 + s * 4.1) * 28 * frac;
              const perp = baseAng + Math.PI * 0.5;
              const nx = anim.originX + Math.cos(baseAng) * d + Math.cos(perp) * jitter;
              const ny = anim.originY + Math.sin(baseAng) * d + Math.sin(perp) * jitter;
              ctx.lineTo(nx, ny);
              tipX = nx;
              tipY = ny;

              // Delicate forked tributary vein branching off mid-fracture
              if (s === 4 || s === 7) {
                const forkAng = baseAng + (s === 4 ? 0.52 : -0.48);
                const forkLen = reach * 0.24;
                ctx.moveTo(nx, ny);
                ctx.lineTo(
                  nx + Math.cos(forkAng) * forkLen * 0.55 + Math.sin(v + s) * 12,
                  ny + Math.sin(forkAng) * forkLen * 0.55
                );
                ctx.lineTo(nx + Math.cos(forkAng) * forkLen, ny + Math.sin(forkAng) * forkLen);
                ctx.moveTo(nx, ny);
              }
              cxPrev = nx;
              cyPrev = ny;
            }

            // Wide warm molten-gold aura
            ctx.strokeStyle = `rgba(${goldOuter}, ${(0.44 * crackFade).toFixed(3)})`;
            ctx.lineWidth = 7.5;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.stroke();

            // Rich 24K liquid gold vein
            ctx.strokeStyle = `rgba(251, 191, 36, ${(0.9 * crackFade).toFixed(3)})`;
            ctx.lineWidth = 2.6;
            ctx.stroke();

            // White-hot incandescent molten centerline
            ctx.strokeStyle = `rgba(${goldInner}, ${(0.95 * crackFade).toFixed(3)})`;
            ctx.lineWidth = 1.05;
            ctx.stroke();

            // Sizzling spark bloom right at the advancing fracture tip during Act 1
            if (crackProgress < 0.96) {
              const tipGlow = ctx.createRadialGradient(tipX, tipY, 0.5, tipX, tipY, 16);
              tipGlow.addColorStop(0, `rgba(255, 255, 240, ${(0.95 * crackFade).toFixed(3)})`);
              tipGlow.addColorStop(0.45, `rgba(251, 191, 36, ${(0.62 * crackFade).toFixed(3)})`);
              tipGlow.addColorStop(1, 'rgba(251, 191, 36, 0)');
              ctx.fillStyle = tipGlow;
              ctx.beginPath();
              ctx.arc(tipX, tipY, 16, 0, Math.PI * 2);
              ctx.fill();
            }
          }

          // Act 3: Final Liquid-Gold Annealing Shockwave Ring sealing the newly forged workspace!
          if (elapsed > 0.92) {
            const sealP = clamp((elapsed - 0.92) / 0.88, 0, 1);
            const sealR = Math.max(8, smootherstep(sealP) * maxReach);
            const sealFade = Math.sin(sealP * Math.PI);
            ctx.strokeStyle = `rgba(251, 191, 36, ${(0.52 * sealFade).toFixed(3)})`;
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.arc(anim.originX, anim.originY, sealR, 0, Math.PI * 2);
            ctx.stroke();

            ctx.strokeStyle = `rgba(255, 251, 224, ${(0.88 * sealFade).toFixed(3)})`;
            ctx.lineWidth = 1.5;
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // STORMBOLT MULTI-FORMATION METEOROLOGICAL LIGHTNING ENGINE (5 Distinct Non-Repetitive Architectures!)
      // 1. Supercell Crown | 2. Twin-Fork Arc | 3. Anvil Spider Web | 4. Ball Ion Vortex | 5. Upward Megabolt
      if (anim.pattern === 'stormbolt') {
        const stormFade =
          elapsed < 0.12
            ? elapsed / 0.12
            : elapsed < 0.96
              ? 1
              : clamp(1 - (elapsed - 0.96) / 0.66, 0, 1);

        if (stormFade > 0.01) {
          ctx.save();
          const formation = anim.stormFormation;
          const seedBase = anim.stormSeed;

          // Distinct plasma color signatures per formation (high-CRI atmospheric discharge chemistry!)
          const palette =
            formation === 'megabolt'
              ? { outer: '192, 132, 252', mid: '129, 140, 248', hot: '252, 231, 243', cloud: '167, 139, 250' } // Positive Megabolt & Red-Violet Sprite
              : formation === 'vortex'
                ? { outer: '56, 189, 248', mid: '103, 232, 249', hot: '254, 249, 195', cloud: '56, 189, 248' } // Ion Ball-Lightning Cyan-Gold
                : formation === 'spider'
                  ? { outer: '147, 197, 253', mid: '96, 165, 250', hot: '240, 249, 255', cloud: '125, 211, 252' } // Anvil Crawler Glacial Sapphire
                  : formation === 'bifurcated'
                    ? { outer: '139, 92, 246', mid: '56, 189, 248', hot: '248, 250, 252', cloud: '96, 165, 250' } // Twin-Fork Cobalt-Violet
                    : { outer: '129, 140, 248', mid: '96, 165, 250', hot: '255, 255, 255', cloud: '125, 211, 252' }; // Supercell Crown

          // 1. Gathering Supercell Storm-Front Canopy & Layered Cumulonimbus Silhouettes
          const canopyAlpha = stormFade * lerp(0.76, 0.28, clamp(elapsed / 1.24, 0, 1));
          const canopyG = ctx.createLinearGradient(0, 0, 0, sh);
          canopyG.addColorStop(0, `rgba(5, 8, 22, ${clamp(canopyAlpha * 1.18, 0, 0.9).toFixed(3)})`);
          canopyG.addColorStop(0.36, `rgba(12, 19, 44, ${(canopyAlpha * 0.72).toFixed(3)})`);
          canopyG.addColorStop(0.74, `rgba(16, 24, 52, ${(canopyAlpha * 0.36).toFixed(3)})`);
          canopyG.addColorStop(1, `rgba(12, 18, 38, ${(canopyAlpha * 0.2).toFixed(3)})`);
          ctx.fillStyle = canopyG;
          ctx.fillRect(0, 0, sw, sh);

          // High-Speed Camera Lightning Return-Stroke + Double Re-Strike Flicker Envelope
          const pulseMain =
            elapsed >= 0.21
              ? Math.exp(-Math.pow((elapsed - 0.238) / 0.048, 2)) * 1.0
              : 0;
          const pulseRestrike1 =
            elapsed >= 0.33
              ? Math.exp(-Math.pow((elapsed - 0.375) / 0.044, 2)) * 0.88
              : 0;
          const pulseRestrike2 =
            elapsed >= 0.45
              ? Math.exp(-Math.pow((elapsed - 0.5) / 0.064, 2)) * 0.5
              : 0;
          const afterGlow =
            elapsed >= 0.22 ? clamp(1 - (elapsed - 0.22) / 0.84, 0, 1) * 0.36 : 0;
          const boltIntensity = clamp(
            Math.max(pulseMain, pulseRestrike1, pulseRestrike2) + afterGlow,
            0,
            1.15
          );
          const flashPeak = clamp(pulseMain * 0.94 + pulseRestrike1 * 0.74 + pulseRestrike2 * 0.38, 0, 1);

          // 2. Volumetric Back-Lit Cumulonimbus Thunderhead Cloud Banks along the upper horizon
          const cloudAnchors =
            formation === 'bifurcated'
              ? [0.22, 0.5, 0.78]
              : formation === 'spider'
                ? [0.16, 0.38, 0.62, 0.84]
                : formation === 'vortex'
                  ? [0.35, 0.5, 0.65]
                  : [0.24, 0.52, 0.78];

          ctx.save();
          ctx.globalCompositeOperation = 'screen';
          for (let c = 0; c < cloudAnchors.length; c++) {
            const cxCloud = sw * cloudAnchors[c];
            const cyCloud = formation === 'megabolt' ? sh * 0.06 : sh * 0.04;
            const cRad = sw * (0.24 + (c % 2) * 0.08);
            const cloudGlow = clamp((flashPeak * 0.62 + afterGlow * 0.45) * stormFade, 0, 0.85);
            if (cloudGlow > 0.02) {
              const cg = ctx.createRadialGradient(cxCloud, cyCloud, 12, cxCloud, cyCloud + 18, cRad);
              cg.addColorStop(0, `rgba(242, 248, 255, ${(cloudGlow * 0.72).toFixed(3)})`);
              cg.addColorStop(0.32, `rgba(${palette.cloud}, ${(cloudGlow * 0.44).toFixed(3)})`);
              cg.addColorStop(0.7, `rgba(${palette.outer}, ${(cloudGlow * 0.15).toFixed(3)})`);
              cg.addColorStop(1, `rgba(${palette.outer}, 0)`);
              ctx.fillStyle = cg;
              ctx.beginPath();
              ctx.ellipse(cxCloud, cyCloud + 14, cRad, sh * 0.28, 0, 0, Math.PI * 2);
              ctx.fill();
            }
          }

          // Full-stage atmospheric sheet-lightning illumination wash
          if (flashPeak > 0.03) {
            const flashX = formation === 'vortex' ? sw * 0.5 : sw * 0.52;
            const flashY = formation === 'megabolt' ? sh * 0.78 : formation === 'vortex' ? sh * 0.48 : sh * 0.16;
            const sheetG = ctx.createRadialGradient(flashX, flashY, 18, flashX, sh * 0.46, Math.max(sw, sh) * 0.88);
            sheetG.addColorStop(0, `rgba(240, 248, 255, ${(flashPeak * 0.5).toFixed(3)})`);
            sheetG.addColorStop(0.34, `rgba(${palette.mid}, ${(flashPeak * 0.26).toFixed(3)})`);
            sheetG.addColorStop(0.72, `rgba(${palette.outer}, ${(flashPeak * 0.11).toFixed(3)})`);
            sheetG.addColorStop(1, `rgba(${palette.outer}, 0)`);
            ctx.fillStyle = sheetG;
            ctx.fillRect(0, 0, sw, sh);
          }
          ctx.restore();

          // 3. Wind-Driven Slanted Storm Rain Streaks illuminated dynamically by the lightning flash
          const rainVis = clamp(flashPeak * 0.92 + stormFade * 0.24, 0, 1);
          if (rainVis > 0.05) {
            ctx.save();
            ctx.strokeStyle = `rgba(214, 238, 255, ${(rainVis * 0.34).toFixed(3)})`;
            ctx.lineWidth = 1.05;
            ctx.lineCap = 'round';
            const slant = formation === 'megabolt' ? -0.18 : formation === 'bifurcated' ? 0.32 : 0.26;
            for (let r = 0; r < 52; r++) {
              const rx = (((r * 137.5 + seedBase * 11) % 100) / 100) * sw;
              const ry = ((((r * 73.1 + elapsed * 820) % (sh + 120)) + (sh + 120)) % (sh + 120)) - 60;
              const rLen = 20 + (r % 4) * 9;
              ctx.beginPath();
              ctx.moveTo(rx, ry);
              ctx.lineTo(rx - rLen * slant, ry + rLen);
              ctx.stroke();
            }
            ctx.restore();
          }

          // Flexible Lichtenberg Plasma Arc Drawer (supports vertical, horizontal, angled, upward & helical channels!)
          const drawPlasmaBolt = (
            startX: number,
            startY: number,
            endX: number,
            endY: number,
            reachFrac: number,
            strength: number,
            seedOffset: number,
            opts: {
              primary?: boolean;
              jagScale?: number;
              branchCount?: number;
              branchBias?: number;
              impactGlow?: boolean;
              helical?: boolean;
            } = {}
          ) => {
            if (strength <= 0.02 || reachFrac <= 0.02) return;
            const primary = opts.primary ?? false;
            const jagScale = opts.jagScale ?? 1.0;
            const branchCount = opts.branchCount ?? (primary ? 5 : 3);
            const impactGlow = opts.impactGlow ?? true;
            const dx = endX - startX;
            const dy = endY - startY;
            const dist = Math.max(12, Math.hypot(dx, dy));
            const dirX = dx / dist;
            const dirY = dy / dist;
            const perpX = -dirY;
            const perpY = dirX;
            const baseAng = Math.atan2(dy, dx);

            const segs = primary ? 18 : 11;
            const maxSeg = Math.max(1, Math.floor(segs * clamp(reachFrac, 0, 1)));
            const pts: Array<{ x: number; y: number }> = [{ x: startX, y: startY }];
            const channelJitter = Math.floor(elapsed * 20) * 0.15;

            for (let s = 1; s <= maxSeg; s++) {
              const u = s / segs;
              const envelope = Math.sin(u * Math.PI);
              const baseJag =
                (Math.sin(s * 5.9 + seedOffset) * 32 +
                  Math.cos(s * 11.7 + seedOffset * 1.63 + channelJitter) * 15) *
                envelope *
                jagScale *
                (primary ? 1.12 : 0.78);
              const spiral = opts.helical
                ? Math.sin(u * Math.PI * 5.5 + elapsed * 14 + seedOffset) * 28 * envelope
                : 0;
              const offset = baseJag + spiral;
              pts.push({
                x: lerp(startX, endX, u) + perpX * offset,
                y: lerp(startY, endY, u) + perpY * offset,
              });
            }

            const tracePath = (pList: Array<{ x: number; y: number }>) => {
              ctx.beginPath();
              ctx.moveTo(pList[0].x, pList[0].y);
              for (let k = 1; k < pList.length; k++) {
                ctx.lineTo(pList[k].x, pList[k].y);
              }
            };

            ctx.save();
            ctx.globalCompositeOperation = 'screen';
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';

            // Layer A: Wide Ultraviolet-Indigo / Ionized Nitrogen Corona Bloom
            tracePath(pts);
            ctx.strokeStyle = `rgba(${palette.outer}, ${(strength * (primary ? 0.46 : 0.28)).toFixed(3)})`;
            ctx.lineWidth = primary ? 24 : 12;
            ctx.stroke();

            // Layer B: High-Voltage Electric Plasma Sheath
            tracePath(pts);
            ctx.strokeStyle = `rgba(${palette.mid}, ${(strength * (primary ? 0.88 : 0.66)).toFixed(3)})`;
            ctx.lineWidth = primary ? 8.8 : 4.6;
            ctx.stroke();

            // Layer C: Blinding Incandescent White-Hot Return-Stroke Core
            tracePath(pts);
            ctx.strokeStyle = `rgba(${palette.hot}, ${clamp(strength * 1.15, 0, 1).toFixed(3)})`;
            ctx.lineWidth = primary ? 3.2 : 1.75;
            ctx.stroke();

            // Layer D: Recursive Jagged Lichtenberg Forks branching naturally along the channel direction
            for (let b = 0; b < branchCount; b++) {
              const fracIdx = Math.floor(lerp(2, segs - 3, (b + 0.5) / Math.max(1, branchCount)));
              if (fracIdx >= pts.length) continue;
              const origin = pts[fracIdx];
              const dirSign = (fracIdx + Math.round(seedOffset) + b) % 2 === 0 ? 1 : -1;
              const bLen = (primary ? 132 : 76) * (0.62 + (b % 3) * 0.22);
              const bAng = baseAng + (opts.branchBias ?? 0) + dirSign * (0.36 + (b % 3) * 0.17);
              const bPerpX = -Math.sin(bAng);
              const bPerpY = Math.cos(bAng);
              const bPts: Array<{ x: number; y: number }> = [origin];
              for (let bs = 1; bs <= 5; bs++) {
                const bu = bs / 5;
                const bJag = Math.sin(bs * 6.4 + seedOffset + b * 2.1) * 14 * bu;
                bPts.push({
                  x: origin.x + Math.cos(bAng) * bLen * bu + bPerpX * bJag,
                  y: origin.y + Math.sin(bAng) * bLen * bu + bPerpY * bJag,
                });
              }
              tracePath(bPts);
              ctx.strokeStyle = `rgba(${palette.mid}, ${(strength * 0.64).toFixed(3)})`;
              ctx.lineWidth = primary ? 3.4 : 1.9;
              ctx.stroke();

              tracePath(bPts);
              ctx.strokeStyle = `rgba(${palette.hot}, ${(strength * 0.92).toFixed(3)})`;
              ctx.lineWidth = primary ? 1.3 : 0.85;
              ctx.stroke();

              if (primary && bPts.length > 3) {
                const tw0 = bPts[2];
                const twAng = bAng + dirSign * 0.5;
                ctx.beginPath();
                ctx.moveTo(tw0.x, tw0.y);
                ctx.lineTo(tw0.x + Math.cos(twAng) * 26, tw0.y + Math.sin(twAng) * 24);
                ctx.lineTo(tw0.x + Math.cos(twAng) * 48 + dirSign * 7, tw0.y + Math.sin(twAng) * 44);
                ctx.strokeStyle = `rgba(186, 230, 253, ${(strength * 0.72).toFixed(3)})`;
                ctx.lineWidth = 0.95;
                ctx.stroke();
              }
            }

            // Impact Explosion Glow & Spark Shower where the bolt terminates
            if (impactGlow && reachFrac >= 0.94 && strength > 0.14) {
              const tip = pts[pts.length - 1];
              const blastR = primary ? 90 * strength : 50 * strength;
              const impG = ctx.createRadialGradient(tip.x, tip.y, 1, tip.x, tip.y, Math.max(8, blastR));
              impG.addColorStop(0, `rgba(255, 255, 255, ${clamp(strength, 0, 1).toFixed(3)})`);
              impG.addColorStop(0.28, `rgba(${palette.mid}, ${(strength * 0.74).toFixed(3)})`);
              impG.addColorStop(0.65, `rgba(${palette.outer}, ${(strength * 0.28).toFixed(3)})`);
              impG.addColorStop(1, `rgba(${palette.outer}, 0)`);
              ctx.fillStyle = impG;
              ctx.beginPath();
              ctx.arc(tip.x, tip.y, Math.max(8, blastR), 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();
          };

          const leaderReach = smootherstep(clamp(elapsed / 0.22, 0, 1));
          const isLeaderPhase = elapsed < 0.23;
          const strikeReach = isLeaderPhase ? leaderReach : 1;
          const strikeStrength = isLeaderPhase ? 0.58 : boltIntensity;

          // =========================================================================
          // RENDER THE SELECTED STORMBOLT FORMATION ARCHITECTURE
          // =========================================================================
          let shockOriginX = sw * 0.5;
          let shockOriginY = sh * 0.54;

          if (formation === 'bifurcated') {
            // FORMATION 2: TWIN-FORK BIFURCATED ARC — High-altitude trunk splits into twin roaring Y-bolts + horizontal cross-arcs!
            const splitX = sw * 0.5 + Math.sin(seedBase) * 26;
            const splitY = sh * 0.28;
            const leftFootX = sw * 0.21;
            const rightFootX = sw * 0.79;
            const footY = sh * 0.9;
            shockOriginX = splitX;
            shockOriginY = splitY + sh * 0.22;

            if (strikeStrength > 0.02) {
              // Upper trunk into sky-split junction
              drawPlasmaBolt(splitX + 14, 0, splitX, splitY, clamp(strikeReach * 1.4, 0, 1), strikeStrength, seedBase + 1.1, {
                primary: true,
                branchCount: 2,
                impactGlow: true,
              });
              // Left & Right bifurcated main trunks
              const forkReach = isLeaderPhase ? clamp((strikeReach - 0.25) / 0.75, 0, 1) : 1;
              drawPlasmaBolt(splitX, splitY, leftFootX, footY, forkReach, strikeStrength * 0.98, seedBase + 4.3, {
                primary: true,
                branchCount: 4,
              });
              drawPlasmaBolt(splitX, splitY, rightFootX, footY, forkReach, strikeStrength * 0.96, seedBase + 8.7, {
                primary: true,
                branchCount: 4,
              });
              // Crackling horizontal plasma cross-bridge arcing between the twin legs!
              if (!isLeaderPhase && strikeStrength > 0.22) {
                drawPlasmaBolt(sw * 0.34, sh * 0.58, sw * 0.66, sh * 0.62, 1, strikeStrength * 0.74, seedBase + 13.2, {
                  primary: false,
                  jagScale: 0.75,
                  branchCount: 2,
                  impactGlow: false,
                });
              }
            }
          } else if (formation === 'spider') {
            // FORMATION 3: ORGANIC ANVIL SPIDER CRAWLER — Incandescent upper-cloud focal plasma burst radiating
            // multi-generational curved dendritic sky-veins, capillary tendrils & ionized nodes across the storm dome,
            // plus two dramatic asymmetric diagonal cloud-to-ground strike forks!
            const hubX = sw * (0.48 + Math.sin(seedBase * 1.3) * 0.05);
            const hubY = sh * 0.24;
            shockOriginX = hubX;
            shockOriginY = hubY + sh * 0.08;

            if (strikeStrength > 0.02) {
              // 1. Deep volumetric cloud-anvil back-lighting pulsing around the spider focal hub
              ctx.save();
              ctx.globalCompositeOperation = 'screen';
              const hubPulse = isLeaderPhase ? 0.55 + strikeReach * 0.45 : strikeStrength;
              const anvilGlow = ctx.createRadialGradient(hubX, hubY, 4, hubX, hubY, sw * 0.46);
              anvilGlow.addColorStop(0, `rgba(255, 255, 255, ${clamp(hubPulse * 0.92, 0, 0.96).toFixed(3)})`);
              anvilGlow.addColorStop(0.14, `rgba(${palette.mid}, ${(hubPulse * 0.62).toFixed(3)})`);
              anvilGlow.addColorStop(0.42, `rgba(${palette.outer}, ${(hubPulse * 0.28).toFixed(3)})`);
              anvilGlow.addColorStop(1, `rgba(${palette.outer}, 0)`);
              ctx.fillStyle = anvilGlow;
              ctx.beginPath();
              ctx.ellipse(hubX, hubY, sw * 0.46, sh * 0.24, 0, 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();

              // 2. Recursive Organic Curved Dendritic Spider-Crawler Renderer
              const crawlerJitter = Math.floor(elapsed * 22) * 0.17;
              const drawSpiderCrawler = (
                sx: number,
                sy: number,
                angle: number,
                length: number,
                depth: number,
                reach: number,
                power: number,
                seed: number,
                curveBias: number
              ) => {
                if (power <= 0.03 || reach <= 0.03 || length < 16) return;
                const steps = depth === 0 ? 14 : depth === 1 ? 8 : 5;
                const activeSteps = Math.max(1, Math.floor(steps * clamp(reach, 0, 1)));
                const pts: Array<{ x: number; y: number; ang: number }> = [{ x: sx, y: sy, ang: angle }];
                let cxPt = sx;
                let cyPt = sy;
                let curAng = angle;
                const stepLen = length / steps;

                for (let k = 1; k <= activeSteps; k++) {
                  const u = k / steps;
                  // Smooth organic atmospheric drift + crisp Lichtenberg micro-kinks
                  const wander =
                    curveBias * 0.14 +
                    Math.sin(k * 2.15 + seed) * (0.22 + depth * 0.08) +
                    Math.cos(k * 4.9 + seed * 1.47 + crawlerJitter) * 0.14 * (0.45 + u * 0.55);
                  curAng += wander;
                  cxPt += Math.cos(curAng) * stepLen;
                  cyPt += Math.sin(curAng) * stepLen;
                  pts.push({ x: cxPt, y: cyPt, ang: curAng });
                }

                // Draw tapered multi-layer ionized plasma channel (outer corona -> electric sheath -> white-hot filament)
                const tracePts = () => {
                  ctx.beginPath();
                  ctx.moveTo(pts[0].x, pts[0].y);
                  for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
                };

                ctx.save();
                ctx.globalCompositeOperation = 'screen';
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';

                if (depth === 0) {
                  tracePts();
                  ctx.strokeStyle = `rgba(${palette.outer}, ${(power * 0.44).toFixed(3)})`;
                  ctx.lineWidth = 17;
                  ctx.stroke();
                }

                tracePts();
                ctx.strokeStyle = `rgba(${palette.mid}, ${(power * (depth === 0 ? 0.86 : depth === 1 ? 0.66 : 0.44)).toFixed(3)})`;
                ctx.lineWidth = depth === 0 ? 5.6 : depth === 1 ? 2.8 : 1.45;
                ctx.stroke();

                tracePts();
                ctx.strokeStyle = `rgba(${palette.hot}, ${clamp(power * (depth === 0 ? 1.12 : depth === 1 ? 0.88 : 0.68), 0, 1).toFixed(3)})`;
                ctx.lineWidth = depth === 0 ? 2.15 : depth === 1 ? 1.15 : 0.72;
                ctx.stroke();

                // Glowing ionization plasma node at primary bifurcation junctions
                if (depth === 0 && pts.length > 4) {
                  const nodePt = pts[Math.floor(pts.length * 0.45)];
                  const nG = ctx.createRadialGradient(nodePt.x, nodePt.y, 0.5, nodePt.x, nodePt.y, 18);
                  nG.addColorStop(0, `rgba(255, 255, 255, ${(power * 0.78).toFixed(3)})`);
                  nG.addColorStop(0.45, `rgba(${palette.mid}, ${(power * 0.42).toFixed(3)})`);
                  nG.addColorStop(1, `rgba(${palette.outer}, 0)`);
                  ctx.fillStyle = nG;
                  ctx.beginPath();
                  ctx.arc(nodePt.x, nodePt.y, 18, 0, Math.PI * 2);
                  ctx.fill();
                }
                ctx.restore();

                // Spawn organic dendritic sub-branches & delicate tertiary capillary filaments
                if (depth < 2 && pts.length >= 3) {
                  const subCount = depth === 0 ? 3 : 2;
                  for (let b = 0; b < subCount; b++) {
                    const idx = clamp(
                      Math.floor(lerp(2, pts.length - 1, (b + 0.55) / subCount)),
                      1,
                      pts.length - 1
                    );
                    const subOrigin = pts[idx];
                    const subReach = clamp((reach - (idx / steps) * 0.55) / 0.45, 0, 1);
                    if (subReach <= 0.05) continue;
                    const side = (b + Math.round(seed)) % 2 === 0 ? 1 : -1;
                    const forkAng = subOrigin.ang + side * (0.42 + (b % 2) * 0.24);
                    drawSpiderCrawler(
                      subOrigin.x,
                      subOrigin.y,
                      forkAng,
                      length * lerp(0.44, 0.58, (b % 2) * 0.65),
                      depth + 1,
                      subReach,
                      power * (depth === 0 ? 0.76 : 0.62),
                      seed + 5.7 + b * 3.1,
                      side * 0.35
                    );
                  }
                }
              };

              // 3. Fan 10 organic asymmetric dendritic crawler limbs across the full upper storm canopy!
              const crawlerSpecs = [
                { ang: -2.96, len: sw * 0.46, curve: -0.22, p: 1.0, delay: 0.0 },
                { ang: -2.62, len: sw * 0.36, curve: 0.18, p: 0.84, delay: 0.02 },
                { ang: -2.18, len: sw * 0.25, curve: -0.28, p: 0.72, delay: 0.04 },
                { ang: -1.32, len: sw * 0.22, curve: 0.22, p: 0.68, delay: 0.03 },
                { ang: -0.68, len: sw * 0.34, curve: -0.18, p: 0.86, delay: 0.015 },
                { ang: -0.2, len: sw * 0.47, curve: 0.22, p: 1.0, delay: 0.0 },
                { ang: 0.24, len: sw * 0.39, curve: 0.26, p: 0.88, delay: 0.025 },
                { ang: 0.78, len: sw * 0.27, curve: -0.16, p: 0.74, delay: 0.04 },
                { ang: 2.38, len: sw * 0.28, curve: 0.2, p: 0.76, delay: 0.035 },
                { ang: 2.86, len: sw * 0.38, curve: -0.24, p: 0.9, delay: 0.02 },
              ];
              for (let c = 0; c < crawlerSpecs.length; c++) {
                const sp = crawlerSpecs[c];
                const cReach = isLeaderPhase
                  ? smootherstep(clamp((elapsed - sp.delay) / 0.19, 0, 1))
                  : 1;
                drawSpiderCrawler(
                  hubX,
                  hubY,
                  sp.ang,
                  sp.len,
                  0,
                  cReach,
                  strikeStrength * sp.p,
                  seedBase + 2.3 + c * 4.1,
                  sp.curve
                );
              }

              // 4. Two asymmetric diagonal cloud-to-ground strike forks breaking loose from distant crawler limbs!
              const groundReachL = isLeaderPhase ? smootherstep(clamp((elapsed - 0.09) / 0.14, 0, 1)) : 1;
              const groundReachR = isLeaderPhase ? smootherstep(clamp((elapsed - 0.13) / 0.13, 0, 1)) : 1;
              drawPlasmaBolt(
                hubX - sw * 0.16,
                hubY + sh * 0.06,
                sw * 0.24,
                sh * 0.89,
                groundReachL,
                strikeStrength * 0.96,
                seedBase + 19.3,
                { primary: true, jagScale: 1.06, branchCount: 4, impactGlow: true }
              );
              drawPlasmaBolt(
                hubX + sw * 0.2,
                hubY + sh * 0.04,
                sw * 0.76,
                sh * 0.86,
                groundReachR,
                strikeStrength * 0.84,
                seedBase + 27.1,
                { primary: false, jagScale: 0.96, branchCount: 3, impactGlow: true }
              );
            }
          } else if (formation === 'vortex') {
            // FORMATION 4: BALL-LIGHTNING ION VORTEX — Helical lightning funnel igniting a floating blazing plasma orb + 8 radial tendrils!
            const coreX = sw * 0.5;
            const coreY = sh * 0.48;
            shockOriginX = coreX;
            shockOriginY = coreY;

            if (strikeStrength > 0.02) {
              // Helical twisting top feeder funnel descending into the ion sphere
              drawPlasmaBolt(sw * 0.53, 0, coreX, coreY, strikeReach, strikeStrength, seedBase + 1.8, {
                primary: true,
                helical: true,
                branchCount: 3,
                impactGlow: false,
              });
              // Grounding ion return arc from lower switch/horizon
              drawPlasmaBolt(sw * 0.48, sh, coreX, coreY, strikeReach * 0.9, strikeStrength * 0.72, seedBase + 5.1, {
                primary: false,
                helical: true,
                branchCount: 2,
                impactGlow: false,
              });

              // Blazing Floating Ball-Lightning Ion Sphere at Center
              const orbPulse = isLeaderPhase ? 0.45 + strikeReach * 0.45 : clamp(strikeStrength * 1.1, 0, 1.2);
              const orbR = (38 + orbPulse * 48) * (0.9 + 0.1 * Math.sin(elapsed * 32));
              ctx.save();
              ctx.globalCompositeOperation = 'screen';
              const orbG = ctx.createRadialGradient(coreX, coreY, 2, coreX, coreY, Math.max(12, orbR * 2.2));
              orbG.addColorStop(0, `rgba(255, 255, 255, ${clamp(orbPulse, 0, 1).toFixed(3)})`);
              orbG.addColorStop(0.2, `rgba(254, 240, 138, ${(orbPulse * 0.84).toFixed(3)})`);
              orbG.addColorStop(0.45, `rgba(56, 189, 248, ${(orbPulse * 0.58).toFixed(3)})`);
              orbG.addColorStop(0.78, `rgba(99, 102, 241, ${(orbPulse * 0.22).toFixed(3)})`);
              orbG.addColorStop(1, 'rgba(99, 102, 241, 0)');
              ctx.fillStyle = orbG;
              ctx.beginPath();
              ctx.arc(coreX, coreY, Math.max(12, orbR * 2.2), 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();

              // 8 Radial 360-degree Coronal Lightning Tendrils blasting out from the Ball-Lightning Sphere!
              if (!isLeaderPhase) {
                const tendrilReach = smootherstep(clamp((elapsed - 0.21) / 0.22, 0, 1));
                for (let t = 0; t < 8; t++) {
                  const ang = (t / 8) * Math.PI * 2 + seedBase * 0.25 + elapsed * 0.45;
                  const len = Math.min(sw, sh) * (t % 2 === 0 ? 0.58 : 0.42);
                  drawPlasmaBolt(
                    coreX,
                    coreY,
                    coreX + Math.cos(ang) * len,
                    coreY + Math.sin(ang) * len,
                    tendrilReach,
                    strikeStrength * (t % 2 === 0 ? 0.88 : 0.68),
                    seedBase + 14 + t * 2.9,
                    { primary: t % 2 === 0, jagScale: 0.72, branchCount: 2, impactGlow: false }
                  );
                }
              }
            }
          } else if (formation === 'megabolt') {
            // FORMATION 5: UPWARD POSITIVE GROUND-TO-CLOUD MEGABOLT — Erupts UPWARD from bottom ridge into colossal branching skyward antlers + Violet Sprite Halo!
            const baseX = sw * 0.52;
            const baseY = sh * 0.97;
            shockOriginX = baseX;
            shockOriginY = sh * 0.72;

            if (strikeStrength > 0.02) {
              // Massive upward central trunk roaring from ground -> upper cloud canopy
              drawPlasmaBolt(baseX, baseY, sw * 0.5, sh * 0.05, strikeReach, strikeStrength * 1.05, seedBase + 1.4, {
                primary: true,
                jagScale: 1.08,
                branchCount: 6,
                impactGlow: true,
              });
              // Sweeping left & right upward skyward antler arms fanning dramatically from mid-trunk!
              const antlerReach = isLeaderPhase ? clamp((strikeReach - 0.28) / 0.72, 0, 1) : 1;
              drawPlasmaBolt(sw * 0.51, sh * 0.64, sw * 0.18, sh * 0.1, antlerReach, strikeStrength * 0.86, seedBase + 6.3, {
                primary: true,
                branchCount: 4,
              });
              drawPlasmaBolt(sw * 0.51, sh * 0.6, sw * 0.84, sh * 0.12, antlerReach, strikeStrength * 0.84, seedBase + 10.9, {
                primary: true,
                branchCount: 4,
              });

              // Upper-Atmosphere Mesospheric Red-Violet Sprite Halo blooming at the top canopy!
              if (!isLeaderPhase && strikeStrength > 0.14) {
                ctx.save();
                ctx.globalCompositeOperation = 'screen';
                const spriteG = ctx.createRadialGradient(sw * 0.5, sh * 0.08, 14, sw * 0.5, sh * 0.14, sw * 0.44);
                spriteG.addColorStop(0, `rgba(244, 114, 182, ${(strikeStrength * 0.42).toFixed(3)})`);
                spriteG.addColorStop(0.42, `rgba(167, 139, 250, ${(strikeStrength * 0.28).toFixed(3)})`);
                spriteG.addColorStop(1, 'rgba(99, 102, 241, 0)');
                ctx.fillStyle = spriteG;
                ctx.beginPath();
                ctx.ellipse(sw * 0.5, sh * 0.12, sw * 0.44, sh * 0.18, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
              }
            }
          } else {
            // FORMATION 1: SUPERCELL CROWN — Towering cloud-to-ground central megabolt + flanking companions
            if (strikeStrength > 0.02) {
              drawPlasmaBolt(sw * 0.54, 0, sw * 0.5, sh * 0.92, strikeReach, strikeStrength, seedBase + 0.7, {
                primary: true,
                branchCount: 5,
              });
              drawPlasmaBolt(sw * 0.26, 0, sw * 0.23, sh * 0.86, strikeReach * 0.9, strikeStrength * 0.78, seedBase + 4.9, {
                primary: false,
                branchCount: 3,
              });
              drawPlasmaBolt(anim.originX, anim.originY, sw * 0.78, sh * 0.88, strikeReach * 0.94, strikeStrength * 0.84, seedBase + 9.2, {
                primary: false,
                branchCount: 3,
              });
            }
          }

          // Act 3: Dual Concentric Electromagnetic Thunderclap Shockwave Rings racing outward from the strike epicenter!
          if (elapsed > 0.23 && elapsed < 1.38) {
            const waveP = clamp((elapsed - 0.23) / 0.94, 0, 1);
            const waveFade = Math.sin(waveP * Math.PI) * (1 - waveP * 0.32);
            const maxR = Math.hypot(sw, sh) * 0.84;
            const ringR = Math.max(12, smootherstep(waveP) * maxR);
            ctx.save();
            ctx.globalCompositeOperation = 'screen';
            ctx.strokeStyle = `rgba(${palette.mid}, ${(0.56 * waveFade).toFixed(3)})`;
            ctx.lineWidth = 5.4 * (1 - waveP * 0.5);
            ctx.beginPath();
            ctx.arc(shockOriginX, shockOriginY, ringR, 0, Math.PI * 2);
            ctx.stroke();

            ctx.strokeStyle = `rgba(${palette.hot}, ${(0.88 * waveFade).toFixed(3)})`;
            ctx.lineWidth = 1.6;
            ctx.stroke();

            // Secondary lagging sonic echo ring
            if (elapsed > 0.34) {
              const waveP2 = clamp((elapsed - 0.34) / 0.92, 0, 1);
              const waveFade2 = Math.sin(waveP2 * Math.PI) * (1 - waveP2 * 0.4) * 0.55;
              const ringR2 = Math.max(10, smootherstep(waveP2) * maxR * 0.78);
              ctx.strokeStyle = `rgba(${palette.outer}, ${(0.5 * waveFade2).toFixed(3)})`;
              ctx.lineWidth = 2.4 * (1 - waveP2 * 0.5);
              ctx.beginPath();
              ctx.arc(shockOriginX, shockOriginY, ringR2, 0, Math.PI * 2);
              ctx.stroke();
            }
            ctx.restore();
          }

          ctx.restore();
        }
      }

      // ACT 2B: Top-Layered Blinding Incandescent Zenith Star-Flash + Cinema Anamorphic Flare (always pure radiant light on top of all streamers!)
      if (anim.pattern === 'supernova' && elapsed >= 0.43 && elapsed < 1.15) {
        const detT = clamp((elapsed - 0.43) / 0.72, 0, 1);
        const easeBlast = 1 - Math.pow(1 - detT, 2.5);
        const flashEnv =
          Math.sin(clamp((elapsed - 0.43) / 0.12, 0, 1) * Math.PI * 0.5) * Math.pow(1 - detT, 1.85);
        if (flashEnv > 0.01) {
          ctx.save();
          ctx.globalCompositeOperation = isSkyshotLight ? 'source-over' : 'lighter';

          const flashR = Math.max(18, lerp(48, 220, Math.sqrt(detT)));
          const coreBloom = ctx.createRadialGradient(apexX, apexY, 2, apexX, apexY, flashR);
          coreBloom.addColorStop(0, `rgba(255, 255, 255, ${(0.99 * flashEnv).toFixed(3)})`);
          coreBloom.addColorStop(0.22, `rgba(${skyshotPairs[0][0]}, ${(0.86 * flashEnv).toFixed(3)})`);
          coreBloom.addColorStop(0.54, `rgba(${skyshotPairs[1][1]}, ${(0.34 * flashEnv).toFixed(3)})`);
          coreBloom.addColorStop(1, 'rgba(255, 255, 255, 0)');
          ctx.fillStyle = coreBloom;
          ctx.beginPath();
          ctx.arc(apexX, apexY, flashR, 0, Math.PI * 2);
          ctx.fill();

          // 12 crisp radial starburst ignition spikes around the zenith detonation
          const spikeMax = lerp(42, 136, easeBlast) * flashEnv;
          for (let sp = 0; sp < 12; sp++) {
            const ang = (sp / 12) * Math.PI * 2 + detT * 0.25;
            const len = spikeMax * (sp % 2 === 0 ? 1.0 : 0.62);
            const sx = apexX + Math.cos(ang) * len;
            const sy = apexY + Math.sin(ang) * len;
            const spG = ctx.createLinearGradient(apexX, apexY, sx, sy);
            spG.addColorStop(0, `rgba(255, 255, 255, ${(0.95 * flashEnv).toFixed(3)})`);
            spG.addColorStop(0.45, `rgba(${skyshotPairs[0][0]}, ${(0.65 * flashEnv).toFixed(3)})`);
            spG.addColorStop(1, 'rgba(255, 255, 255, 0)');
            ctx.strokeStyle = spG;
            ctx.lineWidth = sp % 2 === 0 ? 2.2 : 1.3;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(apexX, apexY);
            ctx.lineTo(sx, sy);
            ctx.stroke();
          }

          // Cinema Anamorphic Horizontal Skyshot Streak across zenith
          const flareHalfW = Math.max(54, sw * (0.24 + easeBlast * 0.44));
          const flareH = Math.max(2, 12 * flashEnv);
          const anamGrad = ctx.createLinearGradient(apexX - flareHalfW, apexY, apexX + flareHalfW, apexY);
          anamGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
          anamGrad.addColorStop(0.26, `rgba(${skyshotPairs[0][1]}, ${(0.48 * flashEnv).toFixed(3)})`);
          anamGrad.addColorStop(0.45, `rgba(${skyshotPairs[0][0]}, ${(0.88 * flashEnv).toFixed(3)})`);
          anamGrad.addColorStop(0.5, `rgba(255, 255, 255, ${(0.99 * flashEnv).toFixed(3)})`);
          anamGrad.addColorStop(0.55, `rgba(${skyshotPairs[0][0]}, ${(0.88 * flashEnv).toFixed(3)})`);
          anamGrad.addColorStop(0.74, `rgba(${skyshotPairs[2][1]}, ${(0.48 * flashEnv).toFixed(3)})`);
          anamGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
          ctx.fillStyle = anamGrad;
          ctx.fillRect(apexX - flareHalfW, apexY - flareH * 0.5, flareHalfW * 2, flareH);
          ctx.restore();
        }
      }
      ctx.restore();

      const rawLandedPct = Math.round((landedCount / anim.particles.length) * 100);
      const pct = Math.min(100, Math.max(rawLandedPct, Math.round(globalProgress * 100)));
      if (progressBarRef.current && progressTextRef.current && progressFillRef.current) {
        progressBarRef.current.style.opacity = '1';
        progressTextRef.current.textContent =
          anim.pattern === 'supernova'
            ? `skyshot ${pct}% · ${landedCount}/84`
            : anim.pattern === 'kintsugi'
              ? `kintsugi ${pct}% · ${landedCount}/84`
              : anim.pattern === 'stormbolt'
                ? `${STORMBOLT_LABEL_MAP[anim.stormFormation]} ${pct}% · ${landedCount}/84`
                : `repainting ${pct}% · ${landedCount}/84`;
        progressFillRef.current.style.width = `${pct}%`;
      }

      if (globalProgress >= 1) {
        anim.active = false;
        if (stage.style.transform) stage.style.transform = '';
        ctx.clearRect(0, 0, sw, sh);
        if (progressBarRef.current) {
          progressBarRef.current.style.opacity = '0';
        }
        incomingThemeRef.current = null;
        setBaseTheme(anim.targetTheme);
        setIncomingTheme(null);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      if (stageRef.current) stageRef.current.style.transform = '';
    };
  }, []);

  const handleToggle = () => {
    const next = targetPhi >= 0.5 ? 0 : 1;
    if (soundEnabled) {
      if (choreoRef.current === 'supernova') {
        acousticEngine.playSkyshotSupernova();
      } else if (choreoRef.current === 'kintsugi') {
        acousticEngine.playKintsugiReforge();
      } else if (choreoRef.current === 'stormbolt') {
        acousticEngine.playThunderboltStrike();
      } else {
        acousticEngine.playDetent(next >= 0.5);
      }
    }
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
          className={`relative flex h-11 w-[88px] cursor-pointer items-center rounded-full border p-1 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
            isSwitchGray
              ? 'border-[#F5CA7E]/45 bg-[#2B303A] shadow-[inset_0_2px_10px_rgba(0,0,0,0.6),0_0_20px_rgba(245,202,126,0.28)]'
              : isSwitchDark
                ? 'border-indigo-400/55 bg-[#121728] shadow-[inset_0_2px_10px_rgba(0,0,0,0.85),0_0_24px_rgba(129,140,248,0.38)]'
                : 'border-amber-500/35 bg-[#E6E2D8] shadow-[inset_0_2px_8px_rgba(0,0,0,0.12),0_0_18px_rgba(245,158,11,0.25)]'
          }`}
        >
          <span
            ref={switchPulseRef}
            aria-hidden="true"
            className="pointer-events-none absolute -inset-1 rounded-full border-2 opacity-0"
          />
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
                'transform 520ms cubic-bezier(0.22, 1.24, 0.36, 1), background 420ms ease, box-shadow 420ms ease',
            }}
            className={`relative flex h-9 w-9 items-center justify-center rounded-full ${
              isSwitchGray
                ? 'bg-gradient-to-br from-[#FFF6E5] via-[#F5CA7E] to-[#A68449] text-slate-950 shadow-[0_0_18px_rgba(245,202,126,0.72),inset_0_1px_1px_rgba(255,255,255,0.85)]'
                : isSwitchDark
                  ? 'bg-gradient-to-br from-cyan-300 via-indigo-500 to-indigo-700 text-white shadow-[0_0_22px_rgba(103,232,249,0.88),inset_0_1px_1px_rgba(255,255,255,0.68)]'
                  : 'bg-gradient-to-br from-white via-amber-50 to-amber-200 text-amber-600 shadow-[0_2px_18px_rgba(245,158,11,0.62),inset_0_1px_1px_rgba(255,255,255,0.95)]'
            }`}
          >
            <Sun
              style={{
                transition: 'transform 440ms cubic-bezier(0.22, 1, 0.36, 1), opacity 260ms ease',
                transform: !isSwitchDark && !isSwitchGray ? 'rotate(0deg) scale(1)' : 'rotate(95deg) scale(0.35)',
                opacity: !isSwitchDark && !isSwitchGray ? 1 : 0,
              }}
              className="absolute h-4 w-4"
            />
            <Contrast
              style={{
                transition: 'transform 440ms cubic-bezier(0.22, 1, 0.36, 1), opacity 260ms ease',
                transform: isSwitchGray ? 'rotate(0deg) scale(1)' : 'rotate(-75deg) scale(0.35)',
                opacity: isSwitchGray ? 1 : 0,
              }}
              className="absolute h-4 w-4"
            />
            <Moon
              style={{
                transition: 'transform 440ms cubic-bezier(0.22, 1, 0.36, 1), opacity 260ms ease',
                transform: isSwitchDark && !isSwitchGray ? 'rotate(0deg) scale(1)' : 'rotate(-95deg) scale(0.35)',
                opacity: isSwitchDark && !isSwitchGray ? 1 : 0,
              }}
              className="absolute h-4 w-4"
            />
          </span>
        </button>
      </div>

      {/* Stormbolt 5-Formation Sub-Pattern Picker (Auto-Mix cycles non-repetitively, or click any pattern to strike immediately!) */}
      {choreography === 'stormbolt' && (
        <div
          role="group"
          aria-label="Stormbolt lightning formation"
          data-testid="stormbolt-pattern-bar"
          className="absolute bottom-5 left-5 z-40 flex flex-wrap items-center gap-1 rounded-2xl border border-sky-300/25 bg-[#0A1022]/85 p-1 text-[11px] font-medium text-sky-100 shadow-[0_10px_28px_rgba(6,12,32,0.55)] backdrop-blur-md"
        >
          {STORMBOLT_OPTIONS.map((opt) => {
            const selected = stormMode === opt.id;
            const isAutoHighlighted = stormMode === 'auto' && opt.id === activeStormName;
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`stormbolt-variant-${opt.id}`}
                onClick={() => {
                  stormModeRef.current = opt.id;
                  setStormMode(opt.id);
                  if (opt.id !== 'auto') {
                    setActiveStormName(opt.id);
                  }
                  handleToggle();
                }}
                className={`rounded-xl px-2.5 py-1 whitespace-nowrap shrink-0 transition-all duration-200 active:scale-95 ${
                  selected
                    ? 'bg-gradient-to-r from-sky-200 via-blue-400 to-violet-400 text-slate-950 shadow-[0_0_14px_rgba(96,165,250,0.65)]'
                    : isAutoHighlighted
                      ? 'bg-sky-400/20 text-sky-200 ring-1 ring-sky-300/45'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}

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

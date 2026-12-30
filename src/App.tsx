import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, Volume2, VolumeX } from 'lucide-react';
import { ALL_ELEVATED_FLAGS, MaterialPreset } from './data/elevations';
import { PhotonicSwitch } from './components/PhotonicSwitch';
import { ReferenceModal } from './components/ReferenceModal';
import { RealGlassMode } from './modes/RealGlassMode';
import { KnobLampMode } from './modes/KnobLampMode';
import { ParticleSwarmMode } from './modes/ParticleSwarmMode';
import { LiquidInkMode } from './modes/LiquidInkMode';
import { KelvinFieldMode } from './modes/KelvinFieldMode';
import { EclipsePrismMode } from './modes/EclipsePrismMode';
import { SunflowerBloomMode } from './modes/SunflowerBloomMode';
import { CatEyeMode } from './modes/CatEyeMode';
import { LotusPondMode } from './modes/LotusPondMode';
import { DandelionDeleteMode } from './modes/DandelionDeleteMode';
import { MatchstickMode } from './modes/MatchstickMode';
import { SnowflakeMode } from './modes/SnowflakeMode';
import { acousticEngine } from './engine/sound';

const MATERIAL_OPTIONS: Array<{ id: MaterialPreset; label: string }> = [
  { id: 'ceramic', label: 'Ceramic' },
  { id: 'titanium', label: 'Titanium' },
  { id: 'frosted', label: 'Frosted' },
];

const THEME_STOPS = [
  { id: 'day', label: 'Day', value: 0 },
  { id: 'gray', label: 'Gray', value: 0.5 },
  { id: 'night', label: 'Night', value: 1 },
] as const;

type ModeId =
  | 'real-glass'
  | 'knob-lamp'
  | 'particle-swarm'
  | 'liquid-ink'
  | 'kelvin-field'
  | 'eclipse-prism'
  | 'sunflower-bloom'
  | 'cat-eye'
  | 'lotus-pond'
  | 'dandelion-delete'
  | 'matchstick'
  | 'snowflake';

interface ExhibitionMode {
  id: ModeId;
  num: string;
  shortLabel: string;
  title: string;
  caption: string;
}

const EXHIBITION_MODES: ExhibitionMode[] = [
  {
    id: 'real-glass',
    num: '01',
    shortLabel: 'Real Glass',
    title: 'Real Optical Glass',
    caption: 'Snell bevel refraction & dispersion',
  },
  {
    id: 'knob-lamp',
    num: '02',
    shortLabel: 'Knob Lamp',
    title: 'The Knob Is The Lamp',
    caption: 'Photometric desk lamp & skylight',
  },
  {
    id: 'particle-swarm',
    num: '03',
    shortLabel: 'Swarm Repaint',
    title: 'Particle Swarm Repaint',
    caption: 'Eight kinetic particle repaint engines',
  },
  {
    id: 'liquid-ink',
    num: '04',
    shortLabel: 'Liquid Ink',
    title: 'Organic Liquid Ink',
    caption: 'Fluid wavefront across reading matter',
  },
  {
    id: 'kelvin-field',
    num: '05',
    shortLabel: 'Kelvin Field',
    title: 'Kelvin Gravitational Field',
    caption: 'Planckian gravity dot-matrix field',
  },
  {
    id: 'eclipse-prism',
    num: '06',
    shortLabel: 'Eclipse',
    title: 'Solar Eclipse Transit',
    caption: 'Partial caustics, totality corona & umbra',
  },
  {
    id: 'sunflower-bloom',
    num: '07',
    shortLabel: 'Sunflower',
    title: 'Heliotrope Sunflower',
    caption: 'Phyllotaxis petals, 3D burst & firefly rewind',
  },
  {
    id: 'cat-eye',
    num: '08',
    shortLabel: 'Cat Eye',
    title: 'Cosmic Feline Iris',
    caption: 'Nebula pupil, aurora silk & interactive constellations',
  },
  {
    id: 'lotus-pond',
    num: '09',
    shortLabel: 'Lotus Pond',
    title: 'Kyoto Koi Sanctuary',
    caption: 'Fresnel springwater, curved koi & 60-petal lotus',
  },
  {
    id: 'dandelion-delete',
    num: '10',
    shortLabel: 'Dandelion',
    title: 'Dandelion Breeze Toggle',
    caption: 'Day/night seed scatter, twilight crown & cursor breeze',
  },
  {
    id: 'matchstick',
    num: '11',
    shortLabel: 'Matchstick',
    title: 'Strike Matchstick Toggle',
    caption: 'Diamond striker strip, live flame halo & smoke plume',
  },
  {
    id: 'snowflake',
    num: '12',
    shortLabel: 'Snowflake',
    title: 'Crystal Frost Toggle',
    caption: 'Plaster frost medallion, flash freeze & 3D ice crystal',
  },
];

export default function App() {
  // Continuous atmospheric field phi in [0, 1]: 0 = Day, 0.5 = Gray, 1 = Night
  const [activeModeIndex, setActiveModeIndex] = useState<number>(0);
  const [targetPhi, setTargetPhi] = useState<number>(0);
  const [themeVersion, setThemeVersion] = useState<number>(0);
  const [material, setMaterial] = useState<MaterialPreset>('ceramic');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [referenceOpen, setReferenceOpen] = useState<boolean>(false);
  const [apertureWave, setApertureWave] = useState<{
    id: number;
    x: string;
    y: string;
    tone: 'day' | 'gray' | 'night';
    style: 'ink' | 'kelvin';
  } | null>(null);

  const activeMode = EXHIBITION_MODES[activeModeIndex];
  const activeModeIdRef = useRef<ModeId>(activeMode.id);
  activeModeIdRef.current = activeMode.id;
  const targetPhiRef = useRef<number>(targetPhi);
  targetPhiRef.current = targetPhi;

  const activeThemeIndex = targetPhi < 0.28 ? 0 : targetPhi > 0.72 ? 2 : 1;
  const activeMaterialIndex = MATERIAL_OPTIONS.findIndex((m) => m.id === material);
  const studioPhaseLabel =
    activeThemeIndex === 0 ? 'Solar Day' : activeThemeIndex === 2 ? 'Lunar Night' : 'Titanium Gray';
  const activeThemeAccentGlow =
    activeThemeIndex === 0
      ? '0 2px 12px rgba(245, 179, 66, 0.34), inset 0 1px 0 rgba(255,255,255,0.45)'
      : activeThemeIndex === 2
        ? '0 2px 14px rgba(124, 152, 255, 0.38), inset 0 1px 0 rgba(255,255,255,0.22)'
        : '0 2px 12px rgba(196, 178, 150, 0.32), inset 0 1px 0 rgba(255,255,255,0.28)';

  const triggerApertureWave = useCallback(
    (nextVal: number, origin?: { x: number; y: number }) => {
      const currentMode = activeModeIdRef.current;
      // Strictly show the atmospheric wavefront overlay ONLY on Liquid Ink (04) and Kelvin Field (06)
      if (currentMode !== 'liquid-ink' && currentMode !== 'kelvin-field') return;
      const tone: 'day' | 'gray' | 'night' =
        nextVal < 0.28 ? 'day' : nextVal > 0.72 ? 'night' : 'gray';
      const id = Date.now() + Math.random();
      setApertureWave({
        id,
        x: origin ? `${origin.x}px` : '50%',
        y: origin ? `${origin.y}px` : '22%',
        tone,
        style: currentMode === 'liquid-ink' ? 'ink' : 'kelvin',
      });
    },
    []
  );

  // Clear any active wave immediately if the user navigates to another mode
  useEffect(() => {
    if (activeMode.id !== 'liquid-ink' && activeMode.id !== 'kelvin-field') {
      setApertureWave(null);
    }
  }, [activeMode.id]);

  useEffect(() => {
    if (!apertureWave) return;
    const timer = window.setTimeout(() => setApertureWave(null), 860);
    return () => window.clearTimeout(timer);
  }, [apertureWave]);

  const commitTargetPhi = useCallback(
    (nextVal: number, origin?: { x: number; y: number }) => {
      const clamped = Math.max(0, Math.min(1, nextVal));
      if (Math.abs(targetPhiRef.current - clamped) > 0.14) {
        triggerApertureWave(clamped, origin);
      }
      targetPhiRef.current = clamped;
      setTargetPhi(clamped);
      setThemeVersion((v) => v + 1);
    },
    [triggerApertureWave]
  );

  useEffect(() => {
    document.documentElement.dataset.theme =
      activeThemeIndex === 1 ? 'twilight' : activeThemeIndex === 2 ? 'night' : 'day';
  }, [activeThemeIndex]);

  const handleToggleDayNight = useCallback(() => {
    const next = targetPhiRef.current >= 0.5 ? 0 : 1;
    if (soundEnabled) acousticEngine.playDetent(next >= 0.5);
    triggerApertureWave(next);
    targetPhiRef.current = next;
    setTargetPhi(next);
    setThemeVersion((v) => v + 1);
  }, [soundEnabled, triggerApertureWave]);

  const handleStepMode = useCallback((delta: number) => {
    setActiveModeIndex(
      (prev) => (prev + delta + EXHIBITION_MODES.length) % EXHIBITION_MODES.length
    );
  }, []);

  // Exhibition keyboard shortcuts: Space = toggle Day/Night, ArrowLeft/Right = prev/next mode, 1-8 = jump
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (referenceOpen) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      const isSliderFocused = target?.getAttribute('role') === 'slider';

      if (e.code === 'Space' && tag !== 'button' && tag !== 'a') {
        e.preventDefault();
        handleToggleDayNight();
      } else if (!isSliderFocused && e.key === 'ArrowRight') {
        handleStepMode(1);
      } else if (!isSliderFocused && e.key === 'ArrowLeft') {
        handleStepMode(-1);
      } else if (e.key >= '1' && e.key <= '9') {
        setActiveModeIndex(Number(e.key) - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [referenceOpen, handleToggleDayNight, handleStepMode]);

  const selectModeAndScroll = (index: number) => {
    if (soundEnabled) acousticEngine.playPressDown();
    setActiveModeIndex(index);
    document.getElementById('exhibition')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="atmo-canvas surface-grain relative min-h-screen overflow-x-clip">
      {/* Silky Refractive Wavefront Transition — Strictly active ONLY on Liquid Ink (04) and Kelvin Field (06) */}
      {apertureWave && (activeMode.id === 'liquid-ink' || activeMode.id === 'kelvin-field') && (
        <div
          key={apertureWave.id}
          aria-hidden="true"
          data-testid="theme-wavefront-overlay"
          className="pointer-events-none fixed inset-0 z-40 overflow-hidden"
        >
          {/* 1. Ambient Atmosphere Luminance Veil (smooth breathing wash, zero harsh cuts) */}
          <div
            className="animate-photonic-veil absolute inset-0"
            style={{
              background:
                apertureWave.tone === 'day'
                  ? 'radial-gradient(ellipse 90% 70% at 50% 18%, rgba(255, 232, 168, 0.52), rgba(255, 246, 218, 0.14) 58%, transparent 100%)'
                  : apertureWave.tone === 'night'
                    ? 'radial-gradient(ellipse 90% 70% at 50% 18%, rgba(64, 104, 238, 0.44), rgba(18, 28, 72, 0.16) 58%, transparent 100%)'
                    : 'radial-gradient(ellipse 90% 70% at 50% 18%, rgba(224, 214, 198, 0.42), rgba(140, 146, 158, 0.14) 58%, transparent 100%)',
            }}
          />

          {/* 2. Volumetric Capillary / Planckian Glow Wash expanding smoothly from click origin */}
          <div
            className="animate-photonic-wash absolute h-[76vmax] w-[76vmax] rounded-full"
            style={{
              left: apertureWave.x,
              top: apertureWave.y,
              background:
                apertureWave.style === 'kelvin'
                  ? apertureWave.tone === 'day'
                    ? 'radial-gradient(circle, rgba(255, 194, 78, 0.42) 0%, rgba(255, 228, 156, 0.24) 36%, rgba(255, 245, 214, 0.08) 58%, rgba(255, 248, 224, 0) 74%)'
                    : apertureWave.tone === 'night'
                      ? 'radial-gradient(circle, rgba(96, 156, 255, 0.44) 0%, rgba(56, 108, 232, 0.22) 38%, rgba(92, 186, 255, 0.09) 60%, rgba(12, 18, 42, 0) 74%)'
                      : 'radial-gradient(circle, rgba(232, 220, 198, 0.38) 0%, rgba(190, 198, 212, 0.18) 40%, rgba(154, 162, 176, 0.06) 62%, rgba(120, 118, 114, 0) 74%)'
                  : apertureWave.tone === 'day'
                    ? 'radial-gradient(circle, rgba(255, 234, 178, 0.44) 0%, rgba(255, 244, 214, 0.2) 42%, rgba(255, 250, 235, 0) 72%)'
                    : apertureWave.tone === 'night'
                      ? 'radial-gradient(circle, rgba(72, 108, 242, 0.4) 0%, rgba(36, 52, 128, 0.2) 42%, rgba(10, 14, 34, 0) 72%)'
                      : 'radial-gradient(circle, rgba(212, 206, 198, 0.38) 0%, rgba(146, 150, 162, 0.18) 42%, rgba(96, 100, 112, 0) 72%)',
            }}
          />

          {/* 3. Feathered Optical Meniscus Wavefront Crest (soft luminous refraction ridge, no harsh cuts) */}
          <div
            className="animate-photonic-meniscus absolute h-[84vmax] w-[84vmax] rounded-full"
            style={{
              left: apertureWave.x,
              top: apertureWave.y,
              background:
                apertureWave.tone === 'day'
                  ? 'radial-gradient(circle, transparent 54%, rgba(255, 212, 118, 0.09) 62%, rgba(255, 248, 224, 0.36) 67.5%, rgba(255, 188, 76, 0.16) 71%, transparent 78%)'
                  : apertureWave.tone === 'night'
                    ? 'radial-gradient(circle, transparent 54%, rgba(76, 134, 255, 0.12) 62%, rgba(176, 222, 255, 0.36) 67.5%, rgba(122, 106, 255, 0.18) 71%, transparent 78%)'
                    : 'radial-gradient(circle, transparent 54%, rgba(206, 198, 186, 0.1) 62%, rgba(248, 246, 240, 0.34) 67.5%, rgba(182, 192, 208, 0.14) 71%, transparent 78%)',
            }}
          />
        </div>
      )}

      {/* Top Bar Contract: 3 clean zones (Brand | Single-line Nav | 1 Primary CTA) */}
      <header className="atmo-header sticky top-0 z-30 border-b backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[1240px] items-center justify-between gap-8 px-6 lg:px-10">
          <a
            href="#exhibition"
            className="font-editorial atmo-fg text-xl font-medium tracking-tight whitespace-nowrap shrink-0 transition-opacity hover:opacity-80"
          >
            Lumina
          </a>

          <nav
            aria-label="Primary navigation"
            className="atmo-fg-secondary hidden items-center gap-6 text-sm font-medium md:flex"
          >
            <a
              href="#exhibition"
              className="nav-link-glide whitespace-nowrap shrink-0 opacity-85 transition-opacity hover:opacity-100"
            >
              Exhibition
            </a>
            <a
              href="#sunflower"
              className="nav-link-glide whitespace-nowrap shrink-0 opacity-85 transition-opacity hover:opacity-100"
            >
              Sunflower
            </a>
            <a
              href="#cat-eye"
              className="nav-link-glide whitespace-nowrap shrink-0 opacity-85 transition-opacity hover:opacity-100"
            >
              Cat Eye
            </a>
            <a
              href="#lotus-pond"
              className="nav-link-glide whitespace-nowrap shrink-0 opacity-85 transition-opacity hover:opacity-100"
            >
              Lotus
            </a>
            <a
              href="#dandelion-delete"
              className="nav-link-glide whitespace-nowrap shrink-0 opacity-85 transition-opacity hover:opacity-100"
            >
              Dandelion
            </a>
            <a
              href="#matchstick"
              className="nav-link-glide whitespace-nowrap shrink-0 opacity-85 transition-opacity hover:opacity-100"
            >
              Match
            </a>
            <a
              href="#snowflake"
              className="nav-link-glide whitespace-nowrap shrink-0 opacity-85 transition-opacity hover:opacity-100"
            >
              Snowflake
            </a>
            <a
              href="#index"
              className="nav-link-glide whitespace-nowrap shrink-0 opacity-85 transition-opacity hover:opacity-100"
            >
              Index
            </a>
          </nav>

          <button
            type="button"
            onClick={() => setReferenceOpen(true)}
            className="atmo-btn-active rounded-lg px-4 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-all duration-200 hover:scale-[1.02] hover:opacity-92 active:scale-[0.98]"
          >
            Compare Videos
          </button>
        </div>
      </header>

      <main>
        {/* Hero Stage: 8-Mode Minimal Interactive Exhibition Theater */}
        <section
          id="exhibition"
          className="mx-auto flex max-w-[1240px] flex-col px-6 pt-7 pb-16 lg:px-10 lg:pt-9 lg:pb-24"
        >
          {/* Sleek Single-Row Exhibition Header: Animated Editorial Title + Gliding Theme Control */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div key={activeMode.id} className="animate-title-reveal min-w-0">
              <p className="font-mono-tabular atmo-fg-muted text-[11px] tracking-[0.14em] uppercase">
                {activeMode.num} / 12 · {activeMode.caption}
              </p>
              <h1 className="font-editorial atmo-fg mt-1 text-3xl font-medium tracking-tight sm:text-[2.35rem] sm:leading-[1.12]">
                {activeMode.title}
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Gliding 3-Stop Global Atmosphere Segmented Control: Day · Gray · Night */}
              <div
                role="group"
                aria-label="Global theme mode"
                className="atmo-control-track relative grid grid-cols-3 rounded-xl border p-1"
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 'calc((100% - 8px) / 3)',
                    transform: `translate3d(${activeThemeIndex * 100}%, 0, 0)`,
                    transition:
                      'transform 380ms cubic-bezier(0.22, 1.12, 0.36, 1), box-shadow 320ms ease',
                    boxShadow: activeThemeAccentGlow,
                  }}
                  className="atmo-btn-active pointer-events-none absolute top-1 bottom-1 left-1 rounded-lg"
                />
                {THEME_STOPS.map((item, idx) => {
                  const active = idx === activeThemeIndex;
                  const dotColor =
                    item.id === 'day'
                      ? '#F59E0B'
                      : item.id === 'gray'
                        ? '#C8B9A2'
                        : '#7C98FF';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      data-testid={`exhibition-mode-${item.id}`}
                      onClick={(e) => {
                        if (soundEnabled) acousticEngine.playDetent(item.value >= 0.5);
                        commitTargetPhi(item.value, { x: e.clientX, y: e.clientY });
                      }}
                      className={`relative z-10 flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-all duration-200 active:scale-[0.96] ${
                        active
                          ? 'text-[var(--atmo-control-active-fg)]'
                          : 'atmo-fg-secondary opacity-80 hover:opacity-100'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full transition-transform duration-300"
                        style={{
                          backgroundColor: dotColor,
                          transform: active ? 'scale(1.25)' : 'scale(0.85)',
                          boxShadow: active ? `0 0 8px ${dotColor}` : 'none',
                          opacity: active ? 1 : 0.65,
                        }}
                      />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Prev / Next Mode Stepper */}
              <div className="atmo-control-track inline-flex items-center gap-0.5 rounded-xl border p-1">
                <button
                  type="button"
                  aria-label="Previous mode"
                  data-testid="prev-mode-btn"
                  onClick={() => {
                    if (soundEnabled) acousticEngine.playPressDown();
                    handleStepMode(-1);
                  }}
                  className="atmo-fg-secondary flex h-8 w-8 items-center justify-center rounded-lg opacity-80 transition-all duration-150 hover:opacity-100 active:scale-90"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Next mode"
                  data-testid="next-mode-btn"
                  onClick={() => {
                    if (soundEnabled) acousticEngine.playPressDown();
                    handleStepMode(1);
                  }}
                  className="atmo-fg-secondary flex h-8 w-8 items-center justify-center rounded-lg opacity-80 transition-all duration-150 hover:opacity-100 active:scale-90"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => setSoundEnabled((s) => !s)}
                aria-pressed={soundEnabled}
                aria-label={soundEnabled ? 'Mute tactile acoustics' : 'Enable tactile acoustics'}
                className="atmo-border atmo-fg-secondary flex h-10 w-10 items-center justify-center rounded-xl border opacity-80 transition-all duration-150 hover:opacity-100 active:scale-95"
              >
                {soundEnabled ? (
                  <Volume2 className="h-4 w-4" />
                ) : (
                  <VolumeX className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {/* Clean 2x6 Desktop Architectural Dock for 12 Exhibition Modes */}
          <div
            role="tablist"
            aria-label="Select light and dark mode experience"
            className="atmo-control-track relative mt-4 grid w-full grid-cols-3 gap-1 rounded-2xl border p-1 sm:grid-cols-4 lg:grid-cols-6"
          >
            {EXHIBITION_MODES.map((m, idx) => {
              const active = idx === activeModeIndex;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`mode-tab-${m.id}`}
                  onClick={() => {
                    if (soundEnabled) acousticEngine.playPressDown();
                    setActiveModeIndex(idx);
                  }}
                  className={`relative z-10 flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-all duration-200 ${
                    active
                      ? 'atmo-btn-active shadow-sm'
                      : 'atmo-fg-secondary opacity-80 hover:opacity-100'
                  }`}
                >
                  <span className="font-mono-tabular text-[10px] opacity-60">{m.num}</span>
                  <span>{m.shortLabel}</span>
                </button>
              );
            })}
          </div>

          {/* Dominant Interactive Exhibition Canvas Stage with Choreographed Entrance & Ambient Halo */}
          <div className="relative mt-5 w-full">
            <div
              aria-hidden="true"
              className="hero-ambient-halo pointer-events-none absolute -inset-x-10 -inset-y-8 opacity-30"
            />
            <div
              key={activeMode.id}
              className="animate-stage-enter relative z-10 w-full"
              data-testid={`active-stage-${activeMode.id}`}
            >
              {activeMode.id === 'real-glass' && (
                <RealGlassMode
                  targetPhi={targetPhi}
                  themeVersion={themeVersion}
                  onChangeTarget={commitTargetPhi}
                  soundEnabled={soundEnabled}
                />
              )}
              {activeMode.id === 'knob-lamp' && (
                <KnobLampMode
                  targetPhi={targetPhi}
                  themeVersion={themeVersion}
                  onChangeTarget={commitTargetPhi}
                  soundEnabled={soundEnabled}
                />
              )}
              {activeMode.id === 'particle-swarm' && (
                <ParticleSwarmMode
                  targetPhi={targetPhi}
                  themeVersion={themeVersion}
                  onChangeTarget={commitTargetPhi}
                  soundEnabled={soundEnabled}
                />
              )}
              {activeMode.id === 'liquid-ink' && (
                <LiquidInkMode
                  targetPhi={targetPhi}
                  themeVersion={themeVersion}
                  onChangeTarget={commitTargetPhi}
                  soundEnabled={soundEnabled}
                />
              )}
              {activeMode.id === 'kelvin-field' && (
                <KelvinFieldMode
                  targetPhi={targetPhi}
                  themeVersion={themeVersion}
                  onChangeTarget={commitTargetPhi}
                  soundEnabled={soundEnabled}
                />
              )}
              {activeMode.id === 'eclipse-prism' && (
                <EclipsePrismMode
                  targetPhi={targetPhi}
                  themeVersion={themeVersion}
                  onChangeTarget={commitTargetPhi}
                  soundEnabled={soundEnabled}
                />
              )}
              {activeMode.id === 'sunflower-bloom' && (
                <SunflowerBloomMode
                  targetPhi={targetPhi}
                  themeVersion={themeVersion}
                  onChangeTarget={commitTargetPhi}
                  soundEnabled={soundEnabled}
                  syncDocumentTheme
                  variant="stage"
                  testIdPrefix="stage-sunflower"
                />
              )}
              {activeMode.id === 'cat-eye' && (
                <CatEyeMode
                  targetPhi={targetPhi}
                  themeVersion={themeVersion}
                  onChangeTarget={commitTargetPhi}
                  soundEnabled={soundEnabled}
                  syncDocumentTheme
                  variant="stage"
                  testIdPrefix="stage-cat-eye"
                />
              )}
              {activeMode.id === 'lotus-pond' && (
                <LotusPondMode
                  targetPhi={targetPhi}
                  themeVersion={themeVersion}
                  onChangeTarget={commitTargetPhi}
                  soundEnabled={soundEnabled}
                  syncDocumentTheme
                  variant="stage"
                  testIdPrefix="stage-lotus-pond"
                />
              )}
              {activeMode.id === 'dandelion-delete' && (
                <DandelionDeleteMode
                  targetPhi={targetPhi}
                  themeVersion={themeVersion}
                  onChangeTarget={commitTargetPhi}
                  soundEnabled={soundEnabled}
                  syncDocumentTheme
                  variant="stage"
                  testIdPrefix="stage-dandelion"
                />
              )}
              {activeMode.id === 'matchstick' && (
                <MatchstickMode
                  targetPhi={targetPhi}
                  themeVersion={themeVersion}
                  onChangeTarget={commitTargetPhi}
                  soundEnabled={soundEnabled}
                  syncDocumentTheme
                  variant="stage"
                  testIdPrefix="stage-matchstick"
                />
              )}
              {activeMode.id === 'snowflake' && (
                <SnowflakeMode
                  targetPhi={targetPhi}
                  themeVersion={themeVersion}
                  onChangeTarget={commitTargetPhi}
                  soundEnabled={soundEnabled}
                  syncDocumentTheme
                  variant="stage"
                  testIdPrefix="stage-snowflake"
                />
              )}
            </div>
          </div>

          {/* Quiet Minimal Keyboard Hint */}
          <div className="atmo-fg-muted mt-3.5 flex items-center justify-between text-[11px]">
            <span data-testid="active-mode-label" className="font-mono-tabular opacity-75">
              {activeMode.num} · {activeMode.shortLabel}
            </span>
            <span className="font-mono-tabular whitespace-nowrap shrink-0 opacity-70">
              Space toggle · ← → switch · 1–9 jump
            </span>
          </div>
        </section>

        {/* Dedicated New Section: Heliotrope Sunflower Day/Night Toggle */}
        <section id="sunflower" className="atmo-border border-t py-16 lg:py-24">
          <div className="mx-auto max-w-[1240px] px-6 lg:px-10">
            <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="font-mono-tabular atmo-fg-muted text-[11px] tracking-[0.14em] uppercase">
                  New Study · 09 · Botanical Toggle
                </p>
                <h2 className="font-editorial atmo-fg mt-1.5 text-2xl font-medium tracking-tight text-balance sm:text-[2.1rem]">
                  Heliotrope Sunflower
                </h2>
              </div>
              <p className="atmo-fg-secondary max-w-md text-xs leading-relaxed sm:text-sm">
                Click or drag the bloom across its sculpted porcelain trough to shatter its golden
                florets into fireflies, then rewind into a clockwise dawn bloom.
              </p>
            </div>

            <SunflowerBloomMode
              targetPhi={targetPhi}
              themeVersion={themeVersion}
              onChangeTarget={commitTargetPhi}
              soundEnabled={soundEnabled}
              syncDocumentTheme={false}
              variant="section"
              testIdPrefix="section-sunflower"
            />
          </div>
        </section>

        {/* Dedicated New Section: Cat Eye Blink Day/Night Toggle */}
        <section id="cat-eye" className="atmo-border border-t py-16 lg:py-24">
          <div className="mx-auto max-w-[1240px] px-6 lg:px-10">
            <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="font-mono-tabular atmo-fg-muted text-[11px] tracking-[0.14em] uppercase">
                  New Study · 10 · Tactile Fur Toggle
                </p>
                <h2 className="font-editorial atmo-fg mt-1.5 text-2xl font-medium tracking-tight text-balance sm:text-[2.1rem]">
                  Cosmic Feline Iris
                </h2>
              </div>
              <p className="atmo-fg-secondary max-w-md text-xs leading-relaxed sm:text-sm">
                Click to blink the tabby eyelids shut into a swirling nebula iris wrapped in
                emerald-indigo aurora silk, interactive constellations, and dew-tipped whiskers.
              </p>
            </div>

            <CatEyeMode
              targetPhi={targetPhi}
              themeVersion={themeVersion}
              onChangeTarget={commitTargetPhi}
              soundEnabled={soundEnabled}
              syncDocumentTheme={false}
              variant="section"
              testIdPrefix="section-cat-eye"
            />
          </div>
        </section>

        {/* Dedicated New Section: Lotus Pond Day/Night Toggle */}
        <section id="lotus-pond" className="atmo-border border-t py-16 lg:py-24">
          <div className="mx-auto max-w-[1240px] px-6 lg:px-10">
            <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="font-mono-tabular atmo-fg-muted text-[11px] tracking-[0.14em] uppercase">
                  New Study · 11 · Kyoto Koi Sanctuary
                </p>
                <h2 className="font-editorial atmo-fg mt-1.5 text-2xl font-medium tracking-tight text-balance sm:text-[2.1rem]">
                  Lotus Pond Sanctuary
                </h2>
              </div>
              <p className="atmo-fg-secondary max-w-md text-xs leading-relaxed sm:text-sm">
                Click anywhere on the travertine basin to ripple across refracted river pebbles and
                swimming koi as the 60-petal lotus glides along a wake into a moonlit lantern bud.
              </p>
            </div>

            <LotusPondMode
              targetPhi={targetPhi}
              themeVersion={themeVersion}
              onChangeTarget={commitTargetPhi}
              soundEnabled={soundEnabled}
              syncDocumentTheme={false}
              variant="section"
              testIdPrefix="section-lotus-pond"
            />
          </div>
        </section>

        {/* Dedicated New Section: Dandelion Day/Night Breeze Toggle */}
        <section id="dandelion-delete" className="atmo-border border-t py-16 lg:py-24">
          <div className="mx-auto max-w-[1240px] px-6 lg:px-10">
            <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="font-mono-tabular atmo-fg-muted text-[11px] tracking-[0.14em] uppercase">
                  New Study · 12 · Botanical Breeze Toggle
                </p>
                <h2 className="font-editorial atmo-fg mt-1.5 text-2xl font-medium tracking-tight text-balance sm:text-[2.1rem]">
                  Dandelion Breeze Toggle
                </h2>
              </div>
              <p className="atmo-fg-secondary max-w-md text-xs leading-relaxed sm:text-sm">
                Click to glide from a sunlit 260-floret meadow clock into a sculpted twilight crown
                as a sunset-amber gust scatters 3D tumbling parachutes you can part with your cursor.
              </p>
            </div>

            <DandelionDeleteMode
              targetPhi={targetPhi}
              themeVersion={themeVersion}
              onChangeTarget={commitTargetPhi}
              soundEnabled={soundEnabled}
              syncDocumentTheme={false}
              variant="section"
              testIdPrefix="section-dandelion"
            />
          </div>
        </section>

        {/* Dedicated New Section: Matchstick Strike Light/Dark Toggle */}
        <section id="matchstick" className="atmo-border border-t py-16 lg:py-24">
          <div className="mx-auto max-w-[1240px] px-6 lg:px-10">
            <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="font-mono-tabular atmo-fg-muted text-[11px] tracking-[0.14em] uppercase">
                  New Study · 11 · Tactile Flame Toggle
                </p>
                <h2 className="font-editorial atmo-fg mt-1.5 text-2xl font-medium tracking-tight text-balance sm:text-[2.1rem]">
                  Strike Matchstick Toggle
                </h2>
              </div>
              <p className="atmo-fg-secondary max-w-md text-xs leading-relaxed sm:text-sm">
                Drag-strike the crimson phosphorus matchstick across the embossed diamond strip to
                ignite a shower of sparks, glowing flame halo, and curling extinguish smoke.
              </p>
            </div>

            <MatchstickMode
              targetPhi={targetPhi}
              themeVersion={themeVersion}
              onChangeTarget={commitTargetPhi}
              soundEnabled={soundEnabled}
              syncDocumentTheme={false}
              variant="section"
              testIdPrefix="section-matchstick"
            />
          </div>
        </section>

        {/* Dedicated New Section: Snowflake Crystal Freeze/Thaw Toggle */}
        <section id="snowflake" className="atmo-border border-t py-16 lg:py-24">
          <div className="mx-auto max-w-[1240px] px-6 lg:px-10">
            <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="font-mono-tabular atmo-fg-muted text-[11px] tracking-[0.14em] uppercase">
                  New Study · 12 · Crystalline Frost Toggle
                </p>
                <h2 className="font-editorial atmo-fg mt-1.5 text-2xl font-medium tracking-tight text-balance sm:text-[2.1rem]">
                  Crystal Frost Toggle
                </h2>
              </div>
              <p className="atmo-fg-secondary max-w-md text-xs leading-relaxed sm:text-sm">
                Click to blast a deep winter frost shockwave across the ivory plaster as the
                embossed snow medallion blossoms into a faceted 3D crystal snowflake amid drifting
                snowfall.
              </p>
            </div>

            <SnowflakeMode
              targetPhi={targetPhi}
              themeVersion={themeVersion}
              onChangeTarget={commitTargetPhi}
              soundEnabled={soundEnabled}
              syncDocumentTheme={false}
              variant="section"
              testIdPrefix="section-snowflake"
            />
          </div>
        </section>

        {/* Section 2: Clean 4x3 Visual Gallery Index (Zero Text Clutter) */}
        <section id="index" className="atmo-border border-t py-16 lg:py-20">
          <div className="mx-auto max-w-[1240px] px-6 lg:px-10">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="font-mono-tabular atmo-fg-muted text-[11px] tracking-[0.14em] uppercase">
                  Curated Collection · 12
                </p>
                <h2 className="font-editorial atmo-fg mt-1.5 text-2xl font-medium tracking-tight sm:text-3xl">
                  Twelve studies in light
                </h2>
              </div>
              <span className="font-mono-tabular atmo-fg-muted text-xs opacity-75">
                Day · Titanium Gray · Night
              </span>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {EXHIBITION_MODES.map((m, idx) => {
                const isCurrent = idx === activeModeIndex;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => selectModeAndScroll(idx)}
                    className={`atmo-surface gallery-card group relative flex flex-col justify-between overflow-hidden rounded-2xl border p-5 text-left ${
                      isCurrent
                        ? 'ring-1 ring-[var(--atmo-accent-rim)]'
                        : 'hover:border-[var(--atmo-accent-rim)]/50'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span className="inline-flex items-center gap-2 font-mono-tabular atmo-accent-text text-xs font-medium">
                        <span>{m.num}</span>
                        {isCurrent && (
                          <span
                            aria-hidden="true"
                            className="h-1.5 w-1.5 rounded-full bg-[var(--atmo-accent-rim)] shadow-[0_0_8px_var(--atmo-accent-rim)]"
                          />
                        )}
                      </span>
                      <ArrowUpRight className="atmo-fg-muted h-3.5 w-3.5 opacity-45 transition-all duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100" />
                    </div>
                    <div className="mt-5">
                      <h3 className="font-editorial atmo-fg text-lg font-medium tracking-tight">
                        {m.shortLabel}
                      </h3>
                      <p className="atmo-fg-muted mt-1 text-xs leading-snug">{m.caption}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Section 3: Minimal Tactile Switch Centerpiece */}
        <section id="studio" className="atmo-border border-t py-16 lg:py-20">
          <div className="mx-auto flex max-w-[1240px] flex-col items-center px-6 lg:px-10">
            <div className="text-center">
              <p className="font-mono-tabular atmo-fg-muted text-[11px] tracking-[0.14em] uppercase">
                {studioPhaseLabel}
              </p>
              <h2 className="font-editorial atmo-fg mt-1.5 text-2xl font-medium tracking-tight sm:text-3xl">
                Tactile photonic switch
              </h2>
            </div>

            <div className="relative my-10 flex items-center justify-center py-6">
              <div
                aria-hidden="true"
                className="hero-ambient-halo pointer-events-none absolute -inset-24 opacity-45"
              />
              <PhotonicSwitch
                size="hero"
                syncDocumentTheme={false}
                targetPhi={targetPhi}
                themeVersion={themeVersion}
                onChangeTarget={commitTargetPhi}
                fromGlyph="sun"
                toGlyph="moon"
                material={material}
                flags={ALL_ELEVATED_FLAGS}
                soundEnabled={soundEnabled}
                ariaLabel="Toggle day and night photonic switch"
                testId="hero-photonic-switch"
              />
            </div>

            {/* Dual Gliding Pill Controls */}
            <div className="flex flex-wrap items-center justify-center gap-3">
              <div
                role="group"
                aria-label="Atmosphere phase presets"
                className="atmo-control-track relative grid grid-cols-3 rounded-xl border p-1"
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 'calc((100% - 8px) / 3)',
                    transform: `translate3d(${activeThemeIndex * 100}%, 0, 0)`,
                    transition:
                      'transform 380ms cubic-bezier(0.22, 1.12, 0.36, 1), box-shadow 320ms ease',
                    boxShadow: activeThemeAccentGlow,
                  }}
                  className="atmo-btn-active pointer-events-none absolute top-1 bottom-1 left-1 rounded-lg"
                />
                {THEME_STOPS.map((st, idx) => {
                  const active = idx === activeThemeIndex;
                  const dotColor =
                    st.id === 'day'
                      ? '#F59E0B'
                      : st.id === 'gray'
                        ? '#C8B9A2'
                        : '#7C98FF';
                  return (
                    <button
                      key={st.id}
                      type="button"
                      aria-pressed={active}
                      onClick={(e) => {
                        if (soundEnabled) acousticEngine.playDetent(st.value >= 0.5);
                        commitTargetPhi(st.value, { x: e.clientX, y: e.clientY });
                      }}
                      className={`relative z-10 flex items-center justify-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-all duration-200 active:scale-[0.96] ${
                        active
                          ? 'text-[var(--atmo-control-active-fg)]'
                          : 'atmo-fg-secondary opacity-80 hover:opacity-100'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full transition-transform duration-300"
                        style={{
                          backgroundColor: dotColor,
                          transform: active ? 'scale(1.25)' : 'scale(0.85)',
                          boxShadow: active ? `0 0 8px ${dotColor}` : 'none',
                          opacity: active ? 1 : 0.65,
                        }}
                      />
                      <span>{st.label}</span>
                    </button>
                  );
                })}
              </div>

              <div
                role="group"
                aria-label="Switch surface material"
                className="atmo-control-track relative grid grid-cols-3 rounded-xl border p-1"
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 'calc((100% - 8px) / 3)',
                    transform: `translate3d(${activeMaterialIndex * 100}%, 0, 0)`,
                    transition: 'transform 360ms cubic-bezier(0.22, 1.1, 0.36, 1)',
                  }}
                  className="atmo-btn-active pointer-events-none absolute top-1 bottom-1 left-1 rounded-lg shadow-sm"
                />
                {MATERIAL_OPTIONS.map((opt) => {
                  const active = material === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        if (soundEnabled) acousticEngine.playPressDown();
                        setMaterial(opt.id);
                      }}
                      className={`relative z-10 rounded-lg px-4 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-200 ${
                        active
                          ? 'text-[var(--atmo-control-active-fg)]'
                          : 'atmo-fg-secondary opacity-80 hover:opacity-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="atmo-border border-t py-8">
        <div className="atmo-fg-muted mx-auto flex max-w-[1240px] flex-col items-center justify-between gap-3 px-6 text-xs sm:flex-row lg:px-10">
          <p className="font-editorial text-sm">Lumina · Twelve continuous studies in light</p>
          <button
            type="button"
            onClick={() => setReferenceOpen(true)}
            className="nav-link-glide atmo-fg-secondary font-medium"
          >
            Reference videos
          </button>
        </div>
      </footer>

      <ReferenceModal open={referenceOpen} onClose={() => setReferenceOpen(false)} />
    </div>
  );
}

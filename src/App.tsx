import React, { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, Volume2, VolumeX } from 'lucide-react';
import { ALL_ELEVATED_FLAGS, MaterialPreset } from './data/elevations';
import { PhotonicSwitch } from './components/PhotonicSwitch';
import { ReferenceModal } from './components/ReferenceModal';
import { RealGlassMode } from './modes/RealGlassMode';
import { KnobLampMode } from './modes/KnobLampMode';
import { ParticleSwarmMode } from './modes/ParticleSwarmMode';
import { LiquidInkMode } from './modes/LiquidInkMode';
import { DragSkyMode } from './modes/DragSkyMode';
import { KelvinFieldMode } from './modes/KelvinFieldMode';
import { EclipsePrismMode } from './modes/EclipsePrismMode';
import { ChromaticPrismMode } from './modes/ChromaticPrismMode';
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
  | 'drag-sky'
  | 'kelvin-field'
  | 'eclipse-prism'
  | 'chromatic-prism';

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
    caption: 'Six kinetic particle repaint engines',
  },
  {
    id: 'liquid-ink',
    num: '04',
    shortLabel: 'Liquid Ink',
    title: 'Organic Liquid Ink',
    caption: 'Fluid wavefront across reading matter',
  },
  {
    id: 'drag-sky',
    num: '05',
    shortLabel: 'Drag Sky',
    title: 'Drag The Sky',
    caption: 'Naturalistic 24h alpine fjord & aurora',
  },
  {
    id: 'kelvin-field',
    num: '06',
    shortLabel: 'Kelvin Field',
    title: 'Kelvin Gravitational Field',
    caption: 'Planckian gravity dot-matrix field',
  },
  {
    id: 'eclipse-prism',
    num: '07',
    shortLabel: 'Eclipse',
    title: 'Solar Eclipse Transit',
    caption: 'Partial caustics, totality corona & umbra',
  },
  {
    id: 'chromatic-prism',
    num: '08',
    shortLabel: 'Optical Prism',
    title: 'Newtonian Optical Prism',
    caption: 'Real-physics crystal, EM waves & spectrum',
  },
];

export default function App() {
  // Continuous atmospheric field phi in [0, 1]: 0 = Day, 0.5 = Gray, 1 = Night
  const [activeModeIndex, setActiveModeIndex] = useState<number>(0);
  const [targetPhi, setTargetPhi] = useState<number>(0);
  const [material, setMaterial] = useState<MaterialPreset>('ceramic');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [referenceOpen, setReferenceOpen] = useState<boolean>(false);

  const activeMode = EXHIBITION_MODES[activeModeIndex];
  const activeThemeIndex = targetPhi < 0.28 ? 0 : targetPhi > 0.72 ? 2 : 1;
  const activeMaterialIndex = MATERIAL_OPTIONS.findIndex((m) => m.id === material);
  const studioPhaseLabel =
    activeThemeIndex === 0 ? 'Solar Day' : activeThemeIndex === 2 ? 'Lunar Night' : 'Titanium Gray';

  useEffect(() => {
    document.documentElement.dataset.theme =
      activeThemeIndex === 1 ? 'twilight' : activeThemeIndex === 2 ? 'night' : 'day';
  }, [activeThemeIndex]);

  const handleToggleDayNight = useCallback(() => {
    setTargetPhi((prev) => {
      const next = prev >= 0.5 ? 0 : 1;
      if (soundEnabled) acousticEngine.playDetent(next >= 0.5);
      return next;
    });
  }, [soundEnabled]);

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
      } else if (e.key >= '1' && e.key <= '8') {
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
    <div className="atmo-canvas surface-grain min-h-screen overflow-x-clip">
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
            className="atmo-fg-secondary hidden items-center gap-8 text-sm font-medium md:flex"
          >
            <a
              href="#exhibition"
              className="nav-link-glide whitespace-nowrap shrink-0 opacity-85 transition-opacity hover:opacity-100"
            >
              Exhibition
            </a>
            <a
              href="#index"
              className="nav-link-glide whitespace-nowrap shrink-0 opacity-85 transition-opacity hover:opacity-100"
            >
              Index
            </a>
            <a
              href="#studio"
              className="nav-link-glide whitespace-nowrap shrink-0 opacity-85 transition-opacity hover:opacity-100"
            >
              Studio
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
                {activeMode.num} / 08 · {activeMode.caption}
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
                    width: 'calc(33.333% - 2.66px)',
                    transform: `translate3d(${activeThemeIndex * 100}%, 0, 0)`,
                    transition: 'transform 360ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                  className="atmo-btn-active pointer-events-none absolute top-1 bottom-1 left-1 rounded-lg shadow-sm"
                />
                {THEME_STOPS.map((item, idx) => {
                  const active = idx === activeThemeIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`exhibition-mode-${item.id}`}
                      onClick={() => {
                        if (soundEnabled) acousticEngine.playDetent(item.value >= 0.5);
                        setTargetPhi(item.value);
                      }}
                      className={`relative z-10 rounded-lg px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-200 ${
                        active
                          ? 'text-[var(--atmo-control-active-fg)]'
                          : 'atmo-fg-secondary opacity-80 hover:opacity-100'
                      }`}
                    >
                      {item.label}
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

          {/* Single-Row 8-Mode Architectural Dock with Gliding Desktop Active Highlight */}
          <div
            role="tablist"
            aria-label="Select light and dark mode experience"
            className="atmo-control-track relative mt-4 grid w-full grid-cols-2 rounded-2xl border p-1 sm:grid-cols-4 lg:grid-cols-8"
          >
            {/* Gliding Active Pill Indicator (desktop single-row) */}
            <span
              aria-hidden="true"
              style={{
                width: 'calc(12.5% - 1px)',
                transform: `translate3d(${activeModeIndex * 100}%, 0, 0)`,
                transition: 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
              className="atmo-btn-active pointer-events-none absolute top-1 bottom-1 left-1 hidden rounded-xl shadow-sm lg:block"
            />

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
                  className={`relative z-10 flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-200 ${
                    active
                      ? 'atmo-btn-active lg:bg-transparent lg:text-[var(--atmo-control-active-fg)]'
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
                  onChangeTarget={setTargetPhi}
                  soundEnabled={soundEnabled}
                />
              )}
              {activeMode.id === 'knob-lamp' && (
                <KnobLampMode
                  targetPhi={targetPhi}
                  onChangeTarget={setTargetPhi}
                  soundEnabled={soundEnabled}
                />
              )}
              {activeMode.id === 'particle-swarm' && (
                <ParticleSwarmMode
                  targetPhi={targetPhi}
                  onChangeTarget={setTargetPhi}
                  soundEnabled={soundEnabled}
                />
              )}
              {activeMode.id === 'liquid-ink' && (
                <LiquidInkMode
                  targetPhi={targetPhi}
                  onChangeTarget={setTargetPhi}
                  soundEnabled={soundEnabled}
                />
              )}
              {activeMode.id === 'drag-sky' && (
                <DragSkyMode
                  targetPhi={targetPhi}
                  onChangeTarget={setTargetPhi}
                  soundEnabled={soundEnabled}
                />
              )}
              {activeMode.id === 'kelvin-field' && (
                <KelvinFieldMode
                  targetPhi={targetPhi}
                  onChangeTarget={setTargetPhi}
                  soundEnabled={soundEnabled}
                />
              )}
              {activeMode.id === 'eclipse-prism' && (
                <EclipsePrismMode
                  targetPhi={targetPhi}
                  onChangeTarget={setTargetPhi}
                  soundEnabled={soundEnabled}
                />
              )}
              {activeMode.id === 'chromatic-prism' && (
                <ChromaticPrismMode
                  targetPhi={targetPhi}
                  onChangeTarget={setTargetPhi}
                  soundEnabled={soundEnabled}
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
              Space toggle · ← → switch · 1–8 jump
            </span>
          </div>
        </section>

        {/* Section 2: Clean 4x2 Visual Gallery Index (Zero Text Clutter) */}
        <section id="index" className="atmo-border border-t py-16 lg:py-20">
          <div className="mx-auto max-w-[1240px] px-6 lg:px-10">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="font-mono-tabular atmo-fg-muted text-[11px] tracking-[0.14em] uppercase">
                  Curated Collection · 08
                </p>
                <h2 className="font-editorial atmo-fg mt-1.5 text-2xl font-medium tracking-tight sm:text-3xl">
                  Eight studies in light
                </h2>
              </div>
              <span className="font-mono-tabular atmo-fg-muted text-xs opacity-75">
                Day · Titanium Gray · Night
              </span>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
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
                      <span className="font-mono-tabular atmo-accent-text text-xs font-medium">
                        {m.num}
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
                onChangeTarget={setTargetPhi}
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
                    width: 'calc(33.333% - 2.66px)',
                    transform: `translate3d(${activeThemeIndex * 100}%, 0, 0)`,
                    transition: 'transform 360ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                  className="atmo-btn-active pointer-events-none absolute top-1 bottom-1 left-1 rounded-lg shadow-sm"
                />
                {THEME_STOPS.map((st, idx) => {
                  const active = idx === activeThemeIndex;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        if (soundEnabled) acousticEngine.playDetent(st.value >= 0.5);
                        setTargetPhi(st.value);
                      }}
                      className={`relative z-10 rounded-lg px-4 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-200 ${
                        active
                          ? 'text-[var(--atmo-control-active-fg)]'
                          : 'atmo-fg-secondary opacity-80 hover:opacity-100'
                      }`}
                    >
                      {st.label}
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
                    width: 'calc(33.333% - 2.66px)',
                    transform: `translate3d(${activeMaterialIndex * 100}%, 0, 0)`,
                    transition: 'transform 360ms cubic-bezier(0.22, 1, 0.36, 1)',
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
          <p className="font-editorial text-sm">Lumina · Eight continuous studies in light</p>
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

import React, { useCallback, useRef, useState } from 'react';
import { ABSTRACTION_PILLARS, ALL_ELEVATED_FLAGS, MaterialPreset } from '../data/elevations';
import { GLYPH_CATALOG, GlyphId } from '../engine/glyphs';
import { clamp, interpolateAtmosphere } from '../engine/spring';
import { PhotonicSwitch, PhotonicTelemetry } from './PhotonicSwitch';

interface AbstractionPlaygroundProps {
  material: MaterialPreset;
  soundEnabled: boolean;
}

export const AbstractionPlayground: React.FC<AbstractionPlaygroundProps> = ({
  material,
  soundEnabled,
}) => {
  const [fromGlyph, setFromGlyph] = useState<GlyphId>('sun');
  const [toGlyph, setToGlyph] = useState<GlyphId>('compass');
  const [sharedPhi, setSharedPhi] = useState<number>(0);

  // Direct DOM refs updated inside rAF so scrubbing/morphing runs at 60fps with ZERO React re-renders
  const dialButtonRef = useRef<HTMLButtonElement | null>(null);
  const dialDotRef = useRef<HTMLSpanElement | null>(null);
  const dialArcRef = useRef<SVGCircleElement | null>(null);
  const phiTextRef = useRef<HTMLParagraphElement | null>(null);
  const velTextRef = useRef<HTMLParagraphElement | null>(null);
  const angleTextRef = useRef<HTMLParagraphElement | null>(null);
  const dispTextRef = useRef<HTMLParagraphElement | null>(null);

  const handleLiveSignal = useCallback((sig: PhotonicTelemetry) => {
    const atmo = interpolateAtmosphere(sig.phi, true);
    const dialRotationDeg = -135 + sig.phi * 270;

    if (dialButtonRef.current) {
      dialButtonRef.current.style.transform = `rotate(${dialRotationDeg.toFixed(2)}deg)`;
    }
    if (dialDotRef.current) {
      dialDotRef.current.style.backgroundColor = atmo.accentRim;
      dialDotRef.current.style.boxShadow = `0 0 10px ${atmo.accentRim}`;
    }
    if (dialArcRef.current) {
      dialArcRef.current.setAttribute('stroke', atmo.accentRim);
      dialArcRef.current.setAttribute('stroke-dasharray', `${(sig.phi * 276.46).toFixed(1)} 276.46`);
    }
    if (phiTextRef.current) {
      phiTextRef.current.textContent = sig.phi.toFixed(3);
    }
    if (velTextRef.current) {
      velTextRef.current.textContent = `${sig.velocity >= 0 ? '+' : ''}${sig.velocity.toFixed(2)}/s`;
    }
    if (angleTextRef.current) {
      angleTextRef.current.textContent = `${Math.round(sig.lightAngleDeg)}°`;
    }
    if (dispTextRef.current) {
      dispTextRef.current.textContent = `${Math.round(sig.dispersion * 100)}%`;
    }
  }, []);

  return (
    <section
      id="abstraction"
      className="atmo-border mx-auto max-w-[1200px] border-t px-6 py-24 lg:px-10"
    >
      {/* Editorial Question & Thesis */}
      <div className="max-w-3xl">
        <p className="atmo-fg-muted text-sm font-medium">
          Architectural Synthesis
        </p>
        <h2 className="font-editorial text-balance atmo-fg mt-3 text-3xl font-medium tracking-tight sm:text-4xl">
          “What higher-level abstraction would make this entire problem disappear?”
        </h2>
        <p className="atmo-fg-secondary mt-5 text-base leading-relaxed">
          Building bespoke micro-interactions like this switch is painful because engineers manually
          juggle seven disconnected layers: a boolean theme flag, CSS transition timings, a fake SVG
          glow, an imperative particle loop, hardcoded day/night hex values, audio triggers, and
          fragile interruption recovery.
        </p>
        <p className="atmo-fg-secondary mt-3 text-base leading-relaxed">
          The abstraction that dissolves the entire problem is a{' '}
          <strong className="atmo-fg font-semibold">
            Unified Photonic Field &amp; Optimal-Transport Glyph Engine
          </strong>
          : one continuous spring scalar <span className="font-mono-tabular">Φ ∈ [0, 1]</span>{' '}
          paired with normalized point-cloud icons and a shared scene light vector. Any control—toggle,
          dial, or scrubber—simply binds to the same physical field.
        </p>
      </div>

      {/* Three Pillars — Clean 3-column hairline grid */}
      <div className="atmo-border mt-14 grid grid-cols-1 gap-8 border-y py-10 md:grid-cols-3">
        {ABSTRACTION_PILLARS.map((pillar) => (
          <div key={pillar.step} className="flex flex-col gap-3">
            <span className="font-mono-tabular atmo-accent-text text-xs font-medium">
              Pillar {pillar.step}
            </span>
            <h3 className="atmo-fg text-base font-semibold tracking-tight">
              {pillar.title}
            </h3>
            <p className="atmo-fg-muted text-sm leading-relaxed">
              {pillar.legacyPain}
            </p>
            <p className="atmo-fg-secondary text-sm leading-relaxed">
              {pillar.unifiedPrinciple}
            </p>
          </div>
        ))}
      </div>

      {/* Interactive Proof: Single Shared Field Driving 3 Distinct Primitives */}
      <div className="atmo-surface mt-16 rounded-2xl border p-6 sm:p-10">
        <div className="atmo-border flex flex-col justify-between gap-6 border-b pb-8 lg:flex-row lg:items-end">
          <div>
            <h3 className="atmo-fg text-xl font-semibold tracking-tight">
              Live Proof: One Field, Arbitrary Glyphs, Three Primitives
            </h3>
            <p className="atmo-fg-secondary mt-2 max-w-xl text-sm leading-relaxed">
              Pick any pair of glyphs below—there is zero per-pair animation code. Scrub the field,
              click the toggle, or step the rotary dial and watch every primitive react to the same
              continuous physical signal.
            </p>
          </div>

          {/* Glyph Pair Selectors */}
          <div className="flex flex-wrap items-center gap-4">
            <label className="atmo-fg-secondary flex flex-col gap-1.5 text-xs font-medium">
              <span>State A (Φ = 0)</span>
              <select
                aria-label="Select glyph for State A"
                value={fromGlyph}
                onChange={(e) => setFromGlyph(e.target.value as GlyphId)}
                className="atmo-surface-solid atmo-fg rounded-lg border px-3 py-2 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:focus-visible:ring-indigo-400"
              >
                {GLYPH_CATALOG.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="atmo-fg-secondary flex flex-col gap-1.5 text-xs font-medium">
              <span>State B (Φ = 1)</span>
              <select
                aria-label="Select glyph for State B"
                value={toGlyph}
                onChange={(e) => setToGlyph(e.target.value as GlyphId)}
                className="atmo-surface-solid atmo-fg rounded-lg border px-3 py-2 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:focus-visible:ring-indigo-400"
              >
                {GLYPH_CATALOG.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {/* 3 Synchronized Primitives Stage */}
        <div className="mt-10 grid grid-cols-1 items-center gap-10 lg:grid-cols-3">
          {/* Primitive 1: Arbitrary Glyph Photonic Switch */}
          <div className="flex flex-col items-center gap-5">
            <PhotonicSwitch
              size="compact"
              targetPhi={sharedPhi}
              onChangeTarget={setSharedPhi}
              onLiveFieldChange={handleLiveSignal}
              fromGlyph={fromGlyph}
              toGlyph={toGlyph}
              material={material}
              flags={ALL_ELEVATED_FLAGS}
              soundEnabled={soundEnabled}
              ariaLabel={`Morph between ${fromGlyph} and ${toGlyph}`}
              testId="playground-switch"
            />
            <div className="text-center">
              <p className="atmo-fg text-sm font-medium">
                01. Point-Cloud Switch
              </p>
              <p className="atmo-fg-muted mt-0.5 text-xs">
                Click or drag to morph {fromGlyph} ↔ {toGlyph}
              </p>
            </div>
          </div>

          {/* Primitive 2: Shared-Light Rotary Photonic Dial */}
          <div className="flex flex-col items-center gap-5">
            <div className="relative flex h-[96px] w-[96px] items-center justify-center">
              <svg
                viewBox="0 0 100 100"
                className="pointer-events-none absolute inset-0 h-full w-full -rotate-90"
                aria-hidden="true"
              >
                <circle
                  cx="50"
                  cy="50"
                  r="44"
                  fill="none"
                  stroke="var(--atmo-border)"
                  strokeWidth="3"
                />
                <circle
                  ref={dialArcRef}
                  cx="50"
                  cy="50"
                  r="44"
                  fill="none"
                  stroke="var(--atmo-accent-rim)"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeDasharray="0 276.46"
                />
              </svg>

              <button
                ref={dialButtonRef}
                type="button"
                aria-label="Step photonic rotary dial"
                onClick={() => {
                  const next = sharedPhi < 0.25 ? 0.5 : sharedPhi < 0.75 ? 1 : 0;
                  setSharedPhi(next);
                }}
                style={{ transform: 'rotate(-135deg)', willChange: 'transform' }}
                className="atmo-surface-solid atmo-border relative flex h-[74px] w-[74px] cursor-pointer items-start justify-center rounded-full border pt-2.5 shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:focus-visible:ring-indigo-400"
              >
                <span
                  ref={dialDotRef}
                  style={{ backgroundColor: 'var(--atmo-accent-rim)' }}
                  className="block h-3 w-1.5 rounded-full"
                />
              </button>
            </div>
            <div className="text-center">
              <p className="atmo-fg text-sm font-medium">
                02. Photonic Rotary Dial
              </p>
              <p className="atmo-fg-muted mt-0.5 text-xs">
                Click to cycle 0.0 → 0.5 → 1.0 detents
              </p>
            </div>
          </div>

          {/* Primitive 3: Continuous Field Scrubber */}
          <div className="flex w-full flex-col items-center gap-5 px-2">
            <div className="w-full max-w-[260px]">
              <div className="atmo-fg-muted mb-2 flex items-center justify-between text-xs">
                <span>{GLYPH_CATALOG.find((g) => g.id === fromGlyph)?.label}</span>
                <span>{GLYPH_CATALOG.find((g) => g.id === toGlyph)?.label}</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={Number(clamp(sharedPhi, 0, 1).toFixed(2))}
                aria-label="Scrub continuous photonic field scalar phi"
                onChange={(e) => setSharedPhi(parseFloat(e.target.value))}
                style={{ accentColor: 'var(--atmo-accent-rim)' }}
                className="atmo-control-track h-2 w-full cursor-pointer appearance-none rounded-full"
              />
              <div className="mt-3 flex justify-between gap-2">
                {[
                  { label: '0.0', val: 0 },
                  { label: '0.5 Mid', val: 0.5 },
                  { label: '1.0', val: 1 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setSharedPhi(preset.val)}
                    className="atmo-border atmo-fg-secondary rounded-md border px-2.5 py-1 text-xs font-medium hover:opacity-100 opacity-80 transition-opacity"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="text-center">
              <p className="atmo-fg text-sm font-medium">
                03. Continuous Field Scrubber
              </p>
              <p className="atmo-fg-muted mt-0.5 text-xs">
                Direct scalar control of Φ with zero keyframes
              </p>
            </div>
          </div>
        </div>

        {/* Clean Tabular Signal Readout Strip (zero-re-render DOM refs) */}
        <div className="atmo-border mt-10 grid grid-cols-2 gap-6 border-t pt-6 sm:grid-cols-4">
          <div>
            <p className="atmo-fg-muted text-xs">Field Scalar (Φ)</p>
            <p
              ref={phiTextRef}
              data-testid="signal-phi"
              className="font-mono-tabular atmo-fg mt-1 text-lg font-medium"
            >
              0.000
            </p>
          </div>
          <div>
            <p className="atmo-fg-muted text-xs">Spring Velocity (v)</p>
            <p
              ref={velTextRef}
              className="font-mono-tabular atmo-fg mt-1 text-lg font-medium"
            >
              +0.00/s
            </p>
          </div>
          <div>
            <p className="atmo-fg-muted text-xs">Rim Light Azimuth (θ)</p>
            <p
              ref={angleTextRef}
              className="font-mono-tabular atmo-fg mt-1 text-lg font-medium"
            >
              18°
            </p>
          </div>
          <div>
            <p className="atmo-fg-muted text-xs">Particle Dispersion (E)</p>
            <p
              ref={dispTextRef}
              className="font-mono-tabular atmo-fg mt-1 text-lg font-medium"
            >
              0%
            </p>
          </div>
        </div>
      </div>
    </section>
  );
};

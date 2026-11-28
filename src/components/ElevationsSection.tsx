import React from 'react';
import {
  ALL_ELEVATED_FLAGS,
  BASELINE_FLAGS,
  ElevationFlags,
  TEN_ELEVATIONS,
} from '../data/elevations';

interface ElevationsSectionProps {
  flags: ElevationFlags;
  onToggleFlag: (key: keyof ElevationFlags) => void;
  onApplyPreset: (next: ElevationFlags) => void;
}

export const ElevationsSection: React.FC<ElevationsSectionProps> = ({
  flags,
  onToggleFlag,
  onApplyPreset,
}) => {
  const activeCount = Object.values(flags).filter(Boolean).length;
  const isAllElevated = activeCount === TEN_ELEVATIONS.length;
  const isBaseline = activeCount === 0;

  return (
    <section
      id="elevations"
      className="atmo-border mx-auto max-w-[1200px] border-t px-6 py-24 lg:px-10"
    >
      <div className="flex flex-col justify-between gap-8 lg:flex-row lg:items-end">
        <div className="max-w-2xl">
          <p className="atmo-fg-muted text-sm font-medium">
            Craft Critique &amp; Live Upgrades
          </p>
          <h2 className="font-editorial text-balance atmo-fg mt-3 text-3xl font-medium tracking-tight sm:text-4xl">
            Ten ways to elevate the tactile switch beyond the reference
          </h2>
          <p className="atmo-fg-secondary mt-4 text-base leading-relaxed">
            Every upgrade below is wired directly into the live switch above. Toggle any individual
            capability—or compare all ten against the baseline behavior—to feel the difference in
            real time.
          </p>
        </div>

        {/* Clean segmented preset switcher */}
        <div className="flex flex-col items-start gap-2 sm:items-end shrink-0">
          <div
            role="group"
            aria-label="Compare elevated and baseline presets"
            className="atmo-control-track inline-flex items-center gap-1 rounded-xl border p-1"
          >
            <button
              type="button"
              onClick={() => onApplyPreset(ALL_ELEVATED_FLAGS)}
              className={`rounded-lg px-4 py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-opacity ${
                isAllElevated
                  ? 'atmo-btn-active'
                  : 'atmo-fg-secondary hover:opacity-100 opacity-80'
              }`}
            >
              All 10 Elevated
            </button>
            <button
              type="button"
              onClick={() => onApplyPreset(BASELINE_FLAGS)}
              className={`rounded-lg px-4 py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-opacity ${
                isBaseline
                  ? 'atmo-btn-active'
                  : 'atmo-fg-secondary hover:opacity-100 opacity-80'
              }`}
            >
              Reference Baseline
            </button>
          </div>
          <p className="font-mono-tabular atmo-fg-muted text-xs">
            {activeCount} of {TEN_ELEVATIONS.length} upgrades active
          </p>
        </div>
      </div>

      {/* 2-Column Editorial Specification List */}
      <div className="atmo-border mt-14 grid grid-cols-1 gap-x-12 gap-y-0 border-t md:grid-cols-2">
        {TEN_ELEVATIONS.map((item) => {
          const enabled = flags[item.key];
          return (
            <article
              key={item.key}
              className="atmo-border flex flex-col justify-between border-b py-8"
            >
              <div>
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-baseline gap-3">
                    <span className="font-mono-tabular atmo-accent-text text-sm font-medium">
                      {item.number}
                    </span>
                    <span className="atmo-fg-muted text-xs">
                      {item.category}
                    </span>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label={`Toggle upgrade ${item.number}: ${item.title}`}
                    onClick={() => onToggleFlag(item.key)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:focus-visible:ring-indigo-400 ${
                      enabled
                        ? 'atmo-btn-active hover:opacity-90'
                        : 'atmo-border atmo-fg-secondary border hover:opacity-100 opacity-80'
                    }`}
                  >
                    {enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                <h3 className="atmo-fg mt-3 text-lg font-semibold tracking-tight">
                  {item.title}
                </h3>

                <p className="atmo-fg-muted mt-2.5 text-sm leading-relaxed">
                  <span className="atmo-fg-secondary font-medium">Limit in baseline: </span>
                  {item.problem}
                </p>

                <p className="atmo-fg-secondary mt-2 text-sm leading-relaxed">
                  <span className="atmo-fg font-medium">Elevation: </span>
                  {item.elevation}
                </p>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};

import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';

interface ReferenceModalProps {
  open: boolean;
  onClose: () => void;
}

const REFERENCE_CLIPS = [
  {
    id: 'multi',
    label: 'Original 6-Mode Reference',
    src: '/assets/aistudio/SaveTwitter.Net_bI-aySRm0fNw335G__1898p__ebf115ce.mp4',
    summary:
      'Original six-mode reference study expanded in Lumina to eight interactive studies: Real Optical Glass, Knob-as-Lamp, Particle Swarm (with Stormbolt), Organic Liquid Ink, Procedural Alpine Fjord Sky, Kelvin Field, Solar Eclipse Transit, and Newtonian Optical Prism.',
  },
  {
    id: 'switch',
    label: 'Original Tactile Switch',
    src: '/assets/aistudio/SaveTwitter.Net_bAnCnA0V8orpC5kk__2160p__6619eb5a.mp4',
    summary:
      'Recessed matte squircle trough, glowing perimeter filament, and dot-matrix sun-to-crescent particle dispersion.',
  },
];

export const ReferenceModal: React.FC<ReferenceModalProps> = ({ open, onClose }) => {
  const [activeClipId, setActiveClipId] = useState<string>('multi');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const clip = REFERENCE_CLIPS.find((c) => c.id === activeClipId) ?? REFERENCE_CLIPS[0];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reference-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="atmo-surface-solid atmo-fg relative w-full max-w-3xl overflow-hidden rounded-2xl border p-6 shadow-2xl sm:p-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="atmo-fg-muted text-xs font-medium">
              Reference Study Clips
            </p>
            <h2
              id="reference-modal-title"
              className="font-editorial atmo-fg mt-1 text-2xl font-medium tracking-tight"
            >
              Original References vs. Lumina
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <div
              role="group"
              aria-label="Select reference clip"
              className="atmo-control-track inline-flex items-center gap-1 rounded-xl border p-1"
            >
              {REFERENCE_CLIPS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setActiveClipId(c.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-opacity ${
                    c.id === clip.id
                      ? 'atmo-btn-active'
                      : 'atmo-fg-secondary hover:opacity-100 opacity-80'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close reference modal"
              className="atmo-border atmo-fg-secondary flex h-10 w-10 items-center justify-center rounded-lg border hover:opacity-100 opacity-80 transition-opacity"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="atmo-border mt-6 overflow-hidden rounded-xl border bg-black">
          <video
            key={clip.id}
            src={clip.src}
            controls
            loop
            muted
            playsInline
            className="aspect-video w-full object-contain"
          />
        </div>

        <p className="atmo-fg-secondary mt-5 text-sm leading-relaxed">
          {clip.summary}
        </p>
      </div>
    </div>
  );
};

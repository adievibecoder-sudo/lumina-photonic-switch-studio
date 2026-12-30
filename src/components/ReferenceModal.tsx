import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';

interface ReferenceModalProps {
  open: boolean;
  onClose: () => void;
}

const REFERENCE_CLIPS = [
  {
    id: 'matchstick',
    label: 'Matchstick',
    src: '/assets/aistudio/SaveTwitter.Net_8nDdnIGx0Fe3Jaht__1080p__5bb27ff7.mp4',
    summary:
      'Charcoal matte slate with an embossed diamond striker strip, square birchwood matchstick, crimson sulfur head, strike spark fan, dancing flame illumination, and curling smoke plume.',
  },
  {
    id: 'snowflake',
    label: 'Snowflake',
    src: '/assets/aistudio/SaveTwitter.Net_iZ7i0V4YQn4gw2gR__2160p___1__287f7f32.mp4',
    summary:
      'Warm cream Venetian plaster track with an embossed frosted medallion that flash-freezes into a massive faceted 3D hexagonal ice crystal over frosted winter glass and snowdrifts.',
  },
  {
    id: 'cat-eye',
    label: 'Cat Eye',
    src: '/assets/aistudio/SaveTwitter.Net_BgmFnGw9JLbrt31J__1080p__96be85e1.mp4',
    summary:
      'Ginger tabby fur toggle with cream rim tufts, vertical slit-to-dilated chartreuse iris, 4-pane studio window reflection, full eyelid blink swap, and 11 ambient glowing creature eyes at night.',
  },
  {
    id: 'lotus-pond',
    label: 'Lotus Pond',
    src: '/assets/aistudio/SaveTwitter.Net_8YiaJK9cOD6dlIg8__1080p__a9ff4e6b.mp4',
    summary:
      'Brass-rimmed oval water trough on dappled sunlit stone featuring a 42-petal pink lotus that glides left and curls into a warm glowing lantern bud beside a moonlit reflection.',
  },
  {
    id: 'dandelion',
    label: 'Dandelion',
    src: '/assets/aistudio/SaveTwitter.Net_oxxbAe7O7KxrT_Gu__1080p__8d135765.mp4',
    summary:
      'Sunlit sage-olive hold-to-delete pill with a vermilion liquid progress fill, 148 feathered pappus parachutes scattering in a slate-teal gust, bare spiky calyx head, and Undo rewind.',
  },
  {
    id: 'sunflower',
    label: 'Sunflower',
    src: '/assets/aistudio/SaveTwitter.Net_IUlKATSd5lhxMtSi__1080p__2c04c7ba.mp4',
    summary:
      'Sculpted porcelain-to-slate pill switch with a 620-seed Fibonacci sunflower that shatters 60 veined petals into drifting fireflies at night and rewinds in golden orbital comet arcs.',
  },
  {
    id: 'multi',
    label: '6-Mode Ref',
    src: '/assets/aistudio/SaveTwitter.Net_bI-aySRm0fNw335G__1898p__ebf115ce.mp4',
    summary:
      'Original six-mode reference study expanded in Lumina to twelve interactive studies.',
  },
  {
    id: 'switch',
    label: 'Tactile Switch',
    src: '/assets/aistudio/SaveTwitter.Net_bAnCnA0V8orpC5kk__2160p__6619eb5a.mp4',
    summary:
      'Recessed matte squircle trough, glowing perimeter filament, and dot-matrix sun-to-crescent particle dispersion.',
  },
];

export const ReferenceModal: React.FC<ReferenceModalProps> = ({ open, onClose }) => {
  const [activeClipId, setActiveClipId] = useState<string>('cat-eye');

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

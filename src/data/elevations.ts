export type MaterialPreset = 'ceramic' | 'titanium' | 'frosted';

export interface ElevationFlags {
  continuousScrub: boolean;
  cursorRimLight: boolean;
  curlTurbulence: boolean;
  troughCaustics: boolean;
  pressDetentAudio: boolean;
  chromaticDispersion: boolean;
  livingIdle: boolean;
  materialitySurface: boolean;
  ambientCoupling: boolean;
  multiGlyphMorph: boolean;
}

export const ALL_ELEVATED_FLAGS: ElevationFlags = {
  continuousScrub: true,
  cursorRimLight: true,
  curlTurbulence: true,
  troughCaustics: true,
  pressDetentAudio: true,
  chromaticDispersion: true,
  livingIdle: true,
  materialitySurface: true,
  ambientCoupling: true,
  multiGlyphMorph: true,
};

export const BASELINE_FLAGS: ElevationFlags = {
  continuousScrub: false,
  cursorRimLight: false,
  curlTurbulence: false,
  troughCaustics: false,
  pressDetentAudio: false,
  chromaticDispersion: false,
  livingIdle: false,
  materialitySurface: false,
  ambientCoupling: false,
  multiGlyphMorph: false,
};

export interface ElevationIdea {
  number: string;
  key: keyof ElevationFlags;
  title: string;
  category: string;
  problem: string;
  elevation: string;
}

export const TEN_ELEVATIONS: ElevationIdea[] = [
  {
    number: '01',
    key: 'continuousScrub',
    title: 'Continuous Drag-to-Scrub & Twilight Midpoint',
    category: 'Gesture Physics',
    problem: 'Binary click-only switches jump straight from day to night, wasting the richest visual moment in the middle.',
    elevation: 'Drag the thumb smoothly across the trough to pause inside a warm golden-hour twilight state where particles hover in equilibrium before magnetically snapping on release.',
  },
  {
    number: '02',
    key: 'cursorRimLight',
    title: 'Pointer-Tracked Rim Optics & Anisotropic Specular',
    category: 'Real-Time Optics',
    problem: 'A fixed looping edge glow feels pre-rendered and ignores where the user is actually pointing.',
    elevation: 'Tie the luminous squircle filament and subtle 3D ceramic tilt directly to pointer coordinates so the thumb behaves like milled sapphire under a moving lamp.',
  },
  {
    number: '03',
    key: 'curlTurbulence',
    title: 'Coherent Curl-Vortex Flight & Velocity Trails',
    category: 'Particle Motion',
    problem: 'Uniform random scatter looks noisy and detached from the thumb’s momentum.',
    elevation: 'Route all 128 dots through staggered golden-angle vortex arcs with subtle directional streaks so particles flow like magnetized filings into the target glyph.',
  },
  {
    number: '04',
    key: 'troughCaustics',
    title: 'Machined Trough Caustics & Dynamic Occlusion',
    category: 'Surface Lighting',
    problem: 'When the rim glow floats above an unlit track, the thumb feels composited on top rather than physically seated inside.',
    elevation: 'Project directional light bleed onto the concave recessed wall of the track and tighten contact occlusion shadows dynamically as the thumb travels.',
  },
  {
    number: '05',
    key: 'pressDetentAudio',
    title: 'Z-Axis Press Detent & Synthesized Tactile Acoustics',
    category: 'Haptic Feedback',
    problem: 'Silent UI controls with flat click states lose the satisfying mechanical weight of physical hardware.',
    elevation: 'Depress the thumb slightly into the track on pointer-down with tightened shadow distance, paired with a procedurally synthesized Web Audio ceramic click and soft harmonic.',
  },
  {
    number: '06',
    key: 'chromaticDispersion',
    title: 'Optical Chromatic Micro-Dispersion',
    category: 'Spectral Craft',
    problem: 'Single-hue CSS box shadows wash out into flat neon haze at higher intensities.',
    elevation: 'Split the brightest 15% of the rim arc into subtle amber-to-coral and periwinkle-to-ice spectral edges for genuine glass refraction depth.',
  },
  {
    number: '07',
    key: 'livingIdle',
    title: 'Living Micro-Motion After Settle',
    category: 'Ambient Life',
    problem: 'Once the morph finishes, the switch freezes into a static icon with no sense of atmosphere.',
    elevation: 'Breathe subtle asynchronous luminance waves across the solar rays and gently twinkle the lunar companion stars while resting.',
  },
  {
    number: '08',
    key: 'materialitySurface',
    title: 'Tactile Physical Material Presets',
    category: 'Materiality',
    problem: 'One glossy gradient look doesn’t fit every product environment or hardware aesthetic.',
    elevation: 'Switch between Matte Ceramic, Brushed Titanium, and Smoked Frosted Glass—recalibrating specular highlight sharpness, chamfer contrast, and inner subsurface glow.',
  },
  {
    number: '09',
    key: 'ambientCoupling',
    title: 'Continuous Whole-Canvas Atmosphere Coupling',
    category: 'Environment Sync',
    problem: 'Hard toggling a dark-mode class snaps the page abruptly while the switch is still sliding.',
    elevation: 'Couple the entire page’s ambient backdrop, surface contrast, and rim temperature continuously to the switch’s exact spring scalar Φ.',
  },
  {
    number: '10',
    key: 'multiGlyphMorph',
    title: 'Arbitrary Point-Cloud Glyph Targets',
    category: 'Topology',
    problem: 'Hardcoding a Sun-to-Moon transition means rewriting the entire animation for any other icon pair.',
    elevation: 'Represent every icon as a normalized 128-point cloud paired by radial polar order—unlocking instant morphing across Sun, Moon, Eclipse, Bolt, Wave, and Compass.',
  },
];

export interface AbstractionLayer {
  step: string;
  title: string;
  legacyPain: string;
  unifiedPrinciple: string;
}

export const ABSTRACTION_PILLARS: AbstractionLayer[] = [
  {
    step: '01',
    title: 'One Continuous Physical Field (Φ, v, θ)',
    legacyPain: 'Discrete booleans (isDark) paired with one-shot CSS transitions break whenever users interrupt mid-flight, scrub halfway, or add intermediate states.',
    unifiedPrinciple: 'Replace boolean state with a single spring-driven scalar Φ ∈ [0, 1], velocity v, and pointer light vector θ. Every color, shadow, caustic, and sound is a pure function of Φ.',
  },
  {
    step: '02',
    title: 'Glyphs as Optimal-Transport Point Clouds',
    legacyPain: 'Hand-crafting bespoke morph timelines for every icon pair (Sun ↔ Moon, Play ↔ Pause) scales quadratically and turns design systems brittle.',
    unifiedPrinciple: 'Normalize every glyph into an N-point polar-sorted distribution. One universal curl-field evaluator morphs any glyph A into any glyph B with zero per-pair animation code.',
  },
  {
    step: '03',
    title: 'Shared Photonic Surface Context',
    legacyPain: 'Per-component box-shadows and hardcoded glow colors drift out of sync across toggles, dials, sliders, and cards.',
    unifiedPrinciple: 'Declare material tokens (roughness, emission, chamfer) inside a shared light field so every control on screen reacts coherently to the same light source and energy state.',
  },
];

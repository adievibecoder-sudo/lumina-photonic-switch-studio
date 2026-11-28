export type GlyphId = 'sun' | 'moon' | 'eclipse' | 'storm' | 'wave' | 'compass';

export interface GlyphPoint {
  x: number; // Normalized [-1, 1]
  y: number; // Normalized [-1, 1]
  size: number; // Relative dot radius multiplier [0.45, 1.25]
  luminance: number; // Base brightness [0.4, 1.0]
  twinklePhase: number; // Phase offset for living idle shimmer
  group: 'core' | 'ray' | 'star';
}

export interface GlyphMeta {
  id: GlyphId;
  label: string;
  shortDesc: string;
}

export const GLYPH_CATALOG: GlyphMeta[] = [
  { id: 'sun', label: 'Solar Matrix', shortDesc: 'Halftone disc with 8 radiating pulse rays' },
  { id: 'moon', label: 'Lunar Crescent', shortDesc: 'Shadow-carved crescent with companion stars' },
  { id: 'eclipse', label: 'Corona Ring', shortDesc: 'Annular ring with outer solar prominences' },
  { id: 'storm', label: 'Arc Bolt', shortDesc: 'High-contrast diagonal lightning lattice' },
  { id: 'wave', label: 'Harmonic Wave', shortDesc: 'Three-band acoustic interference field' },
  { id: 'compass', label: 'North Star', shortDesc: 'Four-point navigational astrolabe rose' },
];

export const PARTICLE_COUNT = 128;

/**
 * Deterministic PRNG (Mulberry32) so glyph point clouds and morph pairs are 100% reproducible.
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalizeToCount(points: GlyphPoint[], targetCount: number, seed: number): GlyphPoint[] {
  if (points.length === targetCount) return points;
  const rng = mulberry32(seed);
  const out = [...points];

  if (out.length > targetCount) {
    // Deterministic stride sampling preserving visual density
    const sampled: GlyphPoint[] = [];
    const step = out.length / targetCount;
    for (let i = 0; i < targetCount; i++) {
      sampled.push(out[Math.floor(i * step)]);
    }
    return sampled;
  }

  while (out.length < targetCount) {
    const base = points[out.length % points.length];
    out.push({
      ...base,
      x: base.x + (rng() - 0.5) * 0.03,
      y: base.y + (rng() - 0.5) * 0.03,
      size: base.size * 0.72,
      luminance: base.luminance * 0.75,
      twinklePhase: rng() * Math.PI * 2,
    });
  }
  return out;
}

function generateSunPoints(): GlyphPoint[] {
  const pts: GlyphPoint[] = [];
  const grid = 8;
  const spacing = 0.084;

  // Dense, unmistakably circular halftone core
  for (let gx = -grid; gx <= grid; gx++) {
    for (let gy = -grid; gy <= grid; gy++) {
      const x = gx * spacing;
      const y = gy * spacing;
      const d = Math.hypot(x, y);
      if (d <= 0.345) {
        const edgeFade = 1 - (d / 0.42) * 0.24;
        pts.push({
          x,
          y,
          size: 0.92 * edgeFade,
          luminance: 0.92 + (1 - d / 0.38) * 0.08,
          twinklePhase: (gx * 0.7 + gy * 1.1) % (Math.PI * 2),
          group: 'core',
        });
      }
    }
  }

  // 8 crisp radiating dotted rays (cardinal + diagonal)
  for (let rIdx = 0; rIdx < 8; rIdx++) {
    const angle = (rIdx * Math.PI) / 4;
    const isCardinal = rIdx % 2 === 0;
    const dotsInRay = isCardinal ? 4 : 3;
    const startDist = 0.49;
    const stepDist = isCardinal ? 0.115 : 0.125;

    for (let k = 0; k < dotsInRay; k++) {
      const dist = startDist + k * stepDist;
      pts.push({
        x: Math.cos(angle) * dist,
        y: Math.sin(angle) * dist,
        size: isCardinal ? 0.88 - k * 0.09 : 0.8 - k * 0.1,
        luminance: 0.95 - k * 0.08,
        twinklePhase: rIdx * 0.78 + k * 0.45,
        group: 'ray',
      });
    }
  }

  return normalizeToCount(pts, PARTICLE_COUNT, 101);
}

function generateMoonPoints(): GlyphPoint[] {
  const pts: GlyphPoint[] = [];
  const spacing = 0.086;

  // Crescent disc carved by an offset shadow circle
  for (let gx = -9; gx <= 9; gx++) {
    for (let gy = -9; gy <= 9; gy++) {
      const x = gx * spacing - 0.06;
      const y = gy * spacing + 0.03;
      const distMain = Math.hypot(x + 0.08, y - 0.02);
      const distCut = Math.hypot(x - 0.24, y + 0.21);

      if (distMain <= 0.66 && distCut >= 0.46) {
        const edgeBoost = Math.min(1, (distCut - 0.44) / 0.28);
        pts.push({
          x,
          y,
          size: 0.76 + edgeBoost * 0.32,
          luminance: 0.72 + edgeBoost * 0.28,
          twinklePhase: (gx * 0.5 + gy * 0.9) % (Math.PI * 2),
          group: 'core',
        });
      }
    }
  }

  // Companion star cluster in upper-right negative space of the crescent
  const stars: Array<[number, number, number]> = [
    [0.44, -0.44, 1.05],
    [0.44, -0.54, 0.6],
    [0.44, -0.34, 0.6],
    [0.34, -0.44, 0.6],
    [0.54, -0.44, 0.6],
    [0.2, -0.22, 0.72],
    [0.62, -0.14, 0.78],
    [0.56, 0.16, 0.58],
    [0.12, -0.56, 0.64],
  ];

  stars.forEach(([sx, sy, sz], i) => {
    pts.push({
      x: sx,
      y: sy,
      size: sz,
      luminance: 1,
      twinklePhase: i * 1.37,
      group: 'star',
    });
  });

  return normalizeToCount(pts, PARTICLE_COUNT, 202);
}

function generateEclipsePoints(): GlyphPoint[] {
  const pts: GlyphPoint[] = [];
  // Dense luminous corona ring
  const innerRing = 48;
  const outerRing = 56;
  for (let i = 0; i < innerRing; i++) {
    const a = (i / innerRing) * Math.PI * 2;
    pts.push({
      x: Math.cos(a) * 0.44,
      y: Math.sin(a) * 0.44,
      size: 0.98,
      luminance: 1,
      twinklePhase: a * 2,
      group: 'core',
    });
  }
  for (let i = 0; i < outerRing; i++) {
    const a = (i / outerRing) * Math.PI * 2;
    const flare = 1 + 0.12 * Math.sin(a * 4 + 0.6);
    pts.push({
      x: Math.cos(a) * 0.56 * flare,
      y: Math.sin(a) * 0.56 * flare,
      size: 0.78,
      luminance: 0.85,
      twinklePhase: a * 3,
      group: 'ray',
    });
  }
  // 24 diamond-ring flare dots on top-right
  for (let i = 0; i < 24; i++) {
    const a = -0.75 + (i - 12) * 0.045;
    const r = 0.64 + (1 - Math.abs(i - 12) / 12) * 0.2;
    pts.push({
      x: Math.cos(a) * r,
      y: Math.sin(a) * r,
      size: 0.65 + (1 - Math.abs(i - 12) / 12) * 0.4,
      luminance: 1,
      twinklePhase: i * 0.4,
      group: 'star',
    });
  }
  return normalizeToCount(pts, PARTICLE_COUNT, 303);
}

function generateStormPoints(): GlyphPoint[] {
  const pts: GlyphPoint[] = [];
  const spacing = 0.088;
  // Crisp diagonal lightning bolt polygon test
  for (let gx = -9; gx <= 9; gx++) {
    for (let gy = -9; gy <= 9; gy++) {
      const x = gx * spacing;
      const y = gy * spacing;
      const upperLeg = y <= 0.06 && y >= -0.78 && x >= -0.05 - (0.06 - y) * 0.48 && x <= 0.34 - (0.06 - y) * 0.22;
      const lowerLeg = y >= -0.06 && y <= 0.78 && x >= -0.34 + (y + 0.06) * 0.22 && x <= 0.08 + (y + 0.06) * 0.46;
      const bridge = Math.abs(y) <= 0.12 && x >= -0.34 && x <= 0.36;
      if (upperLeg || lowerLeg || bridge) {
        pts.push({
          x,
          y,
          size: 0.94,
          luminance: 0.96,
          twinklePhase: (y + 1) * 3.1,
          group: 'core',
        });
      }
    }
  }
  return normalizeToCount(pts, PARTICLE_COUNT, 404);
}

function generateWavePoints(): GlyphPoint[] {
  const pts: GlyphPoint[] = [];
  const bands = [-0.42, -0.14, 0.14, 0.42];
  const cols = 16;
  for (let b = 0; b < bands.length; b++) {
    for (let c = 0; c < cols; c++) {
      const u = (c / (cols - 1)) * 2 - 1;
      const x = u * 0.74;
      const amp = 0.16 * (1 - Math.abs(u) * 0.35);
      const y = bands[b] + Math.sin(u * Math.PI * 1.7 + b * 0.55) * amp;
      pts.push({
        x,
        y,
        size: 0.84 + (1 - Math.abs(u)) * 0.25,
        luminance: 0.8 + (1 - Math.abs(u)) * 0.2,
        twinklePhase: u * 4 + b,
        group: b === 1 || b === 2 ? 'core' : 'ray',
      });
    }
  }
  return normalizeToCount(pts, PARTICLE_COUNT, 505);
}

function generateCompassPoints(): GlyphPoint[] {
  const pts: GlyphPoint[] = [];
  const spacing = 0.088;
  for (let gx = -9; gx <= 9; gx++) {
    for (let gy = -9; gy <= 9; gy++) {
      const x = gx * spacing;
      const y = gy * spacing;
      const ax = Math.abs(x);
      const ay = Math.abs(y);
      // 4-point astrolabe star curve: sqrt(ax) + sqrt(ay) <= k
      const starField = Math.sqrt(ax) + Math.sqrt(ay);
      const outerRing = Math.abs(Math.hypot(x, y) - 0.68) < 0.065;
      if (starField <= 0.84 || outerRing) {
        pts.push({
          x,
          y,
          size: outerRing ? 0.72 : 0.94,
          luminance: outerRing ? 0.78 : 1,
          twinklePhase: Math.atan2(y, x) * 2,
          group: outerRing ? 'ray' : 'core',
        });
      }
    }
  }
  return normalizeToCount(pts, PARTICLE_COUNT, 606);
}

const GLYPH_CACHE = new Map<GlyphId, GlyphPoint[]>();

export function getGlyphPoints(id: GlyphId): GlyphPoint[] {
  const cached = GLYPH_CACHE.get(id);
  if (cached) return cached;

  let pts: GlyphPoint[];
  switch (id) {
    case 'sun':
      pts = generateSunPoints();
      break;
    case 'moon':
      pts = generateMoonPoints();
      break;
    case 'eclipse':
      pts = generateEclipsePoints();
      break;
    case 'storm':
      pts = generateStormPoints();
      break;
    case 'wave':
      pts = generateWavePoints();
      break;
    case 'compass':
      pts = generateCompassPoints();
      break;
  }

  // Sort by polar angle + radius ring for coherent optimal-transport pairing
  const sorted = [...pts].sort((a, b) => {
    const ra = Math.round(Math.hypot(a.x, a.y) * 4);
    const rb = Math.round(Math.hypot(b.x, b.y) * 4);
    if (ra !== rb) return ra - rb;
    return Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x);
  });

  GLYPH_CACHE.set(id, sorted);
  return sorted;
}

export interface ParticleMorphSample {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  size: number;
  luminance: number;
  dispersion: number;
}

export interface MorphOptions {
  enableCurlTurbulence: boolean;
  enableLivingIdle: boolean;
}

/** C2 quintic smootherstep for silky zero-jerk particle travel */
function smootherstep(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
}

/**
 * Pure deterministic evaluator for all particles given continuous scalar field phi in [0, 1],
 * spring velocity, elapsed idle time, and glyph pair.
 * Uses a C2 smootherstep path and sin^2(pi*t) dispersion envelope so particles depart and
 * magnetically settle with zero pop or jitter at both endpoints.
 */
export function evaluateParticleField(
  fromId: GlyphId,
  toId: GlyphId,
  phi: number,
  velocity: number,
  timeSec: number,
  options: MorphOptions
): ParticleMorphSample[] {
  const fromPts = getGlyphPoints(fromId);
  const toPts = getGlyphPoints(toId);
  const clampedPhi = Math.max(0, Math.min(1, phi));
  const count = Math.min(fromPts.length, toPts.length);

  // Smooth C1 bell curve (sin^2) that has zero derivative at both 0 and 1
  const rawBell = Math.sin(clampedPhi * Math.PI);
  const smoothBell = rawBell * rawBell;
  const velocityBoost = Math.min(0.45, Math.abs(velocity) * 0.09);

  const result: ParticleMorphSample[] = new Array(count);

  for (let i = 0; i < count; i++) {
    const a = fromPts[i];
    const b = toPts[i];

    // Smooth radial + golden-ratio stagger so outer particles lead gracefully and core locks in
    const radialBias = Math.min(1, Math.hypot(a.x, a.y)) * 0.55;
    const hashBias = (((i * 2654435761) >>> 0) % 1000) / 1000;
    const delay = (radialBias * 0.45 + hashBias * 0.55) * 0.24; // in [0, 0.24]
    const span = 1 - delay;
    const localT = Math.max(0, Math.min(1, (clampedPhi - delay * 0.5) / Math.max(0.5, span)));
    const smoothT = smootherstep(localT);

    // Base interpolated position
    let x = a.x + (b.x - a.x) * smoothT;
    let y = a.y + (b.y - a.y) * smoothT;

    // C1-smooth per-particle dispersion (zero velocity at localT = 0 and localT = 1)
    const localSin = Math.sin(smoothT * Math.PI);
    const rawDisp = localSin * localSin * (0.88 + velocityBoost * 0.45);
    const localDisp = rawDisp < 1e-6 ? 0 : rawDisp;

    let swirlX = 0;
    let swirlY = 0;

    if (localDisp > 0.0005) {
      if (options.enableCurlTurbulence) {
        // Gentle coherent orbital swirl + subtle time drift when paused in twilight
        const seedAngle = i * 2.3999632; // golden angle
        const drift = timeSec * (0.45 + (i % 5) * 0.07) * smoothBell;
        const orbitAngle = seedAngle + smoothT * Math.PI * 1.15 + drift;
        const radius = (0.12 + (i % 7) * 0.036) * localDisp;
        swirlX = Math.cos(orbitAngle) * radius;
        swirlY = Math.sin(orbitAngle) * radius;
      } else {
        const jitterAngle = i * 1.71;
        const jitterR = 0.2 * localDisp;
        swirlX = Math.cos(jitterAngle) * jitterR;
        swirlY = Math.sin(jitterAngle) * jitterR;
      }
    }

    x += swirlX;
    y += swirlY;

    // Silky short motion streak aligned with actual flight tangent
    const trailScale = options.enableCurlTurbulence ? localDisp * 0.13 : 0;
    const dirX = (b.x - a.x) * 0.85 - swirlY * 1.25;
    const dirY = (b.y - a.y) * 0.85 + swirlX * 1.25;
    const prevX = x - dirX * trailScale;
    const prevY = y - dirY * trailScale;

    let size = a.size + (b.size - a.size) * smoothT;
    let luminance = a.luminance + (b.luminance - a.luminance) * smoothT;

    // Living idle micro-motion gently fades in via smooth weight (zero threshold snap)
    if (options.enableLivingIdle) {
      const settledWeight = Math.max(0, 1 - localDisp * 4.5);
      if (settledWeight > 0.001) {
        const activePt = clampedPhi < 0.5 ? a : b;
        if (activePt.group === 'star') {
          const twinkle = 0.78 + 0.28 * Math.sin(timeSec * 2.4 + activePt.twinklePhase);
          luminance *= 1 + (twinkle - 1) * settledWeight;
          size *= 1 + (twinkle - 1) * 0.16 * settledWeight;
        } else if (activePt.group === 'ray') {
          const pulse = 0.9 + 0.14 * Math.sin(timeSec * 1.8 + activePt.twinklePhase);
          luminance *= 1 + (pulse - 1) * settledWeight;
        }
      }
    }

    // Subtle compression while mid-flight
    size *= 1 - localDisp * 0.14;

    result[i] = {
      x,
      y,
      prevX,
      prevY,
      size: Math.max(0.32, size),
      luminance: Math.max(0.28, Math.min(1.12, luminance)),
      dispersion: localDisp,
    };
  }

  return result;
}

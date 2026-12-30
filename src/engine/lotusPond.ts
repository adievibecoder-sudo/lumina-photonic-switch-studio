import { clamp, lerp, smootherstep } from './spring';

export interface LotusPetalDef {
  index: number;
  /** 0 = outermost flared whorl, 3 = innermost protective cup whorl. */
  whorl: 0 | 1 | 2 | 3;
  angle: number;
  length: number;
  halfWidth: number;
  /** Slight organic asymmetry factor. */
  asymmetry: number;
  /** Hue/saturation tint bias [0..1]. */
  tint: number;
  /** True if this petal carries glistening morning dewdrops. */
  dewCount: number;
  dewSeed: number;
}

export interface LilyPadDef {
  id: number;
  /** Normalized x inside pill [-1..1] relative to track half-width. */
  nx: number;
  /** Normalized y inside pill [-1..1] relative to track half-height. */
  ny: number;
  /** Radius relative to pond half-height. */
  radiusRatio: number;
  /** V-notch orientation in radians. */
  notchAngle: number;
  /** Subtle green tint bias [0..1]. */
  tint: number;
  /** Bobbing phase offset. */
  phase: number;
}

export interface LotusSpark {
  index: number;
  /** Home normalized viewport coords [0..1] for ambient night fireflies. */
  homeX: number;
  homeY: number;
  /** Orbit radius relative to track half-width during transition swirl. */
  orbitRx: number;
  /** Orbit radius relative to track half-height during transition swirl. */
  orbitRy: number;
  /** Base orbital angle. */
  orbitAngle: number;
  /** Angular swirl multiplier. */
  speed: number;
  /** Core size in base pixels. */
  radius: number;
  /** Depth/bokeh factor [0..1]. */
  depth: number;
  /** Warmth [0..1]: amber gold -> warm cream gold. */
  warmth: number;
  phase: number;
}

export interface LotusChoreography {
  /** 0 = right (Day bloom), 1 = left (Night lantern bud). */
  slideT: number;
  /** 0 = warm sunlit cream & turquoise water, 1 = deep sapphire night & moon water. */
  nightBlend: number;
  /** 1 = fully opened flat lotus star, 0 = tightly curled closed glowing bud. */
  bloomOpen: number;
  /** Peak rose-magenta twilight/sunrise atmospheric wash [0..1]. */
  twilightRose: number;
  /** Orbiting golden transition spark intensity [0..1]. */
  swirlSparks: number;
  /** Ambient hovering golden fireflies at night [0..1]. */
  fireflyAlpha: number;
  /** Pale silver-blue moon reflection opacity on the right side of the water [0..1]. */
  moonAlpha: number;
  /** Warm internal peach-gold lantern glow inside closed lotus bud [0..1]. */
  lanternGlow: number;
  /** Subtle phase caption. */
  phaseLabel: string;
}

export function lotusHash(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Generates 42 lush multi-whorl Nelumbo nucifera lotus petals across 4 staggered rings
 * matching the wide star-pointed silhouette in the reference video.
 */
export function generateLotusPetals(): LotusPetalDef[] {
  const configs: Array<{
    whorl: 0 | 1 | 2 | 3;
    count: number;
    angleOffset: number;
    lenMin: number;
    lenMax: number;
    wMin: number;
    wMax: number;
  }> = [
    { whorl: 0, count: 12, angleOffset: 0.08, lenMin: 1.00, lenMax: 1.09, wMin: 0.30, wMax: 0.34 },
    { whorl: 1, count: 11, angleOffset: 0.34, lenMin: 0.87, lenMax: 0.96, wMin: 0.28, wMax: 0.32 },
    { whorl: 2, count: 10, angleOffset: 0.19, lenMin: 0.72, lenMax: 0.81, wMin: 0.255, wMax: 0.295 },
    { whorl: 3, count: 9, angleOffset: 0.45, lenMin: 0.56, lenMax: 0.65, wMin: 0.23, wMax: 0.27 },
  ];

  const petals: LotusPetalDef[] = [];
  let idx = 0;
  for (const cfg of configs) {
    for (let i = 0; i < cfg.count; i++) {
      const h1 = lotusHash(idx * 3.17 + 14.2);
      const h2 = lotusHash(idx * 7.53 + 42.8);
      const h3 = lotusHash(idx * 5.91 + 98.1);
      const h4 = lotusHash(idx * 11.13 + 7.4);
      const angle = cfg.angleOffset + (i / cfg.count) * Math.PI * 2 + (h1 - 0.5) * 0.07;
      petals.push({
        index: idx,
        whorl: cfg.whorl,
        angle,
        length: lerp(cfg.lenMin, cfg.lenMax, h2),
        halfWidth: lerp(cfg.wMin, cfg.wMax, h3),
        asymmetry: (h4 - 0.5) * 0.12,
        tint: h1,
        dewCount: cfg.whorl <= 2 && h3 > 0.48 ? (h2 > 0.68 ? 2 : 1) : 0,
        dewSeed: idx * 4.31 + 29.7,
      });
      idx++;
    }
  }
  return petals;
}

/** Exact lily pad constellation inside the oval brass-rimmed pond matching the reference frames. */
export const POND_LILY_PADS: LilyPadDef[] = [
  // Prominent notched pad in upper-left corner
  { id: 0, nx: -0.72, ny: -0.40, radiusRatio: 0.28, notchAngle: 2.35, tint: 0.65, phase: 0.0 },
  // Tiny companion leaf near left curve
  { id: 1, nx: -0.84, ny: 0.06, radiusRatio: 0.13, notchAngle: 0.45, tint: 0.35, phase: 1.8 },
  // Small floating pad near bottom-left-center
  { id: 2, nx: -0.28, ny: 0.72, radiusRatio: 0.17, notchAngle: -1.1, tint: 0.50, phase: 3.1 },
  // Lower-right corner pad nestled cleanly outside the moon orb
  { id: 3, nx: 0.80, ny: 0.50, radiusRatio: 0.23, notchAngle: -2.2, tint: 0.42, phase: 4.5 },
  // Small pad near upper-center-left
  { id: 4, nx: -0.06, ny: -0.74, radiusRatio: 0.12, notchAngle: 1.2, tint: 0.58, phase: 2.3 },
];

/** Generates warm golden floating fireflies & orbital water-surface transition sparks. */
export function generateLotusSparks(count: number = 78): LotusSpark[] {
  const sparks: LotusSpark[] = [];
  for (let i = 0; i < count; i++) {
    const h1 = lotusHash(i * 4.71 + 19.3);
    const h2 = lotusHash(i * 8.23 + 63.1);
    const h3 = lotusHash(i * 2.39 + 112.7);
    const h4 = lotusHash(i * 9.87 + 31.9);
    const h5 = lotusHash(i * 6.13 + 77.5);

    const cols = 10;
    const rows = Math.max(1, Math.ceil(count / cols));
    const cx = i % cols;
    const cy = Math.floor(i / cols);
    const homeX = clamp((cx + 0.12 + h1 * 0.76) / cols, 0.03, 0.97);
    const homeY = clamp((cy + 0.14 + h2 * 0.72) / rows, 0.04, 0.96);

    sparks.push({
      index: i,
      homeX,
      homeY,
      orbitRx: lerp(0.28, 1.32, Math.pow(h3, 0.78)),
      orbitRy: lerp(0.45, 1.68, Math.pow(h4, 0.80)),
      orbitAngle: h1 * Math.PI * 2,
      speed: lerp(0.72, 1.65, h5) * (i % 5 === 0 ? -0.6 : 1),
      radius: lerp(1.5, 4.4, h2) * lerp(0.78, 1.38, h3),
      depth: Math.pow(h4, 0.82),
      warmth: h5,
      phase: h3 * Math.PI * 2,
    });
  }
  return sparks;
}

/**
 * Computes exact Lotus Pond choreography matching both Day -> Night & Night -> Day video clips:
 * - Signature dusty-rose twilight blush sweeps smoothly across the right stone deck mid-flight.
 * - Lotus glides across water while curling tightly into a warm glowing lantern-bud (night)
 *   or unfurling crisp pink star petals with glistening dewdrops (day).
 */
export function evaluateLotusChoreography(
  u: number,
  direction: 'toNight' | 'toDay'
): LotusChoreography {
  const t = clamp(u, 0, 1);

  if (direction === 'toNight') {
    const slideT = smootherstep(clamp((t - 0.06) / 0.68, 0, 1));
    const bloomOpen = 1 - smootherstep(clamp((t - 0.04) / 0.66, 0, 1));
    const nightBlend = smootherstep(clamp((t - 0.10) / 0.74, 0, 1));
    const twilightRose = Math.pow(Math.sin(clamp((t - 0.08) / 0.70, 0, 1) * Math.PI), 1.08);
    const swirlSparks = Math.pow(Math.sin(clamp((t - 0.12) / 0.70, 0, 1) * Math.PI), 0.92);
    const fireflyAlpha = smootherstep(clamp((t - 0.56) / 0.36, 0, 1));
    const moonAlpha = smootherstep(clamp((t - 0.24) / 0.48, 0, 1));
    const lanternGlow = smootherstep(clamp((t - 0.18) / 0.54, 0, 1));

    let phaseLabel = 'Lotus Bloom';
    if (t >= 0.92) phaseLabel = 'Moonlit Lantern';
    else if (t >= 0.48) phaseLabel = 'Twilight Folding';
    else if (t > 0.01) phaseLabel = 'Golden Dusk';

    return {
      slideT,
      nightBlend,
      bloomOpen,
      twilightRose,
      swirlSparks,
      fireflyAlpha,
      moonAlpha,
      lanternGlow,
      phaseLabel,
    };
  }

  // Night -> Day: Bud opens while drifting right, warm peach-rose dawn blush sweeps across water
  const slideT = 1 - smootherstep(clamp((t - 0.08) / 0.68, 0, 1));
  const bloomOpen = smootherstep(clamp((t - 0.12) / 0.68, 0, 1));
  const nightBlend = 1 - smootherstep(clamp((t - 0.12) / 0.72, 0, 1));
  const twilightRose = Math.pow(Math.sin(clamp((t - 0.10) / 0.68, 0, 1) * Math.PI), 1.08);
  const swirlSparks = Math.pow(Math.sin(clamp((t - 0.08) / 0.66, 0, 1) * Math.PI), 0.94);
  const fireflyAlpha = 1 - smootherstep(clamp((t - 0.12) / 0.42, 0, 1));
  const moonAlpha = 1 - smootherstep(clamp((t - 0.18) / 0.48, 0, 1));
  const lanternGlow = 1 - smootherstep(clamp((t - 0.18) / 0.52, 0, 1));

  let phaseLabel = 'Moonlit Lantern';
  if (t >= 0.92) phaseLabel = 'Lotus Bloom';
  else if (t >= 0.42) phaseLabel = 'Morning Unfurl';
  else if (t > 0.01) phaseLabel = 'Dawn Ripples';

  return {
    slideT,
    nightBlend,
    bloomOpen,
    twilightRose,
    swirlSparks,
    fireflyAlpha,
    moonAlpha,
    lanternGlow,
    phaseLabel,
  };
}

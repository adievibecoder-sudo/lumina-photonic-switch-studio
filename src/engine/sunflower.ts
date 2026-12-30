import { clamp, lerp, smootherstep } from './spring';

/** Golden angle in radians (~137.507764°), governing natural sunflower phyllotaxis. */
export const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export interface SunflowerSeed {
  index: number;
  /** Normalized radial distance from disk center [0, 1]. */
  rn: number;
  /** Polar angle in radians. */
  angle: number;
  /** Normalized Cartesian offset in [-1, 1]. */
  nx: number;
  ny: number;
  /** Spherical dome height z in [0, 1] for lighting and micro-occlusion. */
  z: number;
  /** Relative bud radius scale. */
  size: number;
  /** True for outer ring seeds exhibiting golden-orange / sage pollen tufts. */
  isPollenRim: boolean;
  /** Hue bias in [0, 1] for subtle organic seed variation. */
  tint: number;
  /** 0 = dark seed, 1 = bioluminescent amber ember visible at night. */
  glowChance: number;
  /** Phase offset for subtle night firefly seed pulse. */
  pulsePhase: number;
  /** Rotation angle of the individual seed facet / pollen anther. */
  facetAngle: number;
}

export interface SunflowerSepal {
  index: number;
  angle: number;
  length: number;
  width: number;
  curve: number;
  tint: number;
  layer: 0 | 1;
}

export interface SunflowerPetal {
  index: number;
  /** 0 = back outer ring, 1 = main middle ring, 2 = shorter inner ring. */
  ring: 0 | 1 | 2;
  /** Base polar angle around the seed disk. */
  angle: number;
  /** Radial base attachment ratio relative to disk radius. */
  baseRatio: number;
  /** Normalized petal length relative to disk radius. */
  length: number;
  /** Normalized max petal half-width relative to disk radius. */
  halfWidth: number;
  /** Lateral tip bend factor for organic asymmetry. */
  bend: number;
  /** Subtle twist in resting tilt. */
  restTilt: number;
  /** Base amber/gold hue shift in [-1, 1]. */
  hueShift: number;
  /** Staggered release order during Day -> Night peel/burst [0, 1]. */
  releaseOrder: number;
  /** Clockwise unfurl order during Night -> Day bloom [0, 1]. */
  bloomOrder: number;
  /** Outward radial launch speed multiplier during burst. */
  burstSpeed: number;
  /** Outward launch angle deviation in radians. */
  burstAngleOffset: number;
  /** 3D tumble angular velocities (rad/s-like normalized over burst). */
  spinX: number;
  spinY: number;
  spinZ: number;
  /** Z-depth parallax multiplier (>0 flies toward camera bokeh). */
  depthBias: number;
  /** Seed for deterministic fine longitudinal veins. */
  veinSeed: number;
  /** Slight tip cleft or pointedness factor [0, 1]. */
  sharpness: number;
}

export interface FireflyOrb {
  index: number;
  /** Resting normalized screen position in [0, 1] x [0, 1]. */
  homeX: number;
  homeY: number;
  /** Orbital polar radius (normalized to viewport min dim) during rewind swirl. */
  orbitRadius: number;
  /** Starting polar angle for the vortex spiral. */
  orbitAngle: number;
  /** Relative angular velocity multiplier during vortex rewind. */
  swirlSpeed: number;
  /** Core radius in base pixels (scaled by viewport size). */
  radius: number;
  /** Depth plane in [0, 1]: 0 = far soft bokeh, 1 = sharp bright foreground. */
  depth: number;
  /** Drift frequency & phase for organic night hovering. */
  driftFreqX: number;
  driftFreqY: number;
  driftAmp: number;
  phase: number;
  /** Warm color temperature shift [0, 1] (honey amber -> warm white gold). */
  warmth: number;
  /** Burst streak radial angle during Day -> Night explosion. */
  streakAngle: number;
  /** Streak launch distance multiplier. */
  streakSpeed: number;
}

export interface PollenSpark {
  angle: number;
  speed: number;
  length: number;
  delay: number;
  size: number;
  warmth: number;
}

/** Deterministic fast PRNG (Mulberry-like hash) returning [0, 1). */
export function hashUnit(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/** Generates Vogel phyllotaxis seeds across a slightly domed circular receptacle. */
export function generatePhyllotaxisSeeds(count: number = 620): SunflowerSeed[] {
  const seeds: SunflowerSeed[] = [];
  for (let i = 0; i < count; i++) {
    const t = i / Math.max(1, count - 1);
    const rn = Math.sqrt((i + 0.5) / count);
    const angle = i * GOLDEN_ANGLE;
    const z = Math.sqrt(Math.max(0.02, 1 - rn * rn * 0.78));
    const h1 = hashUnit(i * 1.37 + 11.4);
    const h2 = hashUnit(i * 2.91 + 43.2);
    const h3 = hashUnit(i * 5.13 + 7.9);
    const isPollenRim = rn > 0.77;
    // Delicate sparse constellation of night firefly embers inside the spiral (never crowding the rim!)
    const glowChance = isPollenRim ? 0 : h2 > 0.968 ? 0.9 : h2 > 0.945 ? 0.45 : 0;

    seeds.push({
      index: i,
      rn,
      angle,
      nx: Math.cos(angle) * rn,
      ny: Math.sin(angle) * rn,
      z,
      size: lerp(0.58, 1.18, Math.pow(t, 0.55)) * (0.9 + h1 * 0.22),
      isPollenRim,
      tint: h1,
      glowChance,
      pulsePhase: h3 * Math.PI * 2,
      facetAngle: angle + (h1 - 0.5) * 0.14,
    });
  }
  return seeds;
}

/** Generates two overlapping whorls of pointed emerald calyx bracts tucked behind the petals. */
export function generateSepals(count: number = 22): SunflowerSepal[] {
  const sepals: SunflowerSepal[] = [];
  for (let i = 0; i < count; i++) {
    const layer: 0 | 1 = i % 2 === 0 ? 0 : 1;
    const baseAngle = (i / count) * Math.PI * 2;
    const h1 = hashUnit(i * 3.17 + 101);
    const h2 = hashUnit(i * 7.41 + 29);
    const h3 = hashUnit(i * 1.93 + 57);
    sepals.push({
      index: i,
      angle: baseAngle + (h1 - 0.5) * 0.12,
      length: layer === 0 ? 1.24 + h2 * 0.12 : 1.15 + h2 * 0.1,
      width: layer === 0 ? 0.25 + h3 * 0.04 : 0.22 + h3 * 0.04,
      curve: (h1 - 0.5) * 0.1,
      tint: h2,
      layer,
    });
  }
  return sepals;
}

/**
 * Generates three densely overlapping whorls of plump, velvety golden ray florets (60 petals).
 * Matches the lush, slightly irregular botanical sunflower in the reference video.
 */
export function generatePetals(): SunflowerPetal[] {
  const petals: SunflowerPetal[] = [];
  const ringConfigs: Array<{
    ring: 0 | 1 | 2;
    count: number;
    angleOffset: number;
    lenMin: number;
    lenMax: number;
    wMin: number;
    wMax: number;
    baseRatio: number;
  }> = [
    { ring: 0, count: 22, angleOffset: 0.03, lenMin: 1.54, lenMax: 1.88, wMin: 0.30, wMax: 0.37, baseRatio: 0.8 },
    { ring: 1, count: 21, angleOffset: 0.18, lenMin: 1.38, lenMax: 1.66, wMin: 0.285, wMax: 0.35, baseRatio: 0.82 },
    { ring: 2, count: 17, angleOffset: 0.35, lenMin: 1.12, lenMax: 1.36, wMin: 0.255, wMax: 0.315, baseRatio: 0.84 },
  ];

  let idx = 0;
  for (const cfg of ringConfigs) {
    for (let i = 0; i < cfg.count; i++) {
      const h1 = hashUnit(idx * 4.13 + 17.5);
      const h2 = hashUnit(idx * 9.71 + 61.3);
      const h3 = hashUnit(idx * 2.57 + 123.1);
      const h4 = hashUnit(idx * 6.89 + 209.7);
      const h5 = hashUnit(idx * 11.19 + 37.9);

      const angle = cfg.angleOffset + (i / cfg.count) * Math.PI * 2 + (h1 - 0.5) * 0.11;
      // Clockwise sweep starting at ~1:00 (-0.28π) -> 3 -> 6 -> 9 -> 9:30 -> 1:00
      // So at bloomP ≈ 0.56 (u=0.76), 1:00..9:30 is lush golden petals and 9:30..1:00 exposes the wide emerald calyx crown (ref_7p20.jpg!)
      const rawNorm = ((angle + Math.PI * 0.28) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
      const clockwise = rawNorm / (Math.PI * 2);
      // Slight ring offset so outer petals lead the bloom wave
      const bloomOrder = clamp(clockwise * 0.92 + (2 - cfg.ring) * 0.025 + (h3 - 0.5) * 0.02, 0, 1);

      // Right-upper petals loosen first during Day -> Night anticipation (matches ref_1p45.jpg!)
      const rightUpperBias = Math.cos(angle + 0.55) * 0.5 + 0.5;
      const releaseOrder = clamp((1 - rightUpperBias) * 0.34 + h2 * 0.52 + (2 - cfg.ring) * 0.14, 0, 1);

      petals.push({
        index: idx,
        ring: cfg.ring,
        angle,
        baseRatio: cfg.baseRatio,
        length: lerp(cfg.lenMin, cfg.lenMax, h2),
        halfWidth: lerp(cfg.wMin, cfg.wMax, h3),
        bend: (h4 - 0.5) * 0.24,
        restTilt: (h5 - 0.5) * 0.14,
        hueShift: (h1 - 0.5) * 2,
        releaseOrder,
        bloomOrder,
        burstSpeed: 0.72 + h3 * 1.15 + (cfg.ring === 0 ? 0.15 : 0),
        burstAngleOffset: (h4 - 0.5) * 0.65,
        spinX: (h2 - 0.48) * 9.5 + (h2 > 0.5 ? 2.2 : -2.2),
        spinY: (h5 - 0.48) * 11.2 + (h5 > 0.5 ? 2.8 : -2.8),
        spinZ: (h1 - 0.5) * 7.8,
        depthBias: h4 * 1.35 - 0.35, // negative = receding, >0.5 = close foreground bokeh
        veinSeed: idx * 3.71 + 19.2,
        sharpness: 0.55 + h2 * 0.45,
      });
      idx++;
    }
  }
  return petals;
}

/** Generates warm floating firefly orbs that drift at night and swirl into golden arcs on rewind. */
export function generateFireflies(count: number = 58): FireflyOrb[] {
  const orbs: FireflyOrb[] = [];
  for (let i = 0; i < count; i++) {
    const h1 = hashUnit(i * 5.23 + 31.1);
    const h2 = hashUnit(i * 8.17 + 73.9);
    const h3 = hashUnit(i * 2.71 + 141.3);
    const h4 = hashUnit(i * 12.07 + 17.7);
    const h5 = hashUnit(i * 6.43 + 91.5);

    // Stratified golden-ratio distribution eliminates tight clumping while keeping organic balance (ref_06_night.jpg!)
    const cols = 10;
    const rows = Math.max(1, Math.ceil(count / cols));
    const cellX = i % cols;
    const cellY = Math.floor(i / cols);
    const homeX = clamp((cellX + 0.16 + h1 * 0.68) / cols, 0.03, 0.97);
    const homeY = clamp((cellY + 0.16 + h2 * 0.68) / rows, 0.04, 0.96);
    const depth = Math.pow(h3, 0.78);
    const radius = lerp(2.4, 6.2, h4) * lerp(0.86, 1.44, depth);
    // Concentrate inner orbital rings tightly around the flower (matches ref_6p85.jpg dense concentric arcs!)
    const isInnerRing = i % 3 !== 0;
    const orbitRadius = isInnerRing
      ? lerp(0.18, 0.50, Math.pow(h5, 0.85))
      : lerp(0.50, 0.88, Math.pow(h5, 0.72));
    const orbitAngle = h1 * Math.PI * 2;

    orbs.push({
      index: i,
      homeX,
      homeY,
      orbitRadius,
      orbitAngle,
      swirlSpeed: lerp(0.75, 1.55, h4),
      radius,
      depth,
      driftFreqX: lerp(0.28, 0.72, h1),
      driftFreqY: lerp(0.32, 0.8, h2),
      driftAmp: lerp(0.012, 0.036, h5),
      phase: h3 * Math.PI * 2,
      warmth: h4,
      streakAngle: Math.atan2(homeY - 0.5, homeX - 0.42) + (h5 - 0.5) * 0.45,
      streakSpeed: lerp(0.65, 1.45, h3),
    });
  }
  return orbs;
}

/** Generates fine radial golden pollen speed-streaks for the Day -> Night shatter blast. */
export function generatePollenSparks(count: number = 96): PollenSpark[] {
  const sparks: PollenSpark[] = [];
  for (let i = 0; i < count; i++) {
    const h1 = hashUnit(i * 7.13 + 5.7);
    const h2 = hashUnit(i * 3.91 + 88.2);
    const h3 = hashUnit(i * 11.47 + 23.5);
    sparks.push({
      angle: (i / count) * Math.PI * 2 + (h1 - 0.5) * 0.18,
      speed: lerp(0.45, 1.65, h2),
      length: lerp(10, 34, h3),
      delay: h1 * 0.16,
      size: lerp(0.9, 2.2, h2),
      warmth: h3,
    });
  }
  return sparks;
}

export interface SunflowerChoreography {
  /** Progress of knob position along track: 0 = right (Day), 1 = left (Night). */
  slideT: number;
  /** Progress of radial ivory <-> midnight navy sweep: 0 = ivory day, 1 = midnight night. */
  themeSweep: number;
  /** 0 = resting sharp focus, 1 = peak cinematic optical radial blur swell mid-flight. */
  dofSwell: number;
  /** Ambient resting firefly visibility [0, 1]. */
  fireflyAlpha: number;
  /** Curved orbital comet streak intensity during Night -> Day rewind [0, 1]. */
  swirlIntensity: number;
  /** 0..1 progress of petal shatter explosion (when going Day -> Night). */
  burstProgress: number;
  /** 0..1 progress of clockwise petal blooming (when going Night -> Day). */
  bloomProgress: number;
  /** Radial pollen streak burst intensity [0, 1]. */
  sparkIntensity: number;
  /** Phase label for quiet captioning. */
  phaseLabel: string;
}

/**
 * Computes exact choreography curves matching the reference video's two distinct transitions:
 * - Day -> Night (`direction === 'toNight'`): Anticipation shiver -> petal peel & explosive 3D shatter -> midnight sweep -> fireflies settle.
 * - Night -> Day (`direction === 'toDay'`): Firefly vortex swirl arcs -> warm dawn light swell -> radial daylight reveal -> clockwise petal bloom.
 */
export function evaluateSunflowerChoreography(
  /** Overall normalized transition progress in [0, 1], where 0 = resting start, 1 = resting target. */
  u: number,
  direction: 'toNight' | 'toDay'
): SunflowerChoreography {
  const t = clamp(u, 0, 1);

  if (direction === 'toNight') {
    const slideT = smootherstep(clamp((t - 0.11) / 0.38, 0, 1));
    const themeSweep = smootherstep(clamp((t - 0.18) / 0.30, 0, 1));
    // Soft bell peaking around burst midpoint (t ~ 0.40)
    const dofRaw = Math.sin(clamp((t - 0.06) / 0.72, 0, 1) * Math.PI);
    const dofSwell = Math.pow(dofRaw, 1.2);
    const burstProgress = clamp(t / 0.88, 0, 1);
    const fireflyAlpha = smootherstep(clamp((t - 0.54) / 0.38, 0, 1));
    const sparkRaw = Math.sin(clamp((t - 0.10) / 0.68, 0, 1) * Math.PI);
    const sparkIntensity = Math.pow(sparkRaw, 0.95);

    let phaseLabel = 'Heliotrope Day';
    if (t >= 0.92) phaseLabel = 'Nocturne Firefly';
    else if (t >= 0.58) phaseLabel = 'Ember Settle';
    else if (t >= 0.14) phaseLabel = 'Petal Scatter';
    else if (t > 0.01) phaseLabel = 'First Breeze';

    return {
      slideT,
      themeSweep,
      dofSwell,
      fireflyAlpha,
      swirlIntensity: 0,
      burstProgress,
      bloomProgress: 0,
      sparkIntensity,
      phaseLabel,
    };
  }

  // Night -> Day: Pure firefly swarm (u<=0.28, NO arcs yet!) -> centered swirl w/ foreground flare (u=0.52) -> expanding cream iris (u=0.64) -> clockwise bloom exposing wide emerald calyx (u=0.72..0.76)
  const slideT = 1 - smootherstep(clamp((t - 0.34) / 0.30, 0, 1));
  const themeSweep = 1 - smootherstep(clamp((t - 0.56) / 0.22, 0, 1));
  const swirlEnv = Math.sin(clamp((t - 0.34) / 0.42, 0, 1) * Math.PI);
  const swirlIntensity = Math.pow(swirlEnv, 0.90);
  const dofRaw = Math.sin(clamp((t - 0.36) / 0.42, 0, 1) * Math.PI);
  const dofSwell = Math.pow(dofRaw, 1.35) * 0.72;
  const fireflyAlpha = 1 - smootherstep(clamp((t - 0.56) / 0.24, 0, 1));
  const bloomProgress = clamp((t - 0.46) / 0.50, 0, 1);

  let phaseLabel = 'Nocturne Firefly';
  if (t >= 0.92) phaseLabel = 'Heliotrope Day';
  else if (t >= 0.52) phaseLabel = 'Clockwise Bloom';
  else if (t > 0.01) phaseLabel = 'Vortex Rewind';

  return {
    slideT,
    themeSweep,
    dofSwell,
    fireflyAlpha,
    swirlIntensity,
    burstProgress: 0,
    bloomProgress,
    sparkIntensity: 0,
    phaseLabel,
  };
}

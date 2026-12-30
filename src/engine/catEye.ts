import { clamp, lerp, smootherstep } from './spring';

export interface CatAmbientEyePair {
  id: number;
  /** Normalized viewport x position [0..1]. */
  x: number;
  /** Normalized viewport y position [0..1]. */
  y: number;
  /** Relative size scale compared to baseline ambient pair. */
  scale: number;
  /** Subtle head tilt in radians. */
  tilt: number;
  /** Center-to-center spacing multiplier relative to eye radius. */
  spacing: number;
  /** Ambient fur halo RGB color. */
  glowR: number;
  glowG: number;
  glowB: number;
  /** Bright inner sclera/iris RGB color. */
  irisR: number;
  irisG: number;
  irisB: number;
  /** Staggered fade-in delay after blinking to night [0..1]. */
  appearDelay: number;
  /** Independent blink cycle duration in seconds. */
  blinkPeriod: number;
  /** Phase offset in seconds so eyes never blink in unison. */
  blinkPhase: number;
  /** Pupil horizontal look offset bias [-1..1]. */
  lookBiasX: number;
  lookBiasY: number;
}

export interface CatFurStripe {
  /** Base polar angle from track center. */
  angle: number;
  /** Width of stripe in radians or normalized units. */
  width: number;
  /** Inner distance multiplier from pill edge. */
  startDist: number;
  /** Outer reach multiplier. */
  endDist: number;
  /** Curve bend offset. */
  bend: number;
  /** Intensity multiplier [0..1]. */
  opacity: number;
}

export interface CatEyeChoreography {
  /** 0 = left (Day), 1 = right (Night). */
  slideT: number;
  /** 0 = ginger tabby Day world, 1 = midnight charcoal Night world. */
  isNightWorld: boolean;
  /** 0 = completely shut eyelids, 1 = fully open eyelids. */
  eyelidOpen: number;
  /** Pupil width ratio relative to iris diameter (slit ~0.16 at day, round ~0.68 at night). */
  pupilWidthRatio: number;
  /** Pupil vertical height ratio relative to iris diameter. */
  pupilHeightRatio: number;
  /** Overall opacity of the ambient glowing creature eye constellation [0..1]. */
  ambientEyesAlpha: number;
  /** Subtle eyelid horizontal smile/pinch warp during blink [0..1]. */
  blinkPinch: number;
  /** Current phase caption label. */
  phaseLabel: string;
}

/** Deterministic unit hash returning [0, 1). */
export function catHash(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Exact 11 pairs of ambient glowing creature eyes matching the reference video night frame.
 * Coordinates are carefully positioned around the recessed capsule trough in normalized [0..1] space.
 */
export const CAT_AMBIENT_EYE_PAIRS: CatAmbientEyePair[] = [
  // Top-left warm amber pair (prominent glow)
  { id: 0, x: 0.105, y: 0.24, scale: 1.05, tilt: 0.04, spacing: 2.08, glowR: 255, glowG: 168, glowB: 54, irisR: 255, irisG: 204, irisB: 84, appearDelay: 0.0, blinkPeriod: 5.4, blinkPhase: 0.8, lookBiasX: 0.2, lookBiasY: 0.2 },
  // Top-left-center small ice-blue pair
  { id: 1, x: 0.285, y: 0.088, scale: 0.68, tilt: -0.04, spacing: 2.1, glowR: 120, glowG: 200, glowB: 255, irisR: 168, irisG: 228, irisB: 255, appearDelay: 0.16, blinkPeriod: 6.2, blinkPhase: 2.1, lookBiasX: 0.1, lookBiasY: 0.3 },
  // Top-center bright lime pair
  { id: 2, x: 0.505, y: 0.072, scale: 0.72, tilt: 0.02, spacing: 2.05, glowR: 138, glowG: 228, glowB: 78, irisR: 174, irisG: 245, irisB: 108, appearDelay: 0.24, blinkPeriod: 4.8, blinkPhase: 1.3, lookBiasX: 0.0, lookBiasY: 0.35 },
  // Top-right-center warm gold pair
  { id: 3, x: 0.685, y: 0.095, scale: 0.78, tilt: -0.02, spacing: 2.08, glowR: 246, glowG: 178, glowB: 62, irisR: 255, irisG: 210, irisB: 92, appearDelay: 0.12, blinkPeriod: 5.8, blinkPhase: 3.4, lookBiasX: -0.15, lookBiasY: 0.25 },
  // Upper-right large mint-sage pair
  { id: 4, x: 0.885, y: 0.23, scale: 1.02, tilt: -0.05, spacing: 2.12, glowR: 126, glowG: 226, glowB: 112, irisR: 164, irisG: 248, irisB: 138, appearDelay: 0.04, blinkPeriod: 6.5, blinkPhase: 4.7, lookBiasX: -0.3, lookBiasY: 0.2 },
  // Far-left-mid soft pale-cyan pair
  { id: 5, x: 0.072, y: 0.605, scale: 0.86, tilt: 0.06, spacing: 2.12, glowR: 118, glowG: 196, glowB: 248, irisR: 166, irisG: 226, irisB: 255, appearDelay: 0.20, blinkPeriod: 5.1, blinkPhase: 2.9, lookBiasX: 0.35, lookBiasY: 0.0 },
  // Far-right lower warm amber pair
  { id: 6, x: 0.905, y: 0.675, scale: 0.92, tilt: -0.04, spacing: 2.08, glowR: 252, glowG: 172, glowB: 54, irisR: 255, irisG: 206, irisB: 82, appearDelay: 0.28, blinkPeriod: 6.0, blinkPhase: 0.4, lookBiasX: -0.35, lookBiasY: -0.1 },
  // Bottom-left small lime pair
  { id: 7, x: 0.145, y: 0.845, scale: 0.66, tilt: 0.03, spacing: 2.06, glowR: 134, glowG: 228, glowB: 86, irisR: 168, irisG: 244, irisB: 108, appearDelay: 0.32, blinkPeriod: 4.6, blinkPhase: 3.1, lookBiasX: 0.25, lookBiasY: -0.25 },
  // Bottom-left-mid large sky-blue pair
  { id: 8, x: 0.268, y: 0.892, scale: 0.98, tilt: 0.01, spacing: 2.12, glowR: 116, glowG: 198, glowB: 255, irisR: 158, irisG: 226, irisB: 255, appearDelay: 0.10, blinkPeriod: 5.9, blinkPhase: 5.0, lookBiasX: 0.18, lookBiasY: -0.3 },
  // Bottom-center soft mint-green pair
  { id: 9, x: 0.468, y: 0.915, scale: 0.72, tilt: -0.01, spacing: 2.06, glowR: 122, glowG: 224, glowB: 108, irisR: 162, irisG: 244, irisB: 140, appearDelay: 0.22, blinkPeriod: 5.3, blinkPhase: 1.8, lookBiasX: 0.0, lookBiasY: -0.3 },
  // Bottom-right-mid warm amber pair
  { id: 10, x: 0.768, y: 0.835, scale: 0.96, tilt: -0.03, spacing: 2.08, glowR: 255, glowG: 184, glowB: 62, irisR: 255, irisG: 214, irisB: 96, appearDelay: 0.14, blinkPeriod: 6.4, blinkPhase: 4.0, lookBiasX: -0.2, lookBiasY: -0.22 },
];

/** Evaluates independent blink openness [0..1] for an ambient eye pair at time t (seconds). */
export function evaluateAmbientPairBlink(pair: CatAmbientEyePair, timeSec: number): number {
  const local = ((timeSec + pair.blinkPhase) % pair.blinkPeriod + pair.blinkPeriod) % pair.blinkPeriod;
  const blinkDur = 0.24;
  if (local >= blinkDur) return 1;
  const p = local / blinkDur;
  return Math.abs(Math.cos(p * Math.PI));
}

/**
 * Evaluates the signature full-eyelid blink transition matching the reference video:
 * - u in [0.00..0.10]: micro anticipation twitch
 * - u in [0.10..0.44]: upper and lower furred eyelids squeeze tightly shut over trough
 * - u in [0.44..0.52]: tightly sealed smiling dark lash crease (instant world swap at u=0.48!)
 * - u in [0.52..0.84]: eyelids open smoothly revealing the opposite fur world & dilated/slit eye
 * - u in [0.84..1.00]: ambient creature eyes finish fading in (night) or settle softly (day)
 */
export function evaluateCatEyeChoreography(
  u: number,
  direction: 'toNight' | 'toDay'
): CatEyeChoreography {
  const t = clamp(u, 0, 1);
  const flipped = t >= 0.48;
  const isNightWorld = direction === 'toNight' ? flipped : !flipped;

  let eyelidOpen = 1;
  if (t < 0.08) {
    // Tiny subtle pre-blink squint
    eyelidOpen = lerp(1, 0.94, t / 0.08);
  } else if (t < 0.44) {
    const closeT = (t - 0.08) / 0.36;
    eyelidOpen = 1 - Math.pow(smootherstep(closeT), 1.35);
  } else if (t <= 0.52) {
    eyelidOpen = 0;
  } else if (t < 0.84) {
    const openT = (t - 0.52) / 0.32;
    eyelidOpen = Math.pow(smootherstep(openT), 0.82);
  } else {
    eyelidOpen = 1;
  }

  const blinkPinch = Math.pow(1 - eyelidOpen, 0.9);
  const slideT = isNightWorld ? 1 : 0;

  // Day pupil: tall narrow vertical slit (~0.145 width, ~0.86 height)
  // Night pupil: huge round dilated nocturnal black disk (~0.69 width, ~0.70 height)
  let pupilWidthRatio = isNightWorld ? 0.69 : 0.145;
  let pupilHeightRatio = isNightWorld ? 0.70 : 0.86;

  // Slight organic iris settling pulse right as eyelids reopen
  if (t > 0.52 && t < 0.92) {
    const settle = (t - 0.52) / 0.40;
    const pulse = Math.sin(settle * Math.PI) * (1 - settle) * 0.055;
    if (isNightWorld) {
      pupilWidthRatio += pulse;
      pupilHeightRatio += pulse;
    } else {
      pupilWidthRatio = Math.max(0.11, pupilWidthRatio + pulse * 0.8);
    }
  }

  let ambientEyesAlpha = 0;
  if (direction === 'toNight') {
    ambientEyesAlpha = isNightWorld ? smootherstep(clamp((t - 0.54) / 0.42, 0, 1)) : 0;
  } else {
    ambientEyesAlpha = isNightWorld ? 1 - smootherstep(clamp((t - 0.06) / 0.30, 0, 1)) : 0;
  }

  let phaseLabel = isNightWorld ? 'Nocturne Dilation' : 'Daylight Slit';
  if (t > 0.01 && t < 0.44) phaseLabel = 'Blink Closing';
  else if (t >= 0.44 && t <= 0.52) phaseLabel = 'Eyelid Seal';
  else if (t > 0.52 && t < 0.88) phaseLabel = 'Iris Reopening';

  return {
    slideT,
    isNightWorld,
    eyelidOpen,
    pupilWidthRatio,
    pupilHeightRatio,
    ambientEyesAlpha,
    blinkPinch,
    phaseLabel,
  };
}

/** Precomputes ginger tabby stripe placements matching the directional flow around the eye opening. */
export function generateTabbyStripes(): CatFurStripe[] {
  return [
    // Prominent sweeping right-upper flame stripes (signature shape in reference video!)
    { angle: -0.78, width: 0.24, startDist: 0.25, endDist: 1.55, bend: -0.22, opacity: 0.68 },
    { angle: -0.40, width: 0.22, startDist: 0.28, endDist: 1.65, bend: -0.18, opacity: 0.62 },
    { angle: -0.05, width: 0.16, startDist: 0.42, endDist: 1.58, bend: 0.08, opacity: 0.54 },
    // Lower-right diagonal heavy stripe
    { angle: 0.68, width: 0.26, startDist: 0.22, endDist: 1.6, bend: 0.18, opacity: 0.72 },
    { angle: 1.12, width: 0.21, startDist: 0.26, endDist: 1.5, bend: 0.12, opacity: 0.62 },
    // Bottom-left & left soft tabby bands
    { angle: 1.88, width: 0.22, startDist: 0.28, endDist: 1.48, bend: -0.14, opacity: 0.58 },
    { angle: 2.38, width: 0.25, startDist: 0.20, endDist: 1.55, bend: -0.2, opacity: 0.64 },
    { angle: 2.86, width: 0.20, startDist: 0.34, endDist: 1.45, bend: 0.1, opacity: 0.52 },
    // Upper-left stripes
    { angle: -2.55, width: 0.22, startDist: 0.24, endDist: 1.58, bend: 0.16, opacity: 0.62 },
    { angle: -2.02, width: 0.19, startDist: 0.30, endDist: 1.5, bend: 0.12, opacity: 0.56 },
    { angle: -1.42, width: 0.17, startDist: 0.32, endDist: 1.42, bend: -0.08, opacity: 0.48 },
  ];
}

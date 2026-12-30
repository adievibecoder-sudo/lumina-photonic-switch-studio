/**
 * Pure deterministic choreography & geometry math for the Matchstick Toggle.
 * Decoupled from Canvas/React so it can be unit tested directly via node:test.
 *
 * Replicates exact motion beats from matchstick reference video (6.0s @ 60fps):
 *   - Ignite: brisk left->right drag across diamond strip -> white-hot friction
 *     sparks -> 360° spark starburst -> tall S-curved golden flame with rosy cheeks.
 *   - Extinguish: sharp leftward breath gust whipping flame 90° left -> ember
 *     spray -> curling silky S-ribbon smoke wisp -> charred stick drops below
 *     frame -> fresh crimson unlit match rises smoothly back on the left.
 */

export interface MatchstickState {
  /** Horizontal position of the match head along the pill slot: 0 = left (unlit), 1 = right (lit) */
  slideT: number;
  /** Match shaft tilt angle in radians from vertical (+ right down-slope) */
  tiltRad: number;
  /** Active flame intensity [0..1] */
  flameAlpha: number;
  /** Leftward breath-gust horizontal whip factor [0..1] during extinguish */
  gustBend: number;
  /** Vertical exit/entry drop offset [0 = seated, 1 = dropped below viewport] */
  stickDrop: number;
  /** Incandescent ember glow around charred tip [0..1] */
  emberGlow: number;
  /** Char darkening factor on head & upper shaft [0 = fresh crimson, 1 = charred] */
  charAmount: number;
  /** Spark burst intensity fired during the strike drag [0..1] */
  sparkBurst: number;
  /** Rising smoke plume opacity after extinguish [0..1] */
  smokeAlpha: number;
  /** Warm amber ambient halo flooding the slate surface [0..1] */
  warmLight: number;
  /** Human-readable phase label */
  phaseLabel: string;
}

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export const MATCH_UNLIT_TILT = -0.42; // ~-24 deg angled down-right (head left)
export const MATCH_LIT_TILT = 0.21;    // ~+12 deg angled down-left (head right)

export function evaluateMatchstickChoreography(
  progress: number,
  direction: 'ignite' | 'extinguish'
): MatchstickState {
  const u = clamp(progress);

  if (direction === 'ignite') {
    // 0.00 -> 0.56: decisive drag left-to-right across the diamond striker strip
    const slideRaw = smoothstep(0.02, 0.56, u);
    const slideT = slideRaw;
    const tiltRad = mix(MATCH_UNLIT_TILT, MATCH_LIT_TILT, slideRaw);
    // Mid-strike spark fan flares hard from 0.12..0.68
    const sparkBurst = smoothstep(0.08, 0.30, u) * (1 - smoothstep(0.56, 0.90, u));
    // Tip starts charring during friction drag
    const charAmount = smoothstep(0.24, 0.60, u);
    // Flame erupts just as friction peaks and blossoms to full height by u=0.72
    const flameAlpha = smoothstep(0.34, 0.66, u);
    const emberGlow = smoothstep(0.28, 0.58, u);
    const warmLight = clamp(flameAlpha * 0.95 + sparkBurst * 0.42, 0, 1);

    let phaseLabel = 'Unlit Match';
    if (u >= 0.08 && u < 0.56) phaseLabel = 'Striking Strip';
    else if (u >= 0.56) phaseLabel = 'Ignited Flame';

    return {
      slideT,
      tiltRad,
      flameAlpha,
      gustBend: 0,
      stickDrop: 0,
      emberGlow,
      charAmount,
      sparkBurst,
      smokeAlpha: 0,
      warmLight,
      phaseLabel,
    };
  }

  // Extinguish choreography matching match_smoke_zoom.png (rows 1–3):
  // 0.00->0.13: breath gust whips flame ~85° left then snuffs out
  // 0.08->0.96: volumetric curled smoke plume billows off ember, detaches as stick drops, & fades
  // 0.48->0.66: charred stick drops smoothly down below frame
  // 0.70->0.96: fresh unlit crimson match rises smoothly up on the left
  const gustBend = smoothstep(0.0, 0.08, u) * (1 - smoothstep(0.12, 0.21, u));
  const flameAlpha = 1 - smoothstep(0.06, 0.16, u);
  const smokeAlpha = smoothstep(0.07, 0.17, u) * (1 - smoothstep(0.72, 1.0, u));
  const emberGlow = 1 - smoothstep(0.28, 0.62, u);
  const dropDown = smoothstep(0.48, 0.65, u);
  const riseUp = smoothstep(0.70, 0.95, u);
  const stickDrop = u < 0.67 ? dropDown : 1 - riseUp;
  // Swap cleanly to fresh unlit left pose while offscreen at u ~ 0.67
  const isFresh = u >= 0.67;
  const slideT = isFresh ? 0 : 1;
  const tiltRad = isFresh ? MATCH_UNLIT_TILT : MATCH_LIT_TILT;
  const charAmount = isFresh ? 0 : 1;
  const warmLight = clamp(flameAlpha * 0.95 + emberGlow * 0.16, 0, 1);

  let phaseLabel = 'Ignited Flame';
  if (u >= 0.05 && u < 0.56) phaseLabel = 'Smoke Plume';
  else if (u >= 0.56 && u < 0.98) phaseLabel = 'Resetting Tip';
  else if (u >= 0.98) phaseLabel = 'Unlit Match';

  return {
    slideT,
    tiltRad,
    flameAlpha,
    gustBend,
    stickDrop,
    emberGlow,
    charAmount,
    sparkBurst: 0,
    smokeAlpha,
    warmLight,
    phaseLabel,
  };
}

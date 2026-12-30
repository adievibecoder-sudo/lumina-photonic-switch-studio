/**
 * Pure deterministic choreography & hexagonal crystal geometry math
 * for the Snowflake Crystal Toggle. Decoupled from Canvas/React for node:test.
 *
 * Replicates exact multi-beat animations from the 24s 4K Snowflake video:
 *   - Freeze (Day -> Night): dark sapphire jagged frost circle explodes OUTWARD
 *     from right center with a thick icy-white crystal rim, while a tiny
 *     spinning crystal seed rapidly blooms into the giant 3D glass snowflake.
 *   - Thaw (Night -> Day): crystal slides left while a blinding golden sunlight
 *     orb flashes behind it amidst radial swirling wind streaks; then a warm
 *     cream-gold heat wave expands OUTWARD from the left knob with silky vapor
 *     swirl rings as a small porcelain seed pops into the full concave medallion.
 */

export interface SnowflakeState {
  /** Knob horizontal progress: 0 = left (warm cream medallion), 1 = right (winter crystal) */
  slideT: number;
  /** Expanding freeze frost wave radius in normalized viewport diagonal [0..1.45] */
  freezeWave: number;
  /** Expanding warm thaw heat wave radius in normalized viewport diagonal [0..1.45] */
  thawWave: number;
  /** Overall dark winter blend [0 = cream day, 1 = arctic indigo night] */
  nightBlend: number;
  /** Giant 3D crystal bloom factor [0 = medallion disc, 1 = massive hexagonal crystal] */
  crystalScale: number;
  /** Dynamic extra spin offset (radians) during freeze bloom & thaw implosion */
  crystalSpin: number;
  /** Porcelain medallion pop factor on thaw [0..1.05] */
  medallionScale: number;
  /** Golden sunlight core flash behind crystal during thaw beat A [0..1] */
  thawFlash: number;
  /** Silky concentric vapor/water swirl rings sweeping cream plaster on thaw [0..1] */
  thawSwirl: number;
  /** Ice shard explosion burst mid-freeze [0..1] */
  shardBurst: number;
  /** Concentric melt water ripples on warm cream plaster [0..1] */
  meltRipple: number;
  /** Accumulated snowdrift & falling flakes visibility [0..1] */
  snowAlpha: number;
  /** Human-readable phase label */
  phaseLabel: string;
}

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export function evaluateSnowflakeChoreography(
  progress: number,
  direction: 'freeze' | 'thaw'
): SnowflakeState {
  const u = clamp(progress);

  if (direction === 'freeze') {
    const slideT = smoothstep(0.02, 0.58, u);
    const freezeWave = smoothstep(0.02, 0.72, u) * 1.45;
    const nightBlend = smoothstep(0.02, 0.72, u);
    // Tiny sparkling crystal seed spins & blooms visibly right inside expanding frost ring
    const rawCryst = smoothstep(0.03, 0.64, u);
    const overshoot = Math.sin(clamp((u - 0.50) / 0.34) * Math.PI) * 0.08;
    const crystalScale = clamp(rawCryst + overshoot, 0, 1.08);
    const crystalSpin = (1 - smoothstep(0.03, 0.72, u)) * -1.35 || 0;
    const medallionScale = 1 - smoothstep(0.04, 0.24, u);
    const shardBurst = smoothstep(0.08, 0.34, u) * (1 - smoothstep(0.58, 0.94, u));
    const snowAlpha = smoothstep(0.24, 0.86, u);

    let phaseLabel = 'Frosted Medallion';
    if (u >= 0.04 && u < 0.72) phaseLabel = 'Flash Freeze';
    else if (u >= 0.72) phaseLabel = 'Crystal Snowflake';

    return {
      slideT,
      freezeWave,
      thawWave: 0,
      nightBlend,
      crystalScale,
      crystalSpin,
      medallionScale,
      thawFlash: 0,
      thawSwirl: 0,
      shardBurst,
      meltRipple: 0,
      snowAlpha,
      phaseLabel,
    };
  }

  // Thaw multi-beat choreography matching snow_grid_2.png bottom row & snow_grid_3.png row 4:
  // 0.00->0.30: Crystal glides LEFT + golden sunlight orb flashes behind it + vortex wind streaks
  // 0.24->0.78: Warm cream heat wave explodes OUTWARD from left knob pushing dark night to corners
  // 0.30->0.96: Porcelain medallion pops from small icy dot into full dish with swirling white vapor rings
  const slideT = 1 - smoothstep(0.02, 0.34, u);
  const thawWave = smoothstep(0.22, 0.78, u) * 1.45;
  const nightBlend = 1 - smoothstep(0.22, 0.78, u);
  const crystalScale = 1 - smoothstep(0.08, 0.42, u);
  const crystalSpin = smoothstep(0.02, 0.42, u) * 1.45;
  const thawFlash = smoothstep(0.02, 0.16, u) * (1 - smoothstep(0.26, 0.50, u));
  const rawMed = smoothstep(0.28, 0.64, u);
  const medOvershoot = Math.sin(clamp((u - 0.54) / 0.28) * Math.PI) * 0.06;
  const medallionScale = clamp(rawMed + medOvershoot, 0, 1.06);
  const thawSwirl = smoothstep(0.24, 0.44, u) * (1 - smoothstep(0.76, 1.0, u));
  const meltRipple = smoothstep(0.20, 0.46, u) * (1 - smoothstep(0.78, 1.0, u));
  const snowAlpha = 1 - smoothstep(0.04, 0.42, u);

  let phaseLabel = 'Crystal Snowflake';
  if (u >= 0.04 && u < 0.76) phaseLabel = 'Warm Thaw';
  else if (u >= 0.76) phaseLabel = 'Frosted Medallion';

  return {
    slideT,
    freezeWave: 0,
    thawWave,
    nightBlend,
    crystalScale,
    crystalSpin,
    medallionScale,
    thawFlash,
    thawSwirl,
    shardBurst: 0,
    meltRipple,
    snowAlpha,
    phaseLabel,
  };
}

export const DEFAULT_GROUND_BINS = 96;
export const DEFAULT_TRACK_BINS = 64;

export interface SnowBankState {
  ground: Float32Array;
  groundFluff: Float32Array;
  track: Float32Array;
  trackFluff: Float32Array;
  /** Subtle ambient accumulation bias [0..1] that builds slightly as snow falls */
  driftFill: number;
}

/** Equilibrium dune contour for the bottom viewport ground snowbank (0.45..0.88). */
export function groundBaseProfile(nx: number): number {
  const x = clamp(nx, 0, 1);
  return clamp(
    0.58 +
      0.14 * Math.sin(x * Math.PI * 2.15 + 0.35) +
      0.09 * Math.sin(x * Math.PI * 4.8 - 1.1) +
      0.05 * Math.cos(x * Math.PI * 8.6 + 0.8),
    0.34,
    0.88
  );
}

/** Equilibrium sculpted drift contour inside the recessed pill track bottom (0.18..0.82). */
export function trackBaseProfile(nx: number): number {
  const x = clamp(nx, 0, 1);
  // Naturally tapers to 0 near far-left curved lip, piles softly beneath crystal on the right
  const edgeFade = smoothstep(0.06, 0.24, x) * (1 - smoothstep(0.84, 0.99, x));
  const mound =
    0.52 +
    0.22 * Math.sin(x * Math.PI * 1.45 - 0.55) +
    0.08 * Math.cos(x * Math.PI * 4.2 + 0.9);
  return clamp(mound * edgeFade, 0, 0.92);
}

export function createSnowBankState(
  groundBins = DEFAULT_GROUND_BINS,
  trackBins = DEFAULT_TRACK_BINS,
  initialFill = 0
): SnowBankState {
  const ground = new Float32Array(groundBins);
  const groundFluff = new Float32Array(groundBins);
  const track = new Float32Array(trackBins);
  const trackFluff = new Float32Array(trackBins);
  for (let i = 0; i < groundBins; i++) {
    ground[i] = groundBaseProfile(i / (groundBins - 1)) * initialFill;
  }
  for (let i = 0; i < trackBins; i++) {
    track[i] = trackBaseProfile(i / (trackBins - 1)) * initialFill;
  }
  return { ground, groundFluff, track, trackFluff, driftFill: initialFill };
}

/**
 * Carve a realistic soft trench into either the ground or inner pill snowbank
 * while pushing a subtle powder berm upward on either rim. Returns displaced snow volume.
 */
export function scoopSnowBank(
  bank: SnowBankState,
  layer: 'ground' | 'track',
  normX: number,
  radius = 0.055,
  strength = 0.52
): number {
  const arr = layer === 'ground' ? bank.ground : bank.track;
  const fluff = layer === 'ground' ? bank.groundFluff : bank.trackFluff;
  const n = arr.length;
  const invR = 1 / Math.max(radius, 0.008);
  let displaced = 0;

  for (let i = 0; i < n; i++) {
    const x = i / (n - 1);
    const d = Math.abs(x - normX) * invR;
    if (d > 2.35) continue;

    if (d < 1.0) {
      const cut = Math.cos(d * Math.PI * 0.5);
      const drop = cut * cut * strength * 0.34;
      const before = arr[i];
      const next = Math.max(0.03, before - drop);
      displaced += Math.max(0, before - next);
      arr[i] = next;
      fluff[i] = clamp(fluff[i] + cut * 0.85, 0, 1);
    } else {
      // Displaced powder heaps into a slight soft berm along the scoop shoulders
      const bermU = (d - 1.0) / 1.35;
      const berm = Math.sin(clamp(bermU, 0, 1) * Math.PI);
      arr[i] = clamp(arr[i] + berm * strength * 0.095, 0, 1);
      fluff[i] = clamp(fluff[i] + berm * 0.65, 0, 1);
    }
  }
  return displaced;
}

/**
 * Advance snow accumulation, gentle wind drift, avalanche diffusion, and thaw slump.
 */
export function stepSnowBanks(
  bank: SnowBankState,
  dt: number,
  snowTarget: number,
  windPhase: number,
  isThawing: boolean
): void {
  const safeDt = clamp(dt, 0, 0.05);
  const target = clamp(snowTarget, 0, 1);
  // Pile up briskly during freeze/night so drifts visibly grow; slump quickly during thaw
  const fillRate = isThawing ? 2.6 : target > bank.driftFill ? 1.65 : 1.5;
  bank.driftFill += (target - bank.driftFill) * clamp(safeDt * fillRate, 0, 1);

  const stepLayer = (
    arr: Float32Array,
    fluff: Float32Array,
    baseFn: (x: number) => number,
    windShift: number
  ) => {
    const n = arr.length;
    const prev = Float32Array.from(arr);
    const refillRate = isThawing ? 3.4 : 0.78;
    const smoothRate = 2.6 * safeDt;
    for (let i = 0; i < n; i++) {
      const nx = i / (n - 1);
      const wave = 1 + 0.06 * Math.sin(nx * 14.0 - windPhase * 1.45 + windShift);
      const eq = clamp(baseFn(nx) * wave * bank.driftFill, 0, 1);
      const l = i > 0 ? prev[i - 1] : prev[i];
      const r = i < n - 1 ? prev[i + 1] : prev[i];
      const avg = (l + prev[i] * 2 + r) * 0.25;
      let h = prev[i] + (avg - prev[i]) * clamp(smoothRate, 0, 0.5);
      h += (eq - h) * clamp(safeDt * refillRate, 0, 1);
      arr[i] = clamp(h, 0, 1);
      fluff[i] = Math.max(0, fluff[i] - safeDt * 1.15);
    }
  };

  stepLayer(bank.ground, bank.groundFluff, groundBaseProfile, 0.0);
  stepLayer(bank.track, bank.trackFluff, trackBaseProfile, 1.3);
}


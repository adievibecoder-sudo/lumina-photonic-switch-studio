import test from 'node:test';
import assert from 'node:assert/strict';
import {
  stepSpring,
  resolveSnapTarget,
  interpolateAtmosphere,
  computeLightVector,
  DEFAULT_SWITCH_SPRING,
} from './spring';
import {
  getGlyphPoints,
  evaluateParticleField,
  GLYPH_CATALOG,
  PARTICLE_COUNT,
} from './glyphs';

test('spring converges deterministically to target value', () => {
  let state = { value: 0, velocity: 0 };
  for (let i = 0; i < 240; i++) {
    state = stepSpring(state, 1, 1 / 60, DEFAULT_SWITCH_SPRING);
  }
  assert.equal(state.value, 1);
  assert.equal(state.velocity, 0);
});

test('spring exhibits smooth midpoint transit without NaN on large dt spikes', () => {
  const stepped = stepSpring({ value: 0, velocity: 0 }, 1, 5.0, DEFAULT_SWITCH_SPRING);
  assert.ok(Number.isFinite(stepped.value));
  assert.ok(stepped.value > 0 && stepped.value < 1);
});

test('resolveSnapTarget respects velocity throw during scrub release', () => {
  assert.equal(resolveSnapTarget(0.42, 1.5, 2), 1);
  assert.equal(resolveSnapTarget(0.58, -1.5, 2), 0);
  assert.equal(resolveSnapTarget(0.3, 0, 2), 0);
  assert.equal(resolveSnapTarget(0.7, 0, 2), 1);
});

test('interpolateAtmosphere smoothly transitions all surface, header, and ink tokens without abrupt discontinuities', () => {
  const day = interpolateAtmosphere(0, true);
  const early = interpolateAtmosphere(0.25, true);
  const twilight = interpolateAtmosphere(0.5, true);
  const late = interpolateAtmosphere(0.75, true);
  const night = interpolateAtmosphere(1, true);

  assert.equal(day.isDark, false);
  assert.equal(night.isDark, true);
  assert.notEqual(day.canvasBg, early.canvasBg);
  assert.notEqual(early.canvasBg, twilight.canvasBg);
  assert.notEqual(twilight.canvasBg, late.canvasBg);
  assert.notEqual(late.canvasBg, night.canvasBg);
  assert.notEqual(day.textPrimary, twilight.textPrimary);
  assert.notEqual(twilight.textPrimary, night.textPrimary);
  assert.ok(day.headerBg.startsWith('rgba('));
});

test('computeLightVector responds to hover coordinates and resets cleanly when idle', () => {
  const idle = computeLightVector(0, 0, false, 0);
  const hovered = computeLightVector(0.8, -0.5, true, 0);

  assert.equal(idle.tiltX, 0);
  assert.equal(idle.tiltY, 0);
  assert.notEqual(hovered.angleDeg, idle.angleDeg);
  assert.ok(hovered.tiltY > 0);
});

test('all catalog glyphs produce exactly PARTICLE_COUNT normalized points', () => {
  for (const meta of GLYPH_CATALOG) {
    const pts = getGlyphPoints(meta.id);
    assert.equal(pts.length, PARTICLE_COUNT, `Expected ${PARTICLE_COUNT} points for ${meta.id}`);
    for (const p of pts) {
      assert.ok(p.x >= -1.2 && p.x <= 1.2);
      assert.ok(p.y >= -1.2 && p.y <= 1.2);
      assert.ok(p.size > 0);
    }
  }
});

test('evaluateParticleField has zero dispersion at endpoints and smooth peak at midpoint', () => {
  const settledStart = evaluateParticleField('sun', 'moon', 0, 0, 0, {
    enableCurlTurbulence: true,
    enableLivingIdle: false,
  });
  const midFlight = evaluateParticleField('sun', 'moon', 0.5, 1.5, 0.5, {
    enableCurlTurbulence: true,
    enableLivingIdle: false,
  });
  const settledEnd = evaluateParticleField('sun', 'moon', 1, 0, 1.0, {
    enableCurlTurbulence: true,
    enableLivingIdle: false,
  });

  const avgStartDisp = settledStart.reduce((acc, p) => acc + p.dispersion, 0) / settledStart.length;
  const avgMidDisp = midFlight.reduce((acc, p) => acc + p.dispersion, 0) / midFlight.length;
  const avgEndDisp = settledEnd.reduce((acc, p) => acc + p.dispersion, 0) / settledEnd.length;

  assert.equal(avgStartDisp, 0);
  assert.ok(avgMidDisp > 0.7);
  assert.equal(avgEndDisp, 0);
});

import {
  kelvinToRgb,
  computeCardShadowFromLight,
  computeSkyPalette,
  phiToThemeRegime,
  resolveToggleNextPhi,
  shouldSuppressSyntheticClick,
} from './spring';

test('kelvinToRgb produces warm amber at 2300K and cool blue-white at 10000K', () => {
  const warm = kelvinToRgb(2300);
  const cool = kelvinToRgb(10000);
  assert.ok(warm.r > warm.b + 120, '2300K should be strongly warm');
  assert.ok(cool.b >= cool.r, '10000K should lean cool blue');
});

test('computeCardShadowFromLight projects shadows away from the knob position', () => {
  const cardOnLeft = computeCardShadowFromLight(-0.6, 0.5, 0.5, -0.5, 1.0);
  const cardOnRight = computeCardShadowFromLight(0.6, 0.5, -0.5, -0.5, 1.0);
  assert.ok(cardOnLeft.offsetX < 0, 'Card to left of lamp should cast shadow left');
  assert.ok(cardOnRight.offsetX > 0, 'Card to right of lamp should cast shadow right');
});

test('computeSkyPalette progresses from High noon to Midnight with aurora and cabin lights', () => {
  const noon = computeSkyPalette(0);
  const morning = computeSkyPalette(0.35);
  const midnight = computeSkyPalette(1);

  assert.equal(noon.phaseName, 'High noon');
  assert.equal(noon.timeFormatted, '12:00');
  assert.equal(noon.auroraOpacity, 0);
  assert.equal(morning.phaseName, 'Morning');
  assert.equal(midnight.phaseName, 'Midnight');
  assert.equal(midnight.timeFormatted, '00:00');
  assert.equal(midnight.auroraOpacity, 1);
  assert.equal(midnight.cabinGlow, 1);
});

test('phiToThemeRegime maps day, gray, and night bands deterministically', () => {
  assert.equal(phiToThemeRegime(0), 'light');
  assert.equal(phiToThemeRegime(0.27), 'light');
  assert.equal(phiToThemeRegime(0.28), 'gray');
  assert.equal(phiToThemeRegime(0.5), 'gray');
  assert.equal(phiToThemeRegime(0.72), 'gray');
  assert.equal(phiToThemeRegime(0.73), 'dark');
  assert.equal(phiToThemeRegime(1), 'dark');
});

test('resolveToggleNextPhi flips reliably from light, gray, and dark states', () => {
  assert.equal(resolveToggleNextPhi(0), 1);
  assert.equal(resolveToggleNextPhi(0.49), 1);
  assert.equal(resolveToggleNextPhi(0.5), 0);
  assert.equal(resolveToggleNextPhi(0.51), 0);
  assert.equal(resolveToggleNextPhi(1), 0);
});

test('shouldSuppressSyntheticClick deduplicates immediate post-pointer clicks without blocking later clicks', () => {
  assert.equal(shouldSuppressSyntheticClick(1000, 1020), true);
  assert.equal(shouldSuppressSyntheticClick(1000, 1179), true);
  assert.equal(shouldSuppressSyntheticClick(1000, 1181), false);
  assert.equal(shouldSuppressSyntheticClick(0, 50), false);
});

import {
  GOLDEN_ANGLE,
  generatePhyllotaxisSeeds,
  generateSepals,
  generatePetals,
  generateFireflies,
  evaluateSunflowerChoreography,
} from './sunflower';

test('sunflower phyllotaxis seeds stay within unit disk with outer pollen rim', () => {
  const seeds = generatePhyllotaxisSeeds(620);
  assert.equal(seeds.length, 620);
  assert.ok(Math.abs(GOLDEN_ANGLE - 2.399963) < 0.0001);
  let pollenCount = 0;
  for (const s of seeds) {
    assert.ok(Math.hypot(s.nx, s.ny) <= 1.0001);
    assert.ok(s.z > 0 && s.z <= 1);
    if (s.isPollenRim) pollenCount++;
  }
  assert.ok(pollenCount > 150 && pollenCount < 320);
});

test('sunflower petals span three staggered rings with normalized release and bloom order', () => {
  const petals = generatePetals();
  const sepals = generateSepals(22);
  const fireflies = generateFireflies(58);
  assert.equal(petals.length, 60);
  assert.equal(sepals.length, 22);
  assert.equal(fireflies.length, 58);

  const rings = new Set(petals.map((p) => p.ring));
  assert.deepEqual([...rings].sort(), [0, 1, 2]);
  for (const p of petals) {
    assert.ok(p.releaseOrder >= 0 && p.releaseOrder <= 1);
    assert.ok(p.bloomOrder >= 0 && p.bloomOrder <= 1);
    assert.ok(p.length > 1.0 && p.halfWidth > 0.2);
  }
});

test('sunflower choreography starts and settles cleanly in both directions', () => {
  const nightStart = evaluateSunflowerChoreography(0, 'toNight');
  const nightMid = evaluateSunflowerChoreography(0.38, 'toNight');
  const nightEnd = evaluateSunflowerChoreography(1, 'toNight');
  assert.equal(nightStart.slideT, 0);
  assert.equal(nightStart.themeSweep, 0);
  assert.ok(nightMid.dofSwell > 0.5 && nightMid.sparkIntensity > 0.5);
  assert.equal(nightEnd.slideT, 1);
  assert.equal(nightEnd.themeSweep, 1);
  assert.equal(nightEnd.fireflyAlpha, 1);
  assert.equal(nightEnd.phaseLabel, 'Nocturne Firefly');

  const dayStart = evaluateSunflowerChoreography(0, 'toDay');
  const dayHover = evaluateSunflowerChoreography(0.24, 'toDay');
  const dayMid = evaluateSunflowerChoreography(0.52, 'toDay');
  const dayEnd = evaluateSunflowerChoreography(1, 'toDay');
  assert.equal(dayStart.slideT, 1);
  assert.equal(dayStart.themeSweep, 1);
  assert.equal(dayHover.swirlIntensity, 0);
  assert.ok(dayMid.swirlIntensity > 0.85);
  assert.equal(dayEnd.slideT, 0);
  assert.equal(dayEnd.themeSweep, 0);
  assert.equal(dayEnd.bloomProgress, 1);
  assert.equal(dayEnd.phaseLabel, 'Heliotrope Day');
});

import {
  CAT_AMBIENT_EYE_PAIRS,
  evaluateAmbientPairBlink,
  evaluateCatEyeChoreography,
  generateTabbyStripes,
} from './catEye';
import {
  evaluateLotusChoreography,
  generateLotusPetals,
  generateLotusSparks,
  POND_LILY_PADS,
} from './lotusPond';
import {
  evaluateDandelionVisuals,
  generateCalyxBracts,
  generatePappusFlorets,
} from './dandelion';

test('cat eye blink seals eyelids at midpoint and swaps slit day to dilated night with 11 eye pairs', () => {
  assert.equal(CAT_AMBIENT_EYE_PAIRS.length, 11);
  assert.ok(generateTabbyStripes().length >= 10);

  const dayStart = evaluateCatEyeChoreography(0, 'toNight');
  const blinkShut = evaluateCatEyeChoreography(0.48, 'toNight');
  const nightEnd = evaluateCatEyeChoreography(1, 'toNight');

  assert.equal(dayStart.isNightWorld, false);
  assert.equal(dayStart.slideT, 0);
  assert.equal(blinkShut.eyelidOpen, 0);
  assert.equal(blinkShut.isNightWorld, true);
  assert.equal(nightEnd.slideT, 1);
  assert.ok(nightEnd.pupilWidthRatio > dayStart.pupilWidthRatio * 3);
  assert.equal(nightEnd.ambientEyesAlpha, 1);

  const b = evaluateAmbientPairBlink(CAT_AMBIENT_EYE_PAIRS[0], 10);
  assert.ok(b >= 0 && b <= 1);
});

test('lotus pond choreography curls petals closed, blooms twilight blush, and glides cleanly both ways', () => {
  assert.equal(generateLotusPetals().length, 42);
  assert.equal(POND_LILY_PADS.length, 5);
  assert.equal(generateLotusSparks(78).length, 78);

  const start = evaluateLotusChoreography(0, 'toNight');
  const mid = evaluateLotusChoreography(0.45, 'toNight');
  const end = evaluateLotusChoreography(1, 'toNight');

  assert.equal(start.slideT, 0);
  assert.equal(start.bloomOpen, 1);
  assert.ok(mid.twilightRose > 0.85 && mid.swirlSparks > 0.85);
  assert.equal(end.slideT, 1);
  assert.equal(end.bloomOpen, 0);
  assert.equal(end.moonAlpha, 1);
  assert.equal(end.fireflyAlpha, 1);

  const revEnd = evaluateLotusChoreography(1, 'toDay');
  assert.equal(revEnd.slideT, 0);
  assert.equal(revEnd.bloomOpen, 1);
  assert.equal(revEnd.nightBlend, 0);
});

test('dandelion state machine transitions Hold to delete -> Deleted -> Undo -> Idle cleanly', () => {
  assert.equal(generatePappusFlorets(148).length, 148);
  assert.equal(generateCalyxBracts(20).length, 20);

  const holding = evaluateDandelionVisuals({
    state: 'holding',
    holdProgress: 0.55,
    deletedElapsedSec: 0,
    undoT: 0,
  });
  assert.equal(holding.labelText, 'Hold to delete');
  assert.equal(holding.fillProgress, 0.55);
  assert.ok(holding.tremble > 0.4);

  const justDeleted = evaluateDandelionVisuals({
    state: 'deleted',
    holdProgress: 1,
    deletedElapsedSec: 0.55,
    undoT: 0,
  });
  assert.equal(justDeleted.labelText, 'Deleted');
  assert.ok(justDeleted.scatterFactor > 0.6);

  const undoReady = evaluateDandelionVisuals({
    state: 'deleted',
    holdProgress: 1,
    deletedElapsedSec: 2.0,
    undoT: 0,
  });
  assert.equal(undoReady.labelText, 'Undo');
  assert.equal(undoReady.tealShift, 1);

  const rewound = evaluateDandelionVisuals({
    state: 'undoing',
    holdProgress: 1,
    deletedElapsedSec: 2.0,
    undoT: 1,
  });
  assert.equal(rewound.fillProgress, 0);
  assert.equal(rewound.tealShift, 0);
  assert.equal(rewound.scatterFactor, 0);
  assert.equal(rewound.labelText, 'Hold to delete');
});

import { evaluateMatchstickChoreography } from './matchstick';
import {
  createSnowBankState,
  evaluateSnowflakeChoreography,
  scoopSnowBank,
  stepSnowBanks,
} from './snowflake';

test('matchstick choreography strikes across strip, bursts sparks, ignites flame, and extinguishes with smoke', () => {
  const unlit = evaluateMatchstickChoreography(0, 'ignite');
  const midStrike = evaluateMatchstickChoreography(0.36, 'ignite');
  const lit = evaluateMatchstickChoreography(1, 'ignite');
  assert.equal(unlit.slideT, 0);
  assert.equal(unlit.flameAlpha, 0);
  assert.equal(unlit.charAmount, 0);
  assert.ok(midStrike.sparkBurst > 0.7 && midStrike.slideT > 0.3 && midStrike.slideT < 0.9);
  assert.equal(lit.slideT, 1);
  assert.equal(lit.flameAlpha, 1);
  assert.equal(lit.charAmount, 1);
  assert.equal(lit.emberGlow, 1);
  assert.equal(lit.phaseLabel, 'Ignited Flame');

  const gust = evaluateMatchstickChoreography(0.10, 'extinguish');
  const smoke = evaluateMatchstickChoreography(0.28, 'extinguish');
  const offscreen = evaluateMatchstickChoreography(0.67, 'extinguish');
  const reset = evaluateMatchstickChoreography(1, 'extinguish');
  assert.ok(gust.gustBend > 0.6);
  assert.equal(smoke.flameAlpha, 0);
  assert.ok(smoke.smokeAlpha > 0.8);
  assert.ok(offscreen.stickDrop > 0.9);
  assert.equal(reset.slideT, 0);
  assert.equal(reset.stickDrop, 0);
  assert.equal(reset.charAmount, 0);
  assert.equal(reset.smokeAlpha, 0);
  assert.equal(reset.phaseLabel, 'Unlit Match');
});

test('snowflake crystal choreography expands freeze shockwave into crystal and thaws cleanly with ripples', () => {
  const day = evaluateSnowflakeChoreography(0, 'freeze');
  const freezeMid = evaluateSnowflakeChoreography(0.45, 'freeze');
  const winter = evaluateSnowflakeChoreography(1, 'freeze');
  assert.equal(day.slideT, 0);
  assert.equal(day.nightBlend, 0);
  assert.equal(day.crystalScale, 0);
  assert.ok(freezeMid.freezeWave > 0.5 && freezeMid.shardBurst > 0.7);
  assert.ok(freezeMid.crystalSpin < 0);
  assert.equal(winter.slideT, 1);
  assert.equal(winter.nightBlend, 1);
  assert.equal(winter.snowAlpha, 1);
  assert.equal(winter.crystalSpin, 0);
  assert.equal(winter.phaseLabel, 'Crystal Snowflake');

  const thawFlash = evaluateSnowflakeChoreography(0.18, 'thaw');
  const thawMid = evaluateSnowflakeChoreography(0.45, 'thaw');
  const thawed = evaluateSnowflakeChoreography(1, 'thaw');
  assert.ok(thawFlash.thawFlash > 0.8);
  assert.ok(thawMid.thawWave > 0.5 && thawMid.meltRipple > 0.7 && thawMid.thawSwirl > 0.8);
  assert.equal(thawed.slideT, 0);
  assert.equal(thawed.nightBlend, 0);
  assert.equal(thawed.crystalScale, 0);
  assert.equal(thawed.medallionScale, 1);
  assert.equal(thawed.snowAlpha, 0);
  assert.equal(thawed.phaseLabel, 'Frosted Medallion');
});

test('snowbank heightfield accumulates on freeze, carves trenches with rim berms on scoop, and slumps on thaw', () => {
  const bank = createSnowBankState(96, 64, 0);
  assert.equal(bank.ground[48], 0);
  assert.equal(bank.track[32], 0);

  for (let i = 0; i < 60; i++) stepSnowBanks(bank, 0.05, 1, i * 0.1, false);
  const fullCenter = bank.ground[48];
  const shoulderBefore = bank.ground[56];
  assert.ok(fullCenter > 0.35 && bank.track[32] > 0.25);

  const displaced = scoopSnowBank(bank, 'ground', 0.5, 0.055, 0.7);
  assert.ok(displaced > 0);
  assert.ok(bank.ground[48] < fullCenter - 0.1, 'scoop should carve trench');
  assert.ok(bank.ground[56] >= shoulderBefore, 'scoop should build soft side berm');
  assert.ok(bank.groundFluff[48] > 0.4, 'scoop should fluff disturbed powder');

  for (let i = 0; i < 60; i++) stepSnowBanks(bank, 0.05, 0, i * 0.1, true);
  assert.ok(bank.ground[48] < 0.05 && bank.track[32] < 0.05, 'thaw should melt snowbanks down');
});



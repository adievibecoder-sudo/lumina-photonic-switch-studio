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


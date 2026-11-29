export interface SpringState {
  value: number;
  velocity: number;
}

export interface SpringConfig {
  stiffness: number;
  damping: number;
  mass: number;
  precision?: number;
}

/**
 * Velvety, weighted tactile spring (~620ms luxurious settle, near-critically damped
 * with an almost imperceptible organic breath at arrival).
 */
export const DEFAULT_SWITCH_SPRING: SpringConfig = {
  stiffness: 118,
  damping: 20.5,
  mass: 1,
  precision: 0.0004,
};

export const PRESS_SPRING: SpringConfig = {
  stiffness: 420,
  damping: 34,
  mass: 0.85,
  precision: 0.001,
};

export function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** C2 quintic smootherstep for buttery perceptual transitions with zero start/end jerk */
export function smootherstep(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

/** Smooth sigmoid ramp centered at `center` with half-width `width` */
export function smoothBand(t: number, center: number, width: number): number {
  return smootherstep((t - (center - width)) / (2 * width));
}

/**
 * Semi-implicit Euler step for a 1D damped harmonic oscillator.
 * Substeps dt to guarantee frame-rate independent stability.
 */
export function stepSpring(
  state: SpringState,
  target: number,
  dtSeconds: number,
  config: SpringConfig = DEFAULT_SWITCH_SPRING
): SpringState {
  const safeDt = clamp(dtSeconds, 0, 0.045);
  const steps = Math.max(1, Math.ceil(safeDt / 0.004));
  const h = safeDt / steps;

  let x = state.value;
  let v = state.velocity;
  const { stiffness, damping, mass, precision = 0.0004 } = config;

  for (let i = 0; i < steps; i++) {
    const force = -stiffness * (x - target) - damping * v;
    const accel = force / mass;
    v += accel * h;
    x += v * h;
  }

  if (Math.abs(target - x) < precision && Math.abs(v) < precision * 8) {
    return { value: target, velocity: 0 };
  }

  return { value: x, velocity: v };
}

/**
 * Resolves the snap target after a drag/scrub gesture based on position and release velocity.
 */
export function resolveSnapTarget(
  position: number,
  velocityPerSecond: number,
  statesCount: number = 2
): number {
  const clamped = clamp(position, 0, 1);
  const projected = clamp(clamped + velocityPerSecond * 0.14, 0, 1);
  if (statesCount <= 2) {
    return projected >= 0.5 ? 1 : 0;
  }
  const step = 1 / (statesCount - 1);
  return clamp(Math.round(projected / step) * step, 0, 1);
}

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export function lerpRgb(a: RGB, b: RGB, t: number): RGB {
  const k = clamp(t, 0, 1);
  return {
    r: Math.round(lerp(a.r, b.r, k)),
    g: Math.round(lerp(a.g, b.g, k)),
    b: Math.round(lerp(a.b, b.b, k)),
  };
}

export function rgbToCss(c: RGB, alpha: number = 1): string {
  if (alpha >= 0.999) {
    return `rgb(${c.r}, ${c.g}, ${c.b})`;
  }
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${clamp(alpha, 0, 1).toFixed(3)})`;
}

export interface AtmosphereTokens {
  canvasBg: string;
  canvasSheen: string;
  headerBg: string;
  surfaceBg: string;
  surfaceElevatedBg: string;
  surfaceBorder: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accentText: string;
  accentRim: string;
  accentSecondary: string;
  ambientGlow: string;
  controlTrackBg: string;
  controlActiveBg: string;
  controlActiveFg: string;
  isDark: boolean;
}

// Perceptually crafted 3-regime architectural stops:
// Day (Warm Alabaster) -> Gray (Brushed Titanium-Graphite with layered gallery light) -> Night (Deep Obsidian)
const DAY_CANVAS: RGB = { r: 238, g: 237, b: 233 };
const GRAY_CANVAS: RGB = { r: 46, g: 48, b: 54 };
const NIGHT_CANVAS: RGB = { r: 9, g: 11, b: 16 };

const DAY_SURFACE: RGB = { r: 248, g: 247, b: 244 };
const GRAY_SURFACE: RGB = { r: 61, g: 64, b: 72 };
const NIGHT_SURFACE: RGB = { r: 18, g: 21, b: 30 };

const DAY_TEXT_PRIMARY: RGB = { r: 20, g: 21, b: 26 };
const GRAY_TEXT_PRIMARY: RGB = { r: 250, g: 249, b: 246 };
const NIGHT_TEXT_PRIMARY: RGB = { r: 244, g: 246, b: 251 };

const DAY_TEXT_SECONDARY: RGB = { r: 72, g: 74, b: 84 };
const GRAY_TEXT_SECONDARY: RGB = { r: 208, g: 211, b: 218 };
const NIGHT_TEXT_SECONDARY: RGB = { r: 180, g: 187, b: 205 };

const DAY_TEXT_MUTED: RGB = { r: 108, g: 111, b: 122 };
const GRAY_TEXT_MUTED: RGB = { r: 164, g: 168, b: 178 };
const NIGHT_TEXT_MUTED: RGB = { r: 142, g: 149, b: 170 };

const DAY_ACCENT_TEXT: RGB = { r: 176, g: 94, b: 18 };
const GRAY_ACCENT_TEXT: RGB = { r: 240, g: 201, b: 135 };
const NIGHT_ACCENT_TEXT: RGB = { r: 165, g: 186, b: 252 };

const DAY_RIM: RGB = { r: 255, g: 174, b: 42 };
const GRAY_RIM: RGB = { r: 232, g: 204, b: 154 };
const NIGHT_RIM: RGB = { r: 158, g: 188, b: 255 };

const DAY_RIM_DISPERSION: RGB = { r: 255, g: 112, b: 36 };
const NIGHT_RIM_DISPERSION: RGB = { r: 114, g: 226, b: 255 };

/**
 * Computes fully continuous atmospheric tokens from scalar field phi in [0, 1].
 * Passes through an intentional, sculptural Brushed Titanium-Graphite Gray Mode at phi = 0.5
 * with crisp WCAG AAA foreground contrast and dual-layer museum studio lighting depth.
 */
export function interpolateAtmosphere(phi: number, enableTwilightCurve: boolean = true): AtmosphereTokens {
  const t = clamp(phi, 0, 1);
  const smoothT = smootherstep(t);
  const grayBell = enableTwilightCurve ? Math.pow(Math.sin(t * Math.PI), 2) : 0;

  let canvasRgb: RGB;
  let surfaceRgb: RGB;
  let rimRgb: RGB;

  if (enableTwilightCurve) {
    if (t <= 0.5) {
      // Shift luminance drop slightly earlier so Partial (phi=0.30) sits on crisp dark architectural slate with zero gray-on-gray washout
      const k = smootherstep(Math.pow(t * 2, 0.72));
      canvasRgb = lerpRgb(DAY_CANVAS, GRAY_CANVAS, k);
      surfaceRgb = lerpRgb(DAY_SURFACE, GRAY_SURFACE, k);
      rimRgb = lerpRgb(DAY_RIM, GRAY_RIM, k);
    } else {
      const k = smootherstep((t - 0.5) * 2);
      canvasRgb = lerpRgb(GRAY_CANVAS, NIGHT_CANVAS, k);
      surfaceRgb = lerpRgb(GRAY_SURFACE, NIGHT_SURFACE, k);
      rimRgb = lerpRgb(GRAY_RIM, NIGHT_RIM, k);
    }
  } else {
    const bgBlend = smoothBand(t, 0.34, 0.22);
    canvasRgb = lerpRgb(DAY_CANVAS, NIGHT_CANVAS, bgBlend);
    surfaceRgb = lerpRgb(DAY_SURFACE, NIGHT_SURFACE, bgBlend);
    rimRgb = lerpRgb(DAY_RIM, NIGHT_RIM, smoothT);
  }

  const secondaryRimRgb = lerpRgb(DAY_RIM_DISPERSION, NIGHT_RIM_DISPERSION, smoothT);

  // Tight, high-contrast ink crossover ahead of Partial (0.30) & Gray (0.50) so ink NEVER sits in a muddy gray-on-gray zone
  const inkBlend = smoothBand(t, 0.21, 0.055);
  const darkPrimaryTarget = lerpRgb(NIGHT_TEXT_PRIMARY, GRAY_TEXT_PRIMARY, grayBell);
  const darkSecondaryTarget = lerpRgb(NIGHT_TEXT_SECONDARY, GRAY_TEXT_SECONDARY, grayBell);
  const darkMutedTarget = lerpRgb(NIGHT_TEXT_MUTED, GRAY_TEXT_MUTED, grayBell);
  const darkAccentTarget = lerpRgb(NIGHT_ACCENT_TEXT, GRAY_ACCENT_TEXT, grayBell);

  const textPrimaryRgb = lerpRgb(DAY_TEXT_PRIMARY, darkPrimaryTarget, inkBlend);
  const textSecondaryRgb = lerpRgb(DAY_TEXT_SECONDARY, darkSecondaryTarget, inkBlend);
  const textMutedRgb = lerpRgb(DAY_TEXT_MUTED, darkMutedTarget, inkBlend);
  const accentTextRgb = lerpRgb(DAY_ACCENT_TEXT, darkAccentTarget, inkBlend);

  const borderRgb = lerpRgb({ r: 20, g: 22, b: 28 }, { r: 255, g: 253, b: 248 }, inkBlend);
  const borderAlpha = lerp(0.095, 0.125, inkBlend) + grayBell * 0.055;

  // Crisp high-contrast crossover so active pill text NEVER crosses through unreadable gray-on-gray mid-transition
  const activePillLight = t >= 0.21;
  const controlActiveBgRgb = activePillLight
    ? lerpRgb({ r: 246, g: 247, b: 252 }, { r: 248, g: 246, b: 241 }, grayBell)
    : { r: 22, g: 23, b: 28 };
  const controlActiveFgRgb = activePillLight
    ? { r: 20, g: 22, b: 28 }
    : { r: 252, g: 252, b: 250 };

  // Dual-layer architectural lighting sheen:
  // Overhead gallery warm-champagne pool + subtle bottom atmospheric edge depth for museum-grade Gray Mode
  const topSheenRgb = lerpRgb(
    { r: 255, g: 253, b: 246 },
    lerpRgb({ r: 86, g: 120, b: 215 }, { r: 226, g: 220, b: 208 }, grayBell),
    inkBlend
  );
  const topSheenAlpha = lerp(0.55, 0.15, inkBlend) + grayBell * 0.11;
  const sideSheenRgb = lerpRgb(
    { r: 245, g: 222, b: 182 },
    lerpRgb({ r: 64, g: 82, b: 158 }, { r: 152, g: 158, b: 174 }, grayBell),
    inkBlend
  );
  const sideSheenAlpha = lerp(0.18, 0.12, inkBlend) + grayBell * 0.08;
  const canvasSheen = [
    `radial-gradient(ellipse 76% 44% at 50% -4%, ${rgbToCss(topSheenRgb, topSheenAlpha)}, transparent 72%)`,
    `radial-gradient(ellipse 58% 42% at 88% 100%, ${rgbToCss(sideSheenRgb, sideSheenAlpha)}, transparent 70%)`,
  ].join(', ');

  const isDark = t >= 0.36;

  return {
    canvasBg: rgbToCss(canvasRgb),
    canvasSheen,
    headerBg: rgbToCss(canvasRgb, lerp(0.84, 0.86, grayBell)),
    surfaceBg: rgbToCss(surfaceRgb, lerp(0.76, 0.84, inkBlend)),
    surfaceElevatedBg: rgbToCss(surfaceRgb),
    surfaceBorder: rgbToCss(borderRgb, borderAlpha),
    textPrimary: rgbToCss(textPrimaryRgb),
    textSecondary: rgbToCss(textSecondaryRgb),
    textMuted: rgbToCss(textMutedRgb),
    accentText: rgbToCss(accentTextRgb),
    accentRim: rgbToCss(rimRgb),
    accentSecondary: rgbToCss(secondaryRimRgb),
    ambientGlow: rgbToCss(rimRgb, lerp(0.54, 0.5, smoothT)),
    controlTrackBg: rgbToCss(borderRgb, lerp(0.048, 0.085, inkBlend) + grayBell * 0.032),
    controlActiveBg: rgbToCss(controlActiveBgRgb),
    controlActiveFg: rgbToCss(controlActiveFgRgb),
    isDark,
  };
}

/**
 * Applies all continuous atmospheric CSS custom properties directly to a DOM element
 * (typically document.documentElement) without triggering a single React re-render.
 */
export function applyAtmosphereCssVars(
  el: HTMLElement,
  phi: number,
  enableTwilightCurve: boolean = true
): AtmosphereTokens {
  const tokens = interpolateAtmosphere(phi, enableTwilightCurve);
  const s = el.style;
  s.setProperty('--atmo-bg', tokens.canvasBg);
  s.setProperty('--atmo-canvas-sheen', tokens.canvasSheen);
  s.setProperty('--atmo-header-bg', tokens.headerBg);
  s.setProperty('--atmo-surface', tokens.surfaceBg);
  s.setProperty('--atmo-surface-solid', tokens.surfaceElevatedBg);
  s.setProperty('--atmo-border', tokens.surfaceBorder);
  s.setProperty('--atmo-fg', tokens.textPrimary);
  s.setProperty('--atmo-fg-secondary', tokens.textSecondary);
  s.setProperty('--atmo-fg-muted', tokens.textMuted);
  s.setProperty('--atmo-accent-text', tokens.accentText);
  s.setProperty('--atmo-accent-rim', tokens.accentRim);
  s.setProperty('--atmo-ambient-glow', tokens.ambientGlow);
  s.setProperty('--atmo-control-track', tokens.controlTrackBg);
  s.setProperty('--atmo-control-active-bg', tokens.controlActiveBg);
  s.setProperty('--atmo-control-active-fg', tokens.controlActiveFg);
  return tokens;
}

export interface LightVector {
  angleRad: number;
  angleDeg: number;
  tiltX: number;
  tiltY: number;
  intensity: number;
}

/**
 * Computes rim-light angle and subtle 3D specular tilt from normalized pointer coordinates
 * relative to the control center (nx, ny in [-1, 1]).
 * At idle: Day (phi=0) sits on outer-right (~18 deg), sweeping gracefully over the top edge
 * (~270 deg at midpoint) to outer-left (~198 deg) in Night mode — matching reference video flow.
 */
export function computeLightVector(
  nx: number,
  ny: number,
  isHovering: boolean,
  phi: number
): LightVector {
  const t = clamp(phi, 0, 1);
  // Sweep counter-clockwise across the top edge (18° -> -90°/270° -> 198°) for graceful arc motion
  const sweepDeg = (18 - smootherstep(t) * 180 + 360) % 360;

  if (!isHovering) {
    return {
      angleRad: (sweepDeg * Math.PI) / 180,
      angleDeg: sweepDeg,
      tiltX: 0,
      tiltY: 0,
      intensity: 0.88,
    };
  }

  const cx = clamp(nx, -1.4, 1.4);
  const cy = clamp(ny, -1.4, 1.4);
  const angleRad = Math.atan2(cy, cx);
  const angleDeg = ((angleRad * 180) / Math.PI + 360) % 360;
  const dist = Math.min(1, Math.hypot(cx, cy));

  return {
    angleRad,
    angleDeg,
    tiltX: clamp(-cy * 4.5, -5.5, 5.5),
    tiltY: clamp(cx * 4.5, -5.5, 5.5),
    intensity: 0.86 + dist * 0.14,
  };
}

/**
 * Tanner Helland Planckian locus approximation mapping color temperature (2,100K - 10,500K)
 * to physically plausible blackbody RGB.
 */
export function kelvinToRgb(kelvin: number): RGB {
  const temp = clamp(kelvin, 1800, 12000) / 100;
  let r: number;
  let g: number;
  let b: number;

  if (temp <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(temp) - 161.1195681661;
    b = temp <= 19 ? 0 : 138.5177312231 * Math.log(temp - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(temp - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(temp - 60, -0.0755148492);
    b = 255;
  }

  return {
    r: Math.round(clamp(r, 0, 255)),
    g: Math.round(clamp(g, 0, 255)),
    b: Math.round(clamp(b, 0, 255)),
  };
}

export interface DirectionalShadow {
  offsetX: number;
  offsetY: number;
  blur: number;
  highlightAngleDeg: number;
  proximity: number;
}

/**
 * Computes physical cast shadow offset (away from the overhead lamp knob) and edge highlight angle
 * for a UI card located at normalized (cardX, cardY) relative to lamp at (lampX, lampY).
 */
export function computeCardShadowFromLight(
  cardX: number,
  cardY: number,
  lampX: number,
  lampY: number,
  lampStrength: number
): DirectionalShadow {
  const dx = cardX - lampX;
  const dy = cardY - lampY;
  const dist = Math.hypot(dx, dy);
  const safeDist = Math.max(0.08, dist);
  const strength = clamp(lampStrength, 0.15, 1);

  // Shadow stretches away from light source
  const reach = lerp(10, 26, clamp(dist / 1.4, 0, 1)) * (0.65 + strength * 0.35);
  const offsetX = (dx / safeDist) * reach;
  const offsetY = Math.max(4, (dy / safeDist) * reach + 6);
  const blur = lerp(22, 42, clamp(dist / 1.5, 0, 1));
  const highlightAngleDeg = ((Math.atan2(lampY - cardY, lampX - cardX) * 180) / Math.PI + 360) % 360;
  const proximity = clamp(1 - dist / 1.6, 0.12, 1);

  return {
    offsetX,
    offsetY,
    blur,
    highlightAngleDeg,
    proximity,
  };
}

export interface SkyDioramaPalette {
  phaseName: string;
  timeFormatted: string;
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  mountainFar: string;
  mountainNear: string;
  waterTop: string;
  waterBot: string;
  cloudTint: string;
  sunElevation: number; // -1 (midnight) to +1 (high noon)
  auroraOpacity: number;
  starOpacity: number;
  cabinGlow: number;
  backdropPhi: number; // 0 = bright day, 1 = midnight dark
}

/**
 * Continuous 24-hour cyclical sky, mountain, water, and aurora palette for "Drag the Sky".
 * `progress` in [0, 1]: 0 = High Noon (12:00), 0.5 = Midnight (00:00), 1 = High Noon (12:00).
 * Or mapped directly as scrub in [0, 1] where 0 = 12:00 Noon -> 0.5 = 06:00 Dawn/Dusk -> 1 = 00:00 Midnight.
 */
export function computeSkyPalette(nightProgress: number): SkyDioramaPalette {
  const t = clamp(nightProgress, 0, 1);
  // Map t: 0 -> 12:00 (High Noon), 0.36 -> 07:45 (Morning), 0.68 -> 03:30 (Moonset), 1.0 -> 00:00 (Midnight)
  const totalMinutes = Math.round(lerp(12 * 60, 0, t));
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const timeFormatted = `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;

  let phaseName = 'High noon';
  if (t > 0.84) phaseName = 'Midnight';
  else if (t > 0.58) phaseName = 'Moonset';
  else if (t > 0.24) phaseName = 'Morning';

  const noonTop: RGB = { r: 122, g: 168, b: 224 };
  const dawnTop: RGB = { r: 88, g: 82, b: 122 };
  const nightTop: RGB = { r: 11, g: 14, b: 30 };

  const noonMid: RGB = { r: 174, g: 205, b: 236 };
  const dawnMid: RGB = { r: 196, g: 132, b: 140 };
  const nightMid: RGB = { r: 22, g: 27, b: 56 };

  const noonHoriz: RGB = { r: 222, g: 234, b: 244 };
  const dawnHoriz: RGB = { r: 242, g: 186, b: 148 };
  const nightHoriz: RGB = { r: 36, g: 41, b: 74 };

  const blend3 = (a: RGB, b: RGB, c: RGB, u: number): RGB => {
    if (u <= 0.5) return lerpRgb(a, b, smootherstep(u * 2));
    return lerpRgb(b, c, smootherstep((u - 0.5) * 2));
  };

  const skyTop = rgbToCss(blend3(noonTop, dawnTop, nightTop, t));
  const skyMid = rgbToCss(blend3(noonMid, dawnMid, nightMid, t));
  const skyHorizon = rgbToCss(blend3(noonHoriz, dawnHoriz, nightHoriz, t));

  const mountainFar = rgbToCss(blend3({ r: 122, g: 146, b: 174 }, { r: 96, g: 76, b: 108 }, { r: 24, g: 27, b: 52 }, t));
  const mountainNear = rgbToCss(blend3({ r: 82, g: 108, b: 138 }, { r: 64, g: 48, b: 76 }, { r: 15, g: 18, b: 36 }, t));
  const waterTop = rgbToCss(blend3({ r: 104, g: 146, b: 188 }, { r: 102, g: 76, b: 100 }, { r: 18, g: 22, b: 44 }, t));
  const waterBot = rgbToCss(blend3({ r: 58, g: 92, b: 134 }, { r: 44, g: 36, b: 58 }, { r: 9, g: 11, b: 24 }, t));
  const cloudTint = rgbToCss(blend3({ r: 252, g: 253, b: 255 }, { r: 244, g: 194, b: 176 }, { r: 54, g: 60, b: 92 }, t), lerp(0.95, 0.34, smootherstep(t)));

  return {
    phaseName,
    timeFormatted,
    skyTop,
    skyMid,
    skyHorizon,
    mountainFar,
    mountainNear,
    waterTop,
    waterBot,
    cloudTint,
    sunElevation: lerp(1, -1, t),
    auroraOpacity: smoothBand(t, 0.78, 0.2),
    starOpacity: smoothBand(t, 0.62, 0.22),
    cabinGlow: smoothBand(t, 0.44, 0.2),
    backdropPhi: smootherstep(t),
  };
}

export type ThemeRegime = 'light' | 'gray' | 'dark';

/**
 * Maps continuous atmosphere phi in [0, 1] into its 3 canonical studio regimes:
 * Light Day (< 0.28), Titanium Gray [0.28, 0.72], Lunar Night (> 0.72).
 */
export function phiToThemeRegime(phi: number): ThemeRegime {
  const clamped = clamp(phi, 0, 1);
  if (clamped < 0.28) return 'light';
  if (clamped > 0.72) return 'dark';
  return 'gray';
}

/**
 * Deterministic binary Day <-> Night toggle target from any continuous phi (including Gray).
 */
export function resolveToggleNextPhi(currentPhi: number): number {
  return clamp(currentPhi, 0, 1) >= 0.5 ? 0 : 1;
}

/**
 * Time-window guard preventing a synthetic click event immediately following pointerup
 * from double-firing a toggle, without ever permanently swallowing a later click.
 */
export function shouldSuppressSyntheticClick(
  lastPointerCommitMs: number,
  nowMs: number,
  windowMs = 180
): boolean {
  if (lastPointerCommitMs <= 0) return false;
  const elapsed = nowMs - lastPointerCommitMs;
  return elapsed >= 0 && elapsed < windowMs;
}


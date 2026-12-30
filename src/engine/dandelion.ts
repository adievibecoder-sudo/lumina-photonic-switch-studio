import { clamp, lerp, smootherstep } from './spring';

export type DandelionState = 'idle' | 'holding' | 'deleting' | 'deleted' | 'undoing';

export interface PappusFloret {
  index: number;
  /** Direction unit vector in sphere coordinates (x, y, z). */
  dx: number;
  dy: number;
  dz: number;
  /** Relative stalk length [0.85..1.18]. */
  stalkLen: number;
  /** Umbrella parachute radius multiplier [0.78..1.25]. */
  tuftRadius: number;
  /** Early detachment threshold during hold [0.68..0.98] or 1 if stays until blast. */
  earlyReleaseAt: number;
  /** Blast launch horizontal bias (positive = blown rightward by wind gust). */
  windSpeed: number;
  /** Blast vertical scatter angle spread. */
  windAngle: number;
  /** Final floating scatter normalized viewport coords [0..1] after wind blast. */
  scatterX: number;
  scatterY: number;
  /** Depth-of-field plane: 0 = crisp distant, 0.5 = razor sharp midground, 1 = soft large foreground bokeh. */
  depth: number;
  /** Gentle tumble spin speed while airborne. */
  spinRate: number;
  /** Initial spin offset angle. */
  rotOffset: number;
  /** Subtle warm/cool filament tint [0..1]. */
  tint: number;
  /** Gentle drift phase in deleted ambient state. */
  driftPhase: number;
}

export interface CalyxBract {
  angle: number;
  length: number;
  width: number;
  tint: number;
  layer: 0 | 1;
}

export function dandelionHash(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Generates Fibonacci-sphere distributed feathery pappus parachutes for the dandelion clock.
 * Outer florets cover the luminous fluffy sphere in idle state and explode across the viewport
 * with authentic depth-of-field bokeh layers when the hold completes.
 */
export function generatePappusFlorets(count: number = 148): PappusFloret[] {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const florets: PappusFloret[] = [];

  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    // Distribute densely over visible upper hemisphere & horizon with wraparound depth
    const z = 1 - 1.55 * t;
    const clampedZ = clamp(z, -0.58, 0.99);
    const r = Math.sqrt(Math.max(0, 1 - clampedZ * clampedZ));
    const theta = golden * i;

    const h1 = dandelionHash(i * 3.19 + 11.7);
    const h2 = dandelionHash(i * 7.41 + 47.3);
    const h3 = dandelionHash(i * 2.83 + 89.9);
    const h4 = dandelionHash(i * 11.17 + 23.1);
    const h5 = dandelionHash(i * 5.63 + 131.4);

    // About 8 right-facing outer seeds loosen and drift slightly while holding past 62%
    const isRightSide = Math.cos(theta) > 0.35 && clampedZ > -0.1;
    const earlyReleaseAt =
      isRightSide && h2 > 0.84 ? lerp(0.58, 0.94, h3) : 1.0;

    // Scatter across whole viewport with slightly denser right-and-diagonal plume matching ref t=5.2 & t=6.0
    const scatterX = clamp(0.03 + Math.pow(h1, 0.86) * 0.94, 0.02, 0.98);
    const scatterY = clamp(0.03 + h2 * 0.94, 0.02, 0.98);

    // Mix of tiny crisp distant parachutes, razor-sharp midground, and soft close foreground bokeh
    const depth =
      h4 > 0.84
        ? lerp(0.76, 1.0, h5)
        : h4 < 0.22
          ? lerp(0.05, 0.28, h5)
          : lerp(0.32, 0.72, h5);

    florets.push({
      index: i,
      dx: Math.cos(theta) * r,
      dy: Math.sin(theta) * r,
      dz: clampedZ,
      stalkLen: lerp(0.84, 1.12, h1),
      tuftRadius: lerp(0.84, 1.24, h3),
      earlyReleaseAt,
      windSpeed: lerp(0.72, 1.48, h4),
      windAngle: (h5 - 0.5) * 2.1,
      scatterX,
      scatterY,
      depth,
      spinRate: (h2 - 0.5) * 1.45,
      rotOffset: h1 * Math.PI * 2,
      tint: h3,
      driftPhase: h4 * Math.PI * 2,
    });
  }
  return florets;
}

/** Generates spiky reflexed dark-olive calyx bracts revealed after all seeds blow away. */
export function generateCalyxBracts(count: number = 20): CalyxBract[] {
  const bracts: CalyxBract[] = [];
  for (let i = 0; i < count; i++) {
    const layer: 0 | 1 = i % 2 === 0 ? 0 : 1;
    const h1 = dandelionHash(i * 4.37 + 17.2);
    const h2 = dandelionHash(i * 8.11 + 59.8);
    bracts.push({
      angle: (i / count) * Math.PI * 2 + (h1 - 0.5) * 0.14,
      length: layer === 0 ? lerp(1.08, 1.32, h2) : lerp(0.88, 1.08, h2),
      width: layer === 0 ? lerp(0.20, 0.27, h1) : lerp(0.17, 0.23, h1),
      tint: h2,
      layer,
    });
  }
  return bracts;
}

/** Maps hold progress & blast/undo progression into clean visual channel weights. */
export interface DandelionVisualState {
  /** Vermilion-orange progress fill inside capsule trough [0..1]. */
  fillProgress: number;
  /** Warm olive-sage (0) -> cool slate-teal (1) background theme shift. */
  tealShift: number;
  /** 0 = intact sphere on receptacle, 1 = completely exploded/floating across screen. */
  scatterFactor: number;
  /** Vibrating puff tremor while user holds to charge [0..1]. */
  tremble: number;
  /** Active label shown centered in trough. */
  labelText: 'Hold to delete' | 'Deleted' | 'Undo';
  /** Opacity of the active label [0..1]. */
  labelAlpha: number;
  /** Quiet footer phase descriptor. */
  phaseLabel: string;
}

/**
 * Pure deterministic visual state evaluator for the Dandelion Hold-to-Delete control.
 * Ensures smooth visual hand-off between Hold -> Deleted -> Undo -> Idle.
 */
export function evaluateDandelionVisuals(params: {
  state: DandelionState;
  /** Charge fill progress in [0..1]. */
  holdProgress: number;
  /** Normalized progress in [0..1] after entering 'deleted' or 'deleting'. */
  deletedElapsedSec: number;
  /** Normalized progress in [0..1] while rewinding in 'undoing'. */
  undoT: number;
}): DandelionVisualState {
  const { state, holdProgress, deletedElapsedSec, undoT } = params;
  const p = clamp(holdProgress, 0, 1);

  if (state === 'idle' || state === 'holding') {
    const tremble = state === 'holding' ? smootherstep(clamp((p - 0.08) / 0.72, 0, 1)) : 0;
    return {
      fillProgress: p,
      tealShift: 0,
      scatterFactor: 0,
      tremble,
      labelText: 'Hold to delete',
      labelAlpha: 1,
      phaseLabel: state === 'holding' ? `Charging · ${Math.round(p * 100)}%` : 'Ready · Press & Hold',
    };
  }

  if (state === 'deleting' || state === 'deleted') {
    const blastT = clamp(deletedElapsedSec / 1.15, 0, 1);
    const tealShift = smootherstep(clamp(deletedElapsedSec / 0.58, 0, 1));
    const scatterFactor = 1 - Math.pow(1 - blastT, 2.65);

    // Match reference video timing: "Deleted" shows crisply right after blast, then swaps smoothly to "Undo"
    let labelText: 'Hold to delete' | 'Deleted' | 'Undo' = 'Deleted';
    let labelAlpha = 1;
    if (deletedElapsedSec < 0.14) {
      labelText = 'Hold to delete';
      labelAlpha = 1 - deletedElapsedSec / 0.14;
    } else if (deletedElapsedSec < 1.18) {
      labelText = 'Deleted';
      labelAlpha = clamp((deletedElapsedSec - 0.14) / 0.18, 0, 1);
      if (deletedElapsedSec > 0.96) {
        labelAlpha = clamp((1.18 - deletedElapsedSec) / 0.22, 0, 1);
      }
    } else {
      labelText = 'Undo';
      labelAlpha = clamp((deletedElapsedSec - 1.18) / 0.24, 0, 1);
    }

    return {
      fillProgress: 1,
      tealShift,
      scatterFactor,
      tremble: 0,
      labelText,
      labelAlpha,
      phaseLabel: labelText === 'Undo' ? 'Deleted · Click Undo' : 'Seeds Scattered',
    };
  }

  // 'undoing': swift liquid retreat + cool teal -> warm olive-sage + vacuum rewind of all parachutes!
  const ut = clamp(undoT, 0, 1);
  const fillProgress = 1 - smootherstep(clamp(ut / 0.58, 0, 1));
  const tealShift = 1 - smootherstep(clamp((ut - 0.04) / 0.56, 0, 1));
  const scatterFactor = 1 - smootherstep(clamp((ut - 0.06) / 0.86, 0, 1));

  let labelText: 'Hold to delete' | 'Deleted' | 'Undo' = 'Undo';
  let labelAlpha = 1;
  if (ut < 0.34) {
    labelText = 'Undo';
    labelAlpha = 1 - ut / 0.34;
  } else {
    labelText = 'Hold to delete';
    labelAlpha = clamp((ut - 0.42) / 0.28, 0, 1);
  }

  return {
    fillProgress,
    tealShift,
    scatterFactor,
    tremble: 0,
    labelText,
    labelAlpha,
    phaseLabel: 'Rewinding Seeds',
  };
}

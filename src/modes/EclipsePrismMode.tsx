import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import {
  applyAtmosphereCssVars,
  clamp,
  DEFAULT_SWITCH_SPRING,
  lerp,
  lerpRgb,
  rgbToCss,
  shouldSuppressSyntheticClick,
  smootherstep,
  stepSpring,
} from '../engine/spring';
import { acousticEngine } from '../engine/sound';

interface ModeProps {
  targetPhi: number;
  themeVersion?: number;
  onChangeTarget: (next: number) => void;
  soundEnabled: boolean;
}

const ECLIPSE_STOPS = [
  { label: 'Solar Day', value: 0 },
  { label: 'Partial', value: 0.3 },
  { label: 'Totality', value: 0.56 },
  { label: 'Lunar Umbra', value: 1 },
];

const COSMIC_STARS = Array.from({ length: 92 }, (_, i) => {
  const s1 = Math.sin(i * 157.3 + 23.7) * 43758.5453;
  const s2 = Math.sin(i * 313.9 + 61.1) * 43758.5453;
  return {
    nx: s1 - Math.floor(s1),
    ny: (s2 - Math.floor(s2)) * 0.88,
    r: 0.6 + (i % 4) * 0.38,
    phase: i * 1.19,
    warm: i % 5 === 0,
  };
});

// Crescent-shaped pinhole projection caustics visible specifically during Partial Solar Eclipse!
const PINHOLE_CRESCENTS = Array.from({ length: 14 }, (_, i) => {
  const s1 = Math.sin(i * 93.7 + 12.1) * 43758.5453;
  const s2 = Math.sin(i * 211.3 + 47.9) * 43758.5453;
  return {
    nx: 0.08 + (s1 - Math.floor(s1)) * 0.84,
    ny: 0.72 + (s2 - Math.floor(s2)) * 0.22,
    scale: 0.75 + (i % 3) * 0.35,
    phase: i * 0.85,
  };
});

export const EclipsePrismMode: React.FC<ModeProps> = ({
  targetPhi,
  themeVersion = 0,
  onChangeTarget,
  soundEnabled,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseTitleRef = useRef<HTMLSpanElement | null>(null);
  const fluxRef = useRef<HTMLSpanElement | null>(null);
  const tempRef = useRef<HTMLSpanElement | null>(null);
  const obscRef = useRef<HTMLSpanElement | null>(null);

  const [filterMode, setFilterMode] = useState<'halpha' | 'cak'>('halpha');
  const [autoPlay, setAutoPlay] = useState<boolean>(false);

  const filterRef = useRef(filterMode);
  useEffect(() => {
    filterRef.current = filterMode;
  }, [filterMode]);

  const autoPlayRef = useRef(autoPlay);
  useEffect(() => {
    autoPlayRef.current = autoPlay;
  }, [autoPlay]);

  const onChangeTargetRef = useRef(onChangeTarget);
  useEffect(() => {
    onChangeTargetRef.current = onChangeTarget;
  }, [onChangeTarget]);

  const targetRef = useRef(targetPhi);
  const lastExternalVersionRef = useRef(themeVersion);
  useEffect(() => {
    if (themeVersion !== lastExternalVersionRef.current) {
      lastExternalVersionRef.current = themeVersion;
      if (autoPlayRef.current) {
        autoPlayRef.current = false;
        setAutoPlay(false);
      }
    }
    targetRef.current = targetPhi;
  }, [targetPhi, themeVersion]);

  const springRef = useRef({ value: targetPhi, velocity: 0 });
  const pointerRef = useRef({ nx: 0, ny: 0, targetNx: 0, targetNy: 0, active: false });
  const isDraggingRef = useRef(false);
  const dragMovedRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragStartPhiRef = useRef(targetPhi);
  const lastPointerCommitRef = useRef(0);
  const autoDirRef = useRef(1);

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;
    let lastDocPhi = -1;
    let lastDark: boolean | null = null;
    let lastHud = '';
    let lastDraw = 0;

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.04, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const elapsed = Math.max(0, (now - startTime) / 1000);

      if (autoPlayRef.current && !isDraggingRef.current) {
        // Organic celestial transit velocity — lingers reverently around Partial & Totality
        const distTot = Math.abs(springRef.current.value - 0.56);
        const speed = lerp(0.055, 0.14, clamp(distTot * 2.8, 0, 1));
        let nextVal = springRef.current.value + autoDirRef.current * speed * dt;
        if (nextVal >= 1) {
          nextVal = 1;
          autoDirRef.current = -1;
        } else if (nextVal <= 0) {
          nextVal = 0;
          autoDirRef.current = 1;
        }
        springRef.current = { value: nextVal, velocity: 0 };
        targetRef.current = nextVal;
      } else if (!isDraggingRef.current) {
        springRef.current = stepSpring(
          springRef.current,
          targetRef.current,
          dt,
          DEFAULT_SWITCH_SPRING
        );
      }

      const ptr = pointerRef.current;
      ptr.nx = lerp(ptr.nx, ptr.active ? ptr.targetNx : 0, clamp(dt * 6, 0, 1));
      ptr.ny = lerp(ptr.ny, ptr.active ? ptr.targetNy : 0, clamp(dt * 6, 0, 1));

      const phi = clamp(springRef.current.value, 0, 1);
      const smooth = smootherstep(phi);
      const isCaK = filterRef.current === 'cak';

      // Smooth astronomical phase bells:
      // Partial bell peaks at phi = 0.30, Totality bell peaks sharply at phi = 0.56
      const partialBell = Math.exp(-Math.pow((phi - 0.3) / 0.16, 2));
      const totalityBell = Math.exp(-Math.pow((phi - 0.56) / 0.125, 2));
      const diamondBell = Math.exp(-Math.pow((phi - 0.52) / 0.085, 2));
      const umbraWeight = smootherstep((phi - 0.65) / 0.35);
      const skyDarkness = clamp(Math.max(smooth * 0.96, totalityBell * 0.94), 0, 1);

      // Sync the ENTIRE app UI atmosphere smoothly with the real orbital luminance curve (zero sudden snaps!)
      if (Math.abs(phi - lastDocPhi) > 0.0012) {
        lastDocPhi = phi;
        const tokens = applyAtmosphereCssVars(document.documentElement, phi, true);
        if (lastDark !== tokens.isDark) {
          lastDark = tokens.isDark;
          document.documentElement.classList.toggle('dark', tokens.isDark);
        }
      }

      // Compute continuous authentic astronomical telemetry
      const obscPct =
        phi <= 0.56
          ? Math.round(smootherstep(phi / 0.56) * 100)
          : Math.round(lerp(100, 96, (phi - 0.56) / 0.44));
      const fluxPct = Math.max(1, Math.round(lerp(100, 2, smooth) * (1 - totalityBell * 0.72)));
      const tempC = lerp(24.6, 13.8, clamp(smooth * 0.85 + totalityBell * 0.25, 0, 1)).toFixed(1);
      const phaseName =
        totalityBell > 0.62
          ? 'Total Solar Eclipse'
          : phi < 0.14
            ? 'Direct Solar Daylight'
            : phi < 0.46
              ? 'Partial Crescent Transit'
              : 'Deep Lunar Umbra';

      const hudKey = `${phaseName}|${fluxPct}|${tempC}|${obscPct}`;
      if (hudKey !== lastHud) {
        lastHud = hudKey;
        if (phaseTitleRef.current) phaseTitleRef.current.textContent = phaseName;
        if (fluxRef.current) fluxRef.current.textContent = `${fluxPct}%`;
        if (tempRef.current) tempRef.current.textContent = `${tempC}°C`;
        if (obscRef.current) obscRef.current.textContent = `${obscPct}%`;
      }

      const ptrMoving =
        Math.abs(ptr.nx - (ptr.active ? ptr.targetNx : 0)) > 0.004 ||
        Math.abs(ptr.ny - (ptr.active ? ptr.targetNy : 0)) > 0.004;
      const isActive =
        autoPlayRef.current ||
        isDraggingRef.current ||
        ptrMoving ||
        Math.abs(springRef.current.velocity) > 0.002 ||
        Math.abs(phi - targetRef.current) > 0.002;
      if (!isActive && now - lastDraw < 75 && lastDraw > 0) {
        return;
      }
      lastDraw = now;

      const canvas = canvasRef.current;
      const stage = stageRef.current;
      if (!canvas || !stage) return;

      const w = Math.max(320, stage.clientWidth || 1040);
      const h = Math.max(500, stage.clientHeight || 580);
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const tw = Math.round(w * dpr);
      const th = Math.round(h * dpr);
      if (canvas.width !== tw || canvas.height !== th) {
        canvas.width = tw;
        canvas.height = th;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const cx = w * 0.5 + ptr.nx * 14;
      const cy = h * 0.48 + ptr.ny * 10;
      const sunR = Math.min(w, h) * 0.165;

      // 1. CONTINUOUS 4-CHAPTER ATMOSPHERIC SKY PROGRESSION
      //    Day (Luminous Warm Sky) -> Partial (Haunting Eerie Silver-Bronze Twilight!) -> Totality (Cobalt Zenith + 360° Sunset Horizon) -> Lunar Umbra (Deep Obsidian Cosmos)
      let skyTopRgb;
      let skyMidRgb;
      let skyBotRgb;

      if (phi <= 0.3) {
        const k = smootherstep(phi / 0.3);
        skyTopRgb = lerpRgb({ r: 214, g: 229, b: 245 }, { r: 78, g: 82, b: 96 }, k);
        skyMidRgb = lerpRgb({ r: 238, g: 241, b: 242 }, { r: 108, g: 98, b: 94 }, k);
        skyBotRgb = lerpRgb({ r: 247, g: 238, b: 220 }, { r: 152, g: 122, b: 96 }, k);
      } else if (phi <= 0.56) {
        const k = smootherstep((phi - 0.3) / 0.26);
        skyTopRgb = lerpRgb({ r: 78, g: 82, b: 96 }, isCaK ? { r: 13, g: 12, b: 36 } : { r: 10, g: 17, b: 42 }, k);
        skyMidRgb = lerpRgb({ r: 108, g: 98, b: 94 }, isCaK ? { r: 24, g: 22, b: 64 } : { r: 22, g: 30, b: 62 }, k);
        skyBotRgb = lerpRgb({ r: 152, g: 122, b: 96 }, isCaK ? { r: 66, g: 44, b: 118 } : { r: 84, g: 52, b: 64 }, k);
      } else {
        const k = smootherstep((phi - 0.56) / 0.44);
        skyTopRgb = lerpRgb(isCaK ? { r: 13, g: 12, b: 36 } : { r: 10, g: 17, b: 42 }, { r: 5, g: 7, b: 14 }, k);
        skyMidRgb = lerpRgb(isCaK ? { r: 24, g: 22, b: 64 } : { r: 22, g: 30, b: 62 }, { r: 9, g: 13, b: 25 }, k);
        skyBotRgb = lerpRgb(isCaK ? { r: 66, g: 44, b: 118 } : { r: 84, g: 52, b: 64 }, { r: 14, g: 19, b: 36 }, k);
      }

      const skyG = ctx.createLinearGradient(0, 0, 0, h);
      skyG.addColorStop(0, rgbToCss(skyTopRgb));
      skyG.addColorStop(0.58, rgbToCss(skyMidRgb));
      skyG.addColorStop(1, rgbToCss(skyBotRgb));
      ctx.fillStyle = skyG;
      ctx.fillRect(0, 0, w, h);

      // 2. ORGANIC RADIAL UMBRA SHADOW WASH radiating outward from the eclipsed sun across the entire stage!
      //    This replaces the old harsh split-card cut with a genuine celestial shadow sweeping smoothly over the world!
      if (phi > 0.04) {
        const shadowOuterR = lerp(sunR * 1.4, Math.hypot(w, h) * 0.85, smootherstep(phi));
        const umbraG = ctx.createRadialGradient(cx, cy, sunR * 0.9, cx, cy, shadowOuterR);
        umbraG.addColorStop(0, `rgba(4, 7, 16, ${(skyDarkness * 0.48).toFixed(3)})`);
        umbraG.addColorStop(0.55, `rgba(8, 12, 26, ${(skyDarkness * 0.24).toFixed(3)})`);
        umbraG.addColorStop(1, 'rgba(8, 12, 26, 0)');
        ctx.fillStyle = umbraG;
        ctx.fillRect(0, 0, w, h);
      }

      // 3. 360° Horizon Sunset Ribbon during Partial & Totality
      const horizonPower = clamp(partialBell * 0.55 + totalityBell * 0.95, 0, 1);
      if (horizonPower > 0.03) {
        const horG = ctx.createRadialGradient(w * 0.5, h * 1.06, 12, w * 0.5, h * 1.06, w * 0.72);
        if (isCaK && totalityBell > 0.3) {
          horG.addColorStop(0, `rgba(176, 134, 255, ${(horizonPower * 0.44).toFixed(3)})`);
          horG.addColorStop(0.45, `rgba(104, 132, 255, ${(horizonPower * 0.18).toFixed(3)})`);
          horG.addColorStop(1, 'rgba(90, 110, 220, 0)');
        } else {
          horG.addColorStop(0, `rgba(255, 176, 98, ${(horizonPower * 0.48).toFixed(3)})`);
          horG.addColorStop(0.42, `rgba(218, 112, 126, ${(horizonPower * 0.22).toFixed(3)})`);
          horG.addColorStop(1, 'rgba(110, 74, 150, 0)');
        }
        ctx.fillStyle = horG;
        ctx.fillRect(0, 0, w, h);
      }

      // 4. Deep-Space Starfield + Gleaming Planet Venus emerging organically as the sky darkens
      if (skyDarkness > 0.18) {
        const starVis = smootherstep((skyDarkness - 0.18) / 0.82);
        ctx.save();
        for (let i = 0; i < COSMIC_STARS.length; i++) {
          const st = COSMIC_STARS[i];
          const tw = 0.4 + 0.6 * Math.sin(elapsed * 2.1 + st.phase);
          ctx.fillStyle = st.warm
            ? `rgba(255, 236, 206, ${(starVis * tw * 0.85).toFixed(3)})`
            : `rgba(226, 238, 255, ${(starVis * tw * 0.88).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(st.nx * w, st.ny * h, Math.max(0.55, st.r), 0, Math.PI * 2);
          ctx.fill();
        }

        // Bright Evening Star (Venus) shimmering to the upper-right during Totality & Umbra
        const vx = cx + sunR * 2.45;
        const vy = cy - sunR * 0.88;
        const vGlow = ctx.createRadialGradient(vx, vy, 0.5, vx, vy, 18);
        vGlow.addColorStop(0, `rgba(255, 252, 240, ${(starVis * 0.95).toFixed(3)})`);
        vGlow.addColorStop(0.35, `rgba(202, 228, 255, ${(starVis * 0.35).toFixed(3)})`);
        vGlow.addColorStop(1, 'rgba(180, 210, 255, 0)');
        ctx.fillStyle = vGlow;
        ctx.beginPath();
        ctx.arc(vx, vy, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 5. PARTIAL ECLIPSE SIGNATURE: Authentic Soft Crescent Pinhole Caustics dancing along the lower horizon!
      if (partialBell > 0.08) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        for (let i = 0; i < PINHOLE_CRESCENTS.length; i++) {
          const pc = PINHOLE_CRESCENTS[i];
          const px = pc.nx * w + Math.sin(elapsed * 0.45 + pc.phase) * 10;
          const py = pc.ny * h + Math.cos(elapsed * 0.35 + pc.phase) * 5;
          const cr = 7.5 * pc.scale;
          const alpha = partialBell * (0.24 + 0.14 * Math.sin(elapsed * 1.4 + pc.phase));

          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(-0.45);
          ctx.fillStyle = `rgba(255, 226, 166, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(0, 0, cr, -Math.PI * 0.46, Math.PI * 0.46, true);
          ctx.quadraticCurveTo(-cr * 0.25, 0, Math.cos(-Math.PI * 0.46) * cr, Math.sin(-Math.PI * 0.46) * cr);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();
      }

      // 6. Subtle Precision Astrolabe Azimuth Ring framing the Eclipse Centerpiece
      ctx.save();
      const ringR = sunR * 2.15;
      ctx.strokeStyle =
        skyDarkness > 0.42
          ? `rgba(196, 218, 255, ${(0.12 + totalityBell * 0.12).toFixed(3)})`
          : 'rgba(32, 34, 42, 0.11)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
      ctx.stroke();

      for (let i = 0; i < 72; i++) {
        const a = (i / 72) * Math.PI * 2;
        const inner = i % 6 === 0 ? ringR - 9 : ringR - 4.5;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
        ctx.lineTo(cx + Math.cos(a) * ringR, cy + Math.sin(a) * ringR);
        ctx.stroke();
      }

      // Orbital transit dot gliding around the astrolabe ring
      const orbA = lerp(-Math.PI * 0.85, Math.PI * 0.15, phi);
      ctx.fillStyle = totalityBell > 0.4 ? '#FDE68A' : skyDarkness > 0.4 ? '#93C5FD' : '#D97706';
      ctx.beginPath();
      ctx.arc(cx + Math.cos(orbA) * ringR, cy + Math.sin(orbA) * ringR, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 7. TOTALITY CORONA WINGS, CURVED MAGNETIC STREAMERS & ARCHED CME PROMINENCE LOOPS
      if (totalityBell > 0.02) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.globalCompositeOperation = 'screen';

        const wingInner = isCaK ? '238, 224, 255' : '255, 250, 236';
        const wingMid = isCaK ? '162, 184, 255' : '196, 224, 255';
        const wingOuter = isCaK ? '138, 92, 255' : '114, 154, 255';

        // Photographic Equatorial Corona Helmet Wings
        ctx.save();
        ctx.rotate(-0.14 + Math.sin(elapsed * 0.2) * 0.025);
        ctx.scale(1.68, 0.72);
        const wingR = sunR * 2.55;
        const wingG = ctx.createRadialGradient(0, 0, sunR * 0.72, 0, 0, wingR);
        wingG.addColorStop(0, `rgba(${wingInner}, ${(totalityBell * 0.82).toFixed(3)})`);
        wingG.addColorStop(0.32, `rgba(${wingMid}, ${(totalityBell * 0.42).toFixed(3)})`);
        wingG.addColorStop(0.68, `rgba(${wingOuter}, ${(totalityBell * 0.15).toFixed(3)})`);
        wingG.addColorStop(1, `rgba(${wingOuter}, 0)`);
        ctx.fillStyle = wingG;
        ctx.beginPath();
        ctx.arc(0, 0, wingR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // 36 Sweeping Curved Magnetic Dipole Streamers
        const streamerCount = 36;
        for (let i = 0; i < streamerCount; i++) {
          const baseA = (i / streamerCount) * Math.PI * 2 - 0.14;
          const eqWeight = 0.36 + 0.64 * Math.pow(Math.cos(baseA), 2);
          const breathe = 1 + 0.065 * Math.sin(i * 2.3 + elapsed * 1.2);
          const reach = sunR * (1.42 + eqWeight * 1.18) * breathe;
          const bendDir = Math.sin(baseA) >= 0 ? -1 : 1;
          const bendAmt = Math.abs(Math.sin(baseA * 2)) * 0.28 * bendDir;

          const x0 = Math.cos(baseA) * (sunR * 0.96);
          const y0 = Math.sin(baseA) * (sunR * 0.96);
          const ctrlR = lerp(sunR, reach, 0.52);
          const cpx = Math.cos(baseA + bendAmt * 0.55) * ctrlR;
          const cpy = Math.sin(baseA + bendAmt * 0.55) * ctrlR;
          const x1 = Math.cos(baseA + bendAmt) * reach;
          const y1 = Math.sin(baseA + bendAmt) * reach;

          const sg = ctx.createLinearGradient(x0, y0, x1, y1);
          sg.addColorStop(0, `rgba(${wingInner}, ${(totalityBell * 0.56).toFixed(3)})`);
          sg.addColorStop(0.45, `rgba(${wingMid}, ${(totalityBell * 0.24 * eqWeight).toFixed(3)})`);
          sg.addColorStop(1, `rgba(${wingOuter}, 0)`);
          ctx.strokeStyle = sg;
          ctx.lineWidth = i % 2 === 0 ? 3.2 : 1.45;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.quadraticCurveTo(cpx, cpy, x1, y1);
          ctx.stroke();
        }

        // Inner Pearlescent Corona Ring
        const innerR = sunR * 1.95;
        const innerG = ctx.createRadialGradient(0, 0, sunR * 0.95, 0, 0, innerR);
        innerG.addColorStop(0, `rgba(255, 253, 246, ${(totalityBell * 0.98).toFixed(3)})`);
        innerG.addColorStop(0.18, `rgba(${wingInner}, ${(totalityBell * 0.62).toFixed(3)})`);
        innerG.addColorStop(0.5, `rgba(${wingMid}, ${(totalityBell * 0.24).toFixed(3)})`);
        innerG.addColorStop(1, `rgba(${wingOuter}, 0)`);
        ctx.fillStyle = innerG;
        ctx.beginPath();
        ctx.arc(0, 0, innerR, 0, Math.PI * 2);
        ctx.fill();

        // Vivid Arched CME Chromosphere Prominence Loops
        const loopAngles = [-0.66, 1.32, 2.74];
        for (let p = 0; p < loopAngles.length; p++) {
          const baseA = loopAngles[p] + Math.sin(elapsed * 0.45 + p) * 0.025;
          const span = 0.22;
          const archH = sunR * (1.36 + Math.sin(elapsed * 1.4 + p * 1.9) * 0.06);
          const lx1 = Math.cos(baseA - span) * (sunR * 0.99);
          const ly1 = Math.sin(baseA - span) * (sunR * 0.99);
          const lx2 = Math.cos(baseA + span) * (sunR * 0.99);
          const ly2 = Math.sin(baseA + span) * (sunR * 0.99);
          const cpx = Math.cos(baseA) * archH;
          const cpy = Math.sin(baseA) * archH;

          ctx.beginPath();
          ctx.moveTo(lx1, ly1);
          ctx.quadraticCurveTo(cpx, cpy, lx2, ly2);
          ctx.strokeStyle = isCaK
            ? `rgba(196, 124, 255, ${(totalityBell * 0.95).toFixed(3)})`
            : `rgba(255, 72, 122, ${(totalityBell * 0.96).toFixed(3)})`;
          ctx.lineWidth = 5.4;
          ctx.lineCap = 'round';
          ctx.stroke();

          ctx.strokeStyle = isCaK
            ? `rgba(248, 236, 255, ${(totalityBell * 0.98).toFixed(3)})`
            : `rgba(255, 226, 234, ${(totalityBell * 0.98).toFixed(3)})`;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
        ctx.restore();
      }

      // 8. INCANDESCENT SOLAR PHOTOSPHERE (fades gracefully into lunar earthshine glow at Umbra Night)
      const sunHaloAlpha = clamp(lerp(0.76, 0.14, umbraWeight) + totalityBell * 0.3, 0, 1);
      const sunHaloR = sunR * lerp(2.45, 1.7, smooth);
      const haloRgb = isCaK
        ? lerpRgb({ r: 176, g: 200, b: 255 }, { r: 128, g: 118, b: 255 }, smooth)
        : lerpRgb({ r: 255, g: 204, b: 92 }, { r: 126, g: 168, b: 255 }, umbraWeight);
      const sunHaloG = ctx.createRadialGradient(cx, cy, sunR * 0.35, cx, cy, sunHaloR);
      sunHaloG.addColorStop(0, rgbToCss(haloRgb, sunHaloAlpha));
      sunHaloG.addColorStop(0.45, rgbToCss(haloRgb, sunHaloAlpha * 0.32));
      sunHaloG.addColorStop(1, rgbToCss(haloRgb, 0));
      ctx.fillStyle = sunHaloG;
      ctx.beginPath();
      ctx.arc(cx, cy, sunHaloR, 0, Math.PI * 2);
      ctx.fill();

      const discGrad = ctx.createRadialGradient(cx - sunR * 0.22, cy - sunR * 0.22, 4, cx, cy, sunR);
      if (isCaK) {
        discGrad.addColorStop(0, '#F5F7FF');
        discGrad.addColorStop(0.58, rgbToCss(lerpRgb({ r: 164, g: 186, b: 255 }, { r: 118, g: 112, b: 238 }, smooth)));
        discGrad.addColorStop(0.92, rgbToCss(lerpRgb({ r: 94, g: 108, b: 224 }, { r: 58, g: 52, b: 148 }, smooth)));
        discGrad.addColorStop(1, '#322E82');
      } else {
        discGrad.addColorStop(0, rgbToCss(lerpRgb({ r: 255, g: 254, b: 245 }, { r: 218, g: 232, b: 255 }, umbraWeight)));
        discGrad.addColorStop(0.62, rgbToCss(lerpRgb({ r: 255, g: 196, b: 68 }, { r: 116, g: 148, b: 224 }, umbraWeight)));
        discGrad.addColorStop(0.9, rgbToCss(lerpRgb({ r: 244, g: 122, b: 32 }, { r: 58, g: 78, b: 148 }, umbraWeight)));
        discGrad.addColorStop(1, rgbToCss(lerpRgb({ r: 200, g: 72, b: 18 }, { r: 36, g: 50, b: 104 }, umbraWeight)));
      }
      ctx.fillStyle = discGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, sunR, 0, Math.PI * 2);
      ctx.fill();

      // 9. GLIDING OBSIDIAN MOON SPHERE (Smooth physical transit from upper-right -> exact Totality -> silver Earthshine Crescent!)
      let moonOffX = 0;
      let moonOffY = 0;
      if (phi <= 0.56) {
        const k = smootherstep(phi / 0.56);
        moonOffX = lerp(sunR * 2.55, 0, k);
        moonOffY = lerp(-sunR * 0.72, 0, k);
      } else {
        const k = smootherstep((phi - 0.56) / 0.44);
        moonOffX = lerp(0, -sunR * 0.16, k);
        moonOffY = lerp(0, sunR * 0.06, k);
      }

      const moonX = cx + moonOffX;
      const moonY = cy + moonOffY;
      const moonR = sunR * 0.992;
      const moonVis = smootherstep(clamp((phi - 0.03) / 0.12, 0, 1));

      if (moonVis > 0.01) {
        ctx.save();
        ctx.globalAlpha = moonVis;

        // Subtle atmospheric moon disc blending seamlessly with the sky during Partial & crisp obsidian during Totality
        const moonCoreTop = lerpRgb(skyMidRgb, { r: 18, g: 24, b: 40 }, clamp(skyDarkness * 1.1, 0.25, 1));
        const moonCoreBot = lerpRgb(skyTopRgb, { r: 5, g: 7, b: 14 }, clamp(skyDarkness * 1.15, 0.35, 1));
        const moonG = ctx.createRadialGradient(
          moonX + moonR * 0.28,
          moonY + moonR * 0.22,
          4,
          moonX,
          moonY,
          moonR
        );
        moonG.addColorStop(0, rgbToCss(moonCoreTop));
        moonG.addColorStop(0.75, rgbToCss(moonCoreBot));
        moonG.addColorStop(1, '#04060C');
        ctx.fillStyle = moonG;
        ctx.beginPath();
        ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
        ctx.fill();

        // Delicate astronomical earthshine gradient visible in Totality & Umbra Night
        if (skyDarkness > 0.35) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(moonX, moonY, moonR - 1, 0, Math.PI * 2);
          ctx.clip();
          const earthshineG = ctx.createRadialGradient(
            moonX - moonR * 0.28,
            moonY - moonR * 0.24,
            moonR * 0.08,
            moonX,
            moonY,
            moonR * 0.95
          );
          earthshineG.addColorStop(0, `rgba(148, 178, 232, ${(skyDarkness * 0.09).toFixed(3)})`);
          earthshineG.addColorStop(0.55, `rgba(82, 108, 168, ${(skyDarkness * 0.045).toFixed(3)})`);
          earthshineG.addColorStop(1, 'rgba(10, 14, 28, 0)');
          ctx.fillStyle = earthshineG;
          ctx.fillRect(moonX - moonR, moonY - moonR, moonR * 2, moonR * 2);
          ctx.restore();
        }

        // Crisp luminous limb rim on the moon
        ctx.strokeStyle =
          totalityBell > 0.22
            ? isCaK
              ? `rgba(226, 214, 255, ${(0.3 + totalityBell * 0.7).toFixed(3)})`
              : `rgba(255, 246, 224, ${(0.3 + totalityBell * 0.7).toFixed(3)})`
            : `rgba(180, 208, 255, ${(0.12 + umbraWeight * 0.52).toFixed(3)})`;
        ctx.lineWidth = 1.65;
        ctx.beginPath();
        ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 10. BAILY'S BEADS + ANAMORPHIC DIAMOND-RING DIFFRACTION FLARE (peaks just entering Totality!)
      if (diamondBell > 0.03) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const bx = cx + Math.cos(-Math.PI * 0.22) * sunR;
        const by = cy + Math.sin(-Math.PI * 0.22) * sunR;
        const flareR = Math.max(2, 54 * diamondBell);

        const flareG = ctx.createRadialGradient(bx, by, 1, bx, by, flareR);
        flareG.addColorStop(0, `rgba(255, 255, 255, ${diamondBell.toFixed(3)})`);
        flareG.addColorStop(0.24, isCaK ? `rgba(206, 224, 255, ${(diamondBell * 0.88).toFixed(3)})` : `rgba(255, 236, 182, ${(diamondBell * 0.88).toFixed(3)})`);
        flareG.addColorStop(0.58, `rgba(148, 198, 255, ${(diamondBell * 0.42).toFixed(3)})`);
        flareG.addColorStop(1, 'rgba(130, 168, 255, 0)');
        ctx.fillStyle = flareG;
        ctx.beginPath();
        ctx.arc(bx, by, flareR, 0, Math.PI * 2);
        ctx.fill();

        // Crisp 6-point optical diffraction spikes + horizontal anamorphic streak
        ctx.strokeStyle = `rgba(255, 254, 248, ${(diamondBell * 0.94).toFixed(3)})`;
        ctx.lineWidth = 1.5;
        const spikeAngles = [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4];
        spikeAngles.forEach((sa, idx) => {
          const len = (idx === 0 ? 54 : idx === 1 ? 34 : 20) * diamondBell;
          ctx.beginPath();
          ctx.moveTo(bx - Math.cos(sa) * len, by - Math.sin(sa) * len);
          ctx.lineTo(bx + Math.cos(sa) * len, by + Math.sin(sa) * len);
          ctx.stroke();
        });
        ctx.restore();
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const stopAuto = () => {
    if (autoPlayRef.current) setAutoPlay(false);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    stopAuto();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (soundEnabled) acousticEngine.playPressDown();
    isDraggingRef.current = true;
    dragMovedRef.current = false;
    dragStartXRef.current = e.clientX;
    dragStartPhiRef.current = springRef.current.value;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (rect) {
      pointerRef.current.targetNx = clamp((e.clientX - (rect.left + rect.width * 0.5)) / (rect.width * 0.5), -1, 1);
      pointerRef.current.targetNy = clamp((e.clientY - (rect.top + rect.height * 0.5)) / (rect.height * 0.5), -1, 1);
      pointerRef.current.active = true;
    }
    if (!isDraggingRef.current) return;
    const dx = e.clientX - dragStartXRef.current;
    if (Math.abs(dx) > 4) dragMovedRef.current = true;
    const nextPhi = clamp(dragStartPhiRef.current + dx / 240, 0, 1);
    springRef.current = { value: nextPhi, velocity: 0 };
  };

  const finishDrag = (cancelled: boolean) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    if (cancelled) return;
    lastPointerCommitRef.current = performance.now();
    if (dragMovedRef.current) {
      const settled = Number(clamp(springRef.current.value, 0, 1).toFixed(3));
      if (soundEnabled) acousticEngine.playDetent(settled >= 0.45);
      onChangeTarget(settled);
    } else {
      const next = targetPhi < 0.2 ? 0.3 : targetPhi < 0.45 ? 0.56 : targetPhi < 0.85 ? 1 : 0;
      if (soundEnabled) acousticEngine.playDetent(next >= 0.45);
      onChangeTarget(next);
    }
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    if (shouldSuppressSyntheticClick(lastPointerCommitRef.current, performance.now())) {
      return;
    }
    stopAuto();
    const next = targetPhi < 0.2 ? 0.3 : targetPhi < 0.45 ? 0.56 : targetPhi < 0.85 ? 1 : 0;
    if (soundEnabled) acousticEngine.playDetent(next >= 0.45);
    onChangeTarget(next);
  };

  const isDarkUi = targetPhi >= 0.22;
  const activeStopIndex =
    targetPhi < 0.16 ? 0 : targetPhi < 0.44 ? 1 : targetPhi < 0.78 ? 2 : 3;

  return (
    <div
      ref={stageRef}
      role="slider"
      tabIndex={0}
      aria-label="Drag horizontally or click to scrub the solar eclipse from Solar Day through Partial Crescent and Totality into Lunar Umbra"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(targetPhi * 100)}
      data-testid="eclipse-prism-dial"
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={() => finishDrag(false)}
      onPointerCancel={() => finishDrag(true)}
      onPointerLeave={() => {
        pointerRef.current.active = false;
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          stopAuto();
          onChangeTarget(clamp(targetPhi + 0.14, 0, 1));
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          stopAuto();
          onChangeTarget(clamp(targetPhi - 0.14, 0, 1));
        }
      }}
      className="relative flex min-h-[580px] w-full cursor-grab flex-col justify-between overflow-hidden rounded-3xl border atmo-border p-6 select-none touch-none active:cursor-grabbing sm:p-8 outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
    >
      {/* Full-Stage Celestial Eclipse Canvas (Organic Radial Umbra Shadow + Partial Pinhole Caustics + Totality Corona) */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
      />

      {/* Minimal Floating Top Telemetry Bar */}
      <div className="relative z-10 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p
            className={`font-mono-tabular text-[11px] tracking-[0.16em] uppercase transition-colors duration-300 ${
              isDarkUi ? 'text-indigo-200/75' : 'text-stone-600'
            }`}
          >
            Heliostat Orbital Transit
          </p>
          <h2
            className={`font-editorial mt-1 text-2xl font-medium tracking-tight transition-colors duration-300 sm:text-3xl ${
              isDarkUi ? 'text-white' : 'text-stone-900'
            }`}
          >
            <span ref={phaseTitleRef}>Direct Solar Daylight</span>
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          {/* Spectral Filter Toggle (H-alpha vs Ca-K UV) */}
          <div
            role="group"
            aria-label="Solar spectral filter"
            className={`inline-flex items-center gap-0.5 rounded-xl border p-0.5 text-xs font-medium backdrop-blur-md transition-colors duration-300 ${
              isDarkUi
                ? 'border-white/15 bg-black/35 text-slate-200'
                : 'border-black/10 bg-white/65 text-stone-700'
            }`}
          >
            {(
              [
                { id: 'halpha', label: 'H-alpha' },
                { id: 'cak', label: 'UV Ca-K' },
              ] as const
            ).map((opt) => {
              const active = filterMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (soundEnabled) acousticEngine.playPressDown();
                    setFilterMode(opt.id);
                  }}
                  className={`rounded-lg px-2.5 py-1 whitespace-nowrap shrink-0 transition-all duration-200 ${
                    active
                      ? isDarkUi
                        ? 'bg-white text-slate-950 shadow-sm'
                        : 'bg-stone-900 text-white shadow-sm'
                      : 'opacity-70 hover:opacity-100'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-4 text-right">
            <div>
              <p className={`text-[11px] ${isDarkUi ? 'text-indigo-200/65' : 'text-stone-500'}`}>
                Obscuration
              </p>
              <p className={`font-mono-tabular text-sm font-semibold ${isDarkUi ? 'text-[#F5CA7E]' : 'text-stone-900'}`}>
                <span ref={obscRef}>0%</span>
              </p>
            </div>
            <div>
              <p className={`text-[11px] ${isDarkUi ? 'text-indigo-200/65' : 'text-stone-500'}`}>
                Solar Flux
              </p>
              <p className={`font-mono-tabular text-sm font-semibold ${isDarkUi ? 'text-white' : 'text-stone-900'}`}>
                <span ref={fluxRef}>100%</span>
              </p>
            </div>
            <div className="hidden sm:block">
              <p className={`text-[11px] ${isDarkUi ? 'text-indigo-200/65' : 'text-stone-500'}`}>
                Air Temp
              </p>
              <p className={`font-mono-tabular text-sm font-semibold ${isDarkUi ? 'text-cyan-200' : 'text-stone-800'}`}>
                <span ref={tempRef}>24.6°C</span>
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Floating Glass Phase Dock with Gliding Active Highlight + Play Transit */}
      <div className="relative z-10 flex flex-wrap items-center justify-center gap-2.5">
        <div
          role="group"
          aria-label="Eclipse transit phase presets"
          className={`relative grid grid-cols-4 rounded-xl border p-1 backdrop-blur-md transition-colors duration-300 ${
            isDarkUi
              ? 'border-white/15 bg-black/42'
              : 'border-black/10 bg-white/75'
          }`}
        >
          {/* Gliding Spring Pill Highlight */}
          <span
            aria-hidden="true"
            style={{
              width: 'calc(25% - 2px)',
              transform: `translate3d(calc(${activeStopIndex * 100}% + ${activeStopIndex * 0}px), 0, 0)`,
              transition: 'transform 360ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            className={`pointer-events-none absolute top-1 bottom-1 left-1 rounded-lg shadow-sm ${
              isDarkUi ? 'bg-white' : 'bg-stone-900'
            }`}
          />

          {ECLIPSE_STOPS.map((stop, idx) => {
            const active = idx === activeStopIndex;
            return (
              <button
                key={stop.label}
                type="button"
                data-testid={`eclipse-stop-${idx}`}
                onClick={(e) => {
                  e.stopPropagation();
                  stopAuto();
                  if (soundEnabled) acousticEngine.playDetent(stop.value >= 0.45);
                  onChangeTarget(stop.value);
                }}
                className={`relative z-10 rounded-lg px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-200 ${
                  active
                    ? isDarkUi
                      ? 'text-slate-950'
                      : 'text-white'
                    : isDarkUi
                      ? 'text-slate-200/80 hover:text-white'
                      : 'text-stone-700 hover:text-stone-950'
                }`}
              >
                {stop.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          data-testid="eclipse-play-btn"
          onClick={(e) => {
            e.stopPropagation();
            if (soundEnabled) acousticEngine.playPressDown();
            setAutoPlay((prev) => {
              const next = !prev;
              if (!next) {
                onChangeTargetRef.current(Number(clamp(springRef.current.value, 0, 1).toFixed(3)));
              }
              return next;
            });
          }}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 backdrop-blur-md transition-all duration-200 hover:scale-[1.02] active:scale-[0.98] ${
            isDarkUi
              ? 'border-white/20 bg-white text-slate-950'
              : 'border-black/10 bg-stone-900 text-white'
          }`}
        >
          {autoPlay ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          <span>{autoPlay ? 'Pause' : 'Play'}</span>
        </button>
      </div>
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import {
  applyAtmosphereCssVars,
  clamp,
  computeCardShadowFromLight,
  DEFAULT_SWITCH_SPRING,
  lerp,
  lerpRgb,
  resolveSnapTarget,
  rgbToCss,
  shouldSuppressSyntheticClick,
  smootherstep,
  stepSpring,
} from '../engine/spring';
import { evaluateParticleField } from '../engine/glyphs';
import { acousticEngine } from '../engine/sound';

interface ModeProps {
  targetPhi: number;
  themeVersion?: number;
  onChangeTarget: (next: number) => void;
  soundEnabled: boolean;
}

const HOURLY_LUMENS = [
  0.1, 0.09, 0.08, 0.1, 0.16, 0.28, 0.44, 0.6, 0.76, 0.88, 0.96, 1.0,
  0.97, 0.91, 0.83, 0.72, 0.56, 0.38, 0.24, 0.16, 0.12, 0.1, 0.09, 0.08,
];

interface RoomDevice {
  id: string;
  name: string;
  location: string;
  color: string;
  rgb: { r: number; g: number; b: number };
  luxAdd: number;
  width: string;
  poolX: number;
  poolY: number;
}

const ROOM_DEVICES: RoomDevice[] = [
  {
    id: 'desk',
    name: 'Architectural Desk Lamp',
    location: 'East timber console',
    color: '#F59E0B',
    rgb: { r: 245, g: 158, b: 11 },
    luxAdd: 185,
    width: '82%',
    poolX: 0.78,
    poolY: 0.72,
  },
  {
    id: 'window',
    name: 'Skylight Diffuser',
    location: 'North clerestory',
    color: '#38BDF8',
    rgb: { r: 56, g: 189, b: 248 },
    luxAdd: 210,
    width: '66%',
    poolX: 0.22,
    poolY: 0.64,
  },
  {
    id: 'ambient',
    name: 'Plaster Wall Uplight',
    location: 'Gallery cove',
    color: '#34D399',
    rgb: { r: 52, g: 211, b: 153 },
    luxAdd: 115,
    width: '54%',
    poolX: 0.52,
    poolY: 0.88,
  },
];

const ROOM_SCENES = [
  { label: 'Sunlit Day', value: 0 },
  { label: 'Gallery Gray', value: 0.5 },
  { label: 'Nocturnal Night', value: 1 },
];

interface DustMote {
  x: number;
  y: number;
  r: number;
  speed: number;
  phase: number;
}

const DUST_MOTES: DustMote[] = Array.from({ length: 28 }, (_, i) => {
  const a = Math.sin(i * 113.1 + 17.3) * 43758.5453;
  const b = Math.sin(i * 227.7 + 41.9) * 43758.5453;
  return {
    x: 0.14 + (a - Math.floor(a)) * 0.72,
    y: 0.16 + (b - Math.floor(b)) * 0.68,
    r: 0.85 + (i % 3) * 0.48,
    speed: 0.3 + (i % 4) * 0.16,
    phase: i * 1.37,
  };
});

// Stars visible exclusively through the recessed architectural clerestory skylight pane at Night
const SKYLIGHT_STARS = Array.from({ length: 42 }, (_, i) => {
  const sx = Math.sin(i * 157.3 + 11.7) * 43758.5453;
  const sy = Math.sin(i * 313.9 + 53.1) * 43758.5453;
  return {
    nx: 0.04 + (sx - Math.floor(sx)) * 0.92,
    ny: 0.14 + (sy - Math.floor(sy)) * 0.72,
    r: 0.65 + (i % 3) * 0.42,
    phase: i * 0.91,
  };
});

export const KnobLampMode: React.FC<ModeProps> = ({
  targetPhi,
  themeVersion = 0,
  onChangeTarget,
  soundEnabled,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const lightCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const trackRef = useRef<HTMLButtonElement | null>(null);
  const knobRef = useRef<HTMLDivElement | null>(null);
  const knobCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const pctRef = useRef<HTMLSpanElement | null>(null);
  const sceneCaptionRef = useRef<HTMLSpanElement | null>(null);
  const luxRef = useRef<HTMLParagraphElement | null>(null);
  const kelvinRef = useRef<HTMLParagraphElement | null>(null);
  const azimuthRef = useRef<HTMLSpanElement | null>(null);
  const cardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const barRefs = useRef<Array<HTMLDivElement | null>>([]);
  const sparkRefs = useRef<Array<SVGPathElement | null>>([]);

  const [selectedHour, setSelectedHour] = useState<number>(12);
  const [activeDevices, setActiveDevices] = useState<Record<string, boolean>>({
    desk: true,
    window: true,
    ambient: true,
  });

  const activeDevicesRef = useRef(activeDevices);
  useEffect(() => {
    activeDevicesRef.current = activeDevices;
  }, [activeDevices]);

  const targetRef = useRef(targetPhi);
  useEffect(() => {
    targetRef.current = targetPhi;
  }, [targetPhi, themeVersion]);

  const springRef = useRef({ value: targetPhi, velocity: 0 });
  const isDraggingRef = useRef(false);
  const dragMovedRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragStartPhiRef = useRef(targetPhi);
  const dragVelRef = useRef(0);
  const lastDragPhiRef = useRef(targetPhi);
  const lastDragTimeRef = useRef(0);
  const lastPointerCommitRef = useRef(0);

  const TRACK_W = 300;
  const TRACK_H = 74;
  const KNOB = 62;
  const PAD = 6;
  const TRAVEL = TRACK_W - KNOB - PAD * 2;

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;
    let lastDocPhi = -1;
    let lastDomKey = '';
    let lastAmbientDraw = 0;

    // Normalized card center coordinates in stage space for directional lighting
    const cardCoords: Array<[number, number]> = [
      [-0.64, -0.02], // Daylight
      [0.0, -0.02],   // Lux at desk
      [0.64, -0.02],  // Colour temp
      [-0.34, 0.58],  // Light over a day
      [0.54, 0.58],   // In the room
    ];

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.04, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const elapsed = Math.max(0, (now - startTime) / 1000);

      if (!isDraggingRef.current) {
        springRef.current = stepSpring(springRef.current, targetRef.current, dt, DEFAULT_SWITCH_SPRING);
      }

      const phi = clamp(springRef.current.value, 0, 1);
      const smooth = smootherstep(phi);
      const vel = springRef.current.velocity;
      const grayWeight = Math.pow(Math.sin(phi * Math.PI), 2);
      const dayWeight = clamp(1 - phi * 2.1, 0, 1);
      const nightWeight = clamp((phi - 0.52) * 2.1, 0, 1);
      const lampStrength = lerp(1, 0.34, smooth);

      if (Math.abs(phi - lastDocPhi) > 0.0012) {
        lastDocPhi = phi;
        const tokens = applyAtmosphereCssVars(document.documentElement, phi, true);
        if (document.documentElement.classList.contains('dark') !== tokens.isDark) {
          document.documentElement.classList.toggle('dark', tokens.isDark);
        }
      }

      const devs = activeDevicesRef.current;
      let fixtureLux = 0;
      for (let i = 0; i < ROOM_DEVICES.length; i++) {
        if (devs[ROOM_DEVICES[i].id]) fixtureLux += ROOM_DEVICES[i].luxAdd;
      }

      // 3-regime luminaire colour: Warm Solar Amber (Day) -> Soft Champagne Platinum (Gray) -> Cool Lunar Sapphire (Night)
      const lampRgb =
        phi <= 0.5
          ? lerpRgb({ r: 255, g: 186, b: 74 }, { r: 238, g: 214, b: 170 }, smootherstep(phi * 2))
          : lerpRgb({ r: 238, g: 214, b: 170 }, { r: 132, g: 176, b: 255 }, smootherstep((phi - 0.5) * 2));
      const lampMid =
        phi <= 0.5
          ? lerpRgb({ r: 255, g: 222, b: 146 }, { r: 244, g: 232, b: 206 }, smootherstep(phi * 2))
          : lerpRgb({ r: 244, g: 232, b: 206 }, { r: 172, g: 206, b: 255 }, smootherstep((phi - 0.5) * 2));
      const lampCore = lerpRgb({ r: 255, g: 252, b: 236 }, { r: 226, g: 240, b: 255 }, smooth);
      const lampCss = rgbToCss(lampRgb);

      const domKey = `${phi.toFixed(3)}|${fixtureLux}`;
      if (domKey !== lastDomKey) {
        lastDomKey = domKey;

        const knobX = lerp(PAD + TRAVEL, PAD, phi);
        if (knobRef.current) {
          knobRef.current.style.transform = `translate3d(${knobX.toFixed(2)}px, ${PAD}px, 0)`;
          knobRef.current.style.background = `radial-gradient(circle at 38% 30%, #FFFFFF 0%, ${rgbToCss(lampCore)} 46%, ${lampCss} 100%)`;
          knobRef.current.style.boxShadow = [
            `0 0 30px ${rgbToCss(lampRgb, lerp(0.76, 0.68, smooth))}`,
            `0 0 11px ${rgbToCss(lampCore, 0.88)}`,
            `0 10px 22px rgba(0,0,0,${lerp(0.22, 0.58, smooth).toFixed(2)})`,
            `inset 0 1px 1px rgba(255,255,255,0.95)`,
          ].join(', ');
        }

        const lampNormX = lerp(0.32, -0.32, phi);
        const lampNormY = -0.74;

        if (pctRef.current) {
          pctRef.current.textContent = `${Math.round(lerp(100, 16, smooth))}%`;
        }
        if (sceneCaptionRef.current) {
          sceneCaptionRef.current.textContent =
            phi < 0.28
              ? 'SUNLIT ATELIER · 5,600 K NATURAL DAYLIGHT'
              : phi < 0.72
                ? 'OVERCAST GALLERY · 4,400 K ARCHITECTURAL SLATE'
                : 'NOCTURNAL STUDIO · MOONLIT CHIAROSCURO';
        }
        if (luxRef.current) {
          const baseLux = lerp(480, 52, smooth);
          luxRef.current.textContent = `${Math.round(baseLux + fixtureLux * lerp(0.7, 0.32, smooth))}`;
        }
        if (kelvinRef.current) {
          kelvinRef.current.textContent = `${Math.round(lerp(2800, 7600, smooth) / 100) * 100} K`;
        }
        if (azimuthRef.current) {
          const angle = Math.round(lerp(28, -28, phi));
          azimuthRef.current.textContent = `${angle > 0 ? `+${angle}` : angle}°`;
        }

        if (trackRef.current) {
          const tTop =
            phi <= 0.5
              ? rgbToCss(lerpRgb({ r: 204, g: 199, b: 190 }, { r: 44, g: 49, b: 59 }, smootherstep(phi * 2)))
              : rgbToCss(lerpRgb({ r: 44, g: 49, b: 59 }, { r: 10, g: 13, b: 23 }, smootherstep((phi - 0.5) * 2)));
          const tBot =
            phi <= 0.5
              ? rgbToCss(lerpRgb({ r: 226, g: 222, b: 215 }, { r: 60, g: 66, b: 78 }, smootherstep(phi * 2)))
              : rgbToCss(lerpRgb({ r: 60, g: 66, b: 78 }, { r: 17, g: 21, b: 35 }, smootherstep((phi - 0.5) * 2)));
          trackRef.current.style.background = `linear-gradient(180deg, ${tTop} 0%, ${tBot} 100%)`;
          trackRef.current.style.boxShadow = `inset 0 5px 14px rgba(0,0,0,${lerp(0.18, 0.84, smooth).toFixed(2)}), 0 1px 0 rgba(255,255,255,${lerp(0.85, 0.16, smooth).toFixed(2)})`;
        }

        // Physically calibrated directional specular sheen + 3-regime sculpted surfaces (Alabaster -> Platinum Slate -> Deep Obsidian)
        for (let i = 0; i < cardCoords.length; i++) {
          const el = cardRefs.current[i];
          if (!el) continue;
          const [cx, cy] = cardCoords[i];
          const sh = computeCardShadowFromLight(cx, cy, lampNormX, lampNormY, lampStrength);

          const litBoost = sh.proximity * lerp(10, 15, smooth);
          const dayTop = {
            r: clamp(253 + litBoost * 0.4, 0, 255),
            g: clamp(250 + litBoost * 0.35, 0, 255),
            b: clamp(244 + litBoost * 0.2, 0, 255),
          };
          const grayTop = {
            r: clamp(78 + litBoost * 0.75, 0, 255),
            g: clamp(84 + litBoost * 0.78, 0, 255),
            b: clamp(97 + litBoost * 0.82, 0, 255),
          };
          const nightTop = {
            r: clamp(17 + litBoost * 0.9, 0, 255),
            g: clamp(21 + litBoost * 1.05, 0, 255),
            b: clamp(34 + litBoost * 1.45, 0, 255),
          };

          const bgTopRgb =
            phi <= 0.5
              ? lerpRgb(dayTop, grayTop, smootherstep(phi * 2))
              : lerpRgb(grayTop, nightTop, smootherstep((phi - 0.5) * 2));
          const bgBotRgb =
            phi <= 0.5
              ? lerpRgb({ r: 242, g: 238, b: 231 }, { r: 62, g: 68, b: 80 }, smootherstep(phi * 2))
              : lerpRgb({ r: 62, g: 68, b: 80 }, { r: 10, g: 13, b: 22 }, smootherstep((phi - 0.5) * 2));

          const shadowAlpha = lerp(0.12, 0.66, smooth).toFixed(2);
          const contactAlpha = lerp(0.06, 0.42, smooth).toFixed(2);
          const rimAlpha = clamp(lerp(0.76, 0.48, smooth) * sh.proximity + grayWeight * 0.12, 0.14, 0.88).toFixed(2);

          el.style.background = `linear-gradient(${Math.round(sh.highlightAngleDeg + 180)}deg, ${rgbToCss(bgTopRgb)} 0%, ${rgbToCss(bgBotRgb)} 100%)`;
          el.style.boxShadow = [
            `${(sh.offsetX * 0.32).toFixed(1)}px ${(sh.offsetY * 0.32).toFixed(1)}px 10px rgba(0,0,0,${contactAlpha})`,
            `${(sh.offsetX * 1.15).toFixed(1)}px ${(sh.offsetY * 1.15).toFixed(1)}px ${(sh.blur * 1.35).toFixed(0)}px rgba(0,0,0,${shadowAlpha})`,
            `inset ${(-sh.offsetX * 0.14).toFixed(1)}px 1.5px 0 ${rgbToCss(lampMid, parseFloat(rimAlpha))}`,
          ].join(', ');
        }

        const barTop =
          phi <= 0.5
            ? rgbToCss(lerpRgb({ r: 218, g: 138, b: 36 }, { r: 238, g: 196, b: 120 }, smootherstep(phi * 2)))
            : rgbToCss(lerpRgb({ r: 238, g: 196, b: 120 }, { r: 132, g: 174, b: 255 }, smootherstep((phi - 0.5) * 2)));
        const barBot =
          phi <= 0.5
            ? rgbToCss(lerpRgb({ r: 245, g: 220, b: 174 }, { r: 102, g: 112, b: 132 }, smootherstep(phi * 2)))
            : rgbToCss(lerpRgb({ r: 102, g: 112, b: 132 }, { r: 38, g: 52, b: 114 }, smootherstep((phi - 0.5) * 2)));
        for (let b = 0; b < barRefs.current.length; b++) {
          const bar = barRefs.current[b];
          if (bar) {
            bar.style.background = `linear-gradient(180deg, ${barTop} 0%, ${barBot} 100%)`;
          }
        }

        const sparkStroke =
          phi <= 0.5
            ? rgbToCss(lerpRgb({ r: 216, g: 132, b: 28 }, { r: 242, g: 204, b: 128 }, smootherstep(phi * 2)))
            : rgbToCss(lerpRgb({ r: 242, g: 204, b: 128 }, { r: 134, g: 178, b: 255 }, smootherstep((phi - 0.5) * 2)));
        for (let s = 0; s < sparkRefs.current.length; s++) {
          const p = sparkRefs.current[s];
          if (p) p.setAttribute('stroke', sparkStroke);
        }
      }

      const isMoving =
        isDraggingRef.current ||
        Math.abs(vel) > 0.002 ||
        Math.abs(phi - targetRef.current) > 0.002;
      const shouldDrawAmbient = isMoving || now - lastAmbientDraw >= 46 || lastAmbientDraw === 0;

      const lCanvas = lightCanvasRef.current;
      const stage = stageRef.current;
      if (lCanvas && stage && shouldDrawAmbient) {
        lastAmbientDraw = now;
        const sw = stage.clientWidth || 960;
        const sh = stage.clientHeight || 600;
        const scale = 0.65;
        const bw = Math.max(1, Math.round(sw * scale));
        const bh = Math.max(1, Math.round(sh * scale));
        if (lCanvas.width !== bw || lCanvas.height !== bh) {
          lCanvas.width = bw;
          lCanvas.height = bh;
        }
        const ctx = lCanvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(scale, 0, 0, scale, 0, 0);
          ctx.clearRect(0, 0, sw, sh);

          // 1. 3-Regime Architectural Wall Backdrop (Sunlit Warm Plaster -> Gallery Slate -> Deep Nocturnal Obsidian)
          const wallTop =
            phi <= 0.5
              ? lerpRgb({ r: 248, g: 244, b: 235 }, { r: 62, g: 68, b: 80 }, smootherstep(phi * 2))
              : lerpRgb({ r: 62, g: 68, b: 80 }, { r: 9, g: 12, b: 22 }, smootherstep((phi - 0.5) * 2));
          const wallMid =
            phi <= 0.5
              ? lerpRgb({ r: 239, g: 235, b: 226 }, { r: 50, g: 55, b: 66 }, smootherstep(phi * 2))
              : lerpRgb({ r: 50, g: 55, b: 66 }, { r: 7, g: 10, b: 18 }, smootherstep((phi - 0.5) * 2));
          const wallBot =
            phi <= 0.5
              ? lerpRgb({ r: 231, g: 227, b: 218 }, { r: 42, g: 46, b: 56 }, smootherstep(phi * 2))
              : lerpRgb({ r: 42, g: 46, b: 56 }, { r: 5, g: 7, b: 13 }, smootherstep((phi - 0.5) * 2));

          const wallGrad = ctx.createLinearGradient(0, 0, 0, sh);
          wallGrad.addColorStop(0, rgbToCss(wallTop));
          wallGrad.addColorStop(0.55, rgbToCss(wallMid));
          wallGrad.addColorStop(1, rgbToCss(wallBot));
          ctx.fillStyle = wallGrad;
          ctx.fillRect(0, 0, sw, sh);

          // 2. Recessed Clerestory Architectural Skylight Strip along Top Edge!
          //    - Day: crisp sunlit warm-sky daylight pane casting a gentle sunlit wash into the atelier
          //    - Gray: overcast silver-mist gallery glass skylight
          //    - Night: deep midnight indigo sky pane with twinkling stars & delicate crescent moon!
          const skyH = 44;
          const skyGrad = ctx.createLinearGradient(0, 0, 0, skyH);
          const skyTopRgb =
            phi <= 0.5
              ? lerpRgb({ r: 220, g: 238, b: 255 }, { r: 92, g: 102, b: 120 }, smootherstep(phi * 2))
              : lerpRgb({ r: 92, g: 102, b: 120 }, { r: 6, g: 10, b: 26 }, smootherstep((phi - 0.5) * 2));
          const skyBotRgb =
            phi <= 0.5
              ? lerpRgb({ r: 255, g: 244, b: 214 }, { r: 74, g: 82, b: 96 }, smootherstep(phi * 2))
              : lerpRgb({ r: 74, g: 82, b: 96 }, { r: 15, g: 22, b: 48 }, smootherstep((phi - 0.5) * 2));
          skyGrad.addColorStop(0, rgbToCss(skyTopRgb, lerp(0.85, 0.96, smooth)));
          skyGrad.addColorStop(1, rgbToCss(skyBotRgb, lerp(0.55, 0.85, smooth)));
          ctx.fillStyle = skyGrad;
          ctx.fillRect(0, 0, sw, skyH);

          // Subtle architectural window mullions across the clerestory glass
          ctx.strokeStyle = rgbToCss(lerpRgb({ r: 168, g: 156, b: 140 }, { r: 148, g: 172, b: 228 }, smooth), 0.16);
          ctx.lineWidth = 1;
          for (let m = 1; m <= 5; m++) {
            const mx = (sw / 6) * m;
            ctx.beginPath();
            ctx.moveTo(mx, 0);
            ctx.lineTo(mx, skyH);
            ctx.stroke();
          }
          // Crisp sill line under clerestory strip
          ctx.strokeStyle = rgbToCss(lerpRgb({ r: 255, g: 246, b: 220 }, { r: 148, g: 184, b: 255 }, smooth), lerp(0.65, 0.24, smooth));
          ctx.beginPath();
          ctx.moveTo(0, skyH);
          ctx.lineTo(sw, skyH);
          ctx.stroke();

          // DAYLIGHT SPECIAL: Soft warm sunlit clerestory bloom + diagonal afternoon window sun-wash on the atelier wall
          if (dayWeight > 0.02) {
            ctx.save();
            // Bright upper-right solar sky glow through the north-east skylight
            const sunSkyX = sw * 0.78;
            const sunSkyG = ctx.createRadialGradient(sunSkyX, 14, 4, sunSkyX, 14, sw * 0.44);
            sunSkyG.addColorStop(0, `rgba(255, 250, 224, ${(dayWeight * 0.82).toFixed(3)})`);
            sunSkyG.addColorStop(0.32, `rgba(255, 226, 152, ${(dayWeight * 0.34).toFixed(3)})`);
            sunSkyG.addColorStop(1, 'rgba(255, 220, 140, 0)');
            ctx.fillStyle = sunSkyG;
            ctx.fillRect(0, 0, sw, sh * 0.65);

            // Soft feathered diagonal architectural sun-patch falling across the studio wall (pure blurred gradient, zero harsh edges!)
            ctx.translate(sw * 0.64, sh * 0.32);
            ctx.rotate(-0.34);
            ctx.scale(1.55, 0.56);
            const patchR = sw * 0.36;
            const patchGrad = ctx.createRadialGradient(0, 0, 8, 0, 0, patchR);
            patchGrad.addColorStop(0, `rgba(255, 248, 220, ${(dayWeight * 0.38).toFixed(3)})`);
            patchGrad.addColorStop(0.45, `rgba(255, 232, 174, ${(dayWeight * 0.16).toFixed(3)})`);
            patchGrad.addColorStop(1, 'rgba(255, 224, 154, 0)');
            ctx.fillStyle = patchGrad;
            ctx.beginPath();
            ctx.arc(0, 0, patchR, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          // NIGHT SPECIAL: Twinkling stars + miniature crescent moon visible through the recessed clerestory skylight!
          if (nightWeight > 0.02) {
            ctx.save();
            for (let i = 0; i < SKYLIGHT_STARS.length; i++) {
              const st = SKYLIGHT_STARS[i];
              const sx = st.nx * sw;
              const sy = st.ny * skyH;
              const twinkle = 0.42 + 0.58 * Math.sin(elapsed * 2.1 + st.phase);
              ctx.fillStyle = `rgba(228, 240, 255, ${(nightWeight * twinkle * 0.9).toFixed(3)})`;
              ctx.beginPath();
              ctx.arc(sx, sy, Math.max(0.55, st.r), 0, Math.PI * 2);
              ctx.fill();
            }

            // Crisp geometric luminous silver-white crescent moon in the upper-left clerestory pane
            const moonX = sw * 0.12;
            const moonY = skyH * 0.48;
            const moonGlow = ctx.createRadialGradient(moonX, moonY, 1, moonX, moonY, 34);
            moonGlow.addColorStop(0, `rgba(216, 234, 255, ${(nightWeight * 0.44).toFixed(3)})`);
            moonGlow.addColorStop(0.5, `rgba(148, 186, 255, ${(nightWeight * 0.14).toFixed(3)})`);
            moonGlow.addColorStop(1, 'rgba(130, 172, 255, 0)');
            ctx.fillStyle = moonGlow;
            ctx.beginPath();
            ctx.arc(moonX, moonY, 34, 0, Math.PI * 2);
            ctx.fill();

            ctx.save();
            ctx.translate(moonX, moonY);
            ctx.rotate(-0.35);
            ctx.fillStyle = `rgba(244, 249, 255, ${(nightWeight * 0.96).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(0, 0, 7.6, -Math.PI * 0.42, Math.PI * 0.42, true);
            ctx.quadraticCurveTo(-2.4, 0, Math.cos(-Math.PI * 0.42) * 7.6, Math.sin(-Math.PI * 0.42) * 7.6);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
            ctx.restore();
          }

          const originX = sw / 2 + lerp(TRAVEL / 2, -TRAVEL / 2, phi);
          const originY = 82;
          const breathe = 1 + Math.sin(elapsed * 0.9) * 0.025;

          // 3. Wide Velvety Inverse-Square Room Wash (pure smooth Gaussian falloff)
          ctx.save();
          ctx.translate(originX, originY + 34);
          ctx.scale(1.22, 0.92);
          const wideR = Math.max(sw, sh) * 0.72 * breathe;
          const wideWash = ctx.createRadialGradient(0, 0, 12, 0, 0, wideR);
          wideWash.addColorStop(0, rgbToCss(lampCore, lerp(0.54, 0.28, smooth)));
          wideWash.addColorStop(0.18, rgbToCss(lampMid, lerp(0.32, 0.22, smooth)));
          wideWash.addColorStop(0.44, rgbToCss(lampRgb, lerp(0.14, 0.12, smooth)));
          wideWash.addColorStop(0.74, rgbToCss(lampRgb, lerp(0.04, 0.045, smooth)));
          wideWash.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = wideWash;
          ctx.beginPath();
          ctx.arc(0, 0, wideR, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          // 4. Soft Downward Elliptical Pendant Throw Pool
          ctx.save();
          ctx.globalCompositeOperation = smooth > 0.45 ? 'screen' : 'source-over';
          ctx.translate(originX, originY + sh * 0.28);
          ctx.scale(0.88, 1.38);
          const throwR = sh * 0.48 * breathe;
          const throwGrad = ctx.createRadialGradient(0, -sh * 0.14, 6, 0, 0, throwR);
          throwGrad.addColorStop(0, rgbToCss(lampCore, lerp(0.42, 0.36, smooth)));
          throwGrad.addColorStop(0.28, rgbToCss(lampMid, lerp(0.18, 0.16, smooth)));
          throwGrad.addColorStop(0.62, rgbToCss(lampRgb, lerp(0.07, 0.06, smooth)));
          throwGrad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = throwGrad;
          ctx.beginPath();
          ctx.arc(0, 0, throwR, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          // 5. Focused Overhead Filament Halo
          const haloR = 148 * breathe;
          const haloGrad = ctx.createRadialGradient(originX, originY, 4, originX, originY, haloR);
          haloGrad.addColorStop(0, rgbToCss(lampCore, lerp(0.76, 0.6, smooth)));
          haloGrad.addColorStop(0.32, rgbToCss(lampRgb, lerp(0.28, 0.24, smooth)));
          haloGrad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = haloGrad;
          ctx.beginPath();
          ctx.arc(originX, originY, haloR, 0, Math.PI * 2);
          ctx.fill();

          // 6. Active Room Fixture Bounce Light (intensifies into cozy late-night warm desk lamp amber pool at Night!)
          for (let d = 0; d < ROOM_DEVICES.length; d++) {
            const dev = ROOM_DEVICES[d];
            if (!devs[dev.id]) continue;
            const px = dev.poolX * sw;
            const py = dev.poolY * sh;
            const isNightDesk = dev.id === 'desk' && nightWeight > 0.05;
            const poolRadius = isNightDesk ? 310 : 240;
            const fGrad = ctx.createRadialGradient(px, py, 8, px, py, poolRadius);
            const boost = isNightDesk ? 0.28 * nightWeight : 0;
            fGrad.addColorStop(0, rgbToCss(dev.rgb, lerp(0.07, 0.16, smooth) + boost));
            fGrad.addColorStop(0.48, rgbToCss(dev.rgb, lerp(0.03, 0.065, smooth) + boost * 0.45));
            fGrad.addColorStop(1, rgbToCss(dev.rgb, 0));
            ctx.fillStyle = fGrad;
            ctx.beginPath();
            ctx.arc(px, py, poolRadius, 0, Math.PI * 2);
            ctx.fill();
          }

          // 7. Drifting Atmospheric Micro-Motes catching the overhead luminaire & skylight
          for (let m = 0; m < DUST_MOTES.length; m++) {
            const dm = DUST_MOTES[m];
            const mx = dm.x * sw + Math.sin(elapsed * dm.speed + dm.phase) * 16;
            const my = ((dm.y + elapsed * 0.008 * dm.speed) % 0.82) * sh + 56;
            const dx = (mx - originX) / (sw * 0.36);
            const dy = (my - (originY + sh * 0.24)) / (sh * 0.44);
            const falloff = Math.exp(-(dx * dx + dy * dy) * 1.4);
            if (falloff > 0.1) {
              const twinkle = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(elapsed * 1.8 + dm.phase));
              const alpha = falloff * twinkle * lerp(0.36, 0.64, smooth);
              ctx.fillStyle = rgbToCss(lampCore, alpha);
              ctx.beginPath();
              ctx.arc(mx, my, Math.max(0.6, dm.r), 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }

      // Render glowing Sun/Moon dot-matrix filament inside the lamp bulb knob
      const kCanvas = knobCanvasRef.current;
      if (kCanvas && shouldDrawAmbient) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetS = Math.round(KNOB * dpr);
        if (kCanvas.width !== targetS || kCanvas.height !== targetS) {
          kCanvas.width = targetS;
          kCanvas.height = targetS;
        }
        const ctx = kCanvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, KNOB, KNOB);

          const samples = evaluateParticleField('sun', 'moon', phi, vel, elapsed, {
            enableCurlTurbulence: true,
            enableLivingIdle: true,
          });

          const c = KNOB / 2;
          const sc = KNOB * 0.34;
          const dotRgb = lerpRgb({ r: 34, g: 24, b: 12 }, { r: 16, g: 24, b: 54 }, smooth);
          for (let i = 0; i < samples.length; i++) {
            const s = samples[i];
            ctx.beginPath();
            ctx.arc(c + s.x * sc, c + s.y * sc, Math.max(0.5, 1.35 * s.size), 0, Math.PI * 2);
            ctx.fillStyle = rgbToCss(dotRgb, clamp(s.luminance, 0.4, 1));
            ctx.fill();
          }
        }
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [TRAVEL]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (soundEnabled) acousticEngine.playPressDown();
    isDraggingRef.current = true;
    dragMovedRef.current = false;
    dragStartXRef.current = e.clientX;
    dragStartPhiRef.current = springRef.current.value;
    lastDragPhiRef.current = springRef.current.value;
    lastDragTimeRef.current = performance.now();
    dragVelRef.current = 0;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!isDraggingRef.current) return;
    const dx = e.clientX - dragStartXRef.current;
    if (Math.abs(dx) > 4) dragMovedRef.current = true;
    const nextPhi = clamp(dragStartPhiRef.current - dx / TRAVEL, 0, 1);
    const now = performance.now();
    const dt = Math.max(0.004, (now - lastDragTimeRef.current) / 1000);
    dragVelRef.current = (nextPhi - lastDragPhiRef.current) / dt;
    lastDragPhiRef.current = nextPhi;
    lastDragTimeRef.current = now;
    springRef.current = { value: nextPhi, velocity: dragVelRef.current * 0.35 };
  };

  const finishDrag = (cancelled: boolean) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    if (cancelled) return;
    const nextTarget = dragMovedRef.current
      ? resolveSnapTarget(springRef.current.value, dragVelRef.current, 3)
      : targetPhi < 0.3
        ? 0.5
        : targetPhi < 0.8
          ? 1
          : 0;
    if (soundEnabled) acousticEngine.playDetent(nextTarget >= 0.5);
    lastPointerCommitRef.current = performance.now();
    onChangeTarget(nextTarget);
  };

  const handleClick = () => {
    if (shouldSuppressSyntheticClick(lastPointerCommitRef.current, performance.now())) {
      return;
    }
    const next = targetPhi < 0.3 ? 0.5 : targetPhi < 0.8 ? 1 : 0;
    if (soundEnabled) acousticEngine.playDetent(next >= 0.5);
    onChangeTarget(next);
  };

  const selectedHourLux = Math.round(HOURLY_LUMENS[selectedHour] * 940);

  return (
    <div
      ref={stageRef}
      className="relative min-h-[600px] w-full overflow-hidden rounded-3xl border atmo-border px-6 pb-7 pt-14 sm:px-8"
    >
      {/* Pure Soft Gaussian Architectural Photometric Wash + Living Clerestory Skylight (Sunlit Day / Gallery Gray / Starry Night) */}
      <canvas
        ref={lightCanvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
      />

      {/* Quiet Architectural Clerestory Scene Caption */}
      <div className="pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center">
        <span
          ref={sceneCaptionRef}
          className="font-mono-tabular text-[10px] font-medium tracking-[0.2em] uppercase text-stone-700/80 dark:text-slate-200/85"
        >
          SUNLIT ATELIER · 5,600 K NATURAL DAYLIGHT
        </span>
      </div>

      <div className="relative z-10 mx-auto max-w-[1040px]">
        {/* Recessed Ceiling Lamp Track Assembly */}
        <div className="flex flex-wrap items-center justify-center gap-4 pb-6 pt-1 sm:gap-6">
          <div className="text-right">
            <p className="font-mono-tabular atmo-fg-muted text-[11px] tracking-[0.16em]">
              OVERHEAD RAIL
            </p>
            <p className="font-mono-tabular atmo-fg-secondary text-xs">
              Azimuth <span ref={azimuthRef}>+28°</span>
            </p>
          </div>

          <button
            ref={trackRef}
            type="button"
            role="switch"
            aria-checked={targetPhi >= 0.5}
            aria-label="Slide overhead luminaire switch through Sunlit Day, Gallery Gray, and Nocturnal Night"
            data-testid="knob-lamp-switch"
            onClick={handleClick}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={() => finishDrag(false)}
            onPointerCancel={() => finishDrag(true)}
            style={{ width: TRACK_W, height: TRACK_H, borderRadius: 24 }}
            className="relative select-none touch-none cursor-grab active:cursor-grabbing border border-black/10 dark:border-white/15 outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          >
            {/* Calibration ticks inside the recessed dimmer rail */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-7 top-1/2 flex -translate-y-1/2 justify-between opacity-25"
            >
              {Array.from({ length: 13 }).map((_, idx) => (
                <span key={idx} className="h-2 w-px bg-current" />
              ))}
            </span>

            <div
              ref={knobRef}
              aria-hidden="true"
              style={{
                width: KNOB,
                height: KNOB,
                borderRadius: 19,
                transform: `translate3d(${lerp(PAD + TRAVEL, PAD, targetPhi)}px, ${PAD}px, 0)`,
                willChange: 'transform',
              }}
              className="pointer-events-none absolute top-0 left-0 flex items-center justify-center border border-white/75"
            >
              <canvas
                ref={knobCanvasRef}
                style={{ width: KNOB, height: KNOB }}
                className="block h-full w-full"
              />
            </div>
          </button>

          <div className="w-20">
            <p className="font-mono-tabular atmo-fg-muted text-[11px] tracking-[0.14em]">
              OUTPUT
            </p>
            <span
              ref={pctRef}
              className="font-mono-tabular atmo-fg text-sm font-semibold"
            >
              100%
            </span>
          </div>
        </div>

        {/* 3-Stop Room Lighting Scene Presets */}
        <div className="mb-6 flex justify-center">
          <div
            role="group"
            aria-label="Room lighting atmosphere"
            className="atmo-control-track inline-flex items-center gap-1 rounded-xl border p-1 backdrop-blur-sm"
          >
            {ROOM_SCENES.map((scene) => {
              const active = Math.abs(targetPhi - scene.value) < 0.14;
              return (
                <button
                  key={scene.label}
                  type="button"
                  onClick={() => {
                    if (soundEnabled) acousticEngine.playDetent(scene.value >= 0.5);
                    onChangeTarget(scene.value);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-opacity ${
                    active ? 'atmo-btn-active' : 'atmo-fg-secondary opacity-80 hover:opacity-100'
                  }`}
                >
                  {scene.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Top 3 Physically-Lit Telemetry Cards */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {[
            {
              label: 'Daylight window',
              value: '11.4 h',
              ref: null,
              path: 'M 0 34 Q 30 20, 60 26 T 120 14 T 180 24 T 240 12',
            },
            {
              label: 'Lux at desk',
              value: '752',
              ref: luxRef,
              path: 'M 0 30 Q 35 10, 70 18 T 140 26 T 200 14 T 240 20',
            },
            {
              label: 'Colour temp',
              value: '2,800 K',
              ref: kelvinRef,
              path: 'M 0 26 Q 40 34, 80 18 T 150 24 T 200 14 T 240 18',
            },
          ].map((card, idx) => (
            <div
              key={card.label}
              ref={(el) => {
                cardRefs.current[idx] = el;
              }}
              className="atmo-border rounded-2xl border p-5"
            >
              <p className="atmo-fg-muted text-xs font-medium">{card.label}</p>
              <p
                ref={card.ref}
                className="font-mono-tabular atmo-fg mt-1.5 text-2xl font-semibold tracking-tight"
              >
                {card.value}
              </p>
              <svg viewBox="0 0 240 42" className="mt-4 h-10 w-full overflow-visible" aria-hidden="true">
                <path
                  ref={(el) => {
                    sparkRefs.current[idx] = el;
                  }}
                  d={card.path}
                  fill="none"
                  stroke="#DA861C"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              </svg>
            </div>
          ))}
        </div>

        {/* Bottom 2 Interactive Architectural Studio Cards */}
        <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div
            ref={(el) => {
              cardRefs.current[3] = el;
            }}
            className="atmo-border rounded-2xl border p-6 lg:col-span-7"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h3 className="atmo-fg text-base font-semibold">Light over a day</h3>
                <p className="atmo-fg-muted mt-0.5 text-xs">Click any hour to inspect illuminance</p>
              </div>
              <span className="font-mono-tabular atmo-accent-text text-xs font-medium">
                {String(selectedHour).padStart(2, '0')}:00 · {selectedHourLux} lm
              </span>
            </div>

            <div className="mt-6 flex h-44 items-end gap-1.5 sm:gap-2">
              {HOURLY_LUMENS.map((v, i) => {
                const isSelected = i === selectedHour;
                return (
                  <button
                    key={i}
                    type="button"
                    aria-label={`Inspect ${i}:00 illuminance`}
                    onClick={() => setSelectedHour(i)}
                    onMouseEnter={() => setSelectedHour(i)}
                    className="group flex h-full flex-1 items-end focus:outline-none"
                  >
                    <div
                      ref={(el) => {
                        barRefs.current[i] = el;
                      }}
                      style={{ height: `${Math.round(v * 100)}%` }}
                      className={`w-full rounded-t-md transition-opacity ${
                        isSelected ? 'opacity-100 ring-1 ring-white/70' : 'opacity-78 group-hover:opacity-100'
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            <div className="font-mono-tabular atmo-fg-muted mt-3 flex justify-between text-[11px]">
              <span>00</span>
              <span>06</span>
              <span>12</span>
              <span>18</span>
              <span>24</span>
            </div>
          </div>

          <div
            ref={(el) => {
              cardRefs.current[4] = el;
            }}
            className="atmo-border flex flex-col justify-between rounded-2xl border p-6 lg:col-span-5"
          >
            <div>
              <h3 className="atmo-fg text-base font-semibold">In the room</h3>
              <p className="atmo-fg-muted mt-0.5 text-xs">Toggle fixtures to cast soft ambient bounce light</p>

              <div className="mt-6 space-y-5">
                {ROOM_DEVICES.map((dev) => {
                  const isOn = activeDevices[dev.id];
                  return (
                    <button
                      key={dev.id}
                      type="button"
                      onClick={() => {
                        if (soundEnabled) acousticEngine.playPressDown();
                        setActiveDevices((prev) => ({ ...prev, [dev.id]: !prev[dev.id] }));
                      }}
                      aria-pressed={isOn}
                      className="flex w-full items-center gap-4 text-left transition-opacity hover:opacity-100"
                    >
                      <span
                        style={{
                          backgroundColor: dev.color,
                          opacity: isOn ? 1 : 0.25,
                          boxShadow: isOn ? `0 0 18px ${dev.color}88` : 'none',
                        }}
                        className="h-7 w-7 shrink-0 rounded-full transition-all"
                      />
                      <div className="flex-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="atmo-fg font-medium">{dev.name}</span>
                          <span className="font-mono-tabular atmo-fg-muted">
                            {isOn ? `+${dev.luxAdd} lm` : 'Off'}
                          </span>
                        </div>
                        <div className="atmo-control-track mt-2 h-2 w-full overflow-hidden rounded-full">
                          <div
                            style={{
                              width: isOn ? dev.width : '6%',
                              backgroundColor: isOn ? dev.color : 'var(--atmo-fg-muted)',
                            }}
                            className="h-full rounded-full opacity-85 transition-all duration-300"
                          />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <p className="atmo-fg-muted mt-6 text-xs">
              Watch the north clerestory skylight shift from sunlit afternoon glow through gallery slate into a starry midnight pane with warm desk-lamp chiaroscuro.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

"use client";

/**
 * Sunflower toggle - the engine.
 *
 * A dark mode switch whose knob is a sunflower. Switch to dark and it rolls
 * across, throws its petals, and they turn into fireflies. Switch back and
 * they fly home and bloom.
 *
 * No dependencies: one WebGL2 canvas, drawn over whatever page it sits on.
 * React users want SunflowerToggle.tsx; everyone else can call
 * createSunflower(button, options) directly.
 *
 * MIT licensed. Made by Rohan Gotwal - https://x.com/rohangotwal
 */

export interface SunflowerOptions {
  /** Height of the switch in CSS pixels. It is 2.3 times as wide. */
  size: number;
  /** Start in the dark. */
  dark?: boolean;
  /**
   * How far the petals may fly: pixels past the switch on every side,
   * "page" for the whole window, or an element whose box they should fill.
   */
  roam?: number | "page" | HTMLElement;
  /** Skip the flight and just fade, e.g. for prefers-reduced-motion. */
  still?: boolean;
  /**
   * Called on every frame the daylight changes: 1 is day, 0 is night. `x` is
   * where the flower is, in pixels from the middle of the switch, so a page
   * can drain its light towards it.
   */
  onLight?: (light: number, x: number) => void;
}

export interface Sunflower {
  /** Switch to dark (true) or light (false). Safe to call mid-flight. */
  set(dark: boolean): void;
  /** Push the flower in while a finger or the mouse is down. */
  press(down: boolean): void;
  /** Stop, and remove the canvas. */
  destroy(): void;
}

/** Width of the switch for a height of 1. */
export const ASPECT = 2.3;

/* -------------------------------------------------------------------------- */
/*  Maths                                                                     */
/* -------------------------------------------------------------------------- */

type Vec3 = [number, number, number];
type Quat = [number, number, number, number];

const TAU = Math.PI * 2;
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const rand = (a = 0, b = 1) => a + (b - a) * Math.random();
/** 0 before a, 1 after b, eased between. */
const smooth = (x: number, a = 0, b = 1) => {
  const u = clamp((x - a) / (b - a));
  return u * u * (3 - 2 * u);
};
const smoother = (u: number) => u * u * u * (u * (6 * u - 15) + 10);
/** Eases to 1, going a little past it on the way. */
const overshoot = (x: number, c: number) => {
  const u = clamp(x) - 1;
  return 1 + (c + 1) * u ** 3 + c * u ** 2;
};

const qmul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qaxis = (x: number, y: number, z: number, angle: number): Quat => {
  const s = Math.sin(angle / 2) / (Math.hypot(x, y, z) || 1);
  return [x * s, y * s, z * s, Math.cos(angle / 2)];
};
const rotate = ([x, y, z, w]: Quat, v: Vec3): Vec3 => {
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + y * tz - z * ty,
    v[1] + w * ty + z * tx - x * tz,
    v[2] + w * tz + x * ty - y * tx,
  ];
};
const normalize = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/* -------------------------------------------------------------------------- */
/*  The scene. One unit is half the height of the switch; z points at you.    */
/* -------------------------------------------------------------------------- */

/** Half the straight part of the pill, so it runs from -2.3 to 2.3. */
const HALF = ASPECT - 1;
/** Where the flower rests: +REST by day, -REST by night. */
const REST = HALF;
const HEAD_Z = 0.27;
const DISC = 0.62;
/** How far it turns while rolling across. */
const TURN = TAU * 1.25;
/** Height of the camera, for a little perspective. */
const EYE = 16;

/** Lights: a soft sun from the upper left and an open sky, a few samples each. */
const SUN = normalize([-0.5, 0.62, 0.8]);
const basis = (d: Vec3): [Vec3, Vec3, Vec3] => {
  const r = normalize(cross([0.02, 1, 0.01], d));
  return [r, cross(d, r), d];
};
const SUNS = 5;
const SKIES = 7;
const LIGHTS: [Vec3, Vec3, Vec3][] = [];
for (let i = 0; i < SUNS; i++) {
  const [r, u] = basis(SUN);
  const a = i * 2.4;
  const k = 0.15 * Math.sqrt((i + 0.5) / SUNS);
  LIGHTS.push(
    basis(
      normalize([
        SUN[0] + (r[0] * Math.cos(a) + u[0] * Math.sin(a)) * k,
        SUN[1] + (r[1] * Math.cos(a) + u[1] * Math.sin(a)) * k,
        SUN[2] + (r[2] * Math.cos(a) + u[2] * Math.sin(a)) * k,
      ]),
    ),
  );
}
for (let i = 0; i < SKIES; i++) {
  const a = i * 2.4 + 0.6;
  const k = Math.sqrt(((i + 0.5) / SKIES) * 0.9);
  LIGHTS.push(basis([k * Math.cos(a), k * Math.sin(a), Math.sqrt(1 - k * k)]));
}

/** How long, wide and curled each petal is, in three rings. */
interface Petal {
  ring: number;
  angle: number;
  length: number;
  width: number;
  root: number;
  z: number;
  pitch: number;
  twist: number;
  bend: number;
  cup: number;
  seed: number;
  /** Its turn to let go and to come home, 0 to 1 round the flower. */
  leaveOrder: number;
  homeOrder: number;
  firefly: number;
  /** Whether it goes on glowing after its first flight. */
  lit: boolean;
  blinkRate: number;

  state: "on" | "flying" | "homing";
  /** Seconds until it lets go or sets off home; -1 when neither is due. */
  wait: number;
  age: number;
  /** Time since it landed back, for the pop. */
  landed: number;
  pos: Vec3;
  vel: Vec3;
  home: Vec3;
  from: Vec3;
  trip: number;
  turned: Quat;
  axis: Vec3;
  spin: number;
  glow: number;
  body: number;
}

interface Mote {
  wait: number;
  age: number;
  alive: boolean;
  size: number;
  keep: number;
  drag: number;
  rate: number;
  seed: number;
  pos: Vec3;
  vel: Vec3;
  home: Vec3;
  from: Vec3;
  homing: number;
  trip: number;
  turn: number;
  hot: number;
  glow: number;
}

const RINGS = [
  { count: 21, length: 0.98, width: 0.128, z: 0.02, pitch: 0.15, root: 0.93, shift: 0 },
  { count: 21, length: 0.9, width: 0.12, z: 0.07, pitch: 0.23, root: 0.88, shift: 0.5 },
  { count: 13, length: 0.72, width: 0.104, z: 0.125, pitch: 0.42, root: 0.82, shift: 0.2 },
];

function makePetals(): Petal[] {
  const petals: Petal[] = [];
  RINGS.forEach((ring, r) => {
    for (let i = 0; i < ring.count; i++) {
      const angle = ((i + ring.shift + rand(-0.13, 0.13)) / ring.count) * TAU;
      const wrap = (x: number) => ((x % 1) + 1) % 1;
      petals.push({
        ring: r,
        angle,
        length: ring.length * rand(0.88, 1.09),
        width: ring.width * rand(0.92, 1.1),
        root: DISC * ring.root,
        z: ring.z,
        pitch: ring.pitch + rand(-0.05, 0.05),
        twist: rand(-0.16, 0.16),
        bend: rand(-0.42, -0.16),
        cup: rand(0.25, 0.62),
        seed: Math.random(),
        leaveOrder: wrap(angle / TAU + r * 0.31),
        homeOrder: wrap(-angle / TAU + (2 - r) * 0.05),
        firefly: rand(0.75, 1.25),
        lit: true,
        blinkRate: rand(0.32, 0.55),
        state: "on",
        wait: -1,
        age: 0,
        landed: 9,
        pos: [0, 0, 0],
        vel: [0, 0, 0],
        home: [0, 0, 1],
        from: [0, 0, 0],
        trip: 1,
        turned: [0, 0, 0, 1],
        axis: [rand(-1, 1), rand(-1, 1), rand(-0.5, 0.5)],
        spin: 0,
        glow: 0,
        body: 1,
      });
    }
  });
  return petals;
}

/** A slow, swirling breeze. */
const breeze = (p: Vec3, t: number): Vec3 => [
  Math.sin(1.31 * p[1] + 0.62 * t + 1.1) + 0.5 * Math.sin(2.7 * p[2] - 0.9 * t + 0.3) + 0.35 * Math.sin(3.9 * p[1] - 1.3 * t),
  Math.sin(1.17 * p[0] - 0.55 * t + 2.2) + 0.5 * Math.sin(2.3 * p[2] + 0.8 * t + 1.9) + 0.35 * Math.sin(4.3 * p[0] + 1.1 * t + 0.7),
  0.6 * Math.sin(1.7 * p[0] + 0.5 * t + 0.4) + 0.5 * Math.sin(1.9 * p[1] - 0.7 * t + 2.6),
];
/** One firefly blink: on quickly, off slowly. */
const blink = (t: number) => {
  const u = ((t % 1) + 1) % 1;
  return smooth(u, 0, 0.22) * (1 - smooth(u, 0.3, 0.95));
};
/** A curved way back: from p, round the head, to the target. u runs 0 to 1. */
function homeward(p: Vec3, target: Vec3, hub: Vec3, u: number, turn: number): Vec3 {
  const ease = u * u * (1.6 - 0.6 * u);
  const x = p[0] - hub[0];
  const y = p[1] - hub[1];
  const tx = target[0] - hub[0];
  const ty = target[1] - hub[1];
  const a0 = Math.atan2(y, x);
  let a1 = Math.atan2(ty, tx);
  while (a1 > a0 - turn) a1 -= TAU;
  while (a1 < a0 - turn - TAU) a1 += TAU;
  const r = mix(Math.hypot(x, y), Math.hypot(tx, ty), ease);
  const a = mix(a0, a1, u ** 1.7);
  const k = smooth(u, 0, 0.55);
  return [
    mix(p[0], hub[0] + r * Math.cos(a), k),
    mix(p[1], hub[1] + r * Math.sin(a), k),
    mix(p[2], mix(p[2], target[2], ease) + Math.sin(Math.PI * u) * 0.5, k),
  ];
}

/* -------------------------------------------------------------------------- */
/*  Shaders                                                                   */
/* -------------------------------------------------------------------------- */

/** Half the width of the square each light's shadow map covers. */
const REACH = 3.5;
const TILES_X = 4;
const TILES_Y = 3;

const CAMERA = /* glsl */ `
uniform bool uCasting;
uniform mat3 uLight;      // the light's right, up and direction, when casting
uniform vec2 uHalf;       // half the canvas, in scene units
uniform vec2 uOffset;     // from the middle of the canvas to the switch
vec4 camera(vec3 p) {
  if (uCasting) return vec4(vec2(dot(p, uLight[0]), dot(p, uLight[1])) / ${REACH.toFixed(1)}, -dot(p, uLight[2]) / 6., 1.);
  float w = ${EYE}. - p.z;
  vec2 c = (p.xy * ${EYE}. / w + uOffset) / uHalf;
  return vec4(c * w, w * 1.3333 - 28., w);
}
vec3 spin(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
`;

const LIGHTING = /* glsl */ `
precision highp float;
precision highp sampler2DShadow;
uniform bool uCasting;
uniform sampler2DShadow uShadows;
uniform mat3 uLights[${SUNS + SKIES}];  // samples of the sun, then of the sky
uniform vec3 uHead;
uniform float uDay, uFlash;
uniform vec4 uLamps[6];   // the nearest fireflies: where, and how bright
const vec3 SUN = vec3(${SUN.map((v) => v.toFixed(5)).join(",")});

/** How much of light i reaches p, on a surface facing n. */
float visible(int i, vec3 p, vec3 n, float soften) {
  mat3 l = uLights[i];
  vec3 c = vec3(dot(p, l[0]) / ${REACH.toFixed(1)}, dot(p, l[1]) / ${REACH.toFixed(1)}, -dot(p, l[2]) / 6.) * .5 + .5;
  if (max(abs(c.x - .5), abs(c.y - .5)) > .49) return 1.;
  vec2 tile = vec2(i % ${TILES_X}, i / ${TILES_X});
  // looking to the side on a sloping surface, expect it nearer or further away
  vec2 slope = clamp(vec2(dot(n, l[0]), dot(n, l[1])) / max(dot(n, l[2]), .2), -3., 3.) * ${((REACH * 2) / 12).toFixed(4)};
  // four looks round the spot, turned differently at every pixel so no edge shows
  float s = 0., turn = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))) + float(i) * .618);
  for (int k = 0; k < 4; k++) {
    float a = turn + float(k) * 2.4;
    vec2 o = vec2(cos(a), sin(a)) * sqrt((float(k) + .5) * .25) * soften;
    s += texture(uShadows, vec3((tile + clamp(c.xy + o, .004, .996)) / vec2(${TILES_X}, ${TILES_Y}), c.z + dot(o, slope) - .0028));
  }
  return s * .25;
}
/** How much sun reaches p, times how squarely it lands. */
float sunlight(vec3 p, vec3 n, float soften) {
  float s = 0.;
  for (int i = 0; i < ${SUNS}; i++) s += visible(i, p, n, soften) * max(dot(n, uLights[i][2]), 0.);
  return s / ${SUNS}.;
}
float skylight(vec3 p, vec3 n, vec3 facing, float soften) {
  float s = 0.;
  for (int i = ${SUNS}; i < ${SUNS + SKIES}; i++) s += visible(i, p, n, soften) * max(dot(facing, uLights[i][2]), 0.) / uLights[i][2].z;
  return s / ${SKIES}.;
}
/** The daylight drains from the far edges first, and comes back out of the flower. */
float daylight(vec3 p) {
  float d = min(length(p.xy - uHead.xy) / 5.2, 1.);
  return smoothstep(0., 1., uDay * 2.05 - 1.05 * d);
}
vec3 sunColor(float k) {
  return mix(vec3(1.28, .68, .22), vec3(1., .945, .86), smoothstep(0., .85, k)) * k * (1. + .1 * uFlash) + vec3(.0115, .0235, .06) * (1. - k);
}
vec3 skyColor(float k) {
  return mix(vec3(.96, .68, .38), vec3(.985, .97, .955), smoothstep(0., .85, k)) * k * (1. + .1 * uFlash) + vec3(.0056, .011, .0285) * (1. - k);
}
vec3 lamplight(vec3 p, vec3 n, float wrap) {
  vec3 c = vec3(0.);
  for (int i = 0; i < 6; i++) {
    vec3 l = uLamps[i].xyz - p;
    float d2 = dot(l, l);
    c += max((dot(n, l) / sqrt(d2) + wrap) / (1. + wrap), 0.) * uLamps[i].w / (d2 + .07) * exp(-d2 * .95) * vec3(1., .47, .085);
  }
  return c;
}
float shine(vec3 n, vec3 l, float rough) {
  vec3 h = normalize(l + vec3(0., 0., 1.));
  float a2 = pow(rough, 4.), nh = max(dot(n, h), 0.), nl = max(dot(n, l), 0.), nv = max(n.z, .05);
  float d = nh * nh * (a2 - 1.) + 1., k = (rough + 1.) * (rough + 1.) / 8.;
  float f = .04 + .96 * pow(clamp(1. - h.z, 0., 1.), 5.);
  return a2 / (3.14159 * d * d) * f / (4. * (nl * (1. - k) + k) * (nv * (1. - k) + k)) * nl;
}
/** Linear light to screen colour, rolling off the brightest parts. */
vec3 develop(vec3 c) {
  c *= 1.13;
  float p = max(c.r, max(c.g, c.b));
  if (p > .8) {
    float n = 1. - .04 / (p - .6);
    c = mix(c * n / p, vec3(n), 1. - 1. / (.1 * (p - n) + 1.));
  }
  return mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c));
}
`;

/* The switch itself has no colour of its own: it only darkens and lightens
   the page behind it, so it looks pressed into any background. */
const TRACK_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in float aOut;
out vec3 vPos, vNormal;
out float vOut;
${CAMERA}
void main() { vPos = aPos; vNormal = aNormal; vOut = aOut; gl_Position = camera(aPos); }`;
const TRACK_FS = /* glsl */ `#version 300 es
${LIGHTING}
in vec3 vPos, vNormal;
in float vOut;
out vec4 color;
void main() {
  if (uCasting) { color = vec4(1.); return; }
  vec3 n = normalize(vNormal), p = vPos + n * .012;
  float k = daylight(vPos), inside = smoothstep(.01, -.06, vOut);
  // how bright this spot is next to the flat, open page
  float lit = (.62 * sunlight(p, n, .013) / SUN.z + .43 * skylight(p, n, n, .034)) / 1.05;
  lit += .06 * k * (1. - n.z);
  lit *= mix(1., .93, inside * k);
  float fade = smoothstep(1.9, 1.1, vOut);
  float shade = pow(clamp(lit, 0., 1.), .4545);
  float dark = (1. - shade) * fade;
  float light = clamp(lit - 1., 0., 1.) * .8 * fade;
  // at night a little glow in the groove and on its lip keeps it visible on black
  light += (1. - k) * (.125 * inside + .52 * smoothstep(.12, .0, abs(vOut - .02)) * clamp(dot(n, vec3(.45, -.6, .2)), 0., 1.));
  vec3 cool = mix(vec3(0.), vec3(.10, .09, .12), k);   // sky fills the shadows by day
  vec3 lamp = lamplight(vPos, n, 0.) * .75;
  color = vec4(cool * dark + vec3(light) * mix(vec3(.55, .68, 1.), vec3(1.), k) + (pow(lamp + .012, vec3(.4545)) - .134) * fade * inside, clamp(dark + light, 0., 1.));
}`;

const PETAL_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec2 aAt;      // -1 to 1 across, 0 to 1 along
layout(location = 1) in vec4 iTurn;
layout(location = 2) in vec4 iPos;     // xyz, scale
layout(location = 3) in vec4 iShape;   // length, width, bend, cup
layout(location = 4) in vec4 iLook;    // seed, curl, glow, leaf or petal
out vec3 vPos, vNormal, vAcross;
out vec2 vAt;
flat out vec4 vLook;
${CAMERA}
vec3 shape(float u, float v) {
  float seed = iLook.x, len = iShape.x, wide = iShape.y;
  float outline = (iLook.w > .5 ? mix(1., 0., pow(max(v, 0.), 1.5)) : mix(.36, 1., sin(min(v / .46, 1.) * 1.5708)) * pow(max(1. - pow(max(v - .42, 0.) / .58, 2.3), 0.), .78));
  float curve = iShape.z * (1. + .6 * v) + iLook.y * (.35 + .9 * seed) + 1e-3, a = curve * v;
  vec3 p = vec3(u * wide * outline + .1 * wide * sin(v * 3. + seed * 17.) * v, len * sin(a) / curve, len * (1. - cos(a)) / curve);
  float cup = iShape.w * (1. - .55 * v) + iLook.y * .3;
  p += vec3(0., -sin(a), cos(a)) * wide * (cup * u * u * outline * .9 + .1 * sin(v * 7. + seed * 31.) * u * v + .07 * sin(v * 11. + seed * 11. + u * 2.) * v);
  return p * iPos.w;
}
void main() {
  float v = min(aAt.y, .985);
  vec3 across = shape(aAt.x + .04, v) - shape(aAt.x - .04, v);
  vec3 along = shape(aAt.x, v + .012) - shape(aAt.x, v - .012);
  vAt = aAt; vLook = iLook;
  vNormal = spin(iTurn, normalize(cross(across, along) + vec3(0., 0., 1e-9)));
  vAcross = spin(iTurn, normalize(across + vec3(1e-9, 0., 0.)));
  vPos = spin(iTurn, shape(aAt.x, aAt.y)) + iPos.xyz;
  gl_Position = camera(vPos);
}`;
const PETAL_FS = /* glsl */ `#version 300 es
${LIGHTING}
in vec3 vPos, vNormal, vAcross;
in vec2 vAt;
flat in vec4 vLook;
out vec4 color;
void main() {
  if (uCasting) { color = vec4(1.); return; }
  float u = vAt.x, v = vAt.y, seed = vLook.x;
  bool leaf = vLook.w > .5;
  // fine ribs running along the petal
  float w = u * (11. + 4. * seed) + .6 * sin(v * 2. + seed * 20.) * u;
  float rib = .7 * cos(w * 1.6 + seed * 3.) + .45 * cos(w * 3.7 + seed * 9.);
  vec3 n = normalize(normalize(vNormal) + normalize(vAcross) * (sin(w * 1.6 + seed * 3.) * .7 + .4 * sin(w * 3.7 + seed * 9.)) * (leaf ? .05 : .13) * smoothstep(1.02, .75, v));
  if (n.z < 0.) n = -n;
  vec3 base, through;
  if (leaf) {
    base = mix(vec3(.085, .15, .022), vec3(.15, .235, .045), v) * (.9 + .1 * rib);
    through = base * vec3(1.1, 1.35, .5);
  } else {
    base = mix(vec3(.5, .105, .001), vec3(.74, .335, .002), smoothstep(0., .4, v));
    base = mix(base, vec3(.8, .445, .006), smoothstep(.4, 1., v)) * (.95 + .05 * rib) * (1. - .1 * smoothstep(.16, 0., abs(u)));
    base *= mix(vec3(.9, .74, .7), vec3(.98, .98, 1.1), fract(seed * 7.3));
    through = base * vec3(1.15, .82, .55);
  }
  float k = daylight(vPos);
  vec3 p = vPos + n * .012, sun = sunColor(k), sky = skyColor(k);
  float a = 0., b = skylight(p, n, vec3(0., 0., 1.), .010);
  for (int i = 0; i < ${SUNS}; i++) a += visible(i, p, n, .0045) / ${SUNS}.;
  // light that has been through a petal is orange, not grey
  vec3 tint = leaf ? vec3(.05, .08, .02) : vec3(.15, .05, .003);
  float s = dot(n, SUN);
  vec3 c = sun * .94 * mix(tint, vec3(1.), a) * (base * max(s, 0.) + through * .55 * max(-s, 0.) + through * .16 * (1. - abs(s)));
  c += sky * .5 * mix(tint, vec3(1.), b) * base * (.35 + .65 * n.z);
  c += base * vec3(.055, .045, .03) * k;
  if (leaf) c += base * (1. - k) * vec3(.36, .52, .72) * (.25 + max(dot(n, normalize(vec3(-.62, .7, .36))), 0.)) * (.3 + .7 * a);
  c += sun * a * shine(n, SUN, .46) * .9 + (base * .8 + through * .35) * lamplight(vPos, n, .35);
  // letting go, it lights up from inside
  float glow = vLook.z;
  c = c * (1. - .5 * min(glow, 1.)) + glow * mix(vec3(.62, .155, .004), vec3(1.55, .62, .035), pow(clamp(1. - abs(u), 0., 1.), .8) * smoothstep(1.05, .1, v)) * (.82 + .18 * rib);
  color = vec4(develop(c), 1.);
}`;

const SEED_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 iPos;
layout(location = 2) in vec3 iUp;
layout(location = 3) in vec3 iSize;
layout(location = 4) in vec3 iColor;
layout(location = 5) in vec2 iKind;    // how near the rim, and a random number
out vec3 vPos, vNormal, vColor;
out vec3 vKind;
uniform vec4 uTurn;
uniform vec4 uAt;
${CAMERA}
void main() {
  vec3 n = normalize(iUp), t = normalize(cross(vec3(.013, 1., .02), n)), b = cross(n, t);
  vec3 l = vec3(aPos.xy * (1. - .28 * smoothstep(-.2, 1., aPos.z)) * iSize.xy, aPos.z * iSize.z), m = normalize(aPos / iSize);
  vKind = vec3(aPos.z, iKind);
  vColor = iColor;
  vPos = spin(uTurn, (iPos + t * l.x + b * l.y + n * l.z) * uAt.w) + uAt.xyz;
  vNormal = spin(uTurn, t * m.x + b * m.y + n * m.z);
  gl_Position = camera(vPos);
}`;
const SEED_FS = /* glsl */ `#version 300 es
${LIGHTING}
in vec3 vPos, vNormal, vColor;
in vec3 vKind;
uniform float uTime;
out vec4 color;
void main() {
  if (uCasting) { color = vec4(1.); return; }
  vec3 n = normalize(vNormal), p = vPos + n * .006;
  float k = daylight(vPos), night = 1. - k, a = 0., b = skylight(p, n, vec3(0., 0., 1.), .010);
  for (int i = 0; i < ${SUNS}; i++) a += visible(i, p, n, .004) / ${SUNS}.;
  vec3 base = vColor * mix(.45, 1.35, smoothstep(-.3, 1., vKind.x));
  base = mix(base, base * vec3(1.6, 1.75, 1.2), vKind.y * smoothstep(.55, 1., vKind.x));
  vec3 sun = sunColor(k), sky = skyColor(k);
  vec3 c = base * (sun * 1.1 * max(dot(n, SUN), 0.) * a + sky * .55 * b * (.35 + .65 * max(n.z, 0.)));
  c += base * k * vec3(.05, .035, .02) + sun * a * shine(n, SUN, .4) * .8 + sky * b * .012 * max(n.z, 0.);
  c += (base * 2.2 + .03) * lamplight(vPos, n, .25);
  // moonlight on the seeds, and a few of them still sparkling
  c += night * vec3(.085, .115, .19) * (pow(max(dot(n, normalize(vec3(-.62, .7, .36))), 0.), 1.5) * 1.6 * a + .1 * b) * (.35 + .65 * smoothstep(-.2, 1., vKind.x));
  float tw = .5 + .5 * sin(uTime * (1.6 + 2. * fract(vKind.z * 37.)) + vKind.z * 120.);
  c += night * night * smoothstep(.87, .99, vKind.z) * smoothstep(.2, 1., vKind.x) * (.15 + .85 * tw * tw) * vec3(.95, .36, .03) * .85;
  color = vec4(develop(c), 1.);
}`;

/* Fireflies, dust, and the pools of light they cast on the page. All of it is
   added on top of the page, so it glows on any background. */
const GLOW_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 iPos;     // xyz, size in pixels
layout(location = 2) in vec4 iTail;    // where it was a moment ago; w: 0 firefly, 1 dust, 2 pool
layout(location = 3) in vec4 iColor;
out vec2 vAt;
flat out vec4 vEnds;
flat out vec4 vColor;
flat out vec2 vKind;
uniform vec2 uScreen;                  // half the canvas in pixels
${CAMERA}
void main() {
  vec4 head = camera(iPos.xyz), tail = camera(iTail.xyz);
  vec2 a = head.xy / head.w * uScreen, b = tail.xy / tail.w * uScreen, d = a - b;
  float len = length(d), r = iPos.w * (iTail.w > 1.5 ? 1. : iTail.w > .5 ? 4. : 11.);
  vec2 along = len > .01 ? d / len : vec2(1., 0.), across = vec2(-along.y, along.x);
  vAt = (a + b) * .5 + along * aCorner.x * (len * .5 + r) + across * aCorner.y * r;
  vEnds = vec4(a, b); vColor = iColor; vKind = vec2(iTail.w, iPos.w);
  gl_Position = vec4(vAt / uScreen * head.w, head.z, head.w);
}`;
const GLOW_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vAt;
flat in vec4 vEnds;
flat in vec4 vColor;
flat in vec2 vKind;
uniform vec2 uScreen;
uniform float uSoft, uAmber;
out vec4 color;
void main() {
  vec2 d = vEnds.xy - vEnds.zw, q = vAt - vEnds.zw;
  float along = clamp(dot(q, d) / max(dot(d, d), 1e-4), 0., 1.), size = vKind.y;
  float r = length(q - d * along);
  // the faster it goes, the more its tail thins out
  float trail = mix(1., mix(.12, 1., along * along), smoothstep(size * 2., size * 9., length(d)));
  // fades out towards the edge of the canvas, with round corners
  vec2 e = pow(abs(vAt) / uScreen, vec2(4.));
  float fade = smoothstep(1., uSoft, pow(e.x + e.y, .25));
  if (vKind.x > 1.5) {
    // a pool: how much of a small lamp, vColor.a above the page, lands here
    float h = vColor.a, x = r / size * 1.15, d2 = x * x + h * h;
    vec3 c = vColor.rgb * h / sqrt(d2) / (d2 + .07) * exp(-d2 * .95) * smoothstep(1., .45, r / size);
    color = vec4((pow(c + .012, vec3(.4545)) - .134) * fade, 0.);
    return;
  }
  float core = exp(-r * r / (2. * size * size));
  fade *= trail;
  if (vKind.x > .5) { color = vec4(vColor.rgb * core, vColor.a * core) * fade; return; }
  float halo = exp(-r / (size * 2.9)) * smoothstep(11., 5., r / size);
  // white-hot in the dark, amber on a light page, where white wouldn't show
  vec3 hot = mix(vec3(1., 1.25, 2.1), vec3(1., .95, .7), uAmber);
  vec3 c = vColor.rgb * core * mix(vec3(1.), hot, core) + vColor.rgb * vec3(1., .72, .5) * halo * .5;
  color = vec4(c, clamp(core + halo * .3, 0., 1.) * vColor.a) * fade;
}`;

/* -------------------------------------------------------------------------- */
/*  WebGL helpers                                                             */
/* -------------------------------------------------------------------------- */

function program(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const p = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(p, shader);
  }
  gl.linkProgram(p); // asking how it went would hold up the page until it's done
  const places = new Map<string, WebGLUniformLocation | null>();
  const at = (name: string) => {
    if (!places.has(name)) places.set(name, gl.getUniformLocation(p, name));
    return places.get(name)!;
  };
  return { p, at };
}

/** A shape drawn many times: its own vertices, then one row of data per copy. */
function instanced(gl: WebGL2RenderingContext, verts: number[], per: number, index: number[], layout: number[], max: number) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, per, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(index), gl.STATIC_DRAW);
  const rows = gl.createBuffer();
  const stride = layout.reduce((a, b) => a + b, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, rows);
  gl.bufferData(gl.ARRAY_BUFFER, max * stride * 4, gl.DYNAMIC_DRAW);
  let offset = 0;
  layout.forEach((n, i) => {
    gl.enableVertexAttribArray(i + 1);
    gl.vertexAttribPointer(i + 1, n, gl.FLOAT, false, stride * 4, offset * 4);
    gl.vertexAttribDivisor(i + 1, 1);
    offset += n;
  });
  gl.bindVertexArray(null);
  return {
    fill(data: Float32Array) {
      gl.bindBuffer(gl.ARRAY_BUFFER, rows);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    },
    draw(count: number) {
      gl.bindVertexArray(vao);
      gl.drawElementsInstanced(gl.TRIANGLES, index.length, gl.UNSIGNED_SHORT, 0, count);
    },
  };
}

/** Triangles for a grid of (w + 1) x (h + 1) points. */
function gridIndex(w: number, h: number) {
  const out: number[] = [];
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const a = j * (w + 1) + i;
      out.push(a, a + 1, a + w + 1, a + 1, a + w + 2, a + w + 1);
    }
  return out;
}

/** The pill pressed into the page: one cross-section swept round its outline. */
function trackMesh() {
  // [distance out from the wall, height, normal out, normal up]
  const cut: [number, number, number, number][] = [];
  const deep = 0.36;
  const round = 0.2;
  const lip = 0.055;
  for (let i = 0; i <= 6; i++) cut.push([-1 + ((1 - round - 0.012) * i) / 6, -deep, 0, 1]);
  for (let i = 1; i <= 9; i++) {
    const a = ((i / 9) * Math.PI) / 2;
    cut.push([-round + round * Math.sin(a), -deep + round * (1 - Math.cos(a)), -Math.sin(a), Math.cos(a)]);
  }
  cut.push([0.004, -lip - 0.02, -1, 0]);
  for (let i = 1; i <= 8; i++) {
    const a = ((i / 8) * Math.PI) / 2;
    cut.push([0.004 + lip * (1 - Math.cos(a)), -lip + (lip + 0.035) * Math.sin(a), -Math.cos(a), Math.sin(a)]);
  }
  for (let i = 1; i <= 12; i++) {
    const u = i / 12;
    const slope = ((-0.035 * 0.5 * Math.PI) / 0.26) * Math.sin(Math.PI * u);
    const l = Math.hypot(slope, 1);
    cut.push([0.004 + lip + 0.26 * u, 0.0175 * (1 + Math.cos(Math.PI * u)), -slope / l, 1 / l]);
  }
  for (const x of [0.6, 1.1, 1.9]) cut.push([x, 0, 0, 1]);

  const around = 200;
  const verts: number[] = [];
  for (const [out, z, nOut, nUp] of cut)
    for (let i = 0; i <= around; i++) {
      let s = (i / around) * (TAU + 4 * HALF);
      let cx = HALF;
      let nx = 0;
      let ny = 1;
      if (s < Math.PI) [nx, ny] = [Math.sin(s), -Math.cos(s)];
      else if ((s -= Math.PI) < 2 * HALF) cx = HALF - s;
      else if ((s -= 2 * HALF) < Math.PI) [cx, nx, ny] = [-HALF, -Math.sin(s), Math.cos(s)];
      else [cx, ny] = [-HALF + s - Math.PI, -1];
      verts.push(cx + nx * (1 + out), ny * (1 + out), z, nx * nOut, ny * nOut, nUp, out);
    }
  return { verts, index: gridIndex(around, cut.length - 1) };
}

/** The seeds: a golden-angle spiral on a shallow dome, then a ring of stamens. */
function seedRows(count: number) {
  const rows: number[] = [0, 0, 0.02, 0, 0, 1, 0.6, 0.6, 0.1, 0.02, 0.009, 0.004, 0, 0];
  const dome = (r: number) =>
    0.055 + 0.115 * Math.sqrt(Math.max(0, 1 - (r / 0.7) ** 2)) - 0.05 * Math.exp(-((r / 0.17) ** 2));
  const size = 0.484 * 0.575 * Math.sqrt(Math.PI / count);
  for (let i = 0; i < count; i++) {
    const r = 0.575 * Math.sqrt((i + 0.5) / count);
    const a = i * 2.399963;
    const [nx, ny] = [Math.cos(a), Math.sin(a)];
    const lean = (0.75 * r) / 0.6 - 0.35 * Math.exp(-((r / 0.2) ** 2));
    const l = Math.hypot(lean, 1);
    const outer = smooth(r, 0.36, 0.54);
    const gold = outer * (Math.random() < 0.8 ? 1 : 0.35);
    const middle = smooth(r, 0.2, 0.4);
    const j = rand(0.8, 1.2);
    const s = size * rand(0.93, 1.07) * mix(1, 0.82, outer);
    rows.push(
      nx * r, ny * r, dome(r) - 0.012, (nx * lean) / l, (ny * lean) / l, 1 / l,
      s, s, mix(0.03, 0.058, outer) * rand(0.85, 1.15),
      mix(mix(0.058, 0.052, middle), 0.42, gold) * j,
      mix(mix(0.04, 0.022, middle), 0.165, gold) * j,
      mix(mix(0.01, 0.0065, middle), 0.012, gold) * j,
      outer, Math.random(),
    );
  }
  const stamens = Math.round(count * 0.3);
  for (let i = 0; i < stamens; i++) {
    const a = (i / stamens) * TAU;
    const r = rand(0.545, 0.6);
    const lean = rand(0.9, 1.6);
    const l = Math.hypot(lean, 1);
    const j = rand(0.75, 1.25);
    const s = 0.0095 * Math.sqrt(640 / count);
    rows.push(
      Math.cos(a) * r, Math.sin(a) * r, dome(r) - 0.005, (Math.cos(a) * lean) / l, (Math.sin(a) * lean) / l, 1 / l,
      s, s, rand(0.055, 0.085), 0.6 * j, 0.245 * j, 0.014 * j, 1, Math.random(),
    );
  }
  return new Float32Array(rows);
}

/* -------------------------------------------------------------------------- */
/*  Putting it together                                                       */
/* -------------------------------------------------------------------------- */

const LEAVES = 21;
const DUST = 240;
const SEED_ROW = 14;

const compile = (gl: WebGL2RenderingContext) => ({
  trackShader: program(gl, TRACK_VS, TRACK_FS),
  petalShader: program(gl, PETAL_VS, PETAL_FS),
  seedShader: program(gl, SEED_VS, SEED_FS),
  glowShader: program(gl, GLOW_VS, GLOW_FS),
});

/**
 * Draws the switch over `button`. Returns null where WebGL2 isn't available.
 * It's made when it's about to be seen, and its shaders compile in the
 * background, so it never holds up the page it's on.
 */
export function createSunflower(button: HTMLElement, options: SunflowerOptions): Sunflower | null {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: "high-performance" });
  if (!gl) return null;

  let flower: Sunflower | null = null;
  let dark = options.dark ?? false;
  let later = 0;
  const near = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      near.disconnect();
      const background = gl.getExtension("KHR_parallel_shader_compile");
      const shaders = compile(gl);
      const start = () => {
        if (background && Object.values(shaders).some(({ p }) => !gl.getProgramParameter(p, background.COMPLETION_STATUS_KHR))) {
          later = window.setTimeout(start, 16);
          return;
        }
        flower = build(button, canvas, gl, shaders, { ...options, dark });
      };
      start();
    },
    { rootMargin: "100%" },
  );
  near.observe(button);

  return {
    set(to) {
      dark = to;
      flower?.set(to);
    },
    press(down) {
      flower?.press(down);
    },
    destroy() {
      near.disconnect();
      clearTimeout(later);
      flower?.destroy();
      canvas.remove();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}

function build(button: HTMLElement, canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, shaders: ReturnType<typeof compile>, options: SunflowerOptions): Sunflower {
  const { size, still = false, onLight } = options;
  const { trackShader, petalShader, seedShader, glowShader } = shaders;
  const roam = options.roam ?? size * 1.4;
  canvas.style.cssText = `position:${roam === "page" ? "fixed" : "absolute"};left:0;top:0;pointer-events:none;max-width:none;z-index:2147483000;opacity:${still ? 1 : 0};transition:opacity .3s`;

  // ---- what it's made of
  const track = trackMesh();
  const trackVao = gl.createVertexArray();
  gl.bindVertexArray(trackVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(track.verts), gl.STATIC_DRAW);
  [[3, 0], [3, 12], [1, 24]].forEach(([n, at], i) => {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, n!, gl.FLOAT, false, 28, at!);
  });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(track.index), gl.STATIC_DRAW);

  const petals = makePetals();
  const flat: number[] = [];
  const [across, along] = size < 60 ? [4, 10] : [6, 16];
  for (let j = 0; j <= along; j++) for (let i = 0; i <= across; i++) flat.push((i / across) * 2 - 1, j / along);
  const petalRows = new Float32Array((petals.length + LEAVES) * 16);
  const petalMesh = instanced(gl, flat, 2, gridIndex(across, along), [4, 4, 4, 4], petals.length + LEAVES);

  const ball: number[] = [];
  for (let j = 0; j <= 6; j++)
    for (let i = 0; i <= 8; i++) {
      const t = (j / 6) * Math.PI;
      const a = (i / 8) * TAU;
      ball.push(Math.sin(t) * Math.cos(a), Math.sin(t) * Math.sin(a), Math.cos(t));
    }
  // fewer, bigger seeds on a small switch, where 640 would only shimmer
  const seeds = seedRows(Math.round(clamp(size * 5, 180, 640)));
  const seedCount = seeds.length / SEED_ROW;
  const seedMesh = instanced(gl, ball, 3, gridIndex(8, 6), [3, 3, 3, 3, 2], seedCount);
  seedMesh.fill(seeds);

  const glowRows = new Float32Array((petals.length * 2 + DUST) * 12);
  const glowMesh = instanced(gl, [-1, -1, 1, -1, -1, 1, 1, 1], 2, [0, 1, 2, 1, 3, 2], [4, 4, 4], petals.length * 2 + DUST);

  // every light's shadow map is a tile of one texture
  const tile = clamp(Math.round((size * 3.6) / 64) * 64, 256, 640);
  const shadows = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, shadows);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, tile * TILES_X, tile * TILES_Y);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  const shadowBuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowBuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadows, 0);
  gl.drawBuffers([gl.NONE]);

  // ---- where the canvas is
  const unit = size / 2; // CSS pixels per scene unit
  let halfW = 1;
  let halfH = 1;
  let offX = 0;
  let offY = 0;
  let sharpness = Math.min(window.devicePixelRatio || 1, 2);
  let scale = sharpness; // canvas pixels per CSS pixel

  function place() {
    const b = button.getBoundingClientRect();
    let left: number, top: number, width: number, height: number;
    if (roam === "page") {
      [left, top, width, height] = [0, 0, document.documentElement.clientWidth, window.innerHeight];
    } else if (typeof roam === "number") {
      [left, top, width, height] = [b.left - roam, b.top - roam, b.width + roam * 2, b.height + roam * 2];
    } else {
      const r = roam.getBoundingClientRect();
      [left, top, width, height] = [r.left, r.top, r.width, r.height];
    }
    if (roam !== "page") {
      canvas.style.left = `${left - b.left}px`;
      canvas.style.top = `${top - b.top}px`;
    }
    halfW = width / 2 / unit;
    halfH = height / 2 / unit;
    offX = (b.left + b.width / 2 - left - width / 2) / unit;
    offY = -(b.top + b.height / 2 - top - height / 2) / unit;
    // sharp, but not more than a big screen can keep up with
    scale = Math.min(sharpness, Math.sqrt(5.5e6 / Math.max(1, width * height)));
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
  }

  // ---- what's happening
  let dark = options.dark ?? false;
  let roll = dark ? 1 : 0;
  let rollSpeed = 0;
  let sinceClick = 9;
  let day = dark ? 0 : 1; // eased into `light` below
  let press = 0;
  let pressed = false;
  let lean: [number, number] = [0, 0];
  let clock = 0;
  let sinceBloom = 9;
  let folded = dark ? 1 : 0; // the green leaves, over the seeds at night
  let away = dark ? petals.length : 0;
  let pointer: [number, number] | null = null;
  let sincePointer = 9;
  const dust: Mote[] = [];

  const headX = () => mix(REST, -REST, roll);
  const headTurn = () => TURN * roll;

  function headPose() {
    const turn = qmul(qmul(qaxis(0, 1, 0, lean[0]), qaxis(1, 0, 0, lean[1])), qaxis(0, 0, 1, headTurn()));
    return { at: [headX(), 0, HEAD_Z - 0.075 * press] as Vec3, turn, scale: 1 - 0.035 * press };
  }
  type Head = ReturnType<typeof headPose>;

  /** Where a petal sits on the flower right now. */
  function onFlower(p: Petal, head: Head) {
    const pop = p.landed < 0.6 ? p.landed / 0.55 : 1;
    const grown = overshoot(pop * 1.15, 1.9);
    const open = 1.05 * (1 - overshoot(pop * 0.95, 2.1));
    const lift = p.wait >= 0 && p.state === "on" ? 1 - smooth(p.wait, 0, 0.16) : 0;
    const bloom = Math.exp(-(((sinceBloom - 0.12) / 0.16) ** 2)) * 0.2;
    const sway = 0.018 * Math.sin(clock * 1.78 + p.angle * 2 + p.ring) + 0.012 * Math.sin(clock * 4.15 + p.seed * 40);
    const round = p.angle - Math.PI / 2;
    const turn = qmul(
      head.turn,
      qmul(
        qaxis(0, 0, 1, round - rollSpeed * TURN * 0.012),
        qmul(qaxis(1, 0, 0, p.pitch + sway + open + lift * 0.42 + press * 0.16 - bloom), qaxis(0, 1, 0, p.twist)),
      ),
    );
    const root = rotate(qaxis(0, 0, 1, round), [0, p.root, p.z]);
    const at = rotate(head.turn, [root[0] * head.scale, root[1] * head.scale, root[2] * head.scale]);
    const pos: Vec3 = [head.at[0] + at[0], head.at[1] + at[1], head.at[2] + at[2]];
    return { turn, pos, scale: grown * head.scale };
  }
  const middle = (o: { turn: Quat; pos: Vec3; scale: number }, length: number): Vec3 => {
    const c = rotate(o.turn, [0, length * 0.5 * o.scale, 0]);
    return [o.pos[0] + c[0], o.pos[1] + c[1], o.pos[2] + c[2]];
  };

  /** Spreads the fireflies evenly over the canvas, leaving the flower some room. */
  function pickHomes() {
    const taken: Vec3[] = [];
    const w = Math.max(halfW - 0.35, 1);
    const h = Math.max(halfH - 0.35, 1);
    for (const p of petals) {
      let best: Vec3 = [0, 0, 1];
      let room = -1;
      for (let tries = 0; tries < 20; tries++) {
        const spot: Vec3 = [rand(-w, w) - offX, rand(-h, h) - offY, Math.random() < 0.6 ? rand(0.22, 0.75) : rand(0.9, 2.6)];
        let d = 99;
        for (const t of taken) d = Math.min(d, Math.hypot(t[0] - spot[0], t[1] - spot[1]));
        if (Math.hypot(spot[0] + REST, spot[1]) < 0.85) d *= 0.3;
        if (d > room) [room, best] = [d, spot];
      }
      taken.push(best);
      p.home = best;
    }
    // a small switch has room for fewer: the rest go out once they've flown
    const lit = clamp(Math.round(halfW * halfH * 1.7), 9, petals.length);
    petals.forEach((p, i) => (p.lit = i < lit));
  }

  /** One firefly stays with the flower, so you can always find the switch. */
  const companion = petals[0]!;
  function hover(head: Head) {
    companion.home = [head.at[0] + 0.72 * Math.cos(clock * 0.9), 0.62 * Math.sin(clock * 0.9), 0.62 + 0.12 * Math.sin(clock * 1.7)];
  }

  function letGo(p: Petal, head: Head) {
    const seat = onFlower(p, head);
    const m = middle(seat, p.length);
    const [rx, ry] = [m[0] - head.at[0], m[1]];
    const r = Math.hypot(rx, ry) || 1;
    const w = rollSpeed * TURN * rand(0.62, 1);
    const out = rand(1.1, 2.8);
    p.state = "flying";
    p.age = 0;
    p.wait = -1;
    p.pos = m;
    p.vel = [
      -2 * REST * rollSpeed * 0.55 - ry * w + (rx / r) * out,
      rx * w + (ry / r) * out,
      Math.random() < 0.24 ? rand(7, 11) : rand(1.4, 5),
    ];
    p.turned = seat.turn;
    p.spin = rand(5, 11) * (Math.random() < 0.5 ? -1 : 1);
  }

  /** The air: a breeze, a pull towards home, and a shove from the mouse. */
  function drift(o: { pos: Vec3; vel: Vec3; home: Vec3 }, age: number, dt: number, pull: number, gust: number, calm: number, drag: number, swirl: number) {
    const { pos, vel } = o;
    const wind = breeze(pos, clock);
    const settle = smooth(age, 0.5, 1.7);
    const g = mix(gust, calm, settle);
    const d = mix(drag, 1.5, settle);
    const k = pull * smooth(age, 0.35, 1.5);
    const [rx, ry] = [pos[0] - headX(), pos[1]];
    const sw = (swirl * Math.exp(-age * 1.7)) / (Math.hypot(rx, ry) + 0.3);
    let ax = d * (wind[0] * g - ry * sw - vel[0]) + k * (o.home[0] - pos[0]);
    let ay = d * (wind[1] * g + rx * sw - vel[1]) + k * (o.home[1] - pos[1]);
    let az = d * (wind[2] * g * 0.6 - vel[2]) + k * (o.home[2] - pos[2]);
    if (pointer && age > 0.9) {
      const [dx, dy] = [pos[0] - pointer[0], pos[1] - pointer[1]];
      const d2 = dx * dx + dy * dy + 0.03;
      const f = (5.1 * Math.exp(-d2 * 3)) / Math.sqrt(d2);
      ax += dx * f;
      ay += dy * f;
    }
    if (pos[2] < 0.12) az += (0.12 - pos[2]) * 90;
    vel[0] += ax * dt;
    vel[1] += ay * dt;
    vel[2] += az * dt;
    pos[0] += vel[0] * dt;
    pos[1] += vel[1] * dt;
    pos[2] += vel[2] * dt;
  }

  function set(next: boolean) {
    if (next === dark) return;
    dark = next;
    sinceClick = 0;
    place();
    if (dark) pickHomes();
    if (still) {
      roll = dark ? 1 : 0;
      for (const p of petals) {
        p.state = dark ? "flying" : "on";
        p.age = 9;
        p.landed = 9;
        p.pos = [...p.home];
        p.vel = [0, 0, 0];
      }
      wake();
      return;
    }
    for (const p of petals) {
      if (dark) {
        // still on: wait your turn. Already on the way back: turn round
        if (p.state === "on") p.wait = 0.17 + 0.8 * p.leaveOrder ** 0.85 + rand(0, 0.03);
        else if (p.state === "homing") {
          p.state = "flying";
          p.age = 1.3;
        }
      } else if (p.state === "on") p.wait = -1;
      else p.wait = 0.1 + 0.55 * p.homeOrder + rand(0, 0.08);
    }
    if (dark) {
      dust.length = 0;
      for (let i = 0; i < DUST; i++) {
        const w = Math.max(halfW, 1);
        const h = Math.max(halfH, 1);
        dust.push({
          wait: 0.14 + Math.random() ** 0.9,
          age: 0,
          alive: true,
          size: rand(0.5, 1) ** 2,
          keep: Math.random() < 0.32 ? rand(0.25, 1) : 0,
          drag: rand(1.6, 3.2),
          rate: rand(0.2, 0.6),
          seed: Math.random(),
          pos: [0, 0, 0],
          vel: [0, 0, 0],
          home: [rand(-w, w) - offX, rand(-h, h) - offY, rand(0.1, 3)],
          from: [0, 0, 0],
          homing: -1,
          trip: 1,
          turn: rand(0.6, 2.2),
          hot: 1,
          glow: 0,
        });
      }
    } else {
      for (const m of dust) {
        if (m.wait > 0) m.alive = false;
        m.homing = -rand(0.05, 0.6);
        m.trip = rand(0.55, 0.95);
        m.from = [NaN, 0, 0];
      }
    }
    wake();
  }

  /** Moves everything on by dt seconds. */
  function step(dt: number) {
    clock += dt;
    sinceClick += dt;
    sinceBloom += dt;
    sincePointer += dt;

    // the roll: a spring that takes a moment to get going
    const target = dark ? 1 : 0;
    const stiff = 5.6 * smooth(sinceClick, -0.04, 0.3);
    rollSpeed += (stiff * stiff * (target - roll) - 2 * 0.84 * 5.6 * rollSpeed) * dt;
    roll += rollSpeed * dt;
    press += ((pressed ? 1 : 0) - press) * (1 - Math.exp(-dt * (pressed ? 34 : 16)));

    // it leans towards the mouse, but not while it's rolling
    const calm = 1 - 0.8 * clamp(Math.abs(rollSpeed) * 2);
    let want: [number, number] = [0, 0];
    if (pointer) {
      const [dx, dy] = [pointer[0] - headX(), pointer[1]];
      const d = Math.hypot(dx, dy) || 1;
      const k = ((0.2 * Math.min(1, d / 0.9)) / (1 + d * 0.35)) * calm;
      want = [(k * dx) / d, (-k * dy) / d];
    }
    const follow = 1 - Math.exp(-dt * 7);
    lean = [mix(lean[0], want[0], follow), mix(lean[1], want[1], follow)];

    const head = headPose();
    hover(head);
    let out = 0;
    for (const p of petals) {
      if (p.wait >= 0) {
        p.wait -= dt;
        if (p.wait < 0 && p.state === "on") letGo(p, head);
        else if (p.wait < 0) {
          p.state = "homing";
          p.age = 0;
          p.from = [...p.pos];
          p.trip = 0.52 + 0.37 * p.homeOrder;
        }
      }
      p.landed += dt;
      if (p.state === "on") {
        p.glow = 0;
        p.body = 1;
        continue;
      }
      out++;
      p.age += dt;
      if (p.state === "flying") {
        drift(p, p.age, dt, 1.5, 1.5, 0.17, 3.3, 5.5);
        p.body = Math.min(1 - smooth(p.age, 0.55, 1.15), dark ? 1 : p.body - dt * 4);
        const idle = mix(1, 0.16 + 1.15 * blink(clock * p.blinkRate + p.seed), smooth(p.age, 1.7, 3.2));
        const stay = p === companion ? 0.9 : p.lit ? idle : 1 - smooth(p.age, 1.4, 2.6);
        const goal = dark ? smooth(p.age, 0.05, 0.8) * stay : 1.25;
        p.glow += (goal - p.glow) * (1 - Math.exp(-dt * 22));
      } else {
        const u = clamp(p.age / p.trip);
        const seat = middle(onFlower({ ...p, state: "on", wait: -1, landed: 9 }, head), p.length);
        const next = homeward(p.from, seat, head.at, u, 0.9);
        p.vel = [(next[0] - p.pos[0]) / dt, (next[1] - p.pos[1]) / dt, (next[2] - p.pos[2]) / dt];
        p.pos = next;
        p.body = Math.max(0, p.body - dt * 5);
        p.glow += (1.25 - p.glow) * (1 - Math.exp(-dt * 14));
        if (u >= 1) {
          p.state = "on";
          p.landed = 0;
        }
      }
    }
    if (away > 0 && out === 0) sinceBloom = 0;
    away = out;

    for (const m of dust) {
      if (!m.alive) continue;
      if (m.wait > 0) {
        if ((m.wait -= dt) > 0) continue;
        const a = rand(0, TAU);
        const r = DISC * rand(0.75, 1.15);
        const [x, y] = [Math.cos(a) * r, Math.sin(a) * r];
        const w = rollSpeed * TURN * rand(0.8, 1.7);
        const push = rand(0.8, 6.5);
        m.pos = [head.at[0] + x, y, head.at[2] + 0.1];
        m.vel = [-0.8 * REST * rollSpeed - y * w + (x / r) * push, x * w + (y / r) * push, rand(-0.5, 6)];
      }
      m.age += dt;
      if (dark) {
        drift(m, m.age, dt, 0.8, 2.4, 0.22, m.drag, 6);
        m.hot = 1 - smooth(m.age, 0.25, 1.5);
        m.glow = smooth(m.age, 0, 0.06) * mix(m.keep * (0.35 + 0.65 * blink(clock * m.rate + m.seed)), 1, m.hot) * m.size;
        if (m.hot === 0 && m.keep === 0) m.alive = false;
      } else if ((m.homing += dt) > 0) {
        if (Number.isNaN(m.from[0])) m.from = [...m.pos];
        const u = clamp(m.homing / m.trip);
        const a = m.seed * TAU;
        const next = homeward(m.from, [head.at[0] + Math.cos(a) * 0.4, Math.sin(a) * 0.4, head.at[2] + 0.15], head.at, u, m.turn);
        m.vel = [(next[0] - m.pos[0]) / dt, (next[1] - m.pos[1]) / dt, (next[2] - m.pos[2]) / dt];
        m.pos = next;
        m.glow = mix(m.glow, m.size, smooth(u, 0, 0.4)) * (1 - smooth(u, 0.9, 1));
        if (u >= 1) m.alive = false;
      }
    }

    // night falls as the petals leave; day comes back as they land
    const before = day;
    if (dark && sinceClick > (still ? 0 : 0.18)) day = Math.max(0, day - dt / (still ? 0.3 : 0.94));
    if (!dark && sinceClick > (still ? 0 : 0.6)) day = Math.min(1, day + dt / (still ? 0.3 : 1));
    if (dark && sinceClick > 0.55) folded = Math.min(1, folded + dt / (still ? 0.3 : 1.45));
    if (!dark && sinceClick > 0.45) folded = Math.max(0, folded - dt / (still ? 0.3 : 1.05));
    if (day !== before) onLight?.(smoother(day), headX() * unit);
  }

  function fillPetals(head: Head, light: number) {
    let n = 0;
    const put = (turn: Quat, pos: Vec3, scale: number, shape: Quat, look: Quat) => {
      petalRows.set(turn, n * 16);
      petalRows.set(pos, n * 16 + 4);
      petalRows[n * 16 + 7] = scale;
      petalRows.set(shape, n * 16 + 8);
      petalRows.set(look, n * 16 + 12);
      n++;
    };
    for (const p of petals) {
      const shape: Quat = [p.length, p.width, p.bend, p.cup];
      if (p.state === "on") {
        const o = onFlower(p, head);
        const ember = p.landed < 2 ? mix(0.95, 0.14, light) * Math.exp(-p.landed * 6.5) : 0;
        if (o.scale > 0.004) put(o.turn, o.pos, o.scale, shape, [p.seed, 0, ember, 0]);
      } else if (p.body > 0.004 && p.age < 2) {
        const turn = qmul(qaxis(...p.axis, (p.spin * (1 - Math.exp(-p.age * 1.5))) / 1.5), p.turned);
        const c = rotate(turn, [0, p.length * 0.5 * p.body, 0]);
        put(turn, [p.pos[0] - c[0], p.pos[1] - c[1], p.pos[2] - c[2]], p.body, shape, [p.seed, smooth(p.age, 0.1, 0.9), smooth(p.age, 0.05, 0.75), 0]);
      }
    }
    // the green leaves behind: flat by day, folded over the seeds at night
    const fold = smoother(folded);
    for (let i = 0; i < LEAVES; i++) {
      const a = ((i + 0.25 + 0.18 * Math.sin(i * 5.1)) / LEAVES) * TAU;
      const pitch = mix(-0.02, 0.98 + 0.14 * Math.sin(i * 3.7), fold) + 0.012 * Math.sin(clock * 2.4 + i * 2.1);
      const turn = qmul(head.turn, qmul(qaxis(0, 0, 1, a - Math.PI / 2), qaxis(1, 0, 0, pitch)));
      const b = rotate(head.turn, [Math.cos(a) * 0.575 * head.scale, Math.sin(a) * 0.575 * head.scale, -0.01]);
      put(turn, [head.at[0] + b[0], b[1], head.at[2] + b[2]], head.scale, [0.5 + 0.07 * Math.sin(i * 7.7), 0.155, mix(-0.25, 0.95, fold), 0.5], [(i * 0.381) % 1, 0, 0, 1]);
    }
    petalMesh.fill(petalRows.subarray(0, n * 16));
    return n;
  }

  function fillGlows(light: number) {
    let n = 0;
    const px = unit * scale;
    const put = (pos: Vec3, tail: Vec3, kind: number, sizePx: number, r: number, g: number, b: number, a: number) => {
      glowRows.set([...pos, sizePx, ...tail, kind, r, g, b, a], n * 12);
      n++;
    };
    const dot = clamp(px * 0.018, 1.15 * scale, 2.6 * scale);
    const night = 1 - light;
    for (const p of petals) {
      if (p.state === "on" || p.glow < 0.01) continue;
      const g = Math.min(p.glow, 1.4);
      if (p.pos[2] < 1.5 && night > 0.02) {
        // on the page, right behind it as seen from the camera
        const k = EYE / (EYE - p.pos[2]);
        const under: Vec3 = [p.pos[0] * k, p.pos[1] * k, 0.06];
        put(under, under, 2, px * 1.25, 0.017 * g * night * p.firefly, 0.0072 * g * night * p.firefly, 0.0011 * g * night * p.firefly, Math.max(p.pos[2], 0.2));
      }
      const back = 0.011;
      const tail: Vec3 = [p.pos[0] - p.vel[0] * back, p.pos[1] - p.vel[1] * back, p.pos[2] - p.vel[2] * back];
      put(p.pos, tail, 0, dot * (0.8 + 0.4 * p.firefly), g, g * (0.62 + 0.08 * p.seed), g * (0.2 + 0.08 * p.seed), Math.min(1, g));
    }
    for (const m of dust) {
      if (!m.alive || m.wait > 0 || m.glow < 0.01) continue;
      const back = 0.012;
      const g = Math.min(1, m.glow * mix(0.8, 1.6, m.hot));
      const tail: Vec3 = [m.pos[0] - m.vel[0] * back, m.pos[1] - m.vel[1] * back, m.pos[2] - m.vel[2] * back];
      put(m.pos, tail, 1, Math.max(dot * 0.42, 0.5 * scale), g, g * mix(0.78, 0.7, m.hot), g * mix(0.5, 0.3, m.hot), g);
    }
    if (n) glowMesh.fill(glowRows.subarray(0, n * 12));
    return n;
  }

  /** The fireflies nearest the flower light it up. */
  function lamps(head: Head) {
    const near = petals
      .filter((p) => p.state !== "on" && p.glow > 0.02)
      .map((p) => {
        const d2 = (p.pos[0] - head.at[0]) ** 2 + (p.pos[1] - head.at[1]) ** 2 + (p.pos[2] - head.at[2]) ** 2;
        return { p, k: (p.glow / (d2 + 0.07)) * Math.exp(-d2 * 0.6) };
      })
      .sort((a, b) => b.k - a.k);
    const out: number[] = [];
    for (let i = 0; i < 6; i++) {
      const p = near[i]?.p;
      if (p) out.push(p.pos[0], p.pos[1], Math.max(p.pos[2], 0.1), (p === companion ? 0.1 : 0.036) * p.glow * mix(1, 0.12, day));
      else out.push(0, 0, 9, 0);
    }
    return out;
  }

  const lightMatrices = new Float32Array(LIGHTS.flat(2));
  /**
   * Draws the first few things, or all of them, and says whether that was everything. The graphics chip gets each
   * material ready the first time it's drawn, which takes a moment, so it starts with one and adds one a frame.
   */
  function draw(parts = Infinity) {
    const next = () => parts-- > 0;
    const head = headPose();
    const light = smoother(day);
    const petalCount = fillPetals(head, light);
    const glowCount = fillGlows(light);
    const nearby = lamps(head);
    const at: Quat = [...head.at, head.scale];

    const use = (s: ReturnType<typeof program>, casting: boolean) => {
      gl.useProgram(s.p);
      gl.uniform1i(s.at("uCasting"), casting ? 1 : 0);
      if (s === seedShader) {
        gl.uniform4fv(s.at("uTurn"), head.turn);
        gl.uniform4fv(s.at("uAt"), at);
      }
    };

    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);

    // 1. what each light can see
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowBuffer);
    gl.viewport(0, 0, tile * TILES_X, tile * TILES_Y);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.2, 2);
    gl.enable(gl.SCISSOR_TEST);
    for (const shader of [trackShader, petalShader, seedShader]) {
      if (!next()) break;
      use(shader, true);
      for (let i = 0; i < LIGHTS.length; i++) {
        const [x, y] = [(i % TILES_X) * tile, Math.floor(i / TILES_X) * tile];
        gl.viewport(x, y, tile, tile);
        gl.scissor(x, y, tile, tile);
        gl.uniformMatrix3fv(shader.at("uLight"), false, lightMatrices.subarray(i * 9, i * 9 + 9));
        if (shader === trackShader) {
          gl.bindVertexArray(trackVao);
          gl.drawElements(gl.TRIANGLES, track.index.length, gl.UNSIGNED_SHORT, 0);
        } else if (shader === petalShader) petalMesh.draw(petalCount);
        else seedMesh.draw(1); // the dome under the seeds is enough of a shadow
      }
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.POLYGON_OFFSET_FILL);

    // 2. the picture
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.bindTexture(gl.TEXTURE_2D, shadows);
    for (const shader of [petalShader, seedShader, trackShader]) {
      if (!next()) break;
      use(shader, false);
      gl.uniform1i(shader.at("uShadows"), 0);
      gl.uniformMatrix3fv(shader.at("uLights"), false, lightMatrices);
      gl.uniform2f(shader.at("uHalf"), halfW, halfH);
      gl.uniform2f(shader.at("uOffset"), offX, offY);
      gl.uniform3fv(shader.at("uHead"), head.at);
      gl.uniform1f(shader.at("uDay"), light);
      gl.uniform1f(shader.at("uFlash"), Math.exp(-(((sinceBloom - 0.1) / 0.2) ** 2)) * 0.9);
      gl.uniform4fv(shader.at("uLamps"), nearby);
      if (shader === petalShader) petalMesh.draw(petalCount);
      else if (shader === seedShader) {
        gl.uniform1f(shader.at("uTime"), clock);
        seedMesh.draw(seedCount);
      } else {
        gl.bindVertexArray(trackVao);
        gl.drawElements(gl.TRIANGLES, track.index.length, gl.UNSIGNED_SHORT, 0);
      }
    }

    // 3. everything that glows, added on top
    if (next() && (glowCount || warm)) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.useProgram(glowShader.p);
      gl.uniform1i(glowShader.at("uCasting"), 0);
      gl.uniform2f(glowShader.at("uHalf"), halfW, halfH);
      gl.uniform2f(glowShader.at("uOffset"), offX, offY);
      gl.uniform2f(glowShader.at("uScreen"), canvas.width / 2, canvas.height / 2);
      gl.uniform1f(glowShader.at("uSoft"), roam === "page" ? 0.94 : 0.6);
      gl.uniform1f(glowShader.at("uAmber"), dark ? 0 : smooth(sinceClick, 0, 0.3));
      glowMesh.draw(Math.max(1, glowCount)); // while it gets ready there may be none, and an empty one will do
      gl.depthMask(true);
    }
    gl.bindVertexArray(null);
    return parts >= 0;
  }

  // ---- the loop: runs while there's something to see, sleeps when there isn't
  let frame = 0;
  let last = 0;
  let onScreen = true;
  let gone = false;
  let warm = still ? 0 : 1; // how much of the picture it has got ready, then 0
  let drawing: WebGLSync | null = null; // tells when the last part is done

  // a slow device gets a softer picture rather than a slow one, unless softer turns out to be no quicker
  const sharpest = sharpness;
  const softest = Math.min(sharpest, 0.85);
  const gaps: number[] = [];
  let atFirst = 0;
  let tried = false;
  function keepPace(gap: number) {
    if (tried || gaps.push(gap) < 12) return;
    const usual = gaps.sort((a, b) => a - b)[6]!;
    gaps.length = 0;
    if (usual < 0.02) return;
    if (sharpness === sharpest) atFirst = usual;
    if (sharpness > softest) sharpness = Math.max(softest, sharpness * 0.75);
    else {
      tried = true;
      if (usual > atFirst * 0.8) sharpness = sharpest;
    }
    place();
  }

  const busy = () => {
    if (!onScreen || gone) return false;
    if (still) return day !== (dark ? 0 : 1) || folded !== (dark ? 1 : 0) || Math.abs(press - (pressed ? 1 : 0)) > 0.002;
    return away > 0 || day < 1 || sinceClick < 3 || sinceBloom < 1.5 || sincePointer < 1.5 || Math.abs(press - (pressed ? 1 : 0)) > 0.002;
  };
  let warmWaited = 0;
  function tick(now: number) {
    frame = 0;
    if (warm) {
      last = now;
      const syncReady =
        !drawing ||
        warmWaited >= 4 ||
        gl.getSyncParameter(drawing, gl.SYNC_STATUS) === gl.SIGNALED;
      if (syncReady) {
        warmWaited = 0;
        if (draw(warm++)) {
          warm = 0;
          canvas.style.opacity = "1";
          if (drawing) {
            gl.deleteSync(drawing);
            drawing = null;
          }
        } else {
          if (drawing) gl.deleteSync(drawing);
          drawing = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
        }
      } else {
        warmWaited++;
      }
      if (warm || busy()) frame = requestAnimationFrame(tick);
      return;
    }
    const gap = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (gap > 0) {
      keepPace(gap);
      const steps = Math.max(1, Math.ceil(gap * 90));
      for (let i = 0; i < steps; i++) step(gap / steps);
    }
    if (roam === "page") place();
    draw();
    if (busy()) frame = requestAnimationFrame(tick);
  }
  function wake() {
    if (frame || gone || !onScreen) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  const onPointer = (e: PointerEvent) => {
    const b = button.getBoundingClientRect();
    const x = (e.clientX - b.left - b.width / 2) / unit;
    const y = -(e.clientY - b.top - b.height / 2) / unit;
    const near = Math.abs(x) < halfW + 1 && Math.abs(y) < halfH + 1;
    if (near || pointer) sincePointer = 0;
    pointer = near ? [x, y] : null;
    if (sincePointer === 0) wake();
  };
  const onLeave = () => {
    pointer = null;
    sincePointer = 0;
    wake();
  };
  const onResize = () => {
    place();
    if (!frame) draw();
  };
  if (!still) {
    window.addEventListener("pointermove", onPointer, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
  }
  const resize = new ResizeObserver(onResize);
  resize.observe(button);
  if (roam instanceof HTMLElement) resize.observe(roam);
  if (roam === "page") window.addEventListener("resize", onResize);
  const watch = new IntersectionObserver(([entry]) => {
    onScreen = roam === "page" || (entry?.isIntersecting ?? true);
    if (onScreen && busy()) wake();
  });
  watch.observe(button);

  button.appendChild(canvas);
  place();
  if (dark) {
    pickHomes();
    for (const p of petals) {
      p.state = "flying";
      p.age = 9;
      p.pos = [...p.home];
      p.body = 0;
    }
  }
  onLight?.(day, headX() * unit);
  if (still) draw();
  else frame = requestAnimationFrame(tick);
  if (busy()) wake();

  return {
    set,
    press(down) {
      pressed = down;
      wake();
    },
    destroy() {
      gone = true;
      cancelAnimationFrame(frame);
      if (drawing) {
        gl.deleteSync(drawing);
        drawing = null;
      }
      window.removeEventListener("pointermove", onPointer);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("resize", onResize);
      resize.disconnect();
      watch.disconnect();
    },
  };
}

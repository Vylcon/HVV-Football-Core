import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  clamp,
  forEachSeat,
  GOAL_DIMS,
  GraphicsQualityTier,
  lerp,
  makeCanvasTexture,
  makeRng,
  PITCH_DIMS,
  smooth01,
  STADIUM_STANDS,
  STADIUM_TIERS,
  TAU,
} from './fifacherUtils';
import { TOWER_X, TOWER_Y, TOWER_Z } from './lightingRig';

const HL = PITCH_DIMS.halfX; // 30
const HW = PITCH_DIMS.halfZ; // 19
const FIELD_W = PITCH_DIMS.fieldW; // 69
const FIELD_D = PITCH_DIMS.fieldD; // 47

// 16 stripes across 60m length -> 3.75m each
const STRIPE = 3.75;
const STRIPE_EDGE = 0.08;
const BLADE_MID = 2.55;
const BLADE_NEAR = 1.13;
const BLADE_AX = 1.0;
const BLADE_AZ = 1.8;
const NEAR_ROT = 0.3927;
const WEAR_TILE = 6.0;

const PAINT_W = 0.24;
const PAINT_HW = PAINT_W / 2;
const PAINT_TILE = 3.6;

const NET_TILE = 0.312;
const NET_CELLS = 6;
const NET_R = Math.SQRT1_2 / NET_TILE;
const WIND_YAW = -0.35;

const mergeAll = (list: THREE.BufferGeometry[]) =>
  mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)), false);

// ---------------------------------------------------------------------------
// Turf & Paint procedural helpers
// ---------------------------------------------------------------------------
function fieldMap(W: number, H: number) {
  const sx = W / FIELD_W;
  const sy = H / FIELD_D;
  return {
    sx,
    sy,
    px: (x: number) => (x + FIELD_W / 2) * sx,
    pz: (z: number) => (z + FIELD_D / 2) * sy,
  };
}

function drawGrassAlbedo(
  g: CanvasRenderingContext2D,
  W: number,
  H: number,
  rng: () => number,
  hi: boolean
) {
  const { sx, sy, px, pz } = fieldMap(W, H);
  g.fillStyle = 'hsl(115, 37%, 18.5%)';
  g.fillRect(0, 0, W, H);

  // Apron: deeper tone + perpendicular cross-mow behind the goals
  g.fillStyle = 'rgba(6, 22, 12, 0.20)';
  g.fillRect(0, 0, px(-HL), H);
  g.fillRect(px(HL), 0, W - px(HL), H);
  g.fillRect(px(-HL), 0, px(HL) - px(-HL), pz(-HW));
  g.fillRect(px(-HL), pz(HW), px(HL) - px(-HL), H - pz(HW));

  for (let z = -FIELD_D / 2; z < FIELD_D / 2; z += 2.6) {
    const light = Math.round((z + FIELD_D / 2) / 2.6) % 2 === 0;
    g.fillStyle = light ? 'rgba(228, 250, 214, 0.045)' : 'rgba(0, 12, 0, 0.05)';
    const h3 = pz(z + 2.6) - pz(z);
    g.fillRect(0, pz(z), px(-HL), h3);
    g.fillRect(px(HL), pz(z), W - px(HL), h3);
  }

  const blob = (x: number, z: number, r: number, color: string) => {
    const rp = r * sx;
    const grd = g.createRadialGradient(px(x), pz(z), 0, px(x), pz(z), rp);
    grd.addColorStop(0, color);
    grd.addColorStop(0.6, color.replace(/([\d.]+)\)$/, (_, a) => `${parseFloat(a) * 0.45})`));
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(px(x) - rp, pz(z) - rp, rp * 2, rp * 2);
  };

  const macro: Array<[number, number, number, string]> = [
    [-20, -10, 22, 'rgba(16, 54, 44, 0.20)'],
    [16, 11, 24, 'rgba(14, 50, 40, 0.17)'],
    [-3, 17, 19, 'rgba(158, 172, 96, 0.11)'],
    [25, -13, 19, 'rgba(150, 168, 92, 0.09)'],
    [-28, 5, 17, 'rgba(12, 48, 38, 0.15)'],
    [8, -18, 17, 'rgba(148, 166, 92, 0.08)'],
  ];
  for (const [x, z, r, c] of macro) blob(x, z, r, c);

  for (let i = 0; i < 14; i++) {
    const x = (rng() * 2 - 1) * 32;
    const z = (rng() * 2 - 1) * 21;
    const warm = rng() < 0.5;
    blob(x, z, 8 + rng() * 11, warm ? 'rgba(166,184,100,0.07)' : 'rgba(14,52,40,0.09)');
  }

  const nBlob = hi ? 90 : 40;
  for (let i = 0; i < nBlob; i++) {
    const x = (rng() * 2 - 1) * 33;
    const z = (rng() * 2 - 1) * 22;
    const warm = rng() < 0.5;
    const a = (0.035 + rng() * 0.055).toFixed(3);
    blob(x, z, 1.8 + rng() * 4.5, warm ? `rgba(172,190,104,${a})` : `rgba(16,54,36,${a})`);
  }

  // Goalmouth & penalty spot wear
  const wear = (x: number, z: number, rx: number, rz: number, alpha: number, col: string) => {
    g.save();
    g.translate(px(x), pz(z));
    g.scale(rx * sx, rz * sy);
    const grd = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    grd.addColorStop(0, `rgba(${col},${alpha})`);
    grd.addColorStop(0.55, `rgba(${col},${(alpha * 0.55).toFixed(3)})`);
    grd.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = grd;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  };

  const SOIL = '138,116,78';
  wear(-(HL - 0.8), 0, 2.8, 4.4, 0.25, SOIL);
  wear(HL - 0.8, 0, 2.8, 4.4, 0.25, SOIL);
  wear(0, 0, 2.2, 2.2, 0.13, SOIL);
  wear(-(HL - PITCH_DIMS.penSpotDist), 0, 0.9, 0.9, 0.2, SOIL);
  wear(HL - PITCH_DIMS.penSpotDist, 0, 0.9, 0.9, 0.2, SOIL);

  for (const s of [-1, 1]) {
    for (const zs of [-1, 1]) {
      wear(s * HL, zs * (GOAL_DIMS.width / 2 + GOAL_DIMS.postR), 0.42, 0.42, 0.5, '5,12,8');
    }
    wear(s * (HL + GOAL_DIMS.depth * 0.9), 0, 0.65, GOAL_DIMS.width / 2 + 0.2, 0.3, '5,12,8');
  }

  g.globalCompositeOperation = 'overlay';
  const nStreak = hi ? 900 : 380;
  for (let i = 0; i < nStreak; i++) {
    const x = rng() * W;
    const y = rng() * H;
    const len = (24 + rng() * 80) * (H / 1200);
    const v = rng() < 0.5 ? 178 : 74;
    g.strokeStyle = `rgba(${v},${v},${v},${(0.03 + rng() * 0.05).toFixed(3)})`;
    g.lineWidth = 3 + rng() * 5;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rng() * 2 - 1) * 4, y + len);
    g.stroke();
  }
  g.globalCompositeOperation = 'source-over';

  const edge = 2.6;
  const dark = 'rgba(4, 11, 7, 0.24)';
  const clear = 'rgba(4, 11, 7, 0)';
  const fade = (x0: number, y0: number, x1: number, y1: number, rx: number, ry: number, rw: number, rh: number) => {
    const grd = g.createLinearGradient(x0, y0, x1, y1);
    grd.addColorStop(0, dark);
    grd.addColorStop(1, clear);
    g.fillStyle = grd;
    g.fillRect(rx, ry, rw, rh);
  };
  fade(0, 0, edge * sx, 0, 0, 0, edge * sx, H);
  fade(W, 0, W - edge * sx, 0, W - edge * sx, 0, edge * sx, H);
  fade(0, 0, 0, edge * sy, 0, 0, W, edge * sy);
  fade(0, H, 0, H - edge * sy, 0, H - edge * sy, W, edge * sy);
}

function drawGrassRoughness(g: CanvasRenderingContext2D, W: number, H: number, rng: () => number) {
  const { sx, px, pz } = fieldMap(W, H);
  g.fillStyle = 'rgb(206,206,206)';
  g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(230,230,230,0.75)';
  g.fillRect(0, 0, px(-HL), H);
  g.fillRect(px(HL), 0, W - px(HL), H);
  g.fillRect(px(-HL), 0, px(HL) - px(-HL), pz(-HW));
  g.fillRect(px(-HL), pz(HW), px(HL) - px(-HL), H - pz(HW));

  for (let i = 0; i < 48; i++) {
    const x = (rng() * 2 - 1) * 33;
    const z = (rng() * 2 - 1) * 22;
    const r = (3 + rng() * 14) * sx;
    const v = rng() < 0.5 ? 238 : 168;
    const grd = g.createRadialGradient(px(x), pz(z), 0, px(x), pz(z), r);
    grd.addColorStop(0, `rgba(${v},${v},${v},0.3)`);
    grd.addColorStop(1, `rgba(${v},${v},${v},0)`);
    g.fillStyle = grd;
    g.fillRect(px(x) - r, pz(z) - r, r * 2, r * 2);
  }
}

function tileNoise(size: number, cells: number, rng: () => number): Float32Array {
  const g = new Float32Array(cells * cells);
  for (let i = 0; i < g.length; i++) g[i] = rng();
  const out = new Float32Array(size * size);
  const s = cells / size;
  for (let y = 0; y < size; y++) {
    const fy = y * s;
    const y0 = Math.floor(fy);
    const ty = fy - y0;
    const wy = ty * ty * (3 - 2 * ty);
    const r0 = (((y0 % cells) + cells) % cells) * cells;
    const r1 = ((((y0 + 1) % cells) + cells) % cells) * cells;
    for (let x = 0; x < size; x++) {
      const fx = x * s;
      const x0 = Math.floor(fx);
      const tx = fx - x0;
      const wx = tx * tx * (3 - 2 * tx);
      const c0 = ((x0 % cells) + cells) % cells;
      const c1 = (((x0 + 1) % cells) + cells) % cells;
      const top = g[r0 + c0] + (g[r0 + c1] - g[r0 + c0]) * wx;
      const bot = g[r1 + c0] + (g[r1 + c1] - g[r1 + c0]) * wx;
      out[y * size + x] = top + (bot - top) * wy;
    }
  }
  return out;
}

function drawBladePack(c: CanvasRenderingContext2D, w: number, h: number, rng: () => number) {
  const size = w;
  const hcv = document.createElement('canvas');
  hcv.width = hcv.height = size;
  const hc = hcv.getContext('2d')!;

  const wrapped = (x: number, y: number, r: number, fn: (X: number, Y: number) => void) => {
    for (let ox = -1; ox <= 1; ox++) {
      const X = x + ox * size;
      if (X + r < 0 || X - r > size) continue;
      for (let oy = -1; oy <= 1; oy++) {
        const Y = y + oy * size;
        if (Y + r < 0 || Y - r > size) continue;
        fn(X, Y);
      }
    }
  };

  {
    const n1 = tileNoise(size, 13, rng);
    const n2 = tileNoise(size, 27, rng);
    const n3 = tileNoise(size, 59, rng);
    const img = hc.createImageData(size, size);
    const d = img.data;
    for (let i = 0; i < size * size; i++) {
      const v = 0.47 + 0.22 * (n1[i] * 2 - 1) + 0.115 * (n2[i] * 2 - 1) + 0.05 * (n3[i] * 2 - 1);
      const b = clamp(v * 255, 0, 255);
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = b;
      d[i * 4 + 3] = 255;
    }
    hc.putImageData(img, 0, 0);
  }

  hc.lineCap = 'round';
  const blades = Math.round(size * 24);
  for (let i = 0; i < blades; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const lr = rng();
    const len = size * (0.011 + (lr < 0.86 ? rng() * 0.03 : 0.036 + rng() * 0.045));
    const lean = (rng() * 2 - 1) * len * 0.42;
    const wdt = Math.max(0.7, (size / 420) * (0.5 + rng() * 1.5));
    const tip = rng() < 0.5 ? 168 + rng() * 84 : 78 - rng() * 56;
    const r = len + wdt;
    wrapped(x, y, r, (X, Y) => {
      const grd = hc.createLinearGradient(X, Y, X + lean, Y - len);
      grd.addColorStop(0, 'rgba(120,120,120,0)');
      grd.addColorStop(0.3, `rgba(${tip | 0},${tip | 0},${tip | 0},0.24)`);
      grd.addColorStop(1, `rgba(${tip | 0},${tip | 0},${tip | 0},0.72)`);
      hc.strokeStyle = grd;
      hc.lineWidth = wdt;
      hc.beginPath();
      hc.moveTo(X, Y);
      hc.lineTo(X + lean, Y - len);
      hc.stroke();
    });
  }

  {
    const img = hc.getImageData(0, 0, size, size);
    const d = img.data;
    for (let i = 0; i < size * size; i++) {
      const n = (rng() * 2 - 1) * 12;
      const v = clamp(d[i * 4] + n, 0, 255);
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
    }
    hc.putImageData(img, 0, 0);
  }

  const bcv = document.createElement('canvas');
  const bs = Math.max(8, size >> 4);
  bcv.width = bcv.height = bs;
  bcv.getContext('2d')!.drawImage(hcv, 0, 0, bs, bs);
  const bfull = document.createElement('canvas');
  bfull.width = bfull.height = size;
  const bfc = bfull.getContext('2d')!;
  bfc.imageSmoothingEnabled = true;
  bfc.drawImage(bcv, 0, 0, size, size);
  const blur = bfc.getImageData(0, 0, size, size).data;

  const src = hc.getImageData(0, 0, size, size).data;
  const out = c.createImageData(w, h);
  const o = out.data;
  const at = (x: number, y: number) =>
    src[((((y % size) + size) % size) * size + (((x % size) + size) % size)) * 4] / 255;
  const strength = 3.4;
  let bSum = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = at(x - 1, y - 1), t = at(x, y - 1), tr = at(x + 1, y - 1);
      const l = at(x - 1, y), r = at(x + 1, y);
      const bl = at(x - 1, y + 1), b = at(x, y + 1), br = at(x + 1, y + 1);
      const dx = (tr + 2 * r + br - tl - 2 * l - bl) * 0.25 * strength;
      const dy = (bl + 2 * b + br - tl - 2 * t - tr) * 0.25 * strength;
      const i = (y * size + x) * 4;
      o[i] = clamp((-dx * 0.5 + 0.5) * 255, 0, 255);
      o[i + 1] = clamp((dy * 0.5 + 0.5) * 255, 0, 255);
      const bv = 0.5 + (blur[i] / 255 - 0.47) * 1.35 + (src[i] / 255 - 0.47) * 0.35;
      o[i + 2] = clamp(bv * 255, 30, 250);
      bSum += o[i + 2];
      o[i + 3] = 255;
    }
  }
  const shift = 127.5 - bSum / (size * size);
  if (Math.abs(shift) > 0.5) {
    for (let i = 0; i < size * size; i++) o[i * 4 + 2] = clamp(o[i * 4 + 2] + shift, 0, 255);
  }
  c.putImageData(out, 0, 0);
}

function drawWearSheet(g: CanvasRenderingContext2D, W: number, H: number, rng: () => number) {
  g.clearRect(0, 0, W, H);
  const mPerPx = WEAR_TILE / W;
  const wrapped = (x: number, y: number, r: number, fn: (X: number, Y: number) => void) => {
    for (let ox = -1; ox <= 1; ox++) {
      const X = x + ox * W;
      if (X + r < 0 || X - r > W) continue;
      for (let oy = -1; oy <= 1; oy++) {
        const Y = y + oy * H;
        if (Y + r < 0 || Y - r > H) continue;
        fn(X, Y);
      }
    }
  };
  for (let i = 0; i < 16; i++) {
    const x = rng() * W, y = rng() * H;
    const rr = (0.07 + rng() * 0.12) / mPerPx;
    const ang = rng() * TAU;
    wrapped(x, y, rr * 2, (X, Y) => {
      g.save();
      g.translate(X, Y);
      g.rotate(ang);
      g.fillStyle = `rgba(${68 + ((rng() * 24) | 0)},${52 + ((rng() * 18) | 0)},38,${(0.46 + rng() * 0.24).toFixed(2)})`;
      g.beginPath();
      g.ellipse(0, 0, rr, rr * 0.62, 0, 0, TAU);
      g.fill();
      g.strokeStyle = 'rgba(38,28,18,0.5)';
      g.lineWidth = Math.max(1, rr * 0.09);
      g.stroke();
      g.fillStyle = 'rgba(46,62,32,0.85)';
      g.beginPath();
      g.ellipse(rr * 0.85, rr * 0.1, rr * 0.62, rr * 0.42, 0.3, 0, TAU);
      g.fill();
      g.restore();
    });
  }
}

function drawPaint(g: CanvasRenderingContext2D, W: number, H: number, rng: () => number) {
  const mkNoise = (freqs: number[]) => {
    const terms = freqs.map((f) => [f, rng() * TAU, 1 / Math.pow(f, 0.62)]);
    const wsum = terms.reduce((s, t) => s + t[2], 0);
    return (u: number) => {
      let s = 0;
      for (const [f, p, a] of terms) s += a * Math.sin(u * TAU * f + p);
      return s / wsum;
    };
  };
  const ragTop = mkNoise([3, 7, 13, 29, 61, 127]);
  const ragBot = mkNoise([5, 11, 23, 47, 97, 151]);
  const body = mkNoise([2, 5, 9, 19]);
  const core = PITCH_DIMS.lineWidth / PAINT_W / 2;
  const ampV = 0.016 / PAINT_W;
  const wetM = 0.036;
  const img = g.createImageData(W, H);
  const d = img.data;
  for (let x = 0; x < W; x++) {
    const u = x / W;
    const et = 0.5 - core + ragTop(u) * ampV;
    const eb = 0.5 + core - ragBot(u) * ampV;
    const bv = body(u);
    for (let y = 0; y < H; y++) {
      const v = (y + 0.5) / H;
      const i = (y * W + x) * 4;
      let R: number, G: number, B: number, A: number;
      if (v > et && v < eb) {
        const speck = (rng() - 0.5) * 10;
        R = 214 + bv * 7 + speck;
        G = 210 + bv * 6 + speck;
        B = 197 + bv * 5 + speck;
        A = 255;
        const dIn = Math.min(v - et, eb - v) * PAINT_W;
        if (dIn < 0.016) {
          const bite = 1 - dIn / 0.016;
          if (rng() < bite * 0.5) {
            R -= 60 * bite; G -= 44 * bite; B -= 62 * bite;
            A = 255 - 90 * bite * rng();
          }
        }
      } else {
        const dOut = (v < et ? et - v : v - eb) * PAINT_W;
        const k = clamp(1 - dOut / wetM, 0, 1);
        const soft = k * k;
        R = 52; G = 60; B = 42;
        A = 255 * soft * 0.6 * (0.75 + 0.5 * rng());
        if (dOut < 0.02 && rng() < 0.05) {
          R = 210; G = 208; B = 198; A = 150 * soft;
        }
      }
      d[i] = clamp(R, 0, 255);
      d[i + 1] = clamp(G, 0, 255);
      d[i + 2] = clamp(B, 0, 255);
      d[i + 3] = clamp(A, 0, 255);
    }
  }
  g.putImageData(img, 0, 0);
}

const GRASS_DECL = /* glsl */ `
uniform sampler2D uBlade;
uniform sampler2D uWear;
varying vec3 vWPos;
float gSq;
float gLay;
float gWear;
float gNearW;
vec4  gMid;
vec4  gNear;
`;

const GRASS_SURFACE = /* glsl */ `{
  vec2 wp = vWPos.xz;
  float wander = 0.25 * sin(wp.y * 0.05) + 0.12 * sin(wp.y * 0.14 + 1.9) + 0.05 * sin(wp.y * 0.34 + 0.7);
  float scH = (wp.x + 30.0 + wander) / ${(STRIPE * 2).toFixed(3)};
  float hp = fract(scH);
  float eh = clamp(max(${(STRIPE_EDGE / (STRIPE * 2)).toFixed(6)}, fwidth(scH) * 0.6), 0.0, 0.24);
  gSq = -1.0 + 2.0 * smoothstep(0.0, eh, hp) - 2.0 * smoothstep(0.5, 0.5 + eh, hp);

  vec2 vdxz = wp - cameraPosition.xz;
  float vlen = max(length(vdxz), 1e-4);
  gLay = clamp((vdxz.y / vlen) * gSq, -1.0, 1.0);
  diffuseColor.rgb *= 1.0 + gSq * 0.038 + gLay * 0.110;
  diffuseColor.rgb *= mix(vec3(1.022, 1.012, 0.962), vec3(0.968, 1.015, 1.026), gSq * 0.5 + 0.5);

  gMid = texture2D(uBlade, wp * vec2(${(1 / (BLADE_MID * BLADE_AX)).toFixed(6)}, ${(1 / (BLADE_MID * BLADE_AZ)).toFixed(6)}));
  diffuseColor.rgb *= 1.0 + (gMid.b - 0.5) * 0.34;

  float dist = length(vViewPosition);
  gNearW = 1.0 - smoothstep(5.0, 44.0, dist);
  gNear = vec4(0.5, 0.5, 0.5, 1.0);
  if (gNearW > 0.002) {
    vec2 ns = wp * vec2(${(1 / (BLADE_NEAR * BLADE_AX)).toFixed(6)}, ${(1 / (BLADE_NEAR * BLADE_AZ)).toFixed(6)});
    gNear = texture2D(uBlade, vec2(
      ns.x * ${Math.cos(NEAR_ROT).toFixed(6)} - ns.y * ${Math.sin(NEAR_ROT).toFixed(6)},
      ns.x * ${Math.sin(NEAR_ROT).toFixed(6)} + ns.y * ${Math.cos(NEAR_ROT).toFixed(6)}));
    diffuseColor.rgb *= 1.0 + (gNear.b - 0.5) * 0.68 * gNearW;
  }

  float m = 1.0 - smoothstep(0.2, 1.0, length(vec2((abs(wp.x) - 29.0) / 2.6, wp.y / 4.2)));
  m = max(m, (1.0 - smoothstep(0.5, 1.05, length(wp) / 6.2)) * 0.5);
  m = max(m, (1.0 - smoothstep(0.25, 1.0, length(vec2(abs(wp.x) - 22.5, wp.y)) / 1.4)) * 0.75);
  m = max(m, 0.24);
  vec4 wr = texture2D(uWear, wp * ${(1 / WEAR_TILE).toFixed(6)});
  gWear = wr.a * m;
  diffuseColor.rgb = mix(diffuseColor.rgb, wr.rgb, gWear);
}`;

const GRASS_ROUGH = /* glsl */ `
roughnessFactor += gLay * 0.075 - gSq * 0.028 + gWear * 0.16;
roughnessFactor -= (gNear.b - 0.5) * gNearW * 0.24;
roughnessFactor = clamp(roughnessFactor, 0.20, 1.0);
`;

const GRASS_NORMAL = /* glsl */ `{
  vec3 wx = normalize((viewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
  vec3 wz = normalize((viewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
  vec2 nn = (gNear.rg - 0.5);
  nn = vec2(nn.x * ${Math.cos(NEAR_ROT).toFixed(6)} + nn.y * ${Math.sin(NEAR_ROT).toFixed(6)},
            -nn.x * ${Math.sin(NEAR_ROT).toFixed(6)} + nn.y * ${Math.cos(NEAR_ROT).toFixed(6)});
  vec2 nrm = (gMid.rg - 0.5) * 1.05 + nn * (2.4 * gNearW);
  nrm.y += gSq * 0.135;
  normal = normalize(normal + wx * nrm.x + wz * nrm.y);
}`;

function postExtrude(depthR: number, latR: number, height: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const a0 = -Math.PI * 0.62;
  const a1 = Math.PI * 0.62;
  const N = 26;
  s.moveTo(depthR * Math.cos(a0), latR * Math.sin(a0));
  for (let i = 1; i <= N; i++) {
    const a = lerp(a0, a1, i / N);
    s.lineTo(depthR * Math.cos(a), latR * Math.sin(a));
  }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: height, bevelEnabled: false, curveSegments: 1 });
  g.rotateX(-Math.PI / 2);
  return g;
}

function drawNetGrid(c: CanvasRenderingContext2D, w: number, h: number) {
  c.clearRect(0, 0, w, h);
  const cells = NET_CELLS;
  const step = w / cells;
  const lwPx = Math.max(1.0, (0.0021 / NET_TILE) * w);
  c.lineCap = 'butt';
  const pass = (width: number, style: string) => {
    c.strokeStyle = style;
    c.lineWidth = width;
    for (let i = 0; i < cells; i++) {
      const o = (i + 0.5) * step;
      c.beginPath(); c.moveTo(o, 0); c.lineTo(o, h); c.stroke();
      c.beginPath(); c.moveTo(0, o); c.lineTo(w, o); c.stroke();
    }
  };
  pass(lwPx * 1.8, 'rgba(126,140,158,0.26)');
  pass(lwPx, 'rgba(236,242,250,0.94)');
  c.fillStyle = 'rgba(246,250,255,0.94)';
  for (let i = 0; i < cells; i++) {
    for (let j = 0; j < cells; j++) {
      c.beginPath();
      c.arc((i + 0.5) * step, (j + 0.5) * step, lwPx * 0.62, 0, TAU);
      c.fill();
    }
  }
}

function drawNetShadowGrid(c: CanvasRenderingContext2D, w: number, h: number) {
  c.clearRect(0, 0, w, h);
  const cells = 2;
  const step = w / cells;
  const lwPx = (0.038 / NET_TILE) * w;
  c.strokeStyle = 'rgb(255,255,255)';
  c.lineWidth = lwPx;
  for (let i = 0; i < cells; i++) {
    const o = (i + 0.5) * step;
    c.beginPath(); c.moveTo(o, 0); c.lineTo(o, h); c.stroke();
    c.beginPath(); c.moveTo(0, o); c.lineTo(w, o); c.stroke();
  }
}

function netPanel(
  cols: number,
  rows: number,
  fn: (u: number, v: number, p: THREE.Vector3) => void,
  physW: number,
  physH: number
): THREE.BufferGeometry {
  const pts = new Float32Array((cols + 1) * (rows + 1) * 3);
  const uvs = new Float32Array((cols + 1) * (rows + 1) * 2);
  const idx: number[] = [];
  const p = new THREE.Vector3();
  let k = 0;
  let m = 0;
  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    for (let cIdx = 0; cIdx <= cols; cIdx++) {
      const u = cIdx / cols;
      fn(u, v, p);
      pts[k++] = p.x; pts[k++] = p.y; pts[k++] = p.z;
      const A = u * physW;
      const B = v * physH;
      uvs[m++] = (A + B) * NET_R;
      uvs[m++] = (B - A) * NET_R;
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let cIdx = 0; cIdx < cols; cIdx++) {
      const a = r * (cols + 1) + cIdx;
      const b = a + 1;
      const d = a + cols + 1;
      const e = d + 1;
      idx.push(a, b, d, b, e, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export interface PitchController {
  group: THREE.Group;
  triggerGoalNetRipple(sign: -1 | 1, impactZ: number, impactY: number, strength?: number): void;
  triggerGoalCelebrationFx(sign: -1 | 1, primaryHex?: string): void;
  update(dt: number): void;
  dispose(): void;
}

export function createFifacherPitch(
  scene: THREE.Scene,
  maxAniso: number,
  qualityTier: GraphicsQualityTier
): PitchController {
  const rng = makeRng(0x24029e37);
  const hi = qualityTier !== 'software';
  const mobile = qualityTier === 'mobile60';
  const ultra = qualityTier === 'ultra';
  const group = new THREE.Group();
  group.name = 'fifacher_pitch';

  const bladeSize = hi ? 512 : 256;
  const bladeTex = makeCanvasTexture(bladeSize, bladeSize, (c, w, h) => drawBladePack(c, w, h, rng), {
    colorSpace: THREE.NoColorSpace,
    anisotropy: Math.min(16, maxAniso),
  });
  const wearSize = hi ? 512 : 256;
  const wearTex = makeCanvasTexture(wearSize, wearSize, (c, w, h) => drawWearSheet(c, w, h, rng), {
    anisotropy: Math.min(8, maxAniso),
  });

  const texW = !hi ? 768 : mobile ? 1024 : 1536;
  const texH = Math.round((texW * FIELD_D) / FIELD_W / 2) * 2;
  const grassTex = makeCanvasTexture(texW, texH, (g, W, H) => drawGrassAlbedo(g, W, H, rng, hi), {
    anisotropy: Math.min(16, maxAniso),
    wrap: THREE.ClampToEdgeWrapping,
  });

  const rw = !hi ? 384 : mobile ? 512 : 768;
  const rh = Math.round((rw * FIELD_D) / FIELD_W / 2) * 2;
  const roughTex = makeCanvasTexture(rw, rh, (g, W, H) => drawGrassRoughness(g, W, H, rng), {
    colorSpace: THREE.NoColorSpace,
    anisotropy: Math.min(8, maxAniso),
    wrap: THREE.ClampToEdgeWrapping,
  });

  const grassGeo = new THREE.PlaneGeometry(FIELD_W, FIELD_D, 1, 1);
  grassGeo.rotateX(-Math.PI / 2);
  const grassMat = new THREE.MeshStandardMaterial({
    map: grassTex,
    roughnessMap: roughTex,
    roughness: 1.0,
    metalness: 0,
  });
  grassMat.onBeforeCompile = (shader) => {
    shader.uniforms.uBlade = { value: bladeTex };
    shader.uniforms.uWear = { value: wearTex };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${GRASS_DECL}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${GRASS_SURFACE}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${GRASS_ROUGH}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${GRASS_NORMAL}`);
  };
  grassMat.customProgramCacheKey = () => 'fifacher-hvv-turf-v1';

  const grass = new THREE.Mesh(grassGeo, grassMat);
  grass.name = 'grass';
  grass.receiveShadow = true;
  group.add(grass);

  // GPU wind-animated 3D instanced grass tufts across playing pitch for tactile ground relief
  let tuftGeo: THREE.BufferGeometry | null = null;
  let tuftMat: THREE.ShaderMaterial | null = null;
  const tuftUniforms = { uTime: { value: 0 } };
  if (hi) {
    // Crossed tapered V-tuft geometry (4 triangles per tuft)
    const tPos = new Float32Array([
      -0.019, 0.0, 0.0,    0.019, 0.0, 0.0,    0.0, 0.054, 0.012,
      -0.014, 0.0, -0.015, 0.014, 0.0, 0.015,  0.005, 0.046, -0.010,
    ]);
    const tHgt = new Float32Array([0, 0, 1, 0, 0, 1]);
    tuftGeo = new THREE.BufferGeometry();
    tuftGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3));
    tuftGeo.setAttribute('aTip', new THREE.BufferAttribute(tHgt, 1));
    tuftGeo.setIndex([0, 1, 2, 3, 4, 5]);

    const TUFT_COUNT = ultra ? 18000 : qualityTier === 'balanced' ? 11000 : 4500;
    const tuftCol = new Float32Array(TUFT_COUNT * 3);
    const tuftPhase = new Float32Array(TUFT_COUNT);
    const dummy = new THREE.Object3D();
    const stripeColA = new THREE.Color('#4f7c3f');
    const stripeColB = new THREE.Color('#608f4c');
    const tmpGrass = new THREE.Color();

    tuftMat = new THREE.ShaderMaterial({
      uniforms: tuftUniforms,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute float aTip;
        attribute vec3 aColor;
        attribute float aPhase;
        uniform float uTime;
        varying vec3 vColor;
        varying float vTip;
        #include <common>
        #include <fog_pars_vertex>
        void main() {
          vTip = aTip;
          vColor = aColor;
          vec3 pos = position;
          vec4 worldInst = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float sway = sin(uTime * 2.2 + worldInst.x * 0.35 + worldInst.z * 0.28 + aPhase) * 0.022
                     + sin(uTime * 4.1 + worldInst.x * 0.8 + aPhase * 1.7) * 0.008;
          pos.x += sway * aTip;
          pos.z += sway * 0.65 * aTip;
          vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(pos, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vTip;
        #include <common>
        #include <fog_pars_fragment>
        void main() {
          float tip = pow(max(vTip, 0.001), 0.72);
          vec3 rootAo = vColor * mix(0.88, 1.18, tip);
          // Subtle floodlight tip sheen without darkening the base into speckles
          rootAo += vec3(0.03, 0.055, 0.012) * pow(max(vTip, 0.001), 2.2);
          gl_FragColor = vec4(rootAo, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }
      `,
    });

    const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, TUFT_COUNT);
    tufts.frustumCulled = false;
    tufts.receiveShadow = true;

    for (let i = 0; i < TUFT_COUNT; i++) {
      const gx = (rng() * 2 - 1) * (HL + 0.6);
      const gz = (rng() * 2 - 1) * (HW + 0.6);
      dummy.position.set(gx, 0.002, gz);
      dummy.rotation.set((rng() - 0.5) * 0.18, rng() * TAU, (rng() - 0.5) * 0.18);
      const sc = 0.75 + rng() * 0.65;
      dummy.scale.set(sc, 0.68 + rng() * 0.55, sc);
      dummy.updateMatrix();
      tufts.setMatrixAt(i, dummy.matrix);

      const stripe = Math.floor((gx + 30.0) / STRIPE) % 2 === 0;
      tmpGrass.copy(stripe ? stripeColA : stripeColB);
      tmpGrass.offsetHSL((rng() - 0.5) * 0.03, (rng() - 0.5) * 0.06, (rng() - 0.5) * 0.05);
      tuftCol[i * 3] = tmpGrass.r;
      tuftCol[i * 3 + 1] = tmpGrass.g;
      tuftCol[i * 3 + 2] = tmpGrass.b;
      tuftPhase[i] = rng() * TAU;
    }
    tuftGeo.setAttribute('aColor', new THREE.InstancedBufferAttribute(tuftCol, 3));
    tuftGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(tuftPhase, 1));
    tufts.instanceMatrix.needsUpdate = true;
    group.add(tufts);
  }

  // Dark surround beyond grass apron
  const surShape = new THREE.Shape();
  surShape.moveTo(-64, -46);
  surShape.lineTo(64, -46);
  surShape.lineTo(64, 46);
  surShape.lineTo(-64, 46);
  surShape.closePath();
  const surHole = new THREE.Path();
  surHole.moveTo(-FIELD_W / 2, -FIELD_D / 2);
  surHole.lineTo(FIELD_W / 2, -FIELD_D / 2);
  surHole.lineTo(FIELD_W / 2, FIELD_D / 2);
  surHole.lineTo(-FIELD_W / 2, FIELD_D / 2);
  surHole.closePath();
  surShape.holes.push(surHole);
  const surGeo = new THREE.ShapeGeometry(surShape, 1);
  surGeo.rotateX(-Math.PI / 2);
  const surround = new THREE.Mesh(
    surGeo,
    new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.96, metalness: 0 })
  );
  surround.position.y = -0.04;
  surround.receiveShadow = true;
  group.add(surround);

  // Organic painted markings
  const lw = PITCH_DIMS.lineWidth;
  const parts: THREE.BufferGeometry[] = [];
  const flatGeo = (pos: Float32Array, uv: Float32Array, idx: number[]) => {
    const g = new THREE.BufferGeometry();
    const n = new Float32Array(pos.length);
    for (let i = 1; i < n.length; i += 3) n[i] = 1;
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  };
  const strip = (x0: number, z0: number, x1: number, z1: number) => {
    const dx = x1 - x0, dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const ux = dx / len, uz = dz / len;
    const px = -uz * PAINT_HW, pz = ux * PAINT_HW;
    const u0 = rng() * 7, u1 = u0 + len / PAINT_TILE;
    const pos = new Float32Array([
      x0 - px, 0, z0 - pz,
      x0 + px, 0, z0 + pz,
      x1 - px, 0, z1 - pz,
      x1 + px, 0, z1 + pz,
    ]);
    const uv = new Float32Array([u0, 0, u0, 1, u1, 0, u1, 1]);
    parts.push(flatGeo(pos, uv, [0, 1, 2, 1, 3, 2]));
  };
  const arc = (cx: number, cz: number, r: number, phi0: number, phiLen: number, segs: number) => {
    const n = (segs + 1) * 2;
    const pos = new Float32Array(n * 3);
    const uv = new Float32Array(n * 2);
    const idx: number[] = [];
    const u0 = rng() * 7;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const phi = phi0 + phiLen * t;
      const c = Math.cos(phi), s = Math.sin(phi);
      const uu = u0 + (r * phiLen * t) / PAINT_TILE;
      for (let k = 0; k < 2; k++) {
        const rr = r + (k === 0 ? PAINT_HW : -PAINT_HW);
        const o = i * 2 + k;
        pos[o * 3] = cx + c * rr;
        pos[o * 3 + 2] = cz + s * rr;
        uv[o * 2] = uu;
        uv[o * 2 + 1] = k;
      }
    }
    for (let i = 0; i < segs; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    parts.push(flatGeo(pos, uv, idx));
  };
  const spot = (cx: number, cz: number, r: number) => {
    const segs = 28;
    const pos = new Float32Array((segs + 1) * 3);
    const uv = new Float32Array((segs + 1) * 2);
    const idx: number[] = [];
    pos[0] = cx; pos[2] = cz; uv[0] = rng() * 7; uv[1] = 0.5;
    for (let i = 0; i < segs; i++) {
      const phi = (i / segs) * TAU;
      const o = i + 1;
      pos[o * 3] = cx + Math.cos(phi) * r;
      pos[o * 3 + 2] = cz + Math.sin(phi) * r;
      uv[o * 2] = uv[0] + (phi * r) / PAINT_TILE;
      uv[o * 2 + 1] = 0.5;
      idx.push(0, ((i + 1) % segs) + 1, i + 1);
    }
    parts.push(flatGeo(pos, uv, idx));
  };

  strip(-HL, -(HW - lw / 2), HL, -(HW - lw / 2));
  strip(-HL, HW - lw / 2, HL, HW - lw / 2);
  strip(-(HL - lw / 2), -HW, -(HL - lw / 2), HW);
  strip(HL - lw / 2, -HW, HL - lw / 2, HW);
  strip(0, -HW, 0, HW);

  for (const s of [-1, 1]) {
    const paX = s * (HL - PITCH_DIMS.penAreaDepth);
    const paZ = PITCH_DIMS.penAreaWidth / 2;
    strip(paX, -paZ, paX, paZ);
    strip(s * HL, -paZ, paX, -paZ);
    strip(s * HL, paZ, paX, paZ);

    const sbX = s * (HL - PITCH_DIMS.sixBoxDepth);
    const sbZ = PITCH_DIMS.sixBoxWidth / 2;
    strip(sbX, -sbZ, sbX, sbZ);
    strip(s * HL, -sbZ, sbX, -sbZ);
    strip(s * HL, sbZ, sbX, sbZ);

    spot(s * (HL - PITCH_DIMS.penSpotDist), 0, 0.13);
    const alpha = Math.acos((PITCH_DIMS.penAreaDepth - PITCH_DIMS.penSpotDist) / PITCH_DIMS.penArcR);
    const facing = s > 0 ? Math.PI : 0;
    arc(s * (HL - PITCH_DIMS.penSpotDist), 0, PITCH_DIMS.penArcR, facing - alpha, alpha * 2, 40);
  }
  arc(0, 0, PITCH_DIMS.centerCircleR, 0, TAU, 128);
  spot(0, 0, 0.14);
  arc(-HL, -HW, PITCH_DIMS.cornerArcR, 0, Math.PI / 2, 12);
  arc(-HL, HW, PITCH_DIMS.cornerArcR, -Math.PI / 2, Math.PI / 2, 12);
  arc(HL, -HW, PITCH_DIMS.cornerArcR, Math.PI / 2, Math.PI / 2, 12);
  arc(HL, HW, PITCH_DIMS.cornerArcR, Math.PI, Math.PI / 2, 12);

  const paintTex = makeCanvasTexture(1024, 64, (c, w, h) => drawPaint(c, w, h, rng), {
    anisotropy: Math.min(16, maxAniso),
  });
  paintTex.wrapS = THREE.RepeatWrapping;
  paintTex.wrapT = THREE.ClampToEdgeWrapping;
  const lineMat = new THREE.MeshStandardMaterial({
    map: paintTex,
    color: 0xffffff,
    roughness: 0.6,
    metalness: 0,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -8,
  });
  const lines = new THREE.Mesh(mergeAll(parts), lineMat);
  lines.name = 'pitch_lines';
  lines.position.y = 0.012;
  lines.receiveShadow = true;
  group.add(lines);
  parts.forEach((g) => g.dispose());

  // Elliptical flat-backed FIFAcher Goals + Diamond Nets
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.18,
    metalness: 0.25,
  });
  const netTex = makeCanvasTexture(256, 256, drawNetGrid, {
    anisotropy: Math.min(8, maxAniso),
  });
  const netShadowTex = makeCanvasTexture(128, 128, drawNetShadowGrid, {
    colorSpace: THREE.NoColorSpace,
    anisotropy: 1,
  });
  const netMat = new THREE.MeshStandardMaterial({
    map: netTex,
    color: 0xeef3f8,
    alphaTest: 0.14,
    roughness: 0.85,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const netDepthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: netShadowTex,
    alphaTest: 0.5,
  });

  const netRipples: Array<{
    geo: THREE.BufferGeometry;
    base: Float32Array;
    sign: -1 | 1;
    timer: number;
    duration: number;
    impactZ: number;
    impactY: number;
    strength: number;
    dirty: boolean;
  }> = [];

  const POST_D = GOAL_DIMS.postR * 1.18;
  const buildGoal = (sign: -1 | 1) => {
    const gx = sign * HL;
    const zn = GOAL_DIMS.halfZ + GOAL_DIMS.postR;
    const gh = GOAL_DIMS.height;
    const barY = gh + GOAL_DIMS.postR;
    const topRailD = GOAL_DIMS.depth * 0.44;
    const D = (v: number) => lerp(GOAL_DIMS.depth, topRailD, Math.pow(v, 1.35));
    const dip = (u: number) => 0.04 * Math.sin(Math.PI * u);

    const white: THREE.BufferGeometry[] = [];
    for (const zs of [-1, 1] as const) {
      const post = postExtrude(POST_D, GOAL_DIMS.postR, barY);
      if (sign > 0) post.rotateY(Math.PI);
      post.translate(gx, 0, zs * zn);
      white.push(post);

      for (let y = 0.16; y < gh - 0.12; y += 0.36) {
        const clip = new THREE.TorusGeometry(GOAL_DIMS.postR + 0.016, 0.011, 6, 14);
        clip.rotateX(Math.PI / 2);
        clip.translate(gx, y, zs * zn);
        white.push(clip);
      }

      const pts = [
        new THREE.Vector3(gx, barY, zs * zn),
        new THREE.Vector3(sign * (HL + 0.36), barY - 0.04, zs * zn),
      ];
      for (const t of [1, 0.8, 0.6, 0.4, 0.2, 0]) {
        pts.push(new THREE.Vector3(sign * (HL + D(t)), Math.max(gh * t, 0.02), zs * zn));
      }
      white.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 36, 0.03, 10));
    }

    const bar = postExtrude(POST_D, GOAL_DIMS.postR, zn * 2);
    bar.rotateX(Math.PI / 2);
    bar.translate(0, 0, -zn);
    if (sign > 0) bar.rotateY(Math.PI);
    bar.translate(gx, barY, 0);
    white.push(bar);

    for (let z = -zn + 0.22; z <= zn - 0.2; z += 0.44) {
      const clip = new THREE.TorusGeometry(GOAL_DIMS.postR + 0.018, 0.011, 6, 14);
      clip.translate(gx, barY, z);
      white.push(clip);
    }

    const railPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 12; i++) {
      const u = i / 12;
      railPts.push(new THREE.Vector3(sign * (HL + topRailD), gh - dip(u), lerp(-zn, zn, u)));
    }
    white.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPts), 24, 0.021, 8));

    const backBar = new THREE.CylinderGeometry(0.022, 0.022, zn * 2, 10);
    backBar.rotateX(Math.PI / 2);
    backBar.translate(sign * (HL + GOAL_DIMS.depth), 0.028, 0);
    white.push(backBar);

    const peg = (x: number, z: number) => {
      const p = new THREE.CylinderGeometry(0.014, 0.008, 0.16, 8);
      p.translate(x, 0.045, z);
      white.push(p);
      const hook = new THREE.TorusGeometry(0.03, 0.008, 5, 10);
      hook.rotateY(Math.PI / 2);
      hook.translate(x, 0.115, z);
      white.push(hook);
    };
    for (let i = 0; i <= 6; i++) peg(sign * (HL + GOAL_DIMS.depth), lerp(-zn + 0.15, zn - 0.15, i / 6));
    for (const zs of [-1, 1]) {
      peg(sign * (HL + GOAL_DIMS.depth * 0.62), zs * zn);
      peg(sign * (HL + GOAL_DIMS.depth * 0.3), zs * zn);
    }

    const frame = new THREE.Mesh(mergeAll(white), frameMat);
    frame.name = `goalFrame${sign > 0 ? 'E' : 'W'}`;
    frame.castShadow = hi;
    frame.receiveShadow = true;
    group.add(frame);
    white.forEach((g) => g.dispose());

    const panels: THREE.BufferGeometry[] = [];
    panels.push(
      netPanel(
        28,
        14,
        (u, v, p) => {
          const belly = 0.16 * Math.sin(Math.PI * u) * Math.pow(Math.max(Math.sin(Math.PI * v), 0), 1.5);
          const d = Math.max(D(v) - belly, 0.06);
          p.set(sign * (HL + d), v * (gh - dip(u)), lerp(-zn, zn, u));
        },
        zn * 2,
        2.7
      )
    );
    for (const zs of [-1, 1]) {
      panels.push(
        netPanel(
          14,
          12,
          (u, v, p) => {
            const zoff = 0.05 * Math.sin(Math.PI * u) * Math.sin(Math.PI * v);
            p.set(sign * (HL + u * D(v)), v * gh, zs * (zn - zoff));
          },
          GOAL_DIMS.depth,
          gh
        )
      );
    }
    panels.push(
      netPanel(
        28,
        8,
        (u, v, p) => {
          const sag = 0.03 * Math.sin(Math.PI * u) * Math.sin(Math.PI * v);
          p.set(sign * (HL + v * topRailD), gh - dip(u) * v - sag, lerp(-zn, zn, u));
        },
        zn * 2,
        topRailD
      )
    );
    const netGeo = mergeAll(panels);
    const net = new THREE.Mesh(netGeo, netMat);
    net.name = `goalNet${sign > 0 ? 'E' : 'W'}`;
    net.renderOrder = 4;
    net.castShadow = hi;
    net.customDepthMaterial = netDepthMat;
    group.add(net);
    netRipples.push({
      geo: netGeo,
      base: new Float32Array(netGeo.attributes.position.array),
      sign,
      timer: 0,
      duration: 1.55,
      impactZ: 0,
      impactY: 1.0,
      strength: 0,
      dirty: false,
    });
    panels.forEach((g) => g.dispose());
  };

  buildGoal(-1);
  buildGoal(1);

  // Corner flags
  const clothMat = new THREE.MeshStandardMaterial({
    color: 0xf5c400,
    emissive: 0xf5c400,
    emissiveIntensity: 0.06,
    roughness: 0.85,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2c2e33, roughness: 0.5, metalness: 0.4 });
  const clothBase = new THREE.PlaneGeometry(0.50, 0.32, 10, 5);
  clothBase.translate(0.27, 0, 0);
  const flags: Array<{ geo: THREE.PlaneGeometry; base: Float32Array; phase: number }> = [];
  const poleParts: THREE.BufferGeometry[] = [];
  for (const cx of [-HL, HL]) {
    for (const cz of [-HW, HW]) {
      const holder = new THREE.Group();
      holder.position.set(cx, 0, cz);
      holder.rotation.y = WIND_YAW;
      const geo = clothBase.clone();
      const cloth = new THREE.Mesh(geo, clothMat);
      cloth.position.y = 1.28;
      holder.add(cloth);
      group.add(holder);
      flags.push({ geo, base: new Float32Array(geo.attributes.position.array), phase: rng() * TAU });
      const pole = new THREE.CylinderGeometry(0.017, 0.022, 1.45, 10);
      pole.translate(cx, 0.725, cz);
      poleParts.push(pole);
      const knob = new THREE.SphereGeometry(0.03, 10, 8);
      knob.translate(cx, 1.46, cz);
      poleParts.push(knob);
    }
  }
  const poles = new THREE.Mesh(mergeAll(poleParts), poleMat);
  poles.castShadow = hi;
  group.add(poles);
  poleParts.forEach((g) => g.dispose());
  clothBase.dispose();

  // Goal Celebration Stadium Confetti / Spark Fountain (zero-GC preallocated InstancedMesh)
  const FX_COUNT = 160;
  const fxGeo = new THREE.PlaneGeometry(0.16, 0.08);
  const fxMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    side: THREE.DoubleSide,
    toneMapped: false,
    transparent: true,
    opacity: 0.94,
  });
  const fxMesh = new THREE.InstancedMesh(fxGeo, fxMat, FX_COUNT);
  fxMesh.frustumCulled = false;
  fxMesh.visible = false;
  group.add(fxMesh);

  const fxActive = new Uint8Array(FX_COUNT);
  const fxLife = new Float32Array(FX_COUNT);
  const fxMaxLife = new Float32Array(FX_COUNT);
  const fxPos = new Float32Array(FX_COUNT * 3);
  const fxVel = new Float32Array(FX_COUNT * 3);
  const fxRot = new Float32Array(FX_COUNT * 3);
  const fxDummy = new THREE.Object3D();
  const fxColGold = new THREE.Color('#f4c430').multiplyScalar(1.5);
  const fxColGreen = new THREE.Color('#00e075').multiplyScalar(1.4);
  const fxColWhite = new THREE.Color('#ffffff').multiplyScalar(1.5);
  const fxColAccent = new THREE.Color('#ffffff');

  scene.add(group);
  let time = 0;

  return {
    group,
    triggerGoalNetRipple(sign: -1 | 1, impactZ: number, impactY: number, strength = 1.0) {
      for (const nr of netRipples) {
        if (nr.sign === sign) {
          nr.timer = nr.duration;
          nr.impactZ = clamp(impactZ, -GOAL_DIMS.halfZ + 0.2, GOAL_DIMS.halfZ - 0.2);
          nr.impactY = clamp(impactY, 0.2, GOAL_DIMS.height - 0.15);
          nr.strength = clamp(strength, 0.4, 1.5);
          nr.dirty = true;
        }
      }
    },
    triggerGoalCelebrationFx(sign: -1 | 1, primaryHex = '#00A859') {
      fxColAccent.set(primaryHex).multiplyScalar(1.45);
      for (let i = 0; i < FX_COUNT; i++) {
        const cannonSide = i % 2 === 0 ? -1 : 1;
        fxActive[i] = 1;
        fxMaxLife[i] = 2.4 + rng() * 1.4;
        fxLife[i] = fxMaxLife[i];
        fxPos[i * 3] = sign * (HL + 2.3);
        fxPos[i * 3 + 1] = 0.35;
        fxPos[i * 3 + 2] = cannonSide * (GOAL_DIMS.halfZ + 1.45);
        fxVel[i * 3] = -sign * (1.2 + rng() * 4.5);
        fxVel[i * 3 + 1] = 6.5 + rng() * 6.5;
        fxVel[i * 3 + 2] = (rng() - 0.5) * 6.0 - cannonSide * (1.0 + rng() * 2.5);
        fxRot[i * 3] = rng() * TAU;
        fxRot[i * 3 + 1] = rng() * TAU;
        fxRot[i * 3 + 2] = rng() * TAU;
        const c = i % 3 === 0 ? fxColAccent : i % 3 === 1 ? fxColGold : rng() > 0.4 ? fxColGreen : fxColWhite;
        fxMesh.setColorAt(i, c);
      }
      if (fxMesh.instanceColor) fxMesh.instanceColor.needsUpdate = true;
      fxMesh.visible = true;
    },
    update(dt: number) {
      time += dt;
      tuftUniforms.uTime.value = time;

      if (fxMesh.visible) {
        let anyAlive = false;
        for (let i = 0; i < FX_COUNT; i++) {
          if (!fxActive[i]) {
            fxDummy.scale.setScalar(0);
            fxDummy.updateMatrix();
            fxMesh.setMatrixAt(i, fxDummy.matrix);
            continue;
          }
          fxLife[i] -= dt;
          if (fxLife[i] <= 0 || fxPos[i * 3 + 1] < 0.02) {
            fxActive[i] = 0;
            fxDummy.scale.setScalar(0);
            fxDummy.updateMatrix();
            fxMesh.setMatrixAt(i, fxDummy.matrix);
            continue;
          }
          anyAlive = true;
          fxVel[i * 3 + 1] -= 5.8 * dt;
          fxVel[i * 3] *= Math.pow(0.45, dt);
          fxVel[i * 3 + 2] *= Math.pow(0.45, dt);
          fxPos[i * 3] += fxVel[i * 3] * dt;
          fxPos[i * 3 + 1] += fxVel[i * 3 + 1] * dt;
          fxPos[i * 3 + 2] += fxVel[i * 3 + 2] * dt;
          fxRot[i * 3] += 7.5 * dt;
          fxRot[i * 3 + 1] += 6.2 * dt;
          const fade = clamp(fxLife[i] / 0.65, 0, 1);
          fxDummy.position.set(fxPos[i * 3], fxPos[i * 3 + 1], fxPos[i * 3 + 2]);
          fxDummy.rotation.set(fxRot[i * 3], fxRot[i * 3 + 1], fxRot[i * 3 + 2]);
          fxDummy.scale.setScalar(fade);
          fxDummy.updateMatrix();
          fxMesh.setMatrixAt(i, fxDummy.matrix);
        }
        fxMesh.instanceMatrix.needsUpdate = true;
        if (!anyAlive) fxMesh.visible = false;
      }

      for (const f of flags) {
        const pos = f.geo.attributes.position;
        const b = f.base;
        for (let i = 0; i < pos.count; i++) {
          const x = b[i * 3];
          const y = b[i * 3 + 1];
          const s = clamp((x - 0.02) / 0.50, 0, 1);
          const w1 = Math.sin(x * 7.5 - time * 7.0 + f.phase);
          const w2 = Math.sin(x * 15 - time * 11.3 + f.phase * 1.7);
          const droop = 0.08 * s * s * (0.85 + 0.15 * Math.sin(time * 0.9 + f.phase));
          pos.setXYZ(i, x, y - droop, (w1 * 0.075 + w2 * 0.02) * Math.pow(s, 1.2));
        }
        pos.needsUpdate = true;
        f.geo.computeVertexNormals();
      }

      for (const nr of netRipples) {
        if (nr.timer <= 0 && !nr.dirty) continue;
        const pos = nr.geo.attributes.position;
        const b = nr.base;
        if (nr.timer > 0) {
          const elapsed = nr.duration - nr.timer;
          nr.timer = Math.max(0, nr.timer - dt);
          const decay = Math.exp(-elapsed * 2.5);
          for (let i = 0; i < pos.count; i++) {
            const bx = b[i * 3];
            const by = b[i * 3 + 1];
            const bz = b[i * 3 + 2];
            const depth = Math.max(0, Math.abs(bx) - HL);
            const flex = clamp(depth / 0.55, 0, 1) * clamp(by / 0.28, 0, 1);
            if (flex > 0.01) {
              const d = Math.hypot(bz - nr.impactZ, by - nr.impactY);
              const radial = Math.exp(-d * 0.52);
              const billow =
                Math.exp(-elapsed * 5.0) * 0.42 +
                Math.sin(elapsed * 22.0 - d * 3.4) * 0.22 * decay;
              const disp = nr.strength * flex * radial * billow;
              pos.setXYZ(
                i,
                bx + nr.sign * disp,
                by + Math.abs(disp) * 0.18,
                bz + (bz - nr.impactZ) * disp * 0.16
              );
            }
          }
          pos.needsUpdate = true;
          nr.geo.computeVertexNormals();
        } else if (nr.dirty) {
          for (let i = 0; i < pos.count; i++) {
            pos.setXYZ(i, b[i * 3], b[i * 3 + 1], b[i * 3 + 2]);
          }
          pos.needsUpdate = true;
          nr.geo.computeVertexNormals();
          nr.dirty = false;
        }
      }
    },
    dispose() {
      bladeTex.dispose();
      wearTex.dispose();
      grassTex.dispose();
      roughTex.dispose();
      paintTex.dispose();
      netTex.dispose();
      netShadowTex.dispose();
      grassGeo.dispose();
      grassMat.dispose();
      tuftGeo?.dispose();
      tuftMat?.dispose();
      fxGeo.dispose();
      fxMat.dispose();
      surGeo.dispose();
      lineMat.dispose();
      frameMat.dispose();
      netMat.dispose();
      netDepthMat.dispose();
      clothMat.dispose();
      poleMat.dispose();
      scene.remove(group);
    },
  };
}

// ---------------------------------------------------------------------------
// Truncated-Icosahedron Match Ball (Voronoi 12 pentagons + 20 hexagons)
// ---------------------------------------------------------------------------
const BALL_CEN = new Float64Array(32 * 3);
(() => {
  const PHI = (1 + Math.sqrt(5)) / 2;
  const v: Array<[number, number, number]> = [];
  for (const a of [-1, 1]) {
    for (const b of [-1, 1]) {
      v.push([0, a, b * PHI], [a, b * PHI, 0], [b * PHI, 0, a]);
    }
  }
  const d2 = (p: number[], q: number[]) =>
    (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
  let e2 = Infinity;
  for (let i = 0; i < 12; i++) {
    for (let j = i + 1; j < 12; j++) e2 = Math.min(e2, d2(v[i], v[j]));
  }
  const cen: number[][] = v.map((p) => p.slice());
  for (let i = 0; i < 12; i++) {
    for (let j = i + 1; j < 12; j++) {
      if (Math.abs(d2(v[i], v[j]) - e2) > 1e-6) continue;
      for (let k = j + 1; k < 12; k++) {
        if (Math.abs(d2(v[i], v[k]) - e2) > 1e-6) continue;
        if (Math.abs(d2(v[j], v[k]) - e2) > 1e-6) continue;
        cen.push([v[i][0] + v[j][0] + v[k][0], v[i][1] + v[j][1] + v[k][1], v[i][2] + v[j][2] + v[k][2]]);
      }
    }
  }
  const ca = Math.cos(0.42), sa = Math.sin(0.42);
  for (let i = 0; i < 32; i++) {
    const p = cen[i];
    let x = p[0], y = p[1] * ca - p[2] * sa, z = p[1] * sa + p[2] * ca;
    const l = Math.hypot(x, y, z) || 1;
    x /= l; y /= l; z /= l;
    BALL_CEN[i * 3] = x;
    BALL_CEN[i * 3 + 1] = y;
    BALL_CEN[i * 3 + 2] = z;
  }
})();

export function createFifacherBallMesh(
  radius: number,
  maxAniso: number,
  isSoftwareGl: boolean
): THREE.Mesh {
  const rng = makeRng(0x2402b411);
  const w = isSoftwareGl ? 512 : 1024;
  const h = w >> 1;
  const n = w * h;
  const col = new Uint8ClampedArray(n * 3);
  const hgt = new Float32Array(n);
  const rgh = new Uint8ClampedArray(n);
  const sinP = new Float64Array(w), cosP = new Float64Array(w);
  for (let px = 0; px < w; px++) {
    const phi = ((px + 0.5) / w) * TAU;
    sinP[px] = Math.sin(phi);
    cosP[px] = Math.cos(phi);
  }
  const tone = new Float64Array(32);
  for (let f = 0; f < 32; f++) tone[f] = (rng() - 0.5) * (f < 12 ? 4.0 : 5.0);

  const PENT_BIAS = 0.030;
  let idx = 0;
  for (let py = 0; py < h; py++) {
    const theta = ((py + 0.5) / h) * Math.PI;
    const st = Math.sin(theta), ct = Math.cos(theta);
    for (let px = 0; px < w; px++, idx++) {
      const nx = -cosP[px] * st, ny = ct, nz = sinP[px] * st;
      let i1 = 0, i2 = 0, d1 = -2, dd2 = -2;
      for (let i = 0; i < 32; i++) {
        const b = i * 3;
        let d = nx * BALL_CEN[b] + ny * BALL_CEN[b + 1] + nz * BALL_CEN[b + 2];
        if (i < 12) d -= PENT_BIAS;
        if (d > d1) { dd2 = d1; i2 = i1; d1 = d; i1 = i; }
        else if (d > dd2) { dd2 = d; i2 = i; }
      }
      const b1 = i1 * 3, b2 = i2 * 3;
      const el = Math.hypot(
        BALL_CEN[b1] - BALL_CEN[b2],
        BALL_CEN[b1 + 1] - BALL_CEN[b2 + 1],
        BALL_CEN[b1 + 2] - BALL_CEN[b2 + 2]
      ) || 1;
      const seam = (d1 - dd2) / el;
      const pent = i1 < 12 ? 1 : 0;
      const gp =
        0.64 * Math.sin(151.3 * nx + 0.71) * Math.sin(157.1 * ny + 2.22) * Math.sin(163.9 * nz + 4.11) +
        0.36 * Math.sin(223.7 * ny + 1.93) * Math.sin(211.3 * nz + 3.31) * Math.sin(229.1 * nx + 0.42);
      const seamCore = Math.exp(-((seam / 0.0105) * (seam / 0.0105)));
      const seamSoft = 1 - smooth01(seam / 0.030);
      const t = tone[i1] + gp * (pent ? 1.8 : 3.2);
      let r = (pent ? 33 : 208) + t;
      let gg = (pent ? 36 : 211) + t;
      let bb = (pent ? 44 : 206) + t;
      const ks = seamSoft * 0.34 + seamCore * 0.28;
      if (pent) {
        r = lerp(r, 15, ks); gg = lerp(gg, 17, ks); bb = lerp(bb, 22, ks);
      } else {
        r = lerp(r, 150, ks); gg = lerp(gg, 154, ks); bb = lerp(bb, 150, ks);
      }
      const kg = seamCore * 0.52;
      r = lerp(r, 62, kg); gg = lerp(gg, 64, kg); bb = lerp(bb, 68, kg);
      col[idx * 3] = r; col[idx * 3 + 1] = gg; col[idx * 3 + 2] = bb;
      hgt[idx] = 0.34 * smooth01(seam / 0.14) - 1.10 * seamCore + 0.28 * gp;
      rgh[idx] = clamp((pent ? 0.33 : 0.38) + gp * 0.15 + seamSoft * 0.24, 0.13, 0.95) * 255;
    }
  }

  const map = makeCanvasTexture(w, h, (c) => {
    const img = c.createImageData(w, h);
    for (let i = 0; i < n; i++) {
      img.data[i * 4] = col[i * 3];
      img.data[i * 4 + 1] = col[i * 3 + 1];
      img.data[i * 4 + 2] = col[i * 3 + 2];
      img.data[i * 4 + 3] = 255;
    }
    c.putImageData(img, 0, 0);
    // HVV green crest stripe accent on one equator hexagon
    c.fillStyle = 'rgba(0, 148, 76, 0.85)';
    c.font = `900 ${Math.round(h * 0.045)}px system-ui,sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('HVV', w * 0.25, h * 0.5);
  }, { anisotropy: Math.min(8, maxAniso) });

  const roughMap = makeCanvasTexture(w, h, (c) => {
    const img = c.createImageData(w, h);
    for (let i = 0; i < n; i++) {
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = rgh[i];
      img.data[i * 4 + 3] = 255;
    }
    c.putImageData(img, 0, 0);
  }, { colorSpace: THREE.NoColorSpace, anisotropy: 4 });

  const normalMap = makeCanvasTexture(w, h, (c) => {
    const img = c.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      const ym = y === 0 ? 0 : y - 1;
      const yp = y === h - 1 ? h - 1 : y + 1;
      for (let x = 0; x < w; x++) {
        const xm = (x - 1 + w) % w;
        const xp = (x + 1) % w;
        const du = (hgt[y * w + xp] - hgt[y * w + xm]) * 1.8;
        const dv = -(hgt[yp * w + x] - hgt[ym * w + x]) * 1.8;
        const il = Math.hypot(du, dv, 1);
        const o = (y * w + x) * 4;
        img.data[o] = Math.round(((-du / il) * 0.5 + 0.5) * 255);
        img.data[o + 1] = Math.round(((-dv / il) * 0.5 + 0.5) * 255);
        img.data[o + 2] = Math.round(((1 / il) * 0.5 + 0.5) * 255);
        img.data[o + 3] = 255;
      }
    }
    c.putImageData(img, 0, 0);
  }, { colorSpace: THREE.NoColorSpace, anisotropy: 4 });

  const geo = new THREE.SphereGeometry(radius, 36, 26);
  const mat = new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: roughMap,
    roughness: 1.0,
    metalness: 0.02,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = !isSoftwareGl;
  mesh.receiveShadow = true;
  return mesh;
}

// ---------------------------------------------------------------------------
// Stadium Bowl, LED Boards, Corner Towers, Pylons, Dugouts & Crowd
// ---------------------------------------------------------------------------
const ROOF = {
  x: { front: 33.5, back: 50.0 },
  z: { front: 22.8, back: 39.5 },
  yFront: 20.5,
  yBack: 22.5,
  thickness: 0.45,
};
const BACK_WALL_DIST = { x: 49.0, z: 38.2 };
const AD_DIST = { x: 32.8, z: 21.6 };
const WALL_DIST = { x: 34.4, z: 22.8 };
const CORNER = { x0: 36.2, x1: BACK_WALL_DIST.x, z0: 25.0, z1: BACK_WALL_DIST.z, h: 19.2 };
const CORNER_CHAMFER = 6.2;

const AD_BRANDS = [
  'HOUTHALEN VV',
  'ITnMore.be',
  'MIJNSTADION',
  'STAMNUMMER 2402',
  'LIMBURG CUP U12',
  'ITnMore.be',
  'GROEN · GEEL · ROOD',
  'FAIR PLAY U12',
];
const AD_HUES = [148, 206, 44, 2, 152, 206, 48, 355];

function ledDirectional(mat: THREE.MeshBasicMaterial, power: number, floorAmt: number) {
  const P = power.toFixed(2);
  const F = floorAmt.toFixed(4);
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLedN;\nvarying vec3 vLedV;')
      .replace(
        '#include <fog_vertex>',
        '#include <fog_vertex>\n\tvLedN = normalize(mat3(modelMatrix) * normal);\n\tvLedV = cameraPosition - (modelMatrix * vec4(transformed, 1.0)).xyz;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLedN;\nvarying vec3 vLedV;')
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>\n\tfloat ledNdV = clamp(dot(normalize(vLedN), normalize(vLedV)), 0.0, 1.0);\n\tgl_FragColor.rgb *= mix(${F}, 1.0, pow(ledNdV, ${P}));`
      );
  };
  mat.customProgramCacheKey = () => 'led_' + P + '_' + F;
  return mat;
}

function makeConcreteTexture(rng: () => number, size: number) {
  return makeCanvasTexture(size, size, (c, w, h) => {
    c.fillStyle = '#8b8e94';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 4000; i++) {
      const v = 100 + ((rng() * 70) | 0);
      c.fillStyle = `rgba(${v},${v},${v},0.16)`;
      c.fillRect(rng() * w, rng() * h, 1 + rng() * 3, 1 + rng() * 3);
    }
    for (let y = 0; y < h; y += 32) {
      c.fillStyle = 'rgba(0,0,0,0.08)';
      c.fillRect(0, y, w, 2);
    }
  });
}

function makeAdTexture(brand: string, hue: number, accentHex: string) {
  return makeCanvasTexture(512, 64, (c, w, h) => {
    const isPartner = brand === 'ITnMore.be';
    const gr = c.createLinearGradient(0, 0, w, 0);
    if (isPartner) {
      gr.addColorStop(0, '#071426');
      gr.addColorStop(0.5, '#0f2b4e');
      gr.addColorStop(1, '#071426');
    } else {
      gr.addColorStop(0, `hsl(${hue}, 62%, 14%)`);
      gr.addColorStop(0.5, `hsl(${hue}, 68%, 20%)`);
      gr.addColorStop(1, `hsl(${hue}, 62%, 14%)`);
    }
    c.fillStyle = gr;
    c.fillRect(0, 0, w, h);
    c.fillStyle = isPartner ? '#38bdf8' : accentHex;
    c.fillRect(0, 0, 10, h);
    c.fillRect(w - 10, 0, 10, h);
    if (isPartner) {
      c.fillRect(10, 0, w - 20, 3);
      c.fillRect(10, h - 3, w - 20, 3);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = '900 32px system-ui,sans-serif';
      const prefix = 'ITnMore';
      const suffix = '.be';
      const prefixW = c.measureText(prefix).width;
      const suffixW = c.measureText(suffix).width;
      const startX = w / 2 - (prefixW + suffixW) / 2;
      c.textAlign = 'left';
      c.fillStyle = '#f8fafc';
      c.fillText(prefix, startX, h / 2 + 1);
      c.fillStyle = '#38bdf8';
      c.fillText(suffix, startX + prefixW, h / 2 + 1);
      return;
    }
    c.fillStyle = '#f8fafc';
    c.font = '900 30px system-ui,sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(brand, w / 2, h / 2 + 1);
  }, { wrap: THREE.ClampToEdgeWrapping });
}

function makeRibbonTexture(opponentShort: string) {
  return makeCanvasTexture(1024, 64, (c, w, h) => {
    c.fillStyle = '#061018';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#00A859';
    c.fillRect(0, 0, w * 0.34, h);
    c.fillStyle = '#F4C430';
    c.fillRect(w * 0.34, 0, w * 0.32, h);
    c.fillStyle = '#D92B2B';
    c.fillRect(w * 0.66, 0, w * 0.34, h);
    c.fillStyle = '#ffffff';
    c.font = '900 28px system-ui,sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('HOUTHALEN VV U12 · MIJNSTADION', w * 0.17, h / 2);
    c.fillStyle = '#0b1220';
    c.fillText(`HVV vs ${opponentShort} · STAMNR 2402`, w * 0.50, h / 2);
    c.fillStyle = '#ffffff';
    c.fillText('LIMBURG U12 CUP · FAIR PLAY', w * 0.83, h / 2);
  });
}

function makeScreenTexture(opponentName: string) {
  return makeCanvasTexture(512, 256, (c, w, h) => {
    const gr = c.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#071422');
    gr.addColorStop(1, '#040912');
    c.fillStyle = gr;
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#00A859';
    c.fillRect(0, 0, w, 18);
    c.fillStyle = '#F4C430';
    c.fillRect(0, 18, w, 8);
    c.fillStyle = '#D92B2B';
    c.fillRect(0, h - 14, w, 14);
    c.fillStyle = '#f8fafc';
    c.font = '900 38px system-ui,sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('MIJNSTADION', w / 2, 76);
    c.fillStyle = '#F4C430';
    c.font = '800 28px system-ui,sans-serif';
    c.fillText(`HVV U12 vs ${opponentName.toUpperCase()}`, w / 2, 134);
    c.fillStyle = '#94a3b8';
    c.font = '700 20px system-ui,sans-serif';
    c.fillText('KONINKLIJKE HOUTHALEN VV · 2402', w / 2, 190);
  }, { wrap: THREE.ClampToEdgeWrapping });
}

function makeInteriorAtlas() {
  return makeCanvasTexture(256, 256, (c, w, h) => {
    const cols = 3, rows = 2;
    const cw = w / cols, ch = h / rows;
    const tones = ['#ffcf88', '#ffdca8', '#e8c488', '#cde4ff', '#ffe2b0', '#ffba72'];
    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        const idx = r * cols + col;
        const x = col * cw, y = r * ch;
        const gr = c.createLinearGradient(x, y, x, y + ch);
        gr.addColorStop(0, tones[idx % tones.length]);
        gr.addColorStop(1, '#261d14');
        c.fillStyle = gr;
        c.fillRect(x, y, cw, ch);
      }
    }
  }, { wrap: THREE.ClampToEdgeWrapping });
}

function makeGlowTexture() {
  return makeCanvasTexture(128, 128, (c, w, h) => {
    const gr = c.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,244,218,0.92)');
    gr.addColorStop(0.35, 'rgba(255,224,175,0.42)');
    gr.addColorStop(1, 'rgba(255,210,150,0)');
    c.fillStyle = gr;
    c.fillRect(0, 0, w, h);
  }, { wrap: THREE.ClampToEdgeWrapping });
}

function bakeSoffitAO(geo: THREE.BufferGeometry) {
  const p = geo.attributes.position;
  const arr = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const qx = Math.abs(x) / ROOF.x.front, qz = Math.abs(z) / ROOF.z.front;
    const q = Math.max(qx, qz);
    const f = Math.min(1, Math.max(0, (q - 0.95) / 0.55));
    let k = 1.72 - 1.02 * f;
    const along = qx > qz ? z : x;
    k *= 0.88 + 0.12 * Math.cos((along * Math.PI * 2) / 5.95);
    if (y < 14) k *= 0.9;
    arr[i * 3] = k * 1.05;
    arr[i * 3 + 1] = k * 0.99;
    arr[i * 3 + 2] = k * 0.90;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
}

function bakeWallAO(geo: THREE.BufferGeometry) {
  const p = geo.attributes.position, n = geo.attributes.normal;
  const arr = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const r = Math.hypot(x, z) || 1;
    const inward = -(n.getX(i) * x + n.getZ(i) * z) / r;
    const up = Math.max(0, n.getY(i));
    let k = 1.30 - 0.46 * Math.min(1, Math.max(0, (y - 0.15) / 2.2));
    k *= 0.44 + 0.56 * Math.min(1, Math.max(0, inward + 0.22));
    k *= 1 + 0.34 * up;
    arr[i * 3] = k * 1.02; arr[i * 3 + 1] = k; arr[i * 3 + 2] = k * 0.98;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
}

function bakeCornerAO(geo: THREE.BufferGeometry) {
  const p = geo.attributes.position;
  const arr = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const k = 0.62 + 0.55 * Math.min(1, Math.max(0, 1 - y / CORNER.h));
    arr[i * 3] = k * 1.02; arr[i * 3 + 1] = k; arr[i * 3 + 2] = k * 0.97;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
}

// Instanced Seats + Front-Row 3D Spectators (adapted directly from crowd.js)
function makeSeatGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], part: number[] = [], idx: number[] = [];
  let base = 0;
  const quad = (a: number[], b: number[], c: number[], d: number[], n: number[], pt: number) => {
    for (const v of [a, b, c, d]) { pos.push(v[0], v[1], v[2]); nor.push(n[0], n[1], n[2]); part.push(pt); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    base += 4;
  };
  const hw = 0.235, bulge = 0.035, yB = 0.435, yT = 0.90, zBot = -0.085, zTop = -0.175;
  quad([-hw, yB, zBot], [0, yB, zBot + bulge], [0, yT, zTop + bulge], [-hw, yT, zTop], [-0.26, 0.16, 0.95], 0);
  quad([0, yB, zBot + bulge], [hw, yB, zBot], [hw, yT, zTop], [0, yT, zTop + bulge], [0.26, 0.16, 0.95], 0);
  quad([hw, yB, zBot - 0.012], [-hw, yB, zBot - 0.012], [-hw, yT, zTop - 0.012], [hw, yT, zTop - 0.012], [0, 0.1, -1], 0);
  const pw = 0.215;
  quad([-pw, 0.425, -0.10], [pw, 0.425, -0.10], [pw, 0.455, 0.215], [-pw, 0.455, 0.215], [0, 0.96, -0.28], 1);
  quad([-pw, 0.455, 0.215], [pw, 0.455, 0.215], [pw, 0.375, 0.20], [-pw, 0.375, 0.20], [0, 0.1, 0.99], 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  g.setIndex(idx);
  return g;
}

const HIP_Y = 0.91, KNEE_Y = 0.47, SHOULDER_Y = 1.41, ELBOW_Y = 1.14, ARM_X = 0.205;
function makeSpectatorGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], part: number[] = [], idx: number[] = [];
  let base = 0;
  const box = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, pt: number, topS = 1, botS = 1) => {
    const hy = sy / 2, bx = sx / 2 * botS, bz = sz / 2 * botS, tx = sx / 2 * topS, tz = sz / 2 * topS;
    const v = [
      [cx - bx, cy - hy, cz - bz], [cx + bx, cy - hy, cz - bz],
      [cx + bx, cy - hy, cz + bz], [cx - bx, cy - hy, cz + bz],
      [cx - tx, cy + hy, cz - tz], [cx + tx, cy + hy, cz - tz],
      [cx + tx, cy + hy, cz + tz], [cx - tx, cy + hy, cz + tz],
    ];
    const faces: Array<{ verts: [number, number, number, number]; n: [number, number, number] }> = [
      { verts: [3, 2, 6, 7], n: [0, 0.12, 0.99] },
      { verts: [1, 0, 4, 5], n: [0, 0.12, -0.99] },
      { verts: [2, 1, 5, 6], n: [0.99, 0.12, 0] },
      { verts: [0, 3, 7, 4], n: [-0.99, 0.12, 0] },
      { verts: [7, 6, 5, 4], n: [0, 1, 0] },
      { verts: [0, 1, 2, 3], n: [0, -1, 0] },
    ];
    for (const f of faces) {
      for (let i = 0; i < 4; i++) {
        const p = v[f.verts[i]];
        pos.push(p[0], p[1], p[2]);
        nor.push(f.n[0], f.n[1], f.n[2]);
        part.push(pt);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      base += 4;
    }
  };
  box(0, 1.17, 0.005, 0.40, 0.58, 0.235, 0, 1.06, 0.80);
  box(0, 1.47, 0, 0.10, 0.09, 0.10, 1);
  box(0, 1.615, 0.005, 0.158, 0.205, 0.175, 1);
  box(0, 1.715, 0.002, 0.172, 0.075, 0.19, 2);
  for (let s = 0; s < 2; s++) {
    const sx = s === 0 ? -1 : 1;
    const up = s === 0 ? 3 : 5, fo = s === 0 ? 4 : 6;
    const th = s === 0 ? 7 : 9, sh = s === 0 ? 8 : 10;
    box(sx * ARM_X, 1.275, 0, 0.105, 0.30, 0.115, up);
    box(sx * ARM_X, 1.015, 0.008, 0.09, 0.29, 0.10, fo);
    box(sx * 0.098, 0.69, 0, 0.16, 0.46, 0.175, th);
    box(sx * 0.098, 0.27, 0.005, 0.128, 0.42, 0.15, sh);
    box(sx * 0.098, 0.045, 0.075, 0.115, 0.09, 0.245, sh);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  g.setIndex(idx);
  return g;
}

export interface StadiumController {
  group: THREE.Group;
  setExcitement(value: number): void;
  update(dt: number): void;
  dispose(): void;
}

export function createFifacherStadium(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  qualityTier: GraphicsQualityTier,
  opponentName: string,
  opponentShort: string,
  opponentPrimaryHex: string
): StadiumController {
  const rng = makeRng(0x2402cafe);
  const low = qualityTier === 'software';
  const group = new THREE.Group();
  group.name = 'fifacher_stadium';

  const concreteMap = makeConcreteTexture(rng, low ? 256 : 512);
  concreteMap.repeat.set(16, 16);
  const wallMap = concreteMap.clone();
  wallMap.needsUpdate = true;
  wallMap.repeat.set(60, 1);

  const matConcrete = new THREE.MeshStandardMaterial({ color: 0x6e7178, map: concreteMap, roughness: 0.94, metalness: 0 });
  const matRiser = new THREE.MeshStandardMaterial({ color: 0x35383d, roughness: 0.92, metalness: 0 });
  const matFacade = new THREE.MeshStandardMaterial({ color: 0x3b4148, map: concreteMap, roughness: 0.9, metalness: 0.02, emissive: 0x0d1014 });
  const matSteel = new THREE.MeshStandardMaterial({ color: 0x474e58, roughness: 0.62, metalness: 0.25, emissive: 0x14181e });
  const matRoofUnder = new THREE.MeshStandardMaterial({ color: 0x353c45, roughness: 0.86, metalness: 0.06, emissive: 0x161a21, vertexColors: true });
  const matCorner = new THREE.MeshStandardMaterial({ color: 0x646c76, map: concreteMap, roughness: 0.92, metalness: 0, emissive: 0x3a424e, vertexColors: true });
  const matDark = new THREE.MeshStandardMaterial({ color: 0x23272d, roughness: 0.85, metalness: 0.1, emissive: 0x080a0d });
  const matWall = new THREE.MeshStandardMaterial({ color: 0x666d76, map: wallMap, roughness: 0.9, metalness: 0, emissive: 0x131720, vertexColors: true });
  const matWallPlain = matWall.clone();
  matWallPlain.vertexColors = false;
  const matCap = new THREE.MeshStandardMaterial({ color: 0x70777f, roughness: 0.78, metalness: 0.05, emissive: 0x161a20 });
  const matRail = new THREE.MeshStandardMaterial({ color: 0x6e7784, roughness: 0.55, metalness: 0.06, emissive: 0x11151b });
  const matPad = new THREE.MeshStandardMaterial({ color: 0x1b2740, roughness: 0.88, metalness: 0, emissive: 0x0a0e18 });
  const matFixDark = new THREE.MeshStandardMaterial({ color: 0x191d23, roughness: 0.8, metalness: 0.15, emissive: 0x05070a });
  const matAdCase = new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.72, metalness: 0.12, emissive: 0x090a0d });

  type BucketKey =
    | 'concrete' | 'riser' | 'facade' | 'steel' | 'roof' | 'dark'
    | 'wall' | 'cap' | 'rail' | 'corner' | 'pad' | 'fixdark' | 'adcase';
  const B: Record<BucketKey, THREE.BufferGeometry[]> = {
    concrete: [], riser: [], facade: [], steel: [], roof: [], dark: [],
    wall: [], cap: [], rail: [], corner: [], pad: [], fixdark: [], adcase: [],
  };

  const box = (k: BucketKey, w: number, h: number, d: number, x: number, y: number, z: number) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    B[k].push(g);
  };

  const litGeos: THREE.BufferGeometry[] = [];
  const ribbonGeos: THREE.BufferGeometry[] = [];
  const signGeos: THREE.BufferGeometry[] = [];
  const litQuad = (w: number, h: number, x: number, y: number, z: number, yaw: number, cell: number, bright: number) => {
    const g = new THREE.PlaneGeometry(w, h);
    const uv = g.attributes.uv;
    const cx = cell % 3, cy = Math.floor(cell / 3);
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (cx + 0.015 + uv.getX(i) * 0.97) / 3, (cy + 0.015 + uv.getY(i) * 0.97) / 2);
    }
    const col = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < g.attributes.position.count; i++) {
      col[i * 3] = bright; col[i * 3 + 1] = bright; col[i * 3 + 2] = bright;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.rotateY(yaw);
    g.translate(x, y, z);
    litGeos.push(g);
  };

  // Grandstands & terraces
  for (const stand of STADIUM_STANDS) {
    const isX = stand.axis === 'x';
    const len = stand.length + 2;
    const extraDist = stand.id === 'south' ? 3.5 : 0;
    const tierCount = stand.hasUpperTier ? STADIUM_TIERS.length : 1;

    for (let t = 0; t < tierCount; t++) {
      const tier = STADIUM_TIERS[t];
      const base = tier.baseDist[stand.axis] + extraDist;
      const FOOT_DROP = 0.05;
      for (let r = 0; r < tier.rows; r++) {
        const dist = stand.sign * (base + r * tier.rowDepth);
        const treadTop = tier.baseY + r * tier.rowRise - FOOT_DROP;
        const depth = tier.rowDepth + 0.02;
        if (isX) box('concrete', depth, 0.18, len, dist, treadTop - 0.09, 0);
        else box('concrete', len, 0.18, depth, 0, treadTop - 0.09, dist);
        const riserTop = treadTop + 0.015;
        const riserBot = treadTop - tier.rowRise - 0.04;
        const rf = stand.sign * (base + r * tier.rowDepth - tier.rowDepth / 2);
        if (isX) box('riser', 0.09, riserTop - riserBot, len, rf, (riserTop + riserBot) / 2, 0);
        else box('riser', len, riserTop - riserBot, 0.09, 0, (riserTop + riserBot) / 2, rf);
      }
      const backDist = base + (tier.rows - 0.5) * tier.rowDepth;
      if (t === 0) {
        const faceD = base - 0.55;
        const sgn = stand.sign;
        const fyaw = isX ? (sgn > 0 ? -Math.PI / 2 : Math.PI / 2) : (sgn > 0 ? Math.PI : 0);
        if (isX) box('wall', 0.4, tier.baseY, len, sgn * faceD, tier.baseY / 2, 0);
        else box('wall', len, tier.baseY, 0.4, 0, tier.baseY / 2, sgn * faceD);
        const fillDepth = backDist - base;
        const fillC = sgn * (base + fillDepth / 2);
        if (isX) box('dark', fillDepth, tier.baseY, len, fillC, tier.baseY / 2, 0);
        else box('dark', len, tier.baseY, fillDepth, 0, tier.baseY / 2, fillC);

        // Vomitory aisle warm lights
        const nRib = Math.round(len / 8);
        for (let i = 0; i < nRib; i += 2) {
          const a = -len / 2 + ((i + 0.5) * len) / nRib;
          litQuad(0.28, 0.14, isX ? sgn * (faceD - 0.22) : a, tier.baseY - 0.24, isX ? a : sgn * (faceD - 0.22), fyaw, 0, 1.05);
        }
      } else {
        const depth = backDist - base + 2.0;
        const cd2 = stand.sign * (base + depth / 2 - 1.0);
        if (isX) box('roof', depth, 0.55, len, cd2, tier.baseY - 0.95, 0);
        else box('roof', len, 0.55, depth, 0, tier.baseY - 0.95, cd2);

        const fdz = stand.sign * (base - 1.0);
        if (isX) box('steel', 0.4, 1.9, len, fdz, tier.baseY - 0.3, 0);
        else box('steel', len, 1.9, 0.4, 0, tier.baseY - 0.3, fdz);

        const face = fdz - stand.sign * 0.21;
        const ribY = tier.baseY - 0.42;
        const yaw = isX ? (stand.sign > 0 ? -Math.PI / 2 : Math.PI / 2) : (stand.sign > 0 ? Math.PI : 0);
        const rg = new THREE.PlaneGeometry(len - 1.0, 0.80);
        const uv = rg.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * ((len - 1.0) / 34), uv.getY(i));
        rg.rotateY(yaw);
        rg.translate(isX ? face : 0, ribY, isX ? 0 : face);
        ribbonGeos.push(rg);

        const cols = Math.round(len / 8);
        for (let i = 0; i <= cols; i++) {
          const a = -len / 2 + (i * len) / cols;
          const colD = stand.sign * (backDist + 0.4);
          box('steel', 0.6, tier.baseY - 1.2, 0.6, isX ? colD : a, (tier.baseY - 1.2) / 2, isX ? a : colD);
        }
      }
    }

    // Back wall on North/West/East (low wall on South behind open tier)
    const bw = BACK_WALL_DIST[stand.axis] + extraDist;
    const bwY = stand.hasUpperTier ? 20.0 : 9.5;
    const bwd = stand.sign * bw;
    if (isX) box('facade', 0.9, bwY, len, bwd, bwY / 2, 0);
    else box('facade', len, bwY, 0.9, 0, bwY / 2, bwd);

    if (stand.hasUpperTier) {
      const inner = bwd - stand.sign * 0.45;
      const yaw = isX ? (stand.sign > 0 ? -Math.PI / 2 : Math.PI / 2) : (stand.sign > 0 ? Math.PI : 0);
      const nrm = stand.sign * -1;
      const topY = STADIUM_TIERS[1].baseY + (STADIUM_TIERS[1].rows - 1) * STADIUM_TIERS[1].rowRise;
      const nV = isX ? 4 : 6;
      for (let i = 0; i < nV; i++) {
        const a = -len / 2 + ((i + 0.5) * len) / nV;
        box('fixdark', isX ? 1.0 : 3.2, 2.8, isX ? 3.2 : 1.0, isX ? inner + nrm * 0.1 : a, topY + 1.5, isX ? a : inner + nrm * 0.1);
        litQuad(2.7, 2.3, isX ? inner + nrm * 0.52 : a, topY + 1.5, isX ? a : inner + nrm * 0.52, yaw, 0, 0.65);
      }
    }
  }

  // Cantilevered roofs on West, East, and North (skipped on South so +Z camera stays clear)
  for (const stand of STADIUM_STANDS) {
    if (!stand.hasRoof) continue;
    const key = stand.axis;
    const isX = key === 'x';
    const front = ROOF[key].front, back = ROOF[key].back;
    const span = back - front;
    const rise = ROOF.yBack - ROOF.yFront;
    const slabLen = Math.hypot(span, rise);
    const angle = Math.atan2(rise, span);
    const cd = stand.sign * (front + span / 2);
    const cy = (ROOF.yFront + ROOF.yBack) / 2;
    const len = stand.length + 4;
    const slab = new THREE.BoxGeometry(isX ? slabLen : len, ROOF.thickness, isX ? len : slabLen);
    if (isX) slab.rotateZ(-stand.sign * angle);
    else slab.rotateX(stand.sign * angle);
    slab.translate(isX ? cd : 0, cy, isX ? 0 : cd);
    B.roof.push(slab);

    const ribs = Math.round(len / 6);
    for (let i = 0; i <= ribs; i++) {
      const a = -len / 2 + (i * len) / ribs;
      const rib = new THREE.BoxGeometry(isX ? slabLen : 0.3, 0.75, isX ? 0.3 : slabLen);
      if (isX) rib.rotateZ(-stand.sign * angle);
      else rib.rotateX(stand.sign * angle);
      rib.translate(isX ? cd : a, cy - ROOF.thickness / 2 - 0.38, isX ? a : cd);
      B.steel.push(rib);
    }
  }

  // 4 Corner chamfered towers + big LED screens
  const screenAnchors: Array<{ x: number; z: number; yaw: number; w: number }> = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x1 = CORNER.x1, z1 = CORNER.z1, h = CORNER.h;
      const bx = CORNER.x0, bz = CORNER.z0;
      const lx = x1 - bx, lz = z1 - bz;
      const cut = CORNER_CHAMFER;
      box('corner', lx - cut, h, lz, sx * (bx + cut + (lx - cut) / 2), h / 2, sz * (bz + lz / 2));
      box('corner', cut + 0.1, h, lz - cut, sx * (bx + cut / 2), h / 2, sz * (bz + cut + (lz - cut) / 2));
      box('cap', 1.0, 0.7, lz - cut + 1.0, sx * (bx - 0.3), h - 0.35, sz * (bz + cut + (lz - cut) / 2));
      box('cap', lx - cut + 1.0, 0.7, 1.0, sx * (bx + cut + (lx - cut) / 2), h - 0.35, sz * (bz - 0.3));

      const mx = bx + cut / 2, mz = bz + cut / 2;
      const nx = -sx / Math.SQRT2, nz = -sz / Math.SQRT2;
      const cyaw = Math.atan2(nx, nz);
      const chW = cut * Math.SQRT2;
      const chD = cut / Math.SQRT2 + 0.6;
      const ch = new THREE.BoxGeometry(chW, h, chD);
      ch.rotateY(cyaw);
      ch.translate(sx * mx - nx * (chD / 2), h / 2, sz * mz - nz * (chD / 2));
      B.corner.push(ch);

      const pitchward = (d: number) => [sx * mx + nx * d, sz * mz + nz * d] as const;
      const [scx, scz] = pitchward(0.24);
      screenAnchors.push({ x: scx, z: scz, yaw: cyaw, w: chW - 1.3 });
      const [frx, frz] = pitchward(-0.04);
      const fr = new THREE.BoxGeometry(chW - 0.6, 5.2, 0.45);
      fr.rotateY(cyaw);
      fr.translate(frx, 13.5, frz);
      B.fixdark.push(fr);

      const [gx, gz] = pitchward(0.03);
      for (const gy of [6.4, 17.5]) {
        for (let i = 0; i < 3; i++) {
          const off = (i - 1) * (chW / 3.4);
          litQuad(chW / 4.2, 1.2, gx + Math.cos(cyaw) * off, gy, gz - Math.sin(cyaw) * off, cyaw, i, 0.65);
        }
      }
    }
  }

  // Perimeter parapet wall + handrail + stanchions
  const WH = 1.02, RAIL_Y = 1.46, R_TUBE = 0.024;
  const PERIM = [
    { axis: 'x' as const, sign: -1, len: 47 },
    { axis: 'x' as const, sign: 1, len: 47 },
    { axis: 'z' as const, sign: -1, len: 70 },
    { axis: 'z' as const, sign: 1, len: 70 },
  ];
  for (const s of PERIM) {
    const d = s.sign * WALL_DIST[s.axis];
    const X = s.axis === 'x';
    if (X) box('wall', 0.30, WH, s.len, d, WH / 2, 0);
    else box('wall', s.len, WH, 0.30, 0, WH / 2, d);
    if (X) box('cap', 0.42, 0.11, s.len, d, WH + 0.055, 0);
    else box('cap', s.len, 0.11, 0.42, 0, WH + 0.055, d);

    const nR = Math.round(s.len / 3);
    const step = s.len / nR;
    for (let i = 0; i <= nR; i++) {
      const a = -s.len / 2 + i * step;
      const px = X ? d : a, pz = X ? a : d;
      const g = new THREE.CylinderGeometry(0.03, 0.03, RAIL_Y - WH, 8);
      g.translate(px, (RAIL_Y + WH) / 2, pz);
      B.rail.push(g);
    }
    const rail = new THREE.CylinderGeometry(R_TUBE, R_TUBE, s.len, 10);
    rail.rotateZ(Math.PI / 2);
    if (X) rail.rotateY(Math.PI / 2);
    rail.translate(X ? d : 0, RAIL_Y, X ? 0 : d);
    B.rail.push(rail);
  }

  // Directional LED Perimeter Ad Boards + Turf Spill Carpet
  const adMats = AD_BRANDS.map((brand, i) => {
    const tex = makeAdTexture(brand, AD_HUES[i], i % 2 === 0 ? '#00A859' : '#F4C430');
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, fog: true });
    mat.color.setRGB(0.95, 0.95, 0.95);
    return ledDirectional(mat, 1.5, 0.06);
  });

  const AX = AD_DIST.x, AZ = AD_DIST.z, AC = 3.2;
  const AD_POLY: Array<[number, number]> = [
    [-AX + AC, -AZ], [AX - AC, -AZ], [AX, -AZ + AC], [AX, AZ - AC],
    [AX - AC, AZ], [-AX + AC, AZ], [-AX, AZ - AC], [-AX, -AZ + AC],
  ];
  const adGeos: THREE.BufferGeometry[][] = AD_BRANDS.map(() => []);
  const spillPos: number[] = [], spillIdx: number[] = [], spillCol: number[] = [];
  const spillPanels: Array<{ brand: number; v: number }> = [];
  let vBase = 0, adIdx = 0;
  const AD_H = 0.86, AD_SEG = 7.4, AD_TILT = 0.10, AD_DEPTH = 0.32;
  const adY = (AD_H / 2) * Math.cos(AD_TILT) + 0.05;
  const SPILL_D = 1.65, FALL = [1.0, 0.34, 0.0], ROWS = [0, 0.26, 1.0];

  for (let k = 0; k < AD_POLY.length; k++) {
    const a0 = AD_POLY[k], a1 = AD_POLY[(k + 1) % AD_POLY.length];
    const dx = a1[0] - a0[0], dz = a1[1] - a0[1];
    const L = Math.hypot(dx, dz);
    const ux = dx / L, uz = dz / L;
    const nx = -uz, nz = ux;
    const yaw = Math.atan2(nx, nz);
    const n = Math.max(1, Math.round(L / AD_SEG));
    const sl = L / n;
    for (let i = 0; i < n; i++) {
      const tmid = (i + 0.5) * sl;
      const cx = a0[0] + ux * tmid, cz = a0[1] + uz * tmid;
      const brand = adIdx % AD_BRANDS.length;

      const g = new THREE.PlaneGeometry(sl - 0.04, AD_H);
      g.rotateX(AD_TILT);
      g.rotateY(yaw);
      g.translate(cx + nx * 0.012, adY, cz + nz * 0.012);
      adGeos[brand].push(g);

      const body = new THREE.BoxGeometry(sl, AD_H + 0.1, AD_DEPTH);
      body.rotateX(AD_TILT);
      body.rotateY(yaw);
      body.translate(cx - nx * (AD_DEPTH / 2), adY, cz - nz * (AD_DEPTH / 2));
      B.adcase.push(body);

      const hw = sl / 2;
      for (let r = 0; r < 3; r++) {
        const off = ROWS[r] * SPILL_D;
        for (let s = -1; s <= 1; s += 2) {
          spillPos.push(cx + ux * hw * s + nx * off, 0.03, cz + uz * hw * s + nz * off);
          spillCol.push(0, 0, 0);
        }
      }
      for (let r = 0; r < 2; r++) {
        const b0 = vBase + r * 2;
        spillIdx.push(b0, b0 + 1, b0 + 2, b0 + 1, b0 + 3, b0 + 2);
      }
      spillPanels.push({ brand, v: vBase });
      vBase += 6;
      adIdx++;
    }
  }

  for (let i = 0; i < adGeos.length; i++) {
    if (!adGeos[i].length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(adGeos[i], false), adMats[i]);
    mesh.renderOrder = 1;
    group.add(mesh);
    adGeos[i].forEach((g) => g.dispose());
  }

  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(spillPos, 3));
  const colAttr = new THREE.Float32BufferAttribute(spillCol, 3);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  sg.setAttribute('color', colAttr);
  sg.setIndex(spillIdx);
  const spillMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.AdditiveBlending,
    fog: true,
    side: THREE.DoubleSide,
  });
  const spill = new THREE.Mesh(sg, spillMat);
  spill.renderOrder = 2;
  spill.frustumCulled = false;
  group.add(spill);

  const tmpCol = new THREE.Color();
  const spillBase = spillPanels.map((p) => {
    tmpCol.setHSL(AD_HUES[p.brand] / 360, 0.46, 0.55);
    return [tmpCol.r, tmpCol.g, tmpCol.b];
  });
  const updateSpill = (time: number) => {
    const arr = colAttr.array as Float32Array;
    for (let i = 0; i < spillPanels.length; i++) {
      const p = spillPanels[i], b = spillBase[i];
      const k = 0.072 * (1 + 0.10 * Math.sin(time * 0.8 + p.brand * 1.9));
      for (let r = 0; r < 3; r++) {
        const f = FALL[r] * k;
        for (let s = 0; s < 2; s++) {
          const v = (p.v + r * 2 + s) * 3;
          arr[v] = b[0] * f; arr[v + 1] = b[1] * f; arr[v + 2] = b[2] * f;
        }
      }
    }
    colAttr.needsUpdate = true;
  };
  updateSpill(0);

  // Corner Lattice Floodlight Pylons + Recessed Lamp Arrays
  const lampMats: THREE.Matrix4[] = [];
  const lampTint: Array<[number, number, number]> = [];
  const glowMats: THREE.Matrix4[] = [];
  const _b = new THREE.Matrix4(), _o = new THREE.Matrix4(), _r = new THREE.Matrix4();

  function lampArray(
    P: THREE.Vector3,
    yaw: number,
    tilt: number,
    cols: number,
    rows: number,
    cw: number,
    ch: number,
    lw: number,
    lh: number,
    gain: number,
    glowW: number,
    glowH: number,
    glowZ: number
  ) {
    _b.makeTranslation(P.x, P.y, P.z);
    _b.multiply(_r.makeRotationY(yaw));
    _b.multiply(_r.makeRotationX(tilt));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = (c - (cols - 1) / 2) * cw;
        const y = (r - (rows - 1) / 2) * ch;
        const hs = new THREE.BoxGeometry(lw * 1.16, lh * 1.16, 0.30);
        hs.applyMatrix4(_b.clone().multiply(_o.makeTranslation(x, y, 0.15)));
        B.fixdark.push(hs);
        _o.makeTranslation(x, y, 0.31);
        _o.multiply(_r.makeScale(lw * 0.74, lh * 0.74, 0.05));
        lampMats.push(_b.clone().multiply(_o));
        const v = gain * (0.92 + rng() * 0.16);
        const cool = rng() < 0.16;
        lampTint.push(cool ? [v * 0.90, v * 0.97, v * 1.10] : [v, v * 0.955, v * 0.885]);
      }
    }
    _o.makeTranslation(0, 0, glowZ);
    _o.multiply(_r.makeScale(glowW, glowH, 1));
    glowMats.push(_b.clone().multiply(_o));
    return _b.clone();
  }

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const tp = new THREE.Vector3(sx * TOWER_X, TOWER_Y, sz * TOWER_Z);
      const legSpread = 2.6;
      const h = tp.y;
      for (const dx of [-1, 1]) {
        for (const dz of [-1, 1]) {
          const top = new THREE.Vector3(tp.x + dx * 0.9, h, tp.z + dz * 0.9);
          const bot = new THREE.Vector3(tp.x + dx * legSpread, 0, tp.z + dz * legSpread);
          const dir = new THREE.Vector3().subVectors(top, bot);
          const leg = new THREE.CylinderGeometry(0.22, 0.34, dir.length(), 8);
          const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
          leg.applyQuaternion(q);
          leg.translate(bot.x + dir.x / 2, dir.y / 2, bot.z + dir.z / 2);
          B.steel.push(leg);
          box('fixdark', 1.2, 1.0, 1.2, bot.x, 0.5, bot.z);
        }
      }
      for (let i = 1; i < 8; i++) {
        const f = i / 8, y = f * h, s = legSpread + (0.9 - legSpread) * f;
        for (const [ax, az, bx, bz] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) {
          const a = new THREE.Vector3(tp.x + ax * s, y, tp.z + az * s);
          const b = new THREE.Vector3(tp.x + bx * s, y, tp.z + bz * s);
          const d = new THREE.Vector3().subVectors(b, a);
          const bg = new THREE.CylinderGeometry(0.09, 0.09, d.length(), 5);
          bg.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
          bg.translate(a.x + d.x / 2, y, a.z + d.z / 2);
          B.steel.push(bg);
        }
      }
      const yaw = Math.atan2(-tp.x, -tp.z);
      const base = lampArray(tp, yaw, 0.46, 8, 4, 0.96, 1.04, 0.68, 0.46, 1.0, 13, 8, 0.65);
      const frame = new THREE.BoxGeometry(8.8, 4.6, 0.45);
      frame.applyMatrix4(base);
      B.fixdark.push(frame);
    }
  }

  // Merge structural stadium buckets
  const matFor: Record<BucketKey, THREE.Material> = {
    concrete: matConcrete, riser: matRiser, facade: matFacade,
    steel: matSteel, roof: matRoofUnder, dark: matDark,
    wall: matWall, cap: matCap, rail: matRail, corner: matCorner,
    pad: matPad, fixdark: matFixDark, adcase: matAdCase,
  };
  (Object.keys(B) as BucketKey[]).forEach((key) => {
    if (!B[key].length) return;
    const merged = mergeGeometries(B[key], false);
    if (key === 'roof') bakeSoffitAO(merged);
    if (key === 'corner') bakeCornerAO(merged);
    if (key === 'wall') bakeWallAO(merged);
    const mesh = new THREE.Mesh(merged, matFor[key]);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.name = 'stadium_' + key;
    group.add(mesh);
    B[key].forEach((g) => g.dispose());
    B[key].length = 0;
  });

  // Lit windows & vomitories
  const interiorTex = makeInteriorAtlas();
  if (litGeos.length) {
    const litMat = new THREE.MeshBasicMaterial({ map: interiorTex, toneMapped: false, fog: true, vertexColors: true });
    litMat.color.setRGB(0.90, 0.90, 0.90);
    const lit = new THREE.Mesh(mergeGeometries(litGeos, false), litMat);
    lit.renderOrder = 1;
    group.add(lit);
    litGeos.forEach((g) => g.dispose());
  }

  // Tier-divider LED ribbon
  const ribbonTex = makeRibbonTexture(opponentShort);
  if (ribbonGeos.length) {
    const rmat = ledDirectional(new THREE.MeshBasicMaterial({ map: ribbonTex, toneMapped: false, fog: true }), 1.5, 0.04);
    rmat.color.setRGB(0.96, 0.96, 0.96);
    const rib = new THREE.Mesh(mergeGeometries(ribbonGeos, false), rmat);
    rib.renderOrder = 1;
    group.add(rib);
    ribbonGeos.forEach((g) => g.dispose());
  }

  // Corner LED screens
  const screenTex = makeScreenTexture(opponentName);
  const screenMat = ledDirectional(new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false, fog: true }), 1.5, 0.06);
  screenMat.color.setRGB(0.96, 0.96, 0.96);
  const screenGeos: THREE.BufferGeometry[] = [];
  for (const sc of screenAnchors) {
    const g = new THREE.PlaneGeometry(sc.w, 4.4);
    g.rotateY(sc.yaw);
    g.translate(sc.x, 13.5, sc.z);
    screenGeos.push(g);
  }
  const screens = new THREE.Mesh(mergeGeometries(screenGeos, false), screenMat);
  screens.renderOrder = 1;
  group.add(screens);
  screenGeos.forEach((g) => g.dispose());

  // Floodlight lamps & glow planes
  const lampGeo = new THREE.BoxGeometry(1, 1, 1);
  const lampMat = new THREE.MeshBasicMaterial({ toneMapped: false, fog: false });
  lampMat.color.setRGB(2.1, 1.95, 1.72);
  const lamps = new THREE.InstancedMesh(lampGeo, lampMat, lampMats.length);
  lamps.frustumCulled = false;
  const _c = new THREE.Color();
  for (let i = 0; i < lampMats.length; i++) {
    lamps.setMatrixAt(i, lampMats[i]);
    const t = lampTint[i];
    lamps.setColorAt(i, _c.setRGB(t[0], t[1], t[2]));
  }
  lamps.instanceMatrix.needsUpdate = true;
  if (lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
  group.add(lamps);

  const glowTex = makeGlowTexture();
  const glowMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    side: THREE.DoubleSide,
  });
  glowMat.color.setRGB(0.55, 0.48, 0.36);
  const glows = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), glowMat, glowMats.length);
  glows.frustumCulled = false;
  glows.renderOrder = 3;
  for (let i = 0; i < glowMats.length; i++) glows.setMatrixAt(i, glowMats[i]);
  glows.instanceMatrix.needsUpdate = true;
  group.add(glows);

  const warnMat = new THREE.MeshBasicMaterial({ toneMapped: false, fog: false });
  warnMat.color.setRGB(1.1, 0.14, 0.10);
  const warnGeos: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const g = new THREE.SphereGeometry(0.28, 8, 6);
      g.translate(sx * TOWER_X, TOWER_Y + 3.0, sz * TOWER_Z);
      warnGeos.push(g);
    }
  }
  const warn = new THREE.Mesh(mergeGeometries(warnGeos, false), warnMat);
  group.add(warn);
  warnGeos.forEach((g) => g.dispose());

  // Dugouts on the North (-Z) touchline behind the parapet (Trainer Marniq's technical area!)
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x2c343d, roughness: 0.18, metalness: 0.1, transparent: true, opacity: 0.5, side: THREE.DoubleSide });
  const dugoutSeatMat = new THREE.MeshStandardMaterial({ color: 0x1d222a, roughness: 0.8, emissive: 0x0c0f14 });
  const dugoutBackMat = new THREE.MeshStandardMaterial({ color: 0x2e343d, roughness: 0.85, emissive: 0x171b22 });
  const stripMat = new THREE.MeshBasicMaterial({ toneMapped: false });
  stripMat.color.setRGB(0.82, 0.71, 0.50);
  const washTex = makeCanvasTexture(64, 32, (c, w2, h2) => {
    const g2 = c.createLinearGradient(0, 0, 0, h2);
    g2.addColorStop(0, 'rgba(122,100,70,0.95)');
    g2.addColorStop(0.6, 'rgba(58,50,40,0.8)');
    g2.addColorStop(1, 'rgba(16,17,20,1)');
    c.fillStyle = '#0a0b0e';
    c.fillRect(0, 0, w2, h2);
    c.fillStyle = g2;
    c.fillRect(0, 0, w2, h2);
  }, { wrap: THREE.ClampToEdgeWrapping });
  const washMat = new THREE.MeshBasicMaterial({ map: washTex, toneMapped: false });
  for (const sx of [-1, 1]) {
    const d = new THREE.Group();
    const back = new THREE.Mesh(new THREE.BoxGeometry(6.4, 2.0, 0.14), dugoutBackMat);
    back.position.set(0, 1.0, -0.42);
    d.add(back);
    const wash = new THREE.Mesh(new THREE.PlaneGeometry(6.0, 1.8), washMat);
    wash.position.set(0, 1.05, -0.34);
    d.add(wash);
    for (let i = 0; i < 6; i++) {
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.48, 0.36), dugoutSeatMat);
      seat.position.set(-2.25 + i * 0.9, 0.72, -0.14);
      d.add(seat);
    }
    const strip = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.08, 0.12), stripMat);
    strip.position.set(0, 1.95, 0.14);
    d.add(strip);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.12, 1.0), glassMat);
    roof.position.set(0, 2.1, 0);
    d.add(roof);
    d.position.set(sx * 9.5, 0, -23.3);
    group.add(d);
  }

  // Stadium Seats + 3D Spectators Instanced Crowd
  const seatRows: Array<{ pos: THREE.Vector3; yaw: number; standId: string; tierIdx: number; row: number; u: number }> = [];
  forEachSeat((s) => {
    seatRows.push({
      pos: s.pos.clone(),
      yaw: s.yaw,
      standId: s.standId,
      tierIdx: s.tierIdx,
      row: s.row,
      u: s.u,
    });
  });

  const seatGeo = makeSeatGeometry();
  const seatCount = seatRows.length;
  const seatAttr = new Float32Array(seatCount * 4);
  const tipAttr = new Float32Array(seatCount);
  const seatMat = new THREE.ShaderMaterial({
    uniforms: {},
    vertexShader: /* glsl */ `
      attribute vec4 aSeat;
      attribute float aTip;
      attribute float aPart;
      varying vec3 vCol;
      #include <common>
      #include <fog_pars_vertex>
      void main() {
        vec3 p = position;
        vec3 n = normal;
        if (aPart > 0.5 && aTip > 0.5) {
          float A = -1.28;
          float ca = cos(A), sa = sin(A);
          vec3 q = p - vec3(0.0, 0.415, -0.10);
          p = vec3(q.x, q.y * ca - q.z * sa, q.y * sa + q.z * ca) + vec3(0.0, 0.415, -0.10);
          n = vec3(n.x, n.y * ca - n.z * sa, n.y * sa + n.z * ca);
        }
        float lam = 0.16 + 0.50 * max(n.y, 0.0) + 0.44 * max(n.z, 0.0) + 0.10 * max(-n.z, 0.0);
        vCol = aSeat.rgb * aSeat.a * lam;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vCol;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        gl_FragColor = vec4(vCol, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
  seatGeo.setAttribute('aSeat', new THREE.InstancedBufferAttribute(seatAttr, 4));
  seatGeo.setAttribute('aTip', new THREE.InstancedBufferAttribute(tipAttr, 1));
  const seatsMesh = new THREE.InstancedMesh(seatGeo, seatMat, seatCount);
  seatsMesh.frustumCulled = false;

  const specTargets: typeof seatRows = [];
  const _mat = new THREE.Matrix4();
  const _rot = new THREE.Matrix4();
  const homeGreen = new THREE.Color('#0c5e35');
  const homeGold = new THREE.Color('#c89c22');
  const seatDark = new THREE.Color('#1d242e');
  const awayCol = new THREE.Color(opponentPrimaryHex);

  for (let i = 0; i < seatCount; i++) {
    const s = seatRows[i];
    _mat.makeTranslation(s.pos.x, s.pos.y, s.pos.z);
    _mat.multiply(_rot.makeRotationY(s.yaw + Math.PI / 2));
    seatsMesh.setMatrixAt(i, _mat);

    const occupied = rng() < 0.84;
    tipAttr[i] = occupied ? 0 : 1;
    const band = Math.sin(s.u * Math.PI * 6) > 0.25 ? homeGreen : Math.sin(s.u * Math.PI * 10) > 0.7 ? homeGold : seatDark;
    const light = 0.55 + (s.tierIdx === 0 ? 0.28 : 0.14);
    seatAttr[i * 4] = band.r;
    seatAttr[i * 4 + 1] = band.g;
    seatAttr[i * 4 + 2] = band.b;
    seatAttr[i * 4 + 3] = light;

    const stride = low ? 4 : qualityTier === 'mobile60' ? 3 : 2;
    if (occupied && s.pos.distanceToSquared(new THREE.Vector3(0, 0, 0)) > 10 && i % stride === 0) {
      specTargets.push(s);
    }
  }
  seatsMesh.instanceMatrix.needsUpdate = true;
  group.add(seatsMesh);

  // 3D Spectators (articulated GPU-animated crowd)
  const specGeo = makeSpectatorGeometry();
  const specCount = specTargets.length;
  const aShirt = new Float32Array(specCount * 4);
  const aSkin = new Float32Array(specCount * 4);
  const aPants = new Float32Array(specCount * 4);
  const aState = new Float32Array(specCount * 4);
  const specUniforms = { uTime: { value: 0 }, uExcite: { value: 0.12 } };

  const specMat = new THREE.ShaderMaterial({
    uniforms: specUniforms,
    vertexShader: /* glsl */ `
      attribute float aPart;
      attribute vec4 aShirt;
      attribute vec4 aSkin;
      attribute vec4 aPants;
      attribute vec4 aState;
      uniform float uTime;
      uniform float uExcite;
      varying vec3 vCol;
      #include <common>
      #include <fog_pars_vertex>
      vec3 rx(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(v.x, v.y * c - v.z * s, v.y * s + v.z * c); }
      vec3 rz(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(v.x * c - v.y * s, v.x * s + v.y * c, v.z); }
      void main() {
        float stand = smoothstep(aState.x - 0.07, aState.x + 0.07, uExcite);
        float st = 1.0 - stand;
        float ph = aState.y, fq = aState.z;
        vec3 HIP = vec3(0.0, ${HIP_Y}, 0.0);
        vec3 KNEE = vec3(0.0, ${KNEE_Y}, 0.0);
        vec3 pelv = vec3(0.0, -0.45 * st, -0.05 * st);
        float A = -1.55 * st;
        float B =  1.55 * st;
        vec3 p = position;
        vec3 n = normal;
        float pt = aPart;
        if (pt > 6.5) {
          if (pt == 8.0 || pt == 10.0) { p = rx(p - KNEE, B) + KNEE; n = rx(n, B); }
          p = rx(p - HIP, A) + HIP + pelv;
          n = rx(n, A);
        } else {
          float side = (pt == 3.0 || pt == 4.0) ? -1.0 : 1.0;
          if (pt > 2.5) {
            float g = mix(0.25, 2.35, stand);
            float e = mix(1.4, 0.25, stand);
            float f = mix(0.65, 0.20, stand);
            float wav = 0.24 * uExcite * stand * sin(uTime * (4.4 * fq) + ph + side);
            vec3 SH = vec3(side * ${ARM_X}, ${SHOULDER_Y}, 0.0);
            vec3 EL = vec3(side * ${ARM_X}, ${ELBOW_Y}, 0.0);
            if (pt == 4.0 || pt == 6.0) { p = rx(p - EL, -e) + EL; n = rx(n, -e); }
            p = rz(p - SH, g * side); n = rz(n, g * side);
            p = rx(p, -f - wav); n = rx(n, -f - wav);
            p += SH;
          }
          float lean = aState.w + 0.02 * sin(uTime * (1.2 * fq) + ph);
          p.x += lean * max(p.y - ${HIP_Y}, 0.0);
          p += pelv;
        }
        float jump = 0.34 * stand * smoothstep(0.2, 1.0, uExcite) * pow(max(sin(uTime * (5.4 * fq) + ph * 2.7), 0.0), 0.7);
        p.y += jump + 0.012 * sin(uTime * (1.7 * fq) + ph);
        vec3 base = aShirt.rgb;
        if (pt == 1.0) base = aSkin.rgb;
        else if (pt == 2.0) base = mix(aSkin.rgb * aSkin.a, aShirt.rgb, aPants.a);
        else if (pt == 4.0 || pt == 6.0) base = aSkin.rgb;
        else if (pt > 6.5) base = aPants.rgb;
        float rim = pow(clamp(1.0 - abs(n.z), 0.001, 1.0), 2.2) * 0.36;
        float lam = 0.20 + 0.52 * max(n.y, 0.0) + 0.48 * max(n.z, 0.0) + 0.18 * abs(n.x) + rim;
        vCol = base * aShirt.a * lam;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vCol;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        gl_FragColor = vec4(vCol, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });

  specGeo.setAttribute('aShirt', new THREE.InstancedBufferAttribute(aShirt, 4));
  specGeo.setAttribute('aSkin', new THREE.InstancedBufferAttribute(aSkin, 4));
  specGeo.setAttribute('aPants', new THREE.InstancedBufferAttribute(aPants, 4));
  specGeo.setAttribute('aState', new THREE.InstancedBufferAttribute(aState, 4));

  const specMesh = new THREE.InstancedMesh(specGeo, specMat, Math.max(1, specCount));
  specMesh.frustumCulled = false;

  const skinShades = ['#a4805f', '#9c7853', '#7d5b39', '#553920', '#ad8a68'].map((h) => new THREE.Color(h));
  const darkJackets = ['#1f2228', '#282b31', '#1b2330', '#2c3038', '#0e522d', '#b89420'].map((h) => new THREE.Color(h));
  const pantsC = ['#14161a', '#1c1e23', '#222b3d'].map((h) => new THREE.Color(h));

  for (let i = 0; i < specCount; i++) {
    const s = specTargets[i];
    const jitter = (rng() - 0.5) * 0.25;
    _mat.makeTranslation(s.pos.x, s.pos.y - 0.05, s.pos.z);
    _mat.multiply(_rot.makeRotationY(s.yaw + Math.PI / 2 + jitter));
    const sc = 0.88 + rng() * 0.16;
    _mat.multiply(new THREE.Matrix4().makeScale(sc, sc * (0.94 + rng() * 0.1), sc));
    specMesh.setMatrixAt(i, _mat);

    const isAwayEnd = s.standId === 'east' && rng() < 0.45;
    const isHvv = !isAwayEnd && rng() < 0.38;
    const shirt = isAwayEnd
      ? awayCol
      : isHvv
        ? (rng() < 0.78 ? homeGreen : homeGold)
        : darkJackets[(rng() * darkJackets.length) | 0];
    const shade = 0.56 + (s.tierIdx === 0 ? 0.30 : 0.18) * (0.85 + rng() * 0.3);
    aShirt[i * 4] = shirt.r; aShirt[i * 4 + 1] = shirt.g; aShirt[i * 4 + 2] = shirt.b; aShirt[i * 4 + 3] = shade;

    const sk = skinShades[(rng() * skinShades.length) | 0];
    aSkin[i * 4] = sk.r; aSkin[i * 4 + 1] = sk.g; aSkin[i * 4 + 2] = sk.b; aSkin[i * 4 + 3] = 0.25 + rng() * 0.45;

    const pt = pantsC[(rng() * pantsC.length) | 0];
    aPants[i * 4] = pt.r; aPants[i * 4 + 1] = pt.g; aPants[i * 4 + 2] = pt.b; aPants[i * 4 + 3] = rng() < 0.35 ? 1 : 0;

    aState[i * 4] = 0.28 + rng() * 0.52;
    aState[i * 4 + 1] = rng() * TAU;
    aState[i * 4 + 2] = 0.85 + rng() * 0.35;
    aState[i * 4 + 3] = (rng() - 0.5) * 0.08;
  }
  specMesh.instanceMatrix.needsUpdate = true;
  group.add(specMesh);

  // Dark surrounding earth apron
  const earth = new THREE.Mesh(
    new THREE.PlaneGeometry(460, 460),
    new THREE.MeshStandardMaterial({ color: 0x0a0c10, roughness: 1 })
  );
  earth.rotation.x = -Math.PI / 2;
  earth.position.y = -0.12;
  group.add(earth);

  scene.add(group);
  let t = 0;
  let spillAcc = 0;
  let targetExcite = 0.12;

  return {
    group,
    setExcitement(value: number) {
      targetExcite = clamp(value, 0.08, 1.0);
    },
    update(dt: number) {
      t += dt;
      specUniforms.uTime.value = t;
      specUniforms.uExcite.value = lerp(specUniforms.uExcite.value, targetExcite, Math.min(1, dt * 4.5));
      for (let i = 0; i < adMats.length; i++) {
        const k = 1.5 + 0.11 * Math.sin(t * 0.8 + i * 1.9);
        adMats[i].color.setRGB(k, k, k);
      }
      spillAcc += dt;
      if (spillAcc > 0.07) {
        updateSpill(t);
        spillAcc = 0;
      }
      ribbonTex.offset.x = (t * 0.035) % 1;
      warnMat.color.setRGB(2.4 * (0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * 2.2))), 0.16, 0.1);
    },
    dispose() {
      concreteMap.dispose();
      wallMap.dispose();
      interiorTex.dispose();
      ribbonTex.dispose();
      screenTex.dispose();
      glowTex.dispose();
      washTex.dispose();
      adMats.forEach((m) => {
        if (m.map) m.map.dispose();
        m.dispose();
      });
      seatGeo.dispose();
      seatMat.dispose();
      specGeo.dispose();
      specMat.dispose();
      scene.remove(group);
    },
  };
}

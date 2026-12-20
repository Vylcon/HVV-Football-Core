import * as THREE from 'three';
import {
  clamp,
  damp,
  GraphicsQualityTier,
  gs,
  lerp,
  makeCanvasTexture,
  makeRng,
  se,
  smooth01,
  TAU,
  wrapPI,
} from './fifacherUtils';
import { ContactTarget } from './lightingRig';

const J = {
  ankle: 0.08,
  knee: 0.52,
  hip: 0.97,
  hipLat: 0.086,
  hipsBone: 1.00,
  spine: 1.13,
  chest: 1.30,
  neckBase: 1.488,
  neckTop: 1.588,
  headC: 1.702,
  headR: 0.097,
  clavY: 1.455,
  clavLat: 0.045,
  shoulder: 1.468,
  shoulderLat: 0.174,
  elbow: 1.155,
  elbowLat: 0.198,
  wrist: 0.885,
  wristLat: 0.214,
  handTip: 0.706,
  handTipLat: 0.220,
};

const HEAD_SX = 0.99;
const HEAD_SY = 1.115;
const HEAD_SZ = 0.845;
const HEAD_CX = 0.008;
const HEAD_TH_MAX = 2.85;

const BI = {
  hips: 0,
  spine: 1,
  chest: 2,
  neck: 3,
  head: 4,
  clavL: 5,
  uarmL: 6,
  farmL: 7,
  handL: 8,
  clavR: 9,
  uarmR: 10,
  farmR: 11,
  handR: 12,
  thighL: 13,
  shinL: 14,
  footL: 15,
  thighR: 16,
  shinR: 17,
  footR: 18,
} as const;
const BONE_COUNT = 19;

const CELL = {
  torsoF: [0.00, 0.25, 0.50, 1.00] as const,
  torsoB: [0.25, 0.50, 0.50, 1.00] as const,
  arm: [0.50, 0.75, 0.50, 1.00] as const,
  leg: [0.75, 1.00, 0.50, 1.00] as const,
  head: [0.00, 0.25, 0.02, 0.48] as const,
  hair: [0.26, 0.49, 0.02, 0.48] as const,
  boot: [0.51, 0.74, 0.02, 0.48] as const,
  misc: [0.755, 0.995, 0.02, 0.48] as const,
};

type Cell4 = readonly [number, number, number, number];
const cellUV = (cell: Cell4, u: number, v: number): [number, number] => [
  lerp(cell[0], cell[1], clamp(u, 0, 1)),
  lerp(cell[2], cell[3], clamp(v, 0, 1)),
];

const UV_INSET = 0.018;
const cellUVg = (cell: Cell4, u: number, v: number): [number, number] =>
  cellUV(
    cell,
    UV_INSET + (1 - 2 * UV_INSET) * clamp(u, 0, 1),
    UV_INSET + (1 - 2 * UV_INSET) * clamp(v, 0, 1)
  );

function subCell(cell: Cell4, i: number, j: number, cols: number, rows: number, inset = 0.06): Cell4 {
  const du = (cell[1] - cell[0]) / cols;
  const dv = (cell[3] - cell[2]) / rows;
  return [
    cell[0] + du * (i + inset),
    cell[0] + du * (i + 1 - inset),
    cell[2] + dv * (j + inset),
    cell[2] + dv * (j + 1 - inset),
  ];
}

const SW_EAR = subCell(CELL.misc, 0, 0, 2, 2, 0.02);
const SW_DARK = subCell(CELL.misc, 1, 0, 2, 2);
const flatUV = (sw: Cell4) => cellUV(sw, 0.5, 0.5);

interface AccGeom {
  p: number[];
  n: number[];
  uv: number[];
  si: number[];
  sw: number[];
  idx: number[];
  g: number[];
  part: number;
}

function newAcc(): AccGeom {
  return { p: [], n: [], uv: [], si: [], sw: [], idx: [], g: [], part: 0 };
}
function startPart(acc: AccGeom) {
  acc.part++;
}
function pushVert(
  acc: AccGeom,
  x: number,
  y: number,
  z: number,
  nx: number,
  ny: number,
  nz: number,
  u: number,
  v: number,
  ia: number,
  wa: number,
  ib: number,
  wb: number
): number {
  acc.p.push(x, y, z);
  const il = Math.hypot(nx, ny, nz) || 1;
  acc.n.push(nx / il, ny / il, nz / il);
  acc.uv.push(u, v);
  const ws = wa + wb || 1;
  acc.si.push(ia, ib, 0, 0);
  acc.sw.push(wa / ws, wb / ws, 0, 0);
  acc.g.push(acc.part);
  return acc.p.length / 3 - 1;
}

function connectRows(acc: AccGeom, rows: number[][]) {
  for (let r = 0; r < rows.length - 1; r++) {
    const a = rows[r], b = rows[r + 1];
    for (let i = 0; i < a.length - 1; i++) {
      acc.idx.push(a[i], a[i + 1], b[i], a[i + 1], b[i + 1], b[i]);
    }
  }
}

function fanRing(
  acc: AccGeom,
  row: number[],
  cx: number,
  cy: number,
  cz: number,
  nx: number,
  ny: number,
  nz: number,
  uv: [number, number],
  w: [number, number, number, number],
  flip: boolean
) {
  const ci = pushVert(acc, cx, cy, cz, nx, ny, nz, uv[0], uv[1], w[0], w[1], w[2], w[3]);
  for (let c = 0; c < row.length - 1; c++) {
    if (flip) acc.idx.push(ci, row[c + 1], row[c]);
    else acc.idx.push(ci, row[c], row[c + 1]);
  }
}

interface TubeRing {
  y: number;
  rx: number;
  rz: number;
  cx?: number;
  cz?: number;
  w: [number, number, number, number];
  hk?: number;
  vy?: number;
}

function buildTubeY(
  acc: AccGeom,
  rings: TubeRing[],
  seg: number,
  a0: number,
  a1: number,
  cell: Cell4,
  vFn: (y: number) => number,
  uFn: (t: number) => number,
  opts: { capTop?: boolean; capBottom?: boolean; edgeFn?: (a: number) => number } = {}
) {
  const rows: number[][] = [];
  const n = rings.length;
  for (let k = n - 1; k >= 0; k--) {
    const rg = rings[k];
    const row: number[] = [];
    const cx = rg.cx || 0, cz = rg.cz || 0;
    for (let c = 0; c <= seg; c++) {
      const t = c / seg;
      const a = lerp(a0, a1, t);
      const ca = Math.cos(a), sa = Math.sin(a);
      const [u, v] = cellUVg(cell, uFn(t), vFn(rg.vy !== undefined ? rg.vy : rg.y));
      const [ia, wa, ib, wb] = rg.w;
      const y = rg.hk && opts.edgeFn ? rg.y + rg.hk * opts.edgeFn(a) : rg.y;
      row.push(pushVert(acc, cx + rg.rx * ca, y, cz + rg.rz * sa, ca, 0, sa, u, v, ia, wa, ib, wb));
    }
    rows.push(row);
  }
  connectRows(acc, rows);
  if (opts.capTop) {
    const rg = rings[0];
    const [u, v] = cellUVg(cell, uFn(0.5), vFn(rg.y));
    fanRing(acc, rows[rows.length - 1], rg.cx || 0, rg.y, rg.cz || 0, 0, 1, 0, [u, v], rg.w, false);
  }
  if (opts.capBottom) {
    const rg = rings[n - 1];
    const [u, v] = cellUVg(cell, uFn(0.5), vFn(rg.y));
    fanRing(acc, rows[0], rg.cx || 0, rg.y, rg.cz || 0, 0, -1, 0, [u, v], rg.w, true);
  }
}

function recomputeNormals(acc: AccGeom) {
  const P = acc.p, I = acc.idx, G = acc.g;
  const nv = P.length / 3;
  const map = new Map<string, number>();
  const rep = new Int32Array(nv);
  for (let i = 0; i < nv; i++) {
    const k =
      G[i] +
      '|' +
      Math.round(P[i * 3] * 20000) +
      '|' +
      Math.round(P[i * 3 + 1] * 20000) +
      '|' +
      Math.round(P[i * 3 + 2] * 20000);
    const r = map.get(k);
    if (r === undefined) {
      map.set(k, i);
      rep[i] = i;
    } else rep[i] = r;
  }
  const A = new Float64Array(nv * 3);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2];
    const e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    let r = rep[I[t]] * 3;
    A[r] += nx; A[r + 1] += ny; A[r + 2] += nz;
    r = rep[I[t + 1]] * 3;
    A[r] += nx; A[r + 1] += ny; A[r + 2] += nz;
    r = rep[I[t + 2]] * 3;
    A[r] += nx; A[r + 1] += ny; A[r + 2] += nz;
  }
  for (let i = 0; i < nv; i++) {
    const r = rep[i] * 3;
    const x = A[r], y = A[r + 1], z = A[r + 2];
    const l = Math.hypot(x, y, z);
    if (l > 1e-12) {
      acc.n[i * 3] = x / l;
      acc.n[i * 3 + 1] = y / l;
      acc.n[i * 3 + 2] = z / l;
    }
  }
}

function accToGeometry(acc: AccGeom): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(acc.p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(acc.n, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(acc.uv, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(acc.si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(acc.sw, 4));
  g.setIndex(acc.idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.0, 0), 2.4);
  return g;
}

const TORSO_Y0 = 0.905, TORSO_Y1 = 1.595;
const ARM_Y0 = 0.700, ARM_Y1 = 1.560;
const LEG_Y0 = 0.070, LEG_Y1 = 1.010;
const torsoV = (y: number) => (y - TORSO_Y0) / (TORSO_Y1 - TORSO_Y0);
const armV = (y: number) => (y - ARM_Y0) / (ARM_Y1 - ARM_Y0);
const legV = (y: number) => (y - LEG_Y0) / (LEG_Y1 - LEG_Y0);

const SHORTS_V0 = 0.756, SHORTS_Y0 = 0.752, SHORTS_Y1 = 1.060;
const shortsV = (y: number) => SHORTS_V0 + ((y - SHORTS_Y0) * (1 - SHORTS_V0)) / (SHORTS_Y1 - SHORTS_Y0);
const torsoU = (t: number) => (1 - Math.cos(Math.PI * t)) * 0.5;

function shadeHex(hex: string, amt: number): string {
  const c = new THREE.Color(hex);
  if (amt >= 0) c.lerp(new THREE.Color('#ffffff'), amt);
  else c.lerp(new THREE.Color('#000000'), -amt);
  return '#' + c.getHexString();
}

const hexRGB = (hex: string): string => {
  const c = new THREE.Color(hex);
  return `${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)}`;
};

export interface AthleteSpec {
  id: string;
  name: string;
  shirtName: string;
  number: number;
  height: number;
  build: number;
  skin: string;
  hair: string;
  hairStyle: 'short' | 'fade' | 'curly' | 'spiky' | 'ponytail' | 'braids';
  isGK: boolean;
  isHome: boolean;
  isCoach?: boolean;
  isRef?: boolean;
  isCaptain?: boolean;
  shirt: string;
  trim: string;
  shorts: string;
  socks: string;
  bootUpper: string;
  bootSole: string;
  bootFlash: string;
  gloveColor: string;
  wristbandColor?: string;
  headbandColor?: string;
  sockStripeColor?: string;
  numFill: string;
  numStroke: string;
  sponsor: string;
  sponsorColor: string;
}

interface SharedMaps {
  rough: THREE.CanvasTexture;
  norm: THREE.CanvasTexture;
}
let SHARED_MAPS: SharedMaps | null = null;

function getSharedMaps(): SharedMaps {
  if (SHARED_MAPS) return SHARED_MAPS;
  const rng = makeRng(0x2402f1fa);

  const rough = makeCanvasTexture(256, 256, (g, S) => {
    const fill = (c: CanvasRenderingContext2D, cell: Cell4, v: number, u0 = 0, u1 = 1, v0 = 0, v1 = 1) => {
      const a = cellUV(cell, u0, v0), b = cellUV(cell, u1, v1);
      c.fillStyle = `rgb(${v},${v},${v})`;
      c.fillRect(a[0] * S, (1 - b[1]) * S, (b[0] - a[0]) * S, (b[1] - a[1]) * S);
    };
    g.fillStyle = 'rgb(200,200,200)';
    g.fillRect(0, 0, S, S);
    const collarV = torsoV(1.508), cuffV = armV(1.260);
    for (const cell of [CELL.torsoF, CELL.torsoB]) {
      fill(g, cell, 206, 0, 1, 0, collarV);
      fill(g, cell, 118, 0, 1, collarV, 1);
    }
    fill(g, CELL.arm, 206, 0, 1, cuffV, 1);
    fill(g, CELL.arm, 118, 0, 1, 0, cuffV);
    fill(g, CELL.leg, 198, 0, 1, SHORTS_V0, 1);
    fill(g, CELL.leg, 118, 0, 1, legV(0.452), SHORTS_V0);
    fill(g, CELL.leg, 210, 0, 1, 0, legV(0.452));
    fill(g, CELL.head, 122);
    fill(g, CELL.hair, 184);
    fill(g, CELL.boot, 74);
    fill(g, CELL.boot, 162, 0, 1, 0, 0.18);
  }, { colorSpace: THREE.NoColorSpace, anisotropy: 4 });

  const NS = 512;
  const norm = makeCanvasTexture(NS, NS, (g, W, Hh) => {
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = Hh;
    const h = cv.getContext('2d')!;
    const pxu = (u: number) => u * W, pyv = (v: number) => (1 - v) * Hh;
    const cr = (cell: Cell4, u0: number, v0: number, u1: number, v1: number, style: string) => {
      const a = cellUV(cell, u0, v0), b = cellUV(cell, u1, v1);
      h.fillStyle = style;
      h.fillRect(pxu(a[0]), pyv(b[1]), pxu(b[0] - a[0]), pyv(a[1]) - pyv(b[1]));
    };
    h.fillStyle = '#808080';
    h.fillRect(0, 0, W, Hh);

    const weave: Array<[Cell4, number, number]> = [
      [CELL.torsoF, 0, torsoV(1.505)],
      [CELL.torsoB, 0, torsoV(1.505)],
      [CELL.arm, armV(1.256), 1],
      [CELL.leg, SHORTS_V0, 1],
      [CELL.leg, 0, legV(0.452)],
    ];
    for (const [cell, v0, v1] of weave) {
      const n = Math.round(3200 * (v1 - v0));
      for (let i = 0; i < n; i++) {
        const a = cellUV(cell, rng(), lerp(v0, v1, rng()));
        h.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.20)' : 'rgba(0,0,0,0.20)';
        h.fillRect(pxu(a[0]), pyv(a[1]), 1, 1);
      }
    }

    for (const cell of [CELL.torsoF, CELL.torsoB]) {
      for (let f = 0; f < 4; f++) {
        const a0 = cellUV(cell, 0.5 + (0.32 - 0.04 * f), torsoV(1.30 - 0.05 * f));
        const a1 = cellUV(cell, 0.5 - (0.16 + 0.04 * f), torsoV(1.10 - 0.04 * f));
        h.strokeStyle = '#b4b4b4'; h.lineWidth = W * 0.008; h.lineCap = 'round';
        h.beginPath(); h.moveTo(pxu(a0[0]), pyv(a0[1]));
        h.quadraticCurveTo(pxu((a0[0] + a1[0]) * 0.5), pyv((a0[1] + a1[1]) * 0.5 - 0.010), pxu(a1[0]), pyv(a1[1]));
        h.stroke();
      }
      cr(cell, 0, 0.060, 1, 0.072, '#c8c8c8');
      cr(cell, 0, torsoV(1.508), 1, torsoV(1.516), '#5a5a5a');
    }
    for (let i = 0; i < 40; i++) {
      cr(CELL.torsoF, i / 40, torsoV(1.510), i / 40 + 0.010, torsoV(1.532), '#a0a0a0');
      cr(CELL.torsoB, i / 40, torsoV(1.510), i / 40 + 0.010, torsoV(1.532), '#a0a0a0');
      cr(CELL.arm, i / 40, armV(1.272), i / 40 + 0.010, armV(1.291), '#a0a0a0');
    }
    for (let i = 0; i < 20; i++) cr(CELL.leg, i / 20, 0.02, i / 20 + 0.02, legV(0.452), '#9c9c9c');
    cr(CELL.leg, 0, SHORTS_V0 + 0.018, 1, SHORTS_V0 + 0.030, '#c0c0c0');
    cr(CELL.boot, 0, 0.175, 1, 0.200, '#cccccc');
    for (let i = 0; i < 650; i++) {
      const a = cellUV(CELL.hair, rng(), rng());
      h.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.3)';
      h.fillRect(pxu(a[0]), pyv(a[1]), 1.5, 5);
    }

    const src = h.getImageData(0, 0, W, Hh).data;
    const out = g.createImageData(W, Hh);
    const at = (x: number, y: number) => src[((y & (Hh - 1)) * W + (x & (W - 1))) * 4];
    const k = 1.85;
    for (let y = 0; y < Hh; y++) {
      for (let x = 0; x < W; x++) {
        const du = ((at(x + 1, y) - at(x - 1, y)) / 255) * k;
        const dv = (-(at(x, y + 1) - at(x, y - 1)) / 255) * k;
        const l = Math.hypot(du, dv, 1);
        const i = (y * W + x) * 4;
        out.data[i] = Math.round(((-du / l) * 0.5 + 0.5) * 255);
        out.data[i + 1] = Math.round(((-dv / l) * 0.5 + 0.5) * 255);
        out.data[i + 2] = Math.round(((1 / l) * 0.5 + 0.5) * 255);
        out.data[i + 3] = 255;
      }
    }
    g.putImageData(out, 0, 0);
  }, { colorSpace: THREE.NoColorSpace, anisotropy: 4 });

  SHARED_MAPS = { rough, norm };
  return SHARED_MAPS;
}

export type CoachExpression = 'neutral' | 'happy' | 'sad' | 'angry' | 'point' | 'clap' | 'tactic';

interface CoachFaceController {
  tex: THREE.CanvasTexture;
  setExpression: (expr: CoachExpression) => void;
}

function drawProceduralFace(
  g: CanvasRenderingContext2D,
  W: number,
  H: number,
  spec: AthleteSpec,
  browRGB: string,
  irisHex: string,
  irisDark: string,
  upperLipCol: string,
  lowerLipCol: string,
  expr: CoachExpression
): void {
  const px = (u: number) => u * W;
  const py = (v: number) => (1 - v) * H;
  const FMM_U = 552, FMM_V = 364;
  const facV = (th: number) => UV_INSET + (1 - 2 * UV_INSET) * (1 - th / Math.PI);
  const mmY = (th: number) => ((th - 1.605) * (FMM_V * (1 - 2 * UV_INSET))) / Math.PI;
  const EYE_DX = 35.6;
  const noseUnderY = mmY(1.94);
  const [fu, fv] = cellUV(CELL.head, 0.5, facV(1.605));

  g.save();
  g.translate(px(fu), py(fv));
  g.scale(((CELL.head[1] - CELL.head[0]) * W) / FMM_U, ((CELL.head[3] - CELL.head[2]) * H) / FMM_V);
  g.lineJoin = 'round';

  // Subtle forehead glow & emotion-aware cheek flush
  const fhGrad = g.createRadialGradient(0, -34, 4, 0, -34, 42);
  fhGrad.addColorStop(0, 'rgba(255,244,232,0.12)');
  fhGrad.addColorStop(1, 'rgba(255,244,232,0)');
  g.fillStyle = fhGrad;
  g.beginPath(); g.arc(0, -34, 42, 0, TAU); g.fill();

  const cheekAlpha = expr === 'angry' ? 0.28 : expr === 'happy' || expr === 'clap' ? 0.20 : 0.12;
  const cheekColor = expr === 'angry' ? `rgba(215,58,48,${cheekAlpha})` : `rgba(205,92,82,${cheekAlpha})`;
  for (const sd of [-1, 1] as const) {
    const ck = g.createRadialGradient(sd * 42, 24, 3, sd * 42, 24, 24);
    ck.addColorStop(0, cheekColor);
    ck.addColorStop(1, 'rgba(205,92,82,0)');
    g.fillStyle = ck;
    g.beginPath(); g.arc(sd * 42, 24, 24, 0, TAU); g.fill();
  }

  // Adult 5-o'clock stubble shadow for Trainer Marniq & Referee
  if (spec.isCoach || spec.isRef) {
    const jawY = mmY(2.26);
    const sb = g.createRadialGradient(0, jawY - 6, 12, 0, jawY - 2, 68);
    sb.addColorStop(0, 'rgba(32,28,26,0.17)');
    sb.addColorStop(0.65, 'rgba(32,28,26,0.12)');
    sb.addColorStop(1, 'rgba(32,28,26,0)');
    g.fillStyle = sb;
    g.beginPath();
    g.ellipse(0, jawY - 4, 66, 36, 0, 0, TAU);
    g.fill();
  }

  // Nose bridge highlight + alar shadow + delicate nostrils
  const noseTopY = mmY(1.62);
  const noseTipY = mmY(1.88);
  const noseBridge = g.createLinearGradient(0, noseTopY, 0, noseTipY);
  noseBridge.addColorStop(0, 'rgba(255,248,240,0.03)');
  noseBridge.addColorStop(0.65, 'rgba(255,248,240,0.16)');
  noseBridge.addColorStop(1, 'rgba(255,248,240,0.06)');
  g.fillStyle = noseBridge;
  g.beginPath();
  g.ellipse(0, (noseTopY + noseTipY) * 0.5, 5.2, (noseTipY - noseTopY) * 0.55, 0, 0, TAU);
  g.fill();

  g.fillStyle = 'rgba(48,24,18,0.22)';
  g.beginPath();
  g.ellipse(0, noseUnderY + 1.5, 13.5, 4.2, 0, 0, TAU);
  g.fill();
  for (const sd of [-1, 1] as const) {
    g.fillStyle = 'rgba(38,16,12,0.42)';
    g.beginPath();
    g.ellipse(sd * 7.6, noseUnderY + 0.5, 3.4, 2.0, sd * 0.25, 0, TAU);
    g.fill();
  }

  // Forehead furrow lines when angry or deeply focused
  if (expr === 'angry' || expr === 'tactic') {
    g.strokeStyle = expr === 'angry' ? 'rgba(62,24,18,0.45)' : 'rgba(62,24,18,0.24)';
    g.lineWidth = expr === 'angry' ? 2.1 : 1.3;
    g.beginPath();
    g.moveTo(-18, -28);
    g.quadraticCurveTo(0, -24, 18, -28);
    g.stroke();
    if (expr === 'angry') {
      g.beginPath();
      g.moveTo(-6, -21);
      g.lineTo(-4, -10);
      g.moveTo(6, -21);
      g.lineTo(4, -10);
      g.stroke();
    }
  }

  // Layered realistic eyes + eyelid creases + expressive eyebrows
  const eyeTopScale = expr === 'angry' ? -7.2 : expr === 'happy' || expr === 'point' ? -7.0 : expr === 'tactic' ? -4.2 : expr === 'sad' ? -4.6 : -6.0;
  const eyeBotScale = expr === 'happy' || expr === 'clap' ? 2.4 : expr === 'angry' ? 6.0 : expr === 'tactic' ? 3.5 : 4.9;

  for (const sd of [-1, 1] as const) {
    g.save();
    g.translate(sd * EYE_DX, 0);
    g.scale(-sd, 1);

    const orb = g.createRadialGradient(0, -1, 4, 0, -1, 22);
    orb.addColorStop(0, 'rgba(42,20,14,0.16)');
    orb.addColorStop(1, 'rgba(42,20,14,0)');
    g.fillStyle = orb;
    g.beginPath(); g.ellipse(0, -1, 22, 13, 0, 0, TAU); g.fill();

    g.save();
    g.beginPath();
    g.moveTo(13.4, 1.0);
    g.quadraticCurveTo(2.0, eyeTopScale, -13.6, -1.5);
    g.quadraticCurveTo(-1.5, eyeBotScale, 13.4, 1.0);
    g.closePath();
    g.clip();

    const scGrad = g.createLinearGradient(0, -7, 0, 5);
    scGrad.addColorStop(0, '#969084');
    scGrad.addColorStop(0.35, '#ddd8ce');
    scGrad.addColorStop(1, '#c8c2b6');
    g.fillStyle = scGrad;
    g.fillRect(-16, -10, 32, 20);
    g.fillStyle = 'rgba(186,98,92,0.42)';
    g.beginPath(); g.arc(11.6, 0.8, 3.0, 0, TAU); g.fill();

    const pupilR = expr === 'angry' ? 1.9 : expr === 'happy' ? 2.55 : 2.35;
    g.fillStyle = irisDark;
    g.beginPath(); g.arc(0.4, -0.2, 5.7, 0, TAU); g.fill();
    g.fillStyle = irisHex;
    g.beginPath(); g.arc(0.4, -0.2, 4.9, 0, TAU); g.fill();
    g.fillStyle = '#0d0907';
    g.beginPath(); g.arc(0.4, -0.2, pupilR, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.88)';
    g.beginPath(); g.arc(-1.6, -2.1, 1.25, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.42)';
    g.beginPath(); g.arc(2.0, 1.5, 0.7, 0, TAU); g.fill();
    g.restore();

    g.strokeStyle = 'rgba(28,16,12,0.68)';
    g.lineWidth = 1.65;
    g.beginPath();
    g.moveTo(13.4, 1.0);
    g.quadraticCurveTo(2.0, eyeTopScale - 0.1, -13.6, -1.5);
    g.stroke();

    g.strokeStyle = 'rgba(54,26,18,0.28)';
    g.lineWidth = 1.1;
    g.beginPath();
    g.moveTo(12.2, -3.2);
    g.quadraticCurveTo(1.5, eyeTopScale - 3.8, -13.2, -5.0);
    g.stroke();

    g.strokeStyle = 'rgba(72,38,28,0.24)';
    g.lineWidth = 0.9;
    g.beginPath();
    g.moveTo(11.8, 2.0);
    g.quadraticCurveTo(-1.0, eyeBotScale + 0.3, -12.0, -0.5);
    g.stroke();

    // Expressive eyebrow angle: +23.5 is inner (nose bridge), -19.5 is outer
    let innerY = -12.6;
    let midY = -18.2;
    let outerY = -13.2;
    let browW = 4.6;
    if (expr === 'angry') {
      innerY = -6.8;
      midY = -12.8;
      outerY = -18.0;
      browW = 5.4;
    } else if (expr === 'sad') {
      innerY = -18.6;
      midY = -15.4;
      outerY = -9.6;
    } else if (expr === 'happy') {
      innerY = -16.8;
      midY = -22.8;
      outerY = -17.2;
    } else if (expr === 'point') {
      innerY = -10.8;
      midY = -19.2;
      outerY = -15.5;
      browW = 5.0;
    } else if (expr === 'clap') {
      innerY = -14.8;
      midY = -20.5;
      outerY = -15.2;
    } else if (expr === 'tactic') {
      // Asymmetrical raised eyebrow for classic thinking coach look
      innerY = sd === 1 ? -14.2 : -11.4;
      midY = sd === 1 ? -21.8 : -16.2;
      outerY = sd === 1 ? -16.2 : -12.8;
    }

    g.strokeStyle = `rgba(${browRGB},${expr === 'angry' ? 0.68 : 0.48})`;
    g.lineWidth = browW;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(23.5, innerY);
    g.quadraticCurveTo(3.0, midY, -19.5, outerY);
    g.stroke();

    g.strokeStyle = `rgba(${browRGB},0.34)`;
    g.lineWidth = 1.1;
    for (let b = -18; b <= 20; b += 4.5) {
      const t = (b + 19.5) / 43;
      const arch = outerY + (innerY - outerY) * t - Math.sin(t * Math.PI) * 3.2;
      g.beginPath();
      g.moveTo(b, arch + 1.8);
      g.lineTo(b - 3.0, arch - 2.1);
      g.stroke();
    }
    g.restore();
  }

  // Sculpted philtrum + expressive mouth
  const my = mmY(2.130);
  g.fillStyle = 'rgba(42,18,14,0.14)';
  g.fillRect(-3.6, noseUnderY + 3, 7.2, Math.max(4, my - noseUnderY - 6));

  if (expr === 'happy') {
    // Wide joyful open grin with bright teeth
    g.fillStyle = '#3b1514';
    g.beginPath();
    g.moveTo(-26, my - 5.2);
    g.quadraticCurveTo(0, my + 2.0, 26, my - 5.2);
    g.quadraticCurveTo(21, my + 16.5, 0, my + 18.0);
    g.quadraticCurveTo(-21, my + 16.5, -26, my - 5.2);
    g.closePath();
    g.fill();

    g.fillStyle = '#f5f2eb';
    g.beginPath();
    g.moveTo(-21, my - 2.8);
    g.quadraticCurveTo(0, my + 2.4, 21, my - 2.8);
    g.lineTo(19, my + 4.8);
    g.quadraticCurveTo(0, my + 8.0, -19, my + 4.8);
    g.closePath();
    g.fill();

    g.strokeStyle = lowerLipCol;
    g.lineWidth = 3.2;
    g.beginPath();
    g.moveTo(-25, my - 4.4);
    g.quadraticCurveTo(0, my + 20.5, 25, my - 4.4);
    g.stroke();
    // Laugh creases
    g.strokeStyle = 'rgba(65,30,22,0.28)';
    g.lineWidth = 1.6;
    for (const sd of [-1, 1] as const) {
      g.beginPath();
      g.moveTo(sd * 27, my - 9);
      g.quadraticCurveTo(sd * 32, my - 1, sd * 29, my + 7);
      g.stroke();
    }
  } else if (expr === 'angry') {
    // Open shouting mouth
    g.fillStyle = '#2d0e0e';
    g.beginPath();
    g.moveTo(-22, my + 5.5);
    g.quadraticCurveTo(0, my - 9.5, 22, my + 5.5);
    g.quadraticCurveTo(15, my + 15.8, 0, my + 16.2);
    g.quadraticCurveTo(-15, my + 15.8, -22, my + 5.5);
    g.closePath();
    g.fill();

    g.fillStyle = '#ebe6dc';
    g.beginPath();
    g.moveTo(-16, my + 0.5);
    g.quadraticCurveTo(0, my - 5.5, 16, my + 0.5);
    g.lineTo(15, my + 5.2);
    g.quadraticCurveTo(0, my + 2.2, -15, my + 5.2);
    g.closePath();
    g.fill();

    g.strokeStyle = upperLipCol;
    g.lineWidth = 2.8;
    g.beginPath();
    g.moveTo(-22, my + 5.5);
    g.quadraticCurveTo(0, my - 9.5, 22, my + 5.5);
    g.stroke();
  } else if (expr === 'sad') {
    // Downturned disappointed frown
    g.fillStyle = upperLipCol;
    g.beginPath();
    g.moveTo(-22, my + 6.0);
    g.quadraticCurveTo(0, my - 7.0, 22, my + 6.0);
    g.quadraticCurveTo(0, my - 1.5, -22, my + 6.0);
    g.closePath();
    g.fill();

    g.fillStyle = lowerLipCol;
    g.beginPath();
    g.moveTo(-19, my + 6.2);
    g.quadraticCurveTo(0, my + 1.5, 19, my + 6.2);
    g.quadraticCurveTo(0, my - 1.0, -19, my + 6.2);
    g.closePath();
    g.fill();

    g.strokeStyle = 'rgba(46,16,14,0.68)';
    g.lineWidth = 2.1;
    g.beginPath();
    g.moveTo(-22, my + 6.4);
    g.quadraticCurveTo(0, my - 5.5, 22, my + 6.4);
    g.stroke();
  } else if (expr === 'point') {
    // Calling/coaching open mouth
    g.fillStyle = '#331212';
    g.beginPath();
    g.ellipse(0, my + 4.5, 17.5, 8.8, 0, 0, TAU);
    g.fill();
    g.fillStyle = '#ede8df';
    g.beginPath();
    g.ellipse(0, my - 0.5, 11.5, 2.8, 0, 0, Math.PI);
    g.fill();
    g.strokeStyle = upperLipCol;
    g.lineWidth = 2.4;
    g.beginPath();
    g.ellipse(0, my + 4.5, 17.5, 8.8, 0, 0, TAU);
    g.stroke();
  } else if (expr === 'clap') {
    // Proud warm smile
    g.fillStyle = upperLipCol;
    g.beginPath();
    g.moveTo(-23, my - 3.6);
    g.quadraticCurveTo(0, my - 0.2, 23, my - 3.6);
    g.quadraticCurveTo(0, my + 5.2, -23, my - 3.6);
    g.closePath();
    g.fill();
    g.fillStyle = lowerLipCol;
    g.beginPath();
    g.moveTo(-20, my - 2.6);
    g.quadraticCurveTo(0, my + 12.2, 20, my - 2.6);
    g.quadraticCurveTo(0, my + 4.6, -20, my - 2.6);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(46,16,14,0.62)';
    g.lineWidth = 1.9;
    g.beginPath();
    g.moveTo(-24, my - 4.0);
    g.quadraticCurveTo(0, my + 7.4, 24, my - 4.0);
    g.stroke();
  } else if (expr === 'tactic') {
    // Thoughtful pursed asymmetric mouth
    g.fillStyle = upperLipCol;
    g.beginPath();
    g.moveTo(-16, my + 1.5);
    g.quadraticCurveTo(-2, my - 3.8, 17, my - 1.5);
    g.quadraticCurveTo(0, my + 3.2, -16, my + 1.5);
    g.closePath();
    g.fill();
    g.fillStyle = lowerLipCol;
    g.beginPath();
    g.moveTo(-14, my + 1.8);
    g.quadraticCurveTo(2, my + 9.2, 16, my - 1.0);
    g.quadraticCurveTo(0, my + 3.4, -14, my + 1.8);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(46,16,14,0.64)';
    g.lineWidth = 1.9;
    g.beginPath();
    g.moveTo(-17, my + 1.8);
    g.quadraticCurveTo(1, my + 2.5, 17, my - 1.6);
    g.stroke();
  } else {
    // Neutral composed expression
    g.fillStyle = upperLipCol;
    g.beginPath();
    g.moveTo(-21, my - 0.8);
    g.quadraticCurveTo(-8, my - 5.2, -3.5, my - 4.0);
    g.lineTo(0, my - 3.0);
    g.lineTo(3.5, my - 4.0);
    g.quadraticCurveTo(8, my - 5.2, 21, my - 0.8);
    g.quadraticCurveTo(0, my + 2.4, -21, my - 0.8);
    g.closePath();
    g.fill();

    g.fillStyle = lowerLipCol;
    g.beginPath();
    g.moveTo(-18.5, my - 0.2);
    g.quadraticCurveTo(0, my + 8.6, 18.5, my - 0.2);
    g.quadraticCurveTo(0, my + 2.4, -18.5, my - 0.2);
    g.closePath();
    g.fill();

    g.strokeStyle = 'rgba(46,16,14,0.58)';
    g.lineWidth = 1.65;
    g.beginPath();
    g.moveTo(-22, my - 1.0);
    g.quadraticCurveTo(0, my + 3.0, 22, my - 1.0);
    g.stroke();
  }

  g.fillStyle = 'rgba(42,20,14,0.15)';
  g.beginPath();
  g.ellipse(0, my + 13.0, 14, 2.5, 0, 0, TAU);
  g.fill();

  g.restore();
}

function makeKitTexture(
  spec: AthleteSpec,
  rng: () => number,
  size: number,
  coachFaceOut?: { ctrl?: CoachFaceController }
): THREE.CanvasTexture {
  const browRGB = hexRGB(spec.hair);
  const coachState: {
    canvas: HTMLCanvasElement | null;
    ctx: CanvasRenderingContext2D | null;
    snap: ImageData | null;
  } = { canvas: null, ctx: null, snap: null };
  let savedIrisHex = '#3e2a1c';
  let savedIrisDark = shadeHex(savedIrisHex, -0.42);
  let savedUpperLip = shadeHex(spec.skin, -0.28);
  let savedLowerLip = shadeHex(spec.skin, -0.15);
  let faceX0 = 0;
  let faceY0 = 0;

  const tex = makeCanvasTexture(size, size, (g, W, H) => {
    coachState.canvas = g.canvas;
    coachState.ctx = g;
    const px = (u: number) => u * W;
    const py = (v: number) => (1 - v) * H;
    const cRect = (cell: Cell4, u0: number, v0: number, u1: number, v1: number, fill: string) => {
      const [au0, av0] = cellUV(cell, u0, v0);
      const [au1, av1] = cellUV(cell, u1, v1);
      g.fillStyle = fill;
      g.fillRect(px(au0), py(av1), px(au1 - au0), py(av0) - py(av1));
    };

    g.fillStyle = '#101012';
    g.fillRect(0, 0, W, H);

    const collarV = torsoV(1.508), skinV = torsoV(1.5335);
    for (const cell of [CELL.torsoF, CELL.torsoB]) {
      const back = cell === CELL.torsoB;
      cRect(cell, 0, 0, 1, 1, spec.shirt);

      // Home Houthalen VV chest/back subtle vertical jacquard rib & red/yellow shoulder trim
      if (spec.isHome && !spec.isGK && !spec.isCoach && !spec.isRef) {
        cRect(cell, 0.22, 0.72, 0.78, collarV, shadeHex(spec.shirt, -0.14));
        cRect(cell, 0.20, 0.70, 0.80, 0.72, spec.trim);
        cRect(cell, 0.20, 0.692, 0.80, 0.70, '#D92B2B');
      }

      // Hem roll + contact shadow
      cRect(cell, 0, 0, 1, 0.040, shadeHex(spec.shirt, -0.70));
      cRect(cell, 0, 0.040, 1, 0.060, shadeHex(spec.shirt, -0.40));
      cRect(cell, 0, 0.060, 1, 0.068, shadeHex(spec.shirt, 0.10));

      cRect(cell, 0, skinV, 1, 1, spec.skin);
      cRect(cell, 0, collarV, 1, skinV, spec.trim);
      cRect(cell, 0, collarV - 0.008, 1, collarV, shadeHex(spec.trim, -0.45));
      for (let i = 0; i < 40; i++) {
        cRect(cell, i / 40 + 0.004, collarV + 0.002, i / 40 + 0.010, skinV - 0.002, 'rgba(0,0,0,0.16)');
      }

      // Side shading
      const [cu0, cv0] = cellUV(cell, 0, 0), [cu1, cv1] = cellUV(cell, 1, skinV);
      for (const s of [0, 1]) {
        const x0 = s ? px(cu1) : px(cu0);
        const gradS = g.createLinearGradient(x0, 0, x0 + (s ? -W * 0.062 : W * 0.062), 0);
        gradS.addColorStop(0, 'rgba(0,0,0,0.22)');
        gradS.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gradS;
        g.fillRect(s ? px(cu1) - px(0.065) : px(cu0), py(cv1), px(0.065), py(cv0) - py(cv1));
      }

      if (!back) {
        const [su, sv0] = cellUV(cell, 0.5, torsoV(1.20));
        const [, sv1] = cellUV(cell, 0.5, torsoV(1.44));
        const stg = g.createLinearGradient(px(su) - W * 0.022, 0, px(su) + W * 0.022, 0);
        stg.addColorStop(0, 'rgba(0,0,0,0)');
        stg.addColorStop(0.5, 'rgba(0,0,0,0.15)');
        stg.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = stg;
        g.fillRect(px(su) - W * 0.022, py(sv1), W * 0.044, py(sv0) - py(sv1));
      }
    }

    // Back: Player first name + bold squad number (or Trainer / Ref)
    {
      const [nu, nv] = cellUV(CELL.torsoB, 0.5, torsoV(1.23));
      const [namu, namv] = cellUV(CELL.torsoB, 0.5, torsoV(1.415));
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      if (!spec.isRef && !spec.isCoach) {
        g.save();
        g.font = `900 ${Math.round(H * 0.024)}px system-ui,sans-serif`;
        g.lineWidth = Math.max(2, H * 0.0042);
        g.strokeStyle = spec.numStroke;
        g.strokeText(spec.shirtName, px(namu), py(namv));
        g.fillStyle = spec.numFill;
        g.fillText(spec.shirtName, px(namu), py(namv));

        g.font = `900 ${Math.round(H * 0.098)}px system-ui,sans-serif`;
        g.lineWidth = Math.max(3.5, H * 0.009);
        g.strokeStyle = spec.numStroke;
        g.strokeText(String(spec.number), px(nu), py(nv));
        g.fillStyle = spec.numFill;
        g.fillText(String(spec.number), px(nu), py(nv));
        g.restore();
      } else if (spec.isCoach) {
        g.font = `900 ${Math.round(H * 0.021)}px system-ui,sans-serif`;
        g.fillStyle = '#F4C430';
        g.fillText('TRAINER', px(namu), py(namv));
        g.fillStyle = '#FFFFFF';
        g.font = `900 ${Math.round(H * 0.024)}px system-ui,sans-serif`;
        g.fillText('MARNIQ', px(nu), py(nv) - H * 0.022);
      }
    }

    // Front: Crest + Sponsor
    if (!spec.isRef && !spec.isCoach) {
      const [cru, crv] = cellUV(CELL.torsoF, 0.64, torsoV(1.38));
      const crR = H * 0.0175;
      g.fillStyle = spec.isHome ? '#00A859' : spec.trim;
      g.beginPath();
      g.arc(px(cru), py(crv), crR, 0, TAU);
      g.fill();
      g.strokeStyle = '#F4C430';
      g.lineWidth = Math.max(2, H * 0.0042);
      g.stroke();
      g.fillStyle = '#D92B2B';
      g.beginPath();
      g.moveTo(px(cru), py(crv) - crR * 0.45);
      g.lineTo(px(cru) + crR * 0.42, py(crv) + crR * 0.36);
      g.lineTo(px(cru) - crR * 0.42, py(crv) + crR * 0.36);
      g.closePath();
      g.fill();

      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `900 ${Math.round(H * 0.020)}px system-ui,sans-serif`;
      const [su, sv] = cellUV(CELL.torsoF, 0.5, torsoV(1.225));
      g.lineWidth = Math.max(1.5, H * 0.003);
      g.strokeStyle = 'rgba(0,0,0,0.45)';
      g.strokeText(spec.sponsor, px(su), py(sv));
      g.fillStyle = spec.sponsorColor;
      g.fillText(spec.sponsor, px(su), py(sv));
    } else if (spec.isCoach) {
      // Houthalen coach jacket front zip + crest
      cRect(CELL.torsoF, 0.492, 0.08, 0.508, collarV, '#F4C430');
      const [cru, crv] = cellUV(CELL.torsoF, 0.64, torsoV(1.38));
      g.fillStyle = '#00A859';
      g.beginPath();
      g.arc(px(cru), py(crv), H * 0.016, 0, TAU);
      g.fill();
      g.strokeStyle = '#F4C430';
      g.lineWidth = 2;
      g.stroke();
    } else {
      const [bu, bv] = cellUV(CELL.torsoF, 0.36, torsoV(1.40));
      g.fillStyle = '#ffd400';
      g.beginPath();
      g.arc(px(bu), py(bv), H * 0.016, 0, TAU);
      g.fill();
    }

    // Arm cell: sleeve -> cuff -> forearm skin with subtle muscle shading -> hand / GK gloves
    const cuffTop = armV(1.2925), cuffBot = armV(1.2705), cuffUnder = armV(1.2555);
    const gloveTop = armV(0.930);
    cRect(CELL.arm, 0, 0, 1, 1, spec.isCoach ? spec.shirt : spec.skin);
    if (!spec.isCoach) {
      const [au0, av0] = cellUV(CELL.arm, 0, 0), [au1, av1] = cellUV(CELL.arm, 1, cuffUnder);
      const armGrad = g.createLinearGradient(px(au0), 0, px(au1), 0);
      armGrad.addColorStop(0, 'rgba(0,0,0,0.12)');
      armGrad.addColorStop(0.45, 'rgba(255,255,255,0.06)');
      armGrad.addColorStop(1, 'rgba(0,0,0,0.14)');
      g.fillStyle = armGrad;
      g.fillRect(px(au0), py(av1), px(au1 - au0), py(av0) - py(av1));
      cRect(CELL.arm, 0, armV(1.135), 1, armV(1.168), 'rgba(0,0,0,0.07)');
    }
    cRect(CELL.arm, 0, cuffUnder, 1, 1, spec.shirt);
    cRect(CELL.arm, 0, cuffBot, 1, cuffTop, spec.trim);
    cRect(CELL.arm, 0, cuffUnder, 1, cuffBot, shadeHex(spec.trim, -0.62));
    cRect(CELL.arm, 0, cuffUnder - 0.010, 1, cuffUnder, 'rgba(0,0,0,0.34)');
    if (spec.isCoach) {
      // Long coach jacket sleeve down to wrist
      cRect(CELL.arm, 0, armV(0.89), 1, 1, spec.shirt);
      cRect(CELL.arm, 0, armV(0.89), 1, armV(0.92), '#F4C430');
    }
    if (spec.isGK) cRect(CELL.arm, 0, 0, 1, gloveTop, spec.gloveColor);

    // Leg cell: bare legs with knee/quad/calf contour shading + shorts + socks
    const shortsEnd = SHORTS_V0, sockTop = legV(0.452), bandBot = legV(0.400);
    cRect(CELL.leg, 0, 0, 1, 1, spec.isCoach ? spec.shorts : spec.skin);
    if (!spec.isCoach) {
      const [lu0, lv0] = cellUV(CELL.leg, 0, sockTop), [lu1, lv1] = cellUV(CELL.leg, 1, shortsEnd);
      const legGrad = g.createLinearGradient(px(lu0), 0, px(lu1), 0);
      legGrad.addColorStop(0, 'rgba(0,0,0,0.14)');
      legGrad.addColorStop(0.5, 'rgba(255,255,255,0.06)');
      legGrad.addColorStop(1, 'rgba(0,0,0,0.14)');
      g.fillStyle = legGrad;
      g.fillRect(px(lu0), py(lv1), px(lu1 - lu0), py(lv0) - py(lv1));
      cRect(CELL.leg, 0.25, legV(0.505), 0.75, legV(0.545), 'rgba(255,255,255,0.07)');
      cRect(CELL.leg, 0, legV(0.545), 1, legV(0.575), 'rgba(0,0,0,0.07)');
    }
    cRect(CELL.leg, 0, shortsEnd, 1, 1, spec.shorts);
    cRect(CELL.leg, 0, 0, 1, sockTop, spec.isCoach ? spec.shorts : spec.socks);
    if (!spec.isCoach) {
      const sockAccent = spec.sockStripeColor || spec.trim;
      cRect(CELL.leg, 0, bandBot, 1, sockTop, sockAccent);
      cRect(CELL.leg, 0.225, shortsEnd + 0.026, 0.275, 0.99, spec.trim);
      cRect(CELL.leg, 0.725, shortsEnd + 0.026, 0.775, 0.99, spec.trim);
    }
    cRect(CELL.leg, 0, shortsEnd, 1, 0.7665, shadeHex(spec.shorts, -0.75));
    cRect(CELL.leg, 0, 0.7665, 1, 0.7755, shadeHex(spec.shorts, -0.45));
    cRect(CELL.leg, 0, 0.7755, 1, 0.7885, shadeHex(spec.shorts, 0.14));

    // Boot cell
    cRect(CELL.boot, 0, 0, 1, 1, spec.bootUpper);
    cRect(CELL.boot, 0, 0, 1, 0.140, spec.bootSole);
    cRect(CELL.boot, 0, 0.140, 1, 0.178, shadeHex(spec.bootSole, 0.34));
    cRect(CELL.boot, 0, 0.178, 1, 0.232, shadeHex(spec.bootUpper, -0.55));
    cRect(CELL.boot, 0.38, 0.90, 0.47, 1.0, '#e9e6dd');
    {
      const [f0u, f0v] = cellUV(CELL.boot, 0.22, 0.36);
      const [f1u, f1v] = cellUV(CELL.boot, 0.80, 0.62);
      g.strokeStyle = spec.bootFlash;
      g.lineWidth = Math.max(3, H * 0.012);
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(px(f0u), py(f0v));
      g.quadraticCurveTo(px((f0u + f1u) * 0.5), py(f0v - 0.05), px(f1u), py(f1v));
      g.stroke();
      g.lineCap = 'butt';
    }

    // Head cell + realistic anatomical face shading, detailed eyes, brows, nose & sculpted lips
    cRect(CELL.head, 0, 0, 1, 1, spec.skin);
    const hc = CELL.head;
    {
      const [u0, v0] = cellUV(hc, 0, 0), [u1, v1] = cellUV(hc, 1, 1);
      const gr = g.createLinearGradient(0, py(v1), 0, py(v0));
      gr.addColorStop(0.00, 'rgba(255,255,255,0.08)');
      gr.addColorStop(0.45, 'rgba(0,0,0,0)');
      gr.addColorStop(0.78, 'rgba(0,0,0,0.10)');
      gr.addColorStop(1.00, 'rgba(0,0,0,0.28)');
      g.fillStyle = gr;
      g.fillRect(px(u0), py(v1), px(u1 - u0), py(v0) - py(v1));

      const sg2 = g.createLinearGradient(px(u0), 0, px(u1), 0);
      sg2.addColorStop(0.00, 'rgba(0,0,0,0.26)');
      sg2.addColorStop(0.24, 'rgba(0,0,0,0.14)');
      sg2.addColorStop(0.50, 'rgba(255,255,255,0.06)');
      sg2.addColorStop(0.76, 'rgba(0,0,0,0.14)');
      sg2.addColorStop(1.00, 'rgba(0,0,0,0.26)');
      g.fillStyle = sg2;
      g.fillRect(px(u0), py(v1), px(u1 - u0), py(v0) - py(v1));
    }

    const eyePalettes = ['#3e2a1c', '#4a3520', '#2b4c6f', '#355c44', '#584023'];
    const irisHex = eyePalettes[Math.floor(rng() * eyePalettes.length)] || '#3e2a1c';
    const irisDark = shadeHex(irisHex, -0.42);
    const upperLipCol = shadeHex(spec.skin, -0.28);
    const lowerLipCol = shadeHex(spec.skin, -0.15);
    savedIrisHex = irisHex;
    savedIrisDark = irisDark;
    savedUpperLip = upperLipCol;
    savedLowerLip = lowerLipCol;

    if (spec.isCoach && coachFaceOut) {
      const [fu0, fv0] = cellUV(hc, 0, 0);
      const [fu1, fv1] = cellUV(hc, 1, 1);
      faceX0 = Math.max(0, Math.floor(px(fu0)));
      faceY0 = Math.max(0, Math.floor(py(fv1)));
      const fw = Math.min(W - faceX0, Math.ceil(px(fu1 - fu0)));
      const fh = Math.min(H - faceY0, Math.ceil(py(fv0) - py(fv1)));
      if (fw > 4 && fh > 4) {
        coachState.snap = g.getImageData(faceX0, faceY0, fw, fh);
      }
    }

    drawProceduralFace(g, W, H, spec, browRGB, irisHex, irisDark, upperLipCol, lowerLipCol, 'neutral');

    // Hair cell
    cRect(CELL.hair, 0, 0, 1, 1, spec.isCoach ? '#18181B' : spec.hair);
    for (let i = 0; i < 450; i++) {
      const [u, v] = cellUV(CELL.hair, rng(), rng());
      g.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.09)';
      g.fillRect(px(u), py(v), 2, 10);
    }

    // Misc swatches
    cRect(SW_EAR, 0, 0, 1, 1, spec.skin);
    cRect(SW_DARK, 0, 0, 1, 1, '#101012');
  }, { anisotropy: 4 });

  if (spec.isCoach && coachFaceOut && coachState.canvas && coachState.ctx && coachState.snap) {
    let currentExpr: CoachExpression = 'neutral';
    const capturedCtx: CanvasRenderingContext2D = coachState.ctx;
    const capturedSnap: ImageData = coachState.snap;
    const fx = faceX0;
    const fy = faceY0;
    coachFaceOut.ctrl = {
      tex,
      setExpression: (expr: CoachExpression) => {
        if (expr === currentExpr) return;
        currentExpr = expr;
        capturedCtx.putImageData(capturedSnap, fx, fy);
        drawProceduralFace(
          capturedCtx,
          size,
          size,
          spec,
          browRGB,
          savedIrisHex,
          savedIrisDark,
          savedUpperLip,
          savedLowerLip,
          expr
        );
        tex.needsUpdate = true;
      },
    };
  }

  return tex;
}

function buildSkeleton(s: number): THREE.Bone[] {
  const B = new Array<THREE.Bone>(BONE_COUNT);
  const mk = (i: number, name: string, x: number, y: number, z: number) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x * s, y * s, z * s);
    B[i] = b;
    return b;
  };
  const hips = mk(BI.hips, 'hips', 0, J.hipsBone, 0);
  const spine = mk(BI.spine, 'spine', 0, J.spine - J.hipsBone, 0);
  const chest = mk(BI.chest, 'chest', 0, J.chest - J.spine, 0);
  const neck = mk(BI.neck, 'neck', 0, J.neckBase - J.chest, 0);
  const head = mk(BI.head, 'head', 0, J.neckTop - J.neckBase, 0);
  hips.add(spine); spine.add(chest); chest.add(neck); neck.add(head);

  for (const side of [-1, 1] as const) {
    const o = side < 0 ? 0 : 4;
    const clav = mk(BI.clavL + o, side < 0 ? 'clavL' : 'clavR', 0, J.clavY - J.chest, side * J.clavLat);
    const uarm = mk(BI.uarmL + o, side < 0 ? 'uarmL' : 'uarmR', 0, J.shoulder - J.clavY, side * (J.shoulderLat - J.clavLat));
    const farm = mk(BI.farmL + o, side < 0 ? 'farmL' : 'farmR', 0, J.elbow - J.shoulder, side * (J.elbowLat - J.shoulderLat));
    const hand = mk(BI.handL + o, side < 0 ? 'handL' : 'handR', 0, J.wrist - J.elbow, side * (J.wristLat - J.elbowLat));
    chest.add(clav); clav.add(uarm); uarm.add(farm); farm.add(hand);

    const ol = side < 0 ? 0 : 3;
    const thigh = mk(BI.thighL + ol, side < 0 ? 'thighL' : 'thighR', 0, J.hip - J.hipsBone, side * J.hipLat);
    const shin = mk(BI.shinL + ol, side < 0 ? 'shinL' : 'shinR', 0, J.knee - J.hip, 0);
    const foot = mk(BI.footL + ol, side < 0 ? 'footL' : 'footR', 0, J.ankle - J.knee, 0);
    hips.add(thigh); thigh.add(shin); shin.add(foot);
  }
  return B;
}

const TORSO_RINGS: Array<[number, number, number, number, number, number, number, number?, number?]> = [
  [1.606, 0.013, 0.012, BI.head, 0.85, BI.neck, 0.15, 0, -0.002],
  [1.598, 0.028, 0.027, BI.head, 0.50, BI.neck, 0.50, 0, -0.002],
  [1.588, 0.038, 0.038, BI.neck, 0.85, BI.head, 0.15, 0, -0.003],
  [1.576, 0.045, 0.046, BI.neck, 1.00, BI.head, 0.00, 0, -0.004],
  [1.560, 0.050, 0.054, BI.neck, 1.00, BI.head, 0.00, 0, -0.005],
  [1.545, 0.055, 0.060, BI.neck, 1.00, BI.head, 0.00, 0, -0.004],
  [1.533, 0.061, 0.068, BI.neck, 0.86, BI.chest, 0.14, 0, -0.002],
  [1.527, 0.073, 0.088, BI.neck, 0.55, BI.chest, 0.45, 0, 0.000],
  [1.518, 0.078, 0.102, BI.chest, 0.72, BI.neck, 0.28, 0, 0.002],
  [1.508, 0.084, 0.122, BI.chest, 0.82, BI.neck, 0.18, 0, 0.004],
  [1.496, 0.095, 0.156, BI.chest, 0.92, BI.neck, 0.08, 0, 0.005],
  [1.478, 0.112, 0.188, BI.chest, 1.00, BI.spine, 0.00, 0, 0.007],
  [1.458, 0.126, 0.208, BI.chest, 1.00, BI.spine, 0.00, 0, 0.009],
  [1.430, 0.138, 0.217, BI.chest, 1.00, BI.spine, 0.00, 0, 0.011],
  [1.395, 0.144, 0.219, BI.chest, 1.00, BI.spine, 0.00, 0, 0.012],
  [1.352, 0.144, 0.211, BI.chest, 1.00, BI.spine, 0.00, 0, 0.010],
  [1.305, 0.136, 0.194, BI.chest, 0.82, BI.spine, 0.18, 0, 0.006],
  [1.255, 0.126, 0.175, BI.spine, 0.58, BI.chest, 0.42, 0, 0.002],
  [1.205, 0.119, 0.163, BI.spine, 0.88, BI.chest, 0.12, 0, 0.000],
  [1.160, 0.115, 0.158, BI.spine, 0.78, BI.hips, 0.22, 0, 0.002],
  [1.115, 0.115, 0.157, BI.hips, 0.55, BI.spine, 0.45, 0, 0.005],
  [1.070, 0.119, 0.164, BI.hips, 0.80, BI.spine, 0.20, 0, 0.003],
  [1.030, 0.125, 0.176, BI.hips, 1.00, BI.spine, 0.00, 0, -0.002],
  [0.995, 0.131, 0.188, BI.hips, 1.00, BI.spine, 0.00, 0, -0.007],
  [0.968, 0.133, 0.196, BI.hips, 1.00, BI.spine, 0.00, 0.55, -0.008],
  [0.952, 0.132, 0.195, BI.hips, 1.00, BI.spine, 0.00, 1.00, -0.006],
  [0.9455, 0.106, 0.168, BI.hips, 1.00, BI.spine, 0.00, 1.00, -0.004],
  [0.958, 0.092, 0.135, BI.hips, 1.00, BI.spine, 0.00, 0.70, -0.002],
];
const shirtHem = (a: number) => 0.006 * Math.cos(3 * a) - 0.007 * Math.abs(Math.sin(a));

const SHORTS_RINGS: Array<[number, number, number, number, number, number]> = [
  [1.055, 0.111, 0.132, 0.026, 0.00, 0],
  [1.020, 0.116, 0.136, 0.034, 0.00, 0],
  [0.985, 0.122, 0.138, 0.044, 0.05, 0],
  [0.950, 0.127, 0.134, 0.052, 0.14, 0],
  [0.905, 0.130, 0.127, 0.068, 0.32, 0],
  [0.860, 0.128, 0.122, 0.080, 0.55, 0],
  [0.815, 0.122, 0.116, 0.086, 0.72, 0.35],
  [0.785, 0.116, 0.111, 0.088, 0.82, 1.00],
  [0.772, 0.111, 0.106, 0.088, 0.86, 1.00],
  [0.763, 0.096, 0.091, 0.088, 0.88, 0.85],
  [0.757, 0.081, 0.077, 0.088, 0.90, 0.60],
];
const shortsHem = (a: number) => 0.009 * Math.pow(Math.sin(a), 2) + 0.004 * Math.cos(4 * a);

type LimbRole = 'chest' | 'uarm' | 'farm' | 'hand' | 'hips' | 'thigh' | 'shin' | 'foot';
const ARM_RINGS: Array<[number, number, number, number, number, LimbRole, number, LimbRole, number]> = [
  [1.492, 0.020, 0.018, 0.1450, 0.000, 'chest', 0.80, 'uarm', 0.20],
  [1.484, 0.036, 0.034, 0.1500, 0.001, 'chest', 0.66, 'uarm', 0.34],
  [1.470, 0.054, 0.050, 0.1570, 0.002, 'chest', 0.46, 'uarm', 0.54],
  [1.450, 0.064, 0.058, 0.1640, 0.002, 'chest', 0.26, 'uarm', 0.74],
  [1.422, 0.067, 0.059, 0.1700, 0.000, 'chest', 0.10, 'uarm', 0.90],
  [1.385, 0.063, 0.055, 0.1730, -0.001, 'uarm', 1.00, 'chest', 0.00],
  [1.352, 0.059, 0.051, 0.1770, -0.002, 'uarm', 1.00, 'farm', 0.00],
  [1.316, 0.055, 0.048, 0.1815, -0.003, 'uarm', 1.00, 'farm', 0.00],
  [1.292, 0.054, 0.047, 0.1845, -0.004, 'uarm', 1.00, 'farm', 0.00],
  [1.280, 0.059, 0.054, 0.1856, -0.004, 'uarm', 1.00, 'farm', 0.00],
  [1.271, 0.058, 0.053, 0.1862, -0.004, 'uarm', 1.00, 'farm', 0.00],
  [1.264, 0.050, 0.045, 0.1870, -0.004, 'uarm', 1.00, 'farm', 0.00],
  [1.256, 0.048, 0.043, 0.1876, -0.004, 'uarm', 0.97, 'farm', 0.03],
  [1.226, 0.047, 0.042, 0.1892, -0.003, 'uarm', 0.82, 'farm', 0.18],
  [1.186, 0.044, 0.039, 0.1930, -0.004, 'uarm', 0.58, 'farm', 0.42],
  [1.158, 0.042, 0.038, 0.1960, -0.007, 'uarm', 0.44, 'farm', 0.56],
  [1.140, 0.044, 0.039, 0.1976, -0.008, 'farm', 0.72, 'uarm', 0.28],
  [1.115, 0.047, 0.041, 0.1995, -0.002, 'farm', 0.90, 'uarm', 0.10],
  [1.080, 0.048, 0.041, 0.2020, 0.002, 'farm', 1.00, 'hand', 0.00],
  [1.035, 0.044, 0.037, 0.2045, 0.002, 'farm', 1.00, 'hand', 0.00],
  [0.985, 0.037, 0.032, 0.2080, 0.001, 'farm', 1.00, 'hand', 0.00],
  [0.935, 0.030, 0.026, 0.2115, 0.000, 'farm', 0.94, 'hand', 0.06],
  [0.902, 0.026, 0.023, 0.2135, 0.000, 'farm', 0.70, 'hand', 0.30],
  [0.888, 0.024, 0.021, 0.2145, 0.000, 'farm', 0.45, 'hand', 0.55],
];

const PALM_RINGS = [
  [0.9065, 0.0268, 0.0258, 0.000, 0.000],
  [0.8910, 0.0300, 0.0262, 0.001, 0.000],
  [0.8700, 0.0344, 0.0248, 0.003, 0.001],
  [0.8480, 0.0392, 0.0231, 0.005, 0.003],
  [0.8270, 0.0418, 0.0219, 0.007, 0.005],
  [0.8100, 0.0424, 0.0206, 0.008, 0.007],
  [0.8010, 0.0412, 0.0183, 0.009, 0.008],
];

const FINGERS = [
  [0.0322, 0.0090, 0.0735, 0.52],
  [0.0108, 0.0094, 0.0795, 0.76],
  [-0.0108, 0.0086, 0.0740, 0.99],
  [-0.0316, 0.0073, 0.0600, 1.24],
];

const LEG_RINGS: Array<[number, number, number, number, LimbRole, number, LimbRole, number]> = [
  [1.010, 0.076, 0.071, -0.003, 'hips', 0.45, 'thigh', 0.55],
  [0.950, 0.092, 0.083, -0.002, 'thigh', 0.85, 'hips', 0.15],
  [0.885, 0.102, 0.093, 0.002, 'thigh', 1.00, 'shin', 0.00],
  [0.830, 0.098, 0.089, 0.005, 'thigh', 1.00, 'shin', 0.00],
  [0.790, 0.094, 0.085, 0.006, 'thigh', 1.00, 'shin', 0.00],
  [0.740, 0.089, 0.081, 0.006, 'thigh', 1.00, 'shin', 0.00],
  [0.680, 0.082, 0.075, 0.004, 'thigh', 1.00, 'shin', 0.00],
  [0.620, 0.074, 0.068, 0.003, 'thigh', 1.00, 'shin', 0.00],
  [0.580, 0.067, 0.062, 0.003, 'thigh', 0.88, 'shin', 0.12],
  [0.552, 0.063, 0.058, 0.006, 'thigh', 0.62, 'shin', 0.38],
  [0.532, 0.061, 0.056, 0.009, 'thigh', 0.38, 'shin', 0.62],
  [0.512, 0.059, 0.054, 0.008, 'thigh', 0.18, 'shin', 0.82],
  [0.492, 0.059, 0.054, 0.000, 'shin', 0.90, 'thigh', 0.10],
  [0.470, 0.063, 0.058, -0.010, 'shin', 1.00, 'thigh', 0.00],
  [0.452, 0.068, 0.063, -0.016, 'shin', 1.00, 'foot', 0.00],
  [0.436, 0.071, 0.065, -0.020, 'shin', 1.00, 'foot', 0.00],
  [0.415, 0.074, 0.067, -0.024, 'shin', 1.00, 'foot', 0.00],
  [0.380, 0.070, 0.063, -0.024, 'shin', 1.00, 'foot', 0.00],
  [0.340, 0.060, 0.054, -0.020, 'shin', 1.00, 'foot', 0.00],
  [0.290, 0.048, 0.044, -0.015, 'shin', 1.00, 'foot', 0.00],
  [0.235, 0.038, 0.035, -0.009, 'shin', 0.92, 'foot', 0.08],
  [0.185, 0.032, 0.029, -0.004, 'shin', 0.70, 'foot', 0.30],
  [0.140, 0.030, 0.027, -0.001, 'shin', 0.40, 'foot', 0.60],
  [0.105, 0.031, 0.028, 0.001, 'shin', 0.18, 'foot', 0.82],
  [0.078, 0.030, 0.027, 0.002, 'foot', 1.00, 'shin', 0.00],
];

const BOOT_STATIONS = [
  [-0.068, 0.022, 0.036, 0.088, 0.025],
  [-0.058, 0.012, 0.032, 0.108, 0.031],
  [-0.032, 0.009, 0.029, 0.102, 0.037],
  [-0.004, 0.008, 0.027, 0.097, 0.040],
  [0.030, 0.008, 0.025, 0.093, 0.042],
  [0.068, 0.008, 0.023, 0.083, 0.043],
  [0.106, 0.008, 0.022, 0.069, 0.042],
  [0.142, 0.009, 0.022, 0.055, 0.038],
  [0.172, 0.011, 0.024, 0.041, 0.030],
  [0.192, 0.017, 0.027, 0.030, 0.017],
];
const BOOT_STUDS = [
  [0.163, 0.000, 0.0060],
  [0.138, 0.028, 0.0062],
  [0.100, 0.036, 0.0064],
  [0.058, 0.036, 0.0064],
  [0.020, 0.033, 0.0060],
  [-0.052, 0.021, 0.0066],
  [-0.030, 0.029, 0.0064],
];
const STUD_Y = 0.0015;

function lobeR(a: number, rx: number, rz: number, d: number) {
  const ca = Math.cos(a), sa = Math.sin(a);
  const A = (ca * ca) / (rx * rx) + (sa * sa) / (rz * rz);
  const C = (d * d) / (rz * rz) - 1;
  let best = 0;
  for (let i = 0; i < 2; i++) {
    const sd = i ? -d : d;
    const B = (-2 * sd * sa) / (rz * rz);
    const disc = B * B - 4 * A * C;
    if (disc <= 0) continue;
    const t = (-B + Math.sqrt(disc)) / (2 * A);
    if (t > best) best = t;
  }
  return best;
}

function headProfile(th: number, a: number): [number, number, number] {
  const cf = Math.cos(a);
  const sf = Math.abs(Math.sin(a));
  const fa = Math.abs(a);
  let k = 1, fx = 0;
  k += 0.026 * gs(th, 0.80, 0.50) * Math.max(0, -cf);
  k -= 0.048 * gs(th, 1.15, 0.30) * sf;
  const brow = gs(th, 1.42, 0.115) * Math.max(0, cf);
  k += 0.062 * brow; fx += 0.054 * brow;
  k -= 0.022 * gs(th, 1.35, 0.055) * gs(a, 0, 0.16);
  const eyeA = gs(fa, 0.42, 0.155);
  k -= 0.078 * gs(th, 1.575, 0.105) * eyeA * Math.max(0, cf);
  k += 0.042 * gs(th, 1.605, 0.062) * gs(fa, 0.42, 0.115) * Math.max(0, cf);
  k -= 0.022 * gs(th, 1.508, 0.038) * eyeA * Math.max(0, cf);
  const bridge = gs(th, 1.60, 0.17) * gs(a, 0, 0.150);
  const tip = gs(th, 1.855, 0.105) * gs(a, 0, 0.178);
  fx += 0.076 * bridge + 0.265 * tip;
  k += 0.036 * tip;
  const alar = gs(th, 1.905, 0.070) * gs(fa, 0.24, 0.102);
  fx += 0.095 * alar; k += 0.048 * alar;
  fx -= 0.040 * gs(th, 1.972, 0.055) * gs(fa, 0.19, 0.150);
  // Sculpted zygomatic cheekbones
  k += 0.062 * gs(th, 1.72, 0.145) * gs(fa, 0.68, 0.22);
  fx -= 0.030 * gs(th, 2.030, 0.035) * gs(a, 0, 0.085);
  fx += 0.056 * gs(th, 2.085, 0.048) * gs(a, 0, 0.29);
  fx -= 0.042 * gs(th, 2.130, 0.024) * gs(a, 0, 0.29);
  fx += 0.058 * gs(th, 2.180, 0.052) * gs(a, 0, 0.26);
  fx -= 0.022 * gs(th, 2.255, 0.058) * gs(a, 0, 0.29);
  const jt = smooth01((th - 1.68) / 0.94);
  k -= 0.225 * jt * (0.28 + 0.68 * sf + 0.62 * Math.max(0, -cf));
  // Defined mandibular jaw angle
  k += 0.082 * gs(th, 2.04, 0.130) * gs(fa, 1.00, 0.25);
  k += 0.034 * gs(th, 2.20, 0.19) * gs(fa, 0.72, 0.28);
  const chin = gs(th, 2.42, 0.20) * gs(a, 0, 0.34);
  fx += 0.155 * chin; k += 0.072 * chin;
  return [k, fx, 1 + 0.10 * chin];
}

const EAR_RINGS = [
  [0.186, 0.300, 0.970, 0.000, 0.000],
  [0.170, 0.278, 1.085, 0.012, 0.006],
  [0.126, 0.206, 1.045, -0.018, -0.020],
  [0.076, 0.122, 0.995, -0.034, -0.030],
  [0.030, 0.050, 0.940, -0.040, -0.032],
];

function buildBodyGeometry(s: number, spec: AthleteSpec): AccGeom {
  const acc = newAcc();
  const bw = spec.build;
  const bd = lerp(1, spec.build, 0.6);

  // Torso with natural spinal S-curve cx offset
  startPart(acc);
  const HEM_VY: Record<number, number> = { 0.968: 0.966, 0.952: 0.950, 0.9455: 0.928, 0.958: 0.907 };
  const tRings: TubeRing[] = TORSO_RINGS.map(([y, rx, rz, ia, wa, ib, wb, hk, cx]) => ({
    y: y * s,
    rx: rx * bd * s,
    rz: rz * bw * s,
    cx: (cx || 0) * s,
    w: [ia, wa, ib, wb],
    hk: (hk || 0) * s,
    vy: HEM_VY[y] !== undefined ? HEM_VY[y] * s : undefined,
  }));
  const tv = (y: number) => torsoV(y / s);
  buildTubeY(acc, tRings, 20, Math.PI / 2, -Math.PI / 2, CELL.torsoF, tv, torsoU, { edgeFn: shirtHem });
  buildTubeY(acc, tRings, 20, Math.PI * 1.5, Math.PI / 2, CELL.torsoB, tv, torsoU, { edgeFn: shirtHem });

  startPart(acc);
  const bot = tRings[tRings.length - 1];
  const [du, dv] = flatUV(SW_DARK);
  const botRow: number[] = [];
  for (let c = 0; c <= 12; c++) {
    const a = (c / 12) * TAU;
    botRow.push(
      pushVert(
        acc,
        bot.rx * 0.94 * Math.cos(a),
        bot.y,
        bot.rz * 0.94 * Math.sin(a),
        0,
        -1,
        0,
        du,
        dv,
        BI.hips,
        1,
        BI.spine,
        0
      )
    );
  }
  fanRing(acc, botRow, 0, bot.y - 0.012 * s, 0, 0, -1, 0, [du, dv], [BI.hips, 1, BI.spine, 0], false);

  // Shorts shell
  startPart(acc);
  const sSeg = 26;
  const sRows: number[][] = [];
  for (let k = SHORTS_RINGS.length - 1; k >= 0; k--) {
    const [y, Rx, Rz, d, wT, hemK] = SHORTS_RINGS[k];
    const rx = Rx * bd * s, rz = Rz * bw * s, dd = d * s;
    const row: number[] = [];
    for (let c = 0; c <= sSeg; c++) {
      const t = c / sSeg;
      const a = lerp(TAU, 0, t);
      const r = lobeR(a, rx, rz, dd);
      const x = r * Math.cos(a), z = r * Math.sin(a);
      const yy = y * s + hemK * shortsHem(a) * s;
      const wt = wT * smooth01((Math.abs(z) / (dd + rz)) * 1.7);
      const bone = z < 0 ? BI.thighL : BI.thighR;
      const [u, v] = cellUVg(CELL.leg, 1 - t, shortsV(y));
      row.push(pushVert(acc, x, yy, z, Math.cos(a), 0, Math.sin(a), u, v, bone, wt, BI.hips, 1 - wt));
    }
    sRows.push(row);
  }
  connectRows(acc, sRows);

  // Arms & Hands
  const sweptDigit = (pts: number[][], radii: number[], seg: number, uv: [number, number, number], w: [number, number, number, number]) => {
    const rows: number[][] = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const pa = pts[Math.max(0, i - 1)], pb = pts[Math.min(pts.length - 1, i + 1)];
      let ty = pb[1] - pa[1], tz = pb[2] - pa[2];
      const tl = Math.hypot(ty, tz) || 1;
      ty /= tl; tz /= tl;
      const row: number[] = [];
      for (let c = 0; c <= seg; c++) {
        const f = (c / seg) * TAU;
        const cf = Math.cos(f), sf = Math.sin(f);
        row.push(
          pushVert(
            acc,
            p[0] + radii[i] * cf,
            p[1] + radii[i] * sf * tz,
            p[2] - radii[i] * sf * ty,
            cf,
            sf * tz,
            -sf * ty,
            uv[0] + (c / seg) * uv[2],
            uv[1],
            w[0],
            w[1],
            w[2],
            w[3]
          )
        );
      }
      rows.push(row);
    }
    connectRows(acc, rows);
    const tip = pts[pts.length - 1];
    fanRing(acc, rows[rows.length - 1], tip[0], tip[1] - radii[pts.length - 1] * 0.55, tip[2], 0, -1, 0, [uv[0] + uv[2] * 0.5, uv[1]], w, false);
  };

  for (const side of [-1, 1] as const) {
    const roleMap: Record<LimbRole, number> =
      side < 0
        ? { chest: BI.chest, uarm: BI.uarmL, farm: BI.farmL, hand: BI.handL, hips: BI.hips, thigh: BI.thighL, shin: BI.shinL, foot: BI.footL }
        : { chest: BI.chest, uarm: BI.uarmR, farm: BI.farmR, hand: BI.handR, hips: BI.hips, thigh: BI.thighR, shin: BI.shinR, foot: BI.footR };

    startPart(acc);
    const armRings: TubeRing[] = ARM_RINGS.map(([y, rx, rz, lat, cx, ra, wa, rb, wb]) => ({
      y: y * s,
      rx: rx * bd * s,
      rz: rz * bw * s,
      cx: cx * s,
      cz: side * lat * s,
      w: [roleMap[ra], wa, roleMap[rb], wb],
    }));
    buildTubeY(acc, armRings, 12, TAU, 0, CELL.arm, (y) => armV(y / s), (t) => 1 - t, { capTop: true, capBottom: true });

    // Hand
    const cz0 = side * J.wristLat * s;
    const hw4: [number, number, number, number] = [roleMap.hand, 1, roleMap.farm, 0];
    startPart(acc);
    const pRows: number[][] = [];
    const knuckleY = PALM_RINGS[5][0];
    for (let k = 0; k < PALM_RINGS.length; k++) {
      const [ry, hx, hz, cx, cin] = PALM_RINGS[k];
      const row: number[] = [];
      const kb = gs(ry, knuckleY, 0.011);
      for (let c = 0; c <= 12; c++) {
        const f = (c / 12) * TAU;
        const cf = Math.cos(f), sf = Math.sin(f);
        const bx = se(cf, 0.70), bz = se(sf, 0.70);
        const dorsal = bz * side > 0 ? Math.abs(bz) : 0;
        const bpx = hx * bx;
        const bump =
          kb *
          dorsal *
          0.004 *
          (gs(bpx, 0.0322, 0.01) + gs(bpx, 0.0108, 0.01) + gs(bpx, -0.0108, 0.01) + gs(bpx, -0.0316, 0.009));
        const x = (cx + bpx) * s;
        const z = cz0 - side * cin * s + (hz * bw + bump) * s * bz;
        const [u, v] = cellUVg(CELL.arm, 0.42 + 0.16 * (c / 12), armV(ry));
        row.push(pushVert(acc, x, ry * s, z, bx, 0, bz, u, v, hw4[0], hw4[1], hw4[2], hw4[3]));
      }
      pRows.push(row);
    }
    connectRows(acc, pRows);
    const lastPalm = PALM_RINGS[PALM_RINGS.length - 1];
    const [pu, pv] = cellUVg(CELL.arm, 0.5, armV(lastPalm[0]));
    fanRing(acc, pRows[pRows.length - 1], lastPalm[3] * s, lastPalm[0] * s, cz0, 0, -1, 0, [pu, pv], hw4, false);

    for (let i = 0; i < FINGERS.length; i++) {
      const [fx, fr, fl, curl] = FINGERS[i];
      startPart(acc);
      const pts: number[][] = [], radii: number[] = [];
      let y = (knuckleY + 0.006) * s, z = cz0 - side * 0.008 * s, ang = 0;
      const step = (fl / 4) * s;
      for (let k = 0; k <= 4; k++) {
        if (k > 0) {
          ang += (curl / 4) * (0.55 + 0.55 * (k / 4));
          y -= step * Math.cos(ang);
          z -= side * step * Math.sin(ang);
        }
        pts.push([fx * (1 + 0.10 * (k / 4)) * s, y, z]);
        radii.push(fr * (k === 0 ? 1.06 : 1 - 0.16 * (k / 4)) * s);
      }
      const uvv = cellUVg(CELL.arm, 0.5, armV(0.775));
      sweptDigit(pts, radii, 6, [uvv[0] - 0.010, uvv[1], 0.020], hw4);
    }
  }

  // Legs & Boots
  for (const side of [-1, 1] as const) {
    const roleMap: Record<LimbRole, number> =
      side < 0
        ? { chest: BI.chest, uarm: BI.uarmL, farm: BI.farmL, hand: BI.handL, hips: BI.hips, thigh: BI.thighL, shin: BI.shinL, foot: BI.footL }
        : { chest: BI.chest, uarm: BI.uarmR, farm: BI.farmR, hand: BI.handR, hips: BI.hips, thigh: BI.thighR, shin: BI.shinR, foot: BI.footR };

    startPart(acc);
    const legRings: TubeRing[] = LEG_RINGS.map(([y, rx, rz, cx, ra, wa, rb, wb]) => ({
      y: y * s,
      rx: rx * bd * s,
      rz: rz * bw * s,
      cx: cx * s,
      cz: side * J.hipLat * s,
      w: [roleMap[ra], wa, roleMap[rb], wb],
    }));
    buildTubeY(acc, legRings, 14, TAU, 0, CELL.leg, (y) => legV(y / s), (t) => 1 - t, { capTop: true, capBottom: true });

    const cz0 = side * J.hipLat * s;
    const w4: [number, number, number, number] = [roleMap.foot, 1, 0, 0];
    const nSt = BOOT_STATIONS.length;
    const mkBoot = (kind: 'sole' | 'upper') => {
      const seg = kind === 'sole' ? 10 : 14;
      startPart(acc);
      const rows: number[][] = [];
      for (let k = 0; k < nSt; k++) {
        const [x, yb, ys, yt, hw] = BOOT_STATIONS[k];
        const sole = kind === 'sole';
        const y0 = sole ? yb : ys - 0.010;
        const y1 = sole ? ys : yt;
        const halfW = (sole ? hw - 0.0015 : hw) * bw;
        const yc = (y0 + y1) * 0.5 * s;
        const ry = Math.max(0.0015, (y1 - y0) * 0.5) * s;
        const rz = Math.max(0.002, halfW) * s;
        const p = sole ? 0.40 : 0.86;
        const row: number[] = [];
        for (let c = 0; c <= seg; c++) {
          const a = (c / seg) * TAU;
          const y = yc + ry * se(Math.cos(a), p);
          const z = cz0 + rz * se(Math.sin(a), p);
          const vv = sole ? lerp(0.01, 0.155, (1 + Math.cos(a)) * 0.5) : lerp(0.19, 0.99, (1 + Math.cos(a)) * 0.5);
          const [uu, vvv] = cellUVg(CELL.boot, 0.04 + 0.92 * (k / (nSt - 1)), vv);
          row.push(pushVert(acc, x * s, y, z, 0, Math.cos(a), Math.sin(a), uu, vvv, w4[0], w4[1], w4[2], w4[3]));
        }
        rows.push(row);
      }
      connectRows(acc, rows);
      const first = BOOT_STATIONS[0], last = BOOT_STATIONS[nSt - 1];
      const cc = (st: number[]) => [st[0] * s, ((kind === 'sole' ? st[1] : st[2] - 0.01) + (kind === 'sole' ? st[2] : st[3])) * 0.5 * s] as const;
      const [hx, hy] = cc(first), [tx, ty] = cc(last);
      fanRing(acc, rows[0], hx, hy, cz0, -1, 0, 0, cellUVg(CELL.boot, 0.06, kind === 'sole' ? 0.08 : 0.6), w4, false);
      fanRing(acc, rows[nSt - 1], tx, ty, cz0, 1, 0, 0, cellUVg(CELL.boot, 0.94, kind === 'sole' ? 0.08 : 0.6), w4, true);
    };
    mkBoot('sole');
    mkBoot('upper');

    // Studs
    const uvS = cellUVg(CELL.boot, 0.5, 0.055);
    for (const [sx, sz, sr] of BOOT_STUDS) {
      const zs = sz === 0 ? [0] : [-sz, sz];
      for (const zz of zs) {
        startPart(acc);
        const top = 0.010 * s, bot = STUD_Y * s;
        const cx = sx * s, cz = cz0 + zz * bw * s;
        const sRows2: number[][] = [];
        for (const [yy, rr] of [[top + 0.001 * s, sr], [bot, sr * 0.56]]) {
          const row: number[] = [];
          for (let c = 0; c <= 6; c++) {
            const f = (c / 6) * TAU;
            row.push(pushVert(acc, cx + rr * s * Math.cos(f), yy, cz + rr * s * Math.sin(f), Math.cos(f), -0.35, Math.sin(f), uvS[0], uvS[1], w4[0], w4[1], w4[2], w4[3]));
          }
          sRows2.push(row);
        }
        connectRows(acc, sRows2);
        fanRing(acc, sRows2[1], cx, bot - 0.0008 * s, cz, 0, -1, 0, uvS, w4, false);
      }
    }

    // Boot ankle collar
    startPart(acc);
    const collar = [
      [0.082, 0.0455, 0.0430],
      [0.100, 0.0448, 0.0422],
      [0.118, 0.0430, 0.0405],
      [0.130, 0.0400, 0.0378],
      [0.126, 0.0330, 0.0312],
      [0.114, 0.0292, 0.0276],
    ];
    const cRows: number[][] = [];
    for (let k = 0; k < collar.length; k++) {
      const [cy, crx, crz] = collar[k];
      const row: number[] = [];
      for (let c = 0; c <= 14; c++) {
        const a = lerp(TAU, 0, c / 14);
        const ca = Math.cos(a), sa = Math.sin(a);
        const [uu, vv] = cellUVg(CELL.boot, 0.12 + 0.24 * (c / 14), lerp(0.62, 0.99, (cy - 0.082) / 0.048));
        row.push(pushVert(acc, -0.010 * s + crx * s * ca, cy * s, cz0 + crz * bw * s * sa, ca, 0, sa, uu, vv, w4[0], w4[1], w4[2], w4[3]));
      }
      cRows.push(row);
    }
    connectRows(acc, cRows);
  }

  // Head + Ears
  startPart(acc);
  const hcy = J.headC * s, hR = J.headR * s, hcx0 = HEAD_CX * s;
  const hRows: number[][] = [];
  for (let li = 24; li >= 0; li--) {
    const th = (li / 24) * HEAD_TH_MAX;
    const st = Math.sin(th), ct = Math.cos(th);
    const row: number[] = [];
    for (let c = 0; c <= 28; c++) {
      const u = c / 28;
      const a = (0.5 - u) * TAU;
      const [k, fx, ky] = headProfile(th, a);
      const rx = hR * HEAD_SX * k, ry = hR * HEAD_SY * ky, rz = hR * HEAD_SZ * k;
      const x = hcx0 + rx * st * Math.cos(a) + fx * hR * Math.max(0, Math.cos(a) * 0.6 + 0.4);
      const [uu, vv] = cellUVg(CELL.head, u, 1 - th / Math.PI);
      row.push(pushVert(acc, x, hcy + ry * ct, rz * st * Math.sin(a), st * Math.cos(a), ct, st * Math.sin(a), uu, vv, BI.head, 1, BI.neck, 0));
    }
    hRows.push(row);
  }
  connectRows(acc, hRows);

  for (const side of [-1, 1] as const) {
    startPart(acc);
    const RZ = hR * HEAD_SZ * 0.985;
    const ecx = hcx0 - 0.215 * hR, ecy = hcy - 0.130 * hR;
    const eRows: number[][] = [];
    for (let k = 0; k < EAR_RINGS.length; k++) {
      const [rx, ry, ez, yo, xo] = EAR_RINGS[k];
      const row: number[] = [];
      for (let c = 0; c <= 12; c++) {
        const f = side * (c / 12) * TAU;
        const cf = Math.cos(f), sf = Math.sin(f);
        const lobe = Math.max(0, -sf) * (0.45 + 0.55 * cf) * Math.max(0, 1 - (1.5 * k) / (EAR_RINGS.length - 1));
        const x = ecx + xo * hR + rx * hR * cf * (1 + 0.08 * lobe);
        const y = ecy + yo * hR + ry * hR * sf - lobe * 0.050 * hR;
        const z = side * (ez + 0.030 * lobe) * RZ;
        const [uu, vv] = cellUVg(SW_EAR, 0.5 + 0.46 * cf * (1 - 0.18 * k), 0.5 + 0.46 * sf * (1 - 0.18 * k));
        row.push(pushVert(acc, x, y, z, -0.25 * cf, 0.25 * sf, side, uu, vv, BI.head, 1, BI.neck, 0));
      }
      eRows.push(row);
    }
    connectRows(acc, eRows);
    const lastEar = EAR_RINGS[EAR_RINGS.length - 1];
    fanRing(acc, eRows[eRows.length - 1], ecx + lastEar[4] * hR, ecy + lastEar[3] * hR, side * (lastEar[2] - 0.030) * RZ, 0, 0, side, cellUVg(SW_EAR, 0.5, 0.5), [BI.head, 1, BI.neck, 0], side < 0);
  }

  // Sculpted 3D Hair Shell (or Coach Cap Crown)
  const STYLE_CFG = {
    short: { t: 0.074, vol: 0.022, front: 1.03, back: 2.10, peak: 0.06, fade: 0.12, quiff: 0, curl: 0 },
    fade: { t: 0.112, vol: 0.060, front: 1.00, back: 2.02, peak: 0.05, fade: 0.66, quiff: 0.05, curl: 0 },
    curly: { t: 0.145, vol: 0.058, front: 1.07, back: 2.04, peak: 0.05, fade: 0.10, quiff: 0, curl: 1.0 },
    spiky: { t: 0.095, vol: 0.042, front: 1.00, back: 2.08, peak: 0.11, fade: 0.34, quiff: 0.115, curl: 0.35 },
    ponytail: { t: 0.088, vol: 0.026, front: 1.03, back: 2.24, peak: 0.06, fade: 0.04, quiff: 0, curl: 0 },
    braids: { t: 0.105, vol: 0.036, front: 1.02, back: 2.28, peak: 0.05, fade: 0.06, quiff: 0, curl: 0.65 },
  }[spec.hairStyle];

  startPart(acc);
  const hairRows: number[][] = [];
  for (let li = 11; li >= 0; li--) {
    const tuck = li > 10;
    const row: number[] = [];
    for (let c = 0; c <= 26; c++) {
      const u = c / 26;
      const a = (0.5 - u) * TAU;
      const wf = 0.5 - 0.5 * Math.cos(a);
      const eBase = lerp(STYLE_CFG.front, STYLE_CFG.back, smooth01(wf)) - STYLE_CFG.peak * gs(a, 0, 0.55) + 0.07 * gs(Math.abs(a), 1.22, 0.17) - 0.40 * gs(Math.abs(a), 1.86, 0.36);
      const e = spec.isCoach ? lerp(1.15, 1.85, wf) : eBase;
      const th = tuck ? e + 0.10 : (e * li) / 10;
      const [k, fx, ky] = headProfile(th, a);
      let kk: number;
      if (tuck) kk = k - 0.055;
      else {
        const rim = 0.22 + 0.78 * smooth01((e - th) / (0.45 + 0.4 * STYLE_CFG.t * 6));
        const sideK = 1 - STYLE_CFG.fade * gs(Math.abs(a), 1.62, 0.66);
        kk = k + STYLE_CFG.t * rim * sideK + STYLE_CFG.vol * gs(th, 0.32, 0.60);
        kk += STYLE_CFG.quiff * gs(th, 0.72, 0.34) * gs(a, 0, 0.80);
        if (STYLE_CFG.curl) {
          kk += STYLE_CFG.curl * rim * (0.026 * Math.sin(th * 6.3) * Math.sin(a * 5.0) + 0.020 * Math.sin(th * 10.4 + 1.7) * Math.sin(a * 8.0 + 0.6));
        }
        if (spec.isCoach && th < 1.25 && Math.cos(a) > 0.35) {
          // Baseball cap visor peak projecting forward (+X)
          kk += 0.55 * Math.pow(Math.cos(a) - 0.35, 1.3) * gs(th, 1.05, 0.14);
        }
      }
      const rx = hR * HEAD_SX * kk, rz = hR * HEAD_SZ * kk;
      const ry = hR * HEAD_SY * ky * (tuck ? kk / Math.max(0.2, k) : 1 + (kk - k) * 0.6);
      const st = Math.sin(th), ct = Math.cos(th);
      const x = hcx0 + rx * st * Math.cos(a) + fx * hR * Math.max(0, Math.cos(a) * 0.6 + 0.4);
      const [uu, vv] = cellUVg(CELL.hair, u, clamp(1 - th / Math.PI, 0, 1));
      row.push(pushVert(acc, x, hcy + ry * ct, rz * st * Math.sin(a), st * Math.cos(a), ct, st * Math.sin(a), uu, vv, BI.head, 1, BI.neck, 0));
    }
    hairRows.push(row);
  }
  connectRows(acc, hairRows);

  // Ponytail / braids extension for players with long hair
  if ((spec.hairStyle === 'ponytail' || spec.hairStyle === 'braids') && !spec.isCoach) {
    startPart(acc);
    const pts = [
      [(HEAD_CX - 0.105) * s, (J.headC + 0.01) * s, 0],
      [(HEAD_CX - 0.155) * s, (J.headC - 0.05) * s, 0],
      [(HEAD_CX - 0.175) * s, (J.headC - 0.14) * s, 0],
    ];
    const pRadii = [0.024 * s, 0.028 * s, 0.014 * s];
    const [hu, hv] = cellUVg(CELL.hair, 0.5, 0.5);
    const tailRows: number[][] = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const row: number[] = [];
      for (let c = 0; c <= 8; c++) {
        const f = (c / 8) * TAU;
        row.push(pushVert(acc, p[0] + pRadii[i] * Math.cos(f) * 0.6, p[1], p[2] + pRadii[i] * Math.sin(f), Math.cos(f), -0.3, Math.sin(f), hu, hv, BI.head, 0.8, BI.neck, 0.2));
      }
      tailRows.push(row);
    }
    connectRows(acc, tailRows);
  }

  recomputeNormals(acc);
  return acc;
}

// Actions (FIFAcher keyframes + Coach Marniq reactions)
interface ActionDef {
  dur: number;
  lock: 'free' | 'slide' | 'stop';
  head: number;
  tracks: Record<string, Array<[number, number]>>;
}

function sampleTrack(keys: Array<[number, number]>, u: number): number {
  if (u <= keys[0][0]) return keys[0][1];
  const last = keys[keys.length - 1];
  if (u >= last[0]) return last[1];
  for (let i = 0; i < keys.length - 1; i++) {
    const k0 = keys[i], k1 = keys[i + 1];
    if (u <= k1[0]) {
      const t = (u - k0[0]) / Math.max(1e-6, k1[0] - k0[0]);
      return lerp(k0[1], k1[1], smooth01(t));
    }
  }
  return last[1];
}

function mirrorChannelName(name: string): string {
  return name.replace(/([a-z]+)(L|R)_/, (_, base, side) => base + (side === 'L' ? 'R' : 'L') + '_');
}
function mirrorSign(name: string): number {
  if (name === 'hips_pz') return -1;
  if (name === 'hips_px' || name === 'hips_py') return 1;
  if (name.endsWith('_x') || name.endsWith('_y')) return -1;
  return 1;
}
function mirrorAction(def: ActionDef): ActionDef {
  const tracks: Record<string, Array<[number, number]>> = {};
  for (const ch in def.tracks) {
    const sgnv = mirrorSign(ch);
    tracks[mirrorChannelName(ch)] = def.tracks[ch].map(([t, v]) => [t, v * sgnv]);
  }
  return { ...def, tracks };
}

const ACT_PASS: ActionDef = {
  dur: 0.48, lock: 'free', head: 0.55,
  tracks: {
    thighR_z: [[0, 0.05], [0.16, -0.52], [0.32, 0.80], [0.46, 0.44], [1, 0.08]],
    shinR_z: [[0, -0.1], [0.16, -0.92], [0.32, -0.10], [0.55, -0.32], [1, -0.16]],
    thighR_y: [[0, 0], [0.14, -0.38], [0.34, -0.62], [0.62, -0.24], [1, 0]],
    footR_z: [[0, 0], [0.26, 0.28], [0.56, 0.1], [1, 0]],
    thighL_z: [[0, 0], [0.2, -0.14], [0.6, -0.06], [1, 0]],
    shinL_z: [[0, 0], [0.2, -0.34], [0.6, -0.18], [1, -0.05]],
    hips_py: [[0, 0], [0.24, -0.07], [0.6, -0.03], [1, 0]],
    spine_z: [[0, 0], [0.3, -0.14], [1, -0.02]],
    chest_y: [[0, 0], [0.18, 0.18], [0.35, -0.16], [1, 0]],
    uarmL_x: [[0, 0.1], [0.3, 0.58], [0.7, 0.22], [1, 0.08]],
    uarmR_x: [[0, -0.1], [0.3, -0.36], [1, -0.08]],
    uarmL_z: [[0, 0], [0.3, 0.36], [1, 0]],
    uarmR_z: [[0, 0], [0.3, -0.3], [1, 0]],
  },
};

const ACT_SHOOT: ActionDef = {
  dur: 0.82, lock: 'free', head: 0.35,
  tracks: {
    thighR_z: [[0, 0.05], [0.22, -0.98], [0.38, 1.14], [0.58, 0.90], [1, 0.14]],
    shinR_z: [[0, -0.1], [0.22, -1.62], [0.38, -0.15], [0.60, -0.12], [1, -0.28]],
    footR_z: [[0, 0], [0.28, -0.56], [0.54, -0.46], [1, 0]],
    thighL_z: [[0, 0], [0.22, -0.20], [0.54, -0.06], [1, 0]],
    shinL_z: [[0, 0], [0.22, -0.46], [0.58, -0.24], [1, -0.05]],
    hips_py: [[0, 0], [0.22, -0.12], [0.46, -0.02], [0.62, 0.04], [1, 0]],
    hips_ry: [[0, 0], [0.22, -0.18], [0.42, 0.22], [0.75, 0.08], [1, 0]],
    hips_rz: [[0, 0], [0.26, 0.12], [0.44, -0.15], [1, 0]],
    spine_z: [[0, 0], [0.24, 0.18], [0.44, -0.32], [0.70, -0.20], [1, -0.04]],
    chest_y: [[0, 0], [0.22, 0.36], [0.44, -0.42], [0.75, -0.16], [1, 0]],
    uarmL_x: [[0, 0.1], [0.38, 1.02], [0.74, 0.34], [1, 0.08]],
    uarmL_z: [[0, 0], [0.38, 0.66], [1, 0]],
    uarmR_x: [[0, -0.1], [0.38, -0.62], [1, -0.08]],
    uarmR_z: [[0, 0], [0.28, -0.54], [0.58, 0.32], [1, 0]],
    farmL_z: [[0, 0.2], [0.38, 0.54], [1, 0.2]],
  },
};

const ACT_TACKLE: ActionDef = {
  dur: 0.72, lock: 'slide', head: 0.3,
  tracks: {
    tilt_z: [[0, 0], [0.14, 0.44], [0.62, 0.52], [0.85, 0.26], [1, 0]],
    tilt_x: [[0, 0], [0.16, 0.30], [0.62, 0.35], [0.85, 0.1], [1, 0]],
    hips_py: [[0, 0], [0.14, -0.42], [0.55, -0.58], [0.80, -0.42], [1, -0.02]],
    thighR_z: [[0, 0.1], [0.16, 1.24], [0.62, 1.18], [0.88, 0.4], [1, 0.05]],
    shinR_z: [[0, -0.2], [0.16, -0.14], [0.62, -0.1], [0.88, -0.5], [1, -0.1]],
    footR_z: [[0, 0], [0.2, -0.34], [0.7, -0.32], [1, 0]],
    thighL_z: [[0, 0], [0.16, 0.5], [0.62, 0.55], [0.9, 0.1], [1, 0]],
    thighL_y: [[0, 0], [0.16, 0.5], [0.62, 0.5], [1, 0]],
    shinL_z: [[0, 0], [0.16, -1.95], [0.62, -1.9], [0.9, -0.4], [1, -0.05]],
    spine_z: [[0, 0], [0.16, 0.18], [0.62, 0.2], [1, 0]],
    chest_y: [[0, 0], [0.16, -0.25], [0.62, -0.25], [1, 0]],
    uarmL_x: [[0, 0.1], [0.16, 1.0], [0.62, 1.1], [1, 0.08]],
    uarmR_x: [[0, -0.1], [0.16, -0.9], [0.5, -0.5], [1, -0.08]],
    uarmR_z: [[0, 0], [0.16, 0.7], [0.62, 0.6], [1, 0]],
    farmR_z: [[0, 0.2], [0.2, 0.9], [1, 0.2]],
  },
};

const ACT_GK_DIVE_L: ActionDef = {
  dur: 1.08, lock: 'stop', head: 0.15,
  tracks: {
    hips_py: [[0, 0], [0.09, -0.18], [0.22, 0.02], [0.44, -0.22], [0.68, -0.26], [0.86, -0.14], [1, -0.02]],
    hips_pz: [[0, 0], [0.09, -0.04], [0.26, 0.44], [0.46, 0.42], [0.68, 0.24], [0.86, 0.08], [1, 0]],
    tilt_x: [[0, 0], [0.09, -0.18], [0.28, -1.16], [0.52, -1.44], [0.74, -1.12], [0.90, -0.32], [1, 0]],
    tilt_z: [[0, 0], [0.10, -0.08], [0.46, -0.04], [1, 0]],
    uarmL_x: [[0, 0.36], [0.10, 0.78], [0.30, 2.94], [0.64, 2.98], [0.84, 1.05], [1, 0.36]],
    uarmR_x: [[0, -0.36], [0.10, -0.62], [0.32, -2.90], [0.64, -2.94], [0.84, -0.85], [1, -0.36]],
    uarmL_z: [[0, 0.32], [0.32, 0.24], [1, 0.32]],
    uarmR_z: [[0, 0.32], [0.34, 0.26], [1, 0.32]],
    farmL_z: [[0, 0.92], [0.30, 0.14], [0.78, 0.55], [1, 0.92]],
    farmR_z: [[0, 0.92], [0.32, 0.16], [0.78, 0.55], [1, 0.92]],
    thighL_z: [[0, 0.28], [0.10, 0.85], [0.34, 0.38], [0.66, 0.42], [1, 0.28]],
    shinL_z: [[0, -0.52], [0.10, -1.12], [0.36, -0.88], [0.76, -0.95], [1, -0.52]],
    thighR_z: [[0, 0.28], [0.12, 0.58], [0.36, 0.52], [0.68, 0.62], [1, 0.28]],
    thighR_x: [[0, -0.14], [0.36, 0.26], [0.68, 0.28], [1, -0.14]],
    shinR_z: [[0, -0.52], [0.12, -0.84], [0.40, -1.08], [0.78, -1.02], [1, -0.52]],
    spine_z: [[0, -0.14], [0.10, -0.20], [0.46, 0.06], [1, -0.14]],
    head_x: [[0, 0], [0.36, 0.42], [0.76, 0.24], [1, 0]],
  },
};

const ACT_CELEBRATE: ActionDef = {
  dur: 4.8, lock: 'stop', head: 0.0,
  tracks: {
    uarmL_x: [[0, 0.1], [0.08, 2.55], [0.28, 2.65], [0.40, 2.10], [0.54, 2.68], [0.68, 2.15], [0.82, 2.62], [0.92, 2.30], [1, 0.15]],
    uarmR_x: [[0, -0.1], [0.08, -2.55], [0.28, -2.65], [0.40, -2.10], [0.54, -2.68], [0.68, -2.15], [0.82, -2.62], [0.92, -2.30], [1, -0.15]],
    farmL_z: [[0, 0.2], [0.12, 0.35], [0.54, 0.72], [0.86, 0.38], [1, 0.2]],
    farmR_z: [[0, 0.2], [0.12, 0.35], [0.54, 0.72], [0.86, 0.38], [1, 0.2]],
    hips_py: [[0, 0], [0.10, -0.14], [0.20, 0.30], [0.30, -0.04], [0.44, 0], [0.56, 0.26], [0.68, -0.02], [0.80, 0.16], [1, 0]],
    thighL_z: [[0, 0], [0.20, 0.50], [0.30, 0.10], [0.56, 0.44], [0.68, 0.05], [0.80, 0.28], [1, 0]],
    shinL_z: [[0, 0], [0.20, -0.85], [0.30, -0.15], [0.56, -0.78], [0.68, -0.10], [0.80, -0.45], [1, -0.05]],
    thighR_z: [[0, 0], [0.20, 0.50], [0.30, 0.10], [0.56, 0.44], [0.68, 0.05], [0.80, 0.28], [1, 0]],
    shinR_z: [[0, 0], [0.20, -0.85], [0.30, -0.15], [0.56, -0.78], [0.68, -0.10], [0.80, -0.45], [1, -0.05]],
    spine_z: [[0, 0], [0.14, 0.22], [0.78, 0.18], [1, 0]],
    head_y: [[0, 0], [0.25, -0.16], [0.55, 0.18], [0.82, 0.0], [1, 0]],
    head_z: [[0, 0], [0.14, 0.35], [0.78, 0.28], [1, 0]],
  },
};

const ACT_COACH_SAD: ActionDef = {
  dur: 4.8, lock: 'stop', head: 0.0,
  tracks: {
    uarmL_x: [[0, 0.1], [0.12, 1.85], [0.86, 1.92], [1, 0.15]],
    uarmR_x: [[0, -0.1], [0.12, -1.85], [0.86, -1.92], [1, -0.15]],
    farmL_z: [[0, 0.2], [0.12, 1.95], [0.86, 1.90], [1, 0.2]],
    farmR_z: [[0, 0.2], [0.12, 1.95], [0.86, 1.90], [1, 0.2]],
    spine_z: [[0, 0], [0.14, -0.26], [0.86, -0.24], [1, 0]],
    chest_z: [[0, 0], [0.14, -0.22], [0.86, -0.2], [1, 0]],
    head_y: [[0, 0], [0.24, -0.22], [0.42, 0.22], [0.60, -0.20], [0.78, 0.16], [0.90, 0], [1, 0]],
    head_z: [[0, 0], [0.14, -0.45], [0.86, -0.42], [1, 0]],
    hips_py: [[0, 0], [0.18, -0.12], [0.86, -0.10], [1, 0]],
    thighL_z: [[0, 0], [0.18, 0.22], [0.86, 0.2], [1, 0]],
    shinL_z: [[0, 0], [0.18, -0.42], [0.86, -0.4], [1, -0.05]],
    thighR_z: [[0, 0], [0.18, 0.22], [0.86, 0.2], [1, 0]],
    shinR_z: [[0, 0], [0.18, -0.42], [0.86, -0.4], [1, -0.05]],
  },
};

const ACT_GK_CATCH: ActionDef = {
  dur: 2.8, lock: 'free', head: 0.75,
  tracks: {
    hips_py: [[0, 0], [0.07, -0.14], [0.16, -0.04], [0.90, -0.02], [1, 0]],
    spine_z: [[0, 0], [0.08, -0.14], [0.18, -0.05], [0.90, -0.04], [1, 0]],
    uarmL_x: [[0, 0.1], [0.08, 1.45], [0.18, 1.10], [0.90, 1.05], [1, 0.12]],
    uarmR_x: [[0, -0.1], [0.08, -1.45], [0.18, -1.10], [0.90, -1.05], [1, -0.12]],
    uarmL_z: [[0, 0], [0.08, 0.42], [0.18, 0.52], [0.90, 0.50], [1, 0]],
    uarmR_z: [[0, 0], [0.08, 0.42], [0.18, 0.52], [0.90, 0.50], [1, 0]],
    farmL_z: [[0, 0.22], [0.08, 0.65], [0.18, 1.55], [0.90, 1.52], [1, 0.22]],
    farmR_z: [[0, 0.22], [0.08, 0.65], [0.18, 1.55], [0.90, 1.52], [1, 0.22]],
    handL_z: [[0, 0.12], [0.18, 0.35], [0.90, 0.32], [1, 0.12]],
    handR_z: [[0, 0.12], [0.18, 0.35], [0.90, 0.32], [1, 0.12]],
  },
};

const ACT_GK_PUNT: ActionDef = {
  dur: 0.88, lock: 'free', head: 0.35,
  tracks: {
    uarmL_x: [[0, 0.85], [0.18, 1.15], [0.42, 0.95], [0.75, 0.35], [1, 0.11]],
    uarmR_x: [[0, -0.85], [0.18, -1.15], [0.42, -0.75], [0.75, -0.30], [1, -0.11]],
    uarmL_z: [[0, 0.45], [0.22, 0.60], [0.55, 0.35], [1, 0]],
    uarmR_z: [[0, 0.45], [0.22, 0.55], [0.55, -0.35], [1, 0]],
    farmL_z: [[0, 1.35], [0.24, 0.55], [0.60, 0.30], [1, 0.22]],
    farmR_z: [[0, 1.35], [0.24, 0.55], [0.60, 0.30], [1, 0.22]],
    thighR_z: [[0, 0.05], [0.24, -0.75], [0.42, 1.25], [0.62, 0.92], [1, 0.10]],
    shinR_z: [[0, -0.10], [0.24, -1.45], [0.42, -0.12], [0.65, -0.15], [1, -0.20]],
    footR_z: [[0, 0], [0.35, -0.52], [0.58, -0.45], [1, 0]],
    thighL_z: [[0, 0], [0.24, -0.18], [0.60, -0.06], [1, 0]],
    shinL_z: [[0, 0], [0.24, -0.32], [0.60, -0.18], [1, -0.05]],
    hips_py: [[0, 0], [0.24, -0.09], [0.44, 0.04], [1, 0]],
    spine_z: [[0, 0], [0.24, 0.18], [0.45, -0.26], [0.75, -0.12], [1, -0.03]],
    chest_y: [[0, 0], [0.24, 0.28], [0.45, -0.34], [0.75, -0.12], [1, 0]],
  },
};

const ACT_THROW_IN: ActionDef = {
  dur: 0.78, lock: 'free', head: 0.45,
  tracks: {
    spine_z: [[0, 0], [0.25, 0.26], [0.46, -0.32], [0.76, -0.14], [1, -0.03]],
    chest_z: [[0, 0], [0.25, 0.20], [0.46, -0.24], [0.76, -0.08], [1, 0]],
    uarmL_x: [[0, 0.15], [0.24, 2.55], [0.46, 1.75], [0.72, 0.55], [1, 0.11]],
    uarmR_x: [[0, -0.15], [0.24, -2.55], [0.46, -1.75], [0.72, -0.55], [1, -0.11]],
    uarmL_z: [[0, 0.20], [0.24, -0.35], [0.46, 0.95], [0.75, 0.35], [1, 0]],
    uarmR_z: [[0, 0.20], [0.24, -0.35], [0.46, 0.95], [0.75, 0.35], [1, 0]],
    farmL_z: [[0, 0.45], [0.24, 1.75], [0.46, 0.35], [0.75, 0.28], [1, 0.22]],
    farmR_z: [[0, 0.45], [0.24, 1.75], [0.46, 0.35], [0.75, 0.28], [1, 0.22]],
    thighL_z: [[0, 0], [0.25, 0.22], [0.55, 0.15], [1, 0.03]],
    thighR_z: [[0, 0], [0.25, -0.20], [0.55, -0.10], [1, 0.03]],
  },
};

const ACT_HEADER: ActionDef = {
  dur: 0.68, lock: 'free', head: 0.22,
  tracks: {
    hips_py: [[0, 0], [0.14, -0.14], [0.36, 0.48], [0.60, 0.26], [0.84, -0.06], [1, 0]],
    thighL_z: [[0, 0], [0.14, 0.48], [0.36, 0.34], [0.75, 0.18], [1, 0.03]],
    shinL_z: [[0, -0.07], [0.14, -0.82], [0.36, -0.58], [0.80, -0.25], [1, -0.07]],
    thighR_z: [[0, 0], [0.14, 0.48], [0.36, 0.34], [0.75, 0.18], [1, 0.03]],
    shinR_z: [[0, -0.07], [0.14, -0.82], [0.36, -0.58], [0.80, -0.25], [1, -0.07]],
    spine_z: [[0, 0], [0.22, 0.34], [0.43, -0.50], [0.72, -0.18], [1, -0.03]],
    chest_z: [[0, 0], [0.22, 0.26], [0.43, -0.40], [0.72, -0.12], [1, 0]],
    head_z: [[0, 0], [0.22, 0.30], [0.43, -0.54], [0.72, -0.15], [1, 0]],
    uarmL_x: [[0, 0.11], [0.30, 1.05], [0.55, 0.68], [1, 0.11]],
    uarmR_x: [[0, -0.11], [0.30, -1.05], [0.55, -0.68], [1, -0.11]],
  },
};

const ACT_FIRST_TOUCH: ActionDef = {
  dur: 0.36, lock: 'free', head: 0.65,
  tracks: {
    hips_py: [[0, 0], [0.34, -0.08], [0.74, -0.02], [1, 0]],
    thighR_z: [[0, 0.05], [0.28, 0.62], [0.68, 0.28], [1, 0.05]],
    shinR_z: [[0, -0.10], [0.28, -0.58], [0.68, -0.24], [1, -0.10]],
    footR_z: [[0, 0], [0.28, 0.32], [0.72, 0.08], [1, 0]],
    thighL_z: [[0, 0], [0.30, -0.18], [1, 0]],
    shinL_z: [[0, 0], [0.30, -0.32], [1, -0.06]],
    uarmL_x: [[0, 0.12], [0.34, 0.46], [1, 0.12]],
    uarmR_x: [[0, -0.12], [0.34, -0.46], [1, -0.12]],
    spine_z: [[0, 0], [0.34, -0.11], [1, -0.02]],
  },
};

const ACT_STUMBLE: ActionDef = {
  dur: 0.48, lock: 'free', head: 0.35,
  tracks: {
    hips_py: [[0, 0], [0.22, -0.14], [0.55, -0.09], [1, 0]],
    tilt_x: [[0, 0], [0.22, 0.28], [0.52, -0.16], [1, 0]],
    tilt_z: [[0, 0], [0.22, 0.18], [0.60, -0.12], [1, 0]],
    uarmL_x: [[0, 0.14], [0.25, 1.15], [0.65, 0.58], [1, 0.14]],
    uarmR_x: [[0, -0.14], [0.25, -1.15], [0.65, -0.58], [1, -0.14]],
    thighL_z: [[0, 0], [0.25, 0.38], [0.62, -0.15], [1, 0.04]],
    shinL_z: [[0, -0.1], [0.25, -0.68], [0.62, -0.35], [1, -0.1]],
    thighR_z: [[0, 0], [0.25, -0.24], [0.62, 0.32], [1, 0.04]],
    shinR_z: [[0, -0.1], [0.25, -0.52], [0.62, -0.45], [1, -0.1]],
  },
};

const ACT_FOUL_FALL: ActionDef = {
  dur: 0.88, lock: 'slide', head: 0.15,
  tracks: {
    tilt_z: [[0, 0], [0.18, -0.95], [0.52, -1.25], [0.80, -0.45], [1, 0]],
    tilt_x: [[0, 0], [0.20, 0.32], [0.56, 0.26], [1, 0]],
    hips_py: [[0, 0], [0.18, -0.42], [0.55, -0.58], [0.82, -0.34], [1, -0.02]],
    uarmL_x: [[0, 0.14], [0.20, 1.35], [0.55, 1.05], [1, 0.14]],
    uarmR_x: [[0, -0.14], [0.20, -1.35], [0.55, -1.05], [1, -0.14]],
    uarmL_z: [[0, 0], [0.25, 0.85], [0.65, 0.55], [1, 0]],
    uarmR_z: [[0, 0], [0.25, 0.85], [0.65, 0.55], [1, 0]],
    thighL_z: [[0, 0], [0.20, 0.65], [0.55, 0.52], [1, 0.05]],
    shinL_z: [[0, -0.1], [0.20, -1.35], [0.55, -1.15], [1, -0.1]],
    thighR_z: [[0, 0], [0.20, 0.45], [0.55, 0.35], [1, 0.05]],
    shinR_z: [[0, -0.1], [0.20, -0.95], [0.55, -0.82], [1, -0.1]],
  },
};

const ACT_GK_PARRY_HIGH: ActionDef = {
  dur: 0.82, lock: 'free', head: 0.2,
  tracks: {
    hips_py: [[0, -0.04], [0.14, -0.16], [0.38, 0.46], [0.68, 0.22], [0.88, -0.06], [1, 0]],
    tilt_x: [[0, 0], [0.35, -0.26], [0.72, -0.14], [1, 0]],
    uarmL_x: [[0, 0.36], [0.32, 2.78], [0.64, 2.55], [1, 0.36]],
    uarmR_x: [[0, -0.36], [0.32, -2.78], [0.64, -2.55], [1, -0.36]],
    uarmL_z: [[0, 0.34], [0.34, 0.45], [1, 0.34]],
    uarmR_z: [[0, 0.34], [0.34, 0.45], [1, 0.34]],
    farmL_z: [[0, 0.90], [0.32, 0.18], [1, 0.90]],
    farmR_z: [[0, 0.90], [0.32, 0.18], [1, 0.90]],
    thighL_z: [[0, 0.25], [0.14, 0.55], [0.40, 0.22], [1, 0.25]],
    shinL_z: [[0, -0.50], [0.14, -0.95], [0.40, -0.45], [1, -0.50]],
    thighR_z: [[0, 0.25], [0.14, 0.55], [0.40, 0.22], [1, 0.25]],
    shinR_z: [[0, -0.50], [0.14, -0.95], [0.40, -0.45], [1, -0.50]],
  },
};

const ACT_GK_BLOCK_1V1: ActionDef = {
  dur: 0.72, lock: 'free', head: 0.35,
  tracks: {
    hips_py: [[0, 0], [0.18, -0.26], [0.62, -0.24], [1, -0.04]],
    thighL_x: [[0, 0.14], [0.20, 0.68], [0.62, 0.62], [1, 0.14]],
    thighR_x: [[0, -0.14], [0.20, -0.68], [0.62, -0.62], [1, -0.14]],
    thighL_z: [[0, 0.24], [0.20, 0.52], [0.62, 0.46], [1, 0.24]],
    thighR_z: [[0, 0.24], [0.20, 0.52], [0.62, 0.46], [1, 0.24]],
    shinL_z: [[0, -0.48], [0.20, -0.95], [0.62, -0.86], [1, -0.48]],
    shinR_z: [[0, -0.48], [0.20, -0.95], [0.62, -0.86], [1, -0.48]],
    uarmL_x: [[0, 0.36], [0.20, 1.56], [0.62, 1.44], [1, 0.36]],
    uarmR_x: [[0, -0.36], [0.20, -1.56], [0.62, -1.44], [1, -0.36]],
    farmL_z: [[0, 0.90], [0.20, 0.24], [0.62, 0.30], [1, 0.90]],
    farmR_z: [[0, 0.90], [0.20, 0.24], [0.62, 0.30], [1, 0.90]],
    spine_z: [[0, -0.14], [0.20, -0.26], [1, -0.14]],
  },
};

const ACT_REF_ADVANTAGE: ActionDef = {
  dur: 1.45, lock: 'free', head: 0.75,
  tracks: {
    uarmL_z: [[0, 0], [0.14, 1.28], [0.80, 1.24], [1, 0]],
    uarmR_z: [[0, 0], [0.14, 1.28], [0.80, 1.24], [1, 0]],
    uarmL_x: [[0, 0.12], [0.14, 0.36], [0.80, 0.34], [1, 0.12]],
    uarmR_x: [[0, -0.12], [0.14, -0.36], [0.80, -0.34], [1, -0.12]],
    farmL_z: [[0, 0.25], [0.14, 0.08], [0.80, 0.08], [1, 0.25]],
    farmR_z: [[0, 0.25], [0.14, 0.08], [0.80, 0.08], [1, 0.25]],
  },
};

const ACT_REF_CARD: ActionDef = {
  dur: 1.35, lock: 'free', head: 0.4,
  tracks: {
    uarmR_z: [[0, 0], [0.18, 2.75], [0.80, 2.75], [1, 0]],
    uarmR_x: [[0, -0.12], [0.18, -0.28], [0.80, -0.28], [1, -0.12]],
    farmR_z: [[0, 0.25], [0.18, 0.12], [0.80, 0.12], [1, 0.25]],
    spine_z: [[0, 0], [0.20, 0.08], [0.80, 0.06], [1, 0]],
  },
};

const ACT_COACH_SAD_SHORT: ActionDef = {
  dur: 2.3, lock: 'free', head: 0.25,
  tracks: {
    uarmL_x: [[0, 0.1], [0.16, 1.75], [0.80, 1.82], [1, 0.15]],
    uarmR_x: [[0, -0.1], [0.16, -1.75], [0.80, -1.82], [1, -0.15]],
    farmL_z: [[0, 0.2], [0.16, 1.88], [0.80, 1.82], [1, 0.2]],
    farmR_z: [[0, 0.2], [0.16, 1.88], [0.80, 1.82], [1, 0.2]],
    spine_z: [[0, 0], [0.18, -0.22], [0.80, -0.20], [1, 0]],
    head_y: [[0, 0], [0.28, -0.20], [0.52, 0.22], [0.76, -0.16], [1, 0]],
    head_z: [[0, 0], [0.18, -0.36], [0.80, -0.32], [1, 0]],
  },
};

const ACT_COACH_ANGRY: ActionDef = {
  dur: 2.9, lock: 'free', head: 0.4,
  tracks: {
    spine_z: [[0, 0], [0.14, -0.20], [0.50, -0.26], [0.84, -0.18], [1, 0]],
    chest_z: [[0, 0], [0.14, -0.16], [0.50, -0.20], [0.84, -0.14], [1, 0]],
    uarmL_x: [[0, 0.12], [0.14, 1.48], [0.30, 1.95], [0.48, 1.32], [0.66, 2.02], [0.82, 1.42], [1, 0.12]],
    uarmR_x: [[0, -0.12], [0.14, -1.72], [0.30, -1.28], [0.48, -2.05], [0.66, -1.36], [0.82, -1.80], [1, -0.12]],
    uarmL_z: [[0, 0], [0.16, 0.68], [0.36, 0.92], [0.60, 0.56], [0.82, 0.84], [1, 0]],
    uarmR_z: [[0, 0], [0.16, 0.88], [0.36, 0.52], [0.60, 0.95], [0.82, 0.64], [1, 0]],
    farmL_z: [[0, 0.22], [0.18, 0.48], [0.46, 0.22], [0.76, 0.56], [1, 0.22]],
    farmR_z: [[0, 0.22], [0.18, 0.24], [0.46, 0.58], [0.76, 0.22], [1, 0.22]],
    head_y: [[0, 0], [0.18, -0.24], [0.34, 0.24], [0.50, -0.22], [0.68, 0.20], [0.86, 0], [1, 0]],
    hips_py: [[0, 0], [0.16, -0.06], [0.50, -0.08], [1, 0]],
  },
};

const ACT_COACH_POINT: ActionDef = {
  dur: 2.6, lock: 'free', head: 0.68,
  tracks: {
    spine_z: [[0, 0], [0.16, -0.14], [0.80, -0.12], [1, 0]],
    chest_y: [[0, 0], [0.18, -0.18], [0.52, 0.14], [0.80, -0.08], [1, 0]],
    uarmR_x: [[0, -0.12], [0.14, -1.52], [0.44, -1.62], [0.70, -1.46], [0.84, -1.54], [1, -0.12]],
    uarmR_z: [[0, 0], [0.14, 0.38], [0.46, 0.64], [0.76, 0.34], [1, 0]],
    farmR_z: [[0, 0.22], [0.14, 0.08], [0.82, 0.10], [1, 0.22]],
    uarmL_x: [[0, 0.12], [0.18, 0.36], [0.80, 0.32], [1, 0.12]],
    uarmL_z: [[0, 0], [0.18, 0.28], [0.80, 0.24], [1, 0]],
    farmL_z: [[0, 0.22], [0.18, 1.38], [0.80, 1.32], [1, 0.22]],
    head_z: [[0, 0], [0.22, 0.06], [0.52, -0.08], [0.80, 0.05], [1, 0]],
  },
};

const ACT_COACH_CLAP: ActionDef = {
  dur: 2.35, lock: 'free', head: 0.55,
  tracks: {
    spine_z: [[0, 0], [0.16, 0.08], [0.82, 0.06], [1, 0]],
    uarmL_x: [[0, 0.12], [0.14, 1.18], [0.84, 1.16], [1, 0.12]],
    uarmR_x: [[0, -0.12], [0.14, -1.18], [0.84, -1.16], [1, -0.12]],
    uarmL_z: [[0, 0], [0.14, 0.42], [0.24, 0.12], [0.36, 0.48], [0.46, 0.12], [0.58, 0.48], [0.68, 0.12], [0.80, 0.44], [1, 0]],
    uarmR_z: [[0, 0], [0.14, 0.42], [0.24, 0.12], [0.36, 0.48], [0.46, 0.12], [0.58, 0.48], [0.68, 0.12], [0.80, 0.44], [1, 0]],
    farmL_z: [[0, 0.22], [0.14, 1.48], [0.24, 1.24], [0.36, 1.50], [0.46, 1.24], [0.58, 1.50], [0.68, 1.24], [0.80, 1.46], [1, 0.22]],
    farmR_z: [[0, 0.22], [0.14, 1.48], [0.24, 1.24], [0.36, 1.50], [0.46, 1.24], [0.58, 1.50], [0.68, 1.24], [0.80, 1.46], [1, 0.22]],
    head_z: [[0, 0], [0.24, 0.14], [0.38, -0.06], [0.58, 0.14], [0.74, -0.05], [1, 0]],
  },
};

const ACT_COACH_TACTIC: ActionDef = {
  dur: 3.4, lock: 'free', head: 0.60,
  tracks: {
    spine_z: [[0, 0], [0.16, -0.06], [0.84, -0.05], [1, 0]],
    uarmR_x: [[0, -0.12], [0.18, -1.36], [0.82, -1.32], [1, -0.12]],
    uarmR_z: [[0, 0], [0.18, 0.08], [0.82, 0.08], [1, 0]],
    farmR_z: [[0, 0.22], [0.18, 2.18], [0.82, 2.12], [1, 0.22]],
    uarmL_x: [[0, 0.12], [0.18, 0.78], [0.82, 0.76], [1, 0.12]],
    uarmL_z: [[0, 0], [0.18, 0.12], [0.82, 0.12], [1, 0]],
    farmL_z: [[0, 0.22], [0.18, 1.78], [0.82, 1.74], [1, 0.22]],
    head_y: [[0, 0], [0.28, -0.16], [0.64, 0.18], [0.88, 0], [1, 0]],
    head_z: [[0, 0], [0.24, -0.12], [0.56, 0.06], [0.82, -0.10], [1, 0]],
  },
};

export type FifacherActionName =
  | 'pass'
  | 'shoot'
  | 'tackle'
  | 'celebrate'
  | 'gk_dive_left'
  | 'gk_dive_right'
  | 'gk_catch'
  | 'gk_punt'
  | 'gk_parry_high'
  | 'gk_block_1v1'
  | 'throw_in'
  | 'header'
  | 'first_touch'
  | 'stumble'
  | 'foul_fall'
  | 'ref_advantage'
  | 'ref_card'
  | 'coach_sad'
  | 'coach_sad_short'
  | 'coach_angry'
  | 'coach_point'
  | 'coach_clap'
  | 'coach_tactic';

const ACTIONS: Record<FifacherActionName, ActionDef> = {
  pass: ACT_PASS,
  shoot: ACT_SHOOT,
  tackle: ACT_TACKLE,
  celebrate: ACT_CELEBRATE,
  gk_dive_left: ACT_GK_DIVE_L,
  gk_dive_right: mirrorAction(ACT_GK_DIVE_L),
  gk_catch: ACT_GK_CATCH,
  gk_punt: ACT_GK_PUNT,
  gk_parry_high: ACT_GK_PARRY_HIGH,
  gk_block_1v1: ACT_GK_BLOCK_1V1,
  throw_in: ACT_THROW_IN,
  header: ACT_HEADER,
  first_touch: ACT_FIRST_TOUCH,
  stumble: ACT_STUMBLE,
  foul_fall: ACT_FOUL_FALL,
  ref_advantage: ACT_REF_ADVANTAGE,
  ref_card: ACT_REF_CARD,
  coach_sad: ACT_COACH_SAD,
  coach_sad_short: ACT_COACH_SAD_SHORT,
  coach_angry: ACT_COACH_ANGRY,
  coach_point: ACT_COACH_POINT,
  coach_clap: ACT_COACH_CLAP,
  coach_tactic: ACT_COACH_TACTIC,
};

const POSE_CHANNELS = [
  'hips_px', 'hips_py', 'hips_pz', 'hips_rx', 'hips_ry', 'hips_rz',
  'spine_x', 'spine_y', 'spine_z', 'chest_x', 'chest_y', 'chest_z',
  'neck_x', 'neck_y', 'neck_z', 'head_x', 'head_y', 'head_z',
  'tilt_x', 'tilt_z',
  'uarmL_x', 'uarmL_y', 'uarmL_z', 'farmL_z', 'handL_z',
  'uarmR_x', 'uarmR_y', 'uarmR_z', 'farmR_z', 'handR_z',
  'thighL_x', 'thighL_y', 'thighL_z', 'shinL_z', 'footL_z',
  'thighR_x', 'thighR_y', 'thighR_z', 'shinR_z', 'footR_z',
] as const;

const CONTACT_X = [-0.048, 0.098];

export interface FifacherPlayerRig extends ContactTarget {
  group: THREE.Group;
  playAction(name: FifacherActionName): void;
  clearAction(immediate?: boolean): void;
  setExpression?(expr: CoachExpression): void;
  updatePose(
    dt: number,
    worldX: number,
    worldZ: number,
    vx: number,
    vz: number,
    facingSim: number,
    ballPos: THREE.Vector3 | null
  ): void;
  dispose(): void;
}

export function createFifacherAthlete(
  spec: AthleteSpec,
  seed: number,
  qualityTier: GraphicsQualityTier
): FifacherPlayerRig {
  const rng = makeRng(seed);
  const low = qualityTier === 'software';
  const s = spec.height / 1.80;
  const maps = getSharedMaps();
  const texSize = low ? 512 : qualityTier === 'mobile60' ? 768 : 1024;
  const coachFaceHolder: { ctrl?: CoachFaceController } | undefined = spec.isCoach ? {} : undefined;
  const tex = makeKitTexture(spec, rng, texSize, coachFaceHolder);
  const acc = buildBodyGeometry(s, spec);
  const geo = accToGeometry(acc);

  const mat = new THREE.MeshPhysicalMaterial({
    map: tex,
    roughnessMap: maps.rough,
    roughness: 0.96,
    metalness: 0.02,
    normalMap: maps.norm,
    normalScale: new THREE.Vector2(1.05, 1.05),
    sheen: low ? 0 : qualityTier === 'ultra' ? 0.48 : 0.36,
    sheenRoughness: 0.60,
    sheenColor: new THREE.Color('#e8f2ff'),
    envMapIntensity: 1.08,
  });

  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.castShadow = !low;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const bones = buildSkeleton(s);
  mesh.add(bones[BI.hips]);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));

  // Optional accessories (captain armband, custom wristbands, sport headband)
  const accessoryDisposables: Array<{ dispose(): void }> = [];
  if (spec.isCaptain) {
    const bandGeo = new THREE.CylinderGeometry(0.062 * s, 0.062 * s, 0.055 * s, 14, 1, true);
    const bandMat = new THREE.MeshStandardMaterial({
      color: 0xf4c430,
      emissive: 0x3b2c04,
      roughness: 0.5,
      side: THREE.DoubleSide,
    });
    const band = new THREE.Mesh(bandGeo, bandMat);
    band.position.set(0, -0.10 * s, 0);
    bones[BI.uarmL].add(band);
    accessoryDisposables.push(bandGeo, bandMat);
  }

  if (spec.wristbandColor && !spec.isCoach && !spec.isRef && !spec.isGK) {
    const wbGeo = new THREE.CylinderGeometry(0.032 * s, 0.028 * s, 0.052 * s, 12, 1, true);
    const wbMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(spec.wristbandColor),
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    const wbL = new THREE.Mesh(wbGeo, wbMat);
    wbL.position.set(0, -0.235 * s, 0);
    bones[BI.farmL].add(wbL);
    const wbR = new THREE.Mesh(wbGeo, wbMat);
    wbR.position.set(0, -0.235 * s, 0);
    bones[BI.farmR].add(wbR);
    accessoryDisposables.push(wbGeo, wbMat);
  }

  if (spec.headbandColor && !spec.isCoach && !spec.isRef) {
    const hbGeo = new THREE.CylinderGeometry(0.098 * s, 0.098 * s, 0.034 * s, 20, 1, true);
    const hbMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(spec.headbandColor),
      roughness: 0.65,
      side: THREE.DoubleSide,
    });
    const hb = new THREE.Mesh(hbGeo, hbMat);
    hb.position.set(HEAD_CX * s, (J.headC - J.neckTop + 0.034) * s, 0);
    hb.scale.set(HEAD_SX * 1.03, 1, HEAD_SZ * 1.04);
    hb.rotation.z = -0.14;
    bones[BI.head].add(hb);
    accessoryDisposables.push(hbGeo, hbMat);
  }

  // Group hierarchy:
  // group (world pos, rotation.y = simFacing [+Z = 0])
  //  -> orientGroup (rotation.y = -Math.PI/2 so FIFAcher's +X body aligns to +Z)
  //  -> tilt (FIFAcher tilt_x, tilt_z)
  //  -> mesh
  const group = new THREE.Group();
  const orientGroup = new THREE.Group();
  orientGroup.rotation.y = -Math.PI / 2;
  const tilt = new THREE.Group();
  group.add(orientGroup);
  orientGroup.add(tilt);
  tilt.add(mesh);

  const velPrev = new THREE.Vector3();
  const accSm = new THREE.Vector3();
  let prevFacing = 0;
  let turnSm = 0;
  let phase = rng() * TAU;
  let tIdle = rng() * 20;
  const idleRate = 0.85 + rng() * 0.3;
  let action: { def: ActionDef; t: number; dur: number } | null = null;
  let actionBlendTimer = 0;
  const ACTION_CROSSFADE_DUR = 0.14;
  let lastActionWeight = 0;
  let prevActionWeightSnap = 0;
  let lookYaw = 0;
  let lookPitch = 0;
  let gaitSpeed = 0;
  let solePinY = 0;
  const legLen = J.hip - J.ankle;

  const soleL = new THREE.Vector3();
  const soleR = new THREE.Vector3();
  const pelvisW = new THREE.Vector3();
  const _cp = new THREE.Vector3();

  const pose: Record<string, number> = {};
  const prevActionPose: Record<string, number> = {};
  const resetPose = () => {
    for (let i = 0; i < POSE_CHANNELS.length; i++) pose[POSE_CHANNELS[i]] = 0;
  };
  for (let i = 0; i < POSE_CHANNELS.length; i++) prevActionPose[POSE_CHANNELS[i]] = 0;
  resetPose();

  const writePose = () => {
    bones[BI.hips].position.set(pose.hips_px * s, (J.hipsBone + pose.hips_py) * s, pose.hips_pz * s);
    bones[BI.hips].rotation.set(pose.hips_rx, pose.hips_ry, pose.hips_rz);
    bones[BI.spine].rotation.set(pose.spine_x, pose.spine_y, pose.spine_z);
    bones[BI.chest].rotation.set(pose.chest_x, pose.chest_y, pose.chest_z);
    bones[BI.neck].rotation.set(pose.neck_x, pose.neck_y, pose.neck_z);
    bones[BI.head].rotation.set(pose.head_x, pose.head_y, pose.head_z);
    bones[BI.uarmL].rotation.set(pose.uarmL_x, pose.uarmL_y, pose.uarmL_z);
    bones[BI.uarmR].rotation.set(pose.uarmR_x, pose.uarmR_y, pose.uarmR_z);
    bones[BI.farmL].rotation.set(0, 0, pose.farmL_z);
    bones[BI.farmR].rotation.set(0, 0, pose.farmR_z);
    bones[BI.handL].rotation.set(0, 0, pose.handL_z);
    bones[BI.handR].rotation.set(0, 0, pose.handR_z);
    bones[BI.thighL].rotation.set(pose.thighL_x, pose.thighL_y, pose.thighL_z);
    bones[BI.thighR].rotation.set(pose.thighR_x, pose.thighR_y, pose.thighR_z);
    bones[BI.shinL].rotation.set(0, 0, pose.shinL_z);
    bones[BI.shinR].rotation.set(0, 0, pose.shinR_z);
    bones[BI.footL].rotation.set(0, 0, pose.footL_z);
    bones[BI.footR].rotation.set(0, 0, pose.footR_z);
    tilt.rotation.set(pose.tilt_x, 0, pose.tilt_z);
  };

  return {
    group,
    playAction(name: FifacherActionName) {
      const def = ACTIONS[name];
      if (!def) return;
      if (action || actionBlendTimer > 0) {
        for (let i = 0; i < POSE_CHANNELS.length; i++) {
          const ch = POSE_CHANNELS[i];
          prevActionPose[ch] = pose[ch];
        }
        prevActionWeightSnap = Math.max(lastActionWeight, 0.35);
        actionBlendTimer = ACTION_CROSSFADE_DUR;
      } else {
        actionBlendTimer = 0;
        prevActionWeightSnap = 0;
      }
      action = { def, t: 0, dur: def.dur };
    },
    clearAction(immediate = false) {
      if (immediate) {
        action = null;
        actionBlendTimer = 0;
        prevActionWeightSnap = 0;
        lastActionWeight = 0;
        for (let i = 0; i < POSE_CHANNELS.length; i++) {
          prevActionPose[POSE_CHANNELS[i]] = 0;
        }
        return;
      }
      if (action) {
        for (let i = 0; i < POSE_CHANNELS.length; i++) {
          const ch = POSE_CHANNELS[i];
          prevActionPose[ch] = pose[ch];
        }
        prevActionWeightSnap = lastActionWeight;
        actionBlendTimer = ACTION_CROSSFADE_DUR * 0.75;
        action = null;
      }
    },
    updatePose(dt, worldX, worldZ, vx, vz, facingSim, ballPos) {
      if (dt <= 0) return;
      const safeDt = clamp(dt, 0.001, 0.05);
      if (actionBlendTimer > 0) {
        actionBlendTimer = Math.max(0, actionBlendTimer - safeDt);
      }
      if (action) {
        action.t += safeDt;
        if (action.t >= action.dur) {
          for (let i = 0; i < POSE_CHANNELS.length; i++) {
            const ch = POSE_CHANNELS[i];
            prevActionPose[ch] = pose[ch];
          }
          prevActionWeightSnap = lastActionWeight;
          actionBlendTimer = ACTION_CROSSFADE_DUR * 0.75;
          action = null;
        }
      }

      group.position.set(worldX, 0, worldZ);
      group.rotation.y = facingSim;

      const speed = Math.hypot(vx, vz);
      gaitSpeed = damp(gaitSpeed, speed, 10.5, safeDt);
      const tr = clamp(wrapPI(facingSim - prevFacing) / safeDt, -10, 10);
      turnSm = damp(turnSm, tr, 5.2, safeDt);
      prevFacing = facingSim;

      const rawAx = clamp((vx - velPrev.x) / safeDt, -22, 22);
      const rawAz = clamp((vz - velPrev.z) / safeDt, -22, 22);
      accSm.x = damp(accSm.x, rawAx, 4.0, safeDt);
      accSm.z = damp(accSm.z, rawAz, 4.0, safeDt);
      velPrev.set(vx, 0, vz);

      // Project velocity & acceleration onto local forward (+facingSim) and right (-cos, +sin) axes
      const sinF = Math.sin(facingSim);
      const cosF = Math.cos(facingSim);
      const vFwd = vx * sinF + vz * cosF;
      const vLat = -vx * cosF + vz * sinF;
      const af = accSm.x * sinF + accSm.z * cosF;
      const al = -accSm.x * cosF + accSm.z * sinF;

      const runK = clamp(gaitSpeed / 4.4, 0, 1);
      const moveW = smooth01(gaitSpeed / 0.42);
      const absFwd = Math.abs(vFwd);
      const absLat = Math.abs(vLat);
      const latRatio = clamp(absLat / Math.max(0.25, absFwd + absLat), 0, 1);
      const latW = smooth01((latRatio - 0.34) / 0.38) * moveW;
      const sagW = moveW * (1 - latW);
      const backSign = vFwd < -0.28 ? -1 : 1;
      const backW = vFwd < -0.28 ? smooth01((-vFwd - 0.25) / 0.85) * sagW : 0;
      const fwdW = Math.max(0, sagW - backW);

      const stepLen = clamp((0.46 + 0.22 * gaitSpeed) * lerp(1, 0.72, latW), 0.44, 1.75) * s;
      if (moveW > 0.001) {
        const phaseDir = latW < 0.5 && backSign < 0 ? -1 : 1;
        phase += phaseDir * TAU * (gaitSpeed / (2 * stepLen)) * safeDt;
      }
      tIdle += safeDt * idleRate;

      resetPose();

      // Base stance (authentic athletic GK set-position vs outfield ready stance)
      if (spec.isGK) {
        pose.thighL_z = 0.26;
        pose.thighR_z = 0.26;
        pose.thighL_x = 0.14;
        pose.thighR_x = -0.14;
        pose.shinL_z = -0.50;
        pose.shinR_z = -0.50;
        pose.footL_z = 0.22;
        pose.footR_z = 0.22;
        pose.hips_py = -0.072;
        pose.spine_z = -0.14;
        pose.chest_z = -0.09;
        pose.uarmL_x = 0.36;
        pose.uarmR_x = -0.36;
        pose.uarmL_z = 0.34;
        pose.uarmR_z = 0.34;
        pose.farmL_z = 0.94;
        pose.farmR_z = 0.94;
        pose.handL_z = -0.08;
        pose.handR_z = -0.08;
      } else {
        pose.uarmL_x = 0.13;
        pose.uarmR_x = -0.13;
        pose.farmL_z = 0.26;
        pose.farmR_z = 0.26;
        pose.handL_z = 0.12;
        pose.handR_z = 0.12;
        pose.spine_z = -0.04;
        pose.thighL_z = 0.05;
        pose.thighR_z = 0.05;
        pose.shinL_z = -0.11;
        pose.shinR_z = -0.11;
        pose.footL_z = 0.05;
        pose.footR_z = 0.05;
      }

      // Idle layer (subtle weight shift, athletic bounce for GK, breathing)
      const iw = 1 - moveW;
      if (iw > 0.001) {
        const sway = Math.sin(tIdle * 0.65);
        const breathe = Math.sin(tIdle * 1.55);
        const gkBounce = spec.isGK ? Math.sin(tIdle * 3.0) : 0;
        pose.hips_pz += iw * (spec.isGK ? 0.036 : 0.030) * sway;
        pose.hips_rx += iw * -0.035 * sway;
        pose.spine_x += iw * 0.044 * sway;
        pose.spine_z += iw * (-0.012 + 0.016 * breathe);
        pose.chest_z += iw * 0.014 * breathe;
        pose.hips_py += iw * ((spec.isGK ? 0.013 * gkBounce : -0.008) + 0.005 * Math.sin(tIdle * 1.55 + 1));
        pose.uarmL_z += iw * 0.038 * Math.sin(tIdle * 0.85 + 1.3);
        pose.uarmR_z += iw * 0.038 * Math.sin(tIdle * 0.78);
        pose.shinL_z += iw * (-0.035 * (0.5 + 0.5 * sway) - (spec.isGK ? 0.038 * gkBounce : 0));
        pose.shinR_z += iw * (-0.035 * (0.5 - 0.5 * sway) - (spec.isGK ? 0.038 * gkBounce : 0));
      }

      // Forward & Backpedal biomechanical gait layer
      if (sagW > 0.001) {
        const cL = Math.cos(phase), sL = Math.sin(phase);
        const cR = -cL, sR = -sL;
        const backScale = backW / Math.max(0.001, sagW);
        const strideMult = lerp(1.0, 0.62, backScale);

        const thighAmp = (0.30 + 0.58 * runK) * sagW * strideMult;
        pose.thighL_z += thighAmp * cL;
        pose.thighR_z += thighAmp * cR;

        // Outside-foot hip abduction during sharp cuts & deceleration plant
        const cutLat = clamp(turnSm * 0.042 + al * 0.007, -0.22, 0.22) * sagW;
        pose.thighL_x += cutLat * 0.58;
        pose.thighR_x += cutLat * 0.58;

        const kneeSwing = (0.58 + 1.06 * runK) * sagW * lerp(1.0, 0.72, backScale);
        const stanceFlex = (0.14 + 0.28 * runK) * sagW + clamp(-af * 0.026, 0, 0.22) * sagW;
        const swL = Math.pow(Math.max(0, -sL * backSign), 1.20);
        const swR = Math.pow(Math.max(0, -sR * backSign), 1.20);
        pose.shinL_z += -(kneeSwing * swL + stanceFlex * Math.max(0, sL * backSign));
        pose.shinR_z += -(kneeSwing * swR + stanceFlex * Math.max(0, sR * backSign));

        const stL = smooth01(sL * backSign * 1.65), stR = smooth01(sR * backSign * 1.65);
        const pushOffL = Math.pow(Math.max(0, -cL * backSign), 1.5) * (0.14 + 0.22 * runK) * fwdW;
        const pushOffR = Math.pow(Math.max(0, -cR * backSign), 1.5) * (0.14 + 0.22 * runK) * fwdW;
        const swingFootL = -0.44 * sagW * swL + 0.26 * sagW * Math.max(0, -Math.sin(phase + 0.72));
        const swingFootR = -0.44 * sagW * swR + 0.26 * sagW * Math.max(0, -Math.sin(phase + Math.PI + 0.72));
        pose.footL_z += lerp(swingFootL, -(pose.thighL_z + pose.shinL_z) * 0.84, stL) - pushOffL;
        pose.footR_z += lerp(swingFootR, -(pose.thighR_z + pose.shinR_z) * 0.84, stR) - pushOffR;

        // Braking plant lowers center of gravity realistically
        const brakeCrouch = clamp(-af * 0.011, 0, 0.070) * sagW;
        const crouch = legLen * (1 - Math.cos(thighAmp)) * 0.74 + brakeCrouch;
        const bobAmp = (0.011 + 0.024 * runK) * sagW * strideMult;
        pose.hips_py += -crouch + bobAmp * Math.sin(2 * phase + 1.1);
        pose.hips_pz += sagW * ((1 - runK) * 0.016 * sL + clamp(turnSm * speed * 0.006, -0.042, 0.042));

        // Pelvis & upper torso counter-rotation
        pose.hips_ry += -0.105 * (0.5 + 0.55 * runK) * sagW * cL;
        pose.spine_y += 0.055 * (0.5 + 0.55 * runK) * sagW * cL;
        pose.chest_y += 0.145 * (0.5 + 0.65 * runK) * sagW * cL;

        // Forward drive lean vs backpedal upright/forward chest counterbalance + corner banking
        const baseLean = (0.07 + 0.26 * runK) * fwdW + 0.08 * backW;
        const brakeOrAccelLean = clamp(af * 0.052, -0.24, 0.32) * (fwdW / Math.max(0.001, sagW));
        const bankAngle = clamp(turnSm * speed * 0.062, -0.40, 0.40) * sagW;
        pose.spine_z += -baseLean * 0.46;
        pose.chest_z += -baseLean * 0.44;
        pose.tilt_z += -(baseLean * 0.40 + brakeOrAccelLean);
        pose.tilt_x += bankAngle;
        pose.hips_rx += bankAngle * 0.28;

        // Counter-balanced athletic arm pump (GK keeps gloved hands slightly higher when sweeping/backpedaling)
        const armMult = spec.isGK ? lerp(1.0, 0.38, backScale) : 1.0;
        const armAmp = (0.28 + 0.64 * runK) * sagW * strideMult * armMult;
        pose.uarmL_z += -armAmp * cL;
        pose.uarmR_z += armAmp * cL;
        pose.uarmL_x += -(0.04 + 0.10 * runK) * fwdW;
        pose.uarmR_x += (0.04 + 0.10 * runK) * fwdW;
        pose.uarmL_y += -0.08 * runK * cL * armMult;
        pose.uarmR_y += 0.08 * runK * cL * armMult;
        if (!spec.isGK) {
          pose.farmL_z += (0.18 + 0.96 * runK) * sagW + 0.34 * armAmp * (0.5 - 0.5 * cL);
          pose.farmR_z += (0.18 + 0.96 * runK) * sagW + 0.34 * armAmp * (0.5 + 0.5 * cL);
          pose.handL_z += 0.18 * sagW;
          pose.handR_z += 0.18 * sagW;
        }
      }

      // Lateral Side-Shuffle / Jockey Footwork Layer (natural GK goal-line shuffling & defender jockey)
      if (latW > 0.001) {
        const sLat = Math.sin(phase);
        const cLat = Math.cos(phase);
        const latDir = vLat >= 0 ? 1 : -1;
        const shuffleAmp = (0.22 + 0.26 * runK) * latW;

        // Athletic ready crouch + sideways stepping leg abduction/adduction
        pose.hips_py += -0.075 * latW + 0.014 * latW * Math.abs(cLat);
        pose.hips_pz += 0.032 * latW * sLat;
        pose.thighL_z += 0.22 * latW + 0.06 * latW * cLat;
        pose.thighR_z += 0.22 * latW - 0.06 * latW * cLat;
        pose.shinL_z += -0.46 * latW - 0.16 * latW * Math.max(0, sLat * latDir);
        pose.shinR_z += -0.46 * latW - 0.16 * latW * Math.max(0, -sLat * latDir);
        pose.footL_z += 0.18 * latW;
        pose.footR_z += 0.18 * latW;

        // Scissoring lateral step (thigh_x: + is right/- is left)
        pose.thighL_x += 0.12 * latW + shuffleAmp * (0.55 + 0.45 * sLat);
        pose.thighR_x += -0.12 * latW - shuffleAmp * (0.55 - 0.45 * sLat);

        // Lean slightly into the direction of lateral push-off while keeping chest facing ball
        const latLean = clamp(vLat * 0.048, -0.26, 0.26) * latW;
        pose.tilt_x += latLean;
        pose.spine_z += -0.10 * latW;
        pose.chest_z += -0.06 * latW;
        pose.hips_rx += latLean * 0.28;

        // Balance arms (GK keeps gloves forward & ready; outfield jockey spreads arms subtly for balance)
        if (spec.isGK) {
          pose.uarmL_z += 0.05 * latW * cLat;
          pose.uarmR_z += -0.05 * latW * cLat;
          pose.uarmL_x += 0.06 * latW;
          pose.uarmR_x += -0.06 * latW;
        } else {
          pose.uarmL_x += (0.34 + 0.08 * cLat) * latW;
          pose.uarmR_x += (-0.34 + 0.08 * cLat) * latW;
          pose.farmL_z += 0.72 * latW;
          pose.farmR_z += 0.72 * latW;
        }
      }

      // Smooth crossfade from outgoing/interrupted action pose + incoming action overlay
      if (actionBlendTimer > 0 && prevActionWeightSnap > 0.001) {
        const outW = smooth01(actionBlendTimer / ACTION_CROSSFADE_DUR) * prevActionWeightSnap;
        for (let i = 0; i < POSE_CHANNELS.length; i++) {
          const ch = POSE_CHANNELS[i];
          pose[ch] = lerp(pose[ch], prevActionPose[ch], outW);
        }
      }

      let actionWeight = 0;
      if (action) {
        const u = action.t / action.dur;
        const fadeIn = smooth01(u / 0.14);
        const fadeOut = 1 - smooth01((u - 0.82) / 0.18);
        actionWeight =
          actionBlendTimer > 0
            ? lerp(fadeIn, 1.0, 0.35) * fadeOut
            : fadeIn * fadeOut;
        lastActionWeight = actionWeight;
        for (const ch in action.def.tracks) {
          pose[ch] = lerp(pose[ch], sampleTrack(action.def.tracks[ch], u), actionWeight);
        }
      } else {
        lastActionWeight = 0;
      }

      // Head look toward the ball
      let ty = 0, tp = 0;
      if (ballPos) {
        const dx = ballPos.x - worldX;
        const dz = ballPos.z - worldZ;
        const distH = Math.hypot(dx, dz);
        const angleToBall = Math.atan2(dx, dz);
        const relYaw = wrapPI(angleToBall - facingSim);
        if (distH > 0.5 && distH < 45 && Math.abs(relYaw) < 1.5) {
          ty = clamp(relYaw * 0.85, -1.0, 1.0);
          tp = clamp(Math.atan2(ballPos.y - J.headC * s, distH), -0.40, 0.35);
        }
      }
      const hw = action ? lerp(1, action.def.head, actionWeight) : 1;
      lookYaw = damp(lookYaw, ty * hw, 4.2, safeDt);
      lookPitch = damp(lookPitch, tp * hw, 4.2, safeDt);
      pose.neck_y += lookYaw * 0.35;
      pose.head_y += lookYaw * 0.65;
      pose.neck_z += lookPitch * 0.35;
      pose.head_z += lookPitch * 0.65;

      // Anatomical joint clamps
      const ankle = action ? 0.72 : 0.44;
      pose.shinL_z = clamp(pose.shinL_z, -2.44, 0.03);
      pose.shinR_z = clamp(pose.shinR_z, -2.44, 0.03);
      pose.footL_z = clamp(pose.footL_z, -ankle, ankle);
      pose.footR_z = clamp(pose.footR_z, -ankle, ankle);
      pose.farmL_z = clamp(pose.farmL_z, -0.05, 2.60);
      pose.farmR_z = clamp(pose.farmR_z, -0.05, 2.60);

      writePose();

      // Ground-sole pinning with smooth vertical damping + full-body world-Y anti-clipping
      const targetGk = !action ? 1 : action.def.lock === 'free' ? 0.78 : 0;
      const gk = lerp(1, targetGk, actionWeight);
      group.updateMatrixWorld(true);
      let lowest = Infinity;
      for (let i = 0; i < 4; i++) {
        const bi = i < 2 ? BI.footL : BI.footR;
        _cp.set(CONTACT_X[i & 1] * s, (STUD_Y - J.ankle) * s, 0);
        bones[bi].localToWorld(_cp);
        if (_cp.y < lowest) lowest = _cp.y;
      }
      const pinVal = gk > 0 && lowest < 1e5 ? (clamp(lowest, -0.14, 0.14) * gk) / s : 0;
      solePinY = damp(solePinY, pinVal, 14, safeDt);
      if (Math.abs(solePinY) > 1e-4) {
        pose.hips_py -= solePinY;
        writePose();
        group.updateMatrixWorld(true);
      }

      // Universal world-Y turf floor guard: prevent hips, torso, knees, arms, gloves, or head from ever sinking into the ground
      const bodyProbes: ReadonlyArray<readonly [number, number, number, number]> = [
        [BI.footL, CONTACT_X[0] * s, (STUD_Y - J.ankle) * s, 0.01],
        [BI.footL, CONTACT_X[1] * s, (STUD_Y - J.ankle) * s, 0.01],
        [BI.footR, CONTACT_X[0] * s, (STUD_Y - J.ankle) * s, 0.01],
        [BI.footR, CONTACT_X[1] * s, (STUD_Y - J.ankle) * s, 0.01],
        [BI.shinL, 0, 0, 0.065 * s],
        [BI.shinR, 0, 0, 0.065 * s],
        [BI.hips, 0, 0, 0.14 * s],
        [BI.chest, 0, 0, 0.15 * s],
        [BI.head, 0, (J.headC - J.neckTop) * s, 0.115 * s],
        [BI.handL, 0, -0.06 * s, 0.055 * s],
        [BI.handR, 0, -0.06 * s, 0.055 * s],
      ];
      let minWorldClearance = Infinity;
      for (let i = 0; i < bodyProbes.length; i++) {
        const [bi, offX, offY, radius] = bodyProbes[i];
        _cp.set(offX, offY, 0);
        bones[bi].localToWorld(_cp);
        const clearance = _cp.y - radius;
        if (clearance < minWorldClearance) minWorldClearance = clearance;
      }
      if (minWorldClearance < 0.01) {
        group.position.y += 0.01 - minWorldClearance;
        group.updateMatrixWorld(true);
      }

      _cp.set(CONTACT_X[1] * s, (STUD_Y - J.ankle) * s, 0);
      bones[BI.footL].localToWorld(_cp);
      soleL.copy(_cp);

      _cp.set(CONTACT_X[1] * s, (STUD_Y - J.ankle) * s, 0);
      bones[BI.footR].localToWorld(_cp);
      soleR.copy(_cp);

      _cp.set(0, 0, 0);
      bones[BI.hips].localToWorld(_cp);
      pelvisW.copy(_cp);
    },
    getSoleWorldPositions(): [THREE.Vector3, THREE.Vector3, THREE.Vector3] {
      return [soleL, soleR, pelvisW];
    },
    setExpression(expr: CoachExpression) {
      coachFaceHolder?.ctrl?.setExpression(expr);
    },
    dispose() {
      tex.dispose();
      geo.dispose();
      mat.dispose();
      for (const d of accessoryDisposables) {
        d.dispose();
      }
    },
  };
}

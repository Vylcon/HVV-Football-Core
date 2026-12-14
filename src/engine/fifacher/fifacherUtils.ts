import * as THREE from 'three';

export const TAU = Math.PI * 2;

export const PITCH_DIMS = {
  halfX: 30,
  halfZ: 19,
  length: 60,
  width: 38,
  lineWidth: 0.12,
  centerCircleR: 6.2,
  penAreaDepth: 10.2,
  penAreaWidth: 20.5,
  sixBoxDepth: 4.2,
  sixBoxWidth: 10.6,
  penSpotDist: 7.5,
  penArcR: 5.5,
  cornerArcR: 0.9,
  margin: 4.5,
  fieldW: 69,
  fieldD: 47,
};

export const GOAL_DIMS = {
  width: 7.2,
  halfZ: 3.6,
  height: 2.45,
  depth: 2.25,
  postR: 0.06,
};

// Four rectangular grandstands scaled around our 60x38m U12 pitch.
// North (-Z) is the tall main/TV stand with dugouts & tunnel.
// South (+Z) sits further back without an overhanging low roof so the TV
// camera at z ≈ +22..+28m never clips the stand or roof.
export interface StandSpec {
  id: 'west' | 'east' | 'north' | 'south';
  axis: 'x' | 'z';
  sign: -1 | 1;
  length: number;
  hasUpperTier: boolean;
  hasRoof: boolean;
}

export const STADIUM_STANDS: StandSpec[] = [
  { id: 'west', axis: 'x', sign: -1, length: PITCH_DIMS.width + 10, hasUpperTier: true, hasRoof: true },
  { id: 'east', axis: 'x', sign: 1, length: PITCH_DIMS.width + 10, hasUpperTier: true, hasRoof: true },
  { id: 'north', axis: 'z', sign: -1, length: PITCH_DIMS.length + 10, hasUpperTier: true, hasRoof: true },
  { id: 'south', axis: 'z', sign: 1, length: PITCH_DIMS.length + 10, hasUpperTier: false, hasRoof: false },
];

export interface TierProfile {
  rows: number;
  seatPitch: number;
  rowDepth: number;
  rowRise: number;
  baseY: number;
  baseDist: { x: number; z: number };
}

export const STADIUM_TIERS: TierProfile[] = [
  { rows: 14, seatPitch: 0.55, rowDepth: 0.85, rowRise: 0.45, baseY: 1.6, baseDist: { x: 35.8, z: 24.4 } },
  { rows: 10, seatPitch: 0.55, rowDepth: 0.85, rowRise: 0.56, baseY: 10.6, baseDist: { x: 39.2, z: 27.8 } },
];

export interface SeatSample {
  pos: THREE.Vector3;
  yaw: number;
  standId: StandSpec['id'];
  tierIdx: number;
  row: number;
  seatIdx: number;
  u: number;
}

export function forEachSeat(cb: (seat: SeatSample) => void): void {
  const pos = new THREE.Vector3();
  for (const stand of STADIUM_STANDS) {
    const tierCount = stand.hasUpperTier ? STADIUM_TIERS.length : 1;
    for (let t = 0; t < tierCount; t++) {
      const tier = STADIUM_TIERS[t];
      // South (+Z) lower tier starts slightly further back to give camera & pitch plenty of breathing room
      const extraDist = stand.id === 'south' ? 3.5 : 0;
      const base = tier.baseDist[stand.axis] + extraDist;
      const seats = Math.floor(stand.length / tier.seatPitch);
      for (let r = 0; r < tier.rows; r++) {
        const dist = base + r * tier.rowDepth;
        const y = tier.baseY + r * tier.rowRise;
        for (let s = 0; s < seats; s++) {
          const along = (s + 0.5) * tier.seatPitch - stand.length / 2;
          let x: number;
          let z: number;
          let yaw: number;
          if (stand.axis === 'x') {
            x = stand.sign * dist;
            z = along;
            yaw = stand.sign > 0 ? Math.PI : 0;
          } else {
            z = stand.sign * dist;
            x = along;
            yaw = stand.sign > 0 ? -Math.PI / 2 : Math.PI / 2;
          }
          pos.set(x, y, z);
          cb({ pos, yaw, standId: stand.id, tierIdx: t, row: r, seatIdx: s, u: (s + 0.5) / seats });
        }
      }
    }
  }
}

export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, v));

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const smooth01 = (t: number): number => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};

export const damp = (current: number, target: number, lambda: number, dt: number): number =>
  lerp(current, target, 1 - Math.exp(-lambda * dt));

export function wrapPI(a: number): number {
  let r = a % TAU;
  if (r > Math.PI) r -= TAU;
  if (r < -Math.PI) r += TAU;
  return r;
}

export function approachAngle(a: number, b: number, maxStep: number): number {
  const d = wrapPI(b - a);
  if (Math.abs(d) <= maxStep) return b;
  return a + Math.sign(d) * maxStep;
}

export const gs = (x: number, mu: number, sig: number): number => {
  const d = (x - mu) / sig;
  return Math.exp(-d * d);
};

export const se = (v: number, p: number): number =>
  Math.sign(v) * Math.pow(Math.abs(v), p);

export interface CanvasTexOptions {
  colorSpace?: THREE.ColorSpace;
  wrap?: THREE.Wrapping;
  anisotropy?: number;
  filter?: THREE.MagnificationTextureFilter;
  flipY?: boolean;
}

export function makeCanvasTexture(
  w: number,
  h: number,
  draw: (ctx2d: CanvasRenderingContext2D, w: number, h: number) => void,
  opts: CanvasTexOptions = {}
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const c2d = canvas.getContext('2d')!;
  draw(c2d, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = opts.colorSpace !== undefined ? opts.colorSpace : THREE.SRGBColorSpace;
  const wrap = opts.wrap !== undefined ? opts.wrap : THREE.RepeatWrapping;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.anisotropy = opts.anisotropy !== undefined ? opts.anisotropy : 8;
  if (opts.filter) {
    tex.magFilter = opts.filter;
    tex.minFilter = opts.filter as THREE.MinificationTextureFilter;
  }
  if (opts.flipY !== undefined) tex.flipY = opts.flipY;
  tex.needsUpdate = true;
  return tex;
}

export type GraphicsQualityTier = 'ultra' | 'balanced' | 'mobile60' | 'software';

export function detectGraphicsQualityTier(isSoftwareGl: boolean): GraphicsQualityTier {
  if (isSoftwareGl) return 'software';
  if (typeof window === 'undefined') return 'balanced';
  const nav = navigator as Navigator & { deviceMemory?: number };
  const coarse = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
  const smallTouchViewport =
    ('ontouchstart' in window || (nav.maxTouchPoints ?? 0) > 0) &&
    Math.min(window.innerWidth, window.innerHeight) < 820;
  const lowMem = typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 4;
  const cores = nav.hardwareConcurrency || 8;
  if (coarse || smallTouchViewport || lowMem || cores <= 4) {
    return 'mobile60';
  }
  if (cores <= 6 || (window.devicePixelRatio || 1) > 2.2) {
    return 'balanced';
  }
  return 'ultra';
}

export function qualityDprCap(tier: GraphicsQualityTier): number {
  switch (tier) {
    case 'software':
      return 1;
    case 'mobile60':
      return 1.25;
    case 'balanced':
      return 1.5;
    case 'ultra':
      return 2.0;
  }
}

import * as THREE from 'three';
import { MATCH_MODE_PROFILES } from '../../data/houthalenSquad';
import {
  GraphicsQualityTier,
  makeCanvasTexture,
  makeRng,
  TAU,
} from './fifacherUtils';
import { ContactTarget, LightingController } from './lightingRig';
import { PitchController, StadiumController } from './pitchAndStadium';

const F = MATCH_MODE_PROFILES.futsal;
const HL = F.halfX; // 20m -> 40m length
const HW = F.halfZ; // 11m -> 22m width
const GHZ = F.goalHalfZ; // 2.2m -> 4.4m wide goal
const GH = F.goalHeight; // 2.0m tall goal
const GD = F.goalDepth; // 1.45m deep goal
const BOARD_H = 1.08;
const BOARD_T = 0.22;
const HALL_HALF_X = 24.8;
const HALL_NORTH_Z = -17.8;
const HALL_SOUTH_Z = 22.0;
const HALL_H = 11.4;

function buildParquetFloorTexture(W: number, H: number, hi: boolean): THREE.CanvasTexture {
  const rng = makeRng(0x507a1701);
  return makeCanvasTexture(W, H, (g, w, h) => {
    const floorW = HALL_HALF_X * 2 + 2;
    const floorD = HALL_SOUTH_Z - HALL_NORTH_Z + 4;
    const floorCenterZ = (HALL_NORTH_Z + HALL_SOUTH_Z) * 0.5;
    const floorMinZ = floorCenterZ - floorD * 0.5;
    const cx = w * 0.5;
    const sx = w / floorW;
    const sz = h / floorD;
    const px = (x: number) => cx + x * sx;
    const pz = (z: number) => (z - floorMinZ) * sz;

    // Warm Belgian sports hall perimeter apron (muted sage/blue-grey linoleum around parquet)
    g.fillStyle = '#334152';
    g.fillRect(0, 0, w, h);

    // Main varnished oak/maple parquet deck slightly larger than court
    const deckX0 = px(-HL - 2.6);
    const deckX1 = px(HL + 2.6);
    const deckZ0 = pz(-HW - 3.6);
    const deckZ1 = pz(HW + 2.8);
    g.fillStyle = '#C99658';
    g.fillRect(deckX0, deckZ0, deckX1 - deckX0, deckZ1 - deckZ0);

    // Draw individual wood planks with subtle warm/cool tone variation
    const plankW = hi ? 1.8 : 2.6;
    const plankH = hi ? 0.42 : 0.62;
    g.save();
    g.beginPath();
    g.rect(deckX0, deckZ0, deckX1 - deckX0, deckZ1 - deckZ0);
    g.clip();
    let rowIdx = 0;
    for (let z = -HW - 3.8; z <= HW + 3.0; z += plankH) {
      const stagger = (rowIdx % 3) * (plankW * 0.37);
      for (let x = -HL - 4.0 - stagger; x <= HL + 3.0; x += plankW) {
        const hue = 32 + (rng() - 0.5) * 6;
        const sat = 46 + (rng() - 0.5) * 14;
        const lit = 54 + (rng() - 0.5) * 13;
        g.fillStyle = `hsl(${hue.toFixed(1)}, ${sat.toFixed(1)}%, ${lit.toFixed(1)}%)`;
        const x0 = px(x);
        const z0 = pz(z);
        g.fillRect(x0, z0, plankW * sx + 0.6, plankH * sz + 0.6);

        // Fine wood seam
        g.fillStyle = 'rgba(72, 42, 18, 0.20)';
        g.fillRect(x0, z0, plankW * sx, 1);
        g.fillRect(x0, z0, 1, plankH * sz);
      }
      rowIdx++;
    }

    // Subtle gloss / polish radial highlight from hall LED bays
    for (const lx of [-10, 0, 10]) {
      const grad = g.createRadialGradient(px(lx), pz(0), 20, px(lx), pz(0), 12 * sx);
      grad.addColorStop(0, 'rgba(255, 248, 224, 0.16)');
      grad.addColorStop(1, 'rgba(255, 248, 224, 0)');
      g.fillStyle = grad;
      g.fillRect(deckX0, deckZ0, deckX1 - deckX0, deckZ1 - deckZ0);
    }

    // Faint authentic Belgian multi-sport hall lines UNDER the futsal lines:
    // 1) Volleyball inner rectangle (pale yellow/amber)
    g.strokeStyle = 'rgba(250, 204, 21, 0.42)';
    g.lineWidth = Math.max(1.5, 0.06 * sx);
    g.strokeRect(px(-9), pz(-4.5), 18 * sx, 9 * sz);
    g.beginPath();
    g.moveTo(px(-3), pz(-4.5)); g.lineTo(px(-3), pz(4.5));
    g.moveTo(px(3), pz(-4.5)); g.lineTo(px(3), pz(4.5));
    g.stroke();

    // 2) Basketball keys & 3-point arcs (faded royal blue)
    g.strokeStyle = 'rgba(37, 99, 235, 0.40)';
    g.lineWidth = Math.max(1.5, 0.065 * sx);
    for (const sign of [-1, 1]) {
      const kx0 = sign === -1 ? px(-14) : px(14 - 5.2);
      g.strokeRect(kx0, pz(-2.4), 5.2 * sx, 4.8 * sz);
      g.beginPath();
      g.arc(px(sign * 13.8), pz(0), 6.2 * sx, sign === -1 ? -Math.PI * 0.45 : Math.PI * 0.55, sign === -1 ? Math.PI * 0.45 : Math.PI * 1.45);
      g.stroke();
    }

    // Subtle darker worn zone right in front of each goal mouth
    for (const sign of [-1, 1]) {
      const wg = g.createRadialGradient(px(sign * (HL - 1.5)), pz(0), 4, px(sign * (HL - 1.5)), pz(0), 4.5 * sx);
      wg.addColorStop(0, 'rgba(92, 58, 28, 0.16)');
      wg.addColorStop(1, 'rgba(92, 58, 28, 0)');
      g.fillStyle = wg;
      g.fillRect(px(sign * HL - 6), pz(-6), 12 * sx, 12 * sz);
    }

    // Crisp PRIMARY FUTSAL COURT LINES (bright white with dark border contrast)
    const drawLineStroke = (fn: () => void, lw: number) => {
      g.strokeStyle = 'rgba(20, 28, 38, 0.48)';
      g.lineWidth = lw + 2.5;
      fn();
      g.strokeStyle = '#F8FAFC';
      g.lineWidth = lw;
      fn();
    };
    const lineW = Math.max(2.6, 0.11 * sx);

    // Outer pitch border + halfway line
    drawLineStroke(() => {
      g.strokeRect(px(-HL), pz(-HW), HL * 2 * sx, HW * 2 * sz);
      g.beginPath();
      g.moveTo(px(0), pz(-HW));
      g.lineTo(px(0), pz(HW));
      g.stroke();
    }, lineW);

    // Center circle + center spot
    drawLineStroke(() => {
      g.beginPath();
      g.arc(px(0), pz(0), F.centerCircleR * sx, 0, TAU);
      g.stroke();
    }, lineW);
    g.fillStyle = '#FFFFFF';
    g.beginPath();
    g.arc(px(0), pz(0), Math.max(3, 0.18 * sx), 0, TAU);
    g.fill();

    // Subtle club crest center badge painted onto the parquet floor
    g.save();
    g.globalAlpha = 0.22;
    g.fillStyle = '#00A859';
    g.beginPath();
    g.arc(px(0), pz(0), (F.centerCircleR - 0.55) * sx, 0, TAU);
    g.fill();
    g.strokeStyle = '#F4C430';
    g.lineWidth = 3;
    g.stroke();
    g.fillStyle = '#FFFFFF';
    g.font = `900 ${Math.round(sx * 1.15)}px "Barlow Condensed", system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('HVV', px(0), pz(0));
    g.restore();

    // Goal areas (classic futsal D-shapes / 6m semicircles) + 6m & 10m spots
    for (const sign of [-1, 1]) {
      const gx = sign * HL;
      drawLineStroke(() => {
        g.beginPath();
        g.arc(
          px(gx),
          pz(0),
          6.0 * sx,
          sign === -1 ? -Math.PI * 0.5 : Math.PI * 0.5,
          sign === -1 ? Math.PI * 0.5 : Math.PI * 1.5
        );
        g.stroke();
      }, lineW);

      // 6m penalty spot + 10m second penalty mark
      g.fillStyle = '#FFFFFF';
      g.beginPath();
      g.arc(px(gx - sign * 6.0), pz(0), Math.max(3, 0.16 * sx), 0, TAU);
      g.fill();
      g.beginPath();
      g.arc(px(gx - sign * 10.0), pz(0), Math.max(2.5, 0.12 * sx), 0, TAU);
      g.fill();
    }

    g.restore();
  }, { wrap: THREE.ClampToEdgeWrapping, anisotropy: 8 });
}

function buildBoardingBannerTexture(opponentShort: string): THREE.CanvasTexture {
  return makeCanvasTexture(1024, 128, (g, w, h) => {
    g.fillStyle = '#0B1622';
    g.fillRect(0, 0, w, h);

    // Emerald & gold Houthalen stripe along top/bottom
    g.fillStyle = '#00A859';
    g.fillRect(0, 0, w, 16);
    g.fillStyle = '#F4C430';
    g.fillRect(0, h - 14, w, 14);

    // Subtle diagonal sport pattern
    g.fillStyle = 'rgba(255,255,255,0.04)';
    for (let x = -60; x < w + 60; x += 48) {
      g.beginPath();
      g.moveTo(x, 16);
      g.lineTo(x + 22, 16);
      g.lineTo(x + 2, h - 14);
      g.lineTo(x - 20, h - 14);
      g.closePath();
      g.fill();
    }

    g.textBaseline = 'middle';
    g.textAlign = 'center';
    const items = [
      { text: 'K. HOUTHALEN VV', color: '#FFFFFF' },
      { text: 'SPORTHAL ZAAL 5v5', color: '#F4C430' },
      { text: `HVV vs ${opponentShort}`, color: '#6EE7B7' },
      { text: 'STAMNR. 2402', color: '#E2E8F0' },
    ];
    const segW = w / items.length;
    g.font = '800 34px "Barlow Condensed", system-ui, sans-serif';
    items.forEach((it, idx) => {
      g.fillStyle = it.color;
      g.fillText(it.text, segW * (idx + 0.5), h * 0.52);
    });
  }, { wrap: THREE.RepeatWrapping, anisotropy: 4 });
}

function buildWallScoreboardTexture(opponentShort: string): THREE.CanvasTexture {
  return makeCanvasTexture(512, 180, (g, w, h) => {
    g.fillStyle = '#090E16';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#334155';
    g.lineWidth = 8;
    g.strokeRect(4, 4, w - 8, h - 8);

    g.fillStyle = '#00A859';
    g.fillRect(14, 14, w - 28, 34);
    g.fillStyle = '#FFFFFF';
    g.font = '800 22px "Barlow Condensed", system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('SPORTHAL HOUTHALEN · ZAALVOETBAL 5v5', w * 0.5, 31);

    g.font = '900 44px "Barlow Condensed", system-ui, sans-serif';
    g.fillStyle = '#6EE7B7';
    g.fillText('HVV', 120, 108);
    g.fillStyle = '#F4C430';
    g.fillText('0 - 0', w * 0.5, 108);
    g.fillStyle = '#FCA5A5';
    g.fillText(opponentShort.slice(0, 4).toUpperCase(), w - 120, 108);

    g.fillStyle = '#94A3B8';
    g.font = '700 18px "Barlow Condensed", system-ui, sans-serif';
    g.fillText('BOARDING ACTIEF · PLOFBAL', w * 0.5, 152);
  }, { wrap: THREE.ClampToEdgeWrapping, anisotropy: 4 });
}

function buildBasketballBoardTexture(): THREE.CanvasTexture {
  return makeCanvasTexture(256, 192, (g, w, h) => {
    g.fillStyle = 'rgba(241,245,249,0.92)';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#0F172A';
    g.lineWidth = 10;
    g.strokeRect(5, 5, w - 10, h - 10);
    g.strokeStyle = '#DC2626';
    g.lineWidth = 7;
    g.strokeRect(w * 0.5 - 38, h - 76, 76, 56);
  }, { wrap: THREE.ClampToEdgeWrapping, anisotropy: 4 });
}

function buildGoalNetMaterial(): THREE.MeshBasicMaterial {
  const tex = makeCanvasTexture(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,0.88)';
    g.lineWidth = 4;
    for (let i = 0; i <= 4; i++) {
      const p = (i / 4) * w;
      g.beginPath();
      g.moveTo(p, 0); g.lineTo(p, h);
      g.moveTo(0, p); g.lineTo(w, p);
      g.stroke();
    }
  }, { wrap: THREE.RepeatWrapping });
  tex.repeat.set(5, 2.4);
  return new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
}

export function createFutsalArena(
  scene: THREE.Scene,
  _renderer: THREE.WebGLRenderer,
  maxAniso: number,
  qualityTier: GraphicsQualityTier,
  _opponentName: string,
  opponentShort: string,
  opponentPrimaryHex: string
): {
  lightingCtrl: LightingController;
  pitchCtrl: PitchController;
  stadiumCtrl: StadiumController;
} {
  const hi = qualityTier !== 'software';
  const rng = makeRng(0x507a17f5);
  const disposables: Array<{ dispose(): void }> = [];
  const track = <T extends { dispose(): void }>(x: T): T => {
    disposables.push(x);
    return x;
  };

  // Bright warm-neutral Belgian sports hall backdrop (no dark night sky!)
  scene.background = new THREE.Color('#27323F');
  scene.fog = new THREE.Fog('#27323F', 48, 108);

  // -------------------------------------------------------------------------
  // 1. Lighting Controller (Overhead LED Sports Hall Lighting + Soft Shadows)
  // -------------------------------------------------------------------------
  const lightGroup = new THREE.Group();
  lightGroup.name = 'futsal_lighting';

  const hemi = new THREE.HemisphereLight('#FFF8EC', '#6B5238', 1.18);
  lightGroup.add(hemi);

  const keyLight = new THREE.DirectionalLight('#FFF5E2', 1.55);
  keyLight.position.set(10, 18, 14);
  if (hi) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(qualityTier === 'ultra' ? 2048 : 1024, qualityTier === 'ultra' ? 2048 : 1024);
    keyLight.shadow.camera.left = -26;
    keyLight.shadow.camera.right = 26;
    keyLight.shadow.camera.top = 18;
    keyLight.shadow.camera.bottom = -18;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 52;
    keyLight.shadow.bias = -0.0006;
    keyLight.shadow.normalBias = 0.03;
  }
  lightGroup.add(keyLight);

  const fillLight = new THREE.DirectionalLight('#DCEEFF', 0.65);
  fillLight.position.set(-14, 12, -10);
  lightGroup.add(fillLight);

  // Soft contact shadow discs under every player & ball on the shiny parquet
  const contactTex = track(makeCanvasTexture(64, 64, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(18,12,6,0.46)');
    gr.addColorStop(0.6, 'rgba(18,12,6,0.18)');
    gr.addColorStop(1, 'rgba(18,12,6,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  }));
  const contactGeo = track(new THREE.PlaneGeometry(1.15, 0.85));
  contactGeo.rotateX(-Math.PI / 2);
  const contactMat = track(new THREE.MeshBasicMaterial({
    map: contactTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.72,
  }));
  const maxContacts = 24;
  const contactInst = new THREE.InstancedMesh(contactGeo, contactMat, maxContacts);
  contactInst.frustumCulled = false;
  contactInst.renderOrder = 1;
  lightGroup.add(contactInst);
  const _dummy = new THREE.Object3D();

  scene.add(lightGroup);

  const lightingCtrl: LightingController = {
    group: lightGroup,
    towers: [
      new THREE.Vector3(-12, HALL_H - 1.2, -6),
      new THREE.Vector3(12, HALL_H - 1.2, -6),
      new THREE.Vector3(-12, HALL_H - 1.2, 6),
      new THREE.Vector3(12, HALL_H - 1.2, 6),
    ],
    spots: [],
    update(_dt: number, players: ContactTarget[], ballPos?: THREE.Vector3) {
      let idx = 0;
      for (const p of players) {
        if (idx >= maxContacts - 1) break;
        const [, , pelvis] = p.getSoleWorldPositions();
        _dummy.position.set(pelvis.x, 0.014, pelvis.z);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(1.0, 1, 1.0);
        _dummy.updateMatrix();
        contactInst.setMatrixAt(idx++, _dummy.matrix);
      }
      if (ballPos && idx < maxContacts) {
        const s = Math.max(0.28, 0.62 - ballPos.y * 0.12);
        _dummy.position.set(ballPos.x, 0.015, ballPos.z);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(s, 1, s * 1.3);
        _dummy.updateMatrix();
        contactInst.setMatrixAt(idx++, _dummy.matrix);
      }
      contactInst.count = idx;
      contactInst.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      scene.remove(lightGroup);
    },
  };

  // -------------------------------------------------------------------------
  // 2. Pitch Controller (Parquet Floor + Multi-Sport Lines + Futsal Goals)
  // -------------------------------------------------------------------------
  const pitchGroup = new THREE.Group();
  pitchGroup.name = 'futsal_pitch';

  const floorW = HALL_HALF_X * 2 + 2;
  const floorD = HALL_SOUTH_Z - HALL_NORTH_Z + 4;
  const floorTex = track(buildParquetFloorTexture(hi ? 2048 : 1024, hi ? 1536 : 768, hi));
  floorTex.anisotropy = Math.min(8, maxAniso);
  const floorGeo = track(new THREE.PlaneGeometry(floorW, floorD));
  floorGeo.rotateX(-Math.PI / 2);
  const floorMat = track(new THREE.MeshStandardMaterial({
    map: floorTex,
    roughness: 0.36,
    metalness: 0.06,
  }));
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.set(0, 0, (HALL_NORTH_Z + HALL_SOUTH_Z) * 0.5);
  floorMesh.receiveShadow = true;
  pitchGroup.add(floorMesh);

  // Compact futsal goals (4.4m × 2.0m × 1.45m) with animated net ripple
  const netMat = track(buildGoalNetMaterial());
  if (netMat.map) track(netMat.map);
  const postWhiteMat = track(new THREE.MeshStandardMaterial({ color: '#F8FAFC', roughness: 0.35, metalness: 0.15 }));
  const postBlackMat = track(new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.4, metalness: 0.2 }));
  const goalNets: Array<{ sign: -1 | 1; mesh: THREE.Mesh; ripple: number }> = [];

  for (const sign of [-1, 1] as const) {
    const gGrp = new THREE.Group();
    const gx = sign * HL;

    // Striped front posts + crossbar (authentic futsal look!)
    for (const sz of [-1, 1]) {
      const segs = 6;
      const segH = GH / segs;
      for (let i = 0; i < segs; i++) {
        const pg = track(new THREE.CylinderGeometry(0.055, 0.055, segH, 10));
        const pm = new THREE.Mesh(pg, i % 2 === 0 ? postWhiteMat : postBlackMat);
        pm.position.set(gx, segH * (i + 0.5), sz * GHZ);
        pm.castShadow = hi;
        gGrp.add(pm);
      }
      // Side base & stanchion bar
      const baseG = track(new THREE.BoxGeometry(GD, 0.07, 0.07));
      const baseBar = new THREE.Mesh(baseG, postBlackMat);
      baseBar.position.set(gx + sign * GD * 0.5, 0.035, sz * GHZ);
      gGrp.add(baseBar);

      const topG = track(new THREE.BoxGeometry(GD * 0.85, 0.06, 0.06));
      const topBar = new THREE.Mesh(topG, postBlackMat);
      topBar.position.set(gx + sign * GD * 0.425, GH - 0.03, sz * GHZ);
      gGrp.add(topBar);
    }

    const crossSegs = 10;
    const crossSegW = (GHZ * 2) / crossSegs;
    for (let i = 0; i < crossSegs; i++) {
      const cg = track(new THREE.CylinderGeometry(0.055, 0.055, crossSegW, 10));
      cg.rotateX(Math.PI / 2);
      const cm = new THREE.Mesh(cg, i % 2 === 0 ? postWhiteMat : postBlackMat);
      cm.position.set(gx, GH, -GHZ + crossSegW * (i + 0.5));
      cm.castShadow = hi;
      gGrp.add(cm);
    }

    // Back net + side/top net enclosure
    const backNetGeo = track(new THREE.PlaneGeometry(GHZ * 2, GH, 8, 5));
    const backNet = new THREE.Mesh(backNetGeo, netMat);
    backNet.position.set(gx + sign * GD, GH * 0.5, 0);
    backNet.rotation.y = sign === 1 ? -Math.PI / 2 : Math.PI / 2;
    gGrp.add(backNet);
    goalNets.push({ sign, mesh: backNet, ripple: 0 });

    const topNetGeo = track(new THREE.PlaneGeometry(GD, GHZ * 2));
    topNetGeo.rotateX(Math.PI / 2);
    const topNet = new THREE.Mesh(topNetGeo, netMat);
    topNet.position.set(gx + sign * GD * 0.5, GH, 0);
    gGrp.add(topNet);

    for (const sz of [-1, 1]) {
      const sideNetGeo = track(new THREE.PlaneGeometry(GD, GH));
      const sideNet = new THREE.Mesh(sideNetGeo, netMat);
      sideNet.position.set(gx + sign * GD * 0.5, GH * 0.5, sz * GHZ);
      gGrp.add(sideNet);
    }

    pitchGroup.add(gGrp);
  }

  scene.add(pitchGroup);

  // Brief celebratory goal light flash inside the hall
  const goalFlashLight = new THREE.PointLight('#00E07A', 0, 20, 1.5);
  goalFlashLight.position.set(0, 4.0, 0);
  scene.add(goalFlashLight);

  const pitchCtrl: PitchController = {
    group: pitchGroup,
    triggerGoalNetRipple(sign: -1 | 1, _impactZ: number, _impactY: number, strength = 1.0) {
      const entry = goalNets.find((n) => n.sign === sign);
      if (entry) entry.ripple = Math.max(entry.ripple, Math.min(1.6, strength));
    },
    triggerGoalCelebrationFx(sign: -1 | 1, primaryHex = '#00E07A') {
      goalFlashLight.position.set(sign * (HL - 2.5), 4.2, 0);
      goalFlashLight.color.set(primaryHex);
      goalFlashLight.intensity = 18;
    },
    update(dt: number) {
      for (const n of goalNets) {
        if (n.ripple > 0.01) {
          n.ripple = Math.max(0, n.ripple - dt * 2.2);
          const sway = Math.sin(performance.now() * 0.025) * 0.14 * n.ripple;
          n.mesh.position.x = n.sign * (HL + GD + sway);
        } else {
          n.mesh.position.x = n.sign * (HL + GD);
        }
      }
      if (goalFlashLight.intensity > 0.05) {
        goalFlashLight.intensity = THREE.MathUtils.damp(goalFlashLight.intensity, 0, 3.2, dt);
      } else {
        goalFlashLight.intensity = 0;
      }
    },
    dispose() {
      scene.remove(pitchGroup);
      scene.remove(goalFlashLight);
      goalFlashLight.dispose();
    },
  };

  // -------------------------------------------------------------------------
  // 3. Stadium Controller (Rebound Boarding + Belgian Sports Hall Architecture)
  // -------------------------------------------------------------------------
  const hallGroup = new THREE.Group();
  hallGroup.name = 'futsal_hall';

  const bannerTex = track(buildBoardingBannerTexture(opponentShort));
  bannerTex.repeat.set(3.0, 1);
  const bannerMat = track(new THREE.MeshStandardMaterial({
    map: bannerTex,
    roughness: 0.42,
    metalness: 0.05,
  }));
  const railMat = track(new THREE.MeshStandardMaterial({
    color: '#F1F5F9',
    roughness: 0.35,
    metalness: 0.12,
  }));
  const kickPlateMat = track(new THREE.MeshStandardMaterial({
    color: '#0F172A',
    roughness: 0.65,
  }));

  const addBoardSegment = (x: number, z: number, lenX: number, lenZ: number) => {
    const body = new THREE.Mesh(track(new THREE.BoxGeometry(lenX, BOARD_H, lenZ)), bannerMat);
    body.position.set(x, BOARD_H * 0.5, z);
    body.castShadow = hi;
    body.receiveShadow = true;
    hallGroup.add(body);

    const rail = new THREE.Mesh(track(new THREE.BoxGeometry(lenX + 0.04, 0.09, lenZ + 0.04)), railMat);
    rail.position.set(x, BOARD_H + 0.045, z);
    hallGroup.add(rail);

    const kick = new THREE.Mesh(track(new THREE.BoxGeometry(lenX + 0.02, 0.16, lenZ + 0.02)), kickPlateMat);
    kick.position.set(x, 0.08, z);
    hallGroup.add(kick);
  };

  // North & South full-length rebound boarding (low clear front on South so camera sees right over it)
  addBoardSegment(0, -(HW + BOARD_T * 0.5), HL * 2 + BOARD_T * 2, BOARD_T);
  // Subtle lower translucent-top South boarding rail so the elevated TV camera stays unobstructed
  const southBoard = new THREE.Mesh(
    track(new THREE.BoxGeometry(HL * 2 + BOARD_T * 2, 0.72, BOARD_T)),
    bannerMat
  );
  southBoard.position.set(0, 0.36, HW + BOARD_T * 0.5);
  southBoard.receiveShadow = true;
  hallGroup.add(southBoard);
  const southRail = new THREE.Mesh(
    track(new THREE.BoxGeometry(HL * 2 + BOARD_T * 2 + 0.04, 0.08, BOARD_T + 0.04)),
    railMat
  );
  southRail.position.set(0, 0.76, HW + BOARD_T * 0.5);
  hallGroup.add(southRail);

  // West & East end-wall boarding with exact 4.4m goal openings!
  const endWingLen = HW - GHZ;
  for (const sign of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      addBoardSegment(
        sign * (HL + BOARD_T * 0.5),
        sz * (GHZ + endWingLen * 0.5),
        BOARD_T,
        endWingLen
      );
    }
  }

  // Belgian Sports Hall Walls (North, West, East; South kept open for TV camera!)
  const wallLowerMat = track(new THREE.MeshStandardMaterial({ color: '#9C7A54', roughness: 0.78 })); // warm timber panelling
  const wallUpperMat = track(new THREE.MeshStandardMaterial({ color: '#CBD5E1', roughness: 0.90 })); // painted cinderblock
  const addHallWall = (x: number, z: number, lenX: number, lenZ: number) => {
    const lowH = 3.2;
    const lowM = new THREE.Mesh(track(new THREE.BoxGeometry(lenX, lowH, lenZ)), wallLowerMat);
    lowM.position.set(x, lowH * 0.5, z);
    lowM.receiveShadow = true;
    hallGroup.add(lowM);

    const upH = HALL_H - lowH;
    const upM = new THREE.Mesh(track(new THREE.BoxGeometry(lenX, upH, lenZ)), wallUpperMat);
    upM.position.set(x, lowH + upH * 0.5, z);
    hallGroup.add(upM);
  };

  addHallWall(0, HALL_NORTH_Z, HALL_HALF_X * 2 + 1.0, 0.5);
  addHallWall(-HALL_HALF_X, (HALL_NORTH_Z + HALL_SOUTH_Z) * 0.5, 0.5, HALL_SOUTH_Z - HALL_NORTH_Z);
  addHallWall(HALL_HALF_X, (HALL_NORTH_Z + HALL_SOUTH_Z) * 0.5, 0.5, HALL_SOUTH_Z - HALL_NORTH_Z);

  // Subtle green accent stripe across upper walls
  const stripeMat = track(new THREE.MeshBasicMaterial({ color: '#00A859' }));
  const nStripe = new THREE.Mesh(track(new THREE.BoxGeometry(HALL_HALF_X * 2, 0.28, 0.08)), stripeMat);
  nStripe.position.set(0, 3.35, HALL_NORTH_Z + 0.28);
  hallGroup.add(nStripe);

  // Classic Belgian sports hall Swedish wall bars (klimrekken) on North wall
  const barMat = track(new THREE.MeshStandardMaterial({ color: '#D4A373', roughness: 0.65 }));
  for (const bx of [-16, -13, 13, 16]) {
    for (let r = 0; r < 7; r++) {
      const rung = new THREE.Mesh(track(new THREE.BoxGeometry(1.7, 0.08, 0.14)), barMat);
      rung.position.set(bx, 0.8 + r * 0.36, HALL_NORTH_Z + 0.34);
      hallGroup.add(rung);
    }
    for (const sx of [-0.85, 0.85]) {
      const side = new THREE.Mesh(track(new THREE.BoxGeometry(0.10, 2.9, 0.18)), barMat);
      side.position.set(bx + sx, 1.5, HALL_NORTH_Z + 0.34);
      hallGroup.add(side);
    }
  }

  // Digital sports hall scoreboard high on the North wall
  const sbTex = track(buildWallScoreboardTexture(opponentShort));
  const sbMat = track(new THREE.MeshBasicMaterial({ map: sbTex }));
  const sbMesh = new THREE.Mesh(track(new THREE.PlaneGeometry(6.8, 2.38)), sbMat);
  sbMesh.position.set(0, 6.2, HALL_NORTH_Z + 0.30);
  hallGroup.add(sbMesh);
  const sbFrame = new THREE.Mesh(
    track(new THREE.BoxGeometry(7.2, 2.7, 0.18)),
    track(new THREE.MeshStandardMaterial({ color: '#0F172A', roughness: 0.5 }))
  );
  sbFrame.position.set(0, 6.2, HALL_NORTH_Z + 0.20);
  hallGroup.add(sbFrame);

  // Wall-mounted retracted basketball hoops at West & East end walls
  const bbTex = track(buildBasketballBoardTexture());
  const bbMat = track(new THREE.MeshStandardMaterial({ map: bbTex, roughness: 0.4 }));
  const rimMat = track(new THREE.MeshStandardMaterial({ color: '#EA580C', roughness: 0.35 }));
  for (const sign of [-1, 1] as const) {
    const bb = new THREE.Mesh(track(new THREE.BoxGeometry(0.10, 1.4, 2.0)), bbMat);
    bb.position.set(sign * (HALL_HALF_X - 1.2), 5.6, 0);
    hallGroup.add(bb);
    const arm = new THREE.Mesh(track(new THREE.BoxGeometry(1.1, 0.16, 0.16)), kickPlateMat);
    arm.position.set(sign * (HALL_HALF_X - 0.65), 5.4, 0);
    hallGroup.add(arm);
    const rim = new THREE.Mesh(track(new THREE.TorusGeometry(0.28, 0.03, 8, 16)), rimMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(sign * (HALL_HALF_X - 1.55), 5.15, 0);
    hallGroup.add(rim);
  }

  // Steel roof trusses & glowing warm-white LED hall lamps (kept North of z=+8 so camera never clips!)
  const trussMat = track(new THREE.MeshStandardMaterial({ color: '#64748B', roughness: 0.55, metalness: 0.45 }));
  const lampMat = track(new THREE.MeshBasicMaterial({ color: '#FFFBEB' }));
  for (const tz of [-13.5, -6.5, 0.5, 7.5]) {
    const beam = new THREE.Mesh(track(new THREE.BoxGeometry(HALL_HALF_X * 2, 0.38, 0.32)), trussMat);
    beam.position.set(0, HALL_H - 0.35, tz);
    hallGroup.add(beam);

    for (const lx of [-15, -5, 5, 15]) {
      const lamp = new THREE.Mesh(track(new THREE.BoxGeometry(2.6, 0.12, 0.55)), lampMat);
      lamp.position.set(lx, HALL_H - 0.60, tz);
      hallGroup.add(lamp);
    }
  }

  // Cozy North wooden spectator tribune behind Trainer Marniq's technical area
  const benchWoodMat = track(new THREE.MeshStandardMaterial({ color: '#8C6239', roughness: 0.72 }));
  const specRows = 3;
  const specGeo = track(new THREE.CapsuleGeometry(0.22, 0.52, 4, 8));
  const specMat = track(new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.85 }));
  const specPositions: Array<{ x: number; y: number; z: number; col: THREE.Color }> = [];
  const palette = ['#00A859', '#F4C430', '#1E293B', '#E2E8F0', opponentPrimaryHex, '#0F766E'];
  for (let r = 0; r < specRows; r++) {
    const rz = -14.6 - r * 0.92;
    const ry = 0.55 + r * 0.62;
    const bench = new THREE.Mesh(track(new THREE.BoxGeometry(24, 0.18, 0.72)), benchWoodMat);
    bench.position.set(0, ry - 0.12, rz);
    hallGroup.add(bench);

    for (let sx = -11.2; sx <= 11.2; sx += 0.96) {
      if (rng() < 0.22) continue;
      specPositions.push({
        x: sx + (rng() - 0.5) * 0.18,
        y: ry + 0.42,
        z: rz,
        col: new THREE.Color(palette[Math.floor(rng() * palette.length)]),
      });
    }
  }

  const crowdInst = new THREE.InstancedMesh(specGeo, specMat, Math.max(1, specPositions.length));
  crowdInst.frustumCulled = false;
  specPositions.forEach((sp, i) => {
    _dummy.position.set(sp.x, sp.y, sp.z);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    crowdInst.setMatrixAt(i, _dummy.matrix);
    crowdInst.setColorAt(i, sp.col);
  });
  crowdInst.instanceMatrix.needsUpdate = true;
  if (crowdInst.instanceColor) crowdInst.instanceColor.needsUpdate = true;
  hallGroup.add(crowdInst);

  // Small home dugout bench right behind Marniq's North coaching spot
  const coachBench = new THREE.Mesh(track(new THREE.BoxGeometry(4.4, 0.46, 0.62)), benchWoodMat);
  coachBench.position.set(-6.0, 0.23, -13.1);
  hallGroup.add(coachBench);

  scene.add(hallGroup);

  let excitement = 0.25;
  let crowdTime = 0;

  const stadiumCtrl: StadiumController = {
    group: hallGroup,
    setExcitement(value: number) {
      excitement = THREE.MathUtils.clamp(value, 0, 1);
    },
    update(dt: number) {
      crowdTime += dt * (2.2 + excitement * 4.5);
      if (excitement > 0.45 && specPositions.length > 0) {
        const amp = 0.03 + (excitement - 0.45) * 0.16;
        for (let i = 0; i < specPositions.length; i++) {
          const sp = specPositions[i];
          const bounce = Math.abs(Math.sin(crowdTime + i * 0.7)) * amp;
          _dummy.position.set(sp.x, sp.y + bounce, sp.z);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.set(1, 1, 1);
          _dummy.updateMatrix();
          crowdInst.setMatrixAt(i, _dummy.matrix);
        }
        crowdInst.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      scene.remove(hallGroup);
      for (const d of disposables) d.dispose();
    },
  };

  return { lightingCtrl, pitchCtrl, stadiumCtrl };
}

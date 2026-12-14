import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { clamp, GraphicsQualityTier, makeCanvasTexture, makeRng } from './fifacherUtils';

// Corner floodlight tower heads scaled around our 60x38m U12 Mijnstadion bowl.
export const TOWER_X = 44;
export const TOWER_Y = 34;
export const TOWER_Z = 31;

interface TowerDef {
  sx: -1 | 1;
  sz: -1 | 1;
  shadow: boolean;
  gain: number;
}

const TOWERS: TowerDef[] = [
  { sx: -1, sz: -1, shadow: true, gain: 1.12 },  // NW cool-rim flood (2nd shadow caster)
  { sx: 1, sz: -1, shadow: false, gain: 0.84 },  // NE warm fill
  { sx: 1, sz: 1, shadow: false, gain: 1.06 },   // SE warm key
  { sx: -1, sz: 1, shadow: false, gain: 0.88 },  // SW front fill
];

const FLOOD_COLOR = 0xfff3e0;
const FLOOD_COOL_RIM = 0xddeaff;
const FLOOD_INTENSITY = 9200; // balanced alongside crisp directional key light
const FLOOD_ANGLE = 0.76;
const FLOOD_PENUMBRA = 0.68;
const AIM_X = 9;
const AIM_Z = 0;
const CONTACT_Y = 0.016;

export interface ContactTarget {
  getSoleWorldPositions(): [THREE.Vector3, THREE.Vector3, THREE.Vector3]; // leftFoot, rightFoot, pelvis
}

export interface LightingController {
  group: THREE.Group;
  towers: THREE.Vector3[];
  spots: THREE.SpotLight[];
  update(
    dt: number,
    players: ContactTarget[],
    ballPos?: THREE.Vector3
  ): void;
  dispose(): void;
}

export function createFifacherLighting(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  qualityTier: GraphicsQualityTier
): LightingController {
  const rng = makeRng(0x2402a7e1);
  const low = qualityTier === 'software';
  const mobile = qualityTier === 'mobile60';
  const ultra = qualityTier === 'ultra';
  const group = new THREE.Group();
  group.name = 'fifacher_lighting';

  // Atmosphere: dark night backdrop + matching fog
  const fogColor = new THREE.Color('#060d18');
  scene.background = new THREE.Color('#04080f');
  scene.fog = new THREE.Fog(fogColor, 80, 420);

  // Night sky dome with warm roofline light pollution
  const skyGeo = new THREE.SphereGeometry(520, 48, 28);
  const skyMat = new THREE.ShaderMaterial({
    name: 'skyMat',
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    toneMapped: true,
    uniforms: {
      uZenith: { value: new THREE.Color('#02040a') },
      uHorizon: { value: new THREE.Color('#0e1e35') },
      uGlow: { value: new THREE.Color('#5e3b1a') },
      uBelow: { value: new THREE.Color('#020306') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform vec3 uZenith, uHorizon, uGlow, uBelow;
      float hash12(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash12(i), b = hash12(i + vec2(1.0, 0.0));
        float c = hash12(i + vec2(0.0, 1.0)), d = hash12(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(uHorizon, uZenith, pow(clamp(h * 1.15, 0.001, 1.0), 1.45));
        float az = atan(d.z, d.x);
        vec2 cp = vec2(az * 2.4, h * 9.0);
        float cloud = 0.62 * vnoise(cp) + 0.28 * vnoise(cp * 2.7 + 11.3) + 0.10 * vnoise(cp * 6.1 + 4.1);
        float band = exp(-max(h - 0.012, 0.0) * 13.0) * smoothstep(-0.05, 0.03, h);
        col += uGlow * band * (0.55 + 0.85 * cloud);
        col = mix(col, uBelow, smoothstep(-0.01, -0.16, h));
        col += (hash12(gl_FragCoord.xy) - 0.5) * (1.0 / 255.0);
        gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
      }
    `,
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.name = 'skyDome';
  sky.frustumCulled = false;
  sky.renderOrder = -100;
  group.add(sky);

  // Faint upper-sky starfield
  const STAR_RADIUS = 460;
  const minY = Math.sin(10 * (Math.PI / 180));
  const sPos: number[] = [];
  const sCol: number[] = [];
  const sSize: number[] = [];
  const sAlpha: number[] = [];
  const sPhase: number[] = [];
  const tints = [
    [0.82, 0.89, 1.0],
    [0.98, 0.99, 1.0],
    [1.0, 0.94, 0.84],
  ];
  for (let i = 0; i < 650; i++) {
    const y = minY + (1 - minY) * rng();
    const az = rng() * Math.PI * 2;
    const tRoll = rng();
    const bright = rng() < 0.07;
    if (!bright && tRoll > 0.14) continue;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    sPos.push(Math.cos(az) * r * STAR_RADIUS, y * STAR_RADIUS, Math.sin(az) * r * STAR_RADIUS);
    const tint = tints[i % 10 < 7 ? 0 : i % 10 < 9 ? 1 : 2];
    sCol.push(tint[0], tint[1], tint[2]);
    sSize.push(bright ? 2.0 + rng() * 0.9 : 1.0 + rng() * 1.0);
    sAlpha.push(bright ? 0.22 + rng() * 0.06 : 0.06 + rng() * 0.09);
    sPhase.push(rng() * Math.PI * 2);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
  starGeo.setAttribute('aColor', new THREE.Float32BufferAttribute(sCol, 3));
  starGeo.setAttribute('aSize', new THREE.Float32BufferAttribute(sSize, 1));
  starGeo.setAttribute('aPhase', new THREE.Float32BufferAttribute(sPhase, 1));
  starGeo.setAttribute('aAlpha', new THREE.Float32BufferAttribute(sAlpha, 1));
  const starMat = new THREE.ShaderMaterial({
    name: 'starMat',
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uPR: { value: renderer.getPixelRatio() },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize, aPhase, aAlpha;
      uniform float uTime, uPR;
      varying vec3 vC;
      varying float vA;
      void main() {
        vC = aColor;
        float tw = 0.78 + 0.22 * sin(uTime * (0.5 + fract(aPhase) * 1.1) + aPhase * 7.0);
        vA = aAlpha * tw;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uPR;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vC;
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.1, d) * vA;
        gl_FragColor = vec4(vC, a);
      }
    `,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.name = 'stars';
  stars.frustumCulled = false;
  stars.renderOrder = -99;
  group.add(stars);

  // Base fill + under-turf green bounce cards + dominant stadium key flood directional light
  const hemi = new THREE.HemisphereLight(0x4672b0, 0x366920, 0.50);
  hemi.name = 'hemiFill';
  group.add(hemi);

  const ambient = new THREE.AmbientLight(0x1f2e4d, 0.12);
  ambient.name = 'ambientFloor';
  group.add(ambient);

  const keyDir = new THREE.DirectionalLight(0xfff6e8, 1.90);
  keyDir.name = 'stadiumKeyDir';
  keyDir.position.set(-34, 44, -22);
  keyDir.target.position.set(0, 0, 0);
  keyDir.castShadow = !low;
  if (keyDir.castShadow) {
    const dirMap = ultra ? 2048 : mobile ? 1024 : 1536;
    keyDir.shadow.mapSize.set(dirMap, dirMap);
    keyDir.shadow.camera.left = -36;
    keyDir.shadow.camera.right = 36;
    keyDir.shadow.camera.top = 26;
    keyDir.shadow.camera.bottom = -26;
    keyDir.shadow.camera.near = 14;
    keyDir.shadow.camera.far = 125;
    keyDir.shadow.bias = -0.00028;
    keyDir.shadow.normalBias = 0.018;
    keyDir.shadow.radius = ultra ? 2.4 : 1.8;
  }
  group.add(keyDir);
  group.add(keyDir.target);

  for (const sx of [-1, 1]) {
    const bounce = new THREE.PointLight(0x5eb434, 290, 0, 2);
    bounce.name = 'turfBounce_' + (sx < 0 ? 'w' : 'e');
    bounce.position.set(sx * 16, -24, 0);
    bounce.castShadow = false;
    group.add(bounce);
  }

  // Floodlight gobo texture (mipmaps disabled for perspective stability)
  const srgbEnc = (x: number) =>
    x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
  const goboSize = low ? 256 : 512;
  const goboTex = makeCanvasTexture(
    goboSize,
    goboSize,
    (c, w, h) => {
      const img = c.createImageData(w, h);
      const d = img.data;
      const cx = (w - 1) / 2;
      const cy = (h - 1) / 2;
      const warm = [1.0, 0.972, 0.905];
      const cool = [0.85, 0.915, 1.0];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = (x - cx) / (w / 2);
          const dy = (y - cy) / (h / 2);
          const r = Math.sqrt(dx * dx + dy * dy);
          let v = 0;
          if (r < 1) {
            const cc = Math.cos(r * Math.PI * 0.5);
            v = cc * cc;
          }
          let t = clamp((r - 0.12) / 0.78, 0, 1);
          t = t * t * (3 - 2 * t);
          const o = (y * w + x) * 4;
          for (let k = 0; k < 3; k++) {
            const tint = warm[k] + (cool[k] - warm[k]) * t;
            d[o + k] = Math.round(255 * srgbEnc(clamp(v * tint, 0, 1)));
          }
          d[o + 3] = 255;
        }
      }
      c.putImageData(img, 0, 0);
    },
    { wrap: THREE.ClampToEdgeWrapping, filter: THREE.LinearFilter, anisotropy: 1 }
  );
  goboTex.generateMipmaps = false;
  goboTex.needsUpdate = true;

  // 4 corner floodlights (3 shadow casters -> 3-way soft player cross-shadows)
  const spots: THREE.SpotLight[] = [];
  const towers: THREE.Vector3[] = [];
  const shadowMapSize = ultra ? 1024 : mobile ? 512 : 768;

  for (let i = 0; i < TOWERS.length; i++) {
    const { sx, sz, shadow, gain } = TOWERS[i];
    const towerPos = new THREE.Vector3(sx * TOWER_X, TOWER_Y, sz * TOWER_Z);
    towers.push(towerPos);

    const spot = new THREE.SpotLight(
      i === 0 ? FLOOD_COOL_RIM : FLOOD_COLOR,
      FLOOD_INTENSITY * gain,
      205,
      FLOOD_ANGLE,
      FLOOD_PENUMBRA,
      2
    );
    spot.name = 'floodSpot_' + i;
    spot.position.copy(towerPos);
    spot.target.position.set(sx * AIM_X, 0, sz * AIM_Z);
    spot.map = goboTex;
    spot.castShadow = !low && !mobile && shadow;
    if (spot.castShadow) {
      spot.shadow.mapSize.set(shadowMapSize, shadowMapSize);
      spot.shadow.camera.near = 18;
      spot.shadow.camera.far = 140;
      spot.shadow.camera.fov = (FLOOD_ANGLE * 2 * 180) / Math.PI;
      spot.shadow.bias = -0.00018;
      spot.shadow.normalBias = 0.02;
      spot.shadow.radius = 2.0;
    }
    group.add(spot);
    group.add(spot.target);
    spots.push(spot);
  }

  // Contact AO patches: MultiplyBlending instanced quads pinned under soles + ball
  const CONTACT_CAP = 128;
  const contactGeo = new THREE.PlaneGeometry(2, 2);
  contactGeo.rotateX(-Math.PI / 2);
  const contactParam = new THREE.InstancedBufferAttribute(
    new Float32Array(CONTACT_CAP * 3),
    3
  );
  contactParam.setUsage(THREE.DynamicDrawUsage);
  contactGeo.setAttribute('aParam', contactParam);

  const contactMat = new THREE.ShaderMaterial({
    name: 'contactAoMat',
    transparent: true,
    depthWrite: false,
    blending: THREE.MultiplyBlending,
    premultipliedAlpha: true,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -6,
    uniforms: {},
    vertexShader: /* glsl */ `
      attribute vec3 aParam;
      varying vec2 vLocal;
      varying float vStrength, vExp, vCore;
      void main() {
        vLocal = position.xz;
        vStrength = aParam.x;
        vExp = aParam.y;
        vCore = aParam.z;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vLocal;
      varying float vStrength, vExp, vCore;
      void main() {
        float r = length(vLocal);
        float t = clamp(1.0 - r, 0.0, 1.0);
        float f = pow(t, vExp);
        if (vCore > 0.0) f += vCore * pow(clamp(1.0 - r * 2.5, 0.0, 1.0), 2.0);
        float g = 1.0 - clamp(vStrength * f, 0.0, 0.90);
        gl_FragColor = vec4(g, g, g, 1.0);
      }
    `,
  });

  const contactMesh = new THREE.InstancedMesh(contactGeo, contactMat, CONTACT_CAP);
  contactMesh.name = 'contactAO';
  contactMesh.frustumCulled = false;
  contactMesh.renderOrder = 2;
  contactMesh.count = 0;
  contactMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(contactMesh);

  const _m = new THREE.Matrix4();
  let contactN = 0;
  function pushPatch(x: number, z: number, r: number, strength: number, exp: number, core: number) {
    if (contactN >= CONTACT_CAP) return;
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(r) || r <= 0) return;
    _m.makeScale(r, 1, r);
    _m.setPosition(x, CONTACT_Y, z);
    contactMesh.setMatrixAt(contactN, _m);
    contactParam.setXYZ(contactN, strength, exp, core);
    contactN++;
  }

  // Short volumetric shafts above roofline
  const BEAM_LEN = 32;
  const beamGeo = new THREE.CylinderGeometry(1.1, 6.4, BEAM_LEN, 24, 1, true);
  beamGeo.translate(0, -BEAM_LEN / 2, 0);
  const makeBeamMat = (strength: number) =>
    new THREE.ShaderMaterial({
      name: 'beamMat',
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      fog: false,
      toneMapped: false,
      uniforms: {
        uStrength: { value: strength },
        uColor: { value: new THREE.Color('#ffdcae') },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vN, vV;
        varying float vWY, vDist;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWY = wp.y;
          vec4 mv = viewMatrix * wp;
          vN = normalMatrix * normal;
          vV = -mv.xyz;
          vDist = length(mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vN, vV;
        varying float vWY, vDist;
        uniform float uStrength, uTime;
        uniform vec3 uColor;
        float hash12(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        void main() {
          float axial = pow(clamp(vUv.y, 0.001, 1.0), 1.6);
          vec3 nn = dot(vN, vN) > 1e-6 ? normalize(vN) : vec3(0.0, 1.0, 0.0);
          vec3 vv = dot(vV, vV) > 1e-6 ? normalize(vV) : vec3(0.0, 0.0, 1.0);
          float edge = pow(max(abs(dot(nn, vv)), 0.001), 1.25);
          float drift = 0.86 + 0.14 * sin(vUv.x * 18.0 + uTime * 0.35) * sin(vUv.y * 5.0 - uTime * 0.21);
          float hFade = smoothstep(20.0, 32.0, vWY);
          float dFade = smoothstep(45.0, 120.0, vDist);
          float a = uStrength * axial * edge * drift * hFade * dFade;
          a += (hash12(gl_FragCoord.xy) - 0.5) * 0.003;
          gl_FragColor = vec4(uColor, max(a, 0.0));
        }
      `,
    });

  const beamMatOuter = makeBeamMat(0.075);
  const beamMatInner = makeBeamMat(0.125);
  const beamMats = [beamMatOuter, beamMatInner];
  const DOWN = new THREE.Vector3(0, -1, 0);
  for (let i = 0; i < TOWERS.length; i++) {
    const from = towers[i];
    const aim = spots[i].target.position;
    const dir = aim.clone().sub(from).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(DOWN, dir);
    for (const [mat, radial] of [
      [beamMatOuter, 1.0],
      [beamMatInner, 0.5],
    ] as const) {
      const beam = new THREE.Mesh(beamGeo, mat);
      beam.name = 'floodBeam_' + i;
      beam.position.copy(from);
      beam.quaternion.copy(q);
      beam.scale.set(radial, 1, radial);
      group.add(beam);
    }
  }

  // Faint upper-air haze band above the roofline
  const hazeGeo = new THREE.SphereGeometry(260, 32, 20);
  const hazeMat = new THREE.ShaderMaterial({
    name: 'airHaze',
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    toneMapped: false,
    uniforms: { uColor: { value: new THREE.Color('#3d4a63') } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform vec3 uColor;
      void main() {
        float h = normalize(vDir).y;
        float band = exp(-max(h - 0.02, 0.0) * 16.0) * smoothstep(-0.04, 0.05, h);
        gl_FragColor = vec4(uColor, band * 0.07);
      }
    `,
  });
  const haze = new THREE.Mesh(hazeGeo, hazeMat);
  haze.name = 'airHaze';
  haze.frustumCulled = false;
  haze.renderOrder = -98;
  group.add(haze);

  // Subtle PMREM environment for specular response on ball, posts, boots, and kits
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new RoomEnvironment();
  const envRT = pmrem.fromScene(envScene, 0.04);
  scene.environment = envRT.texture;
  if ('environmentIntensity' in scene) {
    (scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity = low
      ? 0.32
      : mobile
      ? 0.44
      : ultra
      ? 0.56
      : 0.48;
  }
  pmrem.dispose();
  envScene.traverse((o) => {
    const obj = o as THREE.Mesh;
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
      else obj.material.dispose();
    }
  });

  scene.add(group);
  let time = 0;

  return {
    group,
    towers,
    spots,
    update(dt: number, players: ContactTarget[], ballPos?: THREE.Vector3) {
      time += dt;
      starMat.uniforms.uTime.value = time;
      for (const m of beamMats) m.uniforms.uTime.value = time;

      contactN = 0;
      for (let i = 0; i < players.length; i++) {
        const [fL, fR, pelvis] = players[i].getSoleWorldPositions();
        const sole = Math.max(0, Math.min(fL.y, fR.y) - 0.02);
        const g = Math.max(0, 1 - sole * 1.15);
        if (g > 0.01) {
          pushPatch(fL.x, fL.z, 0.24 + sole * 0.25, 0.72 * g, 1.35, 0.14 * g);
          pushPatch(fR.x, fR.z, 0.24 + sole * 0.25, 0.72 * g, 1.35, 0.14 * g);
          const mx = (fL.x + fR.x + pelvis.x) / 3;
          const mz = (fL.z + fR.z + pelvis.z) / 3;
          pushPatch(mx, mz, 0.48 + sole * 0.35, 0.56 * g, 0.90, 0.0);
          pushPatch(mx, mz, 0.88 + sole * 0.65, 0.28 * g, 1.30, 0.0);
        }
      }
      if (ballPos && Number.isFinite(ballPos.x) && Number.isFinite(ballPos.y) && Number.isFinite(ballPos.z)) {
        const hgt = Math.max(0, ballPos.y - 0.14);
        pushPatch(ballPos.x, ballPos.z, 0.24 + hgt * 0.32, 0.86 / (1 + hgt / 0.50), 1.5, 0.35);
      }
      contactMesh.count = contactN;
      contactMesh.instanceMatrix.needsUpdate = true;
      contactParam.needsUpdate = true;
    },
    dispose() {
      envRT.dispose();
      goboTex.dispose();
      skyGeo.dispose();
      skyMat.dispose();
      starGeo.dispose();
      starMat.dispose();
      contactGeo.dispose();
      contactMat.dispose();
      beamGeo.dispose();
      beamMatOuter.dispose();
      beamMatInner.dispose();
      hazeGeo.dispose();
      hazeMat.dispose();
      scene.remove(group);
    },
  };
}

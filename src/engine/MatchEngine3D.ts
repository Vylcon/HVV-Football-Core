import * as THREE from 'three';
import { matchAudio } from '../audio/matchAudio';
import {
  assignStartersToFormation,
  FORMATION_COORDS,
  HOUTHALEN_CLUB,
} from '../data/houthalenSquad';
import {
  CameraPreset,
  FormationId,
  GoalEvent,
  LiveScoreboardState,
  OpponentTeam,
  PlayerMatchStat,
  PlayerProfile,
  RadarEntity,
} from '../types/game';
import { GOAL_DIMS, PITCH_DIMS, wrapPI } from './fifacher/fifacherUtils';
import { createFifacherLighting, LightingController } from './fifacher/lightingRig';
import {
  createFifacherBallMesh,
  createFifacherPitch,
  createFifacherStadium,
  PitchController,
  StadiumController,
} from './fifacher/pitchAndStadium';
import {
  AthleteSpec,
  createFifacherAthlete,
  FifacherPlayerRig,
} from './fifacher/playerModel';
import { createFifacherPostFX, PostFxController } from './fifacher/postFxPipeline';

export interface MatchEngineOptions {
  container: HTMLElement;
  starters: PlayerProfile[];
  formation: FormationId;
  captainId: string;
  opponent: OpponentTeam;
  totalMatchSeconds: number;
  startPaused?: boolean;
  onScoreboardUpdate: (state: LiveScoreboardState) => void;
  onContextLost?: () => void;
}

interface SimPlayer {
  id: string;
  profile: PlayerProfile | null;
  name: string;
  number: number;
  team: 'home' | 'away';
  isGK: boolean;
  slotIndex: number;
  homeX: number;
  homeZ: number;
  x: number;
  z: number;
  prevX: number;
  prevZ: number;
  vx: number;
  vz: number;
  facing: number;
  prevFacing: number;
  stamina: number;
  speedBase: number;
  shootStat: number;
  passStat: number;
  defStat: number;
  kickAnim: number;
  tackleTimer: number;
  tackleCooldown: number;
  touchCooldown: number;
  diveTimer: number;
  rig: FifacherPlayerRig;
}

interface CoachRig {
  rig: FifacherPlayerRig;
  baseX: number;
  baseZ: number;
  facing: number;
  lastMoodAction: 'neutral' | 'happy' | 'sad';
}

interface RefereeRig {
  rig: FifacherPlayerRig;
  x: number;
  z: number;
  prevX: number;
  prevZ: number;
  vx: number;
  vz: number;
  facing: number;
  prevFacing: number;
}

interface DustParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scale: number;
}

interface ReplayPlayerSnap {
  x: number;
  z: number;
  vx: number;
  vz: number;
  facing: number;
}

interface ReplayFrame {
  ballX: number;
  ballY: number;
  ballZ: number;
  ballQuatX: number;
  ballQuatY: number;
  ballQuatZ: number;
  ballQuatW: number;
  players: ReplayPlayerSnap[];
}

const PITCH_HALF_X = PITCH_DIMS.halfX;
const PITCH_HALF_Z = PITCH_DIMS.halfZ;
const GOAL_HALF_Z = GOAL_DIMS.halfZ;
const GOAL_HEIGHT = GOAL_DIMS.height;
const BALL_RADIUS = 0.22;
const MAX_PARTICLES = 84;
const REPLAY_BUFFER_SIZE = 160;
const FIXED_SIM_DT = 1 / 120; // FIFAcher 120Hz decoupled physics

const _camTarget = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _visBallPos = new THREE.Vector3();
const _visBallQuat = new THREE.Quaternion();
const _dummy = new THREE.Object3D();
const _rollAxis = new THREE.Vector3();
const _rollQuat = new THREE.Quaternion();

function detectSoftwareWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createCoachNameplateSprite(label: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 280;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(11, 16, 24, 0.90)';
  ctx.beginPath();
  ctx.roundRect(10, 10, 260, 44, 10);
  ctx.fill();

  ctx.strokeStyle = '#F4C430';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#F4C430';
  ctx.font = '800 24px "Barlow Condensed", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label.toUpperCase(), 140, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.15, 0.50, 1);
  sprite.position.set(0, 2.28, 0);
  return sprite;
}

function shadeDarkHex(hex: string, ratio = 0.6): string {
  const c = new THREE.Color(hex);
  c.multiplyScalar(ratio);
  return '#' + c.getHexString();
}

export class MatchEngine3D {
  private container: HTMLElement;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private clock = new THREE.Clock();
  private simAccumulator = 0;
  private frameId = 0;
  private disposed = false;

  // FIFAcher visual subsystems
  private lightingCtrl: LightingController;
  private pitchCtrl: PitchController;
  private stadiumCtrl: StadiumController;
  private postFx: PostFxController;

  // Dynamic scene refs
  private ballMesh!: THREE.Mesh;
  private ballPos = new THREE.Vector3(0, BALL_RADIUS, 0);
  private prevBallPos = new THREE.Vector3(0, BALL_RADIUS, 0);
  private ballVel = new THREE.Vector3(0, 0, 0);
  private ballQuat = new THREE.Quaternion();
  private prevBallQuat = new THREE.Quaternion();
  private camLookPos = new THREE.Vector3(0, 0.8, 0);
  private lastTouchTeam: 'home' | 'away' = 'home';
  private lastTouchPlayer: SimPlayer | null = null;
  private prevHomeTouchPlayer: SimPlayer | null = null;

  private selectionRing!: THREE.Mesh;
  private selectionChevron!: THREE.Mesh;
  private passTargetRing!: THREE.Mesh;

  private dustMesh!: THREE.InstancedMesh;
  private dustPool: DustParticle[] = [];

  // Simulation entities
  private players: SimPlayer[] = [];
  private controlledPlayer!: SimPlayer;
  private passCandidate: SimPlayer | null = null;
  private passTargetPlayer: SimPlayer | null = null;
  private passTargetTimer = 0;
  private coachRig!: CoachRig;
  private coachMood: 'neutral' | 'happy' | 'sad' = 'neutral';
  private coachMoodTimer = 0;
  private referee!: RefereeRig;

  private starters: PlayerProfile[];
  private formation: FormationId;
  private captainId: string;
  private opponent: OpponentTeam;
  private totalMatchSeconds: number;
  private onScoreboardUpdate: (state: LiveScoreboardState) => void;

  // Match state & broadcast presentation
  private status: 'playing' | 'paused' | 'halftime' | 'fulltime' = 'playing';
  private half: 1 | 2 = 1;
  private elapsedSeconds = 0;
  private homeScore = 0;
  private awayScore = 0;
  private goalResetTimer = 0;
  private goalCelebrationTeam: 'home' | 'away' | null = null;
  private goalCutscenePhase: 'none' | 'scorer' | 'coach' | 'replay' = 'none';
  private goalBanner: GoalEvent | null = null;
  private goalEvents: GoalEvent[] = [];
  private cameraMode: CameraPreset = 'tele';
  private commentary = 'Aftrap in het Mijnstadion · Houthalen VV U12 aan de bal!';

  // Goal Instant Replay Ring Buffer (120Hz sampled every 2 ticks = 60fps replay)
  private replayRing: ReplayFrame[] = [];
  private replayPlaybackFrames: ReplayFrame[] = [];
  private replayActive = false;
  private replayIndex = 0;
  private replaySampleTick = 0;

  // Stats
  private homePossessionTicks = 1;
  private awayPossessionTicks = 1;
  private homeShots = 0;
  private homeShotsOnTarget = 0;
  private homePasses = 0;
  private homeTackles = 0;
  private awayShots = 0;
  private awayShotsOnTarget = 0;
  private awayPasses = 0;
  private awayTackles = 0;
  private playerStatsMap = new Map<string, PlayerMatchStat>();

  // Controls
  private moveInput = { x: 0, z: 0 };
  private smoothInputX = 0;
  private smoothInputZ = 0;
  private sprintHeld = false;
  private activeChargeType: 'none' | 'shot' | 'pass' | 'through' | 'lob' = 'none';
  private activeChargeLob = false;
  private chargeLevel = 0;
  private tackleQueued = false;
  private kickoffWhistlePending = false;
  private idleInputTimer = 0;
  private lastHudEmit = 0;
  private aiDecisionTimer = 0;
  private animTime = 0;

  private disposables: Array<{ dispose: () => void }> = [];
  private resizeObserver: ResizeObserver | null = null;

  constructor(options: MatchEngineOptions) {
    this.container = options.container;
    this.starters = options.starters.slice(0, 8);
    this.formation = options.formation;
    this.captainId = options.captainId;
    this.opponent = options.opponent;
    this.totalMatchSeconds = options.totalMatchSeconds;
    this.onScoreboardUpdate = options.onScoreboardUpdate;

    this.isSoftwareGl = detectSoftwareWebGL();
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5)
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.container.appendChild(this.renderer.domElement);

    if (options.onContextLost) {
      this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        options.onContextLost?.();
      });
    }

    this.scene = new THREE.Scene();

    const aspect = w / Math.max(h, 1);
    const fov = aspect < 0.9 ? 44 : 38;
    this.camera = new THREE.PerspectiveCamera(fov, aspect, 0.4, 650);
    this.camera.position.set(0, aspect < 0.9 ? 16.5 : 13.5, aspect < 0.9 ? 25.0 : 22.8);
    this.camera.lookAt(0, 0.8, 0);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    // FIFAcher Night Sky, Corner Floodlights, Turf Bounce & Contact AO
    this.lightingCtrl = createFifacherLighting(this.scene, this.renderer, this.isSoftwareGl);

    // FIFAcher Turf Shader, Organic Paint, Elliptical Flat-Backed Goals & Flags
    this.pitchCtrl = createFifacherPitch(this.scene, maxAniso, this.isSoftwareGl);

    // FIFAcher Stadium Bowl, Directional LED Boards, Corner Screens, Floodlight Pylons & Crowd
    this.stadiumCtrl = createFifacherStadium(
      this.scene,
      this.renderer,
      this.isSoftwareGl,
      this.opponent.name,
      this.opponent.shortName,
      this.opponent.primaryColor
    );

    // FIFAcher Broadcast PostFX Chain (Depth -> Bloom -> BroadcastLens DOF/Grade -> ACES Output)
    this.postFx = createFifacherPostFX(this.renderer, this.scene, this.camera, this.isSoftwareGl);

    this.buildDustParticles();
    this.buildBall(maxAniso);
    this.buildSelectionIndicators();
    this.buildCoachMarniq();
    this.buildReferee();
    this.initPlayerStats();
    this.spawnPlayers();
    this.resetKickoff('home');

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.status = options.startPaused ? 'paused' : 'playing';
    this.kickoffWhistlePending = Boolean(options.startPaused);
    this.setupResizeHandling();
    this.emitHud(true);
    if (!options.startPaused) {
      matchAudio.playWhistle(false);
    }
    this.startLoop();
  }

  private buildDustParticles(): void {
    const geo = new THREE.SphereGeometry(0.11, 6, 6);
    const mat = new THREE.MeshBasicMaterial({
      color: '#D1FAE5',
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
    });
    this.dustMesh = new THREE.InstancedMesh(geo, mat, MAX_PARTICLES);
    this.dustMesh.frustumCulled = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.dustPool.push({
        active: false,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.4,
        scale: 0,
      });
      _dummy.position.set(0, -10, 0);
      _dummy.scale.set(0, 0, 0);
      _dummy.updateMatrix();
      this.dustMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.scene.add(this.dustMesh);
    this.disposables.push(geo, mat);
  }

  private spawnDust(x: number, y: number, z: number, count: number, spread = 2.4): void {
    let spawned = 0;
    for (let i = 0; i < MAX_PARTICLES && spawned < count; i++) {
      const p = this.dustPool[i];
      if (!p.active) {
        p.active = true;
        p.x = x + (Math.random() - 0.5) * 0.45;
        p.y = y + 0.1;
        p.z = z + (Math.random() - 0.5) * 0.45;
        p.vx = (Math.random() - 0.5) * spread;
        p.vy = 0.8 + Math.random() * 1.4;
        p.vz = (Math.random() - 0.5) * spread;
        p.life = 0;
        p.maxLife = 0.28 + Math.random() * 0.22;
        p.scale = 0.55 + Math.random() * 0.65;
        spawned++;
      }
    }
  }

  private buildBall(maxAniso: number): void {
    this.ballMesh = createFifacherBallMesh(BALL_RADIUS, maxAniso, this.isSoftwareGl);
    this.scene.add(this.ballMesh);

    const mat = this.ballMesh.material as THREE.MeshStandardMaterial;
    if (mat.map) this.disposables.push(mat.map);
    if (mat.normalMap) this.disposables.push(mat.normalMap);
    if (mat.roughnessMap) this.disposables.push(mat.roughnessMap);
    this.disposables.push(this.ballMesh.geometry, mat);
  }

  private buildSelectionIndicators(): void {
    const selGeo = new THREE.RingGeometry(0.50, 0.68, 32);
    const selMat = new THREE.MeshBasicMaterial({
      color: '#F4C430',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.90,
      depthWrite: false,
    });
    this.selectionRing = new THREE.Mesh(selGeo, selMat);
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.position.y = 0.025;
    this.scene.add(this.selectionRing);

    const chevGeo = new THREE.ConeGeometry(0.18, 0.28, 4);
    const chevMat = new THREE.MeshStandardMaterial({
      color: '#F4C430',
      emissive: '#F59E0B',
      emissiveIntensity: 0.78,
      roughness: 0.25,
    });
    this.selectionChevron = new THREE.Mesh(chevGeo, chevMat);
    this.selectionChevron.rotation.x = Math.PI;
    this.selectionChevron.position.y = 2.15;
    this.scene.add(this.selectionChevron);

    const passGeo = new THREE.RingGeometry(0.40, 0.52, 28);
    const passMat = new THREE.MeshBasicMaterial({
      color: '#38BDF8',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.passTargetRing = new THREE.Mesh(passGeo, passMat);
    this.passTargetRing.rotation.x = -Math.PI / 2;
    this.passTargetRing.position.y = 0.025;
    this.scene.add(this.passTargetRing);

    this.disposables.push(selGeo, selMat, chevGeo, chevMat, passGeo, passMat);
  }

  private buildCoachMarniq(): void {
    const spec: AthleteSpec = {
      id: 'coach-marniq',
      name: 'Trainer Marniq',
      shirtName: 'MARNIQ',
      number: 0,
      height: 1.82,
      build: 1.04,
      skin: '#EAC09C',
      hair: '#18181B',
      hairStyle: 'short',
      isGK: false,
      isHome: true,
      isCoach: true,
      shirt: '#141B26',
      trim: '#00A859',
      shorts: '#111827',
      socks: '#111827',
      bootUpper: '#1F2937',
      bootSole: '#0B0F14',
      bootFlash: '#00A859',
      gloveColor: '#111827',
      numFill: '#F4C430',
      numStroke: '#0B1018',
      sponsor: 'HVV 2402',
      sponsorColor: '#F4C430',
    };

    const rig = createFifacherAthlete(spec, 0x2402c0ac, this.isSoftwareGl);
    const nameplate = createCoachNameplateSprite('Trainer Marniq');
    rig.group.add(nameplate);

    const baseX = -4.5;
    const baseZ = -(PITCH_HALF_Z + 1.45);
    rig.updatePose(0.016, baseX, baseZ, 0, 0, 0, this.ballPos);
    this.scene.add(rig.group);

    if (nameplate.material.map) this.disposables.push(nameplate.material.map);
    this.disposables.push(nameplate.material);

    this.coachRig = {
      rig,
      baseX,
      baseZ,
      facing: 0,
      lastMoodAction: 'neutral',
    };
  }

  private buildReferee(): void {
    const spec: AthleteSpec = {
      id: 'referee',
      name: 'Scheidsrechter',
      shirtName: 'REF',
      number: 0,
      height: 1.78,
      build: 0.98,
      skin: '#E2B28D',
      hair: '#374151',
      hairStyle: 'short',
      isGK: false,
      isHome: false,
      isRef: true,
      shirt: '#1E293B',
      trim: '#F43F5E',
      shorts: '#0F172A',
      socks: '#0F172A',
      bootUpper: '#111827',
      bootSole: '#090D12',
      bootFlash: '#F43F5E',
      gloveColor: '#111827',
      numFill: '#FFFFFF',
      numStroke: '#0F172A',
      sponsor: 'KBVB',
      sponsorColor: '#FFFFFF',
    };

    const rig = createFifacherAthlete(spec, 0x240299ef, this.isSoftwareGl);
    rig.updatePose(0.016, 0, -5, 0, 0, 0, this.ballPos);
    this.scene.add(rig.group);
    this.referee = {
      rig,
      x: 0,
      z: -5,
      prevX: 0,
      prevZ: -5,
      vx: 0,
      vz: 0,
      facing: 0,
      prevFacing: 0,
    };
  }

  private updateReferee(dt: number): void {
    if (!this.referee) return;
    const r = this.referee;
    r.prevX = r.x;
    r.prevZ = r.z;
    r.prevFacing = r.facing;

    const targetX = THREE.MathUtils.clamp(this.ballPos.x * 0.72, -21, 21);
    const targetZ = THREE.MathUtils.clamp(
      this.ballPos.z + (this.ballPos.z >= 0 ? -5.8 : 5.8),
      -PITCH_HALF_Z + 2,
      PITCH_HALF_Z - 2
    );
    const dx = targetX - r.x;
    const dz = targetZ - r.z;
    const d = Math.hypot(dx, dz);
    const spd = d > 0.12 ? Math.min(4.0, (d - 0.12) * 1.8) : 0;
    const targetVx = d > 0.12 ? (dx / d) * spd : 0;
    const targetVz = d > 0.12 ? (dz / d) * spd : 0;

    r.vx = THREE.MathUtils.damp(r.vx, targetVx, 6.5, dt);
    r.vz = THREE.MathUtils.damp(r.vz, targetVz, 6.5, dt);
    r.x += r.vx * dt;
    r.z += r.vz * dt;

    const lookAngle = Math.atan2(this.ballPos.x - r.x, this.ballPos.z - r.z);
    r.facing += wrapPI(lookAngle - r.facing) * Math.min(1, dt * 6.5);
  }

  private updateCoachAnimation(dt: number): void {
    if (!this.coachRig) return;
    const c = this.coachRig;

    if (this.coachMoodTimer > 0) {
      this.coachMoodTimer = Math.max(0, this.coachMoodTimer - dt);
      if (this.coachMoodTimer <= 0) {
        this.coachMood = 'neutral';
        c.lastMoodAction = 'neutral';
      }
    }

    if (this.coachMood !== c.lastMoodAction) {
      c.lastMoodAction = this.coachMood;
      if (this.coachMood === 'happy') c.rig.playAction('celebrate');
      else if (this.coachMood === 'sad') c.rig.playAction('coach_sad');
    }

    const targetFacing = Math.atan2(this.ballPos.x - c.baseX, this.ballPos.z - c.baseZ);
    c.facing += wrapPI(targetFacing - c.facing) * Math.min(1, dt * 5);
  }

  private initPlayerStats(): void {
    this.playerStatsMap.clear();
    for (const p of this.starters) {
      this.playerStatsMap.set(p.id, {
        playerId: p.id,
        playerName: p.name,
        role: p.role,
        goals: 0,
        assists: 0,
        shots: 0,
        passes: 0,
        tackles: 0,
        saves: 0,
        rating: 6.4,
        isCaptain: p.id === this.captainId,
      });
    }
  }

  private spawnPlayers(): void {
    for (const p of this.players) {
      this.scene.remove(p.rig.group);
      p.rig.dispose();
    }
    this.players = [];
    this.replayRing = [];

    const assignedHome = assignStartersToFormation(this.starters, this.formation);

    assignedHome.forEach(({ profile, slot, slotIndex, isGK }) => {
      const isCaptain = profile.id === this.captainId;
      const bonus = isCaptain ? 4 : 2;
      const shirtColor = isGK ? HOUTHALEN_CLUB.gkColor : HOUTHALEN_CLUB.kitPrimary;
      const shortsColor = isGK ? HOUTHALEN_CLUB.gkShorts : HOUTHALEN_CLUB.kitPrimary;

      const spec: AthleteSpec = {
        id: profile.id,
        name: profile.name,
        shirtName: profile.name.toUpperCase().slice(0, 10),
        number: profile.number,
        height: 1.58 + ((profile.attributes.physical % 12) * 0.01),
        build: 0.94 + ((profile.attributes.physical % 8) * 0.012),
        skin: profile.avatar.skinTone,
        hair: profile.avatar.hairColor,
        hairStyle: profile.avatar.hairStyle,
        isGK,
        isHome: true,
        isCaptain,
        shirt: shirtColor,
        trim: HOUTHALEN_CLUB.kitSecondary,
        shorts: shortsColor,
        socks: isGK ? '#111827' : HOUTHALEN_CLUB.kitPrimary,
        bootUpper: profile.avatar.bootColor,
        bootSole: '#0B0F14',
        bootFlash: HOUTHALEN_CLUB.kitSecondary,
        gloveColor: '#F8FAFC',
        numFill: isGK ? '#0F172A' : '#FFFFFF',
        numStroke: isGK ? '#FFFFFF' : '#0B1018',
        sponsor: 'MIJNSTADION',
        sponsorColor: isGK ? '#0F172A' : '#FFFFFF',
      };

      const rig = createFifacherAthlete(spec, 0x24020000 + profile.number * 97, this.isSoftwareGl);
      const startX = slot.x * PITCH_HALF_X;
      const startZ = slot.z * PITCH_HALF_Z;
      rig.updatePose(0.016, startX, startZ, 0, 0, Math.PI / 2, this.ballPos);
      this.scene.add(rig.group);

      const sim: SimPlayer = {
        id: profile.id,
        profile,
        name: profile.name,
        number: profile.number,
        team: 'home',
        isGK,
        slotIndex,
        homeX: startX,
        homeZ: startZ,
        x: startX,
        z: startZ,
        prevX: startX,
        prevZ: startZ,
        vx: 0,
        vz: 0,
        facing: Math.PI / 2,
        prevFacing: Math.PI / 2,
        stamina: 100,
        speedBase: 3.55 + ((profile.attributes.pace + bonus) / 100) * 1.15,
        shootStat: profile.attributes.shooting + bonus,
        passStat: profile.attributes.passing + bonus,
        defStat: profile.attributes.defending + bonus,
        kickAnim: 0,
        tackleTimer: 0,
        tackleCooldown: 0,
        touchCooldown: 0,
        diveTimer: 0,
        rig,
      };
      this.players.push(sim);
    });

    const oppCoords = FORMATION_COORDS['1-2-3-2'];
    const oppHairStyles = ['short', 'fade', 'curly', 'spiky'] as const;
    const oppHairColors = ['#1F2937', '#78350F', '#18181B', '#B45309'];
    const oppBootColors = ['#111827', '#EF4444', '#2563EB', '#F59E0B'];

    oppCoords.forEach((slot, idx) => {
      const isGK = idx === 0;
      const shirt = isGK ? this.opponent.gkColor : this.opponent.primaryColor;
      const spec: AthleteSpec = {
        id: `opp-${idx}`,
        name: `${this.opponent.shortName} ${idx + 1}`,
        shirtName: this.opponent.shortName.toUpperCase().slice(0, 6),
        number: idx + 1,
        height: 1.58 + (idx % 4) * 0.025,
        build: 0.96,
        skin: idx % 2 === 0 ? '#E2B28D' : '#F1C6A5',
        hair: oppHairColors[idx % oppHairColors.length],
        hairStyle: oppHairStyles[idx % oppHairStyles.length],
        isGK,
        isHome: false,
        shirt,
        trim: this.opponent.secondaryColor,
        shorts: shadeDarkHex(shirt, 0.45),
        socks: shirt,
        bootUpper: oppBootColors[idx % oppBootColors.length],
        bootSole: '#0B0F14',
        bootFlash: this.opponent.secondaryColor,
        gloveColor: '#F8FAFC',
        numFill: this.opponent.secondaryColor,
        numStroke: '#090D12',
        sponsor: this.opponent.shortName,
        sponsorColor: this.opponent.secondaryColor,
      };

      const rig = createFifacherAthlete(spec, 0x33010000 + idx * 131, this.isSoftwareGl);
      const startX = -slot.x * PITCH_HALF_X;
      const startZ = -slot.z * PITCH_HALF_Z;
      rig.updatePose(0.016, startX, startZ, 0, 0, -Math.PI / 2, this.ballPos);
      this.scene.add(rig.group);

      const scaleRating = this.opponent.rating / 80;
      const sim: SimPlayer = {
        id: `opp-${idx}`,
        profile: null,
        name: `${this.opponent.shortName} #${idx + 1}`,
        number: idx + 1,
        team: 'away',
        isGK,
        slotIndex: idx,
        homeX: startX,
        homeZ: startZ,
        x: startX,
        z: startZ,
        prevX: startX,
        prevZ: startZ,
        vx: 0,
        vz: 0,
        facing: -Math.PI / 2,
        prevFacing: -Math.PI / 2,
        stamina: 100,
        speedBase: 3.30 + scaleRating * 1.05,
        shootStat: 74 * scaleRating,
        passStat: 75 * scaleRating,
        defStat: 74 * scaleRating,
        kickAnim: 0,
        tackleTimer: 0,
        tackleCooldown: 0,
        touchCooldown: 0,
        diveTimer: 0,
        rig,
      };
      this.players.push(sim);
    });

    this.controlledPlayer =
      this.players.find((p) => p.team === 'home' && p.id === this.captainId && !p.isGK) ||
      this.players.find((p) => p.team === 'home' && p.slotIndex === 6) ||
      this.players[1];
  }

  public updateLineupAndCaptain(
    starters: PlayerProfile[],
    formation: FormationId,
    captainId: string
  ): void {
    this.starters = starters.slice(0, 8);
    this.formation = formation;
    this.captainId = captainId;

    for (const p of this.starters) {
      if (!this.playerStatsMap.has(p.id)) {
        this.playerStatsMap.set(p.id, {
          playerId: p.id,
          playerName: p.name,
          role: p.role,
          goals: 0,
          assists: 0,
          shots: 0,
          passes: 0,
          tackles: 0,
          saves: 0,
          rating: 6.4,
          isCaptain: p.id === this.captainId,
        });
      }
    }
    for (const [id, st] of this.playerStatsMap.entries()) {
      st.isCaptain = id === this.captainId;
    }

    const prevBall = this.ballPos.clone();
    const prevVel = this.ballVel.clone();
    this.spawnPlayers();
    this.ballPos.copy(prevBall);
    this.ballVel.copy(prevVel);
    this.emitHud(true);
  }

  private resetKickoff(kickoffTeam: 'home' | 'away'): void {
    this.ballPos.set(0, BALL_RADIUS, 0);
    this.prevBallPos.copy(this.ballPos);
    this.ballVel.set(0, 0, 0);
    this.ballQuat.identity();
    this.prevBallQuat.identity();
    this.ballMesh.position.copy(this.ballPos);
    this.ballMesh.quaternion.copy(this.ballQuat);
    this.passTargetPlayer = null;
    this.passTargetTimer = 0;
    this.goalCutscenePhase = 'none';
    this.stadiumCtrl.setExcitement(0.18);

    for (const p of this.players) {
      let tx = p.homeX;
      const tz = p.homeZ;
      if (p.team === 'home') tx = Math.min(-1.2, tx * 0.85);
      else tx = Math.max(1.2, tx * 0.85);
      if (p.team === kickoffTeam && p.slotIndex === 6) {
        tx = kickoffTeam === 'home' ? -0.9 : 0.9;
      }
      p.x = tx;
      p.z = tz;
      p.prevX = tx;
      p.prevZ = tz;
      p.vx = 0;
      p.vz = 0;
      p.facing = p.team === 'home' ? Math.PI / 2 : -Math.PI / 2;
      p.prevFacing = p.facing;
      p.tackleTimer = 0;
      p.touchCooldown = 0;
      p.diveTimer = 0;
      p.rig.updatePose(0.016, p.x, p.z, 0, 0, p.facing, this.ballPos);
    }

    const homeOutfield = this.players.filter((p) => p.team === 'home' && !p.isGK);
    this.controlledPlayer =
      homeOutfield.find((p) => p.slotIndex === 6) || homeOutfield[0];
    this.commentary =
      kickoffTeam === 'home'
        ? `Aftrap Houthalen VV U12 · ${this.controlledPlayer.name} brengt de bal in het spel.`
        : `Aftrap voor ${this.opponent.name}. Houthalen zet meteen druk!`;
    matchAudio.speakCommentary(this.commentary);
  }

  public setMoveInput(x: number, z: number): void {
    const mag = Math.hypot(x, z);
    if (mag > 0.04) {
      this.idleInputTimer = 0;
    }
    if (mag > 1) {
      this.moveInput.x = x / mag;
      this.moveInput.z = z / mag;
    } else {
      this.moveInput.x = x;
      this.moveInput.z = z;
    }
  }

  public setSprint(held: boolean): void {
    this.idleInputTimer = 0;
    this.sprintHeld = held;
  }

  public startActionCharge(type: 'shot' | 'pass' | 'through' | 'lob', isLob = false): void {
    if (this.status !== 'playing') return;
    this.idleInputTimer = 0;

    const distBall = Math.hypot(
      this.controlledPlayer.x - this.ballPos.x,
      this.controlledPlayer.z - this.ballPos.z
    );
    const canReach = distBall < 2.35 && this.ballPos.y < 1.65;
    const isHomeIncoming =
      this.lastTouchTeam === 'home' &&
      this.ballVel.lengthSq() > 1.5 &&
      distBall < 4.6;

    if (type === 'pass' && !canReach && !isHomeIncoming) {
      const closest = this.findClosestPlayerToBall('home', false, this.controlledPlayer);
      if (closest) this.controlledPlayer = closest;
      this.activeChargeType = 'none';
      this.activeChargeLob = false;
      this.chargeLevel = 0;
      this.emitHud(true);
      return;
    }

    this.activeChargeType = type;
    this.activeChargeLob = isLob || type === 'lob';
    this.chargeLevel = 0.08;
    this.emitHud(true);
  }

  public setChargeLob(isLob: boolean): void {
    if (this.activeChargeType === 'none') return;
    const next = this.activeChargeType === 'lob' ? true : isLob;
    if (this.activeChargeLob !== next) {
      this.activeChargeLob = next;
      this.emitHud(true);
    }
  }

  public releaseActionCharge(expectedType?: 'shot' | 'pass' | 'through' | 'lob'): void {
    if (this.activeChargeType === 'none') return;
    if (expectedType && this.activeChargeType !== expectedType) return;

    const action = this.activeChargeType;
    const power = this.chargeLevel;
    const isLob = this.activeChargeLob || action === 'lob';

    this.activeChargeType = 'none';
    this.activeChargeLob = false;
    this.chargeLevel = 0;

    if (this.status !== 'playing') {
      this.emitHud(true);
      return;
    }

    if (action === 'shot') {
      this.executeShotOrTackle(power, isLob);
    } else if (action === 'pass') {
      this.executePlayerPass(power, false, isLob);
    } else if (action === 'through') {
      this.executePlayerPass(power, true, isLob);
    } else if (action === 'lob') {
      const p = this.controlledPlayer;
      const inShootingZone = p.x > 11.5 && Math.abs(p.z) < 12.8;
      if (inShootingZone) {
        this.executeShotOrTackle(power, true);
      } else {
        this.executePlayerPass(power, true, true);
      }
    }
    this.emitHud(true);
  }

  public setChargingShot(charging: boolean): void {
    if (charging) {
      this.startActionCharge('shot', false);
    } else {
      this.releaseActionCharge('shot');
    }
  }

  public triggerPassOrSwitch(): void {
    this.startActionCharge('pass', false);
    this.releaseActionCharge('pass');
  }

  public triggerThroughOrTackle(): void {
    this.startActionCharge('through', false);
    this.releaseActionCharge('through');
  }

  public triggerTackle(): void {
    if (this.status !== 'playing') return;
    this.idleInputTimer = 0;
    this.tackleQueued = true;
  }

  public cycleCameraMode(): CameraPreset {
    const order: CameraPreset[] = ['tele', 'pro', 'aerial'];
    const idx = order.indexOf(this.cameraMode);
    this.cameraMode = order[(idx + 1) % order.length];
    this.emitHud(true);
    return this.cameraMode;
  }

  public setPaused(paused: boolean): void {
    if (this.status === 'fulltime' || this.status === 'halftime') return;
    this.status = paused ? 'paused' : 'playing';
    if (paused) {
      this.activeChargeType = 'none';
      this.activeChargeLob = false;
      this.chargeLevel = 0;
    } else if (this.kickoffWhistlePending) {
      this.kickoffWhistlePending = false;
      matchAudio.playWhistle(false);
    }
    this.emitHud(true);
  }

  public resumeSecondHalf(): void {
    if (this.status !== 'halftime') return;
    this.half = 2;
    this.status = 'playing';
    this.resetKickoff('away');
    matchAudio.playWhistle(false);
    this.emitHud(true);
  }

  private getCaptainName(): string {
    const cap = this.starters.find((s) => s.id === this.captainId) || this.starters[0];
    return cap?.name || 'Elijah';
  }

  private addPlayerRating(playerId: string, delta: number): void {
    const st = this.playerStatsMap.get(playerId);
    if (st) {
      st.rating = Math.min(10, Math.max(5.0, Number((st.rating + delta).toFixed(1))));
    }
  }

  private findClosestPlayerToBall(team: 'home' | 'away', includeGk = false, exclude?: SimPlayer): SimPlayer {
    return this.findClosestPlayerToPoint(team, this.ballPos.x, this.ballPos.z, includeGk, exclude);
  }

  private findClosestPlayerToPoint(
    team: 'home' | 'away',
    px: number,
    pz: number,
    includeGk = false,
    exclude?: SimPlayer,
    exclude2?: SimPlayer
  ): SimPlayer {
    let best =
      this.players.find((p) => p.team === team && p !== exclude && p !== exclude2 && (includeGk || !p.isGK)) ||
      this.players.find((p) => p.team === team && p !== exclude && p !== exclude2) ||
      this.players.find((p) => p.team === team)!;
    let bestScore = Infinity;
    for (const p of this.players) {
      if (p.team !== team || p === exclude || p === exclude2) continue;
      if (!includeGk && p.isGK) continue;
      const dx = px - p.x;
      const dz = pz - p.z;
      const d = Math.hypot(dx, dz);
      // Slight momentum bonus if already moving toward target point
      const align = d > 0.2 ? ((p.vx * dx + p.vz * dz) / (d * Math.max(1, p.speedBase))) : 0;
      const score = d - align * 0.45;
      if (score < bestScore) {
        bestScore = score;
        best = p;
      }
    }
    return best;
  }

  private findNearestOpponentInfo(
    px: number,
    pz: number,
    myTeam: 'home' | 'away'
  ): { player: SimPlayer | null; dist: number } {
    let best: SimPlayer | null = null;
    let bestDist = Infinity;
    for (const opp of this.players) {
      if (opp.team === myTeam || opp.isGK) continue;
      const d = Math.hypot(opp.x - px, opp.z - pz);
      if (d < bestDist) {
        bestDist = d;
        best = opp;
      }
    }
    return { player: best, dist: bestDist };
  }

  private isPassLaneBlocked(from: SimPlayer, to: SimPlayer): boolean {
    const abx = to.x - from.x;
    const abz = to.z - from.z;
    const lenSq = abx * abx + abz * abz;
    if (lenSq < 1e-4) return false;
    for (const opp of this.players) {
      if (opp.team === from.team) continue;
      const apx = opp.x - from.x;
      const apz = opp.z - from.z;
      const t = (apx * abx + apz * abz) / lenSq;
      if (t <= 0.12 || t >= 0.92) continue;
      const cx = from.x + abx * t;
      const cz = from.z + abz * t;
      if (Math.hypot(opp.x - cx, opp.z - cz) < 1.55) {
        return true;
      }
    }
    return false;
  }

  private findBestPassTarget(from: SimPlayer, avoidMarked = false): SimPlayer | null {
    const dirX = Math.sin(from.facing);
    const dirZ = Math.cos(from.facing);
    const attackDir = from.team === 'home' ? 1 : -1;
    let best: SimPlayer | null = null;
    let bestScore = -Infinity;

    for (const mate of this.players) {
      if (mate.team !== from.team || mate === from) continue;
      if (from.isGK && mate.isGK) continue;
      const dx = mate.x - from.x;
      const dz = mate.z - from.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 2.2 || dist > 36) continue;

      const dot = (dx / dist) * dirX + (dz / dist) * dirZ;
      const progressX = dx * attackDir;
      const oppInfo = this.findNearestOpponentInfo(mate.x, mate.z, from.team);
      const laneBlocked = this.isPassLaneBlocked(from, mate);

      let score: number;
      if (avoidMarked) {
        if (mate.isGK && progressX < 0) continue; // Don't blindly pass backward to GK
        const openBonus = Math.min(oppInfo.dist, 6.5) * 0.42;
        const forwardWeight = progressX * 0.14;
        const distPenalty = dist * 0.045;
        const blockPenalty = laneBlocked ? -3.4 : 0;
        const markedPenalty = oppInfo.dist < 1.9 ? -2.8 : 0;
        score = openBonus + forwardWeight - distPenalty + blockPenalty + markedPenalty + dot * 0.45;
      } else {
        const forwardBonus = progressX * 0.04;
        const markAdjust = oppInfo.dist < 1.6 ? -0.9 : 0;
        const blockAdjust = laneBlocked ? -0.8 : 0;
        score = dot * 2.5 - dist * 0.032 + forwardBonus + markAdjust + blockAdjust;
      }

      if (score > bestScore) {
        bestScore = score;
        best = mate;
      }
    }
    return best;
  }

  private performAiShot(actor: SimPlayer): void {
    const attackDir = actor.team === 'home' ? 1 : -1;
    const goalX = attackDir * PITCH_HALF_X;
    const oppGk = this.players.find((pl) => pl.team !== actor.team && pl.isGK);
    const gkZ = oppGk ? oppGk.z : 0;
    const cornerSign = gkZ >= 0 ? -1 : 1;
    const aimZ = cornerSign * (1.35 + Math.random() * 1.65);

    const sdx = goalX - this.ballPos.x;
    const sdz = aimZ - this.ballPos.z;
    const sd = Math.hypot(sdx, sdz) || 1;
    const shotSpd = 12.2 + Math.random() * 4.0 + (actor.shootStat - 75) * 0.055;
    const loft = 1.35 + Math.random() * 2.1;

    this.kickBall(actor, (sdx / sd) * shotSpd, loft, (sdz / sd) * shotSpd, 0.88, 'shoot');
    if (actor.team === 'home') {
      this.homeShots++;
      if (Math.abs(aimZ) <= GOAL_HALF_Z) this.homeShotsOnTarget++;
      const st = this.playerStatsMap.get(actor.id);
      if (st) st.shots++;
      this.addPlayerRating(actor.id, 0.12);
      this.commentary = `${actor.name} haalt uit richting de kruising!`;
      matchAudio.speakCommentary(this.commentary);
    } else {
      this.awayShots++;
      if (Math.abs(aimZ) <= GOAL_HALF_Z) this.awayShotsOnTarget++;
      this.commentary = `Gevaarlijk schot van ${this.opponent.shortName}!`;
    }
  }

  private kickBall(
    actor: SimPlayer,
    vx: number,
    vy: number,
    vz: number,
    powerSound = 0.7,
    action: 'pass' | 'shoot' = 'pass'
  ): void {
    this.ballVel.set(vx, vy, vz);
    actor.kickAnim = 0.36;
    actor.touchCooldown = 0.24;
    actor.rig.playAction(action);
    if (actor.team === 'home' && this.lastTouchPlayer && this.lastTouchPlayer !== actor) {
      this.prevHomeTouchPlayer = this.lastTouchPlayer;
    }
    this.lastTouchTeam = actor.team;
    this.lastTouchPlayer = actor;
    this.spawnDust(this.ballPos.x, 0, this.ballPos.z, 6, 3.0);
    matchAudio.playKick(powerSound);
  }

  private performSlidingTackle(actor: SimPlayer): void {
    if (actor.tackleCooldown > 0) return;
    const dx = this.ballPos.x - actor.x;
    const dz = this.ballPos.z - actor.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.2 && dist < 8.5) {
      actor.facing = Math.atan2(dx, dz);
    }
    actor.tackleTimer = 0.52;
    actor.tackleCooldown = 1.05;
    actor.vx = Math.sin(actor.facing) * (actor.speedBase * 1.42);
    actor.vz = Math.cos(actor.facing) * (actor.speedBase * 1.42);
    actor.rig.playAction('tackle');
    this.spawnDust(actor.x, 0, actor.z, 12, 4.0);
    matchAudio.playKick(0.5);
    this.commentary = `Felle sliding van ${actor.name}!`;
  }

  private executePass(actor: SimPlayer, isThrough: boolean, avoidMarked = false): void {
    const target = this.findBestPassTarget(actor, avoidMarked);
    const attackDir = actor.team === 'home' ? 1 : -1;
    let dirX = actor.isGK ? attackDir : Math.sin(actor.facing);
    let dirZ = actor.isGK ? 0 : Math.cos(actor.facing);
    let speed = isThrough ? 12.5 : 10.5;

    if (target) {
      const leadX = isThrough ? attackDir * 3.4 : target.vx * 0.35;
      const leadZ = target.vz * 0.35;
      const dx = target.x + leadX - this.ballPos.x;
      const dz = target.z + leadZ - this.ballPos.z;
      const dist = Math.hypot(dx, dz) || 1;
      dirX = dx / dist;
      dirZ = dz / dist;
      speed = THREE.MathUtils.clamp(
        dist * (isThrough ? 0.86 : 0.78) + 4.4,
        isThrough ? 9.8 : 8.6,
        isThrough ? 17.2 : 15.2
      );
      this.passTargetPlayer = target;
      this.passTargetTimer = 1.5;
      if (actor.team === 'home' && !target.isGK) {
        this.controlledPlayer = target;
        this.commentary = isThrough
          ? `${actor.name} met een steekpass op ${target.name}!`
          : `Strakke pass van ${actor.name} naar ${target.name}.`;
        if (isThrough) matchAudio.speakCommentary(this.commentary);
      }
    } else {
      this.passTargetPlayer = null;
      this.passTargetTimer = 0;
    }

    this.kickBall(actor, dirX * speed, isThrough ? 2.6 : 0.85, dirZ * speed, 0.65, 'pass');

    if (actor.team === 'home') {
      this.homePasses++;
      const st = this.playerStatsMap.get(actor.id);
      if (st) st.passes++;
      this.addPlayerRating(actor.id, 0.08);
    } else {
      this.awayPasses++;
    }
  }

  private executePlayerPass(power: number, isThrough: boolean, isLob: boolean): void {
    const p = this.controlledPlayer;
    const distBall = Math.hypot(p.x - this.ballPos.x, p.z - this.ballPos.z);
    if (distBall > 2.35 || this.ballPos.y >= 1.65) {
      if (isThrough) {
        this.performSlidingTackle(p);
      } else {
        const closest = this.findClosestPlayerToBall('home', false, p);
        if (closest) this.controlledPlayer = closest;
      }
      return;
    }

    const target = this.findBestPassTarget(p, false);
    const inputMag = Math.hypot(this.moveInput.x, this.moveInput.z);
    let dirX = inputMag > 0.2 ? this.moveInput.x / inputMag : Math.sin(p.facing);
    let dirZ = inputMag > 0.2 ? this.moveInput.z / inputMag : Math.cos(p.facing);

    if (target) {
      const leadX = isThrough ? 3.2 : target.vx * 0.35;
      const leadZ = target.vz * 0.35;
      const dx = target.x + leadX - this.ballPos.x;
      const dz = target.z + leadZ - this.ballPos.z;
      const dist = Math.hypot(dx, dz) || 1;
      dirX = dx / dist;
      dirZ = dz / dist;
    }

    const overcharged = power > 0.84;
    let speed: number;
    let vy: number;

    if (overcharged) {
      const excess = (power - 0.84) / 0.16;
      const spray = (Math.random() - 0.5) * (0.20 + excess * 0.28);
      const cosS = Math.cos(spray);
      const sinS = Math.sin(spray);
      const sx = dirX * cosS - dirZ * sinS;
      const sz = dirX * sinS + dirZ * cosS;
      dirX = sx;
      dirZ = sz;

      speed = (isLob ? 13.6 : isThrough ? 18.0 : 16.4) + excess * 4.4;
      vy = isLob ? 9.2 + excess * 3.6 : isThrough ? 3.1 : 1.35 + excess * 1.4;
      this.passTargetPlayer = null;
      this.passTargetTimer = 0;
      this.commentary = `Veel te hard gepasst van ${p.name}!`;
    } else {
      const norm = THREE.MathUtils.clamp(power / 0.82, 0.08, 1.0);
      if (isLob) {
        const baseDist = target ? Math.hypot(target.x - this.ballPos.x, target.z - this.ballPos.z) : 13;
        speed = THREE.MathUtils.clamp(5.8 + norm * 6.8 + baseDist * 0.10, 6.4, 13.0);
        vy = 5.4 + norm * 4.0;
        this.commentary = target
          ? `Fraaie boogpass van ${p.name} op ${target.name}!`
          : `Hoge lobpass van ${p.name}!`;
      } else {
        speed = THREE.MathUtils.lerp(isThrough ? 8.0 : 6.6, isThrough ? 15.6 : 13.6, norm);
        vy = isThrough ? 1.55 + norm * 1.25 : 0.45 + norm * 0.65;
        this.commentary = target
          ? isThrough
            ? `${p.name} met een steekpass op ${target.name}!`
            : norm > 0.65
              ? `Strakke crosspass van ${p.name} naar ${target.name}!`
              : `Korte pass van ${p.name} naar ${target.name}.`
          : `Pass van ${p.name}.`;
      }

      if (target && !target.isGK) {
        this.passTargetPlayer = target;
        this.passTargetTimer = 1.65;
        this.controlledPlayer = target;
      } else {
        this.passTargetPlayer = null;
        this.passTargetTimer = 0;
      }
    }

    this.kickBall(p, dirX * speed, vy, dirZ * speed, overcharged ? 0.88 : 0.65, 'pass');
    this.homePasses++;
    const st = this.playerStatsMap.get(p.id);
    if (st) st.passes++;
    this.addPlayerRating(p.id, overcharged ? 0.02 : 0.08);
    if (isLob || isThrough) matchAudio.speakCommentary(this.commentary);
  }

  private executeShotOrTackle(power: number, isLob = false): void {
    const p = this.controlledPlayer;
    const distBall = Math.hypot(p.x - this.ballPos.x, p.z - this.ballPos.z);

    if (distBall < 2.35 && this.ballPos.y < 1.65) {
      const aimInputZ = Math.abs(this.moveInput.z) > 0.08 ? this.moveInput.z : this.smoothInputZ;
      const aimZ = THREE.MathUtils.clamp(aimInputZ * 3.1, -3.1, 3.1);
      const overcharged = power > 0.84;
      const excess = overcharged ? (power - 0.84) / 0.16 : 0;
      const sprayZ = overcharged ? (Math.random() - 0.5) * (1.8 + excess * 3.0) : 0;

      const dx = PITCH_HALF_X + 0.5 - this.ballPos.x;
      const dz = aimZ + sprayZ - this.ballPos.z;
      const dist = Math.hypot(dx, dz) || 1;

      let shotSpeed: number;
      let loft: number;

      if (isLob) {
        if (overcharged) {
          shotSpeed = 12.8 + excess * 3.8;
          const tFlight = THREE.MathUtils.clamp(dist / (shotSpeed * 0.9), 0.6, 1.4);
          const targetY = 3.0 + excess * 2.2;
          loft = (targetY - this.ballPos.y + 0.5 * 18.5 * tFlight * tFlight) / tFlight;
          this.commentary = `Te lang ingehouden! De lob van ${p.name} vliegt over!`;
        } else {
          const norm = THREE.MathUtils.clamp(power / 0.82, 0.15, 1.0);
          shotSpeed = 8.2 + norm * 4.4;
          const tFlight = THREE.MathUtils.clamp(dist / Math.max(6.0, shotSpeed * 0.90), 0.62, 1.50);
          const targetY = norm < 0.30 ? 1.18 : 1.68;
          loft = (targetY - this.ballPos.y + 0.5 * 18.5 * tFlight * tFlight) / tFlight;
          this.commentary = `Prachtige stiftbal van ${p.name} over de keeper!`;
        }
      } else if (overcharged) {
        shotSpeed = 17.5 + excess * 4.8;
        loft = 4.6 + excess * 5.0;
        this.commentary = `Veel te hard! ${p.name} schiet hoog over het doel!`;
      } else {
        const norm = THREE.MathUtils.clamp(power / 0.82, 0.12, 1.0);
        shotSpeed = 9.4 + norm * 7.2 + (p.shootStat - 75) * 0.055;
        loft = 0.65 + norm * 2.15;
        this.commentary =
          norm > 0.65
            ? `Snoeiharde pegel van ${p.name} richting de kruising!`
            : `${p.name} plaatst de bal gericht op doel!`;
      }

      this.kickBall(p, (dx / dist) * shotSpeed, loft, (dz / dist) * shotSpeed, overcharged ? 1.0 : 0.92, 'shoot');
      this.homeShots++;
      if (!overcharged && Math.abs(aimZ) <= GOAL_HALF_Z) {
        this.homeShotsOnTarget++;
      }
      const st = this.playerStatsMap.get(p.id);
      if (st) st.shots++;
      this.addPlayerRating(p.id, overcharged ? 0.02 : 0.12);
      matchAudio.speakCommentary(this.commentary);
    } else {
      this.performSlidingTackle(p);
    }
  }

  private handleGoalScored(scoringTeam: 'home' | 'away'): void {
    if (this.goalResetTimer > 0) return;

    if (scoringTeam === 'home') {
      this.homeScore++;
      this.stadiumCtrl.setExcitement(0.96);
    } else {
      this.awayScore++;
      this.stadiumCtrl.setExcitement(0.32);
    }

    matchAudio.playGoalCelebration();

    for (const p of this.players) {
      if (p.team === scoringTeam && !p.isGK) {
        p.rig.playAction('celebrate');
      }
    }

    const minute = Math.max(
      1,
      Math.min(90, Math.round((this.elapsedSeconds / this.totalMatchSeconds) * 50))
    );

    let scorerName = scoringTeam === 'home' ? this.controlledPlayer.name : `${this.opponent.shortName} Spits`;
    let scorerId = scoringTeam === 'home' ? this.controlledPlayer.id : 'opp';
    let assistName: string | undefined;

    if (scoringTeam === 'home') {
      const shooter =
        this.lastTouchTeam === 'home' && this.lastTouchPlayer
          ? this.lastTouchPlayer
          : this.controlledPlayer;
      scorerName = shooter.name;
      scorerId = shooter.id;
      const st = this.playerStatsMap.get(shooter.id);
      if (st) st.goals++;
      this.addPlayerRating(shooter.id, 1.1);

      if (this.prevHomeTouchPlayer && this.prevHomeTouchPlayer.id !== shooter.id) {
        assistName = this.prevHomeTouchPlayer.name;
        const ast = this.playerStatsMap.get(this.prevHomeTouchPlayer.id);
        if (ast) ast.assists++;
        this.addPlayerRating(this.prevHomeTouchPlayer.id, 0.65);
      }
      this.commentary = `DOELPUNT!! ${scorerName} scoort! Trainer Marniq juicht langs de lijn!`;
      this.coachMood = 'happy';
      this.coachMoodTimer = 8.8;
      this.spawnDust(this.coachRig.baseX, 0, this.coachRig.baseZ, 10, 3.2);
      matchAudio.speakCommentary(`Goal!! Wat een knal van ${scorerName}!`, true);
    } else {
      this.commentary = `Tegendoelpunt van ${this.opponent.name}. Trainer Marniq slaat de handen voor het gezicht...`;
      this.coachMood = 'sad';
      this.coachMoodTimer = 8.8;
      matchAudio.speakCommentary(`Tegendoelpunt van ${this.opponent.name}.`, true);
    }

    const evt: GoalEvent = {
      id: `g_${Date.now()}`,
      minute,
      team: scoringTeam,
      scorerId,
      scorerName,
      assistName,
    };
    this.goalBanner = evt;
    this.goalEvents = [...this.goalEvents, evt];
    this.goalCelebrationTeam = scoringTeam;
    this.goalCutscenePhase = 'none';
    this.goalResetTimer = 8.4;
    this.passTargetPlayer = null;
    this.passTargetTimer = 0;

    if (this.replayRing.length > 24) {
      this.replayPlaybackFrames = this.replayRing.slice(-120);
    } else {
      this.replayPlaybackFrames = [];
    }
    this.replayActive = false;
    this.replayIndex = 0;

    this.emitHud(true);
  }

  private recordReplaySnapshot(): void {
    this.replaySampleTick++;
    if (this.replaySampleTick % 2 !== 0) return; // Sample 60Hz snapshots from 120Hz sim

    const snap: ReplayFrame = {
      ballX: this.ballPos.x,
      ballY: this.ballPos.y,
      ballZ: this.ballPos.z,
      ballQuatX: this.ballQuat.x,
      ballQuatY: this.ballQuat.y,
      ballQuatZ: this.ballQuat.z,
      ballQuatW: this.ballQuat.w,
      players: this.players.map((p) => ({
        x: p.x,
        z: p.z,
        vx: p.vx,
        vz: p.vz,
        facing: p.facing,
      })),
    };
    this.replayRing.push(snap);
    if (this.replayRing.length > REPLAY_BUFFER_SIZE) {
      this.replayRing.shift();
    }
  }

  private applyInterpolatedReplay(exactIdx: number, dt: number): void {
    const i0 = Math.min(this.replayPlaybackFrames.length - 1, Math.max(0, Math.floor(exactIdx)));
    const i1 = Math.min(this.replayPlaybackFrames.length - 1, i0 + 1);
    const t = exactIdx - i0;
    const f0 = this.replayPlaybackFrames[i0];
    const f1 = this.replayPlaybackFrames[i1];

    const bx = THREE.MathUtils.lerp(f0.ballX, f1.ballX, t);
    const by = THREE.MathUtils.lerp(f0.ballY, f1.ballY, t);
    const bz = THREE.MathUtils.lerp(f0.ballZ, f1.ballZ, t);
    this.ballMesh.position.set(bx, by, bz);

    _visBallQuat.set(f0.ballQuatX, f0.ballQuatY, f0.ballQuatZ, f0.ballQuatW);
    _rollQuat.set(f1.ballQuatX, f1.ballQuatY, f1.ballQuatZ, f1.ballQuatW);
    this.ballMesh.quaternion.slerpQuaternions(_visBallQuat, _rollQuat, t);
    _visBallPos.set(bx, by, bz);

    for (let i = 0; i < this.players.length && i < f0.players.length; i++) {
      const p = this.players[i];
      const s0 = f0.players[i];
      const s1 = f1.players[i] || s0;
      const rx = THREE.MathUtils.lerp(s0.x, s1.x, t);
      const rz = THREE.MathUtils.lerp(s0.z, s1.z, t);
      const rvx = THREE.MathUtils.lerp(s0.vx, s1.vx, t);
      const rvz = THREE.MathUtils.lerp(s0.vz, s1.vz, t);
      const rFace = s0.facing + wrapPI(s1.facing - s0.facing) * t;
      p.rig.updatePose(dt * 0.55, rx, rz, rvx, rvz, rFace, _visBallPos);
    }
  }

  private stepSimulation(dt: number): void {
    this.animTime += dt;
    if (this.passTargetTimer > 0) {
      this.passTargetTimer = Math.max(0, this.passTargetTimer - dt);
      if (this.passTargetTimer <= 0) this.passTargetPlayer = null;
    }

    // Snapshot previous physics state for smooth visual frame interpolation
    this.prevBallPos.copy(this.ballPos);
    this.prevBallQuat.copy(this.ballQuat);
    for (const p of this.players) {
      p.prevX = p.x;
      p.prevZ = p.z;
      p.prevFacing = p.facing;
    }

    // Dust particle pool
    let dustChanged = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.dustPool[i];
      if (!p.active) continue;
      dustChanged = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        _dummy.position.set(0, -10, 0);
        _dummy.scale.set(0, 0, 0);
        _dummy.updateMatrix();
        this.dustMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vy -= 4.2 * dt;
      const t = 1 - p.life / p.maxLife;
      const sc = p.scale * t;
      _dummy.position.set(p.x, Math.max(0.05, p.y), p.z);
      _dummy.scale.set(sc, sc, sc);
      _dummy.updateMatrix();
      this.dustMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (dustChanged) {
      this.dustMesh.instanceMatrix.needsUpdate = true;
    }

    this.updateCoachAnimation(dt);

    if (this.status !== 'playing') return;

    this.updateReferee(dt);

    // Goal Celebration (2.2s) -> Trainer Marniq Cutaway (3.2s) -> Slow-Mo Replay (3.0s) -> Kickoff Reset
    if (this.goalResetTimer > 0) {
      const prevTimer = this.goalResetTimer;
      this.goalResetTimer -= dt;

      // Trigger Trainer Marniq's full reaction right as the broadcast cuts to the touchline
      if (prevTimer > 6.2 && this.goalResetTimer <= 6.2 && this.coachRig) {
        this.coachRig.rig.playAction(this.coachMood === 'happy' ? 'celebrate' : 'coach_sad');
      }

      if (this.goalResetTimer <= 3.0 && this.replayPlaybackFrames.length > 20) {
        this.replayActive = true;
        const progress = THREE.MathUtils.clamp(1 - this.goalResetTimer / 3.0, 0, 1);
        this.replayIndex = Math.min(
          this.replayPlaybackFrames.length - 1,
          progress * (this.replayPlaybackFrames.length - 1)
        );
      } else {
        this.ballPos.addScaledVector(this.ballVel, dt);
        this.ballVel.multiplyScalar(Math.pow(0.25, dt));
      }

      if (this.goalResetTimer <= 0) {
        this.goalBanner = null;
        this.replayActive = false;
        const concedeTeam = this.goalCelebrationTeam === 'home' ? 'away' : 'home';
        this.goalCelebrationTeam = null;
        this.resetKickoff(concedeTeam);
        matchAudio.playWhistle(false);
        this.emitHud(true);
      }
      return;
    }

    this.elapsedSeconds += dt;
    this.idleInputTimer += dt;
    const halfTimeThreshold = this.totalMatchSeconds / 2;
    if (this.half === 1 && this.elapsedSeconds >= halfTimeThreshold) {
      this.elapsedSeconds = halfTimeThreshold;
      this.status = 'halftime';
      matchAudio.playWhistle(true);
      this.emitHud(true);
      return;
    }
    if (this.half === 2 && this.elapsedSeconds >= this.totalMatchSeconds) {
      this.elapsedSeconds = this.totalMatchSeconds;
      this.status = 'fulltime';
      matchAudio.playWhistle(true);
      this.emitHud(true);
      return;
    }

    if (this.activeChargeType !== 'none') {
      this.chargeLevel = Math.min(1, this.chargeLevel + dt * 0.88);
    }

    // Detect active ball controller (any outfielder in close ball control)
    let activeOwner: SimPlayer | null = null;
    let activeOwnerDist = Infinity;
    for (const cand of this.players) {
      if (cand.isGK || cand.touchCooldown > 0 || cand.kickAnim > 0.02) continue;
      const d = Math.hypot(cand.x - this.ballPos.x, cand.z - this.ballPos.z);
      if (d < 1.35 && this.ballPos.y < 1.35 && d < activeOwnerDist) {
        activeOwnerDist = d;
        activeOwner = cand;
      }
    }

    const distControlledToBall = Math.hypot(
      this.controlledPlayer.x - this.ballPos.x,
      this.controlledPlayer.z - this.ballPos.z
    );
    const homeHasBall =
      (distControlledToBall < 1.9 && this.ballPos.y < 1.45) ||
      (activeOwner?.team === 'home' && !activeOwner.isGK);

    if (this.tackleQueued) {
      this.tackleQueued = false;
      this.performSlidingTackle(this.controlledPlayer);
    }

    this.passCandidate =
      distControlledToBall < 2.25 && this.ballPos.y < 1.65
        ? this.findBestPassTarget(this.controlledPlayer, false)
        : null;

    // Auto-switch control when a Home teammate wins or intercepts the ball
    if (
      activeOwner &&
      activeOwner.team === 'home' &&
      !activeOwner.isGK &&
      activeOwner.touchCooldown <= 0 &&
      activeOwner.kickAnim <= 0.02 &&
      activeOwner !== this.controlledPlayer &&
      this.controlledPlayer.tackleTimer <= 0
    ) {
      this.controlledPlayer = activeOwner;
    } else if (!homeHasBall && this.lastTouchTeam === 'home' && this.ballVel.lengthSq() > 4.0) {
      const closest = this.findClosestPlayerToBall('home', false);
      if (
        closest &&
        closest.touchCooldown <= 0 &&
        closest.kickAnim <= 0.02 &&
        closest !== this.lastTouchPlayer &&
        (!this.passTargetPlayer ||
          this.passTargetTimer <= 0 ||
          closest === this.passTargetPlayer ||
          Math.hypot(closest.x - this.ballPos.x, closest.z - this.ballPos.z) < 1.25) &&
        Math.hypot(closest.x - this.ballPos.x, closest.z - this.ballPos.z) < 1.85 &&
        closest !== this.controlledPlayer
      ) {
        this.controlledPlayer = closest;
      }
    }

    this.aiDecisionTimer -= dt;
    const allowAiAction = this.aiDecisionTimer <= 0;
    if (allowAiAction) this.aiDecisionTimer = 0.58;

    this.smoothInputX = THREE.MathUtils.damp(this.smoothInputX, this.moveInput.x, 12, dt);
    this.smoothInputZ = THREE.MathUtils.damp(this.smoothInputZ, this.moveInput.z, 12, dt);

    // Predicted ball intercept location so players run into the path of moving balls
    const ballPredX = THREE.MathUtils.clamp(
      this.ballPos.x + this.ballVel.x * 0.42,
      -PITCH_HALF_X + 1.2,
      PITCH_HALF_X - 1.2
    );
    const ballPredZ = THREE.MathUtils.clamp(
      this.ballPos.z + this.ballVel.z * 0.42,
      -PITCH_HALF_Z + 1.2,
      PITCH_HALF_Z - 1.2
    );

    const homeInPossession = activeOwner
      ? activeOwner.team === 'home'
      : this.lastTouchTeam === 'home';

    const closestAway = this.findClosestPlayerToPoint('away', ballPredX, ballPredZ, false);
    const secondAway = this.findClosestPlayerToPoint('away', ballPredX, ballPredZ, false, closestAway);
    const closestHomeAi = this.findClosestPlayerToPoint('home', ballPredX, ballPredZ, false, this.controlledPlayer);
    const secondHomeAi = this.findClosestPlayerToPoint(
      'home',
      ballPredX,
      ballPredZ,
      false,
      this.controlledPlayer,
      closestHomeAi
    );
    const closestAnyHome = this.findClosestPlayerToPoint('home', ballPredX, ballPredZ, false);

    for (const p of this.players) {
      if (p.kickAnim > 0) p.kickAnim = Math.max(0, p.kickAnim - dt);
      if (p.tackleTimer > 0) p.tackleTimer = Math.max(0, p.tackleTimer - dt);
      if (p.tackleCooldown > 0) p.tackleCooldown = Math.max(0, p.tackleCooldown - dt);
      if (p.touchCooldown > 0) p.touchCooldown = Math.max(0, p.touchCooldown - dt);
      if (p.diveTimer > 0) p.diveTimer = Math.max(0, p.diveTimer - dt);

      let targetVx = 0;
      let targetVz = 0;
      const distBall = Math.hypot(p.x - this.ballPos.x, p.z - this.ballPos.z);

      if (p === this.controlledPlayer) {
        if (p.tackleTimer > 0) {
          targetVx = p.vx * 0.96;
          targetVz = p.vz * 0.96;
        } else if (
          this.idleInputTimer > 3.2 &&
          Math.abs(this.moveInput.x) < 0.04 &&
          Math.abs(this.moveInput.z) < 0.04
        ) {
          if (homeHasBall && distBall < 1.95) {
            // Smart idle attack: dribble toward goal steering around nearby defenders, pass or shoot
            let destX = PITCH_HALF_X - 2.5;
            let destZ = THREE.MathUtils.clamp(p.z * 0.45, -6.0, 6.0);
            const nearOpp = this.findNearestOpponentInfo(p.x, p.z, 'home');
            if (nearOpp.player && nearOpp.dist < 4.2 && nearOpp.player.x > p.x - 0.6) {
              const avoidSign = p.z >= nearOpp.player.z ? 1 : -1;
              destZ = THREE.MathUtils.clamp(nearOpp.player.z + avoidSign * 3.6, -PITCH_HALF_Z + 2.4, PITCH_HALF_Z - 2.4);
            }
            const dx = destX - p.x;
            const dz = destZ - p.z;
            const d = Math.hypot(dx, dz) || 1;
            const spd = p.speedBase * 0.84;
            targetVx = (dx / d) * spd;
            targetVz = (dz / d) * spd;
            if (allowAiAction && p.touchCooldown <= 0 && this.ballPos.y < 1.25) {
              if (p.x > 13.5 && Math.abs(p.z) < 12.0) {
                this.performAiShot(p);
              } else if (nearOpp.dist < 3.1) {
                const openMate = this.findBestPassTarget(p, true);
                if (openMate && openMate.x > p.x - 2.0) {
                  this.executePass(p, Math.random() < 0.25 && openMate.x > p.x + 3.5, true);
                }
              }
            }
          } else {
            // Smart idle defense: intercept predicted ball & tackle opponent carrier
            const dx = ballPredX - p.x;
            const dz = ballPredZ - p.z;
            const d = Math.hypot(dx, dz) || 1;
            const arrive = THREE.MathUtils.smoothstep(d, 0.15, 1.3);
            const spd = p.speedBase * 0.90 * arrive;
            targetVx = (dx / d) * spd;
            targetVz = (dz / d) * spd;
            if (
              activeOwner &&
              activeOwner.team === 'away' &&
              distBall < 2.25 &&
              p.tackleCooldown <= 0 &&
              allowAiAction &&
              Math.random() < 0.38
            ) {
              this.performSlidingTackle(p);
            }
          }
        } else {
          const inputMag = Math.hypot(this.smoothInputX, this.smoothInputZ);
          const ballSpeedSq = this.ballVel.x * this.ballVel.x + this.ballVel.z * this.ballVel.z;
          const isIncomingHomePass =
            !homeHasBall &&
            this.lastTouchTeam === 'home' &&
            ballSpeedSq > 1.0 &&
            ((this.passTargetTimer > 0 && p === this.passTargetPlayer) ||
              (distBall < 9.5 && p === closestAnyHome));
          if (Math.hypot(this.moveInput.x, this.moveInput.z) < 0.04 && isIncomingHomePass) {
            const tRay =
              ballSpeedSq > 0.5
                ? THREE.MathUtils.clamp(
                    ((p.x - this.ballPos.x) * this.ballVel.x +
                      (p.z - this.ballPos.z) * this.ballVel.z) /
                      ballSpeedSq,
                    0,
                    0.45
                  )
                : 0;
            const ix = THREE.MathUtils.clamp(
              this.ballPos.x + this.ballVel.x * tRay,
              -PITCH_HALF_X + 0.8,
              PITCH_HALF_X - 0.8
            );
            const iz = THREE.MathUtils.clamp(
              this.ballPos.z + this.ballVel.z * tRay,
              -PITCH_HALF_Z + 0.8,
              PITCH_HALF_Z - 0.8
            );
            const dx = ix - p.x;
            const dz = iz - p.z;
            const d = Math.hypot(dx, dz) || 1;
            const spd = Math.min(p.speedBase * 0.92, d * 3.4);
            targetVx = (dx / d) * spd;
            targetVz = (dz / d) * spd;
          } else {
            const sprinting = this.sprintHeld && p.stamina > 5 && inputMag > 0.05;
            if (sprinting) {
              p.stamina = Math.max(0, p.stamina - dt * 20);
              if (Math.random() < 0.10) this.spawnDust(p.x, 0, p.z, 1, 1.2);
            } else {
              p.stamina = Math.min(100, p.stamina + dt * 16);
            }

            const speedMult = sprinting ? 1.16 : 1.0;
            targetVx = this.smoothInputX * p.speedBase * speedMult;
            targetVz = this.smoothInputZ * p.speedBase * speedMult;
          }
        }
      } else if (p.isGK) {
        const goalX = p.team === 'home' ? -PITCH_HALF_X + 1.35 : PITCH_HALF_X - 1.35;
        const inOwnBox =
          Math.abs(this.ballPos.x - goalX) < 9.5 && Math.abs(this.ballPos.z) < 9.2;
        const comeOutSweep =
          inOwnBox &&
          (!activeOwner || activeOwner.team === p.team) &&
          this.ballPos.y < 1.85 &&
          Math.hypot(this.ballPos.x - goalX, this.ballPos.z) < 10.2;

        let destX: number;
        let desiredZ: number;
        if (comeOutSweep) {
          destX = ballPredX;
          desiredZ = ballPredZ;
        } else {
          const stepOut = THREE.MathUtils.clamp(
            (1 - Math.abs(this.ballPos.x - goalX) / 28) * 2.1,
            0.3,
            2.1
          );
          destX = p.team === 'home' ? goalX + stepOut : goalX - stepOut;
          desiredZ = THREE.MathUtils.clamp(
            this.ballPos.z * 0.40,
            -GOAL_HALF_Z + 0.55,
            GOAL_HALF_Z - 0.55
          );
        }

        const dx = destX - p.x;
        const dz = desiredZ - p.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.10) {
          const spd = Math.min(p.speedBase * (comeOutSweep ? 0.94 : 0.90), (d - 0.10) * 3.0);
          targetVx = (dx / d) * spd;
          targetVz = (dz / d) * spd;
        }

        const shotTowardMe =
          (p.team === 'home' && this.ballVel.x < -7.2 && this.ballPos.x < -14) ||
          (p.team === 'away' && this.ballVel.x > 7.2 && this.ballPos.x > 14);
        if (shotTowardMe && p.diveTimer <= 0 && distBall < 7.8) {
          p.diveTimer = 0.85;
          const rightX = -Math.cos(p.facing);
          const rightZ = Math.sin(p.facing);
          const dotRight = (this.ballPos.x - p.x) * rightX + (this.ballPos.z - p.z) * rightZ;
          p.rig.playAction(dotRight >= 0 ? 'gk_dive_right' : 'gk_dive_left');
        }

        if (distBall < 1.55 && this.ballPos.y < 1.95 && p.touchCooldown <= 0) {
          if (p.team === 'home') {
            const st = this.playerStatsMap.get(p.id);
            if (st) st.saves++;
            this.addPlayerRating(p.id, 0.25);
            this.commentary = `Wat een knappe redding van ${p.name}!`;
            matchAudio.speakCommentary(this.commentary);
          } else {
            this.commentary = `De doelman van ${this.opponent.shortName} tikt 'm weg.`;
          }
          this.executePass(p, false, true);
        }
      } else {
        // Active Outfield AI (Home teammates & Away opponents)
        const attackDir = p.team === 'home' ? 1 : -1;
        const myTeamHasBall = (p.team === 'home') === homeInPossession;
        const isBallCarrier =
          activeOwner === p ||
          (p.team === 'away' && distBall < 1.35 && !homeInPossession && p === closestAway);

        const homeU = p.homeX * attackDir;
        const ballU = this.ballPos.x * attackDir;
        const isDefender = homeU < -7;
        const isAttacker = homeU > 6;

        let destX: number;
        let destZ: number;
        let maxSpdMult = 0.82;

        if (isBallCarrier) {
          // Purposeful forward dribble with defender avoidance
          destX = attackDir * (PITCH_HALF_X - 2.4);
          destZ = THREE.MathUtils.clamp(p.z * 0.42, -5.8, 5.8);
          const nearOpp = this.findNearestOpponentInfo(p.x, p.z, p.team);
          if (nearOpp.player && nearOpp.dist < 4.5 && (nearOpp.player.x - p.x) * attackDir > -0.6) {
            const evadeSign = p.z >= nearOpp.player.z ? 1 : -1;
            destZ = THREE.MathUtils.clamp(
              nearOpp.player.z + evadeSign * 3.8,
              -PITCH_HALF_Z + 2.4,
              PITCH_HALF_Z - 2.4
            );
          }
          maxSpdMult = 0.86;

          if (allowAiAction && p.touchCooldown <= 0 && this.ballPos.y < 1.25) {
            const distGoal = Math.hypot(p.x - attackDir * PITCH_HALF_X, p.z);
            if (distGoal < 18.5 && Math.abs(p.z) < 12.5) {
              this.performAiShot(p);
            } else {
              const openMate = this.findBestPassTarget(p, true);
              const mateAhead = openMate && (openMate.x - p.x) * attackDir > 2.0;
              if (openMate && (nearOpp.dist < 3.4 || (mateAhead && Math.random() < 0.52))) {
                const isThrough = (openMate.x - p.x) * attackDir > 4.2 && Math.random() < 0.28;
                this.executePass(p, isThrough, true);
              }
            }
          }
        } else {
          // Pressing & Loose-ball interception (never turn away from a loose ball nearby!)
          const isLooseBall = !activeOwner;
          const ballSpeedSq = this.ballVel.x * this.ballVel.x + this.ballVel.z * this.ballVel.z;
          const isClosestTeamInterceptor =
            (p.team === 'away' && p === closestAway) ||
            (p.team === 'home' && p === closestAnyHome);
          const isHomeAiPresser =
            p.team === 'home' &&
            p === closestHomeAi &&
            (!homeInPossession && (distControlledToBall > 2.4 || distBall < distControlledToBall + 0.9));
          const isAwayPresser = p.team === 'away' && !myTeamHasBall && p === closestAway;
          const isPassReceiver = isLooseBall && this.passTargetTimer > 0 && p === this.passTargetPlayer;
          const isLooseNearMe =
            isLooseBall &&
            (distBall < 6.2 || (ballSpeedSq > 3.5 && distBall < 11.0)) &&
            isClosestTeamInterceptor;
          const isUrgentLoose = isLooseBall && distBall < 2.8 && Math.hypot(ballPredX - p.x, ballPredZ - p.z) < 3.2;

          if (isHomeAiPresser || isAwayPresser || isPassReceiver || isLooseNearMe || isUrgentLoose) {
            const tRay =
              ballSpeedSq > 0.5
                ? THREE.MathUtils.clamp(
                    ((p.x - this.ballPos.x) * this.ballVel.x +
                      (p.z - this.ballPos.z) * this.ballVel.z) /
                      ballSpeedSq,
                    0,
                    0.45
                  )
                : 0;
            destX = THREE.MathUtils.clamp(
              this.ballPos.x + this.ballVel.x * tRay,
              -PITCH_HALF_X + 0.8,
              PITCH_HALF_X - 0.8
            );
            destZ = THREE.MathUtils.clamp(
              this.ballPos.z + this.ballVel.z * tRay,
              -PITCH_HALF_Z + 0.8,
              PITCH_HALF_Z - 0.8
            );
            maxSpdMult = 0.94;

            if (
              !myTeamHasBall &&
              activeOwner &&
              distBall < 2.05 &&
              p.tackleCooldown <= 0 &&
              allowAiAction &&
              Math.random() < 0.28
            ) {
              this.performSlidingTackle(p);
            }
          } else if (myTeamHasBall) {
            // Active Attacking Support: advance with play and open passing lanes
            let targetU: number;
            if (isAttacker) {
              targetU = THREE.MathUtils.clamp(
                Math.max(homeU + 4.8, ballU + 3.8),
                -4.0,
                PITCH_HALF_X - 2.4
              );
            } else if (!isDefender) {
              targetU = THREE.MathUtils.clamp(
                Math.max(homeU + 3.8, ballU - 2.6),
                -11.0,
                PITCH_HALF_X - 5.5
              );
            } else {
              targetU = THREE.MathUtils.clamp(
                Math.max(homeU + 3.2, ballU - 11.5),
                -PITCH_HALF_X + 5.0,
                4.5
              );
            }
            destX = targetU * attackDir;
            destZ = THREE.MathUtils.clamp(
              p.homeZ * 0.84 + this.ballPos.z * 0.24,
              -PITCH_HALF_Z + 2.2,
              PITCH_HALF_Z - 2.2
            );

            // Prevent crowding the ball carrier — peel into open half-space/wing
            const distToBallTarget = Math.hypot(destX - this.ballPos.x, destZ - this.ballPos.z);
            if (distToBallTarget < 4.5) {
              const pushSign = destZ >= this.ballPos.z ? 1 : -1;
              destZ = THREE.MathUtils.clamp(
                this.ballPos.z + pushSign * 4.8,
                -PITCH_HALF_Z + 2.2,
                PITCH_HALF_Z - 2.2
              );
            }
            maxSpdMult = 0.84;
          } else {
            // Active Defending: cover passing lanes + goal-side defensive marking
            const isCover =
              (p.team === 'home' && p === secondHomeAi) ||
              (p.team === 'away' && p === secondAway);

            if (isCover) {
              const coverU = THREE.MathUtils.clamp(
                ballU - 3.8,
                -PITCH_HALF_X + 3.5,
                PITCH_HALF_X - 4.0
              );
              destX = coverU * attackDir;
              destZ = THREE.MathUtils.clamp(
                this.ballPos.z * 0.62,
                -PITCH_HALF_Z + 2.6,
                PITCH_HALF_Z - 2.6
              );
              maxSpdMult = p.x * attackDir > ballU ? 0.96 : 0.90;
            } else if (isDefender) {
              // Goal-side between ball/threat and own goal
              let defU = THREE.MathUtils.clamp(
                Math.min(homeU + ballU * 0.45, ballU - 2.4),
                -PITCH_HALF_X + 3.0,
                -1.2
              );
              let defZ = THREE.MathUtils.clamp(
                p.homeZ * 0.52 + this.ballPos.z * 0.48,
                -PITCH_HALF_Z + 2.4,
                PITCH_HALF_Z - 2.4
              );
              // Track nearest dangerous opponent attacker in defensive half goal-side
              for (const opp of this.players) {
                if (opp.team === p.team || opp.isGK) continue;
                const oppU = opp.x * attackDir;
                if (oppU < 2.0 && Math.abs(opp.z - p.homeZ) < 8.5) {
                  defU = THREE.MathUtils.clamp(
                    Math.min(defU, oppU - 1.7),
                    -PITCH_HALF_X + 2.8,
                    -1.2
                  );
                  defZ = THREE.MathUtils.lerp(defZ, opp.z * 0.90, 0.35);
                  break;
                }
              }
              destX = defU * attackDir;
              destZ = defZ;
              maxSpdMult = p.x * attackDir > ballU ? 0.96 : 0.86;
            } else if (!isAttacker) {
              // Compact midfield block behind/around ball
              const midU = THREE.MathUtils.clamp(
                homeU + ballU * 0.48 - 2.2,
                -PITCH_HALF_X + 6.5,
                Math.max(1.0, ballU - 1.4)
              );
              destX = midU * attackDir;
              destZ = THREE.MathUtils.clamp(
                p.homeZ * 0.64 + this.ballPos.z * 0.36,
                -PITCH_HALF_Z + 2.2,
                PITCH_HALF_Z - 2.2
              );
              maxSpdMult = 0.82;
            } else {
              // Forwards tuck in ready for counter-press / transition
              const attU = THREE.MathUtils.clamp(
                homeU * 0.50 + ballU * 0.46,
                -5.5,
                Math.min(PITCH_HALF_X - 4.0, ballU + 4.5)
              );
              destX = attU * attackDir;
              destZ = THREE.MathUtils.clamp(
                p.homeZ * 0.72 + this.ballPos.z * 0.25,
                -PITCH_HALF_Z + 2.2,
                PITCH_HALF_Z - 2.2
              );
              maxSpdMult = 0.78;
            }
          }
        }

        const dx = destX - p.x;
        const dz = destZ - p.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.14) {
          const maxSpd = p.speedBase * maxSpdMult;
          const spd = Math.min(maxSpd, (d - 0.14) * 2.7);
          targetVx = (dx / d) * spd;
          targetVz = (dz / d) * spd;
        }
      }

      p.vx = THREE.MathUtils.damp(p.vx, targetVx, p.tackleTimer > 0 ? 4.2 : 7.0, dt);
      p.vz = THREE.MathUtils.damp(p.vz, targetVz, p.tackleTimer > 0 ? 4.2 : 7.0, dt);
      p.x = THREE.MathUtils.clamp(p.x + p.vx * dt, -PITCH_HALF_X - 1.5, PITCH_HALF_X + 1.5);
      p.z = THREE.MathUtils.clamp(p.z + p.vz * dt, -PITCH_HALF_Z - 1.5, PITCH_HALF_Z + 1.5);

      const speedNow = Math.hypot(p.vx, p.vz);
      if (speedNow > 0.25 && p.tackleTimer <= 0) {
        const desiredFacing = Math.atan2(p.vx, p.vz);
        p.facing += wrapPI(desiredFacing - p.facing) * Math.min(1, dt * 9.5);
      } else if (p.isGK && p.diveTimer <= 0) {
        const lookBall = Math.atan2(this.ballPos.x - p.x, this.ballPos.z - p.z);
        p.facing += wrapPI(lookBall - p.facing) * Math.min(1, dt * 7);
      }
    }

    // Smooth velocity-based player separation with soft physical body floor to avoid clipping
    const minSep = 0.72;
    for (let i = 0; i < this.players.length; i++) {
      const a = this.players[i];
      for (let j = i + 1; j < this.players.length; j++) {
        const b = this.players[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < minSep * minSep) {
          const d = Math.sqrt(Math.max(1e-6, dSq));
          const nx = dSq > 1e-6 ? dx / d : 1;
          const nz = dSq > 1e-6 ? dz / d : 0;
          const overlap = (minSep - d) / minSep;
          const pushV = overlap * 18.0 * dt;
          a.vx -= nx * pushV;
          a.vz -= nz * pushV;
          b.vx += nx * pushV;
          b.vz += nz * pushV;
          const posNudge = d < 0.50 ? (0.50 - d) * 0.45 : (minSep - d) * Math.min(0.22, dt * 12);
          a.x -= nx * posNudge;
          a.z -= nz * posNudge;
          b.x += nx * posNudge;
          b.z += nz * posNudge;
        }
      }
    }

    // Single-owner dribble & Sliding Tackle ball win (any outfielder can cleanly intercept/dribble)
    let closestDribbler: SimPlayer | null = null;
    let closestDribbleScore = Infinity;
    for (const p of this.players) {
      if (p.isGK || p.touchCooldown > 0 || p.kickAnim > 0.02) continue;
      const d = Math.hypot(p.x - this.ballPos.x, p.z - this.ballPos.z);
      const range = p.tackleTimer > 0 ? 1.65 : 0.94;
      if (d < range && this.ballPos.y < 1.25) {
        const score = p.tackleTimer > 0 ? d * 0.72 : (p === this.lastTouchPlayer ? d * 0.88 : d);
        if (score < closestDribbleScore) {
          closestDribbleScore = score;
          closestDribbler = p;
        }
      }
    }

    if (closestDribbler) {
      const p = closestDribbler;
      this.passTargetPlayer = null;
      this.passTargetTimer = 0;
      if (p.team === 'home' && p !== this.controlledPlayer && this.controlledPlayer.tackleTimer <= 0) {
        this.controlledPlayer = p;
      }
      if (p.tackleTimer > 0) {
        const pushX = Math.sin(p.facing);
        const pushZ = Math.cos(p.facing);
        this.ballPos.x = p.x + pushX * 0.88;
        this.ballPos.z = p.z + pushZ * 0.88;
        this.ballVel.set(pushX * 7.5, 0.35, pushZ * 7.5);
        p.touchCooldown = 0.25;
        if (this.lastTouchTeam !== p.team) {
          if (p.team === 'home') {
            this.homeTackles++;
            const st = this.playerStatsMap.get(p.id);
            if (st) st.tackles++;
            this.addPlayerRating(p.id, 0.28);
            this.spawnDust(this.ballPos.x, 0, this.ballPos.z, 8, 3.4);
            this.commentary = `Zuivere tackle van ${p.name}! Bal veroverd!`;
          } else {
            this.awayTackles++;
          }
        }
        this.lastTouchTeam = p.team;
        this.lastTouchPlayer = p;
      } else {
        const pushX = Math.sin(p.facing);
        const pushZ = Math.cos(p.facing);
        const desiredBX = p.x + pushX * 0.64;
        const desiredBZ = p.z + pushZ * 0.64;
        const followT = 1 - Math.exp(-15 * dt);
        this.ballPos.x = THREE.MathUtils.lerp(this.ballPos.x, desiredBX, followT);
        this.ballPos.z = THREE.MathUtils.lerp(this.ballPos.z, desiredBZ, followT);
        this.ballVel.x = THREE.MathUtils.damp(this.ballVel.x, p.vx * 1.04, 14, dt);
        this.ballVel.z = THREE.MathUtils.damp(this.ballVel.z, p.vz * 1.04, 14, dt);

        if (this.lastTouchTeam !== p.team) {
          if (this.lastTouchPlayer) this.lastTouchPlayer.touchCooldown = 0.28;
          if (p.team === 'home') {
            this.homeTackles++;
            const st = this.playerStatsMap.get(p.id);
            if (st) st.tackles++;
            this.addPlayerRating(p.id, 0.15);
          } else {
            this.awayTackles++;
          }
        }
        this.lastTouchTeam = p.team;
        this.lastTouchPlayer = p;
      }
    }

    if (this.lastTouchTeam === 'home') this.homePossessionTicks++;
    else this.awayPossessionTicks++;

    // Ball physics
    this.ballVel.y -= 18.5 * dt;
    this.ballPos.addScaledVector(this.ballVel, dt);

    if (this.ballVel.lengthSq() > 260 && Math.random() < 0.24) {
      this.spawnDust(this.ballPos.x, this.ballPos.y, this.ballPos.z, 1, 0.8);
    }

    if (this.ballPos.y <= BALL_RADIUS) {
      this.ballPos.y = BALL_RADIUS;
      if (this.ballVel.y < -1.8) {
        this.ballVel.y = -this.ballVel.y * 0.45;
      } else {
        this.ballVel.y = 0;
      }
      this.ballVel.x *= Math.pow(0.38, dt);
      this.ballVel.z *= Math.pow(0.38, dt);
    } else {
      this.ballVel.x *= Math.pow(0.84, dt);
      this.ballVel.z *= Math.pow(0.84, dt);
    }

    // Quaternion ball rolling aligned to ground velocity (FIFAcher style)
    const groundSpeed = Math.hypot(this.ballVel.x, this.ballVel.z);
    if (groundSpeed > 0.05) {
      _rollAxis.set(this.ballVel.z / groundSpeed, 0, -this.ballVel.x / groundSpeed);
      _rollQuat.setFromAxisAngle(_rollAxis, (groundSpeed * dt) / BALL_RADIUS);
      this.ballQuat.premultiply(_rollQuat).normalize();
    }

    const inGoalMouthZ = Math.abs(this.ballPos.z) < GOAL_HALF_Z - 0.15;
    const underCrossbar = this.ballPos.y < GOAL_HEIGHT;

    for (const gx of [-PITCH_HALF_X, PITCH_HALF_X]) {
      for (const gz of [-GOAL_HALF_Z, GOAL_HALF_Z]) {
        const pd = Math.hypot(this.ballPos.x - gx, this.ballPos.z - gz);
        if (pd < BALL_RADIUS + 0.12 && this.ballPos.y < GOAL_HEIGHT + 0.1) {
          this.ballVel.x *= -0.7;
          this.ballVel.z *= -0.7;
          this.ballPos.x = gx + (gx > 0 ? -0.45 : 0.45);
          matchAudio.playPostHit();
          this.commentary = 'OP DE PAAL! Wat scheelde dat weinig!';
        }
      }
    }

    if (this.ballPos.x > PITCH_HALF_X + BALL_RADIUS * 0.4) {
      if (inGoalMouthZ && underCrossbar) {
        this.handleGoalScored('home');
      } else {
        this.ballPos.x = PITCH_HALF_X - 2.5;
        this.ballPos.z = THREE.MathUtils.clamp(this.ballPos.z, -8, 8);
        this.ballVel.set(-8.5, 2.2, (Math.random() - 0.5) * 3.5);
      }
    } else if (this.ballPos.x < -PITCH_HALF_X - BALL_RADIUS * 0.4) {
      if (inGoalMouthZ && underCrossbar) {
        this.handleGoalScored('away');
      } else {
        this.ballPos.x = -PITCH_HALF_X + 2.5;
        this.ballPos.z = THREE.MathUtils.clamp(this.ballPos.z, -8, 8);
        this.ballVel.set(8.5, 2.2, (Math.random() - 0.5) * 3.5);
      }
    }

    if (this.ballPos.z > PITCH_HALF_Z) {
      this.ballPos.z = PITCH_HALF_Z - 0.25;
      this.ballVel.z = -Math.abs(this.ballVel.z) * 0.65 - 2.0;
    } else if (this.ballPos.z < -PITCH_HALF_Z) {
      this.ballPos.z = -PITCH_HALF_Z + 0.25;
      this.ballVel.z = Math.abs(this.ballVel.z) * 0.65 + 2.0;
    }

    this.recordReplaySnapshot();
  }

  private renderVisualFrame(frameDt: number, alpha: number): void {
    const safeDt = Math.max(0.001, Math.min(frameDt, 0.05));

    if (this.replayActive && this.replayPlaybackFrames.length > 0) {
      this.applyInterpolatedReplay(this.replayIndex, safeDt);
    } else {
      _visBallPos.lerpVectors(this.prevBallPos, this.ballPos, alpha);
      this.ballMesh.position.copy(_visBallPos);
      this.ballMesh.quaternion.slerpQuaternions(this.prevBallQuat, this.ballQuat, alpha);

      for (const p of this.players) {
        const vx = THREE.MathUtils.lerp(p.prevX, p.x, alpha);
        const vz = THREE.MathUtils.lerp(p.prevZ, p.z, alpha);
        const vFace = p.prevFacing + wrapPI(p.facing - p.prevFacing) * alpha;
        const animVx = this.status !== 'playing' || this.goalResetTimer > 0 ? 0 : p.vx;
        const animVz = this.status !== 'playing' || this.goalResetTimer > 0 ? 0 : p.vz;
        p.rig.updatePose(safeDt, vx, vz, animVx, animVz, vFace, _visBallPos);
      }
    }

    if (this.referee) {
      const rx = THREE.MathUtils.lerp(this.referee.prevX, this.referee.x, alpha);
      const rz = THREE.MathUtils.lerp(this.referee.prevZ, this.referee.z, alpha);
      const rFace = this.referee.prevFacing + wrapPI(this.referee.facing - this.referee.prevFacing) * alpha;
      this.referee.rig.updatePose(safeDt, rx, rz, this.referee.vx, this.referee.vz, rFace, _visBallPos);
    }

    if (this.coachRig) {
      this.coachRig.rig.updatePose(
        safeDt,
        this.coachRig.baseX,
        this.coachRig.baseZ,
        0,
        0,
        this.coachRig.facing,
        _visBallPos
      );
    }

    if (this.controlledPlayer) {
      const cx = THREE.MathUtils.lerp(this.controlledPlayer.prevX, this.controlledPlayer.x, alpha);
      const cz = THREE.MathUtils.lerp(this.controlledPlayer.prevZ, this.controlledPlayer.z, alpha);
      this.selectionRing.position.set(cx, 0.025, cz);
      this.selectionChevron.position.set(
        cx,
        2.12 + Math.sin(this.animTime * 6.5) * 0.08,
        cz
      );
      this.selectionChevron.rotation.y = this.animTime * 2.4;
    }

    if (this.passCandidate) {
      this.passTargetRing.visible = true;
      const px = THREE.MathUtils.lerp(this.passCandidate.prevX, this.passCandidate.x, alpha);
      const pz = THREE.MathUtils.lerp(this.passCandidate.prevZ, this.passCandidate.z, alpha);
      this.passTargetRing.position.set(px, 0.025, pz);
    } else {
      this.passTargetRing.visible = false;
    }
  }

  private updateCamera(dt: number): void {
    const aspect = this.camera.aspect || 1.6;
    const isPortrait = aspect < 0.9;

    let nextPhase: 'none' | 'scorer' | 'coach' | 'replay' = 'none';

    if (this.replayActive && this.replayPlaybackFrames.length > 0) {
      nextPhase = 'replay';
      const i0 = Math.min(this.replayPlaybackFrames.length - 1, Math.max(0, Math.floor(this.replayIndex)));
      const frame = this.replayPlaybackFrames[i0] || this.replayPlaybackFrames[0];
      const goalX = this.goalCelebrationTeam === 'home' ? PITCH_HALF_X + 6.0 : -PITCH_HALF_X - 6.0;
      _camPos.set(goalX, 4.9, frame.ballZ * 0.4 + 8.6);
      _camTarget.set(frame.ballX, Math.max(0.8, frame.ballY), frame.ballZ);
    } else if (this.goalResetTimer > 3.0 && this.goalResetTimer <= 6.2 && this.coachRig) {
      nextPhase = 'coach';
      const coachProgress = THREE.MathUtils.clamp((6.2 - this.goalResetTimer) / 3.2, 0, 1);
      const dollyZ = THREE.MathUtils.lerp(4.2, 3.25, coachProgress);
      _camPos.set(this.coachRig.baseX + 1.05, 1.98, this.coachRig.baseZ + dollyZ);
      _camTarget.set(this.coachRig.baseX, 1.24, this.coachRig.baseZ);
    } else if (this.goalResetTimer > 0 && this.goalCelebrationTeam) {
      nextPhase = 'scorer';
      const goalX = this.goalCelebrationTeam === 'home' ? PITCH_HALF_X - 4.0 : -PITCH_HALF_X + 4.0;
      _camPos.set(goalX, 5.2, 9.6);
      _camTarget.set(goalX, 1.2, 0);
    } else {
      const targetX = THREE.MathUtils.clamp(_visBallPos.x * 0.72, -19, 19);
      const targetZ = THREE.MathUtils.clamp(_visBallPos.z * 0.42, -8.0, 8.0);
      const boxZoom = Math.max(0, (Math.abs(_visBallPos.x) - 16) / 14) * 0.9;

      let camHeight = isPortrait ? 16.5 : 13.5 - boxZoom * 0.75;
      let camZOffset = isPortrait ? 25.0 : 22.8 - boxZoom * 0.9;
      if (this.cameraMode === 'pro') {
        camHeight = isPortrait ? 12.6 : 9.8 - boxZoom * 0.5;
        camZOffset = isPortrait ? 18.8 : 17.2 - boxZoom * 0.7;
      } else if (this.cameraMode === 'aerial') {
        camHeight = isPortrait ? 23.0 : 20.5;
        camZOffset = isPortrait ? 32.0 : 29.5;
      }

      _camPos.set(targetX * 0.92, camHeight, camZOffset + targetZ * 0.42);
      _camTarget.set(targetX, 0.8, targetZ * 0.55);
    }

    if (nextPhase !== this.goalCutscenePhase) {
      this.goalCutscenePhase = nextPhase;
      this.camera.position.copy(_camPos);
      this.camLookPos.copy(_camTarget);
    } else {
      const posRate = nextPhase === 'coach' ? 3.5 : 4.6;
      const lookRate = nextPhase === 'coach' ? 5.0 : 6.2;
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camPos.x, posRate, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camPos.y, posRate, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camPos.z, posRate, dt);

      this.camLookPos.x = THREE.MathUtils.damp(this.camLookPos.x, _camTarget.x, lookRate, dt);
      this.camLookPos.y = THREE.MathUtils.damp(this.camLookPos.y, _camTarget.y, lookRate, dt);
      this.camLookPos.z = THREE.MathUtils.damp(this.camLookPos.z, _camTarget.z, lookRate, dt);
    }

    this.camera.lookAt(this.camLookPos);
  }

  private emitHud(force = false): void {
    const now = performance.now();
    const throttleMs = this.activeChargeType !== 'none' ? 45 : 140;
    if (!force && now - this.lastHudEmit < throttleMs) return;
    this.lastHudEmit = now;

    const totalTicks = this.homePossessionTicks + this.awayPossessionTicks;
    const homePossessionPct = Math.round((this.homePossessionTicks / Math.max(1, totalTicks)) * 100);
    const distBall = Math.hypot(
      (this.controlledPlayer?.x || 0) - this.ballPos.x,
      (this.controlledPlayer?.z || 0) - this.ballPos.z
    );
    const homeHasBall = distBall < 1.9 && this.ballPos.y < 1.45;

    const radarEntities: RadarEntity[] = this.players.map((p) => ({
      x: THREE.MathUtils.clamp(p.x / PITCH_HALF_X, -1, 1),
      z: THREE.MathUtils.clamp(p.z / PITCH_HALF_Z, -1, 1),
      team: p.team,
      isControlled: p === this.controlledPlayer,
    }));
    radarEntities.push({
      x: THREE.MathUtils.clamp(this.ballPos.x / PITCH_HALF_X, -1, 1),
      z: THREE.MathUtils.clamp(this.ballPos.z / PITCH_HALF_Z, -1, 1),
      team: 'ball',
    });

    this.onScoreboardUpdate({
      homeScore: this.homeScore,
      awayScore: this.awayScore,
      matchSeconds: Math.round(this.elapsedSeconds),
      totalMatchSeconds: this.totalMatchSeconds,
      half: this.half,
      status: this.status,
      activeCaptainId: this.captainId,
      activeCaptainName: this.getCaptainName(),
      opponentName: this.opponent.name,
      opponentShort: this.opponent.shortName,
      opponentColor: this.opponent.primaryColor,
      controlledPlayerName: this.controlledPlayer?.name || 'Elijah',
      controlledPlayerNumber: this.controlledPlayer?.number || 10,
      controlledStamina: Math.round(this.controlledPlayer?.stamina ?? 100),
      homeHasBall,
      shotCharge: this.chargeLevel,
      chargeAction: this.activeChargeType,
      chargeLob: this.activeChargeLob,
      cameraMode: this.cameraMode,
      isReplay: this.replayActive,
      coachMood: this.coachMood,
      commentary: this.commentary,
      radarEntities,
      homePossessionPct,
      homeShots: this.homeShots,
      homeShotsOnTarget: this.homeShotsOnTarget,
      homePasses: this.homePasses,
      homeTackles: this.homeTackles,
      awayShots: this.awayShots,
      awayShotsOnTarget: this.awayShotsOnTarget,
      awayPasses: this.awayPasses,
      awayTackles: this.awayTackles,
      goalBanner: this.goalBanner,
      goalEvents: this.goalEvents,
      playerStats: Array.from(this.playerStatsMap.values()),
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || !gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;
      const frameDt = Math.min(this.clock.getDelta(), 0.05);

      // Fixed 120Hz simulation accumulator decoupled from rendering (FIFAcher pattern)
      this.simAccumulator += frameDt;
      let steps = 0;
      while (this.simAccumulator >= FIXED_SIM_DT && steps < 8) {
        this.stepSimulation(FIXED_SIM_DT);
        this.simAccumulator -= FIXED_SIM_DT;
        steps++;
      }

      const alpha = this.status === 'playing'
        ? THREE.MathUtils.clamp(this.simAccumulator / FIXED_SIM_DT, 0, 1)
        : 1;
      this.renderVisualFrame(frameDt, alpha);

      this.pitchCtrl.update(frameDt);
      this.stadiumCtrl.update(frameDt);
      const contactTargets = [
        ...this.players.map((p) => p.rig),
        this.coachRig.rig,
        this.referee.rig,
      ];
      this.lightingCtrl.update(frameDt, contactTargets, _visBallPos);

      this.updateCamera(frameDt);
      this.emitHud(false);
      this.postFx.render(frameDt);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };
    this.clock.getDelta();
    this.frameId = requestAnimationFrame(tick);
  }

  private setupResizeHandling(): void {
    const handleResize = () => {
      if (this.disposed) return;
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      const aspect = w / Math.max(h, 1);
      this.camera.fov = aspect < 0.9 ? 44 : 38;
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this.renderer.setPixelRatio(
        this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5)
      );
      this.postFx.resize(w, h);
    };

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(handleResize);
      this.resizeObserver.observe(this.container);
    }
    window.addEventListener('resize', handleResize);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver?.disconnect();

    for (const p of this.players) {
      this.scene.remove(p.rig.group);
      p.rig.dispose();
    }
    this.players = [];

    if (this.coachRig) {
      this.scene.remove(this.coachRig.rig.group);
      this.coachRig.rig.dispose();
    }
    if (this.referee) {
      this.scene.remove(this.referee.rig.group);
      this.referee.rig.dispose();
    }

    this.postFx.dispose();
    this.stadiumCtrl.dispose();
    this.pitchCtrl.dispose();
    this.lightingCtrl.dispose();

    for (const item of this.disposables) {
      item.dispose();
    }
    this.disposables = [];

    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

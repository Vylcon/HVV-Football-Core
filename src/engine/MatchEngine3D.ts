import * as THREE from 'three';
import { matchAudio } from '../audio/matchAudio';
import {
  assignStartersToFormation,
  DEFAULT_FUTSAL_STARTER_IDS,
  FORMATION_COORDS,
  HOUTHALEN_CLUB,
  MATCH_MODE_PROFILES,
  MatchModeProfile,
} from '../data/houthalenSquad';
import {
  AiDifficulty,
  CameraPreset,
  DrawPreviewInfo,
  FormationId,
  GoalEvent,
  LiveScoreboardState,
  MatchHighlightToast,
  MatchMode,
  MultiplayerActionPayload,
  MultiplayerInputPayload,
  MultiplayerMatchEvent,
  MultiplayerMode,
  MultiplayerRole,
  MultiplayerSnapshot,
  OpponentTeam,
  PenaltyShootoutState,
  PenaltyShotOutcome,
  PenaltyZone,
  PlayerMatchStat,
  PlayerProfile,
  PlayStyleMode,
  RadarEntity,
  TeamTactic,
} from '../types/game';
import { AI_DIFFICULTY_CONFIGS } from '../services/coinsService';
import {
  detectGraphicsQualityTier,
  GOAL_DIMS,
  GraphicsQualityTier,
  PITCH_DIMS,
  qualityDprCap,
  wrapPI,
} from './fifacher/fifacherUtils';
import { ContactTarget, createFifacherLighting, LightingController } from './fifacher/lightingRig';
import {
  createFifacherBallMesh,
  createFifacherPitch,
  createFifacherStadium,
  PitchController,
  StadiumController,
} from './fifacher/pitchAndStadium';
import {
  AthleteSpec,
  CoachExpression,
  createFifacherAthlete,
  FifacherPlayerRig,
} from './fifacher/playerModel';
import { createFutsalArena } from './fifacher/futsalHall';
import { createFifacherPostFX, PostFxController } from './fifacher/postFxPipeline';

export interface AwayMultiplayerLineup {
  starters: PlayerProfile[];
  formation: FormationId;
  captainId: string;
  captainName: string;
}

export interface MatchEngineOptions {
  container: HTMLElement;
  starters: PlayerProfile[];
  formation: FormationId;
  captainId: string;
  opponent: OpponentTeam;
  totalMatchSeconds: number;
  difficulty?: AiDifficulty;
  matchMode?: MatchMode;
  playStyle?: PlayStyleMode;
  startPaused?: boolean;
  multiplayerRole?: MultiplayerRole | null;
  multiplayerMode?: MultiplayerMode | null;
  coopPartnerId?: string | null;
  awayLineup?: AwayMultiplayerLineup | null;
  onScoreboardUpdate: (state: LiveScoreboardState) => void;
  onSendSnapshot?: (snapshot: MultiplayerSnapshot) => void;
  onSendEvent?: (event: MultiplayerMatchEvent) => void;
  onContextLost?: () => void;
  onContextRestored?: () => void;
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
  dribbleStat: number;
  physStat: number;
  kickAnim: number;
  tackleTimer: number;
  tackleCooldown: number;
  touchCooldown: number;
  diveTimer: number;
  stumbleTimer: number;
  foulImmunityTimer: number;
  yellowCards: number;
  touchPhase: number;
  aiHoldTimer: number;
  tackleWonBall?: boolean;
  tackleHitVictim?: boolean;
  isWallPlayer?: boolean;
  wallJumpTimer?: number;
  diveVx?: number;
  diveVz?: number;
  gkSweeping?: boolean;
  rig: FifacherPlayerRig;
  nameplate: THREE.Sprite;
}

interface CoachRig {
  rig: FifacherPlayerRig;
  baseX: number;
  baseZ: number;
  x: number;
  vx: number;
  targetX: number;
  facing: number;
  lastMoodAction: CoachExpression;
  lastDrawnSpeech: string;
  lastDrawnMood: CoachExpression;
  nameplate: THREE.Sprite;
  nameGlow: THREE.Sprite;
  speechSprite: THREE.Sprite;
  speechCanvas: HTMLCanvasElement;
  speechCtx: CanvasRenderingContext2D;
  speechTex: THREE.CanvasTexture;
  cutsceneLight: THREE.PointLight;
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
const MAX_SCUFFS = 52;
const ARC_POINTS = 26;
const TRAIL_SEGMENTS = 22;
const REPLAY_BUFFER_SIZE = 320;
const FIXED_SIM_DT = 1 / 120; // FIFAcher 120Hz decoupled physics

const _camTarget = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _visBallPos = new THREE.Vector3();
const _visBallQuat = new THREE.Quaternion();
const _dummy = new THREE.Object3D();
const _rollAxis = new THREE.Vector3();
const _rollQuat = new THREE.Quaternion();
const _spinCross = new THREE.Vector3();
const _probeCam = new THREE.PerspectiveCamera();
const _projVec = new THREE.Vector3();
const _cornerBoxPt = new THREE.Vector3();
const _cornerSpotPt = new THREE.Vector3();
const _throwSpotPt = new THREE.Vector3();
const _freeKickPt = new THREE.Vector3();
const _goalKickSpotPt = new THREE.Vector3();
const _arcPos = new THREE.Vector3();
const _arcVel = new THREE.Vector3();
const _arcSpin = new THREE.Vector3();
const _arcCross = new THREE.Vector3();
const _arcColor = new THREE.Color();
const _penSpotPt = new THREE.Vector3();
const _penGoalPt = new THREE.Vector3();

// 3D Lijn-Tactiek pre-allocated raycasting & curve simulation helpers (zero GC)
const DRAW_ARC_POINTS = 28;
const DRAW_STROKE_MAX_PTS = 48;
const _raycaster = new THREE.Raycaster();
const _ndcVec = new THREE.Vector2();
const _groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BALL_RADIUS);
const _goalPlane = new THREE.Plane(new THREE.Vector3(1, 0, 0), -PITCH_HALF_X);
const _goalNormal = new THREE.Vector3(1, 0, 0);
const _rayHit = new THREE.Vector3();
const _goalHit = new THREE.Vector3();
const _drawTmpPos = new THREE.Vector3();
const _drawTmpVel = new THREE.Vector3();
const _drawTmpSpin = new THREE.Vector3();
const _drawTmpCross = new THREE.Vector3();
const _drawTmpColor = new THREE.Color();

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
  canvas.width = 420;
  canvas.height = 104;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(8, 13, 22, 0.94)';
  ctx.beginPath();
  ctx.roundRect(10, 10, 400, 84, 16);
  ctx.fill();

  ctx.save();
  ctx.shadowColor = 'rgba(244, 196, 48, 0.85)';
  ctx.shadowBlur = 14;
  ctx.strokeStyle = '#FFE066';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#F4C430';
  ctx.font = '800 18px "Barlow Condensed", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('COACH · K. HOUTHALEN VV', 210, 32);

  ctx.save();
  ctx.shadowColor = 'rgba(255, 224, 102, 0.85)';
  ctx.shadowBlur = 10;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 34px "Barlow Condensed", system-ui, sans-serif';
  ctx.fillText(label.toUpperCase(), 210, 66);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.36, 0.34, 1);
  sprite.position.set(0, 2.18, 0);
  sprite.renderOrder = 18;
  return sprite;
}

const COACH_MOOD_COLORS: Record<CoachExpression, string> = {
  neutral: '#F4C430',
  happy: '#00E07A',
  sad: '#60A5FA',
  angry: '#F43F5E',
  point: '#F4C430',
  clap: '#34D399',
  tactic: '#93C5FD',
};

const COACH_MIN_X = -12.6;
const COACH_MAX_X = -1.6;

function drawCoachSpeechBubble(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  text: string,
  mood: CoachExpression
): void {
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  if (!text.trim()) return;

  const accent = COACH_MOOD_COLORS[mood] || '#F4C430';
  const cleanText = text.trim().slice(0, 40);

  ctx.save();
  ctx.font = '800 32px "Barlow Condensed", system-ui, sans-serif';
  const measured = ctx.measureText(cleanText).width;
  const padX = 34;
  const boxW = Math.min(W - 24, Math.max(220, measured + padX * 2));
  const boxH = 74;
  const boxX = (W - boxW) * 0.5;
  const boxY = 12;

  // Drop shadow for sharp broadcast legibility
  ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 4;

  // Rounded speech bubble + bottom pointer tail
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, 20);
  ctx.fillStyle = 'rgba(9, 14, 24, 0.94)';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(W * 0.5 - 14, boxY + boxH - 2);
  ctx.lineTo(W * 0.5 + 14, boxY + boxH - 2);
  ctx.lineTo(W * 0.5, boxY + boxH + 18);
  ctx.closePath();
  ctx.fillStyle = 'rgba(9, 14, 24, 0.94)';
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, 20);
  ctx.stroke();

  // Small tail accent stroke
  ctx.beginPath();
  ctx.moveTo(W * 0.5 - 11, boxY + boxH - 1);
  ctx.lineTo(W * 0.5, boxY + boxH + 16);
  ctx.lineTo(W * 0.5 + 11, boxY + boxH - 1);
  ctx.stroke();

  // Subtle accent bar at left inside bubble
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(boxX + 12, boxY + 18, 6, boxH - 36, 3);
  ctx.fill();

  // Crisp Flemish callout text
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(cleanText, W * 0.5 + 3, boxY + boxH * 0.5 + 1, boxW - 44);
  ctx.restore();
}

function createCoachGlowSprite(): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 64, 10, 128, 64, 120);
  grad.addColorStop(0, 'rgba(255, 232, 120, 0.92)');
  grad.addColorStop(0.45, 'rgba(244, 196, 48, 0.45)');
  grad.addColorStop(1, 'rgba(244, 196, 48, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
    opacity: 0,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.1, 0.82, 1);
  sprite.position.set(0, 2.18, 0);
  sprite.renderOrder = 17;
  sprite.visible = false;
  return sprite;
}

function createPlayerNameplateSprite(
  label: string,
  number: number,
  isHome: boolean,
  accentColor: string,
  isCaptain = false
): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 360;
  canvas.height = 68;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const cleanName = label.toUpperCase().slice(0, 12);
  const numText = `${number}`;
  const numColor = isHome ? (isCaptain ? '#FDE047' : '#6EE7B7') : accentColor;

  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
  ctx.shadowBlur = 5;
  ctx.shadowOffsetY = 2;

  // Compact light text without opaque dark box for unobstructed pitch visibility
  ctx.font = '800 32px "Barlow Condensed", system-ui, sans-serif';
  const numW = ctx.measureText(numText).width;
  ctx.font = '800 36px "Barlow Condensed", system-ui, sans-serif';
  const nameW = ctx.measureText(cleanName).width;
  const gap = 12;
  const totalW = Math.min(336, numW + gap + nameW);
  const startX = (canvas.width - totalW) * 0.5;
  const centerY = 35;

  ctx.textAlign = 'left';
  ctx.font = '800 32px "Barlow Condensed", system-ui, sans-serif';
  ctx.strokeStyle = 'rgba(5, 10, 15, 0.92)';
  ctx.lineWidth = 5;
  ctx.strokeText(numText, startX, centerY + 1);
  ctx.fillStyle = numColor;
  ctx.fillText(numText, startX, centerY + 1);

  const nameX = startX + numW + gap;
  const maxNameW = Math.max(80, canvas.width - nameX - 8);
  ctx.font = '800 36px "Barlow Condensed", system-ui, sans-serif';
  ctx.strokeStyle = 'rgba(5, 10, 15, 0.94)';
  ctx.lineWidth = 6;
  ctx.strokeText(cleanName, nameX, centerY, maxNameW);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.fillText(cleanName, nameX, centerY, maxNameW);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
    opacity: 0,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.38, 1.38 * (68 / 360), 1);
  sprite.position.set(0, 2.38, 0);
  sprite.renderOrder = isHome ? 15 : 12;
  sprite.visible = false;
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
  private qualityTier: GraphicsQualityTier;
  private dynamicDprCap: number;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private clock = new THREE.Clock();
  private simAccumulator = 0;
  private frameId = 0;
  private disposed = false;
  private initialized = false;
  private initialStartPaused = false;

  // FIFAcher visual subsystems (constructed asynchronously in initialize)
  private lightingCtrl?: LightingController;
  private pitchCtrl?: PitchController;
  private stadiumCtrl?: StadiumController;
  private postFx?: PostFxController;

  // Dynamic scene refs
  private ballMesh!: THREE.Mesh;
  private ballPos = new THREE.Vector3(0, BALL_RADIUS, 0);
  private prevBallPos = new THREE.Vector3(0, BALL_RADIUS, 0);
  private ballVel = new THREE.Vector3(0, 0, 0);
  private ballSpin = new THREE.Vector3(0, 0, 0);
  private ballQuat = new THREE.Quaternion();
  private prevBallQuat = new THREE.Quaternion();
  private camLookPos = new THREE.Vector3(0, 0.8, 0);
  private lastTouchTeam: 'home' | 'away' = 'home';
  private lastTouchPlayer: SimPlayer | null = null;
  private lastTouchAction: 'pass' | 'shoot' | 'header' | 'gk_punt' | 'throw_in' | 'tackle' = 'pass';
  private prevHomeTouchPlayer: SimPlayer | null = null;

  private selectionRing!: THREE.Mesh;
  private comboAuraRing!: THREE.Mesh;
  private selectionChevron!: THREE.Mesh;
  private passTargetRing!: THREE.Mesh;
  private awaySelectionRing!: THREE.Mesh;
  private awaySelectionChevron!: THREE.Mesh;

  private dustMesh!: THREE.InstancedMesh;
  private dustPool: DustParticle[] = [];

  // AAA Visual Effects: Turf scuff marks, dynamic ball trail ribbon, private 3D set-piece trajectory arc
  private scuffMesh!: THREE.InstancedMesh;
  private scuffCursor = 0;
  private ballTrailMesh!: THREE.Mesh;
  private ballTrailPosAttr!: THREE.BufferAttribute;
  private ballTrailColorAttr!: THREE.BufferAttribute;
  private ballTrailPoints: Array<{ x: number; y: number; z: number }> = [];
  private ballTrailSampleAcc = 0;
  private cachedContactTargets: ContactTarget[] = [];
  private setPieceArcMesh!: THREE.InstancedMesh;
  private setPieceLandingRing!: THREE.Mesh;
  private kickoffCircleRing!: THREE.Mesh;
  private coopRemoteAim: { ax: number; az: number; ch: number; lb: boolean; t: 'corner' | 'freekick' } | null = null;

  // 3D Lijn-Tactiek visual helpers
  private drawArcMesh!: THREE.InstancedMesh;
  private drawStrokeMesh!: THREE.InstancedMesh;
  private drawLandingRing!: THREE.Mesh;
  private drawLockedTeammateRing!: THREE.Mesh;
  private drawCancelRing!: THREE.Mesh;
  private drawGoalReticle!: THREE.Group;

  // Simulation entities
  private players: SimPlayer[] = [];
  private controlledPlayer!: SimPlayer;
  private awayControlledPlayer!: SimPlayer;
  private passCandidate: SimPlayer | null = null;
  private awayPassCandidate: SimPlayer | null = null;
  private passTargetPlayer: SimPlayer | null = null;
  private passTargetTimer = 0;
  private coachRig!: CoachRig;
  private coachMood: CoachExpression = 'neutral';
  private coachMoodTimer = 0;
  private coachMoodPriority = 0;
  private coachCallout = '';
  private coachCalloutTimer = 0;
  private coachAmbientCooldown = 12.0;
  private coachEventCooldowns = new Map<string, number>();
  private referee!: RefereeRig;

  private starters: PlayerProfile[];
  private formation: FormationId;
  private matchMode: MatchMode = 'outdoor';
  private modeProfile: MatchModeProfile = MATCH_MODE_PROFILES.outdoor;
  private pitchHalfX = PITCH_HALF_X;
  private pitchHalfZ = PITCH_HALF_Z;
  private goalHalfZ = GOAL_HALF_Z;
  private goalHeight = GOAL_HEIGHT;
  private coachMinX = COACH_MIN_X;
  private coachMaxX = COACH_MAX_X;
  private captainId: string;
  private opponent: OpponentTeam;
  private totalMatchSeconds: number;
  private difficulty: AiDifficulty = 'normal';
  private playStyle: PlayStyleMode = 'classic';
  private onScoreboardUpdate: (state: LiveScoreboardState) => void;
  private multiplayerRole: MultiplayerRole | null = null;
  private multiplayerMode: MultiplayerMode | null = null;
  private coopPartnerId: string | null = null;
  private awayLineup: AwayMultiplayerLineup | null = null;
  private onSendSnapshot?: (snapshot: MultiplayerSnapshot) => void;
  private onSendEvent?: (event: MultiplayerMatchEvent) => void;

  // Match state & broadcast presentation
  private status: 'playing' | 'paused' | 'halftime' | 'fulltime' = 'playing';
  private half: 1 | 2 = 1;
  private elapsedSeconds = 0;
  private homeScore = 0;
  private awayScore = 0;
  private goalResetTimer = 0;
  private goalCelebrationTeam: 'home' | 'away' | null = null;
  private goalScorerPlayer: SimPlayer | null = null;
  private goalCutscenePhase: 'none' | 'scorer' | 'coach' | 'replay' | 'intro' | 'penalty' = 'none';
  private forceCameraSnap = false;
  private goalBanner: GoalEvent | null = null;
  private goalEvents: GoalEvent[] = [];
  private cameraMode: CameraPreset = 'tele';
  private commentary = 'Aftrap in het Mijnstadion · Houthalen VV U12 aan de bal!';
  private initialKickoffSpoken = false;

  // 3-Pass Combo Power-Up & Gamification State
  private homePassStreak = 0;
  private comboCharged = false;
  private awaitingComboPassReceipt = false;
  private comboPasserId: string | null = null;
  private awayPassStreak = 0;
  private awayComboCharged = false;
  private awaitingAwayComboPassReceipt = false;
  private awayComboPasserId: string | null = null;
  private combosCompleted = 0;
  private tricksCompleted = 0;
  private matchCoinsEarned = 0;
  private highlightEvent: MatchHighlightToast | null = null;
  private highlightTimer = 0;
  private highlightSeq = 0;
  private trickBurstTimer = 0;
  private trickBurstPlayer: SimPlayer | null = null;
  private trickSpinRemaining = 0;

  // Goal Instant Replay Ring Buffer (120Hz sampled every 2 ticks = 60fps replay)
  private replayRing: ReplayFrame[] = [];
  private replayPlaybackFrames: ReplayFrame[] = [];
  private replayCapturePending = false;
  private replayActive = false;
  private replayIndex = 0;
  private replaySampleTick = 0;
  private replayNetRippleTriggered = false;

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

  // Controls (Home + Remote Multiplayer Away)
  private moveInput = { x: 0, z: 0 };
  private smoothInputX = 0;
  private smoothInputZ = 0;
  private sprintHeld = false;
  private activeChargeType: 'none' | 'shot' | 'pass' | 'through' | 'lob' = 'none';
  private activeChargeLob = false;
  private chargeLevel = 0;
  private tackleQueued = false;
  private pendingHeader: { action: 'shot' | 'pass' | 'through'; power: number; timer: number } | null = null;
  private pendingPass: { isThrough: boolean; isLob: boolean; power: number; timer: number } | null = null;

  private remoteMoveInput = { x: 0, z: 0 };
  private remoteSmoothInputX = 0;
  private remoteSmoothInputZ = 0;
  private remoteSprintHeld = false;
  private remoteChargeType: 'none' | 'shot' | 'pass' | 'through' | 'lob' = 'none';
  private remoteChargeLob = false;
  private remoteChargeLevel = 0;
  private remoteTackleQueued = false;
  private remotePendingHeader: { action: 'shot' | 'pass' | 'through'; power: number; timer: number } | null = null;
  private remotePendingPass: { isThrough: boolean; isLob: boolean; power: number; timer: number } | null = null;

  private snapshotSeq = 0;
  private lastSnapshotEmit = 0;
  private guestLastSeq = 0;
  private guestSynced = false;
  private guestTargetBallPos = new THREE.Vector3(0, BALL_RADIUS, 0);
  private guestTargetBallQuat = new THREE.Quaternion();
  private guestTargetPlayers: Array<{ x: number; z: number; vx: number; vz: number; f: number; st: number }> = [];
  private guestLastRecvTime = 0;
  private guestSkipSuppressUntil = 0;
  private guestChargeStartedAt = 0;
  private guestChargeAcked = false;
  private guestPenSubmittedKickIdx = -1;
  private mpSyncPhase: 'waiting_players' | 'countdown' | 'ready' = 'ready';
  private mpCountdownTimer = 0;
  private mpHostLoaded = false;
  private mpGuestLoaded = false;
  private firstHalfKickoffTeam: 'home' | 'away' = 'home';
  private kickoffTeam: 'home' | 'away' = 'home';
  private kickoffAwaitingTouch = false;
  private kickoffAiTimer = 0;

  private kickoffWhistlePending = false;
  private idleInputTimer = 0;
  private lastHudEmit = 0;
  private aiDecisionTimer = 0;
  private animTime = 0;

  // Goalkeeper Hold, Advantage Rule & Set Pieces (Throw-in, Corner, Goal Kick, Free Kick)
  private gkHolder: SimPlayer | null = null;
  private gkHoldTimer = 0;
  private advantageState: {
    fouledTeam: 'home' | 'away';
    offenderId: string;
    spotX: number;
    spotZ: number;
    timer: number;
    cardWorthy: boolean;
  } | null = null;
  private setPiece: {
    type: 'none' | 'corner' | 'throwin' | 'goalkick' | 'freekick';
    team: 'home' | 'away';
    taker: SimPlayer | null;
    spotX: number;
    spotZ: number;
    timer: number;
  } = {
    type: 'none',
    team: 'home',
    taker: null,
    spotX: 0,
    spotZ: 0,
    timer: 0,
  };
  private pendingRestart: {
    kind: 'goalkick' | 'corner' | 'throwin';
    team: 'home' | 'away';
    spotX: number;
    spotZ: number;
    timer: number;
  } | null = null;

  // Dynamic Camera Auto-Zoom, Crowd Tension, Tactics, Broadcast Intro & Penalty Shootout
  private outOfBoundsCooldown = 0;
  private dynamicZoomSmooth = 0;
  private dynamicFovSmooth = 37;
  private camLookAhead = new THREE.Vector3();
  private lastAiCarrierId: string | null = null;
  private cameraShake = 0;
  private lastShotSpeedKmh = 0;
  private lastShotTimestamp = 0;
  private guestPendingRestartKind: 'goalkick' | 'corner' | 'throwin' | null = null;
  private guestPendingRestartTeam: 'home' | 'away' | null = null;
  private perfEmaDt = 1 / 60;
  private perfSlowTimer = 0;
  private perfDegraded = false;
  private crowdTensionTimer = 0;
  private commentaryCursors = new Map<string, number>();

  private nextLine(key: string, options: string[]): string {
    if (options.length === 0) return '';
    const next = ((this.commentaryCursors.get(key) ?? -1) + 1) % options.length;
    this.commentaryCursors.set(key, next);
    return options[next];
  }

  private homeTactic: TeamTactic = 'balanced';
  private awayTactic: TeamTactic = 'balanced';
  private introTimer = 6.5;
  private introCompleted = false;
  private introArmed = false;

  // 3D Lijn-Tactiek state machine
  private drawFreezeActive = false;
  private drawFreezeReason: 'reception' | 'tackle' | 'setpiece' | 'manual' | null = null;
  private drawLobEnabled = false;
  private drawIsDrawing = false;
  private drawStrokePts: Array<{ x: number; y: number; z: number }> = [];
  private drawGoalAimPt: { x: number; y: number; z: number } | null = null;
  private drawPreview: DrawPreviewInfo | null = null;
  private drawAutoPauseCooldown = 0;
  private drawLastPossessionActorId: string | null = null;
  private drawTacticalCamBlend = 0;
  private drawSmoothCamYaw = Math.PI / 2;
  private moveBasisFwdX = 1;
  private moveBasisFwdZ = 0;
  private drawPreviewPlan: {
    active: boolean;
    kind: 'none' | 'pass' | 'shot' | 'cancel';
    vx: number;
    vy: number;
    vz: number;
    spinY: number;
    topSpin: number;
    targetTeammate: SimPlayer | null;
    landingX: number;
    landingY: number;
    landingZ: number;
    isGoalShot: boolean;
    powerPct: number;
    curvePct: number;
    isLob: boolean;
  } = {
    active: false,
    kind: 'none',
    vx: 0,
    vy: 0,
    vz: 0,
    spinY: 0,
    topSpin: 0,
    targetTeammate: null,
    landingX: 0,
    landingY: BALL_RADIUS,
    landingZ: 0,
    isGoalShot: false,
    powerPct: 0,
    curvePct: 0,
    isLob: false,
  };

  private penaltyShootout: PenaltyShootoutState | null = null;
  private penKickPlan: {
    shooter: SimPlayer | null;
    keeper: SimPlayer | null;
    shotZone: PenaltyZone | null;
    diveZone: PenaltyZone | null;
    power: number;
    phaseTimer: number;
    ballTravelTime: number;
    resolved: boolean;
    outcome: PenaltyShotOutcome;
    targetX: number;
    targetY: number;
    targetZ: number;
  } = {
    shooter: null,
    keeper: null,
    shotZone: null,
    diveZone: null,
    power: 0.78,
    phaseTimer: 0,
    ballTravelTime: 0,
    resolved: false,
    outcome: 'scored',
    targetX: 0,
    targetY: 1,
    targetZ: 0,
  };

  private disposables: Array<{ dispose: () => void }> = [];
  private resizeObserver: ResizeObserver | null = null;
  private windowResizeHandler: (() => void) | null = null;

  constructor(options: MatchEngineOptions) {
    this.container = options.container;
    this.matchMode = options.matchMode || 'outdoor';
    this.modeProfile = MATCH_MODE_PROFILES[this.matchMode];
    this.pitchHalfX = this.modeProfile.halfX;
    this.pitchHalfZ = this.modeProfile.halfZ;
    this.goalHalfZ = this.modeProfile.goalHalfZ;
    this.goalHeight = this.modeProfile.goalHeight;
    this.coachMinX = this.matchMode === 'futsal' ? -10.5 : COACH_MIN_X;
    this.coachMaxX = this.matchMode === 'futsal' ? -1.5 : COACH_MAX_X;
    this.starters = this.resolveModeStarters(options.starters);
    this.formation = this.resolveModeFormation(options.formation);
    this.captainId = options.captainId;
    this.opponent = options.opponent;
    this.totalMatchSeconds = options.totalMatchSeconds;
    this.difficulty = options.difficulty || 'normal';
    this.playStyle = options.multiplayerRole ? 'classic' : options.playStyle || 'classic';
    this.commentary =
      this.matchMode === 'futsal'
        ? 'Aftrap in Sporthal Houthalen · 5 tegen 5 met boarding op het parket!'
        : 'Aftrap in het Mijnstadion · Houthalen VV U12 aan de bal!';
    this.onScoreboardUpdate = options.onScoreboardUpdate;
    this.multiplayerRole = options.multiplayerRole || null;
    this.multiplayerMode = options.multiplayerMode || (options.multiplayerRole ? '1v1' : null);
    this.coopPartnerId = options.coopPartnerId || null;
    this.awayLineup = options.awayLineup || null;
    this.onSendSnapshot = options.onSendSnapshot;
    this.onSendEvent = options.onSendEvent;
    this.initialStartPaused = Boolean(options.startPaused);
    this.mpSyncPhase = this.multiplayerRole ? 'waiting_players' : 'ready';
    this.mpCountdownTimer = 0;
    this.mpHostLoaded = false;
    this.mpGuestLoaded = false;
    this.firstHalfKickoffTeam = Math.random() < 0.5 ? 'home' : 'away';

    this.isSoftwareGl = detectSoftwareWebGL();
    this.qualityTier = detectGraphicsQualityTier(this.isSoftwareGl);
    this.dynamicDprCap = qualityDprCap(this.qualityTier);
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, this.dynamicDprCap)
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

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
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.postFx?.forceDirectFallback?.();
      options.onContextRestored?.();
    });

    this.scene = new THREE.Scene();

    const aspect = w / Math.max(h, 1);
    const fov = aspect < 0.9 ? 43 : 37;
    this.dynamicFovSmooth = fov;
    this.camera = new THREE.PerspectiveCamera(fov, aspect, 0.4, 650);
    if (this.matchMode === 'futsal') {
      this.camera.position.set(0, aspect < 0.9 ? 10.6 : 8.2, aspect < 0.9 ? 16.5 : 13.8);
    } else {
      this.camera.position.set(0, aspect < 0.9 ? 14.0 : 10.6, aspect < 0.9 ? 21.6 : 18.2);
    }
    this.camera.lookAt(0, 0.8, 0);
  }

  private resolveModeStarters(starters: PlayerProfile[]): PlayerProfile[] {
    const teamSize = this.modeProfile.teamSize;
    if (this.matchMode === 'futsal' && starters.length > teamSize) {
      const preferred = DEFAULT_FUTSAL_STARTER_IDS.map((id) => starters.find((p) => p.id === id)).filter(
        (p): p is PlayerProfile => Boolean(p)
      );
      if (preferred.length === teamSize) return preferred;
    }
    return starters.slice(0, teamSize);
  }

  private resolveModeFormation(formation: FormationId): FormationId {
    const valid =
      this.matchMode === 'futsal'
        ? (['1-2-1', '1-2-2', '1-3-1'] as FormationId[])
        : (['1-2-3-2', '1-3-2-2', '1-2-2-3'] as FormationId[]);
    return valid.includes(formation) ? formation : valid[0];
  }

  public isInitialized(): boolean {
    return this.initialized;
  }

  public hasGuestSync(): boolean {
    return this.guestSynced;
  }

  public getMpSyncPhase(): 'waiting_players' | 'countdown' | 'ready' {
    return this.mpSyncPhase;
  }

  public markHostLoaded(): void {
    if (!this.initialized || this.disposed || this.multiplayerRole !== 'host') return;
    if (this.mpHostLoaded) return;
    this.mpHostLoaded = true;
    this.maybeStartMultiplayerCountdown();
    this.emitMultiplayerSnapshotNow();
    this.emitHud(true);
  }

  public markGuestLoaded(): void {
    if (!this.initialized || this.disposed || this.multiplayerRole !== 'host') return;
    if (this.mpGuestLoaded) return;
    this.mpGuestLoaded = true;
    this.maybeStartMultiplayerCountdown();
    this.emitMultiplayerSnapshotNow();
    this.emitHud(true);
  }

  private maybeStartMultiplayerCountdown(): void {
    if (
      this.multiplayerRole === 'host' &&
      this.mpSyncPhase === 'waiting_players' &&
      this.mpHostLoaded &&
      this.mpGuestLoaded
    ) {
      this.mpSyncPhase = 'countdown';
      this.mpCountdownTimer = 3.0;
      this.introTimer = 0;
      this.introCompleted = true;
      this.introArmed = true;
      matchAudio.playUiSelect();
    }
  }

  public getActiveChargeType(): 'none' | 'shot' | 'pass' | 'through' | 'lob' {
    return this.activeChargeType;
  }

  private yieldPaintFrame(): Promise<void> {
    return new Promise((resolve) => {
      requestAnimationFrame(() => window.setTimeout(resolve, 0));
    });
  }

  public async initialize(onProgress?: (pct: number, label: string) => void): Promise<boolean> {
    if (this.disposed) return false;
    if (this.initialized) return true;

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    if (this.matchMode === 'futsal') {
      onProgress?.(22, 'Belgische sporthal en parketvloer opbouwen...');
      await this.yieldPaintFrame();
      if (this.disposed) return false;
      const arena = createFutsalArena(
        this.scene,
        this.renderer,
        maxAniso,
        this.qualityTier,
        this.opponent.name,
        this.opponent.shortName,
        this.opponent.primaryColor
      );
      this.lightingCtrl = arena.lightingCtrl;
      this.pitchCtrl = arena.pitchCtrl;
      this.stadiumCtrl = arena.stadiumCtrl;
      onProgress?.(60, 'Boarding, lijnen en zaaldoelen plaatsen...');
      await this.yieldPaintFrame();
      if (this.disposed) return false;
    } else {
      onProgress?.(14, 'Stadionverlichting en avondlucht opbouwen...');
      await this.yieldPaintFrame();
      if (this.disposed) return false;
      this.lightingCtrl = createFifacherLighting(this.scene, this.renderer, this.qualityTier);

      onProgress?.(36, 'Kunstgras en doelnetten aanleggen...');
      await this.yieldPaintFrame();
      if (this.disposed) return false;
      this.pitchCtrl = createFifacherPitch(this.scene, maxAniso, this.qualityTier);

      onProgress?.(58, 'Mijnstadion, tribunes en publiek vullen...');
      await this.yieldPaintFrame();
      if (this.disposed) return false;
      this.stadiumCtrl = createFifacherStadium(
        this.scene,
        this.renderer,
        this.qualityTier,
        this.opponent.name,
        this.opponent.shortName,
        this.opponent.primaryColor
      );
    }
    this.postFx = createFifacherPostFX(this.renderer, this.scene, this.camera, this.qualityTier);

    onProgress?.(
      78,
      this.matchMode === 'futsal'
        ? 'Vijftallen het parket opsturen...'
        : 'Selecties van Houthalen VV U12 het veld op...'
    );
    await this.yieldPaintFrame();
    if (this.disposed) return false;
    this.buildDustParticles();
    this.buildMatchEffects();
    this.buildBall(maxAniso);
    this.buildSelectionIndicators();
    this.buildCoachMarniq();
    this.buildReferee();
    this.initPlayerStats();
    this.spawnPlayers();
    this.cachedContactTargets = [
      ...this.players.map((p) => p.rig),
      this.coachRig.rig,
      this.referee.rig,
    ];
    this.resetKickoff(this.firstHalfKickoffTeam);

    matchAudio.setMatchContext(this.opponent.name, this.getCaptainName());

    onProgress?.(92, '3D-beeld optimaliseren voor de aftrap...');
    await this.yieldPaintFrame();
    if (this.disposed) return false;
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
    this.postFx.render(0.016);

    this.initialized = true;
    this.status = this.initialStartPaused ? 'paused' : 'playing';
    this.kickoffWhistlePending = this.initialStartPaused;
    this.introTimer = 6.5;
    this.introCompleted = false;
    this.introArmed = false;
    this.setupResizeHandling();
    this.emitHud(true);

    if (!this.initialStartPaused) {
      matchAudio.startStadiumAmbience();
      matchAudio.prewarmCommentary();
    }
    this.startLoop();
    onProgress?.(100, 'Klaar voor de aftrap!');
    return true;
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

  private buildMatchEffects(): void {
    // 1. Turf Scuff Decals (sliding tackles & hard sprint direction cuts)
    const scuffGeo = new THREE.CircleGeometry(0.18, 10);
    scuffGeo.rotateX(-Math.PI / 2);
    const scuffMat = new THREE.MeshBasicMaterial({
      color: '#193416',
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    });
    this.scuffMesh = new THREE.InstancedMesh(scuffGeo, scuffMat, MAX_SCUFFS);
    this.scuffMesh.frustumCulled = false;
    for (let i = 0; i < MAX_SCUFFS; i++) {
      _dummy.position.set(0, -10, 0);
      _dummy.scale.set(0, 0, 0);
      _dummy.updateMatrix();
      this.scuffMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.scene.add(this.scuffMesh);
    this.disposables.push(scuffGeo, scuffMat);

    // 2. Dynamic Ball Speed Ribbon Trail (color-graded tip-to-tail)
    const trailVertCount = TRAIL_SEGMENTS * 2;
    const trailPositions = new Float32Array(trailVertCount * 3);
    const trailColors = new Float32Array(trailVertCount * 3);
    const trailIndices: number[] = [];
    for (let i = 0; i < TRAIL_SEGMENTS - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      trailIndices.push(a, b, c, b, d, c);
    }
    const trailGeo = new THREE.BufferGeometry();
    this.ballTrailPosAttr = new THREE.BufferAttribute(trailPositions, 3);
    this.ballTrailPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.ballTrailColorAttr = new THREE.BufferAttribute(trailColors, 3);
    this.ballTrailColorAttr.setUsage(THREE.DynamicDrawUsage);
    trailGeo.setAttribute('position', this.ballTrailPosAttr);
    trailGeo.setAttribute('color', this.ballTrailColorAttr);
    trailGeo.setIndex(trailIndices);
    const trailMat = new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
      vertexColors: true,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.ballTrailMesh = new THREE.Mesh(trailGeo, trailMat);
    this.ballTrailMesh.frustumCulled = false;
    this.ballTrailMesh.visible = false;
    this.scene.add(this.ballTrailMesh);
    this.disposables.push(trailGeo, trailMat);

    // 3. Private 3D Dotted Trajectory Arc + Pulsing Landing Ring (freekick & corner)
    const arcGeo = new THREE.SphereGeometry(0.105, 8, 6);
    const arcMat = new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
      transparent: true,
      opacity: 0.90,
      depthWrite: false,
    });
    this.setPieceArcMesh = new THREE.InstancedMesh(arcGeo, arcMat, ARC_POINTS);
    this.setPieceArcMesh.frustumCulled = false;
    this.setPieceArcMesh.visible = false;
    for (let i = 0; i < ARC_POINTS; i++) {
      _dummy.position.set(0, -10, 0);
      _dummy.scale.set(0, 0, 0);
      _dummy.updateMatrix();
      this.setPieceArcMesh.setMatrixAt(i, _dummy.matrix);
      _arcColor.set('#38BDF8');
      this.setPieceArcMesh.setColorAt(i, _arcColor);
    }
    this.scene.add(this.setPieceArcMesh);
    this.disposables.push(arcGeo, arcMat);

    const landGeo = new THREE.RingGeometry(0.46, 0.70, 32);
    const landMat = new THREE.MeshBasicMaterial({
      color: '#F4C430',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    this.setPieceLandingRing = new THREE.Mesh(landGeo, landMat);
    this.setPieceLandingRing.rotation.x = -Math.PI / 2;
    this.setPieceLandingRing.position.y = 0.036;
    this.setPieceLandingRing.visible = false;
    this.scene.add(this.setPieceLandingRing);
    this.disposables.push(landGeo, landMat);

    // 3b. Center-circle highlight ring shown while kickoff team awaits first touch
    const koRingGeo = new THREE.RingGeometry(
      this.modeProfile.centerCircleR - 0.14,
      this.modeProfile.centerCircleR + 0.12,
      64
    );
    const koRingMat = new THREE.MeshBasicMaterial({
      color: '#F4C430',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.kickoffCircleRing = new THREE.Mesh(koRingGeo, koRingMat);
    this.kickoffCircleRing.rotation.x = -Math.PI / 2;
    this.kickoffCircleRing.position.y = 0.032;
    this.kickoffCircleRing.visible = false;
    this.scene.add(this.kickoffCircleRing);
    this.disposables.push(koRingGeo, koRingMat);

    // 4. 3D Lijn-Tactiek Drawing Trajectory, Turf Stroke Ribbon, Rings & Goal Crosshair
    const drawArcGeo = new THREE.SphereGeometry(0.115, 8, 6);
    const drawArcMat = new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
    });
    this.drawArcMesh = new THREE.InstancedMesh(drawArcGeo, drawArcMat, DRAW_ARC_POINTS);
    this.drawArcMesh.frustumCulled = false;
    this.drawArcMesh.visible = false;
    for (let i = 0; i < DRAW_ARC_POINTS; i++) {
      _dummy.position.set(0, -10, 0);
      _dummy.scale.set(0, 0, 0);
      _dummy.updateMatrix();
      this.drawArcMesh.setMatrixAt(i, _dummy.matrix);
      _drawTmpColor.set('#38BDF8');
      this.drawArcMesh.setColorAt(i, _drawTmpColor);
    }
    this.scene.add(this.drawArcMesh);
    this.disposables.push(drawArcGeo, drawArcMat);

    const drawStrokeGeo = new THREE.CircleGeometry(0.16, 12);
    drawStrokeGeo.rotateX(-Math.PI / 2);
    const drawStrokeMat = new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
    this.drawStrokeMesh = new THREE.InstancedMesh(drawStrokeGeo, drawStrokeMat, DRAW_STROKE_MAX_PTS);
    this.drawStrokeMesh.frustumCulled = false;
    this.drawStrokeMesh.visible = false;
    for (let i = 0; i < DRAW_STROKE_MAX_PTS; i++) {
      _dummy.position.set(0, -10, 0);
      _dummy.scale.set(0, 0, 0);
      _dummy.updateMatrix();
      this.drawStrokeMesh.setMatrixAt(i, _dummy.matrix);
      _drawTmpColor.set('#F4C430');
      this.drawStrokeMesh.setColorAt(i, _drawTmpColor);
    }
    this.scene.add(this.drawStrokeMesh);
    this.disposables.push(drawStrokeGeo, drawStrokeMat);

    const drawLandGeo = new THREE.RingGeometry(0.48, 0.76, 32);
    const drawLandMat = new THREE.MeshBasicMaterial({
      color: '#F4C430',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.drawLandingRing = new THREE.Mesh(drawLandGeo, drawLandMat);
    this.drawLandingRing.rotation.x = -Math.PI / 2;
    this.drawLandingRing.position.y = 0.042;
    this.drawLandingRing.visible = false;
    this.scene.add(this.drawLandingRing);
    this.disposables.push(drawLandGeo, drawLandMat);

    const mateRingGeo = new THREE.RingGeometry(0.84, 1.08, 32);
    const mateRingMat = new THREE.MeshBasicMaterial({
      color: '#38BDF8',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.drawLockedTeammateRing = new THREE.Mesh(mateRingGeo, mateRingMat);
    this.drawLockedTeammateRing.rotation.x = -Math.PI / 2;
    this.drawLockedTeammateRing.position.y = 0.045;
    this.drawLockedTeammateRing.visible = false;
    this.scene.add(this.drawLockedTeammateRing);
    this.disposables.push(mateRingGeo, mateRingMat);

    const cancelGeo = new THREE.RingGeometry(1.18, 1.38, 32);
    const cancelMat = new THREE.MeshBasicMaterial({
      color: '#94A3B8',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.50,
      depthWrite: false,
    });
    this.drawCancelRing = new THREE.Mesh(cancelGeo, cancelMat);
    this.drawCancelRing.rotation.x = -Math.PI / 2;
    this.drawCancelRing.position.y = 0.038;
    this.drawCancelRing.visible = false;
    this.scene.add(this.drawCancelRing);
    this.disposables.push(cancelGeo, cancelMat);

    this.drawGoalReticle = new THREE.Group();
    const retOuterGeo = new THREE.RingGeometry(0.32, 0.44, 24);
    const retOuterMat = new THREE.MeshBasicMaterial({
      color: '#F4C430',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      depthTest: false,
    });
    const retOuter = new THREE.Mesh(retOuterGeo, retOuterMat);
    retOuter.rotation.y = Math.PI / 2;
    const retDotGeo = new THREE.CircleGeometry(0.11, 16);
    const retDotMat = new THREE.MeshBasicMaterial({
      color: '#EF4444',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.98,
      depthWrite: false,
      depthTest: false,
    });
    const retDot = new THREE.Mesh(retDotGeo, retDotMat);
    retDot.rotation.y = Math.PI / 2;
    this.drawGoalReticle.add(retOuter, retDot);
    this.drawGoalReticle.renderOrder = 22;
    this.drawGoalReticle.visible = false;
    this.scene.add(this.drawGoalReticle);
    this.disposables.push(retOuterGeo, retOuterMat, retDotGeo, retDotMat);
  }

  private spawnTurfScuff(x: number, z: number, facingAngle: number, lengthScale = 1): void {
    const idx = this.scuffCursor % MAX_SCUFFS;
    this.scuffCursor++;
    _dummy.position.set(x, 0.012, z);
    _dummy.rotation.set(0, facingAngle, 0);
    _dummy.scale.set(0.85, 1, 1.95 * lengthScale);
    _dummy.updateMatrix();
    this.scuffMesh.setMatrixAt(idx, _dummy.matrix);
    this.scuffMesh.instanceMatrix.needsUpdate = true;
    _dummy.rotation.set(0, 0, 0);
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
    const isGuestMp = this.multiplayerRole === 'guest';
    const homeColor = isGuestMp ? '#38BDF8' : '#F4C430';
    const homeEmissive = isGuestMp ? '#0284C7' : '#F59E0B';
    const awayColor = isGuestMp ? '#F4C430' : '#38BDF8';
    const awayEmissive = isGuestMp ? '#F59E0B' : '#0284C7';

    const selGeo = new THREE.RingGeometry(0.50, 0.68, 32);
    const selMat = new THREE.MeshBasicMaterial({
      color: homeColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: isGuestMp ? 0.45 : 0.90,
      depthWrite: false,
    });
    this.selectionRing = new THREE.Mesh(selGeo, selMat);
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.position.y = 0.025;
    this.scene.add(this.selectionRing);

    const auraGeo = new THREE.RingGeometry(0.74, 0.96, 36);
    const auraMat = new THREE.MeshBasicMaterial({
      color: '#F4C430',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.comboAuraRing = new THREE.Mesh(auraGeo, auraMat);
    this.comboAuraRing.rotation.x = -Math.PI / 2;
    this.comboAuraRing.position.y = 0.032;
    this.comboAuraRing.visible = false;
    this.scene.add(this.comboAuraRing);
    this.disposables.push(auraGeo, auraMat);

    const chevGeo = new THREE.ConeGeometry(0.18, 0.28, 4);
    const chevMat = new THREE.MeshStandardMaterial({
      color: homeColor,
      emissive: homeEmissive,
      emissiveIntensity: isGuestMp ? 0.35 : 0.78,
      roughness: 0.25,
    });
    this.selectionChevron = new THREE.Mesh(chevGeo, chevMat);
    this.selectionChevron.rotation.x = Math.PI;
    this.selectionChevron.position.y = 2.15;
    this.selectionChevron.visible = !isGuestMp;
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

    const awaySelGeo = new THREE.RingGeometry(0.50, 0.68, 32);
    const awaySelMat = new THREE.MeshBasicMaterial({
      color: awayColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.awaySelectionRing = new THREE.Mesh(awaySelGeo, awaySelMat);
    this.awaySelectionRing.rotation.x = -Math.PI / 2;
    this.awaySelectionRing.position.y = 0.025;
    this.awaySelectionRing.visible = this.multiplayerRole !== null;
    this.scene.add(this.awaySelectionRing);

    const awayChevGeo = new THREE.ConeGeometry(0.18, 0.28, 4);
    const awayChevMat = new THREE.MeshStandardMaterial({
      color: awayColor,
      emissive: awayEmissive,
      emissiveIntensity: 0.85,
      roughness: 0.25,
    });
    this.awaySelectionChevron = new THREE.Mesh(awayChevGeo, awayChevMat);
    this.awaySelectionChevron.rotation.x = Math.PI;
    this.awaySelectionChevron.position.y = 2.15;
    this.awaySelectionChevron.visible = this.multiplayerRole !== null;
    this.scene.add(this.awaySelectionChevron);

    this.disposables.push(
      selGeo,
      selMat,
      chevGeo,
      chevMat,
      passGeo,
      passMat,
      awaySelGeo,
      awaySelMat,
      awayChevGeo,
      awayChevMat
    );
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

    const rig = createFifacherAthlete(spec, 0x2402c0ac, this.qualityTier);
    const nameGlow = createCoachGlowSprite();
    const nameplate = createCoachNameplateSprite('Trainer Marniq');

    const speechCanvas = document.createElement('canvas');
    speechCanvas.width = 560;
    speechCanvas.height = 120;
    const speechCtx = speechCanvas.getContext('2d')!;
    const speechTex = new THREE.CanvasTexture(speechCanvas);
    speechTex.colorSpace = THREE.SRGBColorSpace;
    speechTex.minFilter = THREE.LinearFilter;
    const speechMat = new THREE.SpriteMaterial({
      map: speechTex,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
      opacity: 0,
    });
    const speechSprite = new THREE.Sprite(speechMat);
    speechSprite.scale.set(2.85, 0.61, 1);
    speechSprite.position.set(0, 2.74, 0);
    speechSprite.renderOrder = 19;
    speechSprite.visible = false;

    rig.group.add(nameGlow);
    rig.group.add(nameplate);
    rig.group.add(speechSprite);

    const baseX = this.matchMode === 'futsal' ? -6.0 : -7.2;
    const baseZ = -(this.pitchHalfZ + (this.matchMode === 'futsal' ? 1.35 : 1.45));
    rig.updatePose(0.016, baseX, baseZ, 0, 0, 0, this.ballPos);
    this.scene.add(rig.group);

    // Dedicated warm cutscene key light that follows Trainer Marniq inside his technical area
    const cutsceneLight = new THREE.PointLight('#FFE5A3', 0, 14, 1.5);
    cutsceneLight.position.set(baseX + 1.4, 3.1, baseZ + 2.8);
    cutsceneLight.castShadow = false;
    this.scene.add(cutsceneLight);

    if (nameplate.material.map) this.disposables.push(nameplate.material.map);
    this.disposables.push(nameplate.material);
    if (nameGlow.material.map) this.disposables.push(nameGlow.material.map);
    this.disposables.push(nameGlow.material);
    this.disposables.push(speechTex, speechMat);

    this.coachRig = {
      rig,
      baseX,
      baseZ,
      x: baseX,
      vx: 0,
      targetX: baseX,
      facing: 0,
      lastMoodAction: 'neutral',
      lastDrawnSpeech: '',
      lastDrawnMood: 'neutral',
      nameplate,
      nameGlow,
      speechSprite,
      speechCanvas,
      speechCtx,
      speechTex,
      cutsceneLight,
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

    const rig = createFifacherAthlete(spec, 0x240299ef, this.qualityTier);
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

    const targetX = THREE.MathUtils.clamp(this.ballPos.x * 0.72, -this.pitchHalfX + 3, this.pitchHalfX - 3);
    const targetZ = THREE.MathUtils.clamp(
      this.ballPos.z + (this.ballPos.z >= 0 ? -5.8 : 5.8),
      -this.pitchHalfZ + 2,
      this.pitchHalfZ - 2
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

  private triggerCoachReaction(
    mood: CoachExpression,
    options: {
      category: string;
      lines: string[];
      duration: number;
      priority: number;
      cooldown?: number;
      speak?: boolean;
      urgentSpeech?: boolean;
      fullAction?: boolean;
    }
  ): void {
    if (!this.coachRig) return;
    if (this.coachMoodTimer > 0 && options.priority < this.coachMoodPriority) return;

    const now = performance.now();
    const cdMs = (options.cooldown ?? 0) * 1000;
    if (cdMs > 0) {
      const last = this.coachEventCooldowns.get(options.category) ?? 0;
      if (now - last < cdMs) return;
    }
    this.coachEventCooldowns.set(options.category, now);

    const line = this.nextLine(`coach_${options.category}`, options.lines);
    this.coachMood = mood;
    this.coachMoodTimer = options.duration;
    this.coachMoodPriority = options.priority;
    this.coachCallout = line;
    this.coachCalloutTimer = Math.min(options.duration, options.priority >= 8 ? 6.2 : 3.8);

    this.coachRig.rig.setExpression?.(mood);
    this.coachRig.lastMoodAction = mood;

    if (mood === 'happy') this.coachRig.rig.playAction('celebrate');
    else if (mood === 'sad') this.coachRig.rig.playAction(options.fullAction ? 'coach_sad' : 'coach_sad_short');
    else if (mood === 'angry') this.coachRig.rig.playAction('coach_angry');
    else if (mood === 'point') this.coachRig.rig.playAction('coach_point');
    else if (mood === 'clap') this.coachRig.rig.playAction('coach_clap');
    else if (mood === 'tactic') this.coachRig.rig.playAction('coach_tactic');

    if (options.speak !== false) {
      matchAudio.speakCoachEncouragement(line, Boolean(options.urgentSpeech));
    }
  }

  private updateCoachAnimation(dt: number): void {
    if (!this.coachRig) return;
    const c = this.coachRig;
    const isGuest = this.multiplayerRole === 'guest';

    // Decay speech bubble & active mood
    if (this.coachCalloutTimer > 0) {
      this.coachCalloutTimer = Math.max(0, this.coachCalloutTimer - dt);
      if (this.coachCalloutTimer <= 0) {
        this.coachCallout = '';
      }
    }

    if (this.coachMoodTimer > 0) {
      this.coachMoodTimer = Math.max(0, this.coachMoodTimer - dt);
      if (this.coachMoodTimer <= 0) {
        this.coachMood = 'neutral';
        this.coachMoodPriority = 0;
        c.lastMoodAction = 'neutral';
        c.rig.setExpression?.('neutral');
      }
    }

    // Apply mood action & facial expression when guest receives synced coach mood from host
    if (this.coachMood !== c.lastMoodAction) {
      c.lastMoodAction = this.coachMood;
      c.rig.setExpression?.(this.coachMood);
      if (this.coachMood === 'happy') c.rig.playAction('celebrate');
      else if (this.coachMood === 'sad') c.rig.playAction(this.goalResetTimer > 0 ? 'coach_sad' : 'coach_sad_short');
      else if (this.coachMood === 'angry') c.rig.playAction('coach_angry');
      else if (this.coachMood === 'point') c.rig.playAction('coach_point');
      else if (this.coachMood === 'clap') c.rig.playAction('coach_clap');
      else if (this.coachMood === 'tactic') c.rig.playAction('coach_tactic');
    }

    // Active pacing along the full North-sideline technical area (home dugout span)
    if (!isGuest) {
      const paceWave =
        this.status === 'playing' && this.setPiece.type === 'none'
          ? Math.sin(this.animTime * 0.52) * 1.65
          : 0;
      const ballFollowX = this.ballPos.x * 0.42 + (this.matchMode === 'futsal' ? -5.6 : -6.8) + paceWave;
      c.targetX = THREE.MathUtils.clamp(ballFollowX, this.coachMinX, this.coachMaxX);

      // Stand firm & express clearly during strong reactions or halftime
      const holdPosition =
        this.status === 'halftime' ||
        this.goalResetTimer > 0 ||
        this.coachMood === 'happy' ||
        this.coachMood === 'sad' ||
        this.coachMood === 'angry';
      const dx = holdPosition ? 0 : c.targetX - c.x;
      const maxWalkSpd = 1.95;
      const desiredVx = Math.abs(dx) > 0.14 ? THREE.MathUtils.clamp(dx * 1.55, -maxWalkSpd, maxWalkSpd) : 0;
      c.vx = THREE.MathUtils.damp(c.vx, desiredVx, 5.2, dt);
      c.x = THREE.MathUtils.clamp(c.x + c.vx * dt, this.coachMinX, this.coachMaxX);
    } else {
      const dx = c.targetX - c.x;
      const desiredVx = Math.abs(dx) > 0.08 ? THREE.MathUtils.clamp(dx * 4.5, -2.5, 2.5) : 0;
      c.vx = THREE.MathUtils.damp(c.vx, desiredVx, 7.0, dt);
      c.x = THREE.MathUtils.clamp(c.x + c.vx * dt, this.coachMinX, this.coachMaxX);
    }

    // Keep cutscene light aligned with Marniq's live position in the coaching box
    c.cutsceneLight.position.set(c.x + 1.3, 3.1, c.baseZ + 2.8);

    // Orient toward the ball while gesturing, or slightly along walking path when pacing
    const ballAngle = Math.atan2(this.ballPos.x - c.x, this.ballPos.z - c.baseZ);
    const walkBias = Math.abs(c.vx) > 0.45 && this.coachMood === 'neutral' ? Math.sign(c.vx) * 0.42 : 0;
    const targetFacing = ballAngle + walkBias;
    c.facing += wrapPI(targetFacing - c.facing) * Math.min(1, dt * 5.2);

    // Contextual live Flemish sideline coaching during active play (host/solo only)
    if (
      !isGuest &&
      this.status === 'playing' &&
      this.introTimer <= 0 &&
      this.goalResetTimer <= 0 &&
      this.setPiece.type === 'none' &&
      !this.penaltyShootout?.active
    ) {
      this.coachAmbientCooldown -= dt;
      if (this.coachAmbientCooldown <= 0 && this.coachMood === 'neutral') {
        const atkDir = this.getAttackDir('home');
        const ballProgress = this.ballPos.x * atkDir;
        const homePoss = this.lastTouchTeam === 'home';
        const isFutsal = this.matchMode === 'futsal';
        if (homePoss && ballProgress > this.pitchHalfX - (isFutsal ? 9.5 : 14)) {
          this.triggerCoachReaction('point', {
            category: 'amb_attack',
            lines: isFutsal
              ? ['Schiet!', 'Snel kaatsen en afwerken!', 'Via de boarding!']
              : ['Schiet!', 'Naar doel, jongens!', 'Afwerken nu!'],
            duration: 2.6,
            priority: 2,
            cooldown: 14,
          });
        } else if (homePoss && ballProgress > -4) {
          this.triggerCoachReaction('clap', {
            category: 'amb_buildup',
            lines: isFutsal
              ? ['Gebruik de boarding!', 'Snel kaatsen!', 'Knap combinatiespel!', 'Blijven bewegen!']
              : ['Knap zo!', 'Naar de flank!', 'Goed gewerkt!', 'Blijven gaan!'],
            duration: 2.4,
            priority: 2,
            cooldown: 14,
          });
        } else if (!homePoss && ballProgress < (isFutsal ? -5 : -8)) {
          this.triggerCoachReaction('angry', {
            category: 'amb_defend',
            lines: isFutsal
              ? ['Kort houden op het parket!', 'Blokken nu!', 'Dicht erop!']
              : ['Druk zetten!', 'Scherper verdedigen!', 'Kort erop zitten!'],
            duration: 2.5,
            priority: 2,
            cooldown: 15,
          });
        } else {
          this.triggerCoachReaction('tactic', {
            category: 'amb_tactic',
            lines: isFutsal
              ? ['Snel rondspelen!', 'Ruit openhouden!', 'Eén keer raken!']
              : ['Rustig opbouwen!', 'Hou de lijnen kort!', 'Vrijlopen, jongens!'],
            duration: 3.1,
            priority: 2,
            cooldown: 16,
          });
        }
        this.coachAmbientCooldown = 16 + Math.random() * 9;
      }
    }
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
        bootSole: profile.avatar.bootSoleColor || '#0B0F14',
        bootFlash: profile.avatar.bootAccentColor || HOUTHALEN_CLUB.kitSecondary,
        gloveColor: profile.avatar.gloveColor || '#F8FAFC',
        wristbandColor: profile.avatar.wristbandColor,
        headbandColor: profile.avatar.headbandColor,
        sockStripeColor: profile.avatar.sockStripeColor,
        numFill: isGK ? '#0F172A' : '#FFFFFF',
        numStroke: isGK ? '#FFFFFF' : '#0B1018',
        sponsor: 'MIJNSTADION',
        sponsorColor: isGK ? '#0F172A' : '#FFFFFF',
      };

      const rig = createFifacherAthlete(spec, 0x24020000 + profile.number * 97, this.qualityTier);
      const nameplate = createPlayerNameplateSprite(profile.name, profile.number, true, '#00A859', isCaptain);
      rig.group.add(nameplate);
      if (nameplate.material.map) this.disposables.push(nameplate.material.map);
      this.disposables.push(nameplate.material);

      const startX = slot.x * this.pitchHalfX;
      const startZ = slot.z * this.pitchHalfZ;
      const initX = this.half === 2 ? -startX : startX;
      const initZ = this.half === 2 ? -startZ : startZ;
      const initFacing = this.getAttackDir('home') > 0 ? Math.PI / 2 : -Math.PI / 2;
      rig.updatePose(0.016, initX, initZ, 0, 0, initFacing, this.ballPos);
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
        x: initX,
        z: initZ,
        prevX: initX,
        prevZ: initZ,
        vx: 0,
        vz: 0,
        facing: initFacing,
        prevFacing: initFacing,
        stamina: 100,
        speedBase: (2.68 + ((profile.attributes.pace + bonus) / 100) * 1.12) * this.modeProfile.playerSpeedMul,
        shootStat: profile.attributes.shooting + bonus,
        passStat: profile.attributes.passing + bonus,
        defStat: profile.attributes.defending + bonus,
        dribbleStat: profile.attributes.dribbling + bonus,
        physStat: profile.attributes.physical + bonus,
        kickAnim: 0,
        tackleTimer: 0,
        tackleCooldown: 0,
        touchCooldown: 0,
        diveTimer: 0,
        stumbleTimer: 0,
        foulImmunityTimer: 0,
        yellowCards: 0,
        touchPhase: Math.random() * 0.6,
        aiHoldTimer: 0,
        rig,
        nameplate,
      };
      this.players.push(sim);
    });

    const teamSize = this.modeProfile.teamSize;
    if (this.awayLineup && this.awayLineup.starters.length >= teamSize) {
      const assignedAway = assignStartersToFormation(
        this.awayLineup.starters.slice(0, teamSize),
        this.resolveModeFormation(this.awayLineup.formation)
      );
      assignedAway.forEach(({ profile, slot, slotIndex, isGK }) => {
        const isCap = profile.id === this.awayLineup!.captainId;
        const bonus = isCap ? 4 : 2;
        const shirt = isGK ? this.opponent.gkColor : this.opponent.primaryColor;
        const spec: AthleteSpec = {
          id: `away-${profile.id}`,
          name: profile.name,
          shirtName: profile.name.toUpperCase().slice(0, 10),
          number: profile.number,
          height: 1.58 + ((profile.attributes.physical % 12) * 0.01),
          build: 0.94 + ((profile.attributes.physical % 8) * 0.012),
          skin: profile.avatar.skinTone,
          hair: profile.avatar.hairColor,
          hairStyle: profile.avatar.hairStyle,
          isGK,
          isHome: false,
          isCaptain: isCap,
          shirt,
          trim: this.opponent.secondaryColor,
          shorts: shadeDarkHex(shirt, 0.45),
          socks: shirt,
          bootUpper: profile.avatar.bootColor,
          bootSole: profile.avatar.bootSoleColor || '#0B0F14',
          bootFlash: profile.avatar.bootAccentColor || this.opponent.secondaryColor,
          gloveColor: profile.avatar.gloveColor || '#F8FAFC',
          wristbandColor: profile.avatar.wristbandColor,
          headbandColor: profile.avatar.headbandColor,
          sockStripeColor: profile.avatar.sockStripeColor,
          numFill: this.opponent.secondaryColor,
          numStroke: '#090D12',
          sponsor: this.opponent.shortName,
          sponsorColor: this.opponent.secondaryColor,
        };
        const rig = createFifacherAthlete(spec, 0x33020000 + profile.number * 131, this.qualityTier);
        const nameplate = createPlayerNameplateSprite(profile.name, profile.number, false, '#38BDF8', isCap);
        rig.group.add(nameplate);
        if (nameplate.material.map) this.disposables.push(nameplate.material.map);
        this.disposables.push(nameplate.material);

        const startX = -slot.x * this.pitchHalfX;
        const startZ = -slot.z * this.pitchHalfZ;
        const initX = this.half === 2 ? -startX : startX;
        const initZ = this.half === 2 ? -startZ : startZ;
        const initFacing = this.getAttackDir('away') > 0 ? Math.PI / 2 : -Math.PI / 2;
        rig.updatePose(0.016, initX, initZ, 0, 0, initFacing, this.ballPos);
        this.scene.add(rig.group);
        this.players.push({
          id: `away-${profile.id}`,
          profile,
          name: profile.name,
          number: profile.number,
          team: 'away',
          isGK,
          slotIndex,
          homeX: startX,
          homeZ: startZ,
          x: initX,
          z: initZ,
          prevX: initX,
          prevZ: initZ,
          vx: 0,
          vz: 0,
          facing: initFacing,
          prevFacing: initFacing,
          stamina: 100,
          speedBase: (2.68 + ((profile.attributes.pace + bonus) / 100) * 1.12) * this.modeProfile.playerSpeedMul,
          shootStat: profile.attributes.shooting + bonus,
          passStat: profile.attributes.passing + bonus,
          defStat: profile.attributes.defending + bonus,
          dribbleStat: profile.attributes.dribbling + bonus,
          physStat: profile.attributes.physical + bonus,
          kickAnim: 0,
          tackleTimer: 0,
          tackleCooldown: 0,
          touchCooldown: 0,
          diveTimer: 0,
          stumbleTimer: 0,
          foulImmunityTimer: 0,
          yellowCards: 0,
          touchPhase: Math.random() * 0.6,
          aiHoldTimer: 0,
          rig,
          nameplate,
        });
      });
    } else {
      const oppCoords = FORMATION_COORDS[this.matchMode === 'futsal' ? '1-2-1' : '1-2-3-2'];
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

        const rig = createFifacherAthlete(spec, 0x33010000 + idx * 131, this.qualityTier);
        const nameplate = createPlayerNameplateSprite(
          this.opponent.shortName,
          idx + 1,
          false,
          this.opponent.primaryColor,
          false
        );
        rig.group.add(nameplate);
        if (nameplate.material.map) this.disposables.push(nameplate.material.map);
        this.disposables.push(nameplate.material);

        const startX = -slot.x * this.pitchHalfX;
        const startZ = -slot.z * this.pitchHalfZ;
        const initX = this.half === 2 ? -startX : startX;
        const initZ = this.half === 2 ? -startZ : startZ;
        const initFacing = this.getAttackDir('away') > 0 ? Math.PI / 2 : -Math.PI / 2;
        rig.updatePose(0.016, initX, initZ, 0, 0, initFacing, this.ballPos);
        this.scene.add(rig.group);

        const scaleRating = this.opponent.rating / 80;
        const ratingBoost = Math.max(0, (this.opponent.rating - 80) * 0.016);
        const diffCfg = AI_DIFFICULTY_CONFIGS[this.difficulty];
        const gkMoveFactor = THREE.MathUtils.lerp(1, diffCfg.aiSpeedScale, 0.72);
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
          x: initX,
          z: initZ,
          prevX: initX,
          prevZ: initZ,
          vx: 0,
          vz: 0,
          facing: initFacing,
          prevFacing: initFacing,
          stamina: 100,
          speedBase:
            (2.56 + scaleRating * 0.88 + ratingBoost * 0.45) *
            (isGK ? gkMoveFactor : diffCfg.aiSpeedScale) *
            this.modeProfile.playerSpeedMul,
          shootStat: (74 * scaleRating + ratingBoost * 24) * diffCfg.aiShotScale,
          passStat: (75 * scaleRating + ratingBoost * 24) * diffCfg.aiPressScale,
          defStat: (74 * scaleRating + ratingBoost * 26) * diffCfg.aiPressScale,
          dribbleStat: (74 * scaleRating + ratingBoost * 24) * diffCfg.aiSpeedScale,
          physStat: (74 * scaleRating + ratingBoost * 25) * diffCfg.aiPressScale,
          kickAnim: 0,
          tackleTimer: 0,
          tackleCooldown: 0,
          touchCooldown: 0,
          diveTimer: 0,
          stumbleTimer: 0,
          foulImmunityTimer: 0,
          yellowCards: 0,
          touchPhase: Math.random() * 0.6,
          aiHoldTimer: 0,
          rig,
          nameplate,
        };
        this.players.push(sim);
      });
    }

    const strikerSlot = this.matchMode === 'futsal' ? 4 : 6;
    const secondarySlot = this.matchMode === 'futsal' ? 3 : 7;

    this.controlledPlayer =
      this.players.find((p) => p.team === 'home' && p.id === this.captainId && !p.isGK) ||
      this.players.find((p) => p.team === 'home' && p.slotIndex === strikerSlot) ||
      this.players[1];

    if (this.isCoop()) {
      const homeOutfield = this.players.filter((p) => p.team === 'home' && !p.isGK);
      this.awayControlledPlayer =
        (this.coopPartnerId
          ? homeOutfield.find((p) => p.id === this.coopPartnerId && p !== this.controlledPlayer)
          : undefined) ||
        homeOutfield.find((p) => p.slotIndex === secondarySlot && p !== this.controlledPlayer) ||
        homeOutfield.find((p) => p !== this.controlledPlayer) ||
        this.controlledPlayer;
    } else {
      const awayCapId = this.awayLineup ? `away-${this.awayLineup.captainId}` : '';
      this.awayControlledPlayer =
        this.players.find((p) => p.team === 'away' && p.id === awayCapId && !p.isGK) ||
        this.players.find((p) => p.team === 'away' && p.slotIndex === strikerSlot) ||
        this.players.find((p) => p.team === 'away' && !p.isGK)!;
    }
  }

  public updateLineupAndCaptain(
    starters: PlayerProfile[],
    formation: FormationId,
    captainId: string
  ): void {
    if (!this.initialized || this.disposed) return;
    this.starters = this.resolveModeStarters(starters);
    this.formation = this.resolveModeFormation(formation);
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

  private clearAllMatchActions(immediate = true): void {
    for (const p of this.players) {
      p.rig.clearAction(immediate);
    }
    this.coachRig?.rig.clearAction(immediate);
    this.coachMood = 'neutral';
    this.coachMoodTimer = 0;
    this.coachMoodPriority = 0;
    this.coachCallout = '';
    this.coachCalloutTimer = 0;
    if (this.coachRig) {
      this.coachRig.lastMoodAction = 'neutral';
      this.coachRig.rig.setExpression?.('neutral');
    }
    this.referee?.rig.clearAction(immediate);
  }

  private clearPendingCharges(): void {
    this.activeChargeType = 'none';
    this.activeChargeLob = false;
    this.chargeLevel = 0;
    this.remoteChargeType = 'none';
    this.remoteChargeLob = false;
    this.remoteChargeLevel = 0;
    this.pendingPass = null;
    this.remotePendingPass = null;
    this.pendingHeader = null;
    this.remotePendingHeader = null;
    this.guestChargeAcked = false;
  }

  private ensureDistinctCoopSeats(): void {
    if (!this.isCoop() || !this.controlledPlayer || !this.awayControlledPlayer) return;
    if (this.awayControlledPlayer === this.controlledPlayer) {
      const alt = this.findClosestPlayerToPoint(
        'home',
        this.awayControlledPlayer.x,
        this.awayControlledPlayer.z,
        false,
        this.controlledPlayer
      );
      if (alt && alt !== this.controlledPlayer) {
        this.awayControlledPlayer = alt;
      }
    }
  }

  private activateBallCarrierForTeam(carrier: SimPlayer | null | undefined): void {
    if (!carrier || carrier.isGK) return;
    if (this.multiplayerRole === null) {
      if (
        carrier.team === 'home' &&
        carrier !== this.controlledPlayer &&
        this.controlledPlayer.tackleTimer <= 0
      ) {
        this.controlledPlayer = carrier;
      }
      return;
    }
    if (this.is1v1Host()) {
      if (
        carrier.team === 'home' &&
        carrier !== this.controlledPlayer &&
        this.controlledPlayer.tackleTimer <= 0
      ) {
        this.controlledPlayer = carrier;
      } else if (
        carrier.team === 'away' &&
        carrier !== this.awayControlledPlayer &&
        this.awayControlledPlayer.tackleTimer <= 0
      ) {
        this.awayControlledPlayer = carrier;
      }
      return;
    }
    if (this.isCoop() && this.multiplayerRole === 'host' && carrier.team === 'home') {
      // Never steal control if either Host or Guest already controls the ball carrier
      if (carrier === this.controlledPlayer || carrier === this.awayControlledPlayer) {
        return;
      }
      const dLocal = Math.hypot(
        this.controlledPlayer.x - carrier.x,
        this.controlledPlayer.z - carrier.z
      );
      const dRemote = Math.hypot(
        this.awayControlledPlayer.x - carrier.x,
        this.awayControlledPlayer.z - carrier.z
      );
      if (dRemote < dLocal && this.awayControlledPlayer.tackleTimer <= 0) {
        this.awayControlledPlayer = carrier;
      } else if (this.controlledPlayer.tackleTimer <= 0) {
        this.controlledPlayer = carrier;
      } else if (this.awayControlledPlayer.tackleTimer <= 0) {
        this.awayControlledPlayer = carrier;
      }
      this.ensureDistinctCoopSeats();
    }
  }

  private resetKickoff(kickoffTeam: 'home' | 'away'): void {
    this.clearAllMatchActions(true);
    this.ballPos.set(0, BALL_RADIUS, 0);
    this.prevBallPos.copy(this.ballPos);
    this.ballVel.set(0, 0, 0);
    this.ballSpin.set(0, 0, 0);
    this.ballQuat.identity();
    this.prevBallQuat.identity();
    this.ballMesh.position.copy(this.ballPos);
    this.ballMesh.quaternion.copy(this.ballQuat);
    this.passTargetPlayer = null;
    this.passTargetTimer = 0;
    this.clearPendingCharges();
    this.pendingRestart = null;
    this.guestPenSubmittedKickIdx = -1;
    this.goalCutscenePhase = 'none';
    this.forceCameraSnap = true;
    this.gkHolder = null;
    this.gkHoldTimer = 0;
    this.advantageState = null;
    this.outOfBoundsCooldown = 0;
    this.setPiece = { type: 'none', team: 'home', taker: null, spotX: 0, spotZ: 0, timer: 0 };
    this.lastShotSpeedKmh = 0;
    this.lastTouchAction = 'pass';
    this.lastAiCarrierId = null;
    this.cameraShake = 0;
    this.replayRing = [];
    this.replaySampleTick = 0;
    this.replayNetRippleTriggered = false;
    this.drawFreezeActive = false;
    this.drawFreezeReason = null;
    this.drawLobEnabled = false;
    this.drawIsDrawing = false;
    this.drawStrokePts = [];
    this.drawGoalAimPt = null;
    this.drawPreview = null;
    this.drawPreviewPlan.active = false;
    this.drawAutoPauseCooldown = 0;
    this.drawLastPossessionActorId = null;
    this.drawTacticalCamBlend = 0;
    const homeAttackDir = this.getAttackDir('home');
    this.drawSmoothCamYaw = homeAttackDir > 0 ? Math.PI / 2 : -Math.PI / 2;
    this.moveBasisFwdX = homeAttackDir;
    this.moveBasisFwdZ = 0;
    this.kickoffTeam = kickoffTeam;
    this.kickoffAwaitingTouch = true;
    this.kickoffAiTimer = 0.75;
    this.lastTouchTeam = kickoffTeam;
    this.lastTouchPlayer = null;
    this.stadiumCtrl?.setExcitement(0.18);

    const minKeepOutR = this.modeProfile.centerCircleR + 0.65;
    const strikerSlot = this.matchMode === 'futsal' ? 4 : 6;
    const secondarySlot = this.matchMode === 'futsal' ? 3 : 7;
    for (const p of this.players) {
      const attackDir = this.getAttackDir(p.team);
      let tx = this.getTargetHomeX(p);
      const tz = this.getTargetHomeZ(p);
      if (attackDir > 0) tx = Math.min(-1.2, tx * 0.85);
      else tx = Math.max(1.2, tx * 0.85);
      if (p.team === kickoffTeam && p.slotIndex === strikerSlot) {
        tx = -attackDir * 1.45;
        p.x = tx;
        p.z = 0;
      } else {
        if (p.team !== kickoffTeam && Math.hypot(tx, tz) < minKeepOutR) {
          const minOwnX = Math.sqrt(Math.max(0, minKeepOutR * minKeepOutR - tz * tz));
          tx =
            attackDir > 0
              ? Math.min(tx, -Math.max(1.2, minOwnX))
              : Math.max(tx, Math.max(1.2, minOwnX));
        }
        p.x = tx;
        p.z = tz;
      }
      p.prevX = p.x;
      p.prevZ = p.z;
      p.vx = 0;
      p.vz = 0;
      p.facing = attackDir > 0 ? Math.PI / 2 : -Math.PI / 2;
      p.prevFacing = p.facing;
      p.tackleTimer = 0;
      p.touchCooldown = 0;
      p.diveTimer = 0;
      p.stumbleTimer = 0;
      p.foulImmunityTimer = 0;
      p.aiHoldTimer = 0;
      p.isWallPlayer = false;
      p.wallJumpTimer = 0;
      p.diveVx = 0;
      p.diveVz = 0;
      p.gkSweeping = false;
      p.rig.updatePose(0.016, p.x, p.z, 0, 0, p.facing, this.ballPos);
    }

    const homeOutfield = this.players.filter((p) => p.team === 'home' && !p.isGK);
    this.controlledPlayer =
      (kickoffTeam === 'home' ? homeOutfield.find((p) => p.slotIndex === strikerSlot) : undefined) ||
      homeOutfield.find((p) => p.id === this.captainId) ||
      homeOutfield.find((p) => p.slotIndex === strikerSlot) ||
      homeOutfield[0];
    if (this.isCoop()) {
      this.awayControlledPlayer =
        (this.coopPartnerId
          ? homeOutfield.find((p) => p.id === this.coopPartnerId && p !== this.controlledPlayer)
          : undefined) ||
        homeOutfield.find((p) => p.slotIndex === secondarySlot && p !== this.controlledPlayer) ||
        homeOutfield.find((p) => p !== this.controlledPlayer) ||
        this.controlledPlayer;
    } else {
      const awayOutfield = this.players.filter((p) => p.team === 'away' && !p.isGK);
      this.awayControlledPlayer =
        awayOutfield.find((p) => p.slotIndex === strikerSlot) || awayOutfield[0];
    }
    this.ensureDistinctCoopSeats();
    this.resetHomePassStreak();
    this.resetAwayPassStreak();
    this.trickBurstTimer = 0;
    this.trickBurstPlayer = null;
    this.trickSpinRemaining = 0;
    this.commentary =
      kickoffTeam === 'home'
        ? `Aftrap Houthalen VV U12 · ${this.controlledPlayer.name} brengt de bal in het spel.`
        : `Aftrap voor ${this.opponent.name}!`;
    this.ballTrailPoints = [];
    if (this.ballTrailMesh) this.ballTrailMesh.visible = false;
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

  private isBallInHeaderRange(distBall: number, player: SimPlayer = this.controlledPlayer): boolean {
    return (
      !player.isGK &&
      distBall < 3.05 &&
      this.ballPos.y >= 0.78 &&
      this.ballPos.y <= 2.95
    );
  }

  private isHeaderApproachable(distBall: number, player: SimPlayer = this.controlledPlayer): boolean {
    return (
      !player.isGK &&
      this.setPiece.type === 'none' &&
      !this.gkHolder &&
      distBall < 6.4 &&
      this.ballPos.y >= 0.72 &&
      this.ballPos.y <= 4.6
    );
  }

  private isCoop(): boolean {
    return this.multiplayerRole !== null && this.multiplayerMode === 'coop';
  }

  private is1v1Host(): boolean {
    return this.multiplayerRole === 'host' && this.multiplayerMode !== 'coop';
  }

  private getAttackDir(team: 'home' | 'away'): 1 | -1 {
    const flip = this.half === 2 ? -1 : 1;
    return ((team === 'home' ? 1 : -1) * flip) as 1 | -1;
  }

  private getTargetHomeX(p: SimPlayer): number {
    return this.half === 2 ? -p.homeX : p.homeX;
  }

  private getTargetHomeZ(p: SimPlayer): number {
    return this.half === 2 ? -p.homeZ : p.homeZ;
  }

  private getPlayerSeat(actor?: SimPlayer | null): 'local' | 'remote' | null {
    if (!actor) return null;
    if (actor === this.controlledPlayer) return 'local';
    if (this.multiplayerRole !== null && actor === this.awayControlledPlayer) return 'remote';
    return null;
  }

  private getInputForActor(actor?: SimPlayer | null): { x: number; z: number } {
    return this.getPlayerSeat(actor) === 'remote' ? this.remoteMoveInput : this.moveInput;
  }

  private getWorldMoveInput(actor?: SimPlayer | null): { x: number; z: number } {
    const raw = this.getInputForActor(actor);
    if (this.playStyle === 'draw3d' && this.getPlayerSeat(actor) !== 'remote') {
      const fwdX = this.moveBasisFwdX;
      const fwdZ = this.moveBasisFwdZ;
      const rightX = -fwdZ;
      const rightZ = fwdX;
      return {
        x: -raw.z * fwdX + raw.x * rightX,
        z: -raw.z * fwdZ + raw.x * rightZ,
      };
    }
    return raw;
  }

  private getSmoothZForActor(actor?: SimPlayer | null): number {
    return this.getPlayerSeat(actor) === 'remote' ? this.remoteSmoothInputZ : this.smoothInputZ;
  }

  private assignControlOnPass(passer: SimPlayer, receiver: SimPlayer): void {
    if (receiver.isGK) return;
    if (this.isCoop() && passer.team === 'home') {
      const receiverSeat = this.getPlayerSeat(receiver);
      if (receiverSeat !== null) {
        // Receiver is already controlled by Host or Guest; keep both seats distinct
        return;
      }
      if (this.getPlayerSeat(passer) === 'remote') {
        this.awayControlledPlayer = receiver;
      } else {
        this.controlledPlayer = receiver;
      }
      return;
    }
    if (passer.team === 'home') {
      this.controlledPlayer = receiver;
    } else if (this.is1v1Host()) {
      this.awayControlledPlayer = receiver;
    }
  }

  public setRemoteInput(input: MultiplayerInputPayload): void {
    if (!this.initialized || this.disposed) return;
    const mag = Math.hypot(input.mx, input.mz);
    this.remoteMoveInput.x = mag > 1 ? input.mx / mag : input.mx;
    this.remoteMoveInput.z = mag > 1 ? input.mz / mag : input.mz;
    this.remoteSprintHeld = Boolean(input.sp);
  }

  public handleRemoteAction(payload: MultiplayerActionPayload): void {
    if (!this.initialized || this.disposed || this.multiplayerRole !== 'host') return;
    if (payload.kind === 'set_tactic' && payload.tactic) {
      const targetTeam: 'home' | 'away' = this.isCoop() ? 'home' : 'away';
      this.applyTeamTactic(targetTeam, payload.tactic);
      return;
    }
    if (payload.kind === 'penalty_kick' && payload.penZone) {
      if (this.penaltyShootout?.active && this.penaltyShootout.kickTeam === 'away') {
        this.submitPenaltyKick(payload.penZone, payload.penPower ?? 0.78, true);
      }
      return;
    }
    if (payload.kind === 'penalty_dive' && payload.penZone) {
      if (this.penaltyShootout?.active && this.penaltyShootout.defendTeam === 'away') {
        this.submitPenaltyDive(payload.penZone, true);
      }
      return;
    }
    if (payload.kind === 'tackle') {
      if (this.status === 'playing' && this.introTimer <= 0) this.remoteTackleQueued = true;
      return;
    }
    if (payload.kind === 'skill_trick') {
      if ((this.isCoop() || this.is1v1Host()) && this.introTimer <= 0) {
        this.executeSkillTrickForSeat('remote');
      }
      return;
    }
    if (payload.kind === 'start_charge' && payload.action) {
      this.startSeatActionCharge('remote', payload.action, Boolean(payload.lob));
    } else if (payload.kind === 'set_lob') {
      if (this.remoteChargeType !== 'none') {
        this.remoteChargeLob = this.remoteChargeType === 'lob' ? true : Boolean(payload.lob);
      }
    } else if (payload.kind === 'release_charge') {
      this.releaseSeatActionCharge('remote', payload.action);
    }
  }

  public emitMultiplayerSnapshotNow(): void {
    if (!this.initialized || this.disposed) return;
    if (this.multiplayerRole === 'host' && this.onSendSnapshot) {
      this.lastSnapshotEmit = performance.now();
      this.onSendSnapshot(this.buildSnapshot());
    }
  }

  private maybeEmitHostSnapshot(): void {
    if (this.multiplayerRole !== 'host' || !this.onSendSnapshot) return;
    const nowSnap = performance.now();
    if (nowSnap - this.lastSnapshotEmit >= 40) {
      this.lastSnapshotEmit = nowSnap;
      this.onSendSnapshot(this.buildSnapshot());
    }
  }

  private buildSnapshot(): MultiplayerSnapshot {
    this.snapshotSeq++;
    const hc = Math.max(0, this.players.indexOf(this.controlledPlayer));
    const ac = Math.max(0, this.players.indexOf(this.awayControlledPlayer));
    const pc = this.awayPassCandidate ? this.players.indexOf(this.awayPassCandidate) : -1;
    const gk = this.gkHolder ? this.players.indexOf(this.gkHolder) : -1;
    const totalTicks = this.homePossessionTicks + this.awayPossessionTicks;

    let coopSetPieceAim: MultiplayerSnapshot['csa'] = null;
    if (
      this.isCoop() &&
      this.setPiece.team === 'home' &&
      (this.setPiece.type === 'corner' || this.setPiece.type === 'freekick')
    ) {
      const takerIsRemote = this.setPiece.taker === this.awayControlledPlayer;
      const aimIn = takerIsRemote ? this.remoteMoveInput : this.moveInput;
      const aimCh = takerIsRemote
        ? this.remoteChargeType !== 'none'
          ? this.remoteChargeLevel
          : 0.62
        : this.activeChargeType !== 'none'
          ? this.chargeLevel
          : 0.62;
      const aimLb = takerIsRemote
        ? this.remoteChargeLob || this.setPiece.type === 'corner'
        : this.activeChargeLob || this.setPiece.type === 'corner';
      coopSetPieceAim = {
        ax: Number(aimIn.x.toFixed(2)),
        az: Number(aimIn.z.toFixed(2)),
        ch: Number(aimCh.toFixed(2)),
        lb: aimLb,
        t: this.setPiece.type,
      };
    }

    return {
      seq: this.snapshotSeq,
      mm: this.matchMode,
      st: this.status,
      h: this.half,
      sec: Math.round(this.elapsedSeconds),
      hs: this.homeScore,
      as: this.awayScore,
      hc,
      ac,
      pc,
      gk,
      spT: this.setPiece.type,
      spTeam: this.setPiece.team,
      advTeam: this.advantageState ? this.advantageState.fouledTeam : null,
      ltTeam: this.lastTouchTeam,
      grt: Number(this.goalResetTimer.toFixed(2)),
      rc: this.remoteChargeType !== 'none',
      rcl: this.remoteChargeLob,
      rcp: Number(this.remoteChargeLevel.toFixed(2)),
      cm: this.coachMood,
      ccText: this.coachCallout || undefined,
      cx: this.coachRig ? Number(this.coachRig.x.toFixed(2)) : undefined,
      com: this.commentary,
      hp: Math.round((this.homePossessionTicks / Math.max(1, totalTicks)) * 100),
      hps: this.homePassStreak,
      cc: this.comboCharged,
      aps: this.awayPassStreak,
      acc: this.awayComboCharged,
      mc: this.matchCoinsEarned,
      bx: Number(this.ballPos.x.toFixed(3)),
      by: Number(this.ballPos.y.toFixed(3)),
      bz: Number(this.ballPos.z.toFixed(3)),
      bvx: Number(this.ballVel.x.toFixed(2)),
      bvy: Number(this.ballVel.y.toFixed(2)),
      bvz: Number(this.ballVel.z.toFixed(2)),
      bqx: Number(this.ballQuat.x.toFixed(3)),
      bqy: Number(this.ballQuat.y.toFixed(3)),
      bqz: Number(this.ballQuat.z.toFixed(3)),
      bqw: Number(this.ballQuat.w.toFixed(3)),
      ht: this.homeTactic,
      at: this.awayTactic,
      intr: Number(this.introTimer.toFixed(2)),
      csa: coopSetPieceAim,
      prK: this.pendingRestart?.kind ?? null,
      prT: this.pendingRestart?.team ?? undefined,
      lss: this.lastShotSpeedKmh || undefined,
      pen: this.penaltyShootout ? { ...this.penaltyShootout } : null,
      mpPhase: this.mpSyncPhase,
      mpCd: Math.max(0, Math.ceil(this.mpCountdownTimer)),
      mpHL: this.mpHostLoaded,
      mpGL: this.mpGuestLoaded,
      koT: this.kickoffTeam,
      koW: this.kickoffAwaitingTouch,
      pl: this.players.map((p) => ({
        x: Number(p.x.toFixed(2)),
        z: Number(p.z.toFixed(2)),
        vx: Number(p.vx.toFixed(2)),
        vz: Number(p.vz.toFixed(2)),
        f: Number(p.facing.toFixed(3)),
        st: Math.round(p.stamina),
      })),
    };
  }

  public applyMultiplayerSnapshot(snap: MultiplayerSnapshot): void {
    if (!this.initialized || this.disposed || this.multiplayerRole !== 'guest') return;
    if (snap.seq > 2 && snap.seq <= this.guestLastSeq) return;
    this.guestLastSeq = snap.seq;
    this.guestSynced = true;
    const firstSync = this.guestLastRecvTime === 0;
    this.guestLastRecvTime = performance.now();

    const prevStatus = this.status;
    const prevLastTouch = this.lastTouchTeam;
    const prevGkHolder = this.gkHolder;
    const prevSetPieceType = this.setPiece.type;
    const prevPendingKind = this.guestPendingRestartKind;
    const prevMpPhase = this.mpSyncPhase;
    const prevMpCd = Math.ceil(this.mpCountdownTimer);
    const prevMpHL = this.mpHostLoaded;
    const prevMpGL = this.mpGuestLoaded;
    const prevKoT = this.kickoffTeam;
    const prevKoW = this.kickoffAwaitingTouch;
    const prevCutscene = this.goalResetTimer > 0 || this.replayActive || this.goalBanner !== null;
    this.status = snap.st;
    this.half = snap.h;
    this.elapsedSeconds = snap.sec;
    this.homeScore = snap.hs;
    this.awayScore = snap.as;
    this.lastTouchTeam = snap.ltTeam;

    if (snap.grt <= 0) {
      this.guestSkipSuppressUntil = 0;
    }
    const suppressSkippedGoal = snap.grt > 0 && performance.now() < this.guestSkipSuppressUntil;

    if (suppressSkippedGoal) {
      this.goalResetTimer = 0;
      this.coachMood = 'neutral';
      this.coachCallout = '';
    } else {
      this.goalResetTimer = snap.grt;
      this.coachMood = snap.cm;
      this.coachCallout = typeof snap.ccText === 'string' ? snap.ccText : '';
      this.coachCalloutTimer = this.coachCallout ? 0.5 : 0;
    }
    if (this.coachRig && typeof snap.cx === 'number' && Number.isFinite(snap.cx)) {
      this.coachRig.targetX = THREE.MathUtils.clamp(snap.cx, this.coachMinX, this.coachMaxX);
    }

    this.commentary = snap.com;
    this.homePossessionTicks = snap.hp;
    this.awayPossessionTicks = Math.max(1, 100 - snap.hp);
    if (typeof snap.hps === 'number') this.homePassStreak = snap.hps;
    if (typeof snap.cc === 'boolean') this.comboCharged = snap.cc;
    if (typeof snap.aps === 'number') this.awayPassStreak = snap.aps;
    if (typeof snap.acc === 'boolean') this.awayComboCharged = snap.acc;
    if (typeof snap.mc === 'number') this.matchCoinsEarned = snap.mc;
    if (snap.ht) this.homeTactic = snap.ht;
    if (snap.at) this.awayTactic = snap.at;
    if (typeof snap.intr === 'number') {
      this.introTimer = snap.intr;
      if (snap.intr <= 0) this.introCompleted = true;
    }
    this.coopRemoteAim = this.isCoop() ? snap.csa ?? null : null;
    if (snap.pen !== undefined) {
      const prevPenActive = Boolean(this.penaltyShootout?.active);
      this.penaltyShootout = snap.pen ? { ...snap.pen } : null;
      if (this.penaltyShootout?.active) {
        if (this.penaltyShootout.kickIndex !== this.guestPenSubmittedKickIdx) {
          this.guestPenSubmittedKickIdx = -1;
        }
        const myTeam: 'home' | 'away' = this.isCoop() ? 'home' : 'away';
        const alreadySubmitted =
          this.penaltyShootout.kickIndex === this.guestPenSubmittedKickIdx;
        this.penaltyShootout.awaitingUserKick =
          !alreadySubmitted &&
          this.penaltyShootout.phase === 'aiming' &&
          this.penaltyShootout.kickTeam === myTeam;
        this.penaltyShootout.awaitingUserDive =
          !alreadySubmitted &&
          this.penaltyShootout.phase === 'aiming' &&
          this.penaltyShootout.defendTeam === myTeam;
      }
      if (!prevPenActive && this.penaltyShootout?.active) {
        this.emitHud(true);
      }
    }

    if (snap.grt <= 0 || suppressSkippedGoal) {
      this.goalBanner = null;
      this.replayActive = false;
      this.replayCapturePending = false;
      this.goalCelebrationTeam = null;
      this.goalScorerPlayer = null;
      this.goalCutscenePhase = 'none';
      if (prevCutscene) {
        this.forceCameraSnap = true;
        this.replayRing = [];
        this.replaySampleTick = 0;
        this.replayNetRippleTriggered = false;
        this.clearAllMatchActions(true);
      }
    }

    const safeBx = Number.isFinite(snap.bx)
      ? THREE.MathUtils.clamp(snap.bx, -this.pitchHalfX - 2.5, this.pitchHalfX + 2.5)
      : this.guestTargetBallPos.x;
    const safeBy = Number.isFinite(snap.by)
      ? THREE.MathUtils.clamp(snap.by, BALL_RADIUS, 24)
      : this.guestTargetBallPos.y;
    const safeBz = Number.isFinite(snap.bz)
      ? THREE.MathUtils.clamp(snap.bz, -this.pitchHalfZ - 2.5, this.pitchHalfZ + 2.5)
      : this.guestTargetBallPos.z;
    const safeBvx = Number.isFinite(snap.bvx) ? THREE.MathUtils.clamp(snap.bvx, -65, 65) : 0;
    const safeBvy = Number.isFinite(snap.bvy) ? THREE.MathUtils.clamp(snap.bvy, -45, 45) : 0;
    const safeBvz = Number.isFinite(snap.bvz) ? THREE.MathUtils.clamp(snap.bvz, -65, 65) : 0;

    if (snap.spT !== 'none') {
      this.setPiece.type = snap.spT;
      this.setPiece.team = snap.spTeam;
      this.setPiece.spotX = THREE.MathUtils.clamp(safeBx, -this.pitchHalfX - 1.5, this.pitchHalfX + 1.5);
      this.setPiece.spotZ = THREE.MathUtils.clamp(safeBz, -this.pitchHalfZ - 1.5, this.pitchHalfZ + 1.5);
    } else {
      this.setPiece.type = 'none';
    }
    if (snap.advTeam) {
      this.advantageState = {
        fouledTeam: snap.advTeam,
        offenderId: '',
        spotX: 0,
        spotZ: 0,
        timer: 1,
        cardWorthy: false,
      };
    } else {
      this.advantageState = null;
    }
    this.gkHolder = snap.gk >= 0 && this.players[snap.gk] ? this.players[snap.gk] : null;
    if (snap.hc >= 0 && this.players[snap.hc]) this.controlledPlayer = this.players[snap.hc];
    if (snap.ac >= 0 && this.players[snap.ac]) this.awayControlledPlayer = this.players[snap.ac];
    this.ensureDistinctCoopSeats();
    this.passCandidate = snap.pc >= 0 && this.players[snap.pc] ? this.players[snap.pc] : null;
    if (snap.rc && this.activeChargeType !== 'none') {
      this.guestChargeAcked = true;
      this.activeChargeLob = snap.rcl;
      this.chargeLevel = snap.rcp;
    } else if (
      !snap.rc &&
      this.activeChargeType !== 'none' &&
      (this.guestChargeAcked || performance.now() - this.guestChargeStartedAt > 420)
    ) {
      this.activeChargeType = 'none';
      this.activeChargeLob = false;
      this.chargeLevel = 0;
      this.guestChargeAcked = false;
    }

    this.guestTargetBallPos.set(safeBx, safeBy, safeBz);
    this.ballVel.set(safeBvx, safeBvy, safeBvz);
    if (
      Number.isFinite(snap.bqx) &&
      Number.isFinite(snap.bqy) &&
      Number.isFinite(snap.bqz) &&
      Number.isFinite(snap.bqw) &&
      snap.bqx * snap.bqx + snap.bqy * snap.bqy + snap.bqz * snap.bqz + snap.bqw * snap.bqw > 1e-6
    ) {
      this.guestTargetBallQuat.set(snap.bqx, snap.bqy, snap.bqz, snap.bqw).normalize();
    } else {
      this.guestTargetBallQuat.identity();
    }
    this.guestTargetPlayers = Array.isArray(snap.pl)
      ? snap.pl.map((sp, idx) => {
          const fallback = this.players[idx];
          return {
            x: Number.isFinite(sp?.x)
              ? THREE.MathUtils.clamp(sp.x, -this.pitchHalfX - 3, this.pitchHalfX + 3)
              : fallback?.x ?? 0,
            z: Number.isFinite(sp?.z)
              ? THREE.MathUtils.clamp(sp.z, -this.pitchHalfZ - 3, this.pitchHalfZ + 3)
              : fallback?.z ?? 0,
            vx: Number.isFinite(sp?.vx) ? THREE.MathUtils.clamp(sp.vx, -25, 25) : 0,
            vz: Number.isFinite(sp?.vz) ? THREE.MathUtils.clamp(sp.vz, -25, 25) : 0,
            f: Number.isFinite(sp?.f) ? sp.f : fallback?.facing ?? 0,
            st: Number.isFinite(sp?.st) ? THREE.MathUtils.clamp(sp.st, 0, 100) : 100,
          };
        })
      : [];

    if (firstSync) {
      this.ballPos.copy(this.guestTargetBallPos);
      this.prevBallPos.copy(this.guestTargetBallPos);
      this.ballQuat.copy(this.guestTargetBallQuat);
      this.prevBallQuat.copy(this.guestTargetBallQuat);
      this.guestTargetPlayers.forEach((sp, idx) => {
        const p = this.players[idx];
        if (p) {
          p.x = p.prevX = sp.x;
          p.z = p.prevZ = sp.z;
          p.vx = sp.vx;
          p.vz = sp.vz;
          p.facing = p.prevFacing = sp.f;
          p.stamina = sp.st;
        }
      });
    }

    this.guestPendingRestartKind = snap.prK ?? null;
    this.guestPendingRestartTeam = snap.prT ?? null;
    if (typeof snap.lss === 'number') this.lastShotSpeedKmh = snap.lss;
    if (snap.mpPhase) this.mpSyncPhase = snap.mpPhase;
    if (typeof snap.mpCd === 'number') this.mpCountdownTimer = snap.mpCd;
    if (typeof snap.mpHL === 'boolean') this.mpHostLoaded = snap.mpHL;
    if (typeof snap.mpGL === 'boolean') this.mpGuestLoaded = snap.mpGL;
    if (snap.koT) this.kickoffTeam = snap.koT;
    if (typeof snap.koW === 'boolean') this.kickoffAwaitingTouch = snap.koW;

    const nextMpCd = Math.ceil(this.mpCountdownTimer);
    if (this.mpSyncPhase === 'countdown' && nextMpCd !== prevMpCd && nextMpCd > 0) {
      matchAudio.playUiSelect();
    }

    const nextCutscene = this.goalResetTimer > 0 || this.replayActive;
    if (
      prevStatus !== this.status ||
      prevCutscene !== nextCutscene ||
      prevLastTouch !== this.lastTouchTeam ||
      prevGkHolder !== this.gkHolder ||
      prevSetPieceType !== this.setPiece.type ||
      prevPendingKind !== this.guestPendingRestartKind ||
      prevMpPhase !== this.mpSyncPhase ||
      prevMpCd !== nextMpCd ||
      prevMpHL !== this.mpHostLoaded ||
      prevMpGL !== this.mpGuestLoaded ||
      prevKoT !== this.kickoffTeam ||
      prevKoW !== this.kickoffAwaitingTouch ||
      firstSync
    ) {
      this.emitHud(true);
    }
  }

  public handleRemoteEvent(evt: MultiplayerMatchEvent): void {
    if (!this.initialized || this.disposed) return;
    if (evt.type === 'kick') {
      matchAudio.playKick(evt.power ?? 0.7);
    } else if (evt.type === 'whistle') {
      matchAudio.playWhistle(Boolean(evt.isLong));
    } else if (evt.type === 'post') {
      this.cameraShake = 0.18;
      matchAudio.playPostHit();
      matchAudio.playCrowdOoh();
      matchAudio.speakCommentary(
        this.nextLine('post_evt', [
          'Oh, tegen de paal! Ongelooflijk!',
          'Knak! Recht op het aluminium!',
          'Wat een pech, tegen de doelpaal!',
        ]),
        true,
        'post'
      );
    } else if (evt.type === 'catch') {
      matchAudio.playGkCatch();
    } else if (evt.type === 'action' && typeof evt.playerIdx === 'number' && evt.anim) {
      const p = this.players[evt.playerIdx];
      if (p) p.rig.playAction(evt.anim as Parameters<FifacherPlayerRig['playAction']>[0]);
    } else if (evt.type === 'goal' && evt.team) {
      const goalSign: -1 | 1 = this.getAttackDir(evt.team);
      this.pitchCtrl?.triggerGoalNetRipple(goalSign, this.ballPos.z, this.ballPos.y, 1.0);
      this.pitchCtrl?.triggerGoalCelebrationFx(
        goalSign,
        evt.team === 'home' ? '#00A859' : this.opponent.primaryColor
      );
      this.cameraShake = 0.24;
      matchAudio.playNetSwish();
      matchAudio.playGoalCelebration();
      const isMyGoal = this.isCoop() ? evt.team === 'home' : evt.team === 'away';
      matchAudio.speakCommentary(
        isMyGoal
          ? matchAudio.pickCommentaryLine(
              'goalHome',
              `Ja! Doelpunt voor ${evt.scorerName || 'Houthalen'}!`
            )
          : matchAudio.pickCommentaryLine(
              'goalAway',
              `Tegendoelpunt van ${this.opponent.shortName}!`
            ),
        true,
        evt.team === 'home' ? 'goalHome' : 'goalAway'
      );
      for (const p of this.players) {
        if (p.team === evt.team && !p.isGK) {
          p.rig.playAction('celebrate');
        }
      }
      this.goalScorerPlayer =
        this.players.find((p) => p.id === evt.scorerId) ||
        this.players.find((p) => p.team === evt.team && !p.isGK) ||
        null;
      this.goalCelebrationTeam = evt.team;
      this.goalCutscenePhase = 'none';
      this.forceCameraSnap = true;
      this.goalResetTimer = 13.0;
      this.coachMood = evt.team === 'home' ? 'happy' : 'sad';
      this.coachMoodTimer = 13.5;
      this.coachMoodPriority = 10;
      this.coachCallout =
        evt.team === 'home' ? 'Jaaa! Wat een goal!' : 'Kop op, jongens!';
      this.coachCalloutTimer = 6.5;
      this.coachRig?.rig.setExpression?.(this.coachMood);
      this.replayCapturePending = true;
      this.replayActive = false;
      this.replayIndex = 0;
      const gEvt: GoalEvent = {
        id: `g_mp_${Date.now()}`,
        minute: evt.minute || 1,
        team: evt.team,
        scorerId: evt.scorerId || '',
        scorerName: evt.scorerName || '',
        assistName: evt.assistName,
        speedKmh: evt.speedKmh,
      };
      this.goalBanner = gEvt;
      this.goalEvents = [...this.goalEvents, gEvt];
      this.emitHud(true);
    } else if (evt.type === 'highlight' && evt.label) {
      const myTeam: 'home' | 'away' =
        this.multiplayerRole === 'guest' && !this.isCoop() ? 'away' : 'home';
      if (evt.targetTeam && evt.targetTeam !== myTeam) return;
      this.showHighlightToast(evt.label, evt.sub, evt.tone || 'emerald');
      if (evt.label.includes('3x PASS COMBO')) {
        matchAudio.playComboUnlocked();
      } else if (evt.label.includes('MAGISCHE TRUUK')) {
        matchAudio.playSkillTrick();
      } else if (evt.label.includes('SUPERKNAL') || evt.label.includes('SUPERKOPBAL')) {
        matchAudio.playPowerShotBoom();
      }
      this.emitHud(true);
    } else if (evt.type === 'pause' && typeof evt.paused === 'boolean') {
      if (this.status !== 'fulltime' && this.status !== 'halftime') {
        this.status = evt.paused ? 'paused' : 'playing';
        this.emitMultiplayerSnapshotNow();
        this.emitHud(true);
      }
    } else if (evt.type === 'resume_half') {
      if (this.multiplayerRole === 'host') {
        this.resumeSecondHalf();
      }
    } else if (evt.type === 'skip_cutscene') {
      if (
        this.goalResetTimer > 0.05 ||
        this.goalBanner !== null ||
        this.replayActive ||
        this.goalCutscenePhase === 'scorer' ||
        this.goalCutscenePhase === 'coach' ||
        this.goalCutscenePhase === 'replay'
      ) {
        this.finishGoalCutsceneLocal(false);
      }
    } else if (evt.type === 'skip_intro') {
      if (this.introTimer > 0) {
        if (this.multiplayerRole === 'host') {
          this.finishIntro();
        } else {
          this.introTimer = 0;
          this.introCompleted = true;
          this.emitHud(true);
        }
      }
    } else if (evt.type === 'start_penalties') {
      if (this.multiplayerRole === 'host') {
        this.startPenaltyShootout();
      }
    } else if (evt.type === 'client_ready') {
      if (this.multiplayerRole === 'host') {
        this.markGuestLoaded();
      }
    }
  }

  public armIntro(): void {
    if (!this.initialized || this.disposed || this.introCompleted) return;
    if (this.multiplayerRole && this.mpSyncPhase !== 'ready') return;
    if (!this.introArmed) {
      this.introArmed = true;
      if (this.introTimer > 0) {
        this.introTimer = 6.5;
        if (!this.initialStartPaused || this.status === 'playing') {
          matchAudio.startStadiumAmbience();
          matchAudio.prewarmCommentary();
          const welcomeLine = matchAudio.pickCommentaryLine(
            'intro',
            `Welkom in het Mijnstadion! ${this.getCaptainName()} leidt Houthalen VV tegen ${this.opponent.name}!`
          );
          this.commentary = welcomeLine;
          matchAudio.speakCommentary(welcomeLine, true, 'intro');
        }
        this.emitHud(true);
      }
    }
  }

  public skipIntro(): void {
    if (!this.initialized || this.disposed || this.introTimer <= 0) return;
    if (this.multiplayerRole && this.mpSyncPhase !== 'ready') return;
    if (this.multiplayerRole === 'guest') {
      this.introTimer = 0;
      this.introCompleted = true;
      this.introArmed = true;
      this.onSendEvent?.({ type: 'skip_intro' });
      this.emitHud(true);
      return;
    }
    this.finishIntro();
  }

  private finishIntro(): void {
    this.introTimer = 0;
    this.introCompleted = true;
    this.introArmed = true;
    this.kickoffWhistlePending = false;
    matchAudio.startStadiumAmbience();
    matchAudio.prewarmCommentary();
    matchAudio.playWhistle(false);
    this.onSendEvent?.({ type: 'whistle', isLong: false });
    this.onSendEvent?.({ type: 'skip_intro' });
    this.commentary =
      this.kickoffTeam === 'home'
        ? `Aftrap! Houthalen VV U12 zet de bal aan het rollen tegen ${this.opponent.shortName}!`
        : `Aftrap! ${this.opponent.name} mag de wedstrijd openen tegen Houthalen VV U12!`;
    matchAudio.speakCommentary(this.commentary, false, 'kickoff');
    this.emitMultiplayerSnapshotNow();
    this.emitHud(true);
  }

  public skipGoalCutscene(): void {
    if (!this.initialized || this.disposed) return;
    if (this.introTimer > 0) {
      this.skipIntro();
      return;
    }
    if (this.goalResetTimer <= 0.05 && !this.goalBanner && !this.replayActive) return;
    if (this.multiplayerRole === 'guest') {
      this.guestSkipSuppressUntil = performance.now() + 1000;
      this.onSendEvent?.({ type: 'skip_cutscene' });
      this.finishGoalCutsceneLocal(false);
      return;
    }
    this.finishGoalCutsceneLocal(true);
  }

  private finishGoalCutsceneLocal(broadcastSkip: boolean): void {
    this.goalResetTimer = 0;
    this.goalBanner = null;
    this.replayActive = false;
    this.replayCapturePending = false;
    this.goalCutscenePhase = 'none';
    this.forceCameraSnap = true;
    this.clearAllMatchActions(true);

    if (this.multiplayerRole === 'guest') {
      this.goalCelebrationTeam = null;
      this.goalScorerPlayer = null;
      this.emitHud(true);
      return;
    }

    const concedeTeam = this.goalCelebrationTeam === 'home' ? 'away' : 'home';
    this.goalCelebrationTeam = null;
    this.goalScorerPlayer = null;
    this.resetKickoff(concedeTeam);
    matchAudio.playWhistle(false);
    if (broadcastSkip) {
      this.onSendEvent?.({ type: 'skip_cutscene' });
    }
    this.onSendEvent?.({ type: 'whistle', isLong: false });
    this.emitMultiplayerSnapshotNow();
    this.emitHud(true);
  }

  public startActionCharge(type: 'shot' | 'pass' | 'through' | 'lob', isLob = false): void {
    if (!this.initialized || this.disposed) return;
    if (this.multiplayerRole && this.mpSyncPhase !== 'ready') return;
    if (this.introTimer > 0 || this.penaltyShootout?.active) return;
    if (this.multiplayerRole === 'guest') {
      if (this.status !== 'playing' || this.goalResetTimer > 0) return;
      const myTeam: 'home' | 'away' = this.isCoop() ? 'home' : 'away';
      const actor = this.awayControlledPlayer;
      const isInteractiveSetPiece =
        (this.setPiece.type !== 'none' &&
          this.setPiece.team === myTeam &&
          (!this.isCoop() || this.gkHolder === null)) ||
        (this.gkHolder?.team === myTeam && (!this.isCoop() || this.gkHolder === actor));
      if (!isInteractiveSetPiece && type === 'pass' && actor) {
        const distBall = Math.hypot(actor.x - this.ballPos.x, actor.z - this.ballPos.z);
        const canReach = distBall < 3.65 && this.ballPos.y < 2.65;
        const canHeadSoon = this.isHeaderApproachable(distBall, actor);
        const isIncoming = distBall < 5.4 && (this.lastTouchTeam === myTeam || this.ballVel.lengthSq() < 4.5);
        if (!canReach && !canHeadSoon && !isIncoming) return;
      }
      this.guestChargeStartedAt = performance.now();
      this.guestChargeAcked = false;
      this.activeChargeType = type;
      this.activeChargeLob = isLob || type === 'lob';
      this.chargeLevel = type === 'shot' ? 0.08 : 0.22;
      this.emitHud(true);
      return;
    }
    this.startSeatActionCharge('local', type, isLob);
  }

  private startSeatActionCharge(
    seat: 'local' | 'remote',
    type: 'shot' | 'pass' | 'through' | 'lob',
    isLob = false
  ): void {
    if (
      this.status !== 'playing' ||
      this.goalResetTimer > 0 ||
      this.introTimer > 0 ||
      this.penaltyShootout?.active ||
      this.pendingRestart
    ) {
      return;
    }
    if (seat === 'local') this.idleInputTimer = 0;

    const team: 'home' | 'away' = seat === 'local' || this.isCoop() ? 'home' : 'away';
    const actor = seat === 'local' ? this.controlledPlayer : this.awayControlledPlayer;
    const otherHuman = this.isCoop()
      ? seat === 'local'
        ? this.awayControlledPlayer
        : this.controlledPlayer
      : undefined;
    const isInteractiveSetPiece =
      (this.setPiece.type !== 'none' &&
        this.setPiece.team === team &&
        (!this.isCoop() || !this.setPiece.taker || this.setPiece.taker === actor)) ||
      (this.gkHolder?.team === team && (!this.isCoop() || this.gkHolder === actor));

    if (!isInteractiveSetPiece) {
      const distBall = Math.hypot(actor.x - this.ballPos.x, actor.z - this.ballPos.z);
      const canReach = distBall < 3.45 && this.ballPos.y < 2.60;
      const canHeadSoon = this.isHeaderApproachable(distBall, actor);
      const isTeamIncoming =
        distBall < 5.2 &&
        (this.lastTouchTeam === team || this.ballVel.lengthSq() < 4.5);

      if (type === 'pass' && !canReach && !canHeadSoon && !isTeamIncoming) {
        const chasingOwnPass =
          distBall < 4.8 && this.lastTouchTeam === team && this.ballVel.lengthSq() > 0.5;
        if (!chasingOwnPass) {
          const closest = this.findBestSwitchTarget(team, actor, otherHuman);
          const closestDist = closest
            ? Math.hypot(closest.x - this.ballPos.x, closest.z - this.ballPos.z)
            : Infinity;
          if (
            closest &&
            closest !== actor &&
            closest !== otherHuman &&
            !closest.isGK &&
            (closestDist + 0.15 < distBall || distBall > 5.0)
          ) {
            if (seat === 'local') this.controlledPlayer = closest;
            else this.awayControlledPlayer = closest;
            this.ensureDistinctCoopSeats();
          }
        }
        if (seat === 'local') {
          this.activeChargeType = 'none';
          this.activeChargeLob = false;
          this.chargeLevel = 0;
          this.emitHud(true);
        } else {
          this.remoteChargeType = 'none';
          this.remoteChargeLob = false;
          this.remoteChargeLevel = 0;
        }
        return;
      }
    }

    if (seat === 'local') {
      this.activeChargeType = type;
      this.activeChargeLob = isLob || type === 'lob';
      this.chargeLevel = type === 'shot' ? 0.08 : 0.22;
      this.emitHud(true);
    } else {
      this.remoteChargeType = type;
      this.remoteChargeLob = isLob || type === 'lob';
      this.remoteChargeLevel = type === 'shot' ? 0.08 : 0.22;
    }
  }

  public setChargeLob(isLob: boolean): void {
    if (!this.initialized || this.disposed) return;
    if (this.activeChargeType === 'none') return;
    const next = this.activeChargeType === 'lob' ? true : isLob;
    if (this.activeChargeLob !== next) {
      this.activeChargeLob = next;
      this.emitHud(true);
    }
  }

  public releaseActionCharge(expectedType?: 'shot' | 'pass' | 'through' | 'lob'): void {
    if (!this.initialized || this.disposed) return;
    if (this.multiplayerRole === 'guest') {
      if (this.activeChargeType === 'none') return;
      if (expectedType && this.activeChargeType !== expectedType) return;
      this.activeChargeType = 'none';
      this.activeChargeLob = false;
      this.chargeLevel = 0;
      this.guestChargeAcked = false;
      this.emitHud(true);
      return;
    }
    this.releaseSeatActionCharge('local', expectedType);
  }

  private releaseSeatActionCharge(
    seat: 'local' | 'remote',
    expectedType?: 'shot' | 'pass' | 'through' | 'lob'
  ): void {
    const cType = seat === 'local' ? this.activeChargeType : this.remoteChargeType;
    if (cType === 'none') return;
    if (expectedType && cType !== expectedType) return;

    const team: 'home' | 'away' = seat === 'local' || this.isCoop() ? 'home' : 'away';
    const action = cType;
    const power = seat === 'local' ? this.chargeLevel : this.remoteChargeLevel;
    const isLob = (seat === 'local' ? this.activeChargeLob : this.remoteChargeLob) || action === 'lob';

    if (seat === 'local') {
      this.activeChargeType = 'none';
      this.activeChargeLob = false;
      this.chargeLevel = 0;
    } else {
      this.remoteChargeType = 'none';
      this.remoteChargeLob = false;
      this.remoteChargeLevel = 0;
    }

    if (this.status !== 'playing' || this.goalResetTimer > 0) {
      this.emitHud(true);
      return;
    }

    const p = seat === 'local' ? this.controlledPlayer : this.awayControlledPlayer;

    if (this.setPiece.type !== 'none') {
      if (
        this.setPiece.team === team &&
        (!this.isCoop() || !this.setPiece.taker || this.setPiece.taker === p)
      ) {
        this.executeSetPieceKick(action, power, isLob);
      }
      this.emitHud(true);
      return;
    }

    if (this.gkHolder) {
      if (
        this.gkHolder.team === team &&
        (!this.isCoop() || this.gkHolder === p)
      ) {
        const mode = action === 'pass' && !isLob ? 'throw' : 'punt';
        this.releaseGkDistribution(this.gkHolder, mode, power, isLob);
      }
      this.emitHud(true);
      return;
    }

    const distBall = Math.hypot(p.x - this.ballPos.x, p.z - this.ballPos.z);
    if (this.isBallInHeaderRange(distBall, p)) {
      if (seat === 'local') this.pendingHeader = null;
      else this.remotePendingHeader = null;
      if (action === 'pass' || action === 'through') {
        this.executeHeaderPass(p, power, action === 'through');
      } else {
        this.executeHeaderShot(p, power);
      }
      this.emitHud(true);
      return;
    }

    if (this.isHeaderApproachable(distBall, p) && action !== 'lob') {
      const queued = {
        action: (action === 'pass' || action === 'through' ? action : 'shot') as 'shot' | 'pass' | 'through',
        power,
        timer: 0.58,
      };
      if (seat === 'local') this.pendingHeader = queued;
      else this.remotePendingHeader = queued;
      this.emitHud(true);
      return;
    }

    if (action === 'shot') {
      this.executeShotOrTackle(power, isLob, p);
    } else if (action === 'pass' || action === 'through') {
      const isThrough = action === 'through';
      if (distBall > 3.25 && distBall < 5.6 && this.ballPos.y < 2.1) {
        const queuedPass = { isThrough, isLob, power, timer: 0.56 };
        if (seat === 'local') this.pendingPass = queuedPass;
        else this.remotePendingPass = queuedPass;
      } else {
        this.executePlayerPass(power, isThrough, isLob, p);
      }
    } else if (action === 'lob') {
      const inShootingZone = p.x * this.getAttackDir(team) > 11.5 && Math.abs(p.z) < 12.8;
      if (inShootingZone) {
        this.executeShotOrTackle(power, true, p);
      } else if (distBall > 3.25 && distBall < 5.6 && this.ballPos.y < 2.1) {
        const queuedPass = { isThrough: true, isLob: true, power, timer: 0.56 };
        if (seat === 'local') this.pendingPass = queuedPass;
        else this.remotePendingPass = queuedPass;
      } else {
        this.executePlayerPass(power, true, true, p);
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
    if (!this.initialized || this.disposed) return;
    if (this.multiplayerRole === 'guest') return;
    if (this.multiplayerRole && this.mpSyncPhase !== 'ready') return;
    if (this.status !== 'playing' || this.introTimer > 0 || this.penaltyShootout?.active) return;
    this.idleInputTimer = 0;
    this.tackleQueued = true;
  }

  public switchToNearestDefender(): void {
    if (!this.initialized || this.disposed) return;
    if (this.multiplayerRole && this.mpSyncPhase !== 'ready') return;
    if (this.status !== 'playing' || this.introTimer > 0 || this.penaltyShootout?.active) return;
    if (this.drawFreezeActive) return;
    const isGuest = this.multiplayerRole === 'guest';
    const isCoop = this.isCoop();
    const team: 'home' | 'away' = isGuest && !isCoop ? 'away' : 'home';
    const current = isGuest ? this.awayControlledPlayer : this.controlledPlayer;
    const other = isCoop ? (isGuest ? this.controlledPlayer : this.awayControlledPlayer) : undefined;
    const next = this.findBestSwitchTarget(team, current, other);
    if (next && next !== current && !next.isGK) {
      if (isGuest) this.awayControlledPlayer = next;
      else this.controlledPlayer = next;
      this.ensureDistinctCoopSeats();
      matchAudio.playUiSelect();
      this.emitHud(true);
    }
  }

  public enterDrawFreeze(reason: 'reception' | 'tackle' | 'setpiece' | 'manual' = 'manual'): boolean {
    if (!this.initialized || this.disposed || this.playStyle !== 'draw3d') return false;
    if (
      this.status !== 'playing' ||
      this.introTimer > 0 ||
      this.goalResetTimer > 0 ||
      this.penaltyShootout?.active ||
      this.pendingRestart
    ) {
      return false;
    }
    this.drawFreezeActive = true;
    this.drawFreezeReason = reason;
    this.drawIsDrawing = false;
    this.drawStrokePts = [];
    this.drawGoalAimPt = null;
    this.drawPreview = null;
    this.drawPreviewPlan.active = false;
    this.moveInput.x = 0;
    this.moveInput.z = 0;
    this.smoothInputX = 0;
    this.smoothInputZ = 0;
    this.sprintHeld = false;
    this.activeChargeType = 'none';
    this.activeChargeLob = false;
    this.chargeLevel = 0;
    matchAudio.playUiSelect();
    this.emitHud(true);
    return true;
  }

  public continueDribbling(): void {
    if (!this.initialized || this.disposed || !this.drawFreezeActive) return;
    this.drawIsDrawing = false;
    this.drawStrokePts = [];
    this.drawGoalAimPt = null;
    this.drawPreview = null;
    this.drawPreviewPlan.active = false;

    if (this.setPiece.type !== 'none' && this.setPiece.team === 'home') {
      this.drawFreezeActive = false;
      this.drawFreezeReason = null;
      this.drawAutoPauseCooldown = 1.0;
      const isCorner = this.setPiece.type === 'corner';
      this.executeSetPieceKick(isCorner ? 'lob' : 'pass', 0.56, isCorner || this.drawLobEnabled);
      this.emitHud(true);
      return;
    }

    if (this.gkHolder && this.gkHolder.team === 'home') {
      this.drawFreezeActive = false;
      this.drawFreezeReason = null;
      this.drawAutoPauseCooldown = 1.0;
      this.releaseGkDistribution(this.gkHolder, this.drawLobEnabled ? 'punt' : 'throw', 0.56, this.drawLobEnabled);
      this.emitHud(true);
      return;
    }

    this.drawFreezeActive = false;
    this.drawFreezeReason = null;
    this.drawAutoPauseCooldown = 1.65;
    this.drawLastPossessionActorId = this.controlledPlayer?.id || null;
    matchAudio.playUiSelect();
    this.emitHud(true);
  }

  public toggleDrawLob(): boolean {
    if (!this.initialized || this.disposed || this.playStyle !== 'draw3d') return this.drawLobEnabled;
    this.drawLobEnabled = !this.drawLobEnabled;
    if (this.drawIsDrawing && this.drawStrokePts.length >= 2) {
      this.recomputeDrawPlan();
    } else if (this.drawPreview) {
      this.drawPreview = { ...this.drawPreview, isLob: this.drawLobEnabled };
    }
    matchAudio.playUiSelect();
    this.emitHud(true);
    return this.drawLobEnabled;
  }

  private getDrawActor(): SimPlayer | null {
    if (this.gkHolder?.team === 'home') return this.gkHolder;
    if (this.setPiece.type !== 'none' && this.setPiece.team === 'home') {
      return this.setPiece.taker || this.controlledPlayer;
    }
    return this.controlledPlayer || null;
  }

  public beginDrawStroke(ndcX: number, ndcY: number): boolean {
    if (!this.initialized || this.disposed || this.playStyle !== 'draw3d') return false;
    if (
      this.status !== 'playing' ||
      this.introTimer > 0 ||
      this.goalResetTimer > 0 ||
      this.penaltyShootout?.active ||
      this.pendingRestart
    ) {
      return false;
    }

    const actor = this.getDrawActor();
    if (!actor) return false;

    if (!this.drawFreezeActive) {
      const distBall = Math.hypot(actor.x - this.ballPos.x, actor.z - this.ballPos.z);
      const homeSetPiece = this.setPiece.type !== 'none' && this.setPiece.team === 'home';
      const homeGkHold = this.gkHolder?.team === 'home';
      const canControlBall =
        homeSetPiece ||
        homeGkHold ||
        (distBall < 2.65 && this.ballPos.y < 1.95 && (this.lastTouchTeam === 'home' || distBall < 1.65));
      if (!canControlBall) {
        return false;
      }
      this.enterDrawFreeze('manual');
    }

    this.drawIsDrawing = true;
    this.drawStrokePts = [{ x: this.ballPos.x, y: BALL_RADIUS, z: this.ballPos.z }];
    this.drawGoalAimPt = null;
    this.drawPreviewPlan.active = false;
    this.drawPreview = {
      kind: 'cancel',
      powerPct: 0,
      curvePct: 0,
      isLob: this.drawLobEnabled,
    };
    this.updateDrawStroke(ndcX, ndcY);
    this.emitHud(true);
    return true;
  }

  public updateDrawStroke(ndcX: number, ndcY: number): void {
    if (!this.drawIsDrawing || !this.drawFreezeActive) return;

    this.camera.updateMatrixWorld();
    _ndcVec.set(THREE.MathUtils.clamp(ndcX, -1, 1), THREE.MathUtils.clamp(ndcY, -1, 1));
    _raycaster.setFromCamera(_ndcVec, this.camera);

    const attackDir = this.getAttackDir('home');
    const goalX = attackDir * this.pitchHalfX;
    _goalNormal.set(attackDir, 0, 0);
    _goalPlane.set(_goalNormal, -this.pitchHalfX);

    this.drawGoalAimPt = null;
    if (_raycaster.ray.intersectPlane(_goalPlane, _goalHit)) {
      if (
        _goalHit.y >= -0.25 &&
        _goalHit.y <= this.goalHeight + 2.6 &&
        Math.abs(_goalHit.z) <= this.goalHalfZ + 4.4 &&
        this.ballPos.x * attackDir > -16.0
      ) {
        this.drawGoalAimPt = {
          x: goalX,
          y: THREE.MathUtils.clamp(_goalHit.y, 0.28, this.goalHeight + 1.1),
          z: THREE.MathUtils.clamp(_goalHit.z, -this.goalHalfZ - 2.0, this.goalHalfZ + 2.0),
        };
      }
    }

    let hitOk = _raycaster.ray.intersectPlane(_groundPlane, _rayHit) !== null;
    if (!hitOk) {
      // Horizon fallback: project along ray direction onto turf height
      const dirY = _raycaster.ray.direction.y;
      if (Math.abs(dirY) < 0.01 || dirY > 0) {
        _rayHit.copy(_raycaster.ray.origin).addScaledVector(_raycaster.ray.direction, 34);
        _rayHit.y = BALL_RADIUS;
        hitOk = true;
      }
    }
    if (!hitOk) return;

    let ptX = THREE.MathUtils.clamp(_rayHit.x, -this.pitchHalfX - 2.5, this.pitchHalfX + 2.5);
    let ptZ = THREE.MathUtils.clamp(_rayHit.z, -this.pitchHalfZ - 2.2, this.pitchHalfZ + 2.2);
    if (this.drawGoalAimPt && ptX * attackDir > this.pitchHalfX - 2.0) {
      ptX = goalX;
      ptZ = this.drawGoalAimPt.z;
    }

    const lastPt = this.drawStrokePts[this.drawStrokePts.length - 1];
    const segDist = Math.hypot(ptX - lastPt.x, ptZ - lastPt.z);
    if (segDist >= 0.36) {
      if (this.drawStrokePts.length >= DRAW_STROKE_MAX_PTS) {
        this.drawStrokePts[this.drawStrokePts.length - 1] = { x: ptX, y: BALL_RADIUS, z: ptZ };
      } else {
        this.drawStrokePts.push({ x: ptX, y: BALL_RADIUS, z: ptZ });
      }
    } else if (this.drawStrokePts.length >= 2) {
      this.drawStrokePts[this.drawStrokePts.length - 1] = { x: ptX, y: BALL_RADIUS, z: ptZ };
    }

    this.recomputeDrawPlan();
    this.emitHud(false);
  }

  public finishDrawStroke(): boolean {
    if (!this.drawIsDrawing) return false;
    this.drawIsDrawing = false;

    const plan = this.drawPreviewPlan;
    if (!plan.active || plan.kind === 'none' || plan.kind === 'cancel') {
      this.drawStrokePts = [];
      this.drawGoalAimPt = null;
      this.drawPreview = null;
      this.drawPreviewPlan.active = false;
      this.emitHud(true);
      return false;
    }

    const actor = this.getDrawActor();
    if (!actor) {
      this.cancelDrawStroke();
      return false;
    }

    // Unfreeze simulation & execute exact drawn curve/shot/pass
    this.drawFreezeActive = false;
    this.drawFreezeReason = null;
    this.drawAutoPauseCooldown = 0.65;
    this.drawLastPossessionActorId = null;

    const hSpd = Math.hypot(plan.vx, plan.vz) || 1;
    actor.facing = Math.atan2(plan.vx / hSpd, plan.vz / hSpd);

    const wasSetPieceType = this.setPiece.type;
    if (wasSetPieceType !== 'none' && this.setPiece.team === 'home') {
      this.setPiece = { type: 'none', team: 'home', taker: null, spotX: 0, spotZ: 0, timer: 0 };
      this.outOfBoundsCooldown = 0.50;
      if (wasSetPieceType === 'throwin') {
        const signZ = actor.z >= 0 ? 1 : -1;
        actor.z = signZ * (this.pitchHalfZ - 0.12);
        actor.prevZ = actor.z;
        this.ballPos.set(
          THREE.MathUtils.clamp(actor.x + (plan.vx / hSpd) * 0.45, -this.pitchHalfX + 1.0, this.pitchHalfX - 1.0),
          1.64,
          signZ * (this.pitchHalfZ - 0.48)
        );
        this.prevBallPos.copy(this.ballPos);
      } else if (wasSetPieceType === 'freekick') {
        for (const pl of this.players) {
          if (pl.isWallPlayer) {
            pl.isWallPlayer = false;
            pl.wallJumpTimer = 0.65;
            pl.rig.playAction('header');
          }
        }
      }
    }

    if (this.gkHolder && this.gkHolder.team === 'home') {
      this.gkHolder = null;
      this.gkHoldTimer = 0;
      this.outOfBoundsCooldown = 0.42;
      actor.touchCooldown = 0.48;
      this.ballPos.set(
        actor.x + (plan.vx / hSpd) * 0.55,
        1.15,
        actor.z + (plan.vz / hSpd) * 0.55
      );
      this.prevBallPos.copy(this.ballPos);
    }

    if (plan.kind === 'shot') {
      const isSuper = this.comboCharged;
      if (isSuper) {
        this.comboCharged = false;
        this.resetHomePassStreak();
        this.matchCoinsEarned += 15;
        this.cameraShake = 0.28;
        this.spawnDust(this.ballPos.x, this.ballPos.y, this.ballPos.z, 18, 4.5);
        matchAudio.playPowerShotBoom();
        matchAudio.triggerHaptic([26, 28, 40]);
        this.showHighlightToast('SUPERKNAL!!', `${actor.name} krult verwoestend uit! +15 Munten`, 'red');
      } else {
        this.registerHomePassReceipt(actor);
        this.resetAwayPassStreak();
      }
      this.kickBall(
        actor,
        plan.vx,
        plan.vy,
        plan.vz,
        isSuper ? 1.0 : 0.94,
        'shoot',
        { spinY: plan.spinY, topSpin: plan.topSpin }
      );
      actor.touchCooldown = Math.max(actor.touchCooldown, 0.38);
      this.lastShotTimestamp = performance.now();
      this.homeShots++;
      if (Math.abs(plan.landingZ) <= this.goalHalfZ && plan.landingY <= this.goalHeight + 0.15) {
        this.homeShotsOnTarget++;
      }
      const st = this.playerStatsMap.get(actor.id);
      if (st) st.shots++;
      this.addPlayerRating(actor.id, isSuper ? 0.25 : 0.14);
      const curveAbs = plan.curvePct;
      this.commentary = curveAbs > 28
        ? `Wat een krulbal van ${actor.name} richting de hoek!`
        : plan.isLob
          ? `Slimme stiftbal van ${actor.name} over de doelman!`
          : `Geplaatst schot van ${actor.name} richting doel!`;
      if (Math.abs(plan.landingZ) <= this.goalHalfZ) {
        matchAudio.speakCommentary(matchAudio.pickCommentaryLine('shot', this.commentary), false, 'shot');
      }
    } else {
      this.registerHomePassReceipt(actor);
      this.resetAwayPassStreak();
      const target = plan.targetTeammate;
      if (target && !target.isGK) {
        this.passTargetPlayer = target;
        this.passTargetTimer = 1.85;
        this.assignControlOnPass(actor, target);
      } else {
        const nearestRunner = this.findClosestPlayerToPoint('home', plan.landingX, plan.landingZ, false, actor);
        if (nearestRunner && !nearestRunner.isGK) {
          this.passTargetPlayer = nearestRunner;
          this.passTargetTimer = 1.85;
          this.assignControlOnPass(actor, nearestRunner);
        } else {
          this.passTargetPlayer = null;
          this.passTargetTimer = 0;
        }
      }
      const actionType: 'pass' | 'gk_punt' | 'throw_in' =
        wasSetPieceType === 'throwin' ? 'throw_in' : actor.isGK ? 'gk_punt' : 'pass';
      this.kickBall(
        actor,
        plan.vx,
        plan.vy,
        plan.vz,
        plan.isLob ? 0.80 : 0.68,
        actionType,
        { spinY: plan.spinY, topSpin: plan.topSpin }
      );
      actor.touchCooldown = Math.max(actor.touchCooldown, 0.36);
      this.homePasses++;
      this.awaitingComboPassReceipt = true;
      this.comboPasserId = actor.id;
      const st = this.playerStatsMap.get(actor.id);
      if (st) st.passes++;
      this.addPlayerRating(actor.id, 0.10);
      this.commentary = target
        ? plan.curvePct > 28
          ? `Heerlijke krulpass van ${actor.name} naar ${target.name}!`
          : plan.isLob
            ? `Fraaie boogpass van ${actor.name} op ${target.name}!`
            : `Strakke pass van ${actor.name} naar ${target.name}.`
        : `${actor.name} stuurt de bal de diepte in!`;
    }

    this.drawStrokePts = [];
    this.drawGoalAimPt = null;
    this.drawPreview = null;
    this.drawPreviewPlan.active = false;
    this.emitHud(true);
    return true;
  }

  public cancelDrawStroke(): void {
    this.drawIsDrawing = false;
    this.drawStrokePts = [];
    this.drawGoalAimPt = null;
    this.drawPreview = null;
    this.drawPreviewPlan.active = false;
    this.emitHud(true);
  }

  private recomputeDrawPlan(): void {
    const plan = this.drawPreviewPlan;
    const pts = this.drawStrokePts;
    if (pts.length < 2) {
      plan.active = false;
      plan.kind = 'cancel';
      plan.targetTeammate = null;
      this.drawPreview = {
        kind: 'cancel',
        powerPct: 0,
        curvePct: 0,
        isLob: this.drawLobEnabled,
      };
      return;
    }

    const sx = pts[0].x;
    const sz = pts[0].z;
    const endPt = pts[pts.length - 1];
    const ex = endPt.x;
    const ez = endPt.z;

    const dx = ex - sx;
    const dz = ez - sz;
    const chordLen = Math.hypot(dx, dz);

    let pathLen = 0;
    for (let i = 1; i < pts.length; i++) {
      pathLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    }

    if (chordLen < 1.65 && pathLen < 2.2) {
      plan.active = false;
      plan.kind = 'cancel';
      plan.targetTeammate = null;
      this.drawPreview = {
        kind: 'cancel',
        powerPct: 0,
        curvePct: 0,
        isLob: this.drawLobEnabled,
      };
      return;
    }

    const uX = dx / Math.max(0.001, chordLen);
    const uZ = dz / Math.max(0.001, chordLen);
    // Left normal to chord in XZ plane
    const nX = -uZ;
    const nZ = uX;

    let maxSignedPerp = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const rx = pts[i].x - sx;
      const rz = pts[i].z - sz;
      const perp = rx * nX + rz * nZ;
      if (Math.abs(perp) > Math.abs(maxSignedPerp)) {
        maxSignedPerp = perp;
      }
    }

    const deadzone = 0.42;
    const effectivePerp =
      Math.abs(maxSignedPerp) <= deadzone
        ? 0
        : maxSignedPerp - Math.sign(maxSignedPerp) * deadzone;
    const bendScale = THREE.MathUtils.clamp(chordLen * 0.28, 1.8, 5.2);
    const bendRatio = THREE.MathUtils.clamp(effectivePerp / bendScale, -1, 1);

    const attackDir = this.getAttackDir('home');
    const goalX = attackDir * this.pitchHalfX;
    const isGoalAim =
      this.drawGoalAimPt !== null ||
      (ex * attackDir >= this.pitchHalfX - 4.0 && Math.abs(ez) <= this.goalHalfZ + 3.4);

    const actor = this.getDrawActor() || this.controlledPlayer;
    const isLob = this.drawLobEnabled;
    const curvePct = Math.round(Math.abs(bendRatio) * 100);

    if (isGoalAim) {
      const powerNorm = THREE.MathUtils.clamp((pathLen - 2.5) / 18.5, 0.24, 1.0);
      const isSuper = this.comboCharged;
      const shootScale = 1 + THREE.MathUtils.clamp(((actor?.shootStat ?? 78) - 75) * 0.009, -0.05, 0.24);
      const shotSpd = THREE.MathUtils.lerp(12.0, 19.4, powerNorm) * shootScale * (isSuper ? 1.22 : 1.0);
      const tx = goalX;
      const tz = this.drawGoalAimPt
        ? this.drawGoalAimPt.z
        : THREE.MathUtils.clamp(ez, -this.goalHalfZ - 1.4, this.goalHalfZ + 1.4);
      const ty = this.drawGoalAimPt
        ? this.drawGoalAimPt.y
        : isLob
          ? THREE.MathUtils.clamp(1.45 + powerNorm * 0.80, 1.1, 2.25)
          : THREE.MathUtils.clamp(0.45 + powerNorm * 1.18, 0.35, 1.95);

      const gdx = tx - sx;
      const gdz = tz - sz;
      const dist = Math.hypot(gdx, gdz) || 1;
      const gUx = gdx / dist;
      const gUz = gdz / dist;
      const gNx = -gUz;
      const gNz = gUx;

      const tFlight = THREE.MathUtils.clamp(dist / Math.max(8.8, shotSpd * 0.89), 0.28, 1.55);
      const targetPeakY = isLob ? Math.max(ty, 2.35) : ty;
      const vy = THREE.MathUtils.clamp(
        (targetPeakY - this.ballPos.y + 0.5 * this.modeProfile.gravity * tFlight * tFlight) / tFlight,
        1.1,
        12.4
      );
      const spinY = bendRatio * 10.6;
      const topSpin = isLob ? -3.6 : 5.0;
      const alpha = spinY * 0.042 * tFlight * 0.48;
      const cosA = Math.cos(alpha);
      const sinA = Math.sin(alpha);
      const launchX = gUx * cosA + gNx * sinA;
      const launchZ = gUz * cosA + gNz * sinA;

      plan.active = true;
      plan.kind = 'shot';
      plan.vx = launchX * shotSpd;
      plan.vy = vy;
      plan.vz = launchZ * shotSpd;
      plan.spinY = spinY;
      plan.topSpin = topSpin;
      plan.targetTeammate = null;
      plan.landingX = tx;
      plan.landingY = ty;
      plan.landingZ = tz;
      plan.isGoalShot = true;
      plan.powerPct = Math.round(powerNorm * 100);
      plan.curvePct = curvePct;
      plan.isLob = isLob;

      this.drawPreview = {
        kind: 'shot',
        powerPct: plan.powerPct,
        curvePct,
        isLob,
      };
      return;
    }

    // Pass mode: find best open teammate near stroke endpoint
    const powerNorm = THREE.MathUtils.clamp((pathLen - 2.0) / 21.0, 0.22, 1.0);
    let bestMate: SimPlayer | null = null;
    let bestMateDist = 5.2;
    for (const pl of this.players) {
      if (pl.team !== 'home' || pl === actor) continue;
      const dEnd = Math.hypot(pl.x - ex, pl.z - ez);
      if (dEnd < bestMateDist) {
        bestMateDist = dEnd;
        bestMate = pl;
      }
    }

    const targetX =
      bestMate && bestMateDist < 2.8
        ? THREE.MathUtils.lerp(ex, bestMate.x + bestMate.vx * 0.25, 0.58)
        : THREE.MathUtils.clamp(ex, -this.pitchHalfX + 0.7, this.pitchHalfX - 0.7);
    const targetZ =
      bestMate && bestMateDist < 2.8
        ? THREE.MathUtils.lerp(ez, bestMate.z + bestMate.vz * 0.25, 0.58)
        : THREE.MathUtils.clamp(ez, -this.pitchHalfZ + 0.7, this.pitchHalfZ - 0.7);

    const pdx = targetX - sx;
    const pdz = targetZ - sz;
    const dist = Math.hypot(pdx, pdz) || 1;
    const pUx = pdx / dist;
    const pUz = pdz / dist;
    const pNx = -pUz;
    const pNz = pUx;

    const passScale = 1 + THREE.MathUtils.clamp(((actor?.passStat ?? 78) - 75) * 0.008, -0.05, 0.20);
    const passSpd = THREE.MathUtils.clamp(
      (THREE.MathUtils.lerp(7.4, 15.6, powerNorm) + dist * 0.18) * passScale,
      7.4,
      16.8
    );
    const tFlight = THREE.MathUtils.clamp(dist / Math.max(6.4, passSpd * 0.88), 0.22, 1.75);
    const vy = isLob
      ? THREE.MathUtils.clamp((1.55 - this.ballPos.y + 0.5 * this.modeProfile.gravity * tFlight * tFlight) / tFlight, 4.6, 12.2)
      : 0.36 + powerNorm * 0.52;
    const spinY = bendRatio * 9.0;
    const topSpin = isLob ? -4.8 : 1.6;
    const alpha = spinY * 0.042 * tFlight * 0.48;
    const cosA = Math.cos(alpha);
    const sinA = Math.sin(alpha);
    const launchX = pUx * cosA + pNx * sinA;
    const launchZ = pUz * cosA + pNz * sinA;

    plan.active = true;
    plan.kind = 'pass';
    plan.vx = launchX * passSpd;
    plan.vy = vy;
    plan.vz = launchZ * passSpd;
    plan.spinY = spinY;
    plan.topSpin = topSpin;
    plan.targetTeammate = bestMate;
    plan.landingX = targetX;
    plan.landingY = BALL_RADIUS;
    plan.landingZ = targetZ;
    plan.isGoalShot = false;
    plan.powerPct = Math.round(powerNorm * 100);
    plan.curvePct = curvePct;
    plan.isLob = isLob;

    this.drawPreview = {
      kind: 'pass',
      powerPct: plan.powerPct,
      curvePct,
      targetName: bestMate?.name,
      isLob,
    };
  }

  private showHighlightToast(
    label: string,
    sub: string | undefined,
    tone: MatchHighlightToast['tone'],
    targetTeam?: 'home' | 'away'
  ): void {
    const isHostMp = this.multiplayerRole === 'host';
    if (!targetTeam || targetTeam === 'home' || this.isCoop()) {
      this.highlightSeq++;
      this.highlightEvent = {
        id: this.highlightSeq,
        label,
        sub,
        tone,
      };
      this.highlightTimer = 2.6;
    }
    if (isHostMp && (this.isCoop() || targetTeam === 'away')) {
      this.onSendEvent?.({ type: 'highlight', label, sub, tone, targetTeam });
    }
  }

  private resetHomePassStreak(): void {
    this.homePassStreak = 0;
    this.awaitingComboPassReceipt = false;
    this.comboPasserId = null;
  }

  private resetAwayPassStreak(): void {
    this.awayPassStreak = 0;
    this.awaitingAwayComboPassReceipt = false;
    this.awayComboPasserId = null;
  }

  private registerHomePassReceipt(receiver: SimPlayer): void {
    if (receiver.team !== 'home' || !this.awaitingComboPassReceipt) return;
    if (receiver.id === this.comboPasserId) return;
    this.awaitingComboPassReceipt = false;
    this.comboPasserId = null;
    if (this.comboCharged) return;

    this.homePassStreak = Math.min(3, this.homePassStreak + 1);
    if (this.homePassStreak >= 3) {
      this.comboCharged = true;
      this.combosCompleted++;
      this.matchCoinsEarned += 10;
      matchAudio.playComboUnlocked();
      matchAudio.triggerHaptic([18, 30, 22]);
      this.spawnDust(receiver.x, 0.25, receiver.z, 16, 4.0);
      this.showHighlightToast(
        '3x PASS COMBO!',
        'Kies SUPERKNAL (Schot) of MAGISCHE TRUUK (R)! +10 Munten',
        'gold',
        this.is1v1Host() ? 'home' : undefined
      );
      this.commentary = `3x PASS COMBO! ${receiver.name} heeft een SUPERKNAL of MAGISCHE TRUUK klaar!`;
      matchAudio.speakCommentary(
        matchAudio.pickCommentaryLine('buildup', `Knap samenspel van Houthalen, drie passes op een rij!`),
        false,
        'buildup'
      );
    } else {
      this.showHighlightToast(
        `PASS COMBO ${this.homePassStreak}/3`,
        this.homePassStreak === 2 ? 'Nog 1 pass voor Power-Up!' : 'Mooie combinatie!',
        'emerald',
        this.is1v1Host() ? 'home' : undefined
      );
    }
    this.emitHud(true);
  }

  private registerAwayPassReceipt(receiver: SimPlayer): void {
    if (!this.is1v1Host() || receiver.team !== 'away' || !this.awaitingAwayComboPassReceipt) return;
    if (receiver.id === this.awayComboPasserId) return;
    this.awaitingAwayComboPassReceipt = false;
    this.awayComboPasserId = null;
    if (this.awayComboCharged) return;

    this.awayPassStreak = Math.min(3, this.awayPassStreak + 1);
    if (this.awayPassStreak >= 3) {
      this.awayComboCharged = true;
      this.spawnDust(receiver.x, 0.25, receiver.z, 16, 4.0);
      this.showHighlightToast(
        '3x PASS COMBO!',
        'Kies SUPERKNAL (Schot) of MAGISCHE TRUUK (R)!',
        'gold',
        'away'
      );
      this.commentary = `3x PASS COMBO voor ${this.opponent.shortName}! ${receiver.name} heeft een Power-Up klaar!`;
    } else {
      this.showHighlightToast(
        `PASS COMBO ${this.awayPassStreak}/3`,
        this.awayPassStreak === 2 ? 'Nog 1 pass voor Power-Up!' : 'Mooie combinatie!',
        'emerald',
        'away'
      );
    }
    this.emitHud(true);
  }

  public triggerSkillTrick(): void {
    if (!this.initialized || this.disposed) return;
    if (this.multiplayerRole === 'guest') return;
    this.executeSkillTrickForSeat('local');
  }

  private executeSkillTrickForSeat(seat: 'local' | 'remote'): void {
    if (!this.initialized || this.disposed) return;
    if (
      (this.multiplayerRole && this.mpSyncPhase !== 'ready') ||
      this.status !== 'playing' ||
      this.goalResetTimer > 0 ||
      this.introTimer > 0 ||
      this.penaltyShootout?.active
    ) {
      return;
    }
    if (this.setPiece.type !== 'none' || this.gkHolder) return;

    const p = seat === 'local' ? this.controlledPlayer : this.awayControlledPlayer;
    if (!p || p.isGK) return;
    if (p.team !== 'home' && !this.is1v1Host()) return;

    const isAwayTrick = p.team === 'away';
    const isTeamComboCharged = isAwayTrick ? this.awayComboCharged : this.comboCharged;
    const teamStreak = isAwayTrick ? this.awayPassStreak : this.homePassStreak;
    const toastTeam = this.is1v1Host() ? p.team : undefined;

    if (!isTeamComboCharged) {
      if (seat === 'local' || this.is1v1Host()) {
        this.showHighlightToast(
          `PASS COMBO ${teamStreak}/3`,
          'Geef 3 passes op rij voor de Magische Truuk!',
          'sky',
          toastTeam
        );
        this.emitHud(true);
      }
      return;
    }

    const distBall = Math.hypot(p.x - this.ballPos.x, p.z - this.ballPos.z);
    if (distBall > 2.65 || this.ballPos.y > 1.75) {
      if (seat === 'local' || this.is1v1Host()) {
        this.showHighlightToast(
          'TRUUK KLAAR!',
          'Loop naar de bal om je Magische Truuk in te zetten!',
          'gold',
          toastTeam
        );
        this.emitHud(true);
      }
      return;
    }

    if (isAwayTrick) {
      this.awayComboCharged = false;
      this.resetAwayPassStreak();
    } else {
      this.comboCharged = false;
      this.resetHomePassStreak();
      this.tricksCompleted++;
      this.matchCoinsEarned += 15;
    }

    const rawIn = seat === 'local' ? this.moveInput : this.remoteMoveInput;
    const inMag = Math.hypot(rawIn.x, rawIn.z);
    const dirX = inMag > 0.16 ? rawIn.x / inMag : Math.sin(p.facing);
    const dirZ = inMag > 0.16 ? rawIn.z / inMag : Math.cos(p.facing);

    p.facing = Math.atan2(dirX, dirZ);
    p.vx = dirX * p.speedBase * 1.74;
    p.vz = dirZ * p.speedBase * 1.74;
    p.touchCooldown = 0.04;
    this.trickBurstPlayer = p;
    this.trickBurstTimer = 0.56;
    this.trickSpinRemaining = Math.PI * 2;

    this.ballPos.x = p.x + dirX * 0.72;
    this.ballPos.z = p.z + dirZ * 0.72;
    this.ballPos.y = Math.max(BALL_RADIUS, this.ballPos.y);
    this.ballVel.set(dirX * (p.speedBase * 1.72), 0.35, dirZ * (p.speedBase * 1.72));

    let defendersBeaten = 0;
    for (const opp of this.players) {
      if (opp.team === p.team || opp.isGK) continue;
      const odx = opp.x - p.x;
      const odz = opp.z - p.z;
      const od = Math.hypot(odx, odz);
      if (od < 4.4) {
        defendersBeaten++;
        opp.touchCooldown = 0.92;
        const pushX = od > 0.1 ? odx / od : -dirZ;
        const pushZ = od > 0.1 ? odz / od : dirX;
        opp.vx = pushX * 3.8;
        opp.vz = pushZ * 3.8;
      }
    }

    if (!isAwayTrick) {
      this.addPlayerRating(p.id, 0.35);
    }
    this.cameraShake = 0.16;
    this.spawnDust(p.x, 0.1, p.z, 20, 4.8);
    matchAudio.playSkillTrick();
    matchAudio.triggerHaptic([20, 35, 25]);
    const coinSuffix = isAwayTrick ? '' : ' +15 Munten';
    this.showHighlightToast(
      'MAGISCHE TRUUK!',
      defendersBeaten > 0
        ? `${p.name} danst voorbij ${defendersBeaten} verdediger${defendersBeaten > 1 ? 's' : ''}!${coinSuffix}`
        : `${p.name} scheurt weg met een 360-beweging!${coinSuffix}`,
      'sky',
      toastTeam
    );
    this.commentary = this.nextLine('skill', [
      `Magische actie van ${p.name}! Hij laat de verdediger ter plaatse!`,
      `Fluwelen voetenwerk van ${p.name} op de flank!`,
      `Heerlijke passeerbeweging van ${p.name}, meteen ruimte voor zich!`,
    ]);
    matchAudio.speakCommentary(
      matchAudio.pickCommentaryLine('skill', this.commentary),
      false,
      'skill'
    );
    this.emitHud(true);
  }

  public setTactic(tactic: TeamTactic): void {
    if (!this.initialized || this.disposed) return;
    if (this.multiplayerRole === 'guest') {
      if (this.isCoop()) this.homeTactic = tactic;
      else this.awayTactic = tactic;
      // Guest delegates authoritative tactic shift to host via action callback wired in MatchView
      this.emitHud(true);
      return;
    }
    this.applyTeamTactic('home', tactic);
  }

  public applyTeamTactic(team: 'home' | 'away', tactic: TeamTactic): void {
    if (team === 'home') {
      this.homeTactic = tactic;
      const label =
        tactic === 'attacking'
          ? 'AANVALLEND! Houthalen zet hoog druk!'
          : tactic === 'defensive'
            ? 'VERDEDIGEND! Blok gesloten achterin!'
            : 'BALANS: Gestructureerd positiespel.';
      this.showHighlightToast(
        tactic === 'attacking' ? 'TACTIEK: AANVALLEND' : tactic === 'defensive' ? 'TACTIEK: VERDEDIGEND' : 'TACTIEK: BALANS',
        label,
        tactic === 'attacking' ? 'red' : tactic === 'defensive' ? 'sky' : 'emerald',
        this.is1v1Host() ? 'home' : undefined
      );
      this.commentary = label;
    } else {
      this.awayTactic = tactic;
      if (this.is1v1Host()) {
        this.showHighlightToast(
          tactic === 'attacking' ? 'TACTIEK: AANVALLEND' : tactic === 'defensive' ? 'TACTIEK: VERDEDIGEND' : 'TACTIEK: BALANS',
          'Tactiek bijgesteld voor uitspelend team!',
          tactic === 'attacking' ? 'red' : tactic === 'defensive' ? 'sky' : 'emerald',
          'away'
        );
      }
    }
    this.emitMultiplayerSnapshotNow();
    this.emitHud(true);
  }

  public startPenaltyShootout(): void {
    if (!this.initialized || this.disposed) return;
    if (this.penaltyShootout?.active) return;
    if (this.multiplayerRole === 'guest') {
      this.onSendEvent?.({ type: 'start_penalties' });
      return;
    }
    if (this.status !== 'fulltime' || this.homeScore !== this.awayScore) return;

    this.status = 'playing';
    this.introTimer = 0;
    this.introCompleted = true;
    this.goalResetTimer = 0;
    this.goalBanner = null;
    this.replayActive = false;
    this.forceCameraSnap = true;
    this.setPiece = { type: 'none', team: 'home', taker: null, spotX: 0, spotZ: 0, timer: 0 };
    this.pendingRestart = null;
    this.guestPenSubmittedKickIdx = -1;
    this.gkHolder = null;
    this.advantageState = null;
    this.clearPendingCharges();
    this.clearAllMatchActions(true);
    this.ballTrailPoints = [];
    if (this.ballTrailMesh) this.ballTrailMesh.visible = false;

    this.penaltyShootout = {
      active: true,
      round: 1,
      kickIndex: 0,
      kickTeam: 'home',
      defendTeam: 'away',
      homeResults: [],
      awayResults: [],
      homePenScore: 0,
      awayPenScore: 0,
      shooterName: this.getCaptainName(),
      keeperName: this.players.find((p) => p.team === 'away' && p.isGK)?.name || 'Doelman',
      phase: 'aiming',
      awaitingUserKick: true,
      awaitingUserDive: false,
      lastOutcome: null,
      winner: null,
      countdown: 6.5,
    };

    matchAudio.startStadiumAmbience();
    matchAudio.setCrowdTension(0.88);
    matchAudio.playWhistle(false);
    this.onSendEvent?.({ type: 'whistle', isLong: false });
    this.prepareNextPenaltyKick();
    const introPen = 'Zenuwslopende strafschoppenreeks in het Mijnstadion! Wie houdt het hoofd koel?';
    this.commentary = 'STRAFSCHOPPENREEKS! Kies een hoek en trap raak!';
    matchAudio.speakCommentary(introPen, true, 'intro');
    this.emitMultiplayerSnapshotNow();
    this.emitHud(true);
  }

  public submitPenaltyKick(zone: PenaltyZone, power = 0.78, fromRemote = false): void {
    const pen = this.penaltyShootout;
    if (!pen || !pen.active || pen.phase !== 'aiming') return;
    if (this.multiplayerRole === 'guest' && !fromRemote) {
      this.guestPenSubmittedKickIdx = pen.kickIndex;
      pen.awaitingUserKick = false;
      pen.awaitingUserDive = false;
      this.emitHud(true);
      return;
    }
    if (fromRemote && pen.kickTeam !== 'away' && !this.isCoop()) return;
    if (!fromRemote && this.is1v1Host() && pen.kickTeam === 'away') return;

    this.penKickPlan.shotZone = zone;
    this.penKickPlan.power = THREE.MathUtils.clamp(power, 0.45, 0.98);
    if (!this.penKickPlan.diveZone && !this.is1v1Host() && pen.defendTeam === 'away') {
      // AI keeper chooses corner
      const zones: PenaltyZone[] = ['left', 'center', 'right'];
      this.penKickPlan.diveZone = zones[Math.floor(Math.random() * zones.length)];
    }
    if (this.penKickPlan.diveZone) {
      this.launchPenaltyKickAnimation();
    } else {
      pen.awaitingUserKick = false;
      this.emitMultiplayerSnapshotNow();
      this.emitHud(true);
    }
  }

  public submitPenaltyDive(zone: PenaltyZone, fromRemote = false): void {
    const pen = this.penaltyShootout;
    if (!pen || !pen.active || pen.phase !== 'aiming') return;
    if (this.multiplayerRole === 'guest' && !fromRemote) {
      this.guestPenSubmittedKickIdx = pen.kickIndex;
      pen.awaitingUserKick = false;
      pen.awaitingUserDive = false;
      this.emitHud(true);
      return;
    }
    if (fromRemote && pen.defendTeam !== 'away' && !this.isCoop()) return;
    if (!fromRemote && this.is1v1Host() && pen.defendTeam === 'away') return;

    this.penKickPlan.diveZone = zone;
    if (!this.penKickPlan.shotZone && pen.kickTeam === 'away' && !this.is1v1Host()) {
      const zones: PenaltyZone[] = ['left', 'center', 'right'];
      this.penKickPlan.shotZone = zones[Math.floor(Math.random() * zones.length)];
      this.penKickPlan.power = 0.65 + Math.random() * 0.25;
    }
    if (this.penKickPlan.shotZone) {
      this.launchPenaltyKickAnimation();
    } else {
      pen.awaitingUserDive = false;
      this.emitMultiplayerSnapshotNow();
      this.emitHud(true);
    }
  }

  private prepareNextPenaltyKick(): void {
    const pen = this.penaltyShootout;
    if (!pen) return;

    const kickTeam: 'home' | 'away' = pen.kickIndex % 2 === 0 ? 'home' : 'away';
    const defendTeam: 'home' | 'away' = kickTeam === 'home' ? 'away' : 'home';
    pen.kickTeam = kickTeam;
    pen.defendTeam = defendTeam;
    pen.round = Math.floor(pen.kickIndex / 2) + 1;
    pen.phase = 'aiming';
    pen.lastOutcome = null;
    pen.countdown = 6.5;

    const shooters = this.players.filter((p) => p.team === kickTeam && !p.isGK);
    const takerIdx = Math.floor(pen.kickIndex / 2) % Math.max(1, shooters.length);
    const shooter = shooters[takerIdx] || shooters[0] || this.players[1];
    const keeper =
      this.players.find((p) => p.team === defendTeam && p.isGK) ||
      this.players.find((p) => p.team === defendTeam)!;

    pen.shooterName = shooter.name;
    pen.keeperName = keeper.name;

    const is1v1 = this.is1v1Host();
    pen.awaitingUserKick = kickTeam === 'home';
    pen.awaitingUserDive = kickTeam === 'away' && !is1v1 ? true : false;
    if (is1v1) {
      pen.awaitingUserKick = kickTeam === 'home';
      pen.awaitingUserDive = defendTeam === 'home';
    }

    const spotX = this.pitchHalfX - (this.matchMode === 'futsal' ? 6.0 : 9.15);
    this.ballPos.set(spotX, BALL_RADIUS, 0);
    this.prevBallPos.copy(this.ballPos);
    this.ballVel.set(0, 0, 0);
    this.ballSpin.set(0, 0, 0);

    for (const pl of this.players) {
      pl.vx = 0;
      pl.vz = 0;
      pl.tackleTimer = 0;
      pl.diveTimer = 0;
      pl.stumbleTimer = 0;
      if (pl === shooter) {
        pl.x = spotX - 2.3;
        pl.z = -0.35;
        pl.facing = Math.PI / 2;
      } else if (pl === keeper) {
        pl.x = this.pitchHalfX - 0.35;
        pl.z = 0;
        pl.facing = -Math.PI / 2;
      } else {
        // Line up remaining teammates & opponents cleanly around center circle
        const idx = this.players.indexOf(pl);
        const angle = (idx / Math.max(1, this.players.length)) * Math.PI * 2;
        pl.x = -2.0 + Math.cos(angle) * 5.2;
        pl.z = Math.sin(angle) * 5.2;
        pl.facing = Math.PI / 2;
      }
      pl.prevX = pl.x;
      pl.prevZ = pl.z;
      pl.prevFacing = pl.facing;
    }

    this.penKickPlan = {
      shooter,
      keeper,
      shotZone: null,
      diveZone: null,
      power: 0.78,
      phaseTimer: 0,
      ballTravelTime: 0,
      resolved: false,
      outcome: 'scored',
      targetX: this.pitchHalfX + 0.6,
      targetY: 1.05,
      targetZ: 0,
    };

    if (kickTeam === 'home') {
      this.controlledPlayer = shooter;
      if (is1v1) this.awayControlledPlayer = keeper;
    } else if (is1v1) {
      this.awayControlledPlayer = shooter;
      this.controlledPlayer = keeper;
    }
  }

  private launchPenaltyKickAnimation(): void {
    const pen = this.penaltyShootout;
    const plan = this.penKickPlan;
    if (!pen || !plan.shooter || !plan.keeper) return;

    const shotZone = plan.shotZone || 'center';
    const diveZone = plan.diveZone || 'center';
    const spotX = this.pitchHalfX - (this.matchMode === 'futsal' ? 6.0 : 9.15);

    const zMap: Record<PenaltyZone, number> = {
      left: -this.goalHalfZ + 0.68,
      center: (Math.random() - 0.5) * 0.65,
      right: this.goalHalfZ - 0.68,
    };
    const isOverpowered = plan.power > 0.94 && Math.random() < 0.45;
    const targetZ = zMap[shotZone] + (Math.random() - 0.5) * 0.36;
    const targetY = isOverpowered ? this.goalHeight + 0.65 : 0.75 + plan.power * 1.15;
    const saved = !isOverpowered && shotZone === diveZone;

    plan.outcome = isOverpowered ? 'missed' : saved ? 'saved' : 'scored';
    plan.targetX = this.pitchHalfX + 0.5;
    plan.targetY = targetY;
    plan.targetZ = targetZ;
    plan.resolved = false;
    plan.phaseTimer = 0.55; // Brief run-up before strike

    pen.phase = 'running';
    pen.awaitingUserKick = false;
    pen.awaitingUserDive = false;

    const shooter = plan.shooter;
    const dx = spotX - shooter.x;
    const dz = -shooter.z;
    shooter.facing = Math.atan2(dx, dz);
    this.emitMultiplayerSnapshotNow();
    this.emitHud(true);
  }

  private stepPenaltyShootout(dt: number): void {
    const pen = this.penaltyShootout;
    const plan = this.penKickPlan;
    if (!pen || !pen.active || !plan.shooter || !plan.keeper) return;

    if (pen.phase === 'aiming') {
      pen.countdown = Math.max(0, pen.countdown - dt);
      // In Solo/Co-Op AI vs Home GK, let AI prepare quickly after user picks dive or timeout
      if (pen.countdown <= 0) {
        const zones: PenaltyZone[] = ['left', 'center', 'right'];
        if (!plan.shotZone) plan.shotZone = zones[Math.floor(Math.random() * zones.length)];
        if (!plan.diveZone) plan.diveZone = zones[Math.floor(Math.random() * zones.length)];
        this.launchPenaltyKickAnimation();
      }
      return;
    }

    if (pen.phase === 'running') {
      plan.phaseTimer -= dt;
      const spotX = this.pitchHalfX - (this.matchMode === 'futsal' ? 6.0 : 9.15);
      const shooter = plan.shooter;
      const dx = spotX - 0.48 - shooter.x;
      const dz = -shooter.z;
      const d = Math.hypot(dx, dz) || 1;
      shooter.vx = (dx / d) * 3.8;
      shooter.vz = (dz / d) * 3.8;
      shooter.x += shooter.vx * dt;
      shooter.z += shooter.vz * dt;

      if (plan.phaseTimer <= 0) {
        shooter.vx = 0;
        shooter.vz = 0;
        pen.phase = 'flight';
        plan.ballTravelTime = 0;

        const shotSpd = 15.2 + plan.power * 4.2;
        const kdx = plan.targetX - this.ballPos.x;
        const kdz = plan.targetZ - this.ballPos.z;
        const kd = Math.hypot(kdx, kdz) || 1;
        const tFlight = kd / shotSpd;
        const vy = (plan.targetY - BALL_RADIUS + 0.5 * this.modeProfile.gravity * tFlight * tFlight) / Math.max(0.25, tFlight);
        this.kickBall(shooter, (kdx / kd) * shotSpd, vy, (kdz / kd) * shotSpd, 0.96, 'shoot', {
          spinY: plan.shotZone === 'left' ? -5.0 : plan.shotZone === 'right' ? 5.0 : 0,
          topSpin: 4.0,
        });

        // Trigger Keeper dive
        const gk = plan.keeper;
        const diveZone = plan.diveZone || 'center';
        if (diveZone !== 'center') {
          const diveDirZ = diveZone === 'right' ? 1 : -1;
          gk.diveTimer = 1.05;
          gk.diveVx = 0;
          gk.diveVz = diveDirZ * 5.2;
          const anim = diveZone === 'right' ? 'gk_dive_left' : 'gk_dive_right';
          gk.rig.playAction(anim);
          this.onSendEvent?.({ type: 'action', playerIdx: this.players.indexOf(gk), anim });
        } else {
          gk.rig.playAction('gk_catch');
        }
      }
      return;
    }

    if (pen.phase === 'flight') {
      plan.ballTravelTime += dt;
      this.ballVel.y -= this.modeProfile.gravity * dt;
      this.ballPos.addScaledVector(this.ballVel, dt);
      if (this.ballPos.y < BALL_RADIUS) {
        this.ballPos.y = BALL_RADIUS;
        this.ballVel.y = -this.ballVel.y * 0.4;
      }

      const gk = plan.keeper;
      if (gk.diveTimer > 0) {
        gk.diveTimer = Math.max(0, gk.diveTimer - dt);
        if (gk.diveTimer > 0.35) {
          gk.z = THREE.MathUtils.clamp(gk.z + (gk.diveVz || 0) * dt, -this.goalHalfZ + 0.4, this.goalHalfZ - 0.4);
        }
      }

      if (!plan.resolved && this.ballPos.x >= this.pitchHalfX - 0.55) {
        plan.resolved = true;
        if (plan.outcome === 'saved') {
          this.ballVel.set(-5.8, 2.8, (plan.diveZone === 'left' ? -1 : 1) * 4.5);
          matchAudio.playGkCatch();
          matchAudio.playCrowdOoh();
          this.onSendEvent?.({ type: 'catch' });
        } else if (plan.outcome === 'scored' && this.ballPos.y < this.goalHeight) {
          this.pitchCtrl?.triggerGoalNetRipple(1, this.ballPos.z, this.ballPos.y, 1.15);
          this.pitchCtrl?.triggerGoalCelebrationFx(
            1,
            pen.kickTeam === 'home' ? '#00A859' : this.opponent.primaryColor
          );
          matchAudio.playNetSwish();
          matchAudio.playCrowdCheer();
          this.ballVel.multiplyScalar(0.28);
        } else {
          plan.outcome = 'missed';
          matchAudio.playCrowdOoh();
        }
        this.resolvePenaltyShotOutcome();
      }
      return;
    }

    if (pen.phase === 'result') {
      this.ballVel.y -= this.modeProfile.gravity * dt;
      this.ballPos.addScaledVector(this.ballVel, dt);
      if (this.ballPos.y < BALL_RADIUS) {
        this.ballPos.y = BALL_RADIUS;
        this.ballVel.y = 0;
        this.ballVel.x *= Math.pow(0.15, dt);
        this.ballVel.z *= Math.pow(0.15, dt);
      }

      plan.phaseTimer -= dt;
      if (plan.phaseTimer <= 0) {
        // Check shootout winner
        const hCount = pen.homeResults.length;
        const aCount = pen.awayResults.length;
        let winner: 'home' | 'away' | null = null;
        if (hCount <= 5 && aCount <= 5) {
          const hRem = 5 - hCount;
          const aRem = 5 - aCount;
          if (pen.homePenScore > pen.awayPenScore + aRem) winner = 'home';
          else if (pen.awayPenScore > pen.homePenScore + hRem) winner = 'away';
        } else if (hCount === aCount && pen.homePenScore !== pen.awayPenScore) {
          winner = pen.homePenScore > pen.awayPenScore ? 'home' : 'away';
        }

        if (winner) {
          pen.winner = winner;
          pen.phase = 'finished';
          pen.active = false;
          this.status = 'fulltime';
          if (winner === 'home') {
            this.matchCoinsEarned += 25;
            this.showHighlightToast('STRAFSCHOPPEN GEWONNEN!', '+25 Bonus Munten!', 'gold');
            this.commentary = `HOUTHALEN WINT DE STRAFSCHOPPEN (${pen.homePenScore}-${pen.awayPenScore})!!`;
            matchAudio.playGoalCelebration();
            matchAudio.speakCommentary(
              `Houthalen wint de strafschoppenreeks! Wat een ontknoping!`,
              true,
              plan.outcome === 'saved' ? 'penaltySave' : 'goalHome'
            );
          } else {
            this.commentary = `${this.opponent.shortName} wint de strafschoppen (${pen.homePenScore}-${pen.awayPenScore}).`;
            matchAudio.speakCommentary(
              `${this.opponent.name} trekt aan het langste eind in de strafschoppen.`,
              true,
              'goalAway'
            );
          }
          matchAudio.playWhistle(true);
          this.onSendEvent?.({ type: 'whistle', isLong: true });
          this.emitMultiplayerSnapshotNow();
          this.emitHud(true);
          return;
        }

        pen.kickIndex++;
        this.prepareNextPenaltyKick();
        this.emitMultiplayerSnapshotNow();
        this.emitHud(true);
      }
    }
  }

  private resolvePenaltyShotOutcome(): void {
    const pen = this.penaltyShootout;
    const plan = this.penKickPlan;
    if (!pen) return;

    pen.phase = 'result';
    pen.lastOutcome = plan.outcome;
    plan.phaseTimer = 2.0;

    if (pen.kickTeam === 'home') {
      pen.homeResults = [...pen.homeResults, plan.outcome];
      if (plan.outcome === 'scored') pen.homePenScore++;
    } else {
      pen.awayResults = [...pen.awayResults, plan.outcome];
      if (plan.outcome === 'scored') pen.awayPenScore++;
    }

    if (plan.outcome === 'scored') {
      plan.shooter?.rig.playAction('celebrate');
      const line = matchAudio.pickCommentaryLine(
        'penaltyGoal',
        `Raak! ${pen.shooterName} schiet de strafschop ijskoud binnen!`
      );
      this.commentary = line;
      matchAudio.speakCommentary(line, true, 'penaltyGoal');
    } else if (plan.outcome === 'saved') {
      const line = matchAudio.pickCommentaryLine(
        'penaltySave',
        `Gepakt! ${pen.keeperName} ranselt die strafschop uit de hoek!`
      );
      this.commentary = line;
      matchAudio.speakCommentary(line, true, 'penaltySave');
    } else {
      this.commentary = `MIS! ${pen.shooterName} mikt naast of over het doel!`;
      matchAudio.speakCommentary(`Oei, naast het doel geschoten!`, true, 'post');
    }
    this.emitMultiplayerSnapshotNow();
    this.emitHud(true);
  }

  public cycleCameraMode(): CameraPreset {
    if (!this.initialized || this.disposed) return this.cameraMode;
    const order: CameraPreset[] = ['tele', 'pro', 'aerial'];
    const idx = order.indexOf(this.cameraMode);
    this.cameraMode = order[(idx + 1) % order.length];
    this.emitHud(true);
    return this.cameraMode;
  }

  public setPaused(paused: boolean): void {
    if (!this.initialized || this.disposed) return;
    if (this.multiplayerRole && this.mpSyncPhase !== 'ready') return;
    if (this.status === 'fulltime' || this.status === 'halftime') return;
    if (this.multiplayerRole === 'guest') {
      this.onSendEvent?.({ type: 'pause', paused });
      return;
    }
    this.status = paused ? 'paused' : 'playing';
    if (paused) {
      this.activeChargeType = 'none';
      this.activeChargeLob = false;
      this.chargeLevel = 0;
      this.drawIsDrawing = false;
      matchAudio.stopStadiumAmbience();
    } else {
      matchAudio.startStadiumAmbience();
      matchAudio.prewarmCommentary();
      if (this.kickoffWhistlePending && this.introTimer <= 0) {
        this.kickoffWhistlePending = false;
        matchAudio.playWhistle(false);
        this.onSendEvent?.({ type: 'whistle', isLong: false });
        const line = matchAudio.pickCommentaryLine('intro', `Welkom in het Mijnstadion! ${this.commentary}`);
        matchAudio.speakCommentary(line, true, 'intro');
      }
    }
    this.emitMultiplayerSnapshotNow();
    this.emitHud(true);
  }

  public resumeSecondHalf(): void {
    if (!this.initialized || this.disposed) return;
    if (this.status !== 'halftime') return;
    if (this.multiplayerRole === 'guest') {
      this.onSendEvent?.({ type: 'resume_half' });
      return;
    }
    this.half = 2;
    this.status = 'playing';
    this.clearAllMatchActions(true);
    const secondHalfKickoff: 'home' | 'away' =
      this.firstHalfKickoffTeam === 'home' ? 'away' : 'home';
    this.resetKickoff(secondHalfKickoff);
    const secondHalfKickoffName =
      secondHalfKickoff === 'home' ? 'Houthalen VV U12' : this.opponent.name;
    this.commentary = `Tweede helft! Teams wisselen van speelhelft — aftrap voor ${secondHalfKickoffName}!`;
    this.showHighlightToast('2E HELFT', 'Teams wisselen van speelhelft!', 'sky');
    matchAudio.startStadiumAmbience();
    matchAudio.playWhistle(false);
    matchAudio.speakCommentary(
      'De tweede helft gaat van start! Beide ploegen wisselen van speelhelft.',
      true,
      'intro'
    );
    this.onSendEvent?.({ type: 'whistle', isLong: false });
    this.emitMultiplayerSnapshotNow();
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

  private findClosestPlayerToBall(
    team: 'home' | 'away',
    includeGk = false,
    exclude?: SimPlayer,
    exclude2?: SimPlayer
  ): SimPlayer {
    return this.findClosestPlayerToPoint(team, this.ballPos.x, this.ballPos.z, includeGk, exclude, exclude2);
  }

  private findClosestPlayerToPoint(
    team: 'home' | 'away',
    px: number,
    pz: number,
    includeGk = false,
    exclude?: SimPlayer,
    exclude2?: SimPlayer,
    exclude3?: SimPlayer
  ): SimPlayer {
    let best =
      this.players.find((p) => p.team === team && p !== exclude && p !== exclude2 && p !== exclude3 && (includeGk || !p.isGK)) ||
      this.players.find((p) => p.team === team && p !== exclude && p !== exclude2 && p !== exclude3) ||
      this.players.find((p) => p.team === team)!;
    let bestScore = Infinity;
    for (const p of this.players) {
      if (p.team !== team || p === exclude || p === exclude2 || p === exclude3) continue;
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

  private findBestSwitchTarget(
    team: 'home' | 'away',
    exclude?: SimPlayer,
    exclude2?: SimPlayer
  ): SimPlayer {
    let best = this.findClosestPlayerToBall(team, false, exclude, exclude2);
    let bestScore = Infinity;
    const ownGoalDir = -this.getAttackDir(team);
    for (const p of this.players) {
      if (p.team !== team || p.isGK || p === exclude || p === exclude2) continue;
      const intercept = this.computeIncomingIntercept(p);
      const d = Math.min(
        intercept.dist,
        Math.hypot(p.x - this.ballPos.x, p.z - this.ballPos.z)
      );
      const isGoalSide = (p.x - this.ballPos.x) * ownGoalDir > -0.6;
      const goalSideBonus = isGoalSide ? -1.15 : 0.45;
      const dx = intercept.x - p.x;
      const dz = intercept.z - p.z;
      const dd = Math.hypot(dx, dz) || 1;
      const velAlign = (p.vx * dx + p.vz * dz) / (dd * Math.max(1, p.speedBase));
      const score = d + goalSideBonus - velAlign * 0.55;
      if (score < bestScore) {
        bestScore = score;
        best = p;
      }
    }
    return best;
  }

  private isPointPassLaneBlocked(
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
    myTeam: 'home' | 'away'
  ): boolean {
    const abx = toX - fromX;
    const abz = toZ - fromZ;
    const lenSq = abx * abx + abz * abz;
    if (lenSq < 1e-4) return false;
    for (const opp of this.players) {
      if (opp.team === myTeam) continue;
      const apx = opp.x - fromX;
      const apz = opp.z - fromZ;
      const t = (apx * abx + apz * abz) / lenSq;
      if (t <= 0.12 || t >= 0.92) continue;
      const cx = fromX + abx * t;
      const cz = fromZ + abz * t;
      if (Math.hypot(opp.x - cx, opp.z - cz) < 1.55) {
        return true;
      }
    }
    return false;
  }

  private isPassLaneBlocked(from: SimPlayer, to: SimPlayer): boolean {
    return this.isPointPassLaneBlocked(from.x, from.z, to.x, to.z, from.team);
  }

  private findBestPassTarget(from: SimPlayer, avoidMarked = false, powerHint = 0.35): SimPlayer | null {
    const rawIn = this.getInputForActor(from);
    const inMag = !avoidMarked ? Math.hypot(rawIn.x, rawIn.z) : 0;
    const dirX = inMag > 0.16 ? rawIn.x / inMag : Math.sin(from.facing);
    const dirZ = inMag > 0.16 ? rawIn.z / inMag : Math.cos(from.facing);
    const attackDir = this.getAttackDir(from.team);
    let best: SimPlayer | null = null;
    let bestScore = -Infinity;

    // Power-sensitive ideal pass distance: quick taps prefer close mates, longer holds find deeper runs
    const idealDist = THREE.MathUtils.lerp(7.5, 21.0, THREE.MathUtils.clamp(powerHint, 0, 1));

    for (const mate of this.players) {
      if (mate.team !== from.team || mate === from) continue;
      if (from.isGK && mate.isGK) continue;
      const dx = mate.x - from.x;
      const dz = mate.z - from.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1.25 || dist > 38) continue;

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
        const aimWeight = inMag > 0.16 ? 4.15 : 2.75;
        const distFit = -Math.abs(dist - idealDist) * 0.038;
        const forwardBonus = progressX * 0.035;
        const markAdjust = oppInfo.dist < 1.5 ? -0.45 : 0.35;
        const blockAdjust = laneBlocked ? -0.45 : 0.32;
        const gkPenalty = mate.isGK && progressX < 0 ? (inMag > 0.16 ? -0.85 : -1.4) : 0;
        score = dot * aimWeight + distFit + forwardBonus + markAdjust + blockAdjust + gkPenalty;
      }

      if (score > bestScore) {
        bestScore = score;
        best = mate;
      }
    }
    return best;
  }

  private performAiShot(actor: SimPlayer): void {
    const attackDir = this.getAttackDir(actor.team);
    const goalX = attackDir * this.pitchHalfX;
    const oppGk = this.players.find((pl) => pl.team !== actor.team && pl.isGK);
    const gkZ = oppGk ? oppGk.z : 0;
    const cornerSign = gkZ >= 0 ? -1 : 1;
    const diffCfg = AI_DIFFICULTY_CONFIGS[this.difficulty];
    const isAiOpponent = actor.team === 'away' && !this.awayLineup;
    const aimSpread = isAiOpponent
      ? this.difficulty === 'easy'
        ? (Math.random() - 0.5) * 2.4
        : this.difficulty === 'hard'
          ? 0
          : (Math.random() - 0.5) * 0.95
      : 0;
    const aimZ = THREE.MathUtils.clamp(
      cornerSign * (1.35 + Math.random() * 1.65) + aimSpread,
      -this.goalHalfZ - 0.5,
      this.goalHalfZ + 0.5
    );

    const sdx = goalX - this.ballPos.x;
    const sdz = aimZ - this.ballPos.z;
    const sd = Math.hypot(sdx, sdz) || 1;
    const shotScale = isAiOpponent ? diffCfg.aiShotScale : 1.0;
    const shotSpd = (10.4 + Math.random() * 3.2 + (actor.shootStat - 75) * 0.045) * shotScale;
    const loft = 1.2 + Math.random() * 1.75;

    this.kickBall(actor, (sdx / sd) * shotSpd, loft, (sdz / sd) * shotSpd, 0.88, 'shoot');
    this.lastShotTimestamp = performance.now();
    if (actor.team === 'home') {
      this.homeShots++;
      if (Math.abs(aimZ) <= this.goalHalfZ) this.homeShotsOnTarget++;
      const st = this.playerStatsMap.get(actor.id);
      if (st) st.shots++;
      this.addPlayerRating(actor.id, 0.12);
      this.commentary = this.nextLine('ai_home_shot', [
        `${actor.name} haalt verwoestend uit richting doel!`,
        `Geplaatst schot van ${actor.name} naar de verste hoek!`,
        `${actor.name} zoekt de ruimte en trapt scherp op het kader!`,
        `Snelle draai van ${actor.name} en meteen gevuurd!`,
      ]);
      if (Math.abs(aimZ) <= this.goalHalfZ) {
        matchAudio.speakCommentary(
          matchAudio.pickCommentaryLine('shot', this.commentary),
          false,
          'shot'
        );
      }
    } else {
      this.awayShots++;
      if (Math.abs(aimZ) <= this.goalHalfZ) this.awayShotsOnTarget++;
      this.commentary = this.nextLine('ai_away_shot', [
        `Gevaarlijk schot van ${this.opponent.shortName}!`,
        `Opletten! Poging op doel van ${this.opponent.shortName}.`,
        `${this.opponent.shortName} probeert het vanuit de tweede lijn!`,
      ]);
      if (Math.abs(aimZ) <= this.goalHalfZ) {
        matchAudio.speakCommentary(this.commentary, false, 'shot');
      }
    }
  }

  private kickBall(
    actor: SimPlayer,
    vx: number,
    vy: number,
    vz: number,
    powerSound = 0.7,
    action: 'pass' | 'shoot' | 'header' | 'gk_punt' | 'throw_in' = 'pass',
    spinOpts?: { spinY?: number; topSpin?: number }
  ): void {
    let effVx = vx;
    let effVy = vy;
    let effVz = vz;
    if (this.matchMode === 'futsal') {
      if (action === 'pass' && effVy < 3.4) {
        effVx *= this.modeProfile.passSpeedMul;
        effVz *= this.modeProfile.passSpeedMul;
        if (effVy > 0) effVy *= 0.82;
      } else if (action === 'shoot' && effVy < 6.0) {
        effVx *= this.modeProfile.shotSpeedMul;
        effVz *= this.modeProfile.shotSpeedMul;
      }
    }
    this.ballVel.set(effVx, effVy, effVz);
    const hSpd = Math.hypot(effVx, effVz) || 1;
    const topSpin = spinOpts?.topSpin ?? 0;
    const spinY = spinOpts?.spinY ?? 0;
    // Topspin / backspin vector is perpendicular to horizontal velocity in XZ plane
    this.ballSpin.set((-effVz / hSpd) * topSpin, spinY, (effVx / hSpd) * topSpin);

    actor.kickAnim = 0.42;
    actor.touchCooldown = 0.28;
    actor.aiHoldTimer = 0;
    actor.rig.playAction(action);
    if (this.multiplayerRole === 'host' && this.onSendEvent) {
      this.onSendEvent({ type: 'action', playerIdx: this.players.indexOf(actor), anim: action });
      this.onSendEvent({ type: 'kick', power: powerSound });
    }
    if (action === 'shoot' || action === 'header') {
      this.lastShotSpeedKmh = Math.round(Math.hypot(vx, vy * 0.65, vz) * 3.6);
    }
    if (actor.team === 'home' && this.lastTouchPlayer && this.lastTouchPlayer !== actor) {
      this.prevHomeTouchPlayer = this.lastTouchPlayer;
    }
    this.drawLastPossessionActorId = null;
    if (this.kickoffAwaitingTouch && actor.team === this.kickoffTeam) {
      this.kickoffAwaitingTouch = false;
      this.emitMultiplayerSnapshotNow();
      this.emitHud(true);
    }
    this.lastTouchTeam = actor.team;
    this.lastTouchPlayer = actor;
    this.lastTouchAction = action;
    if (action !== 'throw_in') {
      this.spawnDust(this.ballPos.x, 0, this.ballPos.z, 6, 3.0);
    }
    matchAudio.playKick(powerSound);
  }

  private computeIncomingIntercept(p: SimPlayer): { x: number; z: number; dist: number; t: number } {
    const vx = this.ballVel.x;
    const vz = this.ballVel.z;
    const hSq = vx * vx + vz * vz;
    let t = 0;

    if (this.ballPos.y > 0.65 || this.ballVel.y > 1.35) {
      // Solve 0.5 * g * t^2 - vy * t - (y - 0.35) = 0 for remaining air flight to chest/foot height
      const g = this.modeProfile.gravity;
      const dy = Math.max(0, this.ballPos.y - 0.35);
      const disc = this.ballVel.y * this.ballVel.y + 2 * g * dy;
      const tLand = (this.ballVel.y + Math.sqrt(Math.max(0, disc))) / g;
      t = THREE.MathUtils.clamp(tLand * 0.94, 0, 1.85);
    } else if (hSq > 0.35) {
      const tRay = ((p.x - this.ballPos.x) * vx + (p.z - this.ballPos.z) * vz) / hSq;
      t = THREE.MathUtils.clamp(tRay, 0, 1.35);
    }

    const drag = this.ballPos.y > 0.55 ? 0.96 : 0.88;
    const ix = THREE.MathUtils.clamp(this.ballPos.x + vx * t * drag, -this.pitchHalfX + 0.7, this.pitchHalfX - 0.7);
    const iz = THREE.MathUtils.clamp(this.ballPos.z + vz * t * drag, -this.pitchHalfZ + 0.7, this.pitchHalfZ - 0.7);
    return { x: ix, z: iz, dist: Math.hypot(ix - p.x, iz - p.z), t };
  }

  private isOpponentControllingBall(team: 'home' | 'away'): boolean {
    if (this.gkHolder) return this.gkHolder.team !== team;
    if (this.setPiece.type !== 'none') return this.setPiece.team !== team;
    if (this.ballPos.y >= 1.55) return false;
    let closestOpp = Infinity;
    let closestOwn = Infinity;
    for (const pl of this.players) {
      if (pl.isGK) continue;
      const d = Math.hypot(pl.x - this.ballPos.x, pl.z - this.ballPos.z);
      if (pl.team === team) {
        if (d < closestOwn) closestOwn = d;
      } else {
        if (d < closestOpp) closestOpp = d;
      }
    }
    return (
      closestOpp < 1.52 &&
      (this.lastTouchTeam !== team || closestOpp + 0.14 < closestOwn)
    );
  }

  private performSlidingTackle(actor: SimPlayer): void {
    if (
      actor.isGK ||
      this.setPiece.type !== 'none' ||
      this.gkHolder ||
      actor.tackleTimer > 0.14 ||
      actor.tackleCooldown > 0 ||
      actor.stumbleTimer > 0
    ) {
      return;
    }
    const leadT = this.ballVel.lengthSq() > 2.0 ? 0.10 : 0;
    const targetX = this.ballPos.x + this.ballVel.x * leadT;
    const targetZ = this.ballPos.z + this.ballVel.z * leadT;
    const dx = targetX - actor.x;
    const dz = targetZ - actor.z;
    const dist = Math.hypot(dx, dz);
    const rawIn = this.getWorldMoveInput(actor);
    const inMag = Math.hypot(rawIn.x, rawIn.z);
    if (dist > 0.18 && dist < 8.5) {
      let aimX = dx / dist;
      let aimZ = dz / dist;
      if (inMag > 0.25 && dist > 2.8) {
        const ix = rawIn.x / inMag;
        const iz = rawIn.z / inMag;
        if (aimX * ix + aimZ * iz > 0.45) {
          aimX = aimX * 0.72 + ix * 0.28;
          aimZ = aimZ * 0.72 + iz * 0.28;
        }
      }
      actor.facing = Math.atan2(aimX, aimZ);
    } else if (inMag > 0.25) {
      actor.facing = Math.atan2(rawIn.x, rawIn.z);
    }
    actor.tackleTimer = 0.54;
    actor.tackleCooldown = 0.72;
    actor.tackleWonBall = false;
    actor.tackleHitVictim = false;
    actor.touchCooldown = 0;
    actor.vx = Math.sin(actor.facing) * (actor.speedBase * 1.58);
    actor.vz = Math.cos(actor.facing) * (actor.speedBase * 1.58);
    actor.rig.playAction('tackle');
    this.onSendEvent?.({ type: 'action', playerIdx: this.players.indexOf(actor), anim: 'tackle' });
    this.onSendEvent?.({ type: 'kick', power: 0.48 });
    this.spawnDust(actor.x, 0, actor.z, 12, 4.0);
    this.spawnTurfScuff(actor.x, actor.z, actor.facing, 1.35);
    matchAudio.playKick(0.5);
    this.commentary = this.nextLine('slide_attempt', [
      `Felle sliding van ${actor.name}!`,
      `${actor.name} zet de sliding in!`,
      `Daar gaat ${actor.name} naar de grond voor de bal!`,
    ]);
  }

  private executePass(actor: SimPlayer, isThrough: boolean, avoidMarked = false): void {
    const target = this.findBestPassTarget(actor, avoidMarked);
    const attackDir = this.getAttackDir(actor.team);
    let dirX = actor.isGK ? attackDir : Math.sin(actor.facing);
    let dirZ = actor.isGK ? 0 : Math.cos(actor.facing);
    let speed = isThrough ? 10.6 : 9.0;

    if (target) {
      const leadX = isThrough ? attackDir * 3.0 : target.vx * 0.35;
      const leadZ = target.vz * 0.35;
      const dx = target.x + leadX - this.ballPos.x;
      const dz = target.z + leadZ - this.ballPos.z;
      const dist = Math.hypot(dx, dz) || 1;
      dirX = dx / dist;
      dirZ = dz / dist;
      speed = THREE.MathUtils.clamp(
        dist * (isThrough ? 0.74 : 0.68) + 3.8,
        isThrough ? 8.2 : 7.2,
        isThrough ? 14.6 : 12.8
      );
      this.passTargetPlayer = target;
      this.passTargetTimer = 1.5;
      this.assignControlOnPass(actor, target);
      if (actor.team === 'home' && !target.isGK) {
        this.commentary = isThrough
          ? `${actor.name} met een steekpass op ${target.name}!`
          : `Strakke pass van ${actor.name} naar ${target.name}.`;
      }
    } else {
      this.passTargetPlayer = null;
      this.passTargetTimer = 0;
    }

    this.kickBall(actor, dirX * speed, isThrough ? 2.6 : 0.85, dirZ * speed, 0.65, 'pass');

    if (actor.team === 'home') {
      this.homePasses++;
      this.resetAwayPassStreak();
      this.awaitingComboPassReceipt = true;
      this.comboPasserId = actor.id;
      const st = this.playerStatsMap.get(actor.id);
      if (st) st.passes++;
      this.addPlayerRating(actor.id, 0.08);
    } else {
      this.awayPasses++;
      this.resetHomePassStreak();
      if (this.is1v1Host()) {
        this.awaitingAwayComboPassReceipt = true;
        this.awayComboPasserId = actor.id;
      }
    }
  }

  private executeHeaderPass(p: SimPlayer, power: number, isThrough: boolean): void {
    const team = p.team;
    if (team === 'home') {
      this.registerHomePassReceipt(p);
      this.resetAwayPassStreak();
    } else {
      this.registerAwayPassReceipt(p);
      this.resetHomePassStreak();
    }
    const rawIn = this.getInputForActor(p);
    const target = this.findBestPassTarget(p, false);
    const inputMag = Math.hypot(rawIn.x, rawIn.z);
    let dirX = inputMag > 0.2 ? rawIn.x / inputMag : Math.sin(p.facing);
    let dirZ = inputMag > 0.2 ? rawIn.z / inputMag : Math.cos(p.facing);

    if (target) {
      const leadX = isThrough ? this.getAttackDir(team) * 2.6 : target.vx * 0.28;
      const leadZ = target.vz * 0.28;
      const dx = target.x + leadX - this.ballPos.x;
      const dz = target.z + leadZ - this.ballPos.z;
      const dist = Math.hypot(dx, dz) || 1;
      dirX = dx / dist;
      dirZ = dz / dist;
      if (!target.isGK) {
        this.passTargetPlayer = target;
        this.passTargetTimer = 1.4;
        this.assignControlOnPass(p, target);
      }
    }

    p.facing = Math.atan2(dirX, dirZ);
    const norm = THREE.MathUtils.clamp(power / 0.74, 0.30, 1.0);
    const speed = THREE.MathUtils.lerp(8.2, 13.0, norm);
    const vy = 1.4 + norm * 1.3;

    this.kickBall(p, dirX * speed, vy, dirZ * speed, 0.78, 'header');
    if (team === 'home') {
      this.homePasses++;
      this.awaitingComboPassReceipt = true;
      this.comboPasserId = p.id;
      const st = this.playerStatsMap.get(p.id);
      if (st) st.passes++;
      this.addPlayerRating(p.id, 0.12);
    } else {
      this.awayPasses++;
      this.resetHomePassStreak();
      if (this.is1v1Host()) {
        this.awaitingAwayComboPassReceipt = true;
        this.awayComboPasserId = p.id;
      }
    }
    matchAudio.triggerHaptic(16);
    this.commentary = target
      ? `Knappe koppass van ${p.name} naar ${target.name}!`
      : `${p.name} kopt de bal door!`;
  }

  private executeHeaderShot(p: SimPlayer, power: number): void {
    const team = p.team;
    if (team === 'home') {
      this.registerHomePassReceipt(p);
      this.resetAwayPassStreak();
    } else {
      this.registerAwayPassReceipt(p);
      this.resetHomePassStreak();
    }
    const attackDir = this.getAttackDir(team);
    const rawIn = this.getInputForActor(p);
    const smoothZ = this.getSmoothZForActor(p);
    const isDefensiveHalf = p.x * attackDir < -3.0;
    const isSuper =
      !isDefensiveHalf && (team === 'home' ? this.comboCharged : this.is1v1Host() && this.awayComboCharged);
    const overcharged = !isSuper && power > 0.86;
    const excess = overcharged ? (power - 0.86) / 0.14 : 0;
    const norm = THREE.MathUtils.clamp(power / 0.82, 0.25, 1.0);

    if (isDefensiveHalf) {
      const clearZ = Math.abs(rawIn.z) > 0.2 ? rawIn.z * 8.0 : Math.sign(p.z || 1) * 6.5;
      const dx = attackDir * 8.0 - this.ballPos.x;
      const dz = clearZ - this.ballPos.z;
      const dist = Math.hypot(dx, dz) || 1;
      const clearSpeed = 10.8 + norm * 3.8;
      p.facing = Math.atan2(dx, dz);
      this.kickBall(p, (dx / dist) * clearSpeed, 3.2 + norm * 1.6, (dz / dist) * clearSpeed, 0.85, 'header');
      if (team === 'home') {
        this.homeTackles++;
        const st = this.playerStatsMap.get(p.id);
        if (st) st.tackles++;
        this.addPlayerRating(p.id, 0.16);
      } else {
        this.awayTackles++;
      }
      matchAudio.triggerHaptic(18);
      this.commentary = `${p.name} kopt de bal knap weg uit het gevaar!`;
      return;
    }

    if (isSuper) {
      if (team === 'home') {
        this.comboCharged = false;
        this.resetHomePassStreak();
        this.matchCoinsEarned += 15;
      } else {
        this.awayComboCharged = false;
        this.resetAwayPassStreak();
      }
    }

    const aimInputZ = Math.abs(rawIn.z) > 0.08 ? rawIn.z : smoothZ;
    let aimZ = THREE.MathUtils.clamp(aimInputZ * 3.1, -3.1, 3.1);
    if (Math.abs(aimInputZ) < 0.12) {
      const oppGk = this.players.find((pl) => pl.team !== team && pl.isGK);
      aimZ = ((oppGk?.z ?? 0) >= 0 ? -1 : 1) * 2.25;
    }
    const sprayZ = overcharged ? (Math.random() - 0.5) * (1.8 + excess * 2.6) : 0;

    const dx = attackDir * (this.pitchHalfX + 0.5) - this.ballPos.x;
    const dz = aimZ + sprayZ - this.ballPos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const shotSpeed =
      (10.6 + norm * 5.8 + (p.shootStat - 75) * 0.05) * (isSuper ? 1.24 : 1.0);
    const loft = overcharged ? 4.4 + excess * 3.4 : isSuper ? 0.42 : 0.22 + norm * 1.05;

    p.facing = Math.atan2(dx, dz);
    this.kickBall(p, (dx / dist) * shotSpeed, loft, (dz / dist) * shotSpeed, isSuper ? 1.0 : 0.94, 'header', {
      topSpin: 6.4,
      spinY: -aimInputZ * 4.5,
    });
    if (team === 'home') {
      this.homeShots++;
      if (!overcharged && Math.abs(aimZ) <= this.goalHalfZ) this.homeShotsOnTarget++;
      const st = this.playerStatsMap.get(p.id);
      if (st) st.shots++;
      this.addPlayerRating(p.id, overcharged ? 0.04 : isSuper ? 0.28 : 0.16);
    } else {
      this.awayShots++;
      if (!overcharged && Math.abs(aimZ) <= this.goalHalfZ) this.awayShotsOnTarget++;
    }
    matchAudio.triggerHaptic(isSuper ? [25, 25, 35] : 22);
    this.lastShotTimestamp = performance.now();
    if (isSuper) {
      this.cameraShake = 0.26;
      this.spawnDust(this.ballPos.x, this.ballPos.y, this.ballPos.z, 16, 4.2);
      matchAudio.playPowerShotBoom();
      this.showHighlightToast(
        'SUPERKOPBAL!',
        `${p.name} kopt keihard richting doel!${team === 'home' ? ' +15 Munten' : ''}`,
        'red',
        this.is1v1Host() ? team : undefined
      );
      this.commentary = `Krachtige kopstoot van ${p.name} richting doel!`;
      matchAudio.speakCommentary(this.commentary, false, 'shot');
    } else {
      this.commentary = overcharged
        ? `${p.name} kopt net over de lat!`
        : this.nextLine('header', [
            `Kopbal van ${p.name} richting doel!`,
            `${p.name} zet het hoofd tegen die voorzet!`,
            `Goede timing in de lucht van ${p.name}!`,
          ]);
      if (!overcharged) matchAudio.speakCommentary(this.commentary, false, 'shot');
    }
  }

  private executePlayerPass(
    power: number,
    isThrough: boolean,
    isLob: boolean,
    actor: SimPlayer = this.controlledPlayer
  ): void {
    const p = actor;
    const team = p.team;
    const attackDir = this.getAttackDir(team);
    const rawIn = this.getWorldMoveInput(p);
    const distBall = Math.hypot(p.x - this.ballPos.x, p.z - this.ballPos.z);
    if (this.isBallInHeaderRange(distBall, p)) {
      this.executeHeaderPass(p, power, isThrough);
      return;
    }
    if (isThrough && this.isOpponentControllingBall(team)) {
      this.performSlidingTackle(p);
      return;
    }
    if (distBall > 3.25 || this.ballPos.y >= 1.95) {
      if (isThrough) {
        this.performSlidingTackle(p);
      } else {
        const seat = this.getPlayerSeat(p);
        const otherHuman = this.isCoop()
          ? seat === 'remote'
            ? this.controlledPlayer
            : this.awayControlledPlayer
          : undefined;
        const closest = this.findBestSwitchTarget(team, p, otherHuman);
        if (closest && closest !== p && closest !== otherHuman && !closest.isGK) {
          if (seat === 'remote') this.awayControlledPlayer = closest;
          else if (team === 'home') this.controlledPlayer = closest;
          else this.awayControlledPlayer = closest;
          this.ensureDistinctCoopSeats();
        }
      }
      return;
    }

    const norm = THREE.MathUtils.clamp(power / 0.78, 0.24, 1.0);
    const target = this.findBestPassTarget(p, false, norm);
    const inputMag = Math.hypot(rawIn.x, rawIn.z);
    let dirX = inputMag > 0.16 ? rawIn.x / inputMag : Math.sin(p.facing);
    let dirZ = inputMag > 0.16 ? rawIn.z / inputMag : Math.cos(p.facing);

    let targetDist = 11.5;
    if (target) {
      const baseDist = Math.hypot(target.x - this.ballPos.x, target.z - this.ballPos.z);
      const estSpd = THREE.MathUtils.clamp(baseDist * 0.62 + 6.8, 8.6, 15.0);
      const tFlight = THREE.MathUtils.clamp(baseDist / estSpd, 0.14, 1.2);
      const leadX = (isThrough ? attackDir * 2.5 : 0) + target.vx * tFlight * 0.54;
      const leadZ = target.vz * tFlight * 0.54;
      const aimX = THREE.MathUtils.clamp(target.x + leadX, -this.pitchHalfX + 1.0, this.pitchHalfX - 1.0);
      const aimZ = THREE.MathUtils.clamp(target.z + leadZ, -this.pitchHalfZ + 1.0, this.pitchHalfZ - 1.0);
      const dx = aimX - this.ballPos.x;
      const dz = aimZ - this.ballPos.z;
      const dist = Math.hypot(dx, dz) || 1;
      dirX = dx / dist;
      dirZ = dz / dist;
      targetDist = dist;
    }

    p.facing = Math.atan2(dirX, dirZ);

    let speed: number;
    let vy: number;
    const isLobOver = isLob && power > 0.94;

    let isWingSwitch = false;
    let isBackpassToGk = false;
    if (isLobOver) {
      const excess = (power - 0.94) / 0.06;
      speed = 12.4 + excess * 2.0;
      vy = 9.8 + excess * 1.8;
      this.commentary = `Hoge dieptebal van ${p.name}!`;
    } else if (isLob) {
      speed = THREE.MathUtils.clamp(6.4 + norm * 5.6 + targetDist * 0.14, 6.8, 12.8);
      const tFlight = THREE.MathUtils.clamp(targetDist / Math.max(5.6, speed * 0.90), 0.52, 1.68);
      vy = THREE.MathUtils.clamp(
        (1.48 - this.ballPos.y + 0.5 * this.modeProfile.gravity * tFlight * tFlight) / tFlight,
        5.5,
        12.4
      );
      isWingSwitch = Boolean(target && Math.abs(target.z - p.z) > 8.0);
      this.commentary = target
        ? isWingSwitch
          ? `Schitterende flankwissel van ${p.name} naar ${target.name}!`
          : `Fraaie boogpass van ${p.name} op ${target.name}!`
        : `Hoge lobpass van ${p.name}!`;
    } else {
      // Snappy assisted ground & through pass calibrated for effortless quick taps & crisp driven passes
      const passStatScale = 1 + THREE.MathUtils.clamp((p.passStat - 78) * 0.008, -0.05, 0.18);
      const distSpd = THREE.MathUtils.clamp(targetDist * 0.68 + 5.6, 8.2, 14.8);
      const chargeSpd = THREE.MathUtils.lerp(isThrough ? 9.6 : 8.6, isThrough ? 15.6 : 14.6, norm);
      const blendedSpd = THREE.MathUtils.lerp(distSpd, chargeSpd, 0.50);
      speed = (target ? (norm > 0.58 ? Math.max(blendedSpd, chargeSpd * 0.95) : blendedSpd) : chargeSpd) * passStatScale;
      vy = isThrough ? 1.15 + norm * 0.85 : 0.34 + norm * 0.40;
      isWingSwitch = Boolean(target && !target.isGK && Math.abs(target.z - p.z) > 8.5);
      isBackpassToGk = Boolean(target && target.isGK);
      if (isBackpassToGk && target) {
        this.commentary = this.nextLine('pass_to_gk', [
          `${p.name} speelt rustig terug op doelman ${target.name}.`,
          `Veiligheid voorop: ${p.name} legt breed terug naar ${target.name}.`,
        ]);
      } else if (target) {
        this.commentary = isThrough
          ? this.nextLine('pass_through', [
              `${p.name} met een schitterende steekpass op ${target.name}!`,
              `Diepte gezocht door ${p.name}, knappe pass op ${target.name}!`,
            ])
          : isWingSwitch
            ? `Knappe flankwissel van ${p.name} naar ${target.name}!`
            : norm > 0.65
              ? `Strakke crosspass van ${p.name} naar ${target.name}!`
              : this.nextLine('pass_short', [
                  `Korte tik van ${p.name} op ${target.name}.`,
                  `Vlot combinatiespel tussen ${p.name} en ${target.name}.`,
                  `Driehoekje via ${target.name}, netjes rondgespeeld.`,
                ]);
      } else {
        this.commentary = `Pass van ${p.name}.`;
      }
    }

    if (target && !target.isGK) {
      this.passTargetPlayer = target;
      const estAirTime = isLob
        ? THREE.MathUtils.clamp(targetDist / Math.max(5.2, speed * 0.90), 0.7, 1.9)
        : THREE.MathUtils.clamp(targetDist / Math.max(6.4, speed), 0.45, 1.65);
      this.passTargetTimer = estAirTime + 0.65;
      this.assignControlOnPass(p, target);
    } else {
      this.passTargetPlayer = null;
      this.passTargetTimer = 0;
    }

    if (team === 'home') {
      this.registerHomePassReceipt(p);
      this.resetAwayPassStreak();
    } else {
      this.registerAwayPassReceipt(p);
      this.resetHomePassStreak();
    }
    const passSpin = isLob ? { topSpin: -5.5, spinY: (rawIn.z || 0) * 3.2 } : { topSpin: 1.8 };
    this.kickBall(p, dirX * speed, vy, dirZ * speed, 0.65, 'pass', passSpin);
    if (
      team === 'home' &&
      target &&
      !isBackpassToGk &&
      (isThrough || isLob || isWingSwitch || (this.homePasses > 1 && this.homePasses % 3 === 0))
    ) {
      matchAudio.speakCommentary(
        matchAudio.pickCommentaryLine('buildup', this.commentary),
        false,
        'buildup'
      );
    }
    if (team === 'home') {
      this.homePasses++;
      this.awaitingComboPassReceipt = true;
      this.comboPasserId = p.id;
      const st = this.playerStatsMap.get(p.id);
      if (st) st.passes++;
      this.addPlayerRating(p.id, 0.08);
    } else {
      this.awayPasses++;
      this.resetHomePassStreak();
      if (this.is1v1Host()) {
        this.awaitingAwayComboPassReceipt = true;
        this.awayComboPasserId = p.id;
      }
    }
  }

  private executeShotOrTackle(
    power: number,
    isLob = false,
    actor: SimPlayer = this.controlledPlayer
  ): void {
    const p = actor;
    const team = p.team;
    if (team === 'home') {
      this.registerHomePassReceipt(p);
      this.resetAwayPassStreak();
    } else {
      this.registerAwayPassReceipt(p);
      this.resetHomePassStreak();
    }
    const attackDir = this.getAttackDir(team);
    const rawIn = this.getWorldMoveInput(p);
    const smoothZ = this.getSmoothZForActor(p);
    const distBall = Math.hypot(p.x - this.ballPos.x, p.z - this.ballPos.z);

    if (this.isBallInHeaderRange(distBall, p)) {
      this.executeHeaderShot(p, power);
      return;
    }

    if (this.isOpponentControllingBall(team)) {
      this.performSlidingTackle(p);
      return;
    }

    if (distBall < 2.45 && this.ballPos.y < 2.25) {
      const isSuper = team === 'home' ? this.comboCharged : this.is1v1Host() && this.awayComboCharged;
      if (isSuper) {
        if (team === 'home') {
          this.comboCharged = false;
          this.resetHomePassStreak();
          this.matchCoinsEarned += 15;
        } else {
          this.awayComboCharged = false;
          this.resetAwayPassStreak();
        }
      }

      const aimInputZ = Math.abs(rawIn.z) > 0.08 ? rawIn.z : smoothZ;
      let aimZ = THREE.MathUtils.clamp(aimInputZ * 3.1, -3.1, 3.1);
      if (isSuper && Math.abs(aimInputZ) < 0.14) {
        const oppGk = this.players.find((pl) => pl.team !== team && pl.isGK);
        const cornerSign = (oppGk?.z ?? 0) >= 0 ? -1 : 1;
        aimZ = cornerSign * 2.55;
      }

      const overcharged = !isSuper && power > (isLob ? 0.80 : 0.84);
      const excess = overcharged ? (power - 0.82) / 0.18 : 0;
      const nearOpp = this.findNearestOpponentInfo(p.x, p.z, team);
      const pressureJitter = nearOpp.dist < 2.4 && !isSuper ? (Math.random() - 0.5) * 1.1 : 0;
      const sprayZ = overcharged
        ? (Math.random() - 0.5) * (2.0 + excess * 3.0)
        : pressureJitter;

      const dx = attackDir * (this.pitchHalfX + 0.5) - this.ballPos.x;
      const dz = aimZ + sprayZ - this.ballPos.z;
      const dist = Math.hypot(dx, dz) || 1;

      let shotSpeed: number;
      let loft: number;

      if (isLob && !isSuper) {
        if (overcharged) {
          shotSpeed = 11.4 + excess * 3.2;
          const tFlight = THREE.MathUtils.clamp(dist / (shotSpeed * 0.9), 0.62, 1.45);
          const targetY = 3.1 + excess * 2.3;
          loft = (targetY - this.ballPos.y + 0.5 * this.modeProfile.gravity * tFlight * tFlight) / tFlight;
          this.commentary = `Te lang ingehouden! De lob van ${p.name} vliegt over!`;
        } else {
          // Realistic lob physics: close 1v1 chips drop neatly behind an out-of-goal GK,
          // while long-range lobs lose arc precision and hang up for the keeper to catch/tip.
          const norm = THREE.MathUtils.clamp(power / 0.80, 0.18, 1.0);
          const isLongLob = dist > 14.0;
          shotSpeed = (isLongLob ? 9.2 : 7.6) + norm * 3.8;
          const tFlight = THREE.MathUtils.clamp(dist / Math.max(5.8, shotSpeed * 0.92), 0.60, 1.54);
          const targetY = isLongLob ? 2.15 + norm * 0.65 : norm < 0.30 ? 1.15 : 1.72;
          loft = (targetY - this.ballPos.y + 0.5 * this.modeProfile.gravity * tFlight * tFlight) / tFlight;
          this.commentary = this.nextLine('lob', [
            `Subtiele stiftbal van ${p.name} richting doel!`,
            `${p.name} probeert de doelman te lobben!`,
            `Handige chip van ${p.name} over de doelman!`,
          ]);
        }
      } else if (overcharged) {
        shotSpeed = 15.0 + excess * 4.2;
        loft = 4.4 + excess * 4.6;
        this.commentary = this.nextLine('overcharged', [
          `Te veel kracht! ${p.name} schiet hoog over het doel!`,
          `${p.name} krijgt de bal niet omlaag en mikt over de lat!`,
          `Ver over! ${p.name} raakt de bal te hard.`,
        ]);
      } else if (isSuper) {
        const norm = THREE.MathUtils.clamp(power / 0.85, 0.55, 1.0);
        shotSpeed = (14.2 + norm * 4.4 + (p.shootStat - 75) * 0.085) * 1.16;
        loft = isLob ? 3.1 : 1.10 + norm * 0.90;
        this.cameraShake = 0.28;
        this.spawnDust(this.ballPos.x, this.ballPos.y, this.ballPos.z, 18, 4.5);
        matchAudio.playPowerShotBoom();
        matchAudio.triggerHaptic([26, 28, 40]);
        this.showHighlightToast(
          'SUPERKNAL!!',
          `${p.name} haalt verwoestend uit!${team === 'home' ? ' +15 Munten' : ''}`,
          'red',
          this.is1v1Host() ? team : undefined
        );
        this.commentary = this.nextLine('supershot', [
          `Snoeiharde uithaal van ${p.name}!`,
          `Wat een krachtige knal van ${p.name} op doel!`,
          `${p.name} haalt vol uit vanaf randje zestien!`,
        ]);
      } else {
        const norm = THREE.MathUtils.clamp(power / 0.82, 0.12, 1.0);
        const isDriven = norm > 0.62;
        shotSpeed = 8.8 + norm * 6.4 + (p.shootStat - 75) * 0.09;
        loft = isDriven ? 0.52 + norm * 1.48 : 0.62 + norm * 1.75;
        this.commentary =
          norm > 0.65
            ? this.nextLine('hardshot', [
                `Stevige trap van ${p.name} richting doel!`,
                `${p.name} probeert het met een laag schot op doel!`,
                `Scherpe uithaal van ${p.name} tussen de palen!`,
                `Verwoestend schot van ${p.name} vanaf de zestien!`,
              ])
            : this.nextLine('placedshot', [
                `${p.name} plaatst de bal gericht op doel!`,
                `${p.name} kiest de hoek en drukt af!`,
                `Kans voor ${p.name}! Geplaatst schot richting de doelman.`,
                `${p.name} krult de bal gevaarlijk naar de verste paal!`,
              ]);
      }

      const curveMult = isSuper ? 1.45 : Math.abs(aimInputZ) > 0.20 ? 1.28 : 1.0;
      const curveSpinY =
        isLob && !isSuper
          ? -aimInputZ * 2.4
          : THREE.MathUtils.clamp(
              curveMult * (-aimInputZ * 8.8 + (p.shootStat - 75) * 0.05 * -Math.sign(aimInputZ || 1)),
              -12.2,
              12.2
            );
      const topSpinVal = isLob && !isSuper ? -7.8 : overcharged ? -2.0 : isSuper ? 10.5 : 6.8;

      this.kickBall(
        p,
        (dx / dist) * shotSpeed,
        loft,
        (dz / dist) * shotSpeed,
        isSuper || overcharged ? 1.0 : 0.92,
        'shoot',
        { spinY: curveSpinY, topSpin: topSpinVal }
      );
      this.lastShotTimestamp = performance.now();
      if (team === 'home') {
        this.homeShots++;
        if (!overcharged && Math.abs(aimZ) <= this.goalHalfZ) this.homeShotsOnTarget++;
        const st = this.playerStatsMap.get(p.id);
        if (st) st.shots++;
        this.addPlayerRating(p.id, overcharged ? 0.02 : isSuper ? 0.25 : 0.12);
      } else {
        this.awayShots++;
        if (!overcharged && Math.abs(aimZ) <= this.goalHalfZ) this.awayShotsOnTarget++;
      }
      if (!overcharged && Math.abs(aimZ) <= this.goalHalfZ && (!isLob || dist <= 16.5)) {
        const spoken = matchAudio.pickCommentaryLine('shot', this.commentary);
        matchAudio.speakCommentary(spoken, false, 'shot');
      }
    } else {
      this.performSlidingTackle(p);
    }
  }

  private releaseGkDistribution(
    gk: SimPlayer,
    mode: 'punt' | 'throw',
    power = 0.65,
    isLob = false
  ): void {
    this.gkHolder = null;
    this.gkHoldTimer = 0;
    this.outOfBoundsCooldown = 0.42;
    gk.touchCooldown = 0.48;

    const attackDir = this.getAttackDir(gk.team);
    const mates = this.players.filter((m) => m.team === gk.team && !m.isGK);

    if (mode === 'throw') {
      const isHumanGk =
        gk === this.controlledPlayer || (this.is1v1Host() && gk === this.awayControlledPlayer);
      const gkIn = isHumanGk ? this.getInputForActor(gk) : { x: 0, z: 0 };
      const hasAim = isHumanGk && Math.hypot(gkIn.x, gkIn.z) > 0.2;
      const target = this.findBestPassTarget(gk, !hasAim) || mates[0];
      let dirX = attackDir;
      let dirZ = 0;
      let speed = 9.8;
      if (target) {
        const dx = target.x + target.vx * 0.25 - this.ballPos.x;
        const dz = target.z + target.vz * 0.25 - this.ballPos.z;
        const d = Math.hypot(dx, dz) || 1;
        dirX = dx / d;
        dirZ = dz / d;
        speed = THREE.MathUtils.clamp(d * 0.72 + 4.4, 8.2, 13.4);
        this.passTargetPlayer = target;
        this.passTargetTimer = 1.5;
        if (gk.team === 'home') {
          if (this.isCoop() && target === this.awayControlledPlayer) {
            const alt = this.findClosestPlayerToPoint('home', target.x, target.z, false, gk, this.awayControlledPlayer);
            if (alt) this.controlledPlayer = alt;
          } else {
            this.controlledPlayer = target;
          }
        } else if (this.is1v1Host()) {
          this.awayControlledPlayer = target;
        }
      }
      this.ballPos.set(gk.x + dirX * 0.65, 1.15, gk.z + dirZ * 0.65);
      this.kickBall(gk, dirX * speed, isLob ? 5.2 : 1.05, dirZ * speed, 0.55, 'pass');
      this.commentary = `${gk.name} gooit de bal snel uit naar ${target?.name || 'de verdediging'}.`;
    } else {
      // Drop-kick / Uitstampen!
      let target: SimPlayer | null = null;
      let bestScore = -Infinity;
      for (const m of mates) {
        const prog = (m.x - gk.x) * attackDir;
        const opp = this.findNearestOpponentInfo(m.x, m.z, gk.team);
        const sc = prog * 0.9 + Math.min(opp.dist, 5) * 1.4;
        if (sc > bestScore) {
          bestScore = sc;
          target = m;
        }
      }

      const rawIn = this.getInputForActor(gk);
      const aimMag = gk.team === 'home' || this.is1v1Host() ? Math.hypot(rawIn.x, rawIn.z) : 0;
      let dirX = attackDir;
      let dirZ = target ? THREE.MathUtils.clamp((target.z - gk.z) / 22, -0.45, 0.45) : 0;
      if (aimMag > 0.2) {
        dirX = attackDir * Math.max(0.55, Math.abs(rawIn.x));
        dirZ = rawIn.z * 0.65;
      } else if (target) {
        const dx = target.x + attackDir * 2.5 - gk.x;
        const dz = target.z - gk.z;
        const d = Math.hypot(dx, dz) || 1;
        dirX = dx / d;
        dirZ = dz / d;
      }
      const dNorm = Math.hypot(dirX, dirZ) || 1;
      dirX /= dNorm;
      dirZ /= dNorm;

      const norm = THREE.MathUtils.clamp(power, 0.35, 1.0);
      const speed = THREE.MathUtils.lerp(13.8, 19.2, norm);
      const vy = THREE.MathUtils.lerp(7.2, 9.4, norm);

      this.ballPos.set(gk.x + dirX * 0.72, 0.85, gk.z + dirZ * 0.72);
      this.kickBall(gk, dirX * speed, vy, dirZ * speed, 0.95, 'gk_punt');
      matchAudio.triggerHaptic(22);

      if (gk.team === 'home') {
        const receiver =
          target ||
          this.findClosestPlayerToPoint('home', gk.x + attackDir * 14, gk.z, false);
        if (receiver) {
          this.passTargetPlayer = receiver;
          this.passTargetTimer = 1.9;
          if (this.isCoop() && receiver === this.awayControlledPlayer) {
            const alt = this.findClosestPlayerToPoint('home', receiver.x, receiver.z, false, gk, this.awayControlledPlayer);
            if (alt) this.controlledPlayer = alt;
          } else {
            this.controlledPlayer = receiver;
          }
        }
      } else if (this.is1v1Host()) {
        const receiver =
          target ||
          this.findClosestPlayerToPoint('away', gk.x + attackDir * 14, gk.z, false);
        if (receiver) {
          this.passTargetPlayer = receiver;
          this.passTargetTimer = 1.9;
          this.awayControlledPlayer = receiver;
        }
      }
      this.commentary = `Machtige uittrap van ${gk.name}!`;
    }
    this.emitHud(true);
  }

  private startThrowIn(team: 'home' | 'away', spotX: number, spotZ: number, withWhistle = true): void {
    const signZ = spotZ >= 0 ? 1 : -1;
    const clampedX = THREE.MathUtils.clamp(spotX, -this.pitchHalfX + 1.8, this.pitchHalfX - 1.8);
    const lineZ = signZ * this.pitchHalfZ;

    const taker = this.findClosestPlayerToPoint(team, clampedX, lineZ, false);
    const isHumanTeam = team === 'home' || this.is1v1Host();
    this.setPiece = {
      type: 'throwin',
      team,
      taker,
      spotX: clampedX,
      spotZ: lineZ,
      timer: isHumanTeam ? 7.5 : 1.1,
    };

    for (const p of this.players) {
      p.vx = 0;
      p.vz = 0;
      // Clear any opponents or extra players crowding right on top of the throw-in spot
      if (p !== taker && !p.isGK) {
        const dSpot = Math.hypot(p.x - clampedX, p.z - lineZ);
        if (dSpot < 3.4) {
          p.z = signZ * (this.pitchHalfZ - 3.6);
        }
      }
    }

    taker.x = clampedX;
    taker.z = signZ * (this.pitchHalfZ + 0.36);
    taker.facing = signZ > 0 ? Math.PI : 0;
    this.ballPos.set(taker.x, 1.66, signZ * (this.pitchHalfZ + 0.14));
    this.ballVel.set(0, 0, 0);
    this.ballSpin.set(0, 0, 0);
    this.advantageState = null;
    this.gkHolder = null;
    this.clearPendingCharges();

    // Position 2 teammates in open throwing lanes
    const attackDir = this.getAttackDir(team);
    const mates = this.players
      .filter((p) => p.team === team && !p.isGK && p !== taker)
      .sort((a, b) => Math.hypot(a.x - clampedX, a.z - lineZ) - Math.hypot(b.x - clampedX, b.z - lineZ));
    if (mates[0]) {
      mates[0].x = THREE.MathUtils.clamp(clampedX + attackDir * 5.2, -this.pitchHalfX + 2.5, this.pitchHalfX - 2.5);
      mates[0].z = signZ * (this.pitchHalfZ - 4.4);
    }
    if (mates[1]) {
      mates[1].x = THREE.MathUtils.clamp(clampedX - attackDir * 4.5, -this.pitchHalfX + 2.5, this.pitchHalfX - 2.5);
      mates[1].z = signZ * (this.pitchHalfZ - 6.8);
    }

    for (const p of this.players) {
      p.prevX = p.x;
      p.prevZ = p.z;
      p.prevFacing = p.facing;
    }
    this.prevBallPos.copy(this.ballPos);

    if (team === 'home') {
      if (!(this.isCoop() && taker === this.awayControlledPlayer)) {
        this.controlledPlayer = taker;
      }
      this.commentary = `Ingooi voor Houthalen! ${taker.name} staat klaar langs de lijn.`;
      this.triggerCoachReaction('point', {
        category: 'throwin_home',
        lines: ['Vrijlopen!', 'Snel gooien!', 'Naar voren!'],
        duration: 2.6,
        priority: 4,
        cooldown: 9,
      });
    } else {
      if (this.is1v1Host()) this.awayControlledPlayer = taker;
      this.commentary = `Ingooi voor ${this.opponent.shortName}.`;
      this.triggerCoachReaction('tactic', {
        category: 'throwin_away',
        lines: ['Kort dekken!', 'Blijf opletten!'],
        duration: 2.4,
        priority: 4,
        cooldown: 11,
      });
    }
    if (withWhistle) {
      matchAudio.playWhistle(false);
      this.onSendEvent?.({ type: 'whistle', isLong: false });
    }
    if (team === 'home' && this.playStyle === 'draw3d') {
      this.drawLobEnabled = false;
      this.enterDrawFreeze('setpiece');
    } else {
      this.emitHud(true);
    }
  }

  private startCornerKick(team: 'home' | 'away', spotX: number, spotZ: number, withWhistle = true): void {
    const signX = spotX >= 0 ? 1 : -1;
    const signZ = spotZ >= 0 ? 1 : -1;
    const cX = signX * (this.pitchHalfX - 0.45);
    const cZ = signZ * (this.pitchHalfZ - 0.45);

    const outfield = this.players.filter((p) => p.team === team && !p.isGK);
    const taker =
      outfield.find((p) => p.slotIndex === 4 || p.slotIndex === 5) || outfield[0];

    const isHumanTeam = team === 'home' || this.is1v1Host();
    this.setPiece = {
      type: 'corner',
      team,
      taker,
      spotX: cX,
      spotZ: cZ,
      timer: isHumanTeam ? 8.5 : 1.3,
    };

    taker.x = cX + signX * 0.42;
    taker.z = cZ + signZ * 0.42;
    taker.vx = 0;
    taker.vz = 0;
    taker.facing = Math.atan2(signX * (this.pitchHalfX - 6.5) - taker.x, -taker.z);
    this.ballPos.set(cX, BALL_RADIUS, cZ);
    this.ballVel.set(0, 0, 0);
    this.ballSpin.set(0, 0, 0);
    this.advantageState = null;
    this.gkHolder = null;
    this.clearPendingCharges();

    // Tactical Corner Box Setup ordered by tactical role (restverdediging + box attackers):
    // Sort attacking outfielders from deepest defender -> highest attacker along attack axis (signX).
    const attSorted = outfield
      .filter((p) => p !== taker)
      .sort((a, b) => this.getTargetHomeX(a) * signX - this.getTargetHomeX(b) * signX);
    const attTactic = team === 'home' ? this.homeTactic : this.awayTactic;
    const restDepthBoost = attTactic === 'defensive' ? -3.0 : attTactic === 'attacking' ? 2.5 : 0;

    // 0: Deepest defender stays firmly in own half as counter-sweeper
    // 1: Second defender holds halfway line opposite channel (2-man restverdediging)
    // 2: Holding midfielder/3rd defender screens edge of box for second balls
    // 3..5: Attacking midfielders & strikers attack far post, near post & 6-yard box
    const attTargets = [
      { x: -signX * (9.5 - restDepthBoost * 0.6), z: -signZ * 2.2 },
      { x: -signX * (2.4 - restDepthBoost * 0.5), z: signZ * 4.6 },
      {
        x:
          attTactic === 'defensive'
            ? signX * 3.5
            : signX * (this.pitchHalfX - 13.8),
        z: -signZ * 1.8,
      },
      { x: signX * (this.pitchHalfX - 8.2), z: -signZ * 3.4 },
      { x: signX * (this.pitchHalfX - 5.8), z: -signZ * 1.1 },
      { x: signX * (this.pitchHalfX - 4.7), z: signZ * 2.1 },
    ];
    attSorted.forEach((p, idx) => {
      const t = attTargets[Math.min(idx, attTargets.length - 1)];
      p.x = t.x;
      p.z = t.z;
      p.vx = 0;
      p.vz = 0;
      p.facing = Math.atan2(signX * this.pitchHalfX - p.x, -p.z);
    });

    // Defending team sorted from deepest defender -> highest striker along defAttackDir (-signX):
    // Defenders protect near post/6-yard box, midfielders guard penalty spot/short option,
    // and attackers stay upfield near midfield as counter-attack outlets.
    const defAttackDir = -signX;
    const defOutfield = this.players
      .filter((p) => p.team !== team && !p.isGK)
      .sort((a, b) => this.getTargetHomeX(a) * defAttackDir - this.getTargetHomeX(b) * defAttackDir);
    const defTargets = [
      { x: signX * (this.pitchHalfX - 2.6), z: signZ * 1.6 },
      { x: signX * (this.pitchHalfX - 4.4), z: -0.2 },
      { x: signX * (this.pitchHalfX - 6.2), z: -signZ * 2.4 },
      { x: signX * (this.pitchHalfX - 7.8), z: signZ * 2.2 },
      { x: signX * (this.pitchHalfX - 10.6), z: signZ * 4.2 },
      { x: signX * 7.5, z: -signZ * 3.6 },
      { x: signX * 1.5, z: signZ * 2.4 },
    ];
    defOutfield.forEach((p, idx) => {
      const t = defTargets[Math.min(idx, defTargets.length - 1)];
      p.x = t.x;
      p.z = t.z;
      p.vx = 0;
      p.vz = 0;
      p.facing = Math.atan2(cX - p.x, cZ - p.z);
    });

    const defGk = this.players.find((p) => p.team !== team && p.isGK);
    if (defGk) {
      defGk.x = signX * (this.pitchHalfX - 1.25);
      defGk.z = signZ * 0.65;
      defGk.vx = 0;
      defGk.vz = 0;
    }

    for (const p of this.players) {
      p.prevX = p.x;
      p.prevZ = p.z;
      p.prevFacing = p.facing;
    }
    this.prevBallPos.copy(this.ballPos);

    if (team === 'home') {
      if (!(this.isCoop() && taker === this.awayControlledPlayer)) {
        this.controlledPlayer = taker;
      }
      this.commentary = this.nextLine('corner_home', [
        `Hoekschop voor Houthalen! ${taker.name} slingert de bal voor doel!`,
        `${taker.name} zet de bal bij de hoekvlag, de koppers staan klaar.`,
        `Hoekschop voor Houthalen vanaf de flank door ${taker.name}!`,
      ]);
      matchAudio.speakCommentary(matchAudio.pickCommentaryLine('corner', this.commentary), false, 'corner');
      this.triggerCoachReaction('point', {
        category: 'corner_home',
        lines: ['Tweede paal!', 'Goed voor doel!', 'Nu koppen, jongens!'],
        duration: 3.1,
        priority: 4,
        cooldown: 6,
      });
    } else {
      if (this.is1v1Host()) this.awayControlledPlayer = taker;
      this.commentary = `Hoekschop voor ${this.opponent.shortName}. Goed opletten in de zestien!`;
      matchAudio.speakCommentary(this.commentary, false, 'corner');
      this.triggerCoachReaction('angry', {
        category: 'corner_away',
        lines: ['Goed markeren!', 'Bij de man blijven!', 'Zestien dicht!'],
        duration: 3.0,
        priority: 4,
        cooldown: 6,
      });
    }
    if (withWhistle) {
      matchAudio.playWhistle(false);
      this.onSendEvent?.({ type: 'whistle', isLong: false });
    }
    if (team === 'home' && this.playStyle === 'draw3d') {
      this.drawLobEnabled = true;
      this.enterDrawFreeze('setpiece');
    } else {
      this.emitHud(true);
    }
  }

  private startGoalKick(team: 'home' | 'away', withWhistle = false): void {
    const attackDir = this.getAttackDir(team);
    const signX = -attackDir;
    const spotX = signX * (this.pitchHalfX - 4.6);
    const spotZ = this.ballPos.z >= 0 ? 2.2 : -2.2;
    const gk = this.players.find((p) => p.team === team && p.isGK) || this.players.find((p) => p.team === team)!;

    const isHumanTeam = team === 'home' || this.is1v1Host();
    this.setPiece = {
      type: 'goalkick',
      team,
      taker: gk,
      spotX,
      spotZ,
      timer: isHumanTeam ? 7.5 : 1.1,
    };

    gk.x = spotX - signX * 0.75;
    gk.z = spotZ;
    gk.vx = 0;
    gk.vz = 0;
    gk.facing = attackDir > 0 ? Math.PI / 2 : -Math.PI / 2;
    this.ballPos.set(spotX, BALL_RADIUS, spotZ);
    this.ballVel.set(0, 0, 0);
    this.ballSpin.set(0, 0, 0);
    this.advantageState = null;
    this.gkHolder = null;
    this.clearPendingCharges();

    for (const p of this.players) {
      if (p === gk || p.isGK) continue;
      if (p.team === team) {
        p.x = THREE.MathUtils.clamp(this.getTargetHomeX(p) * 0.85, -this.pitchHalfX + 9.0, this.pitchHalfX - 9.0);
        p.z = this.getTargetHomeZ(p);
      } else {
        // Push opponents outside penalty box
        p.x = signX === -1
          ? Math.max(p.x, -this.pitchHalfX + 12.0)
          : Math.min(p.x, this.pitchHalfX - 12.0);
      }
      p.vx = 0;
      p.vz = 0;
    }

    for (const p of this.players) {
      p.prevX = p.x;
      p.prevZ = p.z;
      p.prevFacing = p.facing;
    }
    this.prevBallPos.copy(this.ballPos);

    if (team === 'home') {
      this.controlledPlayer = gk;
      this.commentary = `Doelschop voor ${gk.name}. Trap de bal ver het veld in!`;
      this.triggerCoachReaction('tactic', {
        category: 'gk_home',
        lines: ['Rustig opbouwen!', 'Breed maken!', 'Naar de flank!'],
        duration: 2.8,
        priority: 4,
        cooldown: 10,
      });
    } else {
      if (this.is1v1Host()) this.awayControlledPlayer = gk;
      this.commentary = `Doelschop voor ${this.opponent.shortName}.`;
      this.triggerCoachReaction('point', {
        category: 'gk_away',
        lines: ['Hoog druk zetten!', 'Blijf scherp!'],
        duration: 2.6,
        priority: 4,
        cooldown: 12,
      });
    }
    if (withWhistle) {
      matchAudio.playWhistle(false);
      this.onSendEvent?.({ type: 'whistle', isLong: false });
    }
    if (team === 'home' && this.playStyle === 'draw3d') {
      this.drawLobEnabled = false;
      this.enterDrawFreeze('setpiece');
    } else {
      this.emitHud(true);
    }
  }

  private startFreeKick(
    team: 'home' | 'away',
    rawSpotX: number,
    rawSpotZ: number,
    offender?: SimPlayer | null,
    giveYellow = false
  ): void {
    const attackDir = this.getAttackDir(team);
    const targetGoalX = attackDir * this.pitchHalfX;
    let spotX = THREE.MathUtils.clamp(rawSpotX, -this.pitchHalfX + 3.2, this.pitchHalfX - 3.2);
    let spotZ = THREE.MathUtils.clamp(rawSpotZ, -this.pitchHalfZ + 2.2, this.pitchHalfZ - 2.2);

    // If foul occurred right inside the penalty box, place a thrilling direct free kick on the edge of the box
    const distFromTargetLine = (targetGoalX - spotX) * attackDir;
    if (distFromTargetLine < 9.4 && Math.abs(spotZ) < 8.4) {
      spotX = targetGoalX - attackDir * 9.6;
    }

    this.pendingRestart = null;
    this.advantageState = null;
    this.gkHolder = null;
    this.clearPendingCharges();
    this.outOfBoundsCooldown = 0.55;

    const outfield = this.players.filter((pl) => pl.team === team && !pl.isGK);
    const taker =
      outfield.reduce((best, cur) => (cur.shootStat > best.shootStat ? cur : best), outfield[0]) ||
      this.players.find((pl) => pl.team === team)!;

    const isHumanTeam = team === 'home' || this.is1v1Host();
    this.setPiece = {
      type: 'freekick',
      team,
      taker,
      spotX,
      spotZ,
      timer: isHumanTeam ? 9.5 : 1.5,
    };

    const goalDx = targetGoalX - spotX;
    const goalDz = 0 - spotZ;
    const goalDist = Math.hypot(goalDx, goalDz) || 1;
    const gxDir = goalDx / goalDist;
    const gzDir = goalDz / goalDist;

    for (const pl of this.players) {
      pl.vx = 0;
      pl.vz = 0;
      pl.tackleTimer = 0;
      pl.stumbleTimer = 0;
      pl.isWallPlayer = false;
      pl.wallJumpTimer = 0;
    }

    taker.x = spotX - gxDir * 1.15;
    taker.z = spotZ - gzDir * 1.15;
    taker.facing = Math.atan2(gxDir, gzDir);
    this.ballPos.set(spotX, BALL_RADIUS, spotZ);
    this.ballVel.set(0, 0, 0);
    this.ballSpin.set(0, 0, 0);

    // Build a realistic 2-to-3 player defensive wall at 7.0m (U12 distance) when in shooting range
    const defOutfield = this.players
      .filter((pl) => pl.team !== team && !pl.isGK)
      .sort((a, b) => Math.hypot(a.x - spotX, a.z - spotZ) - Math.hypot(b.x - spotX, b.z - spotZ));

    const needWall = goalDist < 24.5;
    const wallCount = needWall ? (goalDist < 17.5 ? 3 : 2) : 0;
    const wallDist = 7.0;
    const perpX = -gzDir;
    const perpZ = gxDir;

    defOutfield.forEach((def, idx) => {
      if (idx < wallCount) {
        const offset = (idx - (wallCount - 1) * 0.5) * 0.72;
        def.x = THREE.MathUtils.clamp(spotX + gxDir * wallDist + perpX * offset, -this.pitchHalfX + 1.5, this.pitchHalfX - 1.5);
        def.z = THREE.MathUtils.clamp(spotZ + gzDir * wallDist + perpZ * offset, -this.pitchHalfZ + 1.5, this.pitchHalfZ - 1.5);
        def.facing = Math.atan2(spotX - def.x, spotZ - def.z);
        def.isWallPlayer = true;
      } else {
        // Keep defenders at least 7.2m from the ball while marking goal-side
        const markX = THREE.MathUtils.clamp(this.getTargetHomeX(def) * 0.7 + spotX * 0.3, -this.pitchHalfX + 3.0, this.pitchHalfX - 3.0);
        const markZ = THREE.MathUtils.clamp(this.getTargetHomeZ(def), -this.pitchHalfZ + 2.0, this.pitchHalfZ - 2.0);
        const md = Math.hypot(markX - spotX, markZ - spotZ);
        if (md < 7.4) {
          def.x = spotX + gxDir * 7.6;
          def.z = THREE.MathUtils.clamp(markZ, -this.pitchHalfZ + 2.0, this.pitchHalfZ - 2.0);
        } else {
          def.x = markX;
          def.z = markZ;
        }
        def.facing = Math.atan2(spotX - def.x, spotZ - def.z);
      }
    });

    // Position teammates in open passing lanes & box runs
    let attSlot = 0;
    for (const mate of outfield) {
      if (mate === taker) continue;
      if (attSlot === 0) {
        mate.x = THREE.MathUtils.clamp(spotX - gxDir * 2.2 + perpX * 4.4, -this.pitchHalfX + 2.5, this.pitchHalfX - 2.5);
        mate.z = THREE.MathUtils.clamp(spotZ - gzDir * 2.2 + perpZ * 4.4, -this.pitchHalfZ + 2.0, this.pitchHalfZ - 2.0);
      } else if (needWall && attSlot <= 2) {
        mate.x = THREE.MathUtils.clamp(targetGoalX - attackDir * (4.5 + attSlot * 2.2), -this.pitchHalfX + 2.5, this.pitchHalfX - 2.5);
        mate.z = attSlot === 1 ? -2.6 : 2.6;
      } else {
        mate.x = THREE.MathUtils.clamp(this.getTargetHomeX(mate) * 0.55 + spotX * 0.45, -this.pitchHalfX + 3.5, this.pitchHalfX - 3.5);
        mate.z = THREE.MathUtils.clamp(this.getTargetHomeZ(mate), -this.pitchHalfZ + 2.0, this.pitchHalfZ - 2.0);
      }
      mate.facing = Math.atan2(targetGoalX - mate.x, -mate.z);
      attSlot++;
    }

    const defGk = this.players.find((pl) => pl.team !== team && pl.isGK);
    if (defGk) {
      defGk.x = targetGoalX - attackDir * 1.1;
      defGk.z = THREE.MathUtils.clamp(-Math.sign(spotZ || 1) * 1.15, -this.goalHalfZ + 0.6, this.goalHalfZ - 0.6);
      defGk.facing = Math.atan2(spotX - defGk.x, spotZ - defGk.z);
    }

    for (const pl of this.players) {
      pl.prevX = pl.x;
      pl.prevZ = pl.z;
      pl.prevFacing = pl.facing;
    }
    this.prevBallPos.copy(this.ballPos);

    if (offender && (giveYellow || offender.yellowCards >= 1)) {
      offender.yellowCards++;
      this.referee?.rig.playAction('ref_card');
      this.showHighlightToast(
        'GELE KAART!',
        `${offender.name} krijgt geel voor een stevige overtreding!`,
        'gold'
      );
      if (team === 'home') {
        this.matchCoinsEarned += 5;
      }
      this.triggerCoachReaction('angry', {
        category: 'yellow_card',
        lines:
          offender.team === 'home'
            ? ['Hé scheids, komaan!', 'Kalm blijven, jongens!', 'Koppie erbij houden!']
            : ['Eindelijk geel, scheids!', 'Goed gefloten!'],
        duration: 3.4,
        priority: 8,
        cooldown: 3,
        urgentSpeech: true,
      });
    } else {
      this.showHighlightToast(
        'VRIJE SCHOP',
        team === 'home'
          ? `${taker.name} legt aan${needWall ? ' tegen het muurtje!' : '!'}`
          : `Overtreding! Vrije schop voor ${this.opponent.shortName}`,
        team === 'home' ? 'emerald' : 'red'
      );
      if (needWall) {
        this.triggerCoachReaction(team === 'home' ? 'point' : 'tactic', {
          category: team === 'home' ? 'fk_home' : 'fk_away',
          lines:
            team === 'home'
              ? ['Over het muurtje!', 'Kalm en gericht!', 'Kans grijpen!']
              : ['Muur goed zetten!', 'Blijf staan!'],
          duration: 3.0,
          priority: 4,
          cooldown: 6,
        });
      }
    }

    if (team === 'home') {
      if (!(this.isCoop() && taker === this.awayControlledPlayer)) {
        this.controlledPlayer = taker;
      }
      this.commentary = needWall
        ? this.nextLine('fk_home', [
            `Gevaarlijke vrije schop voor Houthalen! ${taker.name} staat achter de bal!`,
            `Ideale afstand voor ${taker.name} om over het muurtje te krullen!`,
          ])
        : `Vrije schop voor Houthalen · ${taker.name} zet het spel voort.`;
      if (needWall) {
        matchAudio.speakCommentary(matchAudio.pickCommentaryLine('freekick', this.commentary), false, 'freekick');
      } else {
        matchAudio.speakCommentary(matchAudio.pickCommentaryLine('foul', this.commentary), false, 'foul');
      }
    } else {
      if (this.is1v1Host()) this.awayControlledPlayer = taker;
      this.commentary = `Overtreding! Vrije schop voor ${this.opponent.shortName}.`;
      if (needWall) {
        matchAudio.speakCommentary(`Gevaarlijke vrije schop voor ${this.opponent.shortName}!`, false, 'freekick');
      } else {
        matchAudio.speakCommentary(matchAudio.pickCommentaryLine('foul', this.commentary), false, 'foul');
      }
    }

    matchAudio.playWhistle(false);
    this.onSendEvent?.({ type: 'whistle', isLong: false });
    if (team === 'home' && this.playStyle === 'draw3d') {
      this.drawLobEnabled = false;
      this.enterDrawFreeze('setpiece');
    } else {
      this.emitHud(true);
    }
  }

  private executeSetPieceKick(
    action: 'shot' | 'pass' | 'through' | 'lob',
    power: number,
    isLob: boolean
  ): void {
    const sp = this.setPiece;
    const taker =
      sp.taker ||
      (sp.team === 'away' && this.is1v1Host() ? this.awayControlledPlayer : this.controlledPlayer);
    const type = sp.type;
    const team = sp.team;
    this.setPiece = { type: 'none', team: 'home', taker: null, spotX: 0, spotZ: 0, timer: 0 };
    if (type === 'none') return;

    this.outOfBoundsCooldown = 0.50;
    const attackDir = this.getAttackDir(team);
    const norm = THREE.MathUtils.clamp(power, 0.28, 1.0);
    const stickIn = this.getWorldMoveInput(taker);
    const hasStickAim = (team === 'home' || this.is1v1Host()) && Math.hypot(stickIn.x, stickIn.z) > 0.18;

    if (type === 'throwin') {
      const signZ = sp.spotZ >= 0 ? 1 : -1;
      const target = this.findBestPassTarget(taker, true);
      let dirX = hasStickAim ? stickIn.x : attackDir * 0.45;
      let dirZ = hasStickAim ? stickIn.z : -signZ * 0.88;
      if (!hasStickAim && target) {
        const dx = target.x - taker.x;
        const dz = target.z - taker.z;
        const d = Math.hypot(dx, dz) || 1;
        dirX = dx / d;
        dirZ = dz / d;
      }
      // Guarantee throw-in always travels inward into the pitch, never back over sideline
      dirZ = signZ > 0 ? Math.min(dirZ, -0.45) : Math.max(dirZ, 0.45);
      const d = Math.hypot(dirX, dirZ) || 1;
      dirX /= d;
      dirZ /= d;

      const spd = THREE.MathUtils.lerp(8.2, 12.2, norm);
      taker.z = signZ * (this.pitchHalfZ - 0.12);
      taker.prevZ = taker.z;
      this.ballPos.set(
        THREE.MathUtils.clamp(taker.x + dirX * 0.45, -this.pitchHalfX + 1.0, this.pitchHalfX - 1.0),
        1.64,
        signZ * (this.pitchHalfZ - 0.48)
      );
      this.prevBallPos.copy(this.ballPos);
      this.kickBall(taker, dirX * spd, 2.5 + norm * 1.6, dirZ * spd, 0.48, 'throw_in');
      taker.touchCooldown = 0.45;
      if (target) {
        this.passTargetPlayer = target;
        this.passTargetTimer = 1.5;
        this.assignControlOnPass(taker, target);
      }
      this.commentary = `Ingooi van ${taker.name}!`;
    } else if (type === 'corner') {
      const { aimX, aimZ } = this.computeCornerAimTarget(sp.spotX, hasStickAim ? stickIn : undefined);
      const dx = aimX - this.ballPos.x;
      const dz = aimZ - this.ballPos.z;
      const d = Math.hypot(dx, dz) || 1;
      const spd = THREE.MathUtils.lerp(11.4, 14.8, norm);
      const tFlight = THREE.MathUtils.clamp(d / Math.max(8.5, spd * 0.90), 0.78, 1.65);
      const isShortLow = action === 'pass' && !isLob && norm < 0.45;
      const targetY = isShortLow ? 0.55 : 1.58;
      const vy = THREE.MathUtils.clamp(
        (targetY - this.ballPos.y + 0.5 * this.modeProfile.gravity * tFlight * tFlight) / tFlight,
        4.2,
        14.6
      );

      this.prevBallPos.copy(this.ballPos);
      const cornerCurl = (sp.spotZ >= 0 ? -1 : 1) * (sp.spotX >= 0 ? 1 : -1) * 7.5;
      this.kickBall(taker, (dx / d) * spd, vy, (dz / d) * spd, 0.85, 'pass', {
        spinY: cornerCurl,
        topSpin: 2.2,
      });
      taker.touchCooldown = 0.45;
      matchAudio.triggerHaptic(18);
      const headerTarget = this.findClosestPlayerToPoint(team, aimX, aimZ, false, taker);
      if (team === 'home') {
        this.resetAwayPassStreak();
        this.awaitingComboPassReceipt = true;
        this.comboPasserId = taker.id;
        if (headerTarget) {
          this.passTargetPlayer = headerTarget;
          this.passTargetTimer = 2.4;
          this.assignControlOnPass(taker, headerTarget);
        }
        this.commentary = `Gevaarlijke hoekschop van ${taker.name} richting het kopgebied!`;
      } else if (this.is1v1Host()) {
        this.resetHomePassStreak();
        this.awaitingAwayComboPassReceipt = true;
        this.awayComboPasserId = taker.id;
        if (headerTarget) {
          this.passTargetPlayer = headerTarget;
          this.passTargetTimer = 2.4;
          this.awayControlledPlayer = headerTarget;
        }
      }
    } else if (type === 'freekick') {
      // Trigger defensive wall jump!
      for (const pl of this.players) {
        if (pl.isWallPlayer) {
          pl.isWallPlayer = false;
          pl.wallJumpTimer = 0.65;
          pl.rig.playAction('header');
        }
      }
      const targetGoalX = attackDir * this.pitchHalfX;
      const distToGoal = Math.hypot(targetGoalX - this.ballPos.x, -this.ballPos.z);
      const wantShoot =
        action === 'shot' ||
        action === 'lob' ||
        (team === 'away' && !this.awayLineup && distToGoal < 23.0);

      if (wantShoot) {
        const aimZ = hasStickAim
          ? THREE.MathUtils.clamp(stickIn.z * 3.1, -3.1, 3.1)
          : (this.ballPos.z >= 0 ? -2.2 : 2.2);
        const dx = targetGoalX - this.ballPos.x;
        const dz = aimZ - this.ballPos.z;
        const d = Math.hypot(dx, dz) || 1;
        const spd = THREE.MathUtils.lerp(13.0, 18.6, norm);
        const tFlight = THREE.MathUtils.clamp(d / (spd * 0.92), 0.55, 1.45);
        const apexY = isLob ? 2.65 : 2.15;
        const vy = THREE.MathUtils.clamp(
          (apexY - this.ballPos.y + 0.5 * this.modeProfile.gravity * tFlight * tFlight) / tFlight,
          3.4,
          10.5
        );
        const curlSign = hasStickAim ? -Math.sign(stickIn.z || 0) : Math.sign(aimZ || 1);
        this.prevBallPos.copy(this.ballPos);
        this.kickBall(taker, (dx / d) * spd, vy, (dz / d) * spd, 0.95, 'shoot', {
          spinY: curlSign * 9.5,
          topSpin: 7.2,
        });
        taker.touchCooldown = 0.45;
        if (team === 'home') {
          this.homeShots++;
          if (Math.abs(aimZ) <= this.goalHalfZ) this.homeShotsOnTarget++;
        } else {
          this.awayShots++;
          if (Math.abs(aimZ) <= this.goalHalfZ) this.awayShotsOnTarget++;
        }
        this.lastShotTimestamp = performance.now();
        this.commentary = `Vrije schop van ${taker.name} met veel effect over de muur!`;
        matchAudio.speakCommentary(this.commentary, false, 'freekick');
      } else {
        const target = this.findBestPassTarget(taker, true);
        let dirX = hasStickAim ? stickIn.x : attackDir * 0.7;
        let dirZ = hasStickAim ? stickIn.z : 0.4;
        let passSpd = THREE.MathUtils.lerp(9.2, 13.8, norm);
        if (target && !hasStickAim) {
          const dx = target.x - this.ballPos.x;
          const dz = target.z - this.ballPos.z;
          const d = Math.hypot(dx, dz) || 1;
          dirX = dx / d;
          dirZ = dz / d;
          passSpd = THREE.MathUtils.clamp(d * 0.78 + 4.8, 9.0, 15.2);
        } else {
          const d = Math.hypot(dirX, dirZ) || 1;
          dirX /= d;
          dirZ /= d;
        }
        this.prevBallPos.copy(this.ballPos);
        this.kickBall(taker, dirX * passSpd, 0.65, dirZ * passSpd, 0.68, 'pass', { topSpin: 1.5 });
        taker.touchCooldown = 0.45;
        if (target && !target.isGK) {
          this.passTargetPlayer = target;
          this.passTargetTimer = 1.6;
          this.assignControlOnPass(taker, target);
        }
        this.commentary = `Korte vrije schop van ${taker.name}!`;
      }
    } else if (type === 'goalkick') {
      const target = this.findBestPassTarget(taker, true);
      let dirX = attackDir;
      let dirZ = hasStickAim ? stickIn.z * 0.55 : target ? THREE.MathUtils.clamp((target.z - taker.z) / 20, -0.4, 0.4) : 0;
      const d = Math.hypot(dirX, dirZ) || 1;
      dirX /= d;
      dirZ /= d;
      const spd = THREE.MathUtils.lerp(13.2, 18.8, norm);
      const vy = isLob || action !== 'pass' ? 6.8 + norm * 2.4 : 1.8 + norm * 1.6;
      this.prevBallPos.copy(this.ballPos);
      this.kickBall(taker, dirX * spd, vy, dirZ * spd, 0.9, 'shoot', { topSpin: -2.5 });
      taker.touchCooldown = 0.45;
      const rec =
        target ||
        this.findClosestPlayerToPoint(team, taker.x + attackDir * 14, taker.z, false, taker);
      if (team === 'home' && rec) {
        this.passTargetPlayer = rec;
        this.passTargetTimer = 1.8;
        if (this.isCoop() && rec === this.awayControlledPlayer) {
          const alt = this.findClosestPlayerToPoint('home', rec.x, rec.z, false, taker, this.awayControlledPlayer);
          if (alt) this.controlledPlayer = alt;
        } else {
          this.controlledPlayer = rec;
        }
      } else if (this.is1v1Host() && rec) {
        this.passTargetPlayer = rec;
        this.passTargetTimer = 1.8;
        this.awayControlledPlayer = rec;
      }
      this.commentary = `Doelschop van ${taker.name} ver het middenveld in!`;
    }
    this.emitHud(true);
  }

  private computeCornerAimTarget(
    spotX: number,
    stick?: { x: number; z: number }
  ): { aimX: number; aimZ: number } {
    const boxSign = spotX >= 0 ? 1 : -1;
    const hasStickAim = Boolean(stick && Math.hypot(stick.x, stick.z) > 0.14);
    const aimX = THREE.MathUtils.clamp(
      boxSign * (this.pitchHalfX - 5.4) + (hasStickAim && stick ? stick.x * 2.8 : 0),
      -this.pitchHalfX + 2.4,
      this.pitchHalfX - 2.4
    );
    const aimZ = THREE.MathUtils.clamp(
      hasStickAim && stick ? stick.z * 5.2 : 0.2,
      -this.pitchHalfZ + 3.2,
      this.pitchHalfZ - 3.2
    );
    return { aimX, aimZ };
  }

  private handleGoalScored(scoringTeam: 'home' | 'away'): void {
    if (this.goalResetTimer > 0) return;
    this.pendingRestart = null;
    this.clearPendingCharges();
    this.advantageState = null;

    if (scoringTeam === 'home') {
      this.homeScore++;
      this.stadiumCtrl?.setExcitement(0.96);
    } else {
      this.awayScore++;
      this.stadiumCtrl?.setExcitement(0.32);
    }

    const goalSign: -1 | 1 = this.getAttackDir(scoringTeam);
    const impactKmh = Math.round(Math.max(this.lastShotSpeedKmh, this.ballVel.length() * 3.6));
    this.pitchCtrl?.triggerGoalNetRipple(
      goalSign,
      this.ballPos.z,
      this.ballPos.y,
      THREE.MathUtils.clamp(impactKmh / 62, 0.75, 1.45)
    );
    this.pitchCtrl?.triggerGoalCelebrationFx(
      goalSign,
      scoringTeam === 'home' ? '#00A859' : this.opponent.primaryColor
    );
    this.cameraShake = 0.24;
    matchAudio.playNetSwish();
    matchAudio.triggerHaptic([35, 45, 70]);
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
      this.goalScorerPlayer = shooter;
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
      this.resetAwayPassStreak();
      this.matchCoinsEarned += 20;
      this.showHighlightToast('DOELPUNT!!', `${scorerName} scoort! +20 Munten`, 'emerald');
      this.commentary = `GOOOAAAL!! ${scorerName} knalt hem binnen! Trainer Marniq springt op langs de lijn!`;
      this.coachMood = 'happy';
      this.coachMoodTimer = 13.5;
      this.coachMoodPriority = 10;
      this.coachCallout = this.nextLine('coach_goal_home', [
        'Jaaa! Wat een goal!',
        'Binnen! Knap gedaan!',
        'Heerlijk afgewerkt!',
      ]);
      this.coachCalloutTimer = 7.0;
      this.coachRig?.rig.setExpression?.('happy');
      this.spawnDust(this.coachRig.x, 0, this.coachRig.baseZ, 10, 3.2);
      const goalLine = matchAudio.pickCommentaryLine(
        'goalHome',
        `Ja! Doelpunt voor Houthalen! Wat een heerlijke treffer van ${scorerName}!`
      );
      matchAudio.speakCommentary(goalLine, true, 'goalHome');
    } else {
      const awayShooter =
        this.lastTouchTeam === 'away' && this.lastTouchPlayer
          ? this.lastTouchPlayer
          : this.findClosestPlayerToBall('away', false);
      this.goalScorerPlayer = awayShooter;
      if (this.multiplayerRole === 'host' && awayShooter) {
        scorerName = awayShooter.name;
        scorerId = awayShooter.id;
      }
      this.resetHomePassStreak();
      this.commentary = `Tegendoelpunt van ${this.opponent.name}. Trainer Marniq baalt langs de lijn...`;
      this.coachMood = 'sad';
      this.coachMoodTimer = 13.5;
      this.coachMoodPriority = 10;
      this.coachCallout = this.nextLine('coach_goal_away', [
        'Kop op, niet opgeven!',
        'Verdorie, scherper dekken!',
        'Komaan, we pakken ze!',
      ]);
      this.coachCalloutTimer = 7.0;
      this.coachRig?.rig.setExpression?.('sad');
      const awayGoalLine = matchAudio.pickCommentaryLine(
        'goalAway',
        `Oei, tegendoelpunt van ${this.opponent.name}! Kop op jongens!`
      );
      matchAudio.speakCommentary(awayGoalLine, true, 'goalAway');
    }

    const evt: GoalEvent = {
      id: `g_${Date.now()}`,
      minute,
      team: scoringTeam,
      scorerId,
      scorerName,
      assistName,
      speedKmh: impactKmh > 18 ? impactKmh : undefined,
    };
    this.goalBanner = evt;
    this.goalEvents = [...this.goalEvents, evt];
    this.goalCelebrationTeam = scoringTeam;
    this.goalCutscenePhase = 'none';
    this.forceCameraSnap = true;
    this.goalResetTimer = 13.0;
    this.passTargetPlayer = null;
    this.passTargetTimer = 0;

    if (this.multiplayerRole === 'host' && this.onSendEvent) {
      this.onSendEvent({
        type: 'goal',
        team: scoringTeam,
        scorerId,
        scorerName,
        assistName,
        speedKmh: evt.speedKmh,
        minute,
      });
    }

    // Keep recording 0.65s post-goal so the replay captures the ball hitting the back of the net!
    this.replayCapturePending = true;
    this.replayPlaybackFrames = this.replayRing.slice(-240);
    this.replayActive = false;
    this.replayIndex = 0;
    this.replayNetRippleTriggered = false;

    this.emitMultiplayerSnapshotNow();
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
    const len = this.replayPlaybackFrames.length;
    if (len === 0) {
      this.replayActive = false;
      this.forceCameraSnap = true;
      return;
    }
    const safeIdx = Number.isFinite(exactIdx) ? exactIdx : 0;
    const i0 = Math.min(len - 1, Math.max(0, Math.floor(safeIdx)));
    const i1 = Math.min(len - 1, i0 + 1);
    const t = THREE.MathUtils.clamp(safeIdx - i0, 0, 1);
    const f0 = this.replayPlaybackFrames[i0];
    const f1 = this.replayPlaybackFrames[i1] || f0;
    if (
      !f0 ||
      !f1 ||
      !Number.isFinite(f0.ballX) ||
      !Number.isFinite(f0.ballY) ||
      !Number.isFinite(f0.ballZ) ||
      !Number.isFinite(f1.ballX) ||
      !Number.isFinite(f1.ballY) ||
      !Number.isFinite(f1.ballZ)
    ) {
      this.replayActive = false;
      this.forceCameraSnap = true;
      return;
    }

    const bx = THREE.MathUtils.lerp(f0.ballX, f1.ballX, t);
    const by = THREE.MathUtils.lerp(f0.ballY, f1.ballY, t);
    const bz = THREE.MathUtils.lerp(f0.ballZ, f1.ballZ, t);
    this.ballMesh.position.set(bx, by, bz);

    if (
      Number.isFinite(f0.ballQuatX) &&
      Number.isFinite(f0.ballQuatY) &&
      Number.isFinite(f0.ballQuatZ) &&
      Number.isFinite(f0.ballQuatW)
    ) {
      _visBallQuat.set(f0.ballQuatX, f0.ballQuatY, f0.ballQuatZ, f0.ballQuatW);
      if (_visBallQuat.lengthSq() > 1e-6) _visBallQuat.normalize();
      else _visBallQuat.identity();
    } else {
      _visBallQuat.identity();
    }
    if (
      Number.isFinite(f1.ballQuatX) &&
      Number.isFinite(f1.ballQuatY) &&
      Number.isFinite(f1.ballQuatZ) &&
      Number.isFinite(f1.ballQuatW)
    ) {
      _rollQuat.set(f1.ballQuatX, f1.ballQuatY, f1.ballQuatZ, f1.ballQuatW);
      if (_rollQuat.lengthSq() > 1e-6) _rollQuat.normalize();
      else _rollQuat.identity();
    } else {
      _rollQuat.copy(_visBallQuat);
    }
    this.ballMesh.quaternion.slerpQuaternions(_visBallQuat, _rollQuat, t);
    _visBallPos.set(bx, by, bz);

    for (let i = 0; i < this.players.length && i < f0.players.length; i++) {
      const p = this.players[i];
      const s0 = f0.players[i];
      const s1 = f1.players[i] || s0;
      if (!s0 || !Number.isFinite(s0.x) || !Number.isFinite(s0.z)) continue;
      const sx1 = Number.isFinite(s1?.x) ? s1.x : s0.x;
      const sz1 = Number.isFinite(s1?.z) ? s1.z : s0.z;
      const rx = THREE.MathUtils.lerp(s0.x, sx1, t);
      const rz = THREE.MathUtils.lerp(s0.z, sz1, t);
      const rvx = Number.isFinite(s0.vx) && Number.isFinite(s1?.vx) ? THREE.MathUtils.lerp(s0.vx, s1.vx, t) : 0;
      const rvz = Number.isFinite(s0.vz) && Number.isFinite(s1?.vz) ? THREE.MathUtils.lerp(s0.vz, s1.vz, t) : 0;
      const fA = Number.isFinite(s0.facing) ? s0.facing : 0;
      const fB = Number.isFinite(s1?.facing) ? s1.facing : fA;
      const rFace = fA + wrapPI(fB - fA) * t;
      p.rig.updatePose(dt * 0.55, rx, rz, rvx, rvz, rFace, _visBallPos);
    }
  }

  private stepSimulation(dt: number): void {
    this.animTime += dt;
    if (this.passTargetTimer > 0) {
      this.passTargetTimer = Math.max(0, this.passTargetTimer - dt);
      if (this.passTargetTimer <= 0) this.passTargetPlayer = null;
    }
    if (this.highlightTimer > 0) {
      this.highlightTimer = Math.max(0, this.highlightTimer - dt);
      if (this.highlightTimer <= 0) {
        this.highlightEvent = null;
      }
    }
    if (this.trickBurstTimer > 0) {
      this.trickBurstTimer = Math.max(0, this.trickBurstTimer - dt);
      if (this.trickBurstTimer <= 0) {
        this.trickBurstPlayer = null;
        this.trickSpinRemaining = 0;
      }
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

    // Guest client in 1v1 Multiplayer: interpolate smoothly from Host's authoritative snapshots
    if (this.multiplayerRole === 'guest') {
      if (this.introArmed && this.introTimer > 0 && this.status === 'playing') {
        this.introTimer = Math.max(0, this.introTimer - dt);
        if (this.introTimer <= 0) this.introCompleted = true;
      }
      if (this.goalResetTimer > 0) {
        const prevTimer = this.goalResetTimer;
        this.goalResetTimer = Math.max(0, this.goalResetTimer - dt);

        if (this.goalResetTimer > 12.35) {
          this.recordReplaySnapshot();
        } else if (this.replayCapturePending) {
          this.replayCapturePending = false;
          if (this.replayRing.length > 20) {
            this.replayPlaybackFrames = this.replayRing.slice(-240);
          } else if (this.replayPlaybackFrames.length <= 20) {
            this.replayPlaybackFrames = [];
          }
        }

        if (prevTimer > 9.4 && this.goalResetTimer <= 9.4 && this.coachRig) {
          this.coachRig.rig.playAction(this.coachMood === 'happy' ? 'celebrate' : 'coach_sad');
        }

        if (this.goalResetTimer <= 4.8 && this.replayPlaybackFrames.length > 20) {
          if (!this.replayActive) {
            this.ballTrailPoints = [];
            if (this.ballTrailMesh) this.ballTrailMesh.visible = false;
            this.replayNetRippleTriggered = false;
            this.clearAllMatchActions(true);
          }
          this.replayActive = true;
          const progress = THREE.MathUtils.clamp((1 - this.goalResetTimer / 4.8) * 1.08, 0, 1);
          this.replayIndex = Math.min(
            this.replayPlaybackFrames.length - 1,
            progress * (this.replayPlaybackFrames.length - 1)
          );
          const fCur = this.replayPlaybackFrames[Math.floor(this.replayIndex)];
          if (fCur && !this.replayNetRippleTriggered && Math.abs(fCur.ballX) >= this.pitchHalfX) {
            this.replayNetRippleTriggered = true;
            this.pitchCtrl?.triggerGoalNetRipple(
              fCur.ballX > 0 ? 1 : -1,
              fCur.ballZ,
              fCur.ballY,
              1.05
            );
          }
        }

        if (this.goalResetTimer <= 0) {
          this.goalBanner = null;
          this.replayActive = false;
          this.replayCapturePending = false;
          this.goalCelebrationTeam = null;
          this.goalScorerPlayer = null;
          this.goalCutscenePhase = 'none';
          this.forceCameraSnap = true;
          this.replayRing = [];
          this.replaySampleTick = 0;
          this.clearAllMatchActions(true);
          this.emitHud(true);
        }
      } else if (this.status === 'playing' && this.introTimer <= 0) {
        this.recordReplaySnapshot();
      }
      if (this.activeChargeType !== 'none') {
        const rate = this.activeChargeType === 'shot' ? 0.96 : 1.48;
        this.chargeLevel = Math.min(1, this.chargeLevel + dt * rate);
      }
      const interpAlpha = 1 - Math.exp(-18 * dt);
      this.ballPos.lerp(this.guestTargetBallPos, interpAlpha);
      this.ballQuat.slerp(this.guestTargetBallQuat, interpAlpha);
      for (let i = 0; i < this.players.length && i < this.guestTargetPlayers.length; i++) {
        const p = this.players[i];
        const tp = this.guestTargetPlayers[i];
        p.x = THREE.MathUtils.lerp(p.x, tp.x, interpAlpha);
        p.z = THREE.MathUtils.lerp(p.z, tp.z, interpAlpha);
        p.vx = THREE.MathUtils.lerp(p.vx, tp.vx, interpAlpha);
        p.vz = THREE.MathUtils.lerp(p.vz, tp.vz, interpAlpha);
        p.facing += wrapPI(tp.f - p.facing) * interpAlpha;
        p.stamina = tp.st;
      }
      this.updateReferee(dt);
      return;
    }

    if (this.multiplayerRole === 'host' && this.mpSyncPhase !== 'ready') {
      if (this.mpSyncPhase === 'waiting_players') {
        if (this.mpHostLoaded && this.mpGuestLoaded) {
          this.maybeStartMultiplayerCountdown();
          this.emitMultiplayerSnapshotNow();
          this.emitHud(true);
        } else {
          this.maybeEmitHostSnapshot();
        }
        return;
      }
      if (this.mpSyncPhase === 'countdown') {
        const prevWhole = Math.ceil(this.mpCountdownTimer);
        this.mpCountdownTimer = Math.max(0, this.mpCountdownTimer - dt);
        const nextWhole = Math.ceil(this.mpCountdownTimer);
        if (nextWhole !== prevWhole && nextWhole > 0) {
          matchAudio.playUiSelect();
          this.emitMultiplayerSnapshotNow();
          this.emitHud(true);
        }
        if (this.mpCountdownTimer <= 0) {
          this.mpSyncPhase = 'ready';
          this.introTimer = 0;
          this.introCompleted = true;
          this.introArmed = true;
          this.kickoffWhistlePending = false;
          this.status = 'playing';
          this.kickoffAiTimer = 0.75;
          matchAudio.startStadiumAmbience();
          matchAudio.prewarmCommentary();
          matchAudio.playWhistle(false);
          this.onSendEvent?.({ type: 'whistle', isLong: false });
          const koName =
            this.kickoffTeam === 'home' ? 'Houthalen VV U12' : this.opponent.name;
          this.commentary = `Aftrap! ${koName} mag de eerste helft aftrappen!`;
          matchAudio.speakCommentary(this.commentary, false, 'kickoff');
          this.emitMultiplayerSnapshotNow();
          this.emitHud(true);
        } else {
          this.maybeEmitHostSnapshot();
        }
        return;
      }
    }

    if (this.status !== 'playing') return;

    this.updateReferee(dt);

    if (this.introTimer > 0) {
      if (this.introArmed) {
        this.introTimer = Math.max(0, this.introTimer - dt);
        if (this.introTimer <= 0) {
          this.finishIntro();
        }
      }
      return;
    }

    if (this.penaltyShootout?.active) {
      this.stepPenaltyShootout(dt);
      return;
    }

    // Goal Celebration (3.6s) -> Trainer Marniq Cutaway (4.6s) -> Full Slow-Mo Replay (4.8s) -> Kickoff Reset
    if (this.goalResetTimer > 0) {
      const prevTimer = this.goalResetTimer;
      this.goalResetTimer -= dt;

      if (this.goalResetTimer > 12.35) {
        // Continue ball-in-net physics & coasting players so replay shows the shot follow-through & net ripple!
        this.ballVel.y -= this.modeProfile.gravity * dt;
        this.ballPos.addScaledVector(this.ballVel, dt);
        if (this.ballPos.y < BALL_RADIUS) {
          this.ballPos.y = BALL_RADIUS;
          this.ballVel.y = Math.abs(this.ballVel.y) > 1.2 ? -this.ballVel.y * 0.38 : 0;
        }
        const netMaxX = this.pitchHalfX + Math.max(1.2, this.modeProfile.goalDepth - 0.15);
        if (Math.abs(this.ballPos.x) > netMaxX) {
          this.ballPos.x = Math.sign(this.ballPos.x) * netMaxX;
          this.ballVel.x *= -0.22;
        }
        if (Math.abs(this.ballPos.z) > this.goalHalfZ - BALL_RADIUS) {
          this.ballPos.z = Math.sign(this.ballPos.z) * (this.goalHalfZ - BALL_RADIUS);
          this.ballVel.z *= -0.25;
        }
        this.ballVel.x *= Math.pow(0.28, dt);
        this.ballVel.z *= Math.pow(0.28, dt);
        const netBallSpd = Math.hypot(this.ballVel.x, this.ballVel.z);
        if (netBallSpd > 0.05) {
          _rollAxis.set(this.ballVel.z / netBallSpd, 0, -this.ballVel.x / netBallSpd);
          _rollQuat.setFromAxisAngle(_rollAxis, (netBallSpd * dt) / BALL_RADIUS);
          this.ballQuat.premultiply(_rollQuat).normalize();
        }
        for (const pl of this.players) {
          pl.vx *= Math.pow(0.18, dt);
          pl.vz *= Math.pow(0.18, dt);
          pl.x = THREE.MathUtils.clamp(pl.x + pl.vx * dt, -this.pitchHalfX - 1.5, this.pitchHalfX + 1.5);
          pl.z = THREE.MathUtils.clamp(pl.z + pl.vz * dt, -this.pitchHalfZ - 1.5, this.pitchHalfZ + 1.5);
        }
        this.recordReplaySnapshot();
      } else if (this.replayCapturePending) {
        this.replayCapturePending = false;
        if (this.replayRing.length > 20) {
          this.replayPlaybackFrames = this.replayRing.slice(-240);
        } else if (this.replayPlaybackFrames.length <= 20) {
          this.replayPlaybackFrames = [];
        }
      }

      // Trigger Trainer Marniq's full 4.8s reaction right as the broadcast cuts to the touchline
      if (prevTimer > 9.4 && this.goalResetTimer <= 9.4 && this.coachRig) {
        this.coachRig.rig.playAction(this.coachMood === 'happy' ? 'celebrate' : 'coach_sad');
      }

      if (this.goalResetTimer <= 4.8 && this.replayPlaybackFrames.length > 20) {
        if (!this.replayActive) {
          this.ballTrailPoints = [];
          if (this.ballTrailMesh) this.ballTrailMesh.visible = false;
          this.replayNetRippleTriggered = false;
          this.clearAllMatchActions(true);
        }
        this.replayActive = true;
        const progress = THREE.MathUtils.clamp((1 - this.goalResetTimer / 4.8) * 1.08, 0, 1);
        this.replayIndex = Math.min(
          this.replayPlaybackFrames.length - 1,
          progress * (this.replayPlaybackFrames.length - 1)
        );
        const fCur = this.replayPlaybackFrames[Math.floor(this.replayIndex)];
        if (fCur && !this.replayNetRippleTriggered && Math.abs(fCur.ballX) >= this.pitchHalfX) {
          this.replayNetRippleTriggered = true;
          this.pitchCtrl?.triggerGoalNetRipple(
            fCur.ballX > 0 ? 1 : -1,
            fCur.ballZ,
            fCur.ballY,
            1.05
          );
        }
      } else {
        this.ballPos.addScaledVector(this.ballVel, dt);
        this.ballVel.multiplyScalar(Math.pow(0.25, dt));
        if (this.ballPos.y < BALL_RADIUS) {
          this.ballPos.y = BALL_RADIUS;
          this.ballVel.y = 0;
        }
      }

      if (this.goalResetTimer <= 0) {
        this.goalBanner = null;
        this.replayActive = false;
        this.replayCapturePending = false;
        const concedeTeam = this.goalCelebrationTeam === 'home' ? 'away' : 'home';
        this.goalCelebrationTeam = null;
        this.goalScorerPlayer = null;
        this.resetKickoff(concedeTeam);
        matchAudio.playWhistle(false);
        this.onSendEvent?.({ type: 'whistle', isLong: false });
        this.emitMultiplayerSnapshotNow();
        this.emitHud(true);
      }
      return;
    }

    // 3D Lijn-Tactiek Tactical Freeze: pause match clock, set-piece timer & all physics while player draws
    if (this.drawFreezeActive && this.playStyle === 'draw3d') {
      return;
    }

    if (this.drawAutoPauseCooldown > 0) {
      this.drawAutoPauseCooldown = Math.max(0, this.drawAutoPauseCooldown - dt);
    }

    if (this.kickoffAwaitingTouch && this.kickoffAiTimer > 0) {
      this.kickoffAiTimer = Math.max(0, this.kickoffAiTimer - dt);
    }

    this.elapsedSeconds += dt;
    this.idleInputTimer += dt;

    // Continuous stadium crowd tension modulation (danger zone, shots, set pieces)
    this.crowdTensionTimer += dt;
    if (this.crowdTensionTimer >= 0.24) {
      this.crowdTensionTimer = 0;
      let tension = 0.16;
      const inBoxDanger =
        Math.abs(this.ballPos.x) > this.pitchHalfX - 11.5 && Math.abs(this.ballPos.z) < 11.5;
      if (inBoxDanger) tension += 0.34;
      if (this.ballVel.lengthSq() > 140 || this.activeChargeType === 'shot') tension += 0.22;
      if (this.setPiece.type === 'corner' || this.setPiece.type === 'freekick') tension += 0.26;
      const finalTension = THREE.MathUtils.clamp(tension, 0.12, 0.96);
      matchAudio.setCrowdTension(finalTension);
      this.stadiumCtrl?.setExcitement(0.18 + finalTension * 0.72);
    }

    const halfTimeThreshold = this.totalMatchSeconds / 2;
    if (this.half === 1 && this.elapsedSeconds >= halfTimeThreshold) {
      this.elapsedSeconds = halfTimeThreshold;
      this.status = 'halftime';
      this.commentary = `Ruststand in het Mijnstadion: ${this.homeScore}-${this.awayScore}!`;
      this.triggerCoachReaction('tactic', {
        category: 'halftime',
        lines:
          this.homeScore > this.awayScore
            ? ['Top eerste helft, scherp blijven!', 'Goed bezig, hou de rust!']
            : this.homeScore < this.awayScore
              ? ['Rustig ademen, we draaien dit om!', 'Meer druk in de tweede helft!']
              : ['Evenwichtig! Tweede helft erop en erover!', 'Rustig opbouwen na de rust!'],
        duration: 60.0,
        priority: 7,
        speak: false,
      });
      matchAudio.setCrowdTension(0.20);
      matchAudio.stopStadiumAmbience();
      matchAudio.playWhistle(true);
      matchAudio.speakCommentary(
        matchAudio.pickCommentaryLine('halftime', this.commentary),
        true,
        'halftime'
      );
      this.onSendEvent?.({ type: 'whistle', isLong: true });
      this.emitMultiplayerSnapshotNow();
      this.emitHud(true);
      return;
    }
    if (this.half === 2 && this.elapsedSeconds >= this.totalMatchSeconds) {
      this.elapsedSeconds = this.totalMatchSeconds;
      this.status = 'fulltime';
      this.commentary = `Eindsignaal in het Mijnstadion: ${this.homeScore}-${this.awayScore}!`;
      matchAudio.setCrowdTension(0.25);
      matchAudio.playWhistle(true);
      matchAudio.speakCommentary(
        matchAudio.pickCommentaryLine('fulltime', this.commentary),
        true,
        'fulltime'
      );
      this.onSendEvent?.({ type: 'whistle', isLong: true });
      this.emitMultiplayerSnapshotNow();
      this.emitHud(true);
      return;
    }

    if (this.outOfBoundsCooldown > 0) {
      this.outOfBoundsCooldown = Math.max(0, this.outOfBoundsCooldown - dt);
    }

    if (this.activeChargeType !== 'none') {
      const rate = this.activeChargeType === 'shot' ? 0.96 : 1.48;
      this.chargeLevel = Math.min(1, this.chargeLevel + dt * rate);
    }
    if (this.remoteChargeType !== 'none') {
      const remoteRate = this.remoteChargeType === 'shot' ? 0.96 : 1.48;
      this.remoteChargeLevel = Math.min(1, this.remoteChargeLevel + dt * remoteRate);
    }

    const isHostMp = this.multiplayerRole === 'host';

    // Active Set Piece Loop (Throw-In, Corner Kick, Goal Kick, Free Kick)
    if (this.setPiece.type !== 'none') {
      this.setPiece.timer -= dt;
      this.ballSpin.set(0, 0, 0);
      const taker = this.setPiece.taker;
      if (taker) {
        const isTeamHuman = this.setPiece.team === 'home' || this.is1v1Host();
        const takerSeat = this.getPlayerSeat(taker);
        const teamInput =
          this.setPiece.team === 'home'
            ? takerSeat === 'remote'
              ? this.remoteMoveInput
              : this.moveInput
            : this.remoteMoveInput;
        if (isTeamHuman) {
          if (this.setPiece.team === 'home') {
            if (takerSeat === 'remote') {
              this.awayControlledPlayer = taker;
              this.awayPassCandidate = this.findBestPassTarget(taker, true);
            } else {
              this.controlledPlayer = taker;
              this.passCandidate = this.findBestPassTarget(taker, true);
            }
          } else {
            this.awayControlledPlayer = taker;
            this.awayPassCandidate = this.findBestPassTarget(taker, true);
          }
          if (Math.hypot(teamInput.x, teamInput.z) > 0.16) {
            if (this.setPiece.type === 'throwin') {
              const signZ = this.setPiece.spotZ >= 0 ? 1 : -1;
              const aimZ = signZ > 0 ? Math.min(teamInput.z, -0.35) : Math.max(teamInput.z, 0.35);
              taker.facing = Math.atan2(teamInput.x, aimZ);
            } else {
              taker.facing = Math.atan2(teamInput.x, teamInput.z);
            }
          }
        }
        if (this.setPiece.type === 'throwin') {
          const signZ = this.setPiece.spotZ >= 0 ? 1 : -1;
          this.ballPos.set(
            taker.x + Math.sin(taker.facing) * 0.20,
            1.66,
            signZ * (this.pitchHalfZ + 0.14)
          );
        } else {
          this.ballPos.set(this.setPiece.spotX, BALL_RADIUS, this.setPiece.spotZ);
        }
        this.ballVel.set(0, 0, 0);
      }

      if (this.setPiece.timer <= 0) {
        const autoAction =
          this.setPiece.type === 'corner'
            ? 'lob'
            : this.setPiece.type === 'freekick'
              ? 'shot'
              : 'pass';
        this.executeSetPieceKick(autoAction, 0.62, this.setPiece.type === 'corner');
      }
      this.recordReplaySnapshot();
      return;
    }

    // Active Goalkeeper Hold & Walk-Forward Loop before Punt/Throw Out
    if (this.gkHolder) {
      const gk = this.gkHolder;
      this.gkHoldTimer -= dt;
      const attackDir = this.getAttackDir(gk.team);
      const edgeX = -attackDir * (this.pitchHalfX - 7.2);
      const edgeZ = THREE.MathUtils.clamp(gk.z * 0.6, -3.5, 3.5);
      const dx = edgeX - gk.x;
      const dz = edgeZ - gk.z;
      const d = Math.hypot(dx, dz);

      let targetVx = 0;
      let targetVz = 0;
      if (d > 0.25) {
        targetVx = (dx / d) * 2.4;
        targetVz = (dz / d) * 2.4;
      }
      gk.vx = THREE.MathUtils.damp(gk.vx, targetVx, 7.0, dt);
      gk.vz = THREE.MathUtils.damp(gk.vz, targetVz, 7.0, dt);
      gk.x += gk.vx * dt;
      gk.z += gk.vz * dt;
      const aimZIn =
        gk.team === 'home'
          ? this.getInputForActor(gk).z
          : this.is1v1Host()
            ? this.remoteMoveInput.z
            : 0;
      gk.facing = attackDir > 0
        ? Math.PI / 2 - aimZIn * 0.35
        : -Math.PI / 2 + aimZIn * 0.35;

      this.ballPos.set(
        gk.x + Math.sin(gk.facing) * 0.42,
        1.04,
        gk.z + Math.cos(gk.facing) * 0.42
      );
      this.ballVel.set(0, 0, 0);

      for (const p of this.players) {
        if (p === gk || p.isGK) continue;
        let destX = this.getTargetHomeX(p);
        const destZ = this.getTargetHomeZ(p);
        if (p.team === gk.team) {
          const minX = attackDir > 0 ? -this.pitchHalfX + 6.5 : -this.pitchHalfX + 3.5;
          const maxX = attackDir > 0 ? this.pitchHalfX - 3.5 : this.pitchHalfX - 6.5;
          destX = THREE.MathUtils.clamp(destX + attackDir * 5.0, minX, maxX);
        } else {
          destX = attackDir > 0
            ? Math.max(destX, -this.pitchHalfX + 12.0)
            : Math.min(destX, this.pitchHalfX - 12.0);
        }
        const pdx = destX - p.x;
        const pdz = destZ - p.z;
        const pd = Math.hypot(pdx, pdz);
        const spd = pd > 0.2 ? Math.min(p.speedBase * 0.78, pd * 2.4) : 0;
        p.vx = THREE.MathUtils.damp(p.vx, pd > 0.2 ? (pdx / pd) * spd : 0, 6.0, dt);
        p.vz = THREE.MathUtils.damp(p.vz, pd > 0.2 ? (pdz / pd) * spd : 0, 6.0, dt);
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        if (spd > 0.25) {
          p.facing += wrapPI(Math.atan2(p.vx, p.vz) - p.facing) * Math.min(1, dt * 8);
        }
      }

      if (gk.team === 'home') {
        if (!this.isCoop() || gk !== this.awayControlledPlayer) {
          this.controlledPlayer = gk;
        }
        this.ensureDistinctCoopSeats();
        this.passCandidate = this.findBestPassTarget(gk, true);
      } else if (this.is1v1Host()) {
        this.awayControlledPlayer = gk;
        this.awayPassCandidate = this.findBestPassTarget(gk, true);
      }

      if (this.gkHoldTimer <= 0) {
        this.releaseGkDistribution(gk, 'punt', 0.70, true);
      }
      this.recordReplaySnapshot();
      return;
    }

    // Smooth whistle + roll-out transition after ball crosses endline or sideline
    if (this.pendingRestart) {
      this.pendingRestart.timer -= dt;
      this.ballVel.y -= this.modeProfile.gravity * dt;
      this.ballPos.addScaledVector(this.ballVel, dt);
      if (this.ballPos.y < BALL_RADIUS) {
        this.ballPos.y = BALL_RADIUS;
        this.ballVel.y = Math.abs(this.ballVel.y) > 1.2 ? -this.ballVel.y * 0.42 : 0;
      }
      this.ballVel.x *= Math.pow(0.24, dt);
      this.ballVel.z *= Math.pow(0.24, dt);
      this.ballPos.x = THREE.MathUtils.clamp(this.ballPos.x, -this.pitchHalfX - 2.4, this.pitchHalfX + 2.4);
      this.ballPos.z = THREE.MathUtils.clamp(this.ballPos.z, -this.pitchHalfZ - 2.0, this.pitchHalfZ + 2.0);
      const outSpd = Math.hypot(this.ballVel.x, this.ballVel.z);
      if (outSpd > 0.05) {
        _rollAxis.set(this.ballVel.z / outSpd, 0, -this.ballVel.x / outSpd);
        _rollQuat.setFromAxisAngle(_rollAxis, (outSpd * dt) / BALL_RADIUS);
        this.ballQuat.premultiply(_rollQuat).normalize();
      }
      const restartTaker =
        this.pendingRestart.kind === 'goalkick'
          ? this.players.find((pl) => pl.team === this.pendingRestart!.team && pl.isGK) || null
          : this.pendingRestart.kind === 'corner'
            ? this.players.find(
                (pl) =>
                  pl.team === this.pendingRestart!.team &&
                  !pl.isGK &&
                  (pl.slotIndex === 4 || pl.slotIndex === 5)
              ) || null
            : this.findClosestPlayerToPoint(
                this.pendingRestart.team,
                this.pendingRestart.spotX,
                this.pendingRestart.spotZ,
                false
              );
      for (const pl of this.players) {
        if (pl.kickAnim > 0) pl.kickAnim = Math.max(0, pl.kickAnim - dt);
        if (pl.tackleTimer > 0) pl.tackleTimer = Math.max(0, pl.tackleTimer - dt);
        if (pl.tackleCooldown > 0) pl.tackleCooldown = Math.max(0, pl.tackleCooldown - dt);
        if (pl.touchCooldown > 0) pl.touchCooldown = Math.max(0, pl.touchCooldown - dt);
        if (pl.diveTimer > 0) pl.diveTimer = Math.max(0, pl.diveTimer - dt);
        if (pl.stumbleTimer > 0) pl.stumbleTimer = Math.max(0, pl.stumbleTimer - dt);
        if (pl === restartTaker) {
          const rdx = this.pendingRestart.spotX - pl.x;
          const rdz = this.pendingRestart.spotZ - pl.z;
          const rd = Math.hypot(rdx, rdz);
          if (rd > 0.65) {
            const jogSpd = Math.min(3.3, rd * 2.2);
            pl.vx = THREE.MathUtils.damp(pl.vx, (rdx / rd) * jogSpd, 7.5, dt);
            pl.vz = THREE.MathUtils.damp(pl.vz, (rdz / rd) * jogSpd, 7.5, dt);
            pl.facing += wrapPI(Math.atan2(rdx, rdz) - pl.facing) * Math.min(1, dt * 8);
          } else {
            pl.vx *= Math.pow(0.08, dt);
            pl.vz *= Math.pow(0.08, dt);
          }
        } else {
          pl.vx *= Math.pow(0.10, dt);
          pl.vz *= Math.pow(0.10, dt);
        }
        pl.x = THREE.MathUtils.clamp(pl.x + pl.vx * dt, -this.pitchHalfX - 1.2, this.pitchHalfX + 1.2);
        pl.z = THREE.MathUtils.clamp(pl.z + pl.vz * dt, -this.pitchHalfZ - 1.2, this.pitchHalfZ + 1.2);
      }
      this.recordReplaySnapshot();
      if (this.pendingRestart.timer <= 0) {
        const nextRestart = this.pendingRestart;
        this.pendingRestart = null;
        if (nextRestart.kind === 'corner') {
          this.startCornerKick(nextRestart.team, nextRestart.spotX, nextRestart.spotZ, false);
        } else if (nextRestart.kind === 'goalkick') {
          this.startGoalKick(nextRestart.team, false);
        } else {
          this.startThrowIn(nextRestart.team, nextRestart.spotX, nextRestart.spotZ, false);
        }
      }
      return;
    }

    // Detect active ball controller (any outfielder in close ball control)
    let activeOwner: SimPlayer | null = null;
    let activeOwnerDist = Infinity;
    for (const cand of this.players) {
      if (cand.isGK || cand.touchCooldown > 0 || cand.kickAnim > 0.02 || cand.stumbleTimer > 0.15) continue;
      if (this.kickoffAwaitingTouch && cand.team !== this.kickoffTeam) continue;
      const d = Math.hypot(cand.x - this.ballPos.x, cand.z - this.ballPos.z);
      if (d < 1.35 && this.ballPos.y < 1.35 && d < activeOwnerDist) {
        activeOwnerDist = d;
        activeOwner = cand;
      }
    }

    // Advantage rule ("Voordeel"): whistle back for free kick if fouled team loses possession within 3.5s
    if (this.advantageState) {
      this.advantageState.timer -= dt;
      const fouledTeam = this.advantageState.fouledTeam;
      const oppGainedBall =
        (activeOwner && activeOwner.team !== fouledTeam) ||
        (this.lastTouchTeam !== fouledTeam &&
          !activeOwner &&
          this.ballVel.lengthSq() > 4.0 &&
          this.advantageState.timer < 3.05);
      if (oppGainedBall) {
        const adv = this.advantageState;
        this.advantageState = null;
        const offender = this.players.find((pl) => pl.id === adv.offenderId) || null;
        this.startFreeKick(adv.fouledTeam, adv.spotX, adv.spotZ, offender, adv.cardWorthy);
        return;
      }
      if (this.advantageState.timer <= 0) {
        this.advantageState = null;
      }
    }

    const distControlledToBall = Math.hypot(
      this.controlledPlayer.x - this.ballPos.x,
      this.controlledPlayer.z - this.ballPos.z
    );
    const distAwayToBall =
      this.isCoop() && this.awayControlledPlayer
        ? Math.hypot(this.awayControlledPlayer.x - this.ballPos.x, this.awayControlledPlayer.z - this.ballPos.z)
        : Infinity;
    const homeHasBall =
      (distControlledToBall < 1.9 && this.ballPos.y < 1.45) ||
      (distAwayToBall < 1.9 && this.ballPos.y < 1.45) ||
      (activeOwner?.team === 'home' && !activeOwner.isGK);

    if (this.tackleQueued) {
      this.tackleQueued = false;
      this.performSlidingTackle(this.controlledPlayer);
    }
    if (isHostMp && this.remoteTackleQueued) {
      this.remoteTackleQueued = false;
      this.performSlidingTackle(this.awayControlledPlayer);
    }

    this.passCandidate =
      distControlledToBall < 3.15 && this.ballPos.y < 1.95
        ? this.findBestPassTarget(this.controlledPlayer, false, this.activeChargeType !== 'none' ? this.chargeLevel : 0.32)
        : null;

    if (isHostMp) {
      const distAwayCtrl = Math.hypot(
        this.awayControlledPlayer.x - this.ballPos.x,
        this.awayControlledPlayer.z - this.ballPos.z
      );
      this.awayPassCandidate =
        distAwayCtrl < 3.15 && this.ballPos.y < 1.95
          ? this.findBestPassTarget(this.awayControlledPlayer, false, this.remoteChargeType !== 'none' ? this.remoteChargeLevel : 0.32)
          : null;
    }

    if (
      activeOwner &&
      !activeOwner.isGK &&
      activeOwner.touchCooldown <= 0 &&
      activeOwner.kickAnim <= 0.02
    ) {
      this.activateBallCarrierForTeam(activeOwner);
    }

    if (!homeHasBall) {
      if (!this.isCoop() && this.controlledPlayer.tackleTimer <= 0) {
        const closest = this.findClosestPlayerToBall('home', false);
        if (
          closest &&
          Math.hypot(closest.x - this.ballPos.x, closest.z - this.ballPos.z) < 1.85 &&
          closest !== this.controlledPlayer
        ) {
          this.controlledPlayer = closest;
        }
      } else if (this.isCoop() && isHostMp && distControlledToBall > 2.4 && distAwayToBall > 2.4) {
        const closest = this.findClosestPlayerToBall(
          'home',
          false,
          this.controlledPlayer,
          this.awayControlledPlayer
        );
        if (
          closest &&
          Math.hypot(closest.x - this.ballPos.x, closest.z - this.ballPos.z) < 1.85
        ) {
          this.activateBallCarrierForTeam(closest);
        }
      }
    }

    if (this.is1v1Host()) {
      const distAwayCtrlNow = Math.hypot(
        this.awayControlledPlayer.x - this.ballPos.x,
        this.awayControlledPlayer.z - this.ballPos.z
      );
      const awayHasBall =
        (distAwayCtrlNow < 1.9 && this.ballPos.y < 1.45) ||
        (activeOwner?.team === 'away' && !activeOwner.isGK);
      if (!awayHasBall && this.awayControlledPlayer.tackleTimer <= 0) {
        const closestAwayOnBall = this.findClosestPlayerToBall('away', false);
        if (
          closestAwayOnBall &&
          Math.hypot(closestAwayOnBall.x - this.ballPos.x, closestAwayOnBall.z - this.ballPos.z) < 1.85 &&
          closestAwayOnBall !== this.awayControlledPlayer
        ) {
          this.awayControlledPlayer = closestAwayOnBall;
        }
      }
    }

    this.aiDecisionTimer -= dt;
    const allowAiAction = this.aiDecisionTimer <= 0;
    if (allowAiAction) {
      this.aiDecisionTimer = this.awayLineup
        ? 0.92
        : this.difficulty === 'easy'
          ? 1.22
          : this.difficulty === 'hard'
            ? 0.72
            : 0.92;
    }

    if (!activeOwner) {
      this.lastAiCarrierId = null;
    }

    const localWorldIn = this.getWorldMoveInput(this.controlledPlayer);
    this.smoothInputX = THREE.MathUtils.damp(this.smoothInputX, localWorldIn.x, 12, dt);
    this.smoothInputZ = THREE.MathUtils.damp(this.smoothInputZ, localWorldIn.z, 12, dt);
    if (isHostMp) {
      this.remoteSmoothInputX = THREE.MathUtils.damp(this.remoteSmoothInputX, this.remoteMoveInput.x, 12, dt);
      this.remoteSmoothInputZ = THREE.MathUtils.damp(this.remoteSmoothInputZ, this.remoteMoveInput.z, 12, dt);
    }

    // Predicted ball intercept location so players run into the path of moving balls
    const ballPredX = THREE.MathUtils.clamp(
      this.ballPos.x + this.ballVel.x * 0.42,
      -this.pitchHalfX + 1.2,
      this.pitchHalfX - 1.2
    );
    const ballPredZ = THREE.MathUtils.clamp(
      this.ballPos.z + this.ballVel.z * 0.42,
      -this.pitchHalfZ + 1.2,
      this.pitchHalfZ - 1.2
    );

    const homeInPossession = activeOwner
      ? activeOwner.team === 'home'
      : this.lastTouchTeam === 'home';

    const awayAnchor = this.is1v1Host() ? this.awayControlledPlayer : undefined;
    const coopAnchor = this.isCoop() && isHostMp ? this.awayControlledPlayer : undefined;
    const closestAway = this.findClosestPlayerToPoint('away', ballPredX, ballPredZ, false, awayAnchor);
    const secondAway = this.findClosestPlayerToPoint('away', ballPredX, ballPredZ, false, awayAnchor, closestAway);
    const closestHomeAi = this.findClosestPlayerToPoint('home', ballPredX, ballPredZ, false, this.controlledPlayer, coopAnchor);
    const secondHomeAi = this.findClosestPlayerToPoint(
      'home',
      ballPredX,
      ballPredZ,
      false,
      this.controlledPlayer,
      closestHomeAi,
      coopAnchor
    );
    const closestAnyHome = this.findClosestPlayerToPoint('home', ballPredX, ballPredZ, false);
    const closestAnyAway = this.findClosestPlayerToPoint('away', ballPredX, ballPredZ, false);

    // Execute queued header immediately when the aerial cross/lob drops into head reach
    if (this.pendingHeader) {
      this.pendingHeader.timer -= dt;
      const cp = this.controlledPlayer;
      const cpDist = Math.hypot(cp.x - this.ballPos.x, cp.z - this.ballPos.z);
      if (this.pendingHeader.timer <= 0 || this.ballPos.y < 0.32) {
        this.pendingHeader = null;
      } else if (cp.touchCooldown <= 0 && this.isBallInHeaderRange(cpDist, cp)) {
        const queued = this.pendingHeader;
        this.pendingHeader = null;
        if (queued.action === 'pass' || queued.action === 'through') {
          this.executeHeaderPass(cp, queued.power, queued.action === 'through');
        } else {
          this.executeHeaderShot(cp, queued.power);
        }
      }
    }
    if (isHostMp && this.remotePendingHeader) {
      this.remotePendingHeader.timer -= dt;
      const ap = this.awayControlledPlayer;
      const apDist = Math.hypot(ap.x - this.ballPos.x, ap.z - this.ballPos.z);
      if (this.remotePendingHeader.timer <= 0 || this.ballPos.y < 0.32) {
        this.remotePendingHeader = null;
      } else if (ap.touchCooldown <= 0 && this.isBallInHeaderRange(apDist, ap)) {
        const queued = this.remotePendingHeader;
        this.remotePendingHeader = null;
        if (queued.action === 'pass' || queued.action === 'through') {
          this.executeHeaderPass(ap, queued.power, queued.action === 'through');
        } else {
          this.executeHeaderShot(ap, queued.power);
        }
      }
    }

    // Execute queued ground/first-time pass immediately when player reaches the ball
    if (this.pendingPass) {
      this.pendingPass.timer -= dt;
      const cp = this.controlledPlayer;
      const cpDist = Math.hypot(cp.x - this.ballPos.x, cp.z - this.ballPos.z);
      if (this.pendingPass.timer <= 0 || this.ballPos.y > 2.2) {
        this.pendingPass = null;
      } else if (cp.touchCooldown <= 0 && cpDist <= 3.25 && this.ballPos.y < 1.95) {
        const qp = this.pendingPass;
        this.pendingPass = null;
        this.executePlayerPass(qp.power, qp.isThrough, qp.isLob, cp);
      }
    }
    if (isHostMp && this.remotePendingPass) {
      this.remotePendingPass.timer -= dt;
      const ap = this.awayControlledPlayer;
      const apDist = Math.hypot(ap.x - this.ballPos.x, ap.z - this.ballPos.z);
      if (this.remotePendingPass.timer <= 0 || this.ballPos.y > 2.2) {
        this.remotePendingPass = null;
      } else if (ap.touchCooldown <= 0 && apDist <= 3.25 && this.ballPos.y < 1.95) {
        const qp = this.remotePendingPass;
        this.remotePendingPass = null;
        this.executePlayerPass(qp.power, qp.isThrough, qp.isLob, ap);
      }
    }

    for (const p of this.players) {
      if (p.kickAnim > 0) p.kickAnim = Math.max(0, p.kickAnim - dt);
      if (p.tackleTimer > 0) p.tackleTimer = Math.max(0, p.tackleTimer - dt);
      if (p.tackleCooldown > 0) p.tackleCooldown = Math.max(0, p.tackleCooldown - dt);
      if (p.touchCooldown > 0) p.touchCooldown = Math.max(0, p.touchCooldown - dt);
      if (p.diveTimer > 0) p.diveTimer = Math.max(0, p.diveTimer - dt);
      if (p.stumbleTimer > 0) p.stumbleTimer = Math.max(0, p.stumbleTimer - dt);
      if (p.foulImmunityTimer > 0) p.foulImmunityTimer = Math.max(0, p.foulImmunityTimer - dt);
      if (p.aiHoldTimer > 0) p.aiHoldTimer = Math.max(0, p.aiHoldTimer - dt);
      if (p.wallJumpTimer && p.wallJumpTimer > 0) p.wallJumpTimer = Math.max(0, p.wallJumpTimer - dt);

      let targetVx = 0;
      let targetVz = 0;
      const distBall = Math.hypot(p.x - this.ballPos.x, p.z - this.ballPos.z);

      if (p === this.controlledPlayer || (isHostMp && p === this.awayControlledPlayer)) {
        const isLocalHome = p === this.controlledPlayer;
        const pIn = isLocalHome ? localWorldIn : this.remoteMoveInput;
        const pSmX = isLocalHome ? this.smoothInputX : this.remoteSmoothInputX;
        const pSmZ = isLocalHome ? this.smoothInputZ : this.remoteSmoothInputZ;
        const pSprint = isLocalHome ? this.sprintHeld : this.remoteSprintHeld;
        const pHeader = isLocalHome ? this.pendingHeader : this.remotePendingHeader;

        if (this.trickBurstPlayer === p && this.trickBurstTimer > 0) {
          const boostSpd = p.speedBase * 1.54;
          const bMag = Math.hypot(p.vx, p.vz);
          if (bMag > 0.2) {
            targetVx = (p.vx / bMag) * boostSpd;
            targetVz = (p.vz / bMag) * boostSpd;
          } else {
            targetVx = Math.sin(p.facing) * boostSpd;
            targetVz = Math.cos(p.facing) * boostSpd;
          }
        } else if (p.stumbleTimer > 0) {
          targetVx = p.vx * 0.88;
          targetVz = p.vz * 0.88;
        } else if (pHeader && Math.hypot(pIn.x, pIn.z) < 0.08) {
          const dx = ballPredX - p.x;
          const dz = ballPredZ - p.z;
          const d = Math.hypot(dx, dz) || 1;
          const spd = Math.min(p.speedBase * 1.05, d * 3.8);
          targetVx = (dx / d) * spd;
          targetVz = (dz / d) * spd;
        } else if (p.tackleTimer > 0) {
          targetVx = p.vx * 0.96;
          targetVz = p.vz * 0.96;
        } else if (
          isLocalHome &&
          !isHostMp &&
          this.playStyle === 'classic' &&
          this.idleInputTimer > 3.2 &&
          Math.abs(pIn.x) < 0.04 &&
          Math.abs(pIn.z) < 0.04
        ) {
          if (homeHasBall && distBall < 1.95) {
            // Smart idle attack: composed EA FC dribble steering around defenders
            const attackDir = this.getAttackDir('home');
            const destX = attackDir * (this.pitchHalfX - 2.5);
            let destZ = THREE.MathUtils.clamp(p.z * 0.45, -6.0, 6.0);
            const nearOpp = this.findNearestOpponentInfo(p.x, p.z, 'home');
            if (nearOpp.player && nearOpp.dist < 4.2 && (nearOpp.player.x - p.x) * attackDir > -0.6) {
              const avoidSign = p.z >= nearOpp.player.z ? 1 : -1;
              destZ = THREE.MathUtils.clamp(nearOpp.player.z + avoidSign * 3.6, -this.pitchHalfZ + 2.4, this.pitchHalfZ - 2.4);
            }
            const dx = destX - p.x;
            const dz = destZ - p.z;
            const d = Math.hypot(dx, dz) || 1;
            const spd = p.speedBase * 0.78;
            targetVx = (dx / d) * spd;
            targetVz = (dz / d) * spd;
            if (allowAiAction && p.touchCooldown <= 0 && this.ballPos.y < 1.25) {
              if (p.x * attackDir > 14.5 && Math.abs(p.z) < 11.0) {
                this.performAiShot(p);
              } else if (nearOpp.dist < 2.8) {
                const openMate = this.findBestPassTarget(p, true);
                if (openMate && (openMate.x - p.x) * attackDir > -2.0) {
                  this.executePass(
                    p,
                    Math.random() < 0.22 && (openMate.x - p.x) * attackDir > 3.5,
                    true
                  );
                }
              }
            }
          } else {
            // Smart idle defense: intercept predicted ball & tackle opponent carrier
            const dx = ballPredX - p.x;
            const dz = ballPredZ - p.z;
            const d = Math.hypot(dx, dz) || 1;
            const arrive = THREE.MathUtils.smoothstep(d, 0.15, 1.3);
            const spd = p.speedBase * 0.84 * arrive;
            targetVx = (dx / d) * spd;
            targetVz = (dz / d) * spd;
            if (
              activeOwner &&
              activeOwner.team === 'away' &&
              distBall < 2.15 &&
              p.tackleCooldown <= 0 &&
              allowAiAction &&
              Math.random() < 0.30
            ) {
              this.performSlidingTackle(p);
            }
          }
        } else {
          const inputMag = Math.hypot(pSmX, pSmZ);
          const ballSpeedSq = this.ballVel.x * this.ballVel.x + this.ballVel.z * this.ballVel.z;
          const teamSide = isLocalHome || this.isCoop() ? 'home' : 'away';
          const myTeamHasBallNow =
            teamSide === 'home' ? homeHasBall : Boolean(activeOwner && activeOwner.team === 'away');
          const isIncomingPass =
            !myTeamHasBallNow &&
            this.lastTouchTeam === teamSide &&
            (ballSpeedSq > 0.7 || this.ballPos.y > 0.55) &&
            ((this.passTargetTimer > 0 && p === this.passTargetPlayer) ||
              (!this.isCoop() && isLocalHome && distBall < 11.5 && p === closestAnyHome) ||
              (this.is1v1Host() && !isLocalHome && distBall < 11.5 && p === closestAnyAway));
          const intercept = this.computeIncomingIntercept(p);
          const ix = intercept.x;
          const iz = intercept.z;
          const idx = ix - p.x;
          const idz = iz - p.z;
          const id = Math.max(0.001, intercept.dist);
          const rawInMag = Math.hypot(pIn.x, pIn.z);
          const inputDotToBall = rawInMag > 0.08 ? (pIn.x * idx + pIn.z * idz) / (rawInMag * id) : 1;
          const wantSteerToPass =
            isIncomingPass &&
            (rawInMag < 0.08 || (distBall < 9.5 && inputDotToBall > -0.58));

          if (rawInMag < 0.08 && isIncomingPass) {
            const spd = Math.min(p.speedBase * 0.98, id * 3.8);
            targetVx = (idx / id) * spd;
            targetVz = (idz / id) * spd;
          } else {
            const sprinting = pSprint && p.stamina > 5 && inputMag > 0.05;
            if (sprinting) {
              p.stamina = Math.max(0, p.stamina - dt * 20);
              if (Math.random() < 0.10) this.spawnDust(p.x, 0, p.z, 1, 1.2);
            } else {
              p.stamina = Math.min(100, p.stamina + dt * 16);
            }

            const staminaFactor =
              p.stamina < 25 ? THREE.MathUtils.lerp(0.84, 1.0, p.stamina / 25) : 1.0;
            const speedMult = (sprinting ? 1.24 : 1.0) * staminaFactor;
            targetVx = pSmX * p.speedBase * speedMult;
            targetVz = pSmZ * p.speedBase * speedMult;

            // Smooth predictive magnetic first-touch blend onto incoming pass
            if (wantSteerToPass && id > 0.12) {
              const assistSpd = Math.min(p.speedBase * 1.02, id * 4.0);
              const blend = p === this.passTargetPlayer && distBall < 5.5 ? 0.72 : 0.54;
              targetVx = THREE.MathUtils.lerp(targetVx, (idx / id) * assistSpd, blend);
              targetVz = THREE.MathUtils.lerp(targetVz, (idz / id) * assistSpd, blend);
            }
          }
        }
      } else if (p.isGK) {
        const attackDir = this.getAttackDir(p.team);
        const goalLineX = -attackDir * this.pitchHalfX;
        const diffCfg = AI_DIFFICULTY_CONFIGS[this.difficulty];
        const gkStatFactor = 1 + THREE.MathUtils.clamp((p.defStat - 82) * 0.012, -0.06, 0.20);
        const oppGkRatingScale = THREE.MathUtils.clamp(0.88 + (this.opponent.rating - 75) * 0.016, 0.85, 1.22);
        const gkSkill =
          p.team === 'away' && !this.awayLineup
            ? diffCfg.gkSkillScale * oppGkRatingScale
            : 1.05 * gkStatFactor;

        // Angle-bisector positioning: position on line between ball and goal center to cut down shooting angle
        const toBallX = this.ballPos.x - goalLineX;
        const toBallZ = this.ballPos.z;
        const ballGoalDist = Math.hypot(toBallX, toBallZ) || 1;
        const centralness = 1 - THREE.MathUtils.clamp(Math.abs(toBallZ) / 14.0, 0, 0.72);
        const stepOut = THREE.MathUtils.clamp(
          ((1 - ballGoalDist / 26.0) * 2.15 * centralness + 0.78) * THREE.MathUtils.lerp(1, gkSkill, 0.25),
          0.72,
          3.15
        );

        const velTowardGoal = -this.ballVel.x * attackDir;
        const ballDistFromGoal = (this.ballPos.x - goalLineX) * attackDir;
        const isAerialLobIncoming =
          this.lastTouchTeam !== p.team &&
          velTowardGoal > 2.4 &&
          ballDistFromGoal > 1.2 &&
          ballDistFromGoal < 28.0 &&
          (this.ballVel.y > 2.4 || this.ballPos.y > 2.05);

        const inOwnBox =
          Math.abs(this.ballPos.x - goalLineX) < 9.5 && Math.abs(this.ballPos.z) < 8.8;
        const rush1v1 =
          !isAerialLobIncoming &&
          inOwnBox &&
          activeOwner !== null &&
          activeOwner.team !== p.team &&
          ballGoalDist < 7.6 &&
          this.ballPos.y < 1.85;
        const comeOutSweep =
          !isAerialLobIncoming &&
          inOwnBox &&
          !activeOwner &&
          this.ballPos.y < 1.85 &&
          Math.abs(this.ballVel.x) < 7.5 &&
          ballGoalDist < 10.0;

        let destX: number;
        let desiredZ: number;
        let lobThreat = false;

        if (isAerialLobIncoming) {
          const tLine = THREE.MathUtils.clamp(
            ballDistFromGoal / Math.max(0.8, velTowardGoal),
            0.05,
            1.75
          );
          const zAtLine = this.ballPos.z + this.ballVel.z * tLine;
          const yAtLine =
            this.ballPos.y + this.ballVel.y * tLine - 0.5 * this.modeProfile.gravity * tLine * tLine;
          if (Math.abs(zAtLine) < this.goalHalfZ + 1.5 && yAtLine < this.goalHeight + 1.45) {
            lobThreat = true;
          }
        }

        if (lobThreat) {
          // Immediately backpedal onto the goal line & track predicted lob target to stop auto-lob goals!
          const tGkLine = THREE.MathUtils.clamp(
            Math.max(0, ballDistFromGoal - 0.68) / Math.max(0.8, velTowardGoal),
            0.04,
            1.65
          );
          const zPredLine = this.ballPos.z + this.ballVel.z * tGkLine;
          destX = goalLineX + attackDir * 0.68;
          desiredZ = THREE.MathUtils.clamp(zPredLine, -this.goalHalfZ + 0.42, this.goalHalfZ - 0.42);
        } else if (rush1v1) {
          // Close down 1v1 attacker angle aggressively and force K-block saves
          destX = THREE.MathUtils.lerp(goalLineX + attackDir * 0.85, this.ballPos.x, 0.36);
          desiredZ = THREE.MathUtils.clamp(
            this.ballPos.z * 0.46,
            -this.goalHalfZ + 0.45,
            this.goalHalfZ - 0.45
          );
        } else if (comeOutSweep) {
          destX = ballPredX;
          desiredZ = ballPredZ;
        } else {
          destX = goalLineX + (toBallX / ballGoalDist) * stepOut;
          destX = attackDir > 0
            ? THREE.MathUtils.clamp(destX, -this.pitchHalfX + 0.72, -this.pitchHalfX + 3.45)
            : THREE.MathUtils.clamp(destX, this.pitchHalfX - 3.45, this.pitchHalfX - 0.72);
          desiredZ = THREE.MathUtils.clamp(
            (toBallZ / ballGoalDist) * (stepOut * 0.90 + 0.42),
            -this.goalHalfZ + 0.45,
            this.goalHalfZ - 0.45
          );
        }

        const dx = destX - p.x;
        const dz = desiredZ - p.z;
        const d = Math.hypot(dx, dz);
        p.gkSweeping = (comeOutSweep && d > 1.8) || rush1v1;
        if (rush1v1 && distBall < 2.25 && p.diveTimer <= 0 && p.touchCooldown <= 0) {
          p.rig.playAction('gk_block_1v1');
        }

        // Predictive shot detection & real lateral dive physics
        if (
          p.diveTimer <= 0 &&
          velTowardGoal > 4.4 &&
          ballDistFromGoal > 0.6 &&
          ballDistFromGoal < 24.0 &&
          this.lastTouchTeam !== p.team
        ) {
          const tGoal = Math.abs((p.x - this.ballPos.x) / Math.max(0.1, Math.abs(this.ballVel.x)));
          if (tGoal > 0.05 && tGoal < 0.98) {
            const zPred = this.ballPos.z + this.ballVel.z * tGoal;
            const yPred = Math.max(BALL_RADIUS, this.ballPos.y + this.ballVel.y * tGoal - 0.5 * this.modeProfile.gravity * tGoal * tGoal);
            const dzGoal = zPred - p.z;
            if (Math.abs(zPred) < this.goalHalfZ + 1.25 && yPred < this.goalHeight + 0.95 && Math.abs(dzGoal) > 0.48) {
              p.diveTimer = 1.08;
              p.facing = Math.atan2(this.ballPos.x - p.x, this.ballPos.z - p.z);
              const diveSpd = THREE.MathUtils.clamp(
                (Math.abs(dzGoal) / Math.max(0.22, tGoal)) * THREE.MathUtils.lerp(0.84, 1.12, (gkSkill - 0.7) / 0.5),
                3.8,
                7.6 * Math.max(0.88, Math.min(1.14, gkSkill))
              );
              const diveDirZ = Math.sign(dzGoal);
              p.diveVx = THREE.MathUtils.clamp((this.ballPos.x - p.x) * 0.08, -1.2, 1.2);
              p.diveVz = diveDirZ * diveSpd;
              const rightX = -Math.cos(p.facing);
              const rightZ = Math.sin(p.facing);
              const dotRight = (this.ballPos.x - p.x) * rightX + (zPred - p.z) * rightZ;
              const diveAnim = dotRight >= 0 ? 'gk_dive_right' : 'gk_dive_left';
              p.rig.playAction(diveAnim);
              this.onSendEvent?.({ type: 'action', playerIdx: this.players.indexOf(p), anim: diveAnim });
            }
          }
        }

        if (p.diveTimer > 0) {
          if (p.diveTimer > 0.44) {
            targetVx = p.diveVx || 0;
            targetVz = p.diveVz || 0;
          } else {
            targetVx = 0;
            targetVz = 0;
          }
        } else if (d > 0.08) {
          const speedMult = lobThreat ? 1.12 * gkSkill : rush1v1 ? 1.06 * gkSkill : comeOutSweep ? 0.96 : 0.88;
          const spd = Math.min(p.speedBase * speedMult, (d - 0.08) * 3.8);
          targetVx = (dx / d) * spd;
          targetVz = (dz / d) * spd;
        }

        const skillFactor = THREE.MathUtils.clamp((gkSkill - 0.72) / 0.50, 0, 1);
        const reachBoost = THREE.MathUtils.lerp(0.86, 1.15, skillFactor);
        const saveReach = (p.diveTimer > 0 ? 1.88 : rush1v1 ? 1.72 : 1.64) * reachBoost;
        const nearOwnLine = ballDistFromGoal < 3.4;
        const aerialJumpMaxY = nearOwnLine
          ? THREE.MathUtils.lerp(2.04, 2.66, skillFactor)
          : THREE.MathUtils.lerp(1.94, 2.38, skillFactor);
        const saveMaxY = Math.max(p.diveTimer > 0 ? 2.28 : 2.08, aerialJumpMaxY);

        if (distBall < saveReach && this.ballPos.y < saveMaxY && p.touchCooldown <= 0 && !this.gkHolder) {
          const incomingSpeed = this.ballVel.length();
          const isHighTip = this.ballPos.y >= 1.78 && velTowardGoal > 2.2;
          const isFriendlyBackpass =
            this.lastTouchTeam === p.team &&
            this.lastTouchAction !== 'shoot' &&
            !isHighTip &&
            incomingSpeed < 18.0;
          const isFastWideShot =
            !isFriendlyBackpass &&
            (isHighTip ||
              p.diveTimer > 0.15 ||
              (rush1v1 && incomingSpeed > 11.2) ||
              (incomingSpeed > 13.8 && Math.abs(this.ballPos.z - p.z) > 0.65 && Math.random() < 0.48));

          if (p.team === 'home' && !isFriendlyBackpass) {
            const st = this.playerStatsMap.get(p.id);
            if (st) st.saves++;
            this.addPlayerRating(p.id, 0.25);
          }

          if (isFastWideShot) {
            const sideSign = Math.sign(this.ballPos.z - p.z || (this.ballPos.z >= 0 ? 1 : -1));
            const pushZ = isHighTip
              ? sideSign * (1.8 + Math.random() * 2.4)
              : sideSign * (6.2 + Math.random() * 3.4);
            // High lobs/shots get tipped cleanly UP and OVER the crossbar for a realistic corner kick;
            // low/wide dives parry safely toward the flank instead of back into the striker's feet!
            const pushX = isHighTip
              ? -attackDir * (3.8 + Math.random() * 1.4)
              : -attackDir * (1.9 + Math.random() * 1.8);
            this.ballVel.set(pushX, isHighTip ? 5.4 : 2.6, pushZ);
            this.ballSpin.multiplyScalar(0.35);
            p.touchCooldown = 0.50;
            if (isHighTip) {
              p.rig.playAction('gk_parry_high');
              this.onSendEvent?.({ type: 'action', playerIdx: this.players.indexOf(p), anim: 'gk_parry_high' });
            } else if (p.gkSweeping) {
              p.rig.playAction('gk_block_1v1');
              this.onSendEvent?.({ type: 'action', playerIdx: this.players.indexOf(p), anim: 'gk_block_1v1' });
            }
            if (this.lastTouchTeam === 'home' && p.team === 'away') {
              this.resetHomePassStreak();
            } else if (this.lastTouchTeam === 'away' && p.team === 'home') {
              this.resetAwayPassStreak();
            }
            this.lastTouchTeam = p.team;
            this.lastTouchPlayer = p;
            this.lastTouchAction = 'gk_punt';
            matchAudio.playGkCatch();
            matchAudio.playCrowdOoh();
            this.onSendEvent?.({ type: 'catch' });
            matchAudio.triggerHaptic(18);
            if (p.team === 'home') {
              this.matchCoinsEarned += 8;
              this.showHighlightToast('WERELDREDDING!', `${p.name} redt fantastisch! +8 Munten`, 'emerald');
              this.commentary = isHighTip
                ? `${p.name} tikt die bal prachtig over de lat! Hoekschop!`
                : this.nextLine('save_home_tip', [
                    `${p.name} ranselt de bal knap naar de zijkant!`,
                    `Wat een reflex van ${p.name}! Hij houdt het doel schoon!`,
                    `${p.name} duwt de poging uitstekend uit de hoek!`,
                    `Sublieme redding van ${p.name} in de benedenhoek!`,
                  ]);
              matchAudio.speakCommentary(
                matchAudio.pickCommentaryLine('save', `Knappe redding van ${p.name}!`),
                true,
                'save'
              );
              this.triggerCoachReaction('clap', {
                category: 'save_home',
                lines: ['Bravo, topredding!', 'Knap gepakt!', 'Heerlijke reflex!'],
                duration: 2.8,
                priority: 6,
                cooldown: 4,
              });
            } else {
              this.commentary = isHighTip
                ? `De doelman van ${this.opponent.shortName} tikt hem nog net over de lat!`
                : this.nextLine('save_away_tip', [
                    `De doelman van ${this.opponent.shortName} weert de bal naar de flank!`,
                    `Sterke redding van de ${this.opponent.shortName}-doelman!`,
                    `Net geen doelpunt! De doelman duikt naar de goede hoek.`,
                  ]);
              matchAudio.speakCommentary(
                matchAudio.pickCommentaryLine('save', this.commentary),
                true,
                'save'
              );
              this.triggerCoachReaction('sad', {
                category: 'save_away',
                lines: ['Oei, wat een kans!', 'Bijna binnen! Doorgaan!', 'Jammer, volgende raak!'],
                duration: 2.6,
                priority: 6,
                cooldown: 4,
              });
            }
          } else {
            // Catch & Hold in gloved hands, then punt/throw out!
            this.gkHolder = p;
            this.gkHoldTimer = isFriendlyBackpass
              ? (p.team === 'home' || isHostMp) ? 2.5 : 1.3
              : (p.team === 'home' || isHostMp) ? 2.85 : 1.45;
            p.diveTimer = 0;
            p.diveVx = 0;
            p.diveVz = 0;
            p.rig.playAction('gk_catch');
            this.onSendEvent?.({ type: 'action', playerIdx: this.players.indexOf(p), anim: 'gk_catch' });
            this.onSendEvent?.({ type: 'catch' });
            if (this.lastTouchTeam === 'home' && p.team === 'away') {
              this.resetHomePassStreak();
            } else if (this.lastTouchTeam === 'away' && p.team === 'home') {
              this.resetAwayPassStreak();
            }
            this.lastTouchTeam = p.team;
            this.lastTouchPlayer = p;
            this.lastTouchAction = 'gk_punt';
            this.ballVel.set(0, 0, 0);
            this.ballSpin.set(0, 0, 0);
            if (p.team === 'away') {
              this.drawLastPossessionActorId = null;
            } else if (this.playStyle === 'draw3d' && this.drawAutoPauseCooldown <= 0) {
              this.drawLastPossessionActorId = p.id;
              this.enterDrawFreeze('reception');
            }
            matchAudio.playGkCatch();
            if (!isFriendlyBackpass) {
              matchAudio.triggerHaptic(16);
            }

            if (isFriendlyBackpass) {
              // Calm teammate back-pass control: NO save stat, NO coins, NO "Wereldredding" toast, calm buildup commentary
              if (p.team === 'home') {
                if (!this.isCoop() || p !== this.awayControlledPlayer) {
                  this.controlledPlayer = p;
                }
                this.ensureDistinctCoopSeats();
                this.commentary = this.nextLine('gk_backpass_home', [
                  `Rustig teruggespeeld op ${p.name}, opnieuw opbouwen van achteruit.`,
                  `Even achteruit naar doelman ${p.name} om de rust in de ploeg te houden.`,
                  `${p.name} controleert de terugspeelbal en zoekt meteen een vrije ploegmaat.`,
                ]);
                matchAudio.speakCommentary(
                  matchAudio.pickCommentaryLine('backpass', this.commentary),
                  false,
                  'backpass'
                );
              } else if (this.is1v1Host()) {
                this.awayControlledPlayer = p;
                this.commentary = `Terugspeelbal gecontroleerd door ${p.name}.`;
              } else {
                this.commentary = `${this.opponent.shortName} speelt even terug naar de eigen doelman.`;
              }
            } else if (p.team === 'home') {
              if (!this.isCoop() || p !== this.awayControlledPlayer) {
                this.controlledPlayer = p;
              }
              this.ensureDistinctCoopSeats();
              this.matchCoinsEarned += 8;
              this.showHighlightToast('KLEMVAST!', `${p.name} vangt de bal! +8 Munten`, 'emerald');
              this.commentary = this.nextLine('save_home_catch', [
                `Klemvast door ${p.name}! Kies richting en trap uit!`,
                `${p.name} plukt de bal rustig uit de lucht en brengt meteen gevaar weg.`,
                `Betrouwbare redding van ${p.name}!`,
                `${p.name} staat uitstekend opgesteld en pakt het schot klemvast!`,
              ]);
              matchAudio.playCrowdCheer();
              matchAudio.speakCommentary(
                matchAudio.pickCommentaryLine('save', `Klemvast van ${p.name}!`),
                true,
                'save'
              );
            } else if (this.is1v1Host()) {
              this.awayControlledPlayer = p;
              this.commentary = `${p.name} vangt de bal klemvast!`;
            } else {
              this.commentary = this.nextLine('save_away_catch', [
                `De doelman van ${this.opponent.shortName} pakt de bal klemvast.`,
                `Geen goal! De doelman van ${this.opponent.shortName} zit er goed bij.`,
                `De poging wordt klemvast gepakt door ${this.opponent.shortName}.`,
              ]);
              matchAudio.speakCommentary(
                matchAudio.pickCommentaryLine('save', `De doelman heeft hem klemvast!`),
                true,
                'save'
              );
            }
          }
        }
      } else if (p.stumbleTimer > 0) {
        targetVx = p.vx * 0.88;
        targetVz = p.vz * 0.88;
      } else {
        // Active Outfield AI (Home teammates & Away opponents)
        const attackDir = this.getAttackDir(p.team);
        const targetHomeX = this.getTargetHomeX(p);
        const targetHomeZ = this.getTargetHomeZ(p);
        const teamTactic = p.team === 'home' ? this.homeTactic : this.awayTactic;
        const tacticShift = teamTactic === 'attacking' ? 4.4 : teamTactic === 'defensive' ? -4.6 : 0;
        const myTeamHasBall = (p.team === 'home') === homeInPossession;
        const isBallCarrier =
          activeOwner === p ||
          (p.team === 'away' && distBall < 1.35 && !homeInPossession && p === closestAway);

        const homeU = THREE.MathUtils.clamp(
          targetHomeX * attackDir + tacticShift,
          -this.pitchHalfX + 3.2,
          this.pitchHalfX - 2.6
        );
        const ballU = this.ballPos.x * attackDir;
        const isDefender = homeU < -7;
        const isAttacker = homeU > 6;

        let destX: number;
        let destZ: number;
        let maxSpdMult = 0.82;

        if (
          (!this.kickoffAwaitingTouch || p.team === this.kickoffTeam) &&
          !activeOwner &&
          !p.isGK &&
          p.touchCooldown <= 0 &&
          this.ballPos.y >= 1.02 &&
          this.ballPos.y <= 2.45 &&
          distBall < 1.72
        ) {
          const nearAttBox = (p.x - attackDir * this.pitchHalfX) * attackDir > -14.5 && Math.abs(p.z) < 9.5;
          const nearDefBox = (p.x + attackDir * this.pitchHalfX) * attackDir < 11.5 && Math.abs(p.z) < 10.5;
          if (nearAttBox && (myTeamHasBall || this.lastTouchTeam === p.team || Math.random() < 0.7)) {
            const goalX = attackDir * this.pitchHalfX;
            const aimZ = (Math.random() - 0.5) * 3.8;
            const sdx = goalX - this.ballPos.x;
            const sdz = aimZ - this.ballPos.z;
            const sd = Math.hypot(sdx, sdz) || 1;
            const spd = 12.0 + Math.random() * 3.6;
            p.facing = Math.atan2(sdx, sdz);
            this.kickBall(p, (sdx / sd) * spd, 0.75, (sdz / sd) * spd, 0.9, 'header');
            if (p.team === 'home') {
              this.homeShots++;
              if (Math.abs(aimZ) <= this.goalHalfZ) this.homeShotsOnTarget++;
              const st = this.playerStatsMap.get(p.id);
              if (st) st.shots++;
              this.lastShotTimestamp = performance.now();
              this.commentary = this.nextLine('ai_header', [
                `Kopbal van ${p.name} richting doel!`,
                `${p.name} duikt knap op bij de eerste paal!`,
              ]);
              matchAudio.playCrowdCheer();
              matchAudio.speakCommentary(this.commentary, false, 'shot');
            } else {
              this.awayShots++;
              if (Math.abs(aimZ) <= this.goalHalfZ) this.awayShotsOnTarget++;
            }
          } else if (nearDefBox && this.lastTouchTeam !== p.team && Math.random() < 0.65) {
            const clearZ = Math.sign(p.z || 1) * 7.0;
            const sdx = attackDir * 10.0 - this.ballPos.x;
            const sdz = clearZ - this.ballPos.z;
            const sd = Math.hypot(sdx, sdz) || 1;
            const spd = 11.8 + Math.random() * 2.8;
            p.facing = Math.atan2(sdx, sdz);
            this.kickBall(p, (sdx / sd) * spd, 3.6, (sdz / sd) * spd, 0.82, 'header');
            this.commentary = `${p.name} kopt de bal weg uit de zestien!`;
          }
        }

        if (isBallCarrier) {
          // Patient EA FC AI build-up: hold ball calmly, scan field, shield under pressure, avoid pinball!
          if (this.lastAiCarrierId !== p.id) {
            this.lastAiCarrierId = p.id;
            p.aiHoldTimer =
              this.difficulty === 'hard'
                ? 0.75 + Math.random() * 0.50
                : this.difficulty === 'easy'
                  ? 1.15 + Math.random() * 0.55
                  : 0.92 + Math.random() * 0.62;
          }

          destX = attackDir * (this.pitchHalfX - 2.4);
          destZ = THREE.MathUtils.clamp(p.z * 0.42, -5.8, 5.8);
          const nearOpp = this.findNearestOpponentInfo(p.x, p.z, p.team);
          if (nearOpp.player && nearOpp.dist < 4.5 && (nearOpp.player.x - p.x) * attackDir > -0.6) {
            const evadeSign = p.z >= nearOpp.player.z ? 1 : -1;
            destZ = THREE.MathUtils.clamp(
              nearOpp.player.z + evadeSign * 3.8,
              -this.pitchHalfZ + 2.4,
              this.pitchHalfZ - 2.4
            );
          }
          maxSpdMult = p.aiHoldTimer > 0 ? 0.76 : 0.84;

          const underUrgentPressure = nearOpp.dist < 2.35;
          if (allowAiAction && p.touchCooldown <= 0 && this.ballPos.y < 1.25 && (p.aiHoldTimer <= 0 || underUrgentPressure)) {
            const distGoal = Math.hypot(p.x - attackDir * this.pitchHalfX, p.z);
            const isWingCrossZone =
              Math.abs(p.z) > 7.4 && (p.x - attackDir * this.pitchHalfX) * attackDir > -13.0;
            if (distGoal < 16.0 && Math.abs(p.z) < 10.5) {
              this.performAiShot(p);
            } else if (isWingCrossZone && Math.random() < 0.54) {
              // Wingers deliver curved crosses into the box when teammates are inside
              const crossTarget = this.findBestPassTarget(p, true);
              if (crossTarget && Math.abs(crossTarget.z) < 7.2) {
                this.executePass(p, true, true);
              } else {
                this.performAiShot(p);
              }
            } else {
              const openMate = this.findBestPassTarget(p, true);
              const mateAhead = openMate && (openMate.x - p.x) * attackDir > 2.2;
              const deepBuildUp = p.x * attackDir < -10.0 && nearOpp.dist < 4.2;
              if (openMate && (nearOpp.dist < 2.9 || deepBuildUp || (mateAhead && Math.random() < 0.36))) {
                const isThrough = (openMate.x - p.x) * attackDir > 4.6 && Math.random() < 0.25;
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
          const distRemoteToBall =
            this.isCoop() && isHostMp
              ? Math.hypot(this.awayControlledPlayer.x - this.ballPos.x, this.awayControlledPlayer.z - this.ballPos.z)
              : Infinity;
          const strikerSlot = this.matchMode === 'futsal' ? 4 : 6;
          const isKickoffTakerAi =
            this.kickoffAwaitingTouch && p.team === this.kickoffTeam && p.slotIndex === strikerSlot;
          const canContestKickoff = !this.kickoffAwaitingTouch || p.team === this.kickoffTeam;
          const isHomeAiPresser =
            canContestKickoff &&
            p.team === 'home' &&
            p === closestHomeAi &&
            p !== coopAnchor &&
            !homeInPossession &&
            ((distControlledToBall > 2.4 && distRemoteToBall > 2.4) ||
              (distBall < distControlledToBall + 0.9 && distBall < distRemoteToBall + 0.9));
          const isAwayPresser =
            canContestKickoff && p.team === 'away' && !myTeamHasBall && p === closestAway;
          const isPassReceiver = isLooseBall && this.passTargetTimer > 0 && p === this.passTargetPlayer;
          const isLooseNearMe =
            canContestKickoff &&
            isLooseBall &&
            (distBall < 6.2 || (ballSpeedSq > 3.5 && distBall < 11.0)) &&
            isClosestTeamInterceptor;
          const isUrgentLoose =
            canContestKickoff &&
            isLooseBall &&
            distBall < 2.8 &&
            Math.hypot(ballPredX - p.x, ballPredZ - p.z) < 3.2;

          if (isKickoffTakerAi) {
            destX = 0;
            destZ = 0;
            maxSpdMult = 0.85;
            if (distBall < 1.45 && this.kickoffAiTimer <= 0 && allowAiAction) {
              const koMate = this.findBestPassTarget(p, true);
              if (koMate) {
                this.executePass(p, false, true);
              } else {
                const koDir = this.getAttackDir(p.team);
                this.kickBall(p, -koDir * 5.8, 0.25, 0.4, 0.55, 'pass');
              }
            }
          } else if (isHomeAiPresser || isAwayPresser || isPassReceiver || isLooseNearMe || isUrgentLoose) {
            if (isPassReceiver) {
              const intercept = this.computeIncomingIntercept(p);
              destX = intercept.x;
              destZ = intercept.z;
            } else {
              const tRay =
                ballSpeedSq > 0.5
                  ? THREE.MathUtils.clamp(
                      ((p.x - this.ballPos.x) * this.ballVel.x +
                        (p.z - this.ballPos.z) * this.ballVel.z) /
                        ballSpeedSq,
                      0,
                      0.55
                    )
                  : 0;
              destX = THREE.MathUtils.clamp(
                this.ballPos.x + this.ballVel.x * tRay,
                -this.pitchHalfX + 0.8,
                this.pitchHalfX - 0.8
              );
              destZ = THREE.MathUtils.clamp(
                this.ballPos.z + this.ballVel.z * tRay,
                -this.pitchHalfZ + 0.8,
                this.pitchHalfZ - 0.8
              );
            }
            // Jockey slightly goal-side when closing down an opponent carrier so defender doesn't overrun
            if (!myTeamHasBall && activeOwner && distBall < 2.6) {
              destX = THREE.MathUtils.clamp(destX - attackDir * 0.36, -this.pitchHalfX + 0.8, this.pitchHalfX - 0.8);
            }
            maxSpdMult = isPassReceiver
              ? 0.96
              : p.team === 'away' && !this.awayLineup
                ? this.difficulty === 'easy'
                  ? 0.76
                  : this.difficulty === 'hard'
                    ? 0.94
                    : 0.86
                : 0.86;
            if (!myTeamHasBall && activeOwner && distBall < 2.4) {
              maxSpdMult *= 0.84;
            }

            const aiTackleChance =
              p.team === 'away' && !this.awayLineup
                ? this.difficulty === 'easy'
                  ? 0.12
                  : this.difficulty === 'hard'
                    ? 0.34
                    : 0.22
                : 0.22;

            if (
              !myTeamHasBall &&
              activeOwner &&
              distBall < 2.05 &&
              p.tackleCooldown <= 0 &&
              allowAiAction &&
              Math.random() < aiTackleChance
            ) {
              this.performSlidingTackle(p);
            }
          } else if (myTeamHasBall) {
            // Support Triangles, Box Crossing Runs & Active Passing-Lane Clearance
            const carrierZSign = this.ballPos.z >= 0 ? 1 : -1;
            const isWideCrossPos = Math.abs(this.ballPos.z) > 6.8 && ballU > 11.0;
            let targetU: number;
            let targetZ = targetHomeZ * 0.84 + this.ballPos.z * 0.24;
            if (isAttacker) {
              if (isWideCrossPos) {
                targetU = this.pitchHalfX - 5.2;
                targetZ = p.slotIndex % 2 === 0 ? -carrierZSign * 2.8 : carrierZSign * 1.5;
              } else {
                // Diagonal runs in behind into open half-spaces
                targetU = THREE.MathUtils.clamp(
                  Math.max(homeU + 5.6, ballU + 6.0),
                  -2.0,
                  this.pitchHalfX - 2.0
                );
                if (Math.abs(targetHomeZ) > 3.5) {
                  targetZ = targetHomeZ * 0.92;
                } else {
                  targetZ = -carrierZSign * 4.4;
                }
              }
            } else if (!isDefender) {
              // Nearest midfielder offers a clean angled support triangle
              targetU = THREE.MathUtils.clamp(
                Math.max(homeU + 3.6, ballU - 3.4),
                -11.0,
                this.pitchHalfX - 4.8
              );
              targetZ = THREE.MathUtils.clamp(
                this.ballPos.z - carrierZSign * 5.2,
                -this.pitchHalfZ + 2.4,
                this.pitchHalfZ - 2.4
              );
            } else {
              targetU = THREE.MathUtils.clamp(
                Math.max(homeU + 3.2, ballU - 11.2),
                -this.pitchHalfX + 5.0,
                4.5
              );
            }
            destX = targetU * attackDir;
            destZ = THREE.MathUtils.clamp(
              targetZ,
              -this.pitchHalfZ + 2.2,
              this.pitchHalfZ - 2.2
            );

            // Prevent crowding the ball carrier — peel into open half-space/wing
            const distToBallTarget = Math.hypot(destX - this.ballPos.x, destZ - this.ballPos.z);
            if (distToBallTarget < 5.2) {
              const pushSign = destZ >= this.ballPos.z ? 1 : -1;
              destZ = THREE.MathUtils.clamp(
                this.ballPos.z + pushSign * 5.4,
                -this.pitchHalfZ + 2.2,
                this.pitchHalfZ - 2.2
              );
            }

            // Probe lateral passing lanes so teammates step out of opponent cover shadows
            if (!isDefender) {
              let bestOpenZ = destZ;
              let bestOpenScore = -Infinity;
              for (const zShift of [0, -3.4, 3.4]) {
                const candZ = THREE.MathUtils.clamp(destZ + zShift, -this.pitchHalfZ + 2.2, this.pitchHalfZ - 2.2);
                const oppDist = this.findNearestOpponentInfo(destX, candZ, p.team).dist;
                const clear = !this.isPointPassLaneBlocked(this.ballPos.x, this.ballPos.z, destX, candZ, p.team);
                const candScore = (clear ? 4.0 : 0) + Math.min(oppDist, 6.0) - Math.abs(zShift) * 0.22;
                if (candScore > bestOpenScore) {
                  bestOpenScore = candScore;
                  bestOpenZ = candZ;
                }
              }
              destZ = bestOpenZ;
            }
            maxSpdMult = isAttacker ? 0.84 : 0.77;
          } else {
            // Active Defending: cover passing lanes + compact goal-side defensive marking
            const isCover =
              (p.team === 'home' && p === secondHomeAi) ||
              (p.team === 'away' && p === secondAway);

            if (isCover) {
              const coverU = THREE.MathUtils.clamp(
                ballU - 3.8,
                -this.pitchHalfX + 3.5,
                this.pitchHalfX - 4.0
              );
              destX = coverU * attackDir;
              destZ = THREE.MathUtils.clamp(
                this.ballPos.z * 0.54,
                -this.pitchHalfZ + 2.6,
                this.pitchHalfZ - 2.6
              );
              maxSpdMult = p.x * attackDir > ballU ? 0.86 : 0.80;
            } else if (isDefender) {
              // Goal-side between ball/threat and own goal
              let defU = THREE.MathUtils.clamp(
                Math.min(homeU + ballU * 0.45, ballU - 2.4),
                -this.pitchHalfX + 3.0,
                -1.2
              );
              let defZ = THREE.MathUtils.clamp(
                targetHomeZ * 0.52 + this.ballPos.z * 0.48,
                -this.pitchHalfZ + 2.4,
                this.pitchHalfZ - 2.4
              );
              // Track nearest dangerous opponent attacker in defensive half goal-side
              for (const opp of this.players) {
                if (opp.team === p.team || opp.isGK) continue;
                const oppU = opp.x * attackDir;
                if (oppU < 2.0 && Math.abs(opp.z - targetHomeZ) < 8.5) {
                  defU = THREE.MathUtils.clamp(
                    Math.min(defU, oppU - 1.7),
                    -this.pitchHalfX + 2.8,
                    -1.2
                  );
                  defZ = THREE.MathUtils.lerp(defZ, opp.z * 0.90, 0.35);
                  break;
                }
              }
              destX = defU * attackDir;
              destZ = defZ;
              maxSpdMult = p.x * attackDir > ballU ? 0.86 : 0.78;
            } else if (!isAttacker) {
              // Compact midfield block behind/around ball
              const midU = THREE.MathUtils.clamp(
                homeU + ballU * 0.48 - 2.2,
                -this.pitchHalfX + 6.5,
                Math.max(1.0, ballU - 1.4)
              );
              destX = midU * attackDir;
              destZ = THREE.MathUtils.clamp(
                targetHomeZ * 0.64 + this.ballPos.z * 0.36,
                -this.pitchHalfZ + 2.2,
                this.pitchHalfZ - 2.2
              );
              maxSpdMult = 0.74;
            } else {
              // Forwards tuck in ready for counter-press / transition
              const attU = THREE.MathUtils.clamp(
                homeU * 0.50 + ballU * 0.46,
                -5.5,
                Math.min(this.pitchHalfX - 4.0, ballU + 4.5)
              );
              destX = attU * attackDir;
              destZ = THREE.MathUtils.clamp(
                targetHomeZ * 0.72 + this.ballPos.z * 0.25,
                -this.pitchHalfZ + 2.2,
                this.pitchHalfZ - 2.2
              );
              maxSpdMult = 0.72;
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

      // Momentum-aware plant-and-cut acceleration & deceleration (EA FC weight)
      const isHumanControlled =
        p === this.controlledPlayer || (isHostMp && p === this.awayControlledPlayer);
      const pSmXCtrl = p === this.controlledPlayer ? this.smoothInputX : this.remoteSmoothInputX;
      const pSmZCtrl = p === this.controlledPlayer ? this.smoothInputZ : this.remoteSmoothInputZ;
      const ctrlInMag = isHumanControlled ? Math.hypot(pSmXCtrl, pSmZCtrl) : 0;
      const isDribblingBall =
        p === this.lastTouchPlayer &&
        p.touchCooldown <= 0 &&
        distBall < 1.45 &&
        this.ballPos.y < 1.25;

      const curSpd = Math.hypot(p.vx, p.vz);
      const tgtSpd = Math.hypot(targetVx, targetVz);
      const agilityBonus = ((p.dribbleStat - 75) / 25) * 1.05;
      let velRate = 4.9 + agilityBonus;
      if (p.isGK && p.diveTimer > 0) {
        velRate = p.diveTimer > 0.44 ? 16.0 : 5.0;
      } else if (p.stumbleTimer > 0) {
        velRate = 4.0;
      } else if (p.tackleTimer > 0) {
        velRate = 3.8;
      } else if (tgtSpd < 0.2) {
        velRate = 4.4; // Natural coasting stop
      } else if (curSpd > 0.45 && tgtSpd > 0.45) {
        const dotVel = (p.vx * targetVx + p.vz * targetVz) / (curSpd * tgtSpd);
        if (dotVel < -0.15) {
          velRate = (isHumanControlled && isDribblingBall ? 10.6 : 8.6) + agilityBonus; // Crisp plant-and-cut braking when reversing
          if (curSpd > p.speedBase * 0.72 && Math.random() < 0.25) {
            this.spawnTurfScuff(p.x, p.z, p.facing, 0.72);
          }
          if (curSpd > p.speedBase * 0.68 && !isDribblingBall) {
            targetVx *= 0.68;
            targetVz *= 0.68;
          }
        } else if (dotVel < 0.55) {
          velRate = (isHumanControlled && isDribblingBall ? 8.2 : 6.5) + agilityBonus;
        }
      }
      const accelScale = this.modeProfile.playerAccelMul;
      p.vx = THREE.MathUtils.damp(p.vx, targetVx, velRate * accelScale, dt);
      p.vz = THREE.MathUtils.damp(p.vz, targetVz, velRate * accelScale, dt);
      const pPad = this.modeProfile.hasBoarding ? -0.35 : 1.5;
      p.x = THREE.MathUtils.clamp(p.x + p.vx * dt, -this.pitchHalfX - pPad, this.pitchHalfX + pPad);
      p.z = THREE.MathUtils.clamp(p.z + p.vz * dt, -this.pitchHalfZ - pPad, this.pitchHalfZ + pPad);

      if (this.kickoffAwaitingTouch && !p.isGK && p.team !== this.kickoffTeam) {
        const oppAtkDir = this.getAttackDir(p.team);
        const ownHalfLimit = -oppAtkDir * 0.85;
        if (oppAtkDir > 0 && p.x > ownHalfLimit) {
          p.x = ownHalfLimit;
          if (p.vx > 0) p.vx = 0;
        } else if (oppAtkDir < 0 && p.x < ownHalfLimit) {
          p.x = ownHalfLimit;
          if (p.vx < 0) p.vx = 0;
        }
        const minLiveR = this.modeProfile.centerCircleR + 0.25;
        const dc = Math.hypot(p.x, p.z);
        if (dc < minLiveR) {
          const nx = dc > 0.05 ? p.x / dc : -oppAtkDir;
          const nz = dc > 0.05 ? p.z / dc : 0;
          const safeNx = oppAtkDir > 0 ? Math.min(nx, -0.15) : Math.max(nx, 0.15);
          const nLen = Math.hypot(safeNx, nz) || 1;
          p.x = (safeNx / nLen) * minLiveR;
          p.z = (nz / nLen) * minLiveR;
          const vDot = p.vx * (safeNx / nLen) + p.vz * (nz / nLen);
          if (vDot < 0) {
            p.vx -= (safeNx / nLen) * vDot;
            p.vz -= (nz / nLen) * vDot;
          }
        }
      }

      const speedNow = Math.hypot(p.vx, p.vz);
      if (p.isGK) {
        if (p.diveTimer > 0) {
          // Lock facing toward field/shot during dive so horizontal dive body never spins
        } else if (p.gkSweeping && speedNow > 0.6) {
          const desiredFacing = Math.atan2(p.vx, p.vz);
          p.facing += wrapPI(desiredFacing - p.facing) * Math.min(1, dt * 10);
        } else {
          // Keep GK always facing the ball & shooter so goal-line movement uses natural side-shuffles & backpedals
          const lookBall = Math.atan2(this.ballPos.x - p.x, this.ballPos.z - p.z);
          p.facing += wrapPI(lookBall - p.facing) * Math.min(1, dt * 9);
        }
      } else if (this.trickBurstPlayer === p && this.trickBurstTimer > 0) {
        // Dramatic 360° spin during Magische Truuk!
        const spinStep = Math.min(this.trickSpinRemaining, dt * 13.0);
        this.trickSpinRemaining -= spinStep;
        p.facing += spinStep;
      } else if (p.stumbleTimer > 0.35) {
        // Maintain stumble body angle during heavy collision/fall
      } else if ((speedNow > 0.22 || ctrlInMag > 0.14) && p.tackleTimer <= 0) {
        let desiredFacing = speedNow > 0.22 ? Math.atan2(p.vx, p.vz) : p.facing;
        const spdRatio = THREE.MathUtils.clamp(speedNow / Math.max(1, p.speedBase), 0, 1.25);
        let turnRate = THREE.MathUtils.lerp(10.6, 5.6, THREE.MathUtils.clamp(spdRatio, 0, 1));
        if (ctrlInMag > 0.14) {
          const inputFacing = Math.atan2(pSmXCtrl, pSmZCtrl);
          if (isDribblingBall) {
            desiredFacing = inputFacing;
            turnRate = THREE.MathUtils.lerp(16.5, 11.2, THREE.MathUtils.clamp(spdRatio, 0, 1));
          } else {
            desiredFacing = desiredFacing + wrapPI(inputFacing - desiredFacing) * 0.45;
            turnRate *= 1.15;
          }
        }
        p.facing += wrapPI(desiredFacing - p.facing) * Math.min(1, dt * turnRate);
      }
    }

    // Clean sliding tackle ball interception BEFORE body-foul collision checks
    if (!this.gkHolder && this.setPiece.type === 'none' && this.ballPos.y < 1.38) {
      for (const tackler of this.players) {
        if (
          tackler.isGK ||
          (this.kickoffAwaitingTouch && tackler.team !== this.kickoffTeam) ||
          tackler.tackleTimer <= 0 ||
          tackler.tackleWonBall ||
          tackler.tackleHitVictim ||
          tackler.stumbleTimer > 0.15
        ) {
          continue;
        }
        const sinF = Math.sin(tackler.facing);
        const cosF = Math.cos(tackler.facing);
        const footX = tackler.x + sinF * 0.58;
        const footZ = tackler.z + cosF * 0.58;
        const dBody = Math.hypot(tackler.x - this.ballPos.x, tackler.z - this.ballPos.z);
        const dFoot = Math.hypot(footX - this.ballPos.x, footZ - this.ballPos.z);
        if (dBody >= 1.68 && dFoot >= 1.30) continue;

        let shieldedFromBehind = false;
        for (const opp of this.players) {
          if (opp.team === tackler.team || opp.isGK) continue;
          const dOppPlayer = Math.hypot(opp.x - tackler.x, opp.z - tackler.z);
          if (dOppPlayer > 1.25) continue;
          const dOppBall = Math.hypot(opp.x - this.ballPos.x, opp.z - this.ballPos.z);
          const dotFacing = sinF * Math.sin(opp.facing) + cosF * Math.cos(opp.facing);
          if (dotFacing > 0.45 && dBody > dOppBall + 0.65 && dFoot > 1.05) {
            shieldedFromBehind = true;
            break;
          }
        }
        if (shieldedFromBehind) continue;

        tackler.tackleWonBall = true;
        tackler.touchCooldown = 0.24;
        const wasOppBall = this.lastTouchTeam !== tackler.team;
        this.passTargetPlayer = null;
        this.passTargetTimer = 0;

        for (const opp of this.players) {
          if (opp.team !== tackler.team && !opp.isGK) {
            const dOppBall = Math.hypot(opp.x - this.ballPos.x, opp.z - this.ballPos.z);
            if (dOppBall < 2.15) {
              opp.touchCooldown = Math.max(opp.touchCooldown, 0.48);
              opp.stumbleTimer = Math.max(opp.stumbleTimer, 0.22);
            }
          }
        }

        this.ballPos.x = tackler.x + sinF * 0.92;
        this.ballPos.z = tackler.z + cosF * 0.92;
        this.ballPos.y = Math.max(BALL_RADIUS, Math.min(this.ballPos.y, 0.42));
        this.ballVel.set(sinF * 7.6, 0.34, cosF * 7.6);
        this.ballSpin.set(0, 0, 0);

        if (tackler.team === 'home') {
          this.registerHomePassReceipt(tackler);
          this.resetAwayPassStreak();
        } else {
          this.registerAwayPassReceipt(tackler);
          this.resetHomePassStreak();
        }
        this.activateBallCarrierForTeam(tackler);

        if (wasOppBall) {
          if (tackler.team === 'home') {
            this.homeTackles++;
            const st = this.playerStatsMap.get(tackler.id);
            if (st) st.tackles++;
            this.addPlayerRating(tackler.id, 0.28);
          } else {
            this.awayTackles++;
          }
          this.commentary = this.nextLine('clean_tackle', [
            `Zuivere tackle van ${tackler.name}! Bal veroverd!`,
            `Sterke ingreep van ${tackler.name}, propere tackle op de bal!`,
            `${tackler.name} wint het duel feilloos en zet de omschakeling in!`,
          ]);
          matchAudio.speakCommentary(
            matchAudio.pickCommentaryLine('tackle', this.commentary),
            false,
            'tackle'
          );
        }

        this.spawnDust(this.ballPos.x, 0, this.ballPos.z, 9, 3.4);
        matchAudio.playKick(0.65);
        this.onSendEvent?.({ type: 'kick', power: 0.65 });
        if (this.kickoffAwaitingTouch && tackler.team === this.kickoffTeam) {
          this.kickoffAwaitingTouch = false;
          this.emitMultiplayerSnapshotNow();
          this.emitHud(true);
        }
        this.lastTouchTeam = tackler.team;
        this.lastTouchPlayer = tackler;
        this.lastTouchAction = 'tackle';
        if (tackler.team === 'away') {
          this.drawLastPossessionActorId = null;
        } else if (this.playStyle === 'draw3d' && this.drawAutoPauseCooldown <= 0) {
          this.drawLastPossessionActorId = tackler.id;
          this.enterDrawFreeze('tackle');
        }
        break;
      }
    }

    // Physical body separation, shoulder-to-shoulder duels, and sliding-tackle foul evaluation
    const minSep = 0.72;
    for (let i = 0; i < this.players.length; i++) {
      const a = this.players[i];
      for (let j = i + 1; j < this.players.length; j++) {
        const b = this.players[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dSq = dx * dx + dz * dz;
        const d = Math.sqrt(Math.max(1e-6, dSq));

        // Sliding tackle foul evaluation (tackle hits opponent without winning or cleanly reaching the ball)
        if (a.team !== b.team && d < 0.88) {
          let tackler: SimPlayer | null = null;
          let victim: SimPlayer | null = null;
          if (a.tackleTimer > 0.04 && !a.tackleWonBall && !a.tackleHitVictim && !b.isGK && b.foulImmunityTimer <= 0) {
            tackler = a;
            victim = b;
          } else if (b.tackleTimer > 0.04 && !b.tackleWonBall && !b.tackleHitVictim && !a.isGK && a.foulImmunityTimer <= 0) {
            tackler = b;
            victim = a;
          }
          if (tackler && victim) {
            const distBallTackler = Math.hypot(tackler.x - this.ballPos.x, tackler.z - this.ballPos.z);
            const distBallVictim = Math.hypot(victim.x - this.ballPos.x, victim.z - this.ballPos.z);
            const dotFacing =
              Math.sin(tackler.facing) * Math.sin(victim.facing) +
              Math.cos(tackler.facing) * Math.cos(victim.facing);
            const fromBehind = dotFacing > 0.36;
            const frontBallDot =
              Math.sin(tackler.facing) * (this.ballPos.x - tackler.x) +
              Math.cos(tackler.facing) * (this.ballPos.z - tackler.z);
            const reachedBallFront = distBallTackler < 1.50 && frontBallDot > -0.25;
            const recklessFoul =
              (fromBehind && distBallTackler > 1.05) ||
              (!reachedBallFront && distBallVictim < 1.60 && distBallTackler > 1.48);

            if (recklessFoul) {
              tackler.tackleHitVictim = true;
              tackler.touchCooldown = 0.45;
              victim.stumbleTimer = 0.72;
              victim.foulImmunityTimer = 2.0;
              victim.touchCooldown = 0.35;
              victim.vx += tackler.vx * 0.32;
              victim.vz += tackler.vz * 0.32;
              victim.rig.playAction('foul_fall');
              this.onSendEvent?.({ type: 'action', playerIdx: this.players.indexOf(victim), anim: 'foul_fall' });

              // Check whether fouled team still retains promising possession for Advantage ("Voordeel")
              let hasSupport = activeOwner?.team === victim.team && activeOwner !== victim;
              if (!hasSupport && this.lastTouchTeam === victim.team) {
                for (const mate of this.players) {
                  if (mate.team === victim.team && !mate.isGK && mate !== victim) {
                    if (Math.hypot(mate.x - this.ballPos.x, mate.z - this.ballPos.z) < 5.5) {
                      hasSupport = true;
                      break;
                    }
                  }
                }
              }

              if (hasSupport && !this.advantageState) {
                this.advantageState = {
                  fouledTeam: victim.team,
                  offenderId: tackler.id,
                  spotX: victim.x,
                  spotZ: victim.z,
                  timer: 3.5,
                  cardWorthy: fromBehind,
                };
                this.referee?.rig.playAction('ref_advantage');
                this.showHighlightToast(
                  'VOORDEEL!',
                  `Scheidsrechter laat doorspelen voor ${victim.team === 'home' ? 'Houthalen' : this.opponent.shortName}`,
                  'sky'
                );
                this.commentary = `Overtreding op ${victim.name}, maar de scheids geeft VOORDEEL!`;
                matchAudio.speakCommentary(
                  matchAudio.pickCommentaryLine('foul', this.commentary),
                  false,
                  'foul'
                );
              } else {
                this.startFreeKick(victim.team, victim.x, victim.z, tackler, fromBehind);
                return;
              }
            }
          }
        }

        if (dSq < minSep * minSep) {
          const nx = dSq > 1e-6 ? dx / d : 1;
          const nz = dSq > 1e-6 ? dz / d : 0;
          const overlap = (minSep - d) / minSep;
          const totalPhys = Math.max(1, a.physStat + b.physStat);
          const shareA = b.physStat / totalPhys;
          const shareB = a.physStat / totalPhys;
          const pushV = overlap * 18.0 * dt;
          a.vx -= nx * pushV * shareA * 2;
          a.vz -= nz * pushV * shareA * 2;
          b.vx += nx * pushV * shareB * 2;
          b.vz += nz * pushV * shareB * 2;
          const posNudge = d < 0.50 ? (0.50 - d) * 0.45 : (minSep - d) * Math.min(0.22, dt * 12);
          a.x -= nx * posNudge * shareA * 2;
          a.z -= nz * posNudge * shareA * 2;
          b.x += nx * posNudge * shareB * 2;
          b.z += nz * posNudge * shareB * 2;

          // Physical shoulder-to-shoulder duel on heavy body contact near the ball
          if (
            a.team !== b.team &&
            !a.isGK &&
            !b.isGK &&
            a.tackleTimer <= 0 &&
            b.tackleTimer <= 0 &&
            a !== this.trickBurstPlayer &&
            b !== this.trickBurstPlayer &&
            a.foulImmunityTimer <= 0 &&
            b.foulImmunityTimer <= 0 &&
            Math.hypot(a.x - this.ballPos.x, a.z - this.ballPos.z) < 2.6
          ) {
            const powerA = a.physStat + Math.hypot(a.vx, a.vz) * 4.5;
            const powerB = b.physStat + Math.hypot(b.vx, b.vz) * 4.5;
            if (Math.abs(powerA - powerB) > 19) {
              const loser = powerA > powerB ? b : a;
              const winner = powerA > powerB ? a : b;
              loser.stumbleTimer = 0.34;
              loser.foulImmunityTimer = 1.2;
              loser.touchCooldown = 0.28;
              loser.vx += (loser.x - winner.x) * 3.2;
              loser.vz += (loser.z - winner.z) * 3.2;
              loser.rig.playAction('stumble');
            }
          }
        }
      }
    }

    // Single-owner natural stride-synced dribble, first-touch cushioning & Sliding Tackle ball win
    let closestDribbler: SimPlayer | null = null;
    let closestDribbleScore = Infinity;
    for (const p of this.players) {
      const isActiveTackler = p.tackleTimer > 0 && !p.tackleWonBall && !p.tackleHitVictim;
      if (
        p.isGK ||
        (this.kickoffAwaitingTouch && p.team !== this.kickoffTeam) ||
        p.stumbleTimer > 0.15 ||
        (!isActiveTackler && (p.touchCooldown > 0 || p.kickAnim > 0.02))
      ) {
        continue;
      }
      const d = Math.hypot(p.x - this.ballPos.x, p.z - this.ballPos.z);
      const isPassTarget = this.passTargetTimer > 0 && p === this.passTargetPlayer;
      const isCurrentCarrier = p === this.lastTouchPlayer;
      const tackleReachBonus = THREE.MathUtils.clamp((p.defStat - 75) * 0.013, -0.06, 0.28);
      const range = isActiveTackler
        ? 1.76 + tackleReachBonus
        : isPassTarget
          ? 1.68
          : isCurrentCarrier
            ? 1.32
            : 1.02;
      const maxY = isPassTarget ? 1.65 : 1.32;
      if (d < range && this.ballPos.y < maxY) {
        const score = isActiveTackler
          ? d * 0.45
          : isPassTarget
            ? d * 0.68
            : isCurrentCarrier
              ? d * 0.90
              : d;
        if (score < closestDribbleScore) {
          closestDribbleScore = score;
          closestDribbler = p;
        }
      }
    }

    if (closestDribbler) {
      const p = closestDribbler;
      if (this.kickoffAwaitingTouch && p.team === this.kickoffTeam) {
        this.kickoffAwaitingTouch = false;
        this.emitMultiplayerSnapshotNow();
        this.emitHud(true);
      }
      const prevTouchTeam = this.lastTouchTeam;
      const prevTouchPlayer = this.lastTouchPlayer;
      const wasPassTarget = this.passTargetTimer > 0 && p === this.passTargetPlayer;
      this.passTargetPlayer = null;
      this.passTargetTimer = 0;
      if (p.team === 'home') {
        this.registerHomePassReceipt(p);
        this.resetAwayPassStreak();
      } else {
        this.registerAwayPassReceipt(p);
        this.resetHomePassStreak();
      }
      this.activateBallCarrierForTeam(p);
      if (p.tackleTimer > 0) {
        p.tackleWonBall = true;
        const pushX = Math.sin(p.facing);
        const pushZ = Math.cos(p.facing);
        this.ballPos.x = p.x + pushX * 0.88;
        this.ballPos.z = p.z + pushZ * 0.88;
        this.ballVel.set(pushX * 7.5, 0.35, pushZ * 7.5);
        this.ballSpin.set(0, 0, 0);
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
        this.lastTouchAction = 'tackle';
        if (p.team === 'away') {
          this.drawLastPossessionActorId = null;
        } else if (this.playStyle === 'draw3d' && this.drawAutoPauseCooldown <= 0) {
          this.drawLastPossessionActorId = p.id;
          this.enterDrawFreeze('tackle');
        }
      } else {
        const incomingSpeed = Math.hypot(this.ballVel.x, this.ballVel.z);
        const isFriendlyPassTouch =
          p !== this.lastTouchPlayer &&
          this.lastTouchTeam === p.team &&
          (wasPassTarget || this.lastTouchAction === 'pass' || this.lastTouchAction === 'gk_punt');
        const isFirstTouch =
          p !== this.lastTouchPlayer && (isFriendlyPassTouch || incomingSpeed > 6.2 || this.ballPos.y > 0.55);
        const spdP = Math.hypot(p.vx, p.vz);
        const isSpinTrick = this.trickBurstPlayer === p && this.trickBurstTimer > 0 && spdP > 0.3;
        const pushX = isSpinTrick ? p.vx / spdP : Math.sin(p.facing);
        const pushZ = isSpinTrick ? p.vz / spdP : Math.cos(p.facing);

        if (isFirstTouch) {
          const touchSkill = THREE.MathUtils.clamp((p.dribbleStat - 68) / 30, 0, 1);
          const cushionKnock = isFriendlyPassTouch
            ? THREE.MathUtils.lerp(0.62, 0.36, touchSkill)
            : THREE.MathUtils.lerp(1.05, 0.56, touchSkill);
          let ftDirX = pushX;
          let ftDirZ = pushZ;
          const isCtrlSeat = p === this.controlledPlayer || (isHostMp && p === this.awayControlledPlayer);
          if (isCtrlSeat) {
            const cSmX = p === this.controlledPlayer ? this.smoothInputX : this.remoteSmoothInputX;
            const cSmZ = p === this.controlledPlayer ? this.smoothInputZ : this.remoteSmoothInputZ;
            const cMag = Math.hypot(cSmX, cSmZ);
            if (cMag > 0.14) {
              ftDirX = cSmX / cMag;
              ftDirZ = cSmZ / cMag;
            }
          }
          p.rig.playAction('first_touch');
          if (isFriendlyPassTouch) {
            // Soft cushioned automatic pass trap right onto the receiver's foot
            this.ballPos.x = THREE.MathUtils.lerp(this.ballPos.x, p.x + ftDirX * 0.54, 0.65);
            this.ballPos.z = THREE.MathUtils.lerp(this.ballPos.z, p.z + ftDirZ * 0.54, 0.65);
            this.ballPos.y = Math.min(this.ballPos.y, BALL_RADIUS + 0.08);
            this.ballVel.x = p.vx * 0.90 + ftDirX * cushionKnock * 1.1;
            this.ballVel.z = p.vz * 0.90 + ftDirZ * cushionKnock * 1.1;
            this.ballVel.y = 0;
            this.ballSpin.multiplyScalar(0.12);
          } else {
            this.ballVel.x = p.vx * 0.96 + ftDirX * cushionKnock * 1.35;
            this.ballVel.z = p.vz * 0.96 + ftDirZ * cushionKnock * 1.35;
            this.ballVel.y = Math.min(this.ballVel.y, 0.42);
            this.ballSpin.multiplyScalar(0.25);
          }
        } else {
          // Close-control stride-synced dribble that wraps cleanly around the foot when turning
          let dirX = pushX;
          let dirZ = pushZ;
          const isCtrlSeat = p === this.controlledPlayer || (isHostMp && p === this.awayControlledPlayer);
          if (isCtrlSeat) {
            const cSmX = p === this.controlledPlayer ? this.smoothInputX : this.remoteSmoothInputX;
            const cSmZ = p === this.controlledPlayer ? this.smoothInputZ : this.remoteSmoothInputZ;
            const cMag = Math.hypot(cSmX, cSmZ);
            if (cMag > 0.14) {
              const inX = cSmX / cMag;
              const inZ = cSmZ / cMag;
              const bx = pushX * 0.22 + inX * 0.78;
              const bz = pushZ * 0.22 + inZ * 0.78;
              const bm = Math.hypot(bx, bz) || 1;
              dirX = bx / bm;
              dirZ = bz / bm;
            }
          }

          const ballOffX = this.ballPos.x - p.x;
          const ballOffZ = this.ballPos.z - p.z;
          const ballOffDist = Math.hypot(ballOffX, ballOffZ) || 1;
          const dirDotOffset = (ballOffX / ballOffDist) * dirX + (ballOffZ / ballOffDist) * dirZ;
          const ballSpd = Math.hypot(this.ballVel.x, this.ballVel.z);
          const dirDotVel =
            ballSpd > 0.4
              ? (this.ballVel.x / ballSpd) * dirX + (this.ballVel.z / ballSpd) * dirZ
              : 1;
          const isTurning = dirDotOffset < 0.72 || dirDotVel < 0.72;

          p.touchPhase = (p.touchPhase + dt * (2.2 + spdP * 0.56)) % (Math.PI * 2);
          const strideRatio = THREE.MathUtils.clamp(spdP / Math.max(1, p.speedBase), 0, 1.25);
          const baseStride =
            0.44 +
            Math.min(1.0, strideRatio) * 0.22 +
            Math.max(0, strideRatio - 1.0) * 0.36;
          const strideTouch =
            baseStride * (isTurning ? 0.76 : 1.0) +
            (isTurning ? 0.03 : 0.07) * Math.abs(Math.sin(p.touchPhase));

          const desiredBX = p.x + dirX * strideTouch;
          const desiredBZ = p.z + dirZ * strideTouch;
          const errX = desiredBX - this.ballPos.x;
          const errZ = desiredBZ - this.ballPos.z;
          const posPull = 1 - Math.exp(-(isTurning ? 22.0 : 14.5) * dt);
          this.ballPos.x = THREE.MathUtils.lerp(this.ballPos.x, desiredBX, posPull);
          this.ballPos.z = THREE.MathUtils.lerp(this.ballPos.z, desiredBZ, posPull);

          const targetBallVx = p.vx + errX * (isTurning ? 12.6 : 9.6);
          const targetBallVz = p.vz + errZ * (isTurning ? 12.6 : 9.6);
          const velDamp = isTurning ? 30.0 : 18.0;
          this.ballVel.x = THREE.MathUtils.damp(this.ballVel.x, targetBallVx, velDamp, dt);
          this.ballVel.z = THREE.MathUtils.damp(this.ballVel.z, targetBallVz, velDamp, dt);
          this.ballSpin.multiplyScalar(Math.pow(0.15, dt));
        }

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
        this.lastTouchAction = 'pass';

        if (p.team === 'away') {
          this.drawLastPossessionActorId = null;
        } else if (
          this.playStyle === 'draw3d' &&
          this.drawAutoPauseCooldown <= 0 &&
          (prevTouchTeam !== 'home' || prevTouchPlayer !== p) &&
          p.id !== this.drawLastPossessionActorId
        ) {
          this.drawLastPossessionActorId = p.id;
          this.enterDrawFreeze(prevTouchTeam !== 'home' ? 'tackle' : 'reception');
        }
      }
    }

    if (this.lastTouchTeam === 'home') this.homePossessionTicks++;
    else this.awayPossessionTicks++;

    // Ball physics + 3D Magnus spin/curve aerodynamic force
    if (this.ballSpin.lengthSq() > 0.01) {
      _spinCross.crossVectors(this.ballSpin, this.ballVel);
      this.ballVel.addScaledVector(_spinCross, 0.042 * dt);
    }
    this.ballVel.y -= this.modeProfile.gravity * dt;
    this.ballPos.addScaledVector(this.ballVel, dt);

    if (this.ballVel.lengthSq() > 260 && Math.random() < 0.24) {
      this.spawnDust(this.ballPos.x, this.ballPos.y, this.ballPos.z, 1, 0.8);
    }

    if (this.ballPos.y <= BALL_RADIUS) {
      this.ballPos.y = BALL_RADIUS;
      if (this.ballVel.y < -1.8) {
        this.ballVel.y = -this.ballVel.y * this.modeProfile.ballBounce;
        // Spin grabs the surface slightly on bounce
        this.ballVel.x += this.ballSpin.z * 0.035;
        this.ballVel.z -= this.ballSpin.x * 0.035;
      } else {
        this.ballVel.y = 0;
      }
      this.ballVel.x *= Math.pow(this.modeProfile.groundDrag, dt);
      this.ballVel.z *= Math.pow(this.modeProfile.groundDrag, dt);
      this.ballSpin.multiplyScalar(Math.pow(this.modeProfile.spinGroundDrag, dt));
    } else {
      this.ballVel.x *= Math.pow(0.86, dt);
      this.ballVel.z *= Math.pow(0.86, dt);
      this.ballSpin.multiplyScalar(Math.pow(0.88, dt));
    }

    // Quaternion ball rolling aligned to ground velocity + flight spin
    const groundSpeed = Math.hypot(this.ballVel.x, this.ballVel.z);
    if (groundSpeed > 0.05) {
      _rollAxis.set(this.ballVel.z / groundSpeed, 0, -this.ballVel.x / groundSpeed);
      _rollQuat.setFromAxisAngle(_rollAxis, (groundSpeed * dt) / BALL_RADIUS);
      this.ballQuat.premultiply(_rollQuat).normalize();
    }
    const spinMag = this.ballSpin.length();
    if (spinMag > 0.25) {
      _rollAxis.copy(this.ballSpin).divideScalar(spinMag);
      _rollQuat.setFromAxisAngle(_rollAxis, spinMag * dt * 0.9);
      this.ballQuat.premultiply(_rollQuat).normalize();
    }

    const inGoalMouthZ = Math.abs(this.ballPos.z) < this.goalHalfZ - 0.15;
    const underCrossbar = this.ballPos.y < this.goalHeight;

    for (const gx of [-this.pitchHalfX, this.pitchHalfX]) {
      for (const gz of [-this.goalHalfZ, this.goalHalfZ]) {
        const pd = Math.hypot(this.ballPos.x - gx, this.ballPos.z - gz);
        if (pd < BALL_RADIUS + 0.12 && this.ballPos.y < this.goalHeight + 0.1) {
          this.ballVel.x *= -0.7;
          this.ballVel.z *= -0.7;
          this.ballPos.x = gx + (gx > 0 ? -0.45 : 0.45);
          this.cameraShake = 0.18;
          matchAudio.playPostHit();
          matchAudio.playCrowdOoh();
          this.onSendEvent?.({ type: 'post' });
          matchAudio.triggerHaptic(24);
          this.commentary = this.nextLine('post_hit', [
            'Oh, knalhard op de paal! Wat scheelde dat weinig!',
            'Knak! Recht op het aluminium!',
            'Wat een pech, tegen de paal en terug het veld in!',
          ]);
          matchAudio.speakCommentary(matchAudio.pickCommentaryLine('post', this.commentary), true, 'post');
          this.triggerCoachReaction(this.lastTouchTeam === 'home' ? 'sad' : 'angry', {
            category: 'post_hit',
            lines:
              this.lastTouchTeam === 'home'
                ? ['Tegen de paal! Wat een pech!', 'Allemachtig, bijna binnen!']
                : ['Oef, daar komen we weg!', 'Scherper dekken achterin!'],
            duration: 2.8,
            priority: 6,
            cooldown: 4,
          });
        }
      }
    }

    if (this.modeProfile.hasBoarding) {
      // Zaalvoetbal boarding: continuous rebound play on sidelines & around goal frames
      const e = this.modeProfile.boardingRestitution;
      if (Math.abs(this.ballPos.z) > this.pitchHalfZ - BALL_RADIUS) {
        const signZ = Math.sign(this.ballPos.z) || 1;
        this.ballPos.z = signZ * (this.pitchHalfZ - BALL_RADIUS - 0.02);
        const impactSpd = Math.abs(this.ballVel.z);
        if (impactSpd > 0.35) {
          this.ballVel.z = -this.ballVel.z * e;
          this.ballVel.x *= 0.94;
          if (impactSpd > 1.8) {
            matchAudio.playBoardingBounce(THREE.MathUtils.clamp(impactSpd / 18, 0.25, 1.0));
            this.spawnDust(this.ballPos.x, this.ballPos.y, signZ * this.pitchHalfZ, 3, 1.6);
            if (impactSpd > 9) this.cameraShake = Math.max(this.cameraShake, 0.08);
          }
        } else {
          this.ballVel.z = 0;
        }
      }
      if (this.ballPos.x > this.pitchHalfX + BALL_RADIUS * 0.4 && inGoalMouthZ && underCrossbar) {
        const attackingTeam: 'home' | 'away' = this.getAttackDir('home') === 1 ? 'home' : 'away';
        this.handleGoalScored(attackingTeam);
      } else if (this.ballPos.x < -this.pitchHalfX - BALL_RADIUS * 0.4 && inGoalMouthZ && underCrossbar) {
        const attackingTeam: 'home' | 'away' = this.getAttackDir('home') === 1 ? 'away' : 'home';
        this.handleGoalScored(attackingTeam);
      } else if (Math.abs(this.ballPos.x) > this.pitchHalfX - BALL_RADIUS && (!inGoalMouthZ || !underCrossbar)) {
        const signX = Math.sign(this.ballPos.x) || 1;
        this.ballPos.x = signX * (this.pitchHalfX - BALL_RADIUS - 0.02);
        const impactSpd = Math.abs(this.ballVel.x);
        if (impactSpd > 0.35) {
          this.ballVel.x = -this.ballVel.x * e;
          this.ballVel.z *= 0.94;
          if (impactSpd > 1.8) {
            matchAudio.playBoardingBounce(THREE.MathUtils.clamp(impactSpd / 18, 0.25, 1.0));
            this.spawnDust(signX * this.pitchHalfX, this.ballPos.y, this.ballPos.z, 3, 1.6);
            if (impactSpd > 9) this.cameraShake = Math.max(this.cameraShake, 0.1);
          }
        } else {
          this.ballVel.x = 0;
        }
      }
    } else if (this.ballPos.x > this.pitchHalfX + BALL_RADIUS * 0.4) {
      const defendingTeam: 'home' | 'away' = this.getAttackDir('home') === 1 ? 'away' : 'home';
      const attackingTeam: 'home' | 'away' = defendingTeam === 'away' ? 'home' : 'away';
      if (inGoalMouthZ && underCrossbar) {
        this.handleGoalScored(attackingTeam);
      } else if (!this.pendingRestart && this.outOfBoundsCooldown <= 0) {
        const isCorner = this.lastTouchTeam === defendingTeam;
        const restartTeam = isCorner ? attackingTeam : defendingTeam;
        const restartName = restartTeam === 'home' ? 'Houthalen' : this.opponent.shortName;
        const defendingName = defendingTeam === 'home' ? 'Houthalen' : this.opponent.shortName;
        const recentShot = performance.now() - this.lastShotTimestamp < 2600;
        this.clearPendingCharges();
        this.advantageState = null;
        this.pendingRestart = {
          kind: isCorner ? 'corner' : 'goalkick',
          team: restartTeam,
          spotX: this.pitchHalfX - 0.45,
          spotZ: this.ballPos.z >= 0 ? this.pitchHalfZ - 0.45 : -this.pitchHalfZ + 0.45,
          timer: 0.95,
        };
        matchAudio.playWhistle(false);
        this.onSendEvent?.({ type: 'whistle', isLong: false });
        this.commentary = isCorner
          ? `Bal over de achterlijn — hoekschop voor ${restartName}!`
          : recentShot
            ? defendingTeam === 'home'
              ? this.nextLine('miss_away', [
                  'Net naast! Houthalen komt goed weg en krijgt de doelschop.',
                  'Over de dwarsligger, geen gevaar! Doelschop voor Houthalen.',
                  'Voorlangs! Doelschop voor Houthalen.',
                ])
              : this.nextLine('miss_home', [
                  `Net naast de paal! Doelschop voor ${this.opponent.shortName}.`,
                  `Over het doel! ${this.opponent.shortName} mag hervatten.`,
                  `Voorlangs gemikt, het blijft een doelschop.`,
                ])
            : `Bal achter de doellijn — doelschop voor ${defendingName}.`;
        if (!isCorner && recentShot) {
          matchAudio.speakCommentary(matchAudio.pickCommentaryLine('miss', this.commentary), false, 'miss');
          this.triggerCoachReaction(defendingTeam === 'home' ? 'clap' : 'sad', {
            category: defendingTeam === 'home' ? 'miss_away' : 'miss_home',
            lines:
              defendingTeam === 'home'
                ? ['Goed weggekomen!', 'Blijven opletten!']
                : ['Net naast, kop op!', 'Volgende keer raak!'],
            duration: 2.4,
            priority: 5,
            cooldown: 6,
          });
        }
        this.emitHud(true);
      }
    } else if (this.ballPos.x < -this.pitchHalfX - BALL_RADIUS * 0.4) {
      const defendingTeam: 'home' | 'away' = this.getAttackDir('home') === 1 ? 'home' : 'away';
      const attackingTeam: 'home' | 'away' = defendingTeam === 'home' ? 'away' : 'home';
      if (inGoalMouthZ && underCrossbar) {
        this.handleGoalScored(attackingTeam);
      } else if (!this.pendingRestart && this.outOfBoundsCooldown <= 0) {
        const isCorner = this.lastTouchTeam === defendingTeam;
        const restartTeam = isCorner ? attackingTeam : defendingTeam;
        const restartName = restartTeam === 'home' ? 'Houthalen' : this.opponent.shortName;
        const defendingName = defendingTeam === 'home' ? 'Houthalen' : this.opponent.shortName;
        const recentShot = performance.now() - this.lastShotTimestamp < 2600;
        this.clearPendingCharges();
        this.advantageState = null;
        this.pendingRestart = {
          kind: isCorner ? 'corner' : 'goalkick',
          team: restartTeam,
          spotX: -this.pitchHalfX + 0.45,
          spotZ: this.ballPos.z >= 0 ? this.pitchHalfZ - 0.45 : -this.pitchHalfZ + 0.45,
          timer: 0.95,
        };
        matchAudio.playWhistle(false);
        this.onSendEvent?.({ type: 'whistle', isLong: false });
        this.commentary = isCorner
          ? `Bal over de achterlijn — hoekschop voor ${restartName}!`
          : recentShot
            ? defendingTeam === 'home'
              ? this.nextLine('miss_away', [
                  'Net naast! Houthalen komt goed weg en krijgt de doelschop.',
                  'Over de dwarsligger, geen gevaar! Doelschop voor Houthalen.',
                  'Voorlangs! Doelschop voor Houthalen.',
                ])
              : this.nextLine('miss_home', [
                  `Net naast de paal! Doelschop voor ${this.opponent.shortName}.`,
                  `Over het doel! ${this.opponent.shortName} mag hervatten.`,
                  `Voorlangs gemikt, het blijft een doelschop.`,
                ])
            : `Bal over de doellijn — doelschop voor ${defendingName}!`;
        if (!isCorner && recentShot) {
          matchAudio.speakCommentary(matchAudio.pickCommentaryLine('miss', this.commentary), false, 'miss');
          this.triggerCoachReaction(defendingTeam === 'home' ? 'clap' : 'sad', {
            category: defendingTeam === 'home' ? 'miss_away' : 'miss_home',
            lines:
              defendingTeam === 'home'
                ? ['Goed weggekomen!', 'Blijven opletten!']
                : ['Net naast, kop op!', 'Volgende keer raak!'],
            duration: 2.4,
            priority: 5,
            cooldown: 6,
          });
        }
        this.emitHud(true);
      }
    } else if (Math.abs(this.ballPos.z) > this.pitchHalfZ + BALL_RADIUS * 0.35 && !this.pendingRestart && this.outOfBoundsCooldown <= 0) {
      const takerTeam = this.lastTouchTeam === 'home' ? 'away' : 'home';
      this.clearPendingCharges();
      this.advantageState = null;
      this.pendingRestart = {
        kind: 'throwin',
        team: takerTeam,
        spotX: this.ballPos.x,
        spotZ: this.ballPos.z,
        timer: 0.95,
      };
      matchAudio.playWhistle(false);
      this.onSendEvent?.({ type: 'whistle', isLong: false });
      this.commentary =
        takerTeam === 'home'
          ? 'Bal over de zijlijn — ingooi voor Houthalen!'
          : `Bal over de zijlijn — ingooi voor ${this.opponent.shortName}.`;
      this.emitHud(true);
    }

    // Record open-play 60Hz snapshot for goal instant replay!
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

    const inCutscene =
      this.goalResetTimer > 0 ||
      this.replayActive ||
      this.goalCutscenePhase === 'scorer' ||
      this.goalCutscenePhase === 'coach' ||
      this.goalCutscenePhase === 'replay';
    const hidePitchHud = inCutscene || this.introTimer > 0 || Boolean(this.penaltyShootout?.active);
    const inCoachCutscene =
      !(this.replayActive && this.replayPlaybackFrames.length > 0) &&
      ((this.goalResetTimer > 4.8 && this.goalResetTimer <= 9.4) || this.status === 'halftime') &&
      Boolean(this.coachRig);

    if (this.coachRig) {
      const c = this.coachRig;
      c.rig.updatePose(
        safeDt,
        c.x,
        c.baseZ,
        c.vx,
        0,
        c.facing,
        _visBallPos
      );

      // Update 3D speech bubble texture only when callout or mood changes
      const showBubble = Boolean(this.coachCallout) && (this.coachCalloutTimer > 0 || this.status === 'halftime');
      if (showBubble) {
        if (this.coachCallout !== c.lastDrawnSpeech || this.coachMood !== c.lastDrawnMood) {
          c.lastDrawnSpeech = this.coachCallout;
          c.lastDrawnMood = this.coachMood;
          drawCoachSpeechBubble(c.speechCanvas, c.speechCtx, this.coachCallout, this.coachMood);
          c.speechTex.needsUpdate = true;
        }
        c.speechSprite.visible = true;
        const fadeOut = this.status === 'halftime' ? 1 : Math.min(1, this.coachCalloutTimer / 0.65);
        const speechMat = c.speechSprite.material as THREE.SpriteMaterial;
        speechMat.opacity = THREE.MathUtils.damp(speechMat.opacity, fadeOut * 0.98, 10, safeDt);
        const bob = Math.sin(this.animTime * 4.2) * 0.035;
        c.speechSprite.position.set(0, (inCoachCutscene ? 2.74 : 2.62) + bob, 0);
        const sc = inCoachCutscene ? 1.0 : 1.18;
        c.speechSprite.scale.set(2.85 * sc, 0.61 * sc, 1);
      } else if (c.speechSprite.visible) {
        const speechMat = c.speechSprite.material as THREE.SpriteMaterial;
        speechMat.opacity = THREE.MathUtils.damp(speechMat.opacity, 0, 10, safeDt);
        if (speechMat.opacity < 0.03) {
          speechMat.opacity = 0;
          c.speechSprite.visible = false;
        }
      }

      // Highlight & illuminate Trainer Marniq + his nameplate cleanly during cutaways / halftime / angry card moments
      const lightActive = inCoachCutscene || this.coachMood === 'angry';
      if (inCoachCutscene) {
        const pulse = 0.5 + 0.5 * Math.sin(this.animTime * 4.8);
        c.nameplate.visible = true;
        c.nameplate.scale.set(1.36 + pulse * 0.06, 0.34 + pulse * 0.015, 1);
        c.nameplate.material.opacity = 1.0;

        c.nameGlow.visible = true;
        c.nameGlow.scale.set(2.05 + pulse * 0.25, 0.80 + pulse * 0.10, 1);
        c.nameGlow.material.opacity = 0.44 + pulse * 0.22;
      } else {
        c.nameplate.visible = false;
        c.nameplate.material.opacity = 0;
        c.nameGlow.visible = false;
      }

      if (lightActive) {
        c.cutsceneLight.color.set(
          this.coachMood === 'sad'
            ? '#DCEEFF'
            : this.coachMood === 'angry'
              ? '#FFB8B0'
              : '#FFE5A3'
        );
        c.cutsceneLight.intensity = THREE.MathUtils.damp(
          c.cutsceneLight.intensity,
          inCoachCutscene ? 10.5 : 4.5,
          7.0,
          safeDt
        );
      } else {
        c.cutsceneLight.intensity = THREE.MathUtils.damp(c.cutsceneLight.intensity, 0, 8.0, safeDt);
      }
    }

    // Minimalist pitch nameplates:
    // - ONLY show the local player's own active athlete (compact light text without dark box)
    // - NEVER show opponent names, pass targets, or other players
    // - Hidden during cutscenes, TV intro, and penalties
    const myTeam: 'home' | 'away' =
      this.multiplayerRole === 'guest' && !this.isCoop() ? 'away' : 'home';
    const myActive =
      this.multiplayerRole === 'guest' ? this.awayControlledPlayer : this.controlledPlayer;

    for (const p of this.players) {
      const showMyActive = !hidePitchHud && p === myActive && p.team === myTeam;
      if (!showMyActive) {
        p.nameplate.visible = false;
        p.nameplate.material.opacity = 0;
        continue;
      }

      const nextOp = THREE.MathUtils.damp(p.nameplate.material.opacity, 0.94, 14, safeDt);
      p.nameplate.material.opacity = nextOp;
      p.nameplate.visible = nextOp >= 0.04;
      if (p.nameplate.visible) {
        p.nameplate.renderOrder = 18;
        p.nameplate.position.y = 2.40;
        const targetW = 1.38;
        const nextW = THREE.MathUtils.damp(p.nameplate.scale.x || targetW, targetW, 14, safeDt);
        p.nameplate.scale.set(nextW, nextW * (68 / 360), 1);
      }
    }

    if (this.controlledPlayer && !hidePitchHud) {
      this.selectionRing.visible = true;
      this.selectionChevron.visible = true;
      const cx = THREE.MathUtils.lerp(this.controlledPlayer.prevX, this.controlledPlayer.x, alpha);
      const cz = THREE.MathUtils.lerp(this.controlledPlayer.prevZ, this.controlledPlayer.z, alpha);
      this.selectionRing.position.set(cx, 0.025, cz);
      this.selectionChevron.position.set(
        cx,
        2.06 + Math.sin(this.animTime * 6.5) * 0.07,
        cz
      );
      this.selectionChevron.rotation.y = this.animTime * 2.4;
    } else {
      this.selectionRing.visible = false;
      this.selectionChevron.visible = false;
    }

    const showLocalComboAura =
      this.multiplayerRole === 'guest' && !this.isCoop()
        ? this.awayComboCharged
        : this.comboCharged;
    const comboAuraActor =
      this.multiplayerRole === 'guest'
        ? this.awayControlledPlayer
        : this.isCoop() && this.lastTouchPlayer === this.awayControlledPlayer
          ? this.awayControlledPlayer
          : this.controlledPlayer;

    if (showLocalComboAura && comboAuraActor && !hidePitchHud) {
      const acx = THREE.MathUtils.lerp(comboAuraActor.prevX, comboAuraActor.x, alpha);
      const acz = THREE.MathUtils.lerp(comboAuraActor.prevZ, comboAuraActor.z, alpha);
      this.comboAuraRing.visible = true;
      this.comboAuraRing.position.set(acx, 0.032, acz);
      const auraPulse = 1 + 0.14 * Math.sin(this.animTime * 7.5);
      this.comboAuraRing.scale.set(auraPulse, auraPulse, 1);
    } else {
      this.comboAuraRing.visible = false;
    }

    if (this.multiplayerRole !== null && this.awayControlledPlayer && !hidePitchHud) {
      const ax = THREE.MathUtils.lerp(this.awayControlledPlayer.prevX, this.awayControlledPlayer.x, alpha);
      const az = THREE.MathUtils.lerp(this.awayControlledPlayer.prevZ, this.awayControlledPlayer.z, alpha);
      this.awaySelectionRing.visible = true;
      this.awaySelectionChevron.visible = true;
      this.awaySelectionRing.position.set(ax, 0.025, az);
      this.awaySelectionChevron.position.set(
        ax,
        2.06 + Math.sin(this.animTime * 6.5 + 1.2) * 0.07,
        az
      );
      this.awaySelectionChevron.rotation.y = -this.animTime * 2.4;
    } else {
      this.awaySelectionRing.visible = false;
      this.awaySelectionChevron.visible = false;
    }

    if (
      !hidePitchHud &&
      this.passCandidate &&
      this.setPiece.type === 'none' &&
      !(this.playStyle === 'draw3d' && this.drawFreezeActive)
    ) {
      this.passTargetRing.visible = true;
      const px = THREE.MathUtils.lerp(this.passCandidate.prevX, this.passCandidate.x, alpha);
      const pz = THREE.MathUtils.lerp(this.passCandidate.prevZ, this.passCandidate.z, alpha);
      this.passTargetRing.position.set(px, 0.025, pz);
    } else {
      this.passTargetRing.visible = false;
    }

    this.updateBallTrail(safeDt);
    this.updateSetPieceArcVisual(safeDt, hidePitchHud);
    this.updateKickoffCircleVisual(hidePitchHud);
    this.updateDrawArcVisual(safeDt, hidePitchHud);
  }

  private updateKickoffCircleVisual(hidden: boolean): void {
    if (!this.kickoffCircleRing) return;
    const show =
      !hidden &&
      this.status === 'playing' &&
      this.mpSyncPhase === 'ready' &&
      this.introTimer <= 0 &&
      this.goalResetTimer <= 0 &&
      this.setPiece.type === 'none' &&
      !this.penaltyShootout?.active &&
      this.kickoffAwaitingTouch;
    this.kickoffCircleRing.visible = show;
    if (!show) return;
    const mat = this.kickoffCircleRing.material as THREE.MeshBasicMaterial;
    mat.color.set(this.kickoffTeam === 'home' ? '#F4C430' : this.opponent.primaryColor || '#38BDF8');
    mat.opacity = 0.56 + 0.28 * (0.5 + 0.5 * Math.sin(this.animTime * 5.2));
  }

  private updateBallTrail(dt: number): void {
    if (!this.ballTrailMesh || !this.ballTrailColorAttr) return;
    const speed = this.ballVel.length();
    const curlSpin = Math.abs(this.ballSpin.y);
    const highSpin = this.ballSpin.lengthSq() > 6.5;
    const isFast =
      (speed > 9.4 || highSpin) &&
      this.setPiece.type === 'none' &&
      !this.gkHolder &&
      this.introTimer <= 0;

    if (!isFast && this.ballTrailPoints.length === 0) {
      this.ballTrailMesh.visible = false;
      return;
    }

    this.ballTrailSampleAcc += dt;
    if (isFast) {
      if (this.ballTrailPoints.length === 0 || this.ballTrailSampleAcc >= 0.009) {
        this.ballTrailSampleAcc = 0;
        this.ballTrailPoints.unshift({ x: _visBallPos.x, y: _visBallPos.y, z: _visBallPos.z });
        if (this.ballTrailPoints.length > TRAIL_SEGMENTS) {
          this.ballTrailPoints.pop();
        }
      } else {
        this.ballTrailPoints[0].x = _visBallPos.x;
        this.ballTrailPoints[0].y = _visBallPos.y;
        this.ballTrailPoints[0].z = _visBallPos.z;
      }
    } else if (this.ballTrailSampleAcc >= 0.011 && this.ballTrailPoints.length > 0) {
      this.ballTrailSampleAcc = 0;
      this.ballTrailPoints.pop();
    }

    if (this.ballTrailPoints.length < 2) {
      this.ballTrailMesh.visible = false;
      return;
    }

    this.ballTrailMesh.visible = true;
    const isPowerStrike = speed > 16.5;
    const isCurlShot = !isPowerStrike && curlSpin > 3.8;
    const tipR = isPowerStrike ? 1.0 : isCurlShot ? 0.74 : 0.92;
    const tipG = isPowerStrike ? 0.80 : isCurlShot ? 0.96 : 0.96;
    const tipB = isPowerStrike ? 0.24 : isCurlShot ? 1.0 : 1.0;
    const tailR = isPowerStrike ? 0.90 : isCurlShot ? 0.14 : 0.38;
    const tailG = isPowerStrike ? 0.32 : isCurlShot ? 0.58 : 0.54;
    const tailB = isPowerStrike ? 0.05 : isCurlShot ? 0.98 : 0.72;
    const baseWidth = isPowerStrike ? 0.16 : isCurlShot ? 0.135 : 0.115;

    const posArr = this.ballTrailPosAttr.array as Float32Array;
    const colArr = this.ballTrailColorAttr.array as Float32Array;
    const count = this.ballTrailPoints.length;
    const lastPt = this.ballTrailPoints[count - 1];

    for (let i = 0; i < TRAIL_SEGMENTS; i++) {
      const pt = i < count ? this.ballTrailPoints[i] : lastPt;
      const nextPt = i + 1 < count ? this.ballTrailPoints[i + 1] : this.ballTrailPoints[Math.max(0, count - 2)];
      let dirX = pt.x - nextPt.x;
      let dirZ = pt.z - nextPt.z;
      const len = Math.hypot(dirX, dirZ) || 1;
      dirX /= len;
      dirZ /= len;
      const sideX = -dirZ;
      const sideZ = dirX;
      const t = i < count ? 1 - i / Math.max(1, count - 1) : 0;
      const fade = Math.pow(t, 1.55);
      const halfW = baseWidth * t;

      const idx6 = i * 6;
      posArr[idx6] = pt.x + sideX * halfW;
      posArr[idx6 + 1] = pt.y;
      posArr[idx6 + 2] = pt.z + sideZ * halfW;
      posArr[idx6 + 3] = pt.x - sideX * halfW;
      posArr[idx6 + 4] = pt.y;
      posArr[idx6 + 5] = pt.z - sideZ * halfW;

      const r = THREE.MathUtils.lerp(tailR, tipR, t) * fade;
      const g = THREE.MathUtils.lerp(tailG, tipG, t) * fade;
      const b = THREE.MathUtils.lerp(tailB, tipB, t) * fade;
      colArr[idx6] = r;
      colArr[idx6 + 1] = g;
      colArr[idx6 + 2] = b;
      colArr[idx6 + 3] = r;
      colArr[idx6 + 4] = g;
      colArr[idx6 + 5] = b;
    }
    this.ballTrailPosAttr.needsUpdate = true;
    this.ballTrailColorAttr.needsUpdate = true;
  }

  private updateSetPieceArcVisual(_dt: number, hidden: boolean): void {
    if (!this.setPieceArcMesh || !this.setPieceLandingRing) return;
    const spType = this.setPiece.type;
    if (hidden || (spType !== 'corner' && spType !== 'freekick')) {
      this.setPieceArcMesh.visible = false;
      this.setPieceLandingRing.visible = false;
      return;
    }

    const isCoopMode = this.isCoop();
    const isGuest = this.multiplayerRole === 'guest';
    const myTeam: 'home' | 'away' = isGuest && !isCoopMode ? 'away' : 'home';

    // Strict Privacy:
    // - Solo & 1v1: ONLY show trajectory when myTeam takes the corner/freekick (never opponent's aim!)
    // - Co-Op: BOTH teammates share team === 'home' and see the active team trajectory
    if (this.setPiece.team !== myTeam) {
      this.setPieceArcMesh.visible = false;
      this.setPieceLandingRing.visible = false;
      return;
    }

    let aimXIn = this.moveInput.x;
    let aimZIn = this.moveInput.z;
    let power = this.activeChargeType !== 'none' ? this.chargeLevel : 0.64;
    let isLob = this.activeChargeLob || spType === 'corner';

    if (isCoopMode) {
      if (isGuest && this.coopRemoteAim && this.coopRemoteAim.t === spType) {
        aimXIn = this.coopRemoteAim.ax;
        aimZIn = this.coopRemoteAim.az;
        power = this.coopRemoteAim.ch;
        isLob = this.coopRemoteAim.lb;
      } else if (!isGuest && this.setPiece.taker === this.awayControlledPlayer) {
        aimXIn = this.remoteMoveInput.x;
        aimZIn = this.remoteMoveInput.z;
        power = this.remoteChargeType !== 'none' ? this.remoteChargeLevel : 0.64;
        isLob = this.remoteChargeLob || spType === 'corner';
      }
    }

    const spotX = this.setPiece.spotX;
    const spotZ = this.setPiece.spotZ;
    const hasStickAim = Math.hypot(aimXIn, aimZIn) > 0.14;
    const norm = THREE.MathUtils.clamp(power, 0.28, 1.0);
    const stick = { x: aimXIn, z: aimZIn };

    if (spType === 'corner') {
      const { aimX, aimZ } = this.computeCornerAimTarget(spotX, hasStickAim ? stick : undefined);
      const dx = aimX - spotX;
      const dz = aimZ - spotZ;
      const d = Math.hypot(dx, dz) || 1;
      const spd = THREE.MathUtils.lerp(11.4, 14.8, norm);
      const tFlight = THREE.MathUtils.clamp(d / Math.max(8.5, spd * 0.90), 0.78, 1.65);
      const vy = THREE.MathUtils.clamp(
        (1.58 - BALL_RADIUS + 0.5 * this.modeProfile.gravity * tFlight * tFlight) / tFlight,
        4.2,
        14.6
      );
      _arcPos.set(spotX, BALL_RADIUS, spotZ);
      _arcVel.set((dx / d) * spd, vy, (dz / d) * spd);
      const cornerCurl = (spotZ >= 0 ? -1 : 1) * (spotX >= 0 ? 1 : -1) * 7.5;
      const hSpd = Math.hypot(_arcVel.x, _arcVel.z) || 1;
      _arcSpin.set((-_arcVel.z / hSpd) * 2.2, cornerCurl, (_arcVel.x / hSpd) * 2.2);
    } else {
      const attackDir = this.getAttackDir(myTeam);
      const targetGoalX = attackDir * this.pitchHalfX;
      const aimZ = hasStickAim
        ? THREE.MathUtils.clamp(aimZIn * 3.1, -3.1, 3.1)
        : (spotZ >= 0 ? -2.2 : 2.2);
      const dx = targetGoalX - spotX;
      const dz = aimZ - spotZ;
      const d = Math.hypot(dx, dz) || 1;
      const spd = THREE.MathUtils.lerp(13.0, 18.6, norm);
      const tFlight = THREE.MathUtils.clamp(d / (spd * 0.92), 0.55, 1.45);
      const apexY = isLob ? 2.65 : 2.15;
      const vy = THREE.MathUtils.clamp(
        (apexY - BALL_RADIUS + 0.5 * this.modeProfile.gravity * tFlight * tFlight) / tFlight,
        3.4,
        10.5
      );
      const curlSign = hasStickAim ? -Math.sign(aimZIn || 0) : Math.sign(aimZ || 1);
      _arcPos.set(spotX, BALL_RADIUS, spotZ);
      _arcVel.set((dx / d) * spd, vy, (dz / d) * spd);
      const hSpd = Math.hypot(_arcVel.x, _arcVel.z) || 1;
      _arcSpin.set((-_arcVel.z / hSpd) * 7.2, curlSign * 9.5, (_arcVel.x / hSpd) * 7.2);
    }

    // Integrate exact Magnus + gravity trajectory for dotted 3D guide & landing ring
    this.setPieceArcMesh.visible = true;
    const simStep = 0.045;
    let landingX = _arcPos.x;
    let landingZ = _arcPos.z;
    let landed = false;

    for (let i = 0; i < ARC_POINTS; i++) {
      // Advance simulation 1.2 steps per dot for nice clean spacing
      for (let sub = 0; sub < 2; sub++) {
        if (_arcSpin.lengthSq() > 0.01) {
          _arcCross.crossVectors(_arcSpin, _arcVel);
          _arcVel.addScaledVector(_arcCross, 0.042 * (simStep * 0.5));
        }
        _arcVel.y -= this.modeProfile.gravity * (simStep * 0.5);
        _arcPos.addScaledVector(_arcVel, simStep * 0.5);
        _arcVel.x *= Math.pow(0.86, simStep * 0.5);
        _arcVel.z *= Math.pow(0.86, simStep * 0.5);
        _arcSpin.multiplyScalar(Math.pow(0.88, simStep * 0.5));
        if (_arcPos.y <= BALL_RADIUS && !landed) {
          landed = true;
          landingX = THREE.MathUtils.clamp(_arcPos.x, -this.pitchHalfX, this.pitchHalfX);
          landingZ = THREE.MathUtils.clamp(_arcPos.z, -this.pitchHalfZ, this.pitchHalfZ);
        }
      }

      if (!landed) {
        landingX = THREE.MathUtils.clamp(_arcPos.x, -this.pitchHalfX, this.pitchHalfX);
        landingZ = THREE.MathUtils.clamp(_arcPos.z, -this.pitchHalfZ, this.pitchHalfZ);
      }

      const frac = i / (ARC_POINTS - 1);
      const dotScale = landed ? 0 : THREE.MathUtils.lerp(1.05, 0.58, frac);
      _dummy.position.set(_arcPos.x, Math.max(BALL_RADIUS, _arcPos.y), _arcPos.z);
      _dummy.scale.set(dotScale, dotScale, dotScale);
      _dummy.updateMatrix();
      this.setPieceArcMesh.setMatrixAt(i, _dummy.matrix);

      // Gradient from sky cyan (#38BDF8) to gold (#F4C430) toward target
      _arcColor.setRGB(
        THREE.MathUtils.lerp(0.22, 0.96, frac),
        THREE.MathUtils.lerp(0.74, 0.77, frac),
        THREE.MathUtils.lerp(0.97, 0.19, frac)
      );
      this.setPieceArcMesh.setColorAt(i, _arcColor);
    }
    this.setPieceArcMesh.instanceMatrix.needsUpdate = true;
    if (this.setPieceArcMesh.instanceColor) {
      this.setPieceArcMesh.instanceColor.needsUpdate = true;
    }

    this.setPieceLandingRing.visible = true;
    const pulse = 1 + 0.12 * Math.sin(this.animTime * 6.0);
    this.setPieceLandingRing.position.set(landingX, 0.036, landingZ);
    this.setPieceLandingRing.scale.set(pulse, pulse, 1);
  }

  private updateDrawArcVisual(_dt: number, hidden: boolean): void {
    if (
      !this.drawArcMesh ||
      !this.drawStrokeMesh ||
      !this.drawLandingRing ||
      !this.drawLockedTeammateRing ||
      !this.drawCancelRing ||
      !this.drawGoalReticle
    ) {
      return;
    }

    if (hidden || this.playStyle !== 'draw3d' || !this.drawFreezeActive) {
      this.drawArcMesh.visible = false;
      this.drawStrokeMesh.visible = false;
      this.drawLandingRing.visible = false;
      this.drawLockedTeammateRing.visible = false;
      this.drawCancelRing.visible = false;
      this.drawGoalReticle.visible = false;
      return;
    }

    const plan = this.drawPreviewPlan;
    const isCanceling = this.drawIsDrawing && plan.kind === 'cancel';
    const cancelPulse = 1 + 0.10 * Math.sin(this.animTime * 6.5);
    this.drawCancelRing.visible = true;
    this.drawCancelRing.position.set(this.ballPos.x, 0.038, this.ballPos.z);
    this.drawCancelRing.scale.set(cancelPulse, cancelPulse, 1);
    const cancelMat = this.drawCancelRing.material as THREE.MeshBasicMaterial;
    cancelMat.color.set(isCanceling ? '#EF4444' : '#94A3B8');
    cancelMat.opacity = isCanceling ? 0.85 : 0.42;

    const strokeCount = this.drawIsDrawing
      ? Math.min(this.drawStrokePts.length, DRAW_STROKE_MAX_PTS)
      : 0;
    if (strokeCount > 0) {
      this.drawStrokeMesh.visible = true;
      for (let i = 0; i < DRAW_STROKE_MAX_PTS; i++) {
        if (i < strokeCount) {
          const pt = this.drawStrokePts[i];
          const frac = i / Math.max(1, strokeCount - 1);
          const s = THREE.MathUtils.lerp(0.75, 1.15, frac);
          _dummy.position.set(pt.x, 0.034, pt.z);
          _dummy.scale.set(s, s, s);
          _dummy.updateMatrix();
          this.drawStrokeMesh.setMatrixAt(i, _dummy.matrix);
          if (plan.kind === 'cancel') {
            _drawTmpColor.set('#EF4444');
          } else if (plan.kind === 'shot') {
            _drawTmpColor.set('#F4C430');
          } else {
            _drawTmpColor.set('#38BDF8');
          }
        } else {
          _dummy.position.set(0, -10, 0);
          _dummy.scale.set(0, 0, 0);
          _dummy.updateMatrix();
          this.drawStrokeMesh.setMatrixAt(i, _dummy.matrix);
          _drawTmpColor.set('#38BDF8');
        }
        this.drawStrokeMesh.setColorAt(i, _drawTmpColor);
      }
      this.drawStrokeMesh.instanceMatrix.needsUpdate = true;
      if (this.drawStrokeMesh.instanceColor) {
        this.drawStrokeMesh.instanceColor.needsUpdate = true;
      }
    } else {
      this.drawStrokeMesh.visible = false;
    }

    if (!this.drawIsDrawing || !plan.active || plan.kind === 'cancel' || plan.kind === 'none') {
      this.drawArcMesh.visible = false;
      this.drawLandingRing.visible = false;
      this.drawLockedTeammateRing.visible = false;
      this.drawGoalReticle.visible = false;
      return;
    }

    this.drawArcMesh.visible = true;
    const attackDir = this.getAttackDir('home');
    const startX = this.ballPos.x;
    const startY = Math.max(BALL_RADIUS, this.ballPos.y);
    const startZ = this.ballPos.z;
    _drawTmpPos.set(startX, startY, startZ);
    _drawTmpVel.set(plan.vx, plan.vy, plan.vz);
    const hSpd = Math.hypot(plan.vx, plan.vz) || 1;
    _drawTmpSpin.set(
      (-plan.vz / hSpd) * plan.topSpin,
      plan.spinY,
      (plan.vx / hSpd) * plan.topSpin
    );

    const targetDist = Math.hypot(plan.landingX - startX, plan.landingZ - startZ);
    const estT = THREE.MathUtils.clamp(targetDist / Math.max(6.0, hSpd * 0.85), 0.32, 1.85);
    const simStep = plan.isGoalShot
      ? Math.max(0.018, estT / (DRAW_ARC_POINTS * 0.88))
      : Math.max(0.022, estT / (DRAW_ARC_POINTS * 0.88));
    let stopped = false;

    for (let i = 0; i < DRAW_ARC_POINTS; i++) {
      for (let sub = 0; sub < 2; sub++) {
        if (stopped) break;
        const dtSub = simStep * 0.5;
        if (_drawTmpSpin.lengthSq() > 0.01) {
          _drawTmpCross.crossVectors(_drawTmpSpin, _drawTmpVel);
          _drawTmpVel.addScaledVector(_drawTmpCross, 0.042 * dtSub);
        }
        _drawTmpVel.y -= this.modeProfile.gravity * dtSub;
        _drawTmpPos.addScaledVector(_drawTmpVel, dtSub);
        _drawTmpVel.x *= Math.pow(0.86, dtSub);
        _drawTmpVel.z *= Math.pow(0.86, dtSub);
        _drawTmpSpin.multiplyScalar(Math.pow(0.88, dtSub));

        if (plan.isGoalShot) {
          if (_drawTmpPos.y <= BALL_RADIUS) {
            _drawTmpPos.y = BALL_RADIUS;
            if (_drawTmpVel.y < 0) _drawTmpVel.y = -_drawTmpVel.y * 0.55;
          }
          if (_drawTmpPos.x * attackDir >= this.pitchHalfX) {
            stopped = true;
          }
        } else if (plan.isLob) {
          if (_drawTmpPos.y <= BALL_RADIUS && _drawTmpVel.y <= 0 && i >= 1) {
            _drawTmpPos.y = BALL_RADIUS;
            stopped = true;
          }
        } else {
          if (_drawTmpPos.y <= BALL_RADIUS) {
            _drawTmpPos.y = BALL_RADIUS;
            _drawTmpVel.y = 0;
          }
          const traveled = Math.hypot(_drawTmpPos.x - startX, _drawTmpPos.z - startZ);
          if (traveled >= targetDist * 1.02 || Math.hypot(_drawTmpVel.x, _drawTmpVel.z) < 1.4) {
            stopped = true;
          }
        }
      }

      const frac = i / (DRAW_ARC_POINTS - 1);
      const dotScale = stopped ? 0 : THREE.MathUtils.lerp(1.12, 0.58, frac);
      _dummy.position.set(_drawTmpPos.x, Math.max(BALL_RADIUS, _drawTmpPos.y), _drawTmpPos.z);
      _dummy.scale.set(dotScale, dotScale, dotScale);
      _dummy.updateMatrix();
      this.drawArcMesh.setMatrixAt(i, _dummy.matrix);

      if (plan.isGoalShot) {
        _drawTmpColor.setRGB(
          THREE.MathUtils.lerp(0.96, 0.94, frac),
          THREE.MathUtils.lerp(0.77, 0.27, frac),
          THREE.MathUtils.lerp(0.19, 0.27, frac)
        );
      } else {
        _drawTmpColor.setRGB(
          THREE.MathUtils.lerp(0.06, 0.96, frac),
          THREE.MathUtils.lerp(0.82, 0.77, frac),
          THREE.MathUtils.lerp(0.55, 0.19, frac)
        );
      }
      this.drawArcMesh.setColorAt(i, _drawTmpColor);
    }
    this.drawArcMesh.instanceMatrix.needsUpdate = true;
    if (this.drawArcMesh.instanceColor) {
      this.drawArcMesh.instanceColor.needsUpdate = true;
    }

    if (plan.isGoalShot) {
      this.drawGoalReticle.visible = true;
      this.drawGoalReticle.position.set(
        plan.landingX - attackDir * 0.08,
        plan.landingY,
        plan.landingZ
      );
      const retScale = 1 + 0.14 * Math.sin(this.animTime * 8.0);
      this.drawGoalReticle.scale.set(retScale, retScale, retScale);
      this.drawLandingRing.visible = false;
      this.drawLockedTeammateRing.visible = false;
    } else {
      this.drawGoalReticle.visible = false;
      this.drawLandingRing.visible = true;
      const landPulse = 1 + 0.14 * Math.sin(this.animTime * 6.5);
      this.drawLandingRing.position.set(plan.landingX, 0.042, plan.landingZ);
      this.drawLandingRing.scale.set(landPulse, landPulse, 1);

      if (plan.targetTeammate) {
        this.drawLockedTeammateRing.visible = true;
        const matePulse = 1 + 0.10 * Math.sin(this.animTime * 7.2);
        this.drawLockedTeammateRing.position.set(
          plan.targetTeammate.x,
          0.045,
          plan.targetTeammate.z
        );
        this.drawLockedTeammateRing.scale.set(matePulse, matePulse, 1);
      } else {
        this.drawLockedTeammateRing.visible = false;
      }
    }
  }

  private ensurePointsInSafeFrustum(
    points: THREE.Vector3[],
    camPos: THREE.Vector3,
    camTarget: THREE.Vector3,
    maxNdcX: number,
    minNdcY: number,
    maxNdcY: number
  ): void {
    if (points.length === 0) return;
    if (
      !Number.isFinite(camPos.x) ||
      !Number.isFinite(camPos.y) ||
      !Number.isFinite(camPos.z) ||
      !Number.isFinite(camTarget.x) ||
      !Number.isFinite(camTarget.y) ||
      !Number.isFinite(camTarget.z)
    ) {
      return;
    }
    this.clampCameraInsideBowl(camPos);
    _probeCam.fov = this.camera.fov;
    _probeCam.aspect = this.camera.aspect || 1.6;
    _probeCam.near = this.camera.near;
    _probeCam.far = this.camera.far;
    _probeCam.updateProjectionMatrix();

    for (let iter = 0; iter < 4; iter++) {
      _probeCam.position.copy(camPos);
      _probeCam.lookAt(camTarget);
      _probeCam.updateMatrixWorld();

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let behindCamera = false;

      for (const pt of points) {
        if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y) || !Number.isFinite(pt.z)) continue;
        _projVec.copy(pt).project(_probeCam);
        if (_projVec.z > 1) behindCamera = true;
        if (_projVec.x < minX) minX = _projVec.x;
        if (_projVec.x > maxX) maxX = _projVec.x;
        if (_projVec.y < minY) minY = _projVec.y;
        if (_projVec.y > maxY) maxY = _projVec.y;
      }

      if (!Number.isFinite(minX)) break;

      if (behindCamera) {
        if (camPos.z <= camTarget.z) break;
        camPos.z += 2.8;
        camPos.y += 1.0;
        this.clampCameraInsideBowl(camPos);
        continue;
      }

      let adjusted = false;
      const spanX = maxX - minX;
      const spanY = maxY - minY;
      if (spanX > maxNdcX * 1.92 || spanY > (maxNdcY - minNdcY) * 0.96) {
        const dx = camPos.x - camTarget.x;
        const dy = camPos.y - camTarget.y;
        const dz = camPos.z - camTarget.z;
        camPos.set(camTarget.x + dx * 1.08, camTarget.y + dy * 1.08, camTarget.z + dz * 1.08);
        adjusted = true;
      }

      if (minY < minNdcY) {
        const pushZ = THREE.MathUtils.clamp((minNdcY - minY) * 10.0, 0.45, 3.6);
        camTarget.z += pushZ * 0.72;
        camPos.z += pushZ * 0.90;
        camPos.y += pushZ * 0.16;
        adjusted = true;
      } else if (maxY > maxNdcY) {
        const pullZ = THREE.MathUtils.clamp((maxY - maxNdcY) * 10.0, 0.45, 3.6);
        camTarget.z -= pullZ * 0.72;
        camPos.z -= pullZ * 0.58;
        adjusted = true;
      }

      if (minX < -maxNdcX && maxX < maxNdcX) {
        const shiftX = THREE.MathUtils.clamp((-maxNdcX - minX) * 9.0, 0.45, 3.8);
        camTarget.x -= shiftX;
        camPos.x -= shiftX * 0.88;
        adjusted = true;
      } else if (maxX > maxNdcX && minX > -maxNdcX) {
        const shiftX = THREE.MathUtils.clamp((maxX - maxNdcX) * 9.0, 0.45, 3.8);
        camTarget.x += shiftX;
        camPos.x += shiftX * 0.88;
        adjusted = true;
      }

      camTarget.x = THREE.MathUtils.clamp(camTarget.x, -this.pitchHalfX + 1.5, this.pitchHalfX - 1.5);
      camTarget.z = THREE.MathUtils.clamp(camTarget.z, -this.pitchHalfZ + 1.5, this.pitchHalfZ - 1.5);
      this.clampCameraInsideBowl(camPos);

      if (!adjusted) break;
    }
  }

  private clampCameraInsideBowl(pos: THREE.Vector3): void {
    if (this.matchMode === 'futsal') {
      // Keep camera cleanly inside the Belgian sports hall (trusses/walls open on South side)
      pos.x = THREE.MathUtils.clamp(pos.x, -22.5, 22.5);
      pos.z = THREE.MathUtils.clamp(pos.z, -14.8, 24.0);
      pos.y = THREE.MathUtils.clamp(pos.y, 2.0, 9.6);
      return;
    }
    // Keep camera strictly inside open stadium bowl:
    // - West/East stands & corner towers (±32.8 boards / ±33.5 roof / ±36.2 corners)
    // - North stand wall (-22.8) and South stand tiers (start +27.8, rising slope ~0.66)
    // - Overhead roof slab & steel ribs (yFront 20.5 at z=22.8 rising to yBack 22.5 at z=39.5)
    pos.x = THREE.MathUtils.clamp(pos.x, -29.5, 29.5);
    pos.z = THREE.MathUtils.clamp(pos.z, -19.2, 34.2);
    if (pos.z > 25.2) {
      const minStandY = 10.8 + (pos.z - 25.2) * 0.72;
      pos.y = Math.max(pos.y, minStandY);
    } else {
      pos.y = Math.max(pos.y, 2.2);
    }
    const roofY =
      pos.z > 22.8 ? 20.5 + (pos.z - 22.8) * ((22.5 - 20.5) / (39.5 - 22.8)) : 20.5;
    pos.y = Math.min(pos.y, roofY - 1.35);
  }

  private updateCamera(dt: number): void {
    const aspect = this.camera.aspect || 1.6;
    const isPortrait = aspect < 0.9;
    if (
      !Number.isFinite(_visBallPos.x) ||
      !Number.isFinite(_visBallPos.y) ||
      !Number.isFinite(_visBallPos.z)
    ) {
      _visBallPos.set(0, BALL_RADIUS, 0);
    }

    let nextPhase: 'none' | 'scorer' | 'coach' | 'replay' | 'intro' | 'penalty' = 'none';

    if (this.replayActive && this.replayPlaybackFrames.length > 0) {
      nextPhase = 'replay';
      const i0 = Math.min(this.replayPlaybackFrames.length - 1, Math.max(0, Math.floor(this.replayIndex)));
      const frame = this.replayPlaybackFrames[i0] || this.replayPlaybackFrames[0];
      const goalSign = this.getAttackDir(this.goalCelebrationTeam || 'home');
      const isFutsalCam = this.matchMode === 'futsal';
      const camX = goalSign * (this.pitchHalfX - (isFutsalCam ? 5.6 : 8.2));
      const rbx = Number.isFinite(frame?.ballX) ? frame.ballX : 0;
      const rby = Number.isFinite(frame?.ballY) ? frame.ballY : 0.85;
      const rbz = Number.isFinite(frame?.ballZ) ? frame.ballZ : 0;
      _camPos.set(camX, isFutsalCam ? 3.8 : 4.65, isFutsalCam ? 10.6 : 15.2);
      _camTarget.set(
        THREE.MathUtils.clamp(rbx, -this.pitchHalfX, this.pitchHalfX),
        Math.max(0.85, rby),
        THREE.MathUtils.clamp(rbz, -this.pitchHalfZ * 0.7, this.pitchHalfZ * 0.7)
      );
    } else if (this.goalResetTimer > 4.8 && this.goalResetTimer <= 9.4 && this.coachRig) {
      nextPhase = 'coach';
      const coachProgress = THREE.MathUtils.clamp((9.4 - this.goalResetTimer) / 4.6, 0, 1);
      const dollyZ = THREE.MathUtils.lerp(5.55, 4.45, coachProgress);
      const dollyY = THREE.MathUtils.lerp(2.02, 1.72, coachProgress);
      _camPos.set(this.coachRig.x + 1.05, dollyY, this.coachRig.baseZ + dollyZ);
      _camTarget.set(this.coachRig.x, 1.62, this.coachRig.baseZ);
    } else if (this.status === 'halftime' && this.coachRig) {
      nextPhase = 'coach';
      const sway = Math.sin(this.animTime * 0.35) * 0.85;
      _camPos.set(this.coachRig.x + 1.45 + sway, 2.15, this.coachRig.baseZ + 5.6);
      _camTarget.set(this.coachRig.x, 1.65, this.coachRig.baseZ);
    } else if (this.goalResetTimer > 0 && this.goalCelebrationTeam) {
      nextPhase = 'scorer';
      const goalSign = this.getAttackDir(this.goalCelebrationTeam);
      const goalX = goalSign * (this.pitchHalfX - 3.0);
      const focusX = this.goalResetTimer > 12.2 || !this.goalScorerPlayer
        ? goalSign * (this.pitchHalfX + 0.6)
        : this.goalScorerPlayer.x;
      const focusZ = this.goalResetTimer > 12.2 || !this.goalScorerPlayer
        ? this.ballPos.z * 0.5
        : this.goalScorerPlayer.z;
      _camPos.set(goalX, 3.8, focusZ * 0.4 + (this.matchMode === 'futsal' ? 6.4 : 8.6));
      _camTarget.set(focusX, 1.18, focusZ);
    } else if (this.introTimer > 0) {
      nextPhase = 'intro';
      const p = THREE.MathUtils.clamp(1 - this.introTimer / 6.5, 0, 1);
      const angle = THREE.MathUtils.lerp(-0.92, 0.0, p);
      if (this.matchMode === 'futsal') {
        const radius = THREE.MathUtils.lerp(20.5, 14.2, p);
        _camPos.set(
          Math.sin(angle) * radius * 0.55,
          THREE.MathUtils.lerp(8.8, isPortrait ? 8.2 : 7.4, p),
          Math.cos(angle) * radius
        );
      } else {
        const radius = THREE.MathUtils.lerp(31.0, 20.5, p);
        _camPos.set(
          Math.sin(angle) * radius * 0.65,
          THREE.MathUtils.lerp(18.5, isPortrait ? 14.5 : 11.2, p),
          Math.cos(angle) * radius
        );
      }
      _camTarget.set(0, 0.85, 0);
    } else if (this.penaltyShootout?.active) {
      nextPhase = 'penalty';
      const isFutsalPen = this.matchMode === 'futsal';
      const spotX = this.pitchHalfX - (isFutsalPen ? 6.0 : 9.15);
      _camPos.set(spotX - (isFutsalPen ? 5.6 : 7.4), isPortrait ? 3.25 : 2.50, 1.10);
      _camTarget.set(this.pitchHalfX - 1.5, 1.15, 0);
      _penSpotPt.set(spotX, 0.6, 0);
      _penGoalPt.set(this.pitchHalfX, 1.5, 0);
      this.ensurePointsInSafeFrustum([_penSpotPt, _penGoalPt], _camPos, _camTarget, 0.82, -0.58, 0.80);
    } else if (this.setPiece.type === 'corner') {
      const signX = this.setPiece.spotX >= 0 ? 1 : -1;
      const signZ = this.setPiece.spotZ >= 0 ? 1 : -1;
      const boxTargetX = signX * (this.pitchHalfX - 6.2);
      if (signZ > 0) {
        // High South TV angle framing bottom corner flag/taker and penalty box clear of stand risers & roof
        _camTarget.set(boxTargetX, 0.9, 7.6);
        _camPos.set(
          signX * (this.pitchHalfX - 11.8),
          isPortrait ? 18.4 : 16.2,
          isPortrait ? 33.0 : 30.8
        );
      } else {
        // High South TV angle framing top corner flag/taker and penalty box
        _camTarget.set(boxTargetX, 0.9, -6.2);
        _camPos.set(
          signX * (this.pitchHalfX - 11.8),
          isPortrait ? 17.8 : 15.6,
          isPortrait ? 24.4 : 21.8
        );
      }
      _cornerBoxPt.set(boxTargetX, 0.9, 0);
      _cornerSpotPt.set(
        this.setPiece.spotX + signX * 0.4,
        0.5,
        this.setPiece.spotZ + signZ * 0.45
      );
      this.ensurePointsInSafeFrustum([_cornerBoxPt, _cornerSpotPt], _camPos, _camTarget, 0.82, -0.56, 0.78);
    } else if (this.setPiece.type === 'throwin') {
      const signZ = this.setPiece.spotZ >= 0 ? 1 : -1;
      const targetX = THREE.MathUtils.clamp(this.setPiece.spotX, -23.0, 23.0);
      if (signZ > 0) {
        // Elevated sideline TV view strictly above South stand risers and below roof overhang
        _camTarget.set(targetX, 0.95, 10.5);
        _camPos.set(targetX * 0.90, isPortrait ? 17.2 : 14.8, isPortrait ? 31.2 : 29.2);
      } else {
        _camTarget.set(targetX, 0.95, -9.8);
        _camPos.set(targetX * 0.90, isPortrait ? 15.6 : 13.2, isPortrait ? 17.5 : 14.8);
      }
      _throwSpotPt.set(this.setPiece.spotX, 1.0, this.setPiece.spotZ + signZ * 0.45);
      this.ensurePointsInSafeFrustum([_throwSpotPt], _camPos, _camTarget, 0.82, -0.56, 0.78);
    } else if (this.setPiece.type === 'goalkick') {
      const signX = this.setPiece.spotX >= 0 ? 1 : -1;
      const targetX = signX * (isPortrait ? 17.5 : 14.2);
      _camTarget.set(targetX, 0.85, this.setPiece.spotZ * 0.25);
      _camPos.set(
        signX * (isPortrait ? 14.8 : 11.8),
        isPortrait ? 17.2 : 14.4,
        isPortrait ? 27.6 : 24.6
      );
      _goalKickSpotPt.set(this.setPiece.spotX, 0.35, this.setPiece.spotZ);
      this.ensurePointsInSafeFrustum([_goalKickSpotPt], _camPos, _camTarget, 0.82, -0.58, 0.78);
    } else if (this.setPiece.type === 'freekick') {
      // Elevated, stable South-sideline TV camera showing ball, taker, wall, keeper & goal with zero obstacles
      const attackDir = this.getAttackDir(this.setPiece.team);
      const targetGoalX = attackDir * this.pitchHalfX;
      const spotX = THREE.MathUtils.clamp(this.setPiece.spotX, -this.pitchHalfX + 2.0, this.pitchHalfX - 2.0);
      const spotZ = THREE.MathUtils.clamp(this.setPiece.spotZ, -this.pitchHalfZ + 1.5, this.pitchHalfZ - 1.5);
      if (this.matchMode === 'futsal') {
        const targetX = THREE.MathUtils.clamp(
          THREE.MathUtils.lerp(spotX, targetGoalX, 0.38),
          -14.5,
          14.5
        );
        const targetZ = THREE.MathUtils.clamp(spotZ * 0.42, -5.5, 5.5);
        _camTarget.set(targetX, 1.0, targetZ);
        _camPos.set(
          THREE.MathUtils.clamp(targetX * 0.88 - attackDir * 1.8, -18.5, 18.5),
          isPortrait ? 9.2 : 8.4,
          THREE.MathUtils.clamp(targetZ + (isPortrait ? 17.5 : 15.2), 12.5, 22.0)
        );
      } else {
        const targetX = THREE.MathUtils.clamp(
          THREE.MathUtils.lerp(spotX, targetGoalX, 0.38),
          -22.5,
          22.5
        );
        const targetZ = THREE.MathUtils.clamp(spotZ * 0.42, -9.5, 10.5);
        _camTarget.set(targetX, 1.0, targetZ);
        _camPos.set(
          THREE.MathUtils.clamp(targetX * 0.88 - attackDir * 2.4, -28.0, 28.0),
          isPortrait ? 16.6 : 14.6,
          THREE.MathUtils.clamp(targetZ + (isPortrait ? 25.0 : 21.8), 18.5, 31.8)
        );
      }
      _freeKickPt.set(targetGoalX, 1.3, 0);
      this.ensurePointsInSafeFrustum([_visBallPos, _freeKickPt], _camPos, _camTarget, 0.84, -0.58, 0.82);
    } else if (this.playStyle === 'draw3d') {
      const attackDir = this.getAttackDir('home');
      const camActor =
        this.gkHolder?.team === 'home' ? this.gkHolder : this.controlledPlayer;

      const targetBlend = this.drawFreezeActive ? 1 : 0;
      const blendRate = this.drawFreezeActive ? 7.2 : 5.4;
      this.drawTacticalCamBlend = THREE.MathUtils.damp(
        this.drawTacticalCamBlend,
        targetBlend,
        blendRate,
        dt
      );
      if (this.forceCameraSnap) {
        this.drawTacticalCamBlend = targetBlend;
      }
      const b = THREE.MathUtils.smoothstep(this.drawTacticalCamBlend, 0, 1);

      const ax = camActor?.x ?? _visBallPos.x;
      const az = camActor?.z ?? _visBallPos.z;
      const goalX = attackDir * this.pitchHalfX;

      const distBallSq = (_visBallPos.x - ax) ** 2 + (_visBallPos.z - az) ** 2;
      const distGoal = Math.hypot(goalX - ax, -az);
      const homeHasControl =
        this.drawFreezeActive ||
        this.gkHolder?.team === 'home' ||
        (distBallSq < 2.25 * 2.25 && this.lastTouchTeam === 'home');

      let desiredYaw = attackDir > 0 ? Math.PI / 2 : -Math.PI / 2;
      if (homeHasControl) {
        const toGoalYaw = Math.atan2(goalX - ax, -az * 0.55);
        if (this.drawFreezeActive || distGoal < 14) {
          desiredYaw = toGoalYaw;
        } else if (camActor) {
          const dYaw = wrapPI(camActor.facing - toGoalYaw);
          desiredYaw = toGoalYaw + THREE.MathUtils.clamp(dYaw * 0.24, -0.34, 0.34);
        }
      } else if (distBallSq > 2.4 * 2.4) {
        const toBallYaw = Math.atan2(_visBallPos.x - ax, _visBallPos.z - az);
        const goalBiasYaw = Math.atan2(goalX - ax, -az * 0.45);
        const dYaw = wrapPI(toBallYaw - goalBiasYaw);
        desiredYaw = goalBiasYaw + THREE.MathUtils.clamp(dYaw, -1.15, 1.15);
      }

      if (this.forceCameraSnap) {
        this.drawSmoothCamYaw = desiredYaw;
      } else {
        const yawDiff = wrapPI(desiredYaw - this.drawSmoothCamYaw);
        this.drawSmoothCamYaw = wrapPI(
          this.drawSmoothCamYaw + yawDiff * (1 - Math.exp(-3.8 * dt))
        );
      }

      const fwdX = Math.sin(this.drawSmoothCamYaw);
      const fwdZ = Math.cos(this.drawSmoothCamYaw);

      const chaseBack = isPortrait ? 7.2 : 6.4;
      const ownGoalClearBoost =
        ax * attackDir < -this.pitchHalfX + 7.5
          ? THREE.MathUtils.clamp((-this.pitchHalfX + 7.5 - ax * attackDir) / 7.5, 0, 1) * 2.8
          : 0;
      const chaseH = (isPortrait ? 4.1 : 3.35) + ownGoalClearBoost;
      const chasePosX = ax - fwdX * chaseBack;
      const chasePosY = chaseH;
      const chasePosZ = az - fwdZ * chaseBack;

      const chaseLookX = homeHasControl
        ? THREE.MathUtils.lerp(ax + fwdX * 7.8, _visBallPos.x + fwdX * 5.2, 0.35)
        : THREE.MathUtils.lerp(ax + fwdX * 5.0, _visBallPos.x, 0.52);
      const chaseLookZ = homeHasControl
        ? THREE.MathUtils.lerp(az + fwdZ * 7.8, _visBallPos.z + fwdZ * 5.2, 0.35)
        : THREE.MathUtils.lerp(az + fwdZ * 5.0, _visBallPos.z, 0.52);

      const drawBack = isPortrait ? 12.0 : 11.2;
      const drawH = isPortrait ? 14.8 : 12.4;
      const drawPosX = ax - fwdX * drawBack;
      const drawPosY = drawH;
      const drawPosZ = az - fwdZ * drawBack;
      const drawLookX = THREE.MathUtils.clamp(
        ax + fwdX * 12.2,
        -this.pitchHalfX + 2.0,
        this.pitchHalfX - 2.0
      );
      const drawLookZ = THREE.MathUtils.clamp(
        az + fwdZ * 12.2,
        -this.pitchHalfZ + 1.5,
        this.pitchHalfZ - 1.5
      );

      _camPos.set(
        THREE.MathUtils.lerp(chasePosX, drawPosX, b),
        THREE.MathUtils.lerp(chasePosY, drawPosY, b),
        THREE.MathUtils.lerp(chasePosZ, drawPosZ, b)
      );
      _camTarget.set(
        THREE.MathUtils.lerp(chaseLookX, drawLookX, b),
        THREE.MathUtils.lerp(1.18, 0.45, b),
        THREE.MathUtils.lerp(chaseLookZ, drawLookZ, b)
      );
      this.clampCameraInsideBowl(_camPos);
    } else {
      // Dynamic TV Broadcast Camera: tight velocity look-ahead + crisp box framing + restart spot glide
      const focusX = this.pendingRestart
        ? THREE.MathUtils.lerp(_visBallPos.x, this.pendingRestart.spotX, 0.55)
        : _visBallPos.x;
      const focusZ = this.pendingRestart
        ? THREE.MathUtils.lerp(_visBallPos.z, this.pendingRestart.spotZ, 0.55)
        : _visBallPos.z;
      const leadTargetX = this.pendingRestart
        ? 0
        : THREE.MathUtils.clamp(this.ballVel.x * 0.21, -3.6, 3.6);
      const leadTargetZ = this.pendingRestart
        ? 0
        : THREE.MathUtils.clamp(this.ballVel.z * 0.16, -2.2, 2.2);
      this.camLookAhead.x = THREE.MathUtils.damp(this.camLookAhead.x, leadTargetX, 3.2, dt);
      this.camLookAhead.z = THREE.MathUtils.damp(this.camLookAhead.z, leadTargetZ, 3.2, dt);

      const camScale = this.matchMode === 'futsal' ? 0.68 : 1.0;
      const targetX = THREE.MathUtils.clamp(
        focusX * 0.84 + this.camLookAhead.x,
        -this.pitchHalfX + 4.0,
        this.pitchHalfX - 4.0
      );
      const targetZ = THREE.MathUtils.clamp(
        focusZ * 0.72 + this.camLookAhead.z,
        -this.pitchHalfZ + 2.5,
        this.pitchHalfZ - 1.5
      );
      const ballSpeed = Math.hypot(this.ballVel.x, this.ballVel.z);
      const inBoxZone =
        Math.abs(focusX) > this.pitchHalfX * 0.52 && Math.abs(focusZ) < this.pitchHalfZ * 0.68;
      const inMidfield = Math.abs(focusX) < this.pitchHalfX * 0.36;

      let desiredZoom = 0;
      if (this.pendingRestart) {
        desiredZoom = 0.25;
      } else if (this.gkHolder !== null || this.activeChargeType !== 'none') {
        desiredZoom = this.activeChargeType === 'shot' && inBoxZone ? -0.44 : 0.44;
      } else if (ballSpeed > 7.5) {
        desiredZoom = THREE.MathUtils.clamp((ballSpeed - 7.5) / 8.5, 0.14, 0.68);
      } else if (inBoxZone) {
        desiredZoom = -0.58;
      } else if (inMidfield) {
        desiredZoom = 0.24;
      }

      const zoomRate = desiredZoom > this.dynamicZoomSmooth ? 2.0 : 1.35;
      this.dynamicZoomSmooth = THREE.MathUtils.damp(this.dynamicZoomSmooth, desiredZoom, zoomRate, dt);

      let baseH = isPortrait ? 14.8 : 11.2;
      let baseZ = isPortrait ? 23.2 : 19.6;
      if (this.cameraMode === 'pro') {
        baseH = isPortrait ? 11.8 : 9.2;
        baseZ = isPortrait ? 18.2 : 15.8;
      } else if (this.cameraMode === 'aerial') {
        baseH = isPortrait ? 21.8 : 18.8;
        baseZ = isPortrait ? 30.2 : 27.2;
      }
      baseH *= this.matchMode === 'futsal' ? 0.62 : 1.0;
      baseZ *= camScale;

      const zoomScale = this.cameraMode === 'aerial' ? 0.55 : 1.0;
      const camHeight = baseH + this.dynamicZoomSmooth * 2.4 * zoomScale * camScale;
      const camZOffset = baseZ + this.dynamicZoomSmooth * 3.6 * zoomScale * camScale;

      _camTarget.set(targetX, 0.85, targetZ);
      _camPos.set(targetX * 0.90, camHeight, targetZ + camZOffset);
      this.ensurePointsInSafeFrustum([_visBallPos], _camPos, _camTarget, 0.80, -0.58, 0.78);
    }

    const baseFov = isPortrait ? 43 : 37;
    const targetFov =
      nextPhase === 'none' && this.setPiece.type === 'none'
        ? this.playStyle === 'draw3d'
          ? isPortrait
            ? THREE.MathUtils.lerp(56, 48, this.drawTacticalCamBlend)
            : THREE.MathUtils.lerp(52, 46, this.drawTacticalCamBlend)
          : baseFov + THREE.MathUtils.clamp(this.dynamicZoomSmooth * 1.4, -1.6, 1.8)
        : baseFov;
    this.dynamicFovSmooth = THREE.MathUtils.damp(this.dynamicFovSmooth, targetFov, 2.0, dt);
    if (Math.abs(this.camera.fov - this.dynamicFovSmooth) > 0.025) {
      this.camera.fov = this.dynamicFovSmooth;
      this.camera.updateProjectionMatrix();
    }

    if (nextPhase !== this.goalCutscenePhase || this.forceCameraSnap) {
      this.goalCutscenePhase = nextPhase;
      this.forceCameraSnap = false;
      this.camera.position.copy(_camPos);
      this.camLookPos.copy(_camTarget);
    } else {
      const isSetPiece = this.setPiece.type !== 'none' && nextPhase === 'none';
      const isDraw3dCam = this.playStyle === 'draw3d' && nextPhase === 'none' && !isSetPiece;
      const posRate = nextPhase === 'coach' ? 3.5 : isDraw3dCam ? (this.drawFreezeActive ? 6.8 : 6.2) : isSetPiece ? 4.8 : 3.6;
      const lookRate = nextPhase === 'coach' ? 5.0 : isDraw3dCam ? (this.drawFreezeActive ? 7.6 : 7.0) : isSetPiece ? 5.8 : 4.8;
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camPos.x, posRate, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camPos.y, posRate, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camPos.z, posRate, dt);

      this.camLookPos.x = THREE.MathUtils.damp(this.camLookPos.x, _camTarget.x, lookRate, dt);
      this.camLookPos.y = THREE.MathUtils.damp(this.camLookPos.y, _camTarget.y, lookRate, dt);
      this.camLookPos.z = THREE.MathUtils.damp(this.camLookPos.z, _camTarget.z, lookRate, dt);

      // Guarantee damped open-play camera never trails behind a fast ball into the bottom cutoff
      if (nextPhase === 'none' && this.setPiece.type === 'none' && this.playStyle !== 'draw3d') {
        this.ensurePointsInSafeFrustum(
          [_visBallPos],
          this.camera.position,
          this.camLookPos,
          0.84,
          -0.66,
          0.84
        );
      }
    }

    if (nextPhase === 'none') {
      this.clampCameraInsideBowl(_camPos);
      this.clampCameraInsideBowl(this.camera.position);
    }

    if (this.cameraShake > 0.002) {
      this.camera.position.x += (Math.random() - 0.5) * this.cameraShake;
      this.camera.position.y += (Math.random() - 0.5) * this.cameraShake * 0.7;
      this.cameraShake = Math.max(0, this.cameraShake - dt * 0.9);
    }

    if (
      !Number.isFinite(this.camera.position.x) ||
      !Number.isFinite(this.camera.position.y) ||
      !Number.isFinite(this.camera.position.z) ||
      !Number.isFinite(this.camLookPos.x) ||
      !Number.isFinite(this.camLookPos.y) ||
      !Number.isFinite(this.camLookPos.z) ||
      this.camera.position.distanceToSquared(this.camLookPos) < 1e-4
    ) {
      this.camera.position.set(0, isPortrait ? 14.8 : 11.2, isPortrait ? 23.2 : 19.6);
      this.camLookPos.set(0, 0.85, 0);
    }

    const lookDx = this.camLookPos.x - this.camera.position.x;
    const lookDz = this.camLookPos.z - this.camera.position.z;
    const lookHorizLen = Math.hypot(lookDx, lookDz);
    if (lookHorizLen > 0.05) {
      this.moveBasisFwdX = lookDx / lookHorizLen;
      this.moveBasisFwdZ = lookDz / lookHorizLen;
    } else {
      this.moveBasisFwdX = this.getAttackDir('home');
      this.moveBasisFwdZ = 0;
    }

    this.camera.lookAt(this.camLookPos);
  }

  private emitHud(force = false): void {
    const now = performance.now();
    const throttleMs = this.activeChargeType !== 'none' ? 45 : 140;
    if (!force && now - this.lastHudEmit < throttleMs) return;
    this.lastHudEmit = now;

    const isGuest = this.multiplayerRole === 'guest';
    const isCoop = this.isCoop();
    const myTeam: 'home' | 'away' = isGuest && !isCoop ? 'away' : 'home';
    const myPlayer = isGuest ? this.awayControlledPlayer : this.controlledPlayer;
    const partnerPlayer =
      this.multiplayerRole !== null
        ? isGuest
          ? this.controlledPlayer
          : this.awayControlledPlayer
        : null;

    const totalTicks = this.homePossessionTicks + this.awayPossessionTicks;
    const homePossessionPct = Math.round((this.homePossessionTicks / Math.max(1, totalTicks)) * 100);
    const distBall = Math.hypot(
      (myPlayer?.x || 0) - this.ballPos.x,
      (myPlayer?.z || 0) - this.ballPos.z
    );
    let closestOppDist = Infinity;
    for (const pl of this.players) {
      if (pl.isGK || pl.team === myTeam) continue;
      const d = Math.hypot(pl.x - this.ballPos.x, pl.z - this.ballPos.z);
      if (d < closestOppDist) closestOppDist = d;
    }
    const oppInBallControl =
      this.gkHolder !== null
        ? this.gkHolder.team !== myTeam
        : this.setPiece.type !== 'none'
          ? this.setPiece.team !== myTeam
          : closestOppDist < 1.65 &&
            this.ballPos.y < 1.45 &&
            (this.lastTouchTeam !== myTeam || closestOppDist + 0.12 < distBall);

    const myTeamSetPieceOrGk =
      (this.gkHolder?.team === myTeam && (!isCoop || this.gkHolder === myPlayer)) ||
      (this.setPiece.type !== 'none' &&
        this.setPiece.team === myTeam &&
        (!isCoop || !this.setPiece.taker || this.setPiece.taker === myPlayer));

    const homeHasBall =
      myTeamSetPieceOrGk ||
      (!oppInBallControl &&
        this.gkHolder === null &&
        this.setPiece.type === 'none' &&
        ((distBall < 1.55 && this.ballPos.y < 1.45) ||
          (distBall < 1.95 && this.ballPos.y < 1.45 && this.lastTouchTeam === myTeam)));
    const canHeader =
      this.setPiece.type === 'none' &&
      !this.gkHolder &&
      !myPlayer?.isGK &&
      this.ballPos.y >= 0.72 &&
      this.ballPos.y <= 4.2 &&
      distBall < 6.2;

    const activeSetPiece =
      this.setPiece.type !== 'none'
        ? {
            type: this.setPiece.type,
            team: this.setPiece.team,
            awaitingPlayer:
              this.setPiece.team === myTeam &&
              (!isCoop || !this.setPiece.taker || this.setPiece.taker === myPlayer),
          }
        : this.gkHolder
          ? {
              type: 'gk_hold' as const,
              team: this.gkHolder.team,
              awaitingPlayer:
                this.gkHolder.team === myTeam &&
                (!isCoop || this.gkHolder === myPlayer),
            }
          : {
              type: 'none' as const,
              team: myTeam,
              awaitingPlayer: false,
            };

    const radarEntities: RadarEntity[] = this.players.map((p) => ({
      x: THREE.MathUtils.clamp(p.x / this.pitchHalfX, -1, 1),
      z: THREE.MathUtils.clamp(p.z / this.pitchHalfZ, -1, 1),
      team: p.team,
      isControlled: p === myPlayer,
      isPartner: isCoop && p === partnerPlayer,
    }));
    radarEntities.push({
      x: THREE.MathUtils.clamp(this.ballPos.x / this.pitchHalfX, -1, 1),
      z: THREE.MathUtils.clamp(this.ballPos.z / this.pitchHalfZ, -1, 1),
      team: 'ball',
    });

    const allPlayerStats = Array.from(this.playerStatsMap.values());
    let motmPlayer: PlayerMatchStat | null = null;
    for (const ps of allPlayerStats) {
      if (!motmPlayer) {
        motmPlayer = ps;
      } else {
        const psScore = ps.rating * 100 + ps.goals * 3 + ps.assists * 2 + ps.saves + ps.tackles;
        const bestScore =
          motmPlayer.rating * 100 +
          motmPlayer.goals * 3 +
          motmPlayer.assists * 2 +
          motmPlayer.saves +
          motmPlayer.tackles;
        if (psScore > bestScore) motmPlayer = ps;
      }
    }

    this.onScoreboardUpdate({
      homeScore: this.homeScore,
      awayScore: this.awayScore,
      matchSeconds: Math.round(this.elapsedSeconds),
      totalMatchSeconds: this.totalMatchSeconds,
      half: this.half,
      status: this.status,
      activeCaptainId: isGuest && !isCoop && this.awayLineup ? this.awayLineup.captainId : this.captainId,
      activeCaptainName: isGuest && !isCoop && this.awayLineup ? this.awayLineup.captainName : this.getCaptainName(),
      opponentName: this.opponent.name,
      opponentShort: this.opponent.shortName,
      opponentColor: this.opponent.primaryColor,
      controlledPlayerName: myPlayer?.name || 'Elijah',
      controlledPlayerNumber: myPlayer?.number || 10,
      controlledStamina: Math.round(myPlayer?.stamina ?? 100),
      homeHasBall,
      canHeader,
      shotCharge: this.chargeLevel,
      chargeAction: this.activeChargeType,
      chargeLob: this.activeChargeLob,
      cameraMode: this.cameraMode,
      isReplay: this.replayActive,
      isCutscene:
        this.goalResetTimer > 0 ||
        this.replayActive ||
        this.goalCutscenePhase === 'scorer' ||
        this.goalCutscenePhase === 'coach' ||
        this.goalCutscenePhase === 'replay',
      coachMood: this.coachMood,
      coachCallout: this.coachCallout || undefined,
      setPiece: activeSetPiece,
      advantageTeam: this.advantageState?.fouledTeam ?? null,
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
      playerStats: allPlayerStats,
      difficulty: this.difficulty,
      homePassStreak: isGuest && !isCoop ? this.awayPassStreak : this.homePassStreak,
      comboCharged: isGuest && !isCoop ? this.awayComboCharged : this.comboCharged,
      matchCoinsEarned: this.matchCoinsEarned,
      combosCompleted: this.combosCompleted,
      tricksCompleted: this.tricksCompleted,
      highlightEvent: this.highlightEvent,
      multiplayerRole: this.multiplayerRole,
      multiplayerMode: this.multiplayerMode,
      awayControlledName: partnerPlayer?.name,
      awayCaptainName: this.awayLineup?.captainName,
      homeTactic: this.homeTactic,
      awayTactic: this.awayTactic,
      isIntro: this.introTimer > 0,
      introSecondsLeft: Math.ceil(this.introTimer),
      pendingRestartKind: isGuest ? this.guestPendingRestartKind : this.pendingRestart?.kind ?? null,
      pendingRestartTeam: isGuest ? this.guestPendingRestartTeam : this.pendingRestart?.team ?? null,
      lastShotSpeedKmh: this.lastShotSpeedKmh || undefined,
      penaltyShootout: this.penaltyShootout ? { ...this.penaltyShootout } : null,
      motmPlayer,
      playStyle: this.playStyle,
      drawFreezeActive: this.drawFreezeActive,
      drawFreezeReason: this.drawFreezeReason,
      drawLobEnabled: this.drawLobEnabled,
      drawPreview: this.drawPreview ? { ...this.drawPreview } : null,
      mpPhase: this.mpSyncPhase,
      mpCountdownSeconds: Math.max(0, Math.ceil(this.mpCountdownTimer)),
      mpHostLoaded: this.mpHostLoaded,
      mpGuestLoaded: this.mpGuestLoaded,
      kickoffTeam: this.kickoffTeam,
      kickoffAwaitingTouch: this.kickoffAwaitingTouch,
      matchMode: this.matchMode,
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
      const frameDt = Math.max(0.001, Math.min(this.clock.getDelta(), 0.05));

      try {
        // Fixed 120Hz simulation accumulator decoupled from rendering (FIFAcher pattern)
        this.simAccumulator += frameDt;
        let steps = 0;
        while (this.simAccumulator >= FIXED_SIM_DT && steps < 8) {
          this.stepSimulation(FIXED_SIM_DT);
          this.simAccumulator -= FIXED_SIM_DT;
          steps++;
        }

        // Emit host snapshots continuously (~25Hz) across all states (playing, paused, set-piece, goal, halftime)
        if (this.multiplayerRole === 'host') {
          this.maybeEmitHostSnapshot();
        }

        const alpha = this.status === 'playing'
          ? THREE.MathUtils.clamp(this.simAccumulator / FIXED_SIM_DT, 0, 1)
          : 1;
        this.renderVisualFrame(frameDt, alpha);

        this.pitchCtrl?.update(frameDt);
        this.stadiumCtrl?.update(frameDt);
        this.lightingCtrl?.update(frameDt, this.cachedContactTargets, _visBallPos);

        // Runtime 60fps auto-governor: softly eases DPR & bloom overhead if device drops below 52fps
        if (!this.isSoftwareGl) {
          this.perfEmaDt = this.perfEmaDt * 0.96 + frameDt * 0.04;
          if (!this.perfDegraded && this.perfEmaDt > 0.0195) {
            this.perfSlowTimer += frameDt;
            if (this.perfSlowTimer > 1.8) {
              this.perfDegraded = true;
              this.postFx?.setDynamicPerfBias?.(true);
              if (this.qualityTier !== 'mobile60') {
                this.dynamicDprCap = Math.max(1.0, this.dynamicDprCap - 0.25);
                const w = this.container.clientWidth || window.innerWidth;
                const h = this.container.clientHeight || window.innerHeight;
                this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.dynamicDprCap));
                this.postFx?.resize(w, h);
              }
            }
          } else if (this.perfEmaDt <= 0.0185) {
            this.perfSlowTimer = Math.max(0, this.perfSlowTimer - frameDt * 0.5);
          }
        }

        this.updateCamera(frameDt);
        this.emitHud(false);
        try {
          if (this.postFx) {
            this.postFx.render(frameDt);
          } else {
            this.renderer.setRenderTarget(null);
            this.renderer.render(this.scene, this.camera);
          }
        } catch {
          this.renderer.setRenderTarget(null);
          this.renderer.render(this.scene, this.camera);
        }
      } catch {
        try {
          this.updateCamera(frameDt);
          this.renderer.setRenderTarget(null);
          this.renderer.render(this.scene, this.camera);
        } catch {
          // Keep animation loop alive across transient frame errors
        }
      }

      if (!this.disposed) {
        if (this.isSoftwareGl) {
          this.afterDraw(tick);
        } else {
          this.frameId = requestAnimationFrame(tick);
        }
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
      this.camera.fov = aspect < 0.9 ? 43 : 37;
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this.renderer.setPixelRatio(
        this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, this.dynamicDprCap)
      );
      this.postFx?.resize(w, h);
    };

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(handleResize);
      this.resizeObserver.observe(this.container);
    }
    this.windowResizeHandler = handleResize;
    window.addEventListener('resize', handleResize);
  }

  public dispose(): void {
    this.disposed = true;
    this.initialized = false;
    matchAudio.stopStadiumAmbience();
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver?.disconnect();
    if (this.windowResizeHandler) {
      window.removeEventListener('resize', this.windowResizeHandler);
      this.windowResizeHandler = null;
    }

    for (const p of this.players) {
      this.scene.remove(p.rig.group);
      p.rig.dispose();
    }
    this.players = [];

    if (this.coachRig) {
      this.scene.remove(this.coachRig.rig.group);
      this.scene.remove(this.coachRig.cutsceneLight);
      this.coachRig.cutsceneLight.dispose();
      this.coachRig.rig.dispose();
    }
    if (this.referee) {
      this.scene.remove(this.referee.rig.group);
      this.referee.rig.dispose();
    }

    this.postFx?.dispose();
    this.stadiumCtrl?.dispose();
    this.pitchCtrl?.dispose();
    this.lightingCtrl?.dispose();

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

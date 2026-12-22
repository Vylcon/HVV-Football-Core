export type PositionRole = 'DM' | 'VER' | 'MID' | 'AAN';

export type MatchMode = 'outdoor' | 'futsal';

export type OutdoorFormationId = '1-2-3-2' | '1-3-2-2' | '1-2-2-3';
export type FutsalFormationId = '1-2-1' | '1-2-2' | '1-3-1';
export type FormationId = OutdoorFormationId | FutsalFormationId;

export interface PlayerAttributes {
  pace: number;
  shooting: number;
  passing: number;
  dribbling: number;
  defending: number;
  physical: number;
}

export type StatKey = keyof PlayerAttributes;

export interface AvatarStyle {
  hairStyle: 'curly' | 'short' | 'fade' | 'spiky' | 'ponytail' | 'braids';
  hairColor: string;
  skinTone: string;
  bootColor: string;
  bootSoleColor?: string;
  bootAccentColor?: string;
  gloveColor?: string;
  wristbandColor?: string;
  headbandColor?: string;
  sockStripeColor?: string;
  isGoalie?: boolean;
}

export type ShopCategory = 'boots' | 'gloves' | 'accessories';

export type AccessorySlot = 'wristband' | 'headband' | 'socks';

export interface ShopItem {
  id: string;
  name: string;
  category: ShopCategory;
  accessorySlot?: AccessorySlot;
  price: number;
  description: string;
  badge?: string;
  appliesTo: 'player' | 'goalkeeper';
  statBonuses?: Partial<Record<StatKey, number>>;
  palette: {
    primary: string;
    secondary: string;
    accent: string;
  };
}

export interface PlayerEquippedGear {
  bootsId?: string;
  glovesId?: string;
  wristbandId?: string;
  headbandId?: string;
  socksId?: string;
}

export interface ShopState {
  statBoosts: Record<string, Partial<Record<StatKey, number>>>;
  ownedItemIds: string[];
  equippedByPlayer: Record<string, PlayerEquippedGear>;
}

export interface PlayerProfile {
  id: string;
  name: string;
  number: number;
  role: PositionRole;
  ovr: number;
  attributes: PlayerAttributes;
  avatar: AvatarStyle;
  specialty: string;
}

export interface OpponentTeam {
  id: string;
  name: string;
  shortName: string;
  primaryColor: string;
  secondaryColor: string;
  gkColor: string;
  rating: number;
  style: string;
}

export interface GoalEvent {
  id: string;
  minute: number;
  team: 'home' | 'away';
  scorerId: string;
  scorerName: string;
  assistName?: string;
  speedKmh?: number;
}

export interface PlayerMatchStat {
  playerId: string;
  playerName: string;
  role: PositionRole;
  goals: number;
  assists: number;
  shots: number;
  passes: number;
  tackles: number;
  saves: number;
  rating: number;
  isCaptain: boolean;
}

export type AiDifficulty = 'easy' | 'normal' | 'hard';

export type CameraPreset = 'tele' | 'pro' | 'aerial';

export type PlayStyleMode = 'classic' | 'draw3d';

export interface DrawPreviewInfo {
  kind: 'pass' | 'shot' | 'cancel';
  powerPct: number;
  curvePct: number;
  targetName?: string;
  isLob: boolean;
}

export type TeamTactic = 'defensive' | 'balanced' | 'attacking';

export type PenaltyZone = 'left' | 'center' | 'right';

export type PenaltyShotOutcome = 'scored' | 'saved' | 'missed';

export interface PenaltyShootoutState {
  active: boolean;
  phase: 'aiming' | 'running' | 'flight' | 'result' | 'finished';
  kickTeam: 'home' | 'away';
  defendTeam: 'home' | 'away';
  round: number;
  kickIndex: number;
  homePenScore: number;
  awayPenScore: number;
  homeResults: PenaltyShotOutcome[];
  awayResults: PenaltyShotOutcome[];
  winner: 'home' | 'away' | null;
  shooterName: string;
  keeperName: string;
  lastOutcome: PenaltyShotOutcome | null;
  awaitingUserKick: boolean;
  awaitingUserDive: boolean;
  countdown: number;
}

export interface RadarEntity {
  x: number; // normalized -1..1
  z: number; // normalized -1..1
  team: 'home' | 'away' | 'ball';
  isControlled?: boolean;
  isPartner?: boolean;
}

export interface MatchHighlightToast {
  id: number;
  label: string;
  sub?: string;
  tone: 'gold' | 'emerald' | 'sky' | 'red';
}

export interface LiveScoreboardState {
  homeScore: number;
  awayScore: number;
  matchSeconds: number;
  totalMatchSeconds: number;
  half: 1 | 2;
  status: 'playing' | 'paused' | 'halftime' | 'fulltime';
  matchMode?: MatchMode;
  playStyle: PlayStyleMode;
  drawFreezeActive: boolean;
  drawFreezeReason: 'reception' | 'tackle' | 'setpiece' | 'manual' | null;
  drawLobEnabled: boolean;
  drawPreview: DrawPreviewInfo | null;
  difficulty: AiDifficulty;
  activeCaptainId: string;
  activeCaptainName: string;
  opponentName: string;
  opponentShort: string;
  opponentColor: string;
  controlledPlayerName: string;
  controlledPlayerNumber: number;
  controlledStamina: number;
  homeHasBall: boolean;
  canHeader: boolean;
  shotCharge: number;
  chargeAction: 'none' | 'shot' | 'pass' | 'through' | 'lob';
  chargeLob: boolean;
  cameraMode: CameraPreset;
  isReplay: boolean;
  isCutscene: boolean;
  coachMood: 'neutral' | 'happy' | 'sad' | 'angry' | 'point' | 'clap' | 'tactic';
  coachCallout?: string;
  commentary: string;
  homePassStreak: number;
  comboCharged: boolean;
  matchCoinsEarned: number;
  combosCompleted: number;
  tricksCompleted: number;
  highlightEvent: MatchHighlightToast | null;
  advantageTeam: 'home' | 'away' | null;
  setPiece: {
    type: 'none' | 'corner' | 'throwin' | 'goalkick' | 'gk_hold' | 'freekick';
    team: 'home' | 'away';
    awaitingPlayer: boolean;
  };
  radarEntities: RadarEntity[];
  homePossessionPct: number;
  homeShots: number;
  homeShotsOnTarget: number;
  homePasses: number;
  homeTackles: number;
  awayShots: number;
  awayShotsOnTarget: number;
  awayPasses: number;
  awayTackles: number;
  goalBanner: GoalEvent | null;
  goalEvents: GoalEvent[];
  playerStats: PlayerMatchStat[];
  homeTactic: TeamTactic;
  awayTactic: TeamTactic;
  isIntro: boolean;
  introSecondsLeft: number;
  penaltyShootout: PenaltyShootoutState | null;
  motmPlayer?: PlayerMatchStat | null;
  pendingRestartKind?: 'corner' | 'goalkick' | 'throwin' | null;
  pendingRestartTeam?: 'home' | 'away' | null;
  lastShotSpeedKmh?: number;
  multiplayerRole?: MultiplayerRole | null;
  multiplayerMode?: MultiplayerMode | null;
  awayControlledName?: string;
  awayCaptainName?: string;
  mpPhase?: 'waiting_players' | 'countdown' | 'ready';
  mpCountdownSeconds?: number;
  mpHostLoaded?: boolean;
  mpGuestLoaded?: boolean;
  kickoffTeam?: 'home' | 'away';
  kickoffAwaitingTouch?: boolean;
}

export type MultiplayerRole = 'host' | 'guest';

export type MultiplayerMode = '1v1' | 'coop';

export interface MultiplayerParticipant {
  captainId: string;
  captainName: string;
  formation: FormationId;
  starterIds: string[];
  ready: boolean;
  connected: boolean;
  loaded?: boolean;
}

export interface MultiplayerRoomState {
  roomCode: string;
  status: 'waiting' | 'ready' | 'playing' | 'finished';
  mode: MultiplayerMode;
  matchMode?: MatchMode;
  difficulty?: AiDifficulty;
  opponentId?: string;
  durationSeconds: number;
  transport: 'ws' | 'webrtc';
  host: MultiplayerParticipant;
  guest: MultiplayerParticipant | null;
}

export interface MultiplayerInputPayload {
  mx: number;
  mz: number;
  sp: boolean;
}

export interface MultiplayerActionPayload {
  kind:
    | 'start_charge'
    | 'set_lob'
    | 'release_charge'
    | 'tackle'
    | 'skill_trick'
    | 'set_tactic'
    | 'penalty_kick'
    | 'penalty_dive';
  action?: 'shot' | 'pass' | 'through' | 'lob';
  lob?: boolean;
  tactic?: TeamTactic;
  penZone?: PenaltyZone;
  penPower?: number;
}

export interface MultiplayerSnapshotPlayer {
  x: number;
  z: number;
  vx: number;
  vz: number;
  f: number;
  st: number;
}

export interface MultiplayerSnapshot {
  seq: number;
  st: 'playing' | 'paused' | 'halftime' | 'fulltime';
  mm?: MatchMode;
  h: 1 | 2;
  sec: number;
  hs: number;
  as: number;
  hc: number; // home controlled idx
  ac: number; // away (1v1) or guest coop partner (coop) controlled idx
  pc: number; // guest pass candidate idx (-1 if none)
  gk: number; // gkHolder idx (-1 if none)
  spT: 'none' | 'corner' | 'throwin' | 'goalkick' | 'freekick';
  spTeam: 'home' | 'away';
  advTeam?: 'home' | 'away' | null;
  ltTeam: 'home' | 'away';
  grt: number; // goalResetTimer
  rc: boolean; // remote guest charge active
  rcl: boolean; // remote guest charge lob
  rcp: number; // remote guest charge level
  hps?: number; // shared homePassStreak (0..3)
  cc?: boolean; // shared comboCharged
  aps?: number; // awayPassStreak (0..3 in 1v1)
  acc?: boolean; // awayComboCharged (1v1)
  mc?: number; // shared matchCoinsEarned
  cm: 'neutral' | 'happy' | 'sad' | 'angry' | 'point' | 'clap' | 'tactic';
  ccText?: string; // active Trainer Marniq speech bubble callout
  cx?: number; // Trainer Marniq X position inside technical area
  com: string;
  hp: number; // home poss pct
  bx: number;
  by: number;
  bz: number;
  bvx: number;
  bvy: number;
  bvz: number;
  bqx: number;
  bqy: number;
  bqz: number;
  bqw: number;
  ht?: TeamTactic;
  at?: TeamTactic;
  intr?: number;
  prK?: 'corner' | 'goalkick' | 'throwin' | null;
  prT?: 'home' | 'away';
  lss?: number;
  csa?: { ax: number; az: number; ch: number; lb: boolean; t: 'corner' | 'freekick' } | null;
  pen?: PenaltyShootoutState | null;
  mpPhase?: 'waiting_players' | 'countdown' | 'ready';
  mpCd?: number;
  mpHL?: boolean;
  mpGL?: boolean;
  koT?: 'home' | 'away';
  koW?: boolean;
  pl: MultiplayerSnapshotPlayer[];
}

export interface MultiplayerMatchEvent {
  type:
    | 'goal'
    | 'kick'
    | 'post'
    | 'catch'
    | 'whistle'
    | 'action'
    | 'pause'
    | 'resume_half'
    | 'skip_cutscene'
    | 'skip_intro'
    | 'start_penalties'
    | 'highlight'
    | 'client_ready';
  team?: 'home' | 'away';
  scorerId?: string;
  scorerName?: string;
  assistName?: string;
  speedKmh?: number;
  minute?: number;
  power?: number;
  isLong?: boolean;
  playerIdx?: number;
  anim?: string;
  paused?: boolean;
  label?: string;
  sub?: string;
  tone?: 'gold' | 'emerald' | 'sky' | 'red';
  targetTeam?: 'home' | 'away';
}

export type TournamentStage = 'r16' | 'quarterfinal' | 'semifinal' | 'final';

export interface TournamentMatch {
  id: string;
  roundLabel: string;
  stage: TournamentStage;
  recommendedOvr?: number;
  homeTeamId: string | null;
  awayTeamId: string | null;
  homeScore: number | null;
  awayScore: number | null;
  played: boolean;
  winnerId?: string | null;
}

export interface GroupStandingRow {
  teamId: string;
  teamName: string;
  shortName: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  points: number;
}

export interface TournamentState {
  id: string;
  name: string;
  season: string;
  participantIds: string[];
  knockoutMatches: TournamentMatch[];
  championId: string | null;
  eliminatedAtRound?: TournamentStage | null;
  cupsWon: number;
  status: 'active' | 'eliminated' | 'finished';
}

export interface LeaderboardEntry {
  id: string;
  authorUid: string;
  displayName: string;
  captainId: string;
  captainName: string;
  opponentName: string;
  homeScore: number;
  awayScore: number;
  matchDurationSeconds: number;
  mode: 'friendly' | 'tournament';
  tournamentStage: string;
  mvpPlayerName: string;
  pointsEarned: number;
  possessionPct: number;
  shots: number;
  passesCompleted: number;
  isPublic: boolean;
  createdAtMs: number;
  pendingSync?: boolean;
}

export interface PlayerSeasonStat {
  playerId: string;
  playerName: string;
  teamCode: 'HVV_U12';
  goals: number;
  assists: number;
  matchesPlayed: number;
  wins: number;
  cleanSheets: number;
  captainAppearances: number;
  mvpAwards: number;
  mvpPoints: number;
}

export interface CaptainLeaderboardStat {
  playerId: string;
  playerName: string;
  teamCode: 'HVV_U12';
  captainPoints: number;
  bestMatchPoints: number;
  captainMatches: number;
  captainWins: number;
  captainDraws: number;
  goalsScored: number;
  goalsConceded: number;
  cleanSheets: number;
  lastOpponent: string;
}

export type ChallengeStatus =
  | 'pending'
  | 'accepted'
  | 'finished'
  | 'declined'
  | 'cancelled'
  | 'expired';

export interface CaptainChallenge {
  id: string;
  fromCaptainId: string;
  fromCaptainName: string;
  toCaptainId: string;
  toCaptainName: string;
  senderToken: string;
  receiverToken?: string;
  status: ChallengeStatus;
  roomCode: string;
  mpMode: MultiplayerMode;
  matchMode: MatchMode;
  difficulty: AiDifficulty;
  opponentId: string;
  durationSeconds: number;
  hostScore?: number;
  awayScore?: number;
  winnerCaptainId?: string;
  isPublic: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CaptainDuelRecord {
  wins: number;
  draws: number;
  losses: number;
  played: number;
}

export type PresenceStatus = 'online' | 'in_match' | 'offline';

export interface CaptainPresenceEntry {
  playerId: string;
  playerName: string;
  teamCode: 'HVV_U12';
  sessionToken: string;
  isOnline: boolean;
  inMatch: boolean;
  lastSeenAtMs: number;
}

export type AppTab = 'menu' | 'cards' | 'shop' | 'tournament' | 'leaderboard';

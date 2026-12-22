import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Award,
  Camera,
  Coins,
  Maximize2,
  Mic,
  MicOff,
  Pause,
  Pencil,
  Play,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { matchAudio } from '../audio/matchAudio';
import { HOUTHALEN_CLUB } from '../data/houthalenSquad';
import { AwayMultiplayerLineup, MatchEngine3D } from '../engine/MatchEngine3D';
import { AI_DIFFICULTY_CONFIGS, calculateMatchCoins } from '../services/coinsService';
import { multiplayerSession } from '../services/multiplayerService';
import {
  AiDifficulty,
  FormationId,
  LiveScoreboardState,
  MatchMode,
  MultiplayerMatchEvent,
  MultiplayerMode,
  MultiplayerRole,
  MultiplayerSnapshot,
  OpponentTeam,
  PenaltyZone,
  PlayStyleMode,
  PlayerProfile,
  TeamTactic,
} from '../types/game';
import { ClubCrest } from './ClubCrest';

interface MatchViewProps {
  squad: PlayerProfile[];
  starterIds: string[];
  formation: FormationId;
  captainId: string;
  opponent: OpponentTeam;
  matchDurationSeconds: number;
  difficulty?: AiDifficulty;
  matchMode?: MatchMode;
  mode: 'friendly' | 'tournament';
  playStyle?: PlayStyleMode;
  stageLabel: string;
  multiplayerRole?: MultiplayerRole | null;
  multiplayerMode?: MultiplayerMode | null;
  coopPartnerId?: string | null;
  awayLineup?: AwayMultiplayerLineup | null;
  roomCode?: string | null;
  onUpdateLineup: (starterIds: string[], captainId: string) => void;
  onFinishMatch: (finalState: LiveScoreboardState) => void;
  onExitMatch: () => void;
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const MatchView: React.FC<MatchViewProps> = ({
  squad,
  starterIds,
  formation,
  captainId,
  opponent,
  matchDurationSeconds,
  difficulty = 'normal',
  matchMode = 'outdoor',
  mode,
  playStyle = 'classic',
  stageLabel,
  multiplayerRole = null,
  multiplayerMode = null,
  coopPartnerId = null,
  awayLineup = null,
  roomCode = null,
  onUpdateLineup,
  onFinishMatch,
  onExitMatch,
}) => {
  const effectivePlayStyle: PlayStyleMode = multiplayerRole ? 'classic' : playStyle;
  const rootContainerRef = useRef<HTMLDivElement | null>(null);
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<MatchEngine3D | null>(null);
  const keysHeldRef = useRef<Set<string>>(new Set());
  const joystickBaseRef = useRef<HTMLDivElement | null>(null);
  const joystickPointerIdRef = useRef<number | null>(null);
  const drawPointerIdRef = useRef<number | null>(null);
  const actionSwipeRef = useRef<{
    action: 'shot' | 'pass' | 'through' | 'lob';
    pointerId: number;
    startY: number;
  } | null>(null);

  const [joyOffset, setJoyOffset] = useState({ x: 0, y: 0 });
  const [chargingBtn, setChargingBtn] = useState<'none' | 'shot' | 'pass' | 'through' | 'lob'>('none');
  const [swipeLobActive, setSwipeLobActive] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [loadingReady, setLoadingReady] = useState(false);
  const [loadingProgress, setLoadingProgress] = useState(6);
  const [loadingLabel, setLoadingLabel] = useState(
    matchMode === 'futsal' ? 'Sporthal Houthalen voorbereiden...' : 'Mijnstadion voorbereiden...'
  );
  const [muted, setMuted] = useState(matchAudio.isMuted());
  const [voiceOn, setVoiceOn] = useState(matchAudio.isVoiceEnabled());
  const [showTouchControls, setShowTouchControls] = useState(() => {
    if (typeof window === 'undefined') return false;
    const coarse = window.matchMedia?.('(pointer: coarse)').matches;
    return Boolean(coarse || 'ontouchstart' in window || navigator.maxTouchPoints > 0);
  });

  const [selectedSubOut, setSelectedSubOut] = useState<string | null>(null);
  const [savedConfirmed, setSavedConfirmed] = useState(false);
  const [isPortraitView, setIsPortraitView] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.innerHeight > window.innerWidth;
  });
  const [awaitingKickoff, setAwaitingKickoff] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.innerHeight > window.innerWidth;
  });
  const [fullscreenFeedback, setFullscreenFeedback] = useState<string | null>(null);
  const pausedByPortraitRef = useRef<boolean>(false);
  const moveStateRef = useRef<{ mx: number; mz: number }>({ mx: 0, mz: 0 });
  const sprintStateRef = useRef<boolean>(false);
  const lastInputSentRef = useRef<number>(0);
  const pendingInputFlushTimerRef = useRef<number | null>(null);

  const sendMoveInput = (mx: number, mz: number) => {
    const prev = moveStateRef.current;
    moveStateRef.current = { mx, mz };
    engineRef.current?.setMoveInput(mx, mz);
    if (multiplayerRole === 'guest') {
      const now = performance.now();
      const stopped = mx === 0 && mz === 0 && (prev.mx !== 0 || prev.mz !== 0);
      const changed = Math.abs(mx - prev.mx) > 0.04 || Math.abs(mz - prev.mz) > 0.04;
      const elapsed = now - lastInputSentRef.current;
      if (stopped || (changed && elapsed >= 28) || elapsed >= 85) {
        if (pendingInputFlushTimerRef.current !== null) {
          window.clearTimeout(pendingInputFlushTimerRef.current);
          pendingInputFlushTimerRef.current = null;
        }
        lastInputSentRef.current = now;
        multiplayerSession.sendInput({ mx, mz, sp: sprintStateRef.current });
      } else if (changed && pendingInputFlushTimerRef.current === null) {
        const waitMs = Math.max(8, 28 - elapsed);
        pendingInputFlushTimerRef.current = window.setTimeout(() => {
          pendingInputFlushTimerRef.current = null;
          lastInputSentRef.current = performance.now();
          multiplayerSession.sendInput({
            mx: moveStateRef.current.mx,
            mz: moveStateRef.current.mz,
            sp: sprintStateRef.current,
          });
        }, waitMs);
      }
    }
  };

  const sendSprint = (sprinting: boolean) => {
    const changed = sprintStateRef.current !== sprinting;
    sprintStateRef.current = sprinting;
    engineRef.current?.setSprint(sprinting);
    if (multiplayerRole === 'guest' && changed) {
      if (pendingInputFlushTimerRef.current !== null) {
        window.clearTimeout(pendingInputFlushTimerRef.current);
        pendingInputFlushTimerRef.current = null;
      }
      lastInputSentRef.current = performance.now();
      multiplayerSession.sendInput({
        mx: moveStateRef.current.mx,
        mz: moveStateRef.current.mz,
        sp: sprinting,
      });
    }
  };

  const triggerStartCharge = (action: 'shot' | 'pass' | 'through' | 'lob', isLob = false) => {
    engineRef.current?.startActionCharge(action, isLob);
    if (multiplayerRole === 'guest') {
      multiplayerSession.sendAction({ kind: 'start_charge', action, lob: isLob });
    }
  };

  const triggerSetChargeLob = (isLob: boolean) => {
    engineRef.current?.setChargeLob(isLob);
    if (multiplayerRole === 'guest') {
      multiplayerSession.sendAction({ kind: 'set_lob', lob: isLob });
    }
  };

  const triggerReleaseCharge = (action?: 'shot' | 'pass' | 'through' | 'lob') => {
    engineRef.current?.releaseActionCharge(action);
    if (multiplayerRole === 'guest') {
      multiplayerSession.sendAction({ kind: 'release_charge', action });
    }
  };

  const triggerTackleAction = () => {
    engineRef.current?.triggerTackle();
    if (multiplayerRole === 'guest') {
      multiplayerSession.sendAction({ kind: 'tackle' });
    }
  };

  const triggerSkillTrickAction = () => {
    engineRef.current?.triggerSkillTrick();
    if (multiplayerRole === 'guest') {
      multiplayerSession.sendAction({ kind: 'skill_trick' });
    }
  };

  const handleSelectTactic = (tactic: TeamTactic) => {
    matchAudio.unlock();
    matchAudio.playUiSelect();
    engineRef.current?.setTactic(tactic);
    if (multiplayerRole === 'guest') {
      multiplayerSession.sendAction({ kind: 'set_tactic', tactic });
    }
  };

  const handlePenaltyKick = (zone: PenaltyZone) => {
    matchAudio.unlock();
    engineRef.current?.submitPenaltyKick(zone, 0.78);
    if (multiplayerRole === 'guest') {
      multiplayerSession.sendAction({ kind: 'penalty_kick', penZone: zone, penPower: 0.78 });
    }
  };

  const handlePenaltyDive = (zone: PenaltyZone) => {
    matchAudio.unlock();
    engineRef.current?.submitPenaltyDive(zone);
    if (multiplayerRole === 'guest') {
      multiplayerSession.sendAction({ kind: 'penalty_dive', penZone: zone });
    }
  };

  const handleStartPenalties = () => {
    matchAudio.unlock();
    matchAudio.playUiSelect();
    engineRef.current?.startPenaltyShootout();
  };

  const captainProfile = squad.find((p) => p.id === captainId) || squad[0];

  const [scoreboard, setScoreboard] = useState<LiveScoreboardState>({
    homeScore: 0,
    awayScore: 0,
    matchSeconds: 0,
    totalMatchSeconds: matchDurationSeconds,
    half: 1,
    status: isPortraitView ? 'paused' : 'playing',
    activeCaptainId: captainId,
    activeCaptainName: captainProfile.name,
    opponentName: opponent.name,
    opponentShort: opponent.shortName,
    opponentColor: opponent.primaryColor,
    controlledPlayerName: captainProfile.name,
    controlledPlayerNumber: captainProfile.number,
    controlledStamina: 100,
    homeHasBall: multiplayerRole !== 'guest' || multiplayerMode === 'coop',
    canHeader: false,
    shotCharge: 0,
    chargeAction: 'none',
    chargeLob: false,
    cameraMode: 'tele',
    isReplay: false,
    isCutscene: false,
    coachMood: 'neutral',
    setPiece: { type: 'none', team: 'home', awaitingPlayer: false },
    advantageTeam: null,
    commentary:
      matchMode === 'futsal'
        ? 'Aftrap in Sporthal Houthalen · 5 tegen 5 met boarding op het parket!'
        : 'Aftrap in het Mijnstadion · Houthalen VV U12 aan de bal!',
    radarEntities: [],
    homePossessionPct: 50,
    homeShots: 0,
    homeShotsOnTarget: 0,
    homePasses: 0,
    homeTackles: 0,
    awayShots: 0,
    awayShotsOnTarget: 0,
    awayPasses: 0,
    awayTackles: 0,
    goalBanner: null,
    goalEvents: [],
    playerStats: [],
    difficulty,
    homePassStreak: 0,
    comboCharged: false,
    matchCoinsEarned: 0,
    combosCompleted: 0,
    tricksCompleted: 0,
    highlightEvent: null,
    homeTactic: 'balanced',
    awayTactic: 'balanced',
    isIntro: true,
    introSecondsLeft: 5,
    penaltyShootout: null,
    motmPlayer: null,
    pendingRestartKind: null,
    pendingRestartTeam: null,
    lastShotSpeedKmh: undefined,
    playStyle: effectivePlayStyle,
    drawFreezeActive: false,
    drawFreezeReason: null,
    drawLobEnabled: false,
    drawPreview: null,
  });

  const isCutsceneActive = Boolean(
    scoreboard.isCutscene || scoreboard.goalBanner || scoreboard.isReplay
  );
  const isDraw3dMode = scoreboard.playStyle === 'draw3d';
  const isDrawFreezeActive = isDraw3dMode && Boolean(scoreboard.drawFreezeActive);
  const isCutsceneActiveRef = useRef(false);
  isCutsceneActiveRef.current = isCutsceneActive;
  const isIntroActiveRef = useRef(false);
  isIntroActiveRef.current = Boolean(scoreboard.isIntro);
  const isDraw3dRef = useRef(false);
  isDraw3dRef.current = isDraw3dMode;
  const isDrawFreezeRef = useRef(false);
  isDrawFreezeRef.current = isDrawFreezeActive;
  const homeHasBallRef = useRef(false);
  homeHasBallRef.current = scoreboard.homeHasBall;
  const loadingReadyRef = useRef(false);
  loadingReadyRef.current = loadingReady;
  const awaitingKickoffRef = useRef(false);
  awaitingKickoffRef.current = awaitingKickoff;
  const isPortraitViewRef = useRef(false);
  isPortraitViewRef.current = isPortraitView;
  const scoreboardStatusRef = useRef(scoreboard.status);
  scoreboardStatusRef.current = scoreboard.status;
  const penaltyStateRef = useRef(scoreboard.penaltyShootout);
  penaltyStateRef.current = scoreboard.penaltyShootout;

  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    let cancelled = false;
    let guestSyncInterval: number | null = null;
    let guestFallbackTimer: number | null = null;
    let pendingSnapshot: MultiplayerSnapshot | null = null;
    const pendingEvents: MultiplayerMatchEvent[] = [];

    const initialPortrait = window.innerHeight > window.innerWidth;
    if (initialPortrait) {
      pausedByPortraitRef.current = true;
      setAwaitingKickoff(true);
    }

    const starters = starterIds
      .map((id) => squad.find((p) => p.id === id))
      .filter((p): p is PlayerProfile => Boolean(p));

    const engine = new MatchEngine3D({
      container: mountEl,
      starters,
      formation,
      captainId,
      opponent,
      totalMatchSeconds: matchDurationSeconds,
      difficulty,
      matchMode,
      playStyle: effectivePlayStyle,
      startPaused: multiplayerRole === 'guest' ? false : initialPortrait,
      multiplayerRole,
      multiplayerMode,
      coopPartnerId,
      awayLineup,
      onScoreboardUpdate: (next) => setScoreboard(next),
      onSendSnapshot: (snap) => multiplayerSession.sendSnapshot(snap),
      onSendEvent: (evt) => multiplayerSession.sendEvent(evt),
      onContextLost: () => setContextLost(true),
      onContextRestored: () => setContextLost(false),
    });
    engineRef.current = engine;

    if (multiplayerRole) {
      multiplayerSession.setCallbacks({
        onRemoteInput: (inp) => engine.setRemoteInput(inp),
        onRemoteAction: (act) => engine.handleRemoteAction(act),
        onRemoteSnapshot: (snap) => {
          if (!engine.isInitialized()) {
            pendingSnapshot = snap;
            return;
          }
          engine.applyMultiplayerSnapshot(snap);
          if (multiplayerRole === 'guest' && !cancelled) {
            multiplayerSession.sendClientReady();
            setLoadingProgress(100);
            setLoadingReady(true);
            if (guestSyncInterval !== null) {
              window.clearInterval(guestSyncInterval);
              guestSyncInterval = null;
            }
            if (guestFallbackTimer !== null) {
              window.clearTimeout(guestFallbackTimer);
              guestFallbackTimer = null;
            }
          }
        },
        onRemoteEvent: (evt) => {
          if (!engine.isInitialized()) {
            if (pendingEvents.length < 16) pendingEvents.push(evt);
            return;
          }
          engine.handleRemoteEvent(evt);
        },
        onSyncRequested: () => engine.emitMultiplayerSnapshotNow(),
        onRoomClosed: () => onExitMatch(),
      });
      if (multiplayerRole === 'guest') {
        multiplayerSession.requestSync();
      }
    }

    engine
      .initialize((pct, label) => {
        if (cancelled) return;
        setLoadingProgress(pct);
        setLoadingLabel(label);
      })
      .then((ok) => {
        if (cancelled || !ok) return;

        if (pendingSnapshot) {
          engine.applyMultiplayerSnapshot(pendingSnapshot);
          pendingSnapshot = null;
        }
        while (pendingEvents.length > 0) {
          const ev = pendingEvents.shift();
          if (ev) engine.handleRemoteEvent(ev);
        }

        if (multiplayerRole === 'host') {
          engine.markHostLoaded();
          multiplayerSession.sendClientReady();
          engine.emitMultiplayerSnapshotNow();
          setLoadingReady(true);
        } else if (multiplayerRole === 'guest') {
          multiplayerSession.requestSync();
          if (engine.hasGuestSync()) {
            multiplayerSession.sendClientReady();
            setLoadingReady(true);
          } else {
            setLoadingProgress(96);
            setLoadingLabel(
              multiplayerMode === 'coop'
                ? 'Live Co-Op wedstrijd synchroniseren met host...'
                : 'Live 1v1 wedstrijd synchroniseren met host...'
            );
            guestSyncInterval = window.setInterval(() => {
              if (cancelled) return;
              if (engine.hasGuestSync()) {
                if (guestSyncInterval !== null) {
                  window.clearInterval(guestSyncInterval);
                  guestSyncInterval = null;
                }
                if (guestFallbackTimer !== null) {
                  window.clearTimeout(guestFallbackTimer);
                  guestFallbackTimer = null;
                }
                multiplayerSession.sendClientReady();
                setLoadingProgress(100);
                setLoadingReady(true);
              } else {
                multiplayerSession.requestSync();
              }
            }, 420);
            guestFallbackTimer = window.setTimeout(() => {
              if (!cancelled && !engine.hasGuestSync()) {
                setLoadingLabel('Nog even wachten op synchronisatie met de host...');
              }
            }, 4200);
          }
        } else {
          setLoadingReady(true);
          if (!initialPortrait) engine.armIntro();
        }
      });

    const unlockOnGesture = () => {
      if (!matchAudio.isAudioRunning()) {
        matchAudio.unlock();
        matchAudio.prewarmCommentary();
      }
    };
    window.addEventListener('pointerdown', unlockOnGesture, { passive: true });
    window.addEventListener('keydown', unlockOnGesture, { passive: true });

    const orientationApi = screen?.orientation as unknown as {
      lock?: (mode: string) => Promise<void>;
      unlock?: () => void;
    };
    orientationApi?.lock?.('landscape').catch(() => {});

    return () => {
      cancelled = true;
      if (guestSyncInterval !== null) window.clearInterval(guestSyncInterval);
      if (guestFallbackTimer !== null) window.clearTimeout(guestFallbackTimer);
      if (pendingInputFlushTimerRef.current !== null) {
        window.clearTimeout(pendingInputFlushTimerRef.current);
        pendingInputFlushTimerRef.current = null;
      }
      window.removeEventListener('pointerdown', unlockOnGesture);
      window.removeEventListener('keydown', unlockOnGesture);
      orientationApi?.unlock?.();
      if (multiplayerRole) {
        multiplayerSession.setCallbacks({});
      }
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Retry guest ready signal until host acknowledges and starts countdown
  useEffect(() => {
    if (
      multiplayerRole !== 'guest' ||
      !loadingReady ||
      scoreboard.mpPhase !== 'waiting_players' ||
      scoreboard.mpGuestLoaded
    ) {
      return;
    }
    multiplayerSession.sendClientReady();
    const id = window.setInterval(() => {
      multiplayerSession.sendClientReady();
    }, 700);
    return () => window.clearInterval(id);
  }, [multiplayerRole, loadingReady, scoreboard.mpPhase, scoreboard.mpGuestLoaded]);

  // Block native mobile long-press magnifying glass (iOS loupe) on canvas, pitch, and hold-buttons
  useEffect(() => {
    const root = rootContainerRef.current;
    if (!root) return;

    const onTouchStart = (e: TouchEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('.touch-scroll-zone')) return;
      const isHoldGameControl = Boolean(target?.closest('[data-game-hold="true"]'));
      const isClickableButton = Boolean(target?.closest('button, a, input, textarea'));
      if (isHoldGameControl || !isClickableButton) {
        e.preventDefault();
        window.getSelection?.()?.removeAllRanges?.();
      }
      if (!matchAudio.isAudioRunning()) {
        matchAudio.unlock();
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('.touch-scroll-zone')) return;
      e.preventDefault();
    };

    const onSelectStart = (e: Event) => e.preventDefault();
    const onContextMenu = (e: Event) => e.preventDefault();

    root.addEventListener('touchstart', onTouchStart, { passive: false });
    root.addEventListener('touchmove', onTouchMove, { passive: false });
    root.addEventListener('selectstart', onSelectStart);
    root.addEventListener('contextmenu', onContextMenu);
    return () => {
      root.removeEventListener('touchstart', onTouchStart);
      root.removeEventListener('touchmove', onTouchMove);
      root.removeEventListener('selectstart', onSelectStart);
      root.removeEventListener('contextmenu', onContextMenu);
    };
  }, []);

  useEffect(() => {
    const checkOrientation = () => {
      const portrait = window.innerHeight > window.innerWidth;
      setIsPortraitView(portrait);
      const eng = engineRef.current;
      if (!eng) return;
      if (portrait) {
        if (!pausedByPortraitRef.current) {
          pausedByPortraitRef.current = true;
          if (multiplayerRole !== 'guest') eng.setPaused(true);
          setAwaitingKickoff(true);
        }
      } else {
        setFullscreenFeedback(null);
        if (pausedByPortraitRef.current) {
          pausedByPortraitRef.current = false;
          if (multiplayerRole !== 'guest') setAwaitingKickoff(true);
          else setAwaitingKickoff(false);
        }
      }
    };
    checkOrientation();
    window.addEventListener('resize', checkOrientation);
    window.addEventListener('orientationchange', checkOrientation);
    return () => {
      window.removeEventListener('resize', checkOrientation);
      window.removeEventListener('orientationchange', checkOrientation);
    };
  }, [multiplayerRole]);

  const handleStartFromReady = () => {
    matchAudio.unlock();
    matchAudio.prewarmCommentary();
    setAwaitingKickoff(false);
    pausedByPortraitRef.current = false;
    if (multiplayerRole !== 'guest') {
      engineRef.current?.setPaused(false);
    }
    engineRef.current?.armIntro();
  };

  const handleRequestLandscapeFullscreen = async () => {
    matchAudio.unlock();
    setFullscreenFeedback(null);

    const targets = [rootContainerRef.current, document.documentElement].filter(
      (el): el is HTMLElement => Boolean(el)
    );
    let enteredFs = false;

    for (const el of targets) {
      const anyEl = el as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };
      try {
        if (anyEl.requestFullscreen) {
          await anyEl.requestFullscreen();
          enteredFs = true;
          break;
        }
        if (anyEl.webkitRequestFullscreen) {
          await anyEl.webkitRequestFullscreen();
          enteredFs = true;
          break;
        }
      } catch {
        // try next target
      }
    }

    const orientationApi = screen?.orientation as unknown as {
      lock?: (mode: string) => Promise<void>;
    };
    let lockedLandscape = false;
    if (orientationApi?.lock) {
      try {
        await orientationApi.lock('landscape-primary');
        lockedLandscape = true;
      } catch {
        try {
          await orientationApi.lock('landscape');
          lockedLandscape = true;
        } catch {
          lockedLandscape = false;
        }
      }
    }

    window.setTimeout(() => {
      const stillPortrait = window.innerHeight > window.innerWidth;
      if (stillPortrait) {
        if (enteredFs && !lockedLandscape) {
          setFullscreenFeedback(
            'Volledig scherm geactiveerd, maar je browser blokkeert automatisch draaien. Draai je toestel een kwartslag!'
          );
        } else {
          setFullscreenFeedback(
            'Automatisch draaien wordt geblokkeerd door deze browser (bijv. iPhone/Safari). Draai je scherm handmatig horizontaal en check je rotatievergrendeling.'
          );
        }
      }
    }, 280);
  };

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const starters = starterIds
      .map((id) => squad.find((p) => p.id === id))
      .filter((p): p is PlayerProfile => Boolean(p));
    engine.updateLineupAndCaptain(starters, formation, captainId);
  }, [starterIds, captainId, formation, squad]);

  useEffect(() => {
    const syncKeys = () => {
      const held = keysHeldRef.current;
      let kx = 0;
      let kz = 0;
      if (held.has('KeyA') || held.has('ArrowLeft')) kx -= 1;
      if (held.has('KeyD') || held.has('ArrowRight')) kx += 1;
      if (held.has('KeyW') || held.has('ArrowUp')) kz -= 1;
      if (held.has('KeyS') || held.has('ArrowDown')) kz += 1;
      sendMoveInput(kx, kz);
      sendSprint(held.has('ShiftLeft') || held.has('ShiftRight'));
    };

    const isLobKeyHeld = () => keysHeldRef.current.has('KeyQ') || keysHeldRef.current.has('KeyU');

    const onKeyDown = (e: KeyboardEvent) => {
      matchAudio.unlock();
      if (e.repeat) return;
      if (
        awaitingKickoffRef.current &&
        !isPortraitViewRef.current &&
        (e.code === 'Space' || e.code === 'Enter')
      ) {
        e.preventDefault();
        handleStartFromReady();
        return;
      }
      if (loadingReadyRef.current && !awaitingKickoffRef.current && isIntroActiveRef.current) {
        if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Escape') {
          e.preventDefault();
          engineRef.current?.skipIntro();
          return;
        }
      }
      if (isCutsceneActiveRef.current) {
        if (
          e.code === 'Space' ||
          e.code === 'Enter' ||
          e.code === 'NumpadEnter' ||
          e.code === 'Escape'
        ) {
          e.preventDefault();
          engineRef.current?.skipGoalCutscene();
          return;
        }
      }
      const pen = penaltyStateRef.current;
      if (pen?.active && pen.phase === 'aiming') {
        const zone: PenaltyZone | null =
          e.code === 'KeyA' || e.code === 'ArrowLeft'
            ? 'left'
            : e.code === 'KeyW' || e.code === 'ArrowUp'
              ? 'center'
              : e.code === 'KeyD' || e.code === 'ArrowRight'
                ? 'right'
                : null;
        if (zone) {
          e.preventDefault();
          if (pen.awaitingUserKick) handlePenaltyKick(zone);
          else if (pen.awaitingUserDive) handlePenaltyDive(zone);
          return;
        }
      }
      if (e.code === 'Escape') {
        if (awaitingKickoffRef.current) return;
        engineRef.current?.setPaused(scoreboardStatusRef.current === 'playing');
        return;
      }
      if (e.code === 'Digit1') {
        handleSelectTactic('defensive');
        return;
      } else if (e.code === 'Digit2') {
        handleSelectTactic('balanced');
        return;
      } else if (e.code === 'Digit3') {
        handleSelectTactic('attacking');
        return;
      }
      keysHeldRef.current.add(e.code);
      syncKeys();
      if (isDraw3dRef.current) {
        if (e.code === 'Space') {
          e.preventDefault();
          if (isDrawFreezeRef.current) {
            engineRef.current?.continueDribbling();
          } else if (homeHasBallRef.current) {
            engineRef.current?.enterDrawFreeze('manual');
          } else {
            triggerTackleAction();
          }
        } else if (e.code === 'KeyL') {
          engineRef.current?.toggleDrawLob();
        } else if (e.code === 'KeyQ' || e.code === 'Tab') {
          e.preventDefault();
          engineRef.current?.switchToNearestDefender();
        } else if (e.code === 'KeyE' || e.code === 'KeyT' || e.code === 'KeyJ') {
          triggerTackleAction();
        } else if (e.code === 'KeyR' || e.code === 'KeyF') {
          triggerSkillTrickAction();
        }
        return;
      }
      if (e.code === 'KeyJ' || e.code === 'KeyK') {
        triggerStartCharge('pass', isLobKeyHeld());
      } else if (e.code === 'KeyL') {
        triggerStartCharge('through', isLobKeyHeld());
      } else if (e.code === 'KeyQ' || e.code === 'KeyU') {
        const curCharge = engineRef.current?.getActiveChargeType() || 'none';
        if (curCharge !== 'none') {
          triggerSetChargeLob(true);
        } else {
          triggerStartCharge('lob', true);
        }
      } else if (e.code === 'KeyE' || e.code === 'KeyT') {
        triggerTackleAction();
      } else if (e.code === 'KeyR' || e.code === 'KeyF') {
        triggerSkillTrickAction();
      } else if (e.code === 'Space') {
        e.preventDefault();
        triggerStartCharge('shot', isLobKeyHeld());
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysHeldRef.current.delete(e.code);
      syncKeys();
      if (isDraw3dRef.current) return;
      if (e.code === 'KeyJ' || e.code === 'KeyK') {
        triggerReleaseCharge('pass');
      } else if (e.code === 'KeyL') {
        triggerReleaseCharge('through');
      } else if (e.code === 'KeyQ' || e.code === 'KeyU') {
        const curCharge = engineRef.current?.getActiveChargeType() || 'none';
        if (curCharge === 'lob') {
          triggerReleaseCharge('lob');
        } else {
          triggerSetChargeLob(isLobKeyHeld());
        }
      } else if (e.code === 'Space') {
        triggerReleaseCharge('shot');
      }
    };

    const clearHeldInputs = () => {
      if (keysHeldRef.current.size > 0) {
        keysHeldRef.current.clear();
      }
      sendMoveInput(0, 0);
      sendSprint(false);
      triggerReleaseCharge();
    };

    const onVisibility = () => {
      if (document.hidden) clearHeldInputs();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearHeldInputs);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearHeldInputs);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [multiplayerRole, multiplayerMode]);

  // Standard Gamepad API support (Xbox / PlayStation / Nintendo) like FIFAcher
  useEffect(() => {
    let raf = 0;
    let prevBtns: boolean[] = [];
    let prevHadAxis = false;
    let prevSprintBtn = false;

    const pollGamepad = () => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const gp = Array.from(pads).find((p) => p && p.connected);
      if (gp && engineRef.current) {
        const ax = Math.abs(gp.axes[0] || 0) > 0.16 ? gp.axes[0] : 0;
        const az = Math.abs(gp.axes[1] || 0) > 0.16 ? gp.axes[1] : 0;
        if (ax !== 0 || az !== 0) {
          prevHadAxis = true;
          sendMoveInput(ax, az);
        } else if (prevHadAxis) {
          prevHadAxis = false;
          sendMoveInput(0, 0);
        }
        const sprintBtn = Boolean(gp.buttons[5]?.pressed || gp.buttons[7]?.pressed);
        if (sprintBtn !== prevSprintBtn) {
          prevSprintBtn = sprintBtn;
          sendSprint(sprintBtn);
        }

        const b0 = Boolean(gp.buttons[0]?.pressed); // Pass / Switch (hold to charge)
        const b1 = Boolean(gp.buttons[1]?.pressed); // Shoot (hold to charge)
        const b2 = Boolean(gp.buttons[2]?.pressed); // Tackle
        const b3 = Boolean(gp.buttons[3]?.pressed); // Through (hold to charge)
        const b4 = Boolean(gp.buttons[4]?.pressed); // LB = Lob / Lob modifier
        const b9 = Boolean(gp.buttons[9]?.pressed); // Start

        if (isCutsceneActiveRef.current) {
          if ((b0 && !prevBtns[0]) || (b9 && !prevBtns[5])) {
            engineRef.current.skipGoalCutscene();
          }
          prevBtns = [b0, b1, b2, b3, b4, b9];
          raf = requestAnimationFrame(pollGamepad);
          return;
        }

        if (b0 && !prevBtns[0]) triggerStartCharge('pass', b4);
        if (!b0 && prevBtns[0]) triggerReleaseCharge('pass');

        if (b1 && !prevBtns[1]) triggerStartCharge('shot', b4);
        if (!b1 && prevBtns[1]) triggerReleaseCharge('shot');

        if (b2 && !prevBtns[2]) triggerTackleAction();

        if (b3 && !prevBtns[3]) triggerStartCharge('through', b4);
        if (!b3 && prevBtns[3]) triggerReleaseCharge('through');

        if (b4 && !prevBtns[4]) {
          triggerSetChargeLob(true);
          if (!b0 && !b1 && !b3) triggerStartCharge('lob', true);
        }
        if (!b4 && prevBtns[4]) {
          triggerReleaseCharge('lob');
          triggerSetChargeLob(false);
        }

        prevBtns = [b0, b1, b2, b3, b4, b9];
      }
      raf = requestAnimationFrame(pollGamepad);
    };

    raf = requestAnimationFrame(pollGamepad);
    return () => cancelAnimationFrame(raf);
  }, [multiplayerRole, multiplayerMode]);

  const updateJoystickFromPoint = (clientX: number, clientY: number) => {
    const base = joystickBaseRef.current;
    if (!base) return;
    const rect = base.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.38;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, maxR);
    const angle = Math.atan2(dy, dx);
    const nx = dist > 4 ? (Math.cos(angle) * clamped) / maxR : 0;
    const ny = dist > 4 ? (Math.sin(angle) * clamped) / maxR : 0;
    setJoyOffset({
      x: Math.cos(angle) * clamped,
      y: Math.sin(angle) * clamped,
    });
    sendMoveInput(nx, ny);
  };

  const handleJoystickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    matchAudio.unlock();
    e.currentTarget.setPointerCapture(e.pointerId);
    joystickPointerIdRef.current = e.pointerId;
    updateJoystickFromPoint(e.clientX, e.clientY);
  };

  const handleJoystickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joystickPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    updateJoystickFromPoint(e.clientX, e.clientY);
  };

  const handleJoystickUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joystickPointerIdRef.current !== e.pointerId) return;
    joystickPointerIdRef.current = null;
    setJoyOffset({ x: 0, y: 0 });
    sendMoveInput(0, 0);
  };

  const handleActionPointerDown = (
    action: 'shot' | 'pass' | 'through' | 'lob',
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    e.preventDefault();
    matchAudio.unlock();
    e.currentTarget.setPointerCapture(e.pointerId);
    actionSwipeRef.current = { action, pointerId: e.pointerId, startY: e.clientY };
    setChargingBtn(action);
    setSwipeLobActive(action === 'lob');
    triggerStartCharge(action, action === 'lob');
  };

  const handleActionPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const active = actionSwipeRef.current;
    if (!active || active.pointerId !== e.pointerId) return;
    if (active.action === 'lob') return;
    const dy = active.startY - e.clientY;
    if (dy > 24) {
      setSwipeLobActive(true);
      triggerSetChargeLob(true);
    } else if (dy < 12) {
      setSwipeLobActive(false);
      triggerSetChargeLob(false);
    }
  };

  const handleActionPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const active = actionSwipeRef.current;
    if (!active || active.pointerId !== e.pointerId) return;
    const act = active.action;
    actionSwipeRef.current = null;
    setChargingBtn('none');
    setSwipeLobActive(false);
    triggerReleaseCharge(act);
  };

  const getCanvasNdc = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const el = canvasMountRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * 2 - 1,
      y: -(((clientY - rect.top) / rect.height) * 2 - 1),
    };
  };

  const handleDrawPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraw3dMode) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    matchAudio.unlock();
    const ndc = getCanvasNdc(e.clientX, e.clientY);
    if (!ndc) return;
    if (engineRef.current?.beginDrawStroke(ndc.x, ndc.y)) {
      e.preventDefault();
      drawPointerIdRef.current = e.pointerId;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore pointer capture unavailability
      }
    }
  };

  const handleDrawPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drawPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    const ndc = getCanvasNdc(e.clientX, e.clientY);
    if (!ndc) return;
    engineRef.current?.updateDrawStroke(ndc.x, ndc.y);
  };

  const handleDrawPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drawPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    drawPointerIdRef.current = null;
    engineRef.current?.finishDrawStroke();
  };

  const handleDrawPointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drawPointerIdRef.current !== e.pointerId) return;
    drawPointerIdRef.current = null;
    engineRef.current?.cancelDrawStroke();
  };

  const handleSwapSub = (benchId: string) => {
    if (!selectedSubOut) return;
    const nextStarters = starterIds.map((id) => (id === selectedSubOut ? benchId : id));
    onUpdateLineup(nextStarters, captainId);
    setSelectedSubOut(null);
  };

  const handleConfirmFinish = () => {
    if (savedConfirmed) return;
    setSavedConfirmed(true);
    onFinishMatch(scoreboard);
  };

  const starters = starterIds
    .map((id) => squad.find((p) => p.id === id))
    .filter((p): p is PlayerProfile => Boolean(p));
  const bench = squad.filter((p) => !starterIds.includes(p.id));

  const chargePct = Math.round(scoreboard.shotCharge * 100);
  const isShotOrLob = scoreboard.chargeAction === 'shot' || scoreboard.chargeLob;
  const overThreshold = scoreboard.chargeAction === 'shot' ? 0.86 : 0.94;
  const chargeZone =
    isShotOrLob && scoreboard.shotCharge > overThreshold
      ? 'over'
      : scoreboard.shotCharge >= 0.48
        ? 'sweet'
        : 'soft';

  const isMpWaiting =
    Boolean(multiplayerRole) &&
    (!loadingReady || scoreboard.mpPhase === 'waiting_players');
  const isMpCountdown =
    Boolean(multiplayerRole) &&
    loadingReady &&
    scoreboard.mpPhase === 'countdown';
  const mpLocked = isMpWaiting || isMpCountdown;
  const hostLoadedReady =
    multiplayerRole === 'host'
      ? loadingReady || Boolean(scoreboard.mpHostLoaded)
      : Boolean(scoreboard.mpHostLoaded);
  const guestLoadedReady =
    multiplayerRole === 'guest'
      ? loadingReady && Boolean(scoreboard.mpGuestLoaded)
      : Boolean(scoreboard.mpGuestLoaded);
  const kickoffTeam: 'home' | 'away' = scoreboard.kickoffTeam ?? 'home';
  const kickoffTeamLabel =
    kickoffTeam === 'away' ? opponent.name : HOUTHALEN_CLUB.shortName;
  const myTeamSide: 'home' | 'away' =
    multiplayerRole === 'guest' && multiplayerMode !== 'coop' ? 'away' : 'home';
  const isMyKickoff = kickoffTeam === myTeamSide;

  return (
    <div
      ref={rootContainerRef}
      className="fixed inset-0 w-full h-[100dvh] bg-[#0B1018] overflow-hidden touch-game-zone"
    >
      {/* Isolated WebGL 3D Canvas Container */}
      <div ref={canvasMountRef} className="w-full h-full" />

      {/* 3D Lijn-Tactiek Direct Pitch Drawing Overlay (below z-20 HUD & thumb controls) */}
      {isDraw3dMode &&
        loadingReady &&
        !isPortraitView &&
        !awaitingKickoff &&
        !mpLocked &&
        scoreboard.status === 'playing' &&
        !isCutsceneActive &&
        !scoreboard.isIntro &&
        !scoreboard.penaltyShootout?.active && (
          <div
            data-testid="draw3d-pitch-overlay"
            onPointerDown={handleDrawPointerDown}
            onPointerMove={handleDrawPointerMove}
            onPointerUp={handleDrawPointerUp}
            onPointerCancel={handleDrawPointerCancel}
            className={`absolute inset-0 z-10 touch-game-zone ${
              isDrawFreezeActive ? 'cursor-crosshair' : 'cursor-pointer'
            }`}
          />
        )}

      {/* Broadcast Matchday Loading & Multiplayer Readiness Sync Screen */}
      {(!loadingReady || isMpWaiting) && !contextLost && (
        <div
          data-testid="match-loading-screen"
          className="absolute inset-0 z-[60] bg-gradient-to-br from-[#07110C] via-[#0B1018] to-[#0E1624] flex flex-col items-center justify-center p-6 text-center select-none"
        >
          <div className="w-full max-w-md rounded-2xl bg-[#121A26]/90 border border-white/15 shadow-2xl p-6 sm:p-8 space-y-6">
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#F4C430]">
                {mode === 'tournament'
                  ? stageLabel
                  : multiplayerRole
                    ? `${multiplayerMode === 'coop' ? 'Co-Op' : '1v1'} Kamer ${roomCode || ''}`
                    : matchMode === 'futsal'
                      ? 'Sporthal Houthalen · 5v5 Zaal'
                      : 'Mijnstadion Matchday'}
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                {loadingReady && isMpWaiting
                  ? 'Wachten op tegenstander…'
                  : 'Wedstrijd wordt geladen'}
              </h2>
            </div>

            <div className="flex items-center justify-center gap-5 py-1">
              <div className="flex flex-col items-center gap-1.5 min-w-[90px]">
                <ClubCrest size={54} />
                <span className="font-display text-sm font-bold text-white tracking-wide">
                  {HOUTHALEN_CLUB.shortName}
                </span>
              </div>

              <div className="px-3 py-1 rounded-lg bg-[#0B1018] border border-white/15 font-display text-sm font-extrabold text-[#F4C430]">
                VS
              </div>

              <div className="flex flex-col items-center gap-1.5 min-w-[90px]">
                <ClubCrest
                  isHouthalen={false}
                  primaryColor={opponent.primaryColor}
                  secondaryColor={opponent.secondaryColor}
                  label={opponent.shortName}
                  size={54}
                />
                <span className="font-display text-sm font-bold text-white tracking-wide">
                  {opponent.shortName}
                </span>
              </div>
            </div>

            <div className="space-y-2 text-left">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300 font-medium truncate pr-3">
                  {loadingReady && isMpWaiting
                    ? 'Zodra beide spelers klaar zijn, begint het aftellen!'
                    : loadingLabel}
                </span>
                <span className="font-mono-num font-bold text-[#F4C430] shrink-0">
                  {Math.round(loadingProgress)}%
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-slate-800/90 border border-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#00A859] via-emerald-400 to-[#F4C430] transition-[width] duration-200 ease-out"
                  style={{ width: `${Math.max(6, Math.min(100, loadingProgress))}%` }}
                />
              </div>
            </div>

            {multiplayerRole && (
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div
                  className={`rounded-xl border px-3 py-2 flex items-center justify-between ${
                    hostLoadedReady
                      ? 'bg-emerald-950/50 border-emerald-400/50 text-emerald-200'
                      : 'bg-[#0B1018]/80 border-white/10 text-slate-300'
                  }`}
                >
                  <span className="font-semibold">Host</span>
                  <span className="font-bold">
                    {hostLoadedReady ? 'Klaar' : 'Laden…'}
                  </span>
                </div>
                <div
                  className={`rounded-xl border px-3 py-2 flex items-center justify-between ${
                    guestLoadedReady
                      ? 'bg-emerald-950/50 border-emerald-400/50 text-emerald-200'
                      : 'bg-[#0B1018]/80 border-white/10 text-slate-300'
                  }`}
                >
                  <span className="font-semibold">Gast</span>
                  <span className="font-bold">
                    {guestLoadedReady ? 'Klaar' : 'Laden…'}
                  </span>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pt-1 border-t border-white/10 text-xs text-slate-400">
              <span>
                Kapitein: <strong className="text-white">{captainProfile.name}</strong>
              </span>
              <button
                type="button"
                onClick={onExitMatch}
                className="min-h-[36px] px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold transition-colors"
              >
                Annuleren
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Shared Multiplayer 3-2-1 Kickoff Countdown Overlay */}
      {isMpCountdown && !contextLost && (
        <div
          data-testid="mp-countdown-overlay"
          className="absolute inset-0 z-[55] bg-[#07110C]/45 flex flex-col items-center justify-center p-4 text-center select-none pointer-events-none"
        >
          <div className="rounded-2xl bg-[#0B1018]/88 border border-[#F4C430]/70 shadow-2xl px-10 py-7 space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-[0.26em] text-[#F4C430]">
              Aftrap: {kickoffTeamLabel}
            </p>
            <div className="font-display text-7xl sm:text-8xl font-black text-white leading-none tabular-nums">
              {Math.max(1, scoreboard.mpCountdownSeconds || 3)}
            </div>
            <p className="text-xs font-semibold text-slate-300">
              {isMyKickoff
                ? 'Jullie ploeg mag eerst aftrappen!'
                : 'Blijf buiten de middencirkel bij het fluitsignaal'}
            </p>
          </div>
        </div>
      )}

      {contextLost && (
        <div className="absolute inset-0 z-50 bg-[#0B1018] flex flex-col items-center justify-center p-6 text-center gap-4">
          <p className="font-display text-2xl font-bold text-white">
            3D-weergave herstarten vereist
          </p>
          <button
            type="button"
            onClick={onExitMatch}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#00A859] text-white font-semibold text-sm"
          >
            Terug naar menu
          </button>
        </div>
      )}

      {loadingReady && isPortraitView && (
        <div className="absolute inset-0 z-50 bg-[#0B1018]/96 flex flex-col items-center justify-center p-6 text-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-[#00A859]/20 border border-[#F4C430]/60 flex items-center justify-center">
            <RotateCw className="w-8 h-8 text-[#F4C430] animate-spin" style={{ animationDuration: '4s' }} />
          </div>
          <div className="space-y-1.5 max-w-xs">
            <h2 className="font-display text-2xl font-extrabold text-white">
              Speel alleen liggend
            </h2>
            <p className="text-sm text-slate-300">
              Draai je scherm horizontaal zodat je het volledige veld, Trainer Marniq en alle spelers goed ziet. Zodra je gedraaid bent wacht de aftrap op jou!
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={handleRequestLandscapeFullscreen}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#00A859] text-white font-bold text-sm inline-flex items-center gap-2"
            >
              <Maximize2 className="w-4 h-4" />
              Open liggend volledig scherm
            </button>
            <button
              type="button"
              onClick={onExitMatch}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-800 text-slate-200 font-semibold text-sm"
            >
              Terug naar menu
            </button>
          </div>
          {fullscreenFeedback && (
            <p className="max-w-xs text-xs text-amber-300 bg-amber-950/50 border border-amber-500/40 rounded-lg px-3 py-2">
              {fullscreenFeedback}
            </p>
          )}
        </div>
      )}

      {/* Ready-for-Kickoff / Resume Overlay right after rotating to Landscape */}
      {loadingReady && !isPortraitView && !mpLocked && awaitingKickoff && scoreboard.status === 'paused' && (
        <div className="absolute inset-0 z-40 bg-black/55 flex flex-col items-center justify-center p-4 text-center">
          <div className="rounded-2xl bg-[#0B1018]/92 border border-[#F4C430]/60 px-6 py-5 shadow-2xl max-w-sm space-y-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#F4C430]">
              {scoreboard.matchSeconds === 0 ? 'Scherm staat goed!' : 'Terug in liggend beeld'}
            </p>
            <h2 className="font-display text-2xl font-extrabold text-white">
              {scoreboard.matchSeconds === 0 ? 'Klaar voor de aftrap?' : 'Klaar om verder te spelen?'}
            </h2>
            <p className="text-xs text-slate-300">
              {isDraw3dMode
                ? 'Teken pas- en schotlijnen op het veld tijdens een teken-pauze. Gebruik de joystick voor 3D-dribbelen & verdedigen!'
                : 'Neem je duimen op de knoppen · Houd Pass/Schot in voor kracht, veeg omhoog voor een lob!'}
            </p>
            <div className="flex items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleStartFromReady}
                className="min-h-[46px] px-6 py-2.5 rounded-xl bg-[#00A859] hover:bg-emerald-500 text-white font-bold text-sm inline-flex items-center gap-2 shadow-lg shadow-[#00A859]/30"
              >
                <Play className="w-4 h-4 fill-current" />
                {scoreboard.matchSeconds === 0 ? 'Start Wedstrijd' : 'Hervat Wedstrijd'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Built-In TV Broadcast Scorebug (Top-Left) & Controls (Top-Right) - completely hidden during cutscenes */}
      {!isCutsceneActive && (
        <div className="absolute top-0 left-0 right-0 z-20 safe-pt safe-px pointer-events-none">
          <div className="flex items-start justify-between gap-2 pt-1.5 sm:pt-2">
            <div className="pointer-events-auto flex flex-col items-start gap-1">
              <div className="flex items-stretch rounded-lg bg-[#0B1018]/92 border border-white/15 shadow-xl overflow-hidden">
                <div className="flex items-center gap-2 px-2.5 sm:px-3 py-1.5 bg-[#00A859]/25 border-r border-white/10">
                  <ClubCrest size={20} />
                  <span className="font-display text-sm sm:text-base font-extrabold tracking-wide text-white">
                    {HOUTHALEN_CLUB.shortName}
                  </span>
                  <span className="font-mono-num text-lg sm:text-xl font-bold text-white ml-0.5">
                    {scoreboard.homeScore}
                  </span>
                </div>

                <div className="px-2.5 sm:px-3 py-1.5 flex flex-col items-center justify-center bg-black/55 border-r border-white/10 min-w-[60px]">
                  <span className="font-mono-num text-xs sm:text-sm font-bold text-[#F4C430] leading-none">
                    {formatClock(scoreboard.matchSeconds)}
                  </span>
                  <span className="text-[10px] text-slate-300 leading-tight mt-0.5 whitespace-nowrap">
                    {scoreboard.half}e
                  </span>
                </div>

                <div className="flex items-center gap-2 px-2.5 sm:px-3 py-1.5 bg-slate-900/75 border-r border-white/10">
                  <span className="font-mono-num text-lg sm:text-xl font-bold text-white mr-0.5">
                    {scoreboard.awayScore}
                  </span>
                  <span className="font-display text-sm sm:text-base font-extrabold tracking-wide text-white">
                    {scoreboard.opponentShort}
                  </span>
                  <ClubCrest
                    isHouthalen={false}
                    primaryColor={opponent.primaryColor}
                    secondaryColor={opponent.secondaryColor}
                    label={opponent.shortName}
                    size={20}
                  />
                </div>

                <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 bg-[#F4C430]/12">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#F4C430] shrink-0" />
                  <span className="text-[11px] font-semibold text-[#F4C430] whitespace-nowrap">
                    {multiplayerRole
                      ? multiplayerMode === 'coop'
                        ? `Co-Op ${roomCode || ''} · ${multiplayerRole === 'guest' ? 'Speler 2 (Blauw)' : 'Speler 1 (Geel)'}${scoreboard.awayControlledName ? ` · Partner: ${scoreboard.awayControlledName}` : ''}`
                        : `1v1 ${roomCode || ''} · ${multiplayerRole === 'guest' ? 'Jij: UIT (Blauw)' : 'Jij: THUIS'}`
                      : `C · ${scoreboard.activeCaptainName}`}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(!multiplayerRole || multiplayerMode === 'coop') && (
                  <div className="px-2 py-0.5 rounded bg-[#0B1018]/88 border border-white/15 text-[10px] font-bold text-slate-200 inline-flex items-center gap-1">
                    <span>{AI_DIFFICULTY_CONFIGS[scoreboard.difficulty].label}</span>
                    <span className="text-slate-500">·</span>
                    <Coins className="w-3 h-3 text-[#F4C430]" />
                    <span className="font-mono-num text-[#F4C430]">
                      +{scoreboard.matchCoinsEarned}
                    </span>
                  </div>
                )}
                {scoreboard.coachMood !== 'neutral' && (() => {
                  const moodStyles: Record<
                    Exclude<LiveScoreboardState['coachMood'], 'neutral'>,
                    { cls: string; label: string }
                  > = {
                    happy: {
                      cls: 'bg-[#00A859] border border-[#F4C430]/70 text-white',
                      label: 'Marniq juicht!',
                    },
                    sad: {
                      cls: 'bg-[#0F172A]/95 border border-sky-400/70 text-sky-200',
                      label: 'Marniq baalt',
                    },
                    angry: {
                      cls: 'bg-[#2B0F17]/95 border border-rose-500/80 text-rose-200',
                      label: 'Marniq boos!',
                    },
                    point: {
                      cls: 'bg-[#171B24]/95 border border-[#F4C430]/80 text-[#FFE066]',
                      label: 'Marniq wijst aan',
                    },
                    clap: {
                      cls: 'bg-[#0E241C]/95 border border-emerald-400/80 text-emerald-200',
                      label: 'Marniq klapt',
                    },
                    tactic: {
                      cls: 'bg-[#101828]/95 border border-sky-300/70 text-sky-100',
                      label: 'Marniq tactiek',
                    },
                  };
                  const cfg = moodStyles[scoreboard.coachMood];
                  return (
                    <div
                      className={`px-2.5 py-0.5 rounded text-[10px] font-extrabold tracking-wide uppercase inline-flex items-center gap-1.5 ${cfg.cls}`}
                    >
                      <span>{cfg.label}</span>
                      {scoreboard.coachCallout && (
                        <>
                          <span className="opacity-50">·</span>
                          <span className="normal-case font-bold text-white/95 max-w-[190px] truncate">
                            “{scoreboard.coachCallout}”
                          </span>
                        </>
                      )}
                    </div>
                  );
                })()}
                {scoreboard.advantageTeam !== null && scoreboard.status === 'playing' && !isCutsceneActive && (
                  <div className="px-2.5 py-0.5 rounded bg-sky-500/92 border border-white/40 text-[10px] font-extrabold tracking-wider uppercase text-white shadow">
                    VOORDEEL · {scoreboard.advantageTeam === 'home' ? 'HOU' : scoreboard.opponentShort}
                  </div>
                )}
                {scoreboard.status === 'playing' &&
                  !isCutsceneActive &&
                  !scoreboard.isIntro &&
                  !scoreboard.penaltyShootout?.active && (() => {
                    const localTactic: TeamTactic =
                      multiplayerRole === 'guest' && multiplayerMode !== 'coop'
                        ? scoreboard.awayTactic || 'balanced'
                        : scoreboard.homeTactic || 'balanced';
                    return (
                      <div className="inline-flex items-center rounded-md bg-[#0B1018]/90 border border-white/15 p-0.5 gap-0.5">
                        {(
                          [
                            { id: 'defensive', label: '1 Verdedig', activeCls: 'bg-sky-600 text-white' },
                            { id: 'balanced', label: '2 Balans', activeCls: 'bg-[#00A859] text-white' },
                            { id: 'attacking', label: '3 Aanval', activeCls: 'bg-red-600 text-white' },
                          ] as const
                        ).map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => handleSelectTactic(t.id)}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition-colors ${
                              localTactic === t.id
                                ? t.activeCls
                                : 'text-slate-300 hover:text-white hover:bg-white/10'
                            }`}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>
                    );
                  })()}
              </div>
            </div>

            <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
              {isDraw3dMode ? (
                <div className="px-2.5 min-h-[38px] rounded-lg bg-[#00A859]/20 border border-[#00A859]/60 text-[11px] font-bold text-[#F4C430] inline-flex items-center gap-1.5">
                  <Camera className="w-3.5 h-3.5 text-[#00A859]" />
                  <span className="hidden sm:inline">3D Lijn-Tactiek</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => engineRef.current?.cycleCameraMode()}
                  title="Wissel camerahoek"
                  className="min-h-[38px] px-2.5 rounded-lg bg-[#0B1018]/90 border border-white/15 text-[11px] font-semibold text-slate-200 hover:text-white inline-flex items-center gap-1.5"
                >
                  <Camera className="w-3.5 h-3.5 text-[#00A859]" />
                  <span className="hidden sm:inline">
                    {scoreboard.cameraMode === 'tele'
                      ? 'Tele'
                      : scoreboard.cameraMode === 'pro'
                        ? 'Pro Zoom'
                        : 'Hoog'}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowTouchControls((v) => !v)}
                className="min-h-[38px] px-2.5 rounded-lg bg-[#0B1018]/90 border border-white/15 text-[11px] font-medium text-slate-300 hover:text-white inline-flex items-center"
              >
                {showTouchControls ? 'Verberg Pad' : 'Touch Pad'}
              </button>
              <button
                type="button"
                aria-label={voiceOn ? 'Commentaarstem uit' : 'Commentaarstem aan'}
                title={voiceOn ? 'Commentaarstem uit' : 'Commentaarstem aan'}
                onClick={() => {
                  matchAudio.unlock();
                  const next = !voiceOn;
                  matchAudio.setVoiceEnabled(next);
                  setVoiceOn(next);
                  if (next) {
                    matchAudio.speakCommentary('Live commentaar staat aan!', true);
                  }
                }}
                className="min-h-[38px] min-w-[38px] rounded-lg bg-[#0B1018]/90 border border-white/15 flex items-center justify-center text-slate-200 hover:text-white"
              >
                {voiceOn ? <Mic className="w-4 h-4 text-[#F4C430]" /> : <MicOff className="w-4 h-4 text-slate-500" />}
              </button>
              <button
                type="button"
                aria-label={muted ? 'Geluid aan' : 'Geluid uit'}
                onClick={() => {
                  const next = !muted;
                  matchAudio.setMuted(next);
                  setMuted(next);
                }}
                className="min-h-[38px] min-w-[38px] rounded-lg bg-[#0B1018]/90 border border-white/15 flex items-center justify-center text-slate-200 hover:text-white"
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                aria-label="Pauze"
                disabled={mpLocked}
                onClick={() => engineRef.current?.setPaused(scoreboard.status === 'playing')}
                className="min-h-[38px] min-w-[38px] rounded-lg bg-[#0B1018]/90 border border-white/15 flex items-center justify-center text-white hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Pause className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="sm:hidden mt-1 flex items-center justify-start">
            <div className="px-2.5 py-0.5 rounded bg-[#0B1018]/85 border border-white/10 text-[10px] font-semibold text-[#F4C430] flex items-center gap-1.5">
              <span>
                {multiplayerRole
                  ? multiplayerMode === 'coop'
                    ? `Co-Op ${roomCode || ''} · ${multiplayerRole === 'guest' ? 'Speler 2' : 'Speler 1'}${scoreboard.awayControlledName ? ` (${scoreboard.awayControlledName})` : ''}`
                    : `1v1 ${roomCode || ''} · ${multiplayerRole === 'guest' ? 'Jij: UIT' : 'Jij: THUIS'}`
                  : `C · ${scoreboard.activeCaptainName}`}
              </span>
              <span className="text-slate-500">·</span>
              <span className="text-slate-200">{stageLabel}</span>
              {matchMode === 'futsal' && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/25 border border-amber-400/50 text-amber-200 font-bold uppercase tracking-wider text-[9px]">
                  Zaal 5v5
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Compact Non-Blocking Kickoff Ownership Banner */}
      {loadingReady &&
        !isPortraitView &&
        !mpLocked &&
        scoreboard.status === 'playing' &&
        !scoreboard.isIntro &&
        !isCutsceneActive &&
        scoreboard.kickoffAwaitingTouch &&
        !scoreboard.penaltyShootout?.active && (
          <div
            data-testid="kickoff-banner"
            className="absolute inset-x-0 top-16 sm:top-20 z-20 flex justify-center px-3 pointer-events-none"
          >
            <div className="px-4 py-1.5 rounded-xl bg-[#070B12]/90 border border-[#F4C430]/75 shadow-lg flex items-center gap-2 text-xs">
              <span className="font-display font-extrabold uppercase tracking-wider text-[#F4C430]">
                Aftrap: {kickoffTeamLabel}
              </span>
              {!isMyKickoff && (
                <span className="text-slate-300 font-medium">
                  · Wacht buiten de middencirkel
                </span>
              )}
            </div>
          </div>
        )}

      {/* TV-Intro Broadcast Opstelling Overlay */}
      {loadingReady &&
        !isPortraitView &&
        !mpLocked &&
        scoreboard.status === 'playing' &&
        scoreboard.isIntro &&
        !scoreboard.penaltyShootout?.active && (
          <div className="absolute inset-x-0 bottom-2 sm:bottom-5 z-30 px-2.5 sm:px-6 pointer-events-none safe-pb flex justify-center">
            <div className="pointer-events-auto w-full max-w-3xl max-h-[76dvh] overflow-y-auto touch-scroll-zone rounded-2xl bg-[#070B12]/94 border border-[#F4C430]/80 shadow-2xl p-3 sm:p-5 space-y-2.5 sm:space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/15 pb-2">
                <div className="flex items-center gap-2.5 sm:gap-3">
                  <ClubCrest size={28} />
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#F4C430]">
                      TV-Intro · {matchMode === 'futsal' ? 'Sporthal Houthalen Live' : 'Mijnstadion Live'} · {stageLabel}
                    </p>
                    <h2 className="font-display text-base sm:text-xl font-extrabold text-white leading-tight">
                      {HOUTHALEN_CLUB.shortName} vs {opponent.name}
                    </h2>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      Uitzendpartner: <span className="text-sky-300/90 font-semibold">ITnMore.be</span>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={mpLocked}
                  onClick={() => engineRef.current?.skipIntro()}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#00A859] hover:bg-emerald-500 text-white text-xs font-extrabold tracking-wide inline-flex items-center gap-1.5 shadow-lg cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <span>Aftrap Overslaan</span>
                  <span className="font-mono-num text-[#F4C430]">({scoreboard.introSecondsLeft}s)</span>
                </button>
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
                {starters.map((p, idx) => {
                  const isCap = p.id === captainId;
                  return (
                    <div
                      key={p.id}
                      className={`px-2 py-1 sm:py-1.5 rounded-lg border text-left ${
                        isCap
                          ? 'bg-[#1D1808] border-[#F4C430]'
                          : 'bg-[#0B1018] border-white/15'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[10px] font-bold">
                        <span className="font-mono-num text-[#F4C430]">#{p.number}</span>
                        <span className={idx === 0 ? 'text-sky-300' : isCap ? 'text-[#F4C430]' : 'text-slate-400'}>
                          {idx === 0 ? 'DM' : isCap ? 'C' : p.role}
                        </span>
                      </div>
                      <p className="text-[11px] font-bold text-white truncate mt-0.5">{p.name}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

      {/* Interactive 3D Penalty Shootout HUD */}
      {scoreboard.status === 'playing' && scoreboard.penaltyShootout?.active && (
        <>
          <div className="absolute top-14 sm:top-16 left-1/2 -translate-x-1/2 z-30 pointer-events-none">
            <div className="rounded-xl bg-[#070B12]/94 border border-[#F4C430]/80 shadow-2xl px-4 py-2 space-y-1.5 min-w-[270px] sm:min-w-[330px]">
              <div className="flex items-center justify-between text-xs font-extrabold uppercase tracking-wider text-[#F4C430]">
                <span>Strafschoppenreeks</span>
                <span>Ronde {scoreboard.penaltyShootout.round}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-1.5">
                  <span className="font-display text-sm font-bold text-white">HOU</span>
                  <div className="flex items-center gap-1">
                    {Array.from({ length: Math.max(5, scoreboard.penaltyShootout.homeResults.length) }).map((_, i) => {
                      const res = scoreboard.penaltyShootout?.homeResults[i];
                      return (
                        <span
                          key={i}
                          className={`w-2.5 h-2.5 rounded-full border ${
                            res === 'scored'
                              ? 'bg-[#00A859] border-emerald-200'
                              : res === 'saved' || res === 'missed'
                                ? 'bg-red-500 border-red-200'
                                : 'bg-slate-800 border-slate-600'
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>
                <span className="font-mono-num text-lg font-extrabold text-white">
                  {scoreboard.penaltyShootout.homePenScore} - {scoreboard.penaltyShootout.awayPenScore}
                </span>
                <div className="flex items-center gap-1.5">
                  <div className="flex items-center gap-1">
                    {Array.from({ length: Math.max(5, scoreboard.penaltyShootout.awayResults.length) }).map((_, i) => {
                      const res = scoreboard.penaltyShootout?.awayResults[i];
                      return (
                        <span
                          key={i}
                          className={`w-2.5 h-2.5 rounded-full border ${
                            res === 'scored'
                              ? 'bg-[#00A859] border-emerald-200'
                              : res === 'saved' || res === 'missed'
                                ? 'bg-red-500 border-red-200'
                                : 'bg-slate-800 border-slate-600'
                          }`}
                        />
                      );
                    })}
                  </div>
                  <span className="font-display text-sm font-bold text-white">{opponent.shortName}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 safe-pb w-[92vw] max-w-md">
            <div className="rounded-2xl bg-[#070B12]/94 border border-white/20 shadow-2xl p-3.5 text-center space-y-2.5">
              {scoreboard.penaltyShootout.phase === 'aiming' && scoreboard.penaltyShootout.awaitingUserKick ? (
                <>
                  <p className="text-xs font-extrabold uppercase tracking-wider text-[#F4C430]">
                    Trap aan: {scoreboard.penaltyShootout.shooterName} · Kies een hoek!
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => handlePenaltyKick('left')}
                      className="min-h-[46px] rounded-xl bg-[#00A859] hover:bg-emerald-500 border border-white/25 text-white font-extrabold text-xs sm:text-sm"
                    >
                      ↙ Links (A)
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePenaltyKick('center')}
                      className="min-h-[46px] rounded-xl bg-[#00A859] hover:bg-emerald-500 border border-white/25 text-white font-extrabold text-xs sm:text-sm"
                    >
                      ↑ Midden (W)
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePenaltyKick('right')}
                      className="min-h-[46px] rounded-xl bg-[#00A859] hover:bg-emerald-500 border border-white/25 text-white font-extrabold text-xs sm:text-sm"
                    >
                      Rechts (D) ↘
                    </button>
                  </div>
                </>
              ) : scoreboard.penaltyShootout.phase === 'aiming' && scoreboard.penaltyShootout.awaitingUserDive ? (
                <>
                  <p className="text-xs font-extrabold uppercase tracking-wider text-sky-300">
                    Doelman {scoreboard.penaltyShootout.keeperName} · Kies je duikhoek!
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => handlePenaltyDive('left')}
                      className="min-h-[46px] rounded-xl bg-sky-600 hover:bg-sky-500 border border-white/25 text-white font-extrabold text-xs sm:text-sm"
                    >
                      ↙ Duik Links
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePenaltyDive('center')}
                      className="min-h-[46px] rounded-xl bg-sky-600 hover:bg-sky-500 border border-white/25 text-white font-extrabold text-xs sm:text-sm"
                    >
                      ↑ Blijf Staan
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePenaltyDive('right')}
                      className="min-h-[46px] rounded-xl bg-sky-600 hover:bg-sky-500 border border-white/25 text-white font-extrabold text-xs sm:text-sm"
                    >
                      Duik Rechts ↘
                    </button>
                  </div>
                </>
              ) : (
                <p className="text-sm font-bold text-white py-1">
                  {scoreboard.penaltyShootout.lastOutcome === 'scored'
                    ? 'RAAK!! De bal vliegt in het net!'
                    : scoreboard.penaltyShootout.lastOutcome === 'saved'
                      ? 'WERELDREDDING VAN DE KEEPER!!'
                      : scoreboard.penaltyShootout.lastOutcome === 'missed'
                        ? 'OVER HET DOEL!'
                        : scoreboard.penaltyShootout.phase === 'aiming'
                          ? 'Wachten op keuze van tegenstander...'
                          : scoreboard.commentary}
                </p>
              )}
            </div>
          </div>
        </>
      )}

      {/* Non-Blocking Broadcast Set-Piece Tag (Top Center) */}
      {scoreboard.status === 'playing' &&
        !isCutsceneActive &&
        !scoreboard.isIntro &&
        !scoreboard.penaltyShootout?.active &&
        scoreboard.setPiece.type !== 'none' && (
          <div className="absolute top-14 sm:top-16 left-1/2 -translate-x-1/2 z-20 pointer-events-none">
            <div className="px-3.5 py-1.5 rounded-lg bg-[#0B1018]/92 border border-[#F4C430]/75 shadow-xl flex items-center gap-2.5 text-center">
              <span className="font-display text-xs sm:text-sm font-extrabold tracking-wider uppercase text-[#F4C430]">
                {scoreboard.setPiece.type === 'corner'
                  ? 'Hoekschop'
                  : scoreboard.setPiece.type === 'throwin'
                    ? 'Ingooi'
                    : scoreboard.setPiece.type === 'goalkick'
                      ? 'Doelschop'
                      : scoreboard.setPiece.type === 'freekick'
                        ? 'Vrije Schop'
                        : 'Keeper heeft de bal'}
              </span>
              {scoreboard.setPiece.awaitingPlayer && (
                <>
                  <span className="h-3.5 w-px bg-white/25" />
                  <span className="text-[10px] sm:text-[11px] font-medium text-slate-200 whitespace-nowrap">
                    {scoreboard.setPiece.type === 'gk_hold'
                      ? 'Richt · PASS = gooien · SCHOT/LOB = uitstampen'
                      : scoreboard.setPiece.type === 'corner'
                        ? 'Richt in de zestien · Houd LOB/SCHOT/PASS in'
                        : scoreboard.setPiece.type === 'freekick'
                          ? 'Richt · Stuur tijdens laden voor curve · SCHOT of PASS'
                          : 'Richt met stick/WASD · Tik of houd PASS in'}
                  </span>
                </>
              )}
            </div>
          </div>
        )}

      {/* TV Broadcast Restart Transition Tag (smooth dead-ball lead-in before corner/goalkick/throwin) */}
      {scoreboard.status === 'playing' &&
        !isCutsceneActive &&
        !scoreboard.isIntro &&
        !scoreboard.penaltyShootout?.active &&
        scoreboard.setPiece.type === 'none' &&
        scoreboard.pendingRestartKind && (
          <div className="absolute top-16 sm:top-[68px] left-1/2 -translate-x-1/2 z-20 pointer-events-none">
            <div className="flex items-stretch rounded-md overflow-hidden bg-[#0B1018]/92 border border-white/20 shadow-xl">
              <div
                className="w-1.5 shrink-0"
                style={{
                  backgroundColor:
                    scoreboard.pendingRestartTeam === 'away' ? scoreboard.opponentColor : '#00A859',
                }}
              />
              <div className="px-3.5 py-1.5 flex items-center gap-2.5">
                <span className="font-display text-xs sm:text-sm font-black tracking-wider uppercase text-[#F4C430]">
                  {scoreboard.pendingRestartKind === 'corner'
                    ? 'Hoekschop'
                    : scoreboard.pendingRestartKind === 'goalkick'
                      ? 'Doelschop'
                      : 'Ingooi'}
                </span>
                <span className="h-3 w-px bg-white/20" />
                <span className="text-[11px] font-bold uppercase tracking-wide text-white">
                  {scoreboard.pendingRestartTeam === 'away' ? scoreboard.opponentShort : 'K. Houthalen VV'}
                </span>
              </div>
            </div>
          </div>
        )}

      {/* TV Broadcast Highlight Graphic (3x Pass Combo / Superknal / Magische Truuk / Goal / Save) */}
      {scoreboard.status === 'playing' &&
        !isCutsceneActive &&
        !scoreboard.isIntro &&
        !scoreboard.penaltyShootout?.active &&
        scoreboard.setPiece.type === 'none' &&
        !scoreboard.pendingRestartKind &&
        scoreboard.highlightEvent && (
          <div
            key={scoreboard.highlightEvent.id}
            className="absolute top-16 sm:top-[68px] left-1/2 -translate-x-1/2 z-20 pointer-events-none transition-all duration-200"
          >
            <div
              className={`flex items-stretch rounded-md overflow-hidden border shadow-2xl ${
                scoreboard.highlightEvent.tone === 'gold'
                  ? 'bg-[#121008]/95 border-[#F4C430]/80 text-[#F4C430]'
                  : scoreboard.highlightEvent.tone === 'red'
                    ? 'bg-[#1D090B]/95 border-red-400/80 text-red-200'
                    : scoreboard.highlightEvent.tone === 'sky'
                      ? 'bg-[#081624]/95 border-sky-400/80 text-sky-200'
                      : 'bg-[#071A11]/95 border-[#00A859]/80 text-emerald-200'
              }`}
            >
              <div
                className={`w-1.5 shrink-0 ${
                  scoreboard.highlightEvent.tone === 'gold'
                    ? 'bg-[#F4C430]'
                    : scoreboard.highlightEvent.tone === 'red'
                      ? 'bg-red-500'
                      : scoreboard.highlightEvent.tone === 'sky'
                        ? 'bg-sky-400'
                        : 'bg-[#00A859]'
                }`}
              />
              <div className="px-3.5 py-1.5 text-left">
                <p className="font-display text-sm sm:text-base font-black tracking-wider uppercase leading-none">
                  {scoreboard.highlightEvent.label}
                </p>
                {scoreboard.highlightEvent.sub && (
                  <p className="text-[10px] sm:text-[11px] font-semibold text-white/95 mt-0.5 whitespace-nowrap">
                    {scoreboard.highlightEvent.sub}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

      {/* TV Broadcast Replay Bug (top-left during slow-motion goal replay) */}
      {scoreboard.isReplay && (
        <div className="absolute top-14 sm:top-16 left-3 sm:left-5 z-30 pointer-events-none">
          <div className="flex items-stretch rounded-md overflow-hidden bg-[#0B1018]/92 border border-white/25 shadow-xl">
            <div className="w-1.5 bg-red-600 shrink-0" />
            <div className="px-3 py-1.5 flex items-center gap-2.5">
              <span className="inline-block w-2 h-2 rounded-full bg-red-500 animate-pulse" />
              <span className="font-display text-xs sm:text-sm font-black tracking-wider uppercase text-white">
                Herhaling · Slow-Mo
              </span>
              {(scoreboard.goalBanner?.speedKmh || scoreboard.lastShotSpeedKmh) && (
                <>
                  <span className="h-3 w-px bg-white/25" />
                  <span className="font-display text-xs sm:text-sm font-black text-[#F4C430]">
                    {scoreboard.goalBanner?.speedKmh ?? scoreboard.lastShotSpeedKmh} km/u
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TV Broadcast Goal Lower-Third Graphic (non-blocking bottom-left during goal & replay) */}
      {isCutsceneActive && scoreboard.goalBanner && (
        <div className="absolute bottom-3 left-3 sm:left-5 z-30 pointer-events-none safe-pb max-w-[72vw] sm:max-w-md">
          <div className="flex items-stretch rounded-md overflow-hidden bg-[#0B1018]/94 border border-white/20 shadow-2xl">
            <div
              className="w-2 shrink-0"
              style={{
                backgroundColor:
                  scoreboard.goalBanner.team === 'home' ? '#00A859' : scoreboard.opponentColor,
              }}
            />
            <div className="px-3.5 py-2 flex flex-col gap-0.5">
              <div className="flex items-center gap-2 text-[10px] font-black tracking-widest uppercase">
                <span className="px-1.5 py-0.5 rounded-sm bg-[#F4C430] text-[#0B1018]">
                  {scoreboard.goalBanner.minute}&apos;
                </span>
                <span
                  className={
                    scoreboard.goalBanner.team === 'home' ? 'text-emerald-400' : 'text-sky-300'
                  }
                >
                  Doelpunt ·{' '}
                  {scoreboard.goalBanner.team === 'home'
                    ? 'K. Houthalen VV'
                    : scoreboard.opponentName}
                </span>
              </div>
              <div className="flex items-baseline gap-2.5">
                <span className="font-display text-base sm:text-xl font-black tracking-wide uppercase text-white leading-tight">
                  {scoreboard.goalBanner.scorerName}
                </span>
                {scoreboard.goalBanner.speedKmh && (
                  <span className="font-display text-xs sm:text-sm font-extrabold text-[#F4C430] whitespace-nowrap">
                    {scoreboard.goalBanner.speedKmh} km/u
                  </span>
                )}
              </div>
              {scoreboard.goalBanner.assistName && (
                <p className="text-[11px] font-semibold text-slate-300 leading-none">
                  Assist: <span className="text-white">{scoreboard.goalBanner.assistName}</span>
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Subtle Corner Skip Button During Cutscenes (zero blocking banners) */}
      {isCutsceneActive && (
        <div className="absolute bottom-3 right-3 sm:right-5 z-30 pointer-events-none safe-pb">
          <button
            type="button"
            onClick={() => engineRef.current?.skipGoalCutscene()}
            className="pointer-events-auto rounded-lg px-3.5 py-1.5 bg-[#0B1018]/88 hover:bg-[#162030] active:scale-95 border border-white/25 text-white text-xs font-bold tracking-wide shadow-lg transition cursor-pointer flex items-center gap-1.5"
          >
            <span>Overslaan</span>
            <span className="hidden sm:inline text-[10px] text-white/60 font-medium">
              (Enter / Spatie)
            </span>
            <span aria-hidden="true">⏭</span>
          </button>
        </div>
      )}

      {/* Compact Non-Blocking Bottom HUD (hidden during cutscenes, intro & penalties) */}
      {!isCutsceneActive && !scoreboard.isIntro && !scoreboard.penaltyShootout?.active && (
        <div className="absolute bottom-2 left-1/2 -translate-x-1/2 z-20 pointer-events-none safe-pb flex flex-col items-center gap-1">
          {/* Live Power & Sweet-Spot Charge Meter */}
          {scoreboard.chargeAction !== 'none' ? (
            <div className="px-3 py-1.5 rounded-xl bg-[#0B1018]/92 border border-white/20 shadow-xl flex flex-col gap-1 min-w-[210px] sm:min-w-[240px]">
              <div className="flex items-center justify-between text-[10px] font-extrabold tracking-wide uppercase">
                <span className={scoreboard.chargeLob ? 'text-sky-300' : 'text-white'}>
                  {scoreboard.chargeLob
                    ? scoreboard.chargeAction === 'pass'
                      ? 'LOB PASS ↗'
                      : scoreboard.chargeAction === 'through'
                        ? 'HOGE STEEK ↗'
                        : 'LOB / STIFT ↗'
                    : scoreboard.chargeAction === 'shot'
                      ? 'SCHOTKRACHT'
                      : scoreboard.chargeAction === 'through'
                        ? 'STEEKPASS'
                        : 'PASSKRACHT'}
                </span>
                <span
                  className={
                    chargeZone === 'over'
                      ? 'text-red-400 animate-pulse'
                      : chargeZone === 'sweet'
                        ? 'text-[#F4C430]'
                        : 'text-emerald-400'
                  }
                >
                  {chargeZone === 'over'
                    ? `TE HARD! (${chargePct}%)`
                    : chargeZone === 'sweet'
                      ? `PERFECT (${chargePct}%)`
                      : `${chargePct}%`}
                </span>
              </div>
                <div className="relative h-2.5 rounded-full bg-slate-800 overflow-hidden border border-white/10">
                  {/* Sweet spot & Overpower zone markers */}
                  <div className="absolute inset-y-0 left-[48%] w-[38%] bg-[#F4C430]/20 border-l border-r border-white/25" />
                  {isShotOrLob && <div className="absolute inset-y-0 right-0 w-[14%] bg-red-500/25" />}
                <div
                  className={`h-full transition-[width] duration-75 ${
                    chargeZone === 'over'
                      ? 'bg-red-500'
                      : chargeZone === 'sweet'
                        ? 'bg-[#F4C430]'
                        : scoreboard.chargeLob
                          ? 'bg-sky-400'
                          : 'bg-[#00A859]'
                  }`}
                  style={{ width: `${chargePct}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="px-3 py-0.5 rounded-md bg-[#0B1018]/78 border border-white/10 text-[10px] sm:text-[11px] text-slate-100 max-w-[54vw] truncate text-center shadow">
              {scoreboard.commentary}
            </div>
          )}

          <div className="flex items-end gap-2">
            {scoreboard.status === 'playing' && scoreboard.radarEntities.length > 0 && (
              <div className="hidden md:block relative w-[112px] h-[64px] rounded-lg bg-[#0B1018]/80 border border-white/20 overflow-hidden shadow-lg shrink-0">
                {/* Mini Pitch Chalk Lines */}
                <div className="absolute inset-1 border border-white/25" />
                <div className="absolute top-1 bottom-1 left-1/2 w-px bg-white/25" />
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full border border-white/25" />
                {scoreboard.radarEntities.map((ent, idx) => {
                  const leftPct = 50 + ent.x * 45;
                  const topPct = 50 + ent.z * 43;
                  if (ent.team === 'ball') {
                    return (
                      <span
                        key={`b-${idx}`}
                        style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                        className="absolute -translate-x-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-white ring-1 ring-black shadow"
                      />
                    );
                  }
                  return (
                    <span
                      key={`p-${idx}`}
                      style={{
                        left: `${leftPct}%`,
                        top: `${topPct}%`,
                        backgroundColor: ent.team === 'home' ? '#00A859' : opponent.primaryColor,
                      }}
                      className={`absolute -translate-x-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full ${
                        ent.isControlled
                          ? 'ring-2 ring-[#F4C430] scale-125 z-10'
                          : ent.isPartner
                            ? 'ring-2 ring-sky-400 scale-125 z-10'
                            : 'border border-black/50'
                      }`}
                    />
                  );
                })}
              </div>
            )}

            <div className="px-3 py-1.5 rounded-xl bg-[#0B1018]/88 border border-white/15 flex items-center gap-2.5 min-w-[168px]">
              <span className="font-mono-num text-xs font-bold text-[#F4C430]">
                #{scoreboard.controlledPlayerNumber}
              </span>
              <span className="font-display text-sm sm:text-base font-bold text-white whitespace-nowrap">
                {scoreboard.controlledPlayerName}
              </span>
              <div className="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden min-w-[56px]">
                <div
                  className={`h-full transition-all duration-75 ${
                    scoreboard.chargeAction !== 'none'
                      ? chargeZone === 'over'
                        ? 'bg-red-500'
                        : 'bg-[#F4C430]'
                      : 'bg-[#00A859]'
                  }`}
                  style={{
                    width: `${
                      scoreboard.chargeAction !== 'none'
                        ? chargePct
                        : scoreboard.controlledStamina
                    }%`,
                  }}
                />
              </div>
            </div>

            {/* 3-Pass Combo Power-Up Meter */}
            <div
              data-testid="pass-combo-meter"
              className={`px-2.5 py-1.5 rounded-xl border flex items-center gap-2 shadow-lg transition-all ${
                scoreboard.comboCharged
                  ? 'bg-[#1F1A08]/95 border-[#F4C430] ring-1 ring-[#F4C430]/50'
                  : 'bg-[#0B1018]/88 border-white/15'
              }`}
            >
              {scoreboard.comboCharged ? (
                <div className="flex items-center gap-1.5 text-[10px] sm:text-xs font-extrabold text-[#F4C430] whitespace-nowrap">
                  <Sparkles className="w-3.5 h-3.5 animate-pulse shrink-0" />
                  <span>COMBO KLAAR!</span>
                  <span className="hidden sm:inline text-white/90 font-semibold">
                    (R = Truuk · Spatie = Superknal)
                  </span>
                </div>
              ) : (
                <>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-300 whitespace-nowrap">
                    Combo
                  </span>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3].map((step) => (
                      <span
                        key={step}
                        className={`w-4 h-2 rounded-sm transition-colors ${
                          scoreboard.homePassStreak >= step
                            ? 'bg-[#00A859] shadow-sm shadow-[#00A859]/60'
                            : 'bg-slate-700'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="font-mono-num text-[10px] font-bold text-[#F4C430]">
                    {scoreboard.homePassStreak}/3
                  </span>
                </>
              )}
            </div>
          </div>

          {!showTouchControls && (
            <p className="hidden lg:block text-center text-[10px] text-slate-200 bg-[#0B1018]/72 px-2.5 py-0.5 rounded-md border border-white/10 whitespace-nowrap mt-0.5">
              {isDraw3dMode
                ? 'Muis slepen: Pas- of schotlijn tekenen · WASD: 3D-lopen · Shift: Sprint · Spatie: Pauze/Dribbel · L: Boog/Lob · Q: Wissel · E: Tackle'
                : 'WASD/Pijltjes: Bewegen · J/K (inhouden): Pass · L: Steek · Q/U: Lob · Spatie (inhouden): Schot · R: Magische Truuk · E: Tackle · Shift: Sprint'}
            </p>
          )}
        </div>
      )}

      {/* 3D Lijn-Tactiek Draw-Freeze Tactical Banner & Action Controls (Touch + Desktop) */}
      {isDrawFreezeActive &&
        scoreboard.status === 'playing' &&
        !isCutsceneActive &&
        !scoreboard.isIntro &&
        !scoreboard.penaltyShootout?.active && (
          <>
            <div className="absolute top-14 sm:top-16 left-1/2 -translate-x-1/2 z-20 pointer-events-none max-w-[92vw]">
              <div
                data-testid="draw3d-freeze-banner"
                className={`px-3.5 py-1.5 rounded-xl border shadow-2xl flex items-center gap-2.5 text-center ${
                  scoreboard.drawPreview?.kind === 'shot'
                    ? 'bg-[#1D1508]/95 border-[#F4C430] text-[#F4C430]'
                    : scoreboard.drawPreview?.kind === 'cancel'
                      ? 'bg-[#1F0B0D]/95 border-red-400 text-red-200'
                      : 'bg-[#081722]/95 border-sky-400/80 text-white'
                }`}
              >
                <Pencil className="w-3.5 h-3.5 shrink-0 text-[#F4C430]" />
                <span className="text-[11px] sm:text-xs font-extrabold tracking-wide whitespace-nowrap">
                  {scoreboard.drawPreview?.kind === 'shot'
                    ? `SCHOT OP DOEL · Kracht ${scoreboard.drawPreview.powerPct}% · Krul ${scoreboard.drawPreview.curvePct}%${scoreboard.drawPreview.isLob ? ' · BOOG ↗' : ''}`
                    : scoreboard.drawPreview?.kind === 'pass'
                      ? `PASS${scoreboard.drawPreview.targetName ? ` → ${scoreboard.drawPreview.targetName}` : ''} · Kracht ${scoreboard.drawPreview.powerPct}% · Krul ${scoreboard.drawPreview.curvePct}%${scoreboard.drawPreview.isLob ? ' · LOB ↗' : ''}`
                      : scoreboard.drawPreview?.kind === 'cancel'
                        ? 'Sleep voorbij de cirkel om te passen of te schieten · Loslaten bij bal = annuleer'
                        : scoreboard.drawFreezeReason === 'setpiece'
                          ? 'SPELHERVATTING · Sleep vanaf de bal een pas- of schotlijn'
                          : scoreboard.drawFreezeReason === 'tackle'
                            ? 'BAL VEROVERD · Teken een lijn of klik Dribbel verder'
                            : scoreboard.drawFreezeReason === 'reception'
                              ? 'AANNAME · Sleep vanaf de bal naar een speler of doel!'
                              : 'TEKEN-PAUZE · Sleep vanaf de bal om te passen of te schieten'}
                </span>
              </div>
            </div>

            <div className="absolute bottom-3 right-3 sm:right-6 z-20 flex flex-col items-end gap-2 safe-pb">
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  matchAudio.unlock();
                  engineRef.current?.toggleDrawLob();
                }}
                className={`min-h-[46px] px-4 rounded-xl border-2 text-xs font-extrabold tracking-wide shadow-xl transition-transform active:scale-95 ${
                  scoreboard.drawLobEnabled
                    ? 'bg-sky-500 border-white text-white shadow-sky-500/40'
                    : 'bg-[#0B1018]/92 border-sky-400/70 text-sky-200 hover:bg-slate-900'
                }`}
              >
                {scoreboard.drawLobEnabled ? 'BOOG / LOB AAN ↗' : 'LAAG / BOOG ↗'}
              </button>

              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  matchAudio.unlock();
                  engineRef.current?.continueDribbling();
                }}
                className="min-h-[48px] px-4 rounded-xl bg-[#00A859] hover:bg-emerald-500 border-2 border-emerald-200/80 text-white text-xs font-extrabold tracking-wide shadow-xl inline-flex items-center gap-1.5 active:scale-95"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>
                  {scoreboard.setPiece.type !== 'none' && scoreboard.setPiece.team === 'home'
                    ? 'Snelle Pass'
                    : 'Dribbel verder'}
                </span>
              </button>
            </div>
          </>
        )}

      {/* Dedicated Action Cluster (hidden during Draw-Freeze; switches between Draw3D live & Classic FIFA controls) */}
      {showTouchControls &&
        !isDrawFreezeActive &&
        scoreboard.status === 'playing' &&
        !isCutsceneActive &&
        !scoreboard.isIntro &&
        !scoreboard.penaltyShootout?.active && (
        <>
          {/* Left Thumb: Virtual Analog Joystick */}
          <div
            ref={joystickBaseRef}
            data-game-hold="true"
            onPointerDown={handleJoystickDown}
            onPointerMove={handleJoystickMove}
            onPointerUp={handleJoystickUp}
            onPointerCancel={handleJoystickUp}
            className="absolute bottom-3 left-3 sm:left-6 z-20 w-24 h-24 sm:w-28 sm:h-28 md:w-32 md:h-32 rounded-full bg-white/10 border-2 border-white/25 flex items-center justify-center touch-game-zone safe-pb"
          >
            <div
              style={{
                transform: `translate3d(${joyOffset.x}px, ${joyOffset.y}px, 0)`,
              }}
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-[#00A859]/90 border-2 border-white shadow-lg pointer-events-none"
            />
          </div>

          {isDraw3dMode ? (
            <div
              data-game-hold="true"
              className="absolute bottom-3 right-3 sm:right-6 z-20 flex flex-col items-end gap-2 touch-game-zone safe-pb"
            >
              <div className="flex items-center gap-2">
                {scoreboard.comboCharged && (
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      matchAudio.unlock();
                      triggerSkillTrickAction();
                    }}
                    className="px-3 min-h-[46px] rounded-xl bg-gradient-to-r from-[#F4C430] to-amber-400 border-2 border-white text-slate-950 text-[11px] font-extrabold tracking-wide inline-flex items-center gap-1 shadow-xl active:scale-95"
                  >
                    <Zap className="w-3.5 h-3.5 fill-current" />
                    TRUUK
                  </button>
                )}

                {!scoreboard.homeHasBall && (
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      matchAudio.unlock();
                      engineRef.current?.switchToNearestDefender();
                    }}
                    className="min-h-[46px] px-3.5 rounded-xl bg-sky-600/95 border-2 border-sky-200/80 active:scale-95 text-white text-[11px] font-extrabold tracking-wide inline-flex items-center gap-1 shadow-lg"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    WISSEL
                  </button>
                )}

                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    matchAudio.unlock();
                    sendSprint(true);
                  }}
                  onPointerUp={() => sendSprint(false)}
                  onPointerCancel={() => sendSprint(false)}
                  className="w-14 h-14 rounded-full bg-slate-900/90 border-2 border-slate-400/60 active:scale-95 text-white text-[10px] font-bold flex items-center justify-center shadow-lg"
                >
                  SPRINT
                </button>
              </div>

              {scoreboard.homeHasBall ? (
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    matchAudio.unlock();
                    engineRef.current?.enterDrawFreeze('manual');
                  }}
                  className="min-h-[54px] px-5 rounded-2xl bg-[#F4C430] border-2 border-white text-slate-950 text-xs font-extrabold tracking-wide inline-flex items-center gap-1.5 shadow-xl shadow-[#F4C430]/35 active:scale-95"
                >
                  <Pencil className="w-4 h-4" />
                  TEKEN NU
                </button>
              ) : (
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    matchAudio.unlock();
                    triggerTackleAction();
                  }}
                  className="w-16 h-16 rounded-full bg-[#F4C430] border-2 border-amber-100 active:scale-95 text-slate-950 text-[11px] font-extrabold tracking-wide flex items-center justify-center shadow-xl shadow-[#F4C430]/30"
                >
                  TACKLE
                </button>
              )}
            </div>
          ) : (
            /* Right Thumb: 5-Button FIFA Cluster with Power Charge + Swipe-Up Lob + Context LOB/TACKLE */
            <div
              data-game-hold="true"
              className="absolute bottom-3 right-3 sm:right-6 z-20 flex flex-col items-end gap-1.5 touch-game-zone safe-pb"
            >
              {chargingBtn !== 'none' && chargingBtn !== 'lob' && (
                <span className="px-2 py-0.5 rounded bg-[#0B1018]/85 border border-sky-400/50 text-[9px] font-bold text-sky-200 tracking-wide">
                  {swipeLobActive ? 'LOB ACTIEF ↗' : '↑ VEEG OMHOOG = LOB'}
                </span>
              )}

              {/* Top Row: Context TRUUK (when combo ready) + LOB / TACKLE & SPRINT */}
              <div className="flex items-center gap-2">
                {scoreboard.comboCharged && (
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      matchAudio.unlock();
                      triggerSkillTrickAction();
                    }}
                    className="px-3 h-11 sm:h-12 rounded-xl bg-gradient-to-r from-[#F4C430] to-amber-400 border-2 border-white text-slate-950 text-[11px] font-extrabold tracking-wide inline-flex items-center gap-1 shadow-xl shadow-[#F4C430]/40 animate-pulse active:scale-95"
                  >
                    <Zap className="w-3.5 h-3.5 fill-current" />
                    TRUUK
                  </button>
                )}

                {scoreboard.homeHasBall || chargingBtn === 'lob' ? (
                  <button
                    type="button"
                    onPointerDown={(e) => handleActionPointerDown('lob', e)}
                    onPointerUp={handleActionPointerUp}
                    onPointerCancel={handleActionPointerUp}
                    className={`w-14 h-11 sm:w-16 sm:h-12 rounded-xl border-2 text-[11px] font-extrabold tracking-wide flex items-center justify-center shadow-lg transition-transform ${
                      chargingBtn === 'lob'
                        ? 'bg-sky-500 border-white text-white scale-105 shadow-sky-400/40'
                        : 'bg-sky-600/95 border-sky-300 text-white active:scale-95 shadow-sky-500/25'
                    }`}
                  >
                    LOB ↗
                  </button>
                ) : (
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      matchAudio.unlock();
                      triggerTackleAction();
                    }}
                    className="w-14 h-11 sm:w-16 sm:h-12 rounded-xl bg-[#F4C430] border-2 border-amber-200 active:scale-95 text-slate-950 text-[11px] font-extrabold tracking-wide flex items-center justify-center shadow-lg shadow-[#F4C430]/25"
                  >
                    TACKLE
                  </button>
                )}

                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    matchAudio.unlock();
                    sendSprint(true);
                  }}
                  onPointerUp={() => sendSprint(false)}
                  onPointerCancel={() => sendSprint(false)}
                  className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-slate-900/90 border-2 border-slate-400/60 active:scale-95 text-white text-[10px] font-bold flex items-center justify-center shadow-lg"
                >
                  SPRINT
                </button>
              </div>

              {/* Bottom FIFA Arc: STEEK / PASS / SCHOT (all support Hold-for-Power + Swipe-Up-for-Lob) */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onPointerDown={(e) => handleActionPointerDown('through', e)}
                  onPointerMove={handleActionPointerMove}
                  onPointerUp={handleActionPointerUp}
                  onPointerCancel={handleActionPointerUp}
                  className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full border-2 text-white text-[10px] font-bold flex items-center justify-center shadow-lg transition-transform ${
                    chargingBtn === 'through' && swipeLobActive
                      ? 'bg-cyan-500 border-white -translate-y-2 scale-105'
                      : chargingBtn === 'through'
                        ? 'bg-sky-500 border-[#F4C430] scale-105'
                        : 'bg-sky-600/95 border-sky-300/70 active:scale-95'
                  }`}
                >
                  {chargingBtn === 'through' && swipeLobActive ? 'LOB ↗' : 'STEEK'}
                </button>

                <button
                  type="button"
                  onPointerDown={(e) => handleActionPointerDown('pass', e)}
                  onPointerMove={handleActionPointerMove}
                  onPointerUp={handleActionPointerUp}
                  onPointerCancel={handleActionPointerUp}
                  className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full border-2 text-white text-[11px] font-bold flex items-center justify-center shadow-lg transition-transform ${
                    chargingBtn === 'pass' && swipeLobActive
                      ? 'bg-sky-500 border-white -translate-y-2 scale-105'
                      : chargingBtn === 'pass'
                        ? 'bg-emerald-500 border-[#F4C430] scale-105'
                        : 'bg-[#00A859]/95 border-emerald-200/80 active:scale-95'
                  }`}
                >
                  {chargingBtn === 'pass' && swipeLobActive
                    ? 'LOB ↗'
                    : scoreboard.setPiece.awaitingPlayer && scoreboard.setPiece.type === 'throwin'
                      ? 'INGOOI'
                      : scoreboard.setPiece.awaitingPlayer && scoreboard.setPiece.type === 'gk_hold'
                        ? 'GOOI'
                        : scoreboard.canHeader
                          ? 'KOP-PASS'
                          : scoreboard.homeHasBall
                            ? 'PASS'
                            : 'WISSEL'}
                </button>

                <button
                  type="button"
                  onPointerDown={(e) => handleActionPointerDown('shot', e)}
                  onPointerMove={handleActionPointerMove}
                  onPointerUp={handleActionPointerUp}
                  onPointerCancel={handleActionPointerUp}
                  className={`w-14 h-14 sm:w-16 sm:h-16 rounded-full border-2 text-white text-[11px] font-extrabold flex items-center justify-center shadow-lg transition-transform ${
                    chargingBtn === 'shot' && swipeLobActive
                      ? 'bg-sky-500 border-white -translate-y-2 scale-105'
                      : chargingBtn === 'shot'
                        ? chargeZone === 'over'
                          ? 'bg-red-600 border-white scale-110'
                          : 'bg-[#D92B2B] border-[#F4C430] scale-105'
                        : scoreboard.comboCharged
                          ? 'bg-gradient-to-br from-[#D92B2B] to-amber-500 border-[#F4C430] ring-2 ring-[#F4C430] animate-pulse active:scale-95'
                          : scoreboard.canHeader
                            ? 'bg-[#D92B2B] border-white ring-2 ring-[#F4C430]/80 animate-pulse active:scale-95'
                            : 'bg-[#D92B2B]/95 border-[#F4C430] active:scale-95'
                  }`}
                >
                  {chargingBtn === 'shot' && swipeLobActive
                    ? 'LOB ↗'
                    : scoreboard.setPiece.awaitingPlayer && scoreboard.setPiece.type === 'gk_hold'
                      ? 'UITTRAP'
                      : scoreboard.setPiece.awaitingPlayer && scoreboard.setPiece.type === 'corner'
                        ? 'VOORZET'
                        : scoreboard.comboCharged
                          ? 'KNAL!'
                          : scoreboard.canHeader
                            ? 'KOP!'
                            : 'SCHOT'}
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Pause / Halftime / Fulltime Overlay (hidden while awaitingKickoff overlay is shown) */}
      {scoreboard.status !== 'playing' && !(awaitingKickoff && scoreboard.status === 'paused') && (
        <div className="absolute inset-0 z-40 bg-[#0B1018]/92 overflow-y-auto touch-scroll-zone p-4 sm:p-6 safe-pt safe-pb flex items-center justify-center">
          <div className="w-full max-w-3xl rounded-2xl bg-[#121A26] border border-slate-700 p-5 sm:p-6 space-y-5 my-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div>
                <p className="text-xs font-semibold text-[#F4C430]">
                  {mode === 'tournament'
                    ? stageLabel
                    : stageLabel || (matchMode === 'futsal' ? 'Vriendschappelijke 5v5 Zaal' : 'Vriendschappelijke 8v8')} · Kapitein: {scoreboard.activeCaptainName}
                </p>
                <h2 className="font-display text-3xl font-extrabold text-white mt-0.5">
                  {scoreboard.status === 'halftime'
                    ? 'Ruststand'
                    : scoreboard.status === 'fulltime'
                      ? 'Eindsignaal'
                      : 'Wedstrijd Gepauzeerd'}
                </h2>
                {scoreboard.status === 'halftime' && (
                  <p className="text-xs font-medium text-sky-300 mt-1">
                    Na de rust wisselen beide teams van speelhelft en aanvalsrichting.
                  </p>
                )}
              </div>
              <div className="text-right font-mono-num text-2xl sm:text-3xl font-bold text-white">
                {scoreboard.homeScore} - {scoreboard.awayScore}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div className="p-3 rounded-xl bg-[#0B1018] border border-slate-800">
                <p className="text-[11px] text-slate-400">Balbezit</p>
                <p className="font-mono-num text-lg font-bold text-[#00A859] mt-0.5">
                  {scoreboard.homePossessionPct}%
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#0B1018] border border-slate-800">
                <p className="text-[11px] text-slate-400">Schoten (op doel)</p>
                <p className="font-mono-num text-lg font-bold text-white mt-0.5">
                  {scoreboard.homeShots} ({scoreboard.homeShotsOnTarget})
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#0B1018] border border-slate-800">
                <p className="text-[11px] text-slate-400">Passes</p>
                <p className="font-mono-num text-lg font-bold text-white mt-0.5">
                  {scoreboard.homePasses}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#0B1018] border border-slate-800">
                <p className="text-[11px] text-slate-400">Tackles</p>
                <p className="font-mono-num text-lg font-bold text-white mt-0.5">
                  {scoreboard.homeTackles}
                </p>
              </div>
            </div>

            {scoreboard.status === 'fulltime' && scoreboard.motmPlayer && (
              <div className="rounded-xl bg-[#19160A] border border-[#F4C430]/75 p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-[#F4C430]/20 border border-[#F4C430] flex items-center justify-center shrink-0">
                    <Trophy className="w-6 h-6 text-[#F4C430]" />
                  </div>
                  <div>
                    <p className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-[#F4C430] flex items-center gap-1">
                      <Award className="w-3.5 h-3.5" />
                      Man of the Match Podium
                    </p>
                    <h3 className="font-display text-xl font-extrabold text-white">
                      {scoreboard.motmPlayer.playerName}
                      {scoreboard.motmPlayer.isCaptain ? ' (C)' : ''}
                    </h3>
                    <p className="text-xs text-slate-300">
                      {scoreboard.motmPlayer.goals} goals · {scoreboard.motmPlayer.assists} assists · {scoreboard.motmPlayer.tackles} tackles · {scoreboard.motmPlayer.saves} reddingen
                    </p>
                  </div>
                </div>
                <div className="px-3.5 py-1.5 rounded-lg bg-[#F4C430] text-slate-950 font-mono-num text-lg font-extrabold shrink-0">
                  {scoreboard.motmPlayer.rating.toFixed(1)}
                </div>
              </div>
            )}

            {scoreboard.status === 'fulltime' && scoreboard.penaltyShootout?.winner && (
              <div className="rounded-xl bg-[#0B1811] border border-[#00A859]/70 px-4 py-3 flex items-center justify-between text-sm">
                <span className="font-bold text-white">
                  Uitslag Strafschoppenreeks
                </span>
                <span className="font-mono-num font-extrabold text-[#F4C430]">
                  {HOUTHALEN_CLUB.shortName} {scoreboard.penaltyShootout.homePenScore} - {scoreboard.penaltyShootout.awayPenScore} {opponent.shortName}
                </span>
              </div>
            )}

            {scoreboard.status === 'fulltime' && (() => {
              const bd = calculateMatchCoins(scoreboard, mode, stageLabel);
              return (
                <div className="rounded-xl bg-gradient-to-r from-[#1A2417] via-[#131C28] to-[#1A1A0E] border border-[#F4C430]/50 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Coins className="w-5 h-5 text-[#F4C430]" />
                      <h3 className="font-display text-lg font-bold text-white">
                        Munten Beloning ({AI_DIFFICULTY_CONFIGS[scoreboard.difficulty].label})
                      </h3>
                    </div>
                    <span className="font-mono-num text-xl font-extrabold text-[#F4C430]">
                      +{bd.totalCoins} Munten
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                    <div className="p-2 rounded-lg bg-[#0B1018]/80 border border-slate-800">
                      <p className="text-[10px] text-slate-400">Resultaat</p>
                      <p className="font-mono-num font-bold text-white">+{bd.resultCoins}</p>
                    </div>
                    <div className="p-2 rounded-lg bg-[#0B1018]/80 border border-slate-800">
                      <p className="text-[10px] text-slate-400">Doelpunten</p>
                      <p className="font-mono-num font-bold text-white">+{bd.goalCoins}</p>
                    </div>
                    <div className="p-2 rounded-lg bg-[#0B1018]/80 border border-slate-800">
                      <p className="text-[10px] text-slate-400">Clean Sheet</p>
                      <p className="font-mono-num font-bold text-white">+{bd.cleanSheetCoins}</p>
                    </div>
                    <div className="p-2 rounded-lg bg-[#0B1018]/80 border border-slate-800">
                      <p className="text-[10px] text-slate-400">
                        {mode === 'tournament' ? 'Beker & Combo' : 'Combo & Acties'}
                      </p>
                      <p className="font-mono-num font-bold text-[#00A859]">+{bd.skillBonusCoins + bd.tournamentCoins}</p>
                    </div>
                    <div className="p-2 rounded-lg bg-[#0B1018]/80 border border-slate-800">
                      <p className="text-[10px] text-slate-400">Niveau Factor</p>
                      <p className="font-mono-num font-bold text-[#F4C430]">×{bd.multiplier}</p>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-300">
                    Tip: besteed je munten in de <strong className="text-[#F4C430]">Clubwinkel</strong> aan extra stats, voetbalschoenen en accessoires!
                  </p>
                </div>
              );
            })()}

            {scoreboard.status !== 'fulltime' && !multiplayerRole && (
              <div className="space-y-3 border-t border-slate-800 pt-4">
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <ArrowLeftRight className="w-4 h-4 text-[#00A859]" />
                  Wissels (tik een basisspeler, dan een bankzitter)
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {starters.map((p, idx) => {
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedSubOut(selectedSubOut === p.id ? null : p.id)}
                        className={`p-2 rounded-lg border text-left text-xs transition-colors ${
                          selectedSubOut === p.id
                            ? 'bg-[#F4C430]/20 border-[#F4C430] text-white'
                            : 'bg-[#0B1018] border-slate-800 text-slate-200'
                        }`}
                      >
                        <span className="font-semibold block truncate">
                          {p.name} {p.id === captainId ? '(C)' : ''}
                        </span>
                        <span className={`text-[10px] ${idx === 0 ? 'text-[#D4E830]' : 'text-slate-400'}`}>
                          {idx === 0 ? 'DM · Doelman' : `${p.role} · Basis`}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {selectedSubOut && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
                    {bench.map((sub) => (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => handleSwapSub(sub.id)}
                        className="p-2 rounded-lg bg-[#00A859]/20 border border-[#00A859]/50 text-left text-xs text-white"
                      >
                        Inbrengen: <span className="font-bold">{sub.name}</span> ({sub.role})
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2 border-t border-slate-800 pt-4">
              <h3 className="text-xs font-semibold text-slate-400">
                Live Spelersbeoordelingen
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 max-h-40 overflow-y-auto">
                {scoreboard.playerStats.map((ps) => (
                  <div
                    key={ps.playerId}
                    className="p-2 rounded-lg bg-[#0B1018] border border-slate-800 flex items-center justify-between text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">
                        {ps.playerName}{ps.isCaptain ? ' (C)' : ''}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        {ps.goals}G · {ps.assists}A · {ps.tackles}T
                      </p>
                    </div>
                    <span className="font-mono-num font-bold text-[#F4C430]">
                      {ps.rating.toFixed(1)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3 pt-2">
              {scoreboard.status !== 'fulltime' && (
                <button
                  type="button"
                  onClick={onExitMatch}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white text-sm font-semibold"
                >
                  Wedstrijd Verlaten
                </button>
              )}

              {scoreboard.status === 'paused' && (
                <button
                  type="button"
                  onClick={() => engineRef.current?.setPaused(false)}
                  className="min-h-[46px] px-6 py-2.5 rounded-xl bg-[#00A859] text-white font-bold text-sm inline-flex items-center justify-center gap-2"
                >
                  <Play className="w-4 h-4 fill-current" />
                  Hervat Wedstrijd
                </button>
              )}

              {scoreboard.status === 'halftime' && (
                <button
                  type="button"
                  onClick={() => engineRef.current?.resumeSecondHalf()}
                  className="min-h-[46px] px-6 py-2.5 rounded-xl bg-[#00A859] text-white font-bold text-sm inline-flex items-center justify-center gap-2"
                >
                  <Play className="w-4 h-4 fill-current" />
                  Start 2e Helft
                </button>
              )}

              {scoreboard.status === 'fulltime' &&
                scoreboard.homeScore === scoreboard.awayScore &&
                !scoreboard.penaltyShootout?.winner && (
                  <button
                    type="button"
                    onClick={handleStartPenalties}
                    className="min-h-[48px] px-6 py-3 rounded-xl bg-[#00A859] hover:bg-emerald-500 text-white font-bold text-sm inline-flex items-center justify-center gap-2 shadow-lg shadow-[#00A859]/30"
                  >
                    <Trophy className="w-4 h-4" />
                    Speel Strafschoppenreeks!
                  </button>
                )}

              {scoreboard.status === 'fulltime' &&
                !(
                  mode === 'tournament' &&
                  !stageLabel.startsWith('Poule') &&
                  scoreboard.homeScore === scoreboard.awayScore &&
                  !scoreboard.penaltyShootout?.winner
                ) && (
                  <button
                    type="button"
                    onClick={handleConfirmFinish}
                    className="min-h-[48px] px-6 py-3 rounded-xl bg-[#F4C430] text-slate-950 font-bold text-sm inline-flex items-center justify-center gap-2"
                  >
                    Opslaan in Leaderboard & Doorgaan
                  </button>
                )}
            </div>

            <div className="pt-2 border-t border-white/5 flex items-center justify-between text-[11px] text-slate-500">
              <span>K. Houthalen VV U12</span>
              <span>
                Wedstrijdpartner:{' '}
                <a
                  href="https://itnmore.be"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-slate-400 hover:text-sky-400 font-medium transition-colors"
                >
                  ITnMore.be
                </a>
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

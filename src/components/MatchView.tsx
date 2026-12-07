import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Camera,
  Maximize2,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCw,
  ShieldCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { matchAudio } from '../audio/matchAudio';
import { HOUTHALEN_CLUB } from '../data/houthalenSquad';
import { MatchEngine3D } from '../engine/MatchEngine3D';
import {
  FormationId,
  LiveScoreboardState,
  OpponentTeam,
  PlayerProfile,
} from '../types/game';
import { ClubCrest } from './ClubCrest';

interface MatchViewProps {
  squad: PlayerProfile[];
  starterIds: string[];
  formation: FormationId;
  captainId: string;
  opponent: OpponentTeam;
  matchDurationSeconds: number;
  mode: 'friendly' | 'tournament';
  stageLabel: string;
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
  mode,
  stageLabel,
  onUpdateLineup,
  onFinishMatch,
  onExitMatch,
}) => {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<MatchEngine3D | null>(null);
  const keysHeldRef = useRef<Set<string>>(new Set());
  const joystickBaseRef = useRef<HTMLDivElement | null>(null);
  const joystickPointerIdRef = useRef<number | null>(null);

  const [joyOffset, setJoyOffset] = useState({ x: 0, y: 0 });
  const [contextLost, setContextLost] = useState(false);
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
  const pausedByPortraitRef = useRef<boolean>(false);

  const captainProfile = squad.find((p) => p.id === captainId) || squad[0];

  const [scoreboard, setScoreboard] = useState<LiveScoreboardState>({
    homeScore: 0,
    awayScore: 0,
    matchSeconds: 0,
    totalMatchSeconds: matchDurationSeconds,
    half: 1,
    status: 'playing',
    activeCaptainId: captainId,
    activeCaptainName: captainProfile.name,
    opponentName: opponent.name,
    opponentShort: opponent.shortName,
    opponentColor: opponent.primaryColor,
    controlledPlayerName: captainProfile.name,
    controlledPlayerNumber: captainProfile.number,
    controlledStamina: 100,
    homeHasBall: true,
    shotCharge: 0,
    cameraMode: 'tele',
    isReplay: false,
    coachMood: 'neutral',
    commentary: 'Aftrap in het Mijnstadion · Houthalen VV U12 aan de bal!',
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
  });

  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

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
      onScoreboardUpdate: (next) => setScoreboard(next),
      onContextLost: () => setContextLost(true),
    });
    engineRef.current = engine;

    if (window.innerHeight > window.innerWidth) {
      pausedByPortraitRef.current = true;
      engine.setPaused(true);
    }

    const orientationApi = screen?.orientation as unknown as {
      lock?: (mode: string) => Promise<void>;
      unlock?: () => void;
    };
    orientationApi?.lock?.('landscape').catch(() => {});

    return () => {
      orientationApi?.unlock?.();
      engine.dispose();
      engineRef.current = null;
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
          eng.setPaused(true);
        }
      } else if (pausedByPortraitRef.current) {
        pausedByPortraitRef.current = false;
        eng.setPaused(false);
      }
    };
    checkOrientation();
    window.addEventListener('resize', checkOrientation);
    window.addEventListener('orientationchange', checkOrientation);
    return () => {
      window.removeEventListener('resize', checkOrientation);
      window.removeEventListener('orientationchange', checkOrientation);
    };
  }, []);

  const handleRequestLandscapeFullscreen = async () => {
    try {
      await document.documentElement.requestFullscreen?.();
    } catch {
      // ignore if fullscreen blocked
    }
    try {
      const orientationApi = screen?.orientation as unknown as {
        lock?: (mode: string) => Promise<void>;
      };
      await orientationApi?.lock?.('landscape');
    } catch {
      // ignore if browser does not permit programmatic orientation lock
    }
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
      engineRef.current?.setMoveInput(kx, kz);
      engineRef.current?.setSprint(held.has('ShiftLeft') || held.has('ShiftRight'));
    };

    const onKeyDown = (e: KeyboardEvent) => {
      matchAudio.unlock();
      if (e.repeat) return;
      if (e.code === 'Escape') {
        engineRef.current?.setPaused(scoreboard.status === 'playing');
        return;
      }
      keysHeldRef.current.add(e.code);
      syncKeys();
      if (e.code === 'KeyJ' || e.code === 'KeyK') {
        engineRef.current?.triggerPassOrSwitch();
      } else if (e.code === 'KeyL') {
        engineRef.current?.triggerThroughOrTackle();
      } else if (e.code === 'KeyE' || e.code === 'KeyT') {
        engineRef.current?.triggerTackle();
      } else if (e.code === 'Space') {
        e.preventDefault();
        engineRef.current?.setChargingShot(true);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysHeldRef.current.delete(e.code);
      syncKeys();
      if (e.code === 'Space') {
        engineRef.current?.setChargingShot(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [scoreboard.status]);

  // Standard Gamepad API support (Xbox / PlayStation / Nintendo) like FIFAcher
  useEffect(() => {
    let raf = 0;
    let prevBtns: boolean[] = [];
    let wasShotHeld = false;

    const pollGamepad = () => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const gp = Array.from(pads).find((p) => p && p.connected);
      if (gp && engineRef.current) {
        const ax = Math.abs(gp.axes[0] || 0) > 0.16 ? gp.axes[0] : 0;
        const az = Math.abs(gp.axes[1] || 0) > 0.16 ? gp.axes[1] : 0;
        if (ax !== 0 || az !== 0) {
          engineRef.current.setMoveInput(ax, az);
        }
        const sprintBtn = Boolean(gp.buttons[5]?.pressed || gp.buttons[7]?.pressed);
        if (sprintBtn) engineRef.current.setSprint(true);

        const b0 = Boolean(gp.buttons[0]?.pressed); // Pass / Switch
        const b1 = Boolean(gp.buttons[1]?.pressed); // Shoot
        const b2 = Boolean(gp.buttons[2]?.pressed); // Tackle
        const b3 = Boolean(gp.buttons[3]?.pressed); // Through

        if (b0 && !prevBtns[0]) engineRef.current.triggerPassOrSwitch();
        if (b2 && !prevBtns[2]) engineRef.current.triggerTackle();
        if (b3 && !prevBtns[3]) engineRef.current.triggerThroughOrTackle();

        if (b1 && !wasShotHeld) {
          engineRef.current.setChargingShot(true);
          wasShotHeld = true;
        } else if (!b1 && wasShotHeld) {
          engineRef.current.setChargingShot(false);
          wasShotHeld = false;
        }
        prevBtns = [b0, b1, b2, b3];
      }
      raf = requestAnimationFrame(pollGamepad);
    };

    raf = requestAnimationFrame(pollGamepad);
    return () => cancelAnimationFrame(raf);
  }, []);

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
    engineRef.current?.setMoveInput(nx, ny);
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
    engineRef.current?.setMoveInput(0, 0);
  };

  const handleSwapSub = (benchId: string) => {
    if (!selectedSubOut || selectedSubOut === 'bram') return;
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

  return (
    <div className="fixed inset-0 w-full h-[100dvh] bg-[#0B1018] overflow-hidden touch-game-zone">
      {/* Isolated WebGL 3D Canvas Container */}
      <div ref={canvasMountRef} className="w-full h-full" />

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

      {isPortraitView && (
        <div className="absolute inset-0 z-50 bg-[#0B1018]/96 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-[#00A859]/20 border border-[#F4C430]/60 flex items-center justify-center">
            <RotateCw className="w-8 h-8 text-[#F4C430] animate-spin" style={{ animationDuration: '4s' }} />
          </div>
          <div className="space-y-1.5 max-w-xs">
            <h2 className="font-display text-2xl font-extrabold text-white">
              Speel alleen liggend
            </h2>
            <p className="text-sm text-slate-300">
              Draai je scherm horizontaal zodat je het volledige veld, Trainer Marniq en alle spelers goed ziet.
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
        </div>
      )}

      {/* Built-In TV Broadcast Scorebug (Top-Left) & Controls (Top-Right) */}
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
                  C · {scoreboard.activeCaptainName}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {scoreboard.isReplay && (
                <div className="px-2.5 py-0.5 rounded bg-[#D92B2B] text-white text-[10px] font-extrabold tracking-wider uppercase animate-pulse">
                  HERHALING
                </div>
              )}
              {scoreboard.coachMood !== 'neutral' && (
                <div
                  className={`px-2.5 py-0.5 rounded text-[10px] font-extrabold tracking-wide uppercase ${
                    scoreboard.coachMood === 'happy'
                      ? 'bg-[#00A859] text-white'
                      : 'bg-slate-800 border border-red-400/60 text-red-200'
                  }`}
                >
                  {scoreboard.coachMood === 'happy'
                    ? 'Trainer Marniq juicht!'
                    : 'Trainer Marniq baalt...'}
                </div>
              )}
            </div>
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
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
                const next = !voiceOn;
                matchAudio.setVoiceEnabled(next);
                setVoiceOn(next);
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
              onClick={() => engineRef.current?.setPaused(scoreboard.status === 'playing')}
              className="min-h-[38px] min-w-[38px] rounded-lg bg-[#0B1018]/90 border border-white/15 flex items-center justify-center text-white hover:bg-slate-800"
            >
              <Pause className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="sm:hidden mt-1 flex items-center justify-start">
          <div className="px-2.5 py-0.5 rounded bg-[#0B1018]/85 border border-white/10 text-[10px] font-semibold text-[#F4C430] flex items-center gap-1.5">
            <span>C · {scoreboard.activeCaptainName}</span>
            <span className="text-slate-500">·</span>
            <span className="text-slate-200">{stageLabel}</span>
          </div>
        </div>
      </div>

      {/* Sleek Lower-Third Goal Celebration Banner (never covers Trainer Marniq or center action!) */}
      {scoreboard.goalBanner && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 pointer-events-none max-w-[92vw]">
          <div
            className={`rounded-xl px-5 py-2 border shadow-2xl flex items-center gap-3 backdrop-blur-sm ${
              scoreboard.goalBanner.team === 'home'
                ? 'bg-[#00A859]/92 border-[#F4C430] text-white'
                : 'bg-[#0B1018]/92 border-red-500 text-white'
            }`}
          >
            <span className="font-display text-xl sm:text-2xl font-extrabold tracking-wider text-[#F4C430] shrink-0">
              DOELPUNT!
            </span>
            <span className="h-5 w-px bg-white/30 shrink-0" />
            <span className="text-xs sm:text-sm font-semibold truncate">
              {scoreboard.goalBanner.scorerName} ({scoreboard.goalBanner.minute}&apos;)
              {scoreboard.goalBanner.assistName
                ? ` · Assist: ${scoreboard.goalBanner.assistName}`
                : ''}
            </span>
          </div>
        </div>
      )}

      {/* Compact Non-Blocking Bottom HUD (hidden during goal cutscenes & replays so center view is 100% pure) */}
      {!scoreboard.goalBanner && !scoreboard.isReplay && (
        <div className="absolute bottom-2 left-1/2 -translate-x-1/2 z-20 pointer-events-none safe-pb flex flex-col items-center gap-1">
          <div className="px-3 py-0.5 rounded-md bg-[#0B1018]/78 border border-white/10 text-[10px] sm:text-[11px] text-slate-100 max-w-[54vw] truncate text-center shadow">
            {scoreboard.commentary}
          </div>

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
                        ent.isControlled ? 'ring-2 ring-[#F4C430] scale-125 z-10' : 'border border-black/50'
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
                    scoreboard.shotCharge > 0.05 ? 'bg-[#F4C430]' : 'bg-[#00A859]'
                  }`}
                  style={{
                    width: `${
                      scoreboard.shotCharge > 0.05
                        ? Math.round(scoreboard.shotCharge * 100)
                        : scoreboard.controlledStamina
                    }%`,
                  }}
                />
              </div>
            </div>
          </div>

          {!showTouchControls && (
            <p className="hidden lg:block text-center text-[10px] text-slate-300/85 whitespace-nowrap">
              WASD/Pijltjes: Bewegen · J/K: Pass/Wissel · L: Steekpass · E/T: Tackle · Spatie: Schot · Shift: Sprint
            </p>
          )}
        </div>
      )}

      {/* Dedicated FIFA Action Cluster (tucked cleanly in lower corners for unobstructed landscape pitch) */}
      {showTouchControls && scoreboard.status === 'playing' && !scoreboard.goalBanner && !scoreboard.isReplay && (
        <>
          {/* Left Thumb: Virtual Analog Joystick */}
          <div
            ref={joystickBaseRef}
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

          {/* Right Thumb: 5-Button FIFA Cluster with Dedicated TACKLE Button */}
          <div className="absolute bottom-3 right-3 sm:right-6 z-20 flex flex-col items-end gap-1.5 touch-game-zone safe-pb">
            {/* Dedicated TACKLE & SPRINT top row */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  matchAudio.unlock();
                  engineRef.current?.triggerTackle();
                }}
                className="w-14 h-11 sm:w-16 sm:h-12 rounded-xl bg-[#F4C430] border-2 border-amber-200 active:scale-95 text-slate-950 text-[11px] font-extrabold tracking-wide flex items-center justify-center shadow-lg shadow-[#F4C430]/25"
              >
                TACKLE
              </button>

              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  matchAudio.unlock();
                  engineRef.current?.setSprint(true);
                }}
                onPointerUp={() => engineRef.current?.setSprint(false)}
                onPointerCancel={() => engineRef.current?.setSprint(false)}
                className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-slate-900/90 border-2 border-slate-400/60 active:scale-95 text-white text-[10px] font-bold flex items-center justify-center shadow-lg"
              >
                SPRINT
              </button>
            </div>

            {/* Bottom FIFA Arc: STEEK / PASS / SCHOT */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  matchAudio.unlock();
                  engineRef.current?.triggerThroughOrTackle();
                }}
                className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-sky-600/95 border-2 border-sky-300/70 active:scale-95 text-white text-[10px] font-bold flex items-center justify-center shadow-lg"
              >
                STEEK
              </button>

              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  matchAudio.unlock();
                  engineRef.current?.triggerPassOrSwitch();
                }}
                className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-[#00A859]/95 border-2 border-emerald-200/80 active:scale-95 text-white text-[11px] font-bold flex items-center justify-center shadow-lg"
              >
                {scoreboard.homeHasBall ? 'PASS' : 'WISSEL'}
              </button>

              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  matchAudio.unlock();
                  engineRef.current?.setChargingShot(true);
                }}
                onPointerUp={() => engineRef.current?.setChargingShot(false)}
                onPointerCancel={() => engineRef.current?.setChargingShot(false)}
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-[#D92B2B]/95 border-2 border-[#F4C430] active:scale-95 text-white text-[11px] font-extrabold flex items-center justify-center shadow-lg"
              >
                SCHOT
              </button>
            </div>
          </div>
        </>
      )}

      {/* Pause / Halftime / Fulltime Overlay */}
      {scoreboard.status !== 'playing' && (
        <div className="absolute inset-0 z-40 bg-[#0B1018]/92 overflow-y-auto p-4 sm:p-6 safe-pt safe-pb flex items-center justify-center">
          <div className="w-full max-w-3xl rounded-2xl bg-[#121A26] border border-slate-700 p-5 sm:p-6 space-y-5 my-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div>
                <p className="text-xs font-semibold text-[#F4C430]">
                  {mode === 'tournament' ? stageLabel : 'Vriendschappelijke 8v8'} · Kapitein: {scoreboard.activeCaptainName}
                </p>
                <h2 className="font-display text-3xl font-extrabold text-white mt-0.5">
                  {scoreboard.status === 'halftime'
                    ? 'Ruststand'
                    : scoreboard.status === 'fulltime'
                      ? 'Eindsignaal'
                      : 'Wedstrijd Gepauzeerd'}
                </h2>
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

            {scoreboard.status !== 'fulltime' && (
              <div className="space-y-3 border-t border-slate-800 pt-4">
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <ArrowLeftRight className="w-4 h-4 text-[#00A859]" />
                  Wissels (tik een basisspeler, dan een bankzitter)
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {starters.map((p, idx) => {
                    const lockedDef = p.id === 'bram';
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={lockedDef}
                        onClick={() => {
                          if (!lockedDef) setSelectedSubOut(selectedSubOut === p.id ? null : p.id);
                        }}
                        className={`p-2 rounded-lg border text-left text-xs transition-colors ${
                          lockedDef
                            ? 'bg-[#0B1018]/70 border-slate-800/80 text-slate-400 cursor-not-allowed'
                            : selectedSubOut === p.id
                              ? 'bg-[#F4C430]/20 border-[#F4C430] text-white'
                              : 'bg-[#0B1018] border-slate-800 text-slate-200'
                        }`}
                      >
                        <span className="font-semibold block truncate">
                          {p.name} {p.id === captainId ? '(C)' : ''}
                        </span>
                        <span className={`text-[10px] ${idx === 0 ? 'text-[#D4E830]' : 'text-slate-400'}`}>
                          {idx === 0
                            ? 'DM · Doelman'
                            : lockedDef
                              ? 'VER · Vaste verdediger'
                              : `${p.role} · Basis`}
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

              {scoreboard.status === 'fulltime' && (
                <button
                  type="button"
                  onClick={handleConfirmFinish}
                  className="min-h-[48px] px-6 py-3 rounded-xl bg-[#F4C430] text-slate-950 font-bold text-sm inline-flex items-center justify-center gap-2"
                >
                  Opslaan in Leaderboard & Doorgaan
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { Check, Copy, Loader2, Play, Share2, Shield, Swords, Users, X } from 'lucide-react';
import { LIMBURG_OPPONENTS } from '../data/houthalenSquad';
import { AI_DIFFICULTY_CONFIGS } from '../services/coinsService';
import { multiplayerSession } from '../services/multiplayerService';
import {
  AiDifficulty,
  FormationId,
  MultiplayerMode,
  MultiplayerRoomState,
} from '../types/game';

interface MultiplayerModalProps {
  isOpen: boolean;
  initialRoomCode?: string | null;
  captainId: string;
  captainName: string;
  formation: FormationId;
  starterIds: string[];
  durationSeconds: number;
  difficulty: AiDifficulty;
  selectedOpponentId: string;
  onClose: () => void;
  onMatchStarted: (room: MultiplayerRoomState) => void;
}

const DIFFICULTY_LIST: AiDifficulty[] = ['easy', 'normal', 'hard'];

export const MultiplayerModal: React.FC<MultiplayerModalProps> = ({
  isOpen,
  initialRoomCode,
  captainId,
  captainName,
  formation,
  starterIds,
  durationSeconds,
  difficulty,
  selectedOpponentId,
  onClose,
  onMatchStarted,
}) => {
  const [tab, setTab] = useState<'create' | 'join'>(initialRoomCode ? 'join' : 'create');
  const [mpMode, setMpMode] = useState<MultiplayerMode>('coop');
  const [mpDifficulty, setMpDifficulty] = useState<AiDifficulty>(difficulty);
  const [mpOpponentId, setMpOpponentId] = useState<string>(selectedOpponentId);
  const [joinCode, setJoinCode] = useState<string>(initialRoomCode || '');
  const [room, setRoom] = useState<MultiplayerRoomState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!room) {
      setMpDifficulty(difficulty);
      setMpOpponentId(selectedOpponentId);
    }
  }, [difficulty, selectedOpponentId, room]);

  useEffect(() => {
    if (initialRoomCode) {
      setTab('join');
      setJoinCode(initialRoomCode.replace(/\D/g, '').slice(0, 4));
    }
  }, [initialRoomCode]);

  useEffect(() => {
    if (!isOpen) return;

    multiplayerSession.setCallbacks({
      onRoomState: (nextRoom) => {
        setRoom(nextRoom);
        setError(null);
      },
      onMatchStarted: (startedRoom) => {
        setRoom(startedRoom);
        onMatchStarted(startedRoom);
      },
      onError: (msg) => {
        setError(msg);
        setBusy(false);
      },
      onRoomClosed: (reason) => {
        setError(reason);
        setRoom(null);
        setBusy(false);
      },
    });
  }, [isOpen, onMatchStarted]);

  const lastSyncedSigRef = React.useRef<string>('');
  const activeRoomCode = room?.roomCode ?? null;

  // Keep room config synced if player already sits in lobby (avoid looping on room updates)
  useEffect(() => {
    if (!isOpen || !activeRoomCode) {
      lastSyncedSigRef.current = '';
      return;
    }
    const myRole = multiplayerSession.getRole();
    const sig = JSON.stringify({
      activeRoomCode,
      myRole,
      captainId,
      captainName,
      formation,
      starterIds,
      ...(myRole === 'host' ? { mpMode, mpDifficulty, mpOpponentId } : {}),
    });
    if (lastSyncedSigRef.current === sig) return;
    lastSyncedSigRef.current = sig;

    multiplayerSession
      .updateConfig(
        { captainId, captainName, formation, starterIds },
        myRole === 'host'
          ? { mode: mpMode, difficulty: mpDifficulty, opponentId: mpOpponentId }
          : undefined
      )
      .catch(() => {});
  }, [
    isOpen,
    activeRoomCode,
    captainId,
    captainName,
    formation,
    starterIds,
    mpMode,
    mpDifficulty,
    mpOpponentId,
  ]);

  if (!isOpen) return null;

  const handleCreateRoom = async () => {
    setBusy(true);
    setError(null);
    try {
      const created = await multiplayerSession.createRoom(
        {
          captainId,
          captainName,
          formation,
          starterIds,
        },
        durationSeconds,
        {
          mode: mpMode,
          difficulty: mpDifficulty,
          opponentId: mpOpponentId,
        }
      );
      setRoom(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kon geen kamer aanmaken.');
    } finally {
      setBusy(false);
    }
  };

  const handleJoinRoom = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned = joinCode.replace(/\D/g, '').slice(0, 4);
    if (cleaned.length !== 4) {
      setError('Vul een 4-cijferige kamercode in.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const joined = await multiplayerSession.joinRoom(cleaned, {
        captainId,
        captainName,
        formation,
        starterIds,
      });
      setRoom(joined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kamer niet gevonden of al gestart.');
    } finally {
      setBusy(false);
    }
  };

  const effectiveMode: MultiplayerMode = room ? room.mode || '1v1' : mpMode;
  const effectiveDiff: AiDifficulty = room?.difficulty || mpDifficulty;
  const effectiveOpponentId = room?.opponentId || mpOpponentId;
  const effectiveOpponent =
    LIMBURG_OPPONENTS.find((o) => o.id === effectiveOpponentId) || LIMBURG_OPPONENTS[0];

  const handleShareCode = async () => {
    if (!room) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${room.roomCode}`;
    const shareText =
      effectiveMode === 'coop'
        ? `Speel samen Co-Op met ${captainName} in K. Houthalen VV U12! Kamercode: ${room.roomCode}`
        : `Speel 1v1 tegen Kapitein ${captainName} in K. Houthalen VV U12! Kamercode: ${room.roomCode}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title:
            effectiveMode === 'coop'
              ? 'Houthalen VV U12 · Co-Op Multiplayer'
              : 'Houthalen VV U12 · 1v1 Multiplayer',
          text: shareText,
          url,
        });
        return;
      } catch {
        // user cancelled or share unsupported, fall back to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setError(`Deel code ${room.roomCode} met je vriend.`);
    }
  };

  const handleStartMatch = async () => {
    setBusy(true);
    setError(null);
    try {
      await multiplayerSession.startMatch();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kon wedstrijd niet starten.');
      setBusy(false);
    }
  };

  const handleCloseModal = () => {
    if (room && room.status !== 'playing') {
      multiplayerSession.leaveRoom();
      setRoom(null);
    }
    setError(null);
    setBusy(false);
    onClose();
  };

  const role = multiplayerSession.getRole();

  return (
    <div className="fixed inset-0 z-50 bg-[#0B1018]/90 flex items-center justify-center p-4 safe-pt safe-pb overflow-y-auto">
      <div className="w-full max-w-md rounded-2xl bg-[#121A26] border border-slate-700 shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 bg-[#0E141E]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#00A859]/20 border border-[#00A859]/50 flex items-center justify-center">
              <Users className="w-5 h-5 text-[#00A859]" />
            </div>
            <div>
              <h2 className="font-display text-xl font-extrabold text-white leading-tight">
                Multiplayer (Co-Op &amp; 1v1)
              </h2>
              <p className="text-[11px] text-slate-400">
                Speel samen in één team of tegen elkaar · Via 4-cijferige code
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCloseModal}
            aria-label="Sluiten"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-800/80 hover:bg-slate-700 flex items-center justify-center text-slate-300 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Active Captain Badge */}
          <div className="rounded-xl bg-[#0B1018] border border-slate-800 px-3.5 py-2.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#F4C430]" />
              <span className="text-xs text-slate-300">Jouw Gekozen Speler:</span>
            </div>
            <span className="font-display text-sm font-bold text-[#F4C430]">
              {captainName} · {formation}
            </span>
          </div>

          {!room ? (
            <>
              {/* Create vs Join Switcher */}
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0B1018] border border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setTab('create');
                    setError(null);
                  }}
                  className={`min-h-[40px] rounded-lg text-xs font-bold transition-colors ${
                    tab === 'create'
                      ? 'bg-[#00A859] text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Kamer Maken
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('join');
                    setError(null);
                  }}
                  className={`min-h-[40px] rounded-lg text-xs font-bold transition-colors ${
                    tab === 'join'
                      ? 'bg-[#F4C430] text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Meedoen met Code
                </button>
              </div>

              {tab === 'create' ? (
                <div className="space-y-3.5 pt-1">
                  {/* Co-Op vs 1v1 Mode Picker */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setMpMode('coop')}
                      className={`p-3 rounded-xl border text-left transition-colors ${
                        mpMode === 'coop'
                          ? 'bg-[#0E2419] border-[#00A859] text-white'
                          : 'bg-[#0B1018] border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-display text-sm font-extrabold">
                        <Users className="w-4 h-4 text-[#00A859]" />
                        <span>Co-Op · Samen</span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1 leading-snug">
                        Samen voor Houthalen tegen de AI-tegenstander
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMpMode('1v1')}
                      className={`p-3 rounded-xl border text-left transition-colors ${
                        mpMode === '1v1'
                          ? 'bg-[#101C2E] border-sky-400 text-white'
                          : 'bg-[#0B1018] border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-display text-sm font-extrabold">
                        <Swords className="w-4 h-4 text-sky-400" />
                        <span>1v1 · Duel</span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1 leading-snug">
                        Speel rechtstreeks tegen je vriend
                      </p>
                    </button>
                  </div>

                  {mpMode === 'coop' && (
                    <div className="rounded-xl bg-[#0B1018] border border-slate-800 p-3 space-y-2.5">
                      <div>
                        <label
                          htmlFor="mp-coop-opponent"
                          className="block text-[11px] font-semibold text-slate-400 mb-1"
                        >
                          Tegenstander (AI)
                        </label>
                        <select
                          id="mp-coop-opponent"
                          value={mpOpponentId}
                          onChange={(e) => setMpOpponentId(e.target.value)}
                          className="w-full min-h-[38px] px-2.5 rounded-lg bg-[#121A26] border border-slate-700 text-xs font-semibold text-white focus:border-[#00A859] focus:outline-none"
                        >
                          {LIMBURG_OPPONENTS.map((opp) => (
                            <option key={opp.id} value={opp.id}>
                              {opp.name} ({opp.rating})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <span className="block text-[11px] font-semibold text-slate-400 mb-1">
                          Niveau
                        </span>
                        <div className="grid grid-cols-3 gap-1.5">
                          {DIFFICULTY_LIST.map((diffKey) => {
                            const cfg = AI_DIFFICULTY_CONFIGS[diffKey];
                            const active = mpDifficulty === diffKey;
                            return (
                              <button
                                key={diffKey}
                                type="button"
                                onClick={() => setMpDifficulty(diffKey)}
                                className={`min-h-[34px] rounded-lg border text-[11px] font-bold transition-colors ${
                                  active
                                    ? 'bg-[#F4C430]/20 border-[#F4C430] text-[#F4C430]'
                                    : 'bg-[#121A26] border-slate-800 text-slate-400 hover:text-white'
                                }`}
                              >
                                {cfg.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}

                  <p className="text-xs text-slate-300 leading-relaxed text-center">
                    {mpMode === 'coop'
                      ? 'Maak een Co-Op kamer aan en speel samen op één veld voor Houthalen VV U12 — jullie bouwen samen aan de 3x Pass Combo en verdienen allebei munten!'
                      : 'Maak een speelkamer aan en deel de 4-cijferige code via WhatsApp of je scherm. Jij speelt als Thuis-team (Groen/Geel).'}
                  </p>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleCreateRoom}
                    className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#00A859] hover:bg-emerald-500 disabled:opacity-60 text-white font-bold text-sm inline-flex items-center justify-center gap-2 shadow-lg shadow-[#00A859]/25"
                  >
                    {busy ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Kamer aanmaken...
                      </>
                    ) : (
                      <>
                        <Users className="w-4 h-4" />
                        {mpMode === 'coop' ? 'Maak Co-Op Kamercode' : 'Maak 1v1 Kamercode'}
                      </>
                    )}
                  </button>
                </div>
              ) : (
                <form onSubmit={handleJoinRoom} className="space-y-3 pt-1">
                  <div>
                    <label
                      htmlFor="mp-room-code"
                      className="block text-xs font-medium text-slate-400 mb-1.5"
                    >
                      4-cijferige kamercode van je vriend
                    </label>
                    <input
                      id="mp-room-code"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={4}
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="1234"
                      className="w-full min-h-[54px] px-4 rounded-xl bg-[#0B1018] border border-slate-700 focus:border-[#F4C430] text-center font-mono-num text-3xl font-extrabold tracking-[0.4em] text-white focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy || joinCode.length !== 4}
                    className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#F4C430] hover:bg-amber-300 disabled:opacity-50 text-slate-950 font-extrabold text-sm inline-flex items-center justify-center gap-2"
                  >
                    {busy ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Verbinden...
                      </>
                    ) : (
                      <>
                        <Play className="w-4 h-4 fill-current" />
                        Kamer Joinen
                      </>
                    )}
                  </button>
                </form>
              )}
            </>
          ) : (
            /* Active Lobby View (Host or Guest joined) */
            <div className="space-y-4">
              <div className="rounded-xl bg-[#0B1018] border border-[#00A859]/45 p-4 text-center space-y-2">
                <div className="flex items-center justify-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase tracking-wider ${
                      effectiveMode === 'coop'
                        ? 'bg-[#00A859]/20 border border-[#00A859]/60 text-[#00A859]'
                        : 'bg-sky-500/20 border border-sky-400/60 text-sky-300'
                    }`}
                  >
                    {effectiveMode === 'coop' ? 'CO-OP · SAMEN IN 1 TEAM' : '1v1 · TEGEN ELKAAR'}
                  </span>
                </div>
                <p className="font-mono-num text-4xl font-extrabold tracking-[0.28em] text-[#F4C430]">
                  {room.roomCode}
                </p>
                {role === 'host' && (
                  <button
                    type="button"
                    onClick={handleShareCode}
                    className="mt-1 min-h-[38px] px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#00A859]" />
                        Link gekopieerd!
                      </>
                    ) : (
                      <>
                        {typeof navigator !== 'undefined' && 'share' in navigator ? (
                          <Share2 className="w-3.5 h-3.5 text-[#F4C430]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-[#F4C430]" />
                        )}
                        Deel uitnodigingslink
                      </>
                    )}
                  </button>
                )}
              </div>

              {/* Host Mode & Co-Op Settings Switcher in Lobby */}
              {role === 'host' && (
                <div className="rounded-xl bg-[#0B1018] border border-slate-800 p-3 space-y-2.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setMpMode('coop')}
                      className={`min-h-[34px] rounded-lg text-xs font-bold transition-colors ${
                        mpMode === 'coop'
                          ? 'bg-[#00A859] text-white'
                          : 'bg-[#121A26] text-slate-400 hover:text-white'
                      }`}
                    >
                      Co-Op · Samen
                    </button>
                    <button
                      type="button"
                      onClick={() => setMpMode('1v1')}
                      className={`min-h-[34px] rounded-lg text-xs font-bold transition-colors ${
                        mpMode === '1v1'
                          ? 'bg-sky-500 text-slate-950'
                          : 'bg-[#121A26] text-slate-400 hover:text-white'
                      }`}
                    >
                      1v1 · Tegen Elkaar
                    </button>
                  </div>
                  {mpMode === 'coop' && (
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={mpOpponentId}
                        onChange={(e) => setMpOpponentId(e.target.value)}
                        aria-label="Co-Op tegenstander"
                        className="min-h-[34px] px-2 rounded-lg bg-[#121A26] border border-slate-700 text-[11px] font-semibold text-white focus:outline-none"
                      >
                        {LIMBURG_OPPONENTS.map((opp) => (
                          <option key={opp.id} value={opp.id}>
                            {opp.shortName} · {opp.name}
                          </option>
                        ))}
                      </select>
                      <select
                        value={mpDifficulty}
                        onChange={(e) => setMpDifficulty(e.target.value as AiDifficulty)}
                        aria-label="Co-Op niveau"
                        className="min-h-[34px] px-2 rounded-lg bg-[#121A26] border border-slate-700 text-[11px] font-semibold text-[#F4C430] focus:outline-none"
                      >
                        {DIFFICULTY_LIST.map((d) => (
                          <option key={d} value={d}>
                            {AI_DIFFICULTY_CONFIGS[d].label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              {/* Matchup Card */}
              {effectiveMode === 'coop' && (
                <div className="rounded-xl bg-[#0B1018] border border-slate-800 px-3.5 py-2 flex items-center justify-between text-xs">
                  <span className="text-slate-300 font-semibold">
                    Samen tegen <strong className="text-white">{effectiveOpponent.name}</strong>
                  </span>
                  <span className="font-bold text-[#F4C430]">
                    {AI_DIFFICULTY_CONFIGS[effectiveDiff].label}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-[#0E1E16] border border-[#00A859]/50">
                  <p className="text-[10px] font-bold uppercase text-[#F4C430]">
                    {effectiveMode === 'coop' ? 'Speler 1 (Host · Geel)' : 'Thuis (Groen/Geel)'}
                  </p>
                  <p className="font-display text-base font-bold text-white truncate mt-0.5">
                    {room.host.captainName} (C)
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {effectiveMode === 'coop' ? `Houthalen · ${room.host.formation}` : room.host.formation}
                  </p>
                </div>

                <div
                  className={`p-3 rounded-xl border ${
                    room.guest
                      ? effectiveMode === 'coop'
                        ? 'bg-[#0E1E28] border-sky-400/60'
                        : 'bg-[#101C2E] border-sky-400/50'
                      : 'bg-[#0B1018] border-slate-800'
                  }`}
                >
                  <p className="text-[10px] font-bold uppercase text-sky-400">
                    {effectiveMode === 'coop' ? 'Speler 2 (Partner · Blauw)' : 'Uit (Blauw/Wit)'}
                  </p>
                  {room.guest ? (
                    <>
                      <p className="font-display text-base font-bold text-white truncate mt-0.5">
                        {room.guest.captainName}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {effectiveMode === 'coop' ? 'Speelt mee in Houthalen!' : room.guest.formation}
                      </p>
                    </>
                  ) : (
                    <div className="flex items-center gap-1.5 mt-1 text-xs text-slate-400">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400 shrink-0" />
                      <span>Wachten...</span>
                    </div>
                  )}
                </div>
              </div>

              {role === 'host' ? (
                <button
                  type="button"
                  disabled={!room.guest || busy}
                  onClick={handleStartMatch}
                  className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#00A859] hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-lg shadow-[#00A859]/25"
                >
                  <Play className="w-4 h-4 fill-current" />
                  {room.guest
                    ? effectiveMode === 'coop'
                      ? 'Start Co-Op Wedstrijd'
                      : 'Start 1v1 Wedstrijd'
                    : 'Wachten tot vriend de code invult...'}
                </button>
              ) : (
                <div className="rounded-xl bg-[#0B1018] border border-sky-500/40 px-4 py-3 text-center text-xs text-sky-200 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>
                    Verbonden! Wachten tot {room.host.captainName} op &ldquo;
                    {effectiveMode === 'coop' ? 'Start Co-Op Wedstrijd' : 'Start 1v1 Wedstrijd'}
                    &rdquo; tikt...
                  </span>
                </div>
              )}
            </div>
          )}

          {error && (
            <p className="rounded-xl bg-red-950/60 border border-red-500/40 px-3.5 py-2.5 text-xs text-red-200 text-center">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

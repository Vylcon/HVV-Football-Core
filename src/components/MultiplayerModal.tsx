import React, { useEffect, useState } from 'react';
import { Check, Copy, Loader2, Play, Share2, Shield, Users, X } from 'lucide-react';
import { multiplayerSession } from '../services/multiplayerService';
import { FormationId, MultiplayerRoomState } from '../types/game';

interface MultiplayerModalProps {
  isOpen: boolean;
  initialRoomCode?: string | null;
  captainId: string;
  captainName: string;
  formation: FormationId;
  starterIds: string[];
  durationSeconds: number;
  onClose: () => void;
  onMatchStarted: (room: MultiplayerRoomState) => void;
}

export const MultiplayerModal: React.FC<MultiplayerModalProps> = ({
  isOpen,
  initialRoomCode,
  captainId,
  captainName,
  formation,
  starterIds,
  durationSeconds,
  onClose,
  onMatchStarted,
}) => {
  const [tab, setTab] = useState<'create' | 'join'>(initialRoomCode ? 'join' : 'create');
  const [joinCode, setJoinCode] = useState<string>(initialRoomCode || '');
  const [room, setRoom] = useState<MultiplayerRoomState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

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

  // Keep room config synced if player already sits in lobby
  useEffect(() => {
    if (!isOpen || !room) return;
    multiplayerSession
      .updateConfig({ captainId, captainName, formation, starterIds })
      .catch(() => {});
  }, [isOpen, room, captainId, captainName, formation, starterIds]);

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
        durationSeconds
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

  const handleShareCode = async () => {
    if (!room) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${room.roomCode}`;
    const shareText = `Speel 1v1 tegen Kapitein ${captainName} in K. Houthalen VV U12! Kamercode: ${room.roomCode}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Houthalen VV U12 · 1v1 Multiplayer',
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
    <div className="fixed inset-0 z-50 bg-[#0B1018]/85 backdrop-blur-sm flex items-center justify-center p-4 safe-pt safe-pb">
      <div className="w-full max-w-md rounded-2xl bg-[#121A26] border border-slate-700 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 bg-[#0E141E]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#00A859]/20 border border-[#00A859]/50 flex items-center justify-center">
              <Users className="w-5 h-5 text-[#00A859]" />
            </div>
            <div>
              <h2 className="font-display text-xl font-extrabold text-white leading-tight">
                1v1 Multiplayer
              </h2>
              <p className="text-[11px] text-slate-400">
                Geen account nodig · Direct via 4-cijferige code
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
              <span className="text-xs text-slate-300">Jouw Kapitein (C):</span>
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
                <div className="space-y-3 text-center pt-1">
                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                    Maak een speelkamer aan en deel de 4-cijferige code via WhatsApp of je scherm. Jij speelt als Thuis-team (Groen/Geel).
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
                        Nieuwe Kamercode Maken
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
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Kamercode
                </p>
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

              {/* Matchup Card */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-[#0E1E16] border border-[#00A859]/50">
                  <p className="text-[10px] font-bold uppercase text-[#00A859]">
                    Thuis (Groen/Geel)
                  </p>
                  <p className="font-display text-base font-bold text-white truncate mt-0.5">
                    {room.host.captainName} (C)
                  </p>
                  <p className="text-[11px] text-slate-400">{room.host.formation}</p>
                </div>

                <div
                  className={`p-3 rounded-xl border ${
                    room.guest
                      ? 'bg-[#101C2E] border-sky-400/50'
                      : 'bg-[#0B1018] border-slate-800'
                  }`}
                >
                  <p className="text-[10px] font-bold uppercase text-sky-400">
                    Uit (Blauw/Wit)
                  </p>
                  {room.guest ? (
                    <>
                      <p className="font-display text-base font-bold text-white truncate mt-0.5">
                        {room.guest.captainName} (C)
                      </p>
                      <p className="text-[11px] text-slate-400">{room.guest.formation}</p>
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
                    ? 'Start 1v1 Wedstrijd'
                    : 'Wachten tot vriend de code invult...'}
                </button>
              ) : (
                <div className="rounded-xl bg-[#0B1018] border border-sky-500/40 px-4 py-3 text-center text-xs text-sky-200 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>
                    Verbonden! Wachten tot {room.host.captainName} op &ldquo;Start Wedstrijd&rdquo; tikt...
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

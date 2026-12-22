import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Cloud,
  Crown,
  ExternalLink,
  Info,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Swords,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { LIMBURG_OPPONENTS } from '../data/houthalenSquad';
import { ResetLeaderboardResult } from '../services/leaderboardService';
import {
  CaptainChallenge,
  CaptainDuelRecord,
  CaptainLeaderboardStat,
  LeaderboardEntry,
  PlayerProfile,
  PlayerSeasonStat,
  PresenceStatus,
} from '../types/game';

const FIRESTORE_CONSOLE_URL =
  'https://console.firebase.google.com/project/gen-lang-client-0425797603/firestore/databases/ai-studio-a30cfd8d-a02e-4de5-b716-0285bd516073/data';

interface LeaderboardViewProps {
  captainBoard: CaptainLeaderboardStat[];
  currentCaptainId: string;
  squad: PlayerProfile[];
  entries: LeaderboardEntry[];
  playerStats: PlayerSeasonStat[];
  challenges: CaptainChallenge[];
  duelRecords: Record<string, CaptainDuelRecord>;
  presenceStatusMap: Record<string, PresenceStatus>;
  challengeBusyId: string | null;
  loading: boolean;
  resetting: boolean;
  pendingCount: number;
  onSyncPending: () => void;
  onRefresh: () => void;
  onChallengePlayer: (player: PlayerProfile) => void;
  onAcceptChallenge: (challenge: CaptainChallenge) => void;
  onDeclineChallenge: (challenge: CaptainChallenge) => void;
  onCancelChallenge: (challenge: CaptainChallenge) => void;
  onResetLeaderboard: () => Promise<ResetLeaderboardResult>;
  onClearLocalLeaderboard: () => void;
}

export const LeaderboardView: React.FC<LeaderboardViewProps> = ({
  captainBoard,
  currentCaptainId,
  squad,
  entries,
  playerStats,
  challenges,
  duelRecords,
  presenceStatusMap,
  challengeBusyId,
  loading,
  resetting,
  pendingCount,
  onSyncPending,
  onRefresh,
  onChallengePlayer,
  onAcceptChallenge,
  onDeclineChallenge,
  onCancelChallenge,
  onResetLeaderboard,
  onClearLocalLeaderboard,
}) => {
  const [subTab, setSubTab] = useState<'captains' | 'duels' | 'matches' | 'players'>('captains');
  const [showScoringInfo, setShowScoringInfo] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [resetError, setResetError] = useState<{ message: string; code?: string } | null>(null);
  const resetDialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (confirmResetOpen) {
      resetDialogRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [confirmResetOpen]);

  const sortedCaptains = [...captainBoard].sort(
    (a, b) =>
      b.captainPoints - a.captainPoints ||
      b.captainWins - a.captainWins ||
      b.bestMatchPoints - a.bestMatchPoints ||
      b.goalsScored - b.goalsConceded - (a.goalsScored - a.goalsConceded) ||
      a.playerName.localeCompare(b.playerName)
  );

  const sortedPlayers = [...playerStats].sort(
    (a, b) => b.mvpPoints - a.mvpPoints || b.goals - a.goals || b.assists - a.assists
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5 pb-24 md:pb-12">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <p className="text-xs font-medium text-[#00A859]">
            Gedeeld Cloud Klassement · Automatisch zonder inloggen
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white mt-1">
            Kapiteins Leaderboard
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-2xl">
            Kies jezelf als Kapitein (C) vóór de aftrap. Elke gespeelde wedstrijd telt direct mee voor jouw naam — voor alle 14 teamleden, zonder login.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowScoringInfo((v) => !v)}
            aria-expanded={showScoringInfo}
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#121A26] border border-[#F4C430]/40 text-xs font-semibold text-[#F4C430] inline-flex items-center gap-2"
          >
            <Info className="w-4 h-4" />
            Puntentelling
          </button>

          {pendingCount > 0 && (
            <button
              type="button"
              onClick={onSyncPending}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#F4C430] text-slate-950 text-xs font-bold inline-flex items-center gap-2"
            >
              <Cloud className="w-4 h-4" />
              Synchroniseer ({pendingCount})
            </button>
          )}

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading || resetting}
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#00A859] hover:bg-[#059669] disabled:opacity-60 text-xs font-bold text-white inline-flex items-center gap-2 shadow-md shadow-[#00A859]/20 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Vernieuwen
          </button>
        </div>
      </div>

      {showScoringInfo && (
        <div className="rounded-2xl bg-[#141D18] border border-[#F4C430]/40 p-4 text-xs sm:text-sm text-slate-200 space-y-1.5 leading-relaxed">
          <p className="font-bold text-[#F4C430]">Zo werkt het Kapiteins Leaderboard:</p>
          <p>
            1. Kies op het startscherm jouw naam als <span className="font-semibold text-white">Kapitein (C)</span>.
          </p>
          <p>
            2. Na elke wedstrijd worden jouw punten automatisch zonder inloggen opgeslagen onder jouw naam.
          </p>
          <p className="text-slate-300">
            Punten per match: <span className="text-white font-semibold">Winst +100</span> ·{' '}
            <span className="text-white font-semibold">Gelijk +45</span> ·{' '}
            <span className="text-white font-semibold">Verlies +15</span> ·{' '}
            <span className="text-[#00A859] font-semibold">+15 per doelpunt</span> ·{' '}
            <span className="text-white font-semibold">+30 Clean sheet</span> ·{' '}
            <span className="text-[#F4C430] font-semibold">+35 Toernooi / +60 Finale</span>.
          </p>
        </div>
      )}

      {/* Compact Online nu strip */}
      {(() => {
        const onlineOthers = squad.filter(
          (p) => p.id !== currentCaptainId && presenceStatusMap[p.id] === 'online'
        );
        const inMatchOthers = squad.filter(
          (p) => p.id !== currentCaptainId && presenceStatusMap[p.id] === 'in_match'
        );
        return (
          <section
            data-testid="online-now-strip"
            aria-label="Nu online"
            className="rounded-2xl bg-[#121A26] border border-slate-800 p-3.5 sm:p-4 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-white">
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    onlineOthers.length > 0 ? 'bg-[#00A859]' : 'bg-slate-600'
                  }`}
                />
                <span>
                  Online nu ({onlineOthers.length})
                </span>
                {inMatchOthers.length > 0 && (
                  <span className="text-xs font-medium text-[#F4C430]">
                    · {inMatchOthers.length} in match
                  </span>
                )}
              </div>
              <span className="text-[11px] text-slate-400">
                Alleen online spelers kan je uitdagen
              </span>
            </div>

            {onlineOthers.length === 0 ? (
              <p className="text-xs text-slate-400">
                Op dit moment is er niemand anders online. Zodra een ploeggenoot het spel opent verschijnt die hier.
              </p>
            ) : (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {onlineOthers.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    data-testid={`online-challenge-btn-${p.id}`}
                    onClick={() => onChallengePlayer(p)}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#142219] hover:bg-[#193022] border border-[#00A859]/55 text-xs font-bold text-white inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <span aria-hidden="true" className="w-2 h-2 rounded-full bg-[#00A859] shrink-0" />
                    <span>{p.name}</span>
                    <span className="text-[#00E076] inline-flex items-center gap-1">
                      <Swords className="w-3.5 h-3.5 shrink-0" />
                      <span>Daag uit</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        );
      })()}

      <div className="grid grid-cols-2 sm:flex items-center gap-1 p-1 bg-[#121A26] border border-slate-800 rounded-xl w-full sm:w-fit">
        <button
          type="button"
          onClick={() => setSubTab('captains')}
          className={`min-h-[42px] px-2.5 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap inline-flex items-center justify-center gap-1.5 ${
            subTab === 'captains' ? 'bg-[#F4C430] text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
          }`}
        >
          <Crown className="w-4 h-4 shrink-0" />
          <span>Kapiteins</span>
        </button>
        <button
          type="button"
          data-testid="leaderboard-tab-duels"
          onClick={() => setSubTab('duels')}
          className={`min-h-[42px] px-2.5 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap inline-flex items-center justify-center gap-1.5 ${
            subTab === 'duels' ? 'bg-[#00A859] text-white font-bold' : 'text-slate-400 hover:text-white'
          }`}
        >
          <Swords className="w-4 h-4 shrink-0" />
          <span>
            Duels
            {challenges.filter((c) => c.status === 'pending' && c.toCaptainId === currentCaptainId).length > 0
              ? ` (${challenges.filter((c) => c.status === 'pending' && c.toCaptainId === currentCaptainId).length})`
              : ''}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('matches')}
          className={`min-h-[42px] px-2.5 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap inline-flex items-center justify-center gap-1.5 ${
            subTab === 'matches' ? 'bg-[#00A859] text-white' : 'text-slate-400 hover:text-white'
          }`}
        >
          <Trophy className="w-4 h-4 shrink-0" />
          <span>Matchen ({entries.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('players')}
          className={`min-h-[42px] px-2.5 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap inline-flex items-center justify-center gap-1.5 ${
            subTab === 'players' ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'
          }`}
        >
          <Users className="w-4 h-4 shrink-0" />
          <span>Spelerstats</span>
        </button>
      </div>

      {subTab === 'captains' && (
        <>
          {/* Mobile-first compact cards for iPhone & Android */}
          <div className="grid grid-cols-1 gap-2.5 sm:hidden">
            {sortedCaptains.map((cap, idx) => {
              const isCurrent = cap.playerId === currentCaptainId;
              const goalDiff = cap.goalsScored - cap.goalsConceded;
              const rec = duelRecords[cap.playerId] || { wins: 0, draws: 0, losses: 0, played: 0 };
              const targetProfile = squad.find((p) => p.id === cap.playerId);
              const status: PresenceStatus = isCurrent
                ? 'online'
                : presenceStatusMap[cap.playerId] || 'offline';
              const isOnline = status === 'online';
              return (
                <div
                  key={cap.playerId}
                  className={`rounded-xl border p-3.5 space-y-2.5 ${
                    isCurrent
                      ? 'bg-[#172318] border-[#F4C430]'
                      : 'bg-[#121A26] border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-7 h-7 rounded-lg font-mono-num text-xs font-extrabold flex items-center justify-center shrink-0 ${
                          idx === 0
                            ? 'bg-[#F4C430] text-slate-950'
                            : idx === 1
                              ? 'bg-slate-300 text-slate-950'
                              : idx === 2
                                ? 'bg-amber-700 text-white'
                                : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-display text-lg font-bold text-white truncate">
                            {cap.playerName}
                          </span>
                          {isCurrent ? (
                            <span className="text-[10px] font-bold text-[#F4C430] whitespace-nowrap">
                              · Jouw C
                            </span>
                          ) : status === 'online' ? (
                            <span className="text-[11px] font-semibold text-[#00E076] inline-flex items-center gap-1 whitespace-nowrap">
                              <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-[#00A859]" />
                              Online
                            </span>
                          ) : status === 'in_match' ? (
                            <span className="text-[11px] font-semibold text-[#F4C430] whitespace-nowrap">
                              · In match
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-500 whitespace-nowrap">
                              · Offline
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-400 font-mono-num">
                          {cap.captainMatches} Wed · {cap.goalsScored}:{cap.goalsConceded} ({goalDiff >= 0 ? `+${goalDiff}` : goalDiff}) · Duels {rec.wins}W/{rec.draws}G/{rec.losses}V
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-mono-num text-xl font-extrabold text-[#F4C430] leading-none">
                        {cap.captainPoints}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-1 font-mono-num">
                        Best: {cap.bestMatchPoints}
                      </div>
                    </div>
                  </div>

                  {!isCurrent && targetProfile && (
                    <button
                      type="button"
                      data-testid={`challenge-btn-mobile-${cap.playerId}`}
                      disabled={!isOnline}
                      onClick={() => isOnline && onChallengePlayer(targetProfile)}
                      className={`w-full min-h-[44px] px-3 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                        isOnline
                          ? 'bg-[#00A859]/15 hover:bg-[#00A859]/25 border-[#00A859]/45 text-[#00E076]'
                          : 'bg-slate-900/60 border-slate-800 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      <Swords className="w-4 h-4 shrink-0" />
                      <span>
                        {status === 'online'
                          ? `Daag ${cap.playerName} uit`
                          : status === 'in_match'
                            ? 'In wedstrijd'
                            : 'Offline'}
                      </span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop & Tablet Table */}
          <div className="hidden sm:block rounded-2xl bg-[#121A26] border border-slate-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-black/30 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-3 px-4 font-medium">#</th>
                    <th className="py-3 px-3 font-medium">Kapitein (C)</th>
                    <th className="py-3 px-3 font-medium text-right">Wed</th>
                    <th className="py-3 px-3 font-medium text-right">Winst</th>
                    <th className="py-3 px-3 font-medium text-right">Gelijk</th>
                    <th className="py-3 px-3 font-medium text-right">Goals</th>
                    <th className="py-3 px-3 font-medium text-right">Duels W/G/V</th>
                    <th className="py-3 px-3 font-medium text-right">Beste</th>
                    <th className="py-3 px-3 font-medium text-right text-[#F4C430]">Totaal Ptn</th>
                    <th className="py-3 px-4 font-medium text-right">Actie</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 tabular-nums">
                  {sortedCaptains.map((cap, idx) => {
                    const isCurrent = cap.playerId === currentCaptainId;
                    const rec = duelRecords[cap.playerId] || { wins: 0, draws: 0, losses: 0, played: 0 };
                    const targetProfile = squad.find((p) => p.id === cap.playerId);
                    const status: PresenceStatus = isCurrent
                      ? 'online'
                      : presenceStatusMap[cap.playerId] || 'offline';
                    const isOnline = status === 'online';
                    return (
                      <tr
                        key={cap.playerId}
                        className={isCurrent ? 'bg-[#172318]/80' : 'hover:bg-white/[0.02]'}
                      >
                        <td className="py-3 px-4 font-mono-num font-bold text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-display text-lg font-bold text-white">
                              {cap.playerName}
                            </span>
                            {isCurrent ? (
                              <span className="text-[11px] font-bold text-[#F4C430]">
                                · Jouw (C)
                              </span>
                            ) : status === 'online' ? (
                              <span className="text-[11px] font-semibold text-[#00E076] inline-flex items-center gap-1">
                                <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-[#00A859]" />
                                Online
                              </span>
                            ) : status === 'in_match' ? (
                              <span className="text-[11px] font-semibold text-[#F4C430]">
                                · In match
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-500">
                                · Offline
                              </span>
                            )}
                          </div>
                          {cap.lastOpponent !== '-' && (
                            <div className="text-[11px] text-slate-400">
                              Laatst vs {cap.lastOpponent}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-num text-slate-300">
                          {cap.captainMatches}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-num font-bold text-[#00A859]">
                          {cap.captainWins}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-num text-slate-300">
                          {cap.captainDraws}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-num text-slate-200">
                          {cap.goalsScored}:{cap.goalsConceded}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-num text-slate-200 whitespace-nowrap">
                          <span className="text-[#00A859] font-semibold">{rec.wins}</span>
                          <span className="text-slate-500">/</span>
                          <span>{rec.draws}</span>
                          <span className="text-slate-500">/</span>
                          <span className="text-red-300">{rec.losses}</span>
                        </td>
                        <td className="py-3 px-3 text-right font-mono-num text-slate-200">
                          {cap.bestMatchPoints}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-num font-extrabold text-[#F4C430] text-base">
                          {cap.captainPoints}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {!isCurrent && targetProfile ? (
                            <button
                              type="button"
                              data-testid={`challenge-btn-${cap.playerId}`}
                              disabled={!isOnline}
                              onClick={() => isOnline && onChallengePlayer(targetProfile)}
                              className={`min-h-[38px] px-3 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                                isOnline
                                  ? 'bg-[#00A859]/15 hover:bg-[#00A859]/25 border-[#00A859]/45 text-[#00E076]'
                                  : 'bg-slate-900/60 border-slate-800 text-slate-500 cursor-not-allowed'
                              }`}
                            >
                              <Swords className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                {status === 'online'
                                  ? 'Daag uit'
                                  : status === 'in_match'
                                    ? 'In match'
                                    : 'Offline'}
                              </span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-[#F4C430]">Jij · Online</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {subTab === 'duels' && (() => {
        const incoming = challenges.filter(
          (c) => c.status === 'pending' && c.toCaptainId === currentCaptainId
        );
        const outgoing = challenges.filter(
          (c) => c.status === 'pending' && c.fromCaptainId === currentCaptainId
        );
        const finished = challenges.filter((c) => c.status === 'finished');

        if (incoming.length === 0 && outgoing.length === 0 && finished.length === 0) {
          return (
            <div className="rounded-2xl bg-[#121A26] border border-slate-800 p-8 text-center space-y-2">
              <p className="font-display text-2xl font-bold text-white">
                Nog geen duels gespeeld
              </p>
              <p className="text-sm text-slate-400 max-w-md mx-auto">
                Ga naar <span className="font-semibold text-white">Kapiteins</span> en tik op <span className="font-semibold text-[#00A859]">Daag uit</span> naast een ploeggenoot om een online duel te starten.
              </p>
            </div>
          );
        }

        return (
          <div className="space-y-4">
            {incoming.length > 0 && (
              <div className="rounded-2xl bg-[#142219] border border-[#00A859]/50 p-4 space-y-3">
                <p className="text-xs font-bold text-[#00E076]">
                  Inkomende uitdagingen voor jou ({incoming.length})
                </p>
                <div className="divide-y divide-slate-800/70">
                  {incoming.map((c) => {
                    const busy = challengeBusyId === c.id;
                    const oppShort =
                      LIMBURG_OPPONENTS.find((o) => o.id === c.opponentId)?.shortName || 'AI';
                    return (
                      <div
                        key={c.id}
                        className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div>
                          <p className="font-display text-xl font-bold text-white">
                            {c.fromCaptainName} daagt je uit!
                          </p>
                          <p className="text-xs text-slate-300 font-mono-num">
                            {c.mpMode === '1v1' ? '1v1 duel' : `Co-op vs ${oppShort}`} · {Math.round(c.durationSeconds / 60)} min · Veld 8v8
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onDeclineChallenge(c)}
                            className="min-h-[42px] px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5"
                          >
                            <X className="w-4 h-4" />
                            <span>Weiger</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onAcceptChallenge(c)}
                            className="min-h-[42px] px-4 rounded-xl bg-[#00A859] hover:bg-[#059669] text-xs font-bold text-white inline-flex items-center gap-1.5"
                          >
                            <Check className="w-4 h-4" />
                            <span>{busy ? 'Bezig...' : 'Accepteer'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {outgoing.length > 0 && (
              <div className="rounded-2xl bg-[#121A26] border border-[#F4C430]/40 p-4 space-y-3">
                <p className="text-xs font-bold text-[#F4C430]">
                  Verzonden uitdagingen ({outgoing.length})
                </p>
                <div className="divide-y divide-slate-800/70">
                  {outgoing.map((c) => {
                    const busy = challengeBusyId === c.id;
                    return (
                      <div
                        key={c.id}
                        className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                      >
                        <div>
                          <p className="font-display text-lg font-bold text-white">
                            Wachten op {c.toCaptainName}
                          </p>
                          <p className="text-xs text-slate-400 font-mono-num">
                            {c.mpMode === '1v1' ? '1v1 duel' : 'Samen Co-op'} · {Math.round(c.durationSeconds / 60)} min · Kamer {c.roomCode}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onCancelChallenge(c)}
                          className="min-h-[40px] px-3.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 whitespace-nowrap"
                        >
                          Annuleer
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {finished.length > 0 && (
              <div className="rounded-2xl bg-[#121A26] border border-slate-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-800 text-xs font-semibold text-slate-400">
                  Recente duels ({finished.length})
                </div>
                <div className="divide-y divide-slate-800/70 tabular-nums">
                  {finished.slice(0, 30).map((c) => {
                    const winLabel =
                      c.winnerCaptainId === 'draw'
                        ? 'Gelijkspel'
                        : c.winnerCaptainId === 'team_win'
                          ? 'Samen gewonnen'
                          : c.winnerCaptainId === 'team_loss'
                            ? 'Verloren'
                            : c.winnerCaptainId === c.fromCaptainId
                              ? `${c.fromCaptainName} wint`
                              : `${c.toCaptainName} wint`;
                    return (
                      <div
                        key={c.id}
                        className="px-4 py-3 flex items-center justify-between gap-3 text-sm"
                      >
                        <div className="min-w-0">
                          <p className="font-display text-lg font-bold text-white truncate">
                            {c.fromCaptainName} vs {c.toCaptainName}
                          </p>
                          <p className="text-xs text-slate-400">
                            {c.mpMode === '1v1' ? '1v1 duel' : 'Co-op'} · {Math.round(c.durationSeconds / 60)} min · {winLabel}
                          </p>
                        </div>
                        <div className="font-mono-num text-base font-extrabold text-[#F4C430] shrink-0">
                          {c.hostScore ?? 0} - {c.awayScore ?? 0}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {subTab === 'matches' && (
        entries.length === 0 ? (
          <div className="rounded-2xl bg-[#121A26] border border-slate-800 p-8 text-center space-y-2">
            <p className="font-display text-2xl font-bold text-white">
              Nog geen wedstrijden geregistreerd
            </p>
            <p className="text-sm text-slate-400 max-w-md mx-auto">
              Speel een 8v8 veldmatch, 5v5 zaalmatch of Beker van België-duel om als eerste op de gedeelde ranglijst te verschijnen.
            </p>
          </div>
        ) : (
          <div className="rounded-2xl bg-[#121A26] border border-slate-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-black/30 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-3 px-4 font-medium">#</th>
                    <th className="py-3 px-3 font-medium">Kapitein</th>
                    <th className="py-3 px-3 font-medium">Wedstrijd</th>
                    <th className="py-3 px-3 font-medium hidden sm:table-cell">Modus</th>
                    <th className="py-3 px-3 font-medium text-right">Uitslag</th>
                    <th className="py-3 px-4 font-medium text-right text-[#F4C430]">Punten</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 tabular-nums">
                  {entries.map((entry, idx) => (
                    <tr key={entry.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-4 font-mono-num font-bold text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="py-3 px-3">
                        <div className="inline-flex items-center gap-1 font-semibold text-[#F4C430]">
                          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                          <span>{entry.captainName}</span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          MVP: {entry.mvpPlayerName}
                          {entry.pendingSync ? ' · Wacht op sync' : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-slate-200">
                        HVV vs {entry.opponentName}
                      </td>
                      <td className="py-3 px-3 text-slate-300 text-xs hidden sm:table-cell">
                        {entry.tournamentStage}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num font-bold text-white whitespace-nowrap">
                        {entry.homeScore} - {entry.awayScore}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num font-extrabold text-[#F4C430]">
                        {entry.pointsEarned}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {subTab === 'players' && (
        <div className="rounded-2xl bg-[#121A26] border border-slate-800 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-black/30 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-3 px-4 font-medium">#</th>
                  <th className="py-3 px-3 font-medium">Speler</th>
                  <th className="py-3 px-3 font-medium text-right">Wed</th>
                  <th className="py-3 px-3 font-medium text-right">Goals</th>
                  <th className="py-3 px-3 font-medium text-right">Assists</th>
                  <th className="py-3 px-3 font-medium text-right">Kapitein</th>
                  <th className="py-3 px-3 font-medium text-right">MVP</th>
                  <th className="py-3 px-4 font-medium text-right text-[#F4C430]">MVP Ptn</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 tabular-nums">
                {sortedPlayers.map((ps, idx) => (
                  <tr key={ps.playerId} className="hover:bg-white/[0.02]">
                    <td className="py-3 px-4 font-mono-num text-slate-400">{idx + 1}</td>
                    <td className="py-3 px-3 font-display text-lg font-bold text-white">
                      {ps.playerName}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-slate-300">
                      {ps.matchesPlayed}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num font-bold text-[#00A859]">
                      {ps.goals}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-slate-200">
                      {ps.assists}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-slate-300">
                      {ps.captainAppearances}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-slate-300">
                      {ps.mvpAwards}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num font-extrabold text-[#F4C430]">
                      {ps.mvpPoints}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Subtle admin trigger at bottom of leaderboard */}
      <div className="pt-4 border-t border-white/5 space-y-3">
        <div className="flex justify-end">
          <button
            type="button"
            data-testid="leaderboard-reset-trigger"
            disabled={resetting}
            aria-expanded={confirmResetOpen}
            onClick={() => {
              setResetError(null);
              setConfirmResetOpen((v) => !v);
            }}
            className="min-h-[38px] px-2.5 rounded-lg text-xs text-slate-500 hover:text-slate-300 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>Beheer</span>
          </button>
        </div>

        {confirmResetOpen && (
          <div
            ref={resetDialogRef}
            role="alertdialog"
            aria-label="Leaderboard beheer"
            className="rounded-2xl bg-[#1F1517] border border-red-500/40 p-4 sm:p-5 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-sm font-bold text-white">
                  Iedereen terugzetten op 0?
                </p>
                <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
                  Alle kapiteinspunten, spelerstatistieken en gespeelde matchen in het gedeelde leaderboard worden gewist. Alleen de beheerder kan dit uitvoeren via Google-login.
                </p>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={resetting}
                  onClick={() => {
                    setResetError(null);
                    setConfirmResetOpen(false);
                  }}
                  className="min-h-[42px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 whitespace-nowrap"
                >
                  Annuleer
                </button>
                <button
                  type="button"
                  data-testid="leaderboard-reset-confirm"
                  disabled={resetting}
                  onClick={async () => {
                    setResetError(null);
                    const res = await onResetLeaderboard();
                    if (res.ok) {
                      setConfirmResetOpen(false);
                    } else {
                      setResetError({ message: res.message, code: res.code });
                    }
                  }}
                  className="min-h-[42px] px-4 rounded-xl bg-[#D92B2B] hover:bg-red-600 disabled:opacity-60 text-xs font-bold text-white whitespace-nowrap inline-flex items-center gap-1.5"
                >
                  <RotateCcw className={`w-3.5 h-3.5 ${resetting ? 'animate-spin' : ''}`} />
                  <span>{resetting ? 'Bezig...' : 'Bevestig reset (0)'}</span>
                </button>
              </div>
            </div>

            {resetError && (
              <div className="pt-3 border-t border-red-500/25 space-y-3">
                <div className="space-y-1">
                  <p className="text-xs sm:text-sm font-semibold text-red-200">
                    {resetError.message}
                  </p>
                  {resetError.code && (
                    <p className="text-[11px] font-mono-num text-red-300/80">
                      Foutcode: {resetError.code}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {typeof window !== 'undefined' && (
                    <a
                      href={`${window.location.origin}${window.location.pathname}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[40px] px-3.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      <span>Open app apart</span>
                    </a>
                  )}

                  <a
                    href={FIRESTORE_CONSOLE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[40px] px-3.5 rounded-lg bg-[#F4C430]/15 hover:bg-[#F4C430]/25 border border-[#F4C430]/40 text-xs font-semibold text-[#F4C430] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    <span>Open Firestore database</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => {
                      onClearLocalLeaderboard();
                      setResetError(null);
                    }}
                    className="min-h-[40px] px-3.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 whitespace-nowrap transition-colors"
                  >
                    Wis lokaal toestel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

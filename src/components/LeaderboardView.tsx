import React, { useState } from 'react';
import { Award, Cloud, LogIn, LogOut, RefreshCw, ShieldCheck, Trophy } from 'lucide-react';
import { User } from 'firebase/auth';
import { LeaderboardEntry, PlayerSeasonStat } from '../types/game';

interface LeaderboardViewProps {
  user: User | null;
  entries: LeaderboardEntry[];
  playerStats: PlayerSeasonStat[];
  loading: boolean;
  pendingCount: number;
  onSignIn: () => void;
  onSignOut: () => void;
  onSyncPending: () => void;
  onRefresh: () => void;
}

export const LeaderboardView: React.FC<LeaderboardViewProps> = ({
  user,
  entries,
  playerStats,
  loading,
  pendingCount,
  onSignIn,
  onSignOut,
  onSyncPending,
  onRefresh,
}) => {
  const [subTab, setSubTab] = useState<'team' | 'players'>('team');

  const sortedPlayers = [...playerStats].sort(
    (a, b) => b.mvpPoints - a.mvpPoints || b.goals - a.goals || b.assists - a.assists
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 pb-24 md:pb-12">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <p className="text-xs font-medium text-[#00A859]">
            Firebase Cloud Klassement · Houthalen VV U12
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white mt-1">
            Online Team Leaderboard
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Vergelijk wedstrijdscores, toernooiprestaties en individuele goals/assists van alle 14 teamleden.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#121A26] border border-slate-800 hover:border-slate-700 text-xs font-semibold text-slate-200 inline-flex items-center gap-2"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Vernieuwen
          </button>

          {user ? (
            <>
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
                onClick={onSignOut}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 inline-flex items-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                {user.displayName?.split(' ')[0] || 'Uitloggen'}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#00A859] hover:bg-[#059669] text-white text-xs font-bold inline-flex items-center gap-2 shadow-md shadow-[#00A859]/20"
            >
              <LogIn className="w-4 h-4" />
              Inloggen met Google om te uploaden
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1 p-1 bg-[#121A26] border border-slate-800 rounded-xl w-full sm:w-fit">
        <button
          type="button"
          onClick={() => setSubTab('team')}
          className={`flex-1 sm:flex-none min-h-[40px] px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap inline-flex items-center justify-center gap-2 ${
            subTab === 'team' ? 'bg-[#00A859] text-white' : 'text-slate-400 hover:text-white'
          }`}
        >
          <Trophy className="w-4 h-4" />
          Teamranglijst ({entries.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('players')}
          className={`flex-1 sm:flex-none min-h-[40px] px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap inline-flex items-center justify-center gap-2 ${
            subTab === 'players' ? 'bg-[#F4C430] text-slate-950' : 'text-slate-400 hover:text-white'
          }`}
        >
          <Award className="w-4 h-4" />
          U12 Spelerstats (14)
        </button>
      </div>

      {subTab === 'team' ? (
        entries.length === 0 ? (
          <div className="rounded-2xl bg-[#121A26] border border-slate-800 p-8 text-center space-y-2">
            <p className="font-display text-2xl font-bold text-white">
              Nog geen wedstrijden geregistreerd
            </p>
            <p className="text-sm text-slate-400 max-w-md mx-auto">
              Speel een 8v8 wedstrijd of Limburg U12 Cup-duel om als eerste op de gedeelde teamranglijst te verschijnen.
            </p>
          </div>
        ) : (
          <div className="rounded-2xl bg-[#121A26] border border-slate-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-black/30 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-3 px-4 font-medium">#</th>
                    <th className="py-3 px-3 font-medium">Speler / Coach</th>
                    <th className="py-3 px-3 font-medium">Wedstrijd</th>
                    <th className="py-3 px-3 font-medium">Kapitein</th>
                    <th className="py-3 px-3 font-medium">Modus</th>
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
                        <div className="font-semibold text-white">{entry.displayName}</div>
                        <div className="text-[11px] text-slate-400">
                          MVP: {entry.mvpPlayerName}
                          {entry.pendingSync ? ' · Wacht op cloud-sync' : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-slate-200">
                        HVV vs {entry.opponentName}
                      </td>
                      <td className="py-3 px-3 text-[#F4C430] font-medium whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          {entry.captainName}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-slate-300 text-xs">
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
      ) : (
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
                  <th className="py-3 px-4 font-medium text-right text-[#F4C430]">Totaal Ptn</th>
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
    </div>
  );
};

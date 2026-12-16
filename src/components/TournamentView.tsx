import React, { useState } from 'react';
import { Flame, Play, RotateCcw, Trophy } from 'lucide-react';
import { HOUTHALEN_CLUB } from '../data/houthalenSquad';
import { AI_DIFFICULTY_CONFIGS } from '../services/coinsService';
import {
  ALL_TOURNAMENT_TEAMS,
  computeGroupStandings,
  getNextHouthalenMatch,
} from '../services/tournamentService';
import { AiDifficulty, OpponentTeam, PlayStyleMode, TournamentMatch, TournamentState } from '../types/game';
import { ClubCrest } from './ClubCrest';

interface TournamentViewProps {
  tournament: TournamentState;
  captainName: string;
  difficulty: AiDifficulty;
  playStyle: PlayStyleMode;
  onSelectDifficulty: (difficulty: AiDifficulty) => void;
  onSelectPlayStyle: (mode: PlayStyleMode) => void;
  onPlayTournamentMatch: (match: TournamentMatch, opponent: OpponentTeam, stageLabel: string) => void;
  onResetTournament: () => void;
}

export const TournamentView: React.FC<TournamentViewProps> = ({
  tournament,
  captainName,
  difficulty,
  playStyle,
  onSelectDifficulty,
  onSelectPlayStyle,
  onPlayTournamentMatch,
  onResetTournament,
}) => {
  const [mobileSection, setMobileSection] = useState<'overview' | 'groups' | 'knockout'>('overview');

  const standA = computeGroupStandings(tournament.groupAIds, tournament.groupMatches, 'A');
  const standB = computeGroupStandings(tournament.groupBIds, tournament.groupMatches, 'B');
  const nextMatchInfo = getNextHouthalenMatch(tournament);

  const championTeam = tournament.championId
    ? ALL_TOURNAMENT_TEAMS[tournament.championId]
    : null;

  const renderGroupTable = (title: string, rows: ReturnType<typeof computeGroupStandings>) => (
    <div className="rounded-xl bg-[#121A26] border border-slate-800 overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
        <h3 className="font-display text-lg font-bold text-white">{title}</h3>
        <span className="text-[11px] text-slate-400">Top 4 naar kwartfinale</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-black/25 text-slate-400 border-b border-slate-800/80">
            <tr>
              <th className="py-2.5 px-3 font-medium">#</th>
              <th className="py-2.5 px-2 font-medium">Club</th>
              <th className="py-2.5 px-2 font-medium text-right">GS</th>
              <th className="py-2.5 px-2 font-medium text-right">W</th>
              <th className="py-2.5 px-2 font-medium text-right">G</th>
              <th className="py-2.5 px-2 font-medium text-right">V</th>
              <th className="py-2.5 px-2 font-medium text-right">DS</th>
              <th className="py-2.5 px-3 font-medium text-right text-white">PTN</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60 tabular-nums">
            {rows.map((row, idx) => {
              const isHvv = row.teamId === HOUTHALEN_CLUB.id;
              const gd = row.goalsFor - row.goalsAgainst;
              return (
                <tr
                  key={row.teamId}
                  className={isHvv ? 'bg-[#00A859]/15 text-white font-semibold' : 'text-slate-300'}
                >
                  <td className="py-2.5 px-3 font-mono-num text-slate-400">{idx + 1}</td>
                  <td className="py-2.5 px-2 truncate max-w-[140px]">
                    {row.teamName}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono-num">{row.played}</td>
                  <td className="py-2.5 px-2 text-right font-mono-num">{row.won}</td>
                  <td className="py-2.5 px-2 text-right font-mono-num">{row.drawn}</td>
                  <td className="py-2.5 px-2 text-right font-mono-num">{row.lost}</td>
                  <td className="py-2.5 px-2 text-right font-mono-num">
                    {gd > 0 ? `+${gd}` : gd}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num font-bold text-[#F4C430]">
                    {row.points}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );

  const renderKnockoutBox = (m: TournamentMatch) => {
    const home = m.homeTeamId ? ALL_TOURNAMENT_TEAMS[m.homeTeamId] : null;
    const away = m.awayTeamId ? ALL_TOURNAMENT_TEAMS[m.awayTeamId] : null;
    const isHvvMatch =
      m.homeTeamId === HOUTHALEN_CLUB.id || m.awayTeamId === HOUTHALEN_CLUB.id;
    return (
      <div
        key={m.id}
        className={`p-3 rounded-xl border text-xs space-y-1.5 ${
          isHvvMatch
            ? 'bg-[#11241C] border-[#00A859]/60'
            : 'bg-[#121A26] border-slate-800'
        }`}
      >
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span>{m.roundLabel}</span>
          <span>{m.played ? 'Gespeeld' : 'Gepland'}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span
            className={`truncate ${
              m.winnerId && m.winnerId === m.homeTeamId
                ? 'font-bold text-[#F4C430]'
                : 'text-slate-200'
            }`}
          >
            {home ? home.name : 'Winnaar Poule'}
          </span>
          <span className="font-mono-num font-bold text-white">
            {m.homeScore !== null ? m.homeScore : '-'}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span
            className={`truncate ${
              m.winnerId && m.winnerId === m.awayTeamId
                ? 'font-bold text-[#F4C430]'
                : 'text-slate-200'
            }`}
          >
            {away ? away.name : 'Geplaatst Team'}
          </span>
          <span className="font-mono-num font-bold text-white">
            {m.awayScore !== null ? m.awayScore : '-'}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 pb-24 md:pb-12">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <p className="text-xs font-medium text-[#F4C430]">
            Toernooimodus · Poulefase & Knock-out Finale
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white mt-1">
            {tournament.name} {tournament.season}
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Alle uitslagen worden live verwerkt in de stand en automatisch opgeslagen in het teamleaderboard.
          </p>
        </div>

        <button
          type="button"
          onClick={onResetTournament}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs sm:text-sm font-semibold text-slate-200 inline-flex items-center justify-center gap-2 whitespace-nowrap self-start sm:self-auto"
        >
          <RotateCcw className="w-4 h-4" />
          Nieuw Toernooi
        </button>
      </div>

      <div className="grid grid-cols-3 gap-1 p-1 bg-[#121A26] border border-slate-800 rounded-xl md:hidden">
        {[
          { id: 'overview', label: 'Volgende' },
          { id: 'groups', label: 'Poules' },
          { id: 'knockout', label: 'Knock-out' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setMobileSection(tab.id as typeof mobileSection)}
            className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors ${
              mobileSection === tab.id
                ? 'bg-[#00A859] text-white'
                : 'text-slate-400'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className={mobileSection === 'overview' ? 'block' : 'hidden md:block'}>
        {tournament.status === 'finished' && championTeam ? (
          <div className="rounded-2xl bg-gradient-to-r from-[#1F2918] via-[#15221B] to-[#121A26] border border-[#F4C430]/60 p-6 flex flex-col sm:flex-row items-center justify-between gap-5">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-[#F4C430]/15 border border-[#F4C430]/50 flex items-center justify-center shrink-0">
                <Trophy className="w-8 h-8 text-[#F4C430]" />
              </div>
              <div>
                <p className="text-xs font-semibold text-[#F4C430]">
                  Limburg U12 Cup Kampioen
                </p>
                <h2 className="font-display text-3xl font-extrabold text-white">
                  {championTeam.name}
                </h2>
                <p className="text-xs text-slate-300 mt-0.5">
                  Toernooi afgerond en opgeslagen in het teamleaderboard.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onResetTournament}
              className="w-full sm:w-auto min-h-[46px] px-6 py-2.5 rounded-xl bg-[#F4C430] text-slate-950 font-bold text-sm whitespace-nowrap"
            >
              Start Nieuw Toernooi
            </button>
          </div>
        ) : nextMatchInfo ? (
          <div className="rounded-2xl bg-gradient-to-r from-[#11241C] via-[#121A26] to-[#121A26] border border-[#00A859]/50 p-5 sm:p-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-5">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-medium text-[#F4C430]">
                <span>{nextMatchInfo.stageLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="text-slate-300">Kapitein: {captainName}</span>
              </div>
              <div className="flex items-center gap-3 sm:gap-4">
                <div className="flex items-center gap-2">
                  <ClubCrest size={34} />
                  <span className="font-display text-xl sm:text-2xl font-bold text-white">
                    Houthalen VV
                  </span>
                </div>
                <span className="font-mono-num text-sm font-bold text-slate-400">VS</span>
                <div className="flex items-center gap-2">
                  <ClubCrest
                    isHouthalen={false}
                    primaryColor={nextMatchInfo.opponent.primaryColor}
                    secondaryColor={nextMatchInfo.opponent.secondaryColor}
                    label={nextMatchInfo.opponent.shortName}
                    size={34}
                  />
                  <span className="font-display text-xl sm:text-2xl font-bold text-white">
                    {nextMatchInfo.opponent.name}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold text-slate-400">
                  Spelmodus
                </span>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0B1018] border border-slate-800">
                  <button
                    type="button"
                    onClick={() => onSelectPlayStyle('classic')}
                    className={`min-h-[36px] px-2.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                      playStyle === 'classic'
                        ? 'bg-[#00A859] text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Klassiek
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectPlayStyle('draw3d')}
                    className={`min-h-[36px] px-2.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                      playStyle === 'draw3d'
                        ? 'bg-[#F4C430] text-slate-950 font-bold'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    3D Lijn
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold text-slate-400 inline-flex items-center gap-1">
                  <Flame className="w-3 h-3 text-[#F4C430]" />
                  AI Niveau
                </span>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#0B1018] border border-slate-800">
                  {(['easy', 'normal', 'hard'] as AiDifficulty[]).map((diffId) => {
                    const cfg = AI_DIFFICULTY_CONFIGS[diffId];
                    const selected = difficulty === diffId;
                    return (
                      <button
                        key={diffId}
                        type="button"
                        onClick={() => onSelectDifficulty(diffId)}
                        className={`min-h-[36px] px-2.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                          selected
                            ? diffId === 'hard'
                              ? 'bg-[#D92B2B] text-white'
                              : diffId === 'normal'
                                ? 'bg-[#F4C430] text-slate-950'
                                : 'bg-[#00A859] text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {cfg.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  onPlayTournamentMatch(
                    nextMatchInfo.match,
                    nextMatchInfo.opponent,
                    nextMatchInfo.stageLabel
                  )
                }
                className="min-h-[48px] px-6 py-3 rounded-xl bg-[#00A859] hover:bg-[#059669] text-white font-bold text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap shadow-lg shadow-[#00A859]/25 self-end sm:self-center"
              >
                <Play className="w-4 h-4 fill-current" />
                Speel Toernooiwedstrijd
              </button>
            </div>
          </div>
        ) : null}
      </div>

      <div
        className={`grid grid-cols-1 lg:grid-cols-2 gap-5 ${
          mobileSection === 'groups' || mobileSection === 'overview' ? 'grid' : 'hidden md:grid'
        }`}
      >
        {renderGroupTable('Poule A — Houthalen VV', standA)}
        {renderGroupTable('Poule B', standB)}
      </div>

      <section
        className={`space-y-4 ${
          mobileSection === 'knockout' ? 'block' : 'hidden md:block'
        }`}
      >
        <h2 className="font-display text-2xl font-bold text-white">
          Knock-out Schema
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-slate-400">Kwartfinales</h3>
            {tournament.knockoutMatches
              .filter((m) => m.stage === 'quarterfinal')
              .map(renderKnockoutBox)}
          </div>
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-slate-400">Halve Finales</h3>
            {tournament.knockoutMatches
              .filter((m) => m.stage === 'semifinal')
              .map(renderKnockoutBox)}
          </div>
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-[#F4C430]">Finale</h3>
            {tournament.knockoutMatches
              .filter((m) => m.stage === 'final')
              .map(renderKnockoutBox)}
          </div>
        </div>
      </section>
    </div>
  );
};

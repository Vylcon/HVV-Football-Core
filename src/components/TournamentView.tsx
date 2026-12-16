import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  Flame,
  Play,
  RotateCcw,
  ShoppingBag,
  Trophy,
} from 'lucide-react';
import { HOUTHALEN_CLUB } from '../data/houthalenSquad';
import { AI_DIFFICULTY_CONFIGS } from '../services/coinsService';
import { ALL_TOURNAMENT_TEAMS, getNextHouthalenMatch } from '../services/tournamentService';
import {
  AiDifficulty,
  OpponentTeam,
  PlayStyleMode,
  TournamentMatch,
  TournamentStage,
  TournamentState,
} from '../types/game';
import { ClubCrest } from './ClubCrest';

interface TournamentViewProps {
  tournament: TournamentState;
  captainName: string;
  teamOvr: number;
  coinsBalance: number;
  difficulty: AiDifficulty;
  playStyle: PlayStyleMode;
  onSelectDifficulty: (difficulty: AiDifficulty) => void;
  onSelectPlayStyle: (mode: PlayStyleMode) => void;
  onPlayTournamentMatch: (match: TournamentMatch, opponent: OpponentTeam, stageLabel: string) => void;
  onResetTournament: () => void;
  onOpenShop: () => void;
}

const ROUND_TABS: Array<{ id: TournamentStage; label: string; shortLabel: string }> = [
  { id: 'r16', label: '1/8e Finale', shortLabel: '1/8e' },
  { id: 'quarterfinal', label: 'Kwartfinale', shortLabel: 'Kwart' },
  { id: 'semifinal', label: 'Halve Finale', shortLabel: 'Halve' },
  { id: 'final', label: 'Bekerfinale', shortLabel: 'Finale' },
];

const ROUND_NAMES: Record<TournamentStage, string> = {
  r16: '1/8e Finale',
  quarterfinal: 'Kwartfinale',
  semifinal: 'Halve Finale',
  final: 'Bekerfinale',
};

const BelgianCupTrophySvg: React.FC<{ size?: number }> = ({ size = 44 }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
    <path
      d="M22 10H42L40 28C39.2 35 35.8 39 32 39C28.2 39 24.8 35 24 28L22 10Z"
      fill="url(#cupGold)"
      stroke="#FEF08A"
      strokeWidth="2"
    />
    <path
      d="M22 14H15C13 14 12 16 12.6 18.6C13.6 23.2 17 26.8 22 27.5"
      stroke="#F4C430"
      strokeWidth="2.6"
      strokeLinecap="round"
    />
    <path
      d="M42 14H49C51 14 52 16 51.4 18.6C50.4 23.2 47 26.8 42 27.5"
      stroke="#F4C430"
      strokeWidth="2.6"
      strokeLinecap="round"
    />
    <rect x="29" y="39" width="6" height="9" rx="1.5" fill="#D97706" />
    <path d="M21 48H43L46 54H18L21 48Z" fill="#0B1018" stroke="#F4C430" strokeWidth="2" />
    <rect x="24" y="50" width="5" height="2.5" fill="#18181B" />
    <rect x="29.5" y="50" width="5" height="2.5" fill="#FACC15" />
    <rect x="35" y="50" width="5" height="2.5" fill="#DC2626" />
    <defs>
      <linearGradient id="cupGold" x1="22" y1="10" x2="42" y2="39" gradientUnits="userSpaceOnUse">
        <stop stopColor="#FEF08A" />
        <stop offset="0.5" stopColor="#F4C430" />
        <stop offset="1" stopColor="#B45309" />
      </linearGradient>
    </defs>
  </svg>
);

export const TournamentView: React.FC<TournamentViewProps> = ({
  tournament,
  captainName,
  teamOvr,
  coinsBalance,
  difficulty,
  playStyle,
  onSelectDifficulty,
  onSelectPlayStyle,
  onPlayTournamentMatch,
  onResetTournament,
  onOpenShop,
}) => {
  const nextMatchInfo = useMemo(() => getNextHouthalenMatch(tournament), [tournament]);
  const defaultRound: TournamentStage = nextMatchInfo?.match.stage || tournament.eliminatedAtRound || 'r16';
  const [mobileRound, setMobileRound] = useState<TournamentStage>(defaultRound);

  const championTeam = tournament.championId
    ? ALL_TOURNAMENT_TEAMS[tournament.championId]
    : null;

  const renderKnockoutBox = (m: TournamentMatch, idx: number) => {
    const home = m.homeTeamId ? ALL_TOURNAMENT_TEAMS[m.homeTeamId] : null;
    const away = m.awayTeamId ? ALL_TOURNAMENT_TEAMS[m.awayTeamId] : null;
    const isHvvMatch =
      m.homeTeamId === HOUTHALEN_CLUB.id || m.awayTeamId === HOUTHALEN_CLUB.id;
    const isNextHvv = nextMatchInfo?.match.id === m.id;

    return (
      <div
        key={m.id}
        className={`p-3 rounded-xl border text-xs space-y-2 transition-colors ${
          isNextHvv
            ? 'bg-[#13291E] border-[#F4C430]/80 shadow-md shadow-[#00A859]/15'
            : isHvvMatch
              ? 'bg-[#11241C] border-[#00A859]/60'
              : 'bg-[#121A26] border-slate-800'
        }`}
      >
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span className={isNextHvv ? 'text-[#F4C430] font-bold' : ''}>
            {m.stage === 'final' ? 'Bekerfinale' : `${m.roundLabel} #${idx + 1}`}
          </span>
          <span>
            {m.played ? 'Gespeeld' : isNextHvv ? 'Volgende match' : 'Gepland'}
          </span>
        </div>

        {[
          { team: home, id: m.homeTeamId, score: m.homeScore },
          { team: away, id: m.awayTeamId, score: m.awayScore },
        ].map((side, sIdx) => {
          const isWinner = Boolean(m.winnerId && side.id && m.winnerId === side.id);
          const isHvv = side.id === HOUTHALEN_CLUB.id;
          return (
            <div key={sIdx} className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/20"
                  style={{ backgroundColor: side.team?.color || '#334155' }}
                />
                <span
                  className={`truncate ${
                    isWinner
                      ? 'font-bold text-[#F4C430]'
                      : isHvv
                        ? 'font-semibold text-white'
                        : 'text-slate-200'
                  }`}
                >
                  {side.team ? side.team.name : 'Winnaar vorige ronde'}
                </span>
                {side.team && (
                  <span className="font-mono-num text-[10px] text-slate-400 shrink-0">
                    ({side.id === HOUTHALEN_CLUB.id ? teamOvr : side.team.rating})
                  </span>
                )}
              </div>
              <span className="font-mono-num font-bold text-white shrink-0">
                {side.score !== null ? side.score : '-'}
              </span>
            </div>
          );
        })}
      </div>
    );
  };

  const ovrGap = nextMatchInfo ? nextMatchInfo.recommendedOvr - teamOvr : 0;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 pb-24 md:pb-12">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <p className="text-xs font-medium text-[#F4C430]">
            Belgisch Knock-out Toernooi · 16 Belgische Clubs · 4 Rondes
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white mt-1">
            {tournament.name} {tournament.season}
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Verdien munten per bekerronde en upgrade jouw spelers in de Clubwinkel om Belgische topclubs zoals Genk, Club Brugge en Anderlecht te verslaan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#121A26] border border-[#F4C430]/45 inline-flex items-center gap-2 whitespace-nowrap">
            <Trophy className="w-4 h-4 text-[#F4C430] shrink-0" />
            <span className="text-xs font-semibold text-slate-300">Bekers:</span>
            <span className="font-mono-num text-sm font-extrabold text-[#F4C430]">
              {tournament.cupsWon}
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenShop}
            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#121A26] hover:bg-slate-800 border border-[#00A859]/50 text-xs sm:text-sm font-semibold text-white inline-flex items-center gap-2 whitespace-nowrap transition-colors"
          >
            <Coins className="w-4 h-4 text-[#F4C430] shrink-0" />
            <span className="font-mono-num text-[#F4C430]">{coinsBalance}</span>
            <span>Clubwinkel</span>
          </button>

          <button
            type="button"
            onClick={onResetTournament}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs sm:text-sm font-semibold text-slate-200 inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <RotateCcw className="w-4 h-4" />
            Nieuwe Beker
          </button>
        </div>
      </div>

      {/* Tournament State Hero */}
      {tournament.status === 'finished' && championTeam ? (
        <div className="rounded-2xl bg-gradient-to-r from-[#24210E] via-[#15241B] to-[#121A26] border border-[#F4C430]/70 p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-[#F4C430]/15 border border-[#F4C430]/60 flex items-center justify-center shrink-0">
              <BelgianCupTrophySvg size={48} />
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#F4C430]">
                Winnaar Beker van België U12!
              </p>
              <h2 className="font-display text-3xl font-extrabold text-white mt-0.5">
                {championTeam.name}
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 mt-1">
                Historische bekerwinst! Houthalen VV pakt de {tournament.cupsWon}e Beker van België en +350 bekermunten bonus.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
            <button
              type="button"
              onClick={onOpenShop}
              className="flex-1 md:flex-none min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0B1018] hover:bg-slate-800 border border-[#F4C430]/50 text-[#F4C430] font-bold text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <ShoppingBag className="w-4 h-4" />
              Clubwinkel ({coinsBalance})
            </button>
            <button
              type="button"
              onClick={onResetTournament}
              className="flex-1 md:flex-none min-h-[46px] px-6 py-2.5 rounded-xl bg-[#F4C430] hover:bg-amber-400 text-slate-950 font-bold text-sm whitespace-nowrap"
            >
              Start Titelverdediging
            </button>
          </div>
        </div>
      ) : tournament.status === 'eliminated' ? (
        <div className="rounded-2xl bg-gradient-to-r from-[#241317] via-[#171A24] to-[#121A26] border border-[#D92B2B]/60 p-6 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <p className="text-xs font-bold uppercase tracking-wider text-rose-400">
              Uitgeschakeld in de {ROUND_NAMES[tournament.eliminatedAtRound || 'r16']}
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
              {championTeam
                ? `${championTeam.name} wint de Beker van België`
                : 'Bekeravontuur gestrand'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 max-w-2xl">
              Je verdiende munten en trainingen blijven bewaard. Versterk je Basis 8 in de Clubwinkel (huidige Team-OVR: <strong className="text-white">{teamOvr}</strong>) en probeer opnieuw!
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto shrink-0">
            <button
              type="button"
              onClick={onOpenShop}
              className="flex-1 sm:flex-none min-h-[48px] px-5 py-2.5 rounded-xl bg-[#F4C430] hover:bg-amber-400 text-slate-950 font-bold text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <ShoppingBag className="w-4 h-4" />
              Naar Clubwinkel ({coinsBalance} munten)
            </button>
            <button
              type="button"
              onClick={onResetTournament}
              className="flex-1 sm:flex-none min-h-[48px] px-5 py-2.5 rounded-xl bg-[#00A859] hover:bg-[#059669] text-white font-bold text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" />
              Nieuwe Beker Starten
            </button>
          </div>
        </div>
      ) : nextMatchInfo ? (
        <div className="rounded-2xl bg-gradient-to-br from-[#11241C] via-[#121A26] to-[#121A26] border border-[#00A859]/55 p-5 sm:p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#F4C430]">
                <span>{nextMatchInfo.stageLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="text-slate-300">Kapitein: {captainName}</span>
                <span aria-hidden="true">·</span>
                <span className="text-[#34D399] font-semibold">
                  Bekerbonus: +{nextMatchInfo.prizeBonus} munten
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 sm:gap-4">
                <div className="flex items-center gap-2.5">
                  <ClubCrest size={38} />
                  <div>
                    <span className="font-display text-xl sm:text-2xl font-bold text-white block leading-tight">
                      Houthalen VV
                    </span>
                    <span className="font-mono-num text-xs text-[#34D399] font-semibold">
                      Team-OVR {teamOvr}
                    </span>
                  </div>
                </div>

                <span className="font-mono-num text-sm font-bold text-slate-400">VS</span>

                <div className="flex items-center gap-2.5">
                  <ClubCrest
                    isHouthalen={false}
                    primaryColor={nextMatchInfo.opponent.primaryColor}
                    secondaryColor={nextMatchInfo.opponent.secondaryColor}
                    label={nextMatchInfo.opponent.shortName}
                    size={38}
                  />
                  <div>
                    <span className="font-display text-xl sm:text-2xl font-bold text-white block leading-tight">
                      {nextMatchInfo.opponent.name}
                    </span>
                    <span className="font-mono-num text-xs text-amber-300 font-semibold">
                      Club Rating {nextMatchInfo.opponent.rating} · {nextMatchInfo.opponent.style}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold text-slate-400">Spelmodus</span>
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
                Speel Bekerwedstrijd
              </button>
            </div>
          </div>

          {/* Readiness & Upgrade Advice Strip */}
          <div
            className={`rounded-xl border p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              ovrGap > 0
                ? 'bg-[#1D1612] border-[#F4C430]/50'
                : 'bg-[#0D1E16] border-[#00A859]/45'
            }`}
          >
            <div className="flex items-start gap-3">
              {ovrGap > 0 ? (
                <AlertTriangle className="w-5 h-5 text-[#F4C430] shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-5 h-5 text-[#34D399] shrink-0 mt-0.5" />
              )}
              <div className="space-y-0.5">
                <p className="text-xs sm:text-sm font-bold text-white">
                  {ovrGap > 0
                    ? `Aanbevolen Team-OVR: ${nextMatchInfo.recommendedOvr} (jij hebt ${teamOvr} · ${ovrGap} OVR verschil)`
                    : `Team klaar voor ${nextMatchInfo.stageLabel}! (${teamOvr} vs aanbevolen ${nextMatchInfo.recommendedOvr})`}
                </p>
                <p className="text-xs text-slate-300">
                  {ovrGap > 0
                    ? 'Deze Belgische tegenstander is sneller en heeft een sterkere doelman. Upgrade je Basis 8 of koop schoenen & handschoenen!'
                    : 'Jouw upgrades geven zichtbaar voordeel op snelheid, passing, tackling en afwerking.'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenShop}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
                ovrGap > 0
                  ? 'bg-[#F4C430] hover:bg-amber-400 text-slate-950'
                  : 'bg-[#121A26] hover:bg-slate-800 border border-slate-700 text-white'
              }`}
            >
              <ShoppingBag className="w-4 h-4 shrink-0" />
              <span>
                {ovrGap > 0
                  ? `Upgrade Team (${coinsBalance} munten)`
                  : `Clubwinkel (${coinsBalance})`}
              </span>
            </button>
          </div>
        </div>
      ) : null}

      {/* Mobile Round Switcher */}
      <div className="grid grid-cols-4 gap-1 p-1 bg-[#121A26] border border-slate-800 rounded-xl md:hidden">
        {ROUND_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setMobileRound(tab.id)}
            className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              mobileRound === tab.id ? 'bg-[#00A859] text-white' : 'text-slate-400'
            }`}
          >
            {tab.shortLabel}
          </button>
        ))}
      </div>

      {/* 4-Round Knock-out Schema */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-2xl font-bold text-white">
            Beker van België Schema (16 Clubs)
          </h2>
          <span className="text-xs text-slate-400 hidden sm:inline">
            Gelijkspel na reguliere tijd = 3D Strafschoppenreeks
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {ROUND_TABS.map((round) => {
            const matches = tournament.knockoutMatches.filter((m) => m.stage === round.id);
            const showMobile = mobileRound === round.id;
            return (
              <div
                key={round.id}
                className={`space-y-3 ${showMobile ? 'block' : 'hidden md:block'}`}
              >
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <h3
                    className={`text-xs font-bold uppercase tracking-wider ${
                      round.id === 'final' ? 'text-[#F4C430]' : 'text-slate-300'
                    }`}
                  >
                    {round.label}
                  </h3>
                  <span className="font-mono-num text-[11px] text-slate-400">
                    OVR {matches[0]?.recommendedOvr || 80}+
                  </span>
                </div>
                <div className="space-y-3">
                  {matches.map((m, i) => renderKnockoutBox(m, i))}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};

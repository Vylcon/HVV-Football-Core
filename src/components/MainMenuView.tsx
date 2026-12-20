import React, { useState } from 'react';
import { ChevronRight, Coins, Flame, Info, Play, Shield, ShoppingBag, Sparkles, Trophy, Users } from 'lucide-react';
import { assignStartersToFormation, HOUTHALEN_CLUB, LIMBURG_OPPONENTS } from '../data/houthalenSquad';
import { AI_DIFFICULTY_CONFIGS } from '../services/coinsService';
import { APP_VERSION } from '../version';
import {
  AiDifficulty,
  FormationId,
  MatchMode,
  OpponentTeam,
  PlayStyleMode,
  PlayerProfile,
  PlayerSeasonStat,
} from '../types/game';
import { ClubCrest } from './ClubCrest';
import { PlayerAvatarSvg } from './PlayerAvatarSvg';
import { PlayerCard } from './PlayerCard';

interface MainMenuViewProps {
  squad: PlayerProfile[];
  captainId: string;
  starterIds: string[];
  formation: FormationId;
  selectedOpponentId: string;
  matchMinutes: number;
  difficulty: AiDifficulty;
  matchMode: MatchMode;
  playStyle: PlayStyleMode;
  coinsBalance: number;
  seasonStats: PlayerSeasonStat[];
  onSelectCaptain: (id: string) => void;
  onSelectGoalkeeper: (id: string) => void;
  onSelectOpponent: (id: string) => void;
  onSelectFormation: (formation: FormationId) => void;
  onSelectDuration: (seconds: number) => void;
  onSelectDifficulty: (difficulty: AiDifficulty) => void;
  onSelectMatchMode: (mode: MatchMode) => void;
  onSelectPlayStyle: (mode: PlayStyleMode) => void;
  onStartFriendly: () => void;
  onOpenTournament: () => void;
  onOpenCards: () => void;
  onOpenShop: () => void;
  onOpenMultiplayer: () => void;
}

export const MainMenuView: React.FC<MainMenuViewProps> = ({
  squad,
  captainId,
  starterIds,
  formation,
  selectedOpponentId,
  matchMinutes,
  difficulty,
  matchMode,
  playStyle,
  coinsBalance,
  seasonStats,
  onSelectCaptain,
  onSelectGoalkeeper,
  onSelectOpponent,
  onSelectFormation,
  onSelectDuration,
  onSelectDifficulty,
  onSelectMatchMode,
  onSelectPlayStyle,
  onStartFriendly,
  onOpenTournament,
  onOpenCards,
  onOpenShop,
  onOpenMultiplayer,
}) => {
  const isFutsal = matchMode === 'futsal';
  const captain = squad.find((p) => p.id === captainId) || squad[0];
  const [showCaptainInfo, setShowCaptainInfo] = useState(false);
  const captainSeason = seasonStats.find((s) => s.playerId === captain.id);
  const activeGoalieId = starterIds[0] || 'robin';
  const activeGoalie = squad.find((p) => p.id === activeGoalieId) || squad[0];
  const starters = starterIds
    .map((id) => squad.find((p) => p.id === id))
    .filter((p): p is PlayerProfile => Boolean(p));
  const selectedOpponent: OpponentTeam =
    LIMBURG_OPPONENTS.find((o) => o.id === selectedOpponentId) || LIMBURG_OPPONENTS[0];
  const assignedStarters = assignStartersToFormation(starters, formation);
  const benchPlayers = squad.filter((p) => !starterIds.includes(p.id));

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8 pb-24 md:pb-12">
      {/* Hero Split: Club Identity + Active Captain Spotlight */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Mijnstadion Matchday Launchpad */}
        <div className="lg:col-span-8 rounded-2xl bg-gradient-to-br from-[#11261D] via-[#121A26] to-[#0E141E] border border-slate-800 p-5 sm:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300 font-medium">
              <div className="flex flex-wrap items-center gap-2">
                <span>Koninklijke Houthalen VV</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num text-[#F4C430]">Stamnr. {HOUTHALEN_CLUB.stamnummer}</span>
                <span aria-hidden="true">·</span>
                <span>{isFutsal ? 'Sporthal Houthalen 5v5' : `${HOUTHALEN_CLUB.stadium} 8v8`}</span>
              </div>
              <span
                data-testid="app-version"
                className="font-mono-num text-[11px] font-bold px-2 py-0.5 rounded bg-[#0B1018]/85 border border-white/15 text-emerald-300 tracking-wide"
              >
                Versie {APP_VERSION}
              </span>
            </div>

            <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-white leading-[1.02] max-w-2xl text-balance">
              {isFutsal ? 'Zaalvoetbal 5 tegen 5' : 'U12 Championship 8 tegen 8'}
            </h1>

            <p className="text-sm sm:text-base text-slate-300 max-w-xl leading-relaxed">
              {isFutsal
                ? 'Snel parketspel in Sporthal Houthalen met houten boarding waar de bal tegen afkaatst, zware plofbal met minder stuit en flitsende passes.'
                : 'Kies jouw kapitein uit de 14-koppige selectie, train je spelers in de Clubwinkel en strijd op het kunstgras van het Mijnstadion om de Beker van België U12.'}
            </p>
          </div>

          {/* Wedstrijdvorm Selector: Veldvoetbal 8v8 vs Zaalvoetbal 5v5 */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#0B1018] border border-slate-800" role="group" aria-label="Wedstrijdvorm">
            <button
              type="button"
              data-testid="mode-outdoor"
              onClick={() => onSelectMatchMode('outdoor')}
              className={`min-h-[46px] px-3 py-2 rounded-lg text-left transition-all flex flex-col justify-center ${
                !isFutsal
                  ? 'bg-[#00A859] text-white shadow-md'
                  : 'text-slate-300 hover:bg-slate-800/70'
              }`}
            >
              <span className="text-xs sm:text-sm font-bold leading-tight">Veldvoetbal 8v8</span>
              <span className={`text-[10px] leading-tight mt-0.5 ${!isFutsal ? 'text-emerald-100' : 'text-slate-400'}`}>
                Mijnstadion · Kunstgras &amp; zijlijnen
              </span>
            </button>
            <button
              type="button"
              data-testid="mode-futsal"
              onClick={() => onSelectMatchMode('futsal')}
              className={`min-h-[46px] px-3 py-2 rounded-lg text-left transition-all flex flex-col justify-center ${
                isFutsal
                  ? 'bg-gradient-to-r from-[#C87D28] to-[#D99B26] text-slate-950 shadow-md'
                  : 'text-slate-300 hover:bg-slate-800/70'
              }`}
            >
              <span className="text-xs sm:text-sm font-bold leading-tight">Zaalvoetbal 5v5</span>
              <span className={`text-[10px] leading-tight mt-0.5 ${isFutsal ? 'text-slate-900 font-medium' : 'text-slate-400'}`}>
                Sporthal · Parket, boarding &amp; plofbal
              </span>
            </button>
          </div>

          {/* Match Setup Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 pt-2 border-t border-white/10">
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">
                Tegenstander
              </label>
              <select
                value={selectedOpponentId}
                onChange={(e) => onSelectOpponent(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-lg bg-[#0B1018] border border-slate-700 text-sm text-white focus:outline-none focus:border-[#00A859]"
              >
                {LIMBURG_OPPONENTS.map((opp) => (
                  <option key={opp.id} value={opp.id}>
                    {opp.name} ({opp.rating})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">
                Doelman (DM)
              </label>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0B1018] border border-slate-800">
                {[
                  { id: 'robin', label: 'Robin', sub: 'Standaard' },
                  { id: 'yahya', label: 'Yahya', sub: 'Keuze' },
                ].map((gk) => {
                  const selected = activeGoalieId === gk.id;
                  return (
                    <button
                      key={gk.id}
                      type="button"
                      onClick={() => onSelectGoalkeeper(gk.id)}
                      className={`min-h-[36px] px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap flex items-center justify-center gap-1 ${
                        selected
                          ? 'bg-[#D4E830] text-slate-950 font-bold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                      title={`${gk.label} (${gk.sub})`}
                    >
                      <span>{gk.label}</span>
                      {gk.id === 'robin' && (
                        <span className={`text-[9px] ${selected ? 'text-slate-800' : 'text-slate-500'}`}>
                          ★
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">
                {isFutsal ? 'Formatie (5v5)' : 'Formatie (8v8)'}
              </label>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#0B1018] border border-slate-800">
                {(isFutsal
                  ? (['1-2-1', '1-2-2', '1-3-1'] as FormationId[])
                  : (['1-2-3-2', '1-3-2-2', '1-2-2-3'] as FormationId[])
                ).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => onSelectFormation(f)}
                    className={`min-h-[36px] rounded-md font-mono-num text-xs font-semibold transition-colors whitespace-nowrap ${
                      formation === f
                        ? isFutsal
                          ? 'bg-[#D99B26] text-slate-950 font-bold'
                          : 'bg-[#00A859] text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">
                Wedstrijdduur
              </label>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#0B1018] border border-slate-800">
                {[
                  { label: '2×1:30', sec: 180 },
                  { label: '2×2:30', sec: 300 },
                  { label: '2×4:00', sec: 480 },
                ].map((opt) => (
                  <button
                    key={opt.sec}
                    type="button"
                    onClick={() => onSelectDuration(opt.sec)}
                    className={`min-h-[36px] rounded-md font-mono-num text-xs font-semibold transition-colors whitespace-nowrap ${
                      matchMinutes === opt.sec
                        ? 'bg-[#F4C430] text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Spelmodus Selector: Klassiek 8v8 vs 3D Lijn-Tactiek */}
          <div className="rounded-xl bg-[#0B1018]/90 border border-slate-800 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-300">
                Spelmodus (Camera &amp; Besturing)
              </span>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                {playStyle === 'draw3d' ? 'Nieuw: Echt 3D + Lijn Tekenen' : 'Klassieke Stadioncamera'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" role="group" aria-label="Spelmodus">
              <button
                type="button"
                data-testid="playstyle-classic"
                onClick={() => onSelectPlayStyle('classic')}
                className={`min-h-[54px] px-3.5 py-2 rounded-lg border text-left transition-all flex flex-col justify-center ${
                  playStyle === 'classic'
                    ? 'bg-[#16271F] border-[#00A859] text-white shadow-md'
                    : 'bg-[#121A26] border-slate-800 text-slate-300 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold">{isFutsal ? 'Klassiek 5v5 Zaal' : 'Klassiek 8v8'}</span>
                  {playStyle === 'classic' && (
                    <span className="text-[10px] font-bold text-[#00A859]">Actief</span>
                  )}
                </div>
                <span className="text-[11px] text-slate-400 leading-tight mt-0.5">
                  TV-camera met directe pass-, schot- en tackle-knoppen
                </span>
              </button>

              <button
                type="button"
                data-testid="playstyle-draw3d"
                onClick={() => onSelectPlayStyle('draw3d')}
                className={`min-h-[54px] px-3.5 py-2 rounded-lg border text-left transition-all flex flex-col justify-center ${
                  playStyle === 'draw3d'
                    ? 'bg-gradient-to-r from-[#192D21] to-[#232214] border-[#F4C430] text-white shadow-md'
                    : 'bg-[#121A26] border-slate-800 text-slate-300 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold inline-flex items-center gap-1.5">
                    <span>3D Lijn-Tactiek</span>
                    <span className="px-1.5 py-0.5 rounded bg-[#F4C430] text-slate-950 text-[9px] font-extrabold tracking-wide">
                      3D
                    </span>
                  </span>
                  {playStyle === 'draw3d' && (
                    <span className="text-[10px] font-bold text-[#F4C430]">Actief</span>
                  )}
                </div>
                <span className="text-[11px] text-slate-400 leading-tight mt-0.5">
                  Achter-speler 3D-camera, pauzeer &amp; teken pas- of krulschotlijnen op het veld
                </span>
              </button>
            </div>
          </div>

          {/* AI Difficulty Mode + 3-Pass Combo Power-Up Info Strip */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-stretch">
            <div className="md:col-span-7 rounded-xl bg-[#0B1018]/90 border border-slate-800 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-300 inline-flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-[#F4C430]" />
                  AI Niveau &amp; Muntenbeloning
                </span>
                <button
                  type="button"
                  onClick={onOpenShop}
                  className="text-[11px] font-mono-num font-bold text-[#F4C430] hover:text-amber-200 inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <Coins className="w-3.5 h-3.5" />
                  <span>{coinsBalance} munten</span>
                  <span aria-hidden="true" className="text-slate-500">·</span>
                  <ShoppingBag className="w-3 h-3" />
                  <span className="font-sans underline underline-offset-2">Clubwinkel</span>
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="AI Niveau">
                {(['easy', 'normal', 'hard'] as AiDifficulty[]).map((diffId) => {
                  const cfg = AI_DIFFICULTY_CONFIGS[diffId];
                  const selected = difficulty === diffId;
                  const activeTone =
                    diffId === 'easy'
                      ? 'bg-[#00A859] border-emerald-300/60 text-white'
                      : diffId === 'normal'
                        ? 'bg-[#F4C430] border-amber-200 text-slate-950'
                        : 'bg-[#D92B2B] border-red-300/60 text-white';
                  return (
                    <button
                      key={diffId}
                      type="button"
                      data-testid={`difficulty-${diffId}`}
                      onClick={() => onSelectDifficulty(diffId)}
                      className={`min-h-[44px] px-2 py-1.5 rounded-lg border text-center transition-all flex flex-col items-center justify-center ${
                        selected
                          ? `${activeTone} font-bold shadow-md`
                          : 'bg-[#121A26] border-slate-800 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <span className="text-xs leading-tight">{cfg.label}</span>
                      <span
                        className={`text-[10px] font-mono-num leading-tight mt-0.5 ${
                          selected
                            ? diffId === 'normal'
                              ? 'text-slate-950 font-semibold'
                              : 'text-white font-semibold'
                            : 'text-[#F4C430]'
                        }`}
                      >
                        {cfg.coinMultiplier.toString().replace('.', ',')}x munten
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="md:col-span-5 rounded-xl bg-gradient-to-br from-[#17241B] to-[#0E1621] border border-[#00A859]/35 p-3 flex flex-col justify-center gap-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#F4C430]">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>3x Pass Combo Power-Up</span>
              </div>
              <p className="text-[11px] text-slate-300 leading-snug">
                Geef <strong className="text-white">3 passes op rij</strong> en ontgrendel een{' '}
                <strong className="text-[#F4C430]">Superknal</strong> (Schot) of{' '}
                <strong className="text-sky-300">Magische Truuk</strong> (toets R) voor extra munten!
              </p>
            </div>
          </div>

          {/* Primary Match & Tournament Actions */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
            <div className="flex items-center gap-3">
              <ClubCrest size={34} />
              <span className="text-xs font-semibold text-slate-400">VS</span>
              <ClubCrest
                isHouthalen={false}
                primaryColor={selectedOpponent.primaryColor}
                secondaryColor={selectedOpponent.secondaryColor}
                label={selectedOpponent.shortName}
                size={34}
              />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white truncate">
                  {selectedOpponent.name}
                </p>
                <p className="text-xs text-slate-400 truncate">
                  {selectedOpponent.style}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5">
              <button
                type="button"
                onClick={onOpenMultiplayer}
                title="Speel 1v1 tegen een vriend zonder account"
                className="flex-1 sm:flex-none min-h-[46px] px-4 py-2.5 rounded-xl bg-sky-600/20 hover:bg-sky-600/35 border border-sky-400/50 text-sky-200 text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <Users className="w-4 h-4 text-sky-400" />
                1v1 Online
              </button>
              <button
                type="button"
                onClick={onOpenTournament}
                className="flex-1 sm:flex-none min-h-[46px] px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <Trophy className="w-4 h-4 text-[#F4C430]" />
                Beker van België
              </button>
              <button
                type="button"
                onClick={onStartFriendly}
                className="flex-1 sm:flex-none min-h-[46px] px-6 py-2.5 rounded-xl bg-[#00A859] hover:bg-[#059669] text-white text-sm font-bold transition-all inline-flex items-center justify-center gap-2 whitespace-nowrap shadow-lg shadow-[#00A859]/25"
              >
                <Play className="w-4 h-4 fill-current" />
                Start Wedstrijd
              </button>
            </div>
          </div>
        </div>

        {/* Right: Active Captain Card Spotlight */}
        <div className="lg:col-span-4 flex flex-col">
          <div className="flex items-center justify-between mb-2 px-1">
            <h2 className="font-display text-lg font-bold tracking-wide text-[#F4C430]">
              Gekozen Kapitein (C)
            </h2>
            <button
              type="button"
              onClick={() => setShowCaptainInfo((v) => !v)}
              aria-expanded={showCaptainInfo}
              className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#F4C430]/12 border border-[#F4C430]/35 text-xs font-semibold text-[#F4C430] inline-flex items-center gap-1.5 active:scale-95 transition-transform"
            >
              <Info className="w-3.5 h-3.5 shrink-0" />
              <span>+4 Bonus</span>
            </button>
          </div>
          {showCaptainInfo && (
            <div className="mb-2.5 rounded-xl bg-[#161E17] border border-[#F4C430]/45 px-3.5 py-2.5 text-xs text-slate-200 leading-relaxed space-y-1">
              <p>
                <span className="font-bold text-[#F4C430]">+4 op Snelheid, Schot, Pass &amp; Verdediging</span>{' '}
                (gewone basisspelers krijgen +2).
              </p>
              <p className="text-slate-300">
                Draagt de gouden aanvoerdersband, staat vast in de basisopstelling, start met de bal bij de aftrap en spaart alle punten voor jouw naam op het Leaderboard (zonder inloggen).
              </p>
            </div>
          )}
          <div className="flex-1">
            <PlayerCard
              player={captain}
              isCaptain={true}
              isStarter={starterIds.includes(captain.id)}
              isActiveGoalie={activeGoalieId === captain.id}
              seasonStat={captainSeason}
              onSelectCaptain={onSelectCaptain}
            />
          </div>
          <p className="mt-2 px-1 text-[11px] text-slate-400 leading-snug">
            +4 op Snelheid, Schot, Pass &amp; Verdediging · Gouden band · Scoor punten voor jouw naam op het Leaderboard
          </p>
        </div>
      </section>

      {/* Captain Selector Strip in Main Menu (All 14 Players) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">
              Kapitein Keuze — Selectie U12 (14 spelers)
            </h2>
            <p className="text-xs sm:text-sm text-slate-400">
              Tik op een speler om de gouden aanvoerdersband direct door te geven voor de volgende aftrap.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenCards}
            className="min-h-[40px] px-3 py-1.5 text-xs sm:text-sm font-semibold text-[#F4C430] hover:text-white transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            Alle kaarten
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2.5">
          {squad.map((player) => {
            const isCap = player.id === captainId;
            const isStart = starterIds.includes(player.id);
            const isGoalie = activeGoalieId === player.id;
            const roleLabel = isGoalie
              ? 'DM'
              : player.role === 'DM' && isStart
                ? 'VER'
                : player.role;
            return (
              <button
                key={player.id}
                type="button"
                onClick={() => onSelectCaptain(player.id)}
                className={`min-h-[88px] p-2.5 rounded-xl border text-left transition-all flex flex-col items-center justify-between gap-1 ${
                  isCap
                    ? 'bg-[#1D2818] border-[#F4C430] shadow-md shadow-[#F4C430]/15'
                    : 'bg-[#121A26] border-slate-800 hover:border-slate-600'
                }`}
              >
                <div className="w-full flex items-center justify-between text-[11px]">
                  <span className="font-mono-num font-bold text-slate-400">
                    #{player.number}
                  </span>
                  {isCap ? (
                    <span className="font-mono-num font-bold text-[#F4C430]">
                      (C)
                    </span>
                  ) : (
                    <span className={isGoalie ? 'text-[#D4E830] font-semibold' : 'text-slate-500'}>
                      {isStart ? roleLabel : 'Bank'}
                    </span>
                  )}
                </div>

                <PlayerAvatarSvg
                  avatar={{ ...player.avatar, isGoalie }}
                  number={player.number}
                  size={46}
                />

                <span className="font-display text-base font-bold text-white truncate max-w-full">
                  {player.name}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 8v8 Tactical Lineup Preview */}
      <section className="rounded-2xl bg-[#121A26] border border-slate-800 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-[#00A859]" />
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
                {isFutsal ? `Basisopstelling 5v5 Zaal (${formation})` : `Basisopstelling 8v8 (${formation})`}
              </h2>
              <p className="text-xs text-slate-400">
                Doelman: <span className="text-[#D4E830] font-semibold">{activeGoalie.name}</span>
                {activeGoalie.id === 'robin' ? ' (Standaard)' : ''}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0B1018] border border-slate-800">
              {(['robin', 'yahya'] as const).map((gkId) => {
                const gkName = gkId === 'robin' ? 'DM: Robin' : 'DM: Yahya';
                const active = activeGoalieId === gkId;
                return (
                  <button
                    key={gkId}
                    type="button"
                    onClick={() => onSelectGoalkeeper(gkId)}
                    className={`min-h-[34px] px-2.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#D4E830] text-slate-950 font-bold'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {gkName}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={onOpenCards}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white transition-colors whitespace-nowrap"
            >
              Opstelling & Wissels aanpassen
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* 2D Mini Tactical Pitch */}
          <div
            className={`lg:col-span-7 relative w-full aspect-[16/10] rounded-xl border overflow-hidden ${
              isFutsal
                ? 'bg-gradient-to-r from-[#7B4B24] via-[#A26835] to-[#7B4B24] border-amber-300/40'
                : 'bg-gradient-to-r from-[#134E2A] via-[#176134] to-[#134E2A] border-white/15'
            }`}
          >
            {/* Pitch markings */}
            <div className={`absolute inset-3 border rounded-sm pointer-events-none ${isFutsal ? 'border-white/55' : 'border-white/30'}`} />
            <div className={`absolute top-3 bottom-3 left-1/2 w-px pointer-events-none ${isFutsal ? 'bg-white/55' : 'bg-white/30'}`} />
            <div className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-16 h-16 rounded-full border pointer-events-none ${isFutsal ? 'border-white/55' : 'border-white/30'}`} />

            {assignedStarters.map(({ profile: p, slot, isGK }) => {
              const leftPct = ((slot.x + 1) / 2) * 86 + 7;
              const topPct = ((slot.z + 1) / 2) * 80 + 10;
              const isCap = p.id === captainId;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectCaptain(p.id)}
                  style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center group"
                >
                  <span
                    className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center font-mono-num text-xs font-bold border-2 shadow-md transition-transform group-hover:scale-110 ${
                      isGK
                        ? 'bg-[#D4E830] text-slate-950 border-slate-900'
                        : 'bg-[#00A859] text-white border-white'
                    } ${isCap ? 'ring-2 ring-[#F4C430] ring-offset-2 ring-offset-[#176134]' : ''}`}
                  >
                    {p.number}
                  </span>
                  <span className="mt-1 px-1.5 py-0.5 rounded bg-black/75 text-[10px] sm:text-[11px] font-semibold text-white whitespace-nowrap">
                    {p.name}
                    {isCap ? ' (C)' : ''}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Bench & Quick Info */}
          <div className="lg:col-span-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-300">
              <Shield className="w-4 h-4 text-[#F4C430]" />
              <span>Wisselspelers op de bank ({benchPlayers.length})</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-2.5">
              {benchPlayers.map((sub) => (
                  <div
                    key={sub.id}
                    className="p-2.5 rounded-lg bg-[#0B1018] border border-slate-800 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="font-display text-base font-bold text-white truncate">
                        {sub.name}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {sub.role} · #{sub.number}
                      </p>
                    </div>
                    <span className="font-mono-num text-sm font-bold text-[#00A859]">
                      {sub.ovr}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

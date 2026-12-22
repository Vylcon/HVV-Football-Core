import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Play,
  SlidersHorizontal,
  Swords,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import {
  HOUTHALEN_CLUB,
  LIMBURG_OPPONENTS,
} from '../data/houthalenSquad';
import { AI_DIFFICULTY_CONFIGS } from '../services/coinsService';
import { APP_VERSION } from '../version';
import {
  AiDifficulty,
  CaptainChallenge,
  FormationId,
  MatchMode,
  OpponentTeam,
  PlayStyleMode,
  PlayerProfile,
  PlayerSeasonStat,
} from '../types/game';
import { ClubCrest } from './ClubCrest';
import { PlayerAvatarSvg } from './PlayerAvatarSvg';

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
  incomingChallenges?: CaptainChallenge[];
  onlineOthersCount?: number;
  challengeBusyId?: string | null;
  onAcceptChallenge?: (challenge: CaptainChallenge) => void;
  onDeclineChallenge?: (challenge: CaptainChallenge) => void;
  onOpenLeaderboard?: () => void;
}

type WizardStep = 'mode' | 'playstyle' | 'opponent' | 'kickoff';

const DURATION_OPTIONS = [
  { label: '2×1:30', sec: 180 },
  { label: '2×2:30', sec: 300 },
  { label: '2×4:00', sec: 480 },
];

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
  onOpenMultiplayer,
  incomingChallenges = [],
  onlineOthersCount = 0,
  challengeBusyId = null,
  onAcceptChallenge,
  onDeclineChallenge,
  onOpenLeaderboard,
}) => {
  const [wizardStep, setWizardStep] = useState<WizardStep>('mode');
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [showChallengesDrawer, setShowChallengesDrawer] = useState(false);

  const isFutsal = matchMode === 'futsal';
  const captain = squad.find((p) => p.id === captainId) || squad[0];
  const activeGoalieId = starterIds[0] || 'robin';
  const activeGoalie = squad.find((p) => p.id === activeGoalieId) || squad[0];
  const selectedOpponent: OpponentTeam =
    LIMBURG_OPPONENTS.find((o) => o.id === selectedOpponentId) || LIMBURG_OPPONENTS[0];
  const formations: FormationId[] = isFutsal
    ? ['1-2-1', '1-2-2', '1-3-1']
    : ['1-2-3-2', '1-3-2-2', '1-2-2-3'];
  const durationLabel =
    DURATION_OPTIONS.find((opt) => opt.sec === matchMinutes)?.label || '2×2:30';
  const modeLabel = isFutsal ? 'Zaalvoetbal 5v5' : 'Veldvoetbal 8v8';
  const styleLabel = playStyle === 'classic' ? 'Klassiek' : '3D Lijn-Tactiek';
  const diffConfig = AI_DIFFICULTY_CONFIGS[difficulty];

  const handleChooseMode = (mode: MatchMode) => {
    onSelectMatchMode(mode);
    setShowMoreOptions(false);
    setWizardStep('playstyle');
  };

  const handleChoosePlayStyle = (style: PlayStyleMode) => {
    onSelectPlayStyle(style);
    setWizardStep('opponent');
  };

  const handleBack = () => {
    if (wizardStep === 'kickoff') setWizardStep('opponent');
    else if (wizardStep === 'opponent') setWizardStep('playstyle');
    else if (wizardStep === 'playstyle') setWizardStep('mode');
  };

  const activeMainStep =
    wizardStep === 'mode' || wizardStep === 'playstyle'
      ? 1
      : wizardStep === 'opponent'
        ? 2
        : 3;

  const accentText = isFutsal ? 'text-[#F4C430]' : 'text-[#00A859]';
  const accentBg = isFutsal
    ? 'bg-[#D99B26] hover:bg-[#E5A931] text-slate-950 shadow-[#D99B26]/20'
    : 'bg-[#00A859] hover:bg-[#059669] text-white shadow-[#00A859]/25';
  const accentBorder = isFutsal ? 'border-[#D99B26]/40' : 'border-[#00A859]/35';

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-10 pb-24 md:pb-12 min-h-[calc(100vh-5rem)] flex flex-col justify-center">
      {/* Compact Wizard Header & Progress */}
      {wizardStep !== 'mode' && (
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <button
            type="button"
            onClick={handleBack}
            className="min-h-[44px] px-2 -ml-2 rounded-lg text-sm font-medium text-slate-300 hover:text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4C430]"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Terug</span>
          </button>

          <nav
            aria-label="Stappen"
            className="flex items-center gap-2 sm:gap-3 text-xs font-medium"
          >
            {[
              { num: 1, label: 'Spelvorm', target: 'mode' as WizardStep },
              { num: 2, label: 'Tegenstander', target: 'opponent' as WizardStep },
              { num: 3, label: 'Aftrap', target: 'kickoff' as WizardStep },
            ].map((step, idx) => {
              const isCurrent = activeMainStep === step.num;
              const isDone = activeMainStep > step.num;
              return (
                <React.Fragment key={step.num}>
                  {idx > 0 && (
                    <span aria-hidden="true" className="text-slate-600">
                      ·
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={!isDone}
                    onClick={() => isDone && setWizardStep(step.target)}
                    className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                      isCurrent
                        ? `${isFutsal ? 'border-[#D99B26]' : 'border-[#00A859]'} text-white font-semibold`
                        : isDone
                          ? 'border-transparent text-slate-300 hover:text-white cursor-pointer'
                          : 'border-transparent text-slate-500 cursor-default'
                    }`}
                  >
                    {step.num}. {step.label}
                  </button>
                </React.Fragment>
              );
            })}
          </nav>
        </div>
      )}

      {/* STEP 1: SPELVORM */}
      {wizardStep === 'mode' && (
        <section
          key="step-mode"
          className="space-y-6 transition-opacity duration-200"
        >
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="space-y-1.5 text-center sm:text-left">
              <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.05] text-balance">
                Wat wil je spelen?
              </h1>
              <p className="text-sm sm:text-base text-slate-400">
                Kies een spelvorm om stap voor stap klaar te staan voor de aftrap.
              </p>
            </div>

            <button
              type="button"
              data-testid="menu-challenges-badge"
              onClick={() => {
                if (incomingChallenges.length > 0) {
                  setShowChallengesDrawer((v) => !v);
                } else {
                  onOpenLeaderboard?.();
                }
              }}
              className={`self-center sm:self-end min-h-[42px] px-3.5 rounded-xl border text-xs font-bold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                incomingChallenges.length > 0
                  ? 'bg-[#142219] border-[#00A859] text-[#00E076]'
                  : onlineOthersCount > 0
                    ? 'bg-[#121A26] border-[#00A859]/50 hover:border-[#00A859] text-slate-100'
                    : 'bg-[#121A26] border-slate-800 hover:border-[#F4C430]/50 text-slate-300'
              }`}
            >
              <Swords className={`w-4 h-4 shrink-0 ${incomingChallenges.length > 0 ? 'text-[#F4C430]' : onlineOthersCount > 0 ? 'text-[#00A859]' : 'text-slate-400'}`} />
              <span>
                {incomingChallenges.length > 0
                  ? `Uitdagingen (${incomingChallenges.length})`
                  : onlineOthersCount > 0
                    ? `Daag uit · ${onlineOthersCount} online`
                    : 'Daag uit · 0 online'}
              </span>
            </button>
          </div>

          {showChallengesDrawer && incomingChallenges.length > 0 && (
            <div className="rounded-2xl bg-[#142219] border border-[#00A859]/60 p-4 space-y-2.5">
              <p className="text-xs font-bold text-[#00E076]">
                Openstaande uitdagingen voor {captain.name}
              </p>
              <div className="divide-y divide-slate-800/70">
                {incomingChallenges.map((c) => {
                  const busy = challengeBusyId === c.id;
                  return (
                    <div
                      key={c.id}
                      className="py-2.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <div>
                        <p className="font-display text-lg font-bold text-white">
                          {c.fromCaptainName} daagt je uit!
                        </p>
                        <p className="text-xs text-slate-300 font-mono-num">
                          {c.mpMode === '1v1' ? '1v1 duel' : 'Samen Co-op'} · {Math.round(c.durationSeconds / 60)} min · Veld 8v8
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onDeclineChallenge?.(c)}
                          className="min-h-[42px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 inline-flex items-center gap-1"
                        >
                          <X className="w-4 h-4" />
                          <span>Weiger</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onAcceptChallenge?.(c)}
                          className="min-h-[42px] px-3.5 rounded-xl bg-[#00A859] hover:bg-[#059669] text-xs font-bold text-white inline-flex items-center gap-1"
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

          <div
            className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-stretch"
            role="group"
            aria-label="Spelvormen"
          >
            {/* Veldvoetbal 8v8 */}
            <button
              type="button"
              data-testid="mode-outdoor"
              onClick={() => handleChooseMode('outdoor')}
              className={`min-h-[152px] sm:min-h-[168px] p-6 rounded-2xl border text-left transition-all duration-150 flex flex-col justify-between gap-4 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00A859] ${
                !isFutsal
                  ? 'bg-gradient-to-br from-[#122B20] to-[#111B24] border-[#00A859]/80 hover:border-[#00A859]'
                  : 'bg-[#121A26] border-slate-800 hover:border-[#00A859]/70'
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-display text-3xl font-extrabold tracking-wide text-white leading-none">
                    Veldvoetbal 8v8
                  </span>
                  <span className="font-mono-num text-xs font-bold text-[#00A859]">
                    8v8
                  </span>
                </div>
                <p className="text-sm text-slate-300/90 leading-snug">
                  Mijnstadion · Kunstgras, zijlijnen &amp; hoekschoppen
                </p>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-emerald-300">
                <span>{!isFutsal ? 'Laatst gekozen · Verder' : 'Kies veldvoetbal'}</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </div>
            </button>

            {/* Zaalvoetbal 5v5 */}
            <button
              type="button"
              data-testid="mode-futsal"
              onClick={() => handleChooseMode('futsal')}
              className={`min-h-[152px] sm:min-h-[168px] p-6 rounded-2xl border text-left transition-all duration-150 flex flex-col justify-between gap-4 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D99B26] ${
                isFutsal
                  ? 'bg-gradient-to-br from-[#2B2012] to-[#171B24] border-[#D99B26]/80 hover:border-[#D99B26]'
                  : 'bg-[#121A26] border-slate-800 hover:border-[#D99B26]/70'
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-display text-3xl font-extrabold tracking-wide text-white leading-none">
                    Zaalvoetbal 5v5
                  </span>
                  <span className="font-mono-num text-xs font-bold text-[#F4C430]">
                    5v5
                  </span>
                </div>
                <p className="text-sm text-slate-300/90 leading-snug">
                  Sporthal Houthalen · Parket, boarding &amp; plofbal
                </p>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-amber-300">
                <span>{isFutsal ? 'Laatst gekozen · Verder' : 'Kies zaalvoetbal'}</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </div>
            </button>

            {/* Beker van België */}
            <button
              type="button"
              data-testid="mode-tournament"
              onClick={onOpenTournament}
              className="min-h-[152px] sm:min-h-[168px] p-6 rounded-2xl border border-slate-800 hover:border-[#F4C430]/75 bg-[#121A26] text-left transition-all duration-150 flex flex-col justify-between gap-4 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4C430]"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-display text-3xl font-extrabold tracking-wide text-white leading-none">
                    Beker van België
                  </span>
                  <Trophy className="w-5 h-5 text-[#F4C430] shrink-0" />
                </div>
                <p className="text-sm text-slate-300/90 leading-snug">
                  Toernooi U12 · Poules &amp; knock-out om de beker
                </p>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#F4C430]">
                <span>Open toernooi</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </div>
            </button>

            {/* 1v1 & Co-Op */}
            <button
              type="button"
              data-testid="mode-multiplayer"
              onClick={onOpenMultiplayer}
              className="min-h-[152px] sm:min-h-[168px] p-6 rounded-2xl border border-slate-800 hover:border-sky-400/75 bg-[#121A26] text-left transition-all duration-150 flex flex-col justify-between gap-4 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-display text-3xl font-extrabold tracking-wide text-white leading-none">
                    1v1 &amp; Co-Op
                  </span>
                  <Users className="w-5 h-5 text-sky-400 shrink-0" />
                </div>
                <p className="text-sm text-slate-300/90 leading-snug">
                  Online met kamercode · Zonder account spelen
                </p>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-sky-300">
                <span>Open online kamer</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </div>
            </button>
          </div>
        </section>
      )}

      {/* SHORT SUB-STEP: BESTURING (Klassiek vs 3D Lijn-Tactiek) */}
      {wizardStep === 'playstyle' && (
        <section
          key="step-playstyle"
          className="space-y-6 transition-opacity duration-200"
        >
          <div className="space-y-1.5">
            <p className={`text-xs font-semibold ${accentText}`}>
              {modeLabel} · {isFutsal ? 'Sporthal Houthalen' : HOUTHALEN_CLUB.stadium}
            </p>
            <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.05] text-balance">
              Hoe wil je spelen?
            </h1>
            <p className="text-sm sm:text-base text-slate-400">
              Kies je besturing; daarna kies je direct de tegenstander.
            </p>
          </div>

          <div
            className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-stretch"
            role="group"
            aria-label="Besturing"
          >
            <button
              type="button"
              data-testid="playstyle-classic"
              onClick={() => handleChoosePlayStyle('classic')}
              className={`min-h-[168px] p-6 rounded-2xl border text-left transition-all duration-150 flex flex-col justify-between gap-5 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00A859] ${
                playStyle === 'classic'
                  ? isFutsal
                    ? 'bg-gradient-to-br from-[#2B2012] to-[#171B24] border-[#D99B26]'
                    : 'bg-gradient-to-br from-[#122B20] to-[#111B24] border-[#00A859]'
                  : 'bg-[#121A26] border-slate-800 hover:border-slate-600'
              }`}
            >
              <div className="space-y-2">
                <span className="font-display text-3xl font-extrabold tracking-wide text-white leading-none block">
                  Klassiek
                </span>
                <p className="text-sm text-slate-300 leading-relaxed">
                  TV-camera met directe knoppen voor passen, sprinten en schieten.
                </p>
              </div>
              <div className={`flex items-center justify-between gap-2 text-xs font-semibold ${accentText}`}>
                <span>{playStyle === 'classic' ? 'Laatst gekozen · Verder' : 'Kies Klassiek'}</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </div>
            </button>

            <button
              type="button"
              data-testid="playstyle-draw3d"
              onClick={() => handleChoosePlayStyle('draw3d')}
              className={`min-h-[168px] p-6 rounded-2xl border text-left transition-all duration-150 flex flex-col justify-between gap-5 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4C430] ${
                playStyle === 'draw3d'
                  ? 'bg-gradient-to-br from-[#2A2413] to-[#141A23] border-[#F4C430]'
                  : 'bg-[#121A26] border-slate-800 hover:border-[#F4C430]/70'
              }`}
            >
              <div className="space-y-2">
                <span className="font-display text-3xl font-extrabold tracking-wide text-white leading-none block">
                  3D Lijn-Tactiek
                </span>
                <p className="text-sm text-slate-300 leading-relaxed">
                  Teken pas- of krulschotlijnen met je vinger of muis op het veld.
                </p>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#F4C430]">
                <span>{playStyle === 'draw3d' ? 'Laatst gekozen · Verder' : 'Kies 3D Lijn-Tactiek'}</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </div>
            </button>
          </div>
        </section>
      )}

      {/* STEP 2: TEGENSTANDER & AI-NIVEAU */}
      {wizardStep === 'opponent' && (
        <section
          key="step-opponent"
          className="space-y-6 transition-opacity duration-200"
        >
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-slate-400">
              <span className={accentText}>{modeLabel}</span>
              <span aria-hidden="true"> · </span>
              <span>{styleLabel}</span>
            </p>
            <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.05] text-balance">
              Tegenstander &amp; niveau
            </h1>
          </div>

          <div
            className={`rounded-2xl bg-[#121A26] border ${accentBorder} p-6 sm:p-7 space-y-6`}
          >
            {/* Opponent Picker */}
            <div className="space-y-3">
              <label
                htmlFor="opponent-select"
                className="block text-sm font-semibold text-white"
              >
                Kies je tegenstander
              </label>

              <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="flex items-center gap-3 shrink-0">
                  <ClubCrest
                    isHouthalen={false}
                    primaryColor={selectedOpponent.primaryColor}
                    secondaryColor={selectedOpponent.secondaryColor}
                    label={selectedOpponent.shortName}
                    size={48}
                  />
                </div>
                <div className="flex-1 min-w-0 space-y-1.5">
                  <select
                    id="opponent-select"
                    value={selectedOpponentId}
                    onChange={(e) => onSelectOpponent(e.target.value)}
                    className="w-full min-h-[48px] px-4 rounded-xl bg-[#0B1018] border border-slate-700 text-base font-medium text-white focus:outline-none focus:ring-2 focus:ring-[#00A859]"
                  >
                    {LIMBURG_OPPONENTS.map((opp) => (
                      <option key={opp.id} value={opp.id}>
                        {opp.name} ({opp.rating})
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-slate-400">
                    Sterkte{' '}
                    <span className="font-mono-num font-semibold text-slate-200">
                      {selectedOpponent.rating}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span>{selectedOpponent.style}</span>
                  </p>
                </div>
              </div>
            </div>

            {/* AI Difficulty */}
            <div className="space-y-3 pt-5 border-t border-white/10">
              <span className="block text-sm font-semibold text-white">
                AI-niveau &amp; beloning
              </span>
              <div
                className="grid grid-cols-3 gap-2.5"
                role="group"
                aria-label="AI Niveau"
              >
                {(['easy', 'normal', 'hard'] as AiDifficulty[]).map((diffId) => {
                  const cfg = AI_DIFFICULTY_CONFIGS[diffId];
                  const selected = difficulty === diffId;
                  const activeTone =
                    diffId === 'easy'
                      ? 'bg-[#00A859] border-[#00A859] text-white'
                      : diffId === 'normal'
                        ? 'bg-[#F4C430] border-[#F4C430] text-slate-950'
                        : 'bg-[#D92B2B] border-[#D92B2B] text-white';
                  return (
                    <button
                      key={diffId}
                      type="button"
                      data-testid={`difficulty-${diffId}`}
                      aria-pressed={selected}
                      onClick={() => onSelectDifficulty(diffId)}
                      className={`min-h-[64px] px-3 py-2.5 rounded-xl border transition-all duration-150 flex flex-col items-center justify-center gap-0.5 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4C430] ${
                        selected
                          ? `${activeTone} font-bold`
                          : 'bg-[#0B1018] border-slate-800 text-slate-300 hover:border-slate-600 hover:text-white'
                      }`}
                    >
                      <span className="text-sm sm:text-base whitespace-nowrap">
                        {cfg.label}
                      </span>
                      <span
                        className={`text-xs font-mono-num ${
                          selected
                            ? diffId === 'normal'
                              ? 'text-slate-900'
                              : 'text-white/90'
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

            {/* Continue CTA */}
            <div className="pt-5 border-t border-white/10 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleBack}
                className="min-h-[46px] px-4 rounded-xl text-sm font-medium text-slate-300 hover:text-white hover:bg-white/5 transition-colors whitespace-nowrap"
              >
                Andere besturing
              </button>

              <button
                type="button"
                onClick={() => setWizardStep('kickoff')}
                className={`min-h-[50px] px-7 rounded-xl text-sm sm:text-base font-bold transition-all active:scale-[0.985] inline-flex items-center justify-center gap-2 whitespace-nowrap shadow-lg ${accentBg}`}
              >
                <span>Volgende: Aftrap</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* STEP 3: AFTRAP (Summary + Optional More Options + Start CTA) */}
      {wizardStep === 'kickoff' && (
        <section
          key="step-kickoff"
          className="space-y-5 transition-opacity duration-200"
        >
          <div className="space-y-1.5">
            <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.05] text-balance">
              Klaar voor de aftrap
            </h1>
            <p className="text-sm text-slate-400">
              {modeLabel}
              <span aria-hidden="true"> · </span>
              {styleLabel}
              <span aria-hidden="true"> · </span>
              {diffConfig.label}
              <span aria-hidden="true"> · </span>
              <span className="font-mono-num">{durationLabel}</span>
            </p>
          </div>

          <div
            className={`rounded-2xl border p-6 sm:p-7 space-y-5 ${
              isFutsal
                ? 'bg-gradient-to-br from-[#1D1913] via-[#121A26] to-[#0E141E] border-[#D99B26]/40'
                : 'bg-gradient-to-br from-[#11211A] via-[#121A26] to-[#0E141E] border-[#00A859]/35'
            }`}
          >
            {/* Matchup Row */}
            <div className="flex items-center justify-center sm:justify-between gap-4 sm:gap-6 py-2">
              <div className="flex items-center gap-3 min-w-0">
                <ClubCrest size={48} />
                <div className="hidden sm:block min-w-0">
                  <p className="font-display text-2xl font-bold text-white leading-none truncate">
                    Houthalen VV
                  </p>
                  <p className="text-xs text-slate-400 mt-1">
                    {isFutsal ? 'Sporthal Houthalen' : HOUTHALEN_CLUB.stadium}
                  </p>
                </div>
              </div>

              <span className="font-display text-xl font-bold text-slate-500 shrink-0">
                vs
              </span>

              <div className="flex items-center gap-3 min-w-0 sm:flex-row-reverse sm:text-right">
                <ClubCrest
                  isHouthalen={false}
                  primaryColor={selectedOpponent.primaryColor}
                  secondaryColor={selectedOpponent.secondaryColor}
                  label={selectedOpponent.shortName}
                  size={48}
                />
                <div className="hidden sm:block min-w-0">
                  <p className="font-display text-2xl font-bold text-white leading-none truncate">
                    {selectedOpponent.name}
                  </p>
                  <p className="text-xs text-slate-400 mt-1 font-mono-num">
                    Sterkte {selectedOpponent.rating}
                  </p>
                </div>
              </div>
            </div>

            <p className="sm:hidden text-center text-sm font-semibold text-white">
              Houthalen VV vs {selectedOpponent.name}
            </p>

            {/* Compact Captain & Team Summary */}
            <div className="pt-5 border-t border-white/10 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <PlayerAvatarSvg
                  avatar={{ ...captain.avatar, isGoalie: activeGoalieId === captain.id }}
                  number={captain.number}
                  size={48}
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">
                    Kapitein: {captain.name}{' '}
                    <span className="font-mono-num text-[#F4C430]">#{captain.number}</span>
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5 truncate">
                    +4 bonus
                    <span aria-hidden="true"> · </span>
                    DM: {activeGoalie.name}
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono-num">{formation}</span>
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onOpenCards}
                className="min-h-[44px] px-3.5 rounded-lg text-xs sm:text-sm font-semibold text-[#F4C430] hover:text-white hover:bg-white/5 inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
              >
                <span>Team wijzigen</span>
                <ChevronRight className="w-4 h-4 shrink-0" />
              </button>
            </div>

            {/* Collapsible Meer opties (closed by default) */}
            <div className="pt-4 border-t border-white/10 space-y-4">
              <button
                type="button"
                aria-expanded={showMoreOptions}
                onClick={() => setShowMoreOptions((prev) => !prev)}
                className="w-full min-h-[44px] flex items-center justify-between gap-3 text-left text-sm font-medium text-slate-300 hover:text-white transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>Meer opties</span>
                </span>
                <span className="inline-flex items-center gap-2 text-xs text-slate-400 font-mono-num">
                  <span className="hidden sm:inline">
                    {activeGoalie.name} · {formation} · {durationLabel}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 transition-transform duration-150 ${
                      showMoreOptions ? 'rotate-180' : ''
                    }`}
                  />
                </span>
              </button>

              {showMoreOptions && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
                  {/* Doelman (Robin or Yahya — never Bram) */}
                  <div>
                    <span className="block text-xs font-medium text-slate-400 mb-1.5">
                      Doelman (DM)
                    </span>
                    <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0B1018] border border-slate-800">
                      {[
                        { id: 'robin', label: 'Robin' },
                        { id: 'yahya', label: 'Yahya' },
                      ].map((gk) => {
                        const selected = activeGoalieId === gk.id;
                        return (
                          <button
                            key={gk.id}
                            type="button"
                            onClick={() => onSelectGoalkeeper(gk.id)}
                            className={`min-h-[40px] rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                              selected
                                ? 'bg-[#D4E830] text-slate-950 font-bold'
                                : 'text-slate-300 hover:text-white'
                            }`}
                          >
                            {gk.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Formatie */}
                  <div>
                    <span className="block text-xs font-medium text-slate-400 mb-1.5">
                      {isFutsal ? 'Formatie (5v5)' : 'Formatie (8v8)'}
                    </span>
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#0B1018] border border-slate-800">
                      {formations.map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => onSelectFormation(f)}
                          className={`min-h-[40px] rounded-md font-mono-num text-xs font-semibold transition-colors whitespace-nowrap ${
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

                  {/* Wedstrijdduur */}
                  <div>
                    <span className="block text-xs font-medium text-slate-400 mb-1.5">
                      Wedstrijdduur
                    </span>
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#0B1018] border border-slate-800">
                      {DURATION_OPTIONS.map((opt) => (
                        <button
                          key={opt.sec}
                          type="button"
                          onClick={() => onSelectDuration(opt.sec)}
                          className={`min-h-[40px] rounded-md font-mono-num text-xs font-semibold transition-colors whitespace-nowrap ${
                            matchMinutes === opt.sec
                              ? 'bg-[#F4C430] text-slate-950 font-bold'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Primary Start Action */}
            <div className="pt-5 border-t border-white/10 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleBack}
                className="min-h-[46px] px-4 rounded-xl text-sm font-medium text-slate-300 hover:text-white hover:bg-white/5 transition-colors whitespace-nowrap"
              >
                Tegenstander wijzigen
              </button>

              <button
                type="button"
                onClick={onStartFriendly}
                className={`min-h-[52px] px-8 rounded-xl text-base font-bold transition-all active:scale-[0.985] inline-flex items-center justify-center gap-2.5 whitespace-nowrap shadow-lg ${accentBg}`}
              >
                <Play className="w-4 h-4 fill-current shrink-0" />
                <span>Start Wedstrijd</span>
              </button>
            </div>
          </div>

          <p className="text-center text-xs text-slate-400">
            Tip: geef <span className="text-slate-200 font-medium">3 passes op rij</span> voor een{' '}
            <span className="text-[#F4C430] font-medium">Superknal</span> (Schot) of gebruik{' '}
            <span className="text-sky-300 font-medium">Magische Truuk</span> (toets R).
          </p>
        </section>
      )}

      {/* Quiet Club Footer */}
      <footer className="mt-8 pt-4 border-t border-white/5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>
          Koninklijke Houthalen VV
          <span aria-hidden="true"> · </span>
          Stamnr. <span className="font-mono-num text-slate-400">{HOUTHALEN_CLUB.stamnummer}</span>
        </span>
        <span data-testid="app-version" className="font-mono-num">
          Versie {APP_VERSION}
        </span>
      </footer>
    </div>
  );
};

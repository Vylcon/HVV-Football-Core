import React, { useEffect, useState } from 'react';
import { Loader2, Shield, Swords, Users, X } from 'lucide-react';
import { LIMBURG_OPPONENTS } from '../data/houthalenSquad';
import { DUEL_COIN_REWARDS } from '../services/challengeService';
import { AI_DIFFICULTY_CONFIGS } from '../services/coinsService';
import {
  AiDifficulty,
  CaptainChallenge,
  MultiplayerMode,
  PlayerProfile,
  PresenceStatus,
} from '../types/game';

interface ChallengeModalProps {
  isOpen: boolean;
  fromCaptainName: string;
  targetPlayer: PlayerProfile | null;
  targetStatus?: PresenceStatus;
  defaultDifficulty: AiDifficulty;
  defaultOpponentId: string;
  activeOutgoingChallenge: CaptainChallenge | null;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSendChallenge: (opts: {
    targetPlayer: PlayerProfile;
    mpMode: MultiplayerMode;
    durationSeconds: number;
    difficulty: AiDifficulty;
    opponentId: string;
  }) => Promise<void>;
  onCancelChallenge: (challenge: CaptainChallenge) => Promise<void>;
}

const DURATION_OPTIONS = [
  { value: 120, label: '2 min' },
  { value: 180, label: '3 min' },
  { value: 300, label: '5 min' },
];

const DIFFICULTY_OPTIONS: AiDifficulty[] = ['easy', 'normal', 'hard'];

export const ChallengeModal: React.FC<ChallengeModalProps> = ({
  isOpen,
  fromCaptainName,
  targetPlayer,
  targetStatus = 'online',
  defaultDifficulty,
  defaultOpponentId,
  activeOutgoingChallenge,
  busy,
  error,
  onClose,
  onSendChallenge,
  onCancelChallenge,
}) => {
  const [mpMode, setMpMode] = useState<MultiplayerMode>('1v1');
  const [durationSeconds, setDurationSeconds] = useState<number>(180);
  const [difficulty, setDifficulty] = useState<AiDifficulty>(defaultDifficulty);
  const [opponentId, setOpponentId] = useState<string>(defaultOpponentId);

  useEffect(() => {
    if (isOpen && !activeOutgoingChallenge) {
      setDifficulty(defaultDifficulty);
      setOpponentId(defaultOpponentId);
    }
  }, [isOpen, activeOutgoingChallenge, defaultDifficulty, defaultOpponentId]);

  if (!isOpen || !targetPlayer) return null;

  const isWaiting =
    activeOutgoingChallenge &&
    activeOutgoingChallenge.status === 'pending' &&
    activeOutgoingChallenge.toCaptainId === targetPlayer.id;

  const selectedOpponent =
    LIMBURG_OPPONENTS.find((o) => o.id === opponentId) || LIMBURG_OPPONENTS[0];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Daag ${targetPlayer.name} uit`}
    >
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-[#121A26] border border-slate-700/80 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Mobile grab handle */}
        <div className="w-10 h-1 bg-slate-600 rounded-full mx-auto mt-2.5 sm:hidden" />

        <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3 border-b border-slate-800">
          <div>
            <p className="text-xs font-medium text-[#00A859]">
              Online uitdaging · Veld 8v8
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white mt-0.5">
              {fromCaptainName} vs {targetPlayer.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Sluit venster"
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-1 rounded-xl flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/5 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-5 overflow-y-auto">
          {isWaiting && activeOutgoingChallenge ? (
            <div className="py-4 text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-[#00A859]/15 border border-[#00A859]/40 flex items-center justify-center">
                <Loader2 className="w-7 h-7 text-[#00A859] animate-spin" />
              </div>
              <div className="space-y-1">
                <h3 className="font-display text-2xl font-bold text-white">
                  Wachten op {targetPlayer.name}...
                </h3>
                <p className="text-xs sm:text-sm text-slate-300 max-w-sm mx-auto leading-relaxed">
                  Zodra {targetPlayer.name} de app opent en op <span className="font-semibold text-white">Accepteer</span> tikt, start jullie wedstrijd automatisch.
                </p>
              </div>

              <div className="text-xs text-slate-400 font-mono-num">
                {activeOutgoingChallenge.mpMode === '1v1' ? '1v1 duel' : 'Samen Co-op'}
                {' · '}
                {Math.round(activeOutgoingChallenge.durationSeconds / 60)} min
                {' · '}
                Kamer {activeOutgoingChallenge.roomCode}
              </div>

              {error && (
                <p className="text-xs font-medium text-red-300">{error}</p>
              )}

              <div className="pt-2 flex flex-col sm:flex-row gap-2.5 justify-center">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onCancelChallenge(activeOutgoingChallenge)}
                  className="min-h-[44px] px-5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-sm font-semibold text-slate-200 transition-colors"
                >
                  Annuleer uitdaging
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] px-5 rounded-xl bg-white/10 hover:bg-white/15 text-sm font-semibold text-white transition-colors"
                >
                  Sluit en wacht op achtergrond
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-300">
                  Kies de wedstrijdvorm
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    data-testid="challenge-mode-1v1"
                    onClick={() => setMpMode('1v1')}
                    className={`min-h-[68px] p-3 rounded-xl border text-left transition-colors ${
                      mpMode === '1v1'
                        ? 'bg-[#172318] border-[#00A859] text-white'
                        : 'bg-[#0B1018] border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-bold text-sm">
                      <Swords className={`w-4 h-4 ${mpMode === '1v1' ? 'text-[#00A859]' : 'text-slate-400'}`} />
                      <span>1v1 duel</span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Rechtstreeks tegen elkaar
                    </p>
                  </button>

                  <button
                    type="button"
                    data-testid="challenge-mode-coop"
                    onClick={() => setMpMode('coop')}
                    className={`min-h-[68px] p-3 rounded-xl border text-left transition-colors ${
                      mpMode === 'coop'
                        ? 'bg-[#172318] border-[#F4C430] text-white'
                        : 'bg-[#0B1018] border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-bold text-sm">
                      <Users className={`w-4 h-4 ${mpMode === 'coop' ? 'text-[#F4C430]' : 'text-slate-400'}`} />
                      <span>Samen Co-op</span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Samen tegen een ploeg
                    </p>
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-300">Speelduur</p>
                <div className="grid grid-cols-3 gap-2">
                  {DURATION_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setDurationSeconds(opt.value)}
                      className={`min-h-[44px] rounded-xl border text-xs sm:text-sm font-bold font-mono-num transition-colors ${
                        durationSeconds === opt.value
                          ? 'bg-[#F4C430] border-[#F4C430] text-slate-950'
                          : 'bg-[#0B1018] border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {mpMode === 'coop' && (
                <div className="space-y-4 pt-1 border-t border-slate-800/80">
                  <div className="space-y-2 pt-3">
                    <label
                      htmlFor="challenge-opponent-select"
                      className="block text-xs font-semibold text-slate-300"
                    >
                      Tegenstander (Limburg)
                    </label>
                    <select
                      id="challenge-opponent-select"
                      value={opponentId}
                      onChange={(e) => setOpponentId(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-[#0B1018] border border-slate-700 text-sm text-white focus:outline-none focus:border-[#00A859]"
                    >
                      {LIMBURG_OPPONENTS.map((opp) => (
                        <option key={opp.id} value={opp.id}>
                          {opp.name} ({opp.rating} OVR)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-300">Niveau</p>
                    <div className="grid grid-cols-3 gap-2">
                      {DIFFICULTY_OPTIONS.map((diff) => (
                        <button
                          key={diff}
                          type="button"
                          onClick={() => setDifficulty(diff)}
                          className={`min-h-[44px] rounded-xl border text-xs font-bold transition-colors ${
                            difficulty === diff
                              ? 'bg-[#00A859] border-[#00A859] text-white'
                              : 'bg-[#0B1018] border-slate-800 text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          {AI_DIFFICULTY_CONFIGS[diff].label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-slate-800/80 text-xs text-slate-400 flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#F4C430] shrink-0" />
                <span>
                  Beloning: <span className="font-semibold text-[#F4C430]">Winst +{DUEL_COIN_REWARDS.win}</span>
                  {' · '}
                  Gelijk +{DUEL_COIN_REWARDS.draw}
                  {' · '}
                  Deelname +{DUEL_COIN_REWARDS.loss} munten
                  {mpMode === 'coop' ? ` · vs ${selectedOpponent.shortName}` : ''}
                </span>
              </div>

              {targetStatus !== 'online' && (
                <p className="text-xs font-semibold text-amber-300">
                  {targetStatus === 'in_match'
                    ? `${targetPlayer.name} zit op dit moment in een wedstrijd.`
                    : `${targetPlayer.name} is nu offline — je kunt alleen spelers uitdagen die online zijn.`}
                </p>
              )}

              {error && (
                <p className="text-xs font-medium text-red-300">{error}</p>
              )}

              <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1 pb-2 sm:pb-0">
                <button
                  type="button"
                  disabled={busy}
                  onClick={onClose}
                  className="min-h-[46px] px-5 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm font-semibold text-slate-200 transition-colors"
                >
                  Annuleer
                </button>
                <button
                  type="button"
                  data-testid="challenge-send-btn"
                  disabled={busy || targetStatus !== 'online'}
                  onClick={() =>
                    targetStatus === 'online' &&
                    onSendChallenge({
                      targetPlayer,
                      mpMode,
                      durationSeconds,
                      difficulty,
                      opponentId,
                    })
                  }
                  className="flex-1 min-h-[46px] px-5 rounded-xl bg-[#00A859] hover:bg-[#059669] disabled:opacity-50 disabled:cursor-not-allowed text-sm font-bold text-white inline-flex items-center justify-center gap-2 transition-colors shadow-lg shadow-[#00A859]/20"
                >
                  {busy ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Versturen...</span>
                    </>
                  ) : (
                    <>
                      <Swords className="w-4 h-4" />
                      <span>Stuur uitdaging</span>
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

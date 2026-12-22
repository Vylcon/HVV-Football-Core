import React from 'react';
import { Check, Swords, X } from 'lucide-react';
import { LIMBURG_OPPONENTS } from '../data/houthalenSquad';
import { CaptainChallenge } from '../types/game';

interface ChallengeInboxBannerProps {
  challenges: CaptainChallenge[];
  currentCaptainName: string;
  busyId: string | null;
  onAccept: (challenge: CaptainChallenge) => void;
  onDecline: (challenge: CaptainChallenge) => void;
  onDismiss?: () => void;
}

export const ChallengeInboxBanner: React.FC<ChallengeInboxBannerProps> = ({
  challenges,
  currentCaptainName,
  busyId,
  onAccept,
  onDecline,
  onDismiss,
}) => {
  if (challenges.length === 0) return null;
  const current = challenges[0];
  const isBusy = busyId === current.id;
  const oppName =
    LIMBURG_OPPONENTS.find((o) => o.id === current.opponentId)?.shortName || 'AI';
  const modeText =
    current.mpMode === '1v1' ? '1v1 duel' : `Co-op vs ${oppName}`;
  const mins = Math.round(current.durationSeconds / 60);

  return (
    <div
      role="alert"
      data-testid="challenge-incoming-banner"
      className="fixed top-[62px] sm:top-[70px] left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] max-w-xl rounded-2xl bg-[#142219] border border-[#00A859] shadow-2xl shadow-black/50 p-3.5 sm:p-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#00A859]/20 border border-[#00A859]/40 flex items-center justify-center shrink-0">
            <Swords className="w-5 h-5 text-[#F4C430]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="font-display text-lg sm:text-xl font-extrabold text-white leading-tight truncate">
                {current.fromCaptainName} daagt je uit!
              </p>
              {challenges.length > 1 && (
                <span className="text-[11px] font-mono-num text-[#F4C430] shrink-0">
                  1/{challenges.length}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-300 mt-0.5">
              {modeText} · {mins} min · Veld 8v8 · Voor {currentCaptainName}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onDecline(current)}
            className="min-h-[44px] px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <X className="w-4 h-4 shrink-0" />
            <span>Weiger</span>
          </button>
          <button
            type="button"
            data-testid="challenge-accept-btn"
            disabled={isBusy}
            onClick={() => onAccept(current)}
            className="min-h-[44px] px-4 rounded-xl bg-[#00A859] hover:bg-[#059669] disabled:opacity-60 text-xs sm:text-sm font-bold text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Check className="w-4 h-4 shrink-0" />
            <span>{isBusy ? 'Bezig...' : 'Accepteer'}</span>
          </button>
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Verberg melding tijdelijk"
              className="hidden sm:flex min-h-[40px] min-w-[36px] rounded-lg items-center justify-center text-slate-400 hover:text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

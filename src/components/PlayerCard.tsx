import React from 'react';
import { ShieldCheck, Star } from 'lucide-react';
import { PlayerProfile, PlayerSeasonStat } from '../types/game';
import { ClubCrest } from './ClubCrest';
import { PlayerAvatarSvg } from './PlayerAvatarSvg';

interface PlayerCardProps {
  player: PlayerProfile;
  isCaptain: boolean;
  isStarter: boolean;
  isActiveGoalie?: boolean;
  seasonStat?: PlayerSeasonStat;
  onSelectCaptain: (playerId: string) => void;
  onToggleStarter?: (playerId: string) => void;
  compact?: boolean;
}

export const PlayerCard: React.FC<PlayerCardProps> = ({
  player,
  isCaptain,
  isStarter,
  isActiveGoalie,
  seasonStat,
  onSelectCaptain,
  onToggleStarter,
  compact = false,
}) => {
  const effectiveOvr = isCaptain ? Math.min(99, player.ovr + 4) : player.ovr;
  const effectiveGoalie = isActiveGoalie !== undefined ? isActiveGoalie : Boolean(player.avatar.isGoalie);
  const displayRole =
    isActiveGoalie === true
      ? 'DM'
      : isActiveGoalie === false && player.role === 'DM' && isStarter
        ? 'VER'
        : player.role;
  const displayAvatar = { ...player.avatar, isGoalie: effectiveGoalie };

  return (
    <div
      className={`relative rounded-xl border transition-all duration-200 overflow-hidden flex flex-col ${
        isCaptain
          ? 'bg-gradient-to-b from-[#1E2618] via-[#131D2A] to-[#0E1520] border-[#F4C430]/70 shadow-lg shadow-[#F4C430]/10'
          : isStarter
            ? 'bg-gradient-to-b from-[#11241C] via-[#121A26] to-[#0D131D] border-[#00A859]/45'
            : 'bg-[#121A26] border-slate-800/90'
      }`}
    >
      {/* Top header ribbon inside card */}
      <div className="flex items-start justify-between px-4 pt-3.5 pb-1">
        <div className="flex flex-col">
          <div className="flex items-baseline gap-1.5">
            <span className="font-display text-3xl font-extrabold leading-none tracking-tight text-white tabular-nums">
              {effectiveOvr}
            </span>
            {isCaptain && (
              <span className="font-mono-num text-[11px] font-bold text-[#F4C430]">
                +4
              </span>
            )}
          </div>
          <span className={`font-display text-sm font-bold tracking-wider ${effectiveGoalie ? 'text-[#D4E830]' : 'text-[#00A859]'}`}>
            {displayRole}
          </span>
          <span className="font-mono-num text-xs text-slate-400">
            #{player.number}
          </span>
        </div>

        <div className="flex flex-col items-end gap-1">
          <ClubCrest size={28} />
          {isCaptain ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#F4C430]">
              <Star className="w-3.5 h-3.5 fill-[#F4C430]" />
              Kapitein
            </span>
          ) : (
            <span className="text-[11px] font-medium text-slate-400">
              {effectiveGoalie ? 'Doelman' : isStarter ? 'Basis 8' : 'Wissel'}
            </span>
          )}
        </div>
      </div>

      {/* Stylized avatar */}
      <div className="flex items-center justify-center py-1 relative">
        <PlayerAvatarSvg
          avatar={displayAvatar}
          number={player.number}
          size={compact ? 78 : 96}
        />
      </div>

      {/* Player name & specialty */}
      <div className="px-4 pb-2.5 text-center border-b border-white/10">
        <h3 className="font-display text-2xl font-extrabold tracking-wide text-white truncate">
          {player.name}
        </h3>
        <p className="text-xs text-slate-400 truncate mt-0.5">
          {player.specialty}
        </p>
      </div>

      {/* 6 Core FIFA Attributes */}
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 px-4 py-3 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-slate-400 font-medium">SNL</span>
          <span className="font-mono-num font-bold text-slate-100">
            {isCaptain ? Math.min(99, player.attributes.pace + 4) : player.attributes.pace}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-400 font-medium">DRI</span>
          <span className="font-mono-num font-bold text-slate-100">
            {isCaptain ? Math.min(99, player.attributes.dribbling + 4) : player.attributes.dribbling}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-400 font-medium">SCH</span>
          <span className="font-mono-num font-bold text-slate-100">
            {isCaptain ? Math.min(99, player.attributes.shooting + 4) : player.attributes.shooting}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-400 font-medium">VER</span>
          <span className="font-mono-num font-bold text-slate-100">
            {isCaptain ? Math.min(99, player.attributes.defending + 4) : player.attributes.defending}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-400 font-medium">PAS</span>
          <span className="font-mono-num font-bold text-slate-100">
            {isCaptain ? Math.min(99, player.attributes.passing + 4) : player.attributes.passing}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-400 font-medium">FYS</span>
          <span className="font-mono-num font-bold text-slate-100">
            {isCaptain ? Math.min(99, player.attributes.physical + 4) : player.attributes.physical}
          </span>
        </div>
      </div>

      {/* Season stats & boots indicator row (zero pills, clean typographic separators) */}
      <div className="px-4 py-2 bg-black/25 border-t border-white/5 flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
        {seasonStat ? (
          <>
            <span>{seasonStat.matchesPlayed} Wed</span>
            <span aria-hidden="true">·</span>
            <span>{seasonStat.goals} Goals</span>
            <span aria-hidden="true">·</span>
            <span>{seasonStat.assists} Ass</span>
            <span aria-hidden="true">·</span>
          </>
        ) : (
          <span>Uitrusting</span>
        )}
        <span className="inline-flex items-center gap-1" title="Actieve voetbalschoenen">
          <span
            className="w-2.5 h-2.5 rounded-full border border-white/40 inline-block"
            style={{ backgroundColor: player.avatar.bootColor }}
          />
          {player.avatar.headbandColor && (
            <span
              className="w-2.5 h-2.5 rounded-sm border border-white/40 inline-block"
              style={{ backgroundColor: player.avatar.headbandColor }}
              title="Hoofdband"
            />
          )}
        </span>
      </div>

      {/* Actions */}
      <div className="p-3 pt-2 mt-auto flex items-center gap-2">
        <button
          type="button"
          onClick={() => onSelectCaptain(player.id)}
          className={`flex-1 min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap flex items-center justify-center gap-1.5 ${
            isCaptain
              ? 'bg-[#F4C430] text-slate-950'
              : 'bg-slate-800/90 text-slate-200 hover:bg-slate-700'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
          {isCaptain ? 'Actieve Kapitein' : 'Kies Kapitein'}
        </button>

        {onToggleStarter && (
          <button
            type="button"
            onClick={() => onToggleStarter(player.id)}
            className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              isStarter
                ? 'bg-[#00A859]/20 text-[#34D399] border border-[#00A859]/40 hover:bg-[#00A859]/30'
                : 'bg-slate-800/60 text-slate-300 border border-slate-700 hover:bg-slate-700'
            }`}
          >
            {isStarter ? 'Basis' : 'Bank'}
          </button>
        )}
      </div>
    </div>
  );
};

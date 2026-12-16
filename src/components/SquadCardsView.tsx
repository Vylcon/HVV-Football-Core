import React, { useState } from 'react';
import { ShoppingBag } from 'lucide-react';
import { FormationId, PlayerProfile, PlayerSeasonStat, PositionRole } from '../types/game';
import { PlayerCard } from './PlayerCard';

interface SquadCardsViewProps {
  squad: PlayerProfile[];
  captainId: string;
  starterIds: string[];
  formation: FormationId;
  seasonStats: PlayerSeasonStat[];
  onSelectCaptain: (id: string) => void;
  onSelectGoalkeeper: (id: string) => void;
  onToggleStarter: (id: string) => void;
  onSelectFormation: (formation: FormationId) => void;
  onOpenShop: () => void;
}

export const SquadCardsView: React.FC<SquadCardsViewProps> = ({
  squad,
  captainId,
  starterIds,
  formation,
  seasonStats,
  onSelectCaptain,
  onSelectGoalkeeper,
  onToggleStarter,
  onSelectFormation,
  onOpenShop,
}) => {
  const [roleFilter, setRoleFilter] = useState<'ALL' | PositionRole>('ALL');

  const filtered = squad.filter((p) => roleFilter === 'ALL' || p.role === roleFilter);
  const captainName = squad.find((p) => p.id === captainId)?.name || 'Elijah';
  const activeGoalieId = starterIds[0] || 'robin';
  const activeGoalieName = squad.find((p) => p.id === activeGoalieId)?.name || 'Robin';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 pb-24 md:pb-12">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <p className="text-xs font-medium text-[#00A859]">
            Houthalen VV U12 · 14 Selectiespelers
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white mt-1">
            Gepersonaliseerde Spelerkaarten
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Kapitein: <span className="text-[#F4C430] font-semibold">{captainName}</span> · Doelman: <span className="text-[#D4E830] font-semibold">{activeGoalieName}</span> · Basis: <span className="font-mono-num text-white">{starterIds.length}/8</span>
          </p>
          <p className="text-[11px] sm:text-xs text-slate-400 mt-1">
            <span className="text-[#F4C430] font-semibold">(C) +4 Bonus:</span> +4 op Snelheid, Schot, Pass &amp; Verdediging (basis +2), gouden band, altijd basis &amp; aftrap.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onOpenShop}
            className="min-h-[44px] px-3.5 py-2 rounded-lg bg-[#F4C430]/15 hover:bg-[#F4C430]/25 border border-[#F4C430]/50 text-[#F4C430] text-xs font-bold transition-colors whitespace-nowrap inline-flex items-center gap-1.5"
          >
            <ShoppingBag className="w-4 h-4 shrink-0" />
            <span>Stats &amp; Schoenen Kopen</span>
          </button>
          <div className="flex items-center gap-1 p-1 bg-[#121A26] border border-slate-800 rounded-lg">
            {(['robin', 'yahya'] as const).map((gkId) => {
              const label = gkId === 'robin' ? 'DM: Robin' : 'DM: Yahya';
              return (
                <button
                  key={gkId}
                  type="button"
                  onClick={() => onSelectGoalkeeper(gkId)}
                  className={`min-h-[36px] px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    activeGoalieId === gkId
                      ? 'bg-[#D4E830] text-slate-950 font-bold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#121A26] border border-slate-800 rounded-lg">
            {(['ALL', 'DM', 'VER', 'MID', 'AAN'] as const).map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => setRoleFilter(role)}
                className={`min-h-[36px] px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  roleFilter === role
                    ? 'bg-[#00A859] text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {role === 'ALL' ? 'Alle 14' : role}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#121A26] border border-slate-800 rounded-lg">
            {(['1-2-3-2', '1-3-2-2', '1-2-2-3'] as FormationId[]).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => onSelectFormation(f)}
                className={`min-h-[36px] px-2.5 py-1 rounded-md font-mono-num text-xs font-semibold transition-colors whitespace-nowrap ${
                  formation === f
                    ? 'bg-[#F4C430] text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5">
        {filtered.map((player) => (
          <PlayerCard
            key={player.id}
            player={player}
            isCaptain={player.id === captainId}
            isStarter={starterIds.includes(player.id)}
            isActiveGoalie={activeGoalieId === player.id}
            seasonStat={seasonStats.find((s) => s.playerId === player.id)}
            onSelectCaptain={onSelectCaptain}
            onToggleStarter={onToggleStarter}
          />
        ))}
      </div>
    </div>
  );
};

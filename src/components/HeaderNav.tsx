import React from 'react';
import { Award, Coins, Home, Play, ShoppingBag, Trophy, Users } from 'lucide-react';
import { AppTab } from '../types/game';
import { ClubCrest } from './ClubCrest';

interface HeaderNavProps {
  activeTab: AppTab;
  coinsBalance: number;
  pendingChallengeCount?: number;
  onSelectTab: (tab: AppTab) => void;
  onQuickKickoff: () => void;
}

const NAV_ITEMS: Array<{ id: AppTab; label: string; shortLabel: string; icon: React.ReactNode }> = [
  { id: 'menu', label: 'Hoofdmenu', shortLabel: 'Menu', icon: <Home className="w-5 h-5" /> },
  { id: 'cards', label: 'Spelerkaarten', shortLabel: 'Kaarten', icon: <Users className="w-5 h-5" /> },
  { id: 'shop', label: 'Clubwinkel', shortLabel: 'Winkel', icon: <ShoppingBag className="w-5 h-5" /> },
  { id: 'leaderboard', label: 'Leaderboard', shortLabel: 'Stand', icon: <Award className="w-5 h-5" /> },
  { id: 'tournament', label: 'Beker van België', shortLabel: 'Beker', icon: <Trophy className="w-5 h-5" /> },
];

export const HeaderNav: React.FC<HeaderNavProps> = ({
  activeTab,
  coinsBalance,
  pendingChallengeCount = 0,
  onSelectTab,
  onQuickKickoff,
}) => {
  return (
    <>
      {/* Desktop & Mobile Compact Top Bar (Strict 3-Zone Contract) */}
      <header className="sticky top-0 z-30 bg-[#0B1018]/95 border-b border-slate-800/90 safe-pt">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3 sm:gap-6">
          {/* Zone 1: Single-line Brand Title */}
          <button
            type="button"
            onClick={() => onSelectTab('menu')}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4C430] rounded-lg"
          >
            <ClubCrest size={30} />
            <span className="font-display text-lg sm:text-2xl font-extrabold tracking-wide text-white whitespace-nowrap shrink-0">
              Houthalen VV U12
            </span>
          </button>

          {/* Zone 2: 4 concise single-line text links (Desktop) */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'text-white border-[#F4C430]'
                      : 'text-slate-400 border-transparent hover:text-slate-100'
                  }`}
                >
                  <span>{item.label}</span>
                  {item.id === 'leaderboard' && pendingChallengeCount > 0 && (
                    <span className="ml-1.5 font-mono-num text-[11px] font-bold text-[#F4C430]">
                      ({pendingChallengeCount})
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Coins Wallet (opens Shop) + 1 Primary Action CTA */}
          <div className="shrink-0 flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => onSelectTab('shop')}
              title="Open Clubwinkel: koop stats, voetbalschoenen en gear met jouw munten!"
              className={`min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-lg border inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                activeTab === 'shop'
                  ? 'bg-[#F4C430]/20 border-[#F4C430] text-[#F4C430]'
                  : 'bg-[#121A26] border-[#F4C430]/40 hover:border-[#F4C430] text-[#F4C430]'
              }`}
            >
              <Coins className="w-4 h-4 text-[#F4C430] shrink-0" />
              <span className="font-mono-num text-xs sm:text-sm font-bold text-[#F4C430]">
                {coinsBalance}
              </span>
            </button>

            <button
              type="button"
              onClick={onQuickKickoff}
              className="min-h-[40px] sm:min-h-[42px] px-3.5 sm:px-5 py-2 rounded-lg bg-[#00A859] hover:bg-[#059669] active:scale-[0.98] text-white text-xs sm:text-sm font-semibold transition-all whitespace-nowrap shrink-0 inline-flex items-center gap-2 shadow-md shadow-[#00A859]/20"
            >
              <Play className="w-4 h-4 fill-current" />
              <span className="hidden sm:inline">Start Wedstrijd</span>
              <span className="sm:hidden">Aftrap</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Bottom Thumb-Zone Navigation (Within 15% mobile sticky cap, >=44px hitboxes) */}
      <nav
        aria-label="Mobiele navigatie"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0B1018]/95 border-t border-slate-800 safe-pb"
      >
        <div className="grid grid-cols-5 h-14 items-center">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`min-h-[44px] min-w-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  isActive ? 'text-[#F4C430]' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {item.icon}
                <span className="text-[10px] font-medium tracking-tight leading-none whitespace-nowrap">
                  {item.shortLabel}
                  {item.id === 'leaderboard' && pendingChallengeCount > 0 ? ` (${pendingChallengeCount})` : ''}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
};

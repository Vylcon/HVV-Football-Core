import React, { useMemo, useState } from 'react';
import { ArrowUpRight, Check, Coins, Dumbbell, ShoppingBag, Sparkles, Users } from 'lucide-react';
import {
  formatStatBonuses,
  getShopItemById,
  getStatUpgradeCost,
  MAX_ATTRIBUTE_VALUE,
  MAX_STAT_BOOST_PER_ATTR,
  SHOP_ITEMS,
  STAT_UPGRADE_META,
} from '../data/shopCatalog';
import {
  getGearStatBonusesForPlayer,
  getPlayerStatBoost,
  getTeamAverageOvr,
  getTeamStatUpgradeQuote,
  getTotalPlayerStatBoosts,
} from '../services/shopService';
import { PlayerProfile, ShopCategory, ShopItem, ShopState, StatKey } from '../types/game';
import { PlayerAvatarSvg } from './PlayerAvatarSvg';
import { ShopItemArtwork } from './ShopItemArtwork';

interface ShopViewProps {
  baseSquad: PlayerProfile[];
  hydratedSquad: PlayerProfile[];
  captainId: string;
  starterIds: string[];
  coinsBalance: number;
  shopState: ShopState;
  onUpgradeStat: (playerId: string, stat: StatKey) => void;
  onUpgradeTeamStat: (stat: StatKey) => void;
  onBuyItem: (item: ShopItem, equipPlayerId: string) => void;
  onToggleEquipItem: (item: ShopItem, playerId: string) => void;
  onEquipItemForTeam: (item: ShopItem) => void;
  onQuickKickoff: () => void;
}

type ShopMode = 'training' | 'merch';

export const ShopView: React.FC<ShopViewProps> = ({
  baseSquad,
  hydratedSquad,
  captainId,
  starterIds,
  coinsBalance,
  shopState,
  onUpgradeStat,
  onUpgradeTeamStat,
  onBuyItem,
  onToggleEquipItem,
  onEquipItemForTeam,
  onQuickKickoff,
}) => {
  const [mode, setMode] = useState<ShopMode>('training');
  const [selectedPlayerId, setSelectedPlayerId] = useState<string>(captainId || hydratedSquad[0]?.id || 'elijah');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ShopCategory>('all');

  const selectedHydrated = useMemo(
    () => hydratedSquad.find((p) => p.id === selectedPlayerId) || hydratedSquad[0],
    [hydratedSquad, selectedPlayerId]
  );
  const selectedBase = useMemo(
    () => baseSquad.find((p) => p.id === selectedHydrated.id) || baseSquad[0],
    [baseSquad, selectedHydrated.id]
  );

  const isSelectedCaptain = selectedHydrated.id === captainId;
  const isSelectedStarter = starterIds.includes(selectedHydrated.id);
  const isSelectedGoalie = starterIds[0] === selectedHydrated.id;
  const totalBoosts = getTotalPlayerStatBoosts(shopState, selectedHydrated.id);
  const gearBonuses = getGearStatBonusesForPlayer(shopState, selectedHydrated.id);
  const gearBonusSum = Object.values(gearBonuses).reduce((sum, v) => sum + (v || 0), 0);
  const teamAvgOvr = useMemo(
    () => getTeamAverageOvr(hydratedSquad, starterIds),
    [hydratedSquad, starterIds]
  );
  const equippedGear = shopState.equippedByPlayer[selectedHydrated.id] || {};
  const equippedBootItem = getShopItemById(equippedGear.bootsId);

  const filteredItems = useMemo(
    () =>
      SHOP_ITEMS.filter(
        (item) => categoryFilter === 'all' || item.category === categoryFilter
      ),
    [categoryFilter]
  );

  const isItemEquippedOnSelected = (item: ShopItem): boolean => {
    if (item.category === 'boots') return equippedGear.bootsId === item.id;
    if (item.category === 'gloves') return equippedGear.glovesId === item.id;
    if (item.accessorySlot === 'headband') return equippedGear.headbandId === item.id;
    if (item.accessorySlot === 'socks') return equippedGear.socksId === item.id;
    return equippedGear.wristbandId === item.id;
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 pb-24 md:pb-12">
      {/* Shop Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <p className="text-xs font-medium text-[#00A859]">
            Houthalen VV U12 · Clubwinkel &amp; Trainingscentrum
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white mt-1">
            Stats &amp; Merchandising
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Train je spelers met verdiende munten en geef ze echte voetbalschoenen, handschoenen en accessoires voor op het 3D-veld.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="min-h-[44px] px-4 py-2 rounded-xl bg-[#121A26] border border-[#00A859]/50 inline-flex items-center gap-2 whitespace-nowrap">
            <div className="leading-tight">
              <span className="block text-[10px] uppercase tracking-wider text-slate-400">
                Basis 8 Team-OVR
              </span>
              <span className="font-mono-num text-base font-extrabold text-[#34D399]">
                {teamAvgOvr} OVR
              </span>
            </div>
          </div>

          <div className="min-h-[44px] px-4 py-2 rounded-xl bg-[#121A26] border border-[#F4C430]/50 inline-flex items-center gap-2 whitespace-nowrap">
            <Coins className="w-5 h-5 text-[#F4C430] shrink-0" />
            <div className="leading-tight">
              <span className="block text-[10px] uppercase tracking-wider text-slate-400">
                Beschikbaar
              </span>
              <span className="font-mono-num text-base font-extrabold text-[#F4C430]">
                {coinsBalance} munten
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#121A26] border border-slate-800">
            <button
              type="button"
              onClick={() => setMode('training')}
              className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                mode === 'training'
                  ? 'bg-[#00A859] text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Dumbbell className="w-4 h-4 shrink-0" />
              Training (Stats)
            </button>
            <button
              type="button"
              onClick={() => setMode('merch')}
              className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                mode === 'merch'
                  ? 'bg-[#F4C430] text-slate-950 font-bold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <ShoppingBag className="w-4 h-4 shrink-0" />
              Schoenen &amp; Gear
            </button>
          </div>
        </div>
      </div>

      {/* Shared Player Selector Strip (14 U12 players) */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs sm:text-sm font-semibold text-slate-300">
            {mode === 'training'
              ? '1. Kies een speler om te trainen'
              : '1. Kies een speler om schoenen of gear aan te trekken'}
          </h2>
          <span className="text-xs text-slate-400 tabular-nums">
            Geselecteerd: <strong className="text-white">{selectedHydrated.name}</strong> ({selectedHydrated.ovr} OVR)
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
          {hydratedSquad.map((player) => {
            const active = player.id === selectedHydrated.id;
            const boostsCount = getTotalPlayerStatBoosts(shopState, player.id);
            const isGk = starterIds[0] === player.id;
            return (
              <button
                key={player.id}
                type="button"
                onClick={() => setSelectedPlayerId(player.id)}
                className={`min-h-[84px] p-2 rounded-xl border text-left transition-all flex flex-col items-center justify-between gap-1 ${
                  active
                    ? 'bg-[#17251D] border-[#00A859] shadow-md shadow-[#00A859]/15'
                    : 'bg-[#121A26] border-slate-800 hover:border-slate-600'
                }`}
              >
                <div className="w-full flex items-center justify-between text-[11px] font-mono-num">
                  <span className="text-slate-400">#{player.number}</span>
                  <span className={boostsCount > 0 ? 'text-[#34D399] font-bold' : 'text-slate-300 font-semibold'}>
                    {player.ovr}
                    {boostsCount > 0 ? ` (+${boostsCount})` : ''}
                  </span>
                </div>
                <PlayerAvatarSvg
                  avatar={{ ...player.avatar, isGoalie: isGk }}
                  number={player.number}
                  size={40}
                />
                <span className="font-display text-sm font-bold text-white truncate max-w-full">
                  {player.name}
                  {player.id === captainId ? ' (C)' : ''}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {mode === 'training' ? (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Selected Player Overview */}
          <div className="lg:col-span-4 rounded-2xl bg-[#121A26] border border-slate-800 p-5 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <div className="flex items-baseline gap-2">
                  <span className="font-display text-4xl font-extrabold text-white tabular-nums">
                    {selectedHydrated.ovr}
                  </span>
                  {selectedHydrated.ovr > selectedBase.ovr && (
                    <span className="font-mono-num text-sm font-bold text-[#34D399]">
                      +{selectedHydrated.ovr - selectedBase.ovr} getraind
                    </span>
                  )}
                </div>
                <p className="text-xs font-semibold text-[#00A859] mt-0.5">
                  {isSelectedGoalie ? 'DM' : selectedHydrated.role} · #{selectedHydrated.number}
                  {isSelectedCaptain ? ' · Kapitein (+4 in match)' : isSelectedStarter ? ' · Basis 8' : ' · Bank'}
                </p>
              </div>
              <span className="font-mono-num text-xs text-slate-400 text-right">
                +{totalBoosts} training{gearBonusSum > 0 ? ` · +${gearBonusSum} gear` : ''}
              </span>
            </div>

            <div className="flex items-center justify-center py-2 bg-[#0B1018]/70 rounded-xl border border-white/5">
              <PlayerAvatarSvg
                avatar={{ ...selectedHydrated.avatar, isGoalie: isSelectedGoalie }}
                number={selectedHydrated.number}
                size={112}
              />
            </div>

            <div className="text-center space-y-1">
              <h3 className="font-display text-2xl font-extrabold text-white">
                {selectedHydrated.name}
              </h3>
              <p className="text-xs text-slate-400">{selectedHydrated.specialty}</p>
            </div>

            <div className="pt-3 border-t border-white/10 space-y-2 text-xs">
              <div className="flex items-center justify-between text-slate-300">
                <span>Schoenen</span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                  <span
                    className="w-3 h-3 rounded-full border border-white/30 inline-block"
                    style={{ backgroundColor: selectedHydrated.avatar.bootColor }}
                  />
                  {equippedBootItem ? equippedBootItem.name : 'Standaard'}
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-300">
                <span>Gear stat-bonus</span>
                <span className={gearBonusSum > 0 ? 'text-[#F4C430] font-semibold' : 'text-slate-500'}>
                  {gearBonusSum > 0 ? `+${gearBonusSum} punten actief` : 'Koop gear voor extra stats'}
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-300">
                <span>Effect in 3D</span>
                <span className="text-[#34D399] font-medium">Direct actief bij aftrap</span>
              </div>
            </div>

            <button
              type="button"
              onClick={onQuickKickoff}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#00A859] hover:bg-[#059669] text-white text-sm font-bold transition-colors whitespace-nowrap flex items-center justify-center gap-2"
            >
              <span>Test {selectedHydrated.name} op het veld</span>
              <ArrowUpRight className="w-4 h-4" />
            </button>
          </div>

          {/* 6 Upgradable Attributes + Basis 8 Teamtraining */}
          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {STAT_UPGRADE_META.map((meta) => {
              const baseVal = selectedBase.attributes[meta.key];
              const currentBoost = getPlayerStatBoost(shopState, selectedHydrated.id, meta.key);
              const gearBonus = gearBonuses[meta.key] || 0;
              const currentVal = selectedHydrated.attributes[meta.key];
              const isMaxed =
                currentBoost >= MAX_STAT_BOOST_PER_ATTR || currentVal >= MAX_ATTRIBUTE_VALUE;
              const cost = getStatUpgradeCost(currentBoost);
              const canAfford = coinsBalance >= cost;

              const teamQuote = getTeamStatUpgradeQuote(
                shopState,
                baseSquad,
                starterIds,
                meta.key
              );
              const teamMaxed = teamQuote.eligibleIds.length === 0;
              const canAffordTeam = !teamMaxed && coinsBalance >= teamQuote.totalCost;

              return (
                <div
                  key={meta.key}
                  className="rounded-xl bg-[#121A26] border border-slate-800 p-4 flex flex-col justify-between gap-3.5"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-mono-num text-[11px] font-bold text-[#00A859]">
                          {meta.shortLabel}
                        </span>
                        <h4 className="font-display text-xl font-bold text-white leading-tight">
                          {meta.label}
                        </h4>
                      </div>
                      <div className="text-right font-mono-num">
                        <span className="text-2xl font-extrabold text-white">{currentVal}</span>
                        {!isMaxed && (
                          <span className="text-xs font-bold text-[#34D399] ml-1.5">
                            → {Math.min(MAX_ATTRIBUTE_VALUE, currentVal + 1)}
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="text-xs text-slate-400 leading-snug">{meta.description}</p>

                    <div className="space-y-1 pt-1">
                      <div className="h-2 w-full rounded-full bg-[#0B1018] overflow-hidden border border-white/5">
                        <div
                          className="h-full bg-gradient-to-r from-[#00A859] to-[#F4C430] transition-all duration-300"
                          style={{ width: `${Math.min(100, currentVal)}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono-num">
                        <span>
                          Basis: {baseVal}
                          {gearBonus > 0 ? ` (+${gearBonus} gear)` : ''}
                        </span>
                        <span className={currentBoost > 0 ? 'text-[#F4C430] font-semibold' : ''}>
                          Training: +{currentBoost}/{MAX_STAT_BOOST_PER_ATTR}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={isMaxed || !canAfford}
                      onClick={() => onUpgradeStat(selectedHydrated.id, meta.key)}
                      className={`min-h-[44px] w-full px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold transition-all whitespace-nowrap flex items-center justify-between gap-2 ${
                        isMaxed
                          ? 'bg-slate-800/70 text-slate-400 cursor-not-allowed'
                          : canAfford
                            ? 'bg-[#00A859] hover:bg-[#059669] active:scale-[0.98] text-white'
                            : 'bg-slate-800/80 text-slate-400 border border-slate-700 cursor-not-allowed'
                      }`}
                    >
                      <span>{isMaxed ? 'Maximaal getraind' : `+1 voor ${selectedHydrated.name}`}</span>
                      {!isMaxed && (
                        <span className="font-mono-num inline-flex items-center gap-1 text-[#F4C430]">
                          <Coins className="w-3.5 h-3.5" />
                          {cost}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={teamMaxed || !canAffordTeam}
                      onClick={() => onUpgradeTeamStat(meta.key)}
                      className={`min-h-[38px] w-full px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap flex items-center justify-between gap-2 border ${
                        teamMaxed
                          ? 'bg-slate-900/50 border-slate-800 text-slate-500 cursor-not-allowed'
                          : canAffordTeam
                            ? 'bg-[#0B1018] hover:bg-[#17251D] border-[#F4C430]/50 text-slate-100 active:scale-[0.98]'
                            : 'bg-[#0B1018]/60 border-slate-800 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-[#F4C430] shrink-0" />
                        <span>
                          {teamMaxed
                            ? 'Basis 8 maximaal'
                            : `Hele Basis 8 (+1 · -15% korting)`}
                        </span>
                      </span>
                      {!teamMaxed && (
                        <span className="font-mono-num inline-flex items-center gap-1 text-[#F4C430] font-bold">
                          <Coins className="w-3 h-3" />
                          {teamQuote.totalCost}
                        </span>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        <section className="space-y-5">
          {/* Merchandising Category Filter & Quick Tip */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#121A26] border border-slate-800 rounded-xl w-fit">
              {(
                [
                  { id: 'all', label: 'Alles' },
                  { id: 'boots', label: 'Voetbalschoenen' },
                  { id: 'gloves', label: 'Keepershandschoenen' },
                  { id: 'accessories', label: 'Accessoires' },
                ] as const
              ).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    categoryFilter === cat.id
                      ? 'bg-[#00A859] text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <p className="text-xs text-slate-400 inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#F4C430] shrink-0" />
              <span>Gekochte schoenen &amp; gear kan je aan 1 speler of aan het hele team geven.</span>
            </p>
          </div>

          {/* Uniform Product Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredItems.map((item) => {
              const owned = shopState.ownedItemIds.includes(item.id);
              const equippedOnSelected = isItemEquippedOnSelected(item);
              const canAfford = coinsBalance >= item.price;
              const isGkItemForOutfield =
                item.appliesTo === 'goalkeeper' &&
                selectedHydrated.role !== 'DM' &&
                !isSelectedGoalie;

              const categoryLabel =
                item.category === 'boots'
                  ? 'VOETBALSCHOENEN'
                  : item.category === 'gloves'
                    ? 'KEEPERSHANDSCHOENEN'
                    : item.accessorySlot === 'headband'
                      ? 'HOOFDBAND'
                      : item.accessorySlot === 'socks'
                        ? 'KOUSEN-ACCENT'
                        : 'POLSBANDJES';

              return (
                <div
                  key={item.id}
                  className={`rounded-2xl border overflow-hidden flex flex-col transition-all ${
                    equippedOnSelected
                      ? 'bg-[#15221B] border-[#00A859]'
                      : 'bg-[#121A26] border-slate-800 hover:border-slate-700'
                  }`}
                >
                  {/* Visual Showcase */}
                  <div className="relative bg-[radial-gradient(circle_at_50%_45%,#172233_0%,#0B1018_78%)] border-b border-white/5 py-5 px-4 flex items-center justify-center min-h-[164px]">
                    <ShopItemArtwork item={item} size={172} />
                    {item.badge && !equippedOnSelected && (
                      <span className="absolute top-3 right-3 text-[11px] font-semibold text-[#F4C430]">
                        {item.badge}
                      </span>
                    )}
                    {equippedOnSelected && (
                      <span className="absolute top-3 right-3 inline-flex items-center gap-1 text-[11px] font-bold text-[#34D399]">
                        <Check className="w-3.5 h-3.5" />
                        Aan bij {selectedHydrated.name}
                      </span>
                    )}
                  </div>

                  {/* Metadata & Actions */}
                  <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold tracking-wider text-slate-400">
                          {categoryLabel}
                        </span>
                        <span className="font-mono-num text-sm font-extrabold text-[#F4C430] inline-flex items-center gap-1">
                          <Coins className="w-3.5 h-3.5" />
                          {owned ? 'In bezit' : item.price}
                        </span>
                      </div>
                      <h3 className="font-display text-xl font-bold text-white leading-tight">
                        {item.name}
                      </h3>
                      {formatStatBonuses(item.statBonuses).length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {formatStatBonuses(item.statBonuses).map((bonusLabel) => (
                            <span
                              key={bonusLabel}
                              className="px-2 py-0.5 rounded bg-[#00A859]/15 border border-[#00A859]/40 font-mono-num text-[11px] font-bold text-[#34D399]"
                            >
                              {bonusLabel}
                            </span>
                          ))}
                        </div>
                      )}
                      <p className="text-xs text-slate-400 leading-relaxed">
                        {item.description}
                      </p>
                    </div>

                    {!owned ? (
                      <button
                        type="button"
                        disabled={!canAfford}
                        onClick={() => onBuyItem(item, selectedHydrated.id)}
                        className={`min-h-[44px] w-full px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap flex items-center justify-center gap-2 ${
                          canAfford
                            ? 'bg-[#F4C430] hover:bg-[#eab308] active:scale-[0.98] text-slate-950'
                            : 'bg-slate-800/80 text-slate-400 border border-slate-700 cursor-not-allowed'
                        }`}
                      >
                        <ShoppingBag className="w-4 h-4 shrink-0" />
                        <span>
                          {canAfford
                            ? `Koop voor ${item.price} munten`
                            : `Nog ${item.price - coinsBalance} munten nodig`}
                        </span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isGkItemForOutfield}
                          onClick={() => onToggleEquipItem(item, selectedHydrated.id)}
                          title={
                            isGkItemForOutfield
                              ? 'Alleen voor doelmannen (Robin of Yahya)'
                              : undefined
                          }
                          className={`flex-1 min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap flex items-center justify-center gap-1.5 ${
                            isGkItemForOutfield
                              ? 'bg-slate-800/60 text-slate-500 cursor-not-allowed'
                              : equippedOnSelected
                                ? 'bg-[#00A859] text-white'
                                : 'bg-slate-800 hover:bg-slate-700 text-white'
                          }`}
                        >
                          {equippedOnSelected ? (
                            <>
                              <Check className="w-3.5 h-3.5 shrink-0" />
                              <span>Uitdoen</span>
                            </>
                          ) : (
                            <span>
                              {isGkItemForOutfield
                                ? 'Alleen DM'
                                : `Aan (${selectedHydrated.name})`}
                            </span>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => onEquipItemForTeam(item)}
                          title={
                            item.appliesTo === 'goalkeeper'
                              ? 'Trek aan bij beide doelmannen (Robin & Yahya)'
                              : 'Trek dit meteen aan bij alle 14 spelers'
                          }
                          className="min-h-[44px] px-3 py-2 rounded-xl bg-[#0B1018] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1.5 shrink-0"
                        >
                          <Users className="w-3.5 h-3.5 text-[#F4C430] shrink-0" />
                          <span>{item.appliesTo === 'goalkeeper' ? 'Beide DM' : 'Hele Team'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};

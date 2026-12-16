import {
  getShopItemById,
  getStatUpgradeCost,
  MAX_ATTRIBUTE_VALUE,
  MAX_STAT_BOOST_PER_ATTR,
} from '../data/shopCatalog';
import {
  PlayerAttributes,
  PlayerEquippedGear,
  PlayerProfile,
  ShopItem,
  ShopState,
  StatKey,
} from '../types/game';
import { loadCoinsBalance, spendCoinsFromBalance } from './coinsService';

const SHOP_STORAGE_KEY = 'hvv_u12_shop_state_v1';

const EMPTY_SHOP_STATE: ShopState = {
  statBoosts: {},
  ownedItemIds: [],
  equippedByPlayer: {},
};

export function loadShopState(): ShopState {
  try {
    const raw = localStorage.getItem(SHOP_STORAGE_KEY);
    if (!raw) return { ...EMPTY_SHOP_STATE };
    const parsed = JSON.parse(raw) as Partial<ShopState>;
    return {
      statBoosts: parsed.statBoosts && typeof parsed.statBoosts === 'object' ? parsed.statBoosts : {},
      ownedItemIds: Array.isArray(parsed.ownedItemIds)
        ? parsed.ownedItemIds.filter((x): x is string => typeof x === 'string')
        : [],
      equippedByPlayer:
        parsed.equippedByPlayer && typeof parsed.equippedByPlayer === 'object'
          ? parsed.equippedByPlayer
          : {},
    };
  } catch {
    return { ...EMPTY_SHOP_STATE };
  }
}

export function saveShopState(state: ShopState): void {
  try {
    localStorage.setItem(SHOP_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

export function getPlayerStatBoost(state: ShopState, playerId: string, stat: StatKey): number {
  const val = state.statBoosts[playerId]?.[stat] ?? 0;
  return Math.max(0, Math.min(MAX_STAT_BOOST_PER_ATTR, Math.round(val)));
}

export function getTotalPlayerStatBoosts(state: ShopState, playerId: string): number {
  const map = state.statBoosts[playerId];
  if (!map) return 0;
  return (
    (map.pace ?? 0) +
    (map.shooting ?? 0) +
    (map.passing ?? 0) +
    (map.dribbling ?? 0) +
    (map.defending ?? 0) +
    (map.physical ?? 0)
  );
}

export function hydrateSquadWithShop(
  baseSquad: PlayerProfile[],
  shopState: ShopState
): PlayerProfile[] {
  return baseSquad.map((base) => {
    const boosts = shopState.statBoosts[base.id] || {};
    const clampAttr = (val: number, boost?: number) =>
      Math.min(MAX_ATTRIBUTE_VALUE, Math.max(40, val + Math.max(0, boost ?? 0)));

    const attributes: PlayerAttributes = {
      pace: clampAttr(base.attributes.pace, boosts.pace),
      shooting: clampAttr(base.attributes.shooting, boosts.shooting),
      passing: clampAttr(base.attributes.passing, boosts.passing),
      dribbling: clampAttr(base.attributes.dribbling, boosts.dribbling),
      defending: clampAttr(base.attributes.defending, boosts.defending),
      physical: clampAttr(base.attributes.physical, boosts.physical),
    };

    const deltaSum =
      (attributes.pace - base.attributes.pace) +
      (attributes.shooting - base.attributes.shooting) +
      (attributes.passing - base.attributes.passing) +
      (attributes.dribbling - base.attributes.dribbling) +
      (attributes.defending - base.attributes.defending) +
      (attributes.physical - base.attributes.physical);

    const ovr = Math.min(MAX_ATTRIBUTE_VALUE, base.ovr + Math.round(deltaSum / 4.5));

    const gear: PlayerEquippedGear = shopState.equippedByPlayer[base.id] || {};
    const boots = getShopItemById(gear.bootsId);
    const gloves = getShopItemById(gear.glovesId);
    const wristband = getShopItemById(gear.wristbandId);
    const headband = getShopItemById(gear.headbandId);
    const socks = getShopItemById(gear.socksId);

    return {
      ...base,
      ovr,
      attributes,
      avatar: {
        ...base.avatar,
        bootColor: boots ? boots.palette.primary : base.avatar.bootColor,
        bootSoleColor: boots ? boots.palette.secondary : base.avatar.bootSoleColor,
        bootAccentColor: boots ? boots.palette.accent : base.avatar.bootAccentColor,
        gloveColor: gloves ? gloves.palette.primary : base.avatar.gloveColor,
        wristbandColor: wristband ? wristband.palette.primary : base.avatar.wristbandColor,
        headbandColor: headband ? headband.palette.primary : base.avatar.headbandColor,
        sockStripeColor: socks ? socks.palette.primary : base.avatar.sockStripeColor,
      },
    };
  });
}

export function purchasePlayerStatUpgrade(
  currentState: ShopState,
  basePlayer: PlayerProfile,
  stat: StatKey
): { ok: boolean; reason?: string; nextState: ShopState; newBalance: number; newValue: number } {
  const currentBoost = getPlayerStatBoost(currentState, basePlayer.id, stat);
  const currentVal = Math.min(MAX_ATTRIBUTE_VALUE, basePlayer.attributes[stat] + currentBoost);

  if (currentBoost >= MAX_STAT_BOOST_PER_ATTR || currentVal >= MAX_ATTRIBUTE_VALUE) {
    return {
      ok: false,
      reason: 'Maximaal getraind',
      nextState: currentState,
      newBalance: loadCoinsBalance(),
      newValue: currentVal,
    };
  }

  const cost = getStatUpgradeCost(currentBoost);
  const spend = spendCoinsFromBalance(cost);
  if (!spend.ok) {
    return {
      ok: false,
      reason: `Je hebt ${cost} munten nodig`,
      nextState: currentState,
      newBalance: spend.balance,
      newValue: currentVal,
    };
  }

  const nextBoosts = {
    ...currentState.statBoosts,
    [basePlayer.id]: {
      ...(currentState.statBoosts[basePlayer.id] || {}),
      [stat]: currentBoost + 1,
    },
  };
  const nextState: ShopState = {
    ...currentState,
    statBoosts: nextBoosts,
  };
  saveShopState(nextState);

  return {
    ok: true,
    nextState,
    newBalance: spend.balance,
    newValue: Math.min(MAX_ATTRIBUTE_VALUE, currentVal + 1),
  };
}

function getSlotForItem(item: ShopItem): keyof PlayerEquippedGear {
  if (item.category === 'boots') return 'bootsId';
  if (item.category === 'gloves') return 'glovesId';
  if (item.accessorySlot === 'headband') return 'headbandId';
  if (item.accessorySlot === 'socks') return 'socksId';
  return 'wristbandId';
}

export function purchaseShopItem(
  currentState: ShopState,
  item: ShopItem,
  autoEquipPlayerId?: string
): { ok: boolean; reason?: string; nextState: ShopState; newBalance: number } {
  if (currentState.ownedItemIds.includes(item.id)) {
    return {
      ok: true,
      nextState: currentState,
      newBalance: loadCoinsBalance(),
    };
  }

  const spend = spendCoinsFromBalance(item.price);
  if (!spend.ok) {
    return {
      ok: false,
      reason: `Je hebt ${item.price} munten nodig`,
      nextState: currentState,
      newBalance: spend.balance,
    };
  }

  const nextOwned = [...currentState.ownedItemIds, item.id];
  const nextEquipped = { ...currentState.equippedByPlayer };

  if (autoEquipPlayerId) {
    const slot = getSlotForItem(item);
    nextEquipped[autoEquipPlayerId] = {
      ...(nextEquipped[autoEquipPlayerId] || {}),
      [slot]: item.id,
    };
  }

  const nextState: ShopState = {
    ...currentState,
    ownedItemIds: nextOwned,
    equippedByPlayer: nextEquipped,
  };
  saveShopState(nextState);

  return {
    ok: true,
    nextState,
    newBalance: spend.balance,
  };
}

export function toggleEquipItemForPlayer(
  currentState: ShopState,
  item: ShopItem,
  playerId: string
): ShopState {
  if (!currentState.ownedItemIds.includes(item.id)) return currentState;
  const slot = getSlotForItem(item);
  const currentGear = currentState.equippedByPlayer[playerId] || {};
  const isAlreadyEquipped = currentGear[slot] === item.id;

  const nextGear: PlayerEquippedGear = { ...currentGear };
  if (isAlreadyEquipped) {
    delete nextGear[slot];
  } else {
    nextGear[slot] = item.id;
  }

  const nextState: ShopState = {
    ...currentState,
    equippedByPlayer: {
      ...currentState.equippedByPlayer,
      [playerId]: nextGear,
    },
  };
  saveShopState(nextState);
  return nextState;
}

export function equipItemForSquad(
  currentState: ShopState,
  item: ShopItem,
  squad: PlayerProfile[]
): ShopState {
  if (!currentState.ownedItemIds.includes(item.id)) return currentState;
  const slot = getSlotForItem(item);
  const nextEquipped = { ...currentState.equippedByPlayer };

  for (const player of squad) {
    if (item.appliesTo === 'goalkeeper' && player.role !== 'DM') {
      continue;
    }
    nextEquipped[player.id] = {
      ...(nextEquipped[player.id] || {}),
      [slot]: item.id,
    };
  }

  const nextState: ShopState = {
    ...currentState,
    equippedByPlayer: nextEquipped,
  };
  saveShopState(nextState);
  return nextState;
}

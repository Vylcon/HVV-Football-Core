import { ShopItem, StatKey } from '../types/game';

export const MAX_STAT_BOOST_PER_ATTR = 10;
export const MAX_ATTRIBUTE_VALUE = 99;

export interface StatUpgradeMeta {
  key: StatKey;
  shortLabel: string;
  label: string;
  description: string;
}

export const STAT_UPGRADE_META: StatUpgradeMeta[] = [
  {
    key: 'pace',
    shortLabel: 'SNL',
    label: 'Snelheid',
    description: 'Hogere sprint- en basissnelheid op het veld.',
  },
  {
    key: 'shooting',
    shortLabel: 'SCH',
    label: 'Schieten',
    description: 'Hardere afwerking en strakkere curve op schoten.',
  },
  {
    key: 'passing',
    shortLabel: 'PAS',
    label: 'Passen',
    description: 'Snellere, zuivere passes en betere steekballen.',
  },
  {
    key: 'dribbling',
    shortLabel: 'DRI',
    label: 'Dribbelen',
    description: 'Wendbaarder kappen en strakkere balcontrole.',
  },
  {
    key: 'defending',
    shortLabel: 'VER',
    label: 'Verdedigen',
    description: 'Groter tacklebereik en sterkere keepersreacties.',
  },
  {
    key: 'physical',
    shortLabel: 'FYS',
    label: 'Fysiek',
    description: 'Meer duelkracht in schouderduels en uithouding.',
  },
];

export function getStatUpgradeCost(currentBoost: number): number {
  const safe = Math.max(0, Math.min(MAX_STAT_BOOST_PER_ATTR - 1, currentBoost));
  return 35 + safe * 15;
}

export const SHOP_ITEMS: ShopItem[] = [
  // Voetbalschoenen
  {
    id: 'boots-hvv-pro',
    name: 'HVV Club Pro Groen-Goud',
    category: 'boots',
    price: 85,
    badge: 'Club Editie',
    description: 'Officiële Mijnstadion-schoenen in smaragdgroen met gouden strepen.',
    appliesTo: 'player',
    palette: {
      primary: '#00A859',
      secondary: '#0B0F14',
      accent: '#F4C430',
    },
  },
  {
    id: 'boots-neon-sky',
    name: 'Bliksem Carbon Blauw',
    category: 'boots',
    price: 115,
    description: 'Lichte carbonschoen met hemelsblauwe speed-swoosh.',
    appliesTo: 'player',
    palette: {
      primary: '#0F172A',
      secondary: '#020617',
      accent: '#38BDF8',
    },
  },
  {
    id: 'boots-crimson-fire',
    name: 'Vuurstorm Rood-Goud',
    category: 'boots',
    price: 135,
    description: 'Explosieve afwerkerschoen in dieprood met gouden zool.',
    appliesTo: 'player',
    palette: {
      primary: '#DC2626',
      secondary: '#7F1D1D',
      accent: '#F4C430',
    },
  },
  {
    id: 'boots-pink-flair',
    name: 'Flair Neon Roze',
    category: 'boots',
    price: 145,
    description: 'Opvallende dribbelschoen met parelwitte zool en roze accent.',
    appliesTo: 'player',
    palette: {
      primary: '#EC4899',
      secondary: '#F8FAFC',
      accent: '#FFFFFF',
    },
  },
  {
    id: 'boots-ice-white',
    name: 'Arctisch Wit-Goud',
    category: 'boots',
    price: 175,
    description: 'Strakke witte wedstrijdschoen met gouden afwerking.',
    appliesTo: 'player',
    palette: {
      primary: '#F8FAFC',
      secondary: '#1E293B',
      accent: '#F4C430',
    },
  },
  {
    id: 'boots-champion-gold',
    name: 'Kampioen Goud Editie',
    category: 'boots',
    price: 250,
    badge: 'Topstuk',
    description: 'Volledig gouden finale-schoenen die glanzen onder de lichtmasten.',
    appliesTo: 'player',
    palette: {
      primary: '#F4C430',
      secondary: '#451A03',
      accent: '#FFFFFF',
    },
  },

  // Keepershandschoenen
  {
    id: 'gloves-lime-grip',
    name: 'Neon Lime Pro Grip',
    category: 'gloves',
    price: 95,
    description: 'Hoog-contrast fluogeel latex passend bij het keeperstenue.',
    appliesTo: 'goalkeeper',
    palette: {
      primary: '#D4E830',
      secondary: '#111827',
      accent: '#111827',
    },
  },
  {
    id: 'gloves-orange-flare',
    name: 'Vlammen Oranje Catch',
    category: 'gloves',
    price: 120,
    description: 'Opvallende oranje keepershandschoenen met stevige polssluiting.',
    appliesTo: 'goalkeeper',
    palette: {
      primary: '#F97316',
      secondary: '#0F172A',
      accent: '#FFFFFF',
    },
  },
  {
    id: 'gloves-hvv-emerald',
    name: 'HVV Smaragd Muur',
    category: 'gloves',
    price: 145,
    badge: 'Club Editie',
    description: 'Clubkleuren voor Robin en Yahya met extra grip.',
    appliesTo: 'goalkeeper',
    palette: {
      primary: '#00A859',
      secondary: '#0B1018',
      accent: '#F4C430',
    },
  },
  {
    id: 'gloves-gold-wall',
    name: 'Gouden Finale Muur',
    category: 'gloves',
    price: 210,
    badge: 'Topstuk',
    description: 'Kampioenshandschoenen voor de grote Limburg Cup finales.',
    appliesTo: 'goalkeeper',
    palette: {
      primary: '#F4C430',
      secondary: '#1E293B',
      accent: '#FFFFFF',
    },
  },

  // Accessoires
  {
    id: 'acc-wrist-hvv',
    name: 'Polsbandjes Club Groen',
    category: 'accessories',
    accessorySlot: 'wristband',
    price: 60,
    description: 'Zichtbare smaragdgroene polsbandjes aan beide armen op het veld.',
    appliesTo: 'player',
    palette: {
      primary: '#00A859',
      secondary: '#065F46',
      accent: '#F4C430',
    },
  },
  {
    id: 'acc-wrist-gold',
    name: 'Polsbandjes Goud',
    category: 'accessories',
    accessorySlot: 'wristband',
    price: 75,
    description: 'Koninklijke gouden polsbandjes voor extra flair tijdens dribbels.',
    appliesTo: 'player',
    palette: {
      primary: '#F4C430',
      secondary: '#78350F',
      accent: '#FFFFFF',
    },
  },
  {
    id: 'acc-wrist-white',
    name: 'Polsbandjes Pro Wit',
    category: 'accessories',
    accessorySlot: 'wristband',
    price: 65,
    description: 'Klassieke witte wedstrijdtape en polsbandjes.',
    appliesTo: 'player',
    palette: {
      primary: '#F8FAFC',
      secondary: '#CBD5E1',
      accent: '#0F172A',
    },
  },
  {
    id: 'acc-headband-dark',
    name: 'Hoofdband Zwart Pro',
    category: 'accessories',
    accessorySlot: 'headband',
    price: 90,
    description: 'Strakke zwarte sporthoofdband zichtbaar op spelerkaart en in 3D.',
    appliesTo: 'player',
    palette: {
      primary: '#18181B',
      secondary: '#09090B',
      accent: '#F4C430',
    },
  },
  {
    id: 'acc-headband-gold',
    name: 'Hoofdband HVV Goud',
    category: 'accessories',
    accessorySlot: 'headband',
    price: 115,
    description: 'Gouden voorhoofdband voor echte balkunstenaars.',
    appliesTo: 'player',
    palette: {
      primary: '#F4C430',
      secondary: '#B45309',
      accent: '#0B1018',
    },
  },
  {
    id: 'acc-socks-red',
    name: 'Kousen-Accent Rood',
    category: 'accessories',
    accessorySlot: 'socks',
    price: 70,
    description: 'Rode bovenboord en strepen passend bij het HVV-wapenschild.',
    appliesTo: 'player',
    palette: {
      primary: '#D92B2B',
      secondary: '#991B1B',
      accent: '#FFFFFF',
    },
  },
  {
    id: 'acc-socks-white',
    name: 'Kousen-Accent Wit Pro',
    category: 'accessories',
    accessorySlot: 'socks',
    price: 80,
    description: 'Helderwitte kousenbanden voor een scherpe wedstrijdlook.',
    appliesTo: 'player',
    palette: {
      primary: '#F8FAFC',
      secondary: '#E2E8F0',
      accent: '#00A859',
    },
  },
];

export function getShopItemById(id?: string): ShopItem | undefined {
  if (!id) return undefined;
  return SHOP_ITEMS.find((item) => item.id === id);
}

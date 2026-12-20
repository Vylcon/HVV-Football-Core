import { FormationId, MatchMode, OpponentTeam, PlayerProfile } from '../types/game';

export interface MatchModeProfile {
  mode: MatchMode;
  label: string;
  shortLabel: string;
  venueName: string;
  teamSize: number;
  halfX: number;
  halfZ: number;
  goalHalfZ: number;
  goalHeight: number;
  goalDepth: number;
  centerCircleR: number;
  hasBoarding: boolean;
  gravity: number;
  ballBounce: number;
  groundDrag: number; // velocity retained per second on floor (higher = faster parquet!)
  spinGroundDrag: number;
  passSpeedMul: number;
  shotSpeedMul: number;
  playerSpeedMul: number;
  playerAccelMul: number;
  boardingRestitution: number;
}

export const MATCH_MODE_PROFILES: Record<MatchMode, MatchModeProfile> = {
  outdoor: {
    mode: 'outdoor',
    label: 'Veldvoetbal 8v8',
    shortLabel: '8v8',
    venueName: 'Mijnstadion',
    teamSize: 8,
    halfX: 30,
    halfZ: 19,
    goalHalfZ: 3.6,
    goalHeight: 2.45,
    goalDepth: 2.25,
    centerCircleR: 6.2,
    hasBoarding: false,
    gravity: 18.5,
    ballBounce: 0.45,
    groundDrag: 0.46,
    spinGroundDrag: 0.45,
    passSpeedMul: 1.0,
    shotSpeedMul: 1.0,
    playerSpeedMul: 1.0,
    playerAccelMul: 1.0,
    boardingRestitution: 0.0,
  },
  futsal: {
    mode: 'futsal',
    label: 'Zaalvoetbal 5v5',
    shortLabel: '5v5 Zaal',
    venueName: 'Sporthal Houthalen',
    teamSize: 5,
    halfX: 20,
    halfZ: 11,
    goalHalfZ: 2.2,
    goalHeight: 2.0,
    goalDepth: 1.45,
    centerCircleR: 3.2,
    hasBoarding: true,
    gravity: 23.8,
    ballBounce: 0.24,
    groundDrag: 0.69,
    spinGroundDrag: 0.56,
    passSpeedMul: 1.24,
    shotSpeedMul: 1.12,
    playerSpeedMul: 1.08,
    playerAccelMul: 1.28,
    boardingRestitution: 0.80,
  },
};

export const DEFAULT_FUTSAL_STARTER_IDS: string[] = [
  'robin',
  'bram',
  'ilyas',
  'hanane',
  'elijah',
];

export const HOUTHALEN_CLUB = {
  id: 'houthalen-vv',
  name: 'Houthalen VV U12',
  shortName: 'HVV',
  stamnummer: 2402,
  stadium: 'Mijnstadion',
  kitPrimary: '#00A859',
  kitSecondary: '#F4C430',
  kitAccent: '#D92B2B',
  gkColor: '#D4E830',
  gkShorts: '#111827',
};

export const HOUTHALEN_U12_SQUAD: PlayerProfile[] = [
  {
    id: 'robin',
    name: 'Robin',
    number: 1,
    role: 'DM',
    ovr: 81,
    attributes: { pace: 74, shooting: 55, passing: 79, dribbling: 70, defending: 84, physical: 82 },
    avatar: { hairStyle: 'short', hairColor: '#A16207', skinTone: '#F4C9A8', bootColor: '#111827', isGoalie: true },
    specialty: 'Standaard doelman · Reflexen',
  },
  {
    id: 'bajram',
    name: 'Bajram',
    number: 4,
    role: 'AAN',
    ovr: 81,
    attributes: { pace: 83, shooting: 82, passing: 77, dribbling: 81, defending: 64, physical: 82 },
    avatar: { hairStyle: 'fade', hairColor: '#18181B', skinTone: '#E8B894', bootColor: '#2563EB' },
    specialty: 'Doelgericht & duelkracht',
  },
  {
    id: 'yunus',
    name: 'Yunus',
    number: 5,
    role: 'VER',
    ovr: 80,
    attributes: { pace: 78, shooting: 64, passing: 77, dribbling: 74, defending: 82, physical: 80 },
    avatar: { hairStyle: 'curly', hairColor: '#1E1B18', skinTone: '#D6A47B', bootColor: '#EAB308' },
    specialty: 'Inzicht & mandekking',
  },
  {
    id: 'bartu',
    name: 'Bartu',
    number: 3,
    role: 'VER',
    ovr: 79,
    attributes: { pace: 80, shooting: 63, passing: 75, dribbling: 75, defending: 80, physical: 79 },
    avatar: { hairStyle: 'spiky', hairColor: '#1C1917', skinTone: '#E2B28D', bootColor: '#EF4444' },
    specialty: 'Snelle back',
  },
  {
    id: 'solayman',
    name: 'Solayman',
    number: 2,
    role: 'VER',
    ovr: 79,
    attributes: { pace: 79, shooting: 65, passing: 76, dribbling: 76, defending: 80, physical: 78 },
    avatar: { hairStyle: 'curly', hairColor: '#18181B', skinTone: '#D9A782', bootColor: '#10B981' },
    specialty: 'Sliding & duelkracht',
  },
  {
    id: 'yahya',
    name: 'Yahya',
    number: 8,
    role: 'DM',
    ovr: 81,
    attributes: { pace: 76, shooting: 62, passing: 84, dribbling: 76, defending: 82, physical: 80 },
    avatar: { hairStyle: 'curly', hairColor: '#171717', skinTone: '#DFB08C', bootColor: '#F59E0B', isGoalie: true },
    specialty: 'Doelman & voetballend sterk',
  },
  {
    id: 'ilyas',
    name: 'Ilyas',
    number: 7,
    role: 'MID',
    ovr: 82,
    attributes: { pace: 84, shooting: 79, passing: 82, dribbling: 84, defending: 70, physical: 76 },
    avatar: { hairStyle: 'fade', hairColor: '#1C1917', skinTone: '#E6B995', bootColor: '#EAB308' },
    specialty: 'Dribbel & voorzet',
  },
  {
    id: 'bram',
    name: 'Bram',
    number: 6,
    role: 'VER',
    ovr: 81,
    attributes: { pace: 78, shooting: 68, passing: 81, dribbling: 77, defending: 83, physical: 82 },
    avatar: { hairStyle: 'short', hairColor: '#854D0E', skinTone: '#F5CBA8', bootColor: '#18181B' },
    specialty: 'Verdediger · Duelkracht',
  },
  {
    id: 'hanane',
    name: 'Hanane',
    number: 14,
    role: 'MID',
    ovr: 81,
    attributes: { pace: 82, shooting: 77, passing: 83, dribbling: 83, defending: 73, physical: 75 },
    avatar: { hairStyle: 'ponytail', hairColor: '#27201C', skinTone: '#E8BC99', bootColor: '#EC4899' },
    specialty: 'Balanstechniek',
  },
  {
    id: 'elijah',
    name: 'Elijah',
    number: 10,
    role: 'AAN',
    ovr: 83,
    attributes: { pace: 86, shooting: 84, passing: 79, dribbling: 85, defending: 58, physical: 76 },
    avatar: { hairStyle: 'curly', hairColor: '#18181B', skinTone: '#D49E76', bootColor: '#EF4444' },
    specialty: 'Afwerker & snelheid',
  },
  {
    id: 'shpend',
    name: 'Shpend',
    number: 9,
    role: 'AAN',
    ovr: 82,
    attributes: { pace: 83, shooting: 84, passing: 77, dribbling: 82, defending: 60, physical: 81 },
    avatar: { hairStyle: 'spiky', hairColor: '#292524', skinTone: '#ECC3A1', bootColor: '#3B82F6' },
    specialty: 'Krakend afstandsschot',
  },
  {
    id: 'zineddine',
    name: 'Zineddine',
    number: 11,
    role: 'AAN',
    ovr: 82,
    attributes: { pace: 85, shooting: 80, passing: 81, dribbling: 85, defending: 59, physical: 75 },
    avatar: { hairStyle: 'fade', hairColor: '#18181B', skinTone: '#DFB08A', bootColor: '#F43F5E' },
    specialty: 'Schijnbeweging',
  },
  {
    id: 'wissal',
    name: 'Wissal',
    number: 17,
    role: 'AAN',
    ovr: 81,
    attributes: { pace: 84, shooting: 81, passing: 79, dribbling: 83, defending: 62, physical: 74 },
    avatar: { hairStyle: 'ponytail', hairColor: '#1C1917', skinTone: '#EAC1A0', bootColor: '#EC4899' },
    specialty: 'Diepgang & flair',
  },
  {
    id: 'mehdi',
    name: 'Mehdi',
    number: 12,
    role: 'MID',
    ovr: 80,
    attributes: { pace: 80, shooting: 74, passing: 81, dribbling: 80, defending: 74, physical: 78 },
    avatar: { hairStyle: 'short', hairColor: '#1C1917', skinTone: '#DCAC87', bootColor: '#22C55E' },
    specialty: 'Allround middenvelder',
  },
];

export const DEFAULT_STARTER_IDS: string[] = [
  'robin',     // DM (Standaard)
  'yunus',     // VER
  'bram',      // VER (Altijd verdediger)
  'mehdi',     // MID
  'ilyas',     // MID
  'hanane',    // MID
  'elijah',    // AAN
  'bajram',    // AAN
];

export const DEFAULT_CAPTAIN_ID = 'elijah';

export const LIMBURG_OPPONENTS: OpponentTeam[] = [
  {
    id: 'krc-genk',
    name: 'KRC Genk U12',
    shortName: 'GNK',
    primaryColor: '#1D4ED8',
    secondaryColor: '#FFFFFF',
    gkColor: '#F97316',
    rating: 81,
    style: 'Technisch combinatiespel',
  },
  {
    id: 'stvv',
    name: 'STVV U12',
    shortName: 'STV',
    primaryColor: '#FACC15',
    secondaryColor: '#1E3A8A',
    gkColor: '#EF4444',
    rating: 79,
    style: 'Snelle vleugelspitsen',
  },
  {
    id: 'lommel',
    name: 'Lommel SK U12',
    shortName: 'LOM',
    primaryColor: '#DC2626',
    secondaryColor: '#FFFFFF',
    gkColor: '#38BDF8',
    rating: 78,
    style: 'Hoge druk & duelkracht',
  },
  {
    id: 'patro-eisden',
    name: 'Patro Eisden U12',
    shortName: 'PAT',
    primaryColor: '#7C3AED',
    secondaryColor: '#F8FAFC',
    gkColor: '#F59E0B',
    rating: 77,
    style: 'Fysieke omschakeling',
  },
  {
    id: 'sporting-hasselt',
    name: 'Sporting Hasselt U12',
    shortName: 'HAS',
    primaryColor: '#0F172A',
    secondaryColor: '#F4C430',
    gkColor: '#38BDF8',
    rating: 76,
    style: 'Georganiseerde verdediging',
  },
  {
    id: 'bocholt',
    name: 'K. Bocholter VV U12',
    shortName: 'BOC',
    primaryColor: '#EA580C',
    secondaryColor: '#111827',
    gkColor: '#A855F7',
    rating: 75,
    style: 'Direct lang spel',
  },
  {
    id: 'pelt',
    name: 'Esperanza Pelt U12',
    shortName: 'PLT',
    primaryColor: '#0284C7',
    secondaryColor: '#FDE047',
    gkColor: '#F43F5E',
    rating: 75,
    style: 'Compact middenveld',
  },
];

export const BELGIAN_CUP_OPPONENTS: OpponentTeam[] = [
  // Ronde 1 (1/8e Finale) — Regionale & Eerste Provinciale/Nationaal uitdagers
  {
    id: 'sk-beveren',
    name: 'SK Beveren U12',
    shortName: 'BEV',
    primaryColor: '#FACC15',
    secondaryColor: '#1E3A8A',
    gkColor: '#38BDF8',
    rating: 78,
    style: 'Compacte organisatie',
  },
  {
    id: 'patro-cup',
    name: 'Patro Eisden U12',
    shortName: 'PAT',
    primaryColor: '#7C3AED',
    secondaryColor: '#F8FAFC',
    gkColor: '#F59E0B',
    rating: 78,
    style: 'Fysieke omschakeling',
  },
  {
    id: 'lommel-cup',
    name: 'Lommel SK U12',
    shortName: 'LOM',
    primaryColor: '#DC2626',
    secondaryColor: '#FFFFFF',
    gkColor: '#38BDF8',
    rating: 79,
    style: 'Hoge druk & duelkracht',
  },
  {
    id: 'lierse',
    name: 'Lierse K. U12',
    shortName: 'LIE',
    primaryColor: '#EAB308',
    secondaryColor: '#111827',
    gkColor: '#EF4444',
    rating: 79,
    style: 'Direct combinatievoetbal',
  },
  {
    id: 'beerschot',
    name: 'Beerschot VA U12',
    shortName: 'BEE',
    primaryColor: '#6D28D9',
    secondaryColor: '#FFFFFF',
    gkColor: '#FACC15',
    rating: 80,
    style: 'Antwerpse strijdlust',
  },
  {
    id: 'zulte-waregem',
    name: 'Zulte Waregem U12',
    shortName: 'ZUL',
    primaryColor: '#B91C1C',
    secondaryColor: '#16A34A',
    gkColor: '#38BDF8',
    rating: 81,
    style: 'Snelle buitenspelers',
  },
  {
    id: 'kv-kortrijk',
    name: 'KV Kortrijk U12',
    shortName: 'KVK',
    primaryColor: '#DC2626',
    secondaryColor: '#FFFFFF',
    gkColor: '#F59E0B',
    rating: 82,
    style: 'Stevige duels & counters',
  },
  // Ronde 2 (Kwartfinale) — Sterke Profclubs
  {
    id: 'stvv-cup',
    name: 'STVV U12',
    shortName: 'STV',
    primaryColor: '#FACC15',
    secondaryColor: '#1E3A8A',
    gkColor: '#EF4444',
    rating: 84,
    style: 'Limburgse derby-intensiteit',
  },
  {
    id: 'oh-leuven',
    name: 'OH Leuven U12',
    shortName: 'OHL',
    primaryColor: '#F8FAFC',
    secondaryColor: '#1E293B',
    gkColor: '#00A859',
    rating: 84,
    style: 'Snelle omschakeling',
  },
  {
    id: 'westerlo',
    name: 'KVC Westerlo U12',
    shortName: 'WES',
    primaryColor: '#EAB308',
    secondaryColor: '#1D4ED8',
    gkColor: '#EC4899',
    rating: 85,
    style: 'Verzorgde opbouw',
  },
  {
    id: 'kv-mechelen',
    name: 'KV Mechelen U12',
    shortName: 'KVM',
    primaryColor: '#DC2626',
    secondaryColor: '#FACC15',
    gkColor: '#38BDF8',
    rating: 85,
    style: 'Volle bak pressing',
  },
  // Ronde 3 (Halve Finale) — Belgische Topacademies
  {
    id: 'krc-genk-cup',
    name: 'KRC Genk U12',
    shortName: 'GNK',
    primaryColor: '#1D4ED8',
    secondaryColor: '#FFFFFF',
    gkColor: '#F97316',
    rating: 88,
    style: 'Topacademie combinatiespel',
  },
  {
    id: 'aa-gent',
    name: 'KAA Gent U12',
    shortName: 'GNT',
    primaryColor: '#2563EB',
    secondaryColor: '#FFFFFF',
    gkColor: '#FACC15',
    rating: 88,
    style: 'Buffalo balcirculatie',
  },
  {
    id: 'standard',
    name: 'Standard Luik U12',
    shortName: 'STA',
    primaryColor: '#DC2626',
    secondaryColor: '#FFFFFF',
    gkColor: '#111827',
    rating: 89,
    style: 'Explosief Vurige Stede-tempo',
  },
  {
    id: 'antwerp',
    name: 'Royal Antwerp FC U12',
    shortName: 'ANT',
    primaryColor: '#B91C1C',
    secondaryColor: '#FFFFFF',
    gkColor: '#F59E0B',
    rating: 89,
    style: 'Fysieke topformatie',
  },
  // Ronde 4 (Finale) — De Belgische Reuzen
  {
    id: 'union-sg',
    name: 'Union SG U12',
    shortName: 'USG',
    primaryColor: '#FACC15',
    secondaryColor: '#1D4ED8',
    gkColor: '#00A859',
    rating: 91,
    style: 'Brusselse winnaarsmentaliteit',
  },
  {
    id: 'club-brugge',
    name: 'Club Brugge U12',
    shortName: 'CLU',
    primaryColor: '#1D4ED8',
    secondaryColor: '#0F172A',
    gkColor: '#F97316',
    rating: 93,
    style: 'Blauw-Zwart toptempo & druk',
  },
  {
    id: 'anderlecht',
    name: 'RSC Anderlecht U12',
    shortName: 'AND',
    primaryColor: '#6D28D9',
    secondaryColor: '#FFFFFF',
    gkColor: '#FACC15',
    rating: 94,
    style: 'Neerpede topacademie · Finalebaas',
  },
];

export const ALL_OPPONENT_CLUBS: OpponentTeam[] = [
  ...LIMBURG_OPPONENTS,
  ...BELGIAN_CUP_OPPONENTS,
];

// Normalized pitch positions (x: -1 left goal to +1 right goal, z: -1 top touchline to +1 bottom touchline)
// Home attacks toward +X (right goal)
export const FORMATION_COORDS: Record<FormationId, Array<{ label: string; x: number; z: number }>> = {
  '1-2-3-2': [
    { label: 'DM', x: -0.90, z: 0.0 },
    { label: 'LV', x: -0.52, z: -0.36 },
    { label: 'RV', x: -0.52, z: 0.36 },
    { label: 'LM', x: -0.08, z: -0.52 },
    { label: 'CM', x: -0.14, z: 0.0 },
    { label: 'RM', x: -0.08, z: 0.52 },
    { label: 'LA', x: 0.42, z: -0.26 },
    { label: 'RA', x: 0.42, z: 0.26 },
  ],
  '1-3-2-2': [
    { label: 'DM', x: -0.90, z: 0.0 },
    { label: 'LV', x: -0.54, z: -0.50 },
    { label: 'CV', x: -0.60, z: 0.0 },
    { label: 'RV', x: -0.54, z: 0.50 },
    { label: 'CM', x: -0.10, z: -0.28 },
    { label: 'CM', x: -0.10, z: 0.28 },
    { label: 'LA', x: 0.44, z: -0.26 },
    { label: 'RA', x: 0.44, z: 0.26 },
  ],
  '1-2-2-3': [
    { label: 'DM', x: -0.90, z: 0.0 },
    { label: 'LV', x: -0.55, z: -0.34 },
    { label: 'RV', x: -0.55, z: 0.34 },
    { label: 'CM', x: -0.15, z: -0.28 },
    { label: 'CM', x: -0.15, z: 0.28 },
    { label: 'LB', x: 0.35, z: -0.52 },
    { label: 'SP', x: 0.48, z: 0.0 },
    { label: 'RB', x: 0.35, z: 0.52 },
  ],
  // 5v5 Zaalvoetbal (Futsal) formations
  '1-2-1': [
    { label: 'DM', x: -0.88, z: 0.0 },
    { label: 'CV', x: -0.52, z: 0.0 },
    { label: 'LM', x: -0.05, z: -0.52 },
    { label: 'RM', x: -0.05, z: 0.52 },
    { label: 'SP', x: 0.42, z: 0.0 },
  ],
  '1-2-2': [
    { label: 'DM', x: -0.88, z: 0.0 },
    { label: 'LV', x: -0.48, z: -0.38 },
    { label: 'RV', x: -0.48, z: 0.38 },
    { label: 'LA', x: 0.30, z: -0.38 },
    { label: 'RA', x: 0.30, z: 0.38 },
  ],
  '1-3-1': [
    { label: 'DM', x: -0.88, z: 0.0 },
    { label: 'LV', x: -0.46, z: -0.52 },
    { label: 'CV', x: -0.56, z: 0.0 },
    { label: 'RV', x: -0.46, z: 0.52 },
    { label: 'SP', x: 0.38, z: 0.0 },
  ],
};

export interface AssignedFormationSlot {
  profile: PlayerProfile;
  slot: { label: string; x: number; z: number };
  slotIndex: number;
  isGK: boolean;
}

const DEF_LABELS = new Set(['LV', 'CV', 'RV']);
const MID_LABELS = new Set(['LM', 'CM', 'RM']);

export function assignStartersToFormation(
  starters: PlayerProfile[],
  formation: FormationId
): AssignedFormationSlot[] {
  const coords = FORMATION_COORDS[formation] || FORMATION_COORDS['1-2-3-2'];
  if (starters.length === 0) return [];

  const result: Array<AssignedFormationSlot | null> = new Array(coords.length).fill(null);

  // Slot 0 is always Goalkeeper (never Bram)
  let gkIdx = 0;
  if (starters[0]?.id === 'bram') {
    const altGk = starters.findIndex((p, i) => i > 0 && p.role === 'DM');
    gkIdx = altGk >= 0 ? altGk : starters.length > 1 ? 1 : 0;
  }
  const gkProfile = starters[gkIdx];
  result[0] = { profile: gkProfile, slot: coords[0], slotIndex: 0, isGK: true };

  const outfielders = starters.filter((_, idx) => idx !== gkIdx);
  const defSlotIndices: number[] = [];
  const midSlotIndices: number[] = [];
  const attSlotIndices: number[] = [];
  for (let i = 1; i < coords.length; i++) {
    const lbl = coords[i].label;
    if (DEF_LABELS.has(lbl)) defSlotIndices.push(i);
    else if (MID_LABELS.has(lbl)) midSlotIndices.push(i);
    else attSlotIndices.push(i);
  }

  // Prefer placing Bram in CV if present, otherwise first available defender slot
  const remaining = [...outfielders];
  const takePlayer = (predicate: (p: PlayerProfile) => boolean): PlayerProfile | undefined => {
    const idx = remaining.findIndex(predicate);
    if (idx < 0) return undefined;
    return remaining.splice(idx, 1)[0];
  };

  const assignToSlot = (slotIndex: number, player: PlayerProfile) => {
    result[slotIndex] = {
      profile: player,
      slot: coords[slotIndex],
      slotIndex,
      isGK: false,
    };
  };

  // 1. Bram ALWAYS gets a defender slot first
  const bram = takePlayer((p) => p.id === 'bram');
  if (bram && defSlotIndices.length > 0) {
    const cvIdx = defSlotIndices.find((si) => coords[si].label === 'CV');
    const chosen = cvIdx !== undefined ? cvIdx : defSlotIndices[0];
    defSlotIndices.splice(defSlotIndices.indexOf(chosen), 1);
    assignToSlot(chosen, bram);
  }

  // 2. Fill remaining defender slots with VER players first
  for (let i = 0; i < defSlotIndices.length; ) {
    const p = takePlayer((cand) => cand.role === 'VER');
    if (!p) break;
    assignToSlot(defSlotIndices[i], p);
    defSlotIndices.splice(i, 1);
  }

  // 3. Fill midfield slots with MID players
  for (let i = 0; i < midSlotIndices.length; ) {
    const p = takePlayer((cand) => cand.role === 'MID');
    if (!p) break;
    assignToSlot(midSlotIndices[i], p);
    midSlotIndices.splice(i, 1);
  }

  // 4. Fill forward slots with AAN players
  for (let i = 0; i < attSlotIndices.length; ) {
    const p = takePlayer((cand) => cand.role === 'AAN');
    if (!p) break;
    assignToSlot(attSlotIndices[i], p);
    attSlotIndices.splice(i, 1);
  }

  // 5. Fill any remaining open slots in formation order
  for (let i = 1; i < coords.length && remaining.length > 0; i++) {
    if (!result[i]) {
      assignToSlot(i, remaining.shift()!);
    }
  }

  return result.filter((item): item is AssignedFormationSlot => item !== null);
}


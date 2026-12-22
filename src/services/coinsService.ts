import { AiDifficulty, LiveScoreboardState } from '../types/game';

const COINS_STORAGE_KEY = 'hvv_u12_coins_wallet_v1';
const DIFFICULTY_STORAGE_KEY = 'hvv_u12_ai_difficulty_v1';

export interface DifficultyConfig {
  id: AiDifficulty;
  label: string;
  shortDesc: string;
  coinMultiplier: number;
  pointsMultiplier: number;
  aiSpeedScale: number;
  aiPressScale: number;
  aiShotScale: number;
  gkSkillScale: number;
  badgeColor: string;
}

export const AI_DIFFICULTY_CONFIGS: Record<AiDifficulty, DifficultyConfig> = {
  easy: {
    id: 'easy',
    label: 'Makkelijk',
    shortDesc: 'Rustig tempo · 0,65x munten',
    coinMultiplier: 0.65,
    pointsMultiplier: 0.75,
    aiSpeedScale: 0.85,
    aiPressScale: 0.75,
    aiShotScale: 0.76,
    gkSkillScale: 0.76,
    badgeColor: '#38BDF8',
  },
  normal: {
    id: 'normal',
    label: 'Normaal',
    shortDesc: 'Echte U12 uitdaging · 1x munten',
    coinMultiplier: 1.0,
    pointsMultiplier: 1.0,
    aiSpeedScale: 1.0,
    aiPressScale: 1.0,
    aiShotScale: 1.0,
    gkSkillScale: 1.0,
    badgeColor: '#00A859',
  },
  hard: {
    id: 'hard',
    label: 'Moeilijk',
    shortDesc: 'Snelle druk & topdoelman · 1,75x munten',
    coinMultiplier: 1.75,
    pointsMultiplier: 1.35,
    aiSpeedScale: 1.13,
    aiPressScale: 1.24,
    aiShotScale: 1.22,
    gkSkillScale: 1.20,
    badgeColor: '#F4C430',
  },
};

export interface CoinsBreakdown {
  resultCoins: number;
  goalCoins: number;
  cleanSheetCoins: number;
  tournamentCoins: number;
  skillBonusCoins: number;
  multiplier: number;
  totalCoins: number;
}

export function loadSavedDifficulty(): AiDifficulty {
  try {
    const raw = localStorage.getItem(DIFFICULTY_STORAGE_KEY);
    if (raw === 'easy' || raw === 'normal' || raw === 'hard') return raw;
  } catch {
    // ignore storage errors
  }
  return 'normal';
}

export function saveDifficulty(diff: AiDifficulty): void {
  try {
    localStorage.setItem(DIFFICULTY_STORAGE_KEY, diff);
  } catch {
    // ignore storage errors
  }
}

export function loadCoinsBalance(): number {
  try {
    const raw = localStorage.getItem(COINS_STORAGE_KEY);
    const num = Number(raw || 0);
    return Number.isFinite(num) && num >= 0 ? Math.round(num) : 0;
  } catch {
    return 0;
  }
}

export function addCoinsToBalance(amount: number): number {
  const prev = loadCoinsBalance();
  const next = Math.max(0, prev + Math.max(0, Math.round(amount)));
  try {
    localStorage.setItem(COINS_STORAGE_KEY, String(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function spendCoinsFromBalance(amount: number): { ok: boolean; balance: number } {
  const cost = Math.max(0, Math.round(amount));
  const prev = loadCoinsBalance();
  if (cost <= 0) {
    return { ok: true, balance: prev };
  }
  if (prev < cost) {
    return { ok: false, balance: prev };
  }
  const next = prev - cost;
  try {
    localStorage.setItem(COINS_STORAGE_KEY, String(next));
  } catch {
    // ignore storage errors
  }
  return { ok: true, balance: next };
}

export function calculateMatchCoins(
  state: LiveScoreboardState,
  mode: 'friendly' | 'tournament',
  stage: string
): CoinsBreakdown {
  const diff: AiDifficulty = state.difficulty || 'normal';
  const cfg = AI_DIFFICULTY_CONFIGS[diff] || AI_DIFFICULTY_CONFIGS.normal;
  const won = state.homeScore > state.awayScore;
  const draw = state.homeScore === state.awayScore;
  const wonByPenalties =
    draw && state.penaltyShootout?.winner === 'home';
  const isCupWin = won || wonByPenalties;
  const resultCoins = won ? 80 : wonByPenalties ? 70 : draw ? 40 : 20;
  const goalCoins = Math.min(state.homeScore * 12, 120);
  const cleanSheetCoins = state.awayScore === 0 ? 25 : 0;

  let tournamentCoins = 0;
  if (mode === 'tournament') {
    const lowerStage = stage.toLowerCase();
    if (lowerStage.includes('bekerfinale') || lowerStage === 'finale') {
      tournamentCoins = isCupWin ? 350 : 140;
    } else if (lowerStage.includes('halve finale')) {
      tournamentCoins = isCupWin ? 140 : 65;
    } else if (lowerStage.includes('kwartfinale')) {
      tournamentCoins = isCupWin ? 85 : 40;
    } else {
      tournamentCoins = isCupWin ? 55 : 25;
    }
  }

  const skillBonusCoins = Math.max(0, Math.round(state.matchCoinsEarned || 0));

  const subtotal =
    resultCoins + goalCoins + cleanSheetCoins + tournamentCoins + skillBonusCoins;
  const totalCoins = Math.max(5, Math.round(subtotal * cfg.coinMultiplier));

  return {
    resultCoins,
    goalCoins,
    cleanSheetCoins,
    tournamentCoins,
    skillBonusCoins,
    multiplier: cfg.coinMultiplier,
    totalCoins,
  };
}

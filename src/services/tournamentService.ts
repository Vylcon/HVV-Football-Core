import { BELGIAN_CUP_OPPONENTS, HOUTHALEN_CLUB } from '../data/houthalenSquad';
import { OpponentTeam, TournamentMatch, TournamentStage, TournamentState } from '../types/game';

const TOURNAMENT_STORAGE_KEY = 'hvv_u12_beker_van_belgie_v2';
const CUPS_WON_STORAGE_KEY = 'hvv_u12_beker_trophies_v1';

export const STAGE_RECOMMENDED_OVR: Record<TournamentStage, number> = {
  r16: 80,
  quarterfinal: 85,
  semifinal: 89,
  final: 92,
};

export const STAGE_COIN_BONUS: Record<TournamentStage, number> = {
  r16: 40,
  quarterfinal: 75,
  semifinal: 125,
  final: 220,
};

export const ALL_TOURNAMENT_TEAMS: Record<
  string,
  { id: string; name: string; shortName: string; rating: number; color: string }
> = {
  [HOUTHALEN_CLUB.id]: {
    id: HOUTHALEN_CLUB.id,
    name: HOUTHALEN_CLUB.name,
    shortName: HOUTHALEN_CLUB.shortName,
    rating: 81,
    color: HOUTHALEN_CLUB.kitPrimary,
  },
  ...Object.fromEntries(
    BELGIAN_CUP_OPPONENTS.map((o) => [
      o.id,
      { id: o.id, name: o.name, shortName: o.shortName, rating: o.rating, color: o.primaryColor },
    ])
  ),
};

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function shuffled<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function loadCupsWon(): number {
  try {
    const raw = localStorage.getItem(CUPS_WON_STORAGE_KEY);
    const num = Number(raw || 0);
    return Number.isFinite(num) && num >= 0 ? Math.round(num) : 0;
  } catch {
    return 0;
  }
}

function saveCupsWon(count: number): number {
  const safe = Math.max(0, Math.round(count));
  try {
    localStorage.setItem(CUPS_WON_STORAGE_KEY, String(safe));
  } catch {
    // ignore storage errors
  }
  return safe;
}

export function createNewTournament(existingCupsWon?: number): TournamentState {
  const cupsWon = existingCupsWon !== undefined ? existingCupsWon : loadCupsWon();

  const tier1 = shuffled(['sk-beveren', 'patro-cup', 'lommel-cup', 'lierse', 'beerschot']);
  const tier2 = shuffled(['stvv-cup', 'oh-leuven', 'westerlo', 'kv-mechelen']);
  const tier3 = shuffled(['krc-genk-cup', 'aa-gent', 'standard', 'antwerp']);
  const tier4 = shuffled(['anderlecht', 'club-brugge', 'union-sg']);

  // Seeded 16-club Belgian Cup bracket so every round scales smoothly:
  // Top half (r16-1..4 -> QF1/QF2 -> SF1):
  //   r16-1: Houthalen VV vs Tier 1 (~78-79)
  //   r16-2: Tier 2 (~84-85) vs Tier 1 (~79) -> strong QF opponent
  //   r16-3: Tier 3 (~88-89) vs Tier 1 (~79) -> Belgian Top Academy in SF
  //   r16-4: Tier 3 (~88-89) vs Tier 2 (~84)
  // Bottom half (r16-5..8 -> QF3/QF4 -> SF2):
  //   Guarantees a Belgian giant (Anderlecht 94 / Club Brugge 93 / Union SG 91) on the road to the Final
  const hvvFirstOpp = tier1[0];
  const r16_2A = tier2[0];
  const r16_2B = tier1[1];
  const r16_3A = tier3[0];
  const r16_3B = tier1[2];
  const r16_4A = tier3[1];
  const r16_4B = tier2[1];

  const finalGiant1 = tier4[0]; // 91-94
  const finalGiant2 = tier4[1]; // 91-94
  const remainingMid = shuffled([
    tier1[3],
    tier1[4],
    'zulte-waregem',
    'kv-kortrijk',
    tier2[2],
    tier2[3],
    tier3[2],
    tier3[3],
  ]);

  const r16Matches: TournamentMatch[] = [
    {
      id: 'r16-1',
      roundLabel: '1/8e Finale',
      stage: 'r16',
      recommendedOvr: STAGE_RECOMMENDED_OVR.r16,
      homeTeamId: HOUTHALEN_CLUB.id,
      awayTeamId: hvvFirstOpp,
      homeScore: null,
      awayScore: null,
      played: false,
    },
    {
      id: 'r16-2',
      roundLabel: '1/8e Finale',
      stage: 'r16',
      recommendedOvr: STAGE_RECOMMENDED_OVR.r16,
      homeTeamId: r16_2A,
      awayTeamId: r16_2B,
      homeScore: null,
      awayScore: null,
      played: false,
    },
    {
      id: 'r16-3',
      roundLabel: '1/8e Finale',
      stage: 'r16',
      recommendedOvr: STAGE_RECOMMENDED_OVR.r16,
      homeTeamId: r16_3A,
      awayTeamId: r16_3B,
      homeScore: null,
      awayScore: null,
      played: false,
    },
    {
      id: 'r16-4',
      roundLabel: '1/8e Finale',
      stage: 'r16',
      recommendedOvr: STAGE_RECOMMENDED_OVR.r16,
      homeTeamId: r16_4A,
      awayTeamId: r16_4B,
      homeScore: null,
      awayScore: null,
      played: false,
    },
    {
      id: 'r16-5',
      roundLabel: '1/8e Finale',
      stage: 'r16',
      recommendedOvr: STAGE_RECOMMENDED_OVR.r16,
      homeTeamId: finalGiant1,
      awayTeamId: remainingMid[0] || 'zulte-waregem',
      homeScore: null,
      awayScore: null,
      played: false,
    },
    {
      id: 'r16-6',
      roundLabel: '1/8e Finale',
      stage: 'r16',
      recommendedOvr: STAGE_RECOMMENDED_OVR.r16,
      homeTeamId: remainingMid[1] || 'kv-kortrijk',
      awayTeamId: remainingMid[2] || 'stvv-cup',
      homeScore: null,
      awayScore: null,
      played: false,
    },
    {
      id: 'r16-7',
      roundLabel: '1/8e Finale',
      stage: 'r16',
      recommendedOvr: STAGE_RECOMMENDED_OVR.r16,
      homeTeamId: finalGiant2,
      awayTeamId: remainingMid[3] || 'lierse',
      homeScore: null,
      awayScore: null,
      played: false,
    },
    {
      id: 'r16-8',
      roundLabel: '1/8e Finale',
      stage: 'r16',
      recommendedOvr: STAGE_RECOMMENDED_OVR.r16,
      homeTeamId: remainingMid[4] || 'antwerp',
      awayTeamId: remainingMid[5] || 'westerlo',
      homeScore: null,
      awayScore: null,
      played: false,
    },
  ];

  const participantIds = r16Matches.flatMap((m) => [m.homeTeamId!, m.awayTeamId!]);

  const laterMatches: TournamentMatch[] = [
    {
      id: 'qf-1',
      roundLabel: 'Kwartfinale',
      stage: 'quarterfinal',
      recommendedOvr: STAGE_RECOMMENDED_OVR.quarterfinal,
      homeTeamId: null,
      awayTeamId: null,
      homeScore: null,
      awayScore: null,
      played: false,
    },
    {
      id: 'qf-2',
      roundLabel: 'Kwartfinale',
      stage: 'quarterfinal',
      recommendedOvr: STAGE_RECOMMENDED_OVR.quarterfinal,
      homeTeamId: null,
      awayTeamId: null,
      homeScore: null,
      awayScore: null,
      played: false,
    },
    {
      id: 'qf-3',
      roundLabel: 'Kwartfinale',
      stage: 'quarterfinal',
      recommendedOvr: STAGE_RECOMMENDED_OVR.quarterfinal,
      homeTeamId: null,
      awayTeamId: null,
      homeScore: null,
      awayScore: null,
      played: false,
    },
    {
      id: 'qf-4',
      roundLabel: 'Kwartfinale',
      stage: 'quarterfinal',
      recommendedOvr: STAGE_RECOMMENDED_OVR.quarterfinal,
      homeTeamId: null,
      awayTeamId: null,
      homeScore: null,
      awayScore: null,
      played: false,
    },
    {
      id: 'sf-1',
      roundLabel: 'Halve Finale',
      stage: 'semifinal',
      recommendedOvr: STAGE_RECOMMENDED_OVR.semifinal,
      homeTeamId: null,
      awayTeamId: null,
      homeScore: null,
      awayScore: null,
      played: false,
    },
    {
      id: 'sf-2',
      roundLabel: 'Halve Finale',
      stage: 'semifinal',
      recommendedOvr: STAGE_RECOMMENDED_OVR.semifinal,
      homeTeamId: null,
      awayTeamId: null,
      homeScore: null,
      awayScore: null,
      played: false,
    },
    {
      id: 'final',
      roundLabel: 'Bekerfinale',
      stage: 'final',
      recommendedOvr: STAGE_RECOMMENDED_OVR.final,
      homeTeamId: null,
      awayTeamId: null,
      homeScore: null,
      awayScore: null,
      played: false,
    },
  ];

  return {
    id: `beker_${Date.now()}`,
    name: 'Beker van België U12',
    season: '2026',
    participantIds,
    knockoutMatches: [...r16Matches, ...laterMatches],
    championId: null,
    eliminatedAtRound: null,
    cupsWon,
    status: 'active',
  };
}

export function loadTournamentState(): TournamentState {
  try {
    const raw = localStorage.getItem(TOURNAMENT_STORAGE_KEY);
    if (!raw) return createNewTournament();
    const parsed = JSON.parse(raw) as Partial<TournamentState>;
    if (
      !parsed ||
      !Array.isArray(parsed.knockoutMatches) ||
      !parsed.knockoutMatches.some((m) => m.stage === 'r16')
    ) {
      return createNewTournament();
    }
    return {
      id: parsed.id || `beker_${Date.now()}`,
      name: parsed.name || 'Beker van België U12',
      season: parsed.season || '2026',
      participantIds: Array.isArray(parsed.participantIds) ? parsed.participantIds : [],
      knockoutMatches: parsed.knockoutMatches,
      championId: parsed.championId || null,
      eliminatedAtRound: parsed.eliminatedAtRound || null,
      cupsWon: typeof parsed.cupsWon === 'number' ? parsed.cupsWon : loadCupsWon(),
      status:
        parsed.status === 'finished' || parsed.status === 'eliminated'
          ? parsed.status
          : 'active',
    };
  } catch {
    return createNewTournament();
  }
}

export function saveTournamentState(state: TournamentState): void {
  try {
    localStorage.setItem(TOURNAMENT_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

function simulateAiKnockoutScore(
  homeId: string,
  awayId: string
): { homeScore: number; awayScore: number; winnerId: string } {
  const hRating = ALL_TOURNAMENT_TEAMS[homeId]?.rating || 79;
  const aRating = ALL_TOURNAMENT_TEAMS[awayId]?.rating || 79;
  const diff = (hRating - aRating) / 8;
  let homeScore = Math.max(0, Math.round(1.5 + diff * 0.65 + (Math.random() * 2.0 - 0.6)));
  let awayScore = Math.max(0, Math.round(1.4 - diff * 0.65 + (Math.random() * 2.0 - 0.6)));

  if (homeScore === awayScore) {
    // Rating strongly tilts who advances in penalties / extra play
    const homeWinProb = Math.min(0.88, Math.max(0.12, 0.5 + diff * 0.25));
    if (Math.random() < homeWinProb) {
      homeScore++;
    } else {
      awayScore++;
    }
  }

  return {
    homeScore,
    awayScore,
    winnerId: homeScore > awayScore ? homeId : awayId,
  };
}

export function getOpponentForTeamId(teamId: string | null): OpponentTeam {
  return (
    BELGIAN_CUP_OPPONENTS.find((o) => o.id === teamId) ||
    pickRandom(BELGIAN_CUP_OPPONENTS)
  );
}

export function getNextHouthalenMatch(state: TournamentState): {
  match: TournamentMatch;
  opponent: OpponentTeam;
  stageLabel: string;
  recommendedOvr: number;
  prizeBonus: number;
} | null {
  if (state.status !== 'active') return null;

  const pendingKnockout = state.knockoutMatches.find(
    (m) =>
      !m.played &&
      m.homeTeamId &&
      m.awayTeamId &&
      (m.homeTeamId === HOUTHALEN_CLUB.id || m.awayTeamId === HOUTHALEN_CLUB.id)
  );

  if (!pendingKnockout) return null;

  const oppId =
    pendingKnockout.homeTeamId === HOUTHALEN_CLUB.id
      ? pendingKnockout.awayTeamId
      : pendingKnockout.homeTeamId;
  const opp = getOpponentForTeamId(oppId);
  const recommendedOvr =
    pendingKnockout.recommendedOvr ?? STAGE_RECOMMENDED_OVR[pendingKnockout.stage];

  return {
    match: pendingKnockout,
    opponent: opp,
    stageLabel: pendingKnockout.roundLabel,
    recommendedOvr,
    prizeBonus: STAGE_COIN_BONUS[pendingKnockout.stage],
  };
}

export function applyMatchResultToTournament(
  prev: TournamentState,
  matchId: string,
  houthalenGoals: number,
  opponentGoals: number,
  penaltyWinner?: 'home' | 'away' | null
): TournamentState {
  const next: TournamentState = {
    ...prev,
    knockoutMatches: prev.knockoutMatches.map((m) => ({ ...m })),
  };

  const kMatch = next.knockoutMatches.find((m) => m.id === matchId);
  let houthalenLostMatch: TournamentStage | null = null;

  if (kMatch && kMatch.homeTeamId && kMatch.awayTeamId) {
    const hIsHome = kMatch.homeTeamId === HOUTHALEN_CLUB.id;
    kMatch.homeScore = hIsHome ? houthalenGoals : opponentGoals;
    kMatch.awayScore = hIsHome ? opponentGoals : houthalenGoals;
    kMatch.played = true;
    const oppId = hIsHome ? kMatch.awayTeamId : kMatch.homeTeamId;
    if (houthalenGoals > opponentGoals) {
      kMatch.winnerId = HOUTHALEN_CLUB.id;
    } else if (opponentGoals > houthalenGoals) {
      kMatch.winnerId = oppId;
    } else {
      kMatch.winnerId = penaltyWinner === 'away' ? oppId : HOUTHALEN_CLUB.id;
    }
    if (kMatch.winnerId !== HOUTHALEN_CLUB.id) {
      houthalenLostMatch = kMatch.stage;
    }
  }

  const simulateStage = (stage: TournamentStage) => {
    for (const m of next.knockoutMatches) {
      if (
        m.stage === stage &&
        !m.played &&
        m.homeTeamId &&
        m.awayTeamId &&
        m.homeTeamId !== HOUTHALEN_CLUB.id &&
        m.awayTeamId !== HOUTHALEN_CLUB.id
      ) {
        const sim = simulateAiKnockoutScore(m.homeTeamId, m.awayTeamId);
        m.homeScore = sim.homeScore;
        m.awayScore = sim.awayScore;
        m.played = true;
        m.winnerId = sim.winnerId;
      }
    }
  };

  const r16s = next.knockoutMatches.filter((m) => m.stage === 'r16');
  if (r16s.every((m) => m.homeTeamId && m.awayTeamId)) {
    simulateStage('r16');
    if (r16s.every((m) => m.played)) {
      const qfs = next.knockoutMatches.filter((m) => m.stage === 'quarterfinal');
      for (let i = 0; i < 4; i++) {
        if (qfs[i] && !qfs[i].homeTeamId) {
          qfs[i].homeTeamId = r16s[i * 2]?.winnerId || null;
          qfs[i].awayTeamId = r16s[i * 2 + 1]?.winnerId || null;
        }
      }
    }
  }

  const qfs = next.knockoutMatches.filter((m) => m.stage === 'quarterfinal');
  if (qfs.every((m) => m.homeTeamId && m.awayTeamId)) {
    simulateStage('quarterfinal');
    if (qfs.every((m) => m.played)) {
      const sfs = next.knockoutMatches.filter((m) => m.stage === 'semifinal');
      for (let i = 0; i < 2; i++) {
        if (sfs[i] && !sfs[i].homeTeamId) {
          sfs[i].homeTeamId = qfs[i * 2]?.winnerId || null;
          sfs[i].awayTeamId = qfs[i * 2 + 1]?.winnerId || null;
        }
      }
    }
  }

  const sfs = next.knockoutMatches.filter((m) => m.stage === 'semifinal');
  if (sfs.every((m) => m.homeTeamId && m.awayTeamId)) {
    simulateStage('semifinal');
    if (sfs.every((m) => m.played)) {
      const finalMatch = next.knockoutMatches.find((m) => m.id === 'final');
      if (finalMatch && !finalMatch.homeTeamId) {
        finalMatch.homeTeamId = sfs[0]?.winnerId || null;
        finalMatch.awayTeamId = sfs[1]?.winnerId || null;
      }
    }
  }

  const finalMatch = next.knockoutMatches.find((m) => m.id === 'final');
  if (finalMatch && finalMatch.homeTeamId && finalMatch.awayTeamId) {
    simulateStage('final');
    if (finalMatch.played) {
      next.championId = finalMatch.winnerId || null;
      if (finalMatch.winnerId === HOUTHALEN_CLUB.id) {
        next.status = 'finished';
        next.eliminatedAtRound = null;
        if (prev.status !== 'finished') {
          next.cupsWon = saveCupsWon((prev.cupsWon || 0) + 1);
        }
      } else {
        next.status = 'eliminated';
        next.eliminatedAtRound = houthalenLostMatch || prev.eliminatedAtRound || 'final';
      }
    }
  }

  if (houthalenLostMatch && next.status === 'active') {
    // Auto-complete the remaining AI bracket cleanly so the Belgian Cup crowns a winner
    simulateStage('quarterfinal');
    if (qfs.every((m) => m.played)) {
      for (let i = 0; i < 2; i++) {
        if (sfs[i] && !sfs[i].homeTeamId) {
          sfs[i].homeTeamId = qfs[i * 2]?.winnerId || null;
          sfs[i].awayTeamId = qfs[i * 2 + 1]?.winnerId || null;
        }
      }
    }
    simulateStage('semifinal');
    if (sfs.every((m) => m.played) && finalMatch && !finalMatch.homeTeamId) {
      finalMatch.homeTeamId = sfs[0]?.winnerId || null;
      finalMatch.awayTeamId = sfs[1]?.winnerId || null;
    }
    simulateStage('final');
    if (finalMatch && finalMatch.played) {
      next.championId = finalMatch.winnerId || null;
    }
    next.status = 'eliminated';
    next.eliminatedAtRound = houthalenLostMatch;
  }

  saveTournamentState(next);
  return next;
}

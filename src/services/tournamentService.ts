import { HOUTHALEN_CLUB, LIMBURG_OPPONENTS } from '../data/houthalenSquad';
import { GroupStandingRow, OpponentTeam, TournamentMatch, TournamentState } from '../types/game';

const TOURNAMENT_STORAGE_KEY = 'hvv_u12_limburg_cup_v1';

export const ALL_TOURNAMENT_TEAMS: Record<string, { id: string; name: string; shortName: string; rating: number; color: string }> = {
  [HOUTHALEN_CLUB.id]: {
    id: HOUTHALEN_CLUB.id,
    name: HOUTHALEN_CLUB.name,
    shortName: HOUTHALEN_CLUB.shortName,
    rating: 81,
    color: HOUTHALEN_CLUB.kitPrimary,
  },
  ...Object.fromEntries(
    LIMBURG_OPPONENTS.map((o) => [
      o.id,
      { id: o.id, name: o.name, shortName: o.shortName, rating: o.rating, color: o.primaryColor },
    ])
  ),
};

export function createNewTournament(): TournamentState {
  const groupAIds = ['houthalen-vv', 'krc-genk', 'lommel', 'bocholt'];
  const groupBIds = ['stvv', 'patro-eisden', 'sporting-hasselt', 'pelt'];

  const makeGroupRoundRobin = (ids: string[], groupId: 'A' | 'B'): TournamentMatch[] => {
    const pairs: Array<[number, number, string]> = [
      [0, 1, 'Speeldag 1'],
      [2, 3, 'Speeldag 1'],
      [0, 2, 'Speeldag 2'],
      [1, 3, 'Speeldag 2'],
      [0, 3, 'Speeldag 3'],
      [1, 2, 'Speeldag 3'],
    ];
    return pairs.map(([a, b, roundLabel], idx) => ({
      id: `grp-${groupId}-${idx}`,
      roundLabel,
      groupId,
      stage: 'group',
      homeTeamId: ids[a],
      awayTeamId: ids[b],
      homeScore: null,
      awayScore: null,
      played: false,
    }));
  };

  const knockoutMatches: TournamentMatch[] = [
    { id: 'qf-1', roundLabel: 'Kwartfinale 1', stage: 'quarterfinal', homeTeamId: null, awayTeamId: null, homeScore: null, awayScore: null, played: false },
    { id: 'qf-2', roundLabel: 'Kwartfinale 2', stage: 'quarterfinal', homeTeamId: null, awayTeamId: null, homeScore: null, awayScore: null, played: false },
    { id: 'qf-3', roundLabel: 'Kwartfinale 3', stage: 'quarterfinal', homeTeamId: null, awayTeamId: null, homeScore: null, awayScore: null, played: false },
    { id: 'qf-4', roundLabel: 'Kwartfinale 4', stage: 'quarterfinal', homeTeamId: null, awayTeamId: null, homeScore: null, awayScore: null, played: false },
    { id: 'sf-1', roundLabel: 'Halve Finale 1', stage: 'semifinal', homeTeamId: null, awayTeamId: null, homeScore: null, awayScore: null, played: false },
    { id: 'sf-2', roundLabel: 'Halve Finale 2', stage: 'semifinal', homeTeamId: null, awayTeamId: null, homeScore: null, awayScore: null, played: false },
    { id: 'final', roundLabel: 'Limburg Cup Finale', stage: 'final', homeTeamId: null, awayTeamId: null, homeScore: null, awayScore: null, played: false },
  ];

  return {
    id: `cup_${Date.now()}`,
    name: 'Limburg U12 Cup',
    season: '2026',
    groupAIds,
    groupBIds,
    groupMatches: [
      ...makeGroupRoundRobin(groupAIds, 'A'),
      ...makeGroupRoundRobin(groupBIds, 'B'),
    ],
    knockoutMatches,
    championId: null,
    status: 'active',
  };
}

export function loadTournamentState(): TournamentState {
  try {
    const raw = localStorage.getItem(TOURNAMENT_STORAGE_KEY);
    if (!raw) return createNewTournament();
    const parsed = JSON.parse(raw) as TournamentState;
    if (!parsed || !Array.isArray(parsed.groupMatches)) return createNewTournament();
    return parsed;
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

export function computeGroupStandings(
  groupIds: string[],
  matches: TournamentMatch[],
  groupId: 'A' | 'B'
): GroupStandingRow[] {
  const rows: Record<string, GroupStandingRow> = {};
  for (const id of groupIds) {
    const team = ALL_TOURNAMENT_TEAMS[id];
    rows[id] = {
      teamId: id,
      teamName: team?.name || id,
      shortName: team?.shortName || id.slice(0, 3).toUpperCase(),
      played: 0,
      won: 0,
      drawn: 0,
      lost: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      points: 0,
    };
  }

  for (const m of matches) {
    if (m.groupId !== groupId || !m.played || m.homeScore === null || m.awayScore === null) continue;
    if (!m.homeTeamId || !m.awayTeamId) continue;
    const h = rows[m.homeTeamId];
    const a = rows[m.awayTeamId];
    if (!h || !a) continue;

    h.played++;
    a.played++;
    h.goalsFor += m.homeScore;
    h.goalsAgainst += m.awayScore;
    a.goalsFor += m.awayScore;
    a.goalsAgainst += m.homeScore;

    if (m.homeScore > m.awayScore) {
      h.won++;
      h.points += 3;
      a.lost++;
    } else if (m.homeScore < m.awayScore) {
      a.won++;
      a.points += 3;
      h.lost++;
    } else {
      h.drawn++;
      a.drawn++;
      h.points += 1;
      a.points += 1;
    }
  }

  return Object.values(rows).sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    const gdA = a.goalsFor - a.goalsAgainst;
    const gdB = b.goalsFor - b.goalsAgainst;
    if (gdB !== gdA) return gdB - gdA;
    if (b.goalsFor !== a.goalsFor) return b.goalsFor - a.goalsFor;
    return a.teamName.localeCompare(b.teamName);
  });
}

function simulateAiScore(homeId: string, awayId: string, allowDraw: boolean): { homeScore: number; awayScore: number } {
  const hRating = ALL_TOURNAMENT_TEAMS[homeId]?.rating || 76;
  const aRating = ALL_TOURNAMENT_TEAMS[awayId]?.rating || 76;
  const diff = (hRating - aRating) / 10;
  let homeScore = Math.max(0, Math.round(1.4 + diff * 0.4 + (Math.random() * 2.4 - 0.6)));
  let awayScore = Math.max(0, Math.round(1.3 - diff * 0.4 + (Math.random() * 2.4 - 0.6)));
  if (!allowDraw && homeScore === awayScore) {
    if (Math.random() + diff * 0.1 >= 0.5) homeScore++;
    else awayScore++;
  }
  return { homeScore, awayScore };
}

export function getNextHouthalenMatch(state: TournamentState): {
  match: TournamentMatch;
  opponent: OpponentTeam;
  stageLabel: string;
} | null {
  if (state.status === 'finished') return null;

  const pendingGroup = state.groupMatches.find(
    (m) => !m.played && (m.homeTeamId === HOUTHALEN_CLUB.id || m.awayTeamId === HOUTHALEN_CLUB.id)
  );
  if (pendingGroup) {
    const oppId = pendingGroup.homeTeamId === HOUTHALEN_CLUB.id ? pendingGroup.awayTeamId : pendingGroup.homeTeamId;
    const opp = LIMBURG_OPPONENTS.find((o) => o.id === oppId) || LIMBURG_OPPONENTS[0];
    return {
      match: pendingGroup,
      opponent: opp,
      stageLabel: `Poule ${pendingGroup.groupId} · ${pendingGroup.roundLabel}`,
    };
  }

  const pendingKnockout = state.knockoutMatches.find(
    (m) => !m.played && m.homeTeamId && m.awayTeamId && (m.homeTeamId === HOUTHALEN_CLUB.id || m.awayTeamId === HOUTHALEN_CLUB.id)
  );
  if (pendingKnockout) {
    const oppId = pendingKnockout.homeTeamId === HOUTHALEN_CLUB.id ? pendingKnockout.awayTeamId : pendingKnockout.homeTeamId;
    const opp = LIMBURG_OPPONENTS.find((o) => o.id === oppId) || LIMBURG_OPPONENTS[0];
    return {
      match: pendingKnockout,
      opponent: opp,
      stageLabel: pendingKnockout.roundLabel,
    };
  }

  return null;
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
    groupMatches: prev.groupMatches.map((m) => ({ ...m })),
    knockoutMatches: prev.knockoutMatches.map((m) => ({ ...m })),
  };

  // Update the played user match
  const gMatch = next.groupMatches.find((m) => m.id === matchId);
  if (gMatch) {
    const hIsHome = gMatch.homeTeamId === HOUTHALEN_CLUB.id;
    gMatch.homeScore = hIsHome ? houthalenGoals : opponentGoals;
    gMatch.awayScore = hIsHome ? opponentGoals : houthalenGoals;
    gMatch.played = true;

    // Simulate all AI matches from the same roundLabel
    for (const m of next.groupMatches) {
      if (!m.played && m.roundLabel === gMatch.roundLabel && m.homeTeamId && m.awayTeamId) {
        if (m.homeTeamId !== HOUTHALEN_CLUB.id && m.awayTeamId !== HOUTHALEN_CLUB.id) {
          const sim = simulateAiScore(m.homeTeamId, m.awayTeamId, true);
          m.homeScore = sim.homeScore;
          m.awayScore = sim.awayScore;
          m.played = true;
        }
      }
    }

    // If all group matches are played, populate Quarterfinals!
    const allGroupDone = next.groupMatches.every((m) => m.played);
    if (allGroupDone && !next.knockoutMatches[0].homeTeamId) {
      const standA = computeGroupStandings(next.groupAIds, next.groupMatches, 'A');
      const standB = computeGroupStandings(next.groupBIds, next.groupMatches, 'B');
      next.knockoutMatches[0].homeTeamId = standA[0].teamId;
      next.knockoutMatches[0].awayTeamId = standB[3].teamId;
      next.knockoutMatches[1].homeTeamId = standB[1].teamId;
      next.knockoutMatches[1].awayTeamId = standA[2].teamId;
      next.knockoutMatches[2].homeTeamId = standB[0].teamId;
      next.knockoutMatches[2].awayTeamId = standA[3].teamId;
      next.knockoutMatches[3].homeTeamId = standA[1].teamId;
      next.knockoutMatches[3].awayTeamId = standB[2].teamId;
    }
  }

  const kMatch = next.knockoutMatches.find((m) => m.id === matchId);
  if (kMatch && kMatch.homeTeamId && kMatch.awayTeamId) {
    const hIsHome = kMatch.homeTeamId === HOUTHALEN_CLUB.id;
    const hGoals = houthalenGoals;
    const oGoals = opponentGoals;
    kMatch.homeScore = hIsHome ? hGoals : oGoals;
    kMatch.awayScore = hIsHome ? oGoals : hGoals;
    kMatch.played = true;
    const oppId = hIsHome ? kMatch.awayTeamId : kMatch.homeTeamId;
    if (hGoals > oGoals) {
      kMatch.winnerId = HOUTHALEN_CLUB.id;
    } else if (oGoals > hGoals) {
      kMatch.winnerId = oppId;
    } else {
      kMatch.winnerId = penaltyWinner === 'away' ? oppId : HOUTHALEN_CLUB.id;
    }
  }

  // Simulate any other unplayed knockout matches in the same stage
  const simulateStage = (stage: 'quarterfinal' | 'semifinal' | 'final') => {
    for (const m of next.knockoutMatches) {
      if (
        m.stage === stage &&
        !m.played &&
        m.homeTeamId &&
        m.awayTeamId &&
        m.homeTeamId !== HOUTHALEN_CLUB.id &&
        m.awayTeamId !== HOUTHALEN_CLUB.id
      ) {
        const sim = simulateAiScore(m.homeTeamId, m.awayTeamId, false);
        m.homeScore = sim.homeScore;
        m.awayScore = sim.awayScore;
        m.played = true;
        m.winnerId = sim.homeScore > sim.awayScore ? m.homeTeamId : m.awayTeamId;
      }
    }
  };

  const qfs = next.knockoutMatches.filter((m) => m.stage === 'quarterfinal');
  if (qfs.every((m) => m.homeTeamId && m.awayTeamId)) {
    simulateStage('quarterfinal');
    if (qfs.every((m) => m.played)) {
      const sf1 = next.knockoutMatches.find((m) => m.id === 'sf-1')!;
      const sf2 = next.knockoutMatches.find((m) => m.id === 'sf-2')!;
      if (!sf1.homeTeamId) {
        sf1.homeTeamId = qfs[0].winnerId || null;
        sf1.awayTeamId = qfs[1].winnerId || null;
      }
      if (!sf2.homeTeamId) {
        sf2.homeTeamId = qfs[2].winnerId || null;
        sf2.awayTeamId = qfs[3].winnerId || null;
      }
    }
  }

  const sfs = next.knockoutMatches.filter((m) => m.stage === 'semifinal');
  if (sfs.every((m) => m.homeTeamId && m.awayTeamId)) {
    simulateStage('semifinal');
    if (sfs.every((m) => m.played)) {
      const finalMatch = next.knockoutMatches.find((m) => m.id === 'final')!;
      if (!finalMatch.homeTeamId) {
        finalMatch.homeTeamId = sfs[0].winnerId || null;
        finalMatch.awayTeamId = sfs[1].winnerId || null;
      }
    }
  }

  const finalMatch = next.knockoutMatches.find((m) => m.id === 'final')!;
  if (finalMatch.homeTeamId && finalMatch.awayTeamId) {
    simulateStage('final');
    if (finalMatch.played) {
      next.championId = finalMatch.winnerId || null;
      next.status = 'finished';
    }
  }

  // If Houthalen VV was eliminated in QF or SF, auto-complete remaining AI rounds so bracket finishes cleanly
  const hvvEliminatedInQf =
    qfs.every((m) => m.played) &&
    !sfs.some((m) => m.homeTeamId === HOUTHALEN_CLUB.id || m.awayTeamId === HOUTHALEN_CLUB.id);
  const hvvEliminatedInSf =
    sfs.every((m) => m.played) &&
    finalMatch.homeTeamId !== HOUTHALEN_CLUB.id &&
    finalMatch.awayTeamId !== HOUTHALEN_CLUB.id;

  if ((hvvEliminatedInQf || hvvEliminatedInSf) && next.status !== 'finished') {
    simulateStage('semifinal');
    if (sfs.every((m) => m.played) && !finalMatch.homeTeamId) {
      finalMatch.homeTeamId = sfs[0].winnerId || null;
      finalMatch.awayTeamId = sfs[1].winnerId || null;
    }
    simulateStage('final');
    if (finalMatch.played) {
      next.championId = finalMatch.winnerId || null;
      next.status = 'finished';
    }
  }

  saveTournamentState(next);
  return next;
}

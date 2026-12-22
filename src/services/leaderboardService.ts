import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { signInWithPopup } from 'firebase/auth';
import { HOUTHALEN_U12_SQUAD } from '../data/houthalenSquad';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase';
import { clearLocalChallengesCache } from './challengeService';
import {
  CaptainLeaderboardStat,
  FormationId,
  LeaderboardEntry,
  LiveScoreboardState,
  PlayerSeasonStat,
} from '../types/game';

const LOCAL_ENTRIES_KEY = 'hvv_u12_leaderboard_entries_v1';
const LOCAL_PLAYER_STATS_KEY = 'hvv_u12_player_stats_v1';
const LOCAL_CAPTAIN_BOARD_KEY = 'hvv_u12_captain_board_v1';
const LOCAL_DEVICE_ID_KEY = 'hvv_u12_device_id_v1';

function isPermissionError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const msg = error.message.toLowerCase();
  return msg.includes('permission') || msg.includes('insufficient');
}

function getActorUid(): string {
  if (auth.currentUser?.uid && /^[a-zA-Z0-9_-]+$/.test(auth.currentUser.uid)) {
    return auth.currentUser.uid;
  }
  try {
    const existing = localStorage.getItem(LOCAL_DEVICE_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{4,64}$/.test(existing)) {
      return existing;
    }
    const created = `guest_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(LOCAL_DEVICE_ID_KEY, created);
    return created;
  } catch {
    return 'guest_device';
  }
}

export function getLocalLeaderboardEntries(): LeaderboardEntry[] {
  try {
    const raw = localStorage.getItem(LOCAL_ENTRIES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as LeaderboardEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function setLocalLeaderboardEntries(entries: LeaderboardEntry[]) {
  try {
    localStorage.setItem(LOCAL_ENTRIES_KEY, JSON.stringify(entries.slice(0, 60)));
  } catch {
    // ignore storage quota errors
  }
}

export function getLocalCaptainLeaderboard(): CaptainLeaderboardStat[] {
  try {
    const raw = localStorage.getItem(LOCAL_CAPTAIN_BOARD_KEY);
    const map = new Map<string, CaptainLeaderboardStat>();
    if (raw) {
      const parsed = JSON.parse(raw) as CaptainLeaderboardStat[];
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          map.set(item.playerId, item);
        }
      }
    }
    return HOUTHALEN_U12_SQUAD.map((p) => {
      return (
        map.get(p.id) || {
          playerId: p.id,
          playerName: p.name,
          teamCode: 'HVV_U12',
          captainPoints: 0,
          bestMatchPoints: 0,
          captainMatches: 0,
          captainWins: 0,
          captainDraws: 0,
          goalsScored: 0,
          goalsConceded: 0,
          cleanSheets: 0,
          lastOpponent: '-',
        }
      );
    });
  } catch {
    return HOUTHALEN_U12_SQUAD.map((p) => ({
      playerId: p.id,
      playerName: p.name,
      teamCode: 'HVV_U12',
      captainPoints: 0,
      bestMatchPoints: 0,
      captainMatches: 0,
      captainWins: 0,
      captainDraws: 0,
      goalsScored: 0,
      goalsConceded: 0,
      cleanSheets: 0,
      lastOpponent: '-',
    }));
  }
}

function setLocalCaptainLeaderboard(stats: CaptainLeaderboardStat[]) {
  try {
    localStorage.setItem(LOCAL_CAPTAIN_BOARD_KEY, JSON.stringify(stats));
  } catch {
    // ignore storage quota errors
  }
}

export function getLocalPlayerSeasonStats(): PlayerSeasonStat[] {
  try {
    const raw = localStorage.getItem(LOCAL_PLAYER_STATS_KEY);
    const map = new Map<string, PlayerSeasonStat>();
    if (raw) {
      const parsed = JSON.parse(raw) as PlayerSeasonStat[];
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          map.set(item.playerId, item);
        }
      }
    }
    return HOUTHALEN_U12_SQUAD.map((p) => {
      return (
        map.get(p.id) || {
          playerId: p.id,
          playerName: p.name,
          teamCode: 'HVV_U12',
          goals: 0,
          assists: 0,
          matchesPlayed: 0,
          wins: 0,
          cleanSheets: 0,
          captainAppearances: 0,
          mvpAwards: 0,
          mvpPoints: 0,
        }
      );
    });
  } catch {
    return HOUTHALEN_U12_SQUAD.map((p) => ({
      playerId: p.id,
      playerName: p.name,
      teamCode: 'HVV_U12',
      goals: 0,
      assists: 0,
      matchesPlayed: 0,
      wins: 0,
      cleanSheets: 0,
      captainAppearances: 0,
      mvpAwards: 0,
      mvpPoints: 0,
    }));
  }
}

function setLocalPlayerSeasonStats(stats: PlayerSeasonStat[]) {
  try {
    localStorage.setItem(LOCAL_PLAYER_STATS_KEY, JSON.stringify(stats));
  } catch {
    // ignore storage quota errors
  }
}

export async function fetchLeaderboardEntries(): Promise<LeaderboardEntry[]> {
  const path = 'leaderboardEntries';
  const local = getLocalLeaderboardEntries();
  try {
    const q = query(
      collection(db, path),
      where('isPublic', '==', true),
      limit(200)
    );
    const snap = await getDocs(q);
    const cloud: LeaderboardEntry[] = snap.docs.map((d) => {
      const data = d.data();
      const createdAtMs =
        data.createdAt instanceof Timestamp
          ? data.createdAt.toMillis()
          : Date.now();
      return {
        id: d.id,
        authorUid: String(data.authorUid || ''),
        displayName: String(data.displayName || 'HVV Speler'),
        captainId: String(data.captainId || 'elijah'),
        captainName: String(data.captainName || 'Elijah'),
        opponentName: String(data.opponentName || 'Tegenstander'),
        homeScore: Number(data.homeScore || 0),
        awayScore: Number(data.awayScore || 0),
        matchDurationSeconds: Number(data.matchDurationSeconds || 180),
        mode: data.mode === 'tournament' ? 'tournament' : 'friendly',
        tournamentStage: String(data.tournamentStage || 'Vriendschappelijk'),
        mvpPlayerName: String(data.mvpPlayerName || 'Elijah'),
        pointsEarned: Number(data.pointsEarned || 0),
        possessionPct: Number(data.possessionPct || 50),
        shots: Number(data.shots || 0),
        passesCompleted: Number(data.passesCompleted || 0),
        isPublic: true,
        createdAtMs,
        pendingSync: false,
      };
    });

    const cloudIds = new Set(cloud.map((c) => c.id));
    const unsyncedLocal = local.filter((l) => l.pendingSync && !cloudIds.has(l.id));
    const merged = [...cloud, ...unsyncedLocal].sort(
      (a, b) => b.createdAtMs - a.createdAtMs || b.pointsEarned - a.pointsEarned
    );
    // Sync local cache to cloud truth so resets clear stale local history
    if (unsyncedLocal.length === 0) {
      setLocalLeaderboardEntries(merged);
    }
    return merged;
  } catch (error) {
    if (isPermissionError(error)) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
    return local.sort((a, b) => b.createdAtMs - a.createdAtMs || b.pointsEarned - a.pointsEarned);
  }
}

export async function fetchCaptainLeaderboard(): Promise<CaptainLeaderboardStat[]> {
  const path = 'captainLeaderboard';
  const local = getLocalCaptainLeaderboard();
  try {
    const q = query(
      collection(db, path),
      where('teamCode', '==', 'HVV_U12'),
      limit(20)
    );
    const hasPendingLocal = getLocalLeaderboardEntries().some((e) => e.pendingSync);
    const snap = await getDocs(q);
    if (snap.empty) {
      if (!hasPendingLocal) {
        const zeroed = createZeroCaptainLeaderboard();
        setLocalCaptainLeaderboard(zeroed);
        return zeroed;
      }
      return local;
    }
    const cloudMap = new Map<string, CaptainLeaderboardStat>();
    for (const d of snap.docs) {
      const data = d.data();
      cloudMap.set(d.id, {
        playerId: String(data.playerId || d.id),
        playerName: String(data.playerName || d.id),
        teamCode: 'HVV_U12',
        captainPoints: Number(data.captainPoints || 0),
        bestMatchPoints: Number(data.bestMatchPoints || 0),
        captainMatches: Number(data.captainMatches || 0),
        captainWins: Number(data.captainWins || 0),
        captainDraws: Number(data.captainDraws || 0),
        goalsScored: Number(data.goalsScored || 0),
        goalsConceded: Number(data.goalsConceded || 0),
        cleanSheets: Number(data.cleanSheets || 0),
        lastOpponent: String(data.lastOpponent || '-'),
      });
    }
    const result: CaptainLeaderboardStat[] = HOUTHALEN_U12_SQUAD.map((p) => {
      const c = cloudMap.get(p.id);
      const l = local.find((x) => x.playerId === p.id);
      if (hasPendingLocal && c && l) {
        return {
          ...c,
          captainPoints: Math.max(c.captainPoints, l.captainPoints),
          bestMatchPoints: Math.max(c.bestMatchPoints, l.bestMatchPoints),
          captainMatches: Math.max(c.captainMatches, l.captainMatches),
          captainWins: Math.max(c.captainWins, l.captainWins),
          captainDraws: Math.max(c.captainDraws, l.captainDraws),
          goalsScored: Math.max(c.goalsScored, l.goalsScored),
          goalsConceded: Math.max(c.goalsConceded, l.goalsConceded),
          cleanSheets: Math.max(c.cleanSheets, l.cleanSheets),
          lastOpponent: c.captainMatches >= l.captainMatches ? c.lastOpponent : l.lastOpponent,
        };
      }
      return (
        c || {
          playerId: p.id,
          playerName: p.name,
          teamCode: 'HVV_U12' as const,
          captainPoints: 0,
          bestMatchPoints: 0,
          captainMatches: 0,
          captainWins: 0,
          captainDraws: 0,
          goalsScored: 0,
          goalsConceded: 0,
          cleanSheets: 0,
          lastOpponent: '-',
        }
      );
    });
    if (!hasPendingLocal) {
      setLocalCaptainLeaderboard(result);
    }
    return result;
  } catch (error) {
    if (isPermissionError(error)) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
    return local;
  }
}

export async function fetchPlayerSeasonStats(): Promise<PlayerSeasonStat[]> {
  const path = 'playerSeasonStats';
  const local = getLocalPlayerSeasonStats();
  try {
    const q = query(
      collection(db, path),
      where('teamCode', '==', 'HVV_U12'),
      limit(20)
    );
    const hasPendingLocal = getLocalLeaderboardEntries().some((e) => e.pendingSync);
    const snap = await getDocs(q);
    if (snap.empty) {
      if (!hasPendingLocal) {
        const zeroed = createZeroPlayerSeasonStats();
        setLocalPlayerSeasonStats(zeroed);
        return zeroed;
      }
      return local;
    }
    const cloudMap = new Map<string, PlayerSeasonStat>();
    for (const d of snap.docs) {
      const data = d.data();
      cloudMap.set(d.id, {
        playerId: String(data.playerId || d.id),
        playerName: String(data.playerName || d.id),
        teamCode: 'HVV_U12',
        goals: Number(data.goals || 0),
        assists: Number(data.assists || 0),
        matchesPlayed: Number(data.matchesPlayed || 0),
        wins: Number(data.wins || 0),
        cleanSheets: Number(data.cleanSheets || 0),
        captainAppearances: Number(data.captainAppearances || 0),
        mvpAwards: Number(data.mvpAwards || 0),
        mvpPoints: Number(data.mvpPoints || 0),
      });
    }
    const result: PlayerSeasonStat[] = HOUTHALEN_U12_SQUAD.map((p) => {
      const c = cloudMap.get(p.id);
      const l = local.find((x) => x.playerId === p.id);
      if (hasPendingLocal && c && l) {
        return {
          ...c,
          goals: Math.max(c.goals, l.goals),
          assists: Math.max(c.assists, l.assists),
          matchesPlayed: Math.max(c.matchesPlayed, l.matchesPlayed),
          wins: Math.max(c.wins, l.wins),
          cleanSheets: Math.max(c.cleanSheets, l.cleanSheets),
          captainAppearances: Math.max(c.captainAppearances, l.captainAppearances),
          mvpAwards: Math.max(c.mvpAwards, l.mvpAwards),
          mvpPoints: Math.max(c.mvpPoints, l.mvpPoints),
        };
      }
      return (
        c || {
          playerId: p.id,
          playerName: p.name,
          teamCode: 'HVV_U12' as const,
          goals: 0,
          assists: 0,
          matchesPlayed: 0,
          wins: 0,
          cleanSheets: 0,
          captainAppearances: 0,
          mvpAwards: 0,
          mvpPoints: 0,
        }
      );
    });
    if (!hasPendingLocal) {
      setLocalPlayerSeasonStats(result);
    }
    return result;
  } catch (error) {
    if (isPermissionError(error)) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
    return local;
  }
}

export function reconcileCaptainLeaderboardWithEntries(
  captains: CaptainLeaderboardStat[],
  entries: LeaderboardEntry[]
): CaptainLeaderboardStat[] {
  if (entries.length === 0) return captains;
  const sortedEntries = [...entries].sort(
    (a, b) => b.createdAtMs - a.createdAtMs || b.pointsEarned - a.pointsEarned
  );

  const aggMap = new Map<
    string,
    {
      captainPoints: number;
      bestMatchPoints: number;
      captainMatches: number;
      captainWins: number;
      captainDraws: number;
      goalsScored: number;
      goalsConceded: number;
      cleanSheets: number;
      lastOpponent: string;
    }
  >();

  for (const e of sortedEntries) {
    const id = e.captainId;
    if (!id) continue;
    const won = e.homeScore > e.awayScore ? 1 : 0;
    const draw = e.homeScore === e.awayScore ? 1 : 0;
    const cs = e.awayScore === 0 ? 1 : 0;
    const prev = aggMap.get(id);
    if (!prev) {
      aggMap.set(id, {
        captainPoints: e.pointsEarned,
        bestMatchPoints: e.pointsEarned,
        captainMatches: 1,
        captainWins: won,
        captainDraws: draw,
        goalsScored: e.homeScore,
        goalsConceded: e.awayScore,
        cleanSheets: cs,
        lastOpponent: e.opponentName || '-',
      });
    } else {
      prev.captainPoints += e.pointsEarned;
      prev.bestMatchPoints = Math.max(prev.bestMatchPoints, e.pointsEarned);
      prev.captainMatches += 1;
      prev.captainWins += won;
      prev.captainDraws += draw;
      prev.goalsScored += e.homeScore;
      prev.goalsConceded += e.awayScore;
      prev.cleanSheets += cs;
    }
  }

  return captains.map((cap) => {
    const agg = aggMap.get(cap.playerId);
    if (!agg) return cap;
    return {
      ...cap,
      captainPoints: Math.max(cap.captainPoints, agg.captainPoints),
      bestMatchPoints: Math.max(cap.bestMatchPoints, agg.bestMatchPoints),
      captainMatches: Math.max(cap.captainMatches, agg.captainMatches),
      captainWins: Math.max(cap.captainWins, agg.captainWins),
      captainDraws: Math.max(cap.captainDraws, agg.captainDraws),
      goalsScored: Math.max(cap.goalsScored, agg.goalsScored),
      goalsConceded: Math.max(cap.goalsConceded, agg.goalsConceded),
      cleanSheets: Math.max(cap.cleanSheets, agg.cleanSheets),
      lastOpponent:
        cap.captainMatches > agg.captainMatches && cap.lastOpponent !== '-'
          ? cap.lastOpponent
          : agg.lastOpponent,
    };
  });
}

export function reconcilePlayerStatsWithEntries(
  stats: PlayerSeasonStat[],
  entries: LeaderboardEntry[]
): PlayerSeasonStat[] {
  if (entries.length === 0) return stats;
  const capMap = new Map<string, { matches: number; wins: number; cleanSheets: number }>();
  const mvpMap = new Map<string, { count: number; wins: number; cleanSheets: number }>();

  for (const e of entries) {
    const won = e.homeScore > e.awayScore ? 1 : 0;
    const cs = e.awayScore === 0 ? 1 : 0;

    if (e.captainId) {
      const c = capMap.get(e.captainId) || { matches: 0, wins: 0, cleanSheets: 0 };
      c.matches += 1;
      c.wins += won;
      c.cleanSheets += cs;
      capMap.set(e.captainId, c);
    }

    const mvpKey = e.mvpPlayerName.trim().toLowerCase();
    if (mvpKey) {
      const m = mvpMap.get(mvpKey) || { count: 0, wins: 0, cleanSheets: 0 };
      m.count += 1;
      m.wins += won;
      m.cleanSheets += cs;
      mvpMap.set(mvpKey, m);
    }
  }

  return stats.map((st) => {
    const cap = capMap.get(st.playerId);
    const mvp = mvpMap.get(st.playerName.trim().toLowerCase());
    if (!cap && !mvp) return st;

    const minMatches = Math.max(cap?.matches || 0, mvp?.count || 0);
    const minWins = Math.max(cap?.wins || 0, mvp?.wins || 0);
    const minCleanSheets = Math.max(cap?.cleanSheets || 0, mvp?.cleanSheets || 0);
    const minMvpFloor =
      (mvp ? mvp.count * 20 + mvp.wins * 12 + (mvp.count - mvp.wins) * 4 : 0) ||
      (cap ? cap.wins * 12 + (cap.matches - cap.wins) * 4 : 0);

    return {
      ...st,
      matchesPlayed: Math.max(st.matchesPlayed, minMatches),
      wins: Math.max(st.wins, minWins),
      cleanSheets: Math.max(st.cleanSheets, minCleanSheets),
      captainAppearances: Math.max(st.captainAppearances, cap?.matches || 0),
      mvpAwards: Math.max(st.mvpAwards, mvp?.count || 0),
      mvpPoints: Math.max(st.mvpPoints, minMvpFloor),
    };
  });
}

export function calculateMatchPoints(state: LiveScoreboardState, mode: 'friendly' | 'tournament', stage: string): number {
  const won = state.homeScore > state.awayScore;
  const draw = state.homeScore === state.awayScore;
  let pts = won ? 100 : draw ? 45 : 15;
  pts += Math.min(state.homeScore * 15, 150);
  if (state.awayScore === 0) pts += 30;
  if (mode === 'tournament') pts += 35;
  if (stage.toLowerCase().includes('finale')) pts += 60;
  const diffMult =
    state.difficulty === 'easy' ? 0.75 : state.difficulty === 'hard' ? 1.35 : 1.0;
  return Math.min(Math.round(pts * diffMult), 1000);
}

async function incrementCaptainLeaderboardInCloud(entry: LeaderboardEntry): Promise<void> {
  const capRef = doc(db, 'captainLeaderboard', entry.captainId);
  const won = entry.homeScore > entry.awayScore;
  const draw = entry.homeScore === entry.awayScore;
  const cleanSheet = entry.awayScore === 0;
  const goalsFor = Math.min(50, Math.max(0, entry.homeScore));
  const goalsAgainst = Math.min(50, Math.max(0, entry.awayScore));
  const lastOpponent = (entry.opponentName.trim() || 'Tegenstander').slice(0, 48);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(capRef);
      if (!snap.exists()) {
        tx.set(capRef, {
          playerId: entry.captainId,
          playerName: entry.captainName.slice(0, 32),
          teamCode: 'HVV_U12',
          captainPoints: entry.pointsEarned,
          bestMatchPoints: entry.pointsEarned,
          captainMatches: 1,
          captainWins: won ? 1 : 0,
          captainDraws: draw ? 1 : 0,
          goalsScored: goalsFor,
          goalsConceded: goalsAgainst,
          cleanSheets: cleanSheet ? 1 : 0,
          lastOpponent,
          updatedAt: serverTimestamp(),
        });
      } else {
        const prev = snap.data();
        tx.update(capRef, {
          captainPoints: Number(prev.captainPoints || 0) + entry.pointsEarned,
          bestMatchPoints: Math.max(Number(prev.bestMatchPoints || 0), entry.pointsEarned),
          captainMatches: Number(prev.captainMatches || 0) + 1,
          captainWins: Number(prev.captainWins || 0) + (won ? 1 : 0),
          captainDraws: Number(prev.captainDraws || 0) + (draw ? 1 : 0),
          goalsScored: Number(prev.goalsScored || 0) + goalsFor,
          goalsConceded: Number(prev.goalsConceded || 0) + goalsAgainst,
          cleanSheets: Number(prev.cleanSheets || 0) + (cleanSheet ? 1 : 0),
          lastOpponent,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    if (isPermissionError(error)) {
      handleFirestoreError(error, OperationType.WRITE, `captainLeaderboard/${entry.captainId}`);
    }
    throw error;
  }
}

export async function recordMatchResult(params: {
  scoreboard: LiveScoreboardState;
  mode: 'friendly' | 'tournament';
  tournamentStage: string;
  coachLabel?: string;
}): Promise<{ entry: LeaderboardEntry; syncedToCloud: boolean }> {
  const { scoreboard, mode, tournamentStage, coachLabel } = params;
  const actorUid = getActorUid();

  const sortedStats = [...scoreboard.playerStats].sort((a, b) => b.rating - a.rating || b.goals - a.goals);
  const mvp = sortedStats[0];
  const mvpPlayerName = mvp ? mvp.playerName : scoreboard.activeCaptainName;
  const pointsEarned = calculateMatchPoints(scoreboard, mode, tournamentStage);
  const entryId = `match_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const cleanDisplayName = (
    coachLabel?.trim() ||
    `Kapitein ${scoreboard.activeCaptainName}`
  ).slice(0, 48);

  const entry: LeaderboardEntry = {
    id: entryId,
    authorUid: actorUid,
    displayName: cleanDisplayName,
    captainId: scoreboard.activeCaptainId,
    captainName: scoreboard.activeCaptainName.slice(0, 32),
    opponentName: (scoreboard.opponentName.trim() || 'Tegenstander').slice(0, 48),
    homeScore: Math.min(50, Math.max(0, Math.round(scoreboard.homeScore))),
    awayScore: Math.min(50, Math.max(0, Math.round(scoreboard.awayScore))),
    matchDurationSeconds: Math.min(3600, Math.max(10, Math.round(scoreboard.totalMatchSeconds))),
    mode,
    tournamentStage: (tournamentStage.trim() || 'Vriendschappelijk').slice(0, 40),
    mvpPlayerName: (mvpPlayerName.trim() || scoreboard.activeCaptainName).slice(0, 32),
    pointsEarned,
    possessionPct: Math.min(100, Math.max(0, Math.round(scoreboard.homePossessionPct))),
    shots: Math.min(200, Math.max(0, Math.round(scoreboard.homeShots))),
    passesCompleted: Math.min(500, Math.max(0, Math.round(scoreboard.homePasses))),
    isPublic: true,
    createdAtMs: Date.now(),
    pendingSync: true,
  };

  const won = entry.homeScore > entry.awayScore;
  const draw = entry.homeScore === entry.awayScore;
  const cleanSheet = entry.awayScore === 0;

  // 1. Update local captain leaderboard immediately
  const localCapBoard = getLocalCaptainLeaderboard();
  const updatedCapBoard = localCapBoard.map((row) => {
    if (row.playerId !== entry.captainId) return row;
    return {
      ...row,
      captainPoints: row.captainPoints + entry.pointsEarned,
      bestMatchPoints: Math.max(row.bestMatchPoints, entry.pointsEarned),
      captainMatches: row.captainMatches + 1,
      captainWins: row.captainWins + (won ? 1 : 0),
      captainDraws: row.captainDraws + (draw ? 1 : 0),
      goalsScored: row.goalsScored + entry.homeScore,
      goalsConceded: row.goalsConceded + entry.awayScore,
      cleanSheets: row.cleanSheets + (cleanSheet ? 1 : 0),
      lastOpponent: entry.opponentName,
    };
  });
  setLocalCaptainLeaderboard(updatedCapBoard);

  // 2. Update local player season stats immediately
  const localStats = getLocalPlayerSeasonStats();
  const updatedLocalStats = localStats.map((stat) => {
    const matchStat = scoreboard.playerStats.find((ps) => ps.playerId === stat.playerId);
    if (!matchStat) return stat;
    const isMvp = mvp?.playerId === stat.playerId;
    const mvpGain = Math.min(100, matchStat.goals * 15 + matchStat.assists * 10 + (won ? 12 : 4) + (isMvp ? 20 : 0));
    return {
      ...stat,
      goals: stat.goals + Math.min(20, matchStat.goals),
      assists: stat.assists + Math.min(20, matchStat.assists),
      matchesPlayed: stat.matchesPlayed + 1,
      wins: stat.wins + (won ? 1 : 0),
      cleanSheets: stat.cleanSheets + (cleanSheet ? 1 : 0),
      captainAppearances: stat.captainAppearances + (matchStat.isCaptain ? 1 : 0),
      mvpAwards: stat.mvpAwards + (isMvp ? 1 : 0),
      mvpPoints: stat.mvpPoints + mvpGain,
    };
  });
  setLocalPlayerSeasonStats(updatedLocalStats);

  // 3. Save match entry locally first
  const prevEntries = getLocalLeaderboardEntries();
  setLocalLeaderboardEntries([entry, ...prevEntries]);

  // 4. Sync directly to Firebase without requiring login
  const synced = await syncEntryToCloud(
    entry,
    scoreboard,
    mvp?.playerId || scoreboard.activeCaptainId,
    actorUid
  );
  if (synced) {
    entry.pendingSync = false;
    setLocalLeaderboardEntries([entry, ...prevEntries]);
  }
  return { entry, syncedToCloud: synced };
}

async function syncEntryToCloud(
  entry: LeaderboardEntry,
  scoreboard: LiveScoreboardState,
  mvpPlayerId: string,
  actorUid: string
): Promise<boolean> {
  const entryPath = `leaderboardEntries/${entry.id}`;
  try {
    await setDoc(doc(db, 'leaderboardEntries', entry.id), {
      authorUid: actorUid,
      displayName: entry.displayName,
      captainId: entry.captainId,
      captainName: entry.captainName,
      opponentName: entry.opponentName,
      homeScore: entry.homeScore,
      awayScore: entry.awayScore,
      matchDurationSeconds: entry.matchDurationSeconds,
      mode: entry.mode,
      tournamentStage: entry.tournamentStage,
      mvpPlayerName: entry.mvpPlayerName,
      pointsEarned: entry.pointsEarned,
      possessionPct: entry.possessionPct,
      shots: entry.shots,
      passesCompleted: entry.passesCompleted,
      isPublic: true,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    if (isPermissionError(error)) {
      handleFirestoreError(error, OperationType.CREATE, entryPath);
    }
    return false;
  }

  try {
    await incrementCaptainLeaderboardInCloud(entry);
  } catch (error) {
    if (isPermissionError(error)) {
      throw error;
    }
    return false;
  }

  const won = scoreboard.homeScore > scoreboard.awayScore;
  const cleanSheet = scoreboard.awayScore === 0;
  await Promise.allSettled(
    scoreboard.playerStats.map(async (ps) => {
      const statRef = doc(db, 'playerSeasonStats', ps.playerId);
      const isMvp = ps.playerId === mvpPlayerId;
      const goalAdd = Math.min(20, Math.max(0, Math.round(ps.goals)));
      const assistAdd = Math.min(20, Math.max(0, Math.round(ps.assists)));
      const mvpGain = Math.min(
        100,
        goalAdd * 15 + assistAdd * 10 + (won ? 12 : 4) + (isMvp ? 20 : 0)
      );

      try {
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(statRef);
          if (!snap.exists()) {
            tx.set(statRef, {
              playerId: ps.playerId,
              playerName: ps.playerName,
              teamCode: 'HVV_U12',
              goals: goalAdd,
              assists: assistAdd,
              matchesPlayed: 1,
              wins: won ? 1 : 0,
              cleanSheets: cleanSheet ? 1 : 0,
              captainAppearances: ps.isCaptain ? 1 : 0,
              mvpAwards: isMvp ? 1 : 0,
              mvpPoints: mvpGain,
              lastUpdatedByUid: actorUid,
              updatedAt: serverTimestamp(),
            });
          } else {
            const prev = snap.data();
            tx.update(statRef, {
              goals: Number(prev.goals || 0) + goalAdd,
              assists: Number(prev.assists || 0) + assistAdd,
              matchesPlayed: Number(prev.matchesPlayed || 0) + 1,
              wins: Number(prev.wins || 0) + (won ? 1 : 0),
              cleanSheets: Number(prev.cleanSheets || 0) + (cleanSheet ? 1 : 0),
              captainAppearances: Number(prev.captainAppearances || 0) + (ps.isCaptain ? 1 : 0),
              mvpAwards: Number(prev.mvpAwards || 0) + (isMvp ? 1 : 0),
              mvpPoints: Number(prev.mvpPoints || 0) + mvpGain,
              lastUpdatedByUid: actorUid,
              updatedAt: serverTimestamp(),
            });
          }
        });
      } catch (error) {
        if (isPermissionError(error)) {
          handleFirestoreError(error, OperationType.WRITE, `playerSeasonStats/${ps.playerId}`);
        }
      }
    })
  );

  return true;
}

export async function syncPendingLocalEntries(): Promise<number> {
  const actorUid = getActorUid();
  const entries = getLocalLeaderboardEntries();
  const pending = entries.filter((e) => e.pendingSync);
  if (pending.length === 0) return 0;

  let count = 0;
  const updated = [...entries];
  for (let i = 0; i < updated.length; i++) {
    const item = updated[i];
    if (!item.pendingSync) continue;
    try {
      const entryRef = doc(db, 'leaderboardEntries', item.id);
      const existingEntry = await getDoc(entryRef);
      if (!existingEntry.exists()) {
        await setDoc(entryRef, {
          authorUid: actorUid,
          displayName: item.displayName,
          captainId: item.captainId,
          captainName: item.captainName,
          opponentName: item.opponentName,
          homeScore: item.homeScore,
          awayScore: item.awayScore,
          matchDurationSeconds: item.matchDurationSeconds,
          mode: item.mode,
          tournamentStage: item.tournamentStage,
          mvpPlayerName: item.mvpPlayerName,
          pointsEarned: item.pointsEarned,
          possessionPct: item.possessionPct,
          shots: item.shots,
          passesCompleted: item.passesCompleted,
          isPublic: true,
          createdAt: serverTimestamp(),
        });
        await incrementCaptainLeaderboardInCloud(item);
      } else {
        const capSnap = await getDoc(doc(db, 'captainLeaderboard', item.captainId));
        if (!capSnap.exists()) {
          await incrementCaptainLeaderboardInCloud(item);
        }
      }
      updated[i] = { ...item, authorUid: actorUid, pendingSync: false };
      count++;
    } catch (error) {
      if (isPermissionError(error)) {
        handleFirestoreError(error, OperationType.CREATE, `leaderboardEntries/${item.id}`);
      }
      break;
    }
  }
  setLocalLeaderboardEntries(updated);
  return count;
}

export function createZeroCaptainLeaderboard(): CaptainLeaderboardStat[] {
  return HOUTHALEN_U12_SQUAD.map((p) => ({
    playerId: p.id,
    playerName: p.name,
    teamCode: 'HVV_U12',
    captainPoints: 0,
    bestMatchPoints: 0,
    captainMatches: 0,
    captainWins: 0,
    captainDraws: 0,
    goalsScored: 0,
    goalsConceded: 0,
    cleanSheets: 0,
    lastOpponent: '-',
  }));
}

export function createZeroPlayerSeasonStats(): PlayerSeasonStat[] {
  return HOUTHALEN_U12_SQUAD.map((p) => ({
    playerId: p.id,
    playerName: p.name,
    teamCode: 'HVV_U12',
    goals: 0,
    assists: 0,
    matchesPlayed: 0,
    wins: 0,
    cleanSheets: 0,
    captainAppearances: 0,
    mvpAwards: 0,
    mvpPoints: 0,
  }));
}

export type ResetLeaderboardResult =
  | { ok: true; deletedEntries: number; resetCaptains: number; resetPlayers: number }
  | {
      ok: false;
      reason: 'auth_cancelled' | 'auth_blocked' | 'not_admin' | 'error';
      code?: string;
      message: string;
    };

export function clearLocalLeaderboardCache(): void {
  setLocalLeaderboardEntries([]);
  setLocalCaptainLeaderboard(createZeroCaptainLeaderboard());
  setLocalPlayerSeasonStats(createZeroPlayerSeasonStats());
  clearLocalChallengesCache();
}

const ADMIN_EMAIL = 'saxoblauw@gmail.com';

function describeAuthError(err: unknown): {
  reason: 'auth_cancelled' | 'auth_blocked' | 'error';
  code: string;
  message: string;
} {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const rawMsg = err instanceof Error ? err.message : String(err);

  if (code.includes('api-key-expired')) {
    return {
      reason: 'auth_blocked',
      code,
      message:
        'De Firebase API-sleutel is verlopen. Vernieuw de Firebase-configuratie of reset de standen tijdelijk rechtstreeks in Firestore.',
    };
  }
  if (code === 'auth/popup-blocked') {
    return {
      reason: 'auth_blocked',
      code,
      message:
        'De Google-inlogpop-up werd geblokkeerd door de browser of dit venster. Open de app apart of sta pop-ups toe.',
    };
  }
  if (code === 'auth/unauthorized-domain') {
    return {
      reason: 'auth_blocked',
      code,
      message:
        'Dit domein staat nog niet op de lijst van toegestane domeinen in Firebase Authentication. Open de app op het hoofdwebadres of reset rechtstreeks in Firestore.',
    };
  }
  if (code === 'auth/operation-not-supported-in-this-environment') {
    return {
      reason: 'auth_blocked',
      code,
      message:
        'Google-inloggen werkt niet binnen dit ingebedde venster. Open de app in een apart browsertabblad.',
    };
  }
  if (code === 'auth/operation-not-allowed') {
    return {
      reason: 'auth_blocked',
      code,
      message:
        'Google-inloggen staat nog niet aan in Firebase Authentication.',
    };
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return {
      reason: 'auth_cancelled',
      code,
      message: 'Het Google-inlogvenster werd gesloten voordat je klaar was.',
    };
  }
  return {
    reason: 'error',
    code: code || 'auth/unknown',
    message: `Google-inloggen mislukte (${code || rawMsg.slice(0, 80)}).`,
  };
}

export async function resetLeaderboardToZero(): Promise<ResetLeaderboardResult> {
  let user = auth.currentUser;
  const needsAdminSignIn =
    !user ||
    !user.emailVerified ||
    (user.email || '').toLowerCase() !== ADMIN_EMAIL;

  if (needsAdminSignIn) {
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      user = cred.user;
    } catch (err) {
      console.error('Admin Google sign-in failed:', err);
      const info = describeAuthError(err);
      return {
        ok: false,
        reason: info.reason,
        code: info.code,
        message: info.message,
      };
    }
  }

  if (!user || !user.emailVerified || (user.email || '').toLowerCase() !== ADMIN_EMAIL) {
    return {
      ok: false,
      reason: 'not_admin',
      code: 'auth/not-admin',
      message: 'Alleen de beheerder mag het gedeelde leaderboard op 0 zetten.',
    };
  }

  try {
    let resetCaptains = 0;
    let resetPlayers = 0;
    let deletedEntries = 0;

    // 1. Reset existing captainLeaderboard docs to 0
    const capSnap = await getDocs(
      query(collection(db, 'captainLeaderboard'), where('teamCode', '==', 'HVV_U12'), limit(50))
    );
    if (!capSnap.empty) {
      const capBatch = writeBatch(db);
      for (const d of capSnap.docs) {
        const data = d.data();
        const playerId = String(data.playerId || d.id);
        const playerName =
          HOUTHALEN_U12_SQUAD.find((p) => p.id === playerId)?.name ||
          String(data.playerName || playerId).slice(0, 32);
        capBatch.update(d.ref, {
          playerId,
          playerName,
          teamCode: 'HVV_U12',
          captainPoints: 0,
          bestMatchPoints: 0,
          captainMatches: 0,
          captainWins: 0,
          captainDraws: 0,
          goalsScored: 0,
          goalsConceded: 0,
          cleanSheets: 0,
          lastOpponent: '-',
          updatedAt: serverTimestamp(),
        });
        resetCaptains++;
      }
      await capBatch.commit();
    }

    // 2. Reset existing playerSeasonStats docs to 0
    const statSnap = await getDocs(
      query(collection(db, 'playerSeasonStats'), where('teamCode', '==', 'HVV_U12'), limit(50))
    );
    if (!statSnap.empty) {
      const statBatch = writeBatch(db);
      for (const d of statSnap.docs) {
        const data = d.data();
        const playerId = String(data.playerId || d.id);
        const playerName =
          HOUTHALEN_U12_SQUAD.find((p) => p.id === playerId)?.name ||
          String(data.playerName || playerId).slice(0, 32);
        statBatch.update(d.ref, {
          playerId,
          playerName,
          teamCode: 'HVV_U12',
          goals: 0,
          assists: 0,
          matchesPlayed: 0,
          wins: 0,
          cleanSheets: 0,
          captainAppearances: 0,
          mvpAwards: 0,
          mvpPoints: 0,
          lastUpdatedByUid: user.uid,
          updatedAt: serverTimestamp(),
        });
        resetPlayers++;
      }
      await statBatch.commit();
    }

    // 3. Delete all public match history entries in bounded batches
    for (let round = 0; round < 5; round++) {
      const entrySnap = await getDocs(
        query(collection(db, 'leaderboardEntries'), where('isPublic', '==', true), limit(200))
      );
      if (entrySnap.empty) break;
      const entryBatch = writeBatch(db);
      for (const d of entrySnap.docs) {
        entryBatch.delete(d.ref);
        deletedEntries++;
      }
      await entryBatch.commit();
      if (entrySnap.size < 200) break;
    }

    // 3b. Delete all captain challenge duels in bounded batches
    for (let round = 0; round < 5; round++) {
      const chalSnap = await getDocs(
        query(collection(db, 'captainChallenges'), where('isPublic', '==', true), limit(200))
      );
      if (chalSnap.empty) break;
      const chalBatch = writeBatch(db);
      for (const d of chalSnap.docs) {
        chalBatch.delete(d.ref);
      }
      await chalBatch.commit();
      if (chalSnap.size < 200) break;
    }

    // 4. Clear local cache so this device immediately shows all zeros
    clearLocalLeaderboardCache();

    return { ok: true, deletedEntries, resetCaptains, resetPlayers };
  } catch (error) {
    console.error('Leaderboard reset write failed:', error);
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
    if (isPermissionError(error)) {
      return {
        ok: false,
        reason: 'not_admin',
        code: code || 'permission-denied',
        message: 'Alleen het beheerdersaccount mag het gedeelde leaderboard op 0 zetten.',
      };
    }
    return {
      ok: false,
      reason: 'error',
      code: code || 'firestore/error',
      message: `Resetten mislukt (${code || 'netwerkfout'}). Probeer opnieuw of reset in Firestore.`,
    };
  }
}

export async function saveUserSquadConfig(
  captainId: string,
  formation: FormationId,
  starterIds: string[]
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  const path = `userConfigs/${user.uid}`;
  try {
    await setDoc(doc(db, 'userConfigs', user.uid), {
      ownerUid: user.uid,
      captainId,
      formation,
      starterIds: starterIds.slice(0, 8),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isPermissionError(error)) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }
}

export async function loadUserSquadConfig(): Promise<{
  captainId: string;
  formation: FormationId;
  starterIds: string[];
} | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;
  const path = `userConfigs/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'userConfigs', user.uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      captainId: String(data.captainId || 'elijah'),
      formation: (data.formation as FormationId) || '1-2-3-2',
      starterIds: Array.isArray(data.starterIds) ? data.starterIds.slice(0, 8) : [],
    };
  } catch (error) {
    if (isPermissionError(error)) {
      handleFirestoreError(error, OperationType.GET, path);
    }
    return null;
  }
}

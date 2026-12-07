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
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { HOUTHALEN_U12_SQUAD } from '../data/houthalenSquad';
import {
  FormationId,
  LeaderboardEntry,
  LiveScoreboardState,
  PlayerSeasonStat,
} from '../types/game';

const LOCAL_ENTRIES_KEY = 'hvv_u12_leaderboard_entries_v1';
const LOCAL_PLAYER_STATS_KEY = 'hvv_u12_player_stats_v1';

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
      limit(50)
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
      (a, b) => b.pointsEarned - a.pointsEarned || b.createdAtMs - a.createdAtMs
    );
    return merged;
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
    return local.sort((a, b) => b.pointsEarned - a.pointsEarned || b.createdAtMs - a.createdAtMs);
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
    const snap = await getDocs(q);
    if (snap.empty) {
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
    return HOUTHALEN_U12_SQUAD.map((p) => {
      const c = cloudMap.get(p.id);
      const l = local.find((x) => x.playerId === p.id);
      if (c && l) {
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
      return c || l!;
    });
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
    return local;
  }
}

export function calculateMatchPoints(state: LiveScoreboardState, mode: 'friendly' | 'tournament', stage: string): number {
  const won = state.homeScore > state.awayScore;
  const draw = state.homeScore === state.awayScore;
  let pts = won ? 100 : draw ? 45 : 15;
  pts += Math.min(state.homeScore * 15, 150);
  if (state.awayScore === 0) pts += 30;
  if (mode === 'tournament') pts += 35;
  if (stage.toLowerCase().includes('finale')) pts += 60;
  return Math.min(pts, 1000);
}

export async function recordMatchResult(params: {
  scoreboard: LiveScoreboardState;
  mode: 'friendly' | 'tournament';
  tournamentStage: string;
  coachLabel?: string;
}): Promise<{ entry: LeaderboardEntry; syncedToCloud: boolean }> {
  const { scoreboard, mode, tournamentStage, coachLabel } = params;
  const user = auth.currentUser;

  const sortedStats = [...scoreboard.playerStats].sort((a, b) => b.rating - a.rating || b.goals - a.goals);
  const mvp = sortedStats[0];
  const mvpPlayerName = mvp ? mvp.playerName : scoreboard.activeCaptainName;
  const pointsEarned = calculateMatchPoints(scoreboard, mode, tournamentStage);
  const entryId = `match_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const cleanDisplayName = (
    coachLabel?.trim() ||
    user?.displayName?.split(' ')[0] ||
    `Team ${scoreboard.activeCaptainName}`
  ).slice(0, 48);

  const entry: LeaderboardEntry = {
    id: entryId,
    authorUid: user?.uid || 'local-device',
    displayName: cleanDisplayName,
    captainId: scoreboard.activeCaptainId,
    captainName: scoreboard.activeCaptainName,
    opponentName: scoreboard.opponentName.slice(0, 48),
    homeScore: Math.min(50, Math.max(0, Math.round(scoreboard.homeScore))),
    awayScore: Math.min(50, Math.max(0, Math.round(scoreboard.awayScore))),
    matchDurationSeconds: Math.min(3600, Math.max(10, Math.round(scoreboard.totalMatchSeconds))),
    mode,
    tournamentStage: tournamentStage.slice(0, 40),
    mvpPlayerName: mvpPlayerName.slice(0, 32),
    pointsEarned,
    possessionPct: Math.min(100, Math.max(0, Math.round(scoreboard.homePossessionPct))),
    shots: Math.min(200, Math.max(0, Math.round(scoreboard.homeShots))),
    passesCompleted: Math.min(500, Math.max(0, Math.round(scoreboard.homePasses))),
    isPublic: true,
    createdAtMs: Date.now(),
    pendingSync: true,
  };

  // Update local season stats immediately
  const won = scoreboard.homeScore > scoreboard.awayScore;
  const cleanSheet = scoreboard.awayScore === 0;
  const localStats = getLocalPlayerSeasonStats();
  const updatedLocalStats = localStats.map((stat) => {
    const matchStat = scoreboard.playerStats.find((ps) => ps.playerId === stat.playerId);
    if (!matchStat) return stat;
    const isMvp = mvp?.playerId === stat.playerId;
    const mvpGain = Math.min(100, (matchStat.goals * 15) + (matchStat.assists * 10) + (won ? 12 : 4) + (isMvp ? 20 : 0));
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

  // Save locally first
  const prevEntries = getLocalLeaderboardEntries();
  setLocalLeaderboardEntries([entry, ...prevEntries]);

  if (!user || !user.emailVerified) {
    return { entry, syncedToCloud: false };
  }

  const synced = await syncEntryToCloud(entry, scoreboard, mvp?.playerId || scoreboard.activeCaptainId);
  if (synced) {
    entry.pendingSync = false;
    setLocalLeaderboardEntries([entry, ...prevEntries]);
  }
  return { entry, syncedToCloud: synced };
}

async function syncEntryToCloud(
  entry: LeaderboardEntry,
  scoreboard: LiveScoreboardState,
  mvpPlayerId: string
): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;

  const entryPath = `leaderboardEntries/${entry.id}`;
  try {
    await setDoc(doc(db, 'leaderboardEntries', entry.id), {
      authorUid: user.uid,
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
    handleFirestoreError(error, OperationType.CREATE, entryPath);
  }

  // Update each participating U12 player's season stats transactionally
  const won = scoreboard.homeScore > scoreboard.awayScore;
  const cleanSheet = scoreboard.awayScore === 0;
  for (const ps of scoreboard.playerStats) {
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
            lastUpdatedByUid: user.uid,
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
            lastUpdatedByUid: user.uid,
            updatedAt: serverTimestamp(),
          });
        }
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `playerSeasonStats/${ps.playerId}`);
    }
  }

  return true;
}

export async function syncPendingLocalEntries(): Promise<number> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return 0;

  const entries = getLocalLeaderboardEntries();
  const pending = entries.filter((e) => e.pendingSync);
  if (pending.length === 0) return 0;

  let count = 0;
  const updated = [...entries];
  for (let i = 0; i < updated.length; i++) {
    const item = updated[i];
    if (!item.pendingSync) continue;
    try {
      await setDoc(doc(db, 'leaderboardEntries', item.id), {
        authorUid: user.uid,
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
      updated[i] = { ...item, authorUid: user.uid, pendingSync: false };
      count++;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `leaderboardEntries/${item.id}`);
    }
  }
  setLocalLeaderboardEntries(updated);
  return count;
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
    handleFirestoreError(error, OperationType.WRITE, path);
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
    handleFirestoreError(error, OperationType.GET, path);
  }
}

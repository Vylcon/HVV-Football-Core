import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  Unsubscribe,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { HOUTHALEN_U12_SQUAD } from '../data/houthalenSquad';
import {
  AiDifficulty,
  CaptainChallenge,
  CaptainDuelRecord,
  ChallengeStatus,
  MatchMode,
  MultiplayerMode,
} from '../types/game';

const LOCAL_CHALLENGES_KEY = 'hvv_u12_captain_challenges_v1';
const SESSION_TOKEN_KEY = 'hvv_u12_challenge_tab_token_v1';
const COLLECTION_PATH = 'captainChallenges';

export const DUEL_COIN_REWARDS = {
  win: 120,
  draw: 40,
  loss: 20,
} as const;

export const CHALLENGE_TTL_MS = 24 * 60 * 60 * 1000;

function isPermissionError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const msg = error.message.toLowerCase();
  return msg.includes('permission') || msg.includes('insufficient');
}

function isOfficialPlayerId(id: string): boolean {
  return HOUTHALEN_U12_SQUAD.some((p) => p.id === id);
}

export function getChallengeSessionToken(): string {
  try {
    const existing = sessionStorage.getItem(SESSION_TOKEN_KEY);
    if (existing && /^[a-zA-Z0-9_-]{4,64}$/.test(existing)) {
      return existing;
    }
    const created = `chal_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(SESSION_TOKEN_KEY, created);
    return created;
  } catch {
    const uid = auth.currentUser?.uid;
    if (uid && /^[a-zA-Z0-9_-]{4,64}$/.test(uid)) return uid;
    return `chal_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }
}

export function getLocalChallenges(): CaptainChallenge[] {
  try {
    const raw = localStorage.getItem(LOCAL_CHALLENGES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CaptainChallenge[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function setLocalChallenges(items: CaptainChallenge[]): void {
  try {
    localStorage.setItem(LOCAL_CHALLENGES_KEY, JSON.stringify(items.slice(0, 100)));
  } catch {
    // ignore storage quota errors
  }
}

export function clearLocalChallengesCache(): void {
  try {
    localStorage.removeItem(LOCAL_CHALLENGES_KEY);
  } catch {
    // ignore
  }
}

function mapChallengeDoc(id: string, data: Record<string, unknown>): CaptainChallenge {
  const createdAtMs =
    data.createdAt instanceof Timestamp ? data.createdAt.toMillis() : Date.now();
  const updatedAtMs =
    data.updatedAt instanceof Timestamp ? data.updatedAt.toMillis() : createdAtMs;
  const rawStatus = String(data.status || 'pending');
  const validStatus: ChallengeStatus =
    rawStatus === 'accepted' ||
    rawStatus === 'finished' ||
    rawStatus === 'declined' ||
    rawStatus === 'cancelled' ||
    rawStatus === 'expired'
      ? rawStatus
      : 'pending';
  const rawDiff = String(data.difficulty || 'normal');
  const difficulty: AiDifficulty =
    rawDiff === 'easy' || rawDiff === 'hard' ? rawDiff : 'normal';
  const mpMode: MultiplayerMode = data.mpMode === 'coop' ? 'coop' : '1v1';
  const matchMode: MatchMode = data.matchMode === 'futsal' ? 'futsal' : 'outdoor';

  return {
    id,
    fromCaptainId: String(data.fromCaptainId || ''),
    fromCaptainName: String(data.fromCaptainName || ''),
    toCaptainId: String(data.toCaptainId || ''),
    toCaptainName: String(data.toCaptainName || ''),
    senderToken: String(data.senderToken || ''),
    receiverToken: data.receiverToken ? String(data.receiverToken) : undefined,
    status: validStatus,
    roomCode: String(data.roomCode || ''),
    mpMode,
    matchMode,
    difficulty,
    opponentId: String(data.opponentId || 'krc-genk'),
    durationSeconds: Number(data.durationSeconds || 180),
    hostScore: typeof data.hostScore === 'number' ? data.hostScore : undefined,
    awayScore: typeof data.awayScore === 'number' ? data.awayScore : undefined,
    winnerCaptainId: data.winnerCaptainId ? String(data.winnerCaptainId) : undefined,
    isPublic: true,
    createdAtMs,
    updatedAtMs,
  };
}

export function isChallengeFreshPending(c: CaptainChallenge, nowMs = Date.now()): boolean {
  return c.status === 'pending' && nowMs - c.createdAtMs <= CHALLENGE_TTL_MS;
}

export async function fetchCaptainChallenges(): Promise<CaptainChallenge[]> {
  try {
    const q = query(
      collection(db, COLLECTION_PATH),
      where('isPublic', '==', true),
      limit(100)
    );
    const snap = await getDocs(q);
    const items = snap.docs
      .map((d) => mapChallengeDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    setLocalChallenges(items);
    return items;
  } catch (error) {
    if (isPermissionError(error)) {
      handleFirestoreError(error, OperationType.LIST, COLLECTION_PATH);
    }
    return getLocalChallenges().sort((a, b) => b.createdAtMs - a.createdAtMs);
  }
}

export function subscribeIncomingChallenges(
  captainId: string,
  onUpdate: (incoming: CaptainChallenge[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!isOfficialPlayerId(captainId)) {
    onUpdate([]);
    return () => {};
  }
  const myToken = getChallengeSessionToken();
  const q = query(
    collection(db, COLLECTION_PATH),
    where('isPublic', '==', true),
    where('toCaptainId', '==', captainId),
    where('status', '==', 'pending'),
    limit(10)
  );
  return onSnapshot(
    q,
    (snap) => {
      const now = Date.now();
      const incoming = snap.docs
        .map((d) => mapChallengeDoc(d.id, d.data() as Record<string, unknown>))
        .filter((c) => isChallengeFreshPending(c, now) && c.senderToken !== myToken)
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onUpdate(incoming);
    },
    (error) => {
      if (isPermissionError(error)) {
        try {
          handleFirestoreError(error, OperationType.LIST, COLLECTION_PATH);
        } catch (wrapped) {
          onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
          return;
        }
      }
      onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  );
}

export function subscribeChallengeById(
  challengeId: string,
  onUpdate: (challenge: CaptainChallenge | null) => void
): Unsubscribe {
  const ref = doc(db, COLLECTION_PATH, challengeId);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(mapChallengeDoc(snap.id, snap.data() as Record<string, unknown>));
    },
    (error) => {
      if (isPermissionError(error)) {
        console.error('Challenge subscription denied:', error);
      }
    }
  );
}

export async function createCaptainChallenge(params: {
  fromCaptainId: string;
  fromCaptainName: string;
  toCaptainId: string;
  toCaptainName: string;
  roomCode: string;
  mpMode: MultiplayerMode;
  matchMode: MatchMode;
  difficulty: AiDifficulty;
  opponentId: string;
  durationSeconds: number;
}): Promise<CaptainChallenge> {
  if (!isOfficialPlayerId(params.fromCaptainId) || !isOfficialPlayerId(params.toCaptainId)) {
    throw new Error('Ongeldige kapitein geselecteerd.');
  }
  if (params.fromCaptainId === params.toCaptainId) {
    throw new Error('Je kunt jezelf niet uitdagen.');
  }
  if (!/^[0-9]{4}$/.test(params.roomCode)) {
    throw new Error('Ongeldige kamercode.');
  }

  const senderToken = getChallengeSessionToken();
  const safeDuration = Math.min(300, Math.max(120, Math.round(params.durationSeconds)));
  const safeOpponentId = /^[a-z0-9-]+$/.test(params.opponentId)
    ? params.opponentId.slice(0, 32)
    : 'krc-genk';

  // Cancel any stale pending challenge between the exact same sender & target
  try {
    const existingQ = query(
      collection(db, COLLECTION_PATH),
      where('isPublic', '==', true),
      where('fromCaptainId', '==', params.fromCaptainId),
      where('toCaptainId', '==', params.toCaptainId),
      where('status', '==', 'pending'),
      limit(5)
    );
    const existingSnap = await getDocs(existingQ);
    for (const d of existingSnap.docs) {
      await updateDoc(d.ref, {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // non-fatal cleanup error
  }

  const id = `duel_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `${COLLECTION_PATH}/${id}`;
  const payload = {
    fromCaptainId: params.fromCaptainId,
    fromCaptainName: params.fromCaptainName.trim().slice(0, 32) || params.fromCaptainId,
    toCaptainId: params.toCaptainId,
    toCaptainName: params.toCaptainName.trim().slice(0, 32) || params.toCaptainId,
    senderToken,
    status: 'pending' as const,
    roomCode: params.roomCode,
    mpMode: params.mpMode,
    matchMode: params.matchMode,
    difficulty: params.difficulty,
    opponentId: safeOpponentId,
    durationSeconds: safeDuration,
    isPublic: true as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, COLLECTION_PATH, id), payload);
  } catch (error) {
    if (isPermissionError(error)) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
    throw error;
  }

  const now = Date.now();
  return {
    id,
    fromCaptainId: payload.fromCaptainId,
    fromCaptainName: payload.fromCaptainName,
    toCaptainId: payload.toCaptainId,
    toCaptainName: payload.toCaptainName,
    senderToken,
    status: 'pending',
    roomCode: payload.roomCode,
    mpMode: payload.mpMode,
    matchMode: payload.matchMode,
    difficulty: payload.difficulty,
    opponentId: payload.opponentId,
    durationSeconds: payload.durationSeconds,
    isPublic: true,
    createdAtMs: now,
    updatedAtMs: now,
  };
}

export async function acceptCaptainChallenge(challengeId: string): Promise<void> {
  const path = `${COLLECTION_PATH}/${challengeId}`;
  const receiverToken = getChallengeSessionToken();
  try {
    await updateDoc(doc(db, COLLECTION_PATH, challengeId), {
      status: 'accepted',
      receiverToken,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isPermissionError(error)) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
    throw error;
  }
}

export async function declineCaptainChallenge(challengeId: string): Promise<void> {
  const path = `${COLLECTION_PATH}/${challengeId}`;
  try {
    await updateDoc(doc(db, COLLECTION_PATH, challengeId), {
      status: 'declined',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isPermissionError(error)) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
    throw error;
  }
}

export async function cancelCaptainChallenge(challengeId: string): Promise<void> {
  const path = `${COLLECTION_PATH}/${challengeId}`;
  try {
    await updateDoc(doc(db, COLLECTION_PATH, challengeId), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isPermissionError(error)) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
    throw error;
  }
}

export async function finishCaptainChallenge(params: {
  challengeId: string;
  mpMode: MultiplayerMode;
  fromCaptainId: string;
  toCaptainId: string;
  hostScore: number;
  awayScore: number;
  penaltyWinner?: 'home' | 'away' | null;
}): Promise<{ winnerCaptainId: string }> {
  const safeHost = Math.min(50, Math.max(0, Math.round(params.hostScore)));
  const safeAway = Math.min(50, Math.max(0, Math.round(params.awayScore)));

  let winnerCaptainId = 'draw';
  if (params.mpMode === '1v1') {
    if (safeHost > safeAway || (safeHost === safeAway && params.penaltyWinner === 'home')) {
      winnerCaptainId = params.fromCaptainId;
    } else if (safeAway > safeHost || (safeHost === safeAway && params.penaltyWinner === 'away')) {
      winnerCaptainId = params.toCaptainId;
    }
  } else {
    if (safeHost > safeAway || (safeHost === safeAway && params.penaltyWinner === 'home')) {
      winnerCaptainId = 'team_win';
    } else if (safeAway > safeHost || (safeHost === safeAway && params.penaltyWinner === 'away')) {
      winnerCaptainId = 'team_loss';
    }
  }

  const path = `${COLLECTION_PATH}/${params.challengeId}`;
  try {
    await updateDoc(doc(db, COLLECTION_PATH, params.challengeId), {
      status: 'finished',
      hostScore: safeHost,
      awayScore: safeAway,
      winnerCaptainId,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isPermissionError(error)) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
    throw error;
  }

  return { winnerCaptainId };
}

export function computeDuelOutcomeCoins(params: {
  mpMode: MultiplayerMode;
  isHost: boolean;
  hostScore: number;
  awayScore: number;
  penaltyWinner?: 'home' | 'away' | null;
}): { outcome: 'win' | 'draw' | 'loss'; bonusCoins: number } {
  const { mpMode, isHost, hostScore, awayScore, penaltyWinner } = params;
  const homeWon = hostScore > awayScore || (hostScore === awayScore && penaltyWinner === 'home');
  const awayWon = awayScore > hostScore || (hostScore === awayScore && penaltyWinner === 'away');

  if (!homeWon && !awayWon) {
    return { outcome: 'draw', bonusCoins: DUEL_COIN_REWARDS.draw };
  }
  if (mpMode === 'coop') {
    return homeWon
      ? { outcome: 'win', bonusCoins: DUEL_COIN_REWARDS.win }
      : { outcome: 'loss', bonusCoins: DUEL_COIN_REWARDS.loss };
  }
  const didWin = isHost ? homeWon : awayWon;
  return didWin
    ? { outcome: 'win', bonusCoins: DUEL_COIN_REWARDS.win }
    : { outcome: 'loss', bonusCoins: DUEL_COIN_REWARDS.loss };
}

export function computeDuelRecords(
  challenges: CaptainChallenge[]
): Record<string, CaptainDuelRecord> {
  const map: Record<string, CaptainDuelRecord> = {};
  for (const p of HOUTHALEN_U12_SQUAD) {
    map[p.id] = { wins: 0, draws: 0, losses: 0, played: 0 };
  }

  for (const c of challenges) {
    if (c.status !== 'finished' || !c.winnerCaptainId) continue;
    const from = map[c.fromCaptainId];
    const to = map[c.toCaptainId];
    if (!from || !to) continue;

    from.played += 1;
    to.played += 1;

    if (c.mpMode === 'coop') {
      if (c.winnerCaptainId === 'team_win') {
        from.wins += 1;
        to.wins += 1;
      } else if (c.winnerCaptainId === 'team_loss') {
        from.losses += 1;
        to.losses += 1;
      } else {
        from.draws += 1;
        to.draws += 1;
      }
      continue;
    }

    if (c.winnerCaptainId === c.fromCaptainId) {
      from.wins += 1;
      to.losses += 1;
    } else if (c.winnerCaptainId === c.toCaptainId) {
      to.wins += 1;
      from.losses += 1;
    } else {
      from.draws += 1;
      to.draws += 1;
    }
  }

  return map;
}

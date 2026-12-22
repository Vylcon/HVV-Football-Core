import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  where,
} from 'firebase/firestore';
import { HOUTHALEN_U12_SQUAD } from '../data/houthalenSquad';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { CaptainPresenceEntry, PresenceStatus } from '../types/game';
import { getChallengeSessionToken } from './challengeService';

const COLLECTION_PATH = 'captainPresence';

export const PRESENCE_HEARTBEAT_MS = 30_000;
export const PRESENCE_TIMEOUT_MS = 65_000;

function isPermissionError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const msg = error.message.toLowerCase();
  return msg.includes('permission') || msg.includes('insufficient');
}

function isOfficialPlayerId(id: string): boolean {
  return HOUTHALEN_U12_SQUAD.some((p) => p.id === id);
}

export async function setCaptainPresence(params: {
  playerId: string;
  playerName: string;
  isOnline: boolean;
  inMatch: boolean;
}): Promise<void> {
  if (!isOfficialPlayerId(params.playerId)) return;
  const path = `${COLLECTION_PATH}/${params.playerId}`;
  const sessionToken = getChallengeSessionToken();
  const cleanName = params.playerName.trim().slice(0, 32) || params.playerId;

  try {
    await setDoc(doc(db, COLLECTION_PATH, params.playerId), {
      playerId: params.playerId,
      playerName: cleanName,
      teamCode: 'HVV_U12',
      sessionToken,
      isOnline: params.isOnline,
      inMatch: params.isOnline ? params.inMatch : false,
      lastSeenAt: serverTimestamp(),
    });
  } catch (error) {
    if (isPermissionError(error)) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }
}

export function subscribeCaptainPresence(
  onUpdate: (entries: Record<string, CaptainPresenceEntry>) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, COLLECTION_PATH),
    where('teamCode', '==', 'HVV_U12'),
    limit(20)
  );

  return onSnapshot(
    q,
    (snap) => {
      const map: Record<string, CaptainPresenceEntry> = {};
      for (const d of snap.docs) {
        const data = d.data();
        const playerId = String(data.playerId || d.id);
        if (!isOfficialPlayerId(playerId)) continue;
        const lastSeenAtMs =
          data.lastSeenAt instanceof Timestamp
            ? data.lastSeenAt.toMillis()
            : Date.now();
        map[playerId] = {
          playerId,
          playerName: String(data.playerName || playerId),
          teamCode: 'HVV_U12',
          sessionToken: String(data.sessionToken || ''),
          isOnline: Boolean(data.isOnline),
          inMatch: Boolean(data.inMatch),
          lastSeenAtMs,
        };
      }
      onUpdate(map);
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

export function resolvePresenceStatus(
  entry: CaptainPresenceEntry | undefined,
  nowMs: number
): PresenceStatus {
  if (!entry || !entry.isOnline) return 'offline';
  if (nowMs - entry.lastSeenAtMs > PRESENCE_TIMEOUT_MS) return 'offline';
  if (entry.inMatch) return 'in_match';
  return 'online';
}

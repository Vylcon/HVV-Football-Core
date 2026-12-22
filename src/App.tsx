import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { matchAudio } from './audio/matchAudio';
import { ChallengeInboxBanner } from './components/ChallengeInboxBanner';
import { ChallengeModal } from './components/ChallengeModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HeaderNav } from './components/HeaderNav';
import { LeaderboardView } from './components/LeaderboardView';
import { MainMenuView } from './components/MainMenuView';
import { MatchView } from './components/MatchView';
import { MultiplayerModal } from './components/MultiplayerModal';
import { ShopView } from './components/ShopView';
import { SquadCardsView } from './components/SquadCardsView';
import { TournamentView } from './components/TournamentView';
import { AwayMultiplayerLineup } from './engine/MatchEngine3D';
import { multiplayerSession } from './services/multiplayerService';
import {
  acceptCaptainChallenge,
  cancelCaptainChallenge,
  computeDuelOutcomeCoins,
  computeDuelRecords,
  createCaptainChallenge,
  declineCaptainChallenge,
  fetchCaptainChallenges,
  finishCaptainChallenge,
  getLocalChallenges,
  subscribeChallengeById,
  subscribeIncomingChallenges,
} from './services/challengeService';
import {
  PRESENCE_HEARTBEAT_MS,
  resolvePresenceStatus,
  setCaptainPresence,
  subscribeCaptainPresence,
} from './services/presenceService';
import {
  DEFAULT_CAPTAIN_ID,
  DEFAULT_FUTSAL_STARTER_IDS,
  DEFAULT_STARTER_IDS,
  HOUTHALEN_U12_SQUAD,
  LIMBURG_OPPONENTS,
} from './data/houthalenSquad';
import { auth, testConnection } from './firebase';
import {
  clearLocalLeaderboardCache,
  createZeroCaptainLeaderboard,
  createZeroPlayerSeasonStats,
  fetchCaptainLeaderboard,
  fetchLeaderboardEntries,
  fetchPlayerSeasonStats,
  getLocalCaptainLeaderboard,
  getLocalLeaderboardEntries,
  getLocalPlayerSeasonStats,
  loadUserSquadConfig,
  reconcileCaptainLeaderboardWithEntries,
  reconcilePlayerStatsWithEntries,
  recordMatchResult,
  resetLeaderboardToZero,
  ResetLeaderboardResult,
  saveUserSquadConfig,
  syncPendingLocalEntries,
} from './services/leaderboardService';
import {
  addCoinsToBalance,
  calculateMatchCoins,
  loadCoinsBalance,
  loadSavedDifficulty,
  saveDifficulty,
} from './services/coinsService';
import {
  equipItemForSquad,
  getTeamAverageOvr,
  hydrateSquadWithShop,
  loadShopState,
  purchasePlayerStatUpgrade,
  purchaseShopItem,
  purchaseTeamStatUpgrade,
  toggleEquipItemForPlayer,
} from './services/shopService';
import {
  applyMatchResultToTournament,
  createNewTournament,
  loadTournamentState,
  saveTournamentState,
} from './services/tournamentService';
import {
  AiDifficulty,
  AppTab,
  CaptainChallenge,
  CaptainLeaderboardStat,
  FormationId,
  LeaderboardEntry,
  LiveScoreboardState,
  MatchMode,
  MultiplayerMode,
  MultiplayerRole,
  MultiplayerRoomState,
  OpponentTeam,
  PlayerProfile,
  PlayerSeasonStat,
  PlayStyleMode,
  PresenceStatus,
  ShopItem,
  ShopState,
  StatKey,
  TournamentMatch,
  TournamentState,
} from './types/game';

interface ActiveMatchConfig {
  mode: 'friendly' | 'tournament';
  matchMode: MatchMode;
  playStyle: PlayStyleMode;
  opponent: OpponentTeam;
  stageLabel: string;
  difficulty: AiDifficulty;
  tournamentMatchId?: string;
  homeStarterIds?: string[];
  homeCaptainId?: string;
  homeFormation?: FormationId;
  durationSeconds?: number;
  multiplayerRole?: MultiplayerRole | null;
  multiplayerMode?: MultiplayerMode | null;
  coopPartnerId?: string | null;
  awayLineup?: AwayMultiplayerLineup | null;
  roomCode?: string | null;
  challengeId?: string | null;
  challengeMeta?: {
    id: string;
    mpMode: MultiplayerMode;
    fromCaptainId: string;
    toCaptainId: string;
  } | null;
}

const LOCAL_SQUAD_CONFIG_KEY = 'hvv_u12_squad_config_v3';
const LOCAL_PLAY_STYLE_KEY = 'hvv_u12_play_style_v1';
const LOCAL_MATCH_MODE_KEY = 'hvv_u12_match_mode_v1';

function loadSavedMatchMode(): MatchMode {
  try {
    return localStorage.getItem(LOCAL_MATCH_MODE_KEY) === 'futsal' ? 'futsal' : 'outdoor';
  } catch {
    return 'outdoor';
  }
}

function loadSavedPlayStyle(): PlayStyleMode {
  try {
    const raw = localStorage.getItem(LOCAL_PLAY_STYLE_KEY);
    return raw === 'draw3d' ? 'draw3d' : 'classic';
  } catch {
    return 'classic';
  }
}

function sanitizeStarterIds(ids: string[], captainId: string): string[] {
  const validIds = new Set(HOUTHALEN_U12_SQUAD.map((p) => p.id));
  const unique = Array.from(new Set(ids.filter((id) => validIds.has(id)))).slice(0, 8);
  for (const defId of DEFAULT_STARTER_IDS) {
    if (unique.length >= 8) break;
    if (!unique.includes(defId)) unique.push(defId);
  }
  // Never place defender Bram in GK slot 0
  if (unique[0] === 'bram') {
    const gkCandidate = unique.findIndex((id) => id === 'robin' || id === 'yahya');
    if (gkCandidate > 0) {
      [unique[0], unique[gkCandidate]] = [unique[gkCandidate], unique[0]];
    } else {
      unique[0] = 'robin';
    }
  }
  return unique;
}

function loadLocalSquadConfig(): {
  captainId: string;
  formation: FormationId;
  starterIds: string[];
} {
  try {
    const raw = localStorage.getItem(LOCAL_SQUAD_CONFIG_KEY);
    if (!raw) {
      return {
        captainId: DEFAULT_CAPTAIN_ID,
        formation: '1-2-3-2',
        starterIds: DEFAULT_STARTER_IDS,
      };
    }
    const parsed = JSON.parse(raw);
    const cap = String(parsed.captainId || DEFAULT_CAPTAIN_ID);
    const prevDefault1 = ['robin', 'bajram', 'bram', 'yahya', 'ilyas', 'hanane', 'elijah', 'shpend'];
    const prevDefault2 = ['robin', 'yunus', 'bram', 'yahya', 'ilyas', 'hanane', 'elijah', 'bajram'];
    const matchesPrevDefault = (arr: string[]) =>
      Array.isArray(parsed.starterIds) &&
      parsed.starterIds.length === 8 &&
      parsed.starterIds.every((id: string, idx: number) => id === arr[idx]);
    const isExactPrevDefault = matchesPrevDefault(prevDefault1) || matchesPrevDefault(prevDefault2);
    const rawStarters = isExactPrevDefault
      ? DEFAULT_STARTER_IDS
      : Array.isArray(parsed.starterIds) && parsed.starterIds.length === 8
        ? parsed.starterIds
        : DEFAULT_STARTER_IDS;
    return {
      captainId: cap,
      formation: (parsed.formation as FormationId) || '1-2-3-2',
      starterIds: sanitizeStarterIds(rawStarters, cap),
    };
  } catch {
    return {
      captainId: DEFAULT_CAPTAIN_ID,
      formation: '1-2-3-2',
      starterIds: DEFAULT_STARTER_IDS,
    };
  }
}

export default function App() {
  const initialConfig = loadLocalSquadConfig();

  const [activeTab, setActiveTab] = useState<AppTab>('menu');
  const [captainId, setCaptainId] = useState<string>(initialConfig.captainId);
  const [formation, setFormation] = useState<FormationId>(initialConfig.formation);
  const [starterIds, setStarterIds] = useState<string[]>(initialConfig.starterIds);
  const [selectedOpponentId, setSelectedOpponentId] = useState<string>(LIMBURG_OPPONENTS[0].id);
  const [matchDurationSeconds, setMatchDurationSeconds] = useState<number>(300);
  const [difficulty, setDifficulty] = useState<AiDifficulty>(() => loadSavedDifficulty());
  const [matchMode, setMatchMode] = useState<MatchMode>(() => loadSavedMatchMode());
  const [futsalFormation, setFutsalFormation] = useState<FormationId>('1-2-1');
  const [futsalStarterIds, setFutsalStarterIds] = useState<string[]>(DEFAULT_FUTSAL_STARTER_IDS);
  const [playStyle, setPlayStyle] = useState<PlayStyleMode>(() => loadSavedPlayStyle());
  const [coinsBalance, setCoinsBalance] = useState<number>(() => loadCoinsBalance());
  const [shopState, setShopState] = useState<ShopState>(() => loadShopState());

  const hydratedSquad = useMemo(
    () => hydrateSquadWithShop(HOUTHALEN_U12_SQUAD, shopState),
    [shopState]
  );

  const teamAvgOvr = useMemo(
    () => getTeamAverageOvr(hydratedSquad, starterIds),
    [hydratedSquad, starterIds]
  );

  const [tournament, setTournament] = useState<TournamentState>(() => loadTournamentState());
  const [activeMatch, setActiveMatch] = useState<ActiveMatchConfig | null>(null);

  const [leaderboardEntries, setLeaderboardEntries] = useState<LeaderboardEntry[]>(() =>
    getLocalLeaderboardEntries()
  );
  const [captainLeaderboard, setCaptainLeaderboard] = useState<CaptainLeaderboardStat[]>(() =>
    reconcileCaptainLeaderboardWithEntries(
      getLocalCaptainLeaderboard(),
      getLocalLeaderboardEntries()
    )
  );
  const [playerSeasonStats, setPlayerSeasonStats] = useState<PlayerSeasonStat[]>(() =>
    reconcilePlayerStatsWithEntries(
      getLocalPlayerSeasonStats(),
      getLocalLeaderboardEntries()
    )
  );
  const [loadingBoard, setLoadingBoard] = useState<boolean>(false);
  const [resettingBoard, setResettingBoard] = useState<boolean>(false);
  const [challenges, setChallenges] = useState<CaptainChallenge[]>(() => getLocalChallenges());
  const [incomingChallenges, setIncomingChallenges] = useState<CaptainChallenge[]>([]);
  const [bannerDismissed, setBannerDismissed] = useState<boolean>(false);
  const [challengeTarget, setChallengeTarget] = useState<PlayerProfile | null>(null);
  const [challengeModalOpen, setChallengeModalOpen] = useState<boolean>(false);
  const [challengeBusy, setChallengeBusy] = useState<boolean>(false);
  const [challengeBusyId, setChallengeBusyId] = useState<string | null>(null);
  const [challengeError, setChallengeError] = useState<string | null>(null);
  const [activeOutgoingChallenge, setActiveOutgoingChallenge] =
    useState<CaptainChallenge | null>(null);
  const activeChallengeMetaRef = useRef<{
    id: string;
    mpMode: MultiplayerMode;
    fromCaptainId: string;
    toCaptainId: string;
  } | null>(null);
  const activeOutgoingRef = useRef<CaptainChallenge | null>(null);
  const autoStartedRoomRef = useRef<string | null>(null);
  const prevPresenceCaptainRef = useRef<{ id: string; name: string } | null>(null);
  const [presenceEntries, setPresenceEntries] = useState<
    Record<string, import('./types/game').CaptainPresenceEntry>
  >({});
  const [presenceNowMs, setPresenceNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    activeOutgoingRef.current = activeOutgoingChallenge;
  }, [activeOutgoingChallenge]);

  const duelRecords = useMemo(() => computeDuelRecords(challenges), [challenges]);

  const presenceStatusMap = useMemo(() => {
    const map: Record<string, PresenceStatus> = {};
    for (const p of HOUTHALEN_U12_SQUAD) {
      map[p.id] = resolvePresenceStatus(presenceEntries[p.id], presenceNowMs);
    }
    return map;
  }, [presenceEntries, presenceNowMs]);

  const onlineOthersCount = useMemo(
    () =>
      HOUTHALEN_U12_SQUAD.filter(
        (p) => p.id !== captainId && presenceStatusMap[p.id] === 'online'
      ).length,
    [captainId, presenceStatusMap]
  );

  const [toast, setToast] = useState<string | null>(null);
  const [deepLinkRoomCode, setDeepLinkRoomCode] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const raw = new URLSearchParams(window.location.search).get('room') || '';
    const cleaned = raw.replace(/\D/g, '').slice(0, 4);
    return cleaned.length === 4 ? cleaned : null;
  });
  const [multiplayerOpen, setMultiplayerOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const raw = new URLSearchParams(window.location.search).get('room') || '';
    return /^\d{4}$/.test(raw);
  });

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3800);
  }, []);

  const refreshLeaderboard = useCallback(async () => {
    setLoadingBoard(true);
    try {
      const [captains, entries, stats, chalList] = await Promise.all([
        fetchCaptainLeaderboard(),
        fetchLeaderboardEntries(),
        fetchPlayerSeasonStats(),
        fetchCaptainChallenges(),
      ]);
      setLeaderboardEntries(entries);
      setCaptainLeaderboard(reconcileCaptainLeaderboardWithEntries(captains, entries));
      setPlayerSeasonStats(reconcilePlayerStatsWithEntries(stats, entries));
      setChallenges(chalList);
    } finally {
      setLoadingBoard(false);
    }
  }, []);

  // Startup connection check + automatic no-login sync
  useEffect(() => {
    testConnection()
      .then(async (connected) => {
        if (connected) {
          const synced = await syncPendingLocalEntries();
          if (synced > 0) {
            showToast(`${synced} lokale wedstrijd(en) gesynchroniseerd naar het klassement.`);
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        refreshLeaderboard();
      });

    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      if (nextUser && nextUser.emailVerified) {
        try {
          const cloudCfg = await loadUserSquadConfig();
          if (cloudCfg && cloudCfg.starterIds.length === 8) {
            setCaptainId(cloudCfg.captainId);
            setFormation(cloudCfg.formation);
            setStarterIds(sanitizeStarterIds(cloudCfg.starterIds, cloudCfg.captainId));
          }
        } catch {
          // handled gracefully by local fallback
        }
      }
    });

    return () => unsub();
  }, [refreshLeaderboard, showToast]);

  const persistSquadConfig = useCallback(
    (nextCap: string, nextForm: FormationId, nextStarters: string[]) => {
      try {
        localStorage.setItem(
          LOCAL_SQUAD_CONFIG_KEY,
          JSON.stringify({
            captainId: nextCap,
            formation: nextForm,
            starterIds: nextStarters,
          })
        );
      } catch {
        // ignore storage errors
      }
      if (auth.currentUser?.emailVerified) {
        saveUserSquadConfig(nextCap, nextForm, nextStarters).catch(() => {});
      }
    },
    []
  );

  const handleSelectCaptain = (id: string) => {
    matchAudio.unlock();
    matchAudio.playUiSelect();
    setCaptainId(id);
    // Ensure captain is in the starting 8
    let nextStarters = [...starterIds];
    if (!nextStarters.includes(id)) {
      const swapIdx = nextStarters.length - 1;
      nextStarters[swapIdx] = id;
      nextStarters = sanitizeStarterIds(nextStarters, id);
      setStarterIds(nextStarters);
    }
    if (matchMode === 'futsal' && !futsalStarterIds.includes(id)) {
      const nextFutsal = [...futsalStarterIds];
      nextFutsal[nextFutsal.length - 1] = id;
      if (nextFutsal[0] === 'bram') {
        const gkIdx = nextFutsal.findIndex((pId) => pId === 'robin' || pId === 'yahya');
        if (gkIdx > 0) [nextFutsal[0], nextFutsal[gkIdx]] = [nextFutsal[gkIdx], nextFutsal[0]];
        else nextFutsal[0] = 'robin';
      }
      setFutsalStarterIds(nextFutsal);
    }
    persistSquadConfig(id, formation, nextStarters);
    const playerName = HOUTHALEN_U12_SQUAD.find((p) => p.id === id)?.name || id;
    showToast(`${playerName} gekozen als Kapitein (C).`);
  };

  const handleSelectFormation = (nextFormation: FormationId) => {
    matchAudio.playUiSelect();
    if (nextFormation === '1-2-1' || nextFormation === '1-2-2' || nextFormation === '1-3-1') {
      setFutsalFormation(nextFormation);
      return;
    }
    setFormation(nextFormation);
    persistSquadConfig(captainId, nextFormation, starterIds);
  };

  const handleToggleStarter = (id: string) => {
    matchAudio.playUiSelect();
    if (starterIds.includes(id)) {
      if (id === captainId) {
        showToast('Kies eerst een andere kapitein voordat je deze speler op de bank zet.');
        return;
      }
      if (starterIds[0] === id) {
        showToast('Kies eerst een andere doelman (Robin of Yahya) voordat je de keeper wisselt.');
        return;
      }
      const replacement = HOUTHALEN_U12_SQUAD.find(
        (p) => !starterIds.includes(p.id) && p.role !== 'DM'
      ) || HOUTHALEN_U12_SQUAD.find((p) => !starterIds.includes(p.id));
      if (!replacement) return;
      const next = starterIds.map((s) => (s === id ? replacement.id : s));
      setStarterIds(next);
      persistSquadConfig(captainId, formation, next);
      showToast(`${replacement.name} ingebracht in de basis 8.`);
    } else {
      // Swap into the last non-captain outfield slot
      let swapIdx = starterIds.length - 1;
      while (swapIdx > 1 && starterIds[swapIdx] === captainId) {
        swapIdx--;
      }
      const next = [...starterIds];
      const replacedName =
        HOUTHALEN_U12_SQUAD.find((p) => p.id === next[swapIdx])?.name || '';
      const addedName = HOUTHALEN_U12_SQUAD.find((p) => p.id === id)?.name || '';
      next[swapIdx] = id;
      setStarterIds(next);
      persistSquadConfig(captainId, formation, next);
      showToast(`${addedName} in de basis (voor ${replacedName}).`);
    }
  };

  const handleSelectGoalkeeper = (gkId: string) => {
    matchAudio.unlock();
    matchAudio.playUiSelect();
    if (gkId === 'bram') {
      showToast('Bram is verdediger, geen doelman.');
      return;
    }
    if (starterIds[0] === gkId) {
      const gkName = HOUTHALEN_U12_SQUAD.find((p) => p.id === gkId)?.name || gkId;
      showToast(`${gkName} staat al als doelman onder de lat.`);
      return;
    }

    const next = [...starterIds];
    const existingIdx = next.indexOf(gkId);
    if (existingIdx > 0) {
      // Swap current GK (slot 0) with the chosen player's outfield slot
      const prevGk = next[0];
      next[0] = gkId;
      next[existingIdx] = prevGk;
    } else {
      // Chosen GK is on the bench: put them in goal, keep captain on pitch if slot 0 was captain
      if (next[0] === captainId) {
        const prevGk = next[0];
        next[0] = gkId;
        const outIdx = next.length - 1;
        next[outIdx] = prevGk;
      } else {
        next[0] = gkId;
      }
    }

    setStarterIds(next);
    persistSquadConfig(captainId, formation, next);
    const gkName = HOUTHALEN_U12_SQUAD.find((p) => p.id === gkId)?.name || gkId;
    showToast(`${gkName} gekozen als doelman (DM).`);
  };

  const handleSelectDifficulty = (nextDiff: AiDifficulty) => {
    matchAudio.playUiSelect();
    setDifficulty(nextDiff);
    saveDifficulty(nextDiff);
  };

  const handleSelectMatchMode = (nextMode: MatchMode) => {
    matchAudio.unlock();
    matchAudio.playUiSelect();
    setMatchMode(nextMode);
    try {
      localStorage.setItem(LOCAL_MATCH_MODE_KEY, nextMode);
    } catch {
      // ignore storage errors
    }
    showToast(
      nextMode === 'futsal'
        ? 'Zaalvoetbal 5v5 gekozen: Sporthal Houthalen met boarding & plofbal!'
        : 'Veldvoetbal 8v8 gekozen: Mijnstadion kunstgras.'
    );
  };

  const handleSelectPlayStyle = (nextStyle: PlayStyleMode) => {
    matchAudio.unlock();
    matchAudio.playUiSelect();
    setPlayStyle(nextStyle);
    try {
      localStorage.setItem(LOCAL_PLAY_STYLE_KEY, nextStyle);
    } catch {
      // ignore storage errors
    }
  };

  const handleUpgradePlayerStat = (playerId: string, stat: StatKey) => {
    matchAudio.unlock();
    const basePlayer = HOUTHALEN_U12_SQUAD.find((p) => p.id === playerId);
    if (!basePlayer) return;
    const res = purchasePlayerStatUpgrade(shopState, basePlayer, stat);
    if (!res.ok) {
      showToast(res.reason || 'Onvoldoende munten.');
      return;
    }
    matchAudio.playCoinPurchase();
    setShopState(res.nextState);
    setCoinsBalance(res.newBalance);
    showToast(`${basePlayer.name} getraind! Stat verhoogd naar ${res.newValue}.`);
  };

  const handleUpgradeTeamStat = (stat: StatKey) => {
    matchAudio.unlock();
    const res = purchaseTeamStatUpgrade(shopState, HOUTHALEN_U12_SQUAD, starterIds, stat);
    if (!res.ok) {
      showToast(res.reason || 'Onvoldoende munten.');
      return;
    }
    matchAudio.playCoinPurchase();
    setShopState(res.nextState);
    setCoinsBalance(res.newBalance);
    showToast(`Hele Basis 8 (+${res.upgradedCount} spelers) getraind!`);
  };

  const handleBuyShopItem = (item: ShopItem, equipPlayerId: string) => {
    matchAudio.unlock();
    const targetPlayer = hydratedSquad.find((p) => p.id === equipPlayerId);
    const shouldAutoEquip =
      item.appliesTo === 'goalkeeper'
        ? targetPlayer?.role === 'DM' || starterIds[0] === equipPlayerId
        : true;
    const res = purchaseShopItem(
      shopState,
      item,
      shouldAutoEquip ? equipPlayerId : undefined
    );
    if (!res.ok) {
      showToast(res.reason || 'Onvoldoende munten.');
      return;
    }
    matchAudio.playCoinPurchase();
    setShopState(res.nextState);
    setCoinsBalance(res.newBalance);
    showToast(
      shouldAutoEquip && targetPlayer
        ? `${item.name} gekocht en aangetrokken bij ${targetPlayer.name}!`
        : `${item.name} gekocht voor je clubwinkel!`
    );
  };

  const handleToggleEquipShopItem = (item: ShopItem, playerId: string) => {
    matchAudio.unlock();
    matchAudio.playEquipItem();
    const nextState = toggleEquipItemForPlayer(shopState, item, playerId);
    setShopState(nextState);
    const pName = hydratedSquad.find((p) => p.id === playerId)?.name || 'Speler';
    showToast(`${item.name} aangepast voor ${pName}.`);
  };

  const handleEquipShopItemForTeam = (item: ShopItem) => {
    matchAudio.unlock();
    matchAudio.playEquipItem();
    const nextState = equipItemForSquad(shopState, item, hydratedSquad);
    setShopState(nextState);
    showToast(
      item.appliesTo === 'goalkeeper'
        ? `${item.name} aangetrokken bij beide doelmannen!`
        : `${item.name} aangetrokken bij alle 14 spelers!`
    );
  };

  const handleStartFriendly = () => {
    matchAudio.unlock();
    const opponent =
      LIMBURG_OPPONENTS.find((o) => o.id === selectedOpponentId) || LIMBURG_OPPONENTS[0];
    const isFutsal = matchMode === 'futsal';
    let homeStarterIds = starterIds;
    let homeCaptainId = captainId;
    if (isFutsal) {
      homeStarterIds = [...futsalStarterIds];
      if (!homeStarterIds.includes(captainId)) {
        homeStarterIds[homeStarterIds.length - 1] = captainId;
      }
      if (homeStarterIds[0] === 'bram') {
        const gkIdx = homeStarterIds.findIndex((id) => id === 'robin' || id === 'yahya');
        if (gkIdx > 0) [homeStarterIds[0], homeStarterIds[gkIdx]] = [homeStarterIds[gkIdx], homeStarterIds[0]];
        else homeStarterIds[0] = 'robin';
      }
      homeCaptainId = captainId;
    }
    setActiveMatch({
      mode: 'friendly',
      matchMode,
      playStyle,
      opponent,
      stageLabel: isFutsal
        ? 'Zaalvoetbal 5v5 · Sporthal Houthalen'
        : playStyle === 'draw3d'
          ? '3D Lijn-Tactiek 8v8'
          : 'Vriendschappelijke 8v8',
      difficulty,
      homeStarterIds,
      homeCaptainId,
      homeFormation: isFutsal ? futsalFormation : formation,
    });
  };

  const handlePlayTournamentMatch = (
    match: TournamentMatch,
    opponent: OpponentTeam,
    stageLabel: string
  ) => {
    matchAudio.unlock();
    setActiveMatch({
      mode: 'tournament',
      matchMode: 'outdoor',
      playStyle,
      opponent,
      stageLabel,
      difficulty,
      tournamentMatchId: match.id,
    });
  };

  const handleFinishMatch = async (finalState: LiveScoreboardState) => {
    const matchInfo = activeMatch;
    if (!matchInfo) return;

    if (matchInfo.mode === 'tournament' && matchInfo.tournamentMatchId) {
      const updated = applyMatchResultToTournament(
        tournament,
        matchInfo.tournamentMatchId,
        finalState.homeScore,
        finalState.awayScore,
        finalState.penaltyShootout?.winner ?? null
      );
      setTournament(updated);
    }

    const statsForBoard: LiveScoreboardState =
      matchInfo.multiplayerRole === 'guest' && matchInfo.multiplayerMode !== 'coop'
        ? {
            ...finalState,
            homeScore: finalState.awayScore,
            awayScore: finalState.homeScore,
            homePossessionPct: 100 - finalState.homePossessionPct,
          }
        : finalState;

    const coinsBreakdown = calculateMatchCoins(
      statsForBoard,
      matchInfo.mode,
      matchInfo.stageLabel
    );
    const updatedCoins = addCoinsToBalance(coinsBreakdown.totalCoins);
    setCoinsBalance(updatedCoins);

    let syncedToCloud = false;
    try {
      const res = await recordMatchResult({
        scoreboard: statsForBoard,
        mode: matchInfo.mode,
        tournamentStage: matchInfo.stageLabel,
      });
      syncedToCloud = res.syncedToCloud;
    } catch {
      syncedToCloud = false;
    }

    let coinsTotal = coinsBreakdown.totalCoins;
    let duelToastPrefix = '';
    const duelMeta = matchInfo.challengeMeta || null;
    if (duelMeta && matchInfo.multiplayerRole) {
      const isHost = matchInfo.multiplayerRole === 'host';
      const outcomeInfo = computeDuelOutcomeCoins({
        mpMode: duelMeta.mpMode,
        isHost,
        hostScore: finalState.homeScore,
        awayScore: finalState.awayScore,
        penaltyWinner: finalState.penaltyShootout?.winner ?? null,
      });
      const withDuelCoins = addCoinsToBalance(outcomeInfo.bonusCoins);
      setCoinsBalance(withDuelCoins);
      coinsTotal += outcomeInfo.bonusCoins;
      if (isHost) {
        await finishCaptainChallenge({
          challengeId: duelMeta.id,
          mpMode: duelMeta.mpMode,
          fromCaptainId: duelMeta.fromCaptainId,
          toCaptainId: duelMeta.toCaptainId,
          hostScore: finalState.homeScore,
          awayScore: finalState.awayScore,
          penaltyWinner: finalState.penaltyShootout?.winner ?? null,
        }).catch(() => {});
      }
      activeChallengeMetaRef.current = null;
      duelToastPrefix =
        outcomeInfo.outcome === 'win'
          ? `Duel gewonnen (+${outcomeInfo.bonusCoins} bonus)! `
          : outcomeInfo.outcome === 'draw'
            ? `Duel gelijkspel (+${outcomeInfo.bonusCoins} bonus)! `
            : `Duel gespeeld (+${outcomeInfo.bonusCoins} bonus)! `;
    }

    if (matchInfo.multiplayerRole) {
      multiplayerSession.leaveRoom();
    }

    await refreshLeaderboard();
    setActiveMatch(null);
    setActiveTab(matchInfo.mode === 'tournament' ? 'tournament' : 'leaderboard');
    showToast(
      syncedToCloud
        ? `${duelToastPrefix}+${coinsTotal} munten verdiend! Punten opgeslagen voor Kapitein ${finalState.activeCaptainName}.`
        : `${duelToastPrefix}+${coinsTotal} munten verdiend! Wedstrijd lokaal bewaard.`
    );
  };

  const handleMultiplayerMatchStarted = useCallback((room: MultiplayerRoomState) => {
    matchAudio.unlock();
    const role: MultiplayerRole = multiplayerSession.getRole() || 'host';
    const mpMode: MultiplayerMode = room.mode || '1v1';
    const resolveStarters = (ids: string[], capId: string): PlayerProfile[] => {
      const safe = sanitizeStarterIds(ids, capId);
      return safe
        .map((id) => hydratedSquad.find((p) => p.id === id))
        .filter((p): p is PlayerProfile => Boolean(p));
    };

    const hostStarters = sanitizeStarterIds(room.host.starterIds, room.host.captainId);

    setMultiplayerOpen(false);
    setChallengeModalOpen(false);
    setActiveOutgoingChallenge(null);
    activeOutgoingRef.current = null;
    autoStartedRoomRef.current = null;
    setDeepLinkRoomCode(null);
    if (typeof window !== 'undefined' && window.location.search.includes('room=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }

    const challengeMeta = activeChallengeMetaRef.current;

    if (mpMode === 'coop') {
      const coopOpponent =
        LIMBURG_OPPONENTS.find((o) => o.id === room.opponentId) || LIMBURG_OPPONENTS[0];
      const coopDifficulty: AiDifficulty = room.difficulty || 'normal';
      const coopPartnerId = room.guest?.captainId || null;

      setActiveMatch({
        mode: 'friendly',
        matchMode: 'outdoor',
        playStyle: 'classic',
        opponent: coopOpponent,
        stageLabel: challengeMeta
          ? `Duel Co-op Kamer ${room.roomCode}`
          : `Co-Op Kamer ${room.roomCode}`,
        difficulty: coopDifficulty,
        homeStarterIds: hostStarters,
        homeCaptainId: room.host.captainId,
        homeFormation: room.host.formation,
        durationSeconds: room.durationSeconds,
        multiplayerRole: role,
        multiplayerMode: 'coop',
        coopPartnerId,
        awayLineup: null,
        roomCode: room.roomCode,
        challengeId: challengeMeta?.id ?? null,
        challengeMeta,
      });
      return;
    }

    const awayGuest = room.guest || room.host;
    const awayLineup: AwayMultiplayerLineup = {
      starters: resolveStarters(awayGuest.starterIds, awayGuest.captainId),
      formation: awayGuest.formation,
      captainId: awayGuest.captainId,
      captainName: awayGuest.captainName,
    };

    const awayOpponent: OpponentTeam = {
      id: 'mp-away',
      name: `${awayGuest.captainName} XI`,
      shortName: awayGuest.captainName.slice(0, 3).toUpperCase(),
      rating: 74,
      primaryColor: '#1D4ED8',
      secondaryColor: '#F8FAFC',
      gkColor: '#F97316',
      style: '1v1 Live Tegenstander',
    };

    setActiveMatch({
      mode: 'friendly',
      matchMode: 'outdoor',
      playStyle: 'classic',
      opponent: awayOpponent,
      stageLabel: challengeMeta
        ? `Duel 1v1 Kamer ${room.roomCode}`
        : `1v1 Kamer ${room.roomCode}`,
      difficulty: 'normal',
      homeStarterIds: hostStarters,
      homeCaptainId: room.host.captainId,
      homeFormation: room.host.formation,
      durationSeconds: room.durationSeconds,
      multiplayerRole: role,
      multiplayerMode: '1v1',
      awayLineup,
      roomCode: room.roomCode,
      challengeId: challengeMeta?.id ?? null,
      challengeMeta,
    });
  }, [hydratedSquad]);

  // Subscribe to all captains' live presence & tick local expiry check every 15s
  useEffect(() => {
    const unsub = subscribeCaptainPresence(
      (nextMap) => {
        setPresenceEntries(nextMap);
        setPresenceNowMs(Date.now());
      },
      () => {}
    );
    const tickTimer = window.setInterval(() => {
      setPresenceNowMs(Date.now());
    }, 15_000);
    return () => {
      unsub();
      window.clearInterval(tickTimer);
    };
  }, []);

  // Broadcast current captain heartbeat every 30s while visible + mark offline on close/switch
  useEffect(() => {
    const currentName =
      HOUTHALEN_U12_SQUAD.find((p) => p.id === captainId)?.name || captainId;
    const inMatch = Boolean(activeMatch);

    const prev = prevPresenceCaptainRef.current;
    if (prev && prev.id !== captainId) {
      setCaptainPresence({
        playerId: prev.id,
        playerName: prev.name,
        isOnline: false,
        inMatch: false,
      }).catch(() => {});
    }
    prevPresenceCaptainRef.current = { id: captainId, name: currentName };

    const sendHeartbeat = () => {
      if (document.visibilityState === 'visible') {
        setCaptainPresence({
          playerId: captainId,
          playerName: currentName,
          isOnline: true,
          inMatch,
        }).catch(() => {});
      }
    };

    const sendOffline = () => {
      setCaptainPresence({
        playerId: captainId,
        playerName: currentName,
        isOnline: false,
        inMatch: false,
      }).catch(() => {});
    };

    sendHeartbeat();
    const interval = window.setInterval(sendHeartbeat, PRESENCE_HEARTBEAT_MS);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        sendHeartbeat();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', sendOffline);
    window.addEventListener('beforeunload', sendOffline);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', sendOffline);
      window.removeEventListener('beforeunload', sendOffline);
    };
  }, [captainId, activeMatch]);

  // Listen for live incoming challenges targeting the current captain (paused during active match)
  useEffect(() => {
    if (activeMatch) return;
    setBannerDismissed(false);
    const unsub = subscribeIncomingChallenges(
      captainId,
      (list) => {
        setIncomingChallenges(list);
        if (list.length > 0) {
          setBannerDismissed(false);
        }
      },
      () => {}
    );
    return () => unsub();
  }, [captainId, activeMatch]);

  // Watch the challenger's active outgoing challenge so we react on accept/decline
  useEffect(() => {
    if (!activeOutgoingChallenge || activeOutgoingChallenge.status !== 'pending') return;
    const unsub = subscribeChallengeById(activeOutgoingChallenge.id, (next) => {
      if (!next) return;
      if (next.status === 'declined') {
        multiplayerSession.leaveRoom();
        setActiveOutgoingChallenge(null);
        activeChallengeMetaRef.current = null;
        setChallengeModalOpen(false);
        showToast(`${next.toCaptainName} heeft je uitdaging geweigerd.`);
      } else if (next.status === 'cancelled' || next.status === 'expired') {
        multiplayerSession.leaveRoom();
        setActiveOutgoingChallenge(null);
        activeChallengeMetaRef.current = null;
      } else if (next.status === 'accepted') {
        setActiveOutgoingChallenge(next);
        showToast(`${next.toCaptainName} heeft geaccepteerd! Match start...`);
      }
    });
    return () => unsub();
  }, [activeOutgoingChallenge, showToast]);

  const handleOpenChallengeModal = useCallback((target: PlayerProfile) => {
    if (target.id === captainId) {
      showToast('Kies eerst een andere kapitein om uit te dagen.');
      return;
    }
    const targetStatus = presenceStatusMap[target.id] || 'offline';
    if (targetStatus === 'offline') {
      showToast(`${target.name} is op dit moment offline.`);
      return;
    }
    if (targetStatus === 'in_match') {
      showToast(`${target.name} zit op dit moment in een wedstrijd.`);
      return;
    }
    setChallengeTarget(target);
    setChallengeError(null);
    setChallengeModalOpen(true);
  }, [captainId, presenceStatusMap, showToast]);

  const handleSendChallenge = useCallback(
    async (opts: {
      targetPlayer: PlayerProfile;
      mpMode: MultiplayerMode;
      durationSeconds: number;
      difficulty: AiDifficulty;
      opponentId: string;
    }) => {
      const targetStatus = presenceStatusMap[opts.targetPlayer.id] || 'offline';
      if (targetStatus !== 'online') {
        setChallengeError(
          targetStatus === 'in_match'
            ? `${opts.targetPlayer.name} zit nu in een wedstrijd.`
            : `${opts.targetPlayer.name} is nu offline.`
        );
        return;
      }
      matchAudio.unlock();
      setChallengeBusy(true);
      setChallengeError(null);
      autoStartedRoomRef.current = null;

      try {
        const currentName =
          hydratedSquad.find((p) => p.id === captainId)?.name || 'Elijah';

        multiplayerSession.setCallbacks({
          onRoomState: (nextRoom) => {
            const pendingChal = activeOutgoingRef.current;
            if (
              pendingChal &&
              nextRoom.roomCode === pendingChal.roomCode &&
              nextRoom.guest &&
              multiplayerSession.getRole() === 'host' &&
              autoStartedRoomRef.current !== nextRoom.roomCode
            ) {
              autoStartedRoomRef.current = nextRoom.roomCode;
              window.setTimeout(() => {
                multiplayerSession.startMatch().catch(() => {});
              }, 250);
            }
          },
          onMatchStarted: handleMultiplayerMatchStarted,
          onError: (msg) => {
            setChallengeError(msg);
          },
          onRoomClosed: () => {
            if (activeOutgoingRef.current) {
              setActiveOutgoingChallenge(null);
              activeChallengeMetaRef.current = null;
            }
          },
        });

        const room = await multiplayerSession.createRoom(
          {
            captainId,
            captainName: currentName,
            formation,
            starterIds,
          },
          opts.durationSeconds,
          {
            mode: opts.mpMode,
            difficulty: opts.difficulty,
            opponentId: opts.opponentId,
          }
        );

        const chal = await createCaptainChallenge({
          fromCaptainId: captainId,
          fromCaptainName: currentName,
          toCaptainId: opts.targetPlayer.id,
          toCaptainName: opts.targetPlayer.name,
          roomCode: room.roomCode,
          mpMode: opts.mpMode,
          matchMode: 'outdoor',
          difficulty: opts.difficulty,
          opponentId: opts.opponentId,
          durationSeconds: opts.durationSeconds,
        });

        activeChallengeMetaRef.current = {
          id: chal.id,
          mpMode: chal.mpMode,
          fromCaptainId: chal.fromCaptainId,
          toCaptainId: chal.toCaptainId,
        };
        setActiveOutgoingChallenge(chal);
        setChallenges((prev) => [chal, ...prev.filter((c) => c.id !== chal.id)]);
        showToast(`Uitdaging verstuurd naar ${opts.targetPlayer.name}!`);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Uitdaging versturen mislukt.';
        setChallengeError(msg);
      } finally {
        setChallengeBusy(false);
      }
    },
    [captainId, formation, hydratedSquad, starterIds, presenceStatusMap, handleMultiplayerMatchStarted, showToast]
  );

  const handleCancelChallenge = useCallback(
    async (chal: CaptainChallenge) => {
      setChallengeBusy(true);
      setChallengeBusyId(chal.id);
      try {
        await cancelCaptainChallenge(chal.id);
        if (activeOutgoingRef.current?.id === chal.id) {
          multiplayerSession.leaveRoom();
          setActiveOutgoingChallenge(null);
          activeChallengeMetaRef.current = null;
          setChallengeModalOpen(false);
        }
        setChallenges((prev) =>
          prev.map((c) => (c.id === chal.id ? { ...c, status: 'cancelled' } : c))
        );
        showToast('Uitdaging geannuleerd.');
      } catch {
        showToast('Kon uitdaging niet annuleren.');
      } finally {
        setChallengeBusy(false);
        setChallengeBusyId(null);
      }
    },
    [showToast]
  );

  const handleAcceptChallenge = useCallback(
    async (chal: CaptainChallenge) => {
      matchAudio.unlock();
      setChallengeBusyId(chal.id);
      try {
        const currentName =
          hydratedSquad.find((p) => p.id === captainId)?.name || 'Elijah';
        activeChallengeMetaRef.current = {
          id: chal.id,
          mpMode: chal.mpMode,
          fromCaptainId: chal.fromCaptainId,
          toCaptainId: chal.toCaptainId,
        };

        await acceptCaptainChallenge(chal.id);
        setIncomingChallenges((prev) => prev.filter((c) => c.id !== chal.id));

        multiplayerSession.setCallbacks({
          onMatchStarted: handleMultiplayerMatchStarted,
          onError: (msg) => {
            showToast(msg);
          },
          onRoomClosed: () => {
            activeChallengeMetaRef.current = null;
          },
        });

        await multiplayerSession.joinRoom(chal.roomCode, {
          captainId,
          captainName: currentName,
          formation,
          starterIds,
        });
        showToast(`Verbonden met ${chal.fromCaptainName}! Wedstrijd start...`);
      } catch {
        activeChallengeMetaRef.current = null;
        showToast('Kamer is niet meer actief. Vraag om een nieuwe uitdaging.');
      } finally {
        setChallengeBusyId(null);
      }
    },
    [captainId, formation, hydratedSquad, starterIds, handleMultiplayerMatchStarted, showToast]
  );

  const handleDeclineChallenge = useCallback(
    async (chal: CaptainChallenge) => {
      setChallengeBusyId(chal.id);
      try {
        await declineCaptainChallenge(chal.id);
        setIncomingChallenges((prev) => prev.filter((c) => c.id !== chal.id));
        setChallenges((prev) =>
          prev.map((c) => (c.id === chal.id ? { ...c, status: 'declined' } : c))
        );
        showToast(`Uitdaging van ${chal.fromCaptainName} geweigerd.`);
      } catch {
        showToast('Weigeren mislukt.');
      } finally {
        setChallengeBusyId(null);
      }
    },
    [showToast]
  );

  const handleSyncPending = async () => {
    const count = await syncPendingLocalEntries();
    await refreshLeaderboard();
    showToast(
      count > 0
        ? `${count} wedstrijd(en) naar de cloud gesynchroniseerd.`
        : 'Alles is al gesynchroniseerd.'
    );
  };

  const handleResetLeaderboard = useCallback(async (): Promise<ResetLeaderboardResult> => {
    setResettingBoard(true);
    try {
      const result = await resetLeaderboardToZero();
      if (!result.ok) {
        return result;
      }
      setLeaderboardEntries([]);
      setCaptainLeaderboard(createZeroCaptainLeaderboard());
      setPlayerSeasonStats(createZeroPlayerSeasonStats());
      setChallenges([]);
      setIncomingChallenges([]);
      showToast('Iedereen staat weer op 0 in het leaderboard.');
      return result;
    } finally {
      setResettingBoard(false);
    }
  }, [showToast]);

  const handleClearLocalLeaderboard = useCallback(() => {
    clearLocalLeaderboardCache();
    setLeaderboardEntries([]);
    setCaptainLeaderboard(createZeroCaptainLeaderboard());
    setPlayerSeasonStats(createZeroPlayerSeasonStats());
    setChallenges([]);
    showToast('Lokale cache gewist. Vernieuw om de cloudstand te zien.');
  }, [showToast]);

  const captainName =
    hydratedSquad.find((p) => p.id === captainId)?.name || 'Elijah';
  const pendingCount = leaderboardEntries.filter((e) => e.pendingSync).length;

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-[#0B1018] text-slate-100 flex flex-col">
        {activeMatch ? (
          <MatchView
            squad={hydratedSquad}
            starterIds={activeMatch.homeStarterIds || starterIds}
            formation={activeMatch.homeFormation || formation}
            captainId={activeMatch.homeCaptainId || captainId}
            opponent={activeMatch.opponent}
            matchDurationSeconds={activeMatch.durationSeconds || matchDurationSeconds}
            difficulty={activeMatch.difficulty}
            matchMode={activeMatch.matchMode}
            mode={activeMatch.mode}
            playStyle={activeMatch.playStyle}
            stageLabel={activeMatch.stageLabel}
            multiplayerRole={activeMatch.multiplayerRole || null}
            multiplayerMode={activeMatch.multiplayerMode || null}
            coopPartnerId={activeMatch.coopPartnerId || null}
            awayLineup={activeMatch.awayLineup || null}
            roomCode={activeMatch.roomCode || null}
            onUpdateLineup={(nextStarters, nextCap) => {
              if (activeMatch.multiplayerRole) return;
              if (activeMatch.matchMode === 'futsal') {
                setFutsalStarterIds(nextStarters.slice(0, 5));
                setCaptainId(nextCap);
                return;
              }
              setStarterIds(nextStarters);
              setCaptainId(nextCap);
              persistSquadConfig(nextCap, formation, nextStarters);
            }}
            onFinishMatch={handleFinishMatch}
            onExitMatch={() => {
              if (activeMatch.multiplayerRole) {
                multiplayerSession.leaveRoom();
              }
              setActiveMatch(null);
            }}
          />
        ) : (
          <>
            <HeaderNav
              activeTab={activeTab}
              coinsBalance={coinsBalance}
              pendingChallengeCount={incomingChallenges.length}
              onSelectTab={(tab) => {
                setActiveTab(tab);
                if (tab === 'leaderboard') {
                  refreshLeaderboard();
                }
              }}
              onQuickKickoff={handleStartFriendly}
            />

            {!bannerDismissed && incomingChallenges.length > 0 && (
              <ChallengeInboxBanner
                challenges={incomingChallenges}
                currentCaptainName={captainName}
                busyId={challengeBusyId}
                onAccept={handleAcceptChallenge}
                onDecline={handleDeclineChallenge}
                onDismiss={() => setBannerDismissed(true)}
              />
            )}

            <main className="flex-1">
              {activeTab === 'menu' && (
                <MainMenuView
                  squad={hydratedSquad}
                  captainId={captainId}
                  starterIds={matchMode === 'futsal' ? futsalStarterIds : starterIds}
                  formation={matchMode === 'futsal' ? futsalFormation : formation}
                  selectedOpponentId={selectedOpponentId}
                  matchMinutes={matchDurationSeconds}
                  difficulty={difficulty}
                  matchMode={matchMode}
                  playStyle={playStyle}
                  coinsBalance={coinsBalance}
                  seasonStats={playerSeasonStats}
                  onSelectCaptain={handleSelectCaptain}
                  onSelectGoalkeeper={(gkId) => {
                    if (matchMode === 'futsal') {
                      if (gkId === 'bram') {
                        showToast('Bram is verdediger, geen doelman.');
                        return;
                      }
                      setFutsalStarterIds((prev) => {
                        const next = [...prev];
                        const idx = next.indexOf(gkId);
                        if (idx > 0) [next[0], next[idx]] = [next[idx], next[0]];
                        else next[0] = gkId;
                        return next;
                      });
                      const gkName = HOUTHALEN_U12_SQUAD.find((p) => p.id === gkId)?.name || gkId;
                      showToast(`${gkName} gekozen als zaaldoelman (DM).`);
                      return;
                    }
                    handleSelectGoalkeeper(gkId);
                  }}
                  onSelectOpponent={setSelectedOpponentId}
                  onSelectFormation={handleSelectFormation}
                  onSelectDuration={setMatchDurationSeconds}
                  onSelectDifficulty={handleSelectDifficulty}
                  onSelectMatchMode={handleSelectMatchMode}
                  onSelectPlayStyle={handleSelectPlayStyle}
                  onStartFriendly={handleStartFriendly}
                  onOpenTournament={() => setActiveTab('tournament')}
                  onOpenCards={() => setActiveTab('cards')}
                  onOpenShop={() => setActiveTab('shop')}
                  onOpenMultiplayer={() => setMultiplayerOpen(true)}
                  incomingChallenges={incomingChallenges}
                  onlineOthersCount={onlineOthersCount}
                  challengeBusyId={challengeBusyId}
                  onAcceptChallenge={handleAcceptChallenge}
                  onDeclineChallenge={handleDeclineChallenge}
                  onOpenLeaderboard={() => {
                    setActiveTab('leaderboard');
                    refreshLeaderboard();
                  }}
                />
              )}

              {activeTab === 'cards' && (
                <SquadCardsView
                  squad={hydratedSquad}
                  captainId={captainId}
                  starterIds={starterIds}
                  formation={formation}
                  seasonStats={playerSeasonStats}
                  onSelectCaptain={handleSelectCaptain}
                  onSelectGoalkeeper={handleSelectGoalkeeper}
                  onToggleStarter={handleToggleStarter}
                  onSelectFormation={handleSelectFormation}
                  onOpenShop={() => setActiveTab('shop')}
                />
              )}

              {activeTab === 'shop' && (
                <ShopView
                  baseSquad={HOUTHALEN_U12_SQUAD}
                  hydratedSquad={hydratedSquad}
                  captainId={captainId}
                  starterIds={starterIds}
                  coinsBalance={coinsBalance}
                  shopState={shopState}
                  onUpgradeStat={handleUpgradePlayerStat}
                  onUpgradeTeamStat={handleUpgradeTeamStat}
                  onBuyItem={handleBuyShopItem}
                  onToggleEquipItem={handleToggleEquipShopItem}
                  onEquipItemForTeam={handleEquipShopItemForTeam}
                  onQuickKickoff={handleStartFriendly}
                />
              )}

              {activeTab === 'tournament' && (
                <TournamentView
                  tournament={tournament}
                  captainName={captainName}
                  teamOvr={teamAvgOvr}
                  coinsBalance={coinsBalance}
                  difficulty={difficulty}
                  playStyle={playStyle}
                  onSelectDifficulty={handleSelectDifficulty}
                  onSelectPlayStyle={handleSelectPlayStyle}
                  onPlayTournamentMatch={handlePlayTournamentMatch}
                  onOpenShop={() => setActiveTab('shop')}
                  onResetTournament={() => {
                    const fresh = createNewTournament(tournament.cupsWon);
                    saveTournamentState(fresh);
                    setTournament(fresh);
                    showToast('Nieuwe Beker van België U12 gestart.');
                  }}
                />
              )}

              {activeTab === 'leaderboard' && (
                <LeaderboardView
                  captainBoard={captainLeaderboard}
                  currentCaptainId={captainId}
                  squad={hydratedSquad}
                  entries={leaderboardEntries}
                  playerStats={playerSeasonStats}
                  challenges={challenges}
                  duelRecords={duelRecords}
                  presenceStatusMap={presenceStatusMap}
                  challengeBusyId={challengeBusyId}
                  loading={loadingBoard}
                  resetting={resettingBoard}
                  pendingCount={pendingCount}
                  onSyncPending={handleSyncPending}
                  onRefresh={refreshLeaderboard}
                  onChallengePlayer={handleOpenChallengeModal}
                  onAcceptChallenge={handleAcceptChallenge}
                  onDeclineChallenge={handleDeclineChallenge}
                  onCancelChallenge={handleCancelChallenge}
                  onResetLeaderboard={handleResetLeaderboard}
                  onClearLocalLeaderboard={handleClearLocalLeaderboard}
                />
              )}
            </main>

            <footer className="border-t border-white/5 py-3 px-4 pb-20 md:pb-4 text-center text-[11px] text-slate-500">
              <span>Koninklijke Houthalen VV U12 · Mijnstadion 8v8 &amp; Sporthal 5v5 · Partner: </span>
              <a
                href="https://itnmore.be"
                target="_blank"
                rel="noopener noreferrer"
                className="text-slate-400 hover:text-sky-400 font-medium transition-colors"
              >
                ITnMore.be
              </a>
            </footer>
          </>
        )}

        <ChallengeModal
          isOpen={challengeModalOpen}
          fromCaptainName={captainName}
          targetPlayer={challengeTarget}
          targetStatus={
            challengeTarget
              ? presenceStatusMap[challengeTarget.id] || 'offline'
              : 'offline'
          }
          defaultDifficulty={difficulty}
          defaultOpponentId={selectedOpponentId}
          activeOutgoingChallenge={activeOutgoingChallenge}
          busy={challengeBusy}
          error={challengeError}
          onClose={() => {
            setChallengeModalOpen(false);
            setChallengeError(null);
          }}
          onSendChallenge={handleSendChallenge}
          onCancelChallenge={handleCancelChallenge}
        />

        <MultiplayerModal
          isOpen={multiplayerOpen}
          initialRoomCode={deepLinkRoomCode}
          captainId={captainId}
          captainName={captainName}
          formation={formation}
          starterIds={starterIds}
          durationSeconds={matchDurationSeconds}
          difficulty={difficulty}
          selectedOpponentId={selectedOpponentId}
          onClose={() => {
            setMultiplayerOpen(false);
            setDeepLinkRoomCode(null);
          }}
          onMatchStarted={handleMultiplayerMatchStarted}
        />

        {/* Non-blocking status toast */}
        {toast && (
          <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-[#121A26] border border-[#00A859]/60 text-xs sm:text-sm font-medium text-white shadow-xl max-w-[90vw] text-center">
            {toast}
          </div>
        )}
      </div>
    </ErrorBoundary>
  );
}

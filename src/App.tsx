import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { matchAudio } from './audio/matchAudio';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GitHubDeployView } from './components/GitHubDeployView';
import { HeaderNav } from './components/HeaderNav';
import { LeaderboardView } from './components/LeaderboardView';
import { MainMenuView } from './components/MainMenuView';
import { MatchView } from './components/MatchView';
import { SquadCardsView } from './components/SquadCardsView';
import { TournamentView } from './components/TournamentView';
import {
  DEFAULT_CAPTAIN_ID,
  DEFAULT_STARTER_IDS,
  HOUTHALEN_U12_SQUAD,
  LIMBURG_OPPONENTS,
} from './data/houthalenSquad';
import { auth, googleProvider, testConnection } from './firebase';
import {
  fetchLeaderboardEntries,
  fetchPlayerSeasonStats,
  getLocalLeaderboardEntries,
  getLocalPlayerSeasonStats,
  loadUserSquadConfig,
  recordMatchResult,
  saveUserSquadConfig,
  syncPendingLocalEntries,
} from './services/leaderboardService';
import {
  applyMatchResultToTournament,
  createNewTournament,
  loadTournamentState,
  saveTournamentState,
} from './services/tournamentService';
import {
  AppTab,
  FormationId,
  LeaderboardEntry,
  LiveScoreboardState,
  OpponentTeam,
  PlayerSeasonStat,
  TournamentMatch,
  TournamentState,
} from './types/game';

interface ActiveMatchConfig {
  mode: 'friendly' | 'tournament';
  opponent: OpponentTeam;
  stageLabel: string;
  tournamentMatchId?: string;
}

const LOCAL_SQUAD_CONFIG_KEY = 'hvv_u12_squad_config_v3';

function sanitizeStarterIds(ids: string[], captainId: string): string[] {
  const validIds = new Set(HOUTHALEN_U12_SQUAD.map((p) => p.id));
  const unique = Array.from(new Set(ids.filter((id) => validIds.has(id)))).slice(0, 8);
  for (const defId of DEFAULT_STARTER_IDS) {
    if (unique.length >= 8) break;
    if (!unique.includes(defId)) unique.push(defId);
  }
  // Never allow Bram as GK (slot 0)
  if (unique[0] === 'bram') {
    const gkCandidate = unique.findIndex((id) => id === 'robin' || id === 'yahya' || id === 'mehdi');
    if (gkCandidate > 0) {
      [unique[0], unique[gkCandidate]] = [unique[gkCandidate], unique[0]];
    } else {
      unique[0] = 'robin';
      if (!unique.includes('bram')) unique[unique.length - 1] = 'bram';
    }
  }
  // Ensure Bram is always included as defender
  if (!unique.includes('bram')) {
    let replaceIdx = unique.length - 1;
    while (replaceIdx > 1 && unique[replaceIdx] === captainId) replaceIdx--;
    unique[replaceIdx] = 'bram';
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
    const rawStarters =
      Array.isArray(parsed.starterIds) && parsed.starterIds.length === 8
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

  const [tournament, setTournament] = useState<TournamentState>(() => loadTournamentState());
  const [activeMatch, setActiveMatch] = useState<ActiveMatchConfig | null>(null);

  const [user, setUser] = useState<User | null>(null);
  const [leaderboardEntries, setLeaderboardEntries] = useState<LeaderboardEntry[]>(() =>
    getLocalLeaderboardEntries()
  );
  const [playerSeasonStats, setPlayerSeasonStats] = useState<PlayerSeasonStat[]>(() =>
    getLocalPlayerSeasonStats()
  );
  const [loadingBoard, setLoadingBoard] = useState<boolean>(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3800);
  }, []);

  const refreshLeaderboard = useCallback(async () => {
    setLoadingBoard(true);
    try {
      const [entries, stats] = await Promise.all([
        fetchLeaderboardEntries(),
        fetchPlayerSeasonStats(),
      ]);
      setLeaderboardEntries(entries);
      setPlayerSeasonStats(stats);
    } finally {
      setLoadingBoard(false);
    }
  }, []);

  // Startup connection check + Auth listener
  useEffect(() => {
    testConnection().catch(() => {});
    refreshLeaderboard();

    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser && nextUser.emailVerified) {
        try {
          const cloudCfg = await loadUserSquadConfig();
          if (cloudCfg && cloudCfg.starterIds.length === 8) {
            setCaptainId(cloudCfg.captainId);
            setFormation(cloudCfg.formation);
            setStarterIds(sanitizeStarterIds(cloudCfg.starterIds, cloudCfg.captainId));
          }
          const synced = await syncPendingLocalEntries();
          if (synced > 0) {
            showToast(`${synced} lokale wedstrijd(en) gesynchroniseerd naar Firebase.`);
          }
          await refreshLeaderboard();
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
      let swapIdx = nextStarters.length - 1;
      while (swapIdx > 1 && nextStarters[swapIdx] === 'bram') swapIdx--;
      nextStarters[swapIdx] = id;
      nextStarters = sanitizeStarterIds(nextStarters, id);
      setStarterIds(nextStarters);
    }
    persistSquadConfig(id, formation, nextStarters);
    const playerName = HOUTHALEN_U12_SQUAD.find((p) => p.id === id)?.name || id;
    showToast(`${playerName} gekozen als Kapitein (C).`);
  };

  const handleSelectFormation = (nextFormation: FormationId) => {
    matchAudio.playUiSelect();
    setFormation(nextFormation);
    persistSquadConfig(captainId, nextFormation, starterIds);
  };

  const handleToggleStarter = (id: string) => {
    matchAudio.playUiSelect();
    if (starterIds.includes(id)) {
      if (id === 'bram') {
        showToast('Bram blijft altijd als vaste verdediger in de opstelling.');
        return;
      }
      if (id === captainId) {
        showToast('Kies eerst een andere kapitein voordat je deze speler op de bank zet.');
        return;
      }
      const replacement = HOUTHALEN_U12_SQUAD.find((p) => !starterIds.includes(p.id));
      if (!replacement) return;
      const next = starterIds.map((s) => (s === id ? replacement.id : s));
      setStarterIds(next);
      persistSquadConfig(captainId, formation, next);
      showToast(`${replacement.name} ingebracht in de basis 8.`);
    } else {
      // Swap into the last non-captain, non-Bram outfield slot
      let swapIdx = starterIds.length - 1;
      while (
        swapIdx > 1 &&
        (starterIds[swapIdx] === captainId || starterIds[swapIdx] === 'bram')
      ) {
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
      showToast('Bram is altijd verdediger.');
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
        let outIdx = next.length - 1;
        while (outIdx > 1 && next[outIdx] === 'bram') outIdx--;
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

  const handleStartFriendly = () => {
    matchAudio.unlock();
    const opponent =
      LIMBURG_OPPONENTS.find((o) => o.id === selectedOpponentId) || LIMBURG_OPPONENTS[0];
    setActiveMatch({
      mode: 'friendly',
      opponent,
      stageLabel: 'Vriendschappelijke 8v8',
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
      opponent,
      stageLabel,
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
        finalState.awayScore
      );
      setTournament(updated);
    }

    const { syncedToCloud } = await recordMatchResult({
      scoreboard: finalState,
      mode: matchInfo.mode,
      tournamentStage: matchInfo.stageLabel,
    });

    await refreshLeaderboard();
    setActiveMatch(null);
    setActiveTab(matchInfo.mode === 'tournament' ? 'tournament' : 'leaderboard');
    showToast(
      syncedToCloud
        ? 'Wedstrijd opgeslagen in het Firebase Team Leaderboard!'
        : 'Wedstrijd lokaal opgeslagen. Log in met Google om te synchroniseren.'
    );
  };

  const handleSignIn = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      showToast('Aangemeld met Google.');
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : 'Google-aanmelding geannuleerd.'
      );
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    showToast('Uitgelogd.');
  };

  const handleSyncPending = async () => {
    const count = await syncPendingLocalEntries();
    await refreshLeaderboard();
    showToast(
      count > 0
        ? `${count} wedstrijd(en) naar de cloud gesynchroniseerd.`
        : 'Alles is al gesynchroniseerd.'
    );
  };

  const captainName =
    HOUTHALEN_U12_SQUAD.find((p) => p.id === captainId)?.name || 'Elijah';
  const pendingCount = leaderboardEntries.filter((e) => e.pendingSync).length;

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-[#0B1018] text-slate-100 flex flex-col">
        {activeMatch ? (
          <MatchView
            squad={HOUTHALEN_U12_SQUAD}
            starterIds={starterIds}
            formation={formation}
            captainId={captainId}
            opponent={activeMatch.opponent}
            matchDurationSeconds={matchDurationSeconds}
            mode={activeMatch.mode}
            stageLabel={activeMatch.stageLabel}
            onUpdateLineup={(nextStarters, nextCap) => {
              setStarterIds(nextStarters);
              setCaptainId(nextCap);
              persistSquadConfig(nextCap, formation, nextStarters);
            }}
            onFinishMatch={handleFinishMatch}
            onExitMatch={() => setActiveMatch(null)}
          />
        ) : (
          <>
            <HeaderNav
              activeTab={activeTab}
              onSelectTab={setActiveTab}
              onQuickKickoff={handleStartFriendly}
            />

            <main className="flex-1">
              {activeTab === 'menu' && (
                <MainMenuView
                  squad={HOUTHALEN_U12_SQUAD}
                  captainId={captainId}
                  starterIds={starterIds}
                  formation={formation}
                  selectedOpponentId={selectedOpponentId}
                  matchMinutes={matchDurationSeconds}
                  seasonStats={playerSeasonStats}
                  onSelectCaptain={handleSelectCaptain}
                  onSelectGoalkeeper={handleSelectGoalkeeper}
                  onSelectOpponent={setSelectedOpponentId}
                  onSelectFormation={handleSelectFormation}
                  onSelectDuration={setMatchDurationSeconds}
                  onStartFriendly={handleStartFriendly}
                  onOpenTournament={() => setActiveTab('tournament')}
                  onOpenCards={() => setActiveTab('cards')}
                />
              )}

              {activeTab === 'cards' && (
                <SquadCardsView
                  squad={HOUTHALEN_U12_SQUAD}
                  captainId={captainId}
                  starterIds={starterIds}
                  formation={formation}
                  seasonStats={playerSeasonStats}
                  onSelectCaptain={handleSelectCaptain}
                  onSelectGoalkeeper={handleSelectGoalkeeper}
                  onToggleStarter={handleToggleStarter}
                  onSelectFormation={handleSelectFormation}
                />
              )}

              {activeTab === 'tournament' && (
                <TournamentView
                  tournament={tournament}
                  captainName={captainName}
                  onPlayTournamentMatch={handlePlayTournamentMatch}
                  onResetTournament={() => {
                    const fresh = createNewTournament();
                    saveTournamentState(fresh);
                    setTournament(fresh);
                    showToast('Nieuwe Limburg U12 Cup gestart.');
                  }}
                />
              )}

              {activeTab === 'leaderboard' && (
                <LeaderboardView
                  user={user}
                  entries={leaderboardEntries}
                  playerStats={playerSeasonStats}
                  loading={loadingBoard}
                  pendingCount={pendingCount}
                  onSignIn={handleSignIn}
                  onSignOut={handleSignOut}
                  onSyncPending={handleSyncPending}
                  onRefresh={refreshLeaderboard}
                />
              )}

              {activeTab === 'github' && <GitHubDeployView />}
            </main>
          </>
        )}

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

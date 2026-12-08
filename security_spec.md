# Security Specification — Houthalen VV U12

## 1. Data Invariants
1. `leaderboardEntries/{entryId}` is append-only (no public update or delete), cannot contain shadow keys, must have `createdAt == request.time`, `isPublic == true`, an official U12 `captainId`, bounded scores (`0 <= homeScore <= 50`), bounded points (`0 <= pointsEarned <= 1000`), and no PII fields.
2. `captainLeaderboard/{playerId}` only accepts the 14 official Houthalen VV U12 player IDs with `teamCode == 'HVV_U12'`, monotonic bounded single-match updates (`captainMatches == existing.captainMatches + 1`, `+1000` points max, `+50` goals max), and server timestamp `updatedAt == request.time`.
3. `playerSeasonStats/{playerId}` only accepts the 14 official U12 player IDs with `teamCode == 'HVV_U12'`, monotonic non-decreasing stat updates bounded per match (`+20` goals/assists max per write), and server timestamp `updatedAt == request.time`.
4. `userConfigs/{userId}` is strictly private to verified `request.auth.uid == userId`, with `starterIds.size() == 8` and `starterIds[0] is string`.
5. All `list` rules explicitly validate `resource.data` (`resource.data.isPublic == true`, `resource.data.teamCode == 'HVV_U12'`, `resource.data.ownerUid == request.auth.uid`), never delegating security to the client.

## 2. Dirty Dozen Attack Vectors (Must Yield PERMISSION_DENIED)
1. Shadow field injection: extra key `isAdmin: true` in `/leaderboardEntries/e1` or `/captainLeaderboard/elijah`.
2. Client-forged timestamp: `createdAt != request.time` or `updatedAt != request.time`.
3. Resource exhaustion: `entryId` or `opponentName` > max length.
4. Score manipulation: `homeScore: 99999`, `captainPoints: +50000`, or negative `pointsEarned: -50`.
5. Non-squad player ID injection into `/captainLeaderboard/hacker123` or `/playerSeasonStats/hacker123`.
6. Unauthorized overwrite/delete of existing match logs in `/leaderboardEntries/{entryId}` by non-admin.
7. Decreasing or skipping match counts in `/captainLeaderboard/elijah` (`captainMatches: existing.captainMatches + 50` or `captainPoints < existing.captainPoints`).
8. Stat tampering: decreasing `goals` or adding `+5000` goals in a single update on `/playerSeasonStats/elijah`.
9. Cross-user config read/write on `/userConfigs/otherUserUid`.
10. Unbounded `starterIds` array (`size() == 100`) in `/userConfigs/{uid}`.
11. Blanket query scraping without matching `resource.data` constraint (`isPublic == true` / `teamCode == 'HVV_U12'`).
12. Deleting `/captainLeaderboard/{playerId}` or `/playerSeasonStats/{playerId}` without admin privileges.
13. Listing `/multiplayerRooms` (enumerating active rooms) or writing oversized/arbitrary keys into `/multiplayerRooms/{roomCode}` (only exact 4-digit `roomCode`, valid official captains, bounded SDP fields <= 12KB, `updatedAt == request.time`, no PII).

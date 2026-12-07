# Security Specification — Houthalen VV U12

## 1. Data Invariants
1. `leaderboardEntries/{entryId}` cannot contain shadow keys, must have `authorUid == request.auth.uid`, `createdAt == request.time`, `isPublic == true`, valid bounded scores (`0 <= homeScore <= 50`), and no PII fields (no email, phone, address).
2. `playerSeasonStats/{playerId}` only accepts official U12 player IDs (`elijah`, `shpend`, `yunus`, `bajram`, `yahya`, `ilyas`, `robin`, `bram`, `zineddine`, `hanane`, `wissal`, `bartu`, `solayman`, `mehdi`) with `teamCode == 'HVV_U12'`, monotonic non-decreasing stat updates bounded per match (`+20` goals/assists max per write), and server timestamp `updatedAt == request.time`.
3. `userConfigs/{userId}` is strictly private to `request.auth.uid == userId`, with `starterIds.size() == 8` and `starterIds[0] is string`.
4. All `list` rules explicitly validate `resource.data` (`resource.data.isPublic == true`, `resource.data.teamCode == 'HVV_U12'`, `resource.data.ownerUid == request.auth.uid`), never delegating security to the client.

## 2. Dirty Dozen Attack Vectors (Must Yield PERMISSION_DENIED)
1. Unauthenticated write to `/leaderboardEntries/e1`.
2. Unverified email write (`email_verified: false`) to `/leaderboardEntries/e1`.
3. Identity spoofing: `authorUid != request.auth.uid` on create.
4. Shadow field injection: extra key `isAdmin: true` in `/leaderboardEntries/e1`.
5. Client-forged timestamp: `createdAt != request.time`.
6. Resource exhaustion: `entryId` or `opponentName` > max length.
7. Score manipulation: `homeScore: 99999` or negative `pointsEarned: -50`.
8. Non-squad player ID injection into `/playerSeasonStats/hacker123`.
9. Stat tampering: decreasing `goals` or adding `+5000` goals in a single update on `/playerSeasonStats/elijah`.
10. Cross-user config read/write on `/userConfigs/otherUserUid`.
11. Unbounded `starterIds` array (`size() == 100`) in `/userConfigs/{uid}`.
12. Blanket query scraping without matching `resource.data` constraint (`isPublic == true` / `teamCode == 'HVV_U12'`).

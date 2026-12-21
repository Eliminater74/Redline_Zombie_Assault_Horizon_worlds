# Redline: Zombie Assault — Audit TODO

Source: full script and git audit on 21 Dec 2026, world v27.0.0.
Scope: scripting only. No Max editor mesh edits.

Work top to bottom. Check a box when that stage is committed.

## Critical

- [x] **C1. Server trusts admin/match broadcasts.** `GameAdmin` checks the pad, then broadcasts reset, skip, force-end, saved-wave wipe, heal, speed, and kill. Handlers only check `isServer()`. Move those commands to server local events fired only after the pad check, and re-check `AccessControl` on the server.
- [x] **C2. Joke list edits trust `data.player`.** A client can put a mod’s player object in `jokeListEdit` and change the saved list. Authorize from a server-side menu flag, not the packet field.
- [x] **C3. Gun/knife hits are client-authored.** The shooter sends `damage`, `instigator`, and `hitPos`. Ignore client damage, rate-limit shots, and compute headshots on the server.
- [x] **C4. Knife kills send no killer.** `Knife.ts` sends `{ damage }` only. `WaveManager` treats that as a no-killer death, can spawn a replacement, and gives no kill/XP. Send `instigator`, `hitPos`, and `seq` like the gun.
- [x] **C5. Late joiners can save the live wave as Highest Wave.** Mid-match joiners are added to `initialPlayers`. Leave/end then writes `currentWave`. Save wave only for players who actually played.

## High

- [x] **H1. Heals, speed, ammo fill, and joke hits are broadcast-trusted.** Collect pickups on the server and clamp amounts.
- [x] **H2. All joke targets share one `jokeHp` counter.** Store remaining hits per target.
- [x] **H3. Game end disposes zombie controllers without unloading them.** Unload Active/Loading controllers first, matching `forceKillAll`.
- [x] **H4. `WaveManager.endGame()` does not cancel wave timers.** Cancel win, transition, and count timers the same way `cleanup()` does.
- [x] **H5. Admin / mod / editor / AFK lists disagree.** One source of truth. Split powers. Put real mod names in `MODS` if they should edit the joke list.
- [x] **H6. AFK watchdog can freeze-teleport and kill still players.** Count head/hand motion, shots, and damage as activity. Show a warning popup at stage 1.
- [x] **H7. Kill-stat batching was never wired.** Mark dirty ids and flush on the 8s timer, level-up, and exit. Always `writeStoredStats` on exit.
- [x] **H8. Late joiners never get a wave HUD sync.** HUD does not listen to `syncState`. Send `viewWave` on join.
- [x] **H9. Notes sign still promises 10,000 boss XP** and Build v26.1.57. The kill pays 1,500. Update `notes.ts` to v27.0.0.

## Medium

- [x] **M1.** `VERSION` is still `26.1.58`. Teach `bump-version.sh` to update `VERSION` and `notes.ts`.
- [x] **M2.** Proximity sensor loops survive player exit.
- [x] **M3.** XP and level-up popup timers are shared across players.
- [x] **M4.** Spawn debug `A:L:P:Q` is on every player’s HUD.
- [x] **M5.** Joke list is broadcast to every client.
- [x] **M6.** Global reset only wipes online players and skips ammo.
- [x] **M7.** `PersistenceDoctor` dumps any visitor’s keys.
- [x] **M8.** Kill/headshot saves can overwrite with a lower value.
- [x] **M9.** Hold-reset banner uses `getLocalPlayer()`, not the admin on the pad.
- [x] **M10.** Ammo ground cap unused; speed controllers may leak.
- [x] **M11.** Stuck-zombie suicide is hard-disabled.
- [x] **M12.** Joke menu ids are not cleared on leave.
- [x] **M13.** Phone joke menu overlaps the stats panel.
- [x] **M14.** Admin portal opens only when exactly one authorized player is nearby.
- [x] **M15.** README still describes floating damage and an AFK warning the scripts no longer do.

## Low

- [x] **L1.** Retired admin stubs and dormant HUD/damage scripts remain in the repo.
- [x] **L2.** `TODO.md` still lists skip-to-wave, timers, streaks, accuracy, and DOUBLE XP as open.
- [x] **L3.** Production console logs and unused props/constants.
- [x] **L4.** `preloadForNextWave()` exists and is never called.
- [x] **L5.** Local `tsc` fails on Horizon type stubs. Keep TypeScript 4.7.4. Treat the editor build as the real gate.

## Tweaks

- [x] AFK stage 1 popup
- [x] Default `jokeTargetNames` to empty
- [x] Per-player session timer
- [x] Clear death-seq maps each wave
- [x] Cancel speed timers on cleanup/end
- [x] Clear zombie visibility pulse timers
- [x] Use cached player positions in targeting
- [x] Align WeaponManager comments with the 5s watchdog
- [x] Targeted joke-list updates
- [x] Include ammo in full reset
- [x] Freeze-recovery fallback spawn
- [x] Hide stats while the joke menu is open

## Scripting-only features

- [x] Server hit validation layer
- [x] Admin live overlay
- [x] Saved best kill streak
- [x] Lifetime waves survived
- [ ] Wave intro card
- [ ] Headshots-only bonus round
- [ ] Tougher zombie mix on later waves
- [ ] Spectator HUD for downed players
- [ ] Ready-up start
- [ ] Low-ammo / last-zombie audio
- [ ] Music intensity from remaining zombie count
- [ ] Proximity heartbeat
- [ ] Self-serve stats reset pad
- [ ] Wave recap
- [ ] Clearer co-op second-wind rules
- [x] Moderation actions on the joke menu
- [x] Mod-only debug toggle
- [x] Next-wave preload during the clear gap

# Redline: Zombie Assault

[![Visitors](https://visitor-badge.laobi.icu/badge?page_id=Eliminater74.Redline_Zombie_Assault_Horizon_worlds&left_color=grey&right_color=crimson&left_text=Visitors)](https://github.com/Eliminater74/Redline_Zombie_Assault_Horizon_worlds)
[![GitHub Stars](https://img.shields.io/github/stars/Eliminater74/Redline_Zombie_Assault_Horizon_worlds?style=flat&logo=github&color=yellow)](https://github.com/Eliminater74/Redline_Zombie_Assault_Horizon_worlds/stargazers)
[![GitHub Forks](https://img.shields.io/github/forks/Eliminater74/Redline_Zombie_Assault_Horizon_worlds?style=flat&logo=github&color=blue)](https://github.com/Eliminater74/Redline_Zombie_Assault_Horizon_worlds/network/members)
[![Last Commit](https://img.shields.io/github/last-commit/Eliminater74/Redline_Zombie_Assault_Horizon_worlds?style=flat&logo=git&color=brightgreen)](https://github.com/Eliminater74/Redline_Zombie_Assault_Horizon_worlds/commits/main)
[![Repo Size](https://img.shields.io/github/repo-size/Eliminater74/Redline_Zombie_Assault_Horizon_worlds?style=flat&color=orange)](https://github.com/Eliminater74/Redline_Zombie_Assault_Horizon_worlds)
[![TypeScript](https://img.shields.io/badge/TypeScript-4.7.4-3178C6?style=flat&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Platform](https://img.shields.io/badge/Platform-Meta%20Horizon%20Worlds-blueviolet?style=flat&logo=meta)](https://www.meta.com/horizon-worlds/)
[![Version](https://img.shields.io/badge/Version-v27.1.5-red?style=flat)](CHANGELOG.md)

A wave-based zombie survival game built in [Meta Horizon Worlds](https://www.meta.com/horizon-worlds/). Fight through endless waves of increasingly aggressive zombies, earn XP, level up, and compete on six separate leaderboards.

**Current Version:** v27.1.5 (December 24, 2026)

**TypeScript:** 4.7.4 — the Horizon desktop editor compiles the test build with this version. It was checked on December 13 and left unchanged.

---

## What's New — v27.1.5

- **Building design** — some building designs changed. Look around if a room or path feels different.
- **Moving platforms** — decks ease in and out of each stop. Speed and pause time stay the same.
- **Same fight** — wave size, ammo drops, and play stay the same.
- **Changelog and notes signs** — v27.1.5 notes play page by page, 5 notes at a time.

## What's New — v27.1.4

- **Same fight** — wave size, ammo drops, and play stay the same.
- **Changelog and notes signs** — v27.1.4 notes play page by page, 5 notes at a time.

## What's New — v27.1.3

- **Smoother later waves** — wave size, ammo drops, and the fight stay the same. Later waves should hitch less.
- **Same radar** — the proximity sensor still points at nearby zombies and pulses the same way.
- **Changelog and notes signs** — v27.1.3 notes play page by page, 5 notes at a time.

## What's New — v27.1.2

- **Floor plan** — the map changed a little. Look around if a path feels different.
- **Gun and walking** — the gun fires only while it is held. Walking is free again.
- **Lobby HUD** — YOUR STATS and the clock sit clear of the lobby signs.
- **Proximity heartbeat** — the pulse plays on you and gets louder as a zombie closes in.
- **Ammo pickups** — collected boxes stay on your stats and the Most Ammo leaderboard.
- **Changelog and notes signs** — v27.1.2 notes play page by page, 5 notes at a time.

## What's New — v27.1.1

- **Wave intro card** — each wave opens with WAVE N. Boss waves also show the boss name and trait.
- **Wave recap** — a cleared wave shows time, your kills, and your headshots, plus the small heal.
- **Start and late join** — any player can step on the start pad to begin. A player who joins during a match enters on the next wave.
- **Lobby** — the moving lobby keeps moving. A join is placed on it once, with no freeze and no repeat teleports.
- **Second wind rules** — downed players return next wave. The last living player gets one second wind.
- **Zombie mix** — every wave can spawn male, female, skeleton, lich, henchman, and samurai.
- **Wave start** — waves no longer sit at 0 / 0. A new zombie starts walking shortly after it appears.
- **Proximity heartbeat** — optional HUD `heartbeatSFX` plays when a zombie is within 20 m. It gets louder as the zombie closes in.
- **Best kill streak leaderboard** — the saved best combo now also ranks on a `BestStreak` board.
- **Changelog sign** — v27.1.1 notes play page by page, 5 notes at a time.

## What's New — v27.1.0

- **Server combat** — gun and knife hits are checked on the server. Knife kills now count.
- **Match saves** — Highest Wave saves only for players who spawned into the match. Late joiners see the live wave.
- **AFK** — standing still shows MOVE OR ZOMBIES WILL IGNORE YOU. Head, hands, shots, and hits count as activity.
- **Stats** — YOUR STATS now shows Best Streak and Waves Survived.
- **Joke List menu** — admins and mods put the left hand behind the left side of the head. The menu uses the existing HUD Custom UI.
- **Joke put-down** — the target sees who killed them, then moves to a new spot.
- **Mods** — EliminatorPK and bummertownbum. Mods can see live spawn counts.
- **Changelog sign** — notes play page by page, 5 notes at a time.

## What's New — v27.0.0

- **Joke list menu works for every admin and mod** — the hand gesture now checks each player, not the server player. Raise the left hand above the head to open or close the panel.

## What's New — v26.1.67

- **Joke list HUD menu** — admins and mods raise the left hand above the head to open a point-and-click HUD panel. Players online get ADD and REMOVE buttons; the saved joke list has REMOVE buttons. No world triggers or editor fields. Removed the trigger tool from v26.1.66.

## What's New — v26.1.66

- **Joke list admin tool (replaced in v26.1.67 by the HUD menu with hand gesture; triggers removed).**

## What's New — v26.1.65

- **Smaller joke target banner** — the PUT DOWN banner now uses font size 3 instead of 8, so the whole line fits on screen. Hit callouts and the reward line use size 4.

## What's New — v26.1.64

- **Ammo reward fix** — putting a joke target down now adds +100 ammo and fills the magazine. It no longer resets your reserve (large reserves like 10,000 are kept).

## What's New — v26.1.63

- **Removed the safe hold** — the stage E hold frozen near players made zombies walk oddly. Removed. The 7 m safe spawn stays.
- **Joke target move** — on the last hit the target moves to another alive spawn point (if alive in the game).
- **Joke target name** — default is now `bummertownbum`.

## What's New — v26.1.62

- **Safe spawn** — zombies no longer spawn within 7 m of a living player. If every door is close, the spawn waits a second and retries (max 4 tries, then the farthest door).
- **Zombie model preload (editor)** — keep one copy of each zombie model out of sight in the world. Every headset loads them at world load, so spawned zombies show faster.

## What's New — v26.1.61

- **Joke target** — during a game, shots can hit a player on the joke list. New property on PlayerManager: `jokeTargetNames` (comma list, default empty; empty turns the prop list off) and `jokeHitsToKill` (default 5). The saved mod list still applies. On the last hit the target moves to another alive spawn point (if alive in the game).
- **Put down banner** — at the last hit, everyone sees "★ <killer> PUT DOWN <target> ★" for 5 seconds. The target's real health and game are not changed.
- **Killer reward** — 500 XP, 20% health, +100 ammo (full magazine, reserve kept), and 2 minutes of speed.
- **Boss speed timer** — a boss kill now shows SPEED 3:00 and counts down the real 3 minutes. Speed balls and admin speed still show 2:00.

## What's New — v26.1.60

- **Boss traits** — each boss name has one trait: THE BUTCHER hits for 2 health, THE GRAVEKING has 1.4x health, THE HOLLOW SAINT is 1.25x faster, THE RED WARDEN takes 0.75x damage, THE BONE CHOIR attacks 0.65x faster. The trait shows under the boss name and in the popup.
- **Headshots on every model** — the head line now comes from the zombie's own model box, so the samurai, the lich, bosses, and slopes give the right headshot.
- **Speed countdown** — a cyan "SPEED m:ss" line counts down under the clock while a speed boost is on.
- **Low ammo warning** — when a wave is cleared with less than one magazine in reserve, you see "LOW AMMO - GRAB AMMO BOXES".
- **Changelog sign plays in pages** — 5 notes per page, 8 seconds each (change `holdSeconds`), then it loops. Attach the script to the backboard and assign the Text Gizmo to the `textGizmo` slot.
- **Ammo drops** — spawn controllers are freed when the box is gone, so long games no longer leak them.

## What's New — v26.1.59

- **Phone** — center crosshair, phone aim assist, and no dead knife in the hand.
- **Ammo** — reload uses reserve ammo. OUT OF AMMO warning when you run dry.
- **Health** — pickups heal 4 HP and work on every device.
- **Last stand** — the last living player gets one SECOND WIND at half health.
- **Balance** — boss XP is 1,500. Phone headshots pay 40 XP. Ammo drops grow with the wave. Co-op adds more zombies.
- **Feedback** — kill streak callouts, wave and session timers, accuracy stat, optional wave clear sound.
- **DOUBLE XP ROUND** — every 4th wave that is not a boss wave.
- **Admin** — new skip-to-wave trigger (skipToWaveTrigger + skipToWaveNumber).

## What's New — v26.1.58

- **Speed balls** — they sit just above the zombie floor.

## What's New — v26.1.57

- **Boss kill** — the winner gets full health, 3 minutes of speed, and 10,000 XP.

## What's New — v26.1.56

- **Boss kill** — the winner sees the same banner everyone else sees, then SPEED 3:00.

## What's New — v26.1.55

- **Speed balls** — they sit on the zombie floor, at the same height as the doors.

## What's New — v26.1.54

- **Speed balls** — they sit just above the floor so you can walk into them.

## What's New — v26.1.53

- **Changelog sign** — short list, one full line per note, so it reads across instead of stacking.

## What's New — v26.1.52

- **Boss kill** — every headset shows who felled the boss. That player gets 3 minutes of speed.

## What's New — v26.1.51

- **Speed balls** — wave 1 gets them, they land at least 8 meters apart, and a kill has a 20% chance to drop another.

## What's New — v26.1.50

- **Door spawns** — zombies come out of the doors. A zombie stuck in a door still steps onto the floor beside that door.

## What's New — v26.1.49

- **Boss health** — a small bar under the wave sign on every headset. It leaves when the boss dies.

## What's New — v26.1.48

- **Admin speed** — counts down from 10 in that person's headset, then the 2-minute boost starts so it is still on after they spawn back into the game.

## What's New — v26.1.47

- **Joining the world** — the moving lobby stays still and keeps placing you on it, so you are not dropped on the roof. Starting a match is unchanged.

## What's New — v26.1.46

- **Admin speed button** — the person who walks into it gets the 2-minute speed boost. Walking in again refreshes the timer.

## What's New — v26.1.45

- **Reset Saved Wave** — only the person who walks into the button loses their saved wave and their Highest Wave score.

## What's New — v26.1.44

- **Reset Saved Wave** — the wipe stays at 0. Leaving or ending the match no longer writes the old wave back.

## What's New — v26.1.43

- **Wave clear** — living players get 30% health back.
- **Far zombies** — they do less work. Close ones still lunge and attack the same way.

## What's New — v26.1.42

- **Pace is back** — up to 3 zombies come in at once, and a new one only waits 3 seconds before it can chase.

## What's New — v26.1.41

- **Speed balls** — a grab shrinks the mesh and unloads the ball from the spot it spawned.
- **Zombies** — one body loads at a time, and a new one stays at the door for the first 12 seconds.

## What's New — v26.1.40

- **Speed balls** — grabbing one unloads the whole ball, collider included, the same way a zombie is removed.

## What's New — v26.1.39

- **Colored banners** — gold wave clear, red boss, cyan speed, green ammo and health. The counter matches those colors.

## What's New — v26.1.38

- **Wave clear** — living players get a little health back and a WAVE CLEAR popup.
- **Boss callout** — every 5th wave announces the boss name.
- **Last zombie** — the counter says LAST ONE.
- **Ammo** — pickups say +100 AMMO.
- **Downed** — you come back on the next wave.

## What's New — v26.1.37

- **Speed balls** — touching one hides and shrinks the ball on your screen, and the server deletes every spawned piece so other players lose it too.

## What's New — v26.1.36

- **Less server work** — zombies no longer write a stand-still command every frame, and player positions are read less often.

## What's New — v26.1.35

- **Invisible zombies** — a new body stays still and cannot hit for 12 seconds. Zombies enter one per second so the meshes are not all fighting the server at once.

## What's New — v26.1.34

- **Speed balls** — grabbing one deletes the whole spawned object, so the mesh does not stay behind for other players.

## What's New — v26.1.33

- **Zombie spawn** — a new zombie stands still and cannot hit for 8 seconds, so an invisible body cannot reach you.

## What's New — v26.1.32

- **Speed balls** — grabbing one removes it for every player, not only the person who walked into it.

## What's New — v26.1.31

- **One admin script** — `GameAdmin` has every admin button. `AdminPanel`, `AdminPortal`, and `KillBooster` are retired.

## What's New — v26.1.30

- **Admin ammo and health** — two new Admin Panel triggers. The person who walks in gets +1000 ammo, or full health.

## What's New — v26.1.29

- **Speed balls** — gold balls drop near you on the zombie floor. Walk into one like ammo. Faster for 2 minutes. Popup says `SPEED 2:00`.
- **Boss kill** — full health, 2 minutes of speed, and 10,000 XP.
- **Level save** — joining no longer writes your XP back as 0.
- **Zombies** — they walk toward you, and a new one cannot hit until it has appeared. Damage numbers are gone.

## What's New — v26.1.25

- **Speed ball sits still** — spinning a static collider made Horizon reject the object. The pickup no longer rotates.

## What's New — v26.1.24

- **Speed pickups land** — spawning the template no longer tries to reparent the ball. The drop is placed on the nav-mesh spot, and the console logs where it is.

## What's New — v26.1.23

- **Speed pickups** — your object shows up at random spots on the zombie nav mesh. Walking into it, the same way as ammo, raises move speed from 4.5 to 7.2 for 2 minutes. Another pickup refreshes the timer.

## What's New — v26.1.22

- **Damage numbers** — the white floating numbers are no longer spawned. Hits still flinch the zombie.

## What's New — v26.1.21

- **Smarter zombies** — a pack keeps different approach sides instead of stacking on one weave. They lead a player who is running, close the last few steps instead of orbiting, and prefer someone on the same floor.

## What's New — v26.1.20

- **Boss model** — a failed boss spawn was replaced with a normal zombie, so the rolled model often never appeared. The same model is rebuilt, and the next boss wave skips the model used last time when another prefab is assigned.

## What's New — v26.1.19

- **High waves stay up** — wave 30 is 90 zombies at full health. A damage number and a profile write on every bullet was stalling the world and kicking players. Numbers are capped, and kills, headshots, ammo, and XP save every 8 seconds, on level-up, and when you leave.

## What's New — v26.1.18

- **Clock compiles** — `playerZones` is on the HUD class, so the test build no longer fails at the zone lookup.

## What's New — v26.1.17

- **Clock pad** — the headset HUD cannot be tapped. A lobby trigger, `ClockZoneButton`, steps that player's zone. The HUD only displays it.

## What's New — v26.1.16

- **Your clock** — the HUD clock starts on US Eastern, including daylight saving. The choice is saved on that player's profile as `PlayerData:tz`.

## What's New — v26.1.15

- **Lobby hold compiles** — the platform script was calling `extendHold` without the method in the file, so the test build failed. The hold is in the script now.

## What's New — v26.1.14

- **Lobby arrival** — the moving lobby stays still while you spawn, then you are placed on it again if the first drop misses the deck.

## What's New — v26.1.13

- **Proximity radar follows your look** — the diamonds use where you are looking, and they point at the nearby zombies as a group. The number is the closest one.

## What's New — v26.1.12

- **Ammo clears the health bar** — the ammo block sits closer to the right edge, and the health bar is a bit narrower so the two no longer overlap. The clock lines up with the ammo.

## What's New — v26.1.11

- **Zombies leave doorways** — a spawn steps off the door toward the players, and a zombie that stops in a door or wall is moved onto open floor within a few seconds.

## What's New — v26.1.10

- **Random boss model** — each boss wave rolls one assigned zombie: female, male, skeleton, lich, henchman, or samurai. The title still follows the wave (wave 5 is THE BUTCHER).
- **The boss lasts** — at least 5000 health, and it only takes 45% of a hit. Headshots on a boss stay at 2× instead of the wave multiplier.

## What's New — v26.1.9

- **The boss is a giant** — twice as tall, about 8× health (at least 800), and about half speed. Its name pops up in red when it walks in. A missing Lich prefab no longer hides it in the crowd.
- **In-world signs** — the changelog sign and the notes sign list the December updates, including TypeScript 4.7.4.

## What's New — v26.1.8

- **Boss name compiles** — `viewWave` always sends `bossName` as a required string. Horizon drops optional fields on network events.

## What's New — v26.1.7

- **Phones can play** — fire and reload are on-screen buttons. You aim with the camera. You do not have to grab the gun.
- **Phone HUD** — health, ammo, kills, and the clock sit above the joystick and the jump button.

## What's New — v26.1.6

- **Boss every 5th wave** — one lich with 4x health. Wave 5 is THE BUTCHER. The wave panel turns red and shows the name.
- **Compile fix** — `refundZombie` is back on the spawn manager so Horizon can typecheck WaveManager.

## What's New — v26.1.5

- **Wave reset is safe mid-spawn** — a spawn still in flight can no longer corrupt the next wave's zombie count
- **Stuck deaths spawn one replacement** — a death with no killer no longer adds two extra zombies
- **Low-health tint fixed** — the red overlay only appears at 30% HP
- **Headshot callout matches damage** — the popup now goes up to 7x, same as the actual shot
- **Weapon equip retries** — guns and knives retry Force Hold if it fails on spawn
- **Survival XP** — the survival bonus is only paid if you are still alive when the wave clears

## What's New — v26.1.4

- **Bodies now vanish on kill** — Fixed dead zombies staying on the ground and blocking wave completion
- **Ghost zombie count fixed** — Waves now always end cleanly with no phantom zombies stuck in the active count
- **Freeze recovery** — If a player gets stuck or frozen mid-game, the server auto-teleports them back in without needing to leave
- **Samurai zombie** — New enemy type joining the horde soon

See [CHANGELOG.md](CHANGELOG.md) for full version history.

---

## Gameplay

- Survive escalating waves of zombies that grow faster, more aggressive, and more numerous as waves progress.
- Collect ammo boxes dropped by zombies.
- Defend safe zones — marked areas that zombies cannot spawn inside.
- Earn XP for every kill, headshot, wave clear, and survival bonus — level up to show your rank.
- Compete for high scores on six persistent leaderboards: Waves, Kills, Headshots, Level, Ammo Collected, and Best Kill Streak.
- Solo or multiplayer — zombie targeting spreads across all players so no single player gets overwhelmed.
- Phones can play. Aim with the camera. The main button fires and the second button reloads. You do not have to grab the gun. VR still grabs the gun by hand.

---

## Features

### Zombie AI

- **Wave-scaled difficulty** — attack cooldown, attack range, and brain tick rate all tighten with wave number
- **Last-known-position pursuit** — zombies chase where they last saw you for 8 seconds after losing sight
- **Cooperative targeting** — zombies distribute across all players in multiplayer to prevent pile-ons
- **Coordinated flanking** — each zombie approaches from a spread sector based on its entity ID; groups naturally encircle instead of charging from the same direction
- **Hit Rush** — wounding a zombie without killing it causes it to charge the shooter at 1.9× speed for 1.5 seconds
- **Sound awareness** — zombies investigate gunshot and ammo pickup positions within range
- **Stuck recovery** — persistently stuck zombies are automatically teleported to a valid position
- **Zombie variants** — Female, Male, Skeleton, Lich, Henchman, Samurai
- **Boss every 5th wave** — one giant whose model is a random assigned zombie. Titles stay THE BUTCHER, Graveking, Hollow Saint, Red Warden, Bone Choir. At least 5000 health, half speed, and it only takes 45% of a hit. The panel turns red and the name pops up.
- **Boss traits** — each boss title adds one trait: THE BUTCHER hits for 2 health, THE GRAVEKING has 1.4x health, THE HOLLOW SAINT moves 1.25x faster, THE RED WARDEN takes 0.75x damage, THE BONE CHOIR attacks 0.65x faster. The trait shows under the boss name on the HUD.

### Spawn System

- Pool-based spawning with preloaded bundles — all zombie variants load during lobby time so wave 1 starts instantly
- Exclusion zones prevent zombies from spawning in wall gaps or directly on top of safe zones
- Full recycle pipeline: each zombie's SpawnController is polled until the engine confirms the entity is fully gone before the slot is reused — no phantom active counts
- Immediate body hide on kill with a hard 10-second timeout that force-unloads any stuck controller

### HUD

- Live kill feed, player stats panel, and wave counter
- Proximity sensor with correct left/right threat direction
- Local clock in the bottom-right corner (12-hour AM/PM, updates every second)
- Headshot callout on the HUD. Floating damage numbers are not spawned.
- Ammo and health display with per-player targeting

### Level & XP System

- XP awarded for kills (+10), headshots (+25 bonus), wave clears (+50 × wave), and survival (+5 × wave)
- Level formula: XP needed for level N = 100 × N²
- XP and level persist across sessions per player
- XP gain events broadcast to HUD with source reason and progress

### World Systems

- **Six persistent leaderboards** — Highest Wave, Most Kills, Most Headshots, Experience Level, Most Ammo, Best Streak
- **3-stage AFK watchdog** — popup warning at 20s, freeze recovery teleport at 35s, hard kick at 90s. Head, hand, shots, and damage count as activity.
- **Freeze recovery** — server-side position and rotation staleness detection; recovery fires a native engine teleport that can unstick a frozen Horizon client without a rejoin
- **Portal system** — random and fixed spawn point routing
- Moving platforms, ambient horror audio, and themed music
- **Admin panel** — in-world moderation tools for authorized moderators

---

## Project Structure

| File | Purpose |
| --- | --- |
| `Zombie.ts` | Zombie AI, targeting, attack logic, wave scaling |
| `ZombieNav.ts` | Navigation mesh, exclusion zones, spawn boundaries |
| `ZombieSpawnPoint.ts` | Individual spawn point registration and eligibility |
| `ZombieBuilder.ts` | Zombie variant configuration and assembly |
| `ZombieUpdateManager.ts` | Shared update loop for all active zombies |
| `ZombieSoundManager.ts` | Zombie audio — growls, attacks, death sounds |
| `SpawnManager.ts` | Spawn controller pool, wave batching, preloading, recycle pipeline |
| `WaveManager.ts` | Wave progression, timing, count broadcasting |
| `GameState.ts` | Central game state machine |
| `GameConfig.ts` | Tunable constants (wave scaling, pool sizes, moderator list) |
| `PlayerManager.ts` | Player join/leave, session tracking, freeze recovery handler |
| `AFKWatchdog.ts` | 3-stage AFK detection: popup warning → freeze recovery → hard kick |
| `LevelManager.ts` | XP awards, level calculation, persistence |
| `HUD.ts` | Main HUD layout and update loop |
| `HUD_AdminMenu.ts` / `HUD_AdminMenuPanel.ts` | Admin tools on a separate Blocking Custom UI |
| `HUD_ProximitySensor.ts` | Directional threat indicator |
| `HUD_KillFeed.ts` | Scrolling kill feed |
| `HUD_PlayerStats.ts` | Per-player stats panel |
| `HUD_PlayerList.ts` | Live player list |
| `HUD_Coriolis.ts` | Retired. The Noesis HUD experiment is unused. |
| `Gun.ts` / `Knife.ts` | Weapon logic and hit detection |
| `WeaponManager.ts` / `WeaponConfig.ts` | Weapon inventory and configuration |
| `AmmoBox.ts` | Ammo pickup spawning and collection. `HealthPickup` is retired. |
| `Portal_Entity.ts` / `Portal_Data.ts` | Teleport portal system |
| `LeaderboardManager.ts` / `VisitorLeaderboard.ts` | Score persistence and display |
| `PersistenceManager.ts` / `PersistenceDoctor.ts` | Persistent storage layer and repair |
| `LobbySpawnGuard.ts` | Safe lobby teleport with player validity checks |
| `InviteBoard.ts` | Lobby Custom UI board that opens Horizon's invite friends list |
| `AccessControl.ts` / `GameAdmin.ts` | World moderation tools. `AdminPanel`, `AdminPortal`, and `KillBooster` are retired stubs. |
| `TransientEntityUpdateHub.ts` | Centralized transient entity tick management |
| `Events.ts` | Shared event definitions (local + network) |
| `Changelog.ts` | In-world changelog text gizmo |

---

## Development

This project is written in TypeScript targeting the Horizon Worlds scripting API (`horizon/core`).

Scripts live in the Meta Horizon Worlds local script editor and are synced via the Horizon Worlds desktop app. The `scripts/` directory is the repo root.

### Prerequisites

- Meta Horizon Worlds desktop app
- Node.js (for TypeScript type checking locally)
- `typescript` 4.7.4 (installed via `npm install`). Do not bump this. The Horizon desktop editor and the test build both compile with 4.7.4.

### Type Checking

```bash
npx tsc --noEmit
```

Local `tsc` fails on the Horizon files in `types/` with TS1038 (`declare` in an ambient context). Those errors are in the editor stubs, not in the game scripts. Keep TypeScript 4.7.4. The Horizon desktop editor compile is the real gate. A clean local check is a `tsc` run whose remaining errors are only under `types/`.

### Bumping the Version

A shell script handles all version string updates automatically:

```bash
bash bump-version.sh 26.1.5
```

This updates `README.md`, `HUD.ts`, `Changelog.ts`, `CHANGELOG.md`, `VERSION`, and `notes.ts`. Fill in the release notes, then commit.

---

## Author

Built and maintained by **[Eliminater74](https://github.com/Eliminater74)**.

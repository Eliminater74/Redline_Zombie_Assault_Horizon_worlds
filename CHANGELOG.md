# Redline: Zombie Assault — Changelog

**Current world version:** v27.1.5 (December 24, 2026)

## [27.1.5] — 2026-12-24

This release bumps the world after v27.1.4. Play, wave size, and ammo drops stay the same. Some building designs changed, and moving platforms ease in and out of each stop.

### World
- **Building design.** Some building designs changed. Rooms, walls, or paths may sit a bit differently than before.

### Movement
- **Moving platforms.** Decks ramp up after each pause and brake into the next stop. Cruise speed, pause time, waypoints, and random mode stay the same.

### In-world signs
- `Changelog.ts` and `notes.ts` show v27.1.5. Player signs stay free of staff tools.
- Both signs still show 5 notes per page, hold each page for `holdSeconds` (default 8), then loop.

---

## [27.1.4] — 2026-12-24

This release bumps the world after v27.1.3. Play, wave size, and ammo drops stay the same.

### Staff menu
- **HOLD tab.** Kick, jail, and ban now sit on their own HOLD page. PLAYERS starts with the name list.
- **Paged lists.** Player, joke, mod, and held lists show five names at a time with PREV and NEXT. Nested scrolling no longer blanks the panel.
- **Ray aim.** RAY PICK and RAY GRAB keep a POINT AT A PLAYER card up, ignore the open gesture, and lock the gun and knife until a player is picked or CANCEL is pressed.
- **Aim beam.** A thin `Admin: Aim_Line` cube stretches along the look so staff can see who the ray is pointing at.

### Editor setup
- Place a cube named `Admin: Aim_Line`, or tag it `aimLine`. GameAdmin can also use the optional `aimLine` slot. Leave Motion on None and do not attach a script. The resting size does not matter. The script hides the cube until RAY PICK or RAY GRAB is used.

### In-world signs
- `Changelog.ts` and `notes.ts` show v27.1.4. Player signs stay free of staff tools.
- Both signs still show 5 notes per page, hold each page for `holdSeconds` (default 8), then loop.

---

## [27.1.3] — 2026-12-23

This release bumps the world after v27.1.2. Later waves should run smoother. Wave size, ammo drops, and the fight stay the same.

### Performance
- **Zombie AI.** Chase, attacks, and gunshot hearing now run on the server. Clients still know which zombies are live, so shooting, knife hits, and phone aim stay the same.
- **Ammo drops.** Drop chance and the 60-box ground cap stay the same. A small ready pool of fresh ammo controllers makes later-wave drops cheaper.
- **Spawn doors.** Empty doors sleep until a zombie is queued. Spawn spacing and the short revive delay stay the same.
- **HUD and boards.** The proximity radar still points and pulses. Repeat HUD writes, unused kill-count broadcasts, and unchanged wave/streak board writes are skipped.
- **Hits.** Gun and knife hits look up the shooter from the cached player list first.

### Cleanup
- **Unused health drops.** Zombies no longer try to spawn health pickups. Wave clears, boss kills, and the small wave heal still restore health.

### In-world signs
- `Changelog.ts` lists one player note per line for v27.1.3.
- `notes.ts` lists the smoother later waves and keeps the standing play notes for v27.1.3.
- Both signs still show 5 notes per page, hold each page for `holdSeconds` (default 8), then loop.

---

## [27.1.2] — 2026-12-22

This release bumps the world after v27.1.1. Players get a small floor-plan change, gun and walking fixes, lobby HUD spacing, and the proximity heartbeat on the player.

### Features
- **Floor plan.** The map changed a little. Paths and rooms may sit a bit differently than before.

### Bug Fixes
- **Gun fire and movement.** The gameplay HUD no longer takes the trigger, so the gun only fires while it is held and walking is not taken by the overlay.
- **Lobby HUD spacing.** YOUR STATS and the clock sit clear of the lobby signs.
- **Proximity heartbeat.** The pulse plays on the player. Volume rises as the zombie closes in and drops as it moves away.
- **Ammo pickups stick.** A collected box now counts on the server even if the box script ran on a client. Saved ammo and the MostAmmo board no longer drop when a join read comes back empty or low.

### In-world signs
- `Changelog.ts` lists one player note per line for v27.1.2.
- `notes.ts` lists the floor plan change, gun hold, and lobby notes for v27.1.2.
- Both signs still show 5 notes per page, hold each page for `holdSeconds` (default 8), then loop.

---

## [27.1.1] — 2026-12-21

This release adds the match-flow and HUD work after v27.1.0: wave intro and recap, co-op second-wind callouts, the full zombie mix, proximity heartbeat, and faster wave starts. Start is immediate again, and a player who joins during a match still enters on the next wave.

### Features
- **Wave intro card.** Each new wave shows a center HUD card for about 3 seconds. A normal wave shows `WAVE N`. A boss wave shows `BOSS WAVE N`, the boss name, and the trait. The card hides when the match ends.
- **Wave recap.** A cleared wave shows the wave time, that player's kills, and that player's headshots. Living players still get the small heal on the same popup. Downed players who played the match get the recap without the heal.
- **Solo start and late join.** Any player on the start pad starts the match. A player who joins while a match is running waits at dead spawn and enters on the next wave.
- **Clearer co-op second-wind rules.** At match start everyone sees that downed players return next wave and the last one standing gets one second wind. Downed players are told they return next wave. The last standing player sees `SECOND WIND READY`, then `SECOND WIND USED` after the half-health save.
- **Full zombie mix.** Every assigned type can spawn on every wave again: male, female, skeleton, lich, henchman, and samurai. Boss waves still pick one boss separately.
- **Proximity heartbeat.** HUD has an optional `heartbeatSFX` AudioGizmo. While a zombie is within 20 m, that player hears a pulse that gets faster and louder as the zombie closes in, and quieter as it moves away. Friendly players nearby do not trigger it. If `heartbeatSFX` is unassigned, the sensor stays visual only.
- **Best kill streak leaderboard.** The saved `bestStreak` value now also writes a `BestStreak` leaderboard. A new personal best updates the board during the match, and a returning player syncs their saved streak on join.

### Bug Fixes
- **Lobby hold removed.** The lobby no longer freezes for 12 seconds, and a joining player is placed once. The old retries kept yanking people back onto the deck and made walking feel stuck.
- **Gun fire and movement.** The gameplay HUD no longer takes the trigger, so the gun only fires while it is held and walking is not taken by the overlay.
- **Wave recap counts** snapshot if the next wave starts before the clear event is handled. Skip and reset do not reuse that snapshot for a later clear.
- **Wave spawn stall.** The later-wave mix rebuild was disposing the preloaded pool, so waves could sit at 0/0 while zombies downloaded again. The loaded pool now stays, and a start that arrives before WaveManager is ready waits and then begins.
- **Zombie appear hold.** A new zombie no longer stands still for 3 seconds. It can walk after a short 0.4 second mesh wait.
- **Zombie mix.** Later-wave weighting had dropped most types, so many waves spawned only male and female zombies. Every assigned type can spawn again.
- **Lobby HUD spacing.** YOUR STATS sits 20 pixels higher. The clock sits 32 pixels lower.
- **Proximity heartbeat.** The pulse now plays on the player, so a world AudioGizmo can be heard. Volume rises as the zombie closes in and drops as it moves away. The console warns if HUD `heartbeatSFX` is empty.
- **Staff menu split.** Mods get restart wave, skip wave, lobby, down, kick, and ban. Admins also get player boosts, including speed, health, and ammo, for any online player including themselves.
- **Speed button visible again.** Admin ME has SPEED 2:00. PLAYERS shows SPEED 2:00 at the top for the selected player.
- **Speed on the first menu screen.** Admin MATCH now starts with SPEED 2:00, FULL HEALTH, and +1000 AMMO for the selected player, including yourself.
- **Staff menu scroll.** The command list now scrolls. The admin Custom UI panel stays 500 by 500, and the scroll area is 340 pixels so the title, tabs, and buttons stay on screen.
- **bummertownbum is an admin.** He gets ADMIN MENU, including SPEED 2:00.
- **Add mods from the admin menu.** Admins get a MODS tab. ADD MOD gives that player mod commands. REMOVE takes away a mod added from the menu. Admin names stay manual.
- **Admin MOVE tab.** Admins can bring a player over, shrink or grow them, nudge them, and grab them with a right-hand ray. The grabbed player follows the admin's hand until the menu is opened again. Mods do not get this tab.
- **Send a brought player back.** BRING HERE remembers the spot that player was standing on. SEND BACK puts them there. A second bring keeps the first saved spot. Mods do not get this tab.
- **Admin gravity.** Admins can lower, raise, or reset gravity and jump height for any online player, including themselves. Lower gravity helps a shrunk player jump onto a safe zone. Mods do not get these buttons.
- **Jail Time and Banned rooms.** Kick and jail send a player to Jail Time. Ban sends them to Banned. Holds can be 15 minutes, 30 minutes, 1 hour, rest of day, 3 days, or permanent. A kick ends when that player leaves. A ban or jail stays until the time is up or staff release them.

### Other
- **Noesis HUD notes** are saved in `NOESIS_HUD.md`. The current Custom UI HUD stays in place.
- **LevelManager** dropped unused global-reset and previous-wave death-sequence tracking.
- **Permanent mods list is empty.** `SouthernRebelTX`, `Crowe.775`, and `EliminatorPK` are off the built-in lists. Admins are `Eliminater74` and `bummertownbum`. Extra mods are added from the admin menu.

### Editor setup
- Assign an AudioGizmo to HUD `heartbeatSFX` if you want the proximity heartbeat. Leave it empty to keep the sensor visual only.
- Create a leaderboard in World Settings named `BestStreak`. Place a Leaderboard Gizmo and point it at that board. `PlayerData:bestStreak` is already the saved value.
- Keep the gameplay HUD Custom UI on Screen Overlay. No Interaction is fine, because that HUD has no buttons. Interactive, Non Blocking also works.
- Add a second Custom UI for the admin tools. Set it to Screen Overlay, Interactive, Blocking. Attach `HUD_AdminMenuPanel`. Assign that entity to HUD `adminMenuPanel` and PlayerManager `adminMenuPanel`. Match the gameplay HUD scale, currently `0.53, 0.50, 0.39`. Leave that Custom UI Width and Height at 500. The panel stays hidden until an admin or mod opens it.
- Create a Variable Group named `WorldData` and add it to this world. Inside it, create World Persistent Variable `statsEpoch` as Number, initial value 0. Create World Persistent Variable `jokeTargetList` as Object and leave it empty. Create World Persistent Variable `banList` as Object and leave it empty. Create World Persistent Variable `modList` as Object and leave it empty. `PlayerData:statsEpoch` is a Number on each player, also start at 0.
- Place a Raycast Gizmo for admin grab. Set Collide With to Players or Both. Assign that gizmo to GameAdmin `grabRay`. RAY PICK and RAY GRAB still try a look-cone fallback if the gizmo is empty.
- Keep the hold-room spawns named `Admin: Spawn_Jail` and `Admin: Spawn_Banned`. PlayerManager finds those gizmos by name. That script has no extra editor slots for them.

### In-world changelog sign
- `Changelog.ts` lists one player note per line for v27.1.1.
- The sign still shows 5 notes per page, holds each page for `holdSeconds` (default 8), then loops.

---

## [27.1.0] — 2026-12-21

This release covers the script audit after v27.0.0: server authority, match saves, AFK, HUD, joke list, stats, and the in-world changelog sign.

### Features
- **Server hit validation.** Gun and knife hits must match a known weapon, a live zombie, and a nearby hit point. Knife range is 5 m. Damage still comes from the server weapon table.
- **Admin live overlay.** Mods see `W# A:# L:# P:# Q:#` under the zombie counter. Other players do not.
- **Saved best kill streak.** `PlayerData:bestStreak` keeps the highest combo. YOUR STATS shows Best Streak.
- **Lifetime waves survived.** `PlayerData:wavesSurvived` counts each cleared wave for living players who spawned into the match. YOUR STATS shows Waves Survived. This is separate from Highest Wave.
- **Joke put-down notice.** The fake-killed player sees `YOU WERE KILLED BY` plus the shooter's name for 5 seconds. `MOVED TO A NEW SPOT` waits until that message ends.
- **Joke List gesture.** Admins and mods open or close the menu by putting the left hand behind the left side of the head. The panel is drawn on the existing HUD Custom UI. A `JOKE LIST` popup confirms the open.

### Bug Fixes
- **Admin match commands** now fire as server local events after the pad check, then re-check `AccessControl`.
- **Joke list edits** are allowed only while that mod has the menu open on the server.
- **Gun and knife damage** ignore client damage. Shots are rate-limited. Headshots are computed on the server.
- **Knife kills** send the killer, hit point, and sequence, so the kill, XP, and wave count apply.
- **Highest Wave** saves only for players who spawned into the match.
- **Heals, speed, ammo fill, and joke hits** are collected on the server and clamped.
- **Joke target hits** are stored per target.
- **Game end** unloads live zombie controllers and cancels wave timers.
- **Mod lists** now match. `SouthernRebelTX` and `Crowe.775` were removed. Mods are `EliminatorPK` and `bummertownbum`. Admin is `Eliminater74`.
- **AFK watchdog** counts head and hand motion, shots, and damage. Stage 1 shows a warning popup.
- **Kill, headshot, and ammo saves** batch on an 8 s flush, level-up, and exit, and refuse a lower stored total.
- **Late joiners** get the live wave on the HUD.
- **Notes sign** lists 1,500 boss XP and the current build.
- **VERSION** and `notes.ts` are included in the version bump.
- **Proximity sensor loops** stop when a player leaves.
- **XP and level-up popup timers** are per player.
- **Spawn debug counts** stay off the player HUD.
- **Joke list updates** go only to mods with the menu open.
- **Global reset** wipes ammo and offline players on next join.
- **PersistenceDoctor** dumps keys only for authorized players.
- **Ammo ground cap** is used. Speed drop controllers are disposed.
- **Stuck zombies** that stay stuck after teleport are recycled.
- **Joke menu state** clears on leave. YOUR STATS hides while the menu is open.
- **Admin portal** opens for any nearby authorized player.
- **Next-wave preload** runs during the 1 s clear window.
- **Joke target prop** defaults to empty.
- **Session timer** starts when each player joins.
- **Death-sequence maps** roll each wave and still check the previous wave.
- **Speed timers** cancel on cleanup, end, and leave.
- **Zombie visibility pulses** clear in cleanup.
- **Zombie targeting** uses cached player positions.
- **Freeze recovery** falls back to the lobby, then a dead spawn.
- **Joke List menu** no longer waits for the left hand to rise above the head.

### Editor setup
- Keep the existing HUD Custom UI. No second Custom UI is needed for the Joke List menu.
- For ADD / REMOVE / CLOSE in VR, set that HUD Custom UI Input mode to Interactive, Blocking. Non Blocking does not take headset clicks. This editor has no Raycast row.
- `bestStreak` and `wavesSurvived` are PlayerData number variables. They are already in the world if those two were created.

### In-world changelog sign
- `Changelog.ts` lists one player note per line for v27.1.0.
- The sign still shows 5 notes per page, holds each page for `holdSeconds` (default 8), then loops.

---


## [27.0.0] — 2026-12-21

### Bug Fixes
- **HUD joke list menu hand gesture never opened the panel.** `HUD.ts` `checkJokeGesture()` used `this.world.getLocalPlayer()`. The HUD script runs on the server, so that returned the server player, and the admin check failed. The check now loops over every player from `this.world.getPlayers()` (the same way `ModToolkitGestureManager` works), keeps one hand-up flag and 1 s debounce per player id, and opens or closes the menu for that player only.
- Gesture state is cleared when a player leaves the world.

---


## [26.1.67] — 2026-12-20

### Changes
- **HUD joke list menu (replaces the trigger tool from v26.1.66).** New `HUD_JokeMenu.ts` adds a point-and-click panel to the HUD for admins and mods only. Open or close it by raising the left hand above the head (`leftHand.position.y > head.position.y + 0.3`, the same check as the ModToolkit gesture manager, checked every 100 ms, 1 s debounce, 0.3 threshold). No world triggers or new editor fields.
- **Menu contents:** PLAYERS ONLINE with ADD and REMOVE buttons per player (ON shows when a player is already listed), JOKE LIST with a REMOVE button per saved name (works when the player is offline), a status line, and a CLOSE button.
- **HUD.ts / PlayerManager.ts / Events.ts:** new events `jokeListEdit` (HUD asks the server to refresh, add or remove) and `jokeListState` (server broadcasts the saved list). PlayerManager checks `AccessControl.isModOrHigher` on the server, changes the saved world list, shows the result popup to the admin, and broadcasts the new list. The saved list is still merged with `jokeTargetNames`.
- **GameAdmin.ts:** the joke trigger tool fields (`jokeNextTrigger`, `jokeAddTrigger`, `jokeRemoveTrigger`, `jokeListDisplay`) and methods from v26.1.66 were removed.

---


## [26.1.66] — 2026-12-20

### Changes
- **Replaced in v26.1.67 by the HUD joke menu (hand gesture, no triggers).**
- **GameAdmin.ts — joke list tool for admins and mods.** New GameAdmin props: `jokeNextTrigger`, `jokeAddTrigger`, `jokeRemoveTrigger`, and `jokeListDisplay` (Text Gizmo). Admins and mods step on NEXT to pick an online player, then ADD or REMOVE to change that player in the saved joke list. Other players get ACCESS DENIED. Popups go only to the admin or mod. The panel shows the saved list and the picked player.
- **GameConfig.ts** — new world variable key `JOKE_LIST_KEY` (`WorldData:jokeTargetList`), saved across servers with `persistentStorageWorld.setWorldVariableAcrossAllInstancesAsync`.
- **PlayerManager.ts** — the joke target check now merges `jokeTargetNames` from the prop with the saved world list.

### Editor setup (new GameAdmin fields)
- `jokeNextTrigger` — trigger to pick the next online player.
- `jokeAddTrigger` — trigger to add the picked player to the joke list.
- `jokeRemoveTrigger` — trigger to remove the picked player from the joke list.
- `jokeListDisplay` — Text Gizmo that shows the list and the picked player.

---


## [26.1.65] — 2026-12-20

### Changes
- **Callouts.ts / PlayerManager.ts — smaller joke target banner.** The PUT DOWN banner and the reward line used the crown kind (font size 8), which was too large to read when the line is long. New callout kinds: `joke` (font size 3, gold) for the PUT DOWN banner, and `jokeHit` (font size 4, gold) for the "HIT NAME n/5" line and the reward summary line. Text and timing are the same.

---


## [26.1.64] — 2026-12-20

### Bug Fixes
- **Gun.ts — joke target reward no longer deletes reserve ammo.** `refillAmmo` used to set the reserve back to the weapon default (for example 180), which wiped large reserves such as 10,000. It now adds +100 reserve and fills the magazine, and keeps the current reserve. Callout: "+100 AMMO  CLIP FULL".
- **PlayerManager.ts** — reward summary line now says "+100 AMMO" instead of "FULL AMMO".

---


## [26.1.63] — 2026-12-19

### Changes
- **Zombie.ts / PlayerManager.ts** — Joke target: on the last hit the target now moves to another alive spawn point (at least 2 m from where they stand) and sees "MOVED TO A NEW SPOT". Health, score and ammo are unchanged.
- **PlayerManager.ts** — Joke target default name is `bummertownbum`.

### Bug Fixes
- **Zombie.ts** — Removed the stage E safe hold (added in v26.1.62). It froze zombies near players and made them walk oddly. The normal 3 s appear hold and the safe spawn in SpawnManager stay.

---


## [26.1.62] — 2026-12-19

### Invisible zombie fixes
- **SpawnManager.ts** — Safe spawn: a spawn point is used only when it is at least 7 m from every living player (cached player positions). If no door is clear, the spawn waits 1 s and tries again. After 4 retries it uses the door farthest from players, so a wave never stalls. `pickSpawnLocation` picks at random from safe doors only and falls back to the farthest door.
- **Zombie.ts** — Safe hold (stage E) was removed in v26.1.63: it made zombies freeze and walk oddly near players. The normal 3 s appear hold is unchanged.

### Setup note
- **Editor (no code)** — One copy of each zombie model sits out of sight at the bottom of the world. Every headset loads those models when the world loads, so spawned zombies show sooner. Keep them in the world. Assign WaveManager slots from those same models.

---


## [26.1.61] — 2026-12-19

### Joke target
- **Events.ts / Gun.ts / PlayerManager.ts / LevelManager.ts** — A shot that hits a Player now broadcasts `hitJokeTarget`. On the server, PlayerManager checks the name against the new `jokeTargetNames` list (comma separated, upper/lower case ignored, default `bummertownbum`, empty turns it off). During a running game, hits on a listed player count like zombie hits: hit sound, "HIT NAME n/5", and the target sees "SHOT BY <shooter>".
- **PlayerManager.ts** — At the last hit (`jokeHitsToKill`, default 5), every headset shows a banner for 5 seconds: "★ <killer> PUT DOWN <target> ★". The killer also sees their own copy, so the name is easy to read. The target's real health, score and game are not changed. On the last hit the target is moved to another alive spawn point (at least 2 m from where they stand; only if they are alive in the running game) and sees "MOVED TO A NEW SPOT".
- **PlayerManager.ts / Gun.ts / LevelManager.ts** — Reward for the killer: 500 XP, 20% health (+4 HP, capped at 20), full ammo (new `refillGun` event fills the magazine and reserve), and 2 minutes of speed. The reward line shows after the banner ends so it does not cover the name. The target can be shot again after the kill.

### Bug Fixes
- **PlayerManager.ts** — Boss kill speed timer showed SPEED 2:00 instead of 3:00. The speed event to the HUD always sent the 2 minute default. The server now stores each boost's real end time and sends the true seconds left: 3:00 for a boss kill, 2:00 for speed balls and admin speed. Admin speed no longer resets the countdown when it re-applies the boost after the teleport.

---


## [26.1.60] — 2026-12-19

### Boss traits
- **BossTraits.ts (new) / SpawnManager.ts / Zombie.ts / HUD.ts / PlayerManager.ts / Events.ts** — Each boss name now has one trait. THE BUTCHER hits for 2 health. THE GRAVEKING has 1.4x health. THE HOLLOW SAINT moves 1.25x faster. THE RED WARDEN takes 0.75x damage. THE BONE CHOIR attacks 0.65x faster. Base boss health and speed are unchanged. The trait shows under the boss name on the HUD and in the boss popup. `hitPlayer` takes an optional damage value (default 1).

### Headshots
- **Zombie.ts** — Headshot detection now uses the zombie model's own bounding box (render bounds, then physics bounds). The head line is the top 15% of that box. Short or tall models (samurai, lich), the 2x boss scale, and slopes now give correct headshot labels. Old 1.6 m / 3.2 m root height stays as a fallback.

### HUD and feedback
- **Events.ts / PlayerManager.ts / HUD.ts / Gun.ts** — Speed boost now shows a "SPEED m:ss" countdown under the clock. `applySpeedBoost` carries the boost length in seconds.
- **Gun.ts** — Low ammo callout: when a wave is cleared and the reserve is below one full magazine, the player sees "LOW AMMO - GRAB AMMO BOXES" (at most once every 10 seconds).
- **Changelog.ts** — The in-world changelog sign now shows pages of 5 notes, holds each page for `holdSeconds` (default 8), and loops. The script can sit on any object (for example the backboard); assign the Text Gizmo to the new `textGizmo` slot. The old setup (script on the Text Gizmo) still works.

### Bug Fixes
- **WaveManager.ts** — Ammo drop spawn controllers are now unloaded and disposed when a box is picked up or expires, when old boxes are trimmed, at game end, and when a spawn fails. Old boxes no longer leak controllers in long games.
- **bump-version.sh** — The Changelog.ts step now updates the `version` and `date` fields to match the new sign script.

---


## [26.1.59] — 2026-12-19

### Phone and mobile
- **Gun.ts** — Phones no longer hold the knife (there is no melee button on touch). Desktop keeps it.
- **Gun.ts / Zombie.ts / ZombieUpdateManager.ts** — Phone aim assist: a shot that misses a zombie bends up to about 8 degrees toward the nearest zombie chest (45 m range). VR shots are unchanged.
- **HUD.ts** — New white crosshair in the center of the screen on phones.
- **Gun.ts** — Reload now fills the magazine from reserve ammo instead of giving free bullets. New OUT OF AMMO popup when the magazine and reserve are both empty.
- **HealthPickup.ts / PlayerManager.ts / Events.ts** — Health pickups ask the server to heal, so they work on every device. Heal raised from 2 to 4 HP. Shows a +HEALTH popup.
- **Knife.ts** — The knife now damages only live zombies.

### Balance
- **LevelManager.ts** — Boss XP lowered from 10,000 to 1,500. Phone headshot bonus raised from 25 to 40 XP.
- **WaveManager.ts** — Ammo drop chance grows with the wave (41.6% on wave 1, up to 65%). Co-op adds 25% more zombies per extra living player (max 2.5x; solo unchanged).
- **PlayerManager.ts** — Last stand: the last living player gets one SECOND WIND per game at 10 HP.

### Feedback and admin
- **PlayerManager.ts** — Kill streak popups at 3 kills and every 5 after that.
- **WaveManager.ts** — Optional waveClearSFX property plays a fanfare when a wave is cleared.
- **HUD.ts / HUD_PlayerStats.ts / Gun.ts** — Wave timer and session timer under the clock. Accuracy row on the stats panel.
- **GameAdmin.ts / WaveManager.ts** — skipToWaveTrigger and skipToWaveNumber jump straight to a chosen wave.
- **GameConfig.ts / LevelManager.ts / PlayerManager.ts** — DOUBLE XP rounds every 4th non-boss wave.

### Bug Fixes
- **HUD.ts** — Short HUD timers are tracked and cancelled on dispose.
- **LevelManager.ts** — Late joiners who are alive get the wave-clear XP.

---


**TypeScript:** 4.7.4. That is the compiler shipped with the Horizon desktop editor, and it is the compiler the test build uses. A newer TypeScript on npm would not change this world. `package.json` and `editor_scripts` both stay on 4.7.4.

This December update is what players see on the in-world changelog sign and the notes sign.

**On the in-world sign (v26.1.58, December 18, 2026):** speed balls sit just above the zombie floor.

---

## [26.1.58] — 2026-12-18

### Speed balls

- **WaveManager.ts** — Balls were sitting slightly in the floor. They now sit half a meter above the door floor, and a ball that landed low is lifted to that height.

---

## [26.1.57] — 2026-12-18

### Boss

- **LevelManager.ts** — A boss kill now adds 10,000 XP. The reward number was in the script, and the kill never awarded it. Full health and 3 minutes of speed were already given to the killer.

---

## [26.1.56] — 2026-12-18

### Boss

- **PlayerManager.ts** — The other player saw the winner banner, and the killer saw nothing. The speed popup was replacing that banner on the killer, and the death packet's player reference could miss their screen. The killer now gets the winner banner on their own headset, and SPEED 3:00 follows after it.

---

## [26.1.55] — 2026-12-18

### Speed balls

- **WaveManager.ts** — Placement could snap to a nav mesh above the doors, which left most balls in the air. Balls now use the door floor, skip any nav point sitting above that floor, and every spawned piece is lowered again after the mesh appears.

---

## [26.1.54] — 2026-12-18

### Speed balls

- **WaveManager.ts** — Balls were spawning 0.75 meters above the nav floor, and the mesh could sit even higher than the spawn point. They now spawn just above the floor, and the visible ball is pulled down if it is still sitting in the air.

---

## [26.1.53] — 2026-12-18

### Sign

- **Changelog.ts** — Dropped the stacked history. Each remaining note is one longer line so the board is wide and short.
- **notes.ts** — The boss reward line says 3 minutes of speed.

---

## [26.1.52] — 2026-12-18

### Boss

- **PlayerManager.ts / Callouts.ts** — The killing blow puts a gold banner on every headset: the player's name and which boss they felled. That player gets 3 minutes of speed. A speed ball is still 2 minutes.

---

## [26.1.51] — 2026-12-18

### Speed balls

- **WaveManager.ts** — Kill drops are 20%. Balls are placed from the door points on the arena, at least 8 meters apart, so wave 1 is not empty and a pair does not land at the player's feet.

---

## [26.1.50] — 2026-12-18

### Spawns

- **Zombie.ts** — A new zombie stays at its door. It is no longer pulled up to 8 meters onto the nav floor, and it is no longer stepped toward the nearest player.
- **ZombieNav.ts** — A zombie that is actually stuck in a door still moves onto the nav floor, beside that door. The rescue no longer searches around the player, which was dropping a whole wave in the safe zone.

---

## [26.1.49] — 2026-12-18

### Boss

- **HUD.ts / Zombie.ts** — While a boss is alive, every headset shows a small health bar under the wave sign. It fills down in 5 percent steps and changes color as the boss gets low. The bar hides when the boss dies. The zombie mesh is unchanged.

---

## [26.1.48] — 2026-12-18

### Admin

- **GameAdmin.ts / PlayerManager.ts** — Speed Boost no longer turns on inside the admin room. That person sees `SPEED IN 10` down to `SPEED IN 1` in their headset only. At the end they get the 2-minute boost. It is applied again a few seconds later so the spawn back into the game does not clear it.

---

## [26.1.47] — 2026-12-18

### Lobby

- **MovingPlatform.ts** — The lobby deck stays still for at least 12 seconds when someone joins the world. A saved shorter hold no longer cuts that short.
- **LobbySpawnGuard.ts** — Join placement keeps putting that person on the moving lobby through those 12 seconds, on the deck's current spot. Match start is unchanged.

---

## [26.1.46] — 2026-12-17

### Admin

- **GameAdmin.ts** — New `boostSpeedTrigger` slot. The person who walks into it gets the 2-minute speed boost (walk 8, sprint 1.8). Walking in again refreshes the 2 minutes. Other players are not boosted.

---

## [26.1.45] — 2026-12-17

### Admin

- **GameAdmin.ts / PlayerManager.ts** — Reset Saved Wave wipes only the player who pushes the button. Their stored best wave and their Highest Wave score go to 0. Everyone else in the world is left alone.

---

## [26.1.44] — 2026-12-17

### Admin

- **GameAdmin.ts** — Reset Saved Wave asks the server to wipe every player who is online.
- **PlayerManager.ts** — The stored best wave and the Highest Wave board go to 0, and the on-screen stat follows.
- **PersistenceManager.ts** — After that wipe, ending the match or leaving cannot save the wave they were already on. A new match is allowed to save again.

---

## [26.1.43] — 2026-12-17

### Lighten the fight

- **Zombie.ts** — A zombie only writes a new run speed when the speed actually changes. Zombies far from you update their animation and range less often. The visibility check stops once the short appear wait is over.
- **PlayerManager.ts** — A cleared wave restores 30% health, up from 20%, and less if you are already near full.

The wave still brings a few zombies in at once, and a new one still waits 3 seconds.

---

## [26.1.42] — 2026-12-17

### Pace

- **SpawnManager.ts** — Up to 3 zombies load at once, 0.4 seconds apart. The next starts as soon as one finishes.
- **Zombie.ts** — A new zombie stands still for 3 seconds, then it can move and hit. The 12 second freeze is gone.

The work that actually lightens the server stays: no floating damage numbers, stats save every few seconds, and zombies share one update loop.

---

## [26.1.41] — 2026-12-17

### Slow server

- **WaveManager.ts** — A grabbed speed ball is unloaded from the spot it was spawned, even when the spawn root is not ready yet.
- **SpeedPickup.ts** — The gold mesh is hidden and shrunk. The static collider is left alone.
- **SpawnManager.ts** — Only one zombie loads at a time. The next waits 2 seconds.
- **Zombie.ts** — During the 12 second hold, a new zombie stays on its spawn point instead of stepping toward you while the mesh is still missing.

---

## [26.1.40] — 2026-12-16

### Speed ball

- **WaveManager.ts** — A speed ball is spawned with a spawn controller and unloaded whole when someone grabs it. The collider is not switched off or deleted by itself.
- **SpeedPickup.ts** — Grabbing a ball no longer changes the static collider or deletes its pieces.

---

## [26.1.39] — 2026-12-16

### Banners

- **Callouts.ts** — Popups use a dark card and a color for each kind of message, instead of black text on white.
- **HUD.ts** — The counter is cyan while zombies wake up, amber while more are incoming, and gold on the last one.

---

## [26.1.38] — 2026-12-16

### Feel

- **PlayerManager.ts** — Living players gain 20% health, or less if they are close to full, when a wave clears. Boss waves announce the boss name. Going down says you return next wave, and the return says YOU'RE BACK. Health at 30% says HEALTH LOW once per drop.
- **HUD.ts** — The counter says Waking up, Incoming, and LAST ONE instead of a spawn count that looked stuck.
- **Gun.ts** — Picking up ammo shows +100 AMMO.

---

## [26.1.37] — 2026-12-16

### Speed ball

- **SpeedPickup.ts** — The person who walks into the ball hides and shrinks it on their own screen, including the gold mesh and the trigger. The server deletes every piece the spawn returned, not only the first one.
- **WaveManager.ts** — A speed drop now keeps the full spawn list, so the mesh is deleted with the group.

---

## [26.1.36] — 2026-12-16

### Server load

- **Zombie.ts** — Stopped writing "stand still" and reading visibility on every frame. Upright correction is checked a few times a second.
- **SpeedPickup.ts** — The distance check runs on the server. Walking into the trigger still collects it.
- **PlayerManager.ts** — Player positions are cached 4 times a second instead of 10. Zombie targeting still uses that cache.

Reviewed and left alone: zombie AI already shares one update loop, stats and XP already save every 8 seconds, damage numbers stay off, and zombies already enter one per second.

---

## [26.1.35] — 2026-12-16

### Invisible zombies

- **Zombie.ts** — Placing a zombie was clearing the hold, so the body could walk while the mesh was still missing. A new zombie now stays still and cannot hit for 12 seconds.
- **SpawnManager.ts** — The wave was releasing every zombie 75ms apart, which piled the meshes onto a slow server. They now arrive one per second.

---

## [26.1.34] — 2026-12-16

### Speed pickup

- **WaveManager.ts** — Collecting a ball was deleting the script object and leaving the mesh in the world for everyone else. The spawner now deletes the whole spawned group, including the ball, the trigger, and the collider.

---

## [26.1.33] — 2026-12-15

### Invisible zombies

- **Zombie.ts** — A revived zombie stands still and cannot deal damage for 8 seconds. Visibility is forced again at 0.5s, 1.5s, 3s, 5s, and 8s, including child meshes. The old 2.5 second window was over before the mesh arrived.

---

## [26.1.32] — 2026-12-15

### Speed pickup

- **SpeedPickup.ts** — Grabbing a ball hid it only on that player's machine. It now tells every client to hide it and the server deletes the spawned group, the same way an ammo box is removed.

---

## [26.1.31] — 2026-12-15

### One admin script

- **GameAdmin.ts** — Holds every admin button: match reset, end game, quit, restart wave, skip wave, saved-wave wipe, kill and headshot reset, global wipe, +1000 kills, +1000 headshots, +1000 ammo, full health, and the admin-room door. `AdminPanel`, `AdminPortal`, and `KillBooster` no longer register a component.

---

## [26.1.30] — 2026-12-15

### Admin panel

- **AdminPanel.ts** — Two new triggers, same access as the kill boost. The person who walks in gets +1000 reserve ammo, or their health bar filled to 100% if they are alive in the match.
- **Gun.ts** — Listens for that ammo button and fills the magazine.
- **PlayerManager.ts** — Applies the health fill and pops up `HEALTH  100%`.

---

## [26.1.29] — 2026-12-15

### Boss reward, XP, and speed drops

- **PlayerManager.ts** — The player who kills a boss is healed to full (the bar's 100%), gets the 2 minute speed boost, and sees `BOSS KILL +10000 XP`.
- **LevelManager.ts** — Boss kills add 10,000 XP. Joining no longer writes XP as 0 when the save has not loaded yet. A zero read is retried, and a stored level above 0 restores the XP for that level. Awards before the load finishes are kept and added on top.
- **PersistenceManager.ts** — A save that is lower than the stored XP is refused, so a bad join cannot wipe the level leaderboard.
- **WaveManager.ts** — Speed drops are placed a few meters from a player on the zombie floor. The log now shows where the ball was requested and where it actually landed. The mesh is forced visible.

---

## [26.1.28] — 2026-12-15

### Speed pickup

- **SpeedPickup.ts** — Walking into the ball sets your speed on your own client and shows `SPEED  2:00`. It also tells the server, which starts the 2 minute timer. The popup was only on the server before, and that message never arrived, so the ball vanished and nothing else happened.
- **PlayerManager.ts** — Listens for that pickup message again and applies the boost.
- **WaveManager.ts** — Drops are placed by walking the zombie nav mesh from a spawn point and stopping before the edge, so they stay inside the walls.

---

## [26.1.27] — 2026-12-15

### Zombies and speed

- **ZombieNav.ts** — The side approach rotated the whole path by up to 70 degrees, so the route went sideways and looked like the zombie was running away. They now walk toward the player and stop about 2 meters to one side.
- **Zombie.ts** — A zombie cannot land a hit for 2.5 seconds after it revives, so an invisible body does not damage you. Visibility is forced again at 0.4s, 1.2s, and 2.5s.
- **SpeedPickup.ts** — The pickup tells that player's client directly, the same way an ammo box gives ammo.
- **Events.ts** — `applySpeedBoost` only carries `boosted`. The event is already sent to that player.

---

## [26.1.26] — 2026-12-14

### Speed pickups

- **PlayerManager.ts** — Join sets sprint to 1x, and the speed change was only applied on the server. The server now sets walk to 8 and sprint to 1.8, then tells that player's client to do the same. The console logs `Speed boost on for` the player name. A popup still says `SPEED  2:00`.
- **Gun.ts** — The gun is owned by the player, so it applies the boost on the client that actually moves them.

---

## [26.1.25] — 2026-12-14

### Speed pickups

- **SpeedPickup.ts** — The ball was static, and spinning it every frame made Horizon log `Unable to reparent static entity (velocity)`. The spin is off. The pickup still registers when you walk into it.
- **WaveManager.ts** — Stopped setting the position a second time after spawn, which hit the same static-entity error.

---

## [26.1.24] — 2026-12-14

### Speed pickups

- **WaveManager.ts** — A template asset spawned with `SpawnController` made Horizon try to parent the ball, trigger, and collider again, so the drop never reached the floor. Speed drops now use `spawnAsset` and then set the position on the nav-mesh spot. The console logs `Speed drop at x, y, z`.

---

## [26.1.23] — 2026-12-14

### Speed pickups

- **SpeedPickup.ts** — Attach this to the object players should grab. A trigger is optional. Walking within 1.5 meters collects it, plays the optional sound, and removes it.
- **WaveManager.ts** — New `speedDrop` asset slot. Two appear at the start of each wave, and about 18% of kills add another. Each one is a random spot on the zombie nav mesh, inside the area the spawn points cover, not on the body. At most 8 stay on the ground, and 2 carry into the next wave. They are cleared when the match ends.
- **PlayerManager.ts** — A pickup sets locomotion speed to 7.2 for 2 minutes, then back to 4.5. Another pickup refreshes the 2 minutes. A popup says `SPEED  2:00`, then `Speed wore off`.

---

## [26.1.22] — 2026-12-14

### Combat

- **Zombie.ts** — Hits no longer spawn the white floating damage numbers. The zombie still flinches, and damage is unchanged. `FloatingDamage.ts` stays in the project and is not spawned.

---

## [26.1.21] — 2026-12-14

### Zombies

- **Zombie.ts** — Each zombie now keeps one approach side for the life of that spawn, so a pack splits left, center, and right instead of stacking. Targeting prefers a player on the same floor, and a crowded target loses the stick sooner.
- **ZombieNav.ts** — Movement leads a running player by about 0.85 seconds, capped at 4 meters. Inside 4.5 meters they stop flanking and walk in, so they reach a hit instead of orbiting just outside it.

---

## [26.1.20] — 2026-12-14

### Boss

- **SpawnManager.ts** — The boss roll picked a prefab, then a spawn error threw that controller away and built a normal zombie instead. The wave still said BOSS, but the body was an ordinary model. A failed boss spawn now rebuilds the same rolled model. The next boss wave skips the previous model when Wave Manager has another prefab assigned. The console names the model (`FEMALE`, `MALE`, `SKELETON`, `LICH`, `HENCHMAN`, `SAMURAI`) and warns if only one prefab is assigned.

---

## [26.1.19] — 2026-12-14

### Performance

- **Zombie.ts** — Each hit used to spawn a networked damage number and broadcast a flinch to every client. Wave 30 is 90 zombies at the 450 health cap, so full-auto fire flooded the instance until it stopped responding and kicked people. A zombie now shows a number and a flinch at most once every 300ms, and at most 8 numbers exist at once.
- **PlayerManager.ts** — Kills, headshots, and ammo were written to the profile and the leaderboards on every kill, every headshot bullet, and every ammo pickup. Those totals stay in memory and are written every 8 seconds, and again when the player leaves or the match ends.
- **LevelManager.ts** — XP was saved on every headshot hit. The bar still updates immediately. The profile write waits for the same 8 second flush, a level-up, or the player leaving.

---

## [26.1.18] — 2026-12-14

### HUD

- **HUD.ts** — `cycleTimeZone` used `this.playerZones`, but that field was not on the class, so the test build reported `Property 'playerZones' does not exist on type 'HUD'` at line 1090. The map, the zone label, and the save warning flag are on the class now. The clock tick writes each player's zone instead of the raw server hour.

---

## [26.1.17] — 2026-12-14

### HUD

- **HUD.ts** — The clock is a display again. A screen HUD in the headset cannot take a tap.
- **ClockZoneButton.ts** — Attach to a trigger in the lobby. Walking into it steps that player's saved zone and a short popup names the new zone. Stepping in again within 0.8 seconds does not skip an extra zone.

---

## [26.1.16] — 2026-12-14

### HUD

- **PlayerClock.ts** — Turns the server clock into a wall clock. Zone 0 is US Eastern and follows daylight saving (UTC−5 in winter, UTC−4 in summer). The list also has Central, Mountain, Arizona, Pacific, Alaska, Hawaii, UTC, UK, Europe, India, China, Japan, and Sydney.
- **HUD.ts** — The clock label is the zone name instead of SERVER TIME. Each player sees their own zone. Tapping the clock moves to the next zone and saves the index with `setPlayerVariable` on `PlayerData:tz`. If that variable is not in the world yet, the clock still shows Eastern and the console asks for a Number variable named `tz` in the PlayerData group.
- **GameConfig.ts** — `TZ_KEY` is `PlayerData:tz`.

---

## [26.1.15] — 2026-12-14

### Lobby

- **MovingPlatform.ts** — `extendHold`, `holdMs`, and `rememberDeck` were called from `preStart` and `start` but were not in the class, so the desktop test build reported `Property 'extendHold' does not exist on type 'MovingPlatform'` at line 62. Those methods are in the class now. The 6.5 second hold can actually run.

---

## [26.1.14] — 2026-12-14

### Lobby

- **MovingPlatform.ts** — The deck no longer jumps to the first waypoint the moment the world opens. It stays where it was built for 6.5 seconds at start, and again for 6.5 seconds each time a player joins, so the floor is still under them while the avatar gains collision. Waypoint positions are copied so a child waypoint cannot drag the target along with the deck.
- **LobbySpawnGuard.ts** — A join is placed on a lobby spawn immediately and again across the next several seconds, because Horizon often drops the body back at the original spot after the first teleport. If the deck has already traveled, that spawn gizmo is shifted by the same amount before the teleport. Editors are placed on join. The catch zone under the platform still leaves editors alone.

---

## [26.1.13] — 2026-12-14

### HUD

- **HUD_ProximitySensor.ts** — The compass used the body rotation times a fixed forward vector, so the lit diamond did not match where the player was looking at the zombies. It now uses the head look, then `player.forward`, and builds left/right from that look. Every zombie inside 20m is kept for one second and the diamonds point at the group, weighted toward the closer ones. The distance is the nearest zombie.

---

## [26.1.12] — 2026-12-14

### HUD

- **HUD.ts** — The ammo panel was `right: 32` and 220 wide, so it sat on the centered health bar. It now anchors 8px from the right (4px on a phone), is 240 wide, and right-aligns its numbers. The health bar is 34% of the screen wide (46% on a phone) instead of 45% (58% on a phone). The clock uses the same right edge and sits just above the ammo.

---

## [26.1.11] — 2026-12-14

### Movement

- **Zombie.ts** — On revive, the body snaps to the navmesh and then steps toward the nearest player, so a spawn point in a doorway does not leave the zombie inside the frame. Agent radius is narrower (0.35, boss 0.55) so the path can fit through a door. The boss is still twice as tall.
- **ZombieNav.ts** — A zombie that barely moves is sidestepped after about a second and a half, and pulled to a nav point at least 1.8m away if that sidestep is still in the same doorway. The old recovery waited about half a minute and often teleported them onto the same tile. A path that resolves inside a wall falls back to a direct chase.

---

## [26.1.10] — 2026-12-14

### Boss

- **SpawnManager.ts** — Each boss wave rolls one random prefab from the zombies assigned on Wave Manager (female, male, skeleton, lich, henchman, samurai). A failed spawn rebuilds that same model. The next boss wave rolls again. Health is at least 5000 (20× the wave, capped at 15000).
- **Zombie.ts** — Bosses take 45% of incoming damage. Headshots on a boss stay at 2×, so a sniper or rifle cannot delete the giant in a few shots.
- **Changelog.ts** / **notes.ts** — The signs tell players the body is random and the fight is longer. The name cycle is unchanged.

---

## [26.1.9] — 2026-12-12

### Boss

- The wave-5 boss was easy to miss. With no Lich prefab it used a normal model, about 4× health, and a small speed cut, so it died in the pack and only the red panel changed.
- The boss is now twice as tall, at least 800 health (8× the wave, capped at 4000), and about half speed. Its reach and collision radius match the size. Headshots count only above the raised head, so chest shots on the giant are not headshots.
- A red popup shows the boss name when that zombie actually revives. Normal zombies scale back to 1 so a reused mesh does not stay giant.
- **Changelog.ts** / **notes.ts** / **README.md** / **VERSION** — The in-world signs and the repo notes list this December update for other players and creators. Version file is v26.1.9. TypeScript stays at 4.7.4.

---

## [26.1.8] — 2026-12-12

### Fixed

- **Events.ts** — The wave event now always carries `bossName` as a required string. Horizon’s typechecker drops optional fields from network events, so `{ wave, bossName }` was rejected as extra data on `{ wave: number }`. An empty string still means a normal wave. TypeScript stays at 4.7.4, which is the compiler the desktop editor uses.

---

## [26.1.7] — 2026-12-12

### Mobile

- **Gun.ts** — Phones and desktop no longer have to grab the gun before they can shoot. On those devices the fire and reload buttons are connected as soon as the weapon equips. Aiming already used the camera. A phone tap that fires grab-end no longer disarms the gun. Controller haptics are skipped on mobile so a missing hand cannot throw during a shot. VR still requires a hand grab.
- **HUD.ts** / **HUD_KillFeed.ts** — On a phone, the health bar, ammo, kill counter, and clock are lifted off the bottom corners so they are not covered by the virtual joystick or the jump button. VR and desktop keep the previous layout.
- **Changelog.ts** / **notes.ts** — The in-world signs tell phone players how to fire and reload.

---

## [26.1.6] — 2026-12-12

### Boss waves

- **SpawnManager.ts** — Waves 5, 10, 15, and every 5th wave after that spawn one boss as part of the normal zombie count. The boss uses the lich prefab when it is assigned on WaveManager. Health is 4x the wave health, capped at 2000. Walk speed is 85% of the wave speed, and never below 0.9. If the lich asset is missing, a normal model is used and a warning is logged. A failed boss spawn builds a new lich controller instead of dropping the boss.
- **WaveManager.ts** — The HUD is told the boss name when the wave number updates, including wave skip. Names cycle: THE BUTCHER, THE GRAVEKING, THE HOLLOW SAINT, THE RED WARDEN, THE BONE CHOIR.
- **HUD.ts** — On a boss wave the top panel label changes from WAVE to BOSS, the border turns red, and the boss name is shown under the number.
- **Events.ts** — `viewWave` carries an optional `bossName`.
- **Changelog.ts** — The in-world sign tells players about boss waves.

### Compile fix

- **SpawnManager.ts** — Restored `refundZombie()`. Horizon reported `Property 'refundZombie' does not exist on type 'SpawnManager'` at WaveManager line 549. The method adds one replacement zombie and does nothing while a wave reset is clearing the board. The current death path still uses `handleZombieDeath(zombie, replace)` and does not call this method, so a stuck death is still counted once.

Assign the Lich prefab on the Wave Manager entity in the desktop editor. Without it, the boss still has boss health but uses a normal zombie model.

---

## [26.1.5] — 2026-12-12

### Stability & Bug Fixes

- **SpawnManager.ts** — In-flight spawn timers and `spawn()` promises are cancelled and generation-stamped on wave start, reset, and skip. A callback from the previous wave can no longer decrement the next wave's remaining count or spawn on a disposed controller. A spawn that resolves with no root entity is refunded and logged with the wave number.
- **SpawnManager.ts** / **WaveManager.ts** — A zombie death with no killer now queues exactly one replacement. The old path refunded once in WaveManager and again when the controller lookup missed, so one stuck death added two zombies. Player kills still do not spawn a replacement. `newWave()` now accepts a world that only has the samurai prefab assigned.
- **HUD.ts** — The low-health vignette used `health <= 30` while max health is 20, so the red tint never turned off. It now turns on at 6 HP (30%). The headshot callout uses the same bands as `Zombie.hitZombie` (2x through 7x). The counter says "Preparing Wave..." while bundles are downloading and no zombie is alive yet.
- **Gun.ts** / **Knife.ts** — Force Hold / `attachToPlayer` is retried up to five times, 300ms apart, and null `.as()` casts no longer throw. Retries stop once the player grabs the gun or lets go of the knife.
- **VoiceManager.ts** — The 2-second voice retry is tracked and cancelled in `cleanup()`, and both the retry and the 10-second sweep skip invalid player references.
- **LevelManager.ts** — The survival XP bonus is paid only to players still in the alive set. The wave-clear bonus is unchanged.

### Still needs a live test

Desktop editor test build, and a headset preview if one is connected. This world cannot publish a private build. Especially wave reset during a spawn, a solo join (Force Hold), and a 2-player late join.

---

## [26.1.4] — 2026-05-07

### Stability & Bug Fixes

- **SpawnManager.ts** — Dead zombie bodies now vanish immediately on kill. Fixed bodies staying on the ground and blocking wave completion by setting `visible = false` instantly on confirmed death, then polling the SpawnController state until the engine confirms the entity is fully gone before recycling the slot.
- **SpawnManager.ts** — Fixed ghost zombie counts causing waves to never end. Root cause was `processedZombieDeathSeq.clear()` in `newWave()` — late-arriving duplicate death events from the previous wave bypassed deduplication after the clear, hit `handleZombieDeath` with no matching controller, and issued `zombiesRemainingToSpawn++` creating permanent phantom counts. Fix: removed the clear entirely.
- **SpawnManager.ts** — `checkAndRecycle` now handles the `Loaded + roots` SpawnController state (Horizon can hold a live entity in Loaded state). Added 10-second hard timeout with force-unload for stuck controllers.
- **SpawnManager.ts** / **WaveManager.ts** — `startWave()` now calls `sc.unload()` before `sc.dispose()` for Active and Unloading controllers so entities are properly despawned on wave transitions instead of being orphaned.

### New Systems

- **AFKWatchdog.ts** — Added 3-stage freeze recovery system. Stage 1: soft AFK warning at 20s idle. Stage 2: freeze recovery teleport at 35s stationary (fires `freezeRecovery` event). Stage 3: hard kick at 90s idle.
- **PlayerManager.ts** — Added `onFreezeRecovery` handler. When the watchdog detects a stationary player, the server teleports them to a random alive spawn point using `SpawnPointGizmo.teleportPlayer()` — a native engine call that may unstick a frozen Horizon client without requiring a rejoin.
- **WaveManager.ts** / **SpawnManager.ts** — Added `samuraiZombie` prop slot for the upcoming Samurai enemy variant. Assign the NPC asset in the editor to enable it.

### Removed Systems

- **Zombie.ts** / **Events.ts** / **WaveManager.ts** — Removed ghost hunt marker system (non-functional, wasted entities in zombie prefabs).
- **Events.ts** — Removed `requestHudRefresh` event (HUD refresh button approach replaced by server-side freeze recovery).

---

## [26.1.3] — 2026-05-03

### Zombie AI

- **Zombie.ts** — Hit Rush: every time a zombie takes damage and survives, it bursts to 1.9× speed for 1.5 seconds. Wounding a zombie without killing it now causes it to charge the shooter. Timer handle stored as `hitRushTimer` and cancelled in `cleanup()` and `finishReviveServer()`.
- **Zombie.ts** — Ammo Sound Awareness: zombies within 22m of a player who picks up an ammo box investigate that position for 4 seconds via the new `ammoPickedUp` local event. Grabbing ammo in a crowd reveals your position.
- **Zombie.ts** / **ZombieNav.ts** — Coordinated Flanking: each zombie is assigned one of five fixed approach sectors (−120°, −60°, 0°, +60°, +120°) based on its entity ID. Groups naturally encircle the player instead of all charging from the same direction. A ±12° random jitter per flank interval keeps movement from looking mechanical.

### Ammo Leaderboard

- **Events.ts** — Added `ammoPickedUp` local event `{ player }`. Added `'ammo'` to the `updateLeaderboard` stat union type.
- **GameConfig.ts** — Added `AMMO_KEY` (`PlayerData:ammo`) and `LEADERBOARD_AMMO` (`MostAmmo`).
- **PersistenceManager.ts** — Added `saveAmmo()` and `resetAmmoOnly()` following the same pattern as kills/headshots.
- **AmmoBox.ts** — Broadcasts `ammoPickedUp` server-side the moment a box is collected.
- **PlayerManager.ts** — Tracks `playerAmmo` per player. Loads from persistence on join. Increments, saves to persistence, and updates the `MostAmmo` leaderboard on every pickup. Cleans up on player exit.
- **LeaderboardManager.ts** — Added `ammoLeaderboardName` prop (default `"MostAmmo"`). Routes `'ammo'` stat to that board.

---

## [26.1.2] — 2026-04-26

### Navigation System

- **ZombieNav.ts** — Added exclusion zones along all outside walls. Zombies no longer spawn in the narrow gaps between outer wall geometry, eliminating stuck-spawn cases in wall cavities.
- **ZombieNav.ts** — Added exclusion zones over all safe-zone areas. Zombies can no longer spawn directly on top of safe-zones, ensuring players have a reliable refuge.
- **ZombieNav.ts** / **ZombieSpawnPoint.ts** — General navigation zone coverage pass: improved boundary handling and cleaned up zone placement inconsistencies across the map.

### Bug Fixes & Maintenance

- Miscellaneous small bug fixes and code cleanup identified during the navigation audit.

---

## [26.1.0] — 2026-04-20

### Zombie AI

- **Zombie.ts** — Wave-scaled aggression: attack cooldown scales from 2500ms → 1700ms, attack range from 2.5m → 3.0m, brain tick rate from 200ms → 120ms across waves 1–30+.
- **Zombie.ts** — Last-known-position pursuit: zombies chase the last seen position for 8 seconds after losing a target instead of immediately stopping.
- **Zombie.ts** — Cooperative targeting: module-level `targetPressure` map tracks how many zombies are on each player. In multiplayer, zombies spread across all players instead of piling on one.

### Spawn System

- **SpawnManager.ts** — Root cause of `0/N` spawn hang identified and fixed: `dispose()` on a Loading controller cancelled the in-progress bundle download, preventing the cache from populating. Each retry started a fresh download that also got cancelled — infinite loop.
- **SpawnManager.ts** — `startWave()` now keeps controllers in `Loaded`/`Loading` state instead of disposing all. Fresh controllers only created for remaining slots, with `load()` called immediately.
- **SpawnManager.ts** — `spawnNextBatch()` skips `load()` if controller is already `Loaded` (preloaded), going straight to `spawn()` for near-instant zombie appearance.
- **SpawnManager.ts** — All fresh replacement controllers (timeout, error, recycle paths) now immediately call `load()` after creation to pre-warm for next use.
- **SpawnManager.ts** — `preloadPool()` updated to guarantee all zombie variants are loaded (one controller per variant first, then random fill). Prevents cache misses on less common variants.
- **WaveManager.ts** — `preloadPool()` called in `start()` so bundle downloads begin during lobby time, completing before wave 1 starts.

### HUD

- **HUD.ts** — Local clock added to bottom-right corner. 12-hour format with AM/PM. Updates every second. Interval properly cancelled in `dispose()`.
- **HUD_ProximitySensor.ts** — Left/right direction inverted. Horizon's right vector points opposite to UI convention — swapped `sensorLeft`/`sensorRight` bindings to match actual threat direction.
- **HUD.ts** — Version string updated to v26.1.0.

---

## [25.1.0] — 2026-04-18

### Performance
- **AmmoBox.ts** — Replaced `World.onUpdate` (60 FPS per instance) with `setInterval(50ms)`. With 60 boxes active this eliminated ~3,600 redundant calls/sec.
- **FloatingDamage.ts** — Replaced `World.onUpdate` with `setInterval(50ms)`. Float animation now only starts after `initFloatingDamage` event fires, eliminating idle overhead.
- **PirateTrigger.ts** — Replaced `World.onUpdate` with `setInterval(100ms)` started after `npcPlayer` resolves. NPC look-at doesn't need frame accuracy.
- **WaveManager.ts** — Eliminated ammo box spawn delay. Root cause: per-drop code was calling `sc.load().then(() => sc.spawn())` — two sequential async round-trips to Horizon's runtime. Fixed by calling `sc.spawn()` directly (matching the pattern SpawnManager uses for zombies), with the preloader still warming the bundle cache at game start for the first drop.

### Bug Fixes
- **SpawnManager.ts** — `dyingZombies` Set used JS object reference equality (`Set.has()`). Entity wrappers from `rootEntities.get()` and `Events.zombieDeath` are different JS objects for the same entity, so `has()` always returned `false`. Dead zombies were never excluded from `getActiveCount()` — the HUD zombie count didn't drop until 3.5 seconds after each kill. Fixed by adding `dyingZombieIds: Set<bigint>` and comparing by entity ID.
- **SpawnManager.ts** — `handleZombieDeath()` orphan path (zombie with no controller match) incremented `zombiesRemainingToSpawn` even during `forceKillAll()` / wave reset, potentially spawning a phantom zombie in the 1-second window before the next wave. Fixed with `if (!this.isClearing)` guard.
- **WaveManager.ts** — `scheduleCountUpdate()` deferred broadcast timeout had no stored handle. It could not be cancelled in `cleanup()`, and if it fired on a destroyed component it would leave `countBroadcastPending` in a broken state. Fixed with `countBroadcastTimer: number | null`.
- **WaveManager.ts** — `onWaveReset()` and `onWaveSkip()` 1-second delay before `newWave()` had no stored handle. A rapid double-reset/skip within 1 second queued two concurrent `newWave()` calls. Fixed with `waveTransitionTimer: number | null` cancelled before re-scheduling.
- **Zombie.ts** — `performAttack()` had two `setTimeout` calls (300ms speed reset, 625ms damage check) with no stored handles and no `cleanup()` method. If a zombie was unloaded mid-attack, both callbacks fired on the destroyed entity. Added `attackSpeedTimer` / `attackDamageTimer` handles and a `cleanup()` method that cancels both and unregisters from `ZombieUpdateManager`.
- **ZombieUpdateManager.ts** — Module-level `isInitialized` flag was never reset. After a script reload, the new instance found the flag already `true` and skipped connecting the update loop, silently killing all zombie AI. Fixed by adding `cleanup()` that resets `isInitialized = false`.
- **Portal_Entity.ts** — Five `?.as(Type).method()` call sites crashed when `as()` returned `null` (the `?.` only guards the prop being undefined, not the cast result). Fixed all five to `?.as(Type)?.method()`:
  - `teleportSFX?.as(AudioGizmo)?.position.set(...)`
  - `teleportVFX?.as(ParticleGizmo)?.position.set(...)`
  - `teleportVFX?.as(ParticleGizmo)?.play()`
  - `nonRandomDefaultSpawnPoint?.as(SpawnPointGizmo)?.teleportPlayer(player)`
  - `?.as(AudioGizmo)?.stop()` / `?.as(ParticleGizmo)?.stop()`
- **PirateTrigger.ts** — `removeTarget()` called rapidly (e.g. player enters/exits quickly) stacked multiple 1s + 2s timer pairs that all fired concurrently and fought each other over the look-at target. Fixed by cancelling existing timers before scheduling new ones.
- **Knife.ts** — `hitCooldownTimer` handle was not stored. If the knife was despawned during a cooldown the callback fired on a destroyed entity. Added stored handle and `cleanup()`.
- **VisitorLeaderboard.ts** — Per-player 2-second load delay timer had no per-player handle. If a player left before the timer fired it would try to write persistent storage for an invalid player. Added `pendingTimers: Map<number, number>` with cancellation on `OnPlayerExitWorld` and `cleanup()`.
- **LobbySpawnGuard.ts** — Per-player spawn delay timer had no stored handle. Players who left during the delay window were still teleported (to a now-missing player). Added `pendingSpawns: Map<number, number>` with cancellation on `OnPlayerExitWorld`, `player.isValidReference.get()` check inside callback, and `cleanup()`.

### Maintenance
- Removed `.editor` file from git tracking (`git rm --cached .editor`).

---

## [25.0.0] — baseline

Initial tracked version.

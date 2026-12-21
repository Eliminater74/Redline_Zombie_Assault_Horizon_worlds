# REDLINE: ZOMBIE ASSAULT — Feature & Fix TODO

---

## 🖥️ HUD IMPROVEMENTS

### HUD Layout Redesign — standard shooter layout

- [x] **Wave panel** — top-center styled dark panel with cyan border and "WAVE" label (was plain text)
- [x] **Zombie counter** — moved from mid-right (`top:385`) to top-right (`top:8`) — was floating in the middle
- [x] **Stats panel** — moved below zombie counter (`top:110, right:20`) to stop overlapping
- [x] **Ammo** — moved from bottom-left to bottom-right (`right:32`) — shooter convention
- [x] **Clock** — moved to `bottom:140, right:28`, above ammo panel
- [x] **Kill counter** — moved from `bottom:110` to `bottom:0` since ammo vacated bottom-left
- [x] **Health bar** — widened from 33% to 45% of screen

### Noesis UI Migration (large effort — doable)

Horizon Worlds has Noesis UI built into the editor. Migrating from `horizon/ui` to Noesis would give access to full XAML-based UI with WPF-style controls, animations, and data templates.

**What stays the same:** all game logic, event wiring, server-side data flow (SpawnManager, WaveManager, etc.)

**What gets completely rewritten:**

- All `ui.View` / `ui.Text` / `ui.Image` calls → XAML markup files
- `ui.Binding<T>` reactive bindings → MVVM DataContext / `{Binding}` syntax
- `ui.UIComponent` base class → Noesis-specific component base
- Per-player binding scope (`binding.set(value, [player])`) → needs redesign since Noesis renders per-client, not server-scoped

**Difficulty:** Large. Estimate full rewrite of all 5 HUD files (HUD.ts, HUD_KillFeed.ts, HUD_PlayerStats.ts, HUD_ProximitySensor.ts, HUD_PlayerList.ts) plus new XAML files for each panel. Game logic files untouched.

- [ ] **Noesis UI migration** — rewrite HUD layer in XAML/Noesis. Prerequisite: test a single panel (e.g. wave counter) in Noesis first to confirm per-player data binding approach works.

### Ideas

- [x] **Session Timer** — HUD shows `UP` with elapsed session time.
- [x] **Wave Timer** — HUD shows `WAVE` with elapsed wave time.
- [x] **Kill Streak Indicator** — Popup at 3 kills, then every 5 after that. Combo overlay is separate.
- [ ] **Low Ammo Voice/Sound** — Trigger audio cue when mag hits 0, not just visual.
- [x] **XP Gain Popup** — Stats panel shows `+N XP` when `xpGain` fires.

---

## 🧟 ZOMBIE / GAMEPLAY

- [ ] **Wave Difficulty Preview** — Before wave starts, flash "WAVE 5 — FAST ZOMBIES" or similar based on speed/health scaling.
- [x] **Boss Wave** — Every 5th wave spawns one high-HP named zombie (e.g. "THE BUTCHER") with the lich model.
- [x] **DOUBLE XP ROUND** — every 4th wave that is not a boss wave.
- [ ] **Headshots-only bonus round** — not shipped. DOUBLE XP is the only bonus round so far.
- [ ] **Zombie Variants by Wave** — Force lich/skeleton types on higher waves instead of random mix.
- [x] **On-Death Loot Scaling** — Ammo drop chance grows with the wave, from 41.6% up to 65%.

---

## 🔧 SPAWN SYSTEM

- [x] **Loading Indicator** — While `L > 0` (bundles downloading), show "Preparing Wave..." text instead of "Spawning... 0/N" which looks broken.
- [ ] **Per-Wave Preload** — After wave ends, immediately start loading next wave's controllers during the inter-wave gap (currently not done).
- [ ] **Spawn FX** — Play particle/sound at spawn point when zombie appears, instead of just teleporting in.

---

## 📊 STATS / PERSISTENCE

- [x] **Lifetime Stats Reset Option** — Admin pads wipe saved wave, kills, headshots, or every online player's stats.
- [x] **Accuracy Tracking** — Stats panel shows this game's hit percentage.
- [ ] **Best Kill Streak** — Track and save longest kill streak per player.
- [ ] **Total Waves Survived** — Cumulative across all sessions (different from Best Wave).

---

## 🔊 AUDIO

- [ ] **Dynamic Music Intensity** — Speed up or layer music track as zombie count drops toward 0.
- [x] **Wave Clear Fanfare** — Optional `waveClearSFX` plays when the last zombie dies.
- [ ] **Proximity Audio Cue** — Play low heartbeat/tense music when proximity sensor is active.

---

## 🛠️ ADMIN / DEBUG

- [ ] **Admin HUD Panel** — Small overlay for admins showing wave gen, active/pending/remaining in real-time (currently only on Reset Station display).
- [x] **Skip to Wave N** — `skipToWaveTrigger` jumps to `skipToWaveNumber`.
- [x] **Debug Toggle** — The `A:L:P:Q` spawn counts are no longer on the player HUD.

---

## ✅ RECENTLY COMPLETED
- [x] Proximity sensor left/right flip fixed
- [x] Spawn hang fixed — preload during lobby, keep Loaded controllers between waves
- [x] Zombie AI — wave-scaled aggression, last-known-position pursuit, cooperative targeting
- [x] Timer leak fixes across all managers
- [x] Entity reference equality bug (bigint IDs for Set/Map)

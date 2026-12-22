# Noesis HUD conversion notes

Saved 21 Dec 2026, world v27.1.0.
This is a planning note only. No Noesis work has started.

A full Noesis HUD conversion is **hard**. It is a rewrite of the HUD layer. The part that usually fails is per-player data on a live Horizon world.

## What stays the same

Game scripts can stay. These already send HUD events:

- `WaveManager`
- `PlayerManager`
- `Gun`
- `Knife`
- the rest of the match, spawn, pickup, and admin scripts

## What has to be rebuilt

The display layer:

- `HUD.ts`
- `HUD_PlayerStats.ts`
- `HUD_KillFeed.ts`
- `HUD_PlayerList.ts`
- `HUD_ProximitySensor.ts`
- `HUD_AdminMenu.ts`
- `HUD_AdminMenuPanel.ts`

That is about 3,000 lines and roughly 100 `ui.Binding` values.

Every `binding.set(value, [player])` call has to be redesigned. That is how this world currently shows each player their own:

- health
- ammo
- stats
- clock
- joke menu

Current HUD files still use `horizon/ui` and `ui.UIComponent`. The gameplay HUD stays Interactive, Non Blocking. The admin menu is drawn on a second Custom UI set to Interactive, Blocking.

## Why Noesis is a different system

Noesis panels are XAML, usually built in Noesis Studio, imported onto a **Noesis gizmo**, then driven from TypeScript through a data context.

This repo has no Noesis types. The old `HUD_Coriolis.ts` experiment is already retired. `TODO.md` already marks the migration as a large effort, and says to prove one panel first.

Horizon Worlds added NoesisUI in desktop editor v239. Later editor releases added:

- `setLocalEntityVisibility`
- `changePage`
- CommandParameter
- image resource bindings
- two-way binding

Meta's Noesis docs are still thin on driving live HUD data from TypeScript.

## Hard parts

1. **Per-player HUD.** One shared panel cannot show eight different health bars unless each client owns its own panel, or each panel gets its own data context.
2. **Screen overlay on VR and phone.** Overlay, focus, and button clicks behave differently in the desktop editor, VR, and mobile. Meta has already logged Noesis overlay size and position bugs, and Custom UI screen-overlay ownership issues in the desktop editor.
3. **Editor work.** Scripts alone cannot place the gizmo, import XAML, set overlay mode, assign local ownership, or hook fonts and images.
4. **Joke List buttons.** The menu needs real clicks. The current HUD already struggles with that. The clock already uses a world pad because the headset HUD cannot be tapped.

## What can be done from scripts, and what cannot

Scripts, XAML, event wiring, and an editor checklist can be prepared here.

A full finish cannot happen from this scripts folder alone. The Horizon editor still has to:

- import the Noesis panels
- place and configure the Noesis gizmo
- set Screen Overlay or Spatial mode
- set local ownership if each player needs a private HUD
- assign fonts and images

Someone also has to test in headset and on phone.

## Path that has a chance of working

A full swap in one pass is the path that usually fails. Past attempts never worked right.

The workable path:

1. Prove one panel, the wave counter, with per-player data.
2. Confirm it on VR and phone.
3. Move health, ammo, stats, kill feed, player list, proximity, and the joke menu over one panel at a time.
4. Keep the current Custom UI HUD running until the new one matches it.

## Current HUD facts to remember later

- The live HUD is server-owned Custom UI.
- Per-player values use `binding.set(value, [player])`.
- Phone layout lifts health, ammo, kills, and the clock above the joystick and jump button.
- Phone players also get a center crosshair.
- Mods can see live spawn counts under the zombie counter.
- YOUR STATS shows Best Streak and Waves Survived.
- The Joke List menu opens when an admin or mod puts the left hand behind the left side of the head.
- Gameplay HUD stays Interactive, Non Blocking so the gun and movement keep working.
- Admin menu clicks in VR need the second Custom UI set to Interactive, Blocking. This editor has no Raycast row.

## When to try again

Start with the one-panel wave-counter proof. Leave the current Custom UI HUD in place until that proof works for every player on VR and phone.

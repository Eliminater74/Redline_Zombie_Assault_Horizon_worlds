# Jail, kick, and ban — later work

Do not start this until the world owner says the two rooms are ready.
Horizon cannot force a player out of the world. Kick, ban, and jail all
mean: take them out of play and put them somewhere they cannot bother
the match.

The world already has two hidden rooms:

- **Jail Time** uses spawn `Admin: Spawn_Jail`. Kick and timed jail go here.
- **Banned** uses spawn `Admin: Spawn_Banned`. Bans go here.

Player-facing changelog and notes signs stay silent about staff tools.

## Current behavior

- **Kick** is session-only. `PlayerManager` adds the player to `kickedIds`,
  blocks them from the match, and teleports them to the lobby spawn.
  Leaving and rejoining clears the kick.
- **Ban** writes the lowercase name to `WorldData:banList` and does the
  same lobby teleport. A returning banned player is sent to the lobby
  again. There is no unban timer. Unban is manual from the staff menu.
- There is no jail action and no jail spawn.

## World setup

- Keep both rooms hidden from the match.
- Assign `Admin: Spawn_Jail` on `PlayerManager` as `jailSpawn`.
- Assign `Admin: Spawn_Banned` on `PlayerManager` as `bannedSpawn`.
- If a spawn is empty, fall back to the other cell, then the lobby, and
  warn in the console.
- Keep `WorldData:banList` as an Object. Timed records will replace the
  bare name list. The reader should still accept the old `{ names: [] }`
  shape so current bans are not lost.

## Rules to implement

### Kick

- Session only. Do not write a kick to the world list.
- Pull the player out of the match and send them to **Jail Time**
  (`Admin: Spawn_Jail`).
- They can leave the world and come back. On return they wait and enter
  on the next wave, same as any other late joiner.
- A kick does not follow them into the next visit.

### Ban

- Permanent or timed. Write the record to the world list.
- Send them to **Banned** (`Admin: Spawn_Banned`) now.
- If they leave and re-enter, including the lobby, send them to
  **Banned** again for as long as the ban is active.
- They do not join the match while banned.
- When a timed ban expires, release them to the lobby. They can play
  after that.

### Jail

- Same hold as a ban, but the player goes to **Jail Time**
  (`Admin: Spawn_Jail`), not the Banned room.
- Kick also uses Jail Time. Jail and kick share that room.
- Permanent or timed, using the same duration choices as ban.
- If they leave and re-enter while the jail is active, send them back
  to Jail Time.

### Durations

Staff pick one length when they ban or jail:

- 15 minutes
- 30 minutes
- 1 hour
- Rest of day
- 3 days
- Permanent

Store `until` as a unix time in milliseconds. Permanent uses `0` or no
expiry. Rest of day means the next midnight in the world's default
clock zone, currently Eastern.

On join, and on a short server timer, drop expired records and release
anyone still in Jail Time or Banned whose time is up.

## Staff menu

Mods keep kick, ban, and unban. Add jail, unjail, and the duration
picker. Dangerous actions still need a second tap.

Show remaining time on the banned / jailed list. Permanent stays
`PERM`. An expired name should already be gone.

Admins can still moderate mods. Mods cannot jail, ban, or kick an admin.
Nobody moderates themselves.

## Server checks

- Menu LocalEvent, then `AccessControl` re-check, then resolve the live
  player by id.
- Only act while that staff member has the menu open.
- Persist timed records as a World Object, for example
  `{ entries: [{ name, kind, until }] }`.
- Keep reading the old ban name list so existing bans still go to
  Banned on join.
- If `jailSpawn` or `bannedSpawn` is empty, fall back to the other cell,
  then the lobby, and warn in the console.

## Suggested order

1. Wait until the owner says Jail Time and Banned are ready.
2. Add `jailSpawn` and `bannedSpawn`. Kick and jail go to Jail Time.
   Ban goes to Banned.
3. Change kick so a return visit can join next wave.
4. Store timed ban and jail records, including the old name list.
5. Add jail, durations, remaining time, and expiry release.
6. Test kick return, rejoin while banned, timed expiry, and permanent
   hold. Do not put any of this on the player signs.

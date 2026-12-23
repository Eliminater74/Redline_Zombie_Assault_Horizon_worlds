# Jail, kick, and ban

Horizon cannot force a player out of the world. Kick, ban, and jail
take them out of play and put them in a hold room.

The world has two hidden rooms:

- **Jail Time** uses spawn `Admin: Spawn_Jail`. Kick and jail go here.
- **Banned** uses spawn `Admin: Spawn_Banned`. Bans go here.

Player-facing changelog and notes signs stay silent about staff tools.

## Editor setup

- Keep the spawn gizmos named `Admin: Spawn_Jail` and `Admin: Spawn_Banned`.
  PlayerManager finds them by those names. There is no editor slot for
  them, because that script is already at the property limit.
- If a spawn cannot be found, the other cell is used, then the lobby.
- Keep `WorldData:banList` as an Object. Old `{ names: [] }` bans still
  load as permanent bans.

## Behavior

- **Kick** is session-only. The player goes to Jail Time. Leaving and
  rejoining clears the kick. They can enter on the next wave.
- **Jail** writes a timed or permanent record and sends them to Jail Time.
  Rejoin while jailed sends them back to Jail Time.
- **Ban** writes a timed or permanent record and sends them to Banned.
  Rejoin while banned sends them back to Banned.
- Durations: 15 minutes, 30 minutes, 1 hour, rest of day (Eastern
  midnight), 3 days, permanent.
- Expired holds release the player to the lobby.
- Mods can kick, jail, ban, unjail, and unban. Mods cannot hold an admin.
  Nobody holds themselves.

## Test

- Kick, then leave and rejoin. The player should be free.
- Ban, then rejoin. The player should land in Banned.
- Jail, then rejoin. The player should land in Jail Time.
- A short timed hold should expire and return them to the lobby.
- A permanent hold should stay until staff release it.

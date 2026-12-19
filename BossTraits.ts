/**
 * BOSS TRAITS
 *
 * Each boss wave has one fixed name (see WaveManager.bossNameFor).
 * Each name gets one small trait so the bosses feel different.
 * The base boss health and speed rules in SpawnManager stay the same;
 * these numbers only scale on top of them.
 */
export type BossTrait = {
  /** Short text shown under the boss name on the HUD. */
  label: string;
  /** Boss max health multiplier. */
  healthMultiplier: number;
  /** Boss walk speed multiplier. */
  speedMultiplier: number;
  /** Health taken from a player per boss hit. Normal zombies take 1. */
  hitDamage: number;
  /** Damage the boss takes from guns. 1 = normal, lower = tougher. */
  damageTakenMultiplier: number;
  /** Boss attack cooldown multiplier. Lower = attacks more often. */
  attackCooldownMultiplier: number;
};

const NEUTRAL: BossTrait = {
  label: '',
  healthMultiplier: 1,
  speedMultiplier: 1,
  hitDamage: 1,
  damageTakenMultiplier: 1,
  attackCooldownMultiplier: 1,
};

const TRAITS: { [name: string]: BossTrait } = {
  'THE BUTCHER':      { label: 'HITS HARD',   healthMultiplier: 1,   speedMultiplier: 1,    hitDamage: 2, damageTakenMultiplier: 1,    attackCooldownMultiplier: 1 },
  'THE GRAVEKING':    { label: 'HUGE HEALTH', healthMultiplier: 1.4, speedMultiplier: 1,    hitDamage: 1, damageTakenMultiplier: 1,    attackCooldownMultiplier: 1 },
  'THE HOLLOW SAINT': { label: 'FAST',        healthMultiplier: 1,   speedMultiplier: 1.25, hitDamage: 1, damageTakenMultiplier: 1,    attackCooldownMultiplier: 1 },
  'THE RED WARDEN':   { label: 'ARMORED',     healthMultiplier: 1,   speedMultiplier: 1,    hitDamage: 1, damageTakenMultiplier: 0.75, attackCooldownMultiplier: 1 },
  'THE BONE CHOIR':   { label: 'FAST ATTACKS', healthMultiplier: 1,  speedMultiplier: 1,    hitDamage: 1, damageTakenMultiplier: 1,    attackCooldownMultiplier: 0.65 },
};

export function getBossTrait(bossName: string): BossTrait {
  if (!bossName) return NEUTRAL;
  return TRAITS[bossName] || NEUTRAL;
}

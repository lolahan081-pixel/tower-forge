import type { SigilId } from "./sigils";
import type { StatBlock } from "./stats";
import type { FrameTag } from "./tags";

export type TowerId = "ember-spire" | "blood-font" | "frost-obelisk" | "storm-pylon";

export type TargetPriority = "first" | "strong" | "close" | "last";

export const TARGET_PRIORITIES: readonly TargetPriority[] = ["first", "strong", "close", "last"];

export const TARGET_PRIORITY_LABEL: Record<TargetPriority, string> = {
  first: "First",
  strong: "Strong",
  close: "Close",
  last: "Last",
};

export function nextTargetPriority(current: TargetPriority): TargetPriority {
  const idx = TARGET_PRIORITIES.indexOf(current);
  return TARGET_PRIORITIES[(idx + 1) % TARGET_PRIORITIES.length]!;
}

export type TowerDef = {
  id: TowerId;
  name: string;
  shortName: string;
  role: string;
  cost: number;
  /** Socket count on this frame (2–6). All sockets form one Inscription. */
  sockets: number;
  /** Base stats. Unused until a Sigil is inscribed. */
  stats: StatBlock;
  tags: readonly FrameTag[];
  /** Free Sigil auto-socketed on a newly built frame. Not taken from inventory. */
  starterSigil: SigilId;
  color: number;
  accent: number;
  sprite: string;
  idleAnim: string;
  attackAnim: string;
};

export const TOWERS: Record<TowerId, TowerDef> = {
  "ember-spire": {
    id: "ember-spire",
    name: "Ember Spire",
    shortName: "Ember",
    role: "Fast Fire",
    cost: 40,
    sockets: 3,
    stats: { damage: 9, attackRate: 1.4, range: 148 },
    tags: ["projectile"],
    starterSigil: "cinder-orb",
    color: 0x35251e,
    accent: 0xe86a2a,
    sprite: "ember-spire",
    idleAnim: "ember-spire-idle",
    attackAnim: "ember-spire-attack",
  },
  "blood-font": {
    id: "blood-font",
    name: "Blood Font",
    shortName: "Blood",
    role: "Pierce Bolt",
    cost: 65,
    sockets: 4,
    stats: { damage: 15, attackRate: 0.78, range: 136 },
    tags: ["spell", "projectile"],
    starterSigil: "crimson-spike",
    color: 0x2a1418,
    accent: 0xc42828,
    sprite: "blood-font",
    idleAnim: "blood-font-idle",
    attackAnim: "blood-font-attack",
  },
  "frost-obelisk": {
    id: "frost-obelisk",
    name: "Frost Obelisk",
    shortName: "Frost",
    role: "AoE Nova",
    cost: 60,
    sockets: 3,
    stats: { damage: 11, attackRate: 0.85, range: 132 },
    tags: ["spell"],
    starterSigil: "hoarfrost-burst",
    color: 0x162632,
    accent: 0x6ec6e8,
    sprite: "blood-font",
    idleAnim: "blood-font-idle",
    attackAnim: "blood-font-attack",
  },
  "storm-pylon": {
    id: "storm-pylon",
    name: "Storm Pylon",
    shortName: "Storm",
    role: "Chain Arc",
    cost: 70,
    sockets: 3,
    stats: { damage: 10, attackRate: 1.05, range: 156 },
    tags: ["spell"],
    starterSigil: "forked-spark",
    color: 0x282418,
    accent: 0xe8d05a,
    sprite: "ember-spire",
    idleAnim: "ember-spire-idle",
    attackAnim: "ember-spire-attack",
  },
};

export const TOWER_IDS: TowerId[] = ["ember-spire", "blood-font", "frost-obelisk", "storm-pylon"];

/**
 * Gradual onboarding: a tower opens once this many Ashen Vale stages (in order
 * from Stage 1) have been cleared. Ember is available from the very start.
 */
export const TOWER_UNLOCK_STAGE: Record<TowerId, number> = {
  "ember-spire": 0,
  "frost-obelisk": 1,
  "blood-font": 2,
  "storm-pylon": 3,
};

/** Dock display order follows the unlock curve. */
export const TOWER_DOCK_ORDER: TowerId[] = ["ember-spire", "frost-obelisk", "blood-font", "storm-pylon"];

/** Battle actions unlock alongside towers. */
export const UPGRADE_UNLOCK_STAGE = 1;
export const SIGIL_SWAP_UNLOCK_STAGE = 3;
export const TARGET_UNLOCK_STAGE = 3;

export function isTowerId(value: string): value is TowerId {
  return (
    value === "ember-spire" ||
    value === "blood-font" ||
    value === "frost-obelisk" ||
    value === "storm-pylon"
  );
}

export const MAX_TOWER_TIER = 3;

export function upgradeCost(def: TowerDef, currentTier: number): number {
  if (currentTier >= MAX_TOWER_TIER) return 0;
  return Math.round(def.cost * (currentTier === 1 ? 0.85 : 1.35));
}

export function tierStatMult(tier: number): { dmg: number; rate: number; range: number } {
  if (tier >= 3) return { dmg: 2.0, rate: 1.22, range: 1.24 };
  if (tier === 2) return { dmg: 1.45, rate: 1.1, range: 1.12 };
  return { dmg: 1, rate: 1, range: 1 };
}

/** Fraction of total invested gold returned when a frame is sold. */
export const SELL_REFUND = 0.7;

export function sellRefund(investedGold: number): number {
  return Math.max(0, Math.floor(investedGold * SELL_REFUND));
}

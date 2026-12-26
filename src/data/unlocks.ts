import { TOWERS, TOWER_DOCK_ORDER, TOWER_UNLOCK_STAGE, UPGRADE_UNLOCK_STAGE, SIGIL_SWAP_UNLOCK_STAGE, TARGET_UNLOCK_STAGE, type TowerId } from "./towers";
/** Progressive feature unlocks. A feature opens after `afterDepth` Depths have been cleared. */

export type FeatureId = "runes" | "relics" | "stash" | "forge" | "enemy-mods" | "lattice";

export type FeatureDef = {
  id: FeatureId;
  name: string;
  /** Unlocked once highestDepthCleared reaches this value. 0 = available at the start. */
  afterDepth: number;
  title: string;
  body: string;
};

export const FEATURES: Record<FeatureId, FeatureDef> = {
  runes: {
    id: "runes",
    name: "Runes",
    afterDepth: 2,
    title: "Support Runes",
    body: "Socket Runes into a tower in the Bastion to add extra projectiles, pierce, or speed.",
  },
  relics: {
    id: "relics",
    name: "Relics",
    afterDepth: 4,
    title: "Relics found",
    body: "Relic slots are open on your loadout. Equipped Relics change how a tower fights.",
  },
  stash: {
    id: "stash",
    name: "Stash",
    afterDepth: 4,
    title: "The Stash is open",
    body: "The Stash keeps every gem, Relic, and currency you bring back from a stage.",
  },
  forge: {
    id: "forge",
    name: "Forge",
    afterDepth: 5,
    title: "The Ember Forge",
    body: "Spend crafting currency to change Relics. Currency can now drop in battle.",
  },
  "enemy-mods": {
    id: "enemy-mods",
    name: "Pack mods",
    afterDepth: 5,
    title: "Tougher foes",
    body: "Magic and Rare foes now appear with pack mods. Rares wear an ember outline — be ready.",
  },
  lattice: {
    id: "lattice",
    name: "Lattice",
    afterDepth: 6,
    title: "The Ember Lattice",
    body: "Points from clears can be bound on the Ember Lattice for lasting bonuses.",
  },
};

/** Popup and unlock order. */
export const FEATURE_IDS: readonly FeatureId[] = ["runes", "relics", "stash", "forge", "enemy-mods", "lattice"];

export function isFeatureId(value: string): value is FeatureId {
  return Object.prototype.hasOwnProperty.call(FEATURES, value);
}

export function isFeatureUnlocked(id: FeatureId, highestDepthCleared: number): boolean {
  return highestDepthCleared >= FEATURES[id].afterDepth;
}

/**
 * Runes arrive with the Blood Font, after Stage 2 is cleared. Stage 2 is still
 * Depth 1, so this uses ordered stage clears as well as Depth.
 */
export function runesUnlocked(highestDepthCleared: number, clearedStages: readonly string[]): boolean {
  return highestDepthCleared >= FEATURES.runes.afterDepth || ashenStagesClearedInOrder(clearedStages) >= 2;
}

export function featureUnlockDepth(id: FeatureId): number {
  return FEATURES[id].afterDepth;
}

/**
 * Gradual onboarding cards. `afterStages` = Ashen Vale stages cleared in order
 * (Stage 1 cleared -> 1, Stage 2 cleared -> 2, ...). One card per step.
 */
export type OnboardingId = "unlock-frost" | "unlock-blood" | "unlock-storm";

export type UnlockCard = {
  id: string;
  badge: string;
  title: string;
  lines: string[];
  tower?: "frost-obelisk" | "blood-font" | "storm-pylon";
};

export const ONBOARDING_CARDS: readonly (UnlockCard & { afterStages: number })[] = [
  {
    id: "unlock-frost",
    afterStages: 1,
    badge: "NEW TOWER UNLOCKED",
    title: "Frost Obelisk + Upgrades",
    tower: "frost-obelisk",
    lines: [
      "Frost Obelisk: AoE Nova — chills and hits all enemies around it. Great on bends!",
      "Upgrades: tap any tower to upgrade its damage, speed, and range.",
    ],
  },
  {
    id: "unlock-blood",
    afterStages: 2,
    badge: "NEW TOWER UNLOCKED",
    title: "Blood Font + Support Runes",
    tower: "blood-font",
    lines: [
      "Blood Font: Pierce Bolt — fires a heavy bolt straight through a whole line of foes.",
      "Support Runes: socket Runes into a tower in the Bastion to add extra projectiles, pierce, or speed.",
    ],
  },
  {
    id: "unlock-storm",
    afterStages: 3,
    badge: "NEW TOWER UNLOCKED",
    title: "Storm Pylon + Sigil Swap & Targeting",
    tower: "storm-pylon",
    lines: [
      "Storm Pylon: Chain Arc — lightning jumps between clustered enemies.",
      "Tap a tower in battle to swap its main Sigil or change targeting priority.",
    ],
  },
];

export function isOnboardingId(value: string): value is OnboardingId {
  return ONBOARDING_CARDS.some((c) => c.id === value);
}

/** How many Ashen Vale stages have been cleared in order, starting from Stage 1. */
export function ashenStagesClearedInOrder(cleared: readonly string[]): number {
  let n = 0;
  for (let i = 1; i <= 12; i++) {
    if (!cleared.includes(`ashen-${i}`)) break;
    n++;
  }
  // Depth progress from older saves also counts (Depth 1 spans Stages 1-2).
  return n;
}

export type UnlockProgress = {
  highestDepthCleared: number;
  clearedStages: readonly string[];
};

/** Onboarding step: stages cleared in order, but never below the saved Depth progress. */
export function onboardingStep(p: UnlockProgress): number {
  const stages = ashenStagesClearedInOrder(p.clearedStages);
  const depth = p.highestDepthCleared;
  // Depth 1 is reached by clearing Stage 1 or 2; depth >= 2 means at least Stage 3 was cleared.
  const fromDepth = depth <= 0 ? 0 : depth === 1 ? 1 : depth + 1;
  return Math.max(stages, fromDepth);
}

function featureCards(p: UnlockProgress): (UnlockCard & { unlocked: boolean })[] {
  const out: (UnlockCard & { unlocked: boolean })[] = [];
  const d = p.highestDepthCleared;
  if (d >= 4) {
    out.push({
      id: "relics",
      unlocked: true,
      badge: "NEW ABILITY",
      title: "Relics & Stash",
      lines: ["Relics are items that boost a tower type. Equip them in the Bastion Loadout.", "The Stash keeps everything you bring back."],
    });
  }
  if (d >= 5) {
    out.push({
      id: "forge",
      unlocked: true,
      badge: "NEW ABILITY",
      title: "Ember Forge & Pack Mods",
      lines: ["Spend crafting currency at the Ember Forge to change Relics.", "Some foes now arrive with pack mods — watch for the ember outline."],
    });
  }
  if (d >= 6) {
    out.push({
      id: "lattice",
      unlocked: true,
      badge: "NEW ABILITY",
      title: "The Ember Lattice",
      lines: ["Spend points from clears on the passive tree for lasting bonuses."],
    });
  }
  return out;
}

/** Cards the player has earned but not yet dismissed, in order. */
export function pendingUnlockCards(p: UnlockProgress, seen: readonly string[]): UnlockCard[] {
  const step = onboardingStep(p);
  const out: UnlockCard[] = [];
  for (const c of ONBOARDING_CARDS) {
    if (step >= c.afterStages && !seen.includes(c.id)) out.push(c);
  }
  for (const c of featureCards(p)) {
    const ids = c.id === "relics" ? ["relics", "stash"] : c.id === "forge" ? ["forge", "enemy-mods"] : ["lattice"];
    if (!ids.every((id) => seen.includes(id))) out.push(c);
  }
  return out;
}

/** Features the player has earned but has not been shown a popup for, in order. */
export function pendingUnlocks(highestDepthCleared: number, seen: readonly string[]): FeatureDef[] {
  const out: FeatureDef[] = [];
  for (const id of FEATURE_IDS) {
    if (isFeatureUnlocked(id, highestDepthCleared) && !seen.includes(id)) out.push(FEATURES[id]);
  }
  return out;
}

/**
 * Old saves have no seen list. Mark every feature already implied by their
 * clear depth as seen so they are not spammed with catch-up popups.
 * Returning players (Depth 1+ cleared before this onboarding existed) also skip
 * the onboarding cards for towers they already had.
 */
export function migrateSeenUnlocks(highestDepthCleared: number, rawSeen: unknown, clearedStages: readonly string[] = []): string[] {
  const implied: string[] = [];
  for (const id of FEATURE_IDS) {
    if (isFeatureUnlocked(id, highestDepthCleared)) implied.push(id);
  }
  const step = onboardingStep({ highestDepthCleared, clearedStages });
  const impliedOnboarding = ONBOARDING_CARDS.filter((c) => step >= c.afterStages).map((c) => c.id);
  if (Array.isArray(rawSeen)) {
    const seen = rawSeen.filter(
      (id): id is string => typeof id === "string" && (isFeatureId(id) || isOnboardingId(id) || id === "onboarding-v1"),
    );
    if (seen.includes("onboarding-v1")) return seen;
    // Save written before gradual onboarding: don't replay intros for progress already made.
    const progressed = highestDepthCleared > 0 || clearedStages.length > 0 || seen.length > 0;
    const merged = [...seen, "onboarding-v1"];
    if (progressed) for (const id of impliedOnboarding) if (!merged.includes(id)) merged.push(id);
    if (progressed && seen.length === 0) for (const id of implied) if (!merged.includes(id)) merged.push(id);
    return merged;
  }
  return [...implied, ...impliedOnboarding, "onboarding-v1"];
}

export function towerUnlocked(id: TowerId, p: UnlockProgress): boolean {
  return onboardingStep(p) >= TOWER_UNLOCK_STAGE[id];
}

export function upgradesUnlocked(p: UnlockProgress): boolean {
  return onboardingStep(p) >= UPGRADE_UNLOCK_STAGE;
}

export function sigilSwapUnlocked(p: UnlockProgress): boolean {
  return onboardingStep(p) >= SIGIL_SWAP_UNLOCK_STAGE;
}

export function targetingUnlocked(p: UnlockProgress): boolean {
  return onboardingStep(p) >= TARGET_UNLOCK_STAGE;
}

/** Name of the next tower still locked, with the stage that unlocks it. */
export function nextTowerUnlock(p: UnlockProgress): { name: string; stage: number } | null {
  const step = onboardingStep(p);
  for (const id of TOWER_DOCK_ORDER) {
    if (TOWER_UNLOCK_STAGE[id] > step) return { name: TOWERS[id].name, stage: TOWER_UNLOCK_STAGE[id] };
  }
  return null;
}

/** Ids to record when a card is dismissed (combined feature cards record each feature). */
export function seenIdsForCard(cardId: string): string[] {
  if (cardId === "relics") return ["relics", "stash"];
  if (cardId === "forge") return ["forge", "enemy-mods"];
  return [cardId];
}

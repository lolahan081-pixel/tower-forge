import type { PlayerProfile } from "./data/profile";
import type { ResolvedAttack } from "./data/stats";
import type { UiRect } from "./game/ui";

export type GemSnap = { uid: string; defId: string; kind: string; level: number; xp: number };

export type UiRects = {
  game: { w: number; h: number };
  scene: "bastion" | "game" | "menu";
  helpVisible: boolean;
  helpDismiss: UiRect;
  startWave: UiRect;
  inscribe: UiRect;
  towers: Record<string, UiRect>;
  enterBreach?: UiRect;
  tabLoadout?: UiRect;
  tabLattice?: UiRect;
  tabStash?: UiRect;
  tabForge?: UiRect;
  depthSelect?: { depths: UiRect[]; enter: UiRect; close: UiRect } | null;
  atlas?: { domes?: Record<string, UiRect>; nodes: Record<string, UiRect>; enter: UiRect; close: UiRect; selected: string; dome?: string; newlyOpened?: string[] } | null;
  next?: UiRect | null;
  shopHelpOk?: UiRect | null;
  latticeNodes?: Record<string, UiRect>;
  latticeView?: UiRect;
  shop?: { offers: UiRect[]; close: UiRect; panel?: UiRect } | null;
  spoilsTake?: UiRect | null;
  forgeRelics?: UiRect[];
  forgeCurrencies?: UiRect[];
  forgeApply?: UiRect;
  unsocket?: UiRect;
  runeSockets?: UiRect[];
  relics?: UiRect[];
  inventory?: UiRect[];
  invTabRunes?: UiRect;
  invTabRelics?: UiRect;
  returnToBastion: UiRect | null;
  menuButton?: UiRect;
  menuStart?: UiRect;
  menuBastion?: UiRect;
  menuHowToPlay?: UiRect;
  menuSettings?: UiRect;
  settingsCancel?: UiRect | null;
  settingsConfirm?: UiRect | null;
  unlockOk?: UiRect | null;
  battleHintOk?: UiRect | null;
  panel: {
    close: UiRect;
    unsocket: UiRect;
    currentSigil?: UiRect;
    inventory: UiRect[];
    runes?: UiRect[];
    changeSigil?: UiRect;
    sell?: UiRect;
    picker?: { close: UiRect; remove: UiRect | null; cells: UiRect[] } | null;
  } | null;
  cancelPlace?: UiRect | null;
  confirmPlace?: UiRect | null;
  pads?: ({ id: string } & UiRect)[];
  ringButtons?: Record<string, UiRect>;
  speedButton?: UiRect;
  pauseButton?: UiRect;
  campaignButton?: UiRect | null;
  placing?: boolean;
  pendingCell?: { col: number; row: number } | null;
};

export type HubSnapshot = {
  ready: boolean;
  scene: "bastion";
  tab: "loadout" | "stash" | "forge" | "lattice";
  selected: string;
  helpVisible: boolean;
  runeInventory: GemSnap[];
  loadoutRunes: (GemSnap | null)[];
  loadoutRelics?: ({ uid: string; defId: string; rarity: string } | null)[];
  relicInventory?: { uid: string; defId: string; rarity: string }[];
  invMode?: "rune" | "relic";
  preview: ResolvedAttack;
};

export type GameSnapshot = {
  ready: boolean;
  scene: "game";
  gold: number;
  lives: number;
  wave: number;
  totalWaves?: number;
  waveActive: boolean;
  enemiesAlive: number;
  towers: number;
  projectilesAlive?: number;
  projectiles?: number;
  peakProjectiles: number;
  lastVolleyCount: number;
  fps: number;
  outcome: "playing" | "won" | "lost";
  starsEarned?: number;
  selected?: string;
  panelOpen: boolean;
  helpVisible: boolean;
  layoutId?: string;
  mapName?: string;
  atlasNodeId?: string;
  domeId?: string;
  stageIndex?: number;
  padCount?: number;
  depth?: number;
  depthLabel?: string;
  depthPips?: string;
  mapFlavor?: string;
  inventory: GemSnap[];
  lastTower?: {
    id: string;
    tier?: number;
    priority?: string;
    sockets: (GemSnap | null)[];
    resolved: ResolvedAttack;
  } | null;
  spoilsCount?: number;
  shopOpen?: boolean;
  towerSockets?: {
    col: number;
    row: number;
    sockets: (GemSnap | null)[];
    resolved: ResolvedAttack;
  }[];
};

export type MenuSnapshot = {
  ready: boolean;
  scene: "menu";
  hasStarted: boolean;
};

export type TowerForgeDebug = {
  ready: boolean;
  scene: "bastion" | "game" | "menu";
  placeTower: (col: number, row: number, towerId?: string) => boolean;
  startWave: () => boolean;
  getState: () => HubSnapshot | GameSnapshot | MenuSnapshot;
  firstBuildableNearPath: () => { col: number; row: number };
  stress: (count: number) => { spawned: number; fps: number };
  enemyPositions: () => { x: number; y: number; progress: number; hp: number }[];
  openPanel: (col: number, row: number) => boolean;
  closePanel: () => void;
  dismissHelp: () => void;
  getUiRects: () => UiRects;
  hoveredUiLabels?: () => string[];
  socketByDef: (col: number, row: number, defId: string) => boolean;
  getProfile: () => PlayerProfile;
  forceOutcome: (outcome: "won" | "lost") => void;
  getSpoils?: () => unknown[];
  collectSpoils?: () => void;
  giveRelic?: (defId?: string, rarity?: "normal" | "magic" | "rare") => unknown;
  giveCurrency?: (id: string, qty?: number) => void;
  giveRune?: (id?: string) => unknown;
  givePoints?: (n?: number) => void;
  allocateNode?: (id: string) => unknown;
  latticeNodes?: Record<string, UiRect>;
  guaranteeDrop?: (kind?: "off" | "relic" | "rune" | "sigil" | "currency") => void;
  shopOffers?: () => unknown[];
  buyShop?: (index: number) => boolean;
  openShop?: () => void;
  guaranteeRarity?: (rarity?: "off" | "normal" | "magic" | "rare" | "unique") => void;
  spawnModified?: (rarity?: "normal" | "magic" | "rare" | "unique") => unknown;
  setTimeScale?: (scale: number) => void;
  resetProfile?: () => void;
  setHighestDepthCleared?: (depth: number) => void;
  clearSeenUnlocks?: () => void;
  markHasStarted?: () => void;
  openAtlas?: () => void;
  enterAtlasNode?: (id: string) => boolean;
  switchDome?: (domeId: string) => void;
  unlockAllDomes?: () => void;
  buildOnPad?: (padIndex: number, towerId?: string) => boolean;
  upgradeTower?: (index?: number) => boolean;
  cycleTarget?: (index?: number) => string | null;
  getPads?: () => { id: string; x: number; y: number }[];
  previewDepth?: (depth: number) => unknown;
};

declare global {
  interface Window {
    __towerForge?: TowerForgeDebug;
  }
}

export {};

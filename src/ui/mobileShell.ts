/**
 * Responsive HTML/CSS shell for battle controls and the Campaign / Dome menu.
 *
 * The Phaser canvas is a fixed 960x792 world scaled with FIT, so in portrait
 * (390x844) anything drawn inside the canvas shrinks to ~40%. The battle top
 * HUD, the bottom tower dock / tower action bar, and the Campaign menu are
 * therefore real DOM elements sized in CSS pixels, so they stay finger-sized
 * and readable on every screen. Drag-and-drop from the dock converts client
 * coordinates to Phaser world coordinates through the canvas bounding rect.
 */
import Phaser from "phaser";
import {
  CAMPAIGN_START_ID,
  DOME_IDS,
  DOMES,
  domeStarSummary,
  getStage,
  isDomeUnlocked,
  isStageCleared,
  isStageUnlocked,
  STAGES_BY_DOME,
  type DomeId,
} from "../data/domes";
import { difficultyLabel, livesForDepth, pipText, pointsForClear } from "../data/depths";
import { GAME_HEIGHT, GAME_WIDTH } from "../data/map";
import { getProfile, markUnlockSeen, unlockProgress } from "../data/profile";
import {
  nextTowerUnlock,
  onboardingStep,
  pendingUnlockCards,
  seenIdsForCard,
  sigilSwapUnlocked,
  targetingUnlocked,
  towerUnlocked,
  upgradesUnlocked,
} from "../data/unlocks";
import {
  MAX_TOWER_TIER,
  sellRefund,
  TARGET_PRIORITY_LABEL,
  TOWER_DOCK_ORDER,
  TOWERS,
  upgradeCost,
  type TowerId,
} from "../data/towers";

export const BOARD_H = 672;

export type HubTab = "loadout" | "stash" | "forge" | "lattice";

export type SigilChoice = { uid: string; name: string; level: number; equipped: boolean; fits: boolean };

export type SelectedTowerInfo = {
  padId: string;
  id: TowerId;
  name: string;
  tier: number;
  dps: number;
  range: number;
  sigil: string;
  priority: string;
  upgradeCost: number;
  canUpgrade: boolean;
  maxed: boolean;
  refund: number;
};

export type BattleUiState = {
  gold: number;
  lives: number;
  wave: number;
  totalWaves: number;
  stageTitle: string;
  speedMult: number;
  paused: boolean;
  outcome: "playing" | "won" | "lost";
  stars: number;
  spoils: number;
  hasNext: boolean;
  canStart: boolean;
  startLabel: string;
  modalOpen: boolean;
  hintOpen: boolean;
  sigilPickerOpen: boolean;
  selectedBuild: TowerId | null;
  selected: SelectedTowerInfo | null;
  sigils: SigilChoice[];
};

export type BattleBridge = {
  state: () => BattleUiState;
  selectBuild: (id: TowerId | null) => void;
  dropAt: (id: TowerId, clientX: number, clientY: number, snapWorld: number) => boolean;
  dragMove: (id: TowerId, clientX: number, clientY: number, snapWorld: number) => void;
  dragEnd: () => void;
  startWave: () => void;
  toggleSpeed: () => void;
  togglePause: () => void;
  menu: () => void;
  upgrade: () => void;
  cycleTarget: () => void;
  sell: () => void;
  openSigils: () => void;
  chooseSigil: (uid: string) => void;
  closeSigils: () => void;
  closeSelection: () => void;
  dismissHint: () => void;
  next: () => void;
  campaign: () => void;
  bastion: () => void;
};

export type CampaignBridge = {
  isOpen: () => boolean;
  dome: () => DomeId;
  selected: () => string;
  freshlyOpened: () => string[];
  switchDome: (id: DomeId) => void;
  select: (id: string) => void;
  play: () => void;
  close: () => void;
  openHub: (tab: HubTab) => void;
  hubUnlocked: (tab: HubTab) => boolean;
};

let battle: BattleBridge | null = null;
let campaign: CampaignBridge | null = null;
let gameCanvas: HTMLCanvasElement | null = null;
let phaserGame: Phaser.Game | null = null;
let wasBattle = false;

export function registerBattle(bridge: BattleBridge): void {
  battle = bridge;
  document.body.classList.add("tf-battle");
  scheduleLayout();
}

export function unregisterBattle(bridge: BattleBridge): void {
  if (battle === bridge) {
    battle = null;
    document.body.classList.remove("tf-battle");
    scheduleLayout();
  }
}

export function registerCampaign(bridge: CampaignBridge): void {
  campaign = bridge;
}

export function unregisterCampaign(bridge: CampaignBridge): void {
  if (campaign === bridge) campaign = null;
}

/** Convert a viewport point to Phaser world coordinates using the canvas rect. */
export function clientToWorld(clientX: number, clientY: number): { x: number; y: number } | null {
  const canvas = gameCanvas ?? document.querySelector<HTMLCanvasElement>("#app canvas");
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  return {
    x: ((clientX - rect.left) / rect.width) * GAME_WIDTH,
    y: ((clientY - rect.top) / rect.height) * GAME_HEIGHT,
  };
}

/** World units per CSS pixel (for converting finger-sized snap radii). */
export function worldPerCssPx(): number {
  const canvas = gameCanvas ?? document.querySelector<HTMLCanvasElement>("#app canvas");
  if (!canvas) return 1;
  const rect = canvas.getBoundingClientRect();
  return rect.width > 0 ? GAME_WIDTH / rect.width : 1;
}

// ---------------------------------------------------------------- layout

let layoutQueued = false;
function scheduleLayout(): void {
  if (layoutQueued) return;
  layoutQueued = true;
  requestAnimationFrame(() => {
    layoutQueued = false;
    layoutCanvas();
  });
}

/**
 * Phaser FIT-scales and centers the 960x792 canvas. In battle the bottom
 * 120 world px (old in-canvas HUD) is unused, so scale to the 960x672 board
 * and let #app (overflow hidden) clip the unused strip.
 */
function layoutCanvas(): void {
  const canvas = gameCanvas ?? document.querySelector<HTMLCanvasElement>("#app canvas");
  const app = document.getElementById("app");
  if (!canvas || !app) return;
  gameCanvas = canvas;
  if (!battle) {
    // Menu / Bastion: hand layout back to Phaser's own FIT scaling once.
    if (wasBattle) {
      wasBattle = false;
      if (phaserGame) {
        phaserGame.scale.autoCenter = Phaser.Scale.CENTER_BOTH;
      }
      canvas.style.removeProperty("margin-top");
      canvas.style.removeProperty("margin-left");
      canvas.style.removeProperty("margin-right");
      canvas.style.removeProperty("margin-bottom");
      canvas.style.removeProperty("width");
      canvas.style.removeProperty("height");
      phaserGame?.scale.refresh();
    }
    return;
  }
  if (!wasBattle && phaserGame) {
    // Phaser re-checks the canvas position every ~500ms and re-applies its own
    // FIT centering whenever the canvas moved. Disable centering in battle so
    // Phaser and the shell never alternate positions (visible flicker).
    phaserGame.scale.autoCenter = Phaser.Scale.NO_CENTER;
  }
  wasBattle = true;
  const pw = app.clientWidth;
  const ph = app.clientHeight;
  if (pw <= 0 || ph <= 0) return;
  const s = Math.min(pw / GAME_WIDTH, ph / BOARD_H);
  const dispW = Math.floor(GAME_WIDTH * s);
  const dispH = Math.floor(GAME_HEIGHT * s);
  const boardH = BOARD_H * s;
  const portrait = window.innerHeight > window.innerWidth;
  // Portrait: pin the board just under the HUD so the dock sits close beneath it.
  const top = portrait ? Math.min(6, Math.max(0, ph - boardH)) : (ph - boardH) / 2;
  canvas.style.setProperty("width", `${dispW}px`, "important");
  canvas.style.setProperty("height", `${dispH}px`, "important");
  canvas.style.setProperty("margin-left", `${Math.round((pw - dispW) / 2)}px`, "important");
  canvas.style.setProperty("margin-top", `${Math.round(top)}px`, "important");
  canvas.style.setProperty("margin-right", "0px", "important");
  canvas.style.setProperty("margin-bottom", "0px", "important");
}


function setAttr(el: HTMLElement, name: string, value: string): void {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}

function setText(el: Node, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

function setDisplay(el: HTMLElement, on: boolean, display = "block"): void {
  const want = on ? display : "none";
  if (el.style.display !== want) el.style.display = want;
}

function setClass(el: Element, cls: string, on: boolean): void {
  if (el.classList.contains(cls) !== on) el.classList.toggle(cls, on);
}

function setDisabled(el: HTMLButtonElement, on: boolean): void {
  if (el.disabled !== on) el.disabled = on;
}

// ---------------------------------------------------------------- DOM

const CSS = `
#app { overflow: hidden; }
body { display: flex; flex-direction: column; }
#tf-top, #tf-dock { display: none; flex: 0 0 auto; position: relative; z-index: 5;
  background: linear-gradient(#15111b, #0c0a10); color: #f0e6d2;
  font-family: Georgia, "Times New Roman", serif; touch-action: none; }
body.tf-battle { display: flex; flex-direction: column; }
body.tf-battle #tf-top, body.tf-battle #tf-dock { display: block; }
body.tf-battle #app { flex: 1 1 auto; height: auto; min-height: 0; }
#tf-top { border-bottom: 2px solid #8a6d2b; padding: calc(6px + env(safe-area-inset-top, 0px)) 8px 6px; }
.tf-top-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.tf-pill { font-weight: bold; font-size: 17px; padding: 6px 10px; border-radius: 8px; background: #1d1824;
  border: 1.5px solid #4a3f2a; white-space: nowrap; line-height: 1.1; }
.tf-pill.gold { color: #ffd75e; border-color: #8a6d2b; }
.tf-pill.lives { color: #ff7a7a; border-color: #6e2f2f; }
.tf-pill.wave { color: #f0e6d2; }
.tf-stage { flex: 1 1 auto; text-align: center; font-size: 14px; color: #cfc4d6; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.tf-btn { font-family: inherit; font-weight: bold; font-size: 16px; color: #f0e6d2; background: #221c2a;
  border: 2px solid #8a6d2b; border-radius: 10px; min-height: 44px; padding: 4px 12px; cursor: pointer; touch-action: none;
  -webkit-tap-highlight-color: transparent; }
.tf-btn:active { background: #3a2e1e; }
.tf-btn.emph { background: #4a3414; border-color: #e8c547; color: #ffe49a; }
.tf-btn:disabled { opacity: 0.45; cursor: default; }
.tf-btn.speed { min-width: 52px; color: #ffe49a; }

#tf-dock { border-top: 2px solid #8a6d2b; padding: 6px 8px calc(6px + env(safe-area-inset-bottom, 0px)); }
.tf-dock-main { display: flex; gap: 6px; align-items: stretch; }
.tf-dock-stack { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; justify-content: center; }
.tf-dock-row { display: flex; gap: 6px; align-items: stretch; }
.tf-cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; flex: 1 1 auto; min-width: 0; }
.tf-card { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center;
  min-height: 84px; padding: 4px 2px; border-radius: 12px; background: #1c1722; border: 2px solid #6e5a2c;
  cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; text-align: center; }
.tf-card.selected { border-color: #ffe078; box-shadow: 0 0 0 3px rgba(255, 216, 94, 0.35), inset 0 0 14px rgba(255, 200, 80, 0.18); background: #2c2318; }
.tf-card.poor { opacity: 0.5; border-color: #4a4450; }
.tf-card .nm { font-weight: bold; font-size: 15px; color: #f4e6c0; line-height: 1.1; }
.tf-card .cost { font-weight: bold; font-size: 15px; color: #ffd75e; line-height: 1.15; }
.tf-card .role { font-size: 12px; color: #b8afc0; line-height: 1.1; }
.tf-ico { width: 40px; height: 40px; background-repeat: no-repeat; image-rendering: pixelated; flex: 0 0 auto; }
.tf-wave { flex: 0 0 auto; min-width: 150px; font-size: 18px; }
.tf-dock-hint { font-size: 13px; color: #b8afc0; text-align: center; margin-top: 4px; }
.tf-dock-hint.attn { color: #ffe078; font-weight: bold; }

.tf-act-head { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
.tf-act-head .info { flex: 1 1 auto; min-width: 0; }
.tf-act-head .t { font-weight: bold; font-size: 17px; color: #ffe078; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tf-act-head .s { font-size: 14px; color: #d8d0dc; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tf-act-btns { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.tf-act-btns .tf-btn { min-height: 60px; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 4px; line-height: 1.15; }
.tf-act-btns .tf-btn small { font-size: 13px; font-weight: normal; color: #e8d49a; }
.tf-act-btns .sell { border-color: #8a3a3a; }
.tf-close { min-width: 48px; min-height: 44px; font-size: 20px; }

.tf-outcome { display: flex; gap: 8px; align-items: center; }
.tf-outcome .msg { flex: 1 1 auto; font-weight: bold; font-size: 17px; color: #ffe078; }
.tf-outcome .tf-btn { min-height: 56px; flex: 0 0 auto; }

#tf-ghost { position: fixed; left: 0; top: 0; z-index: 60; pointer-events: none; display: none; transform: translate(-50%, -50%); }
#tf-ghost .tf-ico { width: 56px; height: 56px; filter: drop-shadow(0 3px 2px rgba(0,0,0,0.7)); }


.tf-cards[data-count="1"] { grid-template-columns: 1fr; }
.tf-cards[data-count="2"] { grid-template-columns: repeat(2, 1fr); }
.tf-cards[data-count="3"] { grid-template-columns: repeat(3, 1fr); }
.tf-cards[data-count="4"] { grid-template-columns: repeat(4, 1fr); }
.tf-next-unlock { grid-column: 1 / -1; justify-self: center; font-size: 13px; color: #cbb98a; border: 1px dashed #6e5a2c; border-radius: 999px; padding: 3px 12px; background: #16121d; white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.tf-act-btns[data-count="1"] { grid-template-columns: 1fr; }
.tf-act-btns[data-count="2"] { grid-template-columns: repeat(2, 1fr); }
.tf-act-btns[data-count="3"] { grid-template-columns: repeat(3, 1fr); }
.tf-act-btns[data-count="4"] { grid-template-columns: repeat(4, 1fr); }
#tf-unlock { position: fixed; inset: 0; z-index: 45; display: none; align-items: center; justify-content: center; background: rgba(6,5,8,0.76); padding: 16px; }
#tf-unlock .card { max-width: 440px; width: 100%; background: #16121d; border: 2px solid #c9a227; border-radius: 16px; padding: 20px 18px 18px; text-align: center; box-shadow: 0 0 0 4px rgba(201,162,39,0.15), 0 12px 40px rgba(0,0,0,0.6); }
#tf-unlock .badge { display: inline-block; font-size: 13px; letter-spacing: 0.08em; font-weight: bold; color: #1a1208; background: #e8c547; border-radius: 999px; padding: 4px 12px; }
#tf-unlock .ico { display: flex; justify-content: center; margin: 12px 0 4px; }
#tf-unlock h2 { margin: 6px 0 8px; color: #f0cf65; font-size: 24px; }
#tf-unlock p { margin: 6px 0; font-size: 17px; line-height: 1.4; color: #e8e0d4; }
#tf-unlock .tf-btn { width: 100%; min-height: 58px; font-size: 22px; margin-top: 14px; }

#tf-hint { position: fixed; inset: 0; z-index: 40; display: none; align-items: center; justify-content: center; background: rgba(6,5,8,0.72); padding: 16px; }
#tf-hint .card { max-width: 460px; width: 100%; background: #16121d; border: 2px solid #c9a227; border-radius: 14px; padding: 18px; }
#tf-hint h2 { margin: 0 0 10px; color: #f0cf65; font-size: 24px; }
#tf-hint p { margin: 6px 0; font-size: 17px; line-height: 1.35; color: #e8e0d4; }
#tf-hint .tf-btn { width: 100%; min-height: 56px; font-size: 20px; margin-top: 12px; }

#tf-sigils { position: fixed; inset: 0; z-index: 45; display: none; align-items: flex-end; justify-content: center; background: rgba(6,5,8,0.6); }
#tf-sigils .sheet { width: 100%; max-width: 560px; max-height: 80%; overflow: auto; background: #16121d; border: 2px solid #c9a227;
  border-radius: 16px 16px 0 0; padding: 12px; }
#tf-sigils h3 { margin: 0 0 8px; color: #f0cf65; font-size: 20px; display: flex; justify-content: space-between; align-items: center; }
.tf-sigil-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; min-height: 56px; margin-bottom: 6px;
  font-size: 17px; text-align: left; }
.tf-sigil-row.equipped { border-color: #ffe078; background: #2c2318; }
.tf-sigil-row.nofit { opacity: 0.45; }

#tf-campaign { position: fixed; inset: 0; z-index: 35; display: none; flex-direction: column; background: #0d0b11; color: #f0e6d2;
  font-family: Georgia, "Times New Roman", serif; touch-action: manipulation; }
#tf-campaign.open { display: flex; }
.tfc-head { display: flex; align-items: center; gap: 8px; padding: calc(8px + env(safe-area-inset-top, 0px)) 10px 6px; }
.tfc-head h1 { margin: 0; font-size: 22px; color: #f0cf65; flex: 1 1 auto; }
.tfc-domes { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; padding: 0 10px 6px; }
.tfc-dome { min-height: 58px; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 4px;
  border-radius: 12px; border: 2px solid #4a4450; background: #1b1722; color: #e8e0d4; font-family: inherit; cursor: pointer; }
.tfc-dome .n { font-weight: bold; font-size: 16px; line-height: 1.1; }
.tfc-dome .s { font-size: 13px; color: #d8b44c; line-height: 1.2; }
.tfc-dome.active { background: #2c231c; border-width: 3px; }
.tfc-dome.locked { color: #7a7482; }
.tfc-dome.locked .s { color: #7a7482; }
.tfc-main { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: 8px; padding: 0 10px; }
.tfc-map { position: relative; flex: 1 1 auto; min-height: 0; border-radius: 14px; border: 2px solid #6e5a2c; overflow: hidden; }
.tfc-map svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.tfc-node { position: absolute; transform: translate(-50%, -50%); width: 58px; height: 58px; border-radius: 50%;
  border: 3px solid #8a7f90; background: #221d2a; color: #f4ead8; font-family: inherit; font-weight: bold; font-size: 22px;
  display: flex; align-items: center; justify-content: center; cursor: pointer; padding: 0; box-shadow: 0 3px 0 rgba(0,0,0,0.45); }
.tfc-node.done { background: #362818; border-color: #ffd75e; color: #ffe078; }
.tfc-node.locked { background: #141218; border-color: #3a3540; color: #5a5462; }
.tfc-node.boss { border-color: #ff7b54; }
.tfc-node.sel { box-shadow: 0 0 0 4px #ffe078, 0 3px 0 rgba(0,0,0,0.45); }
.tfc-node .stars { position: absolute; bottom: -15px; left: 50%; transform: translateX(-50%); font-size: 12px; color: #ffd85e; white-space: nowrap;
  text-shadow: 0 1px 2px #000; letter-spacing: -1px; }
.tfc-node .tag { position: absolute; top: -12px; left: 50%; transform: translateX(-50%); font-size: 11px; font-weight: bold; color: #ff7b54;
  text-shadow: 0 1px 2px #000; }
.tfc-node .nm { position: absolute; top: 60px; left: 50%; transform: translateX(-50%); font-size: 12px; font-weight: normal; color: #ebe4d8;
  white-space: nowrap; text-shadow: 0 1px 2px #000; }
.tfc-info { flex: 0 0 auto; background: #191520; border: 2px solid #6e5a2c; border-radius: 14px; padding: 10px 12px; display: flex; gap: 10px; align-items: center; }
.tfc-info .txt { flex: 1 1 auto; min-width: 0; }
.tfc-info .t { font-weight: bold; font-size: 19px; color: #f0cf65; }
.tfc-info .b { font-size: 15px; color: #e6dfd2; margin-top: 2px; }
.tfc-info .m { font-size: 14px; color: #d6b04a; margin-top: 3px; }
.tfc-play { min-width: 120px; min-height: 68px; font-size: 22px; }
.tfc-hub { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; padding: 8px 10px calc(8px + env(safe-area-inset-bottom, 0px)); }
.tfc-hub .tf-btn { min-height: 52px; font-size: 15px; padding: 4px; }
.tfc-hub .tf-btn.locked { opacity: 0.5; }

@media (orientation: portrait) {
  .tf-dock-main { flex-direction: column; }
  .tf-wave { width: 100%; min-height: 54px; }
  .tf-stage { flex-basis: 100%; order: 9; text-align: left; font-size: 14px; }
  .tf-top-row { justify-content: space-between; }
  .tfc-node .nm { display: none; }
  /* Portrait: spend the spare vertical space on bigger, two-row tower cards. */
  .tf-cards[data-count="3"], .tf-cards[data-count="4"] { grid-template-columns: repeat(2, 1fr); }
  .tf-cards[data-count="1"] { grid-template-columns: 1fr; }
  .tf-cards[data-count="2"] { grid-template-columns: repeat(2, 1fr); }
  .tf-card { min-height: 92px; flex-direction: row; gap: 10px; justify-content: center; }
  .tf-card .tf-ico { width: 52px !important; height: 52px !important; background-size: 832px 195px !important; }
  .tf-card .tf-ico[data-fx="132"] { background-position: -214.5px -79.6px !important; }
  .tf-card .tf-ico[data-fx="165"] { background-position: -268.1px -79.6px !important; }
  .tf-card .txt { text-align: left; }
  .tf-card .nm, .tf-card .cost { font-size: 18px; }
  .tf-card .role { font-size: 14px; }
  .tf-wave { min-height: 60px; font-size: 20px; }
  .tf-dock-hint { font-size: 14px; }
  #tf-dock { padding-bottom: calc(4px + env(safe-area-inset-bottom, 0px)); }
}
@media (orientation: landscape) {
  #tf-top { padding-top: calc(4px + env(safe-area-inset-top, 0px)); padding-bottom: 4px; }
  .tf-card { min-height: 70px; flex-direction: row; gap: 6px; }
  .tf-wave { flex: 0 0 150px; }
  .tf-card .txt { text-align: left; }
  .tf-dock-hint { display: none; }
  .tf-act-btns .tf-btn { min-height: 54px; }
  .tfc-main { flex-direction: row; }
  .tfc-info { flex: 0 0 38%; flex-direction: column; align-items: stretch; justify-content: center; }
  .tfc-play { width: 100%; }
  .tfc-dome { min-height: 46px; }
  .tfc-hub .tf-btn { min-height: 44px; }
  .tfc-node { width: 50px; height: 50px; font-size: 20px; }
  .tfc-node .nm { top: 52px; font-size: 10px; max-width: 84px; white-space: normal; line-height: 1.05; }
}
@media (min-width: 1000px) and (orientation: landscape) {
  .tf-pill { font-size: 19px; }
  .tf-card { min-height: 84px; }
  .tf-card .nm, .tf-card .cost { font-size: 17px; }
  .tfc-node { width: 68px; height: 68px; font-size: 26px; }
  .tfc-node .nm { top: 70px; font-size: 14px; }
  .tfc-dome { min-height: 64px; }
  .tfc-dome .n { font-size: 20px; }
}
`;

type Frame = { x: number; y: number; w: number; h: number };
const FRAMES: Record<string, Frame> = {
  "ember-spire": { x: 132, y: 49, w: 32, h: 32 },
  "blood-font": { x: 165, y: 49, w: 32, h: 32 },
};
const TOWER_ICON: Record<TowerId, { frame: string; filter: string }> = {
  "ember-spire": { frame: "ember-spire", filter: "" },
  "blood-font": { frame: "blood-font", filter: "" },
  "frost-obelisk": { frame: "blood-font", filter: "hue-rotate(150deg) saturate(1.3) brightness(1.25)" },
  "storm-pylon": { frame: "ember-spire", filter: "hue-rotate(35deg) saturate(1.6) brightness(1.3)" },
};

function iconEl(id: TowerId, size: number): HTMLElement {
  const spec = TOWER_ICON[id];
  const f = FRAMES[spec.frame]!;
  const k = size / 32;
  const el = document.createElement("div");
  el.className = "tf-ico";
  el.style.width = `${size}px`;
  el.style.height = `${size}px`;
  el.style.backgroundImage = `url("${new URL("atlas.png", document.baseURI).href}")`;
  el.style.backgroundSize = `${512 * k}px ${120 * k}px`;
  el.style.backgroundPosition = `${-f.x * k}px ${-f.y * k}px`;
  el.dataset.fx = String(f.x);
  el.dataset.fy = String(f.y);
  if (spec.filter) el.style.filter = spec.filter;
  return el;
}

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

let topBar: HTMLElement;
let dock: HTMLElement;
let ghost: HTMLElement;
let hintModal: HTMLElement;
let sigilSheet: HTMLElement;
let sigilList: HTMLElement;
let campaignEl: HTMLElement;

let goldPill: HTMLElement;
let livesPill: HTMLElement;
let wavePill: HTMLElement;
let stageLabel: HTMLElement;
let speedBtn: HTMLButtonElement;
let pauseBtn: HTMLButtonElement;
let menuBtn: HTMLButtonElement;

let buildRow: HTMLElement;
let actionRow: HTMLElement;
let outcomeRow: HTMLElement;
let waveBtn: HTMLButtonElement;
let dockHint: HTMLElement;
let cardWrap: HTMLElement;
let nextPill: HTMLElement;
let hintTitle: HTMLElement;
let hintBody: HTMLElement;
let unlockModal: HTMLElement;
let unlockBadge: HTMLElement;
let unlockIcon: HTMLElement;
let unlockTitle: HTMLElement;
let unlockLines: HTMLElement;
let unlockShownId = "";
let sigBtn: HTMLButtonElement;
let actBtns: HTMLElement;
const cards = new Map<TowerId, HTMLElement>();

let actIcon: HTMLElement;
let actTitle: HTMLElement;
let actSub: HTMLElement;
let upBtn: HTMLButtonElement;
let tgtBtn: HTMLButtonElement;
let sellBtn: HTMLButtonElement;

let outcomeMsg: HTMLElement;
let outcomeNext: HTMLButtonElement;

// campaign refs
let domeBtns = new Map<DomeId, HTMLButtonElement>();
let mapEl: HTMLElement;
let trailSvg: SVGSVGElement;
let nodeBtns: HTMLButtonElement[] = [];
let infoTitle: HTMLElement;
let infoBody: HTMLElement;
let infoMeta: HTMLElement;
let playBtn: HTMLButtonElement;
let hubBtns = new Map<HubTab, HTMLButtonElement>();

export function initShell(game?: Phaser.Game): void {
  if (game) phaserGame = game;
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);

  const app = document.getElementById("app")!;
  document.getElementById("rotate-hint")?.remove();

  topBar = h("div");
  topBar.id = "tf-top";
  const row = h("div", "tf-top-row");
  menuBtn = h("button", "tf-btn", "MENU");
  menuBtn.dataset.act = "menu";
  goldPill = h("span", "tf-pill gold");
  livesPill = h("span", "tf-pill lives");
  wavePill = h("span", "tf-pill wave");
  stageLabel = h("span", "tf-stage");
  speedBtn = h("button", "tf-btn speed", "1x");
  speedBtn.dataset.act = "speed";
  pauseBtn = h("button", "tf-btn", "PAUSE");
  pauseBtn.dataset.act = "pause";
  row.append(menuBtn, goldPill, livesPill, wavePill, stageLabel, speedBtn, pauseBtn);
  topBar.append(row);
  document.body.insertBefore(topBar, app);

  dock = h("div");
  dock.id = "tf-dock";
  document.body.appendChild(dock);

  // Build row
  buildRow = h("div", "tf-dock-row build");
  cardWrap = h("div", "tf-cards");
  for (const id of TOWER_DOCK_ORDER) {
    const def = TOWERS[id];
    const card = h("div", "tf-card");
    card.dataset.tower = id;
    card.append(iconEl(id, 40));
    const txt = h("div", "txt");
    txt.append(h("div", "nm", def.shortName), h("div", "cost", `${def.cost}g`), h("div", "role", def.role));
    card.append(txt);
    cardWrap.append(card);
    cards.set(id, card);
    bindCardDrag(card, id);
  }
  waveBtn = h("button", "tf-btn emph tf-wave", "START WAVE 1");
  waveBtn.dataset.act = "wave";
  buildRow.append(cardWrap);
  nextPill = h("div", "tf-next-unlock");
  cardWrap.append(nextPill);
  dockHint = h("div", "tf-dock-hint", "Drag a tower onto a stone pad · or tap a tower, then tap a pad");
  const buildWrap = h("div");
  buildWrap.append(buildRow, dockHint);
  buildWrap.dataset.part = "build";
  dock.append(buildWrap);

  // Action row
  actionRow = h("div");
  actionRow.dataset.part = "action";
  const head = h("div", "tf-act-head");
  actIcon = h("div");
  const info = h("div", "info");
  actTitle = h("div", "t");
  actSub = h("div", "s");
  info.append(actTitle, actSub);
  const closeBtn = h("button", "tf-btn tf-close", "✕");
  closeBtn.dataset.act = "close";
  head.append(actIcon, info, closeBtn);
  const btns = h("div", "tf-act-btns");
  actBtns = btns;
  upBtn = h("button", "tf-btn emph", "UPGRADE");
  upBtn.dataset.act = "upgrade";
  sigBtn = h("button", "tf-btn", "SIGIL");
  sigBtn.dataset.act = "sigil";
  tgtBtn = h("button", "tf-btn", "TARGET");
  tgtBtn.dataset.act = "target";
  sellBtn = h("button", "tf-btn sell", "SELL");
  sellBtn.dataset.act = "sell";
  btns.append(upBtn, sigBtn, tgtBtn, sellBtn);
  actionRow.append(head, btns);
  dock.append(actionRow);

  // Outcome row
  outcomeRow = h("div", "tf-outcome");
  outcomeRow.dataset.part = "outcome";
  outcomeMsg = h("div", "msg");
  outcomeNext = h("button", "tf-btn emph", "NEXT");
  outcomeNext.dataset.act = "next";
  const outCamp = h("button", "tf-btn", "CAMPAIGN");
  outCamp.dataset.act = "campaign";
  const outBast = h("button", "tf-btn", "BASTION");
  outBast.dataset.act = "bastion";
  outcomeRow.append(outcomeMsg, outcomeNext, outCamp, outBast);
  const stack = h("div", "tf-dock-stack");
  stack.append(buildWrap, actionRow, outcomeRow);
  const main = h("div", "tf-dock-main");
  main.append(stack, waveBtn);
  dock.append(main);

  dock.addEventListener("click", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
    if (!t || !battle) return;
    const act = t.dataset.act;
    if (act === "wave") battle.startWave();
    else if (act === "close") battle.closeSelection();
    else if (act === "upgrade") battle.upgrade();
    else if (act === "sigil") battle.openSigils();
    else if (act === "target") battle.cycleTarget();
    else if (act === "sell") battle.sell();
    else if (act === "next") battle.next();
    else if (act === "campaign") battle.campaign();
    else if (act === "bastion") battle.bastion();
  });
  topBar.addEventListener("click", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
    if (!t || !battle) return;
    if (t.dataset.act === "menu") battle.menu();
    else if (t.dataset.act === "speed") battle.toggleSpeed();
    else if (t.dataset.act === "pause") battle.togglePause();
  });

  ghost = h("div");
  ghost.id = "tf-ghost";
  document.body.appendChild(ghost);

  hintModal = h("div");
  hintModal.id = "tf-hint";
  const card = h("div", "card");
  hintTitle = h("h2", undefined, "Defend the Sanctum");
  card.append(hintTitle);
  hintBody = h("div", "tf-hint-body");
  card.append(hintBody);
  const ok = h("button", "tf-btn emph", "GOT IT");
  ok.dataset.act = "hint-ok";
  card.append(ok);
  hintModal.append(card);
  ok.addEventListener("click", () => battle?.dismissHint());
  document.body.appendChild(hintModal);

  unlockModal = h("div");
  unlockModal.id = "tf-unlock";
  const ucard = h("div", "card");
  unlockBadge = h("div", "badge");
  unlockIcon = h("div", "ico");
  unlockTitle = h("h2");
  unlockLines = h("div", "lines");
  const got = h("button", "tf-btn emph", "GOT IT");
  got.dataset.act = "unlock-ok";
  ucard.append(unlockBadge, unlockIcon, unlockTitle, unlockLines, got);
  unlockModal.append(ucard);
  got.addEventListener("click", () => dismissUnlockCard());
  document.body.appendChild(unlockModal);

  sigilSheet = h("div");
  sigilSheet.id = "tf-sigils";
  const sheet = h("div", "sheet");
  const sh = h("h3");
  sh.append(h("span", undefined, "Swap Main Sigil"));
  const sc = h("button", "tf-btn tf-close", "✕");
  sc.addEventListener("click", () => battle?.closeSigils());
  sh.append(sc);
  sigilList = h("div");
  sheet.append(sh, sigilList);
  sigilSheet.append(sheet);
  sigilSheet.addEventListener("click", (e) => {
    if (e.target === sigilSheet) battle?.closeSigils();
  });
  document.body.appendChild(sigilSheet);

  buildCampaignDom();

  const ro = new ResizeObserver(() => scheduleLayout());
  ro.observe(app);
  window.addEventListener("resize", () => scheduleLayout());
  window.addEventListener("orientationchange", () => setTimeout(scheduleLayout, 60));
  // Phaser re-applies its own FIT margins on resize; re-assert ours afterwards.
  const watch = (): void => {
    const c = document.querySelector<HTMLCanvasElement>("#app canvas");
    if (c && c !== gameCanvas) {
      gameCanvas = c;
      scheduleLayout();
    }
    if (battle && c) {
      const app2 = document.getElementById("app")!;
      const s = Math.min(app2.clientWidth / GAME_WIDTH, app2.clientHeight / BOARD_H);
      const want = `${Math.floor(GAME_HEIGHT * s)}px`;
      const mt = parseFloat(c.style.marginTop || "0");
      const portrait = window.innerHeight > window.innerWidth;
      if (c.style.height !== want || (portrait && mt > 8)) layoutCanvas();
    }
    syncDom();
    requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
}

// ---------------------------------------------------------------- drag & drop

type DragState = {
  id: TowerId;
  pointerId: number;
  startX: number;
  startY: number;
  dragging: boolean;
  touch: boolean;
};

function ghostPoint(d: DragState, x: number, y: number): { x: number; y: number } {
  // Lift the ghost above the finger on touch so the finger never hides it.
  return { x, y: d.touch ? y - 56 : y };
}

function bindCardDrag(card: HTMLElement, id: TowerId): void {
  let d: DragState | null = null;
  card.addEventListener("pointerdown", (e) => {
    if (!battle || e.button !== 0) return;
    const st = battle.state();
    if (st.outcome !== "playing" || st.modalOpen) return;
    d = { id, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, dragging: false, touch: e.pointerType !== "mouse" };
    try {
      card.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    e.preventDefault();
  });
  card.addEventListener("pointermove", (e) => {
    if (!d || e.pointerId !== d.pointerId || !battle) return;
    if (!d.dragging && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 8) {
      d.dragging = true;
      ghost.replaceChildren(iconEl(id, 56));
      ghost.style.display = "block";
      document.body.classList.add("tf-dragging");
    }
    if (d.dragging) {
      const g = ghostPoint(d, e.clientX, e.clientY);
      ghost.style.left = `${g.x}px`;
      ghost.style.top = `${g.y}px`;
      battle.dragMove(id, g.x, g.y, snapRadiusWorld());
    }
    e.preventDefault();
  });
  const finish = (e: PointerEvent, cancelled: boolean): void => {
    if (!d || e.pointerId !== d.pointerId || !battle) return;
    const wasDrag = d.dragging;
    const g = ghostPoint(d, e.clientX, e.clientY);
    d = null;
    ghost.style.display = "none";
    document.body.classList.remove("tf-dragging");
    if (wasDrag) {
      battle.dragEnd();
      if (!cancelled) battle.dropAt(id, g.x, g.y, snapRadiusWorld());
    } else if (!cancelled) {
      const st = battle.state();
      battle.selectBuild(st.selectedBuild === id ? null : id);
    }
  };
  card.addEventListener("pointerup", (e) => finish(e, false));
  card.addEventListener("pointercancel", (e) => finish(e, true));
  card.addEventListener("contextmenu", (e) => e.preventDefault());
}

/** Generous magnetic snap: ~52 world px, but never less than ~34 CSS px for fingers. */
function snapRadiusWorld(): number {
  return Math.max(52, 34 * worldPerCssPx());
}

// ---------------------------------------------------------------- sync

let lastSigilKey = "";



const STAGE1_TIP = "Drag Ember Spire onto a stone pad (or tap card → tap pad), then press START WAVE.";

function syncHintCopy(step: number): void {
  const key = step === 0 ? "s1" : "full";
  if (hintBody.dataset.key === key) return;
  hintBody.dataset.key = key;
  if (step === 0) {
    setText(hintTitle, "Defend the Sanctum");
    hintBody.replaceChildren(h("p", undefined, STAGE1_TIP));
  } else {
    setText(hintTitle, "Defend the Sanctum");
    hintBody.replaceChildren(
      h("p", undefined, "1. Drag a tower from the bottom bar onto a glowing stone pad — or tap a tower, then tap a pad."),
      h("p", undefined, "2. Tap a built tower to upgrade it or sell it."),
      h("p", undefined, "3. Press START WAVE — call the next wave early for bonus gold!"),
    );
  }
}

function dismissUnlockCard(): void {
  if (!unlockShownId) return;
  for (const id of seenIdsForCard(unlockShownId)) markUnlockSeen(id);
  unlockShownId = "";
}

function syncUnlockCard(): void {
  const profile = getProfile();
  const pending = pendingUnlockCards(unlockProgress(), profile.seenUnlocks);
  // Don't stack on top of the first-battle tip.
  const hintUp = !!battle && battle.state().hintOpen;
  const card = hintUp ? undefined : pending[0];
  setDisplay(unlockModal, !!card, "flex");
  if (!card) {
    unlockShownId = "";
    return;
  }
  if (unlockShownId === card.id) return;
  unlockShownId = card.id;
  setText(unlockBadge, card.badge);
  setText(unlockTitle, card.title);
  if (card.tower) {
    unlockIcon.replaceChildren(iconEl(card.tower, 72));
    setDisplay(unlockIcon, true, "flex");
  } else {
    unlockIcon.replaceChildren();
    setDisplay(unlockIcon, false);
  }
  unlockLines.replaceChildren(...card.lines.map((line) => h("p", undefined, line)));
}

function syncDom(): void {
  if (!topBar) return;
  if (battle) {
    const s = battle.state();
    setText(goldPill, `Gold ${s.gold}`);
    setText(livesPill, `Lives ${s.lives}`);
    setText(wavePill, `Wave ${s.wave}/${s.totalWaves}`);
    setText(stageLabel, s.stageTitle);
    setText(speedBtn, `${s.speedMult}x`);
    setText(pauseBtn, s.paused ? "RESUME" : "PAUSE");
    const playing = s.outcome === "playing";
    setDisabled(menuBtn, !playing);
    setDisabled(speedBtn, !playing);
    setDisabled(pauseBtn, !playing);

    const showAction = playing && !!s.selected;
    const buildWrap = buildRow.parentElement!;
    setDisplay(buildWrap, playing && !showAction);
    setDisplay(actionRow, showAction);
    setDisplay(outcomeRow, !playing, "flex");

    const prog = unlockProgress();
    let shown = 0;
    for (const id of TOWER_DOCK_ORDER) {
      const card = cards.get(id)!;
      const open = towerUnlocked(id, prog);
      setDisplay(card, open, "flex");
      if (open) shown++;
      setClass(card, "selected", s.selectedBuild === id);
      setClass(card, "poor", s.gold < TOWERS[id].cost);
    }
    setText(waveBtn, s.startLabel);
    setDisabled(waveBtn, !s.canStart);
    const step = onboardingStep(prog);
    const next = nextTowerUnlock(prog);
    setDisplay(nextPill, !!next && step < 3);
    if (next) setText(nextPill, `Next unlock: ${next.name} (clear Stage ${next.stage})`);
    setAttr(cardWrap, "data-count", String(shown));
    if (s.selectedBuild) {
      setText(dockHint, `Tap a glowing stone pad to build ${TOWERS[s.selectedBuild].shortName} · tap the card again to cancel`);
      setClass(dockHint, "attn", true);
    } else if (step === 0) {
      setText(dockHint, "Drag Ember Spire onto a stone pad (or tap card → tap pad), then press START WAVE.");
      setClass(dockHint, "attn", false);
    } else {
      setText(dockHint, "Drag a tower onto a stone pad · or tap a tower, then tap a pad");
      setClass(dockHint, "attn", false);
    }

    const upOn = upgradesUnlocked(prog);
    const sigOn = sigilSwapUnlocked(prog);
    const tgtOn = targetingUnlocked(prog);
    setDisplay(upBtn, upOn, "flex");
    setDisplay(sigBtn, sigOn, "flex");
    setDisplay(tgtBtn, tgtOn, "flex");
    const actCount = 1 + (upOn ? 1 : 0) + (sigOn ? 1 : 0) + (tgtOn ? 1 : 0);
    setAttr(actBtns, "data-count", String(actCount));

    if (s.selected) {
      const sel = s.selected;
      if (actIcon.dataset.tower !== sel.id) {
        actIcon.replaceChildren(iconEl(sel.id, 44));
        actIcon.dataset.tower = sel.id;
      }
      setText(actTitle, `${sel.name}  ·  T${sel.tier}`);
      setText(actSub, `${sel.dps.toFixed(1)} DPS · Range ${Math.round(sel.range)} · ${sel.sigil}`);
      const upKey = sel.maxed ? "max" : `${sel.upgradeCost}|${sel.tier}`;
      if (upBtn.dataset.key !== upKey) {
        upBtn.dataset.key = upKey;
        upBtn.replaceChildren(
          document.createTextNode(sel.maxed ? "MAX TIER" : "UPGRADE"),
          h("small", undefined, sel.maxed ? `T${MAX_TOWER_TIER}` : `${sel.upgradeCost}g → T${sel.tier + 1}`),
        );
      }
      setDisabled(upBtn, !sel.canUpgrade);
      if (tgtBtn.dataset.key !== sel.priority) {
        tgtBtn.dataset.key = sel.priority;
        tgtBtn.replaceChildren(document.createTextNode("TARGET"), h("small", undefined, sel.priority));
      }
      const sellKey = String(sel.refund);
      if (sellBtn.dataset.key !== sellKey) {
        sellBtn.dataset.key = sellKey;
        sellBtn.replaceChildren(document.createTextNode("SELL"), h("small", undefined, `+${sel.refund}g`));
      }
    }

    if (!playing) {
      setText(outcomeMsg,
        s.outcome === "won"
          ? `Cleared! ${"★".repeat(Math.max(1, s.stars))}${"☆".repeat(3 - Math.max(1, s.stars))}`
          : "Sanctum Fallen");
      const oc = s.outcome === "won" ? "rgb(255, 224, 120)" : "rgb(255, 122, 122)";
      if (outcomeMsg.style.color !== oc) outcomeMsg.style.color = oc;
      setDisplay(outcomeNext, s.outcome === "won" && s.hasNext, "inline-block");
    }

    setDisplay(hintModal, s.hintOpen, "flex");
    if (s.hintOpen) syncHintCopy(step);

    setDisplay(sigilSheet, s.sigilPickerOpen, "flex");
    if (s.sigilPickerOpen) {
      const key = JSON.stringify(s.sigils);
      if (key !== lastSigilKey) {
        lastSigilKey = key;
        sigilList.replaceChildren();
        if (s.sigils.length === 0) sigilList.append(h("p", undefined, "No Sigils in your bag. Buy some from the Ashen Peddler between waves."));
        for (const g of s.sigils) {
          const b = h("button", `tf-btn tf-sigil-row${g.equipped ? " equipped" : ""}${g.fits ? "" : " nofit"}`);
          b.dataset.uid = g.uid;
          b.append(h("span", undefined, `${g.name}  ·  Lv ${g.level}`));
          b.append(h("small", undefined, g.equipped ? "Equipped" : g.fits ? "Tap to equip" : "Wrong frame"));
          b.disabled = g.equipped || !g.fits;
          b.addEventListener("click", () => battle?.chooseSigil(g.uid));
          sigilList.append(b);
        }
      }
    } else {
      lastSigilKey = "";
    }
  } else {
    setDisplay(hintModal, false);
    setDisplay(sigilSheet, false);
  }

  syncUnlockCard();

  const campOpen = !!campaign && campaign.isOpen();
  setClass(campaignEl, "open", campOpen);
  if (campOpen && campaign) syncCampaign(campaign);
}

// ---------------------------------------------------------------- campaign

function buildCampaignDom(): void {
  campaignEl = h("div");
  campaignEl.id = "tf-campaign";
  const head = h("div", "tfc-head");
  head.append(h("h1", undefined, "Campaign Realms"));
  const bastionBtn = h("button", "tf-btn", "BASTION");
  bastionBtn.dataset.camp = "close";
  head.append(bastionBtn);
  campaignEl.append(head);

  const domes = h("div", "tfc-domes");
  for (const id of DOME_IDS) {
    const b = h("button", "tfc-dome");
    b.dataset.dome = id;
    b.append(h("div", "n"), h("div", "s"));
    b.addEventListener("click", () => campaign?.switchDome(id));
    domes.append(b);
    domeBtns.set(id, b);
  }
  campaignEl.append(domes);

  const main = h("div", "tfc-main");
  mapEl = h("div", "tfc-map");
  trailSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  trailSvg.setAttribute("preserveAspectRatio", "none");
  trailSvg.setAttribute("viewBox", "0 0 100 100");
  mapEl.append(trailSvg);
  for (let i = 0; i < 12; i++) {
    const n = h("button", "tfc-node", String(i + 1));
    n.append(h("span", "stars"), h("span", "tag"), h("span", "nm"));
    n.addEventListener("click", () => {
      const id = n.dataset.stage;
      if (id && campaign) campaign.select(id);
    });
    mapEl.append(n);
    nodeBtns.push(n);
  }
  const info = h("div", "tfc-info");
  const txt = h("div", "txt");
  infoTitle = h("div", "t");
  infoBody = h("div", "b");
  infoMeta = h("div", "m");
  txt.append(infoTitle, infoBody, infoMeta);
  playBtn = h("button", "tf-btn emph tfc-play", "PLAY");
  playBtn.dataset.camp = "play";
  playBtn.addEventListener("click", () => campaign?.play());
  info.append(txt, playBtn);
  main.append(mapEl, info);
  campaignEl.append(main);

  const hub = h("div", "tfc-hub");
  const tabs: [HubTab, string][] = [
    ["loadout", "LOADOUT"],
    ["stash", "STASH"],
    ["forge", "FORGE"],
    ["lattice", "LATTICE"],
  ];
  for (const [tab, label] of tabs) {
    const b = h("button", "tf-btn", label);
    b.dataset.hub = tab;
    b.addEventListener("click", () => campaign?.openHub(tab));
    hub.append(b);
    hubBtns.set(tab, b);
  }
  campaignEl.append(hub);
  bastionBtn.addEventListener("click", () => campaign?.close());
  document.body.appendChild(campaignEl);
}

/** Serpentine trail positions (percent of map box), adapted to portrait vs landscape. */
function trailPositions(portrait: boolean): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  if (portrait) {
    // 3 columns × 4 rows, snaking.
    for (let i = 0; i < 12; i++) {
      const r = Math.floor(i / 3);
      const c0 = i % 3;
      const c = r % 2 === 0 ? c0 : 2 - c0;
      pts.push({ x: 18 + c * 32, y: 12 + r * 25 });
    }
  } else {
    // 6 columns × 2 rows, snaking.
    for (let i = 0; i < 12; i++) {
      const r = Math.floor(i / 6);
      const c0 = i % 6;
      const c = r % 2 === 0 ? c0 : 5 - c0;
      pts.push({ x: 9 + c * 16.4, y: r === 0 ? 30 : 68 });
    }
  }
  return pts;
}

let lastTrailKey = "";

function syncCampaign(c: CampaignBridge): void {
  const profile = getProfile();
  const cleared = profile.clearedAtlasNodes;
  const starsMap = profile.stageStars;
  const domeId = c.dome();
  const dome = DOMES[domeId];
  const pal = dome.palette;

  for (const id of DOME_IDS) {
    const b = domeBtns.get(id)!;
    const d = DOMES[id];
    const open = isDomeUnlocked(id, cleared);
    const sum = domeStarSummary(id, starsMap);
    setText(b.querySelector(".n")!, `${d.index}. ${d.name}`);
    setText(b.querySelector(".s")!, open ? `★ ${sum.earned}/${sum.max}` : "🔒 Locked");
    setClass(b, "active", id === domeId);
    setClass(b, "locked", !open);
    b.style.borderColor = id === domeId ? d.palette.accentHex : "";
    (b.querySelector(".n") as HTMLElement).style.color = id === domeId ? d.palette.accentHex : "";
  }

  mapEl.style.background = `radial-gradient(ellipse at 30% 30%, ${pal.mapRidge} 0%, ${pal.mapBg} 70%)`;
  mapEl.style.borderColor = pal.accentHex;

  const portrait = window.innerHeight >= window.innerWidth;
  const pts = trailPositions(portrait);
  const trailKey = `${portrait}`;
  if (trailKey !== lastTrailKey) {
    lastTrailKey = trailKey;
    const d = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x},${p.y}`).join(" ");
    trailSvg.innerHTML = `<path d="${d}" fill="none" stroke="#0d0a10" stroke-opacity="0.7" stroke-width="10" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${pal.trailColor}" stroke-opacity="0.9" stroke-width="4" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/>`;
  } else {
    const p2 = trailSvg.querySelectorAll("path")[1] as SVGPathElement | undefined;
    if (p2 && p2.getAttribute("stroke") !== pal.trailColor) p2.setAttribute("stroke", pal.trailColor);
  }

  const stages = STAGES_BY_DOME[domeId];
  const selected = c.selected();
  const fresh = new Set(c.freshlyOpened());
  for (let i = 0; i < 12; i++) {
    const n = nodeBtns[i]!;
    const st = stages[i];
    const p = pts[i]!;
    if (!st) continue;
    if (n.dataset.stage !== st.id) n.dataset.stage = st.id;
    n.style.left = `${p.x}%`;
    n.style.top = `${p.y}%`;
    const open = isStageUnlocked(st.id, cleared);
    const done = isStageCleared(st.id, cleared);
    const stars = starsMap[st.id] ?? 0;
    setText(n.childNodes[0]!, open ? String(st.index) : "🔒");
    setText(n.querySelector(".stars")!, done ? "★".repeat(stars) + "☆".repeat(Math.max(0, 3 - stars)) : "");
    const tag = n.querySelector(".tag") as HTMLElement;
    setText(tag, st.index === 12 && open ? "BOSS" : open && !done && fresh.has(st.id) ? "NEW" : "");
    setText(n.querySelector(".nm")!, st.name);
    setClass(n, "done", done);
    setClass(n, "locked", !open);
    setClass(n, "boss", st.index === 12);
    setClass(n, "sel", st.id === selected);
  }

  const st = getStage(selected || CAMPAIGN_START_ID);
  const open = isStageUnlocked(st.id, cleared);
  const done = isStageCleared(st.id, cleared);
  const stDome = DOMES[st.domeId];
  setText(infoTitle, open ? `${stDome.name} · Stage ${st.index}: ${st.name}` : `🔒 Locked — ${stDome.name} Stage ${st.index}`);
  setText(infoBody, open
    ? st.flavor
    : st.index === 1
      ? `Defeat Dome ${stDome.index - 1} Stage 12 to unlock ${stDome.name}.`
      : `Clear Stage ${st.index - 1} of ${stDome.name} to unlock this stage.`);
  const starLabel = done ? ` · Best ${"★".repeat(starsMap[st.id] ?? 0)}` : "";
  const bossTag = st.bossId ? ` · Boss: ${stDome.bossName}` : "";
  const pts2 = pointsForClear(st.depth);
  setText(infoMeta, `Depth ${st.depth} ${pipText(st.depth)} ${difficultyLabel(st.depth)} · ${st.waves} Waves · ${st.pads.length} Pads · Lives ${livesForDepth(st.depth)}${bossTag}${open ? ` · +${pts2} Lattice pt` : ""}${starLabel}`);
  setDisabled(playBtn, !open);
  setText(playBtn, done ? "REPLAY" : "PLAY");

  for (const [tab, b] of hubBtns) {
    const ok = c.hubUnlocked(tab);
    setClass(b, "locked", !ok);
    setText(b, ok ? tab.toUpperCase() : `🔒 ${tab.toUpperCase()}`);
  }
}

export { sellRefund, upgradeCost, TARGET_PRIORITY_LABEL };

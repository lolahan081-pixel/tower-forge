import { registerCampaign, unregisterCampaign, type CampaignBridge } from "../ui/mobileShell";
import Phaser from "phaser";
import { makeGem } from "../data/items";
import { GAME_HEIGHT, GAME_WIDTH } from "../data/map";
import {
  getProfile,
  markUnlockSeen,
  persistProfile,
  resetProfile,
  runeSlotCount,
  setHighestDepthCleared,
  unlockAllCampaignStages,
  socketRelic,
  socketRune,
  unsocketRelic,
  unsocketRune,
} from "../data/profile";
import { DOME_IDS, getStage, isStageId, type DomeId } from "../data/domes";
import { depthPreview } from "../data/depths";
import { featureUnlockDepth, isFeatureUnlocked, pendingUnlocks, type FeatureId } from "../data/unlocks";
import { makeRelic, relicDisplayName, relicRarityLabel, type RelicRarity } from "../data/relics";
import { isRuneId, RUNES } from "../data/runes";
import { SIGILS } from "../data/sigils";
import { resolveLoadout, runeMatchesSigil, type ResolvedAttack } from "../data/stats";
import { TOWERS, TOWER_IDS, type TowerId } from "../data/towers";
import { Palette } from "../palette";
import type { HubSnapshot, UiRects } from "../debug";
import { latticeForTags, tryAllocate } from "../data/lattice";
import { AtlasPanel } from "./AtlasPanel";
import { ForgePanel } from "./ForgePanel";
import { HelpOverlay } from "./HelpOverlay";
import { UnlockPopup } from "./UnlockPopup";
import { hoveredUiLabels, UiButton } from "./UiButton";
import { LatticePanel } from "./LatticePanel";
import { StashPanel } from "./StashPanel";
import { gemColor, gemIcon, gemName, itemColor, itemIcon } from "./gems";
import { addIcon, applySprite, setIcon } from "./sprites";
import { generateTextures } from "./textures";
import { BTN_H, containsRect, FONT_BODY, FONT_BTN, FONT_BTN_SM, FONT_HUD, FONT_TITLE, pointerWorld, prepareSceneInput, startScene, type UiRect } from "./ui";

type Tab = "loadout" | "stash" | "forge" | "lattice";

type SlotView = { box: Phaser.GameObjects.Rectangle; chip: Phaser.GameObjects.Image; label: Phaser.GameObjects.Text; rect: UiRect };
type InvView = SlotView;

export class BastionScene extends Phaser.Scene {
  private tab: Tab = "loadout";
  private campaignBridge: CampaignBridge | null = null;
  private selected: TowerId = "ember-spire";
  private selectedUid: string | null = null;
  private selectedSlot: number | null = null;
  private selectedKind: "rune" | "relic" = "rune";
  private invMode: "rune" | "relic" = "rune";
  private help!: HelpOverlay;

  private loadoutRoot!: Phaser.GameObjects.Container;
  private lattice!: LatticePanel;
  private forge!: ForgePanel;
  private stash!: StashPanel;
  private atlas!: AtlasPanel;
  private unlocks!: UnlockPopup;
  private menuRect!: UiRect;
  private menuBtn!: UiButton;
  private enterBtn!: UiButton;
  private tabLoadoutBtn!: UiButton;
  private tabStashBtn!: UiButton;
  private tabForgeBtn!: UiButton;
  private tabLatticeBtn!: UiButton;
  private loadoutLockHint!: Phaser.GameObjects.Text;
  private runeHeading!: Phaser.GameObjects.Text;
  private relicHeading!: Phaser.GameObjects.Text;
  private invHeading!: Phaser.GameObjects.Text;
  private runesBtn!: Phaser.GameObjects.Rectangle;
  private relicsBtn!: Phaser.GameObjects.Rectangle;
  private runesBtnLabel!: Phaser.GameObjects.Text;
  private relicsBtnLabel!: Phaser.GameObjects.Text;
  private tabLockUi!: Record<Exclude<Tab, "loadout">, { icon: Phaser.GameObjects.Image; caption: Phaser.GameObjects.Text }>;
  private hint!: Phaser.GameObjects.Text;
  private statsText!: Phaser.GameObjects.Text;
  private sigilLabel!: Phaser.GameObjects.Text;
  private towerMarks: Phaser.GameObjects.Rectangle[] = [];
  private tabMarks: { loadout: Phaser.GameObjects.Rectangle; stash: Phaser.GameObjects.Rectangle; forge: Phaser.GameObjects.Rectangle; lattice: Phaser.GameObjects.Rectangle } | null = null;
  private runeViews: SlotView[] = [];
  private relicViews: SlotView[] = [];
  private invViews: InvView[] = [];
  private unsocketBtn!: Phaser.GameObjects.Rectangle;
  private unsocketLabel!: Phaser.GameObjects.Text;

  private enterRect!: UiRect;
  private tabLoadoutRect!: UiRect;
  private tabLatticeRect!: UiRect;
  private tabForgeRect!: UiRect;
  private tabStashRect!: UiRect;
  private unsocketRect!: UiRect;
  private towerRects: Record<string, UiRect> = {};
  private invRunesRect!: UiRect;
  private invRelicsRect!: UiRect;
  private invRunesMark!: Phaser.GameObjects.Rectangle;
  private invRelicsMark!: Phaser.GameObjects.Rectangle;

  private pendingAtlas: { focus?: string; opened?: string[] } | null = null;

  constructor() {
    super("bastion");
  }

  init(data?: { openAtlas?: boolean; focusNodeId?: string; newlyOpened?: string[] }): void {
    if (data?.openAtlas) {
      const pending: { focus?: string; opened?: string[] } = {};
      if (data.focusNodeId) pending.focus = data.focusNodeId;
      if (data.newlyOpened) pending.opened = data.newlyOpened;
      this.pendingAtlas = pending;
    } else {
      this.pendingAtlas = null;
    }
  }

  create(): void {
    generateTextures(this);
    prepareSceneInput(this);
    getProfile();

    this.tab = "loadout";
    this.selected = "ember-spire";
    this.selectedUid = null;
    this.selectedSlot = null;

    this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, Palette.ground, 1);
    // Subtle checker so the hub feels like the same world as the board.
    const grid = this.add.graphics();
    grid.fillStyle(Palette.groundAlt, 1);
    const cell = 48;
    for (let row = 0; row < Math.ceil(GAME_HEIGHT / cell); row++) {
      for (let col = 0; col < Math.ceil(GAME_WIDTH / cell); col++) {
        if (((col + row) & 1) === 0) grid.fillRect(col * cell, row * cell, cell, cell);
      }
    }

    this.add.text(24, 28, "The Ashen Bastion", { font: FONT_TITLE, color: "#e8c547" });

    const enterW = 280;
    const enterX = GAME_WIDTH - 24 - enterW;
    const enterY = 16;
    this.enterRect = { x: enterX, y: enterY, w: enterW, h: BTN_H };
    this.enterBtn = new UiButton(this, {
      x: enterX,
      y: enterY,
      w: enterW,
      h: BTN_H,
      label: "CAMPAIGN MAP",
      style: "emph",
      onClick: () => this.atlas.show(),
    });

    const menuW = 160;
    const menuX = enterX - 12 - menuW;
    this.menuRect = { x: menuX, y: enterY, w: menuW, h: BTN_H };
    this.menuBtn = new UiButton(this, {
      x: menuX,
      y: enterY,
      w: menuW,
      h: BTN_H,
      label: "MENU",
      onClick: () => {
        persistProfile();
        startScene(this, "menu");
      },
    });

    const tabY = 16 + BTN_H + 16;
    const tabW = 168;
    this.tabLoadoutRect = { x: 24, y: tabY, w: tabW, h: BTN_H };
    this.tabStashRect = { x: 24 + tabW + 8, y: tabY, w: tabW, h: BTN_H };
    this.tabForgeRect = { x: 24 + 2 * (tabW + 8), y: tabY, w: tabW, h: BTN_H };
    this.tabLatticeRect = { x: 24 + 3 * (tabW + 8), y: tabY, w: tabW, h: BTN_H };
    this.tabLoadoutBtn = new UiButton(this, { x: this.tabLoadoutRect.x, y: tabY, w: tabW, h: BTN_H, label: "LOADOUT", onClick: () => { this.tab = "loadout"; this.refresh(); } });
    this.tabStashBtn = new UiButton(this, { x: this.tabStashRect.x, y: tabY, w: tabW, h: BTN_H, label: "STASH", onClick: () => { if (this.featureOpen("stash")) this.tab = "stash"; this.refresh(); } });
    this.tabForgeBtn = new UiButton(this, { x: this.tabForgeRect.x, y: tabY, w: tabW, h: BTN_H, label: "FORGE", onClick: () => { if (this.featureOpen("forge")) this.tab = "forge"; this.refresh(); } });
    this.tabLatticeBtn = new UiButton(this, { x: this.tabLatticeRect.x, y: tabY, w: tabW, h: BTN_H, label: "LATTICE", onClick: () => { if (this.featureOpen("lattice")) this.tab = "lattice"; this.refresh(); } });
    const mark = (rect: { x: number; y: number; w: number; h: number }, vis: boolean) =>
      this.add.rectangle(rect.x + tabW / 2, tabY + BTN_H / 2, tabW, BTN_H).setStrokeStyle(3, Palette.gold).setFillStyle(0, 0).setDepth(6).setVisible(vis);
    this.tabMarks = {
      loadout: mark(this.tabLoadoutRect, true),
      stash: mark(this.tabStashRect, false),
      forge: mark(this.tabForgeRect, false),
      lattice: mark(this.tabLatticeRect, false),
    };
    this.tabLockUi = {
      stash: this.makeTabLock(this.tabStashRect),
      forge: this.makeTabLock(this.tabForgeRect),
      lattice: this.makeTabLock(this.tabLatticeRect),
    };

    this.buildLoadout();
    this.stash = new StashPanel(this);
    this.forge = new ForgePanel(this);
    this.lattice = new LatticePanel(this);
    this.atlas = new AtlasPanel(this, (stageId) => {
      persistProfile();
      const stage = getStage(stageId);
      startScene(this, "game", { depth: stage.depth, stageId: stage.id });
    });

    this.help = new HelpOverlay(this, () => undefined, "bastion");
    this.help.hide();
    this.unlocks = new UnlockPopup(this, (id) => {
      markUnlockSeen(id);
      this.refresh();
      this.maybeShowUnlock();
    });
    this.maybeShowUnlock();

    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      if (pointer.rightButtonDown()) return;
      const pt = pointerWorld(this, pointer);
      if (this.atlas.visible) {
        this.atlas.handleTap(pt.x, pt.y);
        return;
      }
      if (this.tab === "lattice" && this.lattice.handleDown(pt.x, pt.y)) return;
      this.handleTap(pt.x, pt.y);
    });
    this.input.on("pointermove", (pointer: Phaser.Input.Pointer) => {
      const pt = pointerWorld(this, pointer);
      if (this.tab === "lattice") this.lattice.handleMove(pt.x, pt.y);
    });
    this.input.on("pointerup", (pointer: Phaser.Input.Pointer) => {
      const pt = pointerWorld(this, pointer);
      if (this.tab === "lattice") this.lattice.handleUp(pt.x, pt.y);
    });

    this.refresh();
    this.exposeDebug();
    this.campaignBridge = {
      isOpen: () => this.atlas.visible,
      dome: () => this.atlas.currentDome,
      selected: () => this.atlas.selectedId,
      freshlyOpened: () => this.atlas.freshlyOpenedIds,
      switchDome: (id) => this.atlas.switchDome(id),
      select: (id) => this.atlas.selectStage(id),
      play: () => this.atlas.playSelected(),
      close: () => this.atlas.hide(),
      openHub: (tab) => {
        this.atlas.hide();
        if (tab === "loadout" || this.featureOpen(tab)) this.tab = tab;
        this.refresh();
      },
      hubUnlocked: (tab) => tab === "loadout" || this.featureOpen(tab),
    };
    registerCampaign(this.campaignBridge);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      if (this.campaignBridge) unregisterCampaign(this.campaignBridge);
      this.campaignBridge = null;
    });
  }

  private makeTabLock(rect: UiRect): { icon: Phaser.GameObjects.Image; caption: Phaser.GameObjects.Text } {
    const icon = this.add.image(rect.x + 22, rect.y + 28, "ui-lock").setDepth(7).setVisible(false);
    applySprite(icon, "ui-lock", 24);
    const caption = this.add
      .text(rect.x + rect.w / 2, rect.y + rect.h - 18, "", { font: FONT_BTN_SM, color: "#8a8490" })
      .setOrigin(0.5, 0.5)
      .setDepth(7)
      .setVisible(false);
    return { icon, caption };
  }

  private featureOpen(id: FeatureId): boolean {
    return isFeatureUnlocked(id, getProfile().highestDepthCleared);
  }

  private setHubLive(live: boolean): void {
    this.menuBtn.setEnabled(live);
    this.enterBtn.setEnabled(live);
    this.tabLoadoutBtn.setEnabled(live);
    this.tabStashBtn.setEnabled(live);
    this.tabForgeBtn.setEnabled(live);
    this.tabLatticeBtn.setEnabled(live);
  }

  private maybeShowUnlock(): void {
    const profile = getProfile();
    const next = pendingUnlocks(profile.highestDepthCleared, profile.seenUnlocks)[0];
    if (next) {
      this.setHubLive(false);
      this.unlocks.show(next);
    } else {
      this.setHubLive(true);
      this.tryOpenPendingAtlas();
    }
  }

  private tryOpenPendingAtlas(): void {
    const pending = this.pendingAtlas;
    if (!pending) return;
    this.pendingAtlas = null;
    this.atlas.show(pending.focus, pending.opened);
  }

  private syncTabLocks(): void {
    const map: Record<Exclude<Tab, "loadout">, FeatureId> = { stash: "stash", forge: "forge", lattice: "lattice" };
    for (const tab of ["stash", "forge", "lattice"] as const) {
      const open = this.featureOpen(map[tab]);
      const ui = this.tabLockUi[tab];
      ui.icon.setVisible(!open);
      ui.caption.setVisible(!open).setText(open ? "" : `Clear Depth ${featureUnlockDepth(map[tab])}`);
    }
  }

  private buildLoadout(): void {
    const children: Phaser.GameObjects.GameObject[] = [];
    const top = 16 + BTN_H + 16 + BTN_H + 20;

    const typeW = 240;
    let typeY = top;
    this.towerMarks = [];
    this.towerRects = {};
    const cardH = 60;
    for (const id of TOWER_IDS) {
      const def = TOWERS[id];
      const rect = { x: 24, y: typeY, w: typeW, h: cardH };
      this.towerRects[id] = rect;
      const box = this.add
        .rectangle(rect.x + typeW / 2, rect.y + cardH / 2, typeW, cardH, 0x161418, 1)
        .setStrokeStyle(2, Palette.stoneLight)
        .setInteractive({ useHandCursor: true });
      const icon = this.add.image(rect.x + 26, rect.y + cardH / 2, id);
      applySprite(icon, def.sprite, 28);
      if (id === "frost-obelisk") icon.setTint(0x88dcff);
      else if (id === "storm-pylon") icon.setTint(0xffe478);
      const name = this.add.text(rect.x + 48, rect.y + 10, def.name, { font: 'bold 16px Georgia, "Times New Roman", serif', color: "#e8e0d4" });
      const sub = this.add.text(rect.x + 48, rect.y + 34, `${def.role} · ${runeSlotCount(id)} runes`, {
        font: '12px Georgia, "Times New Roman", serif',
        color: "#9a92a4",
      });
      const mark = this.add
        .rectangle(rect.x + typeW / 2, rect.y + cardH / 2, typeW, cardH)
        .setStrokeStyle(3, Palette.gold)
        .setFillStyle(0, 0)
        .setVisible(id === this.selected);
      this.towerMarks.push(mark);
      box.on("pointerover", () => box.setStrokeStyle(2, Palette.gold));
      box.on("pointerout", () => box.setStrokeStyle(2, Palette.stoneLight));
      children.push(box, icon, name, sub, mark);
      typeY += cardH + 8;
    }

    typeY += 12;
    this.invRunesRect = { x: 24, y: typeY, w: typeW, h: BTN_H };
    this.runesBtn = this.add
      .rectangle(24 + typeW / 2, typeY + BTN_H / 2, typeW, BTN_H, 0x1a161c, 1)
      .setStrokeStyle(2, Palette.goldDim)
      .setInteractive({ useHandCursor: true });
    this.runesBtnLabel = this.add.text(24 + typeW / 2, typeY + BTN_H / 2, "RUNES", { font: FONT_BTN, color: "#e8e0d4" }).setOrigin(0.5);
    children.push(this.runesBtn, this.runesBtnLabel);
    typeY += BTN_H + 12;
    this.invRelicsRect = { x: 24, y: typeY, w: typeW, h: BTN_H };
    this.relicsBtn = this.add
      .rectangle(24 + typeW / 2, typeY + BTN_H / 2, typeW, BTN_H, 0x1a161c, 1)
      .setStrokeStyle(2, Palette.stoneLight)
      .setInteractive({ useHandCursor: true });
    this.relicsBtnLabel = this.add.text(24 + typeW / 2, typeY + BTN_H / 2, "RELICS", { font: FONT_BTN, color: "#e8e0d4" }).setOrigin(0.5);
    children.push(this.relicsBtn, this.relicsBtnLabel);
    this.invRunesMark = this.add
      .rectangle(this.invRunesRect.x + typeW / 2, this.invRunesRect.y + BTN_H / 2, typeW, BTN_H)
      .setStrokeStyle(3, Palette.gold)
      .setFillStyle(0, 0);
    this.invRelicsMark = this.add
      .rectangle(this.invRelicsRect.x + typeW / 2, this.invRelicsRect.y + BTN_H / 2, typeW, BTN_H)
      .setStrokeStyle(3, Palette.gold)
      .setFillStyle(0, 0)
      .setVisible(false);
    children.push(this.invRunesMark, this.invRelicsMark);

    const panelX = 24 + typeW + 20;
    const panelW = GAME_WIDTH - panelX - 24;
    const panelH = GAME_HEIGHT - top - 24;
    const panel = this.add
      .rectangle(panelX, top, panelW, panelH, Palette.panel, 0.96)
      .setStrokeStyle(2, Palette.panelEdge)
      .setOrigin(0, 0);
    children.push(panel);

    this.sigilLabel = this.add.text(panelX + 20, top + 16, "", { font: FONT_HUD, color: "#e8c547" });
    children.push(this.sigilLabel);

    this.statsText = this.add.text(panelX + 20, top + 48, "", {
      font: FONT_BTN_SM,
      color: "#e8e0d4",
      lineSpacing: 4,
    });
    children.push(this.statsText);
    this.loadoutLockHint = this.add.text(panelX + 20, top + 96, "", {
      font: FONT_BODY,
      color: "#c9a227",
      wordWrap: { width: panelW - 40 },
      lineSpacing: 4,
    });
    children.push(this.loadoutLockHint);

    const runeY = top + 88;
    this.runeHeading = this.add.text(panelX + 20, runeY, "Rune sockets", { font: FONT_BTN_SM, color: "#8a8490" });
    children.push(this.runeHeading);
    this.runeViews = [];
    const slotH = BTN_H;
    const runeSlotW = (panelW - 40 - 24) / 3;
    for (let i = 0; i < 4; i++) {
      const x = panelX + 20 + i * (runeSlotW + 12);
      const y = runeY + 24;
      const view = this.makeSlot(x, y, runeSlotW, slotH);
      this.runeViews.push(view);
      children.push(view.box, view.chip, view.label);
    }

    const relicY = runeY + 24 + slotH + 12;
    this.relicHeading = this.add.text(panelX + 20, relicY, "Relic slots", { font: FONT_BTN_SM, color: "#8a8490" });
    children.push(this.relicHeading);
    this.relicViews = [];
    const rowInner = panelW - 40;
    const rowGap = 12;
    const relicRowW = (rowInner - rowGap * 2) / 3;
    for (let i = 0; i < 2; i++) {
      const x = panelX + 20 + i * (relicRowW + rowGap);
      const y = relicY + 24;
      const view = this.makeSlot(x, y, relicRowW, slotH);
      this.relicViews.push(view);
      children.push(view.box, view.chip, view.label);
    }

    const unW = relicRowW;
    const unX = panelX + 20 + 2 * (relicRowW + rowGap);
    const unY = relicY + 24;
    this.unsocketRect = { x: unX, y: unY, w: unW, h: BTN_H };
    this.unsocketBtn = this.add
      .rectangle(unX + unW / 2, unY + BTN_H / 2, unW, BTN_H, 0x2a1818, 1)
      .setStrokeStyle(2, Palette.danger)
      .setInteractive({ useHandCursor: true });
    this.unsocketLabel = this.add
      .text(unX + unW / 2, unY + BTN_H / 2, "UNSOCKET", { font: FONT_BTN, color: "#e8e0d4" })
      .setOrigin(0.5);
    children.push(this.unsocketBtn, this.unsocketLabel);

    const invY = unY + BTN_H + 14;
    this.invHeading = this.add.text(panelX + 20, invY, "Rune inventory", { font: FONT_BTN_SM, color: "#8a8490" });
    children.push(this.invHeading);
    this.hint = this.add.text(panelX + 220, invY, "Tap a rune, then a socket", { font: FONT_BODY, color: "#c9a227" });
    children.push(this.hint);

    this.invViews = [];
    const invW = (panelW - 40 - 24) / 3;
    const invTop = invY + 24;
    for (let i = 0; i < 6; i++) {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const x = panelX + 20 + col * (invW + 12);
      const y = invTop + row * (BTN_H + 8);
      const view = this.makeSlot(x, y, invW, BTN_H);
      this.invViews.push(view);
      children.push(view.box, view.chip, view.label);
    }

    this.loadoutRoot = this.add.container(0, 0, children);
  }

  private makeSlot(x: number, y: number, w: number, h: number): SlotView {
    const box = this.add
      .rectangle(x, y, w, h, 0x1a161c, 1)
      .setStrokeStyle(2, Palette.stoneLight)
      .setOrigin(0, 0)
      .setInteractive({ useHandCursor: true });
    const chip = addIcon(this, x + 18, y + h / 2, "gem-chip", 16).setVisible(false);
    const label = this.add.text(x + 34, y + h / 2 - 16, "", {
      font: FONT_BTN_SM,
      color: "#e8e0d4",
      wordWrap: { width: w - 44 },
    });
    box.on("pointerover", () => {
      if (box.visible) box.setStrokeStyle(2, Palette.gold);
    });
    box.on("pointerout", () => box.setStrokeStyle(2, Palette.stoneLight));
    return { box, chip, label, rect: { x, y, w, h } };
  }

  private handleTap(x: number, y: number): void {
    if (this.help.visible) {
      this.help.handleTap(x, y);
      return;
    }
    if (this.unlocks.visible) {
      this.unlocks.handleTap(x, y);
      return;
    }
    if (this.atlas.visible) {
      this.atlas.handleTap(x, y);
      return;
    }
    if (this.tab === "forge") {
      this.forge.handleTap(x, y);
      return;
    }
    if (this.tab === "stash") {
      this.stash.handleTap(x, y);
      return;
    }
    if (this.tab !== "loadout") return;

    for (const id of TOWER_IDS) {
      const rect = this.towerRects[id];
      if (rect && containsRect(rect, x, y)) {
        this.selected = id;
        this.selectedSlot = null;
        this.selectedUid = null;
        this.refresh();
        return;
      }
    }

    if (containsRect(this.invRunesRect, x, y)) {
      if (this.featureOpen("runes")) {
        this.invMode = "rune";
        this.selectedUid = null;
        this.refresh();
      }
      return;
    }
    if (containsRect(this.invRelicsRect, x, y)) {
      if (this.featureOpen("relics")) {
        this.invMode = "relic";
        this.selectedUid = null;
        this.refresh();
      }
      return;
    }

    const loadout = getProfile().loadouts[this.selected];
    if (loadout) {
      for (let i = 0; i < loadout.runes.length; i++) {
        const view = this.runeViews[i];
        if (view && view.box.visible && containsRect(view.rect, x, y)) {
          this.onRuneSlot(i);
          return;
        }
      }
      for (let i = 0; i < loadout.relics.length; i++) {
        const view = this.relicViews[i];
        if (view && view.box.visible && containsRect(view.rect, x, y)) {
          this.onRelicSlot(i);
          return;
        }
      }
    }

    if (containsRect(this.unsocketRect, x, y)) {
      if (this.selectedSlot !== null) {
        if (this.selectedKind === "relic") unsocketRelic(this.selected, this.selectedSlot);
        else unsocketRune(this.selected, this.selectedSlot);
      }
      this.selectedUid = null;
      this.selectedSlot = null;
      this.refresh();
      return;
    }

    if (this.invMode === "rune") {
      const inv = getProfile().runeInventory;
      for (let i = 0; i < this.invViews.length; i++) {
        const view = this.invViews[i];
        const gem = inv[i];
        if (view && gem && view.box.visible && containsRect(view.rect, x, y)) {
          this.selectedUid = gem.uid;
          this.selectedKind = "rune";
          this.selectedSlot = null;
          this.refresh();
          return;
        }
      }
    } else {
      const inv = getProfile().relicInventory;
      for (let i = 0; i < this.invViews.length; i++) {
        const view = this.invViews[i];
        const relic = inv[i];
        if (view && relic && view.box.visible && containsRect(view.rect, x, y)) {
          this.selectedUid = relic.uid;
          this.selectedKind = "relic";
          this.selectedSlot = null;
          this.refresh();
          return;
        }
      }
    }
  }

  private onRuneSlot(slot: number): void {
    if (this.selectedUid && this.selectedKind === "rune") {
      socketRune(this.selected, slot, this.selectedUid);
      this.selectedUid = null;
      this.selectedSlot = null;
      this.refresh();
      return;
    }
    this.selectedKind = "rune";
    this.selectedSlot = slot;
    this.refresh();
  }

  private onRelicSlot(slot: number): void {
    if (this.selectedUid && this.selectedKind === "relic") {
      socketRelic(this.selected, slot, this.selectedUid);
      this.selectedUid = null;
      this.selectedSlot = null;
      this.refresh();
      return;
    }
    this.selectedKind = "relic";
    this.selectedSlot = slot;
    this.refresh();
  }

  private refresh(): void {
    const onLoadout = this.tab === "loadout";
    const onStash = this.tab === "stash";
    const onForge = this.tab === "forge";
    const onLattice = this.tab === "lattice";
    this.loadoutRoot.setVisible(onLoadout);
    this.stash.root.setVisible(onStash);
    this.forge.root.setVisible(onForge);
    this.lattice.root.setVisible(onLattice);
    this.tabMarks?.loadout.setVisible(onLoadout);
    this.tabMarks?.stash.setVisible(onStash);
    this.tabMarks?.forge.setVisible(onForge);
    this.tabMarks?.lattice.setVisible(onLattice);
    this.syncTabLocks();
    if (onForge) this.forge.refresh();
    if (onStash) this.stash.refresh();
    if (onLattice) this.lattice.refresh();
    if (!onLoadout) return;

    const runesOn = this.featureOpen("runes");
    const relicsOn = this.featureOpen("relics");
    if (!runesOn && this.invMode === "rune") this.invMode = relicsOn ? "relic" : "rune";
    if (!relicsOn && this.invMode === "relic") this.invMode = "rune";

    const def = TOWERS[this.selected];
    const profile = getProfile();
    const loadout = profile.loadouts[this.selected];
    const previewSigil = makeGem("sigil", def.starterSigil);
    const resolved = resolveLoadout(def, previewSigil, loadout?.runes ?? [], loadout?.relics ?? [], latticeForTags(SIGILS[def.starterSigil].tags));

    this.sigilLabel.setText(`${def.name}  ·  default Sigil  ${SIGILS[def.starterSigil].name}`);
    this.statsText.setText(formatPreview(resolved));

    this.runeHeading.setVisible(runesOn);
    this.relicHeading.setVisible(relicsOn);
    this.invHeading.setVisible(runesOn || relicsOn);
    this.runesBtn.setVisible(runesOn);
    this.runesBtnLabel.setVisible(runesOn);
    this.relicsBtn.setVisible(relicsOn);
    this.relicsBtnLabel.setVisible(relicsOn);
    this.invRunesMark.setVisible(runesOn && this.invMode === "rune");
    this.invRelicsMark.setVisible(relicsOn && this.invMode === "relic");
    this.unsocketBtn.setVisible(runesOn || relicsOn);
    this.unsocketLabel.setVisible(runesOn || relicsOn);
    if (!runesOn && !relicsOn) {
      this.loadoutLockHint
        .setVisible(true)
        .setPosition(this.runeHeading.x, this.runeHeading.y)
        .setText("Clear Depth 1 to unlock Runes. Relics and the Stash open after Depth 2.");
    } else if (!relicsOn) {
      this.loadoutLockHint
        .setVisible(true)
        .setPosition(this.relicHeading.x, this.relicHeading.y)
        .setText("Clear Depth 2 to unlock Relics and the Stash.");
    } else {
      this.loadoutLockHint.setVisible(false);
    }

    for (let i = 0; i < TOWER_IDS.length; i++) {
      const mark = this.towerMarks[i];
      if (mark) mark.setVisible(TOWER_IDS[i] === this.selected);
    }

    const runeCount = loadout?.runes.length ?? 0;
    const sigilTags = SIGILS[def.starterSigil].tags;
    for (let i = 0; i < this.runeViews.length; i++) {
      const view = this.runeViews[i];
      if (!view) continue;
      if (!runesOn) {
        view.box.setVisible(false);
        view.chip.setVisible(false);
        view.label.setVisible(false);
        continue;
      }
      const used = i < runeCount;
      view.box.setVisible(used);
      if (!used) {
        view.chip.setVisible(false);
        view.label.setVisible(false);
        continue;
      }
      const gem = loadout?.runes[i] ?? null;
      const selected = this.selectedSlot === i;
      view.box.setStrokeStyle(selected ? 3 : 2, selected ? Palette.gold : Palette.stoneLight);
      if (!gem) {
        view.chip.setVisible(false);
        view.label.setVisible(true).setColor("#8a8490").setText("Empty socket");
        continue;
      }
      const tags = isRuneId(gem.defId) ? RUNES[gem.defId].tags : [];
      const ok = runeMatchesSigil(sigilTags, tags);
      view.chip.setVisible(true);
      setIcon(view.chip, gemIcon(gem), gemColor(gem), 16);
      view.label
        .setVisible(true)
        .setColor(ok ? "#e8e0d4" : "#8a8490")
        .setText(`${gemName(gem)}\nRune  L${gem.level}${ok ? "" : "  off"}`);
    }

    for (let i = 0; i < this.relicViews.length; i++) {
      const view = this.relicViews[i];
      if (!view) continue;
      if (!relicsOn) {
        view.box.setVisible(false);
        view.chip.setVisible(false);
        view.label.setVisible(false);
        continue;
      }
      const relic = loadout?.relics[i] ?? null;
      const selected = this.selectedKind === "relic" && this.selectedSlot === i;
      view.box.setVisible(true).setStrokeStyle(selected ? 3 : 2, selected ? Palette.gold : Palette.stoneLight);
      if (!relic) {
        view.chip.setVisible(false);
        view.label.setVisible(true).setColor("#8a8490").setText("Empty relic slot");
        continue;
      }
      view.chip.setVisible(true);
      setIcon(view.chip, itemIcon(relic), itemColor(relic), 16);
      view.label
        .setVisible(true)
        .setColor("#e8e0d4")
        .setText(`${relicDisplayName(relic)}\n${relicRarityLabel(relic.rarity)}`);
    }

    const filled =
      this.selectedSlot !== null &&
      (this.selectedKind === "rune" ? !!loadout?.runes[this.selectedSlot] : !!loadout?.relics[this.selectedSlot]);
    this.unsocketBtn.setFillStyle(filled ? 0x3a1a1a : 0x1a1414);
    this.unsocketBtn.setStrokeStyle(2, filled ? Palette.danger : Palette.stone);
    this.unsocketLabel.setColor(filled ? "#e8e0d4" : "#8a8490");

    if (!(runesOn || relicsOn)) {
      for (const view of this.invViews) {
        view.box.setVisible(false);
        view.chip.setVisible(false);
        view.label.setVisible(false);
      }
      this.hint.setVisible(false);
      return;
    }
    this.hint.setVisible(true);
    this.invHeading.setText(this.invMode === "rune" ? "Rune inventory" : "Relic inventory");

    if (this.invMode === "rune") {
      const inv = profile.runeInventory;
      for (let i = 0; i < this.invViews.length; i++) {
        const view = this.invViews[i];
        const gem = inv[i];
        if (!view) continue;
        if (!gem) {
          view.box.setVisible(false);
          view.chip.setVisible(false);
          view.label.setVisible(false);
          continue;
        }
        const selected = this.selectedUid === gem.uid;
        view.box.setVisible(true).setStrokeStyle(selected ? 3 : 2, selected ? Palette.gold : Palette.stoneLight);
        view.chip.setVisible(true);
      setIcon(view.chip, gemIcon(gem), gemColor(gem), 16);
        view.label.setVisible(true).setColor("#e8e0d4").setText(`${gemName(gem)}\nRune  L${gem.level}  ${gem.xp} xp`);
      }
      this.hint.setText(this.selectedUid && this.selectedKind === "rune" ? "Tap a socket to link this rune" : "Tap a rune, then a socket");
    } else {
      const inv = profile.relicInventory;
      for (let i = 0; i < this.invViews.length; i++) {
        const view = this.invViews[i];
        const relic = inv[i];
        if (!view) continue;
        if (!relic) {
          view.box.setVisible(false);
          view.chip.setVisible(false);
          view.label.setVisible(false);
          continue;
        }
        const selected = this.selectedUid === relic.uid;
        view.box.setVisible(true).setStrokeStyle(selected ? 3 : 2, selected ? Palette.gold : Palette.stoneLight);
        view.chip.setVisible(true);
      setIcon(view.chip, itemIcon(relic), itemColor(relic), 16);
        view.label.setVisible(true).setColor("#e8e0d4").setText(`${relicDisplayName(relic)}\n${relicRarityLabel(relic.rarity)}`);
      }
      this.hint.setText(
        this.selectedUid && this.selectedKind === "relic"
          ? "Tap a relic slot to equip"
          : inv.length === 0
            ? "Relics drop in a Breach"
            : "Tap a relic, then a slot",
      );
    }
  }

  getSnapshot(): HubSnapshot {
    const profile = getProfile();
    const loadout = profile.loadouts[this.selected];
    const def = TOWERS[this.selected];
    const preview = resolveLoadout(def, makeGem("sigil", def.starterSigil), loadout?.runes ?? [], loadout?.relics ?? [], latticeForTags(SIGILS[def.starterSigil].tags));
    return {
      ready: true,
      scene: "bastion",
      tab: this.tab,
      selected: this.selected,
      helpVisible: this.help.visible,
      runeInventory: profile.runeInventory.map((g) => ({
        uid: g.uid,
        defId: g.defId,
        kind: g.kind,
        level: g.level,
        xp: g.xp,
      })),
      loadoutRunes: (loadout?.runes ?? []).map((g) =>
        g ? { uid: g.uid, defId: g.defId, kind: g.kind, level: g.level, xp: g.xp } : null,
      ),
      loadoutRelics: (loadout?.relics ?? []).map((r) => (r ? { uid: r.uid, defId: r.defId, rarity: r.rarity } : null)),
      relicInventory: profile.relicInventory.map((r) => ({ uid: r.uid, defId: r.defId, rarity: r.rarity })),
      invMode: this.invMode,
      preview,
    };
  }

  getUiRects(): UiRects {
    const profile = getProfile();
    const loadout = profile.loadouts[this.selected];
    const runeRects: UiRect[] = [];
    const count = loadout?.runes.length ?? 0;
    for (let i = 0; i < count; i++) {
      const v = this.runeViews[i];
      if (v) runeRects.push(v.rect);
    }
    const invRects: UiRect[] = [];
    if (this.invMode === "rune") {
      for (let i = 0; i < this.invViews.length; i++) {
        const v = this.invViews[i];
        const gem = profile.runeInventory[i];
        if (v && gem) invRects.push(v.rect);
      }
    } else {
      for (let i = 0; i < this.invViews.length; i++) {
        const v = this.invViews[i];
        const relic = profile.relicInventory[i];
        if (v && relic) invRects.push(v.rect);
      }
    }
    const relicRects: UiRect[] = this.relicViews.map((v) => v.rect);
    return {
      game: { w: GAME_WIDTH, h: GAME_HEIGHT },
      scene: "bastion",
      helpVisible: this.help.visible,
      helpDismiss: this.help.dismissRect(),
      menuButton: this.menuRect,
      unlockOk: this.unlocks.visible ? this.unlocks.okRect : null,
      enterBreach: this.enterRect,
      tabLoadout: this.tabLoadoutRect,
      tabStash: this.tabStashRect,
      tabForge: this.tabForgeRect,
      tabLattice: this.tabLatticeRect,
      atlas: this.atlas.visible
        ? {
            domes: this.atlas.domeRects,
            nodes: this.atlas.nodeRects,
            enter: this.atlas.enterRect,
            close: this.atlas.closeRect,
            selected: this.atlas.selectedId,
            dome: this.atlas.currentDome,
            newlyOpened: this.atlas.freshlyOpenedIds,
          }
        : null,
      latticeNodes: this.lattice.nodeRects(),
      latticeView: this.lattice.viewRect,
      forgeRelics: this.forge.root.visible ? this.forge.relicRects() : [],
      forgeCurrencies: this.forge.root.visible ? this.forge.currencyRects() : [],
      forgeApply: this.forge.applyRect,
      unsocket: this.unsocketRect,
      towers: this.towerRects,
      runeSockets: runeRects,
      relics: relicRects,
      inventory: invRects,
      invTabRunes: this.invRunesRect,
      invTabRelics: this.invRelicsRect,
      startWave: { x: 0, y: 0, w: 0, h: 0 },
      inscribe: { x: 0, y: 0, w: 0, h: 0 },
      panel: null,
      returnToBastion: null,
    };
  }

  private exposeDebug(): void {
    window.__towerForge = {
      ready: true,
      scene: "bastion",
      placeTower: () => false,
      startWave: () => false,
      getState: () => this.getSnapshot(),
      firstBuildableNearPath: () => ({ col: 3, row: 5 }),
      stress: () => ({ spawned: 0, fps: 0 }),
      enemyPositions: () => [],
      openPanel: () => false,
      closePanel: () => undefined,
      dismissHelp: () => this.help.dismiss(),
      hoveredUiLabels,
      getUiRects: () => this.getUiRects(),
      socketByDef: () => false,
      giveRelic: (defId?: string, rarity: RelicRarity = "magic") => {
        const relic = makeRelic((defId as "ember-core") || "ember-core", rarity, 6);
        getProfile().relicInventory.push(relic);
        persistProfile();
        this.refresh();
        return relic;
      },
      giveRune: (id?: string) => {
        const defId = id && isRuneId(id) ? id : "split-volley";
        const rune = makeGem("rune", defId);
        getProfile().runeInventory.push(rune);
        persistProfile();
        this.refresh();
        return rune;
      },
      giveCurrency: (id: string, qty = 1) => {
        const profile = getProfile();
        if (id in profile.currency) profile.currency[id as keyof typeof profile.currency] += qty;
        persistProfile();
        this.refresh();
      },
      givePoints: (n = 1) => {
        getProfile().unspentPoints += n;
        persistProfile();
        this.refresh();
      },
      allocateNode: (id: string) => {
        const result = tryAllocate(id);
        this.refresh();
        return result;
      },
      getProfile: () => getProfile(),
      forceOutcome: () => undefined,
      resetProfile: () => {
        resetProfile();
        this.tab = "loadout";
        this.refresh();
      },
      setHighestDepthCleared: (depth: number) => {
        setHighestDepthCleared(depth);
        this.refresh();
        if (this.atlas.visible) this.atlas.show();
        this.maybeShowUnlock();
      },
      openAtlas: (focus?: string, newlyOpened?: string[]) => this.atlas.show(focus, newlyOpened),
      previewDepth: (depth: number) => depthPreview(depth),
      enterAtlasNode: (id: string) => {
        if (!isStageId(id)) return false;
        const stage = getStage(id);
        persistProfile();
        startScene(this, "game", { depth: stage.depth, stageId: stage.id });
        return true;
      },
      switchDome: (domeId: string) => {
        if ((DOME_IDS as readonly string[]).includes(domeId)) {
          this.atlas.switchDome(domeId as DomeId);
        }
      },
      unlockAllDomes: () => {
        unlockAllCampaignStages();
        this.refresh();
        if (this.atlas.visible) this.atlas.show();
      },
      clearSeenUnlocks: () => {
        getProfile().seenUnlocks = [];
        persistProfile();
        this.refresh();
        this.maybeShowUnlock();
      },
    };
  }
}

function formatPreview(r: ResolvedAttack): string {
  const dmg = Math.round(r.damage * 10) / 10;
  const rate = Math.round(r.attackRate * 100) / 100;
  const gold = r.goldMult !== 1 ? `    Gold ×${Math.round(r.goldMult * 100) / 100}` : "";
  return `Damage ${dmg}    Rate ${rate}/s    Range ${r.range}    Projectiles ${r.projectileCount}    Chain ${r.chainCount}    Pierce ${r.pierceCount}${gold}`;
}

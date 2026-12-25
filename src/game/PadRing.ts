import Phaser from "phaser";
import type { TowerPadDef } from "../data/domes";
import { GAME_WIDTH, MAP_ROWS, TILE_SIZE } from "../data/map";
import {
  MAX_TOWER_TIER,
  sellRefund,
  TARGET_PRIORITY_LABEL,
  TOWER_IDS,
  TOWERS,
  upgradeCost,
  type TowerId,
} from "../data/towers";
import { Palette } from "../palette";
import { gemName } from "./gems";
import { applySprite } from "./sprites";
import type { PlacedTower } from "./towerState";
import { containsRect, FONT_BTN_SM, type UiRect } from "./ui";

const BOARD_H = MAP_ROWS * TILE_SIZE; // 672
const PAD_R = 22;
const BTN_W = 104;
const BTN_H = 62;

type PadVisual = {
  pad: TowerPadDef;
  gfx: Phaser.GameObjects.Graphics;
  hoverRing: Phaser.GameObjects.Arc;
};

type RingBtn = {
  key: string;
  rect: UiRect;
  box: Phaser.GameObjects.Rectangle;
  icon: Phaser.GameObjects.Image | null;
  title: Phaser.GameObjects.Text;
  sub: Phaser.GameObjects.Text;
  enabled: boolean;
};

export type PadRingHandlers = {
  getGold: () => number;
  towerOnPad: (padId: string) => PlacedTower | undefined;
  onBuild: (pad: TowerPadDef, towerId: TowerId) => boolean;
  onUpgrade: (tower: PlacedTower) => boolean;
  onOpenSigil: (tower: PlacedTower) => void;
  onCycleTarget: (tower: PlacedTower) => void;
  onSell: (tower: PlacedTower) => void;
};

/**
 * Renders curated stone/rune tower pads and manages the Kingdom Rush-style
 * radial build ring (empty pad) and radial action ring (built tower).
 */
export class PadRing {
  private readonly pads: PadVisual[] = [];
  private readonly rangeGfx: Phaser.GameObjects.Graphics;
  private readonly ringGfx: Phaser.GameObjects.Graphics;
  private readonly root: Phaser.GameObjects.Container;
  private readonly headerBg: Phaser.GameObjects.Rectangle;
  private readonly headerText: Phaser.GameObjects.Text;
  private readonly buttons: RingBtn[] = [];

  private mode: "closed" | "build" | "inspect" = "closed";
  private activePad: TowerPadDef | null = null;
  private activeTower: PlacedTower | null = null;
  private hoveredPadId: string | null = null;
  private hoveredKey: string | null = null;
  private pulsePads = false;
  private snapPadId: string | null = null;
  private selectedPadId: string | null = null;
  private pulseRing: Phaser.GameObjects.Graphics;

  constructor(
    private readonly scene: Phaser.Scene,
    stagePads: readonly TowerPadDef[],
    private readonly handlers: PadRingHandlers,
  ) {
    for (const pad of stagePads) {
      const gfx = scene.add.graphics().setDepth(2);
      const hoverRing = scene.add
        .circle(pad.x, pad.y, PAD_R + 4, 0, 0)
        .setStrokeStyle(2.5, Palette.goldBright, 0.95)
        .setDepth(3)
        .setVisible(false);
      this.pads.push({ pad, gfx, hoverRing });
      this.drawPadPlinth(gfx, pad.x, pad.y, false);
    }

    this.rangeGfx = scene.add.graphics().setDepth(24).setVisible(false);
    this.pulseRing = scene.add.graphics().setDepth(3);
    this.ringGfx = scene.add.graphics().setDepth(30);
    this.headerBg = scene.add
      .rectangle(0, 0, 260, 28, 0x100d14, 0.94)
      .setStrokeStyle(1.5, Palette.goldDim)
      .setVisible(false);
    this.headerText = scene.add
      .text(0, 0, "", { font: 'bold 13px Georgia, "Times New Roman", serif', color: "#f2d87a" })
      .setOrigin(0.5)
      .setVisible(false);

    this.root = scene.add.container(0, 0, [this.ringGfx, this.headerBg, this.headerText]).setDepth(32).setVisible(false);
  }

  get visible(): boolean {
    return this.mode !== "closed";
  }

  get currentPad(): TowerPadDef | null {
    return this.activePad;
  }

  get currentTower(): PlacedTower | null {
    return this.activeTower;
  }

  get allPads(): readonly TowerPadDef[] {
    return this.pads.map((p) => p.pad);
  }

  /** Return world rects of currently open radial buttons for playtest hooks. */
  getButtonRects(): Record<string, UiRect> {
    const out: Record<string, UiRect> = {};
    if (!this.visible) return out;
    for (const b of this.buttons) out[b.key] = b.rect;
    return out;
  }

  /** Pulse every empty pad (while dragging or while a dock card is tap-selected). */
  setBuildPulse(on: boolean): void {
    this.pulsePads = on;
    if (!on) this.pulseRing.clear();
  }

  setSnapPad(id: string | null): void {
    this.snapPadId = id;
  }

  setSelectedPad(id: string | null): void {
    this.selectedPadId = id;
  }

  showRange(x: number, y: number, range: number, color: number): void {
    this.drawRange(x, y, range, color);
  }

  hideRange(): void {
    this.rangeGfx.setVisible(false);
  }

  /** Called each frame: animated pulse rings on empty pads + snap lock ring. */
  tickPads(time: number): void {
    const g = this.pulseRing;
    g.clear();
    const pulse = 0.5 + 0.5 * Math.sin(time / 160);
    for (const pv of this.pads) {
      const occupied = !!this.handlers.towerOnPad(pv.pad.id);
      if (occupied) continue;
      const { x, y } = pv.pad;
      if (this.snapPadId === pv.pad.id) {
        g.lineStyle(4, 0x9dff7a, 0.95);
        g.strokeEllipse(x, y, PAD_R * 2.6, PAD_R * 1.8);
        g.lineStyle(2, Palette.goldBright, 0.9);
        g.strokeEllipse(x, y, PAD_R * 3.1, PAD_R * 2.2);
      } else if (this.pulsePads) {
        g.lineStyle(3, Palette.goldBright, 0.45 + 0.5 * pulse);
        g.strokeEllipse(x, y, PAD_R * (2.2 + 0.4 * pulse), PAD_R * (1.5 + 0.3 * pulse));
      }
    }
    if (this.selectedPadId) {
      for (const pv of this.pads) {
        if (pv.pad.id !== this.selectedPadId) continue;
        g.lineStyle(3, Palette.goldBright, 0.95);
        g.strokeEllipse(pv.pad.x, pv.pad.y, PAD_R * 2.5, PAD_R * 1.7);
      }
    }
  }

  padAt(x: number, y: number): TowerPadDef | null {
    const r2 = (PAD_R + 8) * (PAD_R + 8);
    let best: TowerPadDef | null = null;
    let bestD2 = r2;
    for (const pv of this.pads) {
      const dx = x - pv.pad.x;
      const dy = y - pv.pad.y;
      const d2 = dx * dx + dy * dy;
      if (d2 <= bestD2) {
        bestD2 = d2;
        best = pv.pad;
      }
    }
    return best;
  }

  refreshPadVisuals(): void {
    for (const pv of this.pads) {
      const occupied = !!this.handlers.towerOnPad(pv.pad.id);
      this.drawPadPlinth(pv.gfx, pv.pad.x, pv.pad.y, occupied);
      pv.hoverRing.setVisible(!occupied && this.hoveredPadId === pv.pad.id);
    }
    if (this.mode === "build" && this.activePad) {
      this.openBuild(this.activePad);
    } else if (this.mode === "inspect" && this.activeTower) {
      this.openInspect(this.activeTower);
    }
  }

  onPointerMove(x: number, y: number): void {
    if (this.visible) {
      let found: RingBtn | null = null;
      for (const b of this.buttons) {
        if (containsRect(b.rect, x, y)) {
          found = b;
          break;
        }
      }
      const nextKey = found?.key ?? null;
      if (nextKey !== this.hoveredKey) {
        this.hoveredKey = nextKey;
        this.paintHoverStates();
        if (this.mode === "build" && this.activePad) {
          if (found && (TOWER_IDS as readonly string[]).includes(found.key)) {
            const def = TOWERS[found.key as TowerId];
            this.drawRange(this.activePad.x, this.activePad.y, def.stats.range, def.accent);
          } else {
            this.rangeGfx.setVisible(false);
          }
        }
      }
      return;
    }

    const hit = this.padAt(x, y);
    const nextId = hit?.id ?? null;
    if (nextId !== this.hoveredPadId) {
      this.hoveredPadId = nextId;
      for (const pv of this.pads) {
        const occupied = !!this.handlers.towerOnPad(pv.pad.id);
        pv.hoverRing.setVisible(!occupied && pv.pad.id === nextId);
      }
    }
  }

  /** Handle a click while the ring is open. Returns true if consumed. */
  handleTap(x: number, y: number): boolean {
    if (!this.visible) return false;
    for (const b of this.buttons) {
      if (!containsRect(b.rect, x, y)) continue;
      if (!b.enabled) return true;
      if (this.mode === "build" && this.activePad) {
        const built = this.handlers.onBuild(this.activePad, b.key as TowerId);
        if (built) this.close();
        return true;
      }
      if (this.mode === "inspect" && this.activeTower) {
        const tower = this.activeTower;
        if (b.key === "upgrade") {
          this.handlers.onUpgrade(tower);
          this.openInspect(tower);
        } else if (b.key === "sigil") {
          this.close();
          this.handlers.onOpenSigil(tower);
        } else if (b.key === "target") {
          this.handlers.onCycleTarget(tower);
          this.openInspect(tower);
        } else if (b.key === "sell") {
          this.close();
          this.handlers.onSell(tower);
        }
        return true;
      }
    }
    this.close();
    return true;
  }

  openBuild(pad: TowerPadDef): void {
    this.clearButtons();
    this.mode = "build";
    this.activePad = pad;
    this.activeTower = null;
    this.hoveredKey = null;

    const anchor = this.clampedAnchor(pad.x, pad.y);
    const gold = this.handlers.getGold();

    this.ringGfx.clear();
    this.ringGfx.lineStyle(2.5, Palette.gold, 0.75);
    this.ringGfx.strokeCircle(pad.x, pad.y, 44);
    this.ringGfx.lineStyle(1.5, Palette.goldDim, 0.45);
    this.ringGfx.strokeCircle(anchor.x, anchor.y, 64);

    const offsets = [
      { dx: -78, dy: -46 },
      { dx: 78, dy: -46 },
      { dx: -78, dy: 46 },
      { dx: 78, dy: 46 },
    ];

    for (let i = 0; i < TOWER_IDS.length; i++) {
      const id = TOWER_IDS[i]!;
      const def = TOWERS[id];
      const off = offsets[i]!;
      const bx = Math.round(anchor.x + off.dx - BTN_W / 2);
      const by = Math.round(anchor.y + off.dy - BTN_H / 2);
      const canAfford = gold >= def.cost;
      this.addRingButton({
        key: id,
        x: bx,
        y: by,
        w: BTN_W,
        h: BTN_H,
        title: `${def.shortName} ${def.cost}g`,
        sub: def.role,
        spriteKey: def.sprite,
        accent: def.accent,
        enabled: canAfford,
      });
    }

    this.headerBg.setVisible(true).setPosition(anchor.x, Math.max(60, anchor.y - 94)).setSize(196, 24);
    this.headerText.setVisible(true).setPosition(anchor.x, Math.max(60, anchor.y - 94)).setText("Choose Tower Frame");
    this.rangeGfx.setVisible(false);
    this.root.setVisible(true);
  }

  openInspect(tower: PlacedTower): void {
    this.clearButtons();
    this.mode = "inspect";
    this.activeTower = tower;
    this.activePad = null;
    this.hoveredKey = null;

    const def = TOWERS[tower.id];
    const anchor = this.clampedAnchor(tower.x, tower.y);
    const gold = this.handlers.getGold();
    const upgCost = upgradeCost(def, tower.tier);
    const canUpgrade = tower.tier < MAX_TOWER_TIER && gold >= upgCost;
    const refund = sellRefund(tower.investedGold);

    this.ringGfx.clear();
    this.ringGfx.lineStyle(2.5, Palette.goldBright, 0.85);
    this.ringGfx.strokeCircle(tower.x, tower.y, 38);

    const offsets = [
      { dx: -78, dy: -46 },
      { dx: 78, dy: -46 },
      { dx: -78, dy: 46 },
      { dx: 78, dy: 46 },
    ];

    this.addRingButton({
      key: "upgrade",
      x: Math.round(anchor.x + offsets[0]!.dx - BTN_W / 2),
      y: Math.round(anchor.y + offsets[0]!.dy - BTN_H / 2),
      w: BTN_W,
      h: BTN_H,
      title: tower.tier >= MAX_TOWER_TIER ? "MAX TIER" : `UPG T${tower.tier + 1}`,
      sub: tower.tier >= MAX_TOWER_TIER ? "Tier 3" : `${upgCost}g`,
      spriteKey: null,
      accent: Palette.gold,
      enabled: canUpgrade,
    });

    this.addRingButton({
      key: "sigil",
      x: Math.round(anchor.x + offsets[1]!.dx - BTN_W / 2),
      y: Math.round(anchor.y + offsets[1]!.dy - BTN_H / 2),
      w: BTN_W,
      h: BTN_H,
      title: "SIGIL",
      sub: "Swap Gem",
      spriteKey: null,
      accent: Palette.coldBright,
      enabled: true,
    });

    this.addRingButton({
      key: "target",
      x: Math.round(anchor.x + offsets[2]!.dx - BTN_W / 2),
      y: Math.round(anchor.y + offsets[2]!.dy - BTN_H / 2),
      w: BTN_W,
      h: BTN_H,
      title: "TARGET",
      sub: TARGET_PRIORITY_LABEL[tower.priority],
      spriteKey: null,
      accent: Palette.stoneLight,
      enabled: true,
    });

    this.addRingButton({
      key: "sell",
      x: Math.round(anchor.x + offsets[3]!.dx - BTN_W / 2),
      y: Math.round(anchor.y + offsets[3]!.dy - BTN_H / 2),
      w: BTN_W,
      h: BTN_H,
      title: "SELL",
      sub: `+${refund}g`,
      spriteKey: null,
      accent: Palette.danger,
      enabled: true,
    });

    const sigil = tower.sockets[0];
    const sigilLabel = sigil ? gemName(sigil) : "No Sigil";
    const dps = (tower.resolved.damage * tower.resolved.attackRate * Math.max(1, tower.resolved.projectileCount)).toFixed(1);
    const headerY = anchor.y > 140 ? anchor.y - 94 : anchor.y + 94;
    this.headerBg.setVisible(true).setPosition(anchor.x, headerY).setSize(286, 26);
    this.headerText
      .setVisible(true)
      .setPosition(anchor.x, headerY)
      .setText(`${def.name} T${tower.tier} · ${sigilLabel} · ${dps} DPS`);

    this.drawRange(tower.x, tower.y, tower.resolved.range, def.accent);
    this.root.setVisible(true);
  }

  close(): void {
    this.mode = "closed";
    this.activePad = null;
    this.activeTower = null;
    this.hoveredKey = null;
    this.clearButtons();
    this.rangeGfx.setVisible(false);
    this.headerBg.setVisible(false);
    this.headerText.setVisible(false);
    this.root.setVisible(false);
  }

  private clampedAnchor(x: number, y: number): { x: number; y: number } {
    const padX = 142;
    const padTop = 122;
    const padBottom = 104;
    return {
      x: Math.max(padX, Math.min(GAME_WIDTH - padX, x)),
      y: Math.max(padTop, Math.min(BOARD_H - padBottom, y)),
    };
  }

  private drawRange(x: number, y: number, range: number, color: number): void {
    this.rangeGfx.clear();
    this.rangeGfx.fillStyle(color, 0.11);
    this.rangeGfx.fillCircle(x, y, range);
    this.rangeGfx.lineStyle(2, color, 0.72);
    this.rangeGfx.strokeCircle(x, y, range);
    this.rangeGfx.setVisible(true);
  }

  private addRingButton(opts: {
    key: string;
    x: number;
    y: number;
    w: number;
    h: number;
    title: string;
    sub: string;
    spriteKey: string | null;
    accent: number;
    enabled: boolean;
  }): void {
    const rect: UiRect = { x: opts.x, y: opts.y, w: opts.w, h: opts.h };
    const cx = opts.x + opts.w / 2;
    const cy = opts.y + opts.h / 2;
    const fill = opts.enabled ? 0x1a1520 : 0x121016;
    const stroke = opts.enabled ? opts.accent : Palette.stone;
    const box = this.scene.add
      .rectangle(cx, cy, opts.w, opts.h, fill, 0.96)
      .setStrokeStyle(2, stroke);

    let icon: Phaser.GameObjects.Image | null = null;
    if (opts.spriteKey) {
      icon = this.scene.add.image(opts.x + 18, cy, opts.spriteKey);
      applySprite(icon, opts.spriteKey, 24);
      if (!opts.enabled) icon.setAlpha(0.45);
    }

    const tx = icon ? opts.x + 34 : cx;
    const originX = icon ? 0 : 0.5;
    const title = this.scene.add
      .text(tx, cy - 10, opts.title, {
        font: 'bold 13px Georgia, "Times New Roman", serif',
        color: opts.enabled ? "#f4e6c0" : "#6c6674",
      })
      .setOrigin(originX, 0.5);
    const sub = this.scene.add
      .text(tx, cy + 10, opts.sub, {
        font: FONT_BTN_SM,
        color: opts.enabled ? "#c9b68e" : "#5a5462",
      })
      .setOrigin(originX, 0.5)
      .setFontSize(12);

    this.root.add(box);
    if (icon) this.root.add(icon);
    this.root.add([title, sub]);
    this.buttons.push({ key: opts.key, rect, box, icon, title, sub, enabled: opts.enabled });
  }

  private paintHoverStates(): void {
    for (const b of this.buttons) {
      const hov = b.key === this.hoveredKey && b.enabled;
      b.box.setFillStyle(hov ? 0x302418 : b.enabled ? 0x1a1520 : 0x121016, 0.97);
      if (hov) b.box.setStrokeStyle(3, Palette.goldBright);
      else b.box.setStrokeStyle(2, b.enabled ? Palette.goldDim : Palette.stone);
    }
  }

  private clearButtons(): void {
    for (const b of this.buttons) {
      b.box.destroy();
      b.icon?.destroy();
      b.title.destroy();
      b.sub.destroy();
    }
    this.buttons.length = 0;
  }

  private drawPadPlinth(g: Phaser.GameObjects.Graphics, x: number, y: number, occupied: boolean): void {
    g.clear();
    // Drop shadow
    g.fillStyle(0x000000, 0.45);
    g.fillEllipse(x + 2, y + 7, PAD_R * 2.1, PAD_R * 1.3);

    // Carved stone base
    g.fillStyle(occupied ? 0x26202c : 0x3a343f, 1);
    g.fillEllipse(x, y + 2, PAD_R * 1.95, PAD_R * 1.25);
    g.lineStyle(2, 0x100c14, 1);
    g.strokeEllipse(x, y + 2, PAD_R * 1.95, PAD_R * 1.25);

    // Top stone face
    g.fillStyle(occupied ? 0x322a38 : 0x524a58, 1);
    g.fillEllipse(x, y - 1, PAD_R * 1.72, PAD_R * 1.05);
    g.lineStyle(1.5, occupied ? Palette.goldDim : Palette.gold, occupied ? 0.5 : 0.72);
    g.strokeEllipse(x, y - 1, PAD_R * 1.72, PAD_R * 1.05);

    if (!occupied) {
      // Engraved build rune cross/diamond so empty pads read instantly as buildable!
      g.lineStyle(1.6, Palette.goldBright, 0.75);
      g.lineBetween(x - 6, y - 1, x + 6, y - 1);
      g.lineBetween(x, y - 5, x, y + 3);
    }
  }
}

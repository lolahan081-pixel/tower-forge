import Phaser from "phaser";
import { GAME_HEIGHT, GAME_WIDTH, HUD_HEIGHT, MAP_ROWS, TILE_SIZE, type GridPos } from "../data/map";
import { Palette } from "../palette";
import { UiButton } from "./UiButton";
import { BTN_H, FONT_BODY, FONT_BTN, FONT_BTN_SM, FONT_HUD, type UiRect } from "./ui";

const HUD_Y = MAP_ROWS * TILE_SIZE; // 672
const TOP_H = 44;

export type HudArgs = {
  gold: number;
  lives: number;
  maxLives: number;
  stageTitle: string;
  depth: number;
  depthLabel: string;
  depthPips: string;
  wave: number;
  totalWaves: number;
  waveActive: boolean;
  canStart: boolean;
  earlyBonus: number;
  speedMult: number;
  paused: boolean;
  towers: number;
  enemiesAlive: number;
  outcome: "playing" | "won" | "lost";
  starsEarned: number;
  spoilsCount: number;
  hasNext: boolean;
};

export class Hud {
  private readonly goldText: Phaser.GameObjects.Text;
  private readonly livesText: Phaser.GameObjects.Text;
  private readonly waveText: Phaser.GameObjects.Text;
  private readonly stageText: Phaser.GameObjects.Text;
  private readonly statusText: Phaser.GameObjects.Text;

  private readonly menuBtn: UiButton;
  private readonly speedBtn: UiButton;
  private readonly pauseBtn: UiButton;
  private readonly startBtn: UiButton;

  private readonly overlay: Phaser.GameObjects.Rectangle;
  private readonly overlayCard: Phaser.GameObjects.Rectangle;
  private readonly overlayTitle: Phaser.GameObjects.Text;
  private readonly overlayStars: Phaser.GameObjects.Text;
  private readonly overlaySub: Phaser.GameObjects.Text;
  private readonly nextBtn: UiButton;
  private readonly campaignBtn: UiButton;
  private readonly bastionBtn: UiButton;

  readonly menuRect: UiRect;
  readonly speedRect: UiRect;
  readonly pauseRect: UiRect;
  readonly startRect: UiRect;
  readonly nextRect: UiRect;
  readonly campaignRect: UiRect;
  readonly returnRect: UiRect;
  readonly inscribeRect: UiRect = { x: 0, y: 0, w: 0, h: 0 };

  constructor(
    scene: Phaser.Scene,
    handlers: {
      onStartWave: () => void;
      onToggleSpeed: () => void;
      onTogglePause: () => void;
      onMenu: () => void;
      onNext: () => void;
      onCampaign: () => void;
      onReturnBastion: () => void;
    },
  ) {
    // Sleek Top HUD bar (44px tall, never blocks pads)
    const topBg = scene.add.graphics().setDepth(28).setVisible(false);
    topBg.fillStyle(0x0b090f, 0.9);
    topBg.fillRect(0, 0, GAME_WIDTH, TOP_H);
    topBg.lineStyle(1.5, Palette.goldDim, 0.75);
    topBg.lineBetween(0, TOP_H, GAME_WIDTH, TOP_H);

    this.menuRect = { x: 8, y: 4, w: 84, h: 36 };
    this.menuBtn = new UiButton(scene, {
      ...this.menuRect,
      label: "MENU",
      depth: 30,
      font: FONT_BTN_SM,
      onClick: handlers.onMenu,
    });

    const topStyle = { font: 'bold 17px Georgia, "Times New Roman", serif', color: "#f0e6d2" };
    this.goldText = scene.add.text(108, 12, "", { ...topStyle, color: "#f5d364" }).setDepth(30);
    this.livesText = scene.add.text(236, 12, "", { ...topStyle, color: "#f26b6b" }).setDepth(30);
    this.waveText = scene.add.text(358, 12, "", topStyle).setDepth(30);
    this.stageText = scene.add
      .text(496, 14, "", { font: '14px Georgia, "Times New Roman", serif', color: "#c9bece" })
      .setDepth(30);

    this.speedRect = { x: GAME_WIDTH - 170, y: 4, w: 68, h: 36 };
    this.speedBtn = new UiButton(scene, {
      ...this.speedRect,
      label: "1x",
      depth: 30,
      font: FONT_BTN_SM,
      onClick: handlers.onToggleSpeed,
    });

    this.pauseRect = { x: GAME_WIDTH - 94, y: 4, w: 86, h: 36 };
    this.pauseBtn = new UiButton(scene, {
      ...this.pauseRect,
      label: "PAUSE",
      depth: 30,
      font: FONT_BTN_SM,
      onClick: handlers.onTogglePause,
    });

    // Bottom bar content moved to the DOM dock (readable on portrait phones).
    this.statusText = scene.add
      .text(20, HUD_Y + 18, "", { font: FONT_HUD, color: "#f0cf65" })
      .setDepth(20)
      .setVisible(false);

    const startW = 240;
    this.startRect = { x: GAME_WIDTH - 20 - startW, y: HUD_Y + Math.floor((HUD_HEIGHT - BTN_H) / 2), w: startW, h: BTN_H };
    this.startBtn = new UiButton(scene, {
      ...this.startRect,
      label: "CALL WAVE",
      style: "emph",
      depth: 20,
      onClick: handlers.onStartWave,
    });
    this.startBtn.setVisible(false);
    this.menuBtn.setVisible(false);
    this.speedBtn.setVisible(false);
    this.pauseBtn.setVisible(false);
    this.goldText.setVisible(false);
    this.livesText.setVisible(false);
    this.waveText.setVisible(false);
    this.stageText.setVisible(false);

    // Crisp Victory / Defeat Summary Overlay
    const cx = GAME_WIDTH / 2;
    const cy = (GAME_HEIGHT - HUD_HEIGHT) / 2 + 20;
    this.overlay = scene.add
      .rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, Palette.overlay, 0.78)
      .setDepth(40)
      .setVisible(false);
    this.overlayCard = scene.add
      .rectangle(cx, cy, 620, 340, 0x16121d, 0.98)
      .setStrokeStyle(2.5, Palette.gold)
      .setDepth(41)
      .setVisible(false);
    this.overlayTitle = scene.add
      .text(cx, cy - 132, "", { font: 'bold 40px Georgia, "Times New Roman", serif', color: "#f5d364" })
      .setOrigin(0.5, 0)
      .setDepth(42)
      .setVisible(false);
    this.overlayStars = scene.add
      .text(cx, cy - 78, "", { font: 'bold 38px Georgia, "Times New Roman", serif', color: "#ffd85e" })
      .setOrigin(0.5, 0)
      .setDepth(42)
      .setVisible(false);
    this.overlaySub = scene.add
      .text(cx, cy - 22, "", { font: FONT_BODY, color: "#e6dfd2", align: "center", lineSpacing: 6 })
      .setOrigin(0.5, 0)
      .setDepth(42)
      .setVisible(false);

    const btnW = 180;
    const gap = 14;
    const rowW = btnW * 3 + gap * 2;
    const rowX = cx - rowW / 2;
    const rowY = cy + 68;

    this.nextRect = { x: rowX, y: rowY, w: btnW, h: BTN_H - 12 };
    this.nextBtn = new UiButton(scene, {
      ...this.nextRect,
      label: "NEXT STAGE",
      style: "emph",
      depth: 43,
      font: FONT_BTN,
      onClick: handlers.onNext,
    });
    this.nextBtn.setVisible(false);

    this.campaignRect = { x: rowX + btnW + gap, y: rowY, w: btnW, h: BTN_H - 12 };
    this.campaignBtn = new UiButton(scene, {
      ...this.campaignRect,
      label: "CAMPAIGN",
      style: "normal",
      depth: 43,
      font: FONT_BTN,
      onClick: handlers.onCampaign,
    });
    this.campaignBtn.setVisible(false);

    this.returnRect = { x: rowX + (btnW + gap) * 2, y: rowY, w: btnW, h: BTN_H - 12 };
    this.bastionBtn = new UiButton(scene, {
      ...this.returnRect,
      label: "BASTION",
      style: "normal",
      depth: 43,
      font: FONT_BTN,
      onClick: handlers.onReturnBastion,
    });
    this.bastionBtn.setVisible(false);
  }

  isOverHud(y: number): boolean {
    return y >= HUD_Y || y <= TOP_H;
  }

  isOverMenu(x: number, y: number): boolean {
    const r = this.menuRect;
    return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  }

  refresh(a: HudArgs): void {
    this.goldText.setText(`Gold ${a.gold}`);
    this.livesText.setText(`Lives ${a.lives}`);
    this.waveText.setText(`Wave ${a.wave}/${a.totalWaves}`);
    this.stageText.setText(`${a.stageTitle} · D${a.depth} ${a.depthPips}`);

    this.speedBtn.setLabel(`${a.speedMult}x`);
    this.pauseBtn.setLabel(a.paused ? "RESUME" : "PAUSE");

    this.statusText.setText(
      a.paused
        ? "PAUSED — Press RESUME or Space to continue"
        : `Towers: ${a.towers}  ·  Foes: ${a.enemiesAlive}  ·  ${a.depthLabel}`,
    );

    if (a.outcome !== "playing") {
      this.startBtn.setEnabled(false);
      this.startBtn.setLabel(a.outcome === "won" ? "CLEARED" : "FALLEN");
    } else if (a.canStart) {
      this.startBtn.setEnabled(true);
      this.startBtn.setLabel(a.earlyBonus > 0 ? `EARLY WAVE +${a.earlyBonus}g` : a.wave === 0 ? "START WAVE 1" : `CALL WAVE ${a.wave + 1}`);
    } else {
      this.startBtn.setEnabled(false);
      this.startBtn.setLabel("INCOMING...");
    }

    const done = a.outcome !== "playing";
    this.overlay.setVisible(done);
    this.overlayCard.setVisible(done);
    this.overlayTitle.setVisible(done);
    this.overlayStars.setVisible(done && a.outcome === "won");
    this.overlaySub.setVisible(done);
    this.nextBtn.setVisible(done && a.outcome === "won" && a.hasNext);
    this.campaignBtn.setVisible(done);
    this.bastionBtn.setVisible(done);

    if (done) {
      this.menuBtn.setEnabled(false);
      this.speedBtn.setEnabled(false);
      this.pauseBtn.setEnabled(false);
      if (a.outcome === "won") {
        this.overlayTitle.setText("STAGE CLEARED!").setColor("#f5d364");
        const s = Math.max(1, Math.min(3, a.starsEarned));
        this.overlayStars.setText("★ ".repeat(s) + "☆ ".repeat(3 - s));
        this.overlaySub.setText(
          `Lives remaining: ${a.lives}/${a.maxLives}  ·  Spoils collected: ${a.spoilsCount}\nAccount XP & Ember Lattice point awarded.`,
        );
      } else {
        this.overlayTitle.setText("SANCTUM FALLEN").setColor("#e05a5a");
        this.overlaySub.setText(
          `Reached Wave ${a.wave}/${a.totalWaves}.\nUpgrade your towers, swap Sigils, or strengthen loadouts in the Bastion.`,
        );
      }
    } else {
      this.menuBtn.setEnabled(true);
      this.speedBtn.setEnabled(true);
      this.pauseBtn.setEnabled(true);
    }
  }
}

export function pointerToCell(worldX: number, worldY: number): GridPos {
  return {
    col: Math.floor(worldX / TILE_SIZE),
    row: Math.floor(worldY / TILE_SIZE),
  };
}

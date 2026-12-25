import Phaser from "phaser";
import { GAME_HEIGHT, GAME_WIDTH } from "../data/map";
import { Palette } from "../palette";
import { UiButton } from "./UiButton";
import { BTN_H, containsRect, FONT_BODY, FONT_TITLE, setTreeInput, type UiRect } from "./ui";

const CARD_W = 540;
const CARD_H = 300;
const BTN_W = 220;

export class BattleHint {
  private readonly root: Phaser.GameObjects.Container;
  private readonly okBtn: UiButton;
  readonly okRect: UiRect;

  constructor(
    scene: Phaser.Scene,
    private readonly onDismiss: () => void,
  ) {
    const cx = GAME_WIDTH / 2;
    const cy = GAME_HEIGHT / 2;
    const dim = scene.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, Palette.overlay, 0.72).setOrigin(0, 0).setInteractive();
    const card = scene.add
      .rectangle(cx, cy, CARD_W, CARD_H, Palette.panel, 0.98)
      .setStrokeStyle(2, Palette.gold);
    const title = scene.add.text(cx, cy - CARD_H / 2 + 26, "Defend the Sanctum", { font: FONT_TITLE, color: "#f0cf65" }).setOrigin(0.5, 0);
    const body = scene.add
      .text(
        cx,
        cy - CARD_H / 2 + 78,
        "1. Click any glowing stone pad beside the curved road to build a tower.\n2. Click a built tower to Upgrade, swap its main Sigil, or set targeting.\n3. Press START WAVE 1 — call waves early for bonus gold!",
        { font: FONT_BODY, color: "#e8e0d4", align: "left", wordWrap: { width: CARD_W - 64 }, lineSpacing: 8 },
      )
      .setOrigin(0.5, 0);
    const btnY = cy + CARD_H / 2 - 20 - BTN_H;
    this.okBtn = new UiButton(scene, {
      x: cx - BTN_W / 2,
      y: btnY,
      w: BTN_W,
      h: BTN_H,
      label: "GOT IT",
      style: "emph",
      depth: 81,
      onClick: () => {
        this.hide();
        this.onDismiss();
      },
    });
    this.okRect = this.okBtn.rect;
    // The first-battle hint is shown as a large DOM card by the responsive shell.
    this.root = scene.add.container(0, 0, [dim, card, title, body, this.okBtn.root]).setDepth(80).setVisible(false);
    this.root.setAlpha(0);
    this.okBtn.setVisible(false);
    setTreeInput(this.root, false);
  }

  get visible(): boolean {
    return this.root.visible;
  }

  show(): void {
    this.root.setVisible(true);
    this.okBtn.setVisible(true);
    setTreeInput(this.root, true);
  }

  hide(): void {
    this.root.setVisible(false);
    this.okBtn.setVisible(false);
    setTreeInput(this.root, false);
  }

  handleTap(x: number, y: number): boolean {
    if (!this.root.visible) return false;
    if (containsRect(this.okRect, x, y)) {
      this.hide();
      this.onDismiss();
    }
    return true;
  }
}

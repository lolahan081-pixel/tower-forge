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
  isStageId,
  STAGES_BY_DOME,
  type DomeId,
  type StageDef,
} from "../data/domes";
import { difficultyLabel, livesForDepth, pipText, pointsForClear } from "../data/depths";
import { GAME_HEIGHT, GAME_WIDTH } from "../data/map";
import { getProfile } from "../data/profile";
import { Palette } from "../palette";
import { sampleCatmullRom } from "../sim/path";
import { drawStagePreview } from "./drawMap";
import { applySprite } from "./sprites";
import { UiButton } from "./UiButton";
import { BTN_H, FONT_BODY, FONT_BTN_SM, FONT_TITLE, setTreeInput, type UiRect } from "./ui";

const MAP_X = 24;
const MAP_Y = 112;
const MAP_W = GAME_WIDTH - 48;
const MAP_H = 414;
const NODE_R = 26;

type StageNodeView = {
  slotIndex: number;
  stageId: string;
  rect: UiRect;
  zone: Phaser.GameObjects.Zone;
  shadow: Phaser.GameObjects.Arc;
  disc: Phaser.GameObjects.Arc;
  ring: Phaser.GameObjects.Arc;
  num: Phaser.GameObjects.Text;
  lock: Phaser.GameObjects.Image;
  stars: Phaser.GameObjects.Text;
  caption: Phaser.GameObjects.Text;
  badge: Phaser.GameObjects.Text;
};

type DomeTabView = {
  domeId: DomeId;
  rect: UiRect;
  bg: Phaser.GameObjects.Rectangle;
  label: Phaser.GameObjects.Text;
  sub: Phaser.GameObjects.Text;
  lock: Phaser.GameObjects.Image;
};

/**
 * Kingdom Rush-style Campaign Map: 3 Dark-Fantasy Domes × 12 unique stages (36 total).
 * Switch domes at the top, click any unlocked stage along the winding trail,
 * preview its smooth path & tower pads, and click PLAY STAGE.
 */
export class AtlasPanel {
  private readonly root: Phaser.GameObjects.Container;
  private readonly mapGfx: Phaser.GameObjects.Graphics;
  private readonly preview: Phaser.GameObjects.Graphics;
  private readonly subtitle: Phaser.GameObjects.Text;
  private readonly infoTitle: Phaser.GameObjects.Text;
  private readonly infoBody: Phaser.GameObjects.Text;
  private readonly infoMeta: Phaser.GameObjects.Text;
  private readonly enter: UiButton;
  private readonly close: UiButton;
  private readonly domeTabs: DomeTabView[] = [];
  private readonly nodeViews: StageNodeView[] = [];

  private activeDome: DomeId = "ashen-vale";
  private selected = CAMPAIGN_START_ID;
  private freshlyOpened = new Set<string>();

  readonly domeRects: Record<string, UiRect> = {};
  readonly nodeRects: Record<string, UiRect> = {};
  readonly enterRect: UiRect;
  readonly closeRect: UiRect;

  constructor(
    scene: Phaser.Scene,
    private readonly onEnter: (stageId: string) => void,
  ) {
    const children: Phaser.GameObjects.GameObject[] = [];

    children.push(
      scene.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, Palette.overlay, 0.92).setInteractive(),
    );
    children.push(
      scene.add
        .rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH - 24, GAME_HEIGHT - 24, 0x131018, 0.99)
        .setStrokeStyle(2, Palette.goldDim),
    );
    children.push(
      scene.add
        .text(28, 18, "Campaign Realms", { font: 'bold 26px Georgia, "Times New Roman", serif', color: "#f0cf65" })
        .setOrigin(0, 0),
    );
    this.subtitle = scene.add
      .text(280, 25, "", { font: FONT_BTN_SM, color: "#b5acbe" })
      .setOrigin(0, 0);
    children.push(this.subtitle);

    // 3 Dome Switcher Tabs
    const tabY = 58;
    const tabH = 46;
    const tabGap = 12;
    const tabW = Math.floor((MAP_W - tabGap * 2) / 3);
    for (let i = 0; i < DOME_IDS.length; i++) {
      const domeId = DOME_IDS[i]!;
      const dome = DOMES[domeId];
      const tx = MAP_X + i * (tabW + tabGap);
      const rect: UiRect = { x: tx, y: tabY, w: tabW, h: tabH };
      this.domeRects[domeId] = rect;

      const bg = scene.add
        .rectangle(tx + tabW / 2, tabY + tabH / 2, tabW, tabH, 0x1c1722, 1)
        .setStrokeStyle(2, Palette.stoneLight)
        .setInteractive({ useHandCursor: true });
      const label = scene.add
        .text(tx + 14, tabY + 7, `${dome.index}. ${dome.name}`, {
          font: 'bold 16px Georgia, "Times New Roman", serif',
          color: "#f0e6d2",
        })
        .setOrigin(0, 0);
      const sub = scene.add
        .text(tx + 14, tabY + 27, "", { font: '12px Georgia, "Times New Roman", serif', color: "#c9a227" })
        .setOrigin(0, 0);
      const lock = scene.add.image(tx + tabW - 22, tabY + tabH / 2, "ui-lock").setVisible(false);
      applySprite(lock, "ui-lock", 18);

      bg.on("pointerup", (pointer: Phaser.Input.Pointer) => {
        if (pointer.rightButtonDown()) return;
        this.switchDome(domeId);
      });
      bg.on("pointerover", () => {
        if (this.activeDome !== domeId) bg.setStrokeStyle(2, Palette.gold);
      });
      bg.on("pointerout", () => this.refresh());

      this.domeTabs.push({ domeId, rect, bg, label, sub, lock });
      children.push(bg, label, sub, lock);
    }

    // Scenic Biome Map Graphics layer
    this.mapGfx = scene.add.graphics();
    children.push(this.mapGfx);

    // 12 Reusable Stage Node Views (repositioned per active Dome)
    for (let i = 0; i < 12; i++) {
      const shadow = scene.add.circle(0, 0, NODE_R - 1, 0x000000, 0.45);
      const disc = scene.add.circle(0, 0, NODE_R - 3, 0x1a161c, 1).setStrokeStyle(2.5, Palette.stoneLight);
      const ring = scene.add.circle(0, 0, NODE_R + 4, 0, 0).setStrokeStyle(3, Palette.goldBright).setVisible(false);
      const num = scene.add
        .text(0, 0, String(i + 1), { font: 'bold 18px Georgia, "Times New Roman", serif', color: "#f4ead8" })
        .setOrigin(0.5);
      const lock = scene.add.image(0, 0, "ui-lock").setVisible(false);
      applySprite(lock, "ui-lock", 20);
      const stars = scene.add
        .text(0, 0, "", { font: 'bold 13px Georgia, "Times New Roman", serif', color: "#f5cf58", stroke: "#0b080e", strokeThickness: 3 })
        .setOrigin(0.5, 0);
      const caption = scene.add
        .text(0, 0, "", {
          font: '11px Georgia, "Times New Roman", serif',
          color: "#e6dfd2",
          stroke: "#0b080e",
          strokeThickness: 2,
          align: "center",
        })
        .setOrigin(0.5, 0);
      const badge = scene.add
        .text(0, 0, "", { font: 'bold 11px Georgia, "Times New Roman", serif', color: "#ffd85e", stroke: "#0b080e", strokeThickness: 3 })
        .setOrigin(0.5, 1)
        .setVisible(false);
      const zone = scene.add.zone(0, 0, NODE_R * 2.4, NODE_R * 2.4).setInteractive({ useHandCursor: true });

      const view: StageNodeView = {
        slotIndex: i,
        stageId: "",
        rect: { x: 0, y: 0, w: NODE_R * 2, h: NODE_R * 2 },
        zone,
        shadow,
        disc,
        ring,
        num,
        lock,
        stars,
        caption,
        badge,
      };
      zone.on("pointerup", (pointer: Phaser.Input.Pointer) => {
        if (pointer.rightButtonDown()) return;
        if (view.stageId) this.select(view.stageId);
      });
      zone.on("pointerover", () => disc.setStrokeStyle(3, Palette.goldBright));
      zone.on("pointerout", () => this.refresh());

      this.nodeViews.push(view);
      children.push(shadow, disc, ring, num, lock, stars, caption, badge, zone);
    }

    // Bottom Stage Preview Card
    children.push(
      scene.add
        .rectangle(GAME_WIDTH / 2, 650, MAP_W, 224, 0x191520, 0.98)
        .setStrokeStyle(2, Palette.goldDim),
    );
    this.preview = scene.add.graphics();
    children.push(this.preview);

    this.infoTitle = scene.add.text(38, 550, "", { font: FONT_TITLE, color: "#f0cf65" }).setOrigin(0, 0);
    this.infoBody = scene.add
      .text(38, 588, "", { font: FONT_BODY, color: "#e6dfd2", wordWrap: { width: 420 }, lineSpacing: 4 })
      .setOrigin(0, 0);
    this.infoMeta = scene.add
      .text(38, 692, "", { font: FONT_BTN_SM, color: "#d6b04a", wordWrap: { width: 430 }, lineSpacing: 4 })
      .setOrigin(0, 0);
    children.push(this.infoTitle, this.infoBody, this.infoMeta);

    this.enter = new UiButton(scene, {
      x: GAME_WIDTH - 36 - 210,
      y: 650 - BTN_H / 2,
      w: 210,
      h: BTN_H,
      label: "PLAY STAGE",
      style: "emph",
      depth: 56,
      onClick: () => this.tryEnter(),
    });
    this.enterRect = this.enter.rect;

    this.close = new UiButton(scene, {
      x: GAME_WIDTH - 24 - 116,
      y: 16,
      w: 116,
      h: 36,
      label: "CLOSE",
      style: "normal",
      depth: 56,
      font: FONT_BTN_SM,
      onClick: () => this.hide(),
    });
    this.closeRect = this.close.rect;
    children.push(this.enter.root, this.close.root);

    this.root = scene.add.container(0, 0, children).setDepth(55).setVisible(false);
    this.enter.setVisible(false);
    this.close.setVisible(false);
    setTreeInput(this.root, false);
  }

  get visible(): boolean {
    return this.root.visible;
  }

  get selectedId(): string {
    return this.selected;
  }

  get currentDome(): DomeId {
    return this.activeDome;
  }

  get freshlyOpenedIds(): string[] {
    return [...this.freshlyOpened];
  }

  show(focus?: string, newlyOpened?: readonly string[]): void {
    const cleared = getProfile().clearedAtlasNodes;
    this.freshlyOpened = new Set(newlyOpened ?? []);
    if (focus) {
      const st = getStage(focus);
      this.activeDome = st.domeId;
      this.selected = st.id;
    } else if (!isStageUnlocked(this.selected, cleared)) {
      this.activeDome = "ashen-vale";
      this.selected = CAMPAIGN_START_ID;
    }
    this.root.setVisible(true);
    this.enter.setVisible(true);
    this.close.setVisible(true);
    setTreeInput(this.root, true);
    this.refresh();
  }

  hide(): void {
    this.root.setVisible(false);
    this.enter.setVisible(false);
    this.close.setVisible(false);
    setTreeInput(this.root, false);
  }

  handleTap(_x: number, _y: number): void {
    // Tabs, nodes, and buttons handle their own hit areas.
  }

  switchDome(domeId: DomeId): void {
    this.activeDome = domeId;
    const stages = STAGES_BY_DOME[domeId];
    const cleared = getProfile().clearedAtlasNodes;
    // Select first unlocked uncleared stage in this dome, or stage 1.
    let pick: StageDef = stages[0]!;
    for (const s of stages) {
      if (isStageUnlocked(s.id, cleared) && !isStageCleared(s.id, cleared)) {
        pick = s;
        break;
      }
      if (isStageUnlocked(s.id, cleared)) pick = s;
    }
    this.selected = pick.id;
    this.refresh();
  }

  selectStage(stageId: string): void {
    if (!isStageId(stageId)) return;
    const st = getStage(stageId);
    this.activeDome = st.domeId;
    this.selected = stageId;
    this.refresh();
  }

  playSelected(): void {
    this.tryEnter();
  }

  private select(stageId: string): void {
    this.selected = stageId;
    this.refresh();
  }

  private tryEnter(): void {
    const cleared = getProfile().clearedAtlasNodes;
    if (!isStageUnlocked(this.selected, cleared)) return;
    const id = this.selected;
    this.hide();
    this.onEnter(id);
  }

  private refresh(): void {
    const profile = getProfile();
    const cleared = profile.clearedAtlasNodes;
    const starsMap = profile.stageStars;
    const dome = DOMES[this.activeDome];
    const pal = dome.palette;
    const stages = STAGES_BY_DOME[this.activeDome];

    this.subtitle.setText(`${dome.name} — ${dome.subtitle}`);

    // Update 3 Dome Tabs
    for (const tab of this.domeTabs) {
      const open = isDomeUnlocked(tab.domeId, cleared);
      const active = this.activeDome === tab.domeId;
      const summary = domeStarSummary(tab.domeId, starsMap);
      const dPal = DOMES[tab.domeId].palette;
      tab.bg.setFillStyle(active ? 0x2c231c : open ? 0x1b1722 : 0x141118, 1);
      tab.bg.setStrokeStyle(active ? 3 : 2, active ? dPal.accentNum : open ? Palette.stoneLight : Palette.stone);
      tab.label.setColor(active ? dPal.accentHex : open ? "#e8e0d4" : "#6c6674");
      tab.sub.setText(open ? `★ ${summary.earned} / ${summary.max}  ·  12 Stages` : `Clear Dome ${DOMES[tab.domeId].index - 1} Stage 12`);
      tab.sub.setColor(open ? "#d8b44c" : "#6c6674");
      tab.lock.setVisible(!open);
    }

    // Paint scenic biome map backdrop & curved winding trail
    this.mapGfx.clear();
    const bgCol = Phaser.Display.Color.HexStringToColor(pal.mapBg).color;
    const ridgeCol = Phaser.Display.Color.HexStringToColor(pal.mapRidge).color;
    const trailCol = Phaser.Display.Color.HexStringToColor(pal.trailColor).color;

    this.mapGfx.fillStyle(bgCol, 1);
    this.mapGfx.fillRect(MAP_X, MAP_Y, MAP_W, MAP_H);

    // Scenic topographic hills/ridges
    this.mapGfx.fillStyle(ridgeCol, 0.55);
    this.mapGfx.fillEllipse(MAP_X + 180, MAP_Y + 95, 290, 120);
    this.mapGfx.fillEllipse(MAP_X + 520, MAP_Y + 320, 360, 140);
    this.mapGfx.fillEllipse(MAP_X + 780, MAP_Y + 115, 260, 110);

    this.mapGfx.lineStyle(2, pal.accentNum, 0.65);
    this.mapGfx.strokeRect(MAP_X, MAP_Y, MAP_W, MAP_H);

    // Smooth curved trail connecting all 12 stage positions
    const trailPts = sampleCatmullRom(
      stages.map((s) => ({ x: MAP_X + s.mapPos.x, y: MAP_Y + s.mapPos.y - 30 })),
      14,
    );
    if (trailPts.length > 1) {
      this.mapGfx.lineStyle(12, 0x0d0a10, 0.72);
      this.mapGfx.beginPath();
      this.mapGfx.moveTo(trailPts[0]!.x, trailPts[0]!.y);
      for (let i = 1; i < trailPts.length; i++) this.mapGfx.lineTo(trailPts[i]!.x, trailPts[i]!.y);
      this.mapGfx.strokePath();

      this.mapGfx.lineStyle(5, trailCol, 0.85);
      this.mapGfx.beginPath();
      this.mapGfx.moveTo(trailPts[0]!.x, trailPts[0]!.y);
      for (let i = 1; i < trailPts.length; i++) this.mapGfx.lineTo(trailPts[i]!.x, trailPts[i]!.y);
      this.mapGfx.strokePath();
    }

    // Clear stale nodeRects and bind current 12 stages
    for (const k of Object.keys(this.nodeRects)) delete this.nodeRects[k];

    for (let i = 0; i < this.nodeViews.length; i++) {
      const view = this.nodeViews[i]!;
      const st = stages[i];
      if (!st) continue;
      view.stageId = st.id;
      const nx = MAP_X + st.mapPos.x;
      const ny = MAP_Y + st.mapPos.y - 30;
      const isBoss = st.index === 12;
      const r = isBoss ? NODE_R + 4 : NODE_R;
      const rect: UiRect = { x: nx - r, y: ny - r, w: r * 2, h: r * 2 };
      view.rect = rect;
      this.nodeRects[st.id] = rect;

      const open = isStageUnlocked(st.id, cleared);
      const done = isStageCleared(st.id, cleared);
      const on = this.selected === st.id;
      const starCount = starsMap[st.id] ?? 0;

      view.shadow.setPosition(nx + 2, ny + 4).setRadius(r - 1);
      view.disc
        .setPosition(nx, ny)
        .setRadius(r - 3)
        .setFillStyle(done ? 0x362818 : open ? (isBoss ? 0x3a181e : 0x221d2a) : 0x141218, 1)
        .setStrokeStyle(isBoss ? 3 : 2.5, done ? Palette.goldBright : open ? pal.accentNum : Palette.stone);
      view.ring.setPosition(nx, ny).setRadius(r + 4);
      view.num
        .setPosition(nx, ny)
        .setText(String(st.index))
        .setColor(open ? (done ? "#ffe078" : "#f4ead8") : "#5a5462")
        .setVisible(open);
      view.lock.setPosition(nx, ny).setVisible(!open);
      view.zone.setPosition(nx, ny).setSize(r * 2.4, r * 2.4);

      const starStr = done ? "★".repeat(starCount) + "☆".repeat(Math.max(0, 3 - starCount)) : "";
      view.stars.setPosition(nx, ny + r - 1).setText(starStr).setVisible(done);
      view.caption
        .setPosition(nx, ny + r + (done ? 14 : 3))
        .setText(st.name)
        .setColor(open ? "#ebe4d8" : "#5a5662");

      const isNew = open && !done && this.freshlyOpened.has(st.id);
      if (isBoss && open) {
        view.badge.setPosition(nx, ny - r - 2).setText("BOSS").setColor("#ff7b54").setVisible(true);
      } else if (isNew) {
        view.badge.setPosition(nx, ny - r - 2).setText("NEW").setColor("#ffe078").setVisible(true);
      } else {
        view.badge.setVisible(false);
      }
      view.ring.setVisible(on || isNew);
      if (on) view.ring.setStrokeStyle(3, Palette.goldBright);
      else if (isNew) view.ring.setStrokeStyle(2, pal.accentNum);
    }

    // Bottom Preview Card
    const st = getStage(this.selected);
    const open = isStageUnlocked(st.id, cleared);
    const done = isStageCleared(st.id, cleared);
    const starCount = starsMap[st.id] ?? 0;
    const pts = pointsForClear(st.depth);
    const stDome = DOMES[st.domeId];

    this.infoTitle.setText(
      open
        ? `${stDome.name} · Stage ${st.index}: ${st.name}`
        : `Locked — ${stDome.name} Stage ${st.index}`,
    );
    this.infoBody.setText(
      open
        ? st.flavor
        : st.index === 1
          ? `Defeat Dome ${stDome.index - 1} Stage 12 to unlock ${stDome.name}.`
          : `Clear Stage ${st.index - 1} of ${stDome.name} to unlock this stage.`,
    );
    const starLabel = done ? `  ·  Best: ${"★".repeat(starCount)}${"☆".repeat(3 - starCount)}` : "";
    const bossTag = st.bossId ? `  ·  Boss: ${stDome.bossName}` : "";
    this.infoMeta.setText(
      open
        ? `Depth ${st.depth} ${pipText(st.depth)} ${difficultyLabel(st.depth)}  ·  ${st.waves} Waves  ·  ${st.pads.length} Tower Pads  ·  Lives ${livesForDepth(st.depth)}${bossTag}\nClear grants +${pts} Lattice pt${pts === 1 ? "" : "s"}${starLabel}`
        : `Depth ${st.depth} ${pipText(st.depth)} ${difficultyLabel(st.depth)}  ·  Locked`,
    );

    drawStagePreview(this.preview, st, 474, 558, 226, 178);
    this.preview.setVisible(open);
    this.enter.setEnabled(open);
  }
}

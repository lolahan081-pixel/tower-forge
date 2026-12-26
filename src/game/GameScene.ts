import Phaser from "phaser";
import { ENEMIES, isBossEnemy, type EnemyId } from "../data/enemies";
import { makeGem, type GemInstance } from "../data/items";
import { allowedDropsFor, rollKillDrops, type SpoilsItem } from "../data/drops";
import {
  buildStageWaves,
  bossHpScale,
  difficultyLabel,
  goldScale,
  hpScale,
  livesForDepth,
  pipText,
  speedScale,
  startingGoldForDepth,
  depthPreview,
} from "../data/depths";
import { rarityGoldMult, rarityHpMult, rollEnemyPack, type EnemyRarity } from "../data/enemyMods";
import {
  CAMPAIGN_START_ID,
  DOMES,
  getStage,
  isStageId,
  nextStageId,
  type StageDef,
  type TowerPadDef,
} from "../data/domes";
import {
  awardBreachClear,
  collectSpoils,
  getProfile,
  markBattleHintSeen,
  markShopHintSeen,
  persistProfile,
  setHighestDepthCleared,
  unlockAllCampaignStages,
} from "../data/profile";
import { isFeatureUnlocked, runesUnlocked, towerUnlocked, upgradesUnlocked, targetingUnlocked, sigilSwapUnlocked } from "../data/unlocks";
import { unlockProgress } from "../data/profile";
import { makeRelic, type RelicId, type RelicRarity } from "../data/relics";
import { GAME_HEIGHT, GAME_WIDTH, STARTING_GOLD, STARTING_LIVES } from "../data/map";
import { isSigilId, SIGILS } from "../data/sigils";
import { latticeForTags } from "../data/lattice";
import { grantSocketXp, resolveLoadout, sigilFitsFrame, type ResolvedAttack } from "../data/stats";
import {
  MAX_TOWER_TIER,
  nextTargetPriority,
  sellRefund,
  TOWERS,
  isTowerId,
  upgradeCost,
  type TowerId,
} from "../data/towers";
import { Palette } from "../palette";
import { collectInRadius, findChainTarget, findTarget } from "../sim/combat";
import { DamageTextPool } from "../sim/DamageTextPool";
import { EnemyPool, tickEnemyAuras, type Enemy } from "../sim/EnemyPool";
import { routesForControlPaths, type PathRoute } from "../sim/path";
import { impactAnimFor } from "../data/sprites";
import { FxPool } from "../sim/FxPool";
import { BeamPool, NovaPool, ProjectilePool } from "../sim/ProjectilePool";
import { WaveController } from "../sim/WaveController";
import type { GameSnapshot, GemSnap } from "../debug";
import { BattleHint } from "./BattleHint";
import { MessagePopup } from "./MessagePopup";
import { HelpOverlay } from "./HelpOverlay";
import { Hud, type HudArgs } from "./Hud";
import { PadRing } from "./PadRing";
import { rollShopOffers } from "../data/shop";
import { ShopOverlay } from "./ShopOverlay";
import { TowerPanel } from "./TowerPanel";
import { SpoilsOverlay } from "./SpoilsOverlay";
import { drawStageBoard } from "./drawMap";
import { gemName } from "./gems";
import { applySprite, hookAttackIdle, playSpriteAnim } from "./sprites";
import { generateTextures } from "./textures";
import type { PlacedTower } from "./towerState";
import { hoveredUiLabels } from "./UiButton";
import {
  clientToWorld,
  registerBattle,
  unregisterBattle,
  type BattleBridge,
  type SigilChoice,
} from "../ui/mobileShell";
import { prepareSceneInput, startScene } from "./ui";

/**
 * World point from the native DOM event + canvas bounding rect. The responsive
 * shell resizes/positions the battle canvas with CSS, so Phaser's cached scale
 * bounds can be stale; the live rect is always correct.
 */
function pointerWorld(scene: Phaser.Scene, pointer: Phaser.Input.Pointer): { x: number; y: number } {
  const ev = pointer.event as MouseEvent | TouchEvent | undefined;
  let cx: number | undefined;
  let cy: number | undefined;
  if (ev && "clientX" in ev) {
    cx = ev.clientX;
    cy = ev.clientY;
  } else if (ev && "changedTouches" in ev && ev.changedTouches.length > 0) {
    cx = ev.changedTouches[0]!.clientX;
    cy = ev.changedTouches[0]!.clientY;
  }
  const rect = scene.game.canvas.getBoundingClientRect();
  if (cx === undefined || cy === undefined || rect.width <= 0 || rect.height <= 0) {
    return { x: pointer.worldX, y: pointer.worldY };
  }
  return {
    x: ((cx - rect.left) / rect.width) * scene.scale.gameSize.width,
    y: ((cy - rect.top) / rect.height) * scene.scale.gameSize.height,
  };
}

export type Outcome = "playing" | "won" | "lost";

export class GameScene extends Phaser.Scene {
  private gold = STARTING_GOLD;
  private lives = STARTING_LIVES;
  private maxLives = STARTING_LIVES;
  private outcome: Outcome = "playing";
  private starsEarned = 0;

  private towers: PlacedTower[] = [];
  private enemies!: EnemyPool;
  private projectiles!: ProjectilePool;
  private beams!: BeamPool;
  private novas!: NovaPool;
  private fx!: FxPool;
  private dmgText!: DamageTextPool;
  private waves = new WaveController();

  private hud!: Hud;
  private padRing!: PadRing;
  private panel!: TowerPanel;
  private help!: HelpOverlay;
  private battleHint!: BattleHint;
  private lastTower: PlacedTower | null = null;
  private spoilsOverlay!: SpoilsOverlay;
  private spoils: SpoilsItem[] = [];

  private depth = 1;
  private stage: StageDef = getStage(CAMPAIGN_START_ID);
  private routes: PathRoute[] = routesForControlPaths(getStage(CAMPAIGN_START_ID).paths, 8);
  private spawnPathIndex = 0;

  private shopHint!: MessagePopup;
  private dropGuarantee: "off" | "relic" | "rune" | "sigil" | "currency" = "off";
  private forceRarity: "off" | EnemyRarity = "off";
  private shop!: ShopOverlay;

  private speedMult = 1;
  private selectedBuild: TowerId | null = null;
  private inspected: PlacedTower | null = null;
  private sigilPickerOpen = false;
  private dragSnapPad: TowerPadDef | null = null;
  private battleBridge: BattleBridge | null = null;
  private dockAttention = false;
  private timeScale = 1;
  private paused = false;
  private hudDirty = true;
  private fpsEma = 60;
  private stressMode = false;
  private peakProjectiles = 0;
  private lastVolleyCount = 0;
  private readonly novaHits: Enemy[] = new Array(64);
  private readonly chainMarks: (Enemy | null)[] = [null, null, null, null, null, null, null, null];

  constructor() {
    super("game");
  }

  init(data?: { depth?: number; stageId?: string; atlasNodeId?: string }): void {
    const rawId = data?.stageId ?? data?.atlasNodeId;
    const id = rawId && isStageId(rawId) ? rawId : CAMPAIGN_START_ID;
    this.stage = getStage(id);
    this.depth = data?.depth && data.depth > 0 ? data.depth : this.stage.depth;
    this.routes = routesForControlPaths(this.stage.paths, 8);
    this.spawnPathIndex = 0;
  }

  create(): void {
    this.resetBattleState();
    this.waves.useWaves(buildStageWaves(this.stage));
    this.maxLives = livesForDepth(this.depth);
    this.lives = this.maxLives;
    generateTextures(this);
    prepareSceneInput(this);
    drawStageBoard(this, this.stage, this.routes);

    this.enemies = new EnemyPool(this, 64);
    this.projectiles = new ProjectilePool(this, 96);
    this.beams = new BeamPool(this, 24);
    this.novas = new NovaPool(this, 10);
    this.fx = new FxPool(this, applySprite, 28);
    this.dmgText = new DamageTextPool(this, 32, 42);

    this.padRing = new PadRing(this, this.stage.pads, {
      getGold: () => this.gold,
      towerOnPad: (padId) => this.towerOnPad(padId),
      onBuild: (pad, towerId) => this.tryBuildOnPad(pad, towerId),
      onUpgrade: (tower) => this.tryUpgrade(tower),
      onOpenSigil: (tower) => this.openSigilPicker(tower),
      onCycleTarget: (tower) => this.cycleTarget(tower),
      onSell: (tower) => {
        this.trySell(tower);
      },
    });

    this.input.mouse?.disableContextMenu();

    this.hud = new Hud(this, {
      onStartWave: () => this.tryStartWave(),
      onToggleSpeed: () => this.toggleSpeed(),
      onTogglePause: () => this.togglePause(),
      onMenu: () => this.returnToMenu(),
      onNext: () => this.enterNextStage(),
      onCampaign: () => this.returnToCampaign(),
      onReturnBastion: () => this.returnToBastion(),
    });

    this.help = new HelpOverlay(this, () => {
      this.hudDirty = true;
    }, "battle");

    this.panel = new TowerPanel(this, {
      inventory: () => getProfile().sigilInventory,
      swap: (tower, uid) => this.trySwapSigil(tower, uid),
      unsocket: (tower) => this.tryUnsocketSigil(tower),
      sell: (tower) => this.trySell(tower),
    });

    this.spoilsOverlay = new SpoilsOverlay(this, () => {
      this.spoils = [];
      this.hudDirty = true;
    });

    this.shop = new ShopOverlay(
      this,
      () => this.gold,
      (amount) => {
        if (this.gold < amount) return false;
        this.gold -= amount;
        this.hudDirty = true;
        return true;
      },
      () => {
        this.hudDirty = true;
      },
    );

    const scaleParam = Number(new URLSearchParams(window.location.search).get("timescale") ?? "1");
    this.timeScale = Number.isFinite(scaleParam) && scaleParam > 0 ? Math.min(12, scaleParam) : 1;

    this.shopHint = new MessagePopup(this, 92);

    this.input.on("pointermove", (pointer: Phaser.Input.Pointer) => {
      if (this.outcome !== "playing" || this.shop.visible || this.battleHint.visible) return;
      const pt = pointerWorld(this, pointer);
      this.padRing.onPointerMove(pt.x, pt.y);
    });

    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      const pt = pointerWorld(this, pointer);
      if (pointer.rightButtonDown()) {
        this.clearSelection();
        return;
      }
      if (this.shopHint.visible) {
        this.shopHint.handleTap(pt.x, pt.y);
        return;
      }
      if (this.help.visible) {
        this.help.handleTap(pt.x, pt.y);
        return;
      }
      if (this.battleHint.visible) {
        this.battleHint.handleTap(pt.x, pt.y);
        return;
      }
      if (this.spoilsOverlay.visible) {
        this.spoilsOverlay.handleTap(pt.x, pt.y);
        return;
      }
      if (this.shop.visible) {
        this.shop.handleTap(pt.x, pt.y);
        return;
      }
      if (this.outcome !== "playing") return;

      const pad = this.padRing.padAt(pt.x, pt.y);
      if (pad) {
        const existing = this.towerOnPad(pad.id);
        if (existing) {
          this.inspectTower(existing);
          return;
        }
        if (this.selectedBuild) {
          if (this.tryBuildOnPad(pad, this.selectedBuild)) {
            if (this.gold < TOWERS[this.selectedBuild].cost) this.selectedBuild = null;
            this.inspected = null;
            this.syncPadHighlights();
          }
          return;
        }
        this.inspected = null;
        this.syncPadHighlights();
        this.dockAttention = true;
        return;
      }
      this.clearSelection();
    });

    this.input.keyboard?.on("keydown-SPACE", () => {
      if (this.paused) this.togglePause();
      else this.tryStartWave();
    });
    this.input.keyboard?.on("keydown-ESC", () => {
      this.clearSelection();
      this.togglePause();
    });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.input.off("pointermove");
      this.input.off("pointerdown");
      this.input.keyboard?.off("keydown-SPACE");
      this.input.keyboard?.off("keydown-ESC");
      this.tweens.killAll();
      if (this.battleBridge) unregisterBattle(this.battleBridge);
      this.battleBridge = null;
    });

    this.hud.refresh(this.hudArgs());
    this.exposeDebugHook();
    this.help.hide();
    this.battleHint = new BattleHint(this, () => {
      markBattleHintSeen();
      this.hudDirty = true;
    });
    if (!getProfile().seenBattleHint) this.battleHint.show();
    this.battleBridge = this.makeBattleBridge();
    registerBattle(this.battleBridge);
  }

  private resetBattleState(): void {
    this.gold = startingGoldForDepth(this.depth);
    this.maxLives = livesForDepth(this.depth);
    this.lives = this.maxLives;
    this.outcome = "playing";
    this.starsEarned = 0;
    this.towers = [];
    this.lastTower = null;
    this.spoils = [];
    this.dropGuarantee = "off";
    this.forceRarity = "off";
    this.speedMult = 1;
    this.paused = false;
    this.hudDirty = true;
    this.fpsEma = 60;
    this.stressMode = false;
    this.peakProjectiles = 0;
    this.lastVolleyCount = 0;
    this.waves = new WaveController();
  }

  private toggleSpeed(): void {
    this.speedMult = this.speedMult === 1 ? 2 : 1;
    this.hudDirty = true;
  }

  private togglePause(): void {
    if (this.outcome !== "playing") return;
    this.paused = !this.paused;
    this.hudDirty = true;
  }

  private collectPendingSpoils(): void {
    if (this.spoils.length > 0) collectSpoils(this.spoils);
    this.spoils = [];
    persistProfile();
  }

  private returnToBastion(): void {
    this.collectPendingSpoils();
    startScene(this, "bastion");
  }

  private returnToCampaign(): void {
    this.collectPendingSpoils();
    const next = nextStageId(this.stage.id);
    startScene(this, "bastion", {
      openAtlas: true,
      focusNodeId: next ?? this.stage.id,
      newlyOpened: next ? [next] : [],
    });
  }

  private enterNextStage(): void {
    this.collectPendingSpoils();
    const next = nextStageId(this.stage.id);
    if (!next) {
      this.returnToCampaign();
      return;
    }
    const st = getStage(next);
    startScene(this, "game", { stageId: st.id, depth: st.depth });
  }

  private returnToMenu(): void {
    this.collectPendingSpoils();
    startScene(this, "menu");
  }

  update(time: number, delta: number): void {
    try {
      this.stepUpdate(time, delta);
    } catch (err) {
      console.error("Tower Forge: GameScene update failed", err);
    }
  }

  private stepUpdate(time: number, delta: number): void {
    const instantFps = this.game.loop.actualFps;
    if (Number.isFinite(instantFps) && instantFps > 0) {
      this.fpsEma = this.fpsEma * 0.9 + instantFps * 0.1;
    }
    if (this.paused) {
      if (this.hudDirty) {
        this.hud.refresh(this.hudArgs());
        this.hudDirty = false;
      }
      return;
    }

    const dtMs = Math.min(50, delta) * this.timeScale * this.speedMult;
    const dtSec = dtMs * 0.001;

    if (this.projectiles.active.length > this.peakProjectiles) {
      this.peakProjectiles = this.projectiles.active.length;
    }

    if (this.outcome === "playing") {
      this.waves.update(dtMs, (id) => this.spawnEnemy(id));
      this.stepEnemies(dtSec);
      this.stepTowers(dtSec);
      this.stepProjectiles(dtSec);
      this.beams.step(dtSec);
      this.novas.step(dtSec);
      this.fx.step(dtSec);
      this.dmgText.step(dtSec);
      if (this.waves.endIfClear(this.enemies.livingCount)) {
        this.hudDirty = true;
        if (!this.waves.hasMoreWaves) this.setOutcome("won");
        else this.openShop();
      }
    } else {
      this.beams.step(dtSec);
      this.novas.step(dtSec);
      this.fx.step(dtSec);
      this.dmgText.step(dtSec);
    }

    this.padRing.tickPads(time);
    const pulse = 0.55 + 0.45 * Math.sin(time / 180);
    for (let i = 0; i < this.towers.length; i++) {
      const tw = this.towers[i];
      if (tw && tw.badge.visible) tw.badge.setAlpha(pulse);
    }

    if (this.hudDirty) {
      this.hud.refresh(this.hudArgs());
      this.hudDirty = false;
    }
  }

  private towerOnPad(padId: string): PlacedTower | undefined {
    for (let i = 0; i < this.towers.length; i++) {
      const t = this.towers[i];
      if (t && t.padId === padId) return t;
    }
    return undefined;
  }

  tryBuildOnPad(pad: TowerPadDef, towerId: TowerId): boolean {
    if (this.outcome !== "playing") return false;
    if (this.towerOnPad(pad.id)) return false;
    const def = TOWERS[towerId];
    if (this.gold < def.cost) return false;
    if (!towerUnlocked(towerId, unlockProgress())) return false;

    const { x, y } = pad;
    const runes = getProfile().loadouts[towerId]?.runes ?? [];
    const sockets: (GemInstance | null)[] = [makeGem("sigil", def.starterSigil), ...runes];

    const shadow = this.add.ellipse(x + 2, y + 10, 34, 14, 0x000000, 0.45).setDepth(3);
    const tierGfx = this.add.graphics().setDepth(3);
    const sprite = this.add.sprite(x, y - 4, def.id).setDepth(5);
    applySprite(sprite, def.sprite, 36);
    this.tintTowerSprite(sprite, towerId);
    hookAttackIdle(sprite);
    playSpriteAnim(sprite, def.idleAnim, false);

    const rangeGfx = this.add.graphics().setDepth(2).setVisible(false);
    const badge = this.add.image(x, y - 30, "no-sigil").setDepth(9).setVisible(false);
    applySprite(badge, "no-sigil", 22);

    const tower: PlacedTower = {
      padId: pad.id,
      id: towerId,
      x,
      y,
      tier: 1,
      investedGold: def.cost,
      priority: "first",
      sockets,
      resolved: resolveLoadout(
        def,
        sockets[0] ?? null,
        sockets.slice(1),
        getProfile().loadouts[towerId]?.relics ?? [],
        latticeForTags(SIGILS[def.starterSigil].tags),
        1,
      ),
      cooldown: 0,
      sprite,
      shadow,
      tierGfx,
      rangeGfx,
      badge,
    };

    this.towers.push(tower);
    this.lastTower = tower;
    this.gold -= def.cost;
    this.paintTowerTier(tower);
    this.syncBadge(tower);
    this.padRing.refreshPadVisuals();
    this.hudDirty = true;

    // Pop-in build flourish
    const baseScaleX = sprite.scaleX;
    const baseScaleY = sprite.scaleY;
    sprite.setScale(baseScaleX * 0.65, baseScaleY * 0.65);
    this.tweens.add({ targets: sprite, scaleX: baseScaleX, scaleY: baseScaleY, duration: 140, ease: "Back.Out" });
    this.novas.spawn(x, y, 28, def.accent);
    return true;
  }

  private tintTowerSprite(sprite: Phaser.GameObjects.Sprite, towerId: TowerId): void {
    sprite.clearTint();
    if (towerId === "frost-obelisk") sprite.setTint(0x88dcff);
    else if (towerId === "storm-pylon") sprite.setTint(0xffe478);
  }

  private paintTowerTier(tower: PlacedTower): void {
    const g = tower.tierGfx;
    g.clear();
    const accent = TOWERS[tower.id].accent;
    if (tower.tier >= 2) {
      g.lineStyle(2.5, tower.tier >= 3 ? Palette.goldBright : accent, 0.9);
      g.strokeEllipse(tower.x, tower.y + 3, 40, 24);
    }
    if (tower.tier >= 3) {
      g.lineStyle(2, Palette.goldBright, 0.95);
      g.strokeEllipse(tower.x, tower.y + 3, 46, 28);
    }
    // Tier pips below tower
    for (let i = 0; i < tower.tier; i++) {
      const px = tower.x - (tower.tier - 1) * 5 + i * 10;
      g.fillStyle(Palette.goldBright, 1);
      g.fillCircle(px, tower.y + 15, 2.5);
    }
  }

  tryUpgrade(tower: PlacedTower): boolean {
    if (this.outcome !== "playing") return false;
    if (!upgradesUnlocked(unlockProgress())) return false;
    if (tower.tier >= MAX_TOWER_TIER) return false;
    const cost = upgradeCost(TOWERS[tower.id], tower.tier);
    if (this.gold < cost) return false;
    this.gold -= cost;
    tower.tier += 1;
    tower.investedGold += cost;
    this.recompute(tower);
    this.paintTowerTier(tower);
    this.novas.spawn(tower.x, tower.y, 36, Palette.goldBright);
    this.hudDirty = true;
    return true;
  }

  private cycleTarget(tower: PlacedTower): void {
    if (!targetingUnlocked(unlockProgress())) return;
    tower.priority = nextTargetPriority(tower.priority);
    this.hudDirty = true;
  }

  private openSigilPicker(tower: PlacedTower): void {
    if (!sigilSwapUnlocked(unlockProgress())) return;
    this.lastTower = tower;
    this.panel.showPicker(tower);
  }

  private earlyCallBonus(): number {
    if (this.outcome !== "playing" || !this.waves.hasMoreWaves) return 0;
    if (this.waves.active && this.waves.allSpawned && this.enemies.livingCount > 0) {
      return 12 + this.depth * 3;
    }
    return 0;
  }

  private canCallWave(): boolean {
    if (this.outcome !== "playing") return false;
    if (this.waves.canStart()) return true;
    return this.earlyCallBonus() > 0;
  }

  tryStartWave(): boolean {
    if (this.outcome !== "playing") return false;
    if (this.shop.visible) this.shop.hide();
    const bonus = this.earlyCallBonus();
    if (bonus > 0) {
      this.waves.active = false;
      this.gold += bonus;
      const r0 = this.routes[0];
      if (r0 && r0.pointCount > 0) {
        this.dmgText.spawn(r0.pointsX[0]! + 36, r0.pointsY[0]!, bonus, { gold: true });
      }
    }
    if (!this.waves.startNext()) return false;
    this.hudDirty = true;
    return true;
  }

  trySwapSigil(tower: PlacedTower, uid: string): boolean {
    const inv = getProfile().sigilInventory;
    const invIndex = inv.findIndex((g) => g.uid === uid);
    if (invIndex < 0) return false;
    const incoming = inv.splice(invIndex, 1)[0];
    if (!incoming) return false;
    if (
      incoming.kind !== "sigil" ||
      !isSigilId(incoming.defId) ||
      !sigilFitsFrame(SIGILS[incoming.defId].tags, TOWERS[tower.id].tags)
    ) {
      inv.push(incoming);
      return false;
    }
    const occupant = tower.sockets[0];
    if (occupant) inv.push(occupant);
    tower.sockets[0] = incoming;
    persistProfile();
    this.recompute(tower);
    return true;
  }

  tryUnsocketSigil(tower: PlacedTower): boolean {
    const gem = tower.sockets[0];
    if (!gem) return false;
    tower.sockets[0] = null;
    getProfile().sigilInventory.push(gem);
    persistProfile();
    this.recompute(tower);
    return true;
  }

  private trySell(tower: PlacedTower): boolean {
    if (this.outcome !== "playing") return false;
    const idx = this.towers.indexOf(tower);
    if (idx < 0) return false;
    this.towers.splice(idx, 1);
    const sigil = tower.sockets[0];
    if (sigil && sigil.kind === "sigil") {
      getProfile().sigilInventory.push(sigil);
      persistProfile();
    }
    const refund = sellRefund(tower.investedGold);
    this.gold += refund;
    this.dmgText.spawn(tower.x, tower.y, refund, { gold: true });
    tower.sprite.destroy();
    tower.shadow.destroy();
    tower.tierGfx.destroy();
    tower.rangeGfx.destroy();
    tower.badge.destroy();
    if (this.lastTower === tower) this.lastTower = this.towers[0] ?? null;
    if (this.panel.openTower === tower) this.panel.hide();
    this.padRing.close();
    this.padRing.refreshPadVisuals();
    this.hudDirty = true;
    return true;
  }

  private recompute(tower: PlacedTower): void {
    const loadout = getProfile().loadouts[tower.id];
    const sigil = tower.sockets[0] && tower.sockets[0].kind === "sigil" ? tower.sockets[0] : null;
    const tags = sigil && isSigilId(sigil.defId) ? SIGILS[sigil.defId].tags : [];
    tower.resolved = resolveLoadout(
      TOWERS[tower.id],
      sigil,
      tower.sockets.slice(1),
      loadout?.relics ?? [],
      latticeForTags(tags),
      tower.tier,
    );
    this.syncBadge(tower);
    if (this.panel.openTower === tower) this.panel.refresh();
  }

  private syncBadge(tower: PlacedTower): void {
    tower.badge.setVisible(tower.resolved.behaviour === "none");
    if (!tower.badge.visible) tower.badge.setAlpha(1);
  }

  private nextRoute(): PathRoute {
    const routes = this.routes;
    const route = routes[this.spawnPathIndex % routes.length];
    this.spawnPathIndex += 1;
    return route ?? routes[0]!;
  }

  private openShop(): void {
    const runes = runesUnlocked(getProfile().highestDepthCleared, getProfile().clearedAtlasNodes);
    this.shop.show(rollShopOffers(Math.random, { runes }), this.shopInfo(runes));
    if (!getProfile().seenShopHint) {
      this.shopHint.show(
        "The Ashen Peddler",
        "Spend gold between waves on Sigils. Bought Sigils go to your bag — click any built tower and choose SIGIL to swap them on.\n\nRunes join the stall once Depth 1 is cleared.",
        () => markShopHintSeen(),
      );
    }
  }

  private shopInfo(runesUnlocked: boolean): { owned: string; equipped: string; runesUnlocked: boolean } {
    const names: string[] = [];
    const seen = new Set<string>();
    for (const g of getProfile().sigilInventory) {
      const n = gemName(g);
      if (!seen.has(n)) {
        seen.add(n);
        names.push(n);
      }
    }
    const eq: string[] = [];
    const eqSeen = new Set<string>();
    for (const tower of this.towers) {
      const gem = tower.sockets[0];
      if (!gem) continue;
      const n = gemName(gem);
      if (!eqSeen.has(n)) {
        eqSeen.add(n);
        eq.push(n);
      }
    }
    const cap = (list: string[]): string =>
      list.length <= 4 ? list.join(", ") : `${list.slice(0, 4).join(", ")} +${list.length - 4}`;
    return { owned: cap(names), equipped: cap(eq), runesUnlocked };
  }

  private spawnEnemy(id: EnemyId, forced?: EnemyRarity): void {
    const boss = isBossEnemy(id);
    const pack = boss
      ? { rarity: "unique" as const, mods: [] }
      : !isFeatureUnlocked("enemy-mods", getProfile().highestDepthCleared) && this.forceRarity === "off" && !forced
        ? { rarity: "normal" as const, mods: [] }
        : rollEnemyPack(this.depth, forced ?? (this.forceRarity === "off" ? undefined : this.forceRarity));
    const path = this.nextRoute();
    this.enemies.spawn(ENEMIES[id], {
      hpMult: boss ? bossHpScale(this.depth) : hpScale(this.depth) * rarityHpMult(pack.rarity),
      speedMult: speedScale(this.depth),
      goldMult: goldScale(this.depth) * rarityGoldMult(pack.rarity),
      rarity: pack.rarity,
      mods: pack.mods,
      path,
    });
    this.hudDirty = true;
  }

  private stepEnemies(dtSec: number): void {
    const list = this.enemies.active;
    tickEnemyAuras(list);
    for (let i = list.length - 1; i >= 0; i--) {
      const enemy = list[i];
      if (!enemy) continue;
      const reached = enemy.advance(dtSec);
      if (reached) {
        this.enemies.releaseAt(i);
        if (!this.stressMode) {
          this.lives = Math.max(0, this.lives - (enemy.def?.boss ? 5 : 1));
          this.hudDirty = true;
          if (this.lives <= 0) this.setOutcome("lost");
        }
      }
    }
  }

  private stepTowers(dtSec: number): void {
    const enemies = this.enemies.active;
    for (let t = 0; t < this.towers.length; t++) {
      const tower = this.towers[t];
      if (!tower) continue;
      tower.cooldown -= dtSec;
      if (enemies.length === 0) continue;
      const resolved = tower.resolved;
      if (resolved.behaviour === "none" || resolved.attackRate <= 0) continue;
      let safety = 0;
      while (tower.cooldown <= 0 && safety < 8) {
        safety += 1;
        const target = findTarget(tower.x, tower.y, resolved.range, enemies, tower.priority);
        if (!target) break;
        this.fire(t, tower, resolved, target, enemies);
        tower.cooldown += 1 / resolved.attackRate;
      }
    }
  }

  private fire(index: number, tower: PlacedTower, resolved: ResolvedAttack, target: Enemy, enemies: Enemy[]): void {
    playSpriteAnim(tower.sprite, TOWERS[tower.id].attackAnim, false);
    if (!this.stressMode) {
      // Subtle tower recoil punch
      tower.sprite.y = tower.y - 7;
      this.tweens.add({ targets: tower.sprite, y: tower.y - 4, duration: 90, ease: "Quad.Out" });
    }
    if (resolved.behaviour === "nova") {
      this.fireNova(index, resolved, target, enemies);
      this.lastVolleyCount = 0;
      return;
    }
    if (resolved.behaviour === "chain" && resolved.projectileSpeed <= 0) {
      this.fireInstantChain(index, tower, resolved, target, enemies);
      this.lastVolleyCount = 0;
      return;
    }
    this.fireProjectiles(index, tower, resolved, target);
  }

  private fireProjectiles(index: number, tower: PlacedTower, resolved: ResolvedAttack, target: Enemy): void {
    const n = resolved.projectileCount;
    const base = Math.atan2(target.y - tower.y, target.x - tower.x);
    const spread = 0.28;
    const mid = (n - 1) / 2;
    for (let i = 0; i < n; i++) {
      const angle = n === 1 ? base : base + (i - mid) * spread;
      const speed = resolved.projectileSpeed;
      const vx = Math.cos(angle) * speed;
      const vy = Math.sin(angle) * speed;
      const home = n === 1 || i === Math.round(mid);
      this.projectiles.spawn(
        tower.x,
        tower.y - 6,
        target,
        resolved.damage,
        speed,
        vx,
        vy,
        resolved.pierceCount,
        resolved.chainCount,
        home,
        resolved.texture,
        0xffffff,
        index,
        resolved.convertToCold,
      );
    }
    this.lastVolleyCount = n;
  }

  private dealDamage(enemy: Enemy, rawDamage: number, convertToCold: number, ownerIndex: number): void {
    const crit = !this.stressMode && Math.random() < 0.12;
    const dmg = crit ? rawDamage * 1.5 : rawDamage;
    if (!this.stressMode) {
      this.dmgText.spawn(enemy.x, enemy.y, dmg, { crit, cold: convertToCold >= 0.25 });
    }
    if (enemy.applyDamage(dmg, convertToCold)) this.killEnemy(enemy, ownerIndex);
  }

  private fireNova(index: number, resolved: ResolvedAttack, target: Enemy, enemies: Enemy[]): void {
    this.novas.spawn(target.x, target.y, resolved.novaRadius, Palette.coldBright);
    this.spawnImpact(target.x, target.y, "frost-bolt", resolved.convertToCold);
    const n = collectInRadius(target.x, target.y, resolved.novaRadius, enemies, this.novaHits, 64);
    for (let i = 0; i < n; i++) {
      const e = this.novaHits[i];
      if (!e || !e.alive) continue;
      this.dealDamage(e, resolved.damage, Math.max(0.5, resolved.convertToCold), index);
    }
  }

  private fireInstantChain(
    index: number,
    tower: PlacedTower,
    resolved: ResolvedAttack,
    first: Enemy,
    enemies: Enemy[],
  ): void {
    let x = tower.x;
    let y = tower.y - 6;
    let current: Enemy | null = first;
    let marks = 0;
    for (let i = 0; i < this.chainMarks.length; i++) this.chainMarks[i] = null;
    const jumps = 1 + resolved.chainCount;
    for (let j = 0; j < jumps && current; j++) {
      if (marks < this.chainMarks.length) {
        this.chainMarks[marks] = current;
        marks += 1;
      }
      this.beams.spawn(x, y, current.x, current.y, Palette.lightning, "spark-beam", 0.15);
      const nx = current.x;
      const ny = current.y;
      this.spawnImpact(nx, ny, "spark-bolt", resolved.convertToCold);
      this.dealDamage(current, resolved.damage, resolved.convertToCold, index);
      x = nx;
      y = ny;
      current = findChainTarget(x, y, enemies, this.chainMarks, marks);
    }
  }

  private stepProjectiles(dtSec: number): void {
    const list = this.projectiles.active;
    const enemies = this.enemies.active;
    for (let i = list.length - 1; i >= 0; i--) {
      const proj = list[i];
      if (!proj) continue;
      proj.step(dtSec, enemies);
      const hit = proj.hitEnemy;
      if (hit && hit.alive) {
        this.spawnImpact(hit.x, hit.y, proj.texture, proj.convertToCold);
        this.dealDamage(hit, proj.damage, proj.convertToCold, proj.ownerIndex);
      }
      if (!proj.alive) this.projectiles.releaseAt(i);
    }
  }

  private spawnImpact(x: number, y: number, texture: string, convertToCold = 0): void {
    if (this.stressMode) return;
    this.fx.spawn(x, y, impactAnimFor(texture, convertToCold), 18);
  }

  private killEnemy(enemy: Enemy, ownerIndex: number): void {
    const reward = Math.round((enemy.def?.goldReward ?? 0) * (enemy.goldMult ?? 1));
    const puffX = enemy.x;
    const puffY = enemy.y;
    const puffSize = enemy.def?.display ?? 24;
    const split = enemy.splitOnDeath && enemy.def && !this.stressMode;
    const splitDef = split ? enemy.def : null;
    const splitDist = enemy.dist;
    const splitPath = enemy.path;
    const childHpMult = split && enemy.def ? Math.max(1, Math.round(enemy.maxHp * 0.4)) / enemy.def.maxHp : 0;

    const list = this.enemies.active;
    const idx = list.indexOf(enemy);
    if (idx >= 0) this.enemies.releaseAt(idx);
    else enemy.release();

    if (!this.stressMode) this.fx.spawn(puffX, puffY, "death-puff", puffSize);

    if (splitDef && splitPath) {
      for (let s = 0; s < 2; s++) {
        const child = this.enemies.spawn(splitDef, {
          hpMult: childHpMult,
          speedMult: speedScale(this.depth),
          goldMult: 0,
          rarity: "normal",
          mods: [],
          startDist: Math.max(0, splitDist + (s === 0 ? -12 : 12)),
          path: splitPath,
        });
        child.splitOnDeath = false;
      }
    }

    if (this.stressMode) return;
    const tower = this.towers[ownerIndex];
    const goldMult = tower?.resolved.goldMult ?? 1;
    if (reward > 0) {
      const gained = Math.max(1, Math.round(reward * goldMult));
      this.gold += gained;
      this.hudDirty = true;
    }

    const rarity = enemy.rarity ?? "normal";
    if (this.dropGuarantee === "relic") {
      this.spoils.push({ kind: "relic", item: makeRelic("gate-seal", "magic", Math.max(1, this.depth * 2)) });
    } else if (this.dropGuarantee !== "off") {
      const allowed = allowedDropsFor(getProfile().highestDepthCleared, getProfile().clearedAtlasNodes);
      const forced = rollKillDrops("unique", this.depth, Math.random, allowed);
      const hit = forced.find((d) => d.kind === this.dropGuarantee);
      if (hit) this.spoils.push(hit);
    } else {
      const drops = rollKillDrops(rarity, this.depth, Math.random, allowedDropsFor(getProfile().highestDepthCleared, getProfile().clearedAtlasNodes));
      for (let i = 0; i < drops.length; i++) this.spoils.push(drops[i]!);
    }

    if (tower) {
      grantSocketXp(tower.sockets, reward);
      this.recompute(tower);
    }
  }

  private setOutcome(outcome: Outcome): void {
    if (this.outcome !== "playing") return;
    this.outcome = outcome;
    this.waves.active = false;
    this.padRing.close();
    this.clearSelection();
    if (this.panel.visible) this.panel.hide();
    if (outcome === "won") {
      const ratio = this.maxLives > 0 ? this.lives / this.maxLives : 1;
      this.starsEarned = ratio >= 0.9 ? 3 : ratio >= 0.5 ? 2 : 1;
      awardBreachClear(this.depth, this.stage.id, this.starsEarned);
    }
    this.hudDirty = true;
    if (this.spoils.length > 0) this.spoilsOverlay.show(this.spoils);
  }

  private hudArgs(): HudArgs {
    const dome = DOMES[this.stage.domeId];
    return {
      gold: this.gold,
      lives: this.lives,
      maxLives: this.maxLives,
      stageTitle: `${dome.name} · ${this.stage.index}. ${this.stage.name}`,
      depth: this.depth,
      depthLabel: difficultyLabel(this.depth),
      depthPips: pipText(this.depth),
      wave: this.waves.waveNumber,
      totalWaves: this.waves.totalWaves,
      waveActive: this.waves.active,
      canStart: this.canCallWave(),
      earlyBonus: this.earlyCallBonus(),
      speedMult: this.speedMult,
      paused: this.paused,
      towers: this.towers.length,
      enemiesAlive: this.enemies.livingCount,
      outcome: this.outcome,
      starsEarned: this.starsEarned,
      spoilsCount: this.spoils.length,
      hasNext: nextStageId(this.stage.id) !== null,
    };
  }

  private modalOpen(): boolean {
    return (
      this.shop.visible ||
      this.spoilsOverlay.visible ||
      this.help.visible ||
      this.battleHint.visible ||
      this.shopHint.visible
    );
  }

  private syncPadHighlights(): void {
    const building = this.outcome === "playing" && (!!this.selectedBuild || this.dockAttention);
    this.padRing.setBuildPulse(building);
    this.padRing.setSelectedPad(this.inspected?.padId ?? null);
    if (this.inspected && this.towers.includes(this.inspected)) {
      const tw = this.inspected;
      this.padRing.showRange(tw.x, tw.y, tw.resolved.range, TOWERS[tw.id].accent);
    } else if (!this.dragSnapPad) {
      this.padRing.hideRange();
    }
  }

  private clearSelection(): void {
    this.selectedBuild = null;
    this.inspected = null;
    this.sigilPickerOpen = false;
    this.dockAttention = false;
    this.dragSnapPad = null;
    this.padRing.setSnapPad(null);
    if (this.panel.visible) this.panel.hide();
    this.syncPadHighlights();
  }

  private inspectTower(tower: PlacedTower): void {
    this.selectedBuild = null;
    this.dockAttention = false;
    this.inspected = tower;
    this.lastTower = tower;
    this.sigilPickerOpen = false;
    this.syncPadHighlights();
  }

  private nearestEmptyPad(x: number, y: number, radius: number): TowerPadDef | null {
    let best: TowerPadDef | null = null;
    let bestD = radius * radius;
    for (const pad of this.stage.pads) {
      if (this.towerOnPad(pad.id)) continue;
      const d = (pad.x - x) * (pad.x - x) + (pad.y - y) * (pad.y - y);
      if (d <= bestD) {
        bestD = d;
        best = pad;
      }
    }
    return best;
  }

  private makeBattleBridge(): BattleBridge {
    return {
      state: () => {
        const a = this.hudArgs();
        const startLabel =
          this.outcome !== "playing"
            ? this.outcome === "won"
              ? "CLEARED"
              : "FALLEN"
            : a.canStart
              ? a.earlyBonus > 0
                ? `EARLY WAVE +${a.earlyBonus}g`
                : a.wave === 0
                  ? "START WAVE 1"
                  : `CALL WAVE ${a.wave + 1}`
              : "INCOMING…";
        let selected = null;
        const tw = this.inspected;
        if (tw && this.towers.includes(tw)) {
          const def = TOWERS[tw.id];
          const cost = upgradeCost(def, tw.tier);
          const maxed = tw.tier >= MAX_TOWER_TIER;
          const sigil = tw.sockets[0];
          selected = {
            padId: tw.padId,
            id: tw.id,
            name: def.name,
            tier: tw.tier,
            dps: tw.resolved.damage * tw.resolved.attackRate * Math.max(1, tw.resolved.projectileCount),
            range: tw.resolved.range,
            sigil: sigil ? gemName(sigil) : "No Sigil",
            priority: tw.priority.charAt(0).toUpperCase() + tw.priority.slice(1),
            upgradeCost: cost,
            canUpgrade: !maxed && this.gold >= cost,
            maxed,
            refund: sellRefund(tw.investedGold),
          };
        }
        const sigils: SigilChoice[] = [];
        if (this.sigilPickerOpen && tw && this.towers.includes(tw)) {
          const cur = tw.sockets[0];
          if (cur) sigils.push({ uid: cur.uid, name: gemName(cur), level: cur.level, equipped: true, fits: true });
          for (const g of getProfile().sigilInventory) {
            if (g.kind !== "sigil") continue;
            const fits = isSigilId(g.defId) && sigilFitsFrame(SIGILS[g.defId].tags, TOWERS[tw.id].tags);
            sigils.push({ uid: g.uid, name: gemName(g), level: g.level, equipped: false, fits });
          }
        }
        return {
          gold: this.gold,
          lives: this.lives,
          wave: a.wave,
          totalWaves: a.totalWaves,
          stageTitle: `${a.stageTitle} · D${a.depth}`,
          speedMult: this.speedMult,
          paused: this.paused,
          outcome: this.outcome,
          stars: this.starsEarned,
          spoils: this.spoils.length,
          hasNext: a.hasNext,
          canStart: a.canStart && !this.paused,
          startLabel,
          modalOpen: this.modalOpen(),
          hintOpen: this.battleHint.visible,
          sigilPickerOpen: this.sigilPickerOpen && !!selected,
          selectedBuild: this.selectedBuild,
          selected,
          sigils,
        };
      },
      selectBuild: (id) => {
        if (this.outcome !== "playing") return;
        this.inspected = null;
        this.sigilPickerOpen = false;
        this.dockAttention = false;
        if (id && this.gold < TOWERS[id].cost) return;
        this.selectedBuild = id;
        this.syncPadHighlights();
      },
      dragMove: (id, cx, cy, snapWorld) => {
        if (this.outcome !== "playing") return;
        const w = clientToWorld(cx, cy);
        this.padRing.setBuildPulse(true);
        if (!w) return;
        const pad = this.nearestEmptyPad(w.x, w.y, snapWorld);
        this.dragSnapPad = pad;
        this.padRing.setSnapPad(pad?.id ?? null);
        const def = TOWERS[id];
        if (pad) this.padRing.showRange(pad.x, pad.y, def.stats.range, def.accent);
        else if (w.y < 672 && w.y > 0 && w.x > 0 && w.x < 960) this.padRing.showRange(w.x, w.y, def.stats.range, def.accent);
        else this.padRing.hideRange();
      },
      dragEnd: () => {
        this.dragSnapPad = null;
        this.padRing.setSnapPad(null);
        this.syncPadHighlights();
      },
      dropAt: (id, cx, cy, snapWorld) => {
        if (this.outcome !== "playing") return false;
        const w = clientToWorld(cx, cy);
        if (!w) return false;
        const pad = this.nearestEmptyPad(w.x, w.y, snapWorld);
        if (!pad) return false;
        const ok = this.tryBuildOnPad(pad, id);
        if (ok) {
          this.selectedBuild = null;
          this.inspected = null;
          this.dockAttention = false;
        }
        this.syncPadHighlights();
        return ok;
      },
      startWave: () => {
        this.tryStartWave();
      },
      toggleSpeed: () => this.toggleSpeed(),
      togglePause: () => this.togglePause(),
      menu: () => this.returnToMenu(),
      upgrade: () => {
        if (this.inspected && this.tryUpgrade(this.inspected)) this.syncPadHighlights();
      },
      cycleTarget: () => {
        if (this.inspected) this.cycleTarget(this.inspected);
      },
      sell: () => {
        if (this.inspected) this.trySell(this.inspected);
        this.clearSelection();
      },
      openSigils: () => {
        if (this.inspected && sigilSwapUnlocked(unlockProgress())) this.sigilPickerOpen = true;
      },
      chooseSigil: (uid) => {
        if (this.inspected && this.trySwapSigil(this.inspected, uid)) {
          this.sigilPickerOpen = false;
          this.syncPadHighlights();
        }
      },
      closeSigils: () => {
        this.sigilPickerOpen = false;
      },
      closeSelection: () => this.clearSelection(),
      dismissHint: () => {
        this.battleHint.hide();
        markBattleHintSeen();
        this.hudDirty = true;
      },
      next: () => this.enterNextStage(),
      campaign: () => this.returnToCampaign(),
      bastion: () => this.returnToBastion(),
    };
  }

  private exposeDebugHook(): void {
    const toSnap = (g: GemInstance): GemSnap => ({
      uid: g.uid,
      defId: g.defId,
      kind: g.kind,
      level: g.level,
      xp: g.xp,
    });
    const toSocketList = (sockets: readonly (GemInstance | null)[]): (GemSnap | null)[] =>
      sockets.map((g) => (g ? toSnap(g) : null));

    const getState = (): GameSnapshot => ({
      ready: true,
      scene: "game",
      gold: this.gold,
      lives: this.lives,
      depth: this.depth,
      depthLabel: difficultyLabel(this.depth),
      depthPips: pipText(this.depth),
      atlasNodeId: this.stage.id,
      layoutId: this.stage.id,
      domeId: this.stage.domeId,
      stageIndex: this.stage.index,
      padCount: this.stage.pads.length,
      wave: this.waves.waveNumber,
      totalWaves: this.waves.totalWaves,
      waveActive: this.waves.active,
      enemiesAlive: this.enemies.livingCount,
      towers: this.towers.length,
      projectilesAlive: this.projectiles.active.length,
      peakProjectiles: this.peakProjectiles,
      lastVolleyCount: this.lastVolleyCount,
      outcome: this.outcome,
      starsEarned: this.starsEarned,
      fps: Math.round(this.fpsEma * 10) / 10,
      helpVisible: this.help.visible,
      panelOpen: this.panel.visible || this.padRing.visible,
      inventory: getProfile().sigilInventory.map(toSnap),
      lastTower: this.lastTower
        ? {
            id: this.lastTower.id,
            tier: this.lastTower.tier,
            priority: this.lastTower.priority,
            sockets: toSocketList(this.lastTower.sockets),
            resolved: { ...this.lastTower.resolved },
          }
        : null,
      spoilsCount: this.spoils.length,
      shopOpen: this.shop.visible,
    });

    window.__towerForge = {
      ready: true,
      scene: "game",
      placeTower: (padIndex: number, _unused: number, towerId?: string) => {
        const id: TowerId = towerId && isTowerId(towerId) ? towerId : "ember-spire";
        const pad = this.stage.pads[padIndex] ?? this.stage.pads[0];
        return pad ? this.tryBuildOnPad(pad, id) : false;
      },
      buildOnPad: (padIndex: number, towerId?: string) => {
        const id: TowerId = towerId && isTowerId(towerId) ? towerId : "ember-spire";
        const pad = this.stage.pads[padIndex];
        return pad ? this.tryBuildOnPad(pad, id) : false;
      },
      upgradeTower: (index = 0) => {
        const t = this.towers[index];
        return t ? this.tryUpgrade(t) : false;
      },
      cycleTarget: (index = 0) => {
        const t = this.towers[index];
        if (!t) return null;
        this.cycleTarget(t);
        return t.priority;
      },
      startWave: () => this.tryStartWave(),
      getState,
      firstBuildableNearPath: () => ({ col: 0, row: 0 }),
      getPads: () => this.stage.pads.map((p) => ({ id: p.id, x: p.x, y: p.y })),
      stress: (count: number) => {
        this.stressMode = true;
        this.waves.active = false;
        const route = this.routes[0]!;
        const len = route.totalLen;
        for (let i = 0; i < count; i++) {
          const id: EnemyId = i % 5 === 0 ? "brute" : i % 3 === 0 ? "stalker" : "wretch";
          const enemy = this.enemies.spawn(ENEMIES[id], { path: route });
          enemy.setDist((i / Math.max(1, count)) * (len * 0.85));
        }
        return { spawned: this.enemies.livingCount, fps: Math.round(this.fpsEma * 10) / 10 };
      },
      enemyPositions: () =>
        this.enemies.active.map((e) => ({ x: e.x, y: e.y, progress: e.progress, hp: e.hp })),
      openPanel: (index: number) => {
        const t = this.towers[index] ?? this.towers[0];
        if (!t) return false;
        this.panel.show(t);
        return true;
      },
      closePanel: () => {
        this.panel.hide();
        this.padRing.close();
      },
      dismissHelp: () => {
        this.help.dismiss();
      },
      hoveredUiLabels,
      getUiRects: () => ({
        game: { w: GAME_WIDTH, h: GAME_HEIGHT },
        scene: "game",
        helpVisible: this.help.visible,
        helpDismiss: this.help.dismissRect(),
        startWave: this.hud.startRect,
        inscribe: this.hud.inscribeRect,
        towers: {},
        pads: this.stage.pads.map((p) => ({ id: p.id, x: p.x - 22, y: p.y - 22, w: 44, h: 44 })),
        ringButtons: this.padRing.getButtonRects(),
        speedButton: this.hud.speedRect,
        pauseButton: this.hud.pauseRect,
        returnToBastion: this.outcome !== "playing" ? this.hud.returnRect : null,
        next: this.outcome === "won" ? this.hud.nextRect : null,
        campaignButton: this.outcome !== "playing" ? this.hud.campaignRect : null,
        menuButton: this.hud.menuRect,
        battleHintOk: this.battleHint.visible ? this.battleHint.okRect : null,
        shopHelpOk: this.shopHint.visible ? this.shopHint.okRect : null,
        shop: this.shop.visible ? { offers: this.shop.offerBuyRects, close: this.shop.closeRect, panel: this.shop.panelRect } : null,
        spoilsTake: this.spoilsOverlay.visible ? this.spoilsOverlay.takeRect : null,
        panel: this.panel.rects(),
      }),
      socketByDef: (towerIndex: number, _unused: number, defId: string) => {
        const tower = this.towers[towerIndex] ?? this.towers[0];
        if (!tower) return false;
        const g = getProfile().sigilInventory.find((item) => item.defId === defId);
        if (!g) return false;
        return this.trySwapSigil(tower, g.uid);
      },
      getProfile: () => getProfile(),
      forceOutcome: (o: "won" | "lost") => this.setOutcome(o),
      getSpoils: () => this.spoils,
      collectSpoils: () => {
        collectSpoils(this.spoils);
        this.spoils = [];
      },
      giveRelic: (defId?: string, rarity?: RelicRarity) => {
        const r = makeRelic((defId as RelicId) ?? "gate-seal", rarity ?? "magic", Math.max(1, this.depth * 2));
        getProfile().relicInventory.push(r);
        persistProfile();
        return r;
      },
      guaranteeDrop: (kind = "off") => {
        this.dropGuarantee = kind;
      },
      shopOffers: () => this.shop.currentOffers,
      buyShop: (index: number) => this.shop.buy(index),
      openShop: () => this.openShop(),
      guaranteeRarity: (rarity = "off") => {
        this.forceRarity = rarity;
      },
      spawnModified: (rarity = "rare") => {
        this.spawnEnemy("brute", rarity);
        const e = this.enemies.active[this.enemies.active.length - 1];
        return e ? { rarity: e.rarity, mods: [...e.mods], maxHp: e.maxHp, maxShield: e.maxShield } : null;
      },
      setTimeScale: (scale: number) => {
        if (Number.isFinite(scale) && scale > 0) this.timeScale = Math.min(12, scale);
      },
      setHighestDepthCleared: (depth: number) => {
        setHighestDepthCleared(depth);
      },
      unlockAllDomes: () => unlockAllCampaignStages(),
      previewDepth: (depth: number) => depthPreview(depth),
    };
  }
}

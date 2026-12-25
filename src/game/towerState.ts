import type Phaser from "phaser";
import type { GemInstance } from "../data/items";
import type { ResolvedAttack } from "../data/stats";
import type { TargetPriority, TowerId } from "../data/towers";

export type PlacedTower = {
  padId: string;
  id: TowerId;
  x: number;
  y: number;
  tier: number;
  investedGold: number;
  priority: TargetPriority;
  sockets: (GemInstance | null)[];
  resolved: ResolvedAttack;
  cooldown: number;
  sprite: Phaser.GameObjects.Sprite;
  shadow: Phaser.GameObjects.Ellipse;
  tierGfx: Phaser.GameObjects.Graphics;
  rangeGfx: Phaser.GameObjects.Graphics;
  badge: Phaser.GameObjects.Image;
};

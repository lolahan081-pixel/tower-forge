import Phaser from "phaser";

class FloatingDamage {
  alive = false;
  life = 0;
  maxLife = 0.55;
  vy = -34;
  text: Phaser.GameObjects.Text;

  constructor(scene: Phaser.Scene) {
    this.text = scene.add
      .text(0, 0, "", {
        font: 'bold 14px Georgia, "Times New Roman", serif',
        color: "#fff2d0",
        stroke: "#0a070b",
        strokeThickness: 3,
      })
      .setOrigin(0.5)
      .setDepth(14)
      .setVisible(false);
  }

  reset(x: number, y: number, label: string, color: string, scale = 1): void {
    this.alive = true;
    this.maxLife = 0.55;
    this.life = this.maxLife;
    this.vy = -38;
    this.text
      .setText(label)
      .setColor(color)
      .setScale(scale)
      .setPosition(x, y)
      .setAlpha(1)
      .setVisible(true);
  }

  step(dtSec: number): boolean {
    if (!this.alive) return false;
    this.life -= dtSec;
    if (this.life <= 0) {
      this.release();
      return true;
    }
    this.text.y += this.vy * dtSec;
    this.vy *= 0.92;
    const t = this.life / this.maxLife;
    this.text.setAlpha(t < 0.35 ? t / 0.35 : 1);
    return false;
  }

  release(): void {
    this.alive = false;
    this.text.setVisible(false);
  }
}

/** Zero-allocation pooled floating damage / gold numbers. */
export class DamageTextPool {
  private readonly free: FloatingDamage[] = [];
  readonly active: FloatingDamage[] = [];
  private readonly maxActive: number;

  constructor(
    private readonly scene: Phaser.Scene,
    prewarm = 32,
    maxActive = 40,
  ) {
    this.maxActive = maxActive;
    for (let i = 0; i < prewarm; i++) this.free.push(new FloatingDamage(scene));
  }

  spawn(x: number, y: number, amount: number, opts?: { crit?: boolean; cold?: boolean; gold?: boolean }): void {
    if (this.active.length >= this.maxActive) return;
    const node = this.free.pop() ?? new FloatingDamage(this.scene);
    const val = Math.max(1, Math.round(amount));
    const jitterX = (Math.random() - 0.5) * 14;
    if (opts?.gold) {
      node.reset(x + jitterX, y - 14, `+${val}g`, "#f5d76e", 1.05);
    } else if (opts?.crit) {
      node.reset(x + jitterX, y - 16, `${val}!`, "#ffd452", 1.25);
    } else if (opts?.cold) {
      node.reset(x + jitterX, y - 12, `${val}`, "#9ee6ff", 0.98);
    } else {
      node.reset(x + jitterX, y - 12, `${val}`, "#f8efe0", 0.95);
    }
    this.active.push(node);
  }

  step(dtSec: number): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const n = this.active[i];
      if (n && n.step(dtSec)) {
        const last = this.active.length - 1;
        this.active[i] = this.active[last]!;
        this.active.pop();
        this.free.push(n);
      }
    }
  }

  releaseAll(): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const n = this.active[i];
      if (!n) continue;
      n.release();
      this.free.push(n);
      this.active.pop();
    }
  }
}

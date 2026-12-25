export type EnemyId =
  | "wretch"
  | "stalker"
  | "brute"
  | "cinder-warden"
  | "mire-matriarch"
  | "hollow-sovereign";

export type EnemyDef = {
  id: EnemyId;
  name: string;
  maxHp: number;
  /** Pixels per second along the path. */
  speed: number;
  goldReward: number;
  radius: number;
  color: number;
  accent: number;
  outline: number;
  sprite: string;
  walkAnim: string;
  display: number;
  boss?: boolean;
};

export const ENEMIES: Record<EnemyId, EnemyDef> = {
  wretch: {
    id: "wretch",
    name: "Ash Wretch",
    maxHp: 24,
    speed: 68,
    goldReward: 8,
    radius: 10,
    color: 0x3b1d22,
    accent: 0xd94836,
    outline: 0x10080a,
    sprite: "wretch",
    walkAnim: "wretch-walk",
    display: 24,
  },
  stalker: {
    id: "stalker",
    name: "Mire Stalker",
    maxHp: 19,
    speed: 102,
    goldReward: 9,
    radius: 9,
    color: 0x1e3830,
    accent: 0x52d68a,
    outline: 0x0a1410,
    sprite: "wretch",
    walkAnim: "wretch-walk",
    display: 22,
  },
  brute: {
    id: "brute",
    name: "Iron Brute",
    maxHp: 82,
    speed: 40,
    goldReward: 16,
    radius: 15,
    color: 0x2a2430,
    accent: 0xa83842,
    outline: 0x0c0a0e,
    sprite: "brute",
    walkAnim: "brute-walk",
    display: 34,
  },
  "cinder-warden": {
    id: "cinder-warden",
    name: "Cinder Warden",
    maxHp: 460,
    speed: 32,
    goldReward: 90,
    radius: 22,
    color: 0x3d1c12,
    accent: 0xff8c32,
    outline: 0x140804,
    sprite: "hollow-sovereign",
    walkAnim: "hollow-sovereign-walk",
    display: 48,
    boss: true,
  },
  "mire-matriarch": {
    id: "mire-matriarch",
    name: "Mire Matriarch",
    maxHp: 640,
    speed: 30,
    goldReward: 110,
    radius: 23,
    color: 0x1b2e26,
    accent: 0x8a52e0,
    outline: 0x08100c,
    sprite: "hollow-sovereign",
    walkAnim: "hollow-sovereign-walk",
    display: 50,
    boss: true,
  },
  "hollow-sovereign": {
    id: "hollow-sovereign",
    name: "Hollow Sovereign",
    maxHp: 820,
    speed: 29,
    goldReward: 140,
    radius: 24,
    color: 0x181020,
    accent: 0xe8c547,
    outline: 0x08040c,
    sprite: "hollow-sovereign",
    walkAnim: "hollow-sovereign-walk",
    display: 52,
    boss: true,
  },
};

export function isEnemyId(value: string): value is EnemyId {
  return Object.prototype.hasOwnProperty.call(ENEMIES, value);
}

export function isBossEnemy(id: EnemyId): boolean {
  return ENEMIES[id].boss === true;
}

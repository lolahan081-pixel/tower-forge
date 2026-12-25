import { minDistToRoutes, routesForControlPaths, type PathRoute, type Vec2 } from "../sim/path";
import type { EnemyId } from "./enemies";

export type DomeId = "ashen-vale" | "blighted-mire" | "obsidian-spire";

export type WaveTheme = "standard" | "swarm" | "armored" | "split" | "boss";

export type BiomePalette = {
  groundBase: string;
  groundAccent: string;
  groundPatch: string;
  roadBorder: string;
  roadFill: string;
  roadCenter: string;
  roadSpeck: string;
  propPrimary: string;
  propSecondary: string;
  propOutline: string;
  waterColor: string;
  waterEdge: string;
  portalGlow: string;
  portalCore: string;
  mapBg: string;
  mapRidge: string;
  trailColor: string;
  accentHex: string;
  accentNum: number;
};

export type DomeDef = {
  id: DomeId;
  index: number;
  name: string;
  subtitle: string;
  bossId: EnemyId;
  bossName: string;
  palette: BiomePalette;
};

export type TowerPadDef = {
  id: string;
  x: number;
  y: number;
};

export type StageDef = {
  id: string;
  domeId: DomeId;
  index: number; // 1..12
  name: string;
  flavor: string;
  depth: number; // 1..10
  waves: number;
  waveTheme: WaveTheme;
  bossId?: EnemyId;
  mapPos: Vec2;
  /** Smooth Catmull-Rom control points in board space (x: 0..960, y: 44..660). */
  paths: readonly (readonly Vec2[])[];
  /** Curated strategic tower build pads (10..15 per stage). */
  pads: readonly TowerPadDef[];
  /** Deterministic seed for biome props (trees, ruins, pools, rocks). */
  propSeed: number;
};

export const DOME_IDS: readonly DomeId[] = ["ashen-vale", "blighted-mire", "obsidian-spire"];

export const DOMES: Record<DomeId, DomeDef> = {
  "ashen-vale": {
    id: "ashen-vale",
    index: 1,
    name: "Ashen Vale",
    subtitle: "Scorched borderlands, autumn pines & old ember roads",
    bossId: "cinder-warden",
    bossName: "Cinder Warden",
    palette: {
      groundBase: "#242a1e",
      groundAccent: "#2c3424",
      groundPatch: "#1d2218",
      roadBorder: "#1d1610",
      roadFill: "#69553e",
      roadCenter: "#7d684e",
      roadSpeck: "#4d3c2b",
      propPrimary: "#5e3d24",
      propSecondary: "#9b5626",
      propOutline: "#120d0a",
      waterColor: "#20343e",
      waterEdge: "#3a5662",
      portalGlow: "#e86a2a",
      portalCore: "#ffcf70",
      mapBg: "#25291f",
      mapRidge: "#343b2a",
      trailColor: "#c99b52",
      accentHex: "#e89844",
      accentNum: 0xe89844,
    },
  },
  "blighted-mire": {
    id: "blighted-mire",
    index: 2,
    name: "Blighted Mire",
    subtitle: "Misty emerald-purple swamplands & sunken monoliths",
    bossId: "mire-matriarch",
    bossName: "Mire Matriarch",
    palette: {
      groundBase: "#182422",
      groundAccent: "#1f2e2b",
      groundPatch: "#141d1c",
      roadBorder: "#111818",
      roadFill: "#46514b",
      roadCenter: "#59665e",
      roadSpeck: "#313b36",
      propPrimary: "#234237",
      propSecondary: "#4e3963",
      propOutline: "#0b1110",
      waterColor: "#1d4039",
      waterEdge: "#3e7869",
      portalGlow: "#7e4ce0",
      portalCore: "#b6f0c8",
      mapBg: "#172322",
      mapRidge: "#233633",
      trailColor: "#78b896",
      accentHex: "#6ed6a4",
      accentNum: 0x6ed6a4,
    },
  },
  "obsidian-spire": {
    id: "obsidian-spire",
    index: 3,
    name: "Obsidian Spire",
    subtitle: "Volcanic basalt ridges, magma fissures & the Sovereign's road",
    bossId: "hollow-sovereign",
    bossName: "Hollow Sovereign",
    palette: {
      groundBase: "#1b171c",
      groundAccent: "#241e26",
      groundPatch: "#141016",
      roadBorder: "#0d090e",
      roadFill: "#3d333b",
      roadCenter: "#50424d",
      roadSpeck: "#292028",
      propPrimary: "#2f2733",
      propSecondary: "#c4451c",
      propOutline: "#0a070c",
      waterColor: "#a82d14",
      waterEdge: "#f28a30",
      portalGlow: "#e84a27",
      portalCore: "#ffe070",
      mapBg: "#1c151b",
      mapRidge: "#2d212b",
      trailColor: "#e86a38",
      accentHex: "#f27a44",
      accentNum: 0xf27a44,
    },
  },
};

function pt(x: number, y: number): Vec2 {
  return { x, y };
}

/**
 * Deterministically generate 10..15 strategic tower build pads along bends,
 * inner curves, forks, and choke points of a stage's smooth spline routes.
 * Guarantees zero overlap with any road, portal, keep, HUD, or sibling pad.
 */
function buildStrategicPads(
  stageId: string,
  paths: readonly (readonly Vec2[])[],
  targetCount: number,
  seed: number,
): TowerPadDef[] {
  const routes: PathRoute[] = routesForControlPaths(paths, 8);
  const portals: Vec2[] = [];
  for (const r of routes) {
    if (r.pointCount > 0) {
      portals.push({ x: r.pointsX[0]!, y: r.pointsY[0]! });
      portals.push({ x: r.pointsX[r.pointCount - 1]!, y: r.pointsY[r.pointCount - 1]! });
    }
  }

  // Score candidate points along normals of every route segment so pads hug
  // curves, inner pockets, and multi-lane choke points.
  type Candidate = { x: number; y: number; score: number };
  const candidates: Candidate[] = [];
  const offsets = [54, -54, 68, -68, 84, -84];

  for (let rIdx = 0; rIdx < routes.length; rIdx++) {
    const route = routes[rIdx]!;
    const stride = Math.max(4, Math.floor(route.pointCount / 28));
    for (let i = 3; i < route.pointCount - 3; i += stride) {
      const px = route.pointsX[i]!;
      const py = route.pointsY[i]!;
      const prevX = route.pointsX[Math.max(0, i - 2)]!;
      const prevY = route.pointsY[Math.max(0, i - 2)]!;
      const nextX = route.pointsX[Math.min(route.pointCount - 1, i + 2)]!;
      const nextY = route.pointsY[Math.min(route.pointCount - 1, i + 2)]!;
      const tx = nextX - prevX;
      const ty = nextY - prevY;
      const tLen = Math.hypot(tx, ty) || 1;
      const nx = -ty / tLen;
      const ny = tx / tLen;

      for (const off of offsets) {
        const cx = Math.round(px + nx * off);
        const cy = Math.round(py + ny * off);
        if (cx < 58 || cx > 902 || cy < 82 || cy > 632) continue;
        const dRoad = minDistToRoutes(cx, cy, routes);
        if (dRoad < 46 || dRoad > 112) continue;

        let nearPortal = false;
        for (const p of portals) {
          if (Math.hypot(cx - p.x, cy - p.y) < 64) {
            nearPortal = true;
            break;
          }
        }
        if (nearPortal) continue;

        // Score higher when covering more road points within ~145px (inner bends & forks!)
        let coverage = 0;
        for (let rr = 0; rr < routes.length; rr++) {
          const rt = routes[rr]!;
          for (let k = 0; k < rt.pointCount; k += 2) {
            const dx = cx - rt.pointsX[k]!;
            const dy = cy - rt.pointsY[k]!;
            if (dx * dx + dy * dy <= 145 * 145) coverage += 1;
          }
        }
        // Slight deterministic tie-breaker
        const jitter = (((cx * 31 + cy * 17 + seed * 13) & 0xff) / 255) * 2.5;
        const idealDistBonus = 18 - Math.abs(dRoad - 58) * 0.35;
        candidates.push({ x: cx, y: cy, score: coverage + idealDistBonus + jitter });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  const chosen: TowerPadDef[] = [];
  const minPadDist = 66;
  const pickPass = (minDist: number): void => {
    for (const c of candidates) {
      if (chosen.length >= targetCount) break;
      let ok = true;
      for (const p of chosen) {
        if (Math.hypot(c.x - p.x, c.y - p.y) < minDist) {
          ok = false;
          break;
        }
      }
      if (ok) {
        chosen.push({ id: `${stageId}-p${chosen.length + 1}`, x: c.x, y: c.y });
      }
    }
  };

  pickPass(minPadDist);
  if (chosen.length < 10) pickPass(56);

  // Fallback sweep if an ultra-dense multi-lane map still needs pads up to 10
  if (chosen.length < 10) {
    for (let y = 92; y <= 620 && chosen.length < 10; y += 36) {
      for (let x = 72; x <= 888 && chosen.length < 10; x += 36) {
        if (minDistToRoutes(x, y, routes) < 44) continue;
        let ok = true;
        for (const p of portals) if (Math.hypot(x - p.x, y - p.y) < 60) ok = false;
        for (const p of chosen) if (Math.hypot(x - p.x, y - p.y) < 54) ok = false;
        if (ok) chosen.push({ id: `${stageId}-p${chosen.length + 1}`, x, y });
      }
    }
  }

  return chosen;
}

/** Scenic winding campaign trail coordinates for 12 nodes on a 960×440 map canvas. */
const DOME_MAP_POSITIONS: Record<DomeId, readonly Vec2[]> = {
  "ashen-vale": [
    pt(82, 342), pt(164, 286), pt(242, 336), pt(320, 256),
    pt(398, 174), pt(484, 232), pt(554, 326), pt(636, 288),
    pt(698, 186), pt(774, 232), pt(838, 322), pt(884, 180),
  ],
  "blighted-mire": [
    pt(84, 178), pt(158, 258), pt(238, 346), pt(324, 294),
    pt(394, 198), pt(476, 152), pt(556, 238), pt(624, 338),
    pt(708, 290), pt(766, 184), pt(844, 232), pt(884, 332),
  ],
  "obsidian-spire": [
    pt(82, 338), pt(154, 238), pt(236, 162), pt(318, 242),
    pt(392, 344), pt(476, 288), pt(546, 178), pt(632, 154),
    pt(698, 256), pt(768, 338), pt(840, 258), pt(884, 158),
  ],
};

type RawStage = {
  domeId: DomeId;
  index: number;
  name: string;
  flavor: string;
  depth: number;
  waves: number;
  waveTheme: WaveTheme;
  padCount: number;
  bossId?: EnemyId;
  paths: readonly (readonly Vec2[])[];
};

const RAW_STAGES: readonly RawStage[] = [
  // ================= DOME 1: ASHEN VALE (12 unique stages, relaxed early curve) =================
  {
    domeId: "ashen-vale", index: 1, name: "Ash Gate", depth: 1, waves: 6, waveTheme: "standard", padCount: 11,
    flavor: "A gentle sweeping road through pine-lined borderlands. Hold the first bend.",
    paths: [[pt(20, 340), pt(190, 330), pt(340, 440), pt(560, 440), pt(700, 260), pt(936, 270)]],
  },
  {
    domeId: "ashen-vale", index: 2, name: "Kindling Bend", depth: 1, waves: 6, waveTheme: "standard", padCount: 12,
    flavor: "An arched northern curve drops smoothly toward the southern watch.",
    paths: [[pt(20, 210), pt(240, 170), pt(460, 230), pt(540, 440), pt(740, 490), pt(936, 390)]],
  },
  {
    domeId: "ashen-vale", index: 3, name: "Amber Hollow", depth: 2, waves: 7, waveTheme: "swarm", padCount: 12,
    flavor: "A wide S-curve around an ancient amber clearing. Great for crossfire.",
    paths: [[pt(20, 480), pt(180, 490), pt(290, 230), pt(500, 190), pt(630, 470), pt(790, 470), pt(936, 290)]],
  },
  {
    domeId: "ashen-vale", index: 4, name: "Cinder Ford", depth: 2, waves: 7, waveTheme: "armored", padCount: 13,
    flavor: "The path loops deep around the old river crossing before climbing east.",
    paths: [[pt(20, 190), pt(220, 180), pt(290, 390), pt(190, 540), pt(450, 560), pt(590, 330), pt(770, 230), pt(936, 260)]],
  },
  {
    domeId: "ashen-vale", index: 5, name: "Pinecrest Switch", depth: 2, waves: 8, waveTheme: "standard", padCount: 13,
    flavor: "Twin hairpins wind down the scorched ridge.",
    paths: [[pt(20, 170), pt(340, 160), pt(420, 290), pt(190, 370), pt(240, 520), pt(620, 530), pt(760, 360), pt(936, 340)]],
  },
  {
    domeId: "ashen-vale", index: 6, name: "Twin Ash Roads", depth: 3, waves: 8, waveTheme: "split", padCount: 14,
    flavor: "Two border roads converge into one final valley approach.",
    paths: [
      [pt(20, 190), pt(240, 180), pt(440, 260), pt(630, 350), pt(936, 350)],
      [pt(20, 520), pt(250, 530), pt(450, 440), pt(630, 350), pt(936, 350)],
    ],
  },
  {
    domeId: "ashen-vale", index: 7, name: "Charred Orchard", depth: 3, waves: 8, waveTheme: "swarm", padCount: 13,
    flavor: "A sweeping horseshoe encircles the burned orchard heart.",
    paths: [[pt(20, 350), pt(180, 180), pt(480, 140), pt(740, 240), pt(690, 490), pt(430, 540), pt(510, 370), pt(936, 370)]],
  },
  {
    domeId: "ashen-vale", index: 8, name: "Hearthstone Loop", depth: 3, waves: 8, waveTheme: "armored", padCount: 14,
    flavor: "A classic winding valley with deep pockets for AoE and chain towers.",
    paths: [[pt(20, 510), pt(230, 520), pt(330, 310), pt(520, 200), pt(710, 280), pt(620, 490), pt(810, 510), pt(936, 360)]],
  },
  {
    domeId: "ashen-vale", index: 9, name: "Split Timber", depth: 4, waves: 9, waveTheme: "split", padCount: 14,
    flavor: "Upper and lower forest tracks weave tightly before the bridge.",
    paths: [
      [pt(20, 180), pt(230, 230), pt(410, 160), pt(590, 280), pt(740, 350), pt(936, 350)],
      [pt(20, 470), pt(220, 430), pt(420, 540), pt(600, 430), pt(740, 350), pt(936, 350)],
    ],
  },
  {
    domeId: "ashen-vale", index: 10, name: "Ember Ravine", depth: 4, waves: 9, waveTheme: "armored", padCount: 14,
    flavor: "Three steep bends carve through the canyon floor.",
    paths: [[pt(20, 170), pt(160, 190), pt(210, 520), pt(410, 530), pt(470, 180), pt(670, 190), pt(720, 490), pt(936, 460)]],
  },
  {
    domeId: "ashen-vale", index: 11, name: "Warden's Approach", depth: 4, waves: 9, waveTheme: "split", padCount: 15,
    flavor: "Northern scouts and southern brutes press toward the Vale keep.",
    paths: [
      [pt(20, 160), pt(270, 170), pt(470, 300), pt(690, 240), pt(810, 350), pt(936, 350)],
      [pt(20, 540), pt(300, 520), pt(470, 360), pt(680, 480), pt(810, 350), pt(936, 350)],
    ],
  },
  {
    domeId: "ashen-vale", index: 12, name: "Cinder Keep", depth: 5, waves: 10, waveTheme: "boss", padCount: 15,
    bossId: "cinder-warden",
    flavor: "The Cinder Warden marches on the Vale gate. Hold both approaches!",
    paths: [
      [pt(20, 210), pt(210, 170), pt(390, 280), pt(560, 190), pt(740, 330), pt(936, 340)],
      [pt(20, 500), pt(230, 540), pt(410, 430), pt(590, 510), pt(740, 350), pt(936, 340)],
    ],
  },

  // ================= DOME 2: BLIGHTED MIRE (12 unique stages, emerald-purple swamp) =================
  {
    domeId: "blighted-mire", index: 1, name: "Bogwatch Causeway", depth: 4, waves: 7, waveTheme: "swarm", padCount: 12,
    flavor: "A mossy causeway curves between black fen pools. Stalkers run fast here.",
    paths: [[pt(20, 310), pt(210, 220), pt(420, 370), pt(610, 500), pt(780, 360), pt(936, 310)]],
  },
  {
    domeId: "blighted-mire", index: 2, name: "Sunken Arch", depth: 4, waves: 8, waveTheme: "standard", padCount: 12,
    flavor: "Ruined stonework guides the mire path in a broad southern arc.",
    paths: [[pt(20, 180), pt(250, 240), pt(350, 480), pt(620, 520), pt(750, 270), pt(936, 220)]],
  },
  {
    domeId: "blighted-mire", index: 3, name: "Reed Serpent", depth: 5, waves: 8, waveTheme: "swarm", padCount: 13,
    flavor: "The trail slithers across four mist-shrouded bends.",
    paths: [[pt(20, 500), pt(170, 470), pt(230, 200), pt(420, 200), pt(490, 500), pt(680, 500), pt(770, 240), pt(936, 260)]],
  },
  {
    domeId: "blighted-mire", index: 4, name: "Mire Fork", depth: 5, waves: 8, waveTheme: "split", padCount: 14,
    flavor: "Two bog trails split early and pinch together at the monolith.",
    paths: [
      [pt(20, 200), pt(250, 160), pt(480, 250), pt(670, 340), pt(936, 340)],
      [pt(20, 490), pt(220, 550), pt(460, 460), pt(670, 340), pt(936, 340)],
    ],
  },
  {
    domeId: "blighted-mire", index: 5, name: "Willow Coil", depth: 5, waves: 8, waveTheme: "armored", padCount: 13,
    flavor: "A wide spiral around a drowned willow sanctum.",
    paths: [[pt(20, 190), pt(320, 150), pt(680, 170), pt(760, 410), pt(490, 540), pt(240, 460), pt(370, 320), pt(936, 330)]],
  },
  {
    domeId: "blighted-mire", index: 6, name: "Toadstool Crossing", depth: 6, waves: 9, waveTheme: "split", padCount: 14,
    flavor: "Twin trails cross a central stone island before diverging briefly.",
    paths: [
      [pt(20, 180), pt(260, 230), pt(460, 350), pt(670, 220), pt(810, 340), pt(936, 340)],
      [pt(20, 520), pt(260, 470), pt(460, 350), pt(670, 490), pt(810, 340), pt(936, 340)],
    ],
  },
  {
    domeId: "blighted-mire", index: 7, name: "Gloom Basin", depth: 6, waves: 9, waveTheme: "swarm", padCount: 13,
    flavor: "Low fog clings to a doubled-back trench in the fen.",
    paths: [[pt(20, 350), pt(240, 360), pt(320, 170), pt(590, 170), pt(640, 360), pt(390, 450), pt(480, 550), pt(790, 510), pt(936, 370)]],
  },
  {
    domeId: "blighted-mire", index: 8, name: "Lichen Steps", depth: 6, waves: 9, waveTheme: "armored", padCount: 14,
    flavor: "Stepped stone terraces wind upward from the southern marsh.",
    paths: [[pt(20, 540), pt(180, 520), pt(250, 390), pt(410, 380), pt(480, 250), pt(650, 240), pt(730, 450), pt(936, 440)]],
  },
  {
    domeId: "blighted-mire", index: 9, name: "Venom Channels", depth: 7, waves: 9, waveTheme: "split", padCount: 14,
    flavor: "A fast northern ambush joins the winding main road late.",
    paths: [
      [pt(20, 480), pt(190, 530), pt(280, 260), pt(480, 240), pt(560, 480), pt(750, 430), pt(936, 340)],
      [pt(20, 170), pt(380, 160), pt(660, 220), pt(790, 340), pt(936, 340)],
    ],
  },
  {
    domeId: "blighted-mire", index: 10, name: "Monolith Ring", depth: 7, waves: 9, waveTheme: "armored", padCount: 15,
    flavor: "Ancient standing stones frame a tight central killbox.",
    paths: [[pt(20, 220), pt(210, 160), pt(460, 180), pt(460, 490), pt(230, 490), pt(230, 330), pt(680, 330), pt(780, 480), pt(936, 410)]],
  },
  {
    domeId: "blighted-mire", index: 11, name: "Brood Marshes", depth: 7, waves: 10, waveTheme: "split", padCount: 15,
    flavor: "Three mire tributaries pour enemies toward the eastern weir.",
    paths: [
      [pt(20, 160), pt(310, 170), pt(560, 280), pt(760, 350), pt(936, 350)],
      [pt(20, 350), pt(320, 350), pt(560, 350), pt(760, 350), pt(936, 350)],
      [pt(20, 540), pt(310, 530), pt(560, 420), pt(760, 350), pt(936, 350)],
    ],
  },
  {
    domeId: "blighted-mire", index: 12, name: "Matriarch's Sanctum", depth: 8, waves: 10, waveTheme: "boss", padCount: 15,
    bossId: "mire-matriarch",
    flavor: "The Mire Matriarch rises from the drowned altar. Watch both flanks!",
    paths: [
      [pt(20, 180), pt(210, 240), pt(390, 160), pt(580, 270), pt(750, 340), pt(936, 340)],
      [pt(20, 520), pt(220, 450), pt(410, 540), pt(590, 420), pt(750, 340), pt(936, 340)],
    ],
  },

  // ================= DOME 3: OBSIDIAN SPIRE (12 unique stages, volcanic basalt & magma) =================
  {
    domeId: "obsidian-spire", index: 1, name: "Basalt Gate", depth: 7, waves: 8, waveTheme: "armored", padCount: 13,
    flavor: "Charred basalt walls narrow the opening climb into the Spire.",
    paths: [[pt(20, 380), pt(200, 470), pt(370, 260), pt(590, 220), pt(740, 430), pt(936, 360)]],
  },
  {
    domeId: "obsidian-spire", index: 2, name: "Magma Seam", depth: 7, waves: 8, waveTheme: "swarm", padCount: 13,
    flavor: "A glowing fissure splits the ridge; enemies rush the winding bridge.",
    paths: [[pt(20, 190), pt(280, 170), pt(360, 440), pt(570, 510), pt(690, 240), pt(936, 250)]],
  },
  {
    domeId: "obsidian-spire", index: 3, name: "Slag Switchback", depth: 8, waves: 9, waveTheme: "armored", padCount: 14,
    flavor: "Deep obsidian zigzags test sustained DPS against armored packs.",
    paths: [[pt(20, 170), pt(160, 180), pt(180, 530), pt(380, 530), pt(430, 180), pt(640, 180), pt(690, 510), pt(936, 480)]],
  },
  {
    domeId: "obsidian-spire", index: 4, name: "Caldera Twins", depth: 8, waves: 9, waveTheme: "split", padCount: 14,
    flavor: "Two volcanic causeways hug the rim of a glowing caldera.",
    paths: [
      [pt(20, 190), pt(250, 150), pt(530, 180), pt(730, 330), pt(936, 340)],
      [pt(20, 500), pt(250, 550), pt(530, 510), pt(730, 350), pt(936, 340)],
    ],
  },
  {
    domeId: "obsidian-spire", index: 5, name: "Pyre Spiral", depth: 8, waves: 9, waveTheme: "swarm", padCount: 14,
    flavor: "An inward-coiling volcanic road wraps an ancient ember obelisk.",
    paths: [[pt(20, 520), pt(270, 540), pt(710, 520), pt(770, 250), pt(480, 160), pt(220, 240), pt(340, 390), pt(600, 370), pt(936, 340)]],
  },
  {
    domeId: "obsidian-spire", index: 6, name: "Cinder Crossroads", depth: 8, waves: 9, waveTheme: "split", padCount: 15,
    flavor: "Two magma lanes cross at the heart of the plateau.",
    paths: [
      [pt(20, 180), pt(260, 210), pt(480, 360), pt(700, 500), pt(840, 360), pt(936, 350)],
      [pt(20, 520), pt(260, 490), pt(480, 360), pt(700, 200), pt(840, 340), pt(936, 350)],
    ],
  },
  {
    domeId: "obsidian-spire", index: 7, name: "Brimstone Steps", depth: 9, waves: 9, waveTheme: "armored", padCount: 14,
    flavor: "Sharp volcanic terraces leave little room for error.",
    paths: [[pt(20, 540), pt(230, 520), pt(270, 340), pt(480, 340), pt(520, 170), pt(740, 190), pt(760, 470), pt(936, 440)]],
  },
  {
    domeId: "obsidian-spire", index: 8, name: "Ashfall Gauntlet", depth: 9, waves: 10, waveTheme: "split", padCount: 15,
    flavor: "A long southern siege trail backed by a fast northern flank.",
    paths: [
      [pt(20, 490), pt(200, 530), pt(340, 330), pt(540, 490), pt(720, 390), pt(936, 340)],
      [pt(20, 180), pt(320, 170), pt(580, 220), pt(760, 340), pt(936, 340)],
    ],
  },
  {
    domeId: "obsidian-spire", index: 9, name: "Obsidian Crown", depth: 9, waves: 10, waveTheme: "swarm", padCount: 15,
    flavor: "A crown-shaped ridge funnels fast packs around central pillars.",
    paths: [[pt(20, 240), pt(200, 160), pt(380, 330), pt(540, 160), pt(710, 340), pt(540, 520), pt(360, 470), pt(760, 490), pt(936, 360)]],
  },
  {
    domeId: "obsidian-spire", index: 10, name: "Threefold Rift", depth: 9, waves: 10, waveTheme: "split", padCount: 15,
    flavor: "Three magma rifts converge on the inner Spire gate.",
    paths: [
      [pt(20, 160), pt(290, 190), pt(540, 260), pt(750, 350), pt(936, 350)],
      [pt(20, 350), pt(290, 390), pt(540, 330), pt(750, 350), pt(936, 350)],
      [pt(20, 540), pt(320, 520), pt(560, 450), pt(750, 350), pt(936, 350)],
    ],
  },
  {
    domeId: "obsidian-spire", index: 11, name: "Sovereign's Causeway", depth: 10, waves: 10, waveTheme: "armored", padCount: 15,
    flavor: "The final approach to the throne. Elite packs march in relentless cadence.",
    paths: [
      [pt(20, 200), pt(230, 160), pt(410, 300), pt(610, 190), pt(770, 340), pt(936, 340)],
      [pt(20, 510), pt(240, 540), pt(430, 420), pt(620, 510), pt(770, 340), pt(936, 340)],
    ],
  },
  {
    domeId: "obsidian-spire", index: 12, name: "Throne of Hollow Ash", depth: 10, waves: 10, waveTheme: "boss", padCount: 15,
    bossId: "hollow-sovereign",
    flavor: "Three paths lead to the last Sanctum. Defeat the Hollow Sovereign!",
    paths: [
      [pt(20, 165), pt(270, 175), pt(490, 275), pt(730, 345), pt(936, 345)],
      [pt(20, 355), pt(260, 330), pt(490, 365), pt(730, 345), pt(936, 345)],
      [pt(20, 535), pt(290, 535), pt(530, 445), pt(730, 345), pt(936, 345)],
    ],
  },
];

export const STAGES: Record<string, StageDef> = {};
export const STAGE_IDS: string[] = [];
export const STAGES_BY_DOME: Record<DomeId, StageDef[]> = {
  "ashen-vale": [],
  "blighted-mire": [],
  "obsidian-spire": [],
};

for (let i = 0; i < RAW_STAGES.length; i++) {
  const raw = RAW_STAGES[i]!;
  const prefix = raw.domeId === "ashen-vale" ? "ashen" : raw.domeId === "blighted-mire" ? "mire" : "spire";
  const id = `${prefix}-${raw.index}`;
  const mapPos = DOME_MAP_POSITIONS[raw.domeId][raw.index - 1] ?? pt(100 + raw.index * 64, 240);
  const propSeed = (i + 1) * 7919 + raw.index * 131;
  const pads = buildStrategicPads(id, raw.paths, raw.padCount, propSeed);
  const def: StageDef = {
    id,
    domeId: raw.domeId,
    index: raw.index,
    name: raw.name,
    flavor: raw.flavor,
    depth: raw.depth,
    waves: raw.waves,
    waveTheme: raw.waveTheme,
    ...(raw.bossId ? { bossId: raw.bossId } : {}),
    mapPos,
    paths: raw.paths,
    pads,
    propSeed,
  };
  STAGES[id] = def;
  STAGE_IDS.push(id);
  STAGES_BY_DOME[raw.domeId].push(def);
}

export const CAMPAIGN_START_ID = "ashen-1";

export function isStageId(value: string): boolean {
  return Object.prototype.hasOwnProperty.call(STAGES, value);
}

export function getStage(id: string): StageDef {
  return STAGES[id] ?? STAGES[CAMPAIGN_START_ID]!;
}

export function isStageCleared(id: string, cleared: readonly string[]): boolean {
  return cleared.includes(id);
}

export function isDomeUnlocked(domeId: DomeId, cleared: readonly string[]): boolean {
  if (domeId === "ashen-vale") return true;
  if (domeId === "blighted-mire") return cleared.includes("ashen-12");
  return cleared.includes("mire-12");
}

export function isStageUnlocked(id: string, cleared: readonly string[]): boolean {
  if (id === CAMPAIGN_START_ID) return true;
  if (cleared.includes(id)) return true;
  const stage = STAGES[id];
  if (!stage) return false;
  if (stage.index === 1) return isDomeUnlocked(stage.domeId, cleared);
  const prefix = stage.domeId === "ashen-vale" ? "ashen" : stage.domeId === "blighted-mire" ? "mire" : "spire";
  return cleared.includes(`${prefix}-${stage.index - 1}`);
}

export function nextStageId(currentId: string): string | null {
  const idx = STAGE_IDS.indexOf(currentId);
  if (idx < 0 || idx + 1 >= STAGE_IDS.length) return null;
  return STAGE_IDS[idx + 1] ?? null;
}

export function nextPlayableStage(cleared: readonly string[], fromId?: string): string {
  if (fromId) {
    const next = nextStageId(fromId);
    if (next && isStageUnlocked(next, cleared)) return next;
  }
  for (const id of STAGE_IDS) {
    if (isStageUnlocked(id, cleared) && !isStageCleared(id, cleared)) return id;
  }
  return STAGE_IDS[STAGE_IDS.length - 1] ?? CAMPAIGN_START_ID;
}

export function domeStarSummary(domeId: DomeId, stars: Readonly<Record<string, number>>): { earned: number; max: number } {
  const list = STAGES_BY_DOME[domeId];
  let earned = 0;
  for (const s of list) earned += Math.max(0, Math.min(3, stars[s.id] ?? 0));
  return { earned, max: list.length * 3 };
}

/** Map legacy 12-node atlas IDs onto the new 36-stage campaign IDs. */
const LEGACY_ATLAS_TO_STAGE: Record<string, string> = {
  "ash-gate": "ashen-1",
  "ember-cut": "ashen-2",
  "riven-ford": "ashen-3",
  "slag-ditch": "ashen-4",
  "twin-march": "ashen-6",
  "cinder-fall": "ashen-7",
  "split-crown": "ashen-9",
  "ashen-spine": "ashen-10",
  "hollow-stair": "ashen-11",
  "mist-crown": "ashen-12",
  "sovereign-gate": "mire-1",
  "last-watch": "spire-1",
};

export function migrateClearedStages(highestDepthCleared: number, raw: unknown): string[] {
  const out: string[] = [];
  const add = (id: string): void => {
    if (isStageId(id) && !out.includes(id)) out.push(id);
  };
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item !== "string") continue;
      if (isStageId(item)) add(item);
      else if (LEGACY_ATLAS_TO_STAGE[item]) add(LEGACY_ATLAS_TO_STAGE[item]!);
    }
    return out;
  }
  if (highestDepthCleared > 0) {
    for (const id of STAGE_IDS) {
      const s = STAGES[id]!;
      if (s.domeId === "ashen-vale" && s.depth <= highestDepthCleared) add(id);
    }
  }
  return out;
}

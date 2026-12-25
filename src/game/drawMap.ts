import Phaser from "phaser";
import { DOMES, type DomeId, type StageDef } from "../data/domes";
import { GAME_WIDTH, HUD_HEIGHT, MAP_ROWS, TILE_SIZE } from "../data/map";
import { Palette } from "../palette";
import { minDistToRoutes, routesForControlPaths, type PathRoute } from "../sim/path";

const BOARD_H = MAP_ROWS * TILE_SIZE; // 672

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function strokeRoute(ctx: CanvasRenderingContext2D, route: PathRoute): void {
  if (route.pointCount < 2) return;
  ctx.beginPath();
  ctx.moveTo(route.pointsX[0]!, route.pointsY[0]!);
  for (let i = 1; i < route.pointCount; i++) {
    ctx.lineTo(route.pointsX[i]!, route.pointsY[i]!);
  }
  ctx.stroke();
}

function drawPool(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rot: number,
  waterColor: string,
  edgeColor: string,
  isLava: boolean,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  // Outer shoreline
  ctx.fillStyle = edgeColor;
  ctx.beginPath();
  ctx.ellipse(0, 0, rx + 4, ry + 3, 0, 0, Math.PI * 2);
  ctx.fill();
  // Main pool
  ctx.fillStyle = waterColor;
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  // Inner glow or reflection
  ctx.fillStyle = isLava ? "rgba(255, 224, 112, 0.45)" : "rgba(255, 255, 255, 0.08)";
  ctx.beginPath();
  ctx.ellipse(-rx * 0.18, -ry * 0.15, rx * 0.55, ry * 0.45, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawTreeOrSpire(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  domeId: DomeId,
  primary: string,
  secondary: string,
  outline: string,
  variant: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Ground drop shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.38)";
  ctx.beginPath();
  ctx.ellipse(3, 6, 15, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  if (domeId === "obsidian-spire") {
    // Jagged basalt/obsidian crystal spire with glowing magma seam
    ctx.fillStyle = primary;
    ctx.strokeStyle = outline;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-11, 5);
    ctx.lineTo(-7, -15);
    ctx.lineTo(0, -24);
    ctx.lineTo(8, -12);
    ctx.lineTo(12, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glowing magma fissure accent
    ctx.strokeStyle = secondary;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-2, 2);
    ctx.lineTo(0, -14);
    ctx.lineTo(4, -6);
    ctx.stroke();
  } else if (domeId === "blighted-mire") {
    // Twisted swamp willow / glowing spore crown
    ctx.fillStyle = "#261d19";
    ctx.strokeStyle = outline;
    ctx.lineWidth = 2;
    ctx.fillRect(-3.5, -4, 7, 11);
    ctx.strokeRect(-3.5, -4, 7, 11);

    const canopy = variant > 0.5 ? secondary : primary;
    ctx.fillStyle = canopy;
    ctx.beginPath();
    ctx.arc(0, -11, 13, 0, Math.PI * 2);
    ctx.arc(-9, -6, 8, 0, Math.PI * 2);
    ctx.arc(9, -6, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Bioluminescent spore dots
    ctx.fillStyle = variant > 0.5 ? "#b784ff" : "#78f0b0";
    ctx.beginPath();
    ctx.arc(-4, -13, 2, 0, Math.PI * 2);
    ctx.arc(5, -9, 1.8, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Ashen Vale autumn pine / scorched oak
    ctx.fillStyle = "#362317";
    ctx.strokeStyle = outline;
    ctx.lineWidth = 2;
    ctx.fillRect(-3, -2, 6, 9);
    ctx.strokeRect(-3, -2, 6, 9);

    ctx.fillStyle = variant > 0.45 ? secondary : primary;
    if (variant > 0.4) {
      // Layered pine triangles
      ctx.beginPath();
      ctx.moveTo(0, -24);
      ctx.lineTo(-12, -8);
      ctx.lineTo(12, -8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -16);
      ctx.lineTo(-14, 0);
      ctx.lineTo(14, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      // Rounded autumn canopy
      ctx.beginPath();
      ctx.arc(0, -12, 12, 0, Math.PI * 2);
      ctx.arc(-8, -7, 8, 0, Math.PI * 2);
      ctx.arc(8, -7, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // Warm top rim highlight
    ctx.fillStyle = "rgba(255, 210, 140, 0.18)";
    ctx.beginPath();
    ctx.arc(-3, -15, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawBoulderOrRuin(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  domeId: DomeId,
  outline: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = "rgba(0,0,0,0.34)";
  ctx.beginPath();
  ctx.ellipse(2, 4, 12, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = domeId === "obsidian-spire" ? "#342c3a" : domeId === "blighted-mire" ? "#3b4a46" : "#56504a";
  ctx.strokeStyle = outline;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-10, 4);
  ctx.lineTo(-8, -6);
  ctx.lineTo(1, -9);
  ctx.lineTo(10, -4);
  ctx.lineTo(9, 4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "rgba(255,255,255,0.1)";
  ctx.beginPath();
  ctx.moveTo(-6, -4);
  ctx.lineTo(0, -7);
  ctx.lineTo(5, -3);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawSpawnPortal(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  glow: string,
  core: string,
): void {
  ctx.save();
  ctx.translate(x, y);

  // Outer glow halo
  const grad = ctx.createRadialGradient(0, 0, 4, 0, 0, 26);
  grad.addColorStop(0, core);
  grad.addColorStop(0.45, glow);
  grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, 26, 0, Math.PI * 2);
  ctx.fill();

  // Carved stone rift ring
  ctx.strokeStyle = "#161218";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, 0, 15, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = glow;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(0, 0, 14, 0, Math.PI * 2);
  ctx.stroke();

  // Directional entry arrow along road tangent
  ctx.rotate(angle);
  ctx.fillStyle = core;
  ctx.strokeStyle = "#120c10";
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(22, 0);
  ctx.lineTo(12, -6);
  ctx.lineTo(12, 6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawSanctumKeep(ctx: CanvasRenderingContext2D, x: number, y: number, accent: string): void {
  ctx.save();
  ctx.translate(Math.min(GAME_WIDTH - 24, x), y);

  // Drop shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
  ctx.beginPath();
  ctx.ellipse(2, 16, 26, 12, 0, 0, Math.PI * 2);
  ctx.fill();

  // Stone gatehouse body
  ctx.fillStyle = "#3a3540";
  ctx.strokeStyle = "#0e0a10";
  ctx.lineWidth = 2.4;
  ctx.fillRect(-18, -22, 36, 36);
  ctx.strokeRect(-18, -22, 36, 36);

  // Twin side turrets + crenellations
  ctx.fillStyle = "#4b4554";
  ctx.fillRect(-23, -28, 11, 42);
  ctx.strokeRect(-23, -28, 11, 42);
  ctx.fillRect(12, -28, 11, 42);
  ctx.strokeRect(12, -28, 11, 42);

  // Arched portcullis doorway
  ctx.fillStyle = "#120e16";
  ctx.beginPath();
  ctx.arc(0, 2, 9, Math.PI, 0);
  ctx.lineTo(9, 14);
  ctx.lineTo(-9, 14);
  ctx.closePath();
  ctx.fill();

  // Golden sanctum banner & beacon braziers
  ctx.fillStyle = accent;
  ctx.fillRect(-19, -24, 3, 7);
  ctx.fillRect(16, -24, 3, 7);
  ctx.fillStyle = "#ffe28a";
  ctx.beginPath();
  ctx.arc(-17.5, -29, 3.5, 0, Math.PI * 2);
  ctx.arc(17.5, -29, 3.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Render the entire static biome board (terrain, pools, smooth Catmull-Rom roads,
 * props, portals, Sanctum Keep) onto a cached offscreen canvas texture so in-battle
 * rendering is 1 quad at 60fps.
 */
export function drawStageBoard(scene: Phaser.Scene, stage: StageDef, routes: readonly PathRoute[]): void {
  const key = `stage-board-${stage.id}`;
  if (!scene.textures.exists(key)) {
    const canvas = document.createElement("canvas");
    canvas.width = GAME_WIDTH;
    canvas.height = BOARD_H;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      paintStageCanvas(ctx, stage, routes);
    }
    scene.textures.addCanvas(key, canvas);
  }
  scene.add.image(0, 0, key).setOrigin(0, 0).setDepth(0);

  // Bottom HUD bar backdrop (y = 672..792)
  const hudBg = scene.add.graphics().setDepth(16);
  hudBg.fillStyle(0x0c0a0f, 0.98);
  hudBg.fillRect(0, BOARD_H, GAME_WIDTH, HUD_HEIGHT);
  hudBg.lineStyle(2, Palette.goldDim, 0.85);
  hudBg.lineBetween(0, BOARD_H, GAME_WIDTH, BOARD_H);
}

function paintStageCanvas(ctx: CanvasRenderingContext2D, stage: StageDef, routes: readonly PathRoute[]): void {
  const pal = DOMES[stage.domeId].palette;
  const rng = mulberry32(stage.propSeed);

  // 1. Base ground + soft organic contour patches
  ctx.fillStyle = pal.groundBase;
  ctx.fillRect(0, 0, GAME_WIDTH, BOARD_H);

  for (let i = 0; i < 26; i++) {
    const x = rng() * GAME_WIDTH;
    const y = 44 + rng() * (BOARD_H - 44);
    const rx = 50 + rng() * 110;
    const ry = 30 + rng() * 70;
    ctx.fillStyle = i % 2 === 0 ? pal.groundAccent : pal.groundPatch;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Subtle grass/ash speckles
  ctx.fillStyle = "rgba(255,255,255,0.035)";
  for (let i = 0; i < 180; i++) {
    const sx = rng() * GAME_WIDTH;
    const sy = 48 + rng() * (BOARD_H - 54);
    ctx.fillRect(sx, sy, 3, 2);
  }

  // 2. Biome water / mire / magma pools (safely away from roads & pads)
  const isLava = stage.domeId === "obsidian-spire";
  let pools = 0;
  for (let tries = 0; tries < 50 && pools < 3; tries++) {
    const px = 90 + rng() * (GAME_WIDTH - 180);
    const py = 95 + rng() * (BOARD_H - 160);
    if (minDistToRoutes(px, py, routes) < 76) continue;
    let hitsPad = false;
    for (const pad of stage.pads) {
      if (Math.hypot(px - pad.x, py - pad.y) < 72) {
        hitsPad = true;
        break;
      }
    }
    if (hitsPad) continue;
    drawPool(ctx, px, py, 30 + rng() * 22, 18 + rng() * 14, rng() * Math.PI, pal.waterColor, pal.waterEdge, isLava);
    pools += 1;
  }

  // 3. Smooth Catmull-Rom Spline Roads (layered border + fill + worn center + pebbles)
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Ambient shadow under road
  ctx.strokeStyle = "rgba(0, 0, 0, 0.36)";
  ctx.lineWidth = 54;
  for (const r of routes) strokeRoute(ctx, r);

  // Dark road edge border
  ctx.strokeStyle = pal.roadBorder;
  ctx.lineWidth = 46;
  for (const r of routes) strokeRoute(ctx, r);

  // Main organic road surface
  ctx.strokeStyle = pal.roadFill;
  ctx.lineWidth = 38;
  for (const r of routes) strokeRoute(ctx, r);

  // Lighter worn center strip
  ctx.strokeStyle = pal.roadCenter;
  ctx.lineWidth = 20;
  ctx.globalAlpha = 0.72;
  for (const r of routes) strokeRoute(ctx, r);
  ctx.globalAlpha = 1;

  // Pebbles & flagstone specks along road
  ctx.fillStyle = pal.roadSpeck;
  for (const r of routes) {
    for (let i = 2; i < r.pointCount - 2; i += 3) {
      const px = r.pointsX[i]! + (rng() - 0.5) * 24;
      const py = r.pointsY[i]! + (rng() - 0.5) * 24;
      ctx.beginPath();
      ctx.ellipse(px, py, 2 + rng() * 3, 1.5 + rng() * 2, rng() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 4. Scenic Biome Props (outlined trees, spires, boulders) avoiding roads & pads
  const props: { x: number; y: number; kind: "tree" | "rock"; scale: number; variant: number }[] = [];
  for (let tries = 0; tries < 220 && props.length < 44; tries++) {
    const px = 28 + rng() * (GAME_WIDTH - 56);
    const py = 60 + rng() * (BOARD_H - 82);
    if (minDistToRoutes(px, py, routes) < 44) continue;
    let blocked = false;
    for (const pad of stage.pads) {
      if (Math.hypot(px - pad.x, py - pad.y) < 46) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    for (const other of props) {
      if (Math.hypot(px - other.x, py - other.y) < 30) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    props.push({
      x: px,
      y: py,
      kind: rng() < 0.72 ? "tree" : "rock",
      scale: 0.78 + rng() * 0.42,
      variant: rng(),
    });
  }
  // Y-sort props for clean depth overlap
  props.sort((a, b) => a.y - b.y);
  for (const pr of props) {
    if (pr.kind === "tree") {
      drawTreeOrSpire(ctx, pr.x, pr.y, pr.scale, stage.domeId, pal.propPrimary, pal.propSecondary, pal.propOutline, pr.variant);
    } else {
      drawBoulderOrRuin(ctx, pr.x, pr.y, pr.scale, stage.domeId, pal.propOutline);
    }
  }

  // 5. Glowing Spawn Portal(s) and Sanctum Keep at the Exit
  for (const r of routes) {
    if (r.pointCount < 2) continue;
    const sx = r.pointsX[0]!;
    const sy = r.pointsY[0]!;
    const nx = r.pointsX[Math.min(3, r.pointCount - 1)]!;
    const ny = r.pointsY[Math.min(3, r.pointCount - 1)]!;
    drawSpawnPortal(ctx, sx, sy, Math.atan2(ny - sy, nx - sx), pal.portalGlow, pal.portalCore);
  }
  const route0 = routes[0];
  if (route0 && route0.pointCount > 0) {
    const ex = route0.pointsX[route0.pointCount - 1]!;
    const ey = route0.pointsY[route0.pointCount - 1]!;
    drawSanctumKeep(ctx, ex, ey, pal.accentHex);
  }

  // Subtle top bar vignette
  const topGrad = ctx.createLinearGradient(0, 0, 0, 56);
  topGrad.addColorStop(0, "rgba(8, 6, 10, 0.75)");
  topGrad.addColorStop(1, "rgba(8, 6, 10, 0)");
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, GAME_WIDTH, 56);
}

/** Compact smooth-road + tower-pad mini-preview for the Campaign Map card. */
export function drawStagePreview(
  g: Phaser.GameObjects.Graphics,
  stage: StageDef,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const pal = DOMES[stage.domeId].palette;
  const routes = routesForControlPaths(stage.paths, 16);
  g.clear();
  g.fillStyle(Phaser.Display.Color.HexStringToColor(pal.groundBase).color, 1);
  g.fillRect(x, y, w, h);
  g.lineStyle(2, pal.accentNum, 0.85);
  g.strokeRect(x, y, w, h);

  const pad = 8;
  const sx = (w - pad * 2) / GAME_WIDTH;
  const sy = (h - pad * 2) / BOARD_H;
  const toX = (vx: number) => x + pad + vx * sx;
  const toY = (vy: number) => y + pad + vy * sy;

  const roadCol = Phaser.Display.Color.HexStringToColor(pal.roadFill).color;
  g.lineStyle(4, roadCol, 0.95);
  for (const r of routes) {
    if (r.pointCount < 2) continue;
    g.beginPath();
    g.moveTo(toX(r.pointsX[0]!), toY(r.pointsY[0]!));
    for (let i = 1; i < r.pointCount; i++) {
      g.lineTo(toX(r.pointsX[i]!), toY(r.pointsY[i]!));
    }
    g.strokePath();
  }

  // Pad dots
  g.fillStyle(Palette.gold, 0.85);
  for (const p of stage.pads) {
    g.fillCircle(toX(p.x), toY(p.y), 2.3);
  }
  // Spawn & Exit markers
  for (const r of routes) {
    if (r.pointCount < 1) continue;
    g.fillStyle(pal.accentNum, 1);
    g.fillCircle(toX(r.pointsX[0]!), toY(r.pointsY[0]!), 3.5);
  }
  const r0 = routes[0];
  if (r0 && r0.pointCount > 0) {
    g.fillStyle(Palette.bloodBright, 1);
    g.fillCircle(toX(r0.pointsX[r0.pointCount - 1]!), toY(r0.pointsY[r0.pointCount - 1]!), 4);
  }
}

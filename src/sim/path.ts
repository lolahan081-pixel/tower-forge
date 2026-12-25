export type Vec2 = { x: number; y: number };

export type PathSample = {
  x: number;
  y: number;
  waypoint: number;
  distOnSeg: number;
  atEnd: boolean;
  progress: number;
};

/**
 * Centripetal Catmull-Rom spline evaluation (alpha = 0.5) so curves are
 * organic and never form cusps or self-intersections.
 */
export function sampleCatmullRom(controlPoints: readonly Vec2[], samplesPerSeg = 20): Vec2[] {
  const n = controlPoints.length;
  if (n < 2) return controlPoints.map((p) => ({ x: p.x, y: p.y }));
  if (n === 2) {
    const a = controlPoints[0]!;
    const b = controlPoints[1]!;
    const out: Vec2[] = [];
    for (let i = 0; i <= samplesPerSeg; i++) {
      const t = i / samplesPerSeg;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
    return out;
  }

  // Mirror phantom endpoints so the curve enters/exits cleanly along the first/last tangent.
  const pts: Vec2[] = [
    {
      x: controlPoints[0]!.x * 2 - controlPoints[1]!.x,
      y: controlPoints[0]!.y * 2 - controlPoints[1]!.y,
    },
    ...controlPoints,
    {
      x: controlPoints[n - 1]!.x * 2 - controlPoints[n - 2]!.x,
      y: controlPoints[n - 1]!.y * 2 - controlPoints[n - 2]!.y,
    },
  ];

  const out: Vec2[] = [];
  const alpha = 0.5;
  const distAlpha = (a: Vec2, b: Vec2): number => {
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    return Math.max(0.001, Math.pow(d, alpha));
  };

  for (let i = 1; i < pts.length - 2; i++) {
    const p0 = pts[i - 1]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[i + 2]!;
    const t0 = 0;
    const t1 = t0 + distAlpha(p0, p1);
    const t2 = t1 + distAlpha(p1, p2);
    const t3 = t2 + distAlpha(p2, p3);

    const steps = i === pts.length - 3 ? samplesPerSeg : samplesPerSeg - 1;
    for (let s = 0; s <= steps; s++) {
      const u = s / samplesPerSeg;
      const t = t1 + (t2 - t1) * u;

      const lerpPt = (a: Vec2, b: Vec2, ta: number, tb: number): Vec2 => {
        const w = (t - ta) / (tb - ta);
        return { x: a.x + (b.x - a.x) * w, y: a.y + (b.y - a.y) * w };
      };

      const a1 = lerpPt(p0, p1, t0, t1);
      const a2 = lerpPt(p1, p2, t1, t2);
      const a3 = lerpPt(p2, p3, t2, t3);
      const b1 = lerpPt(a1, a2, t0, t2);
      const b2 = lerpPt(a2, a3, t1, t3);
      const c = lerpPt(b1, b2, t1, t2);
      out.push(c);
    }
  }
  return out;
}

/** Resample a polyline to approximately uniform arc-length spacing. */
export function resamplePolyline(pts: readonly Vec2[], step = 8): Vec2[] {
  if (pts.length < 2) return pts.map((p) => ({ x: p.x, y: p.y }));
  const out: Vec2[] = [{ x: pts[0]!.x, y: pts[0]!.y }];
  let carry = 0;
  let prev = pts[0]!;
  for (let i = 1; i < pts.length; i++) {
    const cur = pts[i]!;
    let dx = cur.x - prev.x;
    let dy = cur.y - prev.y;
    let segLen = Math.hypot(dx, dy);
    if (segLen < 0.0001) continue;
    while (carry + segLen >= step) {
      const remain = step - carry;
      const t = remain / segLen;
      const nx = prev.x + dx * t;
      const ny = prev.y + dy * t;
      out.push({ x: nx, y: ny });
      prev = { x: nx, y: ny };
      dx = cur.x - prev.x;
      dy = cur.y - prev.y;
      segLen = Math.hypot(dx, dy);
      carry = 0;
    }
    carry += segLen;
    prev = cur;
  }
  const last = pts[pts.length - 1]!;
  const tail = out[out.length - 1]!;
  if (Math.hypot(last.x - tail.x, last.y - tail.y) > 0.5) {
    out.push({ x: last.x, y: last.y });
  }
  return out;
}

export class PathRoute {
  readonly pointsX: Float64Array;
  readonly pointsY: Float64Array;
  readonly pointCount: number;
  readonly segLen: Float64Array;
  readonly cumLen: Float64Array;
  readonly totalLen: number;

  constructor(points: readonly Vec2[]) {
    this.pointCount = points.length;
    this.pointsX = new Float64Array(this.pointCount);
    this.pointsY = new Float64Array(this.pointCount);
    for (let i = 0; i < this.pointCount; i++) {
      const p = points[i];
      if (!p) continue;
      this.pointsX[i] = p.x;
      this.pointsY[i] = p.y;
    }
    const segCount = Math.max(0, this.pointCount - 1);
    this.segLen = new Float64Array(segCount);
    this.cumLen = new Float64Array(this.pointCount);
    this.cumLen[0] = 0;
    let total = 0;
    for (let i = 0; i < segCount; i++) {
      const dx = this.pointsX[i + 1]! - this.pointsX[i]!;
      const dy = this.pointsY[i + 1]! - this.pointsY[i]!;
      const len = Math.hypot(dx, dy);
      this.segLen[i] = len;
      total += len;
      this.cumLen[i + 1] = total;
    }
    this.totalLen = total;
  }

  sample(dist: number, out: PathSample): void {
    if (this.pointCount === 0) {
      out.x = 0;
      out.y = 0;
      out.waypoint = 0;
      out.distOnSeg = 0;
      out.atEnd = true;
      out.progress = 1;
      return;
    }
    if (dist >= this.totalLen) {
      const last = this.pointCount - 1;
      out.x = this.pointsX[last]!;
      out.y = this.pointsY[last]!;
      out.waypoint = Math.max(0, last - 1);
      out.distOnSeg = this.segLen[out.waypoint] ?? 0;
      out.atEnd = true;
      out.progress = 1;
      return;
    }
    if (dist <= 0) {
      out.x = this.pointsX[0]!;
      out.y = this.pointsY[0]!;
      out.waypoint = 0;
      out.distOnSeg = 0;
      out.atEnd = false;
      out.progress = 0;
      return;
    }

    let lo = 0;
    let hi = this.pointCount - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (this.cumLen[mid]! <= dist) lo = mid;
      else hi = mid;
    }
    const seg = lo;
    const segLen = this.segLen[seg]!;
    const distOnSeg = dist - this.cumLen[seg]!;
    const t = segLen > 0 ? distOnSeg / segLen : 0;
    out.x = this.pointsX[seg]! + (this.pointsX[seg + 1]! - this.pointsX[seg]!) * t;
    out.y = this.pointsY[seg]! + (this.pointsY[seg + 1]! - this.pointsY[seg]!) * t;
    out.waypoint = seg;
    out.distOnSeg = distOnSeg;
    out.atEnd = false;
    out.progress = this.totalLen > 0 ? dist / this.totalLen : 1;
  }
}

export function smoothRoute(controlPoints: readonly Vec2[], step = 8): PathRoute {
  const dense = sampleCatmullRom(controlPoints, 20);
  const uniform = resamplePolyline(dense, step);
  return new PathRoute(uniform);
}

export function routesForControlPaths(paths: readonly (readonly Vec2[])[], step = 8): PathRoute[] {
  return paths.map((p) => smoothRoute(p, step));
}

/** Minimum Euclidean distance from (x, y) to any sampled point on any route. */
export function minDistToRoutes(x: number, y: number, routes: readonly PathRoute[]): number {
  let best = Number.POSITIVE_INFINITY;
  for (let r = 0; r < routes.length; r++) {
    const route = routes[r]!;
    for (let i = 0; i < route.pointCount; i++) {
      const d = Math.hypot(x - route.pointsX[i]!, y - route.pointsY[i]!);
      if (d < best) best = d;
    }
  }
  return best;
}

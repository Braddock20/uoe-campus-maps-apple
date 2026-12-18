/** Shape + colour helpers that reproduce the reference route design. */
type Pt = [number, number];
const LON0 = 35.3056, LAT0 = 0.5772;
const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180), KY = 110574;
const toXY = (p: Pt): Pt => [(p[0] - LON0) * KX, (p[1] - LAT0) * KY];
const toLL = (p: Pt): Pt => [p[0] / KX + LON0, p[1] / KY + LAT0];

export function lengthM(coords: Pt[]): number {
  let d = 0;
  for (let i = 1; i < coords.length; i++) {
    const a = toXY(coords[i - 1]), b = toXY(coords[i]);
    d += Math.hypot(a[0] - b[0], a[1] - b[1]);
  }
  return d;
}

/**
 * Round every corner with a small curve (like the reference's soft stair-step turns).
 * The first and last points are kept exactly, so the thread still joins both markers.
 */
export function roundCorners(coords: Pt[], radiusM = 5, samples = 7): Pt[] {
  if (coords.length < 3) return coords;
  const p = coords.map(toXY);
  const out: Pt[] = [p[0]];
  for (let i = 1; i < p.length - 1; i++) {
    const a = p[i - 1], b = p[i], c = p[i + 1];
    const ab = Math.hypot(a[0] - b[0], a[1] - b[1]), bc = Math.hypot(c[0] - b[0], c[1] - b[1]);
    if (ab < 0.01 || bc < 0.01) continue;
    const ux = (a[0] - b[0]) / ab, uy = (a[1] - b[1]) / ab, vx = (c[0] - b[0]) / bc, vy = (c[1] - b[1]) / bc;
    const cos = Math.max(-1, Math.min(1, ux * vx + uy * vy));
    const turn = Math.PI - Math.acos(cos); // 0 = straight
    if (turn < 0.12) { out.push(b); continue; }
    const d = Math.min(radiusM, ab * 0.5, bc * 0.5);
    const p1: Pt = [b[0] + ux * d, b[1] + uy * d], p2: Pt = [b[0] + vx * d, b[1] + vy * d];
    for (let k = 0; k <= samples; k++) {
      const t = k / samples, m = 1 - t;
      out.push([m * m * p1[0] + 2 * m * t * b[0] + t * t * p2[0], m * m * p1[1] + 2 * m * t * b[1] + t * t * p2[1]]);
    }
  }
  out.push(p[p.length - 1]);
  return out.map(toLL);
}

/**
 * line-gradient expression sampled from the reference image:
 *  - a short orange stem leaving the "my location" puck,
 *  - near-black thread right after it,
 *  - the thread lightens and fades toward the destination dot but NEVER disappears.
 */
export function routeGradient(totalM: number): any[] {
  const L = Math.max(totalM, 8);
  const stemEnd = Math.min(0.14, 4 / L);
  const darkAt = Math.min(0.26, stemEnd + 5 / L + 0.02);
  const stops: [number, string][] = [
    [0, "#f0694a"],
    [stemEnd, "#ee6a49"],
    [darkAt, "#1b1b1d"],
    [Math.max(darkAt + 0.04, 0.38), "#2e2e31"],
    [Math.max(darkAt + 0.12, 0.7), "#6f6f74"],
    [0.93, "rgba(132,132,138,0.62)"],
    [1, "rgba(150,150,156,0.5)"],
  ];
  const expr: any[] = ["interpolate", ["linear"], ["line-progress"]];
  let last = -1;
  for (const [t, col] of stops) {
    const tt = Math.min(1, Math.max(t, last + 0.001));
    expr.push(tt, col); last = tt;
  }
  return expr;
}

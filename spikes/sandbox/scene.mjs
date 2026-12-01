// Shared test scene + visibility (line-of-sight) algorithm.
// The same source text is used natively (host) and inside QuickJS (guest),
// so the comparison is algorithm-for-algorithm fair.

export const VIS_SRC = `
function visibility(px, py, radius, walls) {
  // Classic ray casting: one ray at each wall endpoint angle (+/- epsilon),
  // plus a ring of rays for the radius boundary.
  const angles = [];
  for (let i = 0; i < walls.length; i += 4) {
    const ends = [[walls[i], walls[i+1]], [walls[i+2], walls[i+3]]];
    for (const [ex, ey] of ends) {
      const dx = ex - px, dy = ey - py;
      if (dx*dx + dy*dy > radius*radius*4) continue;
      const a = Math.atan2(dy, dx);
      angles.push(a - 0.0001, a, a + 0.0001);
    }
  }
  for (let k = 0; k < 64; k++) angles.push(-Math.PI + (k / 64) * 2 * Math.PI);
  angles.sort((a, b) => a - b);
  const poly = new Array(angles.length * 2);
  for (let j = 0; j < angles.length; j++) {
    const rdx = Math.cos(angles[j]), rdy = Math.sin(angles[j]);
    let best = radius;
    for (let i = 0; i < walls.length; i += 4) {
      const x1 = walls[i], y1 = walls[i+1], x2 = walls[i+2], y2 = walls[i+3];
      const sx = x2 - x1, sy = y2 - y1;
      const den = rdx * sy - rdy * sx;
      if (den === 0) continue;
      const t = ((x1 - px) * sy - (y1 - py) * sx) / den;
      const u = ((x1 - px) * rdy - (y1 - py) * rdx) / den;
      if (t > 0 && u >= 0 && u <= 1 && t < best) best = t;
    }
    poly[j*2] = px + rdx * best; poly[j*2+1] = py + rdy * best;
  }
  return poly;
}
`;

export const visibility = new Function(VIS_SRC + '; return visibility;')();

// Deterministic PRNG so every run uses the same scene.
function rng(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

export function makeScene({ size = 8000, tokens = 50, walls = 200, seed = 42 } = {}) {
  const r = rng(seed);
  const w = new Float64Array(walls * 4);
  for (let i = 0; i < walls; i++) {
    const x = r() * size, y = r() * size, len = 100 + r() * 500, a = r() * Math.PI * 2;
    w.set([x, y, x + Math.cos(a) * len, y + Math.sin(a) * len], i * 4);
  }
  const t = [];
  for (let i = 0; i < tokens; i++) t.push({ id: 't' + i, x: r() * size, y: r() * size, hp: 1 + Math.floor(r() * 30), init: Math.floor(r() * 20) });
  return { size, walls: Array.from(w), tokens: t };
}

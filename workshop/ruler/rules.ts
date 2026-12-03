// Ruler: anyone at the table measures between two points on the map. While someone drags, their
// line is one record (keyed by their id) that everyone receives; releasing deletes it. The ends
// snap to the centres of grid squares. The GM chooses how diagonals count (one square each, as in
// D&D 5e; alternating 1-2, as in Pathfinder; or the real distance) and how many metres a square
// is (default 1.5).
//
// Fog: a line carries x, y, w, h = the rectangle around both ends, so fog hides it from other
// players unless all of that rectangle is revealed. The measurer always sees their own (owner).
import type { Ctx } from '../../src/core/table.ts';
import type { Scene } from '../../extensions/map/rules.ts';

/** x, y, w, h: the rectangle around the line (for fog); x1..y2: the ends, snapped; owner: who measures. */
export interface Line { x: number; y: number; w: number; h: number; x1: number; y1: number; x2: number; y2: number; squares: number; meters: number; owner: string }
export interface Settings { meters: number }
/** one: a diagonal step is 1 square; alt: diagonal steps cost 1, 2, 1, 2…; real: straight-line distance. */
export type Diagonal = 'one' | 'alt' | 'real';
export const DIAGONALS: Record<Diagonal, string> = { one: 'Çapraz = 1 kare', alt: 'Çapraz sırayla 1-2 kare', real: 'Gerçek uzaklık' };
export const DEFAULT_DIAGONAL: Diagonal = 'one';

/** Squares between two squares dc columns and dr rows apart, under the rule. */
export function countSquares(dc: number, dr: number, rule: Diagonal): number {
  const a = Math.abs(dc), b = Math.abs(dr), d = Math.min(a, b), straight = Math.max(a, b) - d;
  if (rule === 'alt') return straight + d + Math.floor(d / 2);
  if (rule === 'real') return Math.round(Math.hypot(a, b) * 10) / 10;
  return straight + d;
}

/** Pixels per square when the map has no grid. */
export const DEFAULT_GRID = 50;
export const DEFAULT_METERS = 1.5;

const num = (v: unknown) => (v === null || v === undefined || v === '' ? NaN : Number(typeof v === 'string' ? v.replace(',', '.') : v));
const ok = (n: number) => Number.isFinite(n) && Math.abs(n) <= 1e5;
/** Metres for a number of squares, without float noise (3 × 1.5 = 4.5, not 4.499…). */
export const toMeters = (squares: number, perSquare: number) => Math.round(squares * perSquare * 100) / 100;
export const diagonalRule = (ctx: Ctx): Diagonal => (ctx.get('settings', 'diagonal') as { rule: Diagonal } | undefined)?.rule ?? DEFAULT_DIAGONAL;
export const metersPerSquare = (ctx: Ctx) => (ctx.get('settings', 'scale') as Settings | undefined)?.meters ?? DEFAULT_METERS;

export default {
  commands: {
    /** Show (or move) this user's measuring line from (x1, y1) to (x2, y2), in map pixels. */
    measure(ctx: Ctx, a: { x1?: number; y1?: number; x2?: number; y2?: number }) {
      const [x1, y1, x2, y2] = [a?.x1, a?.y1, a?.x2, a?.y2].map(num);
      if (![x1, y1, x2, y2].every(ok)) return { error: 'Haritada geçerli iki nokta seç' };
      const scene = ctx.ext('map').get('scene', 'current') as Scene | undefined;
      const grid = scene?.grid || DEFAULT_GRID, gx = scene?.grid ? scene.gridX ?? 0 : 0, gy = scene?.grid ? scene.gridY ?? 0 : 0; // where squares start
      const c1 = Math.floor((x1 - gx) / grid), r1 = Math.floor((y1 - gy) / grid), c2 = Math.floor((x2 - gx) / grid), r2 = Math.floor((y2 - gy) / grid);
      const sx = gx + (c1 + 0.5) * grid, sy = gy + (r1 + 0.5) * grid, ex = gx + (c2 + 0.5) * grid, ey = gy + (r2 + 0.5) * grid;
      const squares = countSquares(c2 - c1, r2 - r1, diagonalRule(ctx));
      const line: Line = {
        x: Math.min(sx, ex), y: Math.min(sy, ey), w: Math.abs(ex - sx), h: Math.abs(ey - sy),
        x1: sx, y1: sy, x2: ex, y2: ey, squares, meters: toMeters(squares, metersPerSquare(ctx)), owner: ctx.user.id,
      };
      const old = ctx.get('lines', ctx.user.id) as Line | undefined;
      if (old && old.x1 === sx && old.y1 === sy && old.x2 === ex && old.y2 === ey && old.squares === line.squares && old.meters === line.meters) return; // same squares: nothing to send
      ctx.put('lines', ctx.user.id, line, { visibleTo: 'all' });
    },
    /** Released: this user's line disappears. Releasing twice is fine. */
    clear(ctx: Ctx) {
      if (ctx.get('lines', ctx.user.id)) ctx.del('lines', ctx.user.id);
    },
    /** GM: remove every line (someone closed their phone mid-measure). */
    clearAll(ctx: Ctx) {
      if (ctx.user.role !== 'gm') return { error: 'Bunu sadece GM yapabilir' };
      for (const { id } of ctx.list('lines')) ctx.del('lines', id);
    },
    /** GM: how many metres one square is. */
    setScale(ctx: Ctx, a: { meters?: number | string }) {
      if (ctx.user.role !== 'gm') return { error: 'Bunu sadece GM yapabilir' };
      const m = num(a?.meters);
      if (!Number.isFinite(m) || m <= 0 || m > 1000) return { error: 'Bir kare 0\'dan büyük, en çok 1000 metre olmalı' };
      ctx.put('settings', 'scale', { meters: Math.round(m * 100) / 100 } satisfies Settings, { visibleTo: 'all' });
    },
    /** GM: how diagonal steps count. */
    setDiagonal(ctx: Ctx, a: { rule?: string }) {
      if (ctx.user.role !== 'gm') return { error: 'Bunu sadece GM yapabilir' };
      const rule = String(a?.rule) as Diagonal;
      if (!Object.hasOwn(DIAGONALS, rule)) return { error: 'Böyle bir çapraz sayma kuralı yok' };
      ctx.put('settings', 'diagonal', { rule }, { visibleTo: 'all' });
    },
  },
};

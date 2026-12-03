// Fog of war, revealed by the GM. The map is divided into cells; a cell is revealed or not.
// While fog is on, a player never receives:
//   - any record with map coordinates (numeric x, y, optionally w, h) that is not fully revealed,
//     except records they own (data.owner === their id): map tiles, tokens, notes...
//   - map pixels under fog: a tile that is only partly revealed is replaced by a copy with the
//     fogged cells painted black (made on the server), stored here as a "fogtile".
// Every scene has its own fog. `fog/state` is the live scene's, which players receive; the fog of a
// scene the GM is preparing is `prep/<scene id>`, GM only, and becomes `fog/state` when that scene goes live.
import type { Ctx, Reader, SeenRecord } from '../../src/core/table.ts';
import type { User } from '../../src/core/types.ts';
import { liveScene, viewed, type MapTile, type Scene } from '../map/rules.ts';

/**
 * bits: base64, 1 bit per cell, 1 = revealed. of: the scene this fog belongs to (none on tables from before scenes).
 * ox, oy: where column 0 and row 0 start, in map pixels (0 or negative: a grid that starts inside the map has a part
 * column before it); missing means 0. Cell (c, r) covers ox + c·cell … ox + (c+1)·cell, and likewise for rows.
 */
export interface FogState { on: boolean; cell: number; cols: number; rows: number; rev: string; bits: string; of?: string; ox?: number; oy?: number }
/** The column and row of a map point, and the first and last ones a span touches. */
export const colOf = (f: FogState, x: number) => Math.floor((x - (f.ox ?? 0)) / f.cell);
export const rowOf = (f: FogState, y: number) => Math.floor((y - (f.oy ?? 0)) / f.cell);
const lastCol = (f: FogState, x: number) => Math.ceil((x - (f.ox ?? 0)) / f.cell) - 1;
const lastRow = (f: FogState, y: number) => Math.ceil((y - (f.oy ?? 0)) / f.cell) - 1;
/** A masked copy of a map tile; deliberately not x/y, since fog must not hide its own tiles. scale: as on the map tile (overview). */
export interface FogTile { left: number; top: number; w: number; h: number; asset: string; scale?: number }

const decoded = new WeakMap<object, Uint8Array>();
function cells(f: FogState): Uint8Array {
  let b = decoded.get(f);
  if (!b) { b = new Uint8Array(Buffer.from(f.bits, 'base64')); decoded.set(f, b); }
  return b;
}
const isOpen = (f: FogState, b: Uint8Array, c: number, r: number) => c >= 0 && r >= 0 && c < f.cols && r < f.rows && !!(b[(r * f.cols + c) >> 3] & (1 << ((r * f.cols + c) & 7)));

/** Is every cell touched by this rectangle revealed? A point (w = h = 0) checks one cell. */
export function revealed(f: FogState, x: number, y: number, w = 0, h = 0): boolean {
  const b = cells(f);
  const c0 = colOf(f, x), r0 = rowOf(f, y);
  const c1 = w > 0 ? lastCol(f, x + w) : c0, r1 = h > 0 ? lastRow(f, y + h) : r0;
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (!isOpen(f, b, c, r)) return false;
  return true;
}

const gmOnly = (ctx: Ctx) => (ctx.user.role === 'gm' ? null : { error: 'Bunu sadece GM yapabilir' });

/** All fogged. Without a map, an empty grid whose rev matches no map, so the first map's tiles stay hidden too. */
function fresh(scene: Scene | undefined, on: boolean): FogState {
  const of = scene?.id ? { of: scene.id } : {};
  if (!scene || !scene.width) return { on, cell: 50, cols: 0, rows: 0, rev: scene?.rev ?? '', bits: '', ...of };
  // Cells follow the grid (where its squares start, too), but never more than ~300k of them, so the state stays a small record.
  const cell = Math.max(scene.grid || 50, Math.ceil(Math.sqrt((scene.width * scene.height) / 300000)));
  const onGrid = cell === scene.grid, gx = onGrid ? scene.gridX ?? 0 : 0, gy = onGrid ? scene.gridY ?? 0 : 0;
  const ox = gx > 0 ? gx - cell : 0, oy = gy > 0 ? gy - cell : 0;
  const cols = Math.ceil((scene.width - ox) / cell), rows = Math.ceil((scene.height - oy) / cell);
  return { on, cell, cols, rows, rev: scene.rev, bits: Buffer.alloc(Math.ceil((cols * rows) / 8)).toString('base64'), ...of, ...(ox ? { ox } : {}), ...(oy ? { oy } : {}) };
}

/** Is this fog laid out as the scene's grid now asks? */
const fits = (f: FogState, s: Scene) => { const n = fresh(s, f.on); return n.cell === f.cell && (n.ox ?? 0) === (f.ox ?? 0) && (n.oy ?? 0) === (f.oy ?? 0); };

/**
 * The same fog on the scene's new grid. A new cell is revealed only if everything it covers was:
 * changing the grid must never show a player what was under fog (the edge of an opening may close a little).
 */
function regrid(f: FogState, s: Scene): FogState {
  const n = fresh(s, f.on), b = new Uint8Array(cells(n));
  for (let r = 0; r < n.rows; r++) for (let c = 0; c < n.cols; c++) {
    const x0 = Math.max(0, (n.ox ?? 0) + c * n.cell), y0 = Math.max(0, (n.oy ?? 0) + r * n.cell);
    const x1 = Math.min(s.width, (n.ox ?? 0) + (c + 1) * n.cell), y1 = Math.min(s.height, (n.oy ?? 0) + (r + 1) * n.cell);
    if (x1 > x0 && y1 > y0 && revealed(f, x0, y0, x1 - x0, y1 - y0)) { const i = r * n.cols + c; b[i >> 3] |= 1 << (i & 7); }
  }
  return { ...n, bits: Buffer.from(b).toString('base64') };
}

/** Set cells in a map-pixel rectangle (or all) to revealed/hidden. Returns the new state. */
function paint(f: FogState, show: boolean, rect?: { x: number; y: number; w: number; h: number }): FogState {
  const b = new Uint8Array(cells(f));
  const c0 = rect ? Math.max(0, colOf(f, rect.x)) : 0, r0 = rect ? Math.max(0, rowOf(f, rect.y)) : 0;
  const c1 = rect ? Math.min(f.cols - 1, lastCol(f, rect.x + rect.w)) : f.cols - 1;
  const r1 = rect ? Math.min(f.rows - 1, lastRow(f, rect.y + rect.h)) : f.rows - 1;
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
    const i = r * f.cols + c;
    if (show) b[i >> 3] |= 1 << (i & 7); else b[i >> 3] &= ~(1 << (i & 7));
  }
  return { ...f, bits: Buffer.from(b).toString('base64') };
}

/** Bring the masked tiles in line with the fog (only tiles touching `area`, if given). */
async function syncTiles(ctx: Ctx, f: FogState | undefined, area?: { x: number; y: number; w: number; h: number }) {
  const live = liveScene(ctx.ext('map'));
  const tiles = (ctx.ext('map').list('tiles') as { id: string; data: MapTile }[]).filter(t => t.data.scene === live);
  const ids = new Set(tiles.map(t => t.id));
  for (const { id } of ctx.list('fogtiles')) if (!ids.has(id)) ctx.del('fogtiles', id);
  const masks: Promise<() => void>[] = []; // made in parallel, written in tile order
  for (const { id, data: t } of tiles) {
    if (area && (t.x >= area.x + area.w || t.y >= area.y + area.h || t.x + t.w <= area.x || t.y + t.h <= area.y)) continue;
    const had = ctx.get('fogtiles', id) !== undefined;
    if (!f || !f.on || revealed(f, t.x, t.y, t.w, t.h)) { if (had) ctx.del('fogtiles', id); continue; }
    // Fogged rectangles inside this tile, one per run of fogged cells in a row.
    const b = cells(f), rects: { x: number; y: number; w: number; h: number }[] = [];
    let any = false;
    const c0 = colOf(f, t.x), c1 = lastCol(f, t.x + t.w), r0 = rowOf(f, t.y), r1 = lastRow(f, t.y + t.h);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (isOpen(f, b, c, r)) { any = true; continue; }
        let end = c; while (end + 1 <= c1 && !isOpen(f, b, end + 1, r)) end++;
        const x = (f.ox ?? 0) + c * f.cell - t.x, y = (f.oy ?? 0) + r * f.cell - t.y;
        rects.push({ x, y, w: (end - c + 1) * f.cell, h: f.cell });
        c = end;
      }
    }
    if (!any) { if (had) ctx.del('fogtiles', id); continue; } // fully fogged: nothing at all
    masks.push(ctx.images.mask(t.asset, rects, t.scale ?? 1).then(asset => () => ctx.put('fogtiles', id, { left: t.x, top: t.y, w: t.w, h: t.h, asset, ...(t.scale ? { scale: t.scale } : {}) } satisfies FogTile)));
  }
  for (const write of await Promise.all(masks)) write();
}

const state = (ctx: Ctx) => ctx.get('fog', 'state') as FogState | undefined;
const liveMap = (ctx: Ctx) => ctx.ext('map').get('scene', 'current') as Scene | undefined;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : NaN);
/** Is this scene the live one? (On a table from before scenes there is only the live one.) */
const isLive = (ctx: Ctx, s: Scene | undefined) => !s?.id || s.id === liveScene(ctx.ext('map'));

/** The fog of a scene: the live one's, or the one kept for a scene being prepared. */
function fogOf(ctx: Ctx, s: Scene | undefined): FogState | undefined {
  return isLive(ctx, s) ? state(ctx) : ctx.get('prep', s!.id!) as FogState | undefined;
}

/** Write the live scene's fog and bring the masked tiles in line. */
async function save0(ctx: Ctx, f: FogState) { ctx.put('fog', 'state', f); await syncTiles(ctx, f); }

async function save(ctx: Ctx, f: FogState, area?: { x: number; y: number; w: number; h: number }) {
  const s = viewed(ctx.ext('map'));
  if (!isLive(ctx, s)) {
    ctx.put('prep', s!.id!, f, { visibleTo: [] }); // players see nothing of it until it is live
    // The first fog at the table, in a scene being prepared: the live scene gets its own, off, so it stays unfogged when it comes back.
    const l = liveMap(ctx);
    if (!state(ctx) && l?.id) ctx.put('fog', 'state', fresh(l, false));
    return;
  }
  ctx.put('fog', 'state', f);
  await syncTiles(ctx, f, area);
}

export default {
  commands: {
    async enable(ctx: Ctx, a: { on?: boolean }) {
      const no = gmOnly(ctx); if (no) return no;
      const s = viewed(ctx.ext('map')), old = fogOf(ctx, s);
      await save(ctx, old && old.rev === (s?.rev ?? '') ? { ...old, on: !!a?.on } : fresh(s, !!a?.on));
    },
    async reveal(ctx: Ctx, a: { x?: number; y?: number; w?: number; h?: number; show?: boolean }) {
      const no = gmOnly(ctx); if (no) return no;
      const f = fogOf(ctx, viewed(ctx.ext('map')));
      if (!f) return { error: 'Önce sisi aç' };
      const rect = { x: num(a?.x), y: num(a?.y), w: num(a?.w), h: num(a?.h) };
      if (Object.values(rect).some(Number.isNaN) || rect.w <= 0 || rect.h <= 0) return { error: 'Geçersiz alan' };
      // Tiles to re-mask: everything touching the cells the rectangle covers, not just the rectangle.
      const ox = f.ox ?? 0, oy = f.oy ?? 0, cx = ox + colOf(f, rect.x) * f.cell, cy = oy + rowOf(f, rect.y) * f.cell;
      const cellRect = { x: cx, y: cy, w: ox + (lastCol(f, rect.x + rect.w) + 1) * f.cell - cx, h: oy + (lastRow(f, rect.y + rect.h) + 1) * f.cell - cy };
      await save(ctx, paint(f, a.show !== false, rect), cellRect);
    },
    async all(ctx: Ctx, a: { show?: boolean }) {
      const no = gmOnly(ctx); if (no) return no;
      const f = fogOf(ctx, viewed(ctx.ext('map')));
      if (!f) return { error: 'Önce sisi aç' };
      await save(ctx, paint(f, !!a?.show));
    },
  },

  /**
   * Another scene went live: its fog (prepared, or fully fogged if fog is on) becomes the players' fog,
   * and the old scene's fog is kept for when it comes back. A new map in a scene: its fog starts over,
   * fully fogged (fog stays on if it was). New tiles: re-mask. The GM looks at a scene with no fog yet:
   * it gets one like the live scene's (on or off), so what the GM sees is what players will get.
   */
  reactTo: ['map'],
  async react(ctx: Ctx, change: { ext: string; ops: { coll: string }[] }) {
    if (change.ext !== 'map' || !change.ops.some(o => ['tiles', 'scene', 'scenes', 'view'].includes(o.coll))) return;
    const m = ctx.ext('map'), s = liveMap(ctx);
    if (!s) return;
    for (const { id } of ctx.list('prep')) if (!m.get('scenes', id)) ctx.del('prep', id); // its scene was deleted
    let f = state(ctx);
    if (s.id && f?.of !== s.id) {
      // The table's fog from before scenes, or from before any map: it is this first scene's.
      if (f && !f.of) f = f.rev === s.rev ? { ...f, of: s.id } : fresh(s, f.on);
      else {
        if (f?.of && m.get('scenes', f.of)) ctx.put('prep', f.of, f, { visibleTo: [] }); // kept for when it comes back
        const kept = ctx.get('prep', s.id) as FogState | undefined;
        if (kept) ctx.del('prep', s.id);
        // No fog kept for it: the scene was live before fog existed (the GM's view of a scene gives it one, below), so none.
        f = kept ? (kept.rev === s.rev ? kept : fresh(s, kept.on)) : f && fresh(s, false);
      }
      if (f && f.rev === s.rev && !fits(f, s)) f = regrid(f, s);
      if (f) await save0(ctx, f);
    } else if (f && f.rev !== s.rev) await save0(ctx, f = fresh(s, f.on)); // a new map starts fully fogged
    else if (f && !fits(f, s)) await save0(ctx, f = regrid(f, s)); // the grid changed: the fog's cells follow it
    else if (f && change.ops.some(o => o.coll === 'tiles')) await syncTiles(ctx, f);
    // The GM looks at a scene with no fog yet: it gets one like the live scene's, so what the GM sees is what players will get.
    const v = viewed(m);
    if (f && v?.id && v.id !== s.id) {
      const p = ctx.get('prep', v.id) as FogState | undefined;
      if (!p || p.rev !== v.rev) ctx.put('prep', v.id, fresh(v, p?.on ?? f.on), { visibleTo: [] });
      else if (!fits(p, v)) ctx.put('prep', v.id, regrid(p, v), { visibleTo: [] });
    }
  },

  /** Only records with a place on the map can be under fog. */
  seeWhen: ['x', 'y'],
  see(user: User, rec: SeenRecord, own: Reader): boolean {
    const f = own.get('fog', 'state') as FogState | undefined;
    if (!f?.on) return true;
    const d = rec.data;
    if (!d || typeof d !== 'object' || typeof d.x !== 'number' || typeof d.y !== 'number') return true;
    if (typeof d.rev === 'string' && d.rev !== f.rev) return false; // belongs to a map the fog has not caught up with
    if (d.owner !== undefined && d.owner === user.id) return true;
    return revealed(f, d.x, d.y, typeof d.w === 'number' ? d.w : 0, typeof d.h === 'number' ? d.h : 0);
  },
};

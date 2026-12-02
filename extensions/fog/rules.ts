// Fog of war, revealed by the GM. The map is divided into cells; a cell is revealed or not.
// While fog is on, a player never receives:
//   - any record with map coordinates (numeric x, y, optionally w, h) that is not fully revealed,
//     except records they own (data.owner === their id): map tiles, tokens, notes...
//   - map pixels under fog: a tile that is only partly revealed is replaced by a copy with the
//     fogged cells painted black (made on the server), stored here as a "fogtile".
import type { Ctx, Reader, SeenRecord } from '../../src/core/table.ts';
import type { User } from '../../src/core/types.ts';
import type { MapTile, Scene } from '../map/rules.ts';

export interface FogState { on: boolean; cell: number; cols: number; rows: number; rev: string; bits: string } // bits: base64, 1 bit per cell, 1 = revealed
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
  const c0 = Math.floor(x / f.cell), r0 = Math.floor(y / f.cell);
  const c1 = w > 0 ? Math.ceil((x + w) / f.cell) - 1 : c0, r1 = h > 0 ? Math.ceil((y + h) / f.cell) - 1 : r0;
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (!isOpen(f, b, c, r)) return false;
  return true;
}

const gmOnly = (ctx: Ctx) => (ctx.user.role === 'gm' ? null : { error: 'Bunu sadece GM yapabilir' });

/** All fogged. Without a map, an empty grid whose rev matches no map, so the first map's tiles stay hidden too. */
function fresh(scene: Scene | undefined, on: boolean): FogState {
  if (!scene) return { on, cell: 50, cols: 0, rows: 0, rev: '', bits: '' };
  // Cells follow the grid, but never more than ~300k of them, so the state stays a small record.
  const cell = Math.max(scene.grid || 50, Math.ceil(Math.sqrt((scene.width * scene.height) / 300000)));
  const cols = Math.ceil(scene.width / cell), rows = Math.ceil(scene.height / cell);
  return { on, cell, cols, rows, rev: scene.rev, bits: Buffer.alloc(Math.ceil((cols * rows) / 8)).toString('base64') };
}

/** Set cells in a map-pixel rectangle (or all) to revealed/hidden. Returns the new state. */
function paint(f: FogState, show: boolean, rect?: { x: number; y: number; w: number; h: number }): FogState {
  const b = new Uint8Array(cells(f));
  const c0 = rect ? Math.max(0, Math.floor(rect.x / f.cell)) : 0, r0 = rect ? Math.max(0, Math.floor(rect.y / f.cell)) : 0;
  const c1 = rect ? Math.min(f.cols - 1, Math.ceil((rect.x + rect.w) / f.cell) - 1) : f.cols - 1;
  const r1 = rect ? Math.min(f.rows - 1, Math.ceil((rect.y + rect.h) / f.cell) - 1) : f.rows - 1;
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
    const i = r * f.cols + c;
    if (show) b[i >> 3] |= 1 << (i & 7); else b[i >> 3] &= ~(1 << (i & 7));
  }
  return { ...f, bits: Buffer.from(b).toString('base64') };
}

/** Bring the masked tiles in line with the fog (only tiles touching `area`, if given). */
async function syncTiles(ctx: Ctx, f: FogState | undefined, area?: { x: number; y: number; w: number; h: number }) {
  const tiles = ctx.ext('map').list('tiles') as { id: string; data: MapTile }[];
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
    const c0 = Math.floor(t.x / f.cell), c1 = Math.ceil((t.x + t.w) / f.cell) - 1, r0 = Math.floor(t.y / f.cell), r1 = Math.ceil((t.y + t.h) / f.cell) - 1;
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (isOpen(f, b, c, r)) { any = true; continue; }
        let end = c; while (end + 1 <= c1 && !isOpen(f, b, end + 1, r)) end++;
        const x = c * f.cell - t.x, y = r * f.cell - t.y;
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
const scene = (ctx: Ctx) => ctx.ext('map').get('scene', 'current') as Scene | undefined;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : NaN);

async function save(ctx: Ctx, f: FogState, area?: { x: number; y: number; w: number; h: number }) {
  ctx.put('fog', 'state', f);
  await syncTiles(ctx, f, area);
}

export default {
  commands: {
    async enable(ctx: Ctx, a: { on?: boolean }) {
      const no = gmOnly(ctx); if (no) return no;
      const s = scene(ctx), old = state(ctx);
      await save(ctx, old && old.rev === (s?.rev ?? '') ? { ...old, on: !!a?.on } : fresh(s, !!a?.on));
    },
    async reveal(ctx: Ctx, a: { x?: number; y?: number; w?: number; h?: number; show?: boolean }) {
      const no = gmOnly(ctx); if (no) return no;
      const f = state(ctx);
      if (!f) return { error: 'Önce sisi aç' };
      const rect = { x: num(a?.x), y: num(a?.y), w: num(a?.w), h: num(a?.h) };
      if (Object.values(rect).some(Number.isNaN) || rect.w <= 0 || rect.h <= 0) return { error: 'Geçersiz alan' };
      // Tiles to re-mask: everything touching the cells the rectangle covers, not just the rectangle.
      const cx = Math.floor(rect.x / f.cell) * f.cell, cy = Math.floor(rect.y / f.cell) * f.cell;
      const cellRect = { x: cx, y: cy, w: Math.ceil((rect.x + rect.w) / f.cell) * f.cell - cx, h: Math.ceil((rect.y + rect.h) / f.cell) * f.cell - cy };
      await save(ctx, paint(f, a.show !== false, rect), cellRect);
    },
    async all(ctx: Ctx, a: { show?: boolean }) {
      const no = gmOnly(ctx); if (no) return no;
      const f = state(ctx);
      if (!f) return { error: 'Önce sisi aç' };
      await save(ctx, paint(f, !!a?.show));
    },
  },

  /** A new map: start over fully fogged (fog stays on if it was). New tiles: re-mask. */
  reactTo: ['map'],
  async react(ctx: Ctx, change: { ext: string; ops: { coll: string }[] }) {
    if (change.ext !== 'map' || !change.ops.some(o => o.coll === 'tiles' || o.coll === 'scene')) return;
    const f = state(ctx), s = scene(ctx);
    if (!f || !s) return;
    if (f.rev !== s.rev) await save(ctx, fresh(s, f.on)); // the cell size stays as it was when fog started
    else if (change.ops.some(o => o.coll === 'tiles')) await syncTiles(ctx, f);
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

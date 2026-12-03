// Scenes and their maps. The GM can prepare several scenes (a map image, a grid, and whatever other
// extensions place in it) and show one to the players: the live scene. While the GM looks at another
// scene to prepare it, players stay on the live one and receive nothing of the others.
//
// A scene's uploaded image is cut into tiles; the full image's hash stays in a GM-only record, so a
// player can only ever fetch tiles they are allowed to see. Tiles carry x, y, w, h in map pixels,
// which is what visibility rules such as fog look at.
//
// Any record, of any extension, that carries a `scene` field belongs to that scene: players receive
// it only while that scene is live (the `see` rule below). Records without one show in every scene.
import type { Ctx, Reader, SeenRecord } from '../../src/core/table.ts';
import type { User } from '../../src/core/types.ts';

export const TILE = 512;
/** Maps larger than this (either side) also get an overview at OVERVIEW scale, for zoomed-out views. */
export const OVERVIEW_ABOVE = 2048, OVERVIEW = 0.25;
/**
 * A scene. width and height are 0 until it has a map. rev changes with every new map image.
 * overview: the scale of the overview tiles, if this map has them.
 * id: missing only on tables from before scenes, which have one unnamed scene.
 * grid: a square's size in map pixels (0: none); gridX, gridY: where a square starts (0 ≤ gridX < grid),
 * for a map image with its own grid; gridHidden: the table draws no lines (the image has them).
 */
export interface Scene { id?: string; name?: string; width: number; height: number; grid: number; gridX?: number; gridY?: number; gridHidden?: boolean; tile: number; rev: string; overview?: number }
/** Where a square starts, for any scene (older ones have no gridX, gridY). */
export const gridOrigin = (s: Scene | undefined) => ({ x: s?.gridX ?? 0, y: s?.gridY ?? 0 });
/**
 * rev: the map image this tile belongs to, so a visibility rule can refuse tiles of a map it has not caught up with.
 * scale: overview tiles only: the tile image's pixels per map pixel (full tiles have none, meaning 1).
 * scene: the scene it belongs to.
 */
export interface MapTile { x: number; y: number; w: number; h: number; asset: string; rev: string; scale?: number; scene?: string }

const gmOnly = (ctx: Ctx) => (ctx.user.role === 'gm' ? null : { error: 'Bunu sadece GM yapabilir' });

/** Data: `scene/current` is the live scene (everyone); `scenes/<id>` every scene and `view/gm` the one the GM looks at (GM only). */
const live = (r: Reader) => r.get('scene', 'current') as Scene | undefined;
const sceneOf = (r: Reader, id: string) => r.get('scenes', id) as Scene | undefined;
/** The scene the GM is working on: the one they look at, else the live one. */
export function viewed(r: Reader): Scene | undefined {
  const v = r.get('view', 'gm') as { id: string } | undefined;
  return (v && sceneOf(r, v.id)) || live(r);
}

/** Write a scene; if it is the live one, the public copy too. */
function store(ctx: Ctx, s: Scene) {
  if (!s.id) { ctx.put('scene', 'current', s); return; }
  ctx.put('scenes', s.id, s, { visibleTo: [] });
  if (live(ctx)?.id === s.id) ctx.put('scene', 'current', s);
}

/**
 * A table from before scenes has one scene without an id. Give it one, so a second scene can be added:
 * its tiles and image move under that id. Other extensions' records without a scene stay where they
 * are (in every scene); tokens take their scene from this (see tokens' reaction).
 */
function adopt(ctx: Ctx): Scene | undefined {
  const old = live(ctx);
  if (!old || old.id) return old;
  const s: Scene = { ...old, id: ctx.newId(), name: 'Sahne 1' };
  for (const t of ctx.list('tiles')) { ctx.del('tiles', t.id); ctx.put('tiles', `${s.id}_${t.id}`, { ...(t.data as MapTile), scene: s.id }); }
  const src = ctx.get('source', 'current');
  if (src) { ctx.del('source', 'current'); ctx.put('source', s.id!, src, { visibleTo: [] }); }
  ctx.put('scenes', s.id!, s, { visibleTo: [] });
  ctx.put('scene', 'current', s);
  return s;
}

function newScene(ctx: Ctx, name: string): Scene {
  const order = ctx.list('scenes').length;
  return { id: ctx.newId(), name: name || `Sahne ${order + 1}`, width: 0, height: 0, grid: 0, tile: TILE, rev: '' };
}

const nameOf = (v: unknown) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
const same = (a: string | undefined, b: string) => (a ?? '').toLocaleLowerCase('tr') === b.toLocaleLowerCase('tr');

export default {
  commands: {
    /** A new map image for the scene the GM is working on (the first one makes the first scene). */
    async setMap(ctx: Ctx, a: { asset?: string }) {
      const no = gmOnly(ctx); if (no) return no;
      const asset = String(a?.asset);
      if (!/^[0-9a-f]{64}$/.test(asset)) return { error: 'Geçersiz görsel' };
      let cut;
      try { cut = await ctx.images.tile(asset, TILE, { overview: OVERVIEW, overviewAbove: OVERVIEW_ABOVE }); } catch { return { error: 'Görsel okunamadı' }; }
      let s = viewed(ctx);
      if (!s) { s = newScene(ctx, 'Sahne 1'); ctx.put('scene', 'current', s); }
      const id = s.id, prefix = id ? id + '_' : '';
      const rev = ctx.newId(), keep = new Set<string>();
      for (const t of cut.tiles) {
        const tid = prefix + (t.scale < 1 ? `o${t.col}-${t.row}` : `${t.col}-${t.row}`); keep.add(tid);
        ctx.put('tiles', tid, { x: t.x, y: t.y, w: t.w, h: t.h, asset: t.asset, rev, ...(t.scale < 1 ? { scale: t.scale } : {}), ...(id ? { scene: id } : {}) } satisfies MapTile);
      }
      for (const t of ctx.list('tiles')) if (!keep.has(t.id) && (t.data as MapTile).scene === id) ctx.del('tiles', t.id);
      ctx.put('source', id ?? 'current', { asset }, { visibleTo: [] });
      const { overview: _, ...rest } = s;
      store(ctx, { ...rest, width: cut.width, height: cut.height, tile: TILE, rev, ...(cut.tiles.some(t => t.scale < 1) ? { overview: OVERVIEW } : {}) });
    },
    /** size: square size (hundredths of a pixel count, for images whose squares are not whole pixels); x, y: where a square starts; show: draw lines. Missing ones stay. */
    setGrid(ctx: Ctx, a: { size?: number; x?: number; y?: number; show?: boolean }) {
      const no = gmOnly(ctx); if (no) return no;
      const s = viewed(ctx);
      if (!s?.width) return { error: 'Önce bir harita yükle' };
      const grid = a?.size === undefined ? s.grid : Math.round(Number(a.size) * 100) / 100;
      if (!(grid === 0 || (grid >= 10 && grid <= 1000))) return { error: 'Izgara 10–1000 piksel ya da 0 (kapalı)' };
      const at = (v: unknown, old: number | undefined) => {
        if (v === undefined) return old ?? 0;
        const n = Number(v);
        return Number.isFinite(n) && grid > 0 ? Math.round((((n % grid) + grid) % grid) * 100) / 100 : NaN;
      };
      const gridX = at(a?.x, s.gridX), gridY = at(a?.y, s.gridY);
      if (Number.isNaN(gridX) || Number.isNaN(gridY)) return { error: 'Geçersiz ızgara başlangıcı' };
      const { gridX: _x, gridY: _y, gridHidden: _h, ...rest } = s;
      const hidden = a?.show === undefined ? !!s.gridHidden : !a.show;
      store(ctx, { ...rest, grid, ...(grid && (gridX || gridY) ? { gridX: gridX % grid, gridY: gridY % grid } : {}), ...(hidden ? { gridHidden: true } : {}) });
    },

    /** A new, empty scene, which the GM then looks at to prepare it. Players stay where they are. */
    addScene(ctx: Ctx, a: { name?: string }) {
      const no = gmOnly(ctx); if (no) return no;
      const name = nameOf(a?.name);
      if (name && ctx.list('scenes').some(s => same((s.data as Scene).name, name))) return { error: 'Bu adda bir sahne var' };
      const first = adopt(ctx);
      const s = newScene(ctx, name);
      ctx.put('scenes', s.id!, s, { visibleTo: [] });
      if (!first) ctx.put('scene', 'current', s); // the very first scene is live at once
      ctx.put('view', 'gm', { id: s.id }, { visibleTo: [] });
    },
    /** Look at a scene, to prepare it. Players do not follow. */
    view(ctx: Ctx, a: { id?: string }) {
      const no = gmOnly(ctx); if (no) return no;
      const s = sceneOf(ctx, String(a?.id));
      if (!s) return { error: 'Böyle bir sahne yok' };
      ctx.put('view', 'gm', { id: s.id }, { visibleTo: [] });
    },
    /** Show a scene to the players. */
    goLive(ctx: Ctx, a: { id?: string }) {
      const no = gmOnly(ctx); if (no) return no;
      const s = sceneOf(ctx, String(a?.id));
      if (!s) return { error: 'Böyle bir sahne yok' };
      ctx.put('scene', 'current', s);
      ctx.put('view', 'gm', { id: s.id }, { visibleTo: [] });
    },
    renameScene(ctx: Ctx, a: { id?: string; name?: string }) {
      const no = gmOnly(ctx); if (no) return no;
      const s = sceneOf(ctx, String(a?.id));
      if (!s) return { error: 'Böyle bir sahne yok' };
      const name = nameOf(a?.name);
      if (!name) return { error: 'Sahneye bir ad ver' };
      if (ctx.list('scenes').some(o => o.id !== s.id && same((o.data as Scene).name, name))) return { error: 'Bu adda bir sahne var' };
      store(ctx, { ...s, name });
    },
    /** Delete a scene that is not live, with its map. Tokens and the like in it go too (their extensions react). */
    removeScene(ctx: Ctx, a: { id?: string }) {
      const no = gmOnly(ctx); if (no) return no;
      const s = sceneOf(ctx, String(a?.id));
      if (!s) return { error: 'Böyle bir sahne yok' };
      if (live(ctx)?.id === s.id) return { error: 'Oyuncuların gördüğü sahne silinemez; önce başka bir sahneye geç' };
      for (const t of ctx.list('tiles')) if ((t.data as MapTile).scene === s.id) ctx.del('tiles', t.id);
      if (ctx.get('source', s.id!)) ctx.del('source', s.id!);
      ctx.del('scenes', s.id!);
      const v = ctx.get('view', 'gm') as { id: string } | undefined;
      if (v?.id === s.id) ctx.put('view', 'gm', { id: live(ctx)?.id }, { visibleTo: [] });
    },
  },

  /** A record that belongs to a scene reaches players only while that scene is live. */
  seeWhen: ['scene'],
  see(_user: User, rec: SeenRecord, own: Reader): boolean {
    const s = rec.data.scene;
    if (typeof s !== 'string') return true;
    return live(own)?.id === s;
  },
};

/** For other extensions' rules: the scene a record placed by this user belongs to (none on old tables). */
export const sceneFor = (ctx: Ctx): string | undefined => { const m = ctx.ext('map'); return (ctx.user.role === 'gm' ? viewed(m) : live(m))?.id; };
/** For other extensions' rules: the live scene's id. */
export const liveScene = (r: Reader): string | undefined => live(r)?.id;

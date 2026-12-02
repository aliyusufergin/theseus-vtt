// The current scene. The uploaded image is cut into tiles; the full image's hash stays in a
// GM-only record, so a player can only ever fetch tiles they are allowed to see. Tiles carry
// x, y, w, h in map pixels, which is what visibility rules such as fog look at.
import type { Ctx } from '../../src/core/table.ts';

export const TILE = 512;
/** Maps larger than this (either side) also get an overview at OVERVIEW scale, for zoomed-out views. */
export const OVERVIEW_ABOVE = 2048, OVERVIEW = 0.25;
/** overview: the scale of the overview tiles, if this map has them. */
export interface Scene { width: number; height: number; grid: number; tile: number; rev: string; overview?: number }
/**
 * rev: the scene this tile belongs to, so a visibility rule can refuse tiles of a scene it has not caught up with.
 * scale: overview tiles only: the tile image's pixels per map pixel (full tiles have none, meaning 1).
 */
export interface MapTile { x: number; y: number; w: number; h: number; asset: string; rev: string; scale?: number }

const gmOnly = (ctx: Ctx) => (ctx.user.role === 'gm' ? null : { error: 'Bunu sadece GM yapabilir' });

export default {
  commands: {
    async setMap(ctx: Ctx, a: { asset?: string }) {
      const no = gmOnly(ctx); if (no) return no;
      const asset = String(a?.asset);
      if (!/^[0-9a-f]{64}$/.test(asset)) return { error: 'Geçersiz görsel' };
      let cut;
      try { cut = await ctx.images.tile(asset, TILE, { overview: OVERVIEW, overviewAbove: OVERVIEW_ABOVE }); } catch { return { error: 'Görsel okunamadı' }; }
      const old = ctx.get('scene', 'current') as Scene | undefined;
      const rev = ctx.newId(), keep = new Set<string>();
      for (const t of cut.tiles) {
        const id = t.scale < 1 ? `o${t.col}-${t.row}` : `${t.col}-${t.row}`; keep.add(id);
        ctx.put('tiles', id, { x: t.x, y: t.y, w: t.w, h: t.h, asset: t.asset, rev, ...(t.scale < 1 ? { scale: t.scale } : {}) } satisfies MapTile);
      }
      for (const { id } of ctx.list('tiles')) if (!keep.has(id)) ctx.del('tiles', id);
      ctx.put('source', 'current', { asset }, { visibleTo: [] });
      const overview = cut.tiles.some(t => t.scale < 1) ? { overview: OVERVIEW } : {};
      ctx.put('scene', 'current', { width: cut.width, height: cut.height, grid: old?.grid ?? 0, tile: TILE, rev, ...overview } satisfies Scene);
    },
    setGrid(ctx: Ctx, a: { size?: number }) {
      const no = gmOnly(ctx); if (no) return no;
      const old = ctx.get('scene', 'current') as Scene | undefined;
      if (!old) return { error: 'Önce bir harita yükle' };
      const grid = Math.round(Number(a?.size));
      if (!(grid === 0 || (grid >= 10 && grid <= 1000))) return { error: 'Izgara 10–1000 piksel ya da 0 (kapalı)' };
      ctx.put('scene', 'current', { ...old, grid });
    },
  },
};

// The current scene. The uploaded image is cut into tiles; the full image's hash stays in a
// GM-only record, so a player can only ever fetch tiles they are allowed to see. Tiles carry
// x, y, w, h in map pixels, which is what visibility rules such as fog look at.
import type { Ctx } from '../../src/core/table.ts';

export const TILE = 512;
export interface Scene { width: number; height: number; grid: number; tile: number; rev: string }
/** rev: the scene this tile belongs to, so a visibility rule can refuse tiles of a scene it has not caught up with. */
export interface MapTile { x: number; y: number; w: number; h: number; asset: string; rev: string }

const gmOnly = (ctx: Ctx) => (ctx.user.role === 'gm' ? null : { error: 'Bunu sadece GM yapabilir' });

export default {
  commands: {
    async setMap(ctx: Ctx, a: { asset?: string }) {
      const no = gmOnly(ctx); if (no) return no;
      const asset = String(a?.asset);
      if (!/^[0-9a-f]{64}$/.test(asset)) return { error: 'Geçersiz görsel' };
      let cut;
      try { cut = await ctx.images.tile(asset, TILE); } catch { return { error: 'Görsel okunamadı' }; }
      const old = ctx.get('scene', 'current') as Scene | undefined;
      const rev = ctx.newId(), keep = new Set<string>();
      for (const t of cut.tiles) {
        const id = `${t.col}-${t.row}`; keep.add(id);
        ctx.put('tiles', id, { x: t.x, y: t.y, w: t.w, h: t.h, asset: t.asset, rev } satisfies MapTile);
      }
      for (const { id } of ctx.list('tiles')) if (!keep.has(id)) ctx.del('tiles', id);
      ctx.put('source', 'current', { asset }, { visibleTo: [] });
      ctx.put('scene', 'current', { width: cut.width, height: cut.height, grid: old?.grid ?? 0, tile: TILE, rev } satisfies Scene);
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

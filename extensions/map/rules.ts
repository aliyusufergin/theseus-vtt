// The current scene: one map image with its size in pixels, and an optional square grid.
import type { Ctx } from '../../src/core/table.ts';

export interface Scene { asset: string; width: number; height: number; grid: number }

const gmOnly = (ctx: Ctx) => (ctx.user.role === 'gm' ? null : { error: 'Bunu sadece GM yapabilir' });

export default {
  commands: {
    setMap(ctx: Ctx, a: { asset?: string; width?: number; height?: number }) {
      const no = gmOnly(ctx); if (no) return no;
      if (!/^[0-9a-f]{64}$/.test(String(a?.asset))) return { error: 'Geçersiz görsel' };
      const width = Math.round(Number(a.width)), height = Math.round(Number(a.height));
      if (!(width > 0 && height > 0 && width <= 20000 && height <= 20000)) return { error: 'Geçersiz boyut' };
      const old = ctx.get('scene', 'current') as Scene | undefined;
      ctx.put('scene', 'current', { asset: String(a.asset), width, height, grid: old?.grid ?? 0 } satisfies Scene);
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

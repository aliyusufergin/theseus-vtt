// Pings: a long press (or a double click) on the map puts a short-lived ring at that point on
// everyone's screen, with the name of who made it. One record per person (their latest ping), so
// the table never fills up. A ping made at a fogged point stays with its maker and the GM, even if
// that place is revealed later; while it lasts, fog's own rule also hides it (it carries x, y).
import type { Ctx } from '../../src/core/table.ts';
import type { Scene } from '../../extensions/map/rules.ts';

/** n: changes with every ping, so a ping at the same place again still shows. at: server time. */
export interface Ping { x: number; y: number; owner: string; name: string; at: number; n: string; rev?: string; fogged: boolean }

/** How long a ring shows, in ms. */
export const PING_MS = 4000;
/** One ping per person per this many ms. */
export const MIN_GAP_MS = 700;

interface FogState { on: boolean; cell: number; cols: number; rows: number; rev: string; bits: string; ox?: number; oy?: number }

/** Is this point under fog? (Read from the fog extension's state, the same cells fog uses.) */
function fogged(ctx: Ctx, x: number, y: number): boolean {
  const f = ctx.ext('fog').get('fog', 'state') as FogState | undefined;
  if (!f?.on) return false;
  const c = Math.floor((x - (f.ox ?? 0)) / f.cell), r = Math.floor((y - (f.oy ?? 0)) / f.cell); // cells start at ox, oy
  if (c < 0 || r < 0 || c >= f.cols || r >= f.rows) return true;
  const i = r * f.cols + c, b = Buffer.from(f.bits, 'base64');
  return !(b[i >> 3] & (1 << (i & 7)));
}

const num = (v: unknown) => (v === null || v === undefined || v === '' || typeof v === 'boolean' ? NaN : Number(v));

export default {
  commands: {
    ping(ctx: Ctx, a: { x?: number; y?: number }) {
      const x = num(a?.x), y = num(a?.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return { error: 'Haritada geçerli bir nokta seç' };
      const scene = ctx.ext('map').get('scene', 'current') as Scene | undefined;
      if (!scene) return { error: 'Henüz harita yok' };
      if (x < 0 || y < 0 || x > scene.width || y > scene.height) return { error: 'İşaret haritanın içinde olmalı' };
      const last = ctx.get('pings', ctx.user.id) as Ping | undefined;
      if (last && ctx.now() - last.at < MIN_GAP_MS) return { error: 'Çok sık işaret koyuyorsun; bir an bekle' };
      const hidden = fogged(ctx, x, y);
      const p: Ping = { x: Math.round(x), y: Math.round(y), owner: ctx.user.id, name: ctx.user.name, at: ctx.now(), n: ctx.newId(), rev: scene.rev, fogged: hidden };
      // Under fog: only its maker (and the GM, who receives everything).
      ctx.put('pings', ctx.user.id, p, { visibleTo: hidden ? (ctx.user.role === 'gm' ? [] : [ctx.user.id]) : 'all' });
    },
  },

  /** A new map: the old map's pings mean nothing there. */
  reactTo: ['map'],
  react(ctx: Ctx, change: { ext: string; ops: { coll: string }[] }) {
    if (change.ext !== 'map' || !change.ops.some(o => o.coll === 'scene')) return;
    const rev = (ctx.ext('map').get('scene', 'current') as Scene | undefined)?.rev;
    for (const { id, data } of ctx.list('pings')) if ((data as Ping).rev !== rev) ctx.del('pings', id);
  },
};

// Tokens on the map. The GM can add any token, hidden from players if wanted; a player can add
// tokens they own. Moving and removing: the GM, or the token's owner.
import type { Ctx } from '../../src/core/table.ts';

export interface Token { name: string; color: string; x: number; y: number; size: number; owner: string | null; hidden: boolean }

const num = (v: unknown, min: number, max: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : NaN; };
const COLOR = /^#[0-9a-fA-F]{6}$/;
const vis = (t: Token) => (t.hidden ? [] : 'all') as 'all' | string[];
const mayChange = (ctx: Ctx, t: Token) => ctx.user.role === 'gm' || t.owner === ctx.user.id;
/** A token the player may not see answers like a missing one, so errors reveal nothing. */
const find = (ctx: Ctx, id: unknown) => { const t = ctx.get('tokens', String(id)) as Token | undefined; return t && (!t.hidden || ctx.user.role === 'gm') ? t : undefined; };

export default {
  commands: {
    add(ctx: Ctx, a: Partial<Token>) {
      const name = String(a?.name ?? '').trim().slice(0, 40);
      if (!name) return { error: 'Token için bir ad gir' };
      const x = num(a.x, -1e5, 1e5), y = num(a.y, -1e5, 1e5), size = num(a.size ?? 70, 5, 2000);
      if ([x, y, size].some(Number.isNaN)) return { error: 'Geçersiz konum' };
      const gm = ctx.user.role === 'gm';
      const t: Token = { name, color: COLOR.test(String(a.color)) ? String(a.color) : '#3b82f6', x, y, size,
        owner: gm ? null : ctx.user.id, hidden: gm && !!a.hidden };
      ctx.put('tokens', ctx.newId(), t, { visibleTo: vis(t) });
    },
    move(ctx: Ctx, a: { id?: string; x?: number; y?: number }) {
      const t = find(ctx, a?.id);
      if (!t) return { error: 'Token yok' };
      if (!mayChange(ctx, t)) return { error: 'Bu tokenı taşıyamazsın' };
      const x = num(a.x, -1e5, 1e5), y = num(a.y, -1e5, 1e5);
      if (Number.isNaN(x) || Number.isNaN(y)) return { error: 'Geçersiz konum' };
      ctx.put('tokens', String(a.id), { ...t, x, y }, { visibleTo: vis(t) });
    },
    remove(ctx: Ctx, a: { id?: string }) {
      const t = find(ctx, a?.id);
      if (!t) return { error: 'Token yok' };
      if (!mayChange(ctx, t)) return { error: 'Bu tokenı silemezsin' };
      ctx.del('tokens', String(a.id));
    },
    setHidden(ctx: Ctx, a: { id?: string; hidden?: boolean }) {
      if (ctx.user.role !== 'gm') return { error: 'Bunu sadece GM yapabilir' };
      const t = find(ctx, a?.id);
      if (!t) return { error: 'Token yok' };
      const next = { ...t, hidden: !!a.hidden };
      ctx.put('tokens', String(a.id), next, { visibleTo: vis(next) });
    },
  },
};

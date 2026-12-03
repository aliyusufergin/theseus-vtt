// Status marks and a health bar for tokens, tied to no game system.
//
// tok/<token id>   what players may know about a token: a copy of its name, place and owner (so the
//                  map can draw marks over it, and fog hides it exactly as it hides the token), its
//                  marks, and its health as the GM chose to show it (exact, rough, or not at all).
//                  Visible to whoever may see the token: a hidden token's copy is GM-only, and the
//                  copy carries the token's x, y, so fog hides it too.
// hp/<token id>    exact health { cur, max, show }: the GM and the token's owner only.
// conditions/list  the mark list; the GM can add and remove entries. Absent: the defaults.
import type { Ctx } from '../../src/core/table.ts';
import type { Token } from '../../extensions/tokens/rules.ts';

export interface Condition { id: string; label: string; color: string }
export type Show = 'exact' | 'rough' | 'none';
export type Rough = 'ok' | 'hurt' | 'bad' | 'down';
export interface Hp { cur: number; max: number; show: Show }
export interface Tok {
  name: string; x: number; y: number; size: number; owner: string | null; hidden: boolean;
  marks: string[];
  hp?: { cur: number; max: number }; // only when shown exactly
  rough?: Rough;                     // only when shown roughly
  scene?: string;                    // the token's scene: the map shows the copy to players only while it is live
}

export const DEFAULTS: Condition[] = [
  { id: 'zehirli', label: 'Zehirli', color: '#22c55e' },
  { id: 'baygin', label: 'Baygın', color: '#8b5cf6' },
  { id: 'gorunmez', label: 'Görünmez', color: '#94a3b8' },
  { id: 'sersem', label: 'Sersem', color: '#eab308' },
  { id: 'yaniyor', label: 'Yanıyor', color: '#ef4444' },
];
export const ROUGH: Record<Rough, string> = { ok: 'Sağlam', hurt: 'Yaralı', bad: 'Ağır yaralı', down: 'Yere düştü' };
const COLOR = /^#[0-9a-fA-F]{6}$/;
const MAX_HP = 100000;

export function rough(cur: number, max: number): Rough {
  if (cur <= 0) return 'down';
  if (cur * 2 <= max) return 'bad';
  if (cur < max) return 'hurt';
  return 'ok';
}

const conditions = (ctx: Ctx) => (ctx.get('conditions', 'list') as { items: Condition[] } | undefined)?.items ?? DEFAULTS;
const tokenOf = (ctx: Ctx, id: string) => ctx.ext('tokens').get('tokens', id) as Token | undefined;

/** The token this user may change, or the error to show. Players get the same error whether the token is hidden, missing or someone else's. */
function editable(ctx: Ctx, raw: unknown): { id: string; t: Token } | { error: string } {
  const id = String(raw ?? '');
  const t = id ? tokenOf(ctx, id) : undefined;
  if (ctx.user.role === 'gm') return t ? { id, t } : { error: 'Token yok' };
  if (!t || t.hidden || t.owner !== ctx.user.id) return { error: 'Bu tokenı değiştiremezsin' };
  return { id, t };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Write the token's public copy from the token, its marks and its health; write the health record
 * when it changed or when who may see it changed. Writes nothing that is already so: a token move
 * costs one small record.
 */
function publish(ctx: Ctx, id: string, t: Token, change: { marks?: string[]; hp?: Hp | null } = {}) {
  const old = ctx.get('tok', id) as Tok | undefined;
  const h = change.hp === undefined ? (ctx.get('hp', id) as Hp | undefined) : change.hp ?? undefined;
  const next: Tok = { name: t.name, x: t.x, y: t.y, size: t.size, owner: t.owner, hidden: !!t.hidden, marks: change.marks ?? old?.marks ?? [], ...(t.scene ? { scene: t.scene } : {}) };
  if (h?.show === 'exact') next.hp = { cur: h.cur, max: h.max };
  if (h?.show === 'rough') next.rough = rough(h.cur, h.max);
  if (!old || !same(old, next)) ctx.put('tok', id, next, { visibleTo: t.hidden ? [] : 'all' });
  if (change.hp === null) ctx.del('hp', id);
  else if (h && (change.hp || !old || old.owner !== next.owner || old.hidden !== next.hidden))
    ctx.put('hp', id, h, { visibleTo: t.hidden || !t.owner ? [] : [t.owner] });
}

const int = (v: unknown) => { const n = Number(v); return v !== '' && v !== null && Number.isFinite(n) ? Math.round(n) : NaN; };

export default {
  commands: {
    /** Put a mark on a token or take it off (on: true/false; without it, flip). */
    toggle(ctx: Ctx, a: { token?: string; mark?: string; on?: boolean }) {
      const e = editable(ctx, a?.token); if ('error' in e) return e;
      const mark = String(a?.mark ?? '');
      if (!conditions(ctx).some(c => c.id === mark)) return { error: 'Böyle bir işaret yok' };
      const marks = (ctx.get('tok', e.id) as Tok | undefined)?.marks ?? [];
      const on = typeof a.on === 'boolean' ? a.on : !marks.includes(mark);
      publish(ctx, e.id, e.t, { marks: on ? [...new Set([...marks, mark])] : marks.filter(m => m !== mark) });
    },
    /** Set health: max (needed the first time) and cur (the first time it defaults to max). */
    setHp(ctx: Ctx, a: { token?: string; cur?: number; max?: number }) {
      const e = editable(ctx, a?.token); if ('error' in e) return e;
      const old = ctx.get('hp', e.id) as Hp | undefined;
      const max = a?.max === undefined || a.max === null ? old?.max : int(a.max);
      if (max === undefined) return { error: 'Önce en yüksek canı gir' };
      if (!(max >= 1 && max <= MAX_HP)) return { error: `En yüksek can 1 ile ${MAX_HP} arasında olmalı` };
      const cur = a?.cur === undefined || a.cur === null ? (old ? Math.min(old.cur, max) : max) : int(a.cur);
      if (!(cur >= -MAX_HP && cur <= MAX_HP)) return { error: 'Geçersiz can' };
      publish(ctx, e.id, e.t, { hp: { cur, max, show: old?.show ?? (e.t.owner ? 'exact' : 'none') } });
    },
    /** Add to (or, negative, take from) the current health. */
    changeHp(ctx: Ctx, a: { token?: string; by?: number }) {
      const e = editable(ctx, a?.token); if ('error' in e) return e;
      const old = ctx.get('hp', e.id) as Hp | undefined;
      if (!old) return { error: 'Bu tokenın can çubuğu yok' };
      const by = int(a?.by);
      if (Number.isNaN(by) || Math.abs(by) > MAX_HP) return { error: 'Geçersiz sayı' };
      publish(ctx, e.id, e.t, { hp: { ...old, cur: Math.max(-MAX_HP, Math.min(MAX_HP, old.cur + by)) } });
    },
    /** Take the health bar off the token. */
    clearHp(ctx: Ctx, a: { token?: string }) {
      const e = editable(ctx, a?.token); if ('error' in e) return e;
      if (!ctx.get('hp', e.id)) return;
      publish(ctx, e.id, e.t, { hp: null });
    },
    /** GM: what players see of this token's health: exact, rough ("Yaralı", "Ağır yaralı"), or nothing. */
    setShow(ctx: Ctx, a: { token?: string; show?: string }) {
      if (ctx.user.role !== 'gm') return { error: 'Bunu sadece GM yapabilir' };
      const e = editable(ctx, a?.token); if ('error' in e) return e;
      const show = String(a?.show) as Show;
      if (!['exact', 'rough', 'none'].includes(show)) return { error: 'Geçersiz seçim' };
      const old = ctx.get('hp', e.id) as Hp | undefined;
      if (!old) return { error: 'Bu tokenın can çubuğu yok' };
      publish(ctx, e.id, e.t, { hp: { ...old, show } });
    },
    /** GM: a new mark on the list. */
    addCondition(ctx: Ctx, a: { label?: string; color?: string }) {
      if (ctx.user.role !== 'gm') return { error: 'Bunu sadece GM yapabilir' };
      const label = String(a?.label ?? '').trim().slice(0, 24);
      if (!label) return { error: 'İşaret için bir ad gir' };
      const items = conditions(ctx);
      if (items.some(c => c.label.toLocaleLowerCase('tr') === label.toLocaleLowerCase('tr'))) return { error: 'Bu adda bir işaret zaten var' };
      if (items.length >= 40) return { error: 'En fazla 40 işaret olabilir' };
      const color = COLOR.test(String(a?.color)) ? String(a.color) : '#f97316';
      ctx.put('conditions', 'list', { items: [...items, { id: ctx.newId(), label, color }] });
    },
    /** GM: take a mark off the list, and off every token that had it. */
    removeCondition(ctx: Ctx, a: { id?: string }) {
      if (ctx.user.role !== 'gm') return { error: 'Bunu sadece GM yapabilir' };
      const id = String(a?.id ?? ''), items = conditions(ctx);
      if (!items.some(c => c.id === id)) return { error: 'Böyle bir işaret yok' };
      ctx.put('conditions', 'list', { items: items.filter(c => c.id !== id) });
      for (const r of ctx.list('tok') as { id: string; data: Tok }[]) {
        const t = tokenOf(ctx, r.id);
        if (t && r.data.marks.includes(id)) publish(ctx, r.id, t, { marks: r.data.marks.filter(m => m !== id) });
      }
    },
    /** GM: bring the copies in line with the tokens (tokens placed before this extension was installed). */
    sync(ctx: Ctx) {
      if (ctx.user.role !== 'gm') return { error: 'Bunu sadece GM yapabilir' };
      const tokens = ctx.ext('tokens').list('tokens') as { id: string; data: Token }[];
      const ids = new Set(tokens.map(t => t.id));
      for (const { id, data } of tokens) publish(ctx, id, data);
      for (const { id } of ctx.list('tok')) if (!ids.has(id)) { ctx.del('tok', id); if (ctx.get('hp', id)) ctx.del('hp', id); }
    },
  },

  /** A token added, moved, hidden or removed: its copy follows. */
  reactTo: ['tokens'],
  react(ctx: Ctx, change: { ext: string; ops: { op: 'put' | 'del'; coll: string; id: string; data?: unknown }[] }) {
    for (const o of change.ops) {
      if (o.coll !== 'tokens') continue;
      if (o.op === 'put') publish(ctx, o.id, o.data as Token);
      else {
        if (ctx.get('tok', o.id)) ctx.del('tok', o.id);
        if (ctx.get('hp', o.id)) ctx.del('hp', o.id);
      }
    }
  },
};

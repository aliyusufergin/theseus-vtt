// Initiative: who is in the fight, in order; "next" moves the turn on. A monster whose hp is 0
// is skipped. Monster hp is GM-only data, kept in its own collection so it never reaches players.
//   entries/<id>  { name, init, monster, n }    everyone      (n: order of adding, breaks ties)
//   hp/<id>       { hp }                         GM only       (monsters only)
//   turn/current  { id, name, round }            everyone
import type { Ctx } from '../../src/core/table.ts';

export interface Entry { name: string; init: number; monster: boolean; n: number }
export interface Turn { id: string; name: string; round: number }

const gmOnly = (ctx: Ctx) => (ctx.user.role === 'gm' ? null : { error: 'Bunu sadece GM yapabilir' });
const int = (v: unknown, min: number, max: number) => {
  if (v === null || v === undefined || v === '') return NaN;
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : NaN;
};

/** Entries in turn order: highest initiative first, ties in the order they were added. */
export function order(entries: { id: string; data: Entry }[]): { id: string; data: Entry }[] {
  return [...entries].sort((a, b) => b.data.init - a.data.init || a.data.n - b.data.n);
}

const entries = (ctx: Ctx) => order(ctx.list('entries') as { id: string; data: Entry }[]);
const alive = (ctx: Ctx, id: string, e: Entry) => !e.monster || ((ctx.get('hp', id) as { hp: number } | undefined)?.hp ?? 1) > 0;
const turn = (ctx: Ctx) => ctx.get('turn', 'current') as Turn | undefined;

/**
 * Move the turn to the first living entry after `afterIndex` (in turn order), wrapping into the
 * next round. With nobody alive, writes nothing and returns false.
 */
function advance(ctx: Ctx, list: { id: string; data: Entry }[], afterIndex: number, round: number) {
  for (let step = 1; step <= list.length; step++) {
    const i = afterIndex + step;
    const e = list[i % list.length];
    if (alive(ctx, e.id, e.data)) {
      const r = round + Math.floor(i / list.length);
      ctx.put('turn', 'current', { id: e.id, name: e.data.name, round: r } satisfies Turn, { visibleTo: 'all' });
      return true;
    }
  }
  return false;
}

export default {
  commands: {
    add(ctx: Ctx, a: { name?: string; init?: number; monster?: boolean; hp?: number } | null) {
      const no = gmOnly(ctx); if (no) return no;
      const name = String(a?.name ?? '').trim().slice(0, 40);
      if (!name) return { error: 'Bir ad gir' };
      const init = int(a?.init, -99, 999);
      if (Number.isNaN(init)) return { error: 'İnisiyatif bir sayı olmalı' };
      const monster = !!a?.monster;
      const hp = monster ? int(a?.hp, 0, 99999) : 0;
      if (monster && Number.isNaN(hp)) return { error: 'Canavarın canı bir sayı olmalı' };
      const n = Math.max(0, ...ctx.list('entries').map(r => (r.data as Entry).n)) + 1;
      const id = ctx.newId();
      ctx.put('entries', id, { name, init, monster, n } satisfies Entry, { visibleTo: 'all' });
      if (monster) ctx.put('hp', id, { hp }, { visibleTo: [] });
    },

    setHp(ctx: Ctx, a: { id?: string; hp?: number } | null) {
      const no = gmOnly(ctx); if (no) return no;
      const id = String(a?.id ?? '');
      const e = ctx.get('entries', id) as Entry | undefined;
      if (!e) return { error: 'Sırada böyle biri yok' };
      if (!e.monster) return { error: 'Can sadece canavarlar için tutuluyor' };
      const hp = int(a?.hp, 0, 99999);
      if (Number.isNaN(hp)) return { error: 'Can bir sayı olmalı' };
      ctx.put('hp', id, { hp }, { visibleTo: [] });
    },

    remove(ctx: Ctx, a: { id?: string } | null) {
      const no = gmOnly(ctx); if (no) return no;
      const id = String(a?.id ?? '');
      if (!ctx.get('entries', id)) return { error: 'Sırada böyle biri yok' };
      const t = turn(ctx);
      const before = entries(ctx);
      ctx.del('entries', id);
      if (ctx.get('hp', id)) ctx.del('hp', id);
      if (t?.id === id) {
        // The one whose turn it was leaves: the turn passes to whoever came after them.
        const list = before.filter(r => r.id !== id);
        const at = before.findIndex(r => r.id === id);
        if (!advance(ctx, list, at - 1, t.round)) ctx.del('turn', 'current');
      }
    },

    /** Start the fight (round 1) if it has not started, else move to the next living one. */
    next(ctx: Ctx) {
      const no = gmOnly(ctx); if (no) return no;
      const list = entries(ctx);
      if (!list.length) return { error: 'Sırada kimse yok' };
      const t = turn(ctx);
      const at = t ? list.findIndex(r => r.id === t.id) : -1;
      if (!advance(ctx, list, at, t?.round ?? 1)) return { error: 'Sırada canlı kimse yok' };
    },

    /** End the fight: clear the list. */
    clear(ctx: Ctx) {
      const no = gmOnly(ctx); if (no) return no;
      for (const c of ['entries', 'hp', 'turn']) for (const r of ctx.list(c)) ctx.del(c, r.id);
    },
  },
};

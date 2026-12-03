// Handouts: pictures the GM uploads ahead of time (a monster, a letter, an item, a place) and shows
// to everyone or to one player. The library is GM-only: names and images reach a player only once
// the picture is shown to them.
//
//   library/<id>      { name, asset, at, shownTo }      GM only
//   open/everyone     { image, name, asset, at }   what is on everyone's screen now
//   open/<playerId>   { image, name, asset, at }   what is on that player's screen now
//   seen/<id>         { name, asset }              the pictures a player was shown, to look at again
//                                                  (visible to everyone once shown to all, else to those shown)
import type { Ctx } from '../../src/core/table.ts';

/** shownTo: who has been shown it so far ('all', or player ids). */
export interface Picture { name: string; asset: string; at: number; shownTo?: 'all' | string[] }
export interface Open { image: string; name: string; asset: string; at: number }
export interface Seen { name: string; asset: string }
export const EVERYONE = 'everyone';

const gmOnly = (ctx: Ctx) => (ctx.user.role === 'gm' ? null : { error: 'Bunu sadece GM yapabilir' });
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const cleanName = (n: unknown) => (typeof n === 'string' ? n.trim().slice(0, 80) : '');

function picture(ctx: Ctx, id: unknown): [string, Picture] | undefined {
  const k = String(id ?? '');
  if (!ID.test(k)) return undefined;
  const p = ctx.get('library', k) as Picture | undefined;
  return p ? [k, p] : undefined;
}

export default {
  commands: {
    add(ctx: Ctx, a: { name?: unknown; asset?: unknown }) {
      const no = gmOnly(ctx); if (no) return no;
      const asset = String(a?.asset ?? '');
      if (!/^[0-9a-f]{64}$/.test(asset)) return { error: 'Geçersiz resim' };
      const name = cleanName(a?.name);
      if (!name) return { error: 'Resmin bir adı olmalı' };
      ctx.put('library', ctx.newId(), { name, asset, at: ctx.now() } satisfies Picture, { visibleTo: [] });
    },
    rename(ctx: Ctx, a: { id?: unknown; name?: unknown }) {
      const no = gmOnly(ctx); if (no) return no;
      const found = picture(ctx, a?.id);
      if (!found) return { error: 'Böyle bir resim yok' };
      const [id, p] = found, name = cleanName(a?.name);
      if (!name) return { error: 'Resmin bir adı olmalı' };
      ctx.put('library', id, { ...p, name }, { visibleTo: [] });
      // What players already hold follows the new name, with the same people able to see it.
      if (p.shownTo) ctx.put('seen', id, { name, asset: p.asset } satisfies Seen, { visibleTo: p.shownTo });
      for (const o of ctx.list('open')) if ((o.data as Open).image === id) ctx.put('open', o.id, { ...(o.data as Open), name }, { visibleTo: o.id === EVERYONE ? 'all' : [o.id] });
    },
    remove(ctx: Ctx, a: { id?: unknown }) {
      const no = gmOnly(ctx); if (no) return no;
      const found = picture(ctx, a?.id);
      if (!found) return { error: 'Böyle bir resim yok' };
      const [id] = found;
      ctx.del('library', id);
      // Taken off the table entirely: off every screen, and out of the players' lists.
      if (ctx.get('seen', id)) ctx.del('seen', id);
      for (const o of ctx.list('open')) if ((o.data as Open).image === id) ctx.del('open', o.id);
    },
    show(ctx: Ctx, a: { id?: unknown; to?: unknown }) {
      const no = gmOnly(ctx); if (no) return no;
      const found = picture(ctx, a?.id);
      if (!found) return { error: 'Böyle bir resim yok' };
      const [id, p] = found;
      const to = a?.to === undefined || a?.to === null || a?.to === '' ? EVERYONE : String(a.to);
      if (to !== EVERYONE && (!ID.test(to) || to === 'gm')) return { error: 'Böyle bir oyuncu yok' };
      ctx.put('open', to, { image: id, name: p.name, asset: p.asset, at: ctx.now() } satisfies Open, { visibleTo: to === EVERYONE ? 'all' : [to] });
      // Who has been shown it so far; kept in the GM-only library record (ctx cannot read a record's visibleTo).
      const shownTo: 'all' | string[] = to === EVERYONE || p.shownTo === 'all' ? 'all' : [...new Set([...(p.shownTo ?? []), to])];
      ctx.put('library', id, { ...p, shownTo } satisfies Picture, { visibleTo: [] });
      ctx.put('seen', id, { name: p.name, asset: p.asset } satisfies Seen, { visibleTo: shownTo });
    },
    close(ctx: Ctx, a: { to?: unknown }) {
      const no = gmOnly(ctx); if (no) return no;
      const open = ctx.list('open');
      if (!open.length) return { error: 'Şu an açık resim yok' };
      if (a?.to === undefined || a?.to === null || a?.to === '') { for (const o of open) ctx.del('open', o.id); return; }
      const to = String(a.to);
      if (!open.some(o => o.id === to)) return { error: 'Bu ekranda açık resim yok' };
      ctx.del('open', to);
    },
  },
};


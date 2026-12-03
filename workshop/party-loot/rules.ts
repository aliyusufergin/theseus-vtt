// The party's shared inventory: items (name, count, short note) and money in currencies the GM
// chooses. Everyone may add, remove and change counts; every action is written to a history.
// The GM may add hidden items: they reach no player until the GM marks them found.
//   items/<id>   { name, qty, note, hidden, holder?, holderName?, n }   everyone, or GM only while hidden
//   coins/<id>   { name, amount, n }                                   everyone
//   log/<id>     { by, at, text, n }                                   everyone  (last MAX_LOG)
//   gmlog/<id>   { by, at, text, n }                                   GM only   (what happened to hidden items)
//   meta/seq     { item, hiddenItem, coin, log, gmlog }                GM only   (counters, so players cannot count hidden things)
import type { Ctx } from '../../src/core/table.ts';

export interface Item { name: string; qty: number; note: string; hidden: boolean; holder?: string; holderName?: string; n: number }
export interface Coin { name: string; amount: number; n: number }
export interface LogLine { by: string; at: number; text: string; n: number }
type Seq = { item: number; hiddenItem: number; coin: number; log: number; gmlog: number };

export const MAX_LOG = 100;
export const MAX_ITEMS = 300;
export const MAX_COINS = 12;
export const MAX_NAME = 40;
export const MAX_NOTE = 120;
const MAX_QTY = 999999;
const MAX_MONEY = 999999999;

const NO_ITEM = 'Böyle bir eşya yok';
const gmOnly = (ctx: Ctx) => (ctx.user.role === 'gm' ? null : { error: 'Bunu sadece GM yapabilir' });
const text = (v: unknown, max: number) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '').replace(/\s+/g, ' ').trim().slice(0, max);
const blank = (v: unknown) => v === undefined || v === null || v === '';
const int = (v: unknown) => {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return NaN;
  const n = Number(v);
  return Number.isFinite(n) && Number.isInteger(n) ? n : NaN;
};

// A command's reads do not see its own writes, so the counters read once per command are kept
// here until the command ends (keyed by the command's ctx; nothing outlives the command).
const seqs = new WeakMap<Ctx, Seq>();
function next(ctx: Ctx, key: keyof Seq): number {
  let s = seqs.get(ctx);
  if (!s) seqs.set(ctx, s = { item: 0, hiddenItem: 0, coin: 0, log: 0, gmlog: 0, ...(ctx.get('meta', 'seq') as Seq | undefined) });
  s[key]++;
  ctx.put('meta', 'seq', { ...s }, { visibleTo: [] });
  return s[key];
}

/** Write one history line (at most one per command); keeps only the newest MAX_LOG lines of that history. */
function log(ctx: Ctx, secret: boolean, line: string) {
  const coll = secret ? 'gmlog' : 'log';
  const before = ctx.list(coll) as { id: string; data: LogLine }[]; // without the line written below
  const n = next(ctx, secret ? 'gmlog' : 'log');
  ctx.put(coll, ctx.newId(), { by: ctx.user.name, at: ctx.now(), text: line, n } satisfies LogLine, { visibleTo: secret ? [] : 'all' });
  const extra = before.length + 1 - MAX_LOG;
  if (extra > 0) for (const r of before.sort((a, b) => a.data.n - b.data.n).slice(0, extra)) ctx.del(coll, r.id);
}

/** An item this user may act on: players never get hidden ones (same answer as a missing one). */
function item(ctx: Ctx, id: unknown): Item | undefined {
  const it = ctx.get('items', String(id ?? '')) as Item | undefined;
  if (!it || (it.hidden && ctx.user.role !== 'gm')) return undefined;
  return it;
}
const putItem = (ctx: Ctx, id: string, it: Item) => ctx.put('items', id, it, { visibleTo: it.hidden ? [] : 'all' });
const label = (it: Item) => `${it.name}${it.hidden ? ' (gizli)' : ''}`;

export default {
  commands: {
    /** Add an item. The GM may add it hidden. The same name already in the common pile only raises its count. */
    add(ctx: Ctx, a: { name?: string; qty?: number; note?: string; hidden?: boolean } | null) {
      const name = text(a?.name, MAX_NAME);
      if (!name) return { error: 'Eşyanın adını yaz' };
      const qty = blank(a?.qty) ? 1 : int(a!.qty);
      if (Number.isNaN(qty) || qty < 1 || qty > MAX_QTY) return { error: 'Adet 1 ya da daha büyük bir tam sayı olmalı' };
      const note = text(a?.note, MAX_NOTE);
      const hidden = !!a?.hidden;
      if (hidden && ctx.user.role !== 'gm') return { error: 'Gizli eşyayı sadece GM ekleyebilir' };
      const same = (ctx.list('items') as { id: string; data: Item }[])
        .find(r => r.data.hidden === hidden && !r.data.holder && r.data.name.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr'));
      if (same) {
        const it = { ...same.data, qty: Math.min(MAX_QTY, same.data.qty + qty), note: same.data.note || note };
        putItem(ctx, same.id, it);
        log(ctx, hidden, `${qty} ${label(it)} ekledi (şimdi ${it.qty})`);
        return;
      }
      if (ctx.list('items').length >= MAX_ITEMS) return { error: `En fazla ${MAX_ITEMS} eşya tutulabilir; önce birkaçını çıkar` };
      const it: Item = { name, qty, note, hidden, n: next(ctx, hidden ? 'hiddenItem' : 'item') };
      putItem(ctx, ctx.newId(), it);
      log(ctx, hidden, `${qty} ${label(it)} ekledi${note ? ` (${note})` : ''}`);
    },

    /** Change an item's count by `delta`, or set it to `qty`. It cannot go below 1: remove it instead. */
    count(ctx: Ctx, a: { id?: string; delta?: number; qty?: number } | null) {
      const it = item(ctx, a?.id);
      if (!it) return { error: NO_ITEM };
      const target = !blank(a?.qty) ? int(a!.qty) : it.qty + int(a?.delta);
      if (Number.isNaN(target)) return { error: 'Adet bir tam sayı olmalı' };
      if (target < 1) return { error: 'Adet 1\'den az olamaz; eşya bittiyse çıkar' };
      if (target > MAX_QTY) return { error: 'Adet çok büyük' };
      if (target === it.qty) return;
      putItem(ctx, String(a!.id), { ...it, qty: target });
      log(ctx, it.hidden, `${label(it)} adedini ${it.qty} → ${target} yaptı`);
    },

    /** Change an item's short note. */
    note(ctx: Ctx, a: { id?: string; note?: string } | null) {
      const it = item(ctx, a?.id);
      if (!it) return { error: NO_ITEM };
      const note = text(a?.note, MAX_NOTE);
      if (note === it.note) return;
      putItem(ctx, String(a!.id), { ...it, note });
      log(ctx, it.hidden, note ? `${label(it)} notunu "${note}" yaptı` : `${label(it)} notunu sildi`);
    },

    remove(ctx: Ctx, a: { id?: string } | null) {
      const it = item(ctx, a?.id);
      if (!it) return { error: NO_ITEM };
      ctx.del('items', String(a!.id));
      log(ctx, it.hidden, `${it.qty} ${label(it)} çıkardı${it.holderName ? ` (${it.holderName} taşıyordu)` : ''}`);
    },

    /** Give an item to a player (`to`: their id, `toName`: their name), or back to the common pile (`to` empty). */
    give(ctx: Ctx, a: { id?: string; to?: string; toName?: string } | null) {
      const it = item(ctx, a?.id);
      if (!it) return { error: NO_ITEM };
      const to = text(a?.to, 64);
      const toName = to === ctx.user.id ? ctx.user.name : text(a?.toName, MAX_NAME);
      if (to && !toName) return { error: 'Kime verileceğini seç' };
      if (to === 'gm') return { error: 'Eşya bir oyuncuya verilebilir' };
      if ((it.holder ?? '') === to) return;
      const { holder: _h, holderName: _hn, ...rest } = it;
      putItem(ctx, String(a!.id), to ? { ...rest, holder: to, holderName: toName } : rest);
      log(ctx, it.hidden, to ? `${label(it)} eşyasını ${toName} oyuncusuna verdi` : `${label(it)} eşyasını ortak envantere geri koydu`);
    },

    /** GM: the players found a hidden item; it now reaches everyone. */
    reveal(ctx: Ctx, a: { id?: string } | null) {
      const no = gmOnly(ctx); if (no) return no;
      const it = item(ctx, a?.id);
      if (!it) return { error: NO_ITEM };
      if (!it.hidden) return { error: 'Bu eşya zaten listede' };
      putItem(ctx, String(a!.id), { ...it, hidden: false, n: next(ctx, 'item') });
      log(ctx, false, `${it.qty} ${it.name} bulundu${it.holderName ? ` (${it.holderName} taşıyor)` : ''}`);
    },

    /** GM: a new currency (e.g. "altın"). */
    addCoin(ctx: Ctx, a: { name?: string; amount?: number } | null) {
      const no = gmOnly(ctx); if (no) return no;
      const name = text(a?.name, 24);
      if (!name) return { error: 'Para biriminin adını yaz' };
      const coins = ctx.list('coins') as { id: string; data: Coin }[];
      if (coins.some(c => c.data.name.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr'))) return { error: `"${name}" zaten var` };
      if (coins.length >= MAX_COINS) return { error: `En fazla ${MAX_COINS} para birimi olabilir` };
      const amount = blank(a?.amount) ? 0 : int(a!.amount);
      if (Number.isNaN(amount) || amount < 0 || amount > MAX_MONEY) return { error: 'Başlangıç miktarı 0 ya da daha büyük bir tam sayı olmalı' };
      ctx.put('coins', ctx.newId(), { name, amount, n: next(ctx, 'coin') } satisfies Coin, { visibleTo: 'all' });
      log(ctx, false, `"${name}" para birimini ekledi${amount ? ` (${amount})` : ''}`);
    },

    /** GM: remove a currency (with whatever is in it). */
    removeCoin(ctx: Ctx, a: { id?: string } | null) {
      const no = gmOnly(ctx); if (no) return no;
      const c = ctx.get('coins', String(a?.id ?? '')) as Coin | undefined;
      if (!c) return { error: 'Böyle bir para birimi yok' };
      ctx.del('coins', String(a!.id));
      log(ctx, false, `"${c.name}" para birimini kaldırdı${c.amount ? ` (içinde ${c.amount} vardı)` : ''}`);
    },

    /** Put money in (`delta` > 0) or take it out (`delta` < 0). The purse cannot go below 0. */
    money(ctx: Ctx, a: { id?: string; delta?: number } | null) {
      const c = ctx.get('coins', String(a?.id ?? '')) as Coin | undefined;
      if (!c) return { error: 'Böyle bir para birimi yok' };
      const delta = int(a?.delta);
      if (Number.isNaN(delta) || delta === 0) return { error: 'Miktar 0 olmayan bir tam sayı olmalı' };
      if (c.amount + delta < 0) return { error: `Kasada o kadar ${c.name} yok (${c.amount} var)` };
      if (c.amount + delta > MAX_MONEY) return { error: 'Miktar çok büyük' };
      ctx.put('coins', String(a!.id), { ...c, amount: c.amount + delta }, { visibleTo: 'all' });
      log(ctx, false, delta > 0 ? `${delta} ${c.name} koydu (şimdi ${c.amount + delta})` : `${-delta} ${c.name} aldı (şimdi ${c.amount + delta})`);
    },
  },
};

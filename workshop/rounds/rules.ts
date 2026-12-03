// Round counter, in-game clock and reminders ("in 3 rounds", "in 1 hour"). No game system: a round
// is just a number, the clock just minutes. A reminder is due once the round / clock reaches it;
// the GM closes it. A hidden reminder is GM-only data and never reaches players.
//   state/round       { round }                                 everyone   (0 = not in a fight)
//   state/clock       { minutes }                               everyone   (minutes since day 1, 00:00)
//   reminders/<id>    { text, kind, at, from, n, public }       everyone, or GM only when hidden
//   sync/initiative   { round }                                 GM only    (last round seen from initiative)
// If the initiative extension is installed, its round going up moves this round counter with it.
import type { Ctx } from '../../src/core/table.ts';
import type { Op } from '../../src/core/types.ts';

export type Kind = 'round' | 'time';
export interface Reminder { text: string; kind: Kind; at: number; from: number; n: number; public: boolean }

export const START_MINUTES = 8 * 60; // a fresh table starts on day 1 at 08:00
export const MAX_TEXT = 120;
const DAY = 24 * 60;
const MAX_MINUTES = 3650 * DAY;

const gmOnly = (ctx: Ctx) => (ctx.user.role === 'gm' ? null : { error: 'Bunu sadece GM yapabilir' });
const int = (v: unknown) => {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return NaN;
  const n = Number(v);
  return Number.isFinite(n) && Number.isInteger(n) ? n : NaN;
};

export const roundOf = (ctx: Ctx) => (ctx.get('state', 'round') as { round: number } | undefined)?.round ?? 0;
export const clockOf = (ctx: Ctx) => (ctx.get('state', 'clock') as { minutes: number } | undefined)?.minutes ?? START_MINUTES;
const setRound = (ctx: Ctx, round: number) => ctx.put('state', 'round', { round }, { visibleTo: 'all' });
const setClock = (ctx: Ctx, minutes: number) => ctx.put('state', 'clock', { minutes }, { visibleTo: 'all' });
const vis = (pub: boolean) => (pub ? 'all' as const : [] as string[]);

/** "Gün 2, 14:05" */
export function clockText(minutes: number) {
  const d = Math.floor(minutes / DAY) + 1, m = minutes % DAY;
  return `Gün ${d}, ${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export default {
  commands: {
    nextRound(ctx: Ctx) {
      const no = gmOnly(ctx); if (no) return no;
      setRound(ctx, roundOf(ctx) + 1);
    },

    prevRound(ctx: Ctx) {
      const no = gmOnly(ctx); if (no) return no;
      const r = roundOf(ctx);
      if (r <= 0) return { error: 'Tur zaten 0, daha geri alınamaz' };
      setRound(ctx, r - 1);
    },

    /** End the fight: round back to 0, round reminders removed (time reminders stay). */
    endFight(ctx: Ctx) {
      const no = gmOnly(ctx); if (no) return no;
      setRound(ctx, 0);
      for (const r of ctx.list('reminders')) if ((r.data as Reminder).kind === 'round') ctx.del('reminders', r.id);
    },

    /** Move the clock by a number of minutes (negative to correct a mistake). */
    advanceTime(ctx: Ctx, a: { minutes?: unknown } | null) {
      const no = gmOnly(ctx); if (no) return no;
      const m = int(a?.minutes);
      if (Number.isNaN(m) || m === 0) return { error: 'Kaç dakika ilerleyeceğini bir tam sayı olarak gir' };
      if (Math.abs(m) > MAX_MINUTES) return { error: 'Bir seferde en çok 10 yıl ilerletilebilir' };
      const next = clockOf(ctx) + m;
      if (next < 0) return { error: 'Saat 1. günün başından geriye gidemez' };
      if (next > MAX_MINUTES) return { error: 'Saat bu kadar ileri gidemez' };
      setClock(ctx, next);
    },

    /** Set the clock to a day and time. */
    setTime(ctx: Ctx, a: { day?: unknown; hour?: unknown; minute?: unknown } | null) {
      const no = gmOnly(ctx); if (no) return no;
      const day = int(a?.day), hour = int(a?.hour), minute = int(a?.minute ?? 0);
      if (Number.isNaN(day) || day < 1 || day > 3650) return { error: 'Gün 1 ile 3650 arasında bir sayı olmalı' };
      if (Number.isNaN(hour) || hour < 0 || hour > 23) return { error: 'Saat 0 ile 23 arasında olmalı' };
      if (Number.isNaN(minute) || minute < 0 || minute > 59) return { error: 'Dakika 0 ile 59 arasında olmalı' };
      setClock(ctx, (day - 1) * DAY + hour * 60 + minute);
    },

    /** A reminder `after` rounds (kind 'round') or `after` minutes (kind 'time') from now. */
    addReminder(ctx: Ctx, a: { text?: unknown; kind?: unknown; after?: unknown; public?: unknown } | null) {
      const no = gmOnly(ctx); if (no) return no;
      const text = String(a?.text ?? '').trim().slice(0, MAX_TEXT);
      if (!text) return { error: 'Hatırlatmanın metnini yaz' };
      const kind = a?.kind;
      if (kind !== 'round' && kind !== 'time') return { error: 'Tur mu saat mi, seç' };
      const after = int(a?.after);
      if (Number.isNaN(after) || after < 1) return { error: kind === 'round' ? 'Kaç tur sonra? 1 ya da daha büyük bir tam sayı gir' : 'Ne kadar sonra? 1 dakika ya da daha uzun bir süre gir' };
      if (after > (kind === 'round' ? 10000 : MAX_MINUTES)) return { error: 'Bu kadar uzun bir süre olmaz' };
      const from = kind === 'round' ? roundOf(ctx) : clockOf(ctx);
      const pub = a?.public === true;
      const n = Math.max(0, ...ctx.list('reminders').map(r => (r.data as Reminder).n)) + 1;
      ctx.put('reminders', ctx.newId(), { text, kind, at: from + after, from, n, public: pub } satisfies Reminder, { visibleTo: vis(pub) });
    },

    /** Show a reminder to everyone, or hide it from players again. */
    setPublic(ctx: Ctx, a: { id?: unknown; public?: unknown } | null) {
      const no = gmOnly(ctx); if (no) return no;
      const id = String(a?.id ?? '');
      const r = ctx.get('reminders', id) as Reminder | undefined;
      if (!r) return { error: 'Böyle bir hatırlatma yok' };
      const pub = a?.public === true;
      ctx.put('reminders', id, { ...r, public: pub }, { visibleTo: vis(pub) });
    },

    removeReminder(ctx: Ctx, a: { id?: unknown } | null) {
      const no = gmOnly(ctx); if (no) return no;
      const id = String(a?.id ?? '');
      if (!ctx.get('reminders', id)) return { error: 'Böyle bir hatırlatma yok' };
      ctx.del('reminders', id);
    },
  },

  /** With the initiative extension: when its round goes up, this round counter goes up as much. */
  react(ctx: Ctx, change: { ext: string; ops: Op[] }) {
    for (const op of change.ops) {
      if (op.coll !== 'turn' || op.id !== 'current') continue;
      const last = (ctx.get('sync', 'initiative') as { round: number } | undefined)?.round;
      if (op.op === 'del') { if (last !== undefined) ctx.del('sync', 'initiative'); continue; }
      const r = Number((op.data as { round?: unknown } | null)?.round);
      if (!Number.isInteger(r) || r < 1) continue;
      if (last === undefined) { if (roundOf(ctx) === 0) setRound(ctx, r); }
      else if (r > last) setRound(ctx, roundOf(ctx) + (r - last));
      if (r !== last) ctx.put('sync', 'initiative', { round: r }, { visibleTo: [] });
    }
  },
  reactTo: ['initiative'],
};

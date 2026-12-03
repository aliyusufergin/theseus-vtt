// Music and sound effects. The GM keeps a library of uploaded sounds (GM only: a player cannot
// download a sound that was never played to them). Playing music writes one "now playing" record
// everyone receives; each browser plays from (now - startedAt), so a late joiner hears it from about
// the same point. An effect is a short record each browser plays once when it arrives; old ones are
// cleared whenever a new effect is played.
import type { Ctx } from '../../src/core/table.ts';

export type Kind = 'music' | 'effect';
/** A sound in the GM's library. GM only. duration: seconds, measured in the GM's browser (0 if unknown). */
export interface Sound { name: string; asset: string; kind: Kind; duration: number; at: number }
/** The music playing now (collection 'now', id 'music'). play: a new id each time it is started; volume 0–100. */
export interface Playing { play: string; sound: string; name: string; asset: string; startedAt: number; loop: boolean; volume: number; duration: number }
/** A one-shot effect (collection 'effects'). */
export interface Effect { sound: string; name: string; asset: string; at: number; volume: number }

/** Effects older than this are deleted when a new one is played; a browser ignores ones older than this anyway. */
export const EFFECT_TTL = 15_000;
const MAX_SOUNDS = 300;

const gmOnly = (ctx: Ctx) => (ctx.user.role !== 'gm' ? { error: 'Bunu sadece GM yapabilir' } : undefined);
const volumeOf = (v: unknown, fallback: number) => {
  const n = Number(v);
  return v === undefined || v === null || v === '' || !Number.isFinite(n) ? fallback : Math.max(0, Math.min(100, Math.round(n)));
};
const sound = (ctx: Ctx, id: unknown) => ctx.get('sounds', String(id)) as Sound | undefined;

export default {
  commands: {
    /** GM: add an uploaded sound to the library. */
    add(ctx: Ctx, args: { name?: unknown; asset?: unknown; kind?: unknown; duration?: unknown } | null) {
      const no = gmOnly(ctx); if (no) return no;
      const asset = String(args?.asset ?? '');
      if (!/^[0-9a-f]{64}$/.test(asset)) return { error: 'Ses dosyası yüklenemedi' };
      const name = String(args?.name ?? '').trim().slice(0, 80);
      if (!name) return { error: 'Sesin bir adı olmalı' };
      if (ctx.list('sounds').length >= MAX_SOUNDS) return { error: `Listede en fazla ${MAX_SOUNDS} ses olabilir` };
      const kind: Kind = args?.kind === 'effect' ? 'effect' : 'music';
      const d = Number(args?.duration);
      const s: Sound = { name, asset, kind, duration: Number.isFinite(d) && d > 0 ? Math.min(d, 86_400) : 0, at: ctx.now() };
      ctx.put('sounds', ctx.newId(), s, { visibleTo: [] });
    },
    /** GM: remove a sound from the library (and stop it if it is the music playing). */
    remove(ctx: Ctx, args: { id?: unknown } | null) {
      const no = gmOnly(ctx); if (no) return no;
      const id = String(args?.id);
      if (!sound(ctx, id)) return { error: 'Böyle bir ses yok' };
      ctx.del('sounds', id);
      if ((ctx.get('now', 'music') as Playing | undefined)?.sound === id) ctx.del('now', 'music');
    },
    /** GM: play a sound as the music, for everyone, from the start. */
    play(ctx: Ctx, args: { id?: unknown; loop?: unknown; volume?: unknown } | null) {
      const no = gmOnly(ctx); if (no) return no;
      const id = String(args?.id);
      const s = sound(ctx, id);
      if (!s) return { error: 'Böyle bir ses yok' };
      const cur = ctx.get('now', 'music') as Playing | undefined;
      const p: Playing = {
        play: ctx.newId(), sound: id, name: s.name, asset: s.asset, startedAt: ctx.now(), duration: s.duration,
        loop: args?.loop === undefined ? (cur?.loop ?? true) : !!args.loop,
        volume: volumeOf(args?.volume, cur?.volume ?? 70),
      };
      ctx.put('now', 'music', p, { visibleTo: 'all' });
    },
    /** GM: stop the music. */
    stop(ctx: Ctx) {
      const no = gmOnly(ctx); if (no) return no;
      if (ctx.get('now', 'music')) ctx.del('now', 'music');
    },
    /** GM: change the playing music's volume (0–100) and/or loop, without restarting it. */
    set(ctx: Ctx, args: { volume?: unknown; loop?: unknown } | null) {
      const no = gmOnly(ctx); if (no) return no;
      const cur = ctx.get('now', 'music') as Playing | undefined;
      if (!cur) return { error: 'Şu an çalan bir müzik yok' };
      const next = { ...cur, volume: volumeOf(args?.volume, cur.volume) };
      if (args?.loop !== undefined && !!args.loop !== cur.loop) {
        next.loop = !!args.loop;
        // Keep everyone (and late joiners) at the same point in the song: count from the current lap.
        if (cur.duration > 0) {
          const pos = ((ctx.now() - cur.startedAt) / 1000) % cur.duration;
          next.startedAt = ctx.now() - Math.round(pos * 1000);
        }
      }
      ctx.put('now', 'music', next, { visibleTo: 'all' });
    },
    /** GM: play a sound once for everyone (a door, a sword). */
    effect(ctx: Ctx, args: { id?: unknown; volume?: unknown } | null) {
      const no = gmOnly(ctx); if (no) return no;
      const id = String(args?.id);
      const s = sound(ctx, id);
      if (!s) return { error: 'Böyle bir ses yok' };
      for (const e of ctx.list('effects')) if (ctx.now() - (e.data as Effect).at > EFFECT_TTL) ctx.del('effects', e.id);
      const fx: Effect = { sound: id, name: s.name, asset: s.asset, at: ctx.now(), volume: volumeOf(args?.volume, 100) };
      ctx.put('effects', ctx.newId(), fx, { visibleTo: 'all' });
    },
  },
};

/**
 * Where in the song (seconds) a browser should be `elapsedMs` after it started, or null when a
 * non-looping song is already over. `duration` 0 means unknown: play from the computed point.
 */
export function positionAt(elapsedMs: number, duration: number, loop: boolean): number | null {
  const t = Math.max(0, elapsedMs / 1000);
  if (!(duration > 0) || t < duration) return t;
  return loop ? t % duration : null;
}

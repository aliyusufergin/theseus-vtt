// GM-only notes: session notes, scene notes, and notes tied to a token. Nothing here ever reaches a
// player: every record is written with visibleTo [] and every command answers a player with the same
// refusal, whether or not a note exists. When a token is removed, the notes tied to it are removed too.
//   notes/<id>   { kind, title, text, token?, at, edited? }   GM only
//   tokens/<id>  { name, color, x, y, size }                  GM only: a copy of the tokens extension's
//                tokens, so the GM's panel can name them and the map can mark the ones with notes
import type { Ctx } from '../../src/core/table.ts';

export type Kind = 'session' | 'scene' | 'token';
export interface Note { kind: Kind; title: string; text: string; token?: string; at: number; edited?: number }
export interface TokenCopy { name: string; color: string; x: number; y: number; size: number }

const GM_ONLY = [] as string[];
const KINDS: Kind[] = ['session', 'scene', 'token'];
export const MAX_TITLE = 80, MAX_TEXT = 20000;

const refuse = (ctx: Ctx) => (ctx.user.role === 'gm' ? null : { error: 'Bunu sadece GM yapabilir' });

function copyOf(t: any): TokenCopy | undefined {
  if (!t || typeof t !== 'object') return undefined;
  return { name: String(t.name ?? ''), color: String(t.color ?? '#888888'), x: Number(t.x) || 0, y: Number(t.y) || 0, size: Number(t.size) || 70 };
}
const same = (a: TokenCopy | undefined, b: TokenCopy) => !!a && a.name === b.name && a.color === b.color && a.x === b.x && a.y === b.y && a.size === b.size;

/** Keep the copy of one token current; writes only when something changed. */
function mirror(ctx: Ctx, id: string, data: unknown) {
  const c = copyOf(data);
  if (!c) return;
  if (!same(ctx.get('tokens', id) as TokenCopy | undefined, c)) ctx.put('tokens', id, c, { visibleTo: GM_ONLY });
}

/** A token is gone: drop its copy and every note tied to it. */
function forget(ctx: Ctx, id: string) {
  if (ctx.get('tokens', id)) ctx.del('tokens', id);
  for (const n of ctx.list('notes')) if ((n.data as Note).token === id) ctx.del('notes', n.id);
}

export default {
  commands: {
    /** New note (no id) or change an existing one (id). */
    save(ctx: Ctx, a: { id?: string; kind?: string; title?: string; text?: string; token?: string } | null) {
      const no = refuse(ctx); if (no) return no;
      const kind = String(a?.kind ?? '') as Kind;
      if (!KINDS.includes(kind)) return { error: 'Not türü oturum, sahne ya da token olmalı' };
      const title = String(a?.title ?? '').trim();
      const text = String(a?.text ?? '').replace(/\s+$/, '');
      if (!title && !text.trim()) return { error: 'Not boş olamaz: bir başlık ya da metin yaz' };
      if (title.length > MAX_TITLE) return { error: `Başlık en fazla ${MAX_TITLE} karakter olabilir` };
      if (text.length > MAX_TEXT) return { error: `Not en fazla ${MAX_TEXT} karakter olabilir; ikiye böl` };
      let token: string | undefined;
      if (kind === 'token') {
        token = String(a?.token ?? '');
        if (!token) return { error: 'Notu bağlamak için bir token seç' };
        if (!ctx.ext('tokens').get('tokens', token)) return { error: 'Böyle bir token yok' };
      }
      const note: Note = { kind, title, text, at: ctx.now() };
      if (token) note.token = token;
      let id: string;
      if (a?.id !== undefined && a?.id !== null && a?.id !== '') {
        id = String(a.id);
        const old = ctx.get('notes', id) as Note | undefined;
        if (!old) return { error: 'Böyle bir not yok' };
        note.at = old.at;
        note.edited = ctx.now();
      } else id = ctx.newId();
      ctx.put('notes', id, note, { visibleTo: GM_ONLY });
      if (token) mirror(ctx, token, ctx.ext('tokens').get('tokens', token));
    },

    remove(ctx: Ctx, a: { id?: string } | null) {
      const no = refuse(ctx); if (no) return no;
      const id = String(a?.id ?? '');
      if (!ctx.get('notes', id)) return { error: 'Böyle bir not yok' };
      ctx.del('notes', id);
    },

    /**
     * Bring the copy of the tokens up to date (the GM's panel asks once when it opens: tokens placed
     * before this extension was installed). Writes nothing when it is already current. Notes are not
     * touched here: a missing tokens extension must not wipe them.
     */
    sync(ctx: Ctx) {
      const no = refuse(ctx); if (no) return no;
      const live = new Map(ctx.ext('tokens').list('tokens').map(r => [r.id, r.data]));
      if (!live.size && !ctx.list('tokens').length) return;
      for (const [id, data] of live) mirror(ctx, id, data);
      for (const r of ctx.list('tokens')) if (!live.has(r.id)) ctx.del('tokens', r.id);
    },
  },

  reactTo: ['tokens'],
  react(ctx: Ctx, change: { ext: string; ops: { op: 'put' | 'del'; coll: string; id: string; data?: unknown }[] }) {
    for (const op of change.ops) {
      if (op.coll !== 'tokens') continue;
      if (op.op === 'put') mirror(ctx, op.id, op.data);
      else forget(ctx, op.id);
    }
  },
};

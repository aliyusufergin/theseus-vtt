// Tokens on the map. The GM can add any token, hidden from players if wanted; a player can add
// tokens they own. Moving and removing: the GM, or the token's owner.
//
// Each token belongs to a scene (see the map). A token in a scene that is not live is kept, not
// deleted, but goes to no player: its record is GM-only until its scene is live again. So whatever
// other extensions keep about a token (marks, notes) survives a change of scene.
import type { Ctx } from '../../src/core/table.ts';
import { liveScene, sceneFor } from '../map/rules.ts';

export interface Token { name: string; color: string; x: number; y: number; size: number; owner: string | null; hidden: boolean; scene?: string }

const num = (v: unknown, min: number, max: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : NaN; };
const COLOR = /^#[0-9a-fA-F]{6}$/;
/** Hidden, or in a scene the players are not in: GM only. */
const vis = (ctx: Ctx, t: Token) => (t.hidden || (t.scene !== undefined && t.scene !== liveScene(ctx.ext('map'))) ? [] : 'all') as 'all' | string[];
const mayChange = (ctx: Ctx, t: Token) => ctx.user.role === 'gm' || t.owner === ctx.user.id;
/** A token the player may not see answers like a missing one, so errors reveal nothing. */
const find = (ctx: Ctx, id: unknown) => {
  const t = ctx.get('tokens', String(id)) as Token | undefined;
  return t && (ctx.user.role === 'gm' || vis(ctx, t) === 'all') ? t : undefined;
};
const save = (ctx: Ctx, id: string, t: Token) => ctx.put('tokens', id, t, { visibleTo: vis(ctx, t) });

export default {
  commands: {
    add(ctx: Ctx, a: Partial<Token>) {
      const name = String(a?.name ?? '').trim().slice(0, 40);
      if (!name) return { error: 'Token için bir ad gir' };
      const x = num(a.x, -1e5, 1e5), y = num(a.y, -1e5, 1e5), size = num(a.size ?? 70, 5, 2000);
      if ([x, y, size].some(Number.isNaN)) return { error: 'Geçersiz konum' };
      const gm = ctx.user.role === 'gm', scene = sceneFor(ctx);
      const t: Token = { name, color: COLOR.test(String(a.color)) ? String(a.color) : '#3b82f6', x, y, size,
        owner: gm ? null : ctx.user.id, hidden: gm && !!a.hidden, ...(scene ? { scene } : {}) };
      save(ctx, ctx.newId(), t);
    },
    move(ctx: Ctx, a: { id?: string; x?: number; y?: number }) {
      const t = find(ctx, a?.id);
      if (!t) return { error: 'Token yok' };
      if (!mayChange(ctx, t)) return { error: 'Bu tokenı taşıyamazsın' };
      const x = num(a.x, -1e5, 1e5), y = num(a.y, -1e5, 1e5);
      if (Number.isNaN(x) || Number.isNaN(y)) return { error: 'Geçersiz konum' };
      save(ctx, String(a.id), { ...t, x, y });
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
      save(ctx, String(a.id), { ...t, hidden: !!a.hidden });
    },
    /** GM: bring a token from another scene into the one the GM is working on, at a point. */
    bring(ctx: Ctx, a: { id?: string; x?: number; y?: number }) {
      if (ctx.user.role !== 'gm') return { error: 'Bunu sadece GM yapabilir' };
      const t = find(ctx, a?.id);
      if (!t) return { error: 'Token yok' };
      const x = num(a.x, -1e5, 1e5), y = num(a.y, -1e5, 1e5);
      if (Number.isNaN(x) || Number.isNaN(y)) return { error: 'Geçersiz konum' };
      const scene = sceneFor(ctx);
      save(ctx, String(a.id), { ...t, x, y, ...(scene ? { scene } : {}) });
    },
    /** GM: bring every player's token from other scenes into the one the GM is working on, in a row from a point. */
    bringPlayers(ctx: Ctx, a: { x?: number; y?: number }) {
      if (ctx.user.role !== 'gm') return { error: 'Bunu sadece GM yapabilir' };
      const x = num(a?.x, -1e5, 1e5), y = num(a?.y, -1e5, 1e5);
      if (Number.isNaN(x) || Number.isNaN(y)) return { error: 'Geçersiz konum' };
      const scene = sceneFor(ctx);
      if (!scene) return { error: 'Tek sahne var; getirilecek token yok' };
      let at = x;
      for (const { id, data } of ctx.list('tokens')) {
        const t = data as Token;
        if (!t.owner || t.scene === scene) continue;
        save(ctx, id, { ...t, x: at, y, scene });
        at += t.size;
      }
    },
  },

  /**
   * The live scene changed: tokens of the old and the new scene change who receives them.
   * A table from before scenes got its first scene id: its tokens join that scene.
   * A scene was deleted: its tokens go with it.
   */
  reactTo: ['map'],
  react(ctx: Ctx, change: { ext: string; ops: { op: 'put' | 'del'; coll: string; id: string }[] }) {
    if (change.ext !== 'map' || !change.ops.some(o => o.coll === 'scene' || o.coll === 'scenes')) return;
    const m = ctx.ext('map'), live = liveScene(m);
    const was = (ctx.get('live', 'scene') as { id?: string } | undefined)?.id; // the live scene the tokens were last saved for
    for (const { id, data } of ctx.list('tokens')) {
      const t = data as Token;
      if (t.scene !== undefined && !m.get('scenes', t.scene)) ctx.del('tokens', id);
      else if (t.scene === undefined && live) save(ctx, id, { ...t, scene: live });
      else if (live !== was && (t.scene === live || t.scene === was)) save(ctx, id, t);
    }
    if (live !== was) ctx.put('live', 'scene', { id: live }, { visibleTo: [] });
  },
};

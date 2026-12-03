// Scenes: named maps the GM prepares in advance and switches between. This extension only keeps
// the list of scenes and which one is open; the map, tokens and fog each put away and bring back
// their own records when the open scene changes (./scened.ts, in this folder's map/, tokens/, fog/).
// Everything here is GM-only: players learn neither the names nor how many scenes there are.
import type { Ctx } from '../../src/core/table.ts';
import type { Active } from './scened.ts';

export interface Scene { name: string }

const GM_ONLY = { visibleTo: [] as string[] };
const gmOnly = (ctx: Ctx) => (ctx.user.role === 'gm' ? null : { error: 'Bunu sadece GM yapabilir' });
const active = (ctx: Ctx) => ctx.get('active', 'current') as Active | undefined;
const scene = (ctx: Ctx, id: unknown) => (typeof id === 'string' ? (ctx.get('scenes', id) as Scene | undefined) : undefined);

function name(ctx: Ctx, raw: unknown, except?: string): string | { error: string } {
  const n = String(raw ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!n) return { error: 'Sahne için bir ad gir' };
  const same = ctx.list('scenes').some(s => s.id !== except && (s.data as Scene).name.toLocaleLowerCase('tr') === n.toLocaleLowerCase('tr'));
  return same ? { error: 'Bu adda bir sahne zaten var' } : n;
}

/** Open a scene: shown = players see it, otherwise only the GM does (preparing). */
function open(ctx: Ctx, id: unknown, shown: boolean) {
  const no = gmOnly(ctx); if (no) return no;
  if (!scene(ctx, id)) return { error: 'Böyle bir sahne yok' };
  const a = active(ctx);
  if (a && a.id === id && a.shown === shown) return; // already so
  ctx.put('active', 'current', { id: id as string, shown } satisfies Active, GM_ONLY);
}

export default {
  commands: {
    add(ctx: Ctx, a: { name?: string }) {
      const no = gmOnly(ctx); if (no) return no;
      const n = name(ctx, a?.name);
      if (typeof n !== 'string') return n;
      const id = ctx.newId();
      ctx.put('scenes', id, { name: n } satisfies Scene, GM_ONLY);
      // The first scene is what the table holds now. If the table is empty it starts hidden, being prepared;
      // if players already see something, they keep seeing it.
      if (!active(ctx)) {
        const busy = !!ctx.ext('map').get('scene', 'current') || ctx.ext('tokens').list('tokens').length > 0;
        ctx.put('active', 'current', { id, shown: busy } satisfies Active, GM_ONLY);
      }
    },
    rename(ctx: Ctx, a: { id?: string; name?: string }) {
      const no = gmOnly(ctx); if (no) return no;
      if (!scene(ctx, a?.id)) return { error: 'Böyle bir sahne yok' };
      const n = name(ctx, a.name, a.id);
      if (typeof n !== 'string') return n;
      ctx.put('scenes', a.id!, { name: n } satisfies Scene, GM_ONLY);
    },
    remove(ctx: Ctx, a: { id?: string }) {
      const no = gmOnly(ctx); if (no) return no;
      if (!scene(ctx, a?.id)) return { error: 'Böyle bir sahne yok' };
      if (active(ctx)?.id === a.id) return { error: 'Açık sahne silinemez; önce başka bir sahneye geç' };
      ctx.del('scenes', a.id!); // the map, tokens and fog drop what they kept for it
    },
    /** Open a scene for the GM alone, to prepare it. Players see nothing meanwhile. */
    prepare(ctx: Ctx, a: { id?: string }) { return open(ctx, a?.id, false); },
    /** Switch to a scene and show it to players. */
    show(ctx: Ctx, a: { id?: string }) { return open(ctx, a?.id, true); },
  },
};

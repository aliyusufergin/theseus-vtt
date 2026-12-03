// Makes a built-in extension (map, tokens, fog) follow the scenes. The built-in's own rules run
// unchanged; this wrapper adds two things, both on the extension's own data:
//   - switching: when the GM opens another scene, the records of the scene being left are put
//     away in GM-only "scenes_stash" records, and the records of the scene being opened are put
//     back exactly as they were left (token positions, revealed fog, the map's tiles and grid).
//   - the curtain: while the open scene is being prepared, every record of the extension is
//     GM-only, so players receive nothing of it; players' commands are refused meanwhile.
// Which scene is open, and whether players see it, is the `scenes` extension's `active` record.
import type { Ctx, Rules } from '../../src/core/table.ts';

type Visibility = 'all' | string[];
export const LIVE = 'scenes_live', STASH = 'scenes_stash';
/** What this extension's data currently is: which scene, and whether players receive it. scene '' = before any scene existed. */
export interface Live { scene: string; shown: boolean }
/** One record of a scene that is not open. */
export interface Stashed { scene: string; coll: string; id: string; data: unknown }
/** The scenes extension's choice (see ./rules.ts). */
export interface Active { id: string; shown: boolean }

export const PREPARING = 'GM sahneyi hazırlıyor; biraz bekle';

export function scened(base: Rules, o: {
  /** The built-in's collections: these are what a scene holds. */
  colls: string[];
  /** Who the built-in would show a record to, when players may see the scene. */
  vis(coll: string, data: any): Visibility;
}): Rules {
  const live = (ctx: Ctx): Live => (ctx.get(LIVE, 'current') as Live | undefined) ?? { scene: '', shown: true };
  /** While the curtain is down every write is GM-only, whatever the built-in asked for. */
  const curtained = (ctx: Ctx): Ctx => (live(ctx).shown ? ctx : { ...ctx, put: (c, id, d) => ctx.put(c, id, d, { visibleTo: [] }) });

  function sync(ctx: Ctx) {
    const was = live(ctx);
    const a = ctx.ext('scenes').get('active', 'current') as Active | undefined;
    const want: Live = a ? { scene: a.id, shown: a.shown } : { scene: was.scene, shown: true };
    const vis = (coll: string, data: unknown) => (want.shown ? o.vis(coll, data) : []);

    if (was.scene !== '' && want.scene !== was.scene) {
      // Put the scene being left away, and bring the one being opened back.
      const back = new Map<string, Stashed>();
      for (const { id, data } of ctx.list(STASH)) {
        const s = data as Stashed;
        if (s.scene === want.scene) { back.set(`${s.coll}\0${s.id}`, s); ctx.del(STASH, id); }
      }
      for (const coll of o.colls) for (const { id, data } of ctx.list(coll)) {
        ctx.put(STASH, ctx.newId(), { scene: was.scene, coll, id, data } satisfies Stashed, { visibleTo: [] });
        if (!back.has(`${coll}\0${id}`)) ctx.del(coll, id);
      }
      for (const s of back.values()) ctx.put(s.coll, s.id, s.data, { visibleTo: vis(s.coll, s.data) });
    } else if (want.shown !== was.shown) {
      // Same scene, curtain up or down.
      for (const coll of o.colls) for (const { id, data } of ctx.list(coll)) ctx.put(coll, id, data, { visibleTo: vis(coll, data) });
    }
    if (want.scene !== was.scene || want.shown !== was.shown) ctx.put(LIVE, 'current', want satisfies Live, { visibleTo: [] });

    // A deleted scene's records go with it.
    const scenes = new Set(ctx.ext('scenes').list('scenes').map(s => s.id));
    for (const { id, data } of ctx.list(STASH)) if (!scenes.has((data as Stashed).scene)) ctx.del(STASH, id);
  }

  const commands: Rules['commands'] = {};
  for (const [name, fn] of Object.entries(base.commands ?? {})) {
    commands[name] = (ctx: Ctx, args: unknown) => {
      if (!live(ctx).shown && ctx.user.role !== 'gm') return { error: PREPARING };
      return fn(curtained(ctx), args);
    };
  }

  return {
    ...base,
    commands,
    reactTo: [...(base.reactTo ?? []), 'scenes'],
    async react(ctx, change) {
      if (change.ext === 'scenes') { sync(ctx); return; }
      await base.react?.(curtained(ctx), change);
    },
  };
}

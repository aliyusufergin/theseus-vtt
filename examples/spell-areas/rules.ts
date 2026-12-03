// Spell areas: circles on the map. The GM or a player places a circle at a point with a radius
// in grid squares; everyone sees it, except circles the GM marks hidden (GM only). The circle's
// drawer or the GM may remove it. x, y is the circle's centre, so fog hides a circle whose
// centre is under fog (the drawer always sees their own: data.owner).
import type { Ctx } from '../../src/core/table.ts';
import { liveScene, sceneFor, viewed } from '../../extensions/map/rules.ts';

/** x, y: centre in map pixels; r: radius in map pixels; squares: the radius as entered (grid squares). */
/** scene: the scene it was drawn in; players see it only while that scene is live. */
export interface Circle { x: number; y: number; r: number; squares: number; label: string; color: string; owner: string; hidden: boolean; scene?: string }

/** Pixels per square when the map has no grid. */
export const DEFAULT_GRID = 50;
const COLOR = /^#[0-9a-fA-F]{6}$/;
const num = (v: unknown) => (v === null || v === undefined || v === '' ? NaN : Number(v));
const vis = (c: Circle) => (c.hidden ? [] : 'all') as 'all' | string[];
/** A circle the player may not see answers like a missing one, so errors reveal nothing. */
const find = (ctx: Ctx, id: unknown) => {
  const c = ctx.get('circles', String(id)) as Circle | undefined;
  if (!c || ctx.user.role === 'gm') return c;
  return c.hidden || (c.scene && c.scene !== liveScene(ctx.ext('map'))) ? undefined : c; // hidden, or in a scene players are not in
};

const MAX_PER_PLAYER = 50;

export default {
  commands: {
    add(ctx: Ctx, a: { x?: number; y?: number; squares?: number; label?: string; color?: string; hidden?: boolean }) {
      const x = num(a?.x), y = num(a?.y), squares = num(a?.squares);
      if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 1e5 || Math.abs(y) > 1e5) return { error: 'Haritada geçerli bir nokta seç' };
      if (!Number.isFinite(squares) || squares <= 0 || squares > 200) return { error: 'Yarıçap 0\'dan büyük, en çok 200 kare olmalı' };
      const m = ctx.ext('map'), scene = sceneFor(ctx);
      const grid = (ctx.user.role === 'gm' ? viewed(m) : (m.get('scene', 'current') as { grid?: number } | undefined))?.grid || DEFAULT_GRID;
      const gm = ctx.user.role === 'gm';
      // A player tapping again and again must not fill the map (and everyone's screen).
      if (!gm && ctx.list('circles').filter(r => (r.data as Circle).owner === ctx.user.id).length >= MAX_PER_PLAYER) return { error: `En çok ${MAX_PER_PLAYER} daire çizebilirsin; önce birini sil` };
      const c: Circle = {
        x, y, r: squares * grid, squares,
        label: String(a?.label ?? '').trim().slice(0, 30),
        color: COLOR.test(String(a?.color)) ? String(a.color) : '#f97316',
        owner: ctx.user.id,
        hidden: gm && !!a?.hidden,
        ...(scene ? { scene } : {}),
      };
      ctx.put('circles', ctx.newId(), c, { visibleTo: vis(c) });
    },
    remove(ctx: Ctx, a: { id?: string }) {
      const c = find(ctx, a?.id);
      if (!c) return { error: 'Böyle bir daire yok' };
      if (ctx.user.role !== 'gm' && c.owner !== ctx.user.id) return { error: 'Bu daireyi sadece çizen kişi ya da GM silebilir' };
      ctx.del('circles', String(a.id));
    },
    setHidden(ctx: Ctx, a: { id?: string; hidden?: boolean }) {
      if (ctx.user.role !== 'gm') return { error: 'Bunu sadece GM yapabilir' };
      const c = find(ctx, a?.id);
      if (!c) return { error: 'Böyle bir daire yok' };
      const next = { ...c, hidden: !!a?.hidden };
      ctx.put('circles', String(a.id), next, { visibleTo: vis(next) });
    },
  },
};

// Dice: "2d6+1", optionally hidden. A hidden roll is visible only to the roller (and the GM).
import type { Ctx } from '../../src/core/table.ts';

export interface Roll { by: string; expr: string; rolls: number[]; mod: number; total: number; hidden: boolean; label: string; at: number }

export default {
  commands: {
    roll(ctx: Ctx, args: { expr?: string; hidden?: boolean; label?: string } | null) {
      const expr = String(args?.expr ?? '').replace(/\s+/g, '').toLowerCase();
      const m = /^(\d{0,3})d(\d{1,4})([+-]\d{1,5})?$/.exec(expr);
      if (!m) return { error: `Geçersiz ifade: "${expr}" (örnek: 2d6+1)` };
      const count = m[1] ? Number(m[1]) : 1, sides = Number(m[2]), mod = m[3] ? Number(m[3]) : 0;
      if (count < 1 || count > 100) return { error: 'Zar sayısı 1 ile 100 arasında olmalı' };
      if (sides < 2) return { error: 'Zarın en az 2 yüzü olmalı' };
      const rolls = Array.from({ length: count }, () => ctx.random(sides));
      const total = rolls.reduce((a, b) => a + b, 0) + mod;
      const hidden = !!args?.hidden;
      const roll: Roll = { by: ctx.user.name, expr, rolls, mod, total, hidden, label: String(args?.label ?? '').slice(0, 100), at: ctx.now() };
      ctx.put('rolls', ctx.newId(), roll, { visibleTo: hidden ? [ctx.user.id] : 'all' });
    },
  },
};

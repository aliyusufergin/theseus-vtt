// Dice: "2d6+1", optionally hidden. A hidden roll is visible only to the roller (and the GM).
defineExtension({
  commands: {
    roll(ctx, args) {
      const expr = String((args && args.expr) || '').replace(/\s+/g, '').toLowerCase();
      const m = /^(\d{0,3})d(\d{1,4})([+-]\d{1,5})?$/.exec(expr);
      if (!m) return { error: 'Geçersiz ifade: "' + expr + '" (örnek: 2d6+1)' };
      const count = m[1] ? Number(m[1]) : 1, sides = Number(m[2]), mod = m[3] ? Number(m[3]) : 0;
      if (count < 1 || count > 100) return { error: 'Zar sayısı 1 ile 100 arasında olmalı' };
      if (sides < 2) return { error: 'Zarın en az 2 yüzü olmalı' };
      const rolls = [];
      for (let i = 0; i < count; i++) rolls.push(ctx.random(sides));
      const total = rolls.reduce((a, b) => a + b, 0) + mod;
      const hidden = !!(args && args.hidden);
      const label = String((args && args.label) || '').slice(0, 100);
      ctx.put('rolls', ctx.newId(), { by: ctx.user.name, expr, rolls, mod, total, hidden, label, at: ctx.now() },
        { visibleTo: hidden ? [ctx.user.id] : 'all' });
    },
  },
});

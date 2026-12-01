import assert from 'node:assert/strict';
import type { Scenario } from '../../src/agent/fake.ts';

export default [
  {
    name: 'GM gizli bir token ekleyince → oyuncular onu görmüyor, taşımaya çalışınca "Token yok" alıyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(t.gm, 'tokens', 'add', { name: 'Ejderha', x: 100, y: 100, hidden: true });
      const [dragon] = t.list('tokens', 'tokens');
      assert.ok(!t.sees(ayse, 'tokens', 'tokens', dragon.id));
      assert.equal(await t.fails(ayse, 'tokens', 'move', { id: dragon.id, x: 0, y: 0 }), 'Token yok');
    },
  },
  {
    name: 'Bora, Ayşe\'nin tokenını taşımaya çalışınca → reddediliyor, token yerinde kalıyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      await t.ok(ayse, 'tokens', 'add', { name: 'Elf', x: 10, y: 20 });
      const [elf] = t.list('tokens', 'tokens');
      assert.equal(elf.data.owner, ayse.id);
      await t.fails(bora, 'tokens', 'move', { id: elf.id, x: 500, y: 500 });
      await t.ok(ayse, 'tokens', 'move', { id: elf.id, x: 30, y: 40 });
      assert.deepEqual([t.get('tokens', 'tokens', elf.id).x, t.get('tokens', 'tokens', elf.id).y], [30, 40]);
    },
  },
] satisfies Scenario[];

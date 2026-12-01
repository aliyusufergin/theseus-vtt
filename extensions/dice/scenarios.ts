import assert from 'node:assert/strict';
import type { Scenario } from '../../src/agent/fake.ts';

export default [
  {
    name: 'Ayşe 2d6+1 atınca → toplam zarlar artı 1, herkes görüyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      t.dice(4, 5);
      await t.ok(ayse, 'dice', 'roll', { expr: '2d6+1' });
      const [roll] = t.list('dice', 'rolls');
      assert.deepEqual(roll.data.rolls, [4, 5]);
      assert.equal(roll.data.total, 10);
      assert.ok(t.sees(bora, 'dice', 'rolls', roll.id));
    },
  },
  {
    name: 'Ayşe gizli zar atınca → Ayşe ve GM görüyor, Bora görmüyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      await t.ok(ayse, 'dice', 'roll', { expr: '1d20', hidden: true });
      const [roll] = t.list('dice', 'rolls');
      assert.ok(t.sees(ayse, 'dice', 'rolls', roll.id));
      assert.ok(t.sees(t.gm, 'dice', 'rolls', roll.id));
      assert.ok(!t.sees(bora, 'dice', 'rolls', roll.id));
    },
  },
  {
    name: 'Geçersiz bir ifade atılınca → hata mesajı dönüyor, hiçbir şey kaydedilmiyor',
    async run(t) {
      const error = await t.fails(t.player('Ayşe'), 'dice', 'roll', { expr: 'muz' });
      assert.match(error, /Geçersiz ifade/);
      assert.equal(t.list('dice', 'rolls').length, 0);
    },
  },
] satisfies Scenario[];

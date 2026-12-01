import assert from 'node:assert/strict';
import type { Scenario } from '../../src/agent/fake.ts';

export default [
  {
    name: 'Sis açıkken bir alan açılınca → oyuncu oradaki tokenı görüyor, sisteki tokenı görmüyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(1000, 1000) });
      await t.ok(t.gm, 'fog', 'enable', { on: true });
      await t.ok(t.gm, 'tokens', 'add', { name: 'Goblin', x: 100, y: 100 });
      await t.ok(t.gm, 'tokens', 'add', { name: 'Ork', x: 800, y: 800 });
      const [goblin, orc] = t.list('tokens', 'tokens');
      assert.ok(!t.sees(ayse, 'tokens', 'tokens', goblin.id), 'sis açılınca her yer kapalı');
      await t.ok(t.gm, 'fog', 'reveal', { x: 0, y: 0, w: 300, h: 300 });
      assert.ok(t.sees(ayse, 'tokens', 'tokens', goblin.id));
      assert.ok(!t.sees(ayse, 'tokens', 'tokens', orc.id));
    },
  },
  {
    name: 'Sis açıkken yeni harita yüklenince → her yer yeniden kapanıyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(600, 600) });
      await t.ok(t.gm, 'fog', 'enable', { on: true });
      await t.ok(t.gm, 'fog', 'all', { show: true });
      assert.ok(Object.keys(t.view(ayse).map?.tiles ?? {}).length > 0);
      await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(800, 800, '#8b0000') });
      assert.equal(Object.keys(t.view(ayse).map?.tiles ?? {}).length, 0);
    },
  },
] satisfies Scenario[];

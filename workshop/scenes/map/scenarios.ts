import assert from 'node:assert/strict';
import type { Scenario } from '../../../src/agent/fake.ts';

export default [
  {
    name: 'Sahne kullanılmadan harita yüklenip ızgara ayarlanınca → harita eskisi gibi çalışıyor, oyuncu haritayı ve ızgarayı görüyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(1200, 800) });
      await t.ok(t.gm, 'map', 'setGrid', { size: 50 });
      assert.equal(t.view(ayse).map?.scene?.current?.grid, 50);
      assert.ok(Object.keys(t.view(ayse).map?.tiles ?? {}).length > 0, 'oyuncu harita parçalarını almalı');
      assert.ok(!t.sees(ayse, 'map', 'source', 'current'), 'asıl görsel GM\'de kalmalı');
      assert.equal(await t.fails(ayse, 'map', 'setGrid', { size: 70 }), 'Bunu sadece GM yapabilir');
    },
  },
] satisfies Scenario[];

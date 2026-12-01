import assert from 'node:assert/strict';
import type { Scenario } from '../../src/agent/fake.ts';

export default [
  {
    name: 'Ayşe Bora\'ya fısıldayınca → Bora ve GM görüyor, Cem görmüyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora'), cem = t.player('Cem');
      await t.ok(ayse, 'chat', 'say', { text: 'kapının arkasında tuzak var', to: bora.id, toName: bora.name });
      const [m] = t.list('chat', 'messages');
      assert.ok(t.sees(bora, 'chat', 'messages', m.id));
      assert.ok(t.sees(t.gm, 'chat', 'messages', m.id));
      assert.ok(!t.sees(cem, 'chat', 'messages', m.id));
    },
  },
] satisfies Scenario[];

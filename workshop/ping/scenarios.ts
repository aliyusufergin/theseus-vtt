import assert from 'node:assert/strict';
import type { FakeTable, Scenario } from '../../src/agent/fake.ts';

const S = 'ping';
/** A 1000×800 map. */
async function map(t: FakeTable) {
  await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(1000, 800) });
  await t.ok(t.gm, 'map', 'setGrid', { size: 50 });
}
/** Fog on, the left half (x < 500) revealed. */
async function fogRightHalf(t: FakeTable) {
  await t.ok(t.gm, 'fog', 'enable', { on: true });
  await t.ok(t.gm, 'fog', 'reveal', { x: 0, y: 0, w: 500, h: 800 });
}

export default [
  {
    name: 'Oyuncu haritada bir noktaya işaret koyunca → GM ve diğer oyuncu o noktada işareti, koyanın adıyla görüyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      await map(t);
      await t.ok(ayse, S, 'ping', { x: 320, y: 410 });
      const p = t.get(S, 'pings', ayse.id);
      assert.deepEqual([p.x, p.y, p.owner, p.name], [320, 410, ayse.id, 'Ayşe']);
      assert.ok(t.sees(t.gm, S, 'pings', ayse.id));
      assert.ok(t.sees(bora, S, 'pings', ayse.id));
    },
  },
  {
    name: 'GM sisli bir yere işaret koyunca → oyuncular o işareti hiç almıyor, GM\'in açık alandaki işaretini ise görüyorlar',
    async run(t) {
      const ayse = t.player('Ayşe');
      await map(t);
      await fogRightHalf(t);
      await t.ok(t.gm, S, 'ping', { x: 800, y: 300 });
      assert.ok(t.sees(t.gm, S, 'pings', 'gm'), 'GM kendi işaretini görmeli');
      assert.ok(!t.sees(ayse, S, 'pings', 'gm'));
      assert.ok(!JSON.stringify(t.view(ayse)).includes('"pings"'), 'sisteki işaretin hiçbir izi oyuncuya gitmemeli');
      t.wait(1000);
      await t.ok(t.gm, S, 'ping', { x: 200, y: 300 });
      assert.ok(t.sees(ayse, S, 'pings', 'gm'));
      assert.equal(t.view(ayse)[S].pings.gm.x, 200);
    },
  },
  {
    name: 'GM sisteki bir yere işaret koyup sonra orayı açınca → oyuncular o eski işareti yine almıyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await map(t);
      await fogRightHalf(t);
      await t.ok(t.gm, S, 'ping', { x: 800, y: 300 });
      await t.ok(t.gm, 'fog', 'all', { show: true });
      assert.ok(!t.sees(ayse, S, 'pings', 'gm'));
      await t.ok(t.gm, 'fog', 'enable', { on: false });
      assert.ok(!t.sees(ayse, S, 'pings', 'gm'));
    },
  },
  {
    name: 'Oyuncu sisli bir yere işaret koyunca → kendisi ve GM görüyor, diğer oyuncu görmüyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      await map(t);
      await fogRightHalf(t);
      await t.ok(ayse, S, 'ping', { x: 900, y: 700 });
      assert.ok(t.sees(ayse, S, 'pings', ayse.id));
      assert.ok(t.sees(t.gm, S, 'pings', ayse.id));
      assert.ok(!t.sees(bora, S, 'pings', ayse.id));
    },
  },
  {
    name: 'Aynı kişi art arda işaret koyunca → çok hızlıysa reddediliyor, biraz sonra yenisi eskisinin yerine geçiyor (masa işaretle dolmuyor)',
    async run(t) {
      const ayse = t.player('Ayşe');
      await map(t);
      await t.ok(ayse, S, 'ping', { x: 100, y: 100 });
      const first = t.get(S, 'pings', ayse.id).n;
      assert.match(await t.fails(ayse, S, 'ping', { x: 120, y: 100 }), /bekle/);
      t.wait(1000);
      await t.ok(ayse, S, 'ping', { x: 100, y: 100 }); // aynı yere ikinci kez: yine yeni bir işaret
      const again = t.get(S, 'pings', ayse.id);
      assert.notEqual(again.n, first);
      for (let i = 0; i < 20; i++) { t.wait(1000); await t.ok(ayse, S, 'ping', { x: 10 * i, y: 50 }); }
      await t.ok(t.gm, S, 'ping', { x: 600, y: 600 });
      assert.equal(t.list(S, 'pings').length, 2, 'kişi başına bir kayıt');
    },
  },
  {
    name: 'Harita yokken, harita dışına ya da geçersiz bir noktaya işaret konmaya çalışılınca → hata veriliyor, hiçbir şey konmuyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.fails(ayse, S, 'ping', { x: 10, y: 10 });
      await map(t);
      for (const bad of [{ x: -5, y: 10 }, { x: 10, y: 5000 }, { x: 'a', y: 10 }, { y: 10 }, {}, null, { x: true, y: 3 }])
        await t.fails(ayse, S, 'ping', bad);
      assert.equal(t.list(S, 'pings').length, 0);
    },
  },
  {
    name: 'GM yeni bir harita açınca → eski haritadaki işaretler siliniyor; ızgarayı değiştirmek silmiyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await map(t);
      await t.ok(ayse, S, 'ping', { x: 300, y: 300 });
      await t.ok(t.gm, 'map', 'setGrid', { size: 70 });
      assert.ok(t.get(S, 'pings', ayse.id));
      await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(600, 600, '#334455') });
      assert.equal(t.list(S, 'pings').length, 0);
    },
  },
  {
    name: 'GM ve iki oyuncu işaret koyunca → herkesin listesinde her kişinin son işareti adıyla görünüyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      await map(t);
      await t.ok(t.gm, S, 'ping', { x: 500, y: 400 });
      await t.ok(ayse, S, 'ping', { x: 300, y: 300 });
      await t.ok(bora, S, 'ping', { x: 700, y: 500 });
      for (const u of [t.gm, ayse, bora]) assert.equal(Object.keys(t.view(u)[S].pings).length, 3);
    },
  },
] satisfies Scenario[];

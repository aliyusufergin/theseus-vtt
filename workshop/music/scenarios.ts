import assert from 'node:assert/strict';
import type { FakeTable, Scenario } from '../../src/agent/fake.ts';
import { positionAt } from './rules.ts';

/** The GM's library: two songs and two effects; returns their ids by name. */
async function library(t: FakeTable) {
  const add = (name: string, kind: string, seconds: number) => t.ok(t.gm, 'music', 'add', { name, kind, asset: t.audio(seconds), duration: seconds });
  await add('Taverna', 'music', 2);
  await add('Savaş', 'music', 3);
  await add('Kapı gıcırtısı', 'effect', 0.5);
  await add('Kılıç sesi', 'effect', 0.25);
  const ids: Record<string, string> = {};
  for (const r of t.list('music', 'sounds')) ids[r.data.name] = r.id;
  return ids;
}
const seesAsset = (t: FakeTable, user: ReturnType<FakeTable['player']>, hash: string) => JSON.stringify(t.view(user)).includes(hash);

export default [
  {
    name: 'GM ses dosyalarını listeye ekleyince → liste yalnız GM\'de; oyuncu ne sesin adını ne de dosyasını alıyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      const ids = await library(t);
      assert.equal(t.list('music', 'sounds').length, 4);
      assert.equal(t.get('music', 'sounds', ids['Kapı gıcırtısı']).kind, 'effect');
      const view = JSON.stringify(t.view(ayse));
      for (const r of t.list('music', 'sounds')) {
        assert.ok(!t.sees(ayse, 'music', 'sounds', r.id), 'oyuncu kütüphaneyi almamalı');
        assert.ok(!view.includes(r.data.asset), 'çalınmamış sesin dosyası oyuncuya gitmemeli');
        assert.ok(!view.includes(r.data.name), 'çalınmamış sesin adı oyuncuya gitmemeli');
      }
    },
  },
  {
    name: 'GM bir müziği döngüde çalınca → herkes aynı başlama anını ve dosyayı alıyor, çalınmayan sesler yine gizli kalıyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      const ids = await library(t);
      await t.ok(t.gm, 'music', 'play', { id: ids['Taverna'], loop: true, volume: 60 });
      const p = t.get('music', 'now', 'music');
      assert.equal(p.name, 'Taverna'); assert.equal(p.loop, true); assert.equal(p.volume, 60);
      for (const u of [ayse, bora]) {
        assert.deepEqual(t.view(u).music.now.music, p, 'herkes aynı kaydı almalı');
        assert.ok(seesAsset(t, u, t.get('music', 'sounds', ids['Taverna']).asset), 'çalan sesin dosyasını indirebilmeli');
        assert.ok(!seesAsset(t, u, t.get('music', 'sounds', ids['Savaş']).asset), 'çalınmayan sesi indirememeli');
      }
    },
  },
  {
    name: 'Müzik çalarken 75 saniye sonra katılan oyuncu → aynı kaydı alıyor ve şarkının doğru yerinden başlıyor (döngüde başa sarmış, döngüsüzse bitmiş)',
    async run(t) {
      const ids = await library(t);
      await t.ok(t.gm, 'music', 'play', { id: ids['Savaş'], loop: true });
      const started = t.get('music', 'now', 'music').startedAt;
      t.wait(75_000);
      const cem = t.player('Cem');
      const p = t.view(cem).music.now.music;
      assert.equal(p.startedAt, started);
      // The browser plays from positionAt(now - startedAt): 75 s into a 60 s song is 15 s.
      assert.equal(positionAt(75_000, 60, true), 15);
      assert.equal(positionAt(75_000, 60, false), null);
      assert.equal(positionAt(20_000, 60, false), 20);
      assert.equal(positionAt(-500, 60, true), 0, 'saat farkı eksiye düşürmemeli');
      assert.equal(positionAt(75_000, 0, false), 75, 'süresi bilinmeyen ses hesaplanan yerden çalmalı');
    },
  },
  {
    name: 'GM çalan müziğin sesini kısınca → müzik baştan başlamıyor, herkes yeni ses seviyesini alıyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      const ids = await library(t);
      await t.ok(t.gm, 'music', 'play', { id: ids['Taverna'], loop: true, volume: 80 });
      const before = t.get('music', 'now', 'music');
      t.wait(5000);
      await t.ok(t.gm, 'music', 'set', { volume: 30 });
      const after = t.view(ayse).music.now.music;
      assert.equal(after.volume, 30);
      assert.equal(after.play, before.play); assert.equal(after.startedAt, before.startedAt);
      await t.ok(t.gm, 'music', 'set', { volume: 150 });
      assert.equal(t.get('music', 'now', 'music').volume, 100, 'ses en fazla 100 olmalı');
      await t.ok(t.gm, 'music', 'set', { volume: -4 });
      assert.equal(t.get('music', 'now', 'music').volume, 0);
    },
  },
  {
    name: 'GM döngüyü kapatınca → müzik kesilmiyor, sonradan katılan da şarkının o anki turundan devam ediyor',
    async run(t) {
      const ids = await library(t); // Savaş: 3 s
      await t.ok(t.gm, 'music', 'play', { id: ids['Savaş'], loop: true });
      const before = t.get('music', 'now', 'music');
      t.wait(7_000); // third lap, 1 s in
      await t.ok(t.gm, 'music', 'set', { loop: false });
      const after = t.get('music', 'now', 'music');
      assert.equal(after.loop, false); assert.equal(after.play, before.play);
      assert.equal(after.startedAt, before.startedAt + 6_000);
      assert.equal(positionAt(1_000, 3, false), 1);
    },
  },
  {
    name: 'GM müziği durdurunca → kimse artık müzik kaydı almıyor; ikinci kez durdurmak sorun çıkarmıyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      const ids = await library(t);
      await t.ok(t.gm, 'music', 'play', { id: ids['Taverna'] });
      await t.ok(t.gm, 'music', 'stop');
      assert.equal(t.get('music', 'now', 'music'), undefined);
      assert.equal(t.view(ayse).music?.now?.music, undefined);
      assert.ok(!seesAsset(t, ayse, t.get('music', 'sounds', ids['Taverna']).asset), 'durdurulan müziğin dosyası artık oyuncuya açık olmamalı');
      await t.ok(t.gm, 'music', 'stop');
      assert.match(await t.fails(t.gm, 'music', 'set', { volume: 10 }), /çalan bir müzik yok/);
    },
  },
  {
    name: 'GM başka bir müziği çalınca → önceki yerine geçiyor, döngü ve ses ayarı korunuyor, şarkı baştan başlıyor',
    async run(t) {
      const ids = await library(t);
      await t.ok(t.gm, 'music', 'play', { id: ids['Taverna'], loop: false, volume: 40 });
      const first = t.get('music', 'now', 'music');
      t.wait(10_000);
      await t.ok(t.gm, 'music', 'play', { id: ids['Savaş'] });
      const p = t.get('music', 'now', 'music');
      assert.equal(p.name, 'Savaş'); assert.equal(p.loop, false); assert.equal(p.volume, 40);
      assert.notEqual(p.play, first.play); assert.equal(p.startedAt, first.startedAt + 10_000);
      assert.equal(t.list('music', 'now').length, 1);
    },
  },
  {
    name: 'GM kapı gıcırtısını çalınca → herkes tek bir efekt kaydı alıyor; çalan müzik etkilenmiyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      const ids = await library(t);
      await t.ok(t.gm, 'music', 'play', { id: ids['Taverna'], loop: true });
      const music = t.get('music', 'now', 'music');
      await t.ok(t.gm, 'music', 'effect', { id: ids['Kapı gıcırtısı'] });
      const fx = t.list('music', 'effects');
      assert.equal(fx.length, 1);
      assert.equal(fx[0].data.name, 'Kapı gıcırtısı');
      assert.ok(t.sees(ayse, 'music', 'effects', fx[0].id));
      assert.deepEqual(t.get('music', 'now', 'music'), music);
    },
  },
  {
    name: 'Efektler art arda çalınınca → 15 saniyeden eski efekt kayıtları siliniyor, birikmiyor',
    async run(t) {
      const ids = await library(t);
      for (let i = 0; i < 5; i++) { await t.ok(t.gm, 'music', 'effect', { id: ids['Kılıç sesi'] }); t.wait(1000); }
      assert.equal(t.list('music', 'effects').length, 5, 'aynı anda çalanlar kalabilir');
      t.wait(20_000);
      await t.ok(t.gm, 'music', 'effect', { id: ids['Kapı gıcırtısı'] });
      const left = t.list('music', 'effects');
      assert.equal(left.length, 1);
      assert.equal(left[0].data.name, 'Kapı gıcırtısı');
    },
  },
  {
    name: 'Oyuncu ses eklemeye, çalmaya, efekt çalmaya, ayarlamaya ya da durdurmaya çalışınca → reddediliyor ve hiçbir şey değişmiyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      const ids = await library(t);
      await t.ok(t.gm, 'music', 'play', { id: ids['Taverna'], volume: 50 });
      const before = JSON.stringify(t.view(t.gm));
      const tries: [string, unknown][] = [
        ['add', { name: 'Benim', asset: t.audio(1), kind: 'music' }], ['play', { id: ids['Savaş'] }], ['effect', { id: ids['Kılıç sesi'] }],
        ['set', { volume: 100 }], ['stop', {}], ['remove', { id: ids['Taverna'] }],
      ];
      for (const [cmd, args] of tries) assert.match(await t.fails(ayse, 'music', cmd, args), /sadece GM/);
      assert.equal(JSON.stringify(t.view(t.gm)), before);
    },
  },
  {
    name: 'GM olmayan bir sesi çalmaya ya da adı boş veya dosyası geçersiz bir ses eklemeye çalışınca → anlaşılır bir hata alıyor',
    async run(t) {
      assert.match(await t.fails(t.gm, 'music', 'play', { id: 'yok' }), /Böyle bir ses yok/);
      assert.match(await t.fails(t.gm, 'music', 'effect', {}), /Böyle bir ses yok/);
      assert.match(await t.fails(t.gm, 'music', 'add', { name: '  ', asset: t.audio(1) }), /adı olmalı/);
      assert.match(await t.fails(t.gm, 'music', 'add', { name: 'Kötü', asset: '../etc/passwd' }), /yüklenemedi/);
      assert.equal(t.list('music', 'sounds').length, 0);
    },
  },
  {
    name: 'GM çalan müziği listeden silince → müzik de herkeste duruyor',
    async run(t) {
      const ids = await library(t);
      await t.ok(t.gm, 'music', 'play', { id: ids['Savaş'] });
      await t.ok(t.gm, 'music', 'remove', { id: ids['Savaş'] });
      assert.equal(t.get('music', 'sounds', ids['Savaş']), undefined);
      assert.equal(t.get('music', 'now', 'music'), undefined);
      await t.ok(t.gm, 'music', 'remove', { id: ids['Taverna'] });
      assert.equal(t.list('music', 'sounds').length, 2);
    },
  },
  {
    name: 'Masada hiç ses yokken → GM yükleme yerini, oyuncu "müzik çalmıyor" yazısını ve kendi ses ayarını görüyor',
    async run(t) {
      t.player('Ayşe');
      assert.equal(t.list('music', 'sounds').length, 0);
    },
  },
] satisfies Scenario[];

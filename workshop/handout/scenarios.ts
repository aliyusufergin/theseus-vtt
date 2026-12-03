import assert from 'node:assert/strict';
import type { FakeTable, Scenario } from '../../src/agent/fake.ts';
import type { User } from '../../src/core/types.ts';

const H = 'handout';
const idOf = (t: FakeTable, name: string) => t.list(H, 'library').find(e => e.data.name === name)!.id;
const holds = (t: FakeTable, u: User, text: string) => JSON.stringify(t.view(u)).includes(text);
/** Could this user download the image? On the in-memory table the core's own check is asked too. */
function canFetch(t: FakeTable, u: User, asset: string): boolean {
  const byView = holds(t, u, asset);
  const core = (t as unknown as { table?: { seesAsset?(u: User, h: string): boolean } }).table;
  if (core?.seesAsset) assert.equal(core.seesAsset(u, asset), byView, 'çekirdeğin görsel izni görünen kayıtlarla aynı olmalı');
  return byView;
}

/** GM uploads a monster, a letter and a place; nothing is shown yet. */
async function library(t: FakeTable) {
  const goblin = await t.image(300, 200, '#2e7d32'), mektup = await t.image(200, 300, '#d7c49e'), kale = await t.image(400, 250, '#455a64');
  await t.ok(t.gm, H, 'add', { name: 'Goblin şefi', asset: goblin });
  await t.ok(t.gm, H, 'add', { name: 'Kralın gizli mektubu', asset: mektup });
  await t.ok(t.gm, H, 'add', { name: 'Kara kale', asset: kale });
  return { goblin, mektup, kale };
}

export default [
  {
    name: 'GM resimleri önceden yükleyince → listesinde duruyor ama oyunculara ne resim ne de adı gidiyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      const a = await library(t);
      assert.equal(t.list(H, 'library').length, 3);
      assert.equal(Object.keys(t.view(t.gm)[H].library).length, 3, 'GM listesini görmeli');
      for (const p of [ayse, bora]) {
        assert.equal(t.view(p)[H], undefined, 'oyuncuya bu eklentiden hiçbir kayıt gitmemeli');
        for (const n of ['Goblin', 'mektub', 'Kara kale']) assert.ok(!holds(t, p, n), `oyuncu "${n}" adını görmemeli`);
        for (const h of Object.values(a)) assert.ok(!canFetch(t, p, h), 'oyuncu gösterilmeyen resmi indirememeli');
      }
    },
  },
  {
    name: 'GM bir resmi herkese gösterince → her oyuncunun ekranında büyük açılıyor, ama yalnız o resim; diğerleri gizli kalıyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      const a = await library(t);
      await t.ok(t.gm, H, 'show', { id: idOf(t, 'Goblin şefi') });
      for (const p of [ayse, bora]) {
        const open = t.view(p)[H].open;
        assert.deepEqual(Object.values(open).map((o: any) => o.name), ['Goblin şefi']);
        assert.ok(canFetch(t, p, a.goblin), 'oyuncu gösterilen resmi indirebilmeli');
        assert.ok(!canFetch(t, p, a.mektup) && !canFetch(t, p, a.kale), 'gösterilmeyenler indirilememeli');
        assert.ok(!holds(t, p, 'Kralın') && !holds(t, p, 'Kara kale'), 'gösterilmeyenlerin adı gitmemeli');
        assert.equal(t.view(p)[H].library, undefined, 'GM listesi oyuncuya gitmemeli');
      }
    },
  },
  {
    name: 'GM mektubu yalnız Ayşe\'ye gösterince → Ayşe görüyor; Bora ne resmi ne adını alıyor, indiremiyor da',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      const a = await library(t);
      await t.ok(t.gm, H, 'show', { id: idOf(t, 'Kralın gizli mektubu'), to: ayse.id });
      assert.equal((Object.values(t.view(ayse)[H].open)[0] as any).name, 'Kralın gizli mektubu');
      assert.ok(canFetch(t, ayse, a.mektup));
      assert.equal(t.view(bora)[H], undefined, 'Bora hiçbir şey almamalı');
      assert.ok(!canFetch(t, bora, a.mektup), 'Bora mektubu indirememeli');
    },
  },
  {
    name: 'GM açık resmi kapatınca → oyuncunun ekranından kalkıyor ama oyuncu onu "Sana gösterilenler" listesinden yeniden açabiliyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      const a = await library(t);
      await t.ok(t.gm, H, 'show', { id: idOf(t, 'Goblin şefi') });
      await t.ok(t.gm, H, 'show', { id: idOf(t, 'Kralın gizli mektubu'), to: ayse.id });
      await t.ok(t.gm, H, 'close');
      assert.equal(t.list(H, 'open').length, 0, 'açık resim kalmamalı');
      assert.deepEqual(Object.values(t.view(ayse)[H].seen).map((s: any) => s.name).sort(), ['Goblin şefi', 'Kralın gizli mektubu']);
      assert.ok(canFetch(t, ayse, a.goblin) && canFetch(t, ayse, a.mektup), 'Ayşe gördüklerini yeniden indirebilmeli');
      assert.deepEqual(Object.values(t.view(bora)[H].seen).map((s: any) => s.name), ['Goblin şefi']);
      assert.ok(!canFetch(t, bora, a.mektup) && !canFetch(t, bora, a.kale));
    },
  },
  {
    name: 'Herkese ve Ayşe\'ye ayrı resimler açıkken GM yalnız Ayşe\'ninkini kapatınca → herkesin resmi açık kalıyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await library(t);
      await t.ok(t.gm, H, 'show', { id: idOf(t, 'Kara kale') });
      t.wait(1000);
      await t.ok(t.gm, H, 'show', { id: idOf(t, 'Kralın gizli mektubu'), to: ayse.id });
      assert.equal(Object.keys(t.view(ayse)[H].open).length, 2);
      await t.ok(t.gm, H, 'close', { to: ayse.id });
      assert.deepEqual(Object.values(t.view(ayse)[H].open).map((o: any) => o.name), ['Kara kale']);
      assert.match(await t.fails(t.gm, H, 'close', { to: ayse.id }), /açık resim yok/);
    },
  },
  {
    name: 'GM resmi silince → listesinden, açık ekranlardan ve oyuncuların gördükleri listesinden kalkıyor; resim artık indirilemiyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      const a = await library(t);
      await t.ok(t.gm, H, 'show', { id: idOf(t, 'Goblin şefi') });
      await t.ok(t.gm, H, 'remove', { id: idOf(t, 'Goblin şefi') });
      assert.equal(t.list(H, 'library').length, 2);
      assert.equal(t.list(H, 'open').length + t.list(H, 'seen').length, 0);
      assert.ok(!canFetch(t, ayse, a.goblin) && !holds(t, ayse, 'Goblin'));
    },
  },
  {
    name: 'GM gösterdiği resmin adını değiştirince → oyuncunun listesinde de yeni ad görünüyor, gösterilmeyenin adı yine gitmiyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await library(t);
      await t.ok(t.gm, H, 'show', { id: idOf(t, 'Goblin şefi'), to: ayse.id });
      await t.ok(t.gm, H, 'rename', { id: idOf(t, 'Goblin şefi'), name: 'Mağaradaki yaratık' });
      await t.ok(t.gm, H, 'rename', { id: idOf(t, 'Kara kale'), name: 'Kuzeydeki kale' });
      assert.deepEqual(Object.values(t.view(ayse)[H].seen).map((s: any) => s.name), ['Mağaradaki yaratık']);
      assert.equal((Object.values(t.view(ayse)[H].open)[0] as any).name, 'Mağaradaki yaratık');
      assert.ok(!holds(t, ayse, 'Goblin') && !holds(t, ayse, 'Kuzeydeki'));
    },
  },
  {
    name: 'Önce Ayşe\'ye sonra herkese gösterilen resim → sonradan herkes listesinde görüyor; aynı resmi iki kez göstermek sorun çıkarmıyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      await library(t);
      const id = idOf(t, 'Kara kale');
      await t.ok(t.gm, H, 'show', { id, to: ayse.id });
      await t.ok(t.gm, H, 'show', { id, to: ayse.id });
      assert.ok(!t.sees(bora, H, 'seen', id));
      await t.ok(t.gm, H, 'show', { id });
      await t.ok(t.gm, H, 'show', { id, to: bora.id });
      assert.ok(t.sees(ayse, H, 'seen', id) && t.sees(bora, H, 'seen', id));
      assert.equal(t.list(H, 'seen').length, 1);
      assert.equal(t.list(H, 'seen')[0].visibleTo, 'all');
    },
  },
  {
    name: 'Oyuncu resim eklemeye, göstermeye, kapatmaya, adını değiştirmeye ya da silmeye çalışınca → reddediliyor, hiçbir şey değişmiyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      const a = await library(t);
      await t.ok(t.gm, H, 'show', { id: idOf(t, 'Goblin şefi') });
      const before = JSON.stringify(t.view(t.gm));
      const id = idOf(t, 'Kralın gizli mektubu');
      for (const [cmd, args] of [['add', { name: 'Hile', asset: a.kale }], ['show', { id }], ['show', { id, to: ayse.id }], ['close', {}], ['rename', { id, name: 'x' }], ['remove', { id }]] as const)
        assert.equal(await t.fails(ayse, H, cmd, args), 'Bunu sadece GM yapabilir');
      // A player guessing a hidden picture's id gets the same answer as for one that does not exist.
      assert.equal(await t.fails(ayse, H, 'show', { id: 'yok' }), 'Bunu sadece GM yapabilir');
      assert.equal(JSON.stringify(t.view(t.gm)), before);
    },
  },
  {
    name: 'Eksik ya da hatalı bilgiyle ekleme, olmayan resmi gösterme ya da açık resim yokken kapatma denenince → anlaşılır bir hata dönüyor, hiçbir şey değişmiyor',
    async run(t) {
      const img = await t.image(50, 50);
      assert.equal(await t.fails(t.gm, H, 'add', { name: 'Goblin' }), 'Geçersiz resim');
      assert.equal(await t.fails(t.gm, H, 'add', { name: 'Goblin', asset: '../etc/passwd' }), 'Geçersiz resim');
      assert.equal(await t.fails(t.gm, H, 'add', { name: '   ', asset: img }), 'Resmin bir adı olmalı');
      assert.equal(await t.fails(t.gm, H, 'show', { id: 'yok' }), 'Böyle bir resim yok');
      assert.equal(await t.fails(t.gm, H, 'show', {}), 'Böyle bir resim yok');
      assert.equal(await t.fails(t.gm, H, 'close'), 'Şu an açık resim yok');
      await t.ok(t.gm, H, 'add', { name: 'Goblin', asset: img });
      assert.equal(await t.fails(t.gm, H, 'show', { id: idOf(t, 'Goblin'), to: 'gm' }), 'Böyle bir oyuncu yok');
      assert.equal(await t.fails(t.gm, H, 'show', { id: idOf(t, 'Goblin'), to: '<script>' }), 'Böyle bir oyuncu yok');
      assert.equal(t.list(H, 'library').length, 1);
      assert.equal(t.list(H, 'open').length + t.list(H, 'seen').length, 0);
    },
  },
  {
    name: 'Bir resim herkese açıkken masa bu halde bırakılınca → oyuncunun telefonunda resim büyük açık, GM\'in panelinde "Şu an açık" görünüyor',
    async run(t) {
      t.player('Ayşe');
      await library(t);
      await t.ok(t.gm, H, 'show', { id: idOf(t, 'Kralın gizli mektubu') });
      assert.equal(t.list(H, 'open').length, 1);
    },
  },
] satisfies Scenario[];

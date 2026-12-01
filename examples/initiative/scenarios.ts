import assert from 'node:assert/strict';
import type { FakeTable, Scenario } from '../../src/agent/fake.ts';

const I = 'initiative';
const cur = (t: FakeTable) => t.get(I, 'turn', 'current') as { id: string; name: string; round: number } | undefined;
const idOf = (t: FakeTable, name: string) => t.list(I, 'entries').find(e => e.data.name === name)!.id;

/** Ayşe 18, Goblin 15 (7 can), Bora 12, Ork 9 (20 can). */
async function fight(t: FakeTable) {
  await t.ok(t.gm, I, 'add', { name: 'Goblin', init: 15, monster: true, hp: 7 });
  await t.ok(t.gm, I, 'add', { name: 'Ayşe', init: 18 });
  await t.ok(t.gm, I, 'add', { name: 'Ork', init: 9, monster: true, hp: 20 });
  await t.ok(t.gm, I, 'add', { name: 'Bora', init: 12 });
}

export default [
  {
    name: 'GM savaşa girenleri ekleyip "sıradaki" deyince → sıra en yüksek inisiyatiften başlayıp sırayla ilerliyor, sona gelince 2. tura dönüyor',
    async run(t) {
      await fight(t);
      const seen: string[] = [];
      for (let i = 0; i < 5; i++) { await t.ok(t.gm, I, 'next'); seen.push(`${cur(t)!.name}/${cur(t)!.round}`); }
      assert.deepEqual(seen, ['Ayşe/1', 'Goblin/1', 'Bora/1', 'Ork/1', 'Ayşe/2']);
    },
  },
  {
    name: 'Canı 0 olan canavarın sırası gelince → sıra onu atlayıp sonrakine geçiyor',
    async run(t) {
      await fight(t);
      await t.ok(t.gm, I, 'next'); // Ayşe
      await t.ok(t.gm, I, 'setHp', { id: idOf(t, 'Goblin'), hp: 0 });
      await t.ok(t.gm, I, 'next');
      assert.equal(cur(t)!.name, 'Bora');
      await t.ok(t.gm, I, 'next');
      await t.ok(t.gm, I, 'next');
      assert.equal(cur(t)!.name, 'Ayşe');
      await t.ok(t.gm, I, 'next');
      assert.equal(cur(t)!.name, 'Bora', 'ölü goblin 2. turda da atlanmalı');
    },
  },
  {
    name: 'Canı 0 olarak eklenen canavar → savaş başlayınca da, tur dönünce de atlanıyor',
    async run(t) {
      await t.ok(t.gm, I, 'add', { name: 'Ölü Goblin', init: 20, monster: true, hp: 0 });
      await t.ok(t.gm, I, 'add', { name: 'Ayşe', init: 10 });
      await t.ok(t.gm, I, 'next');
      assert.equal(cur(t)!.name, 'Ayşe');
      await t.ok(t.gm, I, 'next');
      assert.deepEqual([cur(t)!.name, cur(t)!.round], ['Ayşe', 2]);
    },
  },
  {
    name: 'Canavar iyileşip canı 0\'ın üstüne çıkınca → sırası yeniden geliyor',
    async run(t) {
      await fight(t);
      await t.ok(t.gm, I, 'setHp', { id: idOf(t, 'Goblin'), hp: 0 });
      await t.ok(t.gm, I, 'setHp', { id: idOf(t, 'Goblin'), hp: 3 });
      await t.ok(t.gm, I, 'next');
      await t.ok(t.gm, I, 'next');
      assert.equal(cur(t)!.name, 'Goblin');
    },
  },
  {
    name: 'Oyuncular masaya bakınca → sırayı ve kimin sırası olduğunu görüyor ama canavarların canını hiçbir yerde görmüyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      await fight(t);
      await t.ok(t.gm, I, 'setHp', { id: idOf(t, 'Ork'), hp: 0 });
      await t.ok(t.gm, I, 'next');
      for (const p of [ayse, bora]) {
        const v: any = t.view(p)[I] ?? {};
        assert.equal(Object.keys(v.entries ?? {}).length, 4, 'oyuncu sıradakileri görmeli');
        assert.equal(v.turn?.current?.name, 'Ayşe', 'oyuncu kimin sırası olduğunu görmeli');
        assert.equal(v.hp, undefined, 'can kayıtları oyuncuya gitmemeli');
        assert.doesNotMatch(JSON.stringify(v), /"hp"|\b20\b|\b7\b/, 'oyuncunun aldığı veride can değeri olmamalı');
        for (const e of t.list(I, 'hp')) assert.ok(!t.sees(p, I, 'hp', e.id));
      }
      assert.equal(Object.keys(t.view(t.gm)[I].hp).length, 2, 'GM canları görmeli');
    },
  },
  {
    name: 'Oyuncu sırayı ilerletmeye, birini eklemeye, canı değiştirmeye ya da listeyi silmeye çalışınca → reddediliyor, hiçbir şey değişmiyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await fight(t);
      await t.ok(t.gm, I, 'next');
      const before = JSON.stringify(t.view(t.gm));
      const gob = idOf(t, 'Goblin');
      for (const [cmd, args] of [['next', {}], ['add', { name: 'Hile', init: 99 }], ['setHp', { id: gob, hp: 0 }], ['remove', { id: gob }], ['clear', {}]] as const) {
        assert.equal(await t.fails(ayse, I, cmd, args), 'Bunu sadece GM yapabilir');
      }
      assert.equal(JSON.stringify(t.view(t.gm)), before);
    },
  },
  {
    name: 'Liste boşken "sıradaki" denince ya da herkes ölü canavarken → hata mesajı dönüyor, sıra değişmiyor',
    async run(t) {
      assert.equal(await t.fails(t.gm, I, 'next'), 'Sırada kimse yok');
      await t.ok(t.gm, I, 'add', { name: 'Goblin', init: 10, monster: true, hp: 5 });
      await t.ok(t.gm, I, 'next');
      await t.ok(t.gm, I, 'setHp', { id: idOf(t, 'Goblin'), hp: 0 });
      assert.equal(await t.fails(t.gm, I, 'next'), 'Sırada canlı kimse yok');
      assert.equal(cur(t)!.name, 'Goblin');
    },
  },
  {
    name: 'Eksik ya da hatalı bilgiyle ekleme yapılınca → anlaşılır bir hata dönüyor, listeye bir şey eklenmiyor',
    async run(t) {
      assert.match(await t.fails(t.gm, I, 'add', { name: '  ', init: 5 }), /ad/);
      assert.match(await t.fails(t.gm, I, 'add', { name: 'Ayşe' }), /İnisiyatif/);
      assert.match(await t.fails(t.gm, I, 'add', { name: 'Ayşe', init: 'çok' }), /İnisiyatif/);
      assert.match(await t.fails(t.gm, I, 'add', { name: 'Ork', init: 5, monster: true }), /can/);
      assert.equal(await t.fails(t.gm, I, 'setHp', { id: 'yok', hp: 3 }), 'Sırada böyle biri yok');
      await t.ok(t.gm, I, 'add', { name: 'Ayşe', init: 5 });
      assert.match(await t.fails(t.gm, I, 'setHp', { id: idOf(t, 'Ayşe'), hp: 3 }), /canavar/);
      assert.equal(t.list(I, 'entries').length, 1);
      assert.equal(t.list(I, 'hp').length, 0);
    },
  },
  {
    name: 'Canavarın canı eksiye düşürülünce → 0 sayılıyor ve sırası atlanıyor',
    async run(t) {
      await fight(t);
      await t.ok(t.gm, I, 'setHp', { id: idOf(t, 'Goblin'), hp: -5 });
      assert.equal(t.get(I, 'hp', idOf(t, 'Goblin')).hp, 0);
      await t.ok(t.gm, I, 'next');
      await t.ok(t.gm, I, 'next');
      assert.equal(cur(t)!.name, 'Bora');
    },
  },
  {
    name: 'Aynı inisiyatifi olan ikisi → önce eklenen önce oynuyor',
    async run(t) {
      await t.ok(t.gm, I, 'add', { name: 'Ayşe', init: 12 });
      await t.ok(t.gm, I, 'add', { name: 'Bora', init: 12 });
      await t.ok(t.gm, I, 'next');
      assert.equal(cur(t)!.name, 'Ayşe');
      await t.ok(t.gm, I, 'next');
      assert.equal(cur(t)!.name, 'Bora');
    },
  },
  {
    name: 'Sırası gelen listeden çıkarılınca → sıra ondan sonrakine geçiyor; sondaki çıkarılınca yeni tur başlıyor',
    async run(t) {
      await fight(t);
      await t.ok(t.gm, I, 'next'); // Ayşe
      await t.ok(t.gm, I, 'next'); // Goblin
      await t.ok(t.gm, I, 'remove', { id: idOf(t, 'Goblin') });
      assert.deepEqual([cur(t)!.name, cur(t)!.round], ['Bora', 1]);
      assert.equal(t.list(I, 'hp').length, 1, 'çıkarılan canavarın can kaydı da silinmeli');
      await t.ok(t.gm, I, 'next'); // Ork
      await t.ok(t.gm, I, 'remove', { id: idOf(t, 'Ork') });
      assert.deepEqual([cur(t)!.name, cur(t)!.round], ['Ayşe', 2]);
    },
  },
  {
    name: 'GM savaşı bitirince → liste, canlar ve sıra siliniyor; yeni savaş 1. turdan başlıyor',
    async run(t) {
      await fight(t);
      await t.ok(t.gm, I, 'next');
      await t.ok(t.gm, I, 'clear');
      assert.equal(t.list(I, 'entries').length + t.list(I, 'hp').length + t.list(I, 'turn').length, 0);
      await t.ok(t.gm, I, 'add', { name: 'Bora', init: 3 });
      await t.ok(t.gm, I, 'next');
      assert.deepEqual([cur(t)!.name, cur(t)!.round], ['Bora', 1]);
    },
  },
] satisfies Scenario[];

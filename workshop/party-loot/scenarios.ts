import assert from 'node:assert/strict';
import type { FakeTable, Scenario } from '../../src/agent/fake.ts';

const L = 'party-loot';
const idOf = (t: FakeTable, name: string) => t.list(L, 'items').find(r => r.data.name === name)!.id;
const coinOf = (t: FakeTable, name: string) => t.list(L, 'coins').find(r => r.data.name === name)!.id;
const logText = (t: FakeTable, coll = 'log') => t.list(L, coll).sort((a, b) => a.data.n - b.data.n).map(r => `${r.data.by}: ${r.data.text}`);

export default [
  {
    name: 'GM altın ve gümüş belirleyip oyuncular para koyup alınca → kasa doğru tutuluyor, geçmişte kimin ne yaptığı ve ne zaman yazıyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      await t.ok(t.gm, L, 'addCoin', { name: 'altın' });
      await t.ok(t.gm, L, 'addCoin', { name: 'gümüş', amount: 30 });
      await t.ok(ayse, L, 'money', { id: coinOf(t, 'altın'), delta: 120 });
      t.wait(60_000);
      await t.ok(bora, L, 'money', { id: coinOf(t, 'altın'), delta: -45 });
      await t.ok(bora, L, 'money', { id: coinOf(t, 'gümüş'), delta: 5 });
      assert.equal(t.get(L, 'coins', coinOf(t, 'altın')).amount, 75);
      assert.equal(t.get(L, 'coins', coinOf(t, 'gümüş')).amount, 35);
      const log = t.list(L, 'log').sort((a, b) => a.data.n - b.data.n);
      assert.equal(log.at(-3)!.data.by, 'Ayşe');
      assert.match(log.at(-3)!.data.text, /120 altın koydu/);
      assert.equal(log.at(-2)!.data.by, 'Bora');
      assert.match(log.at(-2)!.data.text, /45 altın aldı/);
      assert.equal(log.at(-2)!.data.at - log.at(-3)!.data.at, 60_000, 'geçmiş ne zaman yapıldığını tutmalı');
      for (const r of log) assert.ok(t.sees(ayse, L, 'log', r.id), 'oyuncular geçmişi görmeli');
      // something worth seeing on the screen
      await t.ok(ayse, L, 'add', { name: 'Halat', qty: 2, note: '15 metre' });
      await t.ok(bora, L, 'add', { name: 'İyileşme iksiri', qty: 3 });
      await t.ok(bora, L, 'give', { id: idOf(t, 'İyileşme iksiri'), to: ayse.id, toName: 'Ayşe' });
      await t.ok(t.gm, L, 'add', { name: 'Yakut', qty: 1, note: 'heykelin gözünde', hidden: true });
    },
  },
  {
    name: 'Kasadakinden fazla para alınmak istenince → reddediliyor ve kasa değişmiyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(t.gm, L, 'addCoin', { name: 'altın', amount: 10 });
      const err = await t.fails(ayse, L, 'money', { id: coinOf(t, 'altın'), delta: -11 });
      assert.match(err, /o kadar altın yok/);
      assert.equal(t.get(L, 'coins', coinOf(t, 'altın')).amount, 10);
      await t.fails(ayse, L, 'money', { id: coinOf(t, 'altın'), delta: 0 });
      await t.fails(ayse, L, 'money', { id: coinOf(t, 'altın'), delta: 'çok' });
      await t.fails(ayse, L, 'money', { id: 'yok', delta: 5 });
    },
  },
  {
    name: 'Bir oyuncu para birimi eklemeye ya da kaldırmaya çalışınca → reddediliyor; GM aynı adı iki kez ekleyince de reddediliyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.fails(ayse, L, 'addCoin', { name: 'elmas' });
      await t.ok(t.gm, L, 'addCoin', { name: 'Altın' });
      await t.fails(ayse, L, 'removeCoin', { id: coinOf(t, 'Altın') });
      await t.fails(t.gm, L, 'addCoin', { name: 'altın' });
      assert.equal(t.list(L, 'coins').length, 1);
      await t.ok(t.gm, L, 'removeCoin', { id: coinOf(t, 'Altın') });
      assert.equal(t.list(L, 'coins').length, 0);
    },
  },
  {
    name: 'Oyuncu eşya ekleyip adedini değiştirip başka bir oyuncu onu çıkarınca → liste ve geçmiş buna göre değişiyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      await t.ok(ayse, L, 'add', { name: 'Meşale', qty: 5, note: 'yağlı' });
      const id = idOf(t, 'Meşale');
      assert.deepEqual([t.get(L, 'items', id).qty, t.get(L, 'items', id).note], [5, 'yağlı']);
      assert.ok(t.sees(bora, L, 'items', id));
      await t.ok(bora, L, 'count', { id, delta: -2 });
      await t.ok(bora, L, 'count', { id, qty: 7 });
      assert.equal(t.get(L, 'items', id).qty, 7);
      await t.ok(ayse, L, 'note', { id, note: 'ikisi ıslak' });
      await t.ok(bora, L, 'remove', { id });
      assert.equal(t.list(L, 'items').length, 0);
      assert.deepEqual(logText(t), [
        'Ayşe: 5 Meşale ekledi (yağlı)',
        'Bora: Meşale adedini 5 → 3 yaptı',
        'Bora: Meşale adedini 3 → 7 yaptı',
        'Ayşe: Meşale notunu "ikisi ıslak" yaptı',
        'Bora: 7 Meşale çıkardı',
      ]);
    },
  },
  {
    name: 'Aynı adlı eşya ortak envantere iki kez eklenince → ayrı satır açılmıyor, adedi artıyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(ayse, L, 'add', { name: 'Ok', qty: 20 });
      await t.ok(t.gm, L, 'add', { name: 'ok', qty: 10 });
      assert.equal(t.list(L, 'items').length, 1);
      assert.equal(t.get(L, 'items', idOf(t, 'Ok')).qty, 30);
      await t.ok(ayse, L, 'add', { name: 'Kazma' });
      await t.ok(ayse, L, 'add', { name: 'Kürek' });
      assert.deepEqual(['Ok', 'Kazma', 'Kürek'].map(n => t.get(L, 'items', idOf(t, n)).n), [1, 2, 3], 'eşyalar eklendiği sırada durmalı');
    },
  },
  {
    name: 'Adet 0\'a, eksiye ya da sayı olmayan bir şeye çekilince ya da ad boş bırakılınca → reddediliyor, eşya olduğu gibi kalıyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.fails(ayse, L, 'add', { name: '   ' });
      await t.fails(ayse, L, 'add', { name: 'Kalkan', qty: 0 });
      await t.fails(ayse, L, 'add', { name: 'Kalkan', qty: 'iki' });
      await t.ok(ayse, L, 'add', { name: 'Kalkan' });
      const id = idOf(t, 'Kalkan');
      assert.equal(t.get(L, 'items', id).qty, 1, 'adet verilmezse 1 olmalı');
      await t.fails(ayse, L, 'count', { id, delta: -1 });
      await t.fails(ayse, L, 'count', { id, qty: -3 });
      await t.fails(ayse, L, 'count', { id, delta: 'x' });
      await t.fails(ayse, L, 'count', { id: 'yok', delta: 1 });
      assert.equal(t.get(L, 'items', id).qty, 1);
    },
  },
  {
    name: 'Eşya bir oyuncuya verilince → o oyuncunun adıyla yazıyor; ortak envantere geri konunca adı kalkıyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      await t.ok(t.gm, L, 'add', { name: 'Sihirli kılıç', note: '+1' });
      const id = idOf(t, 'Sihirli kılıç');
      await t.ok(t.gm, L, 'give', { id, to: bora.id, toName: 'Bora' });
      assert.deepEqual([t.get(L, 'items', id).holder, t.get(L, 'items', id).holderName], [bora.id, 'Bora']);
      assert.ok(t.sees(ayse, L, 'items', id), 'verilen eşyayı herkes görmeli');
      await t.ok(bora, L, 'give', { id, to: ayse.id, toName: 'Ayşe' });
      assert.equal(t.get(L, 'items', id).holderName, 'Ayşe');
      await t.ok(ayse, L, 'give', { id, to: '' });
      assert.equal(t.get(L, 'items', id).holder, undefined);
      assert.deepEqual(logText(t).slice(-3), [
        'GM: Sihirli kılıç eşyasını Bora oyuncusuna verdi',
        'Bora: Sihirli kılıç eşyasını Ayşe oyuncusuna verdi',
        'Ayşe: Sihirli kılıç eşyasını ortak envantere geri koydu',
      ]);
      // A player giving to themself is named by the table, not by what the browser sent.
      await t.ok(ayse, L, 'give', { id, to: ayse.id, toName: 'Bora' });
      assert.equal(t.get(L, 'items', id).holderName, 'Ayşe');
    },
  },
  {
    name: 'GM gizli eşya ekleyince → oyunculara hiçbir yoldan gitmiyor, geçmişte de görünmüyor; GM "buldular" deyince listeye düşüyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      await t.ok(ayse, L, 'add', { name: 'Halat' });
      await t.ok(t.gm, L, 'add', { name: 'Ejderha yumurtası', qty: 2, note: 'mağaranın dibinde', hidden: true });
      const id = idOf(t, 'Ejderha yumurtası');
      await t.ok(t.gm, L, 'count', { id, qty: 3 });
      for (const p of [ayse, bora]) {
        assert.ok(!t.sees(p, L, 'items', id));
        assert.doesNotMatch(JSON.stringify(t.view(p)), /Ejderha|yumurta|mağara/, 'gizli eşya oyuncunun aldığı hiçbir veride olmamalı');
      }
      assert.ok(t.sees(t.gm, L, 'items', id));
      assert.equal(t.list(L, 'gmlog').length, 2, 'GM gizli eşyanın geçmişini görmeli');

      await t.ok(t.gm, L, 'reveal', { id });
      assert.equal(t.get(L, 'items', id).hidden, false);
      for (const p of [ayse, bora]) assert.ok(t.sees(p, L, 'items', id), 'bulunan eşya herkese görünmeli');
      assert.equal(logText(t).at(-1), 'GM: 3 Ejderha yumurtası bulundu');
      await t.fails(t.gm, L, 'reveal', { id });
    },
  },
  {
    name: 'Oyuncu gizli bir eşyayı değiştirmeye, çıkarmaya, almaya ya da "buldular" demeye çalışınca → olmayan eşyayla aynı hatayı alıyor, eşya değişmiyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(t.gm, L, 'add', { name: 'Lanetli yüzük', hidden: true });
      const id = idOf(t, 'Lanetli yüzük');
      const missing = await t.fails(ayse, L, 'remove', { id: 'olmayan' });
      for (const [cmd, args] of [
        ['count', { id, delta: 1 }], ['note', { id, note: 'x' }], ['remove', { id }],
        ['give', { id, to: ayse.id }],
      ] as const) assert.equal(await t.fails(ayse, L, cmd, args), missing, `${cmd} gizli eşyanın varlığını belli etmemeli`);
      assert.match(await t.fails(ayse, L, 'reveal', { id }), /sadece GM/);
      assert.match(await t.fails(ayse, L, 'add', { name: 'Sahte', hidden: true }), /sadece GM/);
      assert.deepEqual(t.get(L, 'items', id), { name: 'Lanetli yüzük', qty: 1, note: '', hidden: true, n: 1 });
      assert.equal(t.list(L, 'items').length, 1);
    },
  },
  {
    name: 'Uzun bir kampanyada yüzlerce işlem yapılınca → geçmiş en yeni 100 satırla sınırlı kalıyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(t.gm, L, 'addCoin', { name: 'altın' });
      const id = coinOf(t, 'altın');
      for (let i = 0; i < 150; i++) await t.ok(ayse, L, 'money', { id, delta: 1 });
      assert.equal(t.get(L, 'coins', id).amount, 150);
      const log = logText(t);
      assert.equal(log.length, 100);
      assert.equal(log.at(-1), 'Ayşe: 1 altın koydu (şimdi 150)');
      assert.equal(log[0], 'Ayşe: 1 altın koydu (şimdi 51)');
    },
  },
] satisfies Scenario[];

import assert from 'node:assert/strict';
import type { FakeTable, Scenario } from '../../src/agent/fake.ts';
import type { User } from '../../src/core/types.ts';

const C = 'character-sheet';
const sheet = (t: FakeTable, u: User) => t.get(C, 'sheets', u.id) as { owner: string; name: string; fields: { id: string; label: string; type: string; value: number | string }[] };
const field = (t: FakeTable, u: User, label: string) => sheet(t, u).fields.find(f => f.label === label)!;
const labels = (t: FakeTable, u: User) => sheet(t, u).fields.map(f => f.label);

/** Ayşe's card, filled in: name, hp, notes and an added "Çeviklik" of 3. */
async function ayseCard(t: FakeTable) {
  const ayse = t.player('Ayşe');
  await t.ok(ayse, C, 'create');
  await t.ok(ayse, C, 'setValue', { field: field(t, ayse, 'Ad').id, value: 'Elara' });
  await t.ok(ayse, C, 'setValue', { field: field(t, ayse, 'Can').id, value: '12' });
  await t.ok(ayse, C, 'setValue', { field: field(t, ayse, 'Notlar').id, value: 'Gizli geçmişi: kayıp bir prenses.\nBabasını arıyor.' });
  await t.ok(ayse, C, 'addField', { label: 'Çeviklik', type: 'number' });
  await t.ok(ayse, C, 'setValue', { field: field(t, ayse, 'Çeviklik').id, value: 3 });
  return ayse;
}

export default [
  {
    name: 'Oyuncu kartını oluşturup doldurunca → kart Ad, Can, Notlar alanlarıyla başlıyor, yazdıkları kaydediliyor ve kartı sadece o oyuncu ile GM görüyor',
    async run(t) {
      const ayse = await ayseCard(t), bora = t.player('Bora');
      await t.ok(bora, C, 'create');
      assert.deepEqual(labels(t, ayse), ['Ad', 'Can', 'Notlar', 'Çeviklik']);
      assert.equal(field(t, ayse, 'Can').value, 12);
      assert.equal(field(t, ayse, 'Ad').value, 'Elara');
      assert.ok(t.sees(ayse, C, 'sheets', ayse.id));
      assert.ok(t.sees(t.gm, C, 'sheets', ayse.id));
      assert.ok(t.sees(t.gm, C, 'sheets', bora.id));
      assert.ok(!t.sees(bora, C, 'sheets', ayse.id), 'Bora Ayşe\'nin kartını almamalı');
      assert.ok(!t.sees(ayse, C, 'sheets', bora.id), 'Ayşe Bora\'nın kartını almamalı');
      const boraSees = JSON.stringify(t.view(bora));
      assert.ok(!boraSees.includes('prenses') && !boraSees.includes('Elara'), 'Ayşe\'nin kartındaki hiçbir şey Bora\'ya gitmemeli');
    },
  },
  {
    name: 'Oyuncu kendi alanlarını (sayı, yazı, uzun metin) ekleyince → kartına ekleniyor; sayı alanına sayı olmayan bir şey yazınca hata çıkıyor ve değer değişmiyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(ayse, C, 'create');
      await t.ok(ayse, C, 'addField', { label: 'Güç', type: 'number' });
      await t.ok(ayse, C, 'addField', { label: 'Sınıf', type: 'text' });
      await t.ok(ayse, C, 'addField', { label: 'Yetenekler', type: 'long' });
      await t.ok(ayse, C, 'setValue', { field: field(t, ayse, 'Güç').id, value: '-2' });
      await t.ok(ayse, C, 'setValue', { field: field(t, ayse, 'Sınıf').id, value: 'Büyücü' });
      await t.ok(ayse, C, 'setValue', { field: field(t, ayse, 'Yetenekler').id, value: 'Ateş topu\nGörünmezlik' });
      assert.deepEqual(sheet(t, ayse).fields.slice(3).map(f => [f.label, f.type, f.value]),
        [['Güç', 'number', -2], ['Sınıf', 'text', 'Büyücü'], ['Yetenekler', 'long', 'Ateş topu\nGörünmezlik']]);
      assert.match(await t.fails(ayse, C, 'setValue', { field: field(t, ayse, 'Güç').id, value: 'çok' }), /sayı/);
      assert.equal(field(t, ayse, 'Güç').value, -2);
      assert.match(await t.fails(ayse, C, 'addField', { label: '   ', type: 'text' }), /ad/);
      assert.match(await t.fails(ayse, C, 'addField', { label: 'Şans', type: 'resim' }), /tür/);
      await t.fails(ayse, C, 'setValue', { field: field(t, ayse, 'Yetenekler').id, value: 'x'.repeat(5001) });
    },
  },
  {
    name: 'Oyuncu alanın adını değiştirip yerini kaydırıp bir alanı silince → kartı buna göre değişiyor',
    async run(t) {
      const ayse = await ayseCard(t);
      await t.ok(ayse, C, 'rename', { field: field(t, ayse, 'Can').id, label: 'Can puanı' });
      await t.ok(ayse, C, 'move', { field: field(t, ayse, 'Çeviklik').id, by: -1 });
      await t.ok(ayse, C, 'removeField', { field: field(t, ayse, 'Ad').id });
      assert.deepEqual(labels(t, ayse), ['Can puanı', 'Çeviklik', 'Notlar']);
      assert.equal(field(t, ayse, 'Can puanı').value, 12, 'ad değişince değer kalmalı');
    },
  },
  {
    name: 'Oyuncu başkasının kartını değiştirmeye ya da onunla zar atmaya çalışınca → reddediliyor; kart olsa da olmasa da aynı hatayı alıyor',
    async run(t) {
      const ayse = await ayseCard(t), bora = t.player('Bora');
      await t.ok(bora, C, 'create');
      const f = field(t, ayse, 'Can').id;
      const real = await t.fails(bora, C, 'setValue', { sheet: ayse.id, field: f, value: 0 });
      const ghost = await t.fails(bora, C, 'setValue', { sheet: 'p-99', field: f, value: 0 });
      assert.equal(real, ghost, 'var olan ve olmayan kart için hata aynı olmalı');
      await t.fails(bora, C, 'addField', { sheet: ayse.id, label: 'Lanet', type: 'text' });
      await t.fails(bora, C, 'removeField', { sheet: ayse.id, field: f });
      await t.fails(bora, C, 'roll', { sheet: ayse.id, field: field(t, ayse, 'Çeviklik').id });
      await t.fails(bora, C, 'create', { owner: ayse.id });
      await t.fails(bora, C, 'removeSheet', { sheet: ayse.id });
      assert.equal(field(t, ayse, 'Can').value, 12);
      assert.deepEqual(labels(t, ayse), ['Ad', 'Can', 'Notlar', 'Çeviklik']);
      assert.equal(t.list(C, 'rolls').length, 0);
    },
  },
  {
    name: 'GM bir oyuncunun kartını değiştirince ya da kartı olmayan oyuncuya kart açınca → kaydediliyor ve o oyuncu kendi kartında görüyor',
    async run(t) {
      const ayse = await ayseCard(t), bora = t.player('Bora');
      await t.ok(t.gm, C, 'setValue', { sheet: ayse.id, field: field(t, ayse, 'Can').id, value: 5 });
      await t.ok(t.gm, C, 'addField', { sheet: ayse.id, label: 'Lanet', type: 'text' });
      await t.ok(t.gm, C, 'setValue', { sheet: ayse.id, field: field(t, ayse, 'Lanet').id, value: 'Gece görüşü yok' });
      assert.equal(t.view(ayse)[C].sheets[ayse.id].fields.find((x: { label: string }) => x.label === 'Can').value, 5);
      await t.ok(t.gm, C, 'create', { owner: bora.id, name: 'Bora' });
      assert.equal(sheet(t, bora).name, 'Bora');
      assert.ok(t.sees(bora, C, 'sheets', bora.id));
      assert.ok(!t.sees(ayse, C, 'sheets', bora.id));
      await t.fails(t.gm, C, 'create', { owner: bora.id, name: 'Bora' });
    },
  },
  {
    name: 'GM şablon hazırlayınca → sonra açılan kartlar o alanlarla başlıyor, önceden açılmış kartlar değişmiyor, oyuncular şablonu ne görüyor ne değiştirebiliyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      await t.ok(ayse, C, 'create');
      for (let i = 0; i < 3; i++) await t.ok(t.gm, C, 'templateRemove', { index: 0 });
      await t.ok(t.gm, C, 'templateAdd', { label: 'Karakter adı', type: 'text' });
      await t.ok(t.gm, C, 'templateAdd', { label: 'Sağlık', type: 'number' });
      await t.ok(t.gm, C, 'templateAdd', { label: 'Geçmiş', type: 'long' });
      await t.ok(bora, C, 'create');
      assert.deepEqual(labels(t, bora), ['Karakter adı', 'Sağlık', 'Geçmiş']);
      assert.equal(field(t, bora, 'Sağlık').value, 0);
      assert.deepEqual(labels(t, ayse), ['Ad', 'Can', 'Notlar']);
      await t.fails(bora, C, 'templateAdd', { label: 'Hile', type: 'text' });
      await t.fails(bora, C, 'templateRemove', { index: 0 });
      assert.ok(!t.sees(bora, C, 'template', 'main'));
    },
  },
  {
    name: 'GM şablondaki bütün alanları çıkarınca → yeni kartlar boş başlıyor',
    async run(t) {
      for (let i = 0; i < 3; i++) await t.ok(t.gm, C, 'templateRemove', { index: 0 });
      await t.fails(t.gm, C, 'templateRemove', { index: 0 });
      const ayse = t.player('Ayşe');
      await t.ok(ayse, C, 'create');
      assert.deepEqual(sheet(t, ayse).fields, []);
    },
  },
  {
    name: 'Oyuncu sayı alanının yanındaki zar düğmesine basınca → 1d20 + o sayı atılıyor ve sonucu herkes görüyor',
    async run(t) {
      const ayse = await ayseCard(t), bora = t.player('Bora');
      t.dice(14);
      await t.ok(ayse, C, 'roll', { field: field(t, ayse, 'Çeviklik').id });
      const [r] = t.list(C, 'rolls');
      assert.deepEqual([r.data.die, r.data.roll, r.data.mod, r.data.total, r.data.label], [20, 14, 3, 17, 'Çeviklik']);
      assert.ok(t.sees(bora, C, 'rolls', r.id));
      t.dice(4);
      await t.ok(t.gm, C, 'roll', { sheet: ayse.id, field: field(t, ayse, 'Can').id, die: 6 });
      assert.equal(t.list(C, 'rolls')[1].data.total, 16, 'GM de oyuncunun kartıyla d6 atabilmeli (4 + 12)');
    },
  },
  {
    name: 'Oyuncu "gizli at" ile zar atınca → sonucu sadece kendisi ve GM görüyor',
    async run(t) {
      const ayse = await ayseCard(t), bora = t.player('Bora');
      await t.ok(ayse, C, 'roll', { field: field(t, ayse, 'Çeviklik').id, hidden: true });
      const [r] = t.list(C, 'rolls');
      assert.ok(t.sees(ayse, C, 'rolls', r.id));
      assert.ok(t.sees(t.gm, C, 'rolls', r.id));
      assert.ok(!t.sees(bora, C, 'rolls', r.id));
    },
  },
  {
    name: 'Yazı alanıyla ya da olmayan bir zarla atılmak istenince → reddediliyor, atış kaydedilmiyor',
    async run(t) {
      const ayse = await ayseCard(t);
      assert.match(await t.fails(ayse, C, 'roll', { field: field(t, ayse, 'Ad').id }), /sayı/);
      await t.fails(ayse, C, 'roll', { field: field(t, ayse, 'Çeviklik').id, die: 7 });
      await t.fails(ayse, C, 'roll', { field: 'yok' });
      assert.equal(t.list(C, 'rolls').length, 0);
    },
  },
  {
    name: 'Oyuncu kartını ikinci kez oluşturmaya çalışınca → reddediliyor ve ilk kartı olduğu gibi kalıyor',
    async run(t) {
      const ayse = await ayseCard(t);
      const before = sheet(t, ayse);
      assert.match(await t.fails(ayse, C, 'create'), /Zaten/);
      assert.deepEqual(sheet(t, ayse), before);
    },
  },
  {
    name: 'Kartı olmayan oyuncu alan eklemeye çalışınca → önce kartını oluşturması söyleniyor',
    async run(t) {
      assert.match(await t.fails(t.player('Ayşe'), C, 'addField', { label: 'Güç', type: 'number' }), /oluştur/);
    },
  },
  {
    name: 'GM bir kartı silince → kart gidiyor; oyuncu kendi kartını bile silemiyor',
    async run(t) {
      const ayse = await ayseCard(t), bora = t.player('Bora');
      await t.ok(bora, C, 'create');
      await t.fails(ayse, C, 'removeSheet', { sheet: ayse.id });
      await t.ok(t.gm, C, 'removeSheet', { sheet: bora.id });
      assert.equal(t.get(C, 'sheets', bora.id), undefined);
      assert.ok(t.get(C, 'sheets', ayse.id));
    },
  },
  {
    name: '30\'dan fazla atış yapılınca → sadece son 30 atış saklanıyor',
    async run(t) {
      const ayse = await ayseCard(t);
      for (let i = 0; i < 35; i++) await t.ok(ayse, C, 'roll', { field: field(t, ayse, 'Çeviklik').id });
      const rolls = t.list(C, 'rolls');
      assert.equal(rolls.length, 30);
      assert.equal(Math.min(...rolls.map(r => r.data.n)), 6);
    },
  },
] satisfies Scenario[];

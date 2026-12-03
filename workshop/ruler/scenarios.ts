import assert from 'node:assert/strict';
import type { FakeTable, Scenario } from '../../src/agent/fake.ts';
import type { Line } from './rules.ts';

const R = 'ruler';
const line = (t: FakeTable, id: string) => t.get(R, 'lines', id) as Line | undefined;
/** A 1000×800 map with a 50 px grid: square (c, r) has its centre at (c*50+25, r*50+25). */
async function mapWithGrid(t: FakeTable) {
  await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(1000, 800) });
  await t.ok(t.gm, 'map', 'setGrid', { size: 50 });
}
const sq = (c: number) => c * 50 + 25;

export default [
  {
    name: 'Oyuncu cetveli 4 kare sağa sürükleyince → çizgi 4 kare ve 6 metre yazıyor, GM de diğer oyuncu da çizgiyi görüyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      await mapWithGrid(t);
      await t.ok(ayse, R, 'measure', { x1: sq(2) + 10, y1: sq(3) - 8, x2: sq(6) - 12, y2: sq(3) + 5 });
      const l = line(t, ayse.id)!;
      assert.deepEqual([l.x1, l.y1, l.x2, l.y2], [sq(2), sq(3), sq(6), sq(3)], 'uçlar karelerin ortasına oturmalı');
      assert.equal(l.squares, 4);
      assert.equal(l.meters, 6);
      for (const u of [t.gm, ayse, bora]) assert.ok(t.sees(u, R, 'lines', ayse.id));
    },
  },
  {
    name: 'Cetvel 3 kare sağa 2 kare aşağı çapraz çekilince → 3 kare (çapraz adım bir kare sayılır) ve 4,5 metre yazıyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await mapWithGrid(t);
      await t.ok(ayse, R, 'measure', { x1: sq(10), y1: sq(4), x2: sq(13), y2: sq(6) });
      assert.equal(line(t, ayse.id)!.squares, 3);
      assert.equal(line(t, ayse.id)!.meters, 4.5);
    },
  },
  {
    name: 'Oyuncu cetveli bırakınca → çizgisi herkesten kayboluyor; iki kez bırakmak da hata vermiyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      await mapWithGrid(t);
      await t.ok(ayse, R, 'measure', { x1: sq(1), y1: sq(1), x2: sq(5), y2: sq(1) });
      await t.ok(ayse, R, 'clear', {});
      assert.equal(line(t, ayse.id), undefined);
      assert.ok(!t.sees(bora, R, 'lines', ayse.id));
      await t.ok(ayse, R, 'clear', {});
      assert.equal(t.list(R, 'lines').length, 0);
    },
  },
  {
    name: 'Sürüklerken çizgi uzayınca → oyuncunun tek çizgisi güncelleniyor; iki oyuncu aynı anda ölçünce iki ayrı çizgi görünüyor, biri bırakınca diğeri kalıyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      await mapWithGrid(t);
      await t.ok(ayse, R, 'measure', { x1: sq(2), y1: sq(2), x2: sq(3), y2: sq(2) });
      await t.ok(ayse, R, 'measure', { x1: sq(2), y1: sq(2), x2: sq(8), y2: sq(5) });
      await t.ok(ayse, R, 'measure', { x1: sq(2), y1: sq(2), x2: sq(8), y2: sq(5) }); // aynı yer
      await t.ok(bora, R, 'measure', { x1: sq(12), y1: sq(10), x2: sq(12), y2: sq(14) });
      await t.ok(t.gm, R, 'measure', { x1: sq(15), y1: sq(3), x2: sq(18), y2: sq(7) });
      assert.equal(t.list(R, 'lines').length, 3);
      assert.equal(line(t, ayse.id)!.squares, 6);
      assert.equal(line(t, bora.id)!.squares, 4);
      await t.ok(t.gm, R, 'clear', {});
      assert.deepEqual(t.list(R, 'lines').map(l => l.id).sort(), [ayse.id, bora.id]);
    },
  },
  {
    name: 'GM bir kareyi 2 metre yapınca → yeni ölçümler metreyi ona göre yazıyor; oyuncu bunu değiştiremiyor; 0, eksi ya da yazı reddediliyor, "1,5" gibi virgüllü sayı kabul ediliyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await mapWithGrid(t);
      await t.ok(t.gm, R, 'setScale', { meters: 2 });
      await t.ok(ayse, R, 'measure', { x1: sq(0), y1: sq(0), x2: sq(5), y2: sq(0) });
      assert.equal(line(t, ayse.id)!.meters, 10);
      assert.match(await t.fails(ayse, R, 'setScale', { meters: 3 }), /GM/);
      for (const bad of [0, -1, 'çok', '', null, 1e6]) await t.fails(t.gm, R, 'setScale', { meters: bad });
      assert.equal((t.get(R, 'settings', 'scale') as { meters: number }).meters, 2);
      await t.ok(t.gm, R, 'setScale', { meters: '1,5' });
      assert.equal((t.get(R, 'settings', 'scale') as { meters: number }).meters, 1.5);
      await t.ok(ayse, R, 'measure', { x1: sq(0), y1: sq(0), x2: sq(5), y2: sq(1) });
      assert.equal(line(t, ayse.id)!.meters, 7.5);
    },
  },
  {
    name: 'Sis açıkken GM sisli alanda ölçünce → oyuncular çizgiyi hiç almıyor; açık alanda ölçünce görüyor; oyuncunun sise uzanan çizgisini kendisi görüyor, diğer oyuncu görmüyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      await mapWithGrid(t);
      await t.ok(t.gm, 'fog', 'enable', { on: true });
      await t.ok(t.gm, 'fog', 'reveal', { x: 0, y: 0, w: 500, h: 800 });
      // GM: from the open half into the fog.
      await t.ok(t.gm, R, 'measure', { x1: sq(3), y1: sq(3), x2: sq(15), y2: sq(8) });
      assert.ok(!t.sees(ayse, R, 'lines', 'gm'));
      assert.ok(!JSON.stringify(t.view(ayse)).includes('"x2"'), 'sisteki ölçümün hiçbir izi oyuncuya gitmemeli');
      await t.ok(t.gm, R, 'clear', {});
      await t.ok(t.gm, R, 'measure', { x1: sq(1), y1: sq(12), x2: sq(8), y2: sq(14) });
      assert.ok(t.sees(ayse, R, 'lines', 'gm'));
      // Ayşe measures into the fog.
      await t.ok(ayse, R, 'measure', { x1: sq(4), y1: sq(4), x2: sq(12), y2: sq(4) });
      assert.ok(t.sees(ayse, R, 'lines', ayse.id));
      assert.ok(!t.sees(bora, R, 'lines', ayse.id));
    },
  },
  {
    name: 'Eksik ya da geçersiz noktalarla ölçülmeye çalışılınca → hata veriliyor, hiçbir çizgi çıkmıyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await mapWithGrid(t);
      for (const bad of [{}, { x1: 10, y1: 10 }, { x1: 'a', y1: 10, x2: 20, y2: 20 }, { x1: 10, y1: 10, x2: 1e9, y2: 20 }, null])
        await t.fails(ayse, R, 'measure', bad);
      assert.equal(t.list(R, 'lines').length, 0);
    },
  },
  {
    name: 'GM "Tüm ölçümleri sil" deyince → telefonu kapanıp ortada kalan çizgiler de siliniyor; oyuncu bunu yapamıyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      await mapWithGrid(t);
      await t.ok(ayse, R, 'measure', { x1: sq(1), y1: sq(1), x2: sq(4), y2: sq(1) });
      await t.ok(bora, R, 'measure', { x1: sq(1), y1: sq(3), x2: sq(4), y2: sq(3) });
      await t.fails(ayse, R, 'clearAll', {});
      assert.equal(t.list(R, 'lines').length, 2);
      await t.ok(t.gm, R, 'clearAll', {});
      assert.equal(t.list(R, 'lines').length, 0);
    },
  },
  {
    name: 'Haritada ızgara yokken ölçülünce → bir kare 50 piksel sayılıyor ve bir kare 1,5 metre',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(ayse, R, 'measure', { x1: 10, y1: 10, x2: 210, y2: 10 });
      assert.equal(line(t, ayse.id)!.squares, 4);
      assert.equal(line(t, ayse.id)!.meters, 6);
    },
  },
  {
    name: 'GM çapraz kuralını "Çapraz sırayla 1-2 kare" yapınca → 3 kare sağa 2 kare aşağı 4 kare (6 metre), 4 kare çapraz 6 kare sayılıyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await mapWithGrid(t);
      await t.ok(t.gm, R, 'setDiagonal', { rule: 'alt' });
      await t.ok(ayse, R, 'measure', { x1: sq(4), y1: sq(4), x2: sq(8), y2: sq(8) });
      assert.equal(line(t, ayse.id)!.squares, 6);
      await t.ok(ayse, R, 'measure', { x1: sq(10), y1: sq(4), x2: sq(13), y2: sq(6) });
      assert.equal(line(t, ayse.id)!.squares, 4);
      assert.equal(line(t, ayse.id)!.meters, 6);
    },
  },
  {
    name: 'GM çapraz kuralını "Gerçek uzaklık" yapınca → 3 kare sağa 2 kare aşağı 3,6 kare (5,4 metre), 3 sağa 4 aşağı tam 5 kare sayılıyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await mapWithGrid(t);
      await t.ok(t.gm, R, 'setDiagonal', { rule: 'real' });
      await t.ok(ayse, R, 'measure', { x1: sq(1), y1: sq(1), x2: sq(4), y2: sq(5) });
      assert.equal(line(t, ayse.id)!.squares, 5);
      await t.ok(ayse, R, 'measure', { x1: sq(10), y1: sq(4), x2: sq(13), y2: sq(6) });
      assert.equal(line(t, ayse.id)!.squares, 3.6);
      assert.equal(line(t, ayse.id)!.meters, 5.4);
    },
  },
  {
    name: 'Oyuncu çapraz kuralını değiştirmeye çalışınca → reddediliyor; olmayan bir kural GM\'den de reddediliyor; GM "Çapraz = 1 kare"ye dönünce yine 3 kare sayılıyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await mapWithGrid(t);
      assert.match(await t.fails(ayse, R, 'setDiagonal', { rule: 'alt' }), /GM/);
      assert.equal(t.get(R, 'settings', 'diagonal'), undefined);
      for (const bad of ['yok', '', null, 'toString']) await t.fails(t.gm, R, 'setDiagonal', { rule: bad });
      await t.ok(t.gm, R, 'setDiagonal', { rule: 'alt' });
      await t.ok(t.gm, R, 'setDiagonal', { rule: 'one' });
      await t.ok(ayse, R, 'measure', { x1: sq(10), y1: sq(4), x2: sq(13), y2: sq(6) });
      assert.equal(line(t, ayse.id)!.squares, 3);
    },
  },
  {
    name: 'Izgara haritanın içinden başlıyorken ölçülünce → çizgi haritanın karelerinin ortasına oturuyor, kareler doğru sayılıyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(1000, 800) });
      await t.ok(t.gm, 'map', 'setGrid', { size: 50, x: 20, y: 10 });
      // Squares start at 20, 70, 120…; points just inside the square 20–70 and the one 170–220.
      await t.ok(ayse, R, 'measure', { x1: 22, y1: 12, x2: 218, y2: 12 });
      const l = line(t, ayse.id)!;
      assert.equal(l.x1, 45, 'ilk karenin ortası');
      assert.equal(l.x2, 195, 'son karenin ortası');
      assert.equal(l.squares, 3);
    },
  },
] satisfies Scenario[];

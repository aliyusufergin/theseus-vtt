import assert from 'node:assert/strict';
import type { FakeTable, Scenario } from '../../src/agent/fake.ts';

const S = 'spell-areas';
const circles = (t: FakeTable) => t.list(S, 'circles');
const byLabel = (t: FakeTable, label: string) => circles(t).find(c => c.data.label === label)!;
/** A 1000×800 map with a 50 px grid. */
async function mapWithGrid(t: FakeTable) {
  await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(1000, 800) });
  await t.ok(t.gm, 'map', 'setGrid', { size: 50 });
}

export default [
  {
    name: 'Oyuncu haritada bir noktaya 4 kare yarıçaplı daire çizince → daire orada 4 kare (200 piksel) büyüklükte duruyor, GM de diğer oyuncu da görüyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      await mapWithGrid(t);
      await t.ok(ayse, S, 'add', { x: 300, y: 400, squares: 4, label: 'Ateş Topu', color: '#ef4444' });
      const c = byLabel(t, 'Ateş Topu');
      assert.deepEqual([c.data.x, c.data.y, c.data.r, c.data.squares, c.data.owner], [300, 400, 200, 4, ayse.id]);
      assert.ok(t.sees(t.gm, S, 'circles', c.id));
      assert.ok(t.sees(bora, S, 'circles', c.id));
      assert.ok(t.sees(ayse, S, 'circles', c.id));
    },
  },
  {
    name: 'GM gizli bir daire çizince → oyuncular onu hiç almıyor, silmeye çalışınca olmayan daireyle aynı hatayı alıyor; GM\'in açık dairesini ise görüyorlar',
    async run(t) {
      const ayse = t.player('Ayşe');
      await mapWithGrid(t);
      await t.ok(t.gm, S, 'add', { x: 700, y: 300, squares: 3, label: 'Tuzak', hidden: true });
      await t.ok(t.gm, S, 'add', { x: 250, y: 250, squares: 2, label: 'Sis Bulutu', color: '#64748b' });
      const trap = byLabel(t, 'Tuzak'), cloud = byLabel(t, 'Sis Bulutu');
      assert.ok(t.sees(t.gm, S, 'circles', trap.id));
      assert.ok(!t.sees(ayse, S, 'circles', trap.id));
      assert.ok(!JSON.stringify(t.view(ayse)).includes('Tuzak'), 'gizli dairenin hiçbir izi oyuncuya gitmemeli');
      assert.ok(t.sees(ayse, S, 'circles', cloud.id));
      const hiddenErr = await t.fails(ayse, S, 'remove', { id: trap.id });
      const missingErr = await t.fails(ayse, S, 'remove', { id: 'yok-boyle-bir-sey' });
      assert.equal(hiddenErr, missingErr);
      assert.ok(t.get(S, 'circles', trap.id), 'gizli daire yerinde kalmalı');
    },
  },
  {
    name: 'GM açık bir daireyi sonradan gizleyince → oyuncular artık görmüyor; geri gösterince yine görüyorlar; oyuncu gizleyemiyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await mapWithGrid(t);
      await t.ok(t.gm, S, 'add', { x: 500, y: 400, squares: 5, label: 'Karanlık' });
      const c = byLabel(t, 'Karanlık');
      await t.fails(ayse, S, 'setHidden', { id: c.id, hidden: true });
      assert.ok(t.sees(ayse, S, 'circles', c.id));
      await t.ok(t.gm, S, 'setHidden', { id: c.id, hidden: true });
      assert.ok(!t.sees(ayse, S, 'circles', c.id));
      await t.ok(t.gm, S, 'setHidden', { id: c.id, hidden: false });
      assert.ok(t.sees(ayse, S, 'circles', c.id));
    },
  },
  {
    name: 'Oyuncu "gizli" diye daire göndermeye kalkınca → daire yine herkese açık çiziliyor (gizlemek sadece GM\'in)',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      await mapWithGrid(t);
      await t.ok(ayse, S, 'add', { x: 600, y: 500, squares: 2, label: 'Kutsal Alan', hidden: true, color: '#22c55e' });
      const c = byLabel(t, 'Kutsal Alan');
      assert.equal(c.data.hidden, false);
      assert.ok(t.sees(bora, S, 'circles', c.id));
    },
  },
  {
    name: 'Bora, Ayşe\'nin dairesini silmeye çalışınca → reddediliyor; Ayşe kendi dairesini, GM de Bora\'nınkini silebiliyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      await mapWithGrid(t);
      await t.ok(ayse, S, 'add', { x: 200, y: 200, squares: 3, label: 'A' });
      await t.ok(bora, S, 'add', { x: 800, y: 600, squares: 3, label: 'B' });
      await t.ok(bora, S, 'add', { x: 500, y: 300, squares: 1, label: 'Kalan' });
      const a = byLabel(t, 'A'), b = byLabel(t, 'B');
      await t.fails(bora, S, 'remove', { id: a.id });
      assert.ok(t.get(S, 'circles', a.id));
      await t.ok(ayse, S, 'remove', { id: a.id });
      assert.equal(t.get(S, 'circles', a.id), undefined);
      await t.ok(t.gm, S, 'remove', { id: b.id });
      assert.equal(t.get(S, 'circles', b.id), undefined);
      await t.fails(t.gm, S, 'remove', { id: b.id }); // ikinci kez: zaten yok
      assert.deepEqual(circles(t).map(c => c.data.label), ['Kalan']);
    },
  },
  {
    name: 'Yarıçap 0, eksi, boş ya da yer seçilmeden daire çizilmeye çalışılınca → hata veriliyor, hiçbir şey çizilmiyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await mapWithGrid(t);
      for (const bad of [
        { x: 100, y: 100, squares: 0 }, { x: 100, y: 100, squares: -3 }, { x: 100, y: 100 },
        { x: 100, y: 100, squares: 'çok' }, { squares: 3 }, { x: 'a', y: 100, squares: 3 }, { x: 100, y: 100, squares: 1e9 },
      ]) await t.fails(ayse, S, 'add', bad);
      assert.equal(circles(t).length, 0);
    },
  },
  {
    name: 'Haritada ızgara yokken daire çizilince → bir kare 50 piksel sayılıyor',
    async run(t) {
      await t.ok(t.gm, S, 'add', { x: 100, y: 100, squares: 2, label: 'Izgarasız' });
      assert.equal(byLabel(t, 'Izgarasız').data.r, 100);
    },
  },
  {
    name: 'Sis açıkken → oyuncu sisin içine çizdiği kendi dairesini görüyor ama GM\'in sisteki dairesini görmüyor; açık alandakini görüyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await mapWithGrid(t);
      await t.ok(t.gm, 'fog', 'enable', { on: true });
      await t.ok(t.gm, 'fog', 'reveal', { x: 0, y: 0, w: 500, h: 800 });
      await t.ok(ayse, S, 'add', { x: 800, y: 400, squares: 2, label: 'Ayşe siste' });
      await t.ok(t.gm, S, 'add', { x: 750, y: 200, squares: 2, label: 'GM siste' });
      await t.ok(t.gm, S, 'add', { x: 250, y: 400, squares: 3, label: 'GM açıkta' });
      assert.ok(t.sees(ayse, S, 'circles', byLabel(t, 'Ayşe siste').id));
      assert.ok(!t.sees(ayse, S, 'circles', byLabel(t, 'GM siste').id));
      assert.ok(t.sees(ayse, S, 'circles', byLabel(t, 'GM açıkta').id));
    },
  },
  {
    name: 'Bir oyuncu 50 daire çizdikten sonra bir tane daha çizmeye çalışınca → reddediliyor; birini silince yine çizebiliyor, GM\'e sınır yok',
    async run(t) {
      const ayse = t.player('Ayşe');
      for (let i = 0; i < 50; i++) await t.ok(ayse, S, 'add', { x: 10 * i, y: 10, squares: 1, label: 'D' + i });
      assert.match(await t.fails(ayse, S, 'add', { x: 5, y: 5, squares: 1 }), /En çok 50/);
      await t.ok(ayse, S, 'remove', { id: byLabel(t, 'D0').id });
      await t.ok(ayse, S, 'add', { x: 5, y: 5, squares: 1, label: 'yeni' });
      for (let i = 0; i < 51; i++) await t.ok(t.gm, S, 'add', { x: 10 * i, y: 50, squares: 1 });
    },
  },
  {
    name: 'GM başka bir sahneyi hazırlarken daire çizince → oyuncular onu almıyor; sahne gösterilince görüyorlar, eski sahnenin dairesini görmüyorlar',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(600, 600) });
      await t.ok(t.gm, S, 'add', { x: 100, y: 100, squares: 1, label: 'Eski' });
      await t.ok(t.gm, 'map', 'addScene', { name: 'Orman' });
      await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(600, 600, '#14532d') });
      await t.ok(t.gm, S, 'add', { x: 200, y: 200, squares: 2, label: 'Tuzak' });
      assert.ok(!JSON.stringify(t.view(ayse)).includes('Tuzak'));
      assert.ok(t.sees(ayse, S, 'circles', byLabel(t, 'Eski').id));
      const forest = t.list('map', 'scenes').find(r => r.data.name === 'Orman')!.id;
      await t.ok(t.gm, 'map', 'goLive', { id: forest });
      assert.ok(t.sees(ayse, S, 'circles', byLabel(t, 'Tuzak').id));
      assert.ok(!t.sees(ayse, S, 'circles', byLabel(t, 'Eski').id));
    },
  },
] satisfies Scenario[];

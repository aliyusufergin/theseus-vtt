import assert from 'node:assert/strict';
import type { FakeTable, Scenario } from '../../src/agent/fake.ts';

const sceneId = (t: FakeTable, name: string) => t.list('map', 'scenes').find(r => r.data.name === name)!.id;
const tokenId = (t: FakeTable, name: string) => t.list('tokens', 'tokens').find(r => r.data.name === name)!.id;
const tilesOf = (t: FakeTable, user: Parameters<FakeTable['view']>[0]) => Object.values((t.view(user).map?.tiles ?? {}) as Record<string, { scene?: string }>);

/** A table with a map, a token and some revealed fog, then a second scene "Orman" being prepared. */
async function twoScenes(t: FakeTable) {
  await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(1000, 1000) });
  await t.ok(t.gm, 'fog', 'enable', { on: true });
  await t.ok(t.gm, 'fog', 'reveal', { x: 0, y: 0, w: 400, h: 400 });
  await t.ok(t.gm, 'tokens', 'add', { name: 'Goblin', x: 100, y: 100 });
  await t.ok(t.gm, 'map', 'addScene', { name: 'Orman' });
  await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(800, 600, '#14532d') });
  await t.ok(t.gm, 'tokens', 'add', { name: 'Kurt', x: 500, y: 300 });
  await t.ok(t.gm, 'fog', 'reveal', { x: 400, y: 200, w: 200, h: 200 });
}

export default [
  {
    name: 'GM yeni bir sahne hazırlarken → oyuncu o sahnenin ne adını, ne haritasını, ne tokenlarını alıyor; eski sahneyi görmeye devam ediyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await twoScenes(t);
      const view = JSON.stringify(t.view(ayse));
      assert.ok(!view.includes('Orman') && !view.includes('Kurt'), 'hazırlanan sahneden hiçbir şey gitmemeli');
      const first = sceneId(t, 'Sahne 1');
      const forest = sceneId(t, 'Orman');
      assert.ok(!tilesOf(t, ayse).some(x => x.scene === forest), 'hazırlanan sahnenin harita parçaları gitmemeli');
      assert.ok(Object.keys(t.view(ayse).fog?.fogtiles ?? {}).length > 0, 'açık sahnenin sisli kenarları gidiyor');
      assert.ok(first);
      assert.ok(t.sees(ayse, 'tokens', 'tokens', tokenId(t, 'Goblin')));
      assert.equal(t.get('map', 'scene', 'current').name, 'Sahne 1');
    },
  },
  {
    name: '"Oyunculara göster" denince → oyuncular yalnız yeni sahneyi, onun tokenlarını ve GM\'in orada açtığı sisi görüyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await twoScenes(t);
      await t.ok(t.gm, 'map', 'goLive', { id: sceneId(t, 'Orman') });
      const forest = sceneId(t, 'Orman');
      const first = sceneId(t, 'Sahne 1');
      assert.ok(!tilesOf(t, ayse).some(x => x.scene === first), 'eski sahnenin harita parçaları gitmeli');
      const masked = Object.values((t.view(ayse).fog?.fogtiles ?? {}) as Record<string, { left: number }>);
      assert.ok(masked.length > 0, 'Orman\'ın açılan yeri sisli kenarlarıyla geliyor');
      assert.ok(t.sees(ayse, 'tokens', 'tokens', tokenId(t, 'Kurt')), 'Kurt sisin açıldığı yerde');
      assert.ok(!t.sees(ayse, 'tokens', 'tokens', tokenId(t, 'Goblin')), 'eski sahnenin tokenı gitmeli');
      assert.ok(!JSON.stringify(t.view(ayse)).includes('Goblin'));
      assert.ok(t.get('fog', 'fog', 'state').on, 'Orman\'ın sisi açık');
    },
  },
  {
    name: 'İlk sahneye geri dönülünce → tokenlar bıraktığı yerde ve aynı kimlikle, açılan sis açık, gizli token gizli',
    async run(t) {
      const ayse = t.player('Ayşe');
      await twoScenes(t);
      await t.ok(t.gm, 'tokens', 'add', { name: 'Ejderha', x: 150, y: 150, hidden: true });
      const goblin = tokenId(t, 'Goblin');
      await t.ok(t.gm, 'map', 'goLive', { id: sceneId(t, 'Orman') });
      await t.ok(t.gm, 'map', 'goLive', { id: sceneId(t, 'Sahne 1') });
      assert.equal(t.get('tokens', 'tokens', goblin).x, 100, 'token silinip yeniden yaratılmadı');
      assert.ok(t.sees(ayse, 'tokens', 'tokens', goblin), 'açılan yerdeki token yine görünüyor');
      assert.ok(!JSON.stringify(t.view(ayse)).includes('Ejderha'), 'gizli token gizli kalıyor');
      assert.ok(!t.sees(ayse, 'tokens', 'tokens', tokenId(t, 'Kurt')));
      await t.ok(t.gm, 'map', 'goLive', { id: sceneId(t, 'Orman') });
      assert.ok(t.sees(ayse, 'tokens', 'tokens', tokenId(t, 'Kurt')), 'Orman\'da açılan sis de korunuyor');
    },
  },
  {
    name: 'GM hazırladığı sahneye yeni harita yükleyince → oyuncuların haritası değişmiyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(600, 600) });
      const before = JSON.stringify(t.view(ayse).map);
      await t.ok(t.gm, 'map', 'addScene', { name: 'Zindan' });
      await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(700, 700, '#333333') });
      await t.ok(t.gm, 'map', 'setGrid', { size: 70 });
      assert.equal(JSON.stringify(t.view(ayse).map), before);
    },
  },
  {
    name: 'Oyuncunun tokenı eski sahnede kalınca → GM "Oyuncuların tokenlarını buraya getir" deyince yeni sahnede, oyuncu görüyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(600, 600) });
      await t.ok(ayse, 'tokens', 'add', { name: 'Elf', x: 100, y: 100 });
      await t.ok(t.gm, 'map', 'addScene', { name: 'Han' });
      await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(600, 600, '#7c2d12') });
      await t.ok(t.gm, 'map', 'goLive', { id: sceneId(t, 'Han') });
      const elf = tokenId(t, 'Elf');
      assert.ok(!t.sees(ayse, 'tokens', 'tokens', elf), 'token eski sahnede kaldı');
      await t.ok(t.gm, 'tokens', 'bringPlayers', { x: 300, y: 300 });
      assert.ok(t.sees(ayse, 'tokens', 'tokens', elf));
      assert.equal(t.get('tokens', 'tokens', elf).scene, sceneId(t, 'Han'));
      await t.ok(ayse, 'tokens', 'move', { id: elf, x: 320, y: 320 });
    },
  },
  {
    name: 'Oyuncu sahne eklemeye, bakmaya, göstermeye, adını değiştirmeye ya da silmeye kalkınca → "Bunu sadece GM yapabilir", sahne var olsa da olmasa da',
    async run(t) {
      const ayse = t.player('Ayşe');
      await twoScenes(t);
      const forest = sceneId(t, 'Orman');
      for (const id of [forest, 'yok']) {
        for (const [cmd, args] of [['view', { id }], ['goLive', { id }], ['renameScene', { id, name: 'X' }], ['removeScene', { id }]] as const)
          assert.equal(await t.fails(ayse, 'map', cmd, args), 'Bunu sadece GM yapabilir');
      }
      assert.equal(await t.fails(ayse, 'map', 'addScene', { name: 'Benim' }), 'Bunu sadece GM yapabilir');
      assert.equal(await t.fails(ayse, 'tokens', 'bring', { id: tokenId(t, 'Kurt'), x: 0, y: 0 }), 'Bunu sadece GM yapabilir');
      assert.equal(await t.fails(ayse, 'tokens', 'move', { id: tokenId(t, 'Kurt'), x: 0, y: 0 }), 'Token yok', 'başka sahnedeki token yokmuş gibi');
    },
  },
  {
    name: 'Oyuncuların gördüğü sahne silinmek istenince → reddediliyor; başka bir sahne silinince haritası, tokenları ve sisi de gidiyor',
    async run(t) {
      await twoScenes(t);
      const first = sceneId(t, 'Sahne 1'), forest = sceneId(t, 'Orman');
      assert.match(await t.fails(t.gm, 'map', 'removeScene', { id: first }), /silinemez/);
      await t.ok(t.gm, 'map', 'removeScene', { id: forest });
      assert.ok(!t.list('map', 'tiles').some(x => x.data.scene === forest));
      assert.ok(!t.list('tokens', 'tokens').some(x => x.data.name === 'Kurt'));
      assert.ok(!t.list('fog', 'prep').length);
      assert.equal(t.list('map', 'scenes').length, 1);
    },
  },
  {
    name: 'Aynı adla ikinci sahne ya da ad boş bırakılınca → aynı ad reddediliyor, boş ada "Sahne 2" veriliyor',
    async run(t) {
      await t.ok(t.gm, 'map', 'addScene', { name: 'Mağara' });
      assert.equal(await t.fails(t.gm, 'map', 'addScene', { name: 'mağara' }), 'Bu adda bir sahne var');
      await t.ok(t.gm, 'map', 'addScene', {});
      assert.deepEqual(t.list('map', 'scenes').map(s => s.data.name).sort(), ['Mağara', 'Sahne 2']);
      assert.equal(await t.fails(t.gm, 'map', 'renameScene', { id: sceneId(t, 'Sahne 2'), name: '  ' }), 'Sahneye bir ad ver');
      assert.equal(t.get('map', 'scene', 'current').name, 'Mağara', 'ilk sahne hemen açık');
    },
  },
  {
    name: 'Sissiz bir sahneden sisli bir sahneye geçip geri dönülünce → ilk sahne yine sissiz, oyuncu haritayı görüyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(600, 600) });
      await t.ok(t.gm, 'map', 'addScene', { name: 'Zindan' });
      await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(600, 600, '#333333') });
      await t.ok(t.gm, 'fog', 'enable', { on: true });
      assert.ok(tilesOf(t, ayse).length > 0, 'açık sahne sis açılınca da görünüyor');
      await t.ok(t.gm, 'map', 'goLive', { id: sceneId(t, 'Zindan') });
      assert.equal(tilesOf(t, ayse).length, 0, 'Zindan sisli');
      await t.ok(t.gm, 'map', 'view', { id: sceneId(t, 'Sahne 1') });
      await t.ok(t.gm, 'map', 'goLive', { id: sceneId(t, 'Sahne 1') });
      assert.ok(tilesOf(t, ayse).length > 0, 'ilk sahne sissiz kaldı');
    },
  },
  {
    name: 'GM ızgarayı haritanın kendi ızgarasına hizalayıp çizgileri kapatınca → kare boyutu ve başlangıcı kaydediliyor, oyuncu da aynısını alıyor; oyuncu ızgarayı değiştiremiyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(1000, 800) });
      await t.ok(t.gm, 'map', 'setGrid', { size: 70.456, x: 171.5, y: -20 });
      const s = t.get('map', 'scene', 'current');
      assert.equal(s.grid, 70.46);
      assert.equal(s.gridX, 30.58, 'başlangıç bir kare içine indiriliyor');
      assert.equal(s.gridY, 50.46);
      await t.ok(t.gm, 'map', 'setGrid', { show: false });
      assert.equal(t.get('map', 'scene', 'current').gridHidden, true);
      assert.equal(t.get('map', 'scene', 'current').gridX, 30.58, 'yalnız çizgiler değişti');
      assert.equal((t.view(ayse).map?.scene as any).current.gridX, 30.58);
      assert.equal(await t.fails(ayse, 'map', 'setGrid', { size: 50 }), 'Bunu sadece GM yapabilir');
      assert.equal(await t.fails(t.gm, 'map', 'setGrid', { size: 5 }), 'Izgara 10–1000 piksel ya da 0 (kapalı)');
    },
  },
  {
    name: 'Izgara haritanın içinden başlıyorken sis açılınca → sis kareleri haritanın karelerine oturuyor: açılan karedeki token görünüyor, yanındaki karedeki görünmüyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(700, 700) });
      await t.ok(t.gm, 'map', 'setGrid', { size: 100, x: 30, y: 30 });
      await t.ok(t.gm, 'fog', 'enable', { on: true });
      await t.ok(t.gm, 'tokens', 'add', { name: 'İçeride', x: 125, y: 125, size: 40 });
      await t.ok(t.gm, 'tokens', 'add', { name: 'Yanda', x: 140, y: 240, size: 40 });
      await t.ok(t.gm, 'fog', 'reveal', { x: 140, y: 140, w: 2, h: 2 }); // one point inside the square 130–230
      // The square is 130–230: a point at 125 lies in the one before it, which stays fogged.
      assert.ok(!t.sees(ayse, 'tokens', 'tokens', tokenId(t, 'İçeride')));
      await t.ok(t.gm, 'tokens', 'move', { id: tokenId(t, 'İçeride'), x: 170, y: 170 });
      assert.ok(t.sees(ayse, 'tokens', 'tokens', tokenId(t, 'İçeride')), 'açılan karenin içinde');
      assert.ok(!t.sees(ayse, 'tokens', 'tokens', tokenId(t, 'Yanda')), 'bir alttaki kare kapalı');
    },
  },
  {
    name: 'Sis açıldıktan sonra ızgara değiştirilince → açılan yer açık kalıyor, sisin altında kalan hiçbir yer açılmıyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(800, 800) });
      await t.ok(t.gm, 'map', 'setGrid', { size: 100 });
      await t.ok(t.gm, 'fog', 'enable', { on: true });
      await t.ok(t.gm, 'fog', 'reveal', { x: 0, y: 0, w: 400, h: 400 });
      await t.ok(t.gm, 'tokens', 'add', { name: 'Açıkta', x: 200, y: 200, size: 10 });
      await t.ok(t.gm, 'tokens', 'add', { name: 'Kıyıda', x: 420, y: 200, size: 10 });
      await t.ok(t.gm, 'map', 'setGrid', { size: 50, x: 25, y: 25 });
      assert.equal(t.get('fog', 'fog', 'state').cell, 50, 'sisin kareleri yeni ızgarayı izliyor');
      assert.ok(t.sees(ayse, 'tokens', 'tokens', tokenId(t, 'Açıkta')));
      assert.ok(!t.sees(ayse, 'tokens', 'tokens', tokenId(t, 'Kıyıda')), 'eskiden sisli yer açılmadı');
      await t.ok(t.gm, 'map', 'setGrid', { size: 100, x: 50, y: 0 });
      assert.ok(!t.sees(ayse, 'tokens', 'tokens', tokenId(t, 'Kıyıda')), 'yarım kare kayınca da açılmadı');
    },
  },
] satisfies Scenario[];

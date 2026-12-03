import assert from 'node:assert/strict';
import type { FakeTable, Scenario } from '../../src/agent/fake.ts';

const idOf = (t: FakeTable, name: string) => {
  const s = t.list('scenes', 'scenes').find(r => r.data.name === name);
  assert.ok(s, `"${name}" sahnesi yok`);
  return s.id;
};
const tokenId = (t: FakeTable, name: string) => t.list('tokens', 'tokens').find(r => r.data.name === name)?.id;
/** Everything of the map, tokens and fog a player receives. */
const board = (t: FakeTable, u: ReturnType<FakeTable['player']>) => { const v = t.view(u); return { map: v.map ?? {}, tokens: v.tokens ?? {}, fog: v.fog ?? {} }; };
const nothing = (t: FakeTable, u: ReturnType<FakeTable['player']>) => {
  const b = board(t, u);
  return !Object.values(b).some(colls => Object.values(colls).some(recs => Object.keys(recs as object).length));
};

/** Two prepared scenes: Mağara (a goblin, a hidden dragon, a revealed corner) and Orman (another map, a wolf). */
async function prepareTwo(t: FakeTable) {
  await t.ok(t.gm, 'scenes', 'add', { name: 'Mağara' });
  await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(1000, 1000, '#444444') });
  await t.ok(t.gm, 'map', 'setGrid', { size: 50 });
  await t.ok(t.gm, 'tokens', 'add', { name: 'Goblin', x: 100, y: 100 });
  await t.ok(t.gm, 'tokens', 'add', { name: 'Ejderha', x: 150, y: 150, hidden: true });
  await t.ok(t.gm, 'fog', 'enable', { on: true });
  await t.ok(t.gm, 'fog', 'reveal', { x: 0, y: 0, w: 400, h: 400 });
  await t.ok(t.gm, 'scenes', 'add', { name: 'Orman' });
  await t.ok(t.gm, 'scenes', 'prepare', { id: idOf(t, 'Orman') });
  const forest = await t.image(1600, 900, '#2f6b2f');
  await t.ok(t.gm, 'map', 'setMap', { asset: forest });
  await t.ok(t.gm, 'map', 'setGrid', { size: 100 });
  await t.ok(t.gm, 'tokens', 'add', { name: 'Kurt', x: 800, y: 450 });
  return { forest };
}

export default [
  {
    name: 'GM iki sahne hazırlarken → oyuncu ne sahnelerin adını ne haritalarını, tokenlarını ya da sisini alıyor; "Geç" deyince yalnız o sahneyi görüyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await prepareTwo(t);
      assert.ok(nothing(t, ayse), 'hazırlık sırasında oyuncuya haritadan, tokenlardan, sisten hiçbir şey gitmemeli');
      const all = JSON.stringify(t.view(ayse));
      assert.ok(!all.includes('Mağara') && !all.includes('Orman'), 'sahne adları oyuncuya gitmemeli');
      assert.deepEqual(t.view(ayse).scenes ?? {}, {}, 'sahne listesinden hiçbir kayıt oyuncuya gitmemeli');
      assert.equal(await t.fails(ayse, 'tokens', 'add', { name: 'Elf', x: 10, y: 10 }), 'GM sahneyi hazırlıyor; biraz bekle');

      await t.ok(t.gm, 'scenes', 'show', { id: idOf(t, 'Mağara') });
      const b = board(t, ayse);
      assert.equal(b.map.scene?.current?.grid, 50, 'oyuncu Mağara\'nın ızgarasını görmeli');
      assert.ok(t.sees(ayse, 'tokens', 'tokens', tokenId(t, 'Goblin')!), 'açılan köşedeki goblin görünmeli');
      assert.ok(!t.sees(ayse, 'tokens', 'tokens', tokenId(t, 'Ejderha')!), 'gizli ejderha gizli kalmalı');
      assert.equal(tokenId(t, 'Kurt'), undefined, 'Orman\'ın kurdu masada olmamalı');
      assert.ok(!JSON.stringify(t.view(ayse)).includes('Orman'), 'Orman\'ın adı hâlâ gitmemeli');
      // Nothing of Orman's map reaches the player: none of its tiles' images.
      const forestTiles = t.list('map', 'scenes_stash').filter(r => r.data.coll === 'tiles').map(r => r.data.data.asset);
      assert.ok(forestTiles.length > 0);
      const seen = JSON.stringify(t.view(ayse));
      assert.ok(forestTiles.every(a => !seen.includes(a)), 'Orman haritasının hiçbir parçası oyuncuya gitmemeli');
      assert.ok(t.list('map', 'scenes_stash').every(r => Array.isArray(r.visibleTo) && r.visibleTo.length === 0), 'saklanan sahne kayıtları yalnız GM\'in');
    },
  },
  {
    name: 'Mağara\'dan Orman\'a geçip geri dönünce → tokenlar bıraktığı yerde, açılan sis açık, gizli token gizli, Orman da bıraktığı gibi',
    async run(t) {
      const ayse = t.player('Ayşe');
      await prepareTwo(t);
      const cave = idOf(t, 'Mağara'), forest = idOf(t, 'Orman');
      await t.ok(t.gm, 'scenes', 'show', { id: cave });
      await t.ok(ayse, 'tokens', 'add', { name: 'Elf', x: 200, y: 200 });
      const elf = tokenId(t, 'Elf')!;
      await t.ok(ayse, 'tokens', 'move', { id: elf, x: 250, y: 300 });
      await t.ok(t.gm, 'tokens', 'move', { id: tokenId(t, 'Goblin')!, x: 120, y: 340 });
      const fogBefore = t.get('fog', 'fog', 'state');
      const tilesBefore = t.list('map', 'tiles').map(r => r.data.asset).sort();

      await t.ok(t.gm, 'scenes', 'show', { id: forest });
      assert.equal(t.get('map', 'scene', 'current').grid, 100);
      assert.ok(t.sees(ayse, 'tokens', 'tokens', tokenId(t, 'Kurt')!), 'Orman\'da sis yok: kurt görünür');
      assert.equal(tokenId(t, 'Elf'), undefined, 'Ayşe\'nin elfi Mağara\'da kaldı');
      assert.equal(t.get('fog', 'fog', 'state'), undefined, 'Orman\'da sis hiç açılmadı');
      await t.ok(t.gm, 'tokens', 'move', { id: tokenId(t, 'Kurt')!, x: 900, y: 500 });

      await t.ok(t.gm, 'scenes', 'show', { id: cave });
      assert.deepEqual(t.get('tokens', 'tokens', elf), { name: 'Elf', color: '#3b82f6', x: 250, y: 300, size: 70, owner: ayse.id, hidden: false });
      assert.deepEqual([t.get('tokens', 'tokens', tokenId(t, 'Goblin')!).x, t.get('tokens', 'tokens', tokenId(t, 'Goblin')!).y], [120, 340]);
      assert.deepEqual(t.get('fog', 'fog', 'state'), fogBefore, 'sis bırakıldığı gibi');
      assert.deepEqual(t.list('map', 'tiles').map(r => r.data.asset).sort(), tilesBefore, 'harita aynı');
      assert.equal(t.get('map', 'scene', 'current').grid, 50);
      assert.ok(t.sees(ayse, 'tokens', 'tokens', elf) && t.sees(ayse, 'tokens', 'tokens', tokenId(t, 'Goblin')!));
      assert.ok(!t.sees(ayse, 'tokens', 'tokens', tokenId(t, 'Ejderha')!), 'gizli ejderha geri dönünce de gizli');
      await t.ok(ayse, 'tokens', 'move', { id: elf, x: 260, y: 300 }); // her şey eskisi gibi çalışıyor

      await t.ok(t.gm, 'scenes', 'show', { id: forest });
      assert.deepEqual([t.get('tokens', 'tokens', tokenId(t, 'Kurt')!).x, t.get('tokens', 'tokens', tokenId(t, 'Kurt')!).y], [900, 500]);
      await t.ok(t.gm, 'scenes', 'show', { id: cave }); // the table left on Mağara, for the look
    },
  },
  {
    name: 'Oyuncu sahne eklemeye, hazırlamaya, geçmeye, adını değiştirmeye ya da silmeye kalkınca → "Bunu sadece GM yapabilir" alıyor, var olan ve olmayan sahne için aynı yanıt',
    async run(t) {
      const ayse = t.player('Ayşe');
      await prepareTwo(t);
      const cave = idOf(t, 'Mağara');
      for (const [cmd, args] of [['add', { name: 'Zindan' }], ['prepare', { id: cave }], ['show', { id: cave }], ['rename', { id: cave, name: 'X' }], ['remove', { id: cave }],
        ['show', { id: 'yok-boyle' }], ['remove', { id: 'yok-boyle' }]] as const)
        assert.equal(await t.fails(ayse, 'scenes', cmd, args), 'Bunu sadece GM yapabilir');
      assert.equal(t.list('scenes', 'scenes').length, 2);
      assert.ok(nothing(t, ayse), 'hâlâ hiçbir şey görmüyor');
    },
  },
  {
    name: 'Masada zaten bir harita varken ilk sahne eklenince → o sahne şu anki masa oluyor, oyuncular görmeye devam ediyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(800, 600) });
      await t.ok(t.gm, 'tokens', 'add', { name: 'Savaşçı', x: 100, y: 100 });
      await t.ok(t.gm, 'scenes', 'add', { name: 'Han' });
      assert.deepEqual(t.get('scenes', 'active', 'current'), { id: idOf(t, 'Han'), shown: true });
      assert.ok(t.sees(ayse, 'tokens', 'tokens', tokenId(t, 'Savaşçı')!));
      assert.ok(t.sees(ayse, 'map', 'scene', 'current'));
      await t.ok(t.gm, 'scenes', 'add', { name: 'Yol' });
      assert.equal(t.get('scenes', 'active', 'current').id, idOf(t, 'Han'), 'yeni sahne eklemek masayı değiştirmez');
      assert.ok(t.sees(ayse, 'tokens', 'tokens', tokenId(t, 'Savaşçı')!));
    },
  },
  {
    name: 'Açık sahne "Hazırla" ile perdelenip sonra "Oyunculara göster" denince → oyuncu arada hiçbir şey görmüyor, sonra her şey aynen geri geliyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(800, 600) });
      await t.ok(t.gm, 'tokens', 'add', { name: 'Savaşçı', x: 100, y: 100 });
      await t.ok(t.gm, 'scenes', 'add', { name: 'Han' });
      const before = t.view(ayse);
      await t.ok(t.gm, 'scenes', 'prepare', { id: idOf(t, 'Han') });
      assert.ok(nothing(t, ayse));
      await t.ok(t.gm, 'tokens', 'add', { name: 'Haydut', x: 300, y: 300 });
      assert.ok(!t.sees(ayse, 'tokens', 'tokens', tokenId(t, 'Haydut')!), 'perde inikken eklenen token görünmemeli');
      await t.ok(t.gm, 'scenes', 'show', { id: idOf(t, 'Han') });
      const after = t.view(ayse);
      assert.deepEqual(after.map, before.map);
      assert.ok(t.sees(ayse, 'tokens', 'tokens', tokenId(t, 'Haydut')!), 'gösterilince yeni token da görünür');
      await t.ok(t.gm, 'scenes', 'show', { id: idOf(t, 'Han') }); // aynı komut iki kez: değişiklik yok
      assert.deepEqual(t.view(ayse), after);
    },
  },
  {
    name: 'Açık sahneyi silmeye, boş ya da aynı adla sahne eklemeye kalkınca → reddediliyor; başka bir sahne silinince onun haritası, tokenları ve sisi de gidiyor',
    async run(t) {
      await prepareTwo(t);
      const cave = idOf(t, 'Mağara'), forest = idOf(t, 'Orman');
      assert.equal(await t.fails(t.gm, 'scenes', 'remove', { id: forest }), 'Açık sahne silinemez; önce başka bir sahneye geç');
      assert.equal(await t.fails(t.gm, 'scenes', 'add', { name: '   ' }), 'Sahne için bir ad gir');
      assert.equal(await t.fails(t.gm, 'scenes', 'add', { name: 'mağara' }), 'Bu adda bir sahne zaten var');
      assert.equal(await t.fails(t.gm, 'scenes', 'rename', { id: forest, name: 'Mağara' }), 'Bu adda bir sahne zaten var');
      assert.equal(await t.fails(t.gm, 'scenes', 'show', { id: 'yok-boyle' }), 'Böyle bir sahne yok');
      assert.ok(t.list('tokens', 'scenes_stash').some(r => r.data.scene === cave));
      await t.ok(t.gm, 'scenes', 'remove', { id: cave });
      for (const ext of ['map', 'tokens', 'fog'])
        assert.ok(!t.list(ext, 'scenes_stash').some(r => r.data.scene === cave), `${ext}: silinen sahnenin kayıtları kalmamalı`);
      await t.ok(t.gm, 'scenes', 'rename', { id: forest, name: 'Kara Orman' });
      await t.ok(t.gm, 'scenes', 'add', { name: 'Zindan' });
      assert.deepEqual(t.list('scenes', 'scenes').map(r => r.data.name), ['Kara Orman', 'Zindan']);
    },
  },
] satisfies Scenario[];

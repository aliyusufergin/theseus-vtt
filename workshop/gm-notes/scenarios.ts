import assert from 'node:assert/strict';
import type { FakeTable, Scenario } from '../../src/agent/fake.ts';

const N = 'gm-notes';
const tokenId = (t: FakeTable, name: string) => t.list('tokens', 'tokens').find(r => r.data.name === name)!.id;
const noteId = (t: FakeTable, title: string) => t.list(N, 'notes').find(r => r.data.title === title)!.id;

/** A map, the GM's Goblin Şefi, the GM's hidden Ejderha, and Ayşe's Elf. */
async function table(t: FakeTable) {
  const ayse = t.player('Ayşe');
  await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(1000, 800) });
  await t.ok(t.gm, 'tokens', 'add', { name: 'Goblin Şefi', x: 300, y: 300, color: '#16a34a' });
  await t.ok(t.gm, 'tokens', 'add', { name: 'Ejderha', x: 650, y: 420, size: 140, color: '#dc2626', hidden: true });
  await t.ok(ayse, 'tokens', 'add', { name: 'Elf', x: 450, y: 520 });
  return ayse;
}

/** Nothing of this extension in the player's view: no note, no token copy, not even an empty collection. */
function blind(t: FakeTable, p: ReturnType<FakeTable['player']>) {
  assert.equal(t.view(p)[N], undefined, `${p.name} gm-notes'tan hiçbir kayıt almamalı`);
  assert.doesNotMatch(JSON.stringify(t.view(p)), /Kral|tuzak|hazine|zayıf/i, 'not metni oyuncuya hiçbir kayıtta gitmemeli');
}

export default [
  {
    name: 'GM oturum ve sahne notu yazınca → notlar kaydediliyor, GM görüyor, oyuncuların masasına hiçbiri gitmiyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      await t.ok(t.gm, N, 'save', { kind: 'session', title: '3. oturum', text: 'Kral aslında bir değişken.\nHazine mahzende.' });
      await t.ok(t.gm, N, 'save', { kind: 'scene', title: 'Han', text: 'Barmen tuzak kuruyor.' });
      const all = t.list(N, 'notes');
      assert.equal(all.length, 2);
      for (const n of all) assert.deepEqual(n.visibleTo, [], 'not yalnız GM\'e görünür olmalı');
      assert.equal(Object.keys(t.view(t.gm)[N].notes).length, 2, 'GM notları görmeli');
      for (const p of [ayse, bora]) { blind(t, p); for (const n of all) assert.ok(!t.sees(p, N, 'notes', n.id)); }
    },
  },
  {
    name: 'GM bir tokena not bağlayınca → not o tokenın altında listeleniyor, haritada tokenın üstünde yalnız GM\'in gördüğü bir not işareti çıkıyor',
    async run(t) {
      const ayse = await table(t);
      const gob = tokenId(t, 'Goblin Şefi'), elf = tokenId(t, 'Elf'), dragon = tokenId(t, 'Ejderha');
      await t.ok(t.gm, N, 'save', { kind: 'token', token: gob, title: 'Zayıf yanı', text: 'Ateşten korkar. 12 can.' });
      await t.ok(t.gm, N, 'save', { kind: 'token', token: dragon, text: 'Uyuyor; gürültü olursa uyanır.' });
      await t.ok(t.gm, N, 'save', { kind: 'token', token: elf, title: 'Ayşe\'nin sırrı', text: 'Kayıp kardeşi Kral\'ın muhafızı.' });
      await t.ok(t.gm, N, 'save', { kind: 'scene', title: 'Orman yolu', text: 'Goblinler pusuda.' });
      assert.equal(t.get(N, 'notes', noteId(t, 'Zayıf yanı')).token, gob);
      assert.equal(t.get(N, 'tokens', gob).name, 'Goblin Şefi', 'GM paneli tokenın adını bilmeli');
      assert.equal(t.get(N, 'tokens', dragon).x, 650, 'işaret tokenın yerine çizilmeli');
      blind(t, ayse);
      assert.ok(!t.sees(ayse, N, 'notes', noteId(t, 'Ayşe\'nin sırrı')), 'kendi tokenının notunu bile görmemeli');
    },
  },
  {
    name: 'Token haritada taşınınca → GM\'in not işareti de onunla birlikte gidiyor',
    async run(t) {
      const ayse = await table(t);
      const elf = tokenId(t, 'Elf');
      await t.ok(t.gm, N, 'save', { kind: 'token', token: elf, title: 'Ayşe\'nin sırrı', text: 'Kral\'ın yeğeni.' });
      await t.ok(ayse, 'tokens', 'move', { id: elf, x: 800, y: 200 });
      assert.deepEqual([t.get(N, 'tokens', elf).x, t.get(N, 'tokens', elf).y], [800, 200]);
      blind(t, ayse);
    },
  },
  {
    name: 'Notu olan token silinince → ona bağlı notlar da siliniyor, başka tokenların ve sahnenin notları yerinde kalıyor',
    async run(t) {
      const ayse = await table(t);
      const gob = tokenId(t, 'Goblin Şefi'), elf = tokenId(t, 'Elf'), dragon = tokenId(t, 'Ejderha');
      await t.ok(t.gm, N, 'save', { kind: 'token', token: gob, title: 'Zayıf yanı', text: 'Ateşten korkar.' });
      await t.ok(t.gm, N, 'save', { kind: 'token', token: gob, title: 'Ganimet', text: '30 altın.' });
      await t.ok(t.gm, N, 'save', { kind: 'token', token: elf, title: 'Elf notu', text: 'Kral\'ın yeğeni.' });
      await t.ok(t.gm, N, 'save', { kind: 'token', token: dragon, title: 'Ejderha', text: 'Uyuyor.' });
      await t.ok(t.gm, N, 'save', { kind: 'scene', title: 'Orman yolu', text: 'Pusu.' });
      await t.ok(t.gm, 'tokens', 'remove', { id: gob });
      assert.deepEqual(t.list(N, 'notes').map(n => n.data.title).sort(), ['Ejderha', 'Elf notu', 'Orman yolu']);
      assert.equal(t.get(N, 'tokens', gob), undefined, 'silinen tokenın kopyası da gitmeli');
      // A player deleting their own token takes its notes along too.
      await t.ok(ayse, 'tokens', 'remove', { id: elf });
      assert.deepEqual(t.list(N, 'notes').map(n => n.data.title).sort(), ['Ejderha', 'Orman yolu']);
      blind(t, ayse);
    },
  },
  {
    name: 'Oyuncu not yazmaya, okumaya ya da silmeye çalışınca → not var olsa da olmasa da hep aynı "Bunu sadece GM yapabilir" yanıtını alıyor, hiçbir şey değişmiyor',
    async run(t) {
      const ayse = await table(t);
      await t.ok(t.gm, N, 'save', { kind: 'session', title: 'Gizli', text: 'Kral hain.' });
      const id = noteId(t, 'Gizli');
      const before = JSON.stringify(t.view(t.gm)[N]);
      const tries: [string, unknown][] = [
        ['save', { kind: 'session', title: 'Hile', text: 'x' }],
        ['save', { id, kind: 'session', title: 'Değişti', text: 'x' }],
        ['save', { id: 'olmayan', kind: 'session', title: 'Değişti', text: 'x' }],
        ['remove', { id }], ['remove', { id: 'olmayan' }], ['sync', {}],
      ];
      for (const [cmd, args] of tries) assert.equal(await t.fails(ayse, N, cmd, args), 'Bunu sadece GM yapabilir');
      assert.equal(JSON.stringify(t.view(t.gm)[N]), before);
      blind(t, ayse);
    },
  },
  {
    name: 'GM bir notu düzenleyince → aynı not güncelleniyor, yeni not oluşmuyor; silince kayboluyor',
    async run(t) {
      await t.ok(t.gm, N, 'save', { kind: 'scene', title: 'Han', text: 'Barmen dürüst.' });
      const id = noteId(t, 'Han');
      t.wait(60_000);
      await t.ok(t.gm, N, 'save', { id, kind: 'scene', title: 'Han', text: 'Barmen tuzak kuruyor.' });
      assert.equal(t.list(N, 'notes').length, 1);
      const n = t.get(N, 'notes', id);
      assert.equal(n.text, 'Barmen tuzak kuruyor.');
      assert.ok(n.edited > n.at, 'düzenleme zamanı tutulmalı');
      await t.ok(t.gm, N, 'remove', { id });
      assert.equal(t.list(N, 'notes').length, 0);
      assert.equal(await t.fails(t.gm, N, 'remove', { id }), 'Böyle bir not yok', 'aynı notu iki kez silmek hata vermeli');
    },
  },
  {
    name: 'GM boş not, olmayan bir tokena not ya da olmayan bir notu düzenlemeye çalışınca → anlaşılır bir hata alıyor, hiçbir not eklenmiyor',
    async run(t) {
      await table(t);
      assert.match(await t.fails(t.gm, N, 'save', { kind: 'session', title: '  ', text: ' \n ' }), /boş/);
      assert.match(await t.fails(t.gm, N, 'save', { kind: 'gizli', title: 'x' }), /tür/);
      assert.match(await t.fails(t.gm, N, 'save', { kind: 'token', title: 'x' }), /token seç/);
      assert.equal(await t.fails(t.gm, N, 'save', { kind: 'token', token: 'yok', title: 'x' }), 'Böyle bir token yok');
      assert.equal(await t.fails(t.gm, N, 'save', { id: 'yok', kind: 'scene', title: 'x' }), 'Böyle bir not yok');
      assert.match(await t.fails(t.gm, N, 'save', { kind: 'scene', title: 'x', text: 'a'.repeat(20001) }), /en fazla/);
      assert.match(await t.fails(t.gm, N, 'save', null), /tür/);
      assert.equal(t.list(N, 'notes').length, 0);
    },
  },
  {
    name: 'GM paneli açınca token listesi zaten günceldir → ikinci kez açmak masaya hiçbir şey yazmıyor',
    async run(t) {
      await table(t);
      await t.ok(t.gm, N, 'sync');
      const before = JSON.stringify(t.list(N, 'tokens'));
      assert.equal(t.list(N, 'tokens').length, 3);
      await t.ok(t.gm, N, 'sync');
      assert.equal(JSON.stringify(t.list(N, 'tokens')), before);
      for (const r of t.list(N, 'tokens')) assert.deepEqual(r.visibleTo, []);
    },
  },
] satisfies Scenario[];

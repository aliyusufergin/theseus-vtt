import assert from 'node:assert/strict';
import type { FakeTable, Scenario } from '../../src/agent/fake.ts';

const S = 'token-status';
const tokenId = (t: FakeTable, name: string) => t.list('tokens', 'tokens').find(r => r.data.name === name)!.id;

/** A 1000×700 map with a grid, Ayşe's Elf and the GM's Goblin on it. */
async function table(t: FakeTable) {
  const ayse = t.player('Ayşe');
  await t.ok(t.gm, 'map', 'setMap', { asset: await t.image(1000, 700) });
  await t.ok(t.gm, 'map', 'setGrid', { size: 70 });
  await t.ok(ayse, 'tokens', 'add', { name: 'Elf', x: 315, y: 315, size: 70 });
  await t.ok(t.gm, 'tokens', 'add', { name: 'Goblin', x: 525, y: 315, size: 70, color: '#16a34a' });
  return { ayse, elf: tokenId(t, 'Elf'), goblin: tokenId(t, 'Goblin') };
}

export default [
  {
    name: 'GM goblini zehirli ve yanıyor diye işaretleyip canını 7/12 yapınca → işaretler herkese görünüyor, canı ise oyunculara hiç gitmiyor',
    async run(t) {
      const { ayse, goblin } = await table(t);
      await t.ok(t.gm, S, 'toggle', { token: goblin, mark: 'zehirli' });
      await t.ok(t.gm, S, 'toggle', { token: goblin, mark: 'yaniyor' });
      await t.ok(t.gm, S, 'setHp', { token: goblin, max: 12, cur: 7 });
      assert.deepEqual(t.get(S, 'tok', goblin).marks, ['zehirli', 'yaniyor']);
      assert.deepEqual(t.get(S, 'hp', goblin), { cur: 7, max: 12, show: 'none' });
      const v = t.view(ayse)[S];
      assert.deepEqual(v.tok[goblin].marks, ['zehirli', 'yaniyor']);
      assert.ok(!t.sees(ayse, S, 'hp', goblin), 'oyuncu canavarın can kaydını almamalı');
      assert.ok(!JSON.stringify(v).includes('"cur"') && !JSON.stringify(v).includes('"rough"'), 'oyuncuya canavarın canı hiçbir biçimde gitmemeli');
    },
  },
  {
    name: 'GM goblinin canını "kabaca görsün" yapınca → oyuncu sayıyı değil, yalnızca "yaralı" / "ağır yaralı" bilgisini görüyor',
    async run(t) {
      const { ayse, goblin } = await table(t);
      await t.ok(t.gm, S, 'setHp', { token: goblin, max: 12, cur: 12 });
      await t.ok(t.gm, S, 'setShow', { token: goblin, show: 'rough' });
      assert.equal(t.view(ayse)[S].tok[goblin].rough, 'ok');
      await t.ok(t.gm, S, 'changeHp', { token: goblin, by: -3 });
      assert.equal(t.view(ayse)[S].tok[goblin].rough, 'hurt');
      await t.ok(t.gm, S, 'changeHp', { token: goblin, by: -4 });
      const seen = t.view(ayse)[S].tok[goblin];
      assert.equal(seen.rough, 'bad');
      assert.equal(seen.hp, undefined);
      assert.ok(!JSON.stringify(t.view(ayse)[S]).includes('"cur"'), 'tam sayı oyuncuya gitmemeli');
      await t.ok(t.gm, S, 'setShow', { token: goblin, show: 'exact' });
      assert.deepEqual(t.view(ayse)[S].tok[goblin].hp, { cur: 5, max: 12 });
    },
  },
  {
    name: 'Ayşe kendi elfine "sersem" işareti koyup canını 9/20 yapınca → oluyor; GM\'in ve masadaki herkesin ekranında görünüyor',
    async run(t) {
      const { ayse, elf } = await table(t);
      const bora = t.player('Bora');
      await t.ok(ayse, S, 'toggle', { token: elf, mark: 'sersem' });
      await t.ok(ayse, S, 'setHp', { token: elf, max: 20, cur: 9 });
      assert.deepEqual(t.get(S, 'hp', elf), { cur: 9, max: 20, show: 'exact' });
      assert.ok(t.sees(ayse, S, 'hp', elf), 'sahibi kendi canını görmeli');
      assert.deepEqual(t.view(bora)[S].tok[elf], { ...t.get(S, 'tok', elf) });
      assert.deepEqual(t.view(bora)[S].tok[elf].hp, { cur: 9, max: 20 });
      assert.deepEqual(t.view(bora)[S].tok[elf].marks, ['sersem']);
    },
  },
  {
    name: 'Bora, Ayşe\'nin elfine ya da GM\'in goblinine işaret koymaya veya canını değiştirmeye çalışınca → reddediliyor, hiçbir şey değişmiyor',
    async run(t) {
      const { elf, goblin } = await table(t);
      const bora = t.player('Bora');
      await t.ok(t.gm, S, 'setHp', { token: goblin, max: 12 });
      const before = JSON.stringify([t.list(S, 'tok'), t.list(S, 'hp')]);
      for (const token of [elf, goblin]) {
        assert.equal(await t.fails(bora, S, 'toggle', { token, mark: 'baygin' }), 'Bu tokenı değiştiremezsin');
        assert.equal(await t.fails(bora, S, 'setHp', { token, max: 1, cur: 0 }), 'Bu tokenı değiştiremezsin');
        assert.equal(await t.fails(bora, S, 'changeHp', { token, by: -100 }), 'Bu tokenı değiştiremezsin');
        assert.equal(await t.fails(bora, S, 'clearHp', { token }), 'Bu tokenı değiştiremezsin');
      }
      assert.equal(await t.fails(bora, S, 'setShow', { token: goblin, show: 'exact' }), 'Bunu sadece GM yapabilir');
      assert.equal(JSON.stringify([t.list(S, 'tok'), t.list(S, 'hp')]), before);
    },
  },
  {
    name: 'GM gizli bir ejderhaya işaret ve can verince → oyuncu ejderhanın ne varlığını ne yerini ne işaretini alıyor; ona dokunmaya çalışınca olmayan bir tokendaki hatanın aynısını alıyor',
    async run(t) {
      const { ayse } = await table(t);
      await t.ok(t.gm, 'tokens', 'add', { name: 'Ejderha', x: 800, y: 500, size: 140, hidden: true });
      const dragon = tokenId(t, 'Ejderha');
      await t.ok(t.gm, S, 'toggle', { token: dragon, mark: 'gorunmez' });
      await t.ok(t.gm, S, 'setHp', { token: dragon, max: 200 });
      await t.ok(t.gm, S, 'setShow', { token: dragon, show: 'exact' });
      assert.ok(!t.sees(ayse, S, 'tok', dragon) && !t.sees(ayse, S, 'hp', dragon));
      assert.ok(!JSON.stringify(t.view(ayse)).includes('Ejderha'), 'ejderhanın adı oyuncuya hiçbir yerden gitmemeli');
      assert.equal(await t.fails(ayse, S, 'toggle', { token: dragon, mark: 'zehirli' }), await t.fails(ayse, S, 'toggle', { token: 'yok-boyle-token', mark: 'zehirli' }));
      // Shown: now the players get it.
      await t.ok(t.gm, 'tokens', 'setHidden', { id: dragon, hidden: false });
      assert.deepEqual(t.view(ayse)[S].tok[dragon].hp, { cur: 200, max: 200 });
    },
  },
  {
    name: 'İşaretli bir token sisli bir yere taşınınca → oyuncu onun işaretini ve can çubuğunu da almıyor; sis açılınca yeniden görüyor',
    async run(t) {
      const { ayse, goblin } = await table(t);
      await t.ok(t.gm, S, 'toggle', { token: goblin, mark: 'zehirli' });
      await t.ok(t.gm, S, 'setHp', { token: goblin, max: 10 });
      await t.ok(t.gm, S, 'setShow', { token: goblin, show: 'rough' });
      await t.ok(t.gm, 'fog', 'enable', { on: true });
      await t.ok(t.gm, 'fog', 'reveal', { x: 0, y: 0, w: 420, h: 700 }); // the left part, where the elf is
      assert.ok(!t.sees(ayse, 'tokens', 'tokens', goblin) && !t.sees(ayse, S, 'tok', goblin), 'sisteki goblinin işareti de gizli olmalı');
      await t.ok(t.gm, 'tokens', 'move', { id: goblin, x: 385, y: 385 });
      assert.ok(t.sees(ayse, S, 'tok', goblin), 'açık alana gelince görünmeli');
      assert.deepEqual([t.get(S, 'tok', goblin).x, t.get(S, 'tok', goblin).y], [385, 385]);
      await t.ok(t.gm, 'tokens', 'move', { id: goblin, x: 700, y: 315 });
      assert.ok(!t.sees(ayse, S, 'tok', goblin), 'sise dönünce yine gizli');
      // The elf (Ayşe's own) stays visible to her.
      assert.equal(Object.keys(t.view(ayse)[S].tok).length, 1);
    },
  },
  {
    name: 'GM listeye "Kutsanmış" işaretini ekleyip bir tokena koyunca, sonra listeden silince → işaret tokenlardan da kalkıyor',
    async run(t) {
      const { ayse, elf } = await table(t);
      await t.ok(t.gm, S, 'addCondition', { label: 'Kutsanmış', color: '#38bdf8' });
      assert.equal(await t.fails(t.gm, S, 'addCondition', { label: 'kutsanmış' }), 'Bu adda bir işaret zaten var');
      assert.equal(await t.fails(ayse, S, 'addCondition', { label: 'Hileli' }), 'Bunu sadece GM yapabilir');
      const k = t.get(S, 'conditions', 'list').items.find((c: { label: string }) => c.label === 'Kutsanmış');
      assert.equal(t.get(S, 'conditions', 'list').items.length, 6);
      await t.ok(ayse, S, 'toggle', { token: elf, mark: k.id });
      await t.ok(ayse, S, 'toggle', { token: elf, mark: 'zehirli' });
      assert.deepEqual(t.get(S, 'tok', elf).marks, [k.id, 'zehirli']);
      await t.ok(t.gm, S, 'removeCondition', { id: k.id });
      assert.deepEqual(t.get(S, 'tok', elf).marks, ['zehirli']);
      assert.equal(await t.fails(ayse, S, 'toggle', { token: elf, mark: k.id }), 'Böyle bir işaret yok');
    },
  },
  {
    name: 'Aynı işarete iki kez basılınca → işaret kalkıyor; can 0\'ın altına inince ve geçersiz sayılar girilince → can 0\'da "yere düştü" sayılıyor, hatalı girişler reddediliyor',
    async run(t) {
      const { ayse, elf, goblin } = await table(t);
      await t.ok(ayse, S, 'toggle', { token: elf, mark: 'baygin' });
      await t.ok(ayse, S, 'toggle', { token: elf, mark: 'baygin' });
      assert.deepEqual(t.get(S, 'tok', elf).marks, []);
      assert.equal(await t.fails(ayse, S, 'changeHp', { token: elf, by: -1 }), 'Bu tokenın can çubuğu yok');
      assert.equal(await t.fails(ayse, S, 'setHp', { token: elf }), 'Önce en yüksek canı gir');
      assert.equal(await t.fails(ayse, S, 'setHp', { token: elf, max: 0 }), 'En yüksek can 1 ile 100000 arasında olmalı');
      assert.equal(await t.fails(ayse, S, 'setHp', { token: elf, max: 'çok' }), 'En yüksek can 1 ile 100000 arasında olmalı');
      await t.ok(ayse, S, 'setHp', { token: elf, max: 10 });
      await t.ok(ayse, S, 'changeHp', { token: elf, by: -13 });
      assert.equal(t.get(S, 'hp', elf).cur, -3, 'sisteme bağlı olmadığı için eksi can da tutulur');
      await t.ok(t.gm, S, 'setHp', { token: goblin, max: 5, cur: 0 });
      await t.ok(t.gm, S, 'setShow', { token: goblin, show: 'rough' });
      assert.equal(t.view(ayse)[S].tok[goblin].rough, 'down');
      await t.ok(ayse, S, 'clearHp', { token: elf });
      assert.equal(t.get(S, 'hp', elf), undefined);
      assert.equal(t.get(S, 'tok', elf).hp, undefined);
    },
  },
  {
    name: 'İşaretli token silinince → işaretleri ve canı da siliniyor; token taşınınca işaretler onunla birlikte gidiyor',
    async run(t) {
      const { ayse, elf } = await table(t);
      await t.ok(ayse, S, 'toggle', { token: elf, mark: 'zehirli' });
      await t.ok(ayse, S, 'setHp', { token: elf, max: 8 });
      await t.ok(ayse, 'tokens', 'move', { id: elf, x: 105, y: 105 });
      assert.deepEqual([t.get(S, 'tok', elf).x, t.get(S, 'tok', elf).y, t.get(S, 'tok', elf).marks], [105, 105, ['zehirli']]);
      await t.ok(ayse, 'tokens', 'remove', { id: elf });
      assert.equal(t.get(S, 'tok', elf), undefined);
      assert.equal(t.get(S, 'hp', elf), undefined);
    },
  },
  {
    name: 'Savaş ortasında masa → GM ve oyuncular tokenların üstünde renkli işaretleri ve can çubuklarını görüyor',
    async run(t) {
      const { ayse, elf, goblin } = await table(t);
      const bora = t.player('Bora');
      await t.ok(bora, 'tokens', 'add', { name: 'Cüce', x: 245, y: 455, size: 70, color: '#b45309' });
      await t.ok(t.gm, 'tokens', 'add', { name: 'Ork', x: 595, y: 455, size: 70, color: '#7f1d1d' });
      const cuce = tokenId(t, 'Cüce'), ork = tokenId(t, 'Ork');
      await t.ok(ayse, S, 'toggle', { token: elf, mark: 'zehirli' });
      await t.ok(ayse, S, 'setHp', { token: elf, max: 20, cur: 14 });
      await t.ok(bora, S, 'toggle', { token: cuce, mark: 'sersem' });
      await t.ok(bora, S, 'toggle', { token: cuce, mark: 'yaniyor' });
      await t.ok(bora, S, 'setHp', { token: cuce, max: 30, cur: 8 });
      await t.ok(t.gm, S, 'toggle', { token: goblin, mark: 'baygin' });
      await t.ok(t.gm, S, 'setHp', { token: goblin, max: 12, cur: 0 });
      await t.ok(t.gm, S, 'setHp', { token: ork, max: 40, cur: 25 });
      await t.ok(t.gm, S, 'setShow', { token: ork, show: 'rough' });
      await t.ok(t.gm, S, 'toggle', { token: ork, mark: 'gorunmez' });
      assert.equal(t.view(ayse)[S].tok[ork].rough, 'hurt');
    },
  },
] satisfies Scenario[];

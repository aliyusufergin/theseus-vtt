import assert from 'node:assert/strict';
import type { FakeTable, Scenario } from '../../src/agent/fake.ts';

const R = 'rounds';
const round = (t: FakeTable) => t.get(R, 'state', 'round')?.round ?? 0;
const clock = (t: FakeTable) => t.get(R, 'state', 'clock')?.minutes as number | undefined;
const rem = (t: FakeTable, text: string) => t.list(R, 'reminders').find(r => r.data.text === text)!;

export default [
  {
    name: 'GM "sonraki tur" deyince → tur 1, 2, 3 diye ilerliyor; "geri al" deyince bir tur geri dönüyor, 0\'ın altına inmiyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      for (let i = 0; i < 3; i++) await t.ok(t.gm, R, 'nextRound');
      assert.equal(round(t), 3);
      await t.ok(t.gm, R, 'prevRound');
      assert.equal(round(t), 2);
      assert.equal(t.view(ayse)[R]?.state?.round?.round, 2, 'oyuncu turu görmeli');
      await t.ok(t.gm, R, 'prevRound');
      await t.ok(t.gm, R, 'prevRound');
      assert.match(await t.fails(t.gm, R, 'prevRound'), /0/);
      assert.equal(round(t), 0);
      await t.ok(t.gm, R, 'nextRound');
      await t.ok(t.gm, R, 'nextRound');
    },
  },
  {
    name: '"Ayşe\'nin büyüsü 3 tur sürer" hatırlatması herkese açık konunca → oyuncu da kaç tur kaldığını görüyor, 3 tur sonra süresi gelmiş görünüyor, geri alınınca yeniden bekliyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(t.gm, R, 'nextRound');
      await t.ok(t.gm, R, 'addReminder', { text: "Ayşe'nin büyüsü biter", kind: 'round', after: 3, public: true });
      const r = rem(t, "Ayşe'nin büyüsü biter");
      assert.equal(r.data.at, 4, '1. turda 3 tur sonrası 4. tur');
      assert.ok(t.sees(ayse, R, 'reminders', r.id), 'herkese açık hatırlatmayı oyuncu görmeli');
      for (let i = 0; i < 3; i++) await t.ok(t.gm, R, 'nextRound');
      assert.ok(round(t) >= t.get(R, 'reminders', r.id).at, '4. turda süresi gelmiş olmalı');
      await t.ok(t.gm, R, 'prevRound');
      assert.ok(round(t) < t.get(R, 'reminders', r.id).at, 'tur geri alınınca hatırlatma yeniden beklemeli');
      await t.ok(t.gm, R, 'nextRound');
      await t.ok(t.gm, R, 'addReminder', { text: 'Zehir etkisi geçer', kind: 'round', after: 2, public: true });
    },
  },
  {
    name: 'GM sadece kendisine görünen bir hatırlatma koyunca → oyuncular onu ne bekliyorken ne de süresi gelince hiçbir yerde görmüyor',
    async run(t) {
      const ayse = t.player('Ayşe'), bora = t.player('Bora');
      await t.ok(t.gm, R, 'nextRound');
      await t.ok(t.gm, R, 'addReminder', { text: 'Pusudaki ork okçular saldırır', kind: 'round', after: 1, public: false });
      await t.ok(t.gm, R, 'addReminder', { text: 'Gizli kapı kapanır', kind: 'time', after: 30 });
      await t.ok(t.gm, R, 'addReminder', { text: 'Yağmur başlar', kind: 'time', after: 600, public: true });
      for (const p of [ayse, bora]) {
        assert.doesNotMatch(JSON.stringify(t.view(p)), /okçu|Gizli kapı/, 'gizli hatırlatma oyuncuya gitmemeli');
      }
      await t.ok(t.gm, R, 'nextRound');
      await t.ok(t.gm, R, 'advanceTime', { minutes: 60 });
      for (const p of [ayse, bora]) {
        const v = JSON.stringify(t.view(p));
        assert.doesNotMatch(v, /okçu|Gizli kapı/, 'süresi gelince de gizli hatırlatma oyuncuya gitmemeli');
        assert.match(v, /Yağmur/, 'açık hatırlatmayı görmeli');
      }
      assert.equal(Object.keys(t.view(t.gm)[R].reminders).length, 3, 'GM hepsini görmeli');
    },
  },
  {
    name: 'GM gizli hatırlatmayı herkese açınca → oyuncular görüyor; yeniden gizleyince oyunculardan kalkıyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(t.gm, R, 'addReminder', { text: 'Ejderha uyanır', kind: 'time', after: 120 });
      const id = rem(t, 'Ejderha uyanır').id;
      assert.ok(!t.sees(ayse, R, 'reminders', id));
      await t.ok(t.gm, R, 'setPublic', { id, public: true });
      assert.ok(t.sees(ayse, R, 'reminders', id));
      await t.ok(t.gm, R, 'setPublic', { id, public: false });
      assert.ok(!t.sees(ayse, R, 'reminders', id));
      assert.equal(t.get(R, 'reminders', id).text, 'Ejderha uyanır');
    },
  },
  {
    name: 'GM saati 10 dakika, 1 saat ve 8 saat dinlenme ilerletince → oyun içi gün ve saat buna göre değişiyor, gece yarısını geçince ertesi güne geçiyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(t.gm, R, 'setTime', { day: 1, hour: 18, minute: 0 });
      await t.ok(t.gm, R, 'advanceTime', { minutes: 10 });
      await t.ok(t.gm, R, 'advanceTime', { minutes: 60 });
      assert.equal(clock(t), 19 * 60 + 10);
      await t.ok(t.gm, R, 'advanceTime', { minutes: 480 });
      assert.equal(clock(t), 24 * 60 + 3 * 60 + 10, 'Gün 2, 03:10 olmalı');
      assert.equal(t.view(ayse)[R]?.state?.clock?.minutes, clock(t), 'oyuncu saati görmeli');
      await t.ok(t.gm, R, 'advanceTime', { minutes: -10 });
      assert.equal(clock(t), 24 * 60 + 3 * 60, 'eksi süreyle düzeltilebilmeli');
      await t.ok(t.gm, R, 'setTime', { day: 3, hour: 7, minute: 30 });
      assert.equal(clock(t), 2 * 1440 + 7 * 60 + 30);
    },
  },
  {
    name: '"Meşale 1 saat sonra söner" hatırlatması konunca → 50 dakika sonra hâlâ bekliyor, 1 saat dolunca süresi gelmiş oluyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(t.gm, R, 'setTime', { day: 2, hour: 21, minute: 0 });
      await t.ok(t.gm, R, 'addReminder', { text: 'Meşale söner', kind: 'time', after: 60, public: true });
      await t.ok(t.gm, R, 'addReminder', { text: 'Muhafız nöbeti değişir', kind: 'time', after: 180 });
      await t.ok(t.gm, R, 'addReminder', { text: 'Büyü kalkanı söner', kind: 'round', after: 10, public: true });
      const r = rem(t, 'Meşale söner');
      await t.ok(t.gm, R, 'advanceTime', { minutes: 50 });
      assert.ok(clock(t)! < r.data.at, '50 dakikada henüz sönmemeli');
      await t.ok(t.gm, R, 'advanceTime', { minutes: 10 });
      assert.ok(clock(t)! >= r.data.at, '1 saatte süresi gelmeli');
      assert.ok(t.sees(ayse, R, 'reminders', r.id));
    },
  },
  {
    name: 'GM süresi gelen hatırlatmayı kapatınca → listeden siliniyor; olmayan bir hatırlatmayı kapatmak hata veriyor',
    async run(t) {
      await t.ok(t.gm, R, 'addReminder', { text: 'Kutsama biter', kind: 'round', after: 1, public: true });
      const id = rem(t, 'Kutsama biter').id;
      await t.ok(t.gm, R, 'nextRound');
      await t.ok(t.gm, R, 'removeReminder', { id });
      assert.equal(t.list(R, 'reminders').length, 0);
      assert.equal(await t.fails(t.gm, R, 'removeReminder', { id }), 'Böyle bir hatırlatma yok');
      assert.equal(await t.fails(t.gm, R, 'setPublic', { id: 'yok', public: true }), 'Böyle bir hatırlatma yok');
    },
  },
  {
    name: 'GM savaşı bitirince → tur 0\'a dönüyor, tura bağlı hatırlatmalar siliniyor, saate bağlı olanlar kalıyor',
    async run(t) {
      await t.ok(t.gm, R, 'nextRound');
      await t.ok(t.gm, R, 'nextRound');
      await t.ok(t.gm, R, 'addReminder', { text: 'Sersemleme geçer', kind: 'round', after: 2, public: true });
      await t.ok(t.gm, R, 'addReminder', { text: 'Meşale söner', kind: 'time', after: 60, public: true });
      await t.ok(t.gm, R, 'endFight');
      assert.equal(round(t), 0);
      assert.deepEqual(t.list(R, 'reminders').map(r => r.data.text), ['Meşale söner']);
    },
  },
  {
    name: 'Oyuncu turu ya da saati değiştirmeye, hatırlatma koymaya, açmaya ya da silmeye çalışınca → hepsi aynı hatayla reddediliyor, hiçbir şey değişmiyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(t.gm, R, 'nextRound');
      await t.ok(t.gm, R, 'addReminder', { text: 'Gizli tuzak', kind: 'round', after: 2 });
      const id = rem(t, 'Gizli tuzak').id;
      const before = JSON.stringify(t.view(t.gm));
      const tries: [string, unknown][] = [['nextRound', {}], ['prevRound', {}], ['endFight', {}], ['advanceTime', { minutes: 60 }],
        ['setTime', { day: 1, hour: 1 }], ['addReminder', { text: 'hile', kind: 'round', after: 1, public: true }],
        ['setPublic', { id, public: true }], ['removeReminder', { id }], ['removeReminder', { id: 'yok' }]];
      for (const [cmd, args] of tries) assert.equal(await t.fails(ayse, R, cmd, args), 'Bunu sadece GM yapabilir');
      assert.equal(JSON.stringify(t.view(t.gm)), before);
    },
  },
  {
    name: 'Eksik ya da hatalı bilgiyle hatırlatma ya da saat girilince → anlaşılır bir hata dönüyor, hiçbir şey değişmiyor',
    async run(t) {
      assert.match(await t.fails(t.gm, R, 'addReminder', { text: '  ', kind: 'round', after: 3 }), /metn/);
      assert.match(await t.fails(t.gm, R, 'addReminder', { text: 'x', kind: 'yıl', after: 3 }), /seç/);
      assert.match(await t.fails(t.gm, R, 'addReminder', { text: 'x', kind: 'round', after: 0 }), /tur/);
      assert.match(await t.fails(t.gm, R, 'addReminder', { text: 'x', kind: 'time', after: 'çok' }), /dakika/);
      assert.match(await t.fails(t.gm, R, 'addReminder', { text: 'x', kind: 'round', after: 1.5 }), /tam sayı/);
      assert.match(await t.fails(t.gm, R, 'advanceTime', { minutes: 0 }), /tam sayı/);
      assert.match(await t.fails(t.gm, R, 'advanceTime', { minutes: -100000 }), /geriye/);
      assert.match(await t.fails(t.gm, R, 'setTime', { day: 0, hour: 5 }), /Gün/);
      assert.match(await t.fails(t.gm, R, 'setTime', { day: 1, hour: 24 }), /Saat/);
      assert.match(await t.fails(t.gm, R, 'setTime', { day: 1, hour: 5, minute: 60 }), /Dakika/);
      assert.equal(t.list(R, 'reminders').length, 0);
      assert.equal(clock(t), undefined);
    },
  },
  {
    name: 'İnisiyatif sırası yeni tura geçince → tur sayacı da kendiliğinden bir artıyor (inisiyatif kurulu değilse sayaç elle çalışmaya devam ediyor)',
    async run(t) {
      const probe = await t.cmd(t.gm, 'initiative', 'next');
      if (!probe.ok && /no such extension/.test(probe.error)) {
        await t.ok(t.gm, R, 'nextRound');
        assert.equal(round(t), 1);
        return;
      }
      await t.ok(t.gm, 'initiative', 'add', { name: 'Ayşe', init: 15 });
      await t.ok(t.gm, 'initiative', 'add', { name: 'Goblin', init: 10, monster: true, hp: 5 });
      await t.ok(t.gm, 'initiative', 'next'); // Ayşe, tur 1
      assert.equal(round(t), 1, 'savaş başlayınca tur 1 olmalı');
      await t.ok(t.gm, R, 'addReminder', { text: 'Kalkan büyüsü biter', kind: 'round', after: 1, public: true });
      await t.ok(t.gm, 'initiative', 'next'); // Goblin, tur 1
      assert.equal(round(t), 1, 'aynı turda kalmalı');
      await t.ok(t.gm, 'initiative', 'next'); // Ayşe, tur 2
      assert.equal(round(t), 2, 'inisiyatif 2. tura geçince sayaç da 2 olmalı');
      assert.ok(round(t) >= rem(t, 'Kalkan büyüsü biter').data.at);
      await t.ok(t.gm, 'initiative', 'clear');
      await t.ok(t.gm, R, 'endFight');
      assert.equal(round(t), 0);
    },
  },
] satisfies Scenario[];

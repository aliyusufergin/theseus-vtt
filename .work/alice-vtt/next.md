## Facts

- **Ajan yüzeyi tamam** (rotadan `done.md`'ye geçti).
  - `AGENTS.md` (İngilizce, ajanlar için; `CLAUDE.md` onu yükler).
  - Sahte masa `src/agent/fake.ts`, senaryo çalıştırıcı `src/agent/scenarios.ts`, komut satırı `src/agent/cli.ts`:
    - `npm run ext -- test [klasör…]`,
    - `npm run ext -- propose klasör…`.
  - Sunucuda öneriler `src/server/proposals.ts`. Senaryolar worker'da koşuyor (`src/agent/worker.ts`).
  - GM'in onay kutusu `src/client/main.ts` (`showProposals`).
  - Yerleşik eklentilerin örnek senaryoları `extensions/*/scenarios.ts`; ajanın yazdığı örnek `examples/initiative`.
- **Doğrulama:**
  - `npm test`: 26 test.
  - `npm run test:e2e`: 17 adım. Yeni adım: komut satırından öneri, GM'in kurması, oyuncuya canavar canının gitmemesi, reddetme.
  - `npm run ext -- test`: 8/8.
  - Onay ekranının görüntüsü: `node dist/test-e2e/look-proposal.js <klasör>`.
- **Gerçek ajan denemesi:** taze bir ajan sadece belgelerle, tek cümleden çalışan bir eklenti yazdı. Done means 4'ün kendisi değil; onu kullanıcı yapacak.
- **Bilinen boşluklar:**
  - Kurulan bir özelliği geri almak henüz yok. README, `data/extensions/<ad>.json`'u silip yeniden başlatmayı anlatıyor.
  - Arayüz kodu sahte masada denenmiyor; ajan onu sadece okuyarak kontrol ediyor.
  - Senaryo "masada değişenler" listesi net farkı gösteriyor, ara adımları değil.
  - `workshop/` yarım bir eklentiyle `npm run typecheck`'i bozabilir (bilerek).
- **Önceki notlar hâlâ geçerli:**
  - maskeli sis karoları silinmiyor,
  - harita yükleme kuyruğu yaklaşık 2 sn bekletiyor,
  - `/ext/*.js` kimlik sormuyor,
  - gerçek telefon ve oturum denenmedi.

## Proposal

Rota 1: geri alma, hata fırlatan eklenti senaryosu ve dışa aktarım. Önce geri alma, çünkü:
- Done means 5 onu "tek tıkla" istiyor,
- öneri akışı artık canlı masaya kalıcı kod kuruyor ve bunun tek çıkış yolu elle dosya silmek.

GM, geri almadan önce neyin kaybolacağını görmeli.

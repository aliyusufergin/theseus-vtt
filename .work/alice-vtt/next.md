## Facts

- **Kapalı kutu denemesi bitti.** Kod `spikes/sandbox/` klasöründe, sonuçlar `RESULTS.md` dosyasında. Kod atılabilir; değerli olan rakamlar ve kararlar.
- **Kutu kalıyor; uygulamada değişenler** (spec Assumptions'a işlendi):
  - eklentiler sunucuda da tarayıcıda da öldürülebilir bir worker'da çalışır,
  - arayüz iframe'leri sandbox + CSP + ana sayfada `frame-src 'none'` ile kurulur,
  - API tutamaçlarla çalışır, büyük veri kutuya girip çıkmaz (tutamaçla sis: 11 ms, 60 fps).
- **Telefonda 30 fps** (Done means 6) bu ortamda karşılanmıyor; yavaş CPU'da en iyi durum 20 fps. Engel kutu değil, yazılımla yapılan çizim. Gerçek bir cihazda ve GPU'lu bir çizicide ölçülmeli.
- **Ortam:** Git deposu başlatıldı. Headless Chromium için eksik kütüphaneler scratchpad'de; bkz. `.work/knowledge.md` → Ortam. Scratchpad silinirse yeniden indirilmeleri gerekir.
- **Kullanıcıya verilen söz:** milestone sonucu rakamlarla gösterilecek, ve kutunun nasıl uygulanacağına onunla birlikte karar verilecek. Bu adım şu an kullanıcının onayını bekliyor.

## Proposal

**Sonraki hedef:** Route 1, yani çekirdek iskeleti. Tek bir eklenti (zar) bütün katmanlardan uçtan uca geçecek:
- sunucu otoriter durum, komut ve olay akışı,
- görünürlük projeksiyonu (ör. gizli zar),
- olay kaydı ve snapshot,
- worker içinde kapalı kutu.

**Neden önce bu:** projenin geri kalanının dayandığı sözleşme bu. Gizli zar, en baştan "gizli bilgi sunucudan çıkmaz" taahhüdünü test eder.

**İlk adımda karar verilecek:** proje yapısı (monorepo, paket sınırları) ve çizici (Canvas 2D ya da WebGL). Telefon hedefi yüzünden çizici seçimi önemli.

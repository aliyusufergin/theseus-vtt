## Facts

- **Çekirdekte kutu yok.**
  - Eklenti kuralları sunucu sürecinde sıradan bir ES modülü olarak çalışıyor.
  - Arayüzü sayfadaki kendi paneline yerleşiyor (`mount(el, table)`).
  - İkisi de esbuild ile paketleniyor; TypeScript ve npm kullanılabilir. Biçimi `.work/knowledge.md` → Eklenti biçimi anlatıyor.
- **Hatalı eklenti:** hata fırlatan bir komut yakalanıyor ve hiçbir şey kaydedilmiyor. GM'e uyarı gidiyor, eklenti çalışmaya devam ediyor. Yüklenirken hata veren eklenti "durdu" olarak gösteriliyor.
- **Yazma kontrolü:** eklentinin yazdıkları hâlâ doğrulanıyor (ad, görünürlük, JSON). Bu bir güvenlik sınırı değil; amacı log'un ve görünürlük filtresinin bozulmaması.
- **Önceden olduğu gibi kalanlar:**
  - otoriter durum, kayıt başına görünürlük, olay kaydı ve snapshot,
  - kimlik ve katılım, yeniden bağlanma,
  - canlı kurulan eklentinin arayüzü istemcilere itiliyor.
- **Boyut:** yaklaşık 770 satır (kaynak ve zar).
- **Doğrulama:** `npm test` (14 test) ve `npm run test:e2e` (8 adım: gizli zar, telefon, yenileme, sunucunun yeniden başlatılması, canlı kurulan hatalı eklenti). Bu sürümde ikisi de geçiyor.
- **Henüz olmayanlar:**
  - eklentiyi canlı masaya kurmanın kullanıcıya açık bir yolu (şu an sadece açılışta klasörden),
  - geri alma,
  - log sıkıştırma.
- **Eklenti tipleri:** eklentiler tipleri şimdilik `src/core/table.ts`'ten alıyor (`Ctx`). Dışarıdan yazılan eklentiler için ayrı bir tip paketi ajan yüzeyi adımında gelecek.

## Proposal

**Sonraki hedef:** Route 1, yani temel eklentiler ve katılım. Bu adımda yapılacaklar:
- harita, token, sohbet ve sis eklentileri,
- internet üzerinden bağlanma.

**İlk karar:** çizici (Canvas 2D ya da WebGL), çünkü telefonda 30 fps hedefi buna bağlı.

**En riskli iş:** sisli alanın harita görüntüsünün oyuncuya gönderilmemesi.

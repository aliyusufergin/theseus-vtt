## Facts

- **Çekirdek iskeleti çalışıyor.** Zar eklentisi bütün katmanlardan geçiyor:
  - sunucu otoriter durumu tutuyor,
  - komut eklentiye gidiyor ve eklentinin op'ları doğrulanıyor,
  - olay kaydına yazılıyor,
  - her bağlantıya o kişinin görebildiği kadarı gidiyor.
- **Kod yerleri:**
  - `src/core`: masa, görünürlük, kayıt, kutu,
  - `src/server`,
  - `src/client`,
  - `extensions/dice`.
- **Boyut:** yaklaşık 900 satır. İlk kilometre taşı için uygun.
- **Nasıl doğrulanır:** `npm test` (18 test) ve `npm run test:e2e` (gerçek Chromium, GM ve iki oyuncu, biri telefon emülasyonunda). Bkz. `.work/knowledge.md` → Nasıl kontrol edilir. `npm start` linkleri yazdırır.
- **Doğrulananlar:**
  - gizli zar diğer oyuncuya hiçbir yoldan ulaşmıyor (WebSocket, localStorage, DOM),
  - eklenti arayüzü ağa çıkamıyor; negatif kontrol: `frame-src` kaldırılınca test sızıntıyı yakalıyor,
  - yenilemede aynı kimlik korunuyor,
  - sunucu yeniden başlarken istemciler kendiliğinden bağlanıyor ve veri kaybolmuyor,
  - bozuk eklentiler (döngü, bellek bombası, hata, şekilsiz çıktı, `__proto__`, yüklenirken takılma) durduruluyor ve GM uyarılıyor.
- **Henüz olmayanlar (sonraki adımlarda):**
  - eklentiyi canlı masaya kurmanın kullanıcıya açık bir yolu: şu an sadece sunucu başlarken klasörden ya da koddan (`table.install`) kuruluyor; aynı adla değiştirme kodda çalışıyor ve arayüz istemcilere itiliyor, ama yeniden başlatınca diskteki sürüm geri geliyor,
  - eklenti başına veri kotası,
  - izin modeli (kurallar katmanı şu an kendi gizli kayıtlarının hepsini okuyabiliyor),
  - geri alma,
  - log sıkıştırma,
  - WebRTC ile sızıntı testi.
- **Bilinçli karar:** başarısız yüklenen bir eklentinin kurulum kaydı da log'a giriyor. "Kurulumdan önceki an"a dönüş bunu kullanacak.

## Proposal

**Sonraki hedef:** Route 1, yani temel eklentiler ve katılım. Bu adımda yapılacaklar:
- harita, token, sohbet ve sis eklentileri,
- GM'in yükleyeceği harita görselleri,
- internet üzerinden bağlanma.

**Neden:** grupla ilk gerçek oturumdan (MILESTONE) önceki son adım.

**İlk karar:** çizici (Canvas 2D ya da WebGL), çünkü telefonda 30 fps hedefi buna bağlı.

**Bu adımın en riskli işi:** sisin harita görüntüsünü de oyuncuya göndermemesi. Sisli alan sunucuda kesilmeli ya da maskelenmeli.

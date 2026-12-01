# alice-vtt: modüler sanal masa, ilk kilometre taşı

(Çalışma adı; ürün adı henüz yok.)

## Intent

Oyun sisteminden bağımsız bir sanal masa. Bir grup, ister aynı masada ister uzaktan, birlikte oynayabiliyor; oyuncular zahmetsizce katılıyor. Özellik eklemek kolay. Yerleşik özellikler de eklentilerle aynı yoldan geliyor ve ayrıcalıkları yok.

Kod bilmeyen bir GM bile ne istediğini bir yapay zekâ ajanına anlatarak masasına özellik ekleyebiliyor. Ajanın yazdığı özellik çalışıyor ve GM'in koda bakması gerekmiyor. Yeni bir özelliği denemek güvenli: bir şey ters giderse oyun bozulmuyor ve özellik kolayca geri alınabiliyor.

İnsanlar özellikleri paylaşabiliyor ve bunun üstüne kendi ürünlerini çıkarabiliyor (pi gibi).

**Bu işin boyutu ilk kilometre taşı:** proje sahibi masayı kendisi kurup grubuyla gerçekten oynuyor, ve bir ajanla masaya yeni bir özellik ekleyebildiğini görüyor. "Kod bilmeyen GM'in tek başına kurabilmesi" sonraki işin hedefi.

## Commitments

- **Çekirdek hiçbir oyun sistemini bilmez.**
- **Yerleşik özellikler (harita, token, zar, sohbet, sis) eklentidir.** Herkese açık API'yi kullanırlar, ayrıcalıkları yoktur. Aynı adla kaydedilen başka bir eklenti, yerleşik olanın yerine geçebilir.
- **Eklentiler her zaman kapalı kutuda çalışır.** Buna GM'in ve ajanın yazdığı eklentiler de dahil. Kutusuz bir mod varsa, sadece bilerek açan geliştiriciler içindir.

  "Güvenli" şunları kapsar. Hata fırlatan, takılan ya da geçersiz veri yazan bir eklenti:
  - oturumu düşüremez,
  - başka eklentilerin verisini bozamaz,
  - izni yoksa gizli bilgiyi göremez ve ağa çıkamaz,
  - etkileri geri alınabilir: masa, eklenti kurulmadan önceki ana topyekûn döner. Aradaki diğer değişiklikler de kaybolur; GM bunu geri almadan önce görür.

  Gizli bilgi izni yalnızca sunucudaki kural katmanında ve GM'in cihazında geçerlidir. Oyuncunun cihazındaki eklenti arayüzü yalnızca o oyuncunun görebildiklerini görür.
- **Gizli bilgi sunucudan çıkmaz.** Bir oyuncunun görmemesi gereken şey (GM'e özel öğeler, gizli zarlar, sisli alan, ve o alanın harita görüntüsü, içindeki tokenlar ve notlar dahil) o oyuncunun cihazına hiçbir yoldan gönderilmez: durum, olaylar ve sohbet dahil.
- **Eklentiler harici kodlama ajanlarıyla yazılır** (Claude Code, pi, Codex vb.). Ürün bu ajanlara yüzey sağlar: dokümanlar, örnekler, deneme ve doğrulama. Ürüne gömülü bir yapay zekâ sohbeti yoktur. Yapay zekâ isteğe bağlıdır; eklentiler elle de yazılabilir.
- **Lisans MIT.**

## Not doing

- Ürüne gömülü yapay zekâ sohbeti.
- Kod bilmeyen bir GM için kurulumu kolaylaştırma (sonraki iş).
- Merkezi eklenti deposu veya mağaza.
- Sadece bir eklentinin etkilerini seçerek geri almak; diğer değişiklikleri koruyarak. Çok istenirse sonra eklenir.
- Ortak masa ekranı görünümü, mobil cilası.
- 3D.
- Barındırılan (hosted) bir servis.
- Bir oyun sisteminin kurallarını yazmak (örnek eklentiler hariç).

## Done means

1. **Grupla gerçek oturum.** Proje sahibi sunucuyu kendisi kurar. En az üç oyuncu farklı cihazlardan (en az biri internet üzerinden, biri telefondan) hesap açmadan linkle katılır.
   - GM linki ile oyuncu linki ayrıdır. Oyuncu adını girer.
   - Sayfa yenilenir ya da bağlantı koparsa oyuncu aynı kimlik ve rolle döner.
   - Telefondaki oyuncu dokunarak token taşıyabilir, zar atabilir ve sohbet edebilir; ekran düzeni cilasız olabilir.
   - Oturumda bir harita yüklenir; tokenlar taşınır, zar atılır, sohbet edilir, sis açılır.
   - *Nasıl kontrol edilir:* kullanıcının grubuyla en az iki saatlik gerçek bir oturum.
     - Yapılan bir işlem diğer cihazlarda yaklaşık bir saniye içinde görünür.
     - Bağlantı koparsa istemci kendiliğinden yeniden bağlanır.
     - GM'in bilerek yaptığı geri alma dışında hiçbir değişiklik kaybolmaz.
2. **Gizli bilgi oyuncuya ulaşmıyor.** Sisli alanın harita görüntüsü ve içindekiler, GM'e özel bir token ve gizli bir zar oyuncuya hiç ulaşmıyor.
   - *Nasıl kontrol edilir:* oyuncu tarayıcısının ağ trafiği ve tuttuğu veri incelenir.
3. **Yerleşik özellikler gerçekten eklenti.** Harita, token, zar, sohbet ve sis eklenti olarak duruyor; çekirdekte bunlara özel kod yok.
   - *Nasıl kontrol edilir:* kod okunur. Ayrıca zar eklentisi, aynı adla kaydedilen başka bir eklentiyle canlı bir masada değiştirilir.
4. **Ajanla özellik ekleme.** Proje sahibi bir ajana iki farklı özelliği sade bir dille tarif eder: biri bir kural, diğeri arayüz ya da çizim içersin. Örnek: "canı 0 olan canavarın sırası atlansın". Gereken başka bir eklenti (ör. sıra takibi) yoksa, ajan onu da yazar. Akış şöyle işler:
   - ajan özelliği yazar ve test masasında dener,
   - GM tarayıcıda şunları görür: senaryo sonuçları (senaryoları ajan yazar, her biri "şu olunca → şu oldu" biçiminde tek bir cümle), durum değişiklikleri ve eklentinin istediği yetkiler,
   - GM onaylar ve özellik canlı masada çalışır.

   *Nasıl kontrol edilir:* kullanıcı bunu kendisi yapar ve koda bakmaz.
5. **Bozuk eklentiler oyunu bozmuyor.** Kasıtlı bozuk eklentiler canlı bir oturuma kurulur: sonsuz döngüye giren, hata fırlatan, başka bir eklentinin verisine yazmaya çalışan, ağa çıkmaya çalışan. Her birinde:
   - oturum devam eder,
   - ihlal eden eklenti otomatik olarak durdurulur,
   - GM'e hangi eklentinin neden durdurulduğu gösterilir,
   - tek tıkla masa, eklenti kurulmadan önceki ana döner.
   - *Nasıl kontrol edilir:* bu eklentiler canlı oturumda kurulup sonuç gözlenir.
6. **Kutu hantal değil.** Sis eklentisi açıkken token sürüklemek akıcı.
   - *Nasıl kontrol edilir:* kare hızı ölçülür. Test ortamı: yaklaşık 8000×8000 piksellik bir harita ve 50 token. Hedef: orta sınıf bir dizüstünde 50 fps, telefonda 30 fps ya da üstü.
7. **Dışa aktarım.** Bir oyun dışa aktarılıp başka bir kurulumda aynı haliyle açılabiliyor. Dışa aktarıma şunlar girer: durum, harita görselleri, kurulu eklentiler ve sürümleri, gizli bilgi. Geri alma geçmişi girmeyebilir.

## Assumptions

- **Teknik yığın:** TypeScript, Node LTS sunucu, tarayıcı istemci.
- **Sunucu oyunun tek doğru kaynağı.** İstemci komut gönderir, sunucu doğrular ve olay üretir. Her istemci, görünürlüğe göre filtrelenmiş bir projeksiyon alır.
- **Senkronizasyon katmanını kendimiz yazıyoruz.** Oyun durumu için CRDT kullanılmaz.
- **Kapalı kutu Figma'nın iki katmanlı modeli:**
  - kurallar QuickJS-WASM'da, zaman ve bellek sınırıyla çalışır,
  - arayüz opak kökenli bir sandbox iframe'de çalışır,
  - çizim bildirimseldir: eklenti ne çizileceğini tarif eder, çekirdek çizer,
  - ağır hesaplar (görüş hattı, geometri) çekirdeğin herkese açık fonksiyonlarıdır; büyük veri kutuya girip çıkmaz, eklenti tutamaçlarla çalışır,
  - eklentiler sunucuda da tarayıcıda da öldürülebilir bir worker'da ve bir bekçi zamanlayıcısıyla çalışır; hiçbir zaman ana iş parçacığında çalışmaz,
  - arayüz iframe'leri şu üçüyle birlikte kurulur: sandbox, iframe içinde CSP `default-src 'none'`, ana sayfada `frame-src 'none'`,
  - kare kare tepki gereken çizim worker'daki QuickJS'ten gelir (1 kare gecikme).

  Kutu küçük bir arayüzün arkasında tutulur, böylece ileride değiştirilebilir. Gerekçesi: `spikes/sandbox/RESULTS.md`.
- **"Dene ve geri al" mekanizması:** olay kaydı ve snapshot'lar. Her olay, onu üreten eklentiyle ve eklentinin sürümüyle etiketlenir.
- **Eklentiler şema ve migration bildirir.** Şemada her alanın görünürlüğü de bulunur.
- **Ajan bağlantısı:** ajan, MCP/CLI üzerinden şunlara erişir: sürüme uygun dokümanlar, elle yazılmış kısa bir AGENTS.md, tip kontrolünden geçen örnekler, saniyeler içinde koşan headless bir sahte masa, ve test masasına kurma.
- **Paylaşım:** git, npm ya da dosya ile.
- **Oyuncuların internetten bağlanması:** tünel ya da kendi sunucun gibi basit bir yol. Yöntem henüz açık.

## Route

1. **Çekirdek iskeleti, tek bir eklentiyle uçtan uca.** Sunucu otoriter durum, komut ve olay akışı, görünürlük projeksiyonu, olay kaydı ve snapshot'lar, eklenti yükleyici ve kapalı kutu. Bu katmanların hepsi tek bir eklentiyle (zar) uçtan uca çalıştırılır.
2. **Temel eklentiler ve katılım.** Harita, token, sohbet, sis eklentileri, GM ve oyuncu rolleri, linkle katılım, internet üzerinden bağlantı.
3. **Grupla ilk gerçek oturum.** **MILESTONE**
4. **Ajan yüzeyi.** Dokümanlar, örnekler, sahte masa, MCP/CLI, test masası ve tarayıcıdaki onay/geri alma ekranı.
5. **Dayanıklılık ve dışa aktarım.** Bozuk eklenti senaryoları, dışa aktarım.
6. **Ajanla özellik ekleme ve son kontrol.** Done means'in hepsi kontrol edilir. **MILESTONE**

**Bilinmeyenler:**
- telefonda 30 fps: çizim tarafının sorunu; gerçek cihazda ölçülmeli,
- internet bağlantısı yöntemi,
- kural API'sinin (gate / transform / notify) yeterince güçlü olup olmadığı.

**Arka plan:** `survey.md`.

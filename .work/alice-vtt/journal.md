# Journal

- **2026-12-01, kapalı kutu denemesi (artık tarihçe; aşağıdaki karar onu geçersiz kıldı)** (`spikes/sandbox/RESULTS.md`, iki bağımsız kontrolden sonra). Kutu kalıyor; uygulamada değişenler:
  1. Eklentiler sunucuda da tarayıcıda da öldürülebilir bir worker'da çalışır. QuickJS'in kendi sınırları bir kalıpta (`new Array(1e5).fill(1)`) sunucuyu 4 sn kilitledi ve belleği 1,5 GB şişirdi; tarayıcıda sekmeyi 4,3 sn dondurdu.
  2. Arayüz iframe'leri üç katmanla kurulur: sandbox, iframe içinde CSP, ana sayfada `frame-src 'none'`. Biri eksikse fetch, img, WebSocket ya da adres değişikliği ile veri sızıyor.
  3. API tutamaçlarla çalışır, büyük veri kutuya girip çıkmaz. Poligonları kutudan geçiren sis 19 ms ve takılmalı; tutamaçla yazılan sis 11 ms ve 60 fps.

  Telefonda 30 fps (Done means 6) bu ortamda karşılanmadı: yavaş CPU'da en iyi durum 20 fps, ve engel yazılımla yapılan çizim. Gerçek cihazda ve GPU'lu bir çizicide yeniden ölçülecek.

- **2026-12-01, çekirdek iskeleti.**
  - Tek paket, esbuild ile `dist/`e derleniyor; bu makinedeki Node TypeScript'i doğrudan çalıştıramıyor.
  - Çizici seçimi 2. adıma (harita) kaldı, çünkü zarın çizime ihtiyacı yok.
  - Gizli zarı sınamak için kimlik gerekti. Bu yüzden 2. adımdan GM/oyuncu linki, adla katılma, token ile geri dönme ve yeniden bağlanma öne çekildi; hepsi küçük.
  - Olay kaydı sonuçları (op) tutar, komutları değil. Yeniden oynatırken eklenti çalışmaz, böylece zar sonuçları ve kod değişiklikleri geçmişi değiştirmez.
  - Bağımsız kontrolde bulunanlar düzeltildi; her biri test edildi:
    - `__proto__` adıyla prototipe yazma,
    - manifest yolunun klasör dışına çıkıp GM anahtarını sızdırması,
    - tek bir bozuk eklentinin sunucuyu başlatmaması,
    - yırtık yazmada kayıt kaybı,
    - boş koleksiyonun gizli zarın varlığını ele vermesi.

- **2026-12-01, kutu kaldırıldı (kullanıcının kararı).** Eklentiler tam yetkiyle çalışır, güvenlik kullanıcıya bırakıldı.
  - Gerekçe: kutu, API tasarımını (tutamaçlar, çekirdek fonksiyonları), eklenti yazmayı ve hata ayıklamayı zorluyordu.
  - Kalanlar: otoriter durum, görünürlük filtresi, olay kaydı ve `ctx` API'si. Gizli bilgi garantisi, çekirdek ve yerleşik eklentiler içindir.
  - Done means 5 hata fırlatma ve geri almaya indi. Done means 4'ten "istenen yetkiler" çıktı, çünkü izin modeli yok.
  - Bitmiş çekirdekte yeniden yapım gerekiyor; rotanın 1. maddesi oldu.

- **2026-12-01, harita ve tokenlar.** Çizici Canvas 2D; sadece bir şey değişince çiziyor. Çizim harita eklentisinin içinde, yani WebGL'e geçmek çekirdeği etkilemez. Görsel erişimi "görünen bir kayıt hash'i içeriyorsa" kuralıyla; sis bunun üstüne kurulacak (GM'e tam harita, oyuncuya kendi kesilmiş parçaları). Tokenlar sürükleme bitince gönderiliyor; sürükleme sırasında gönderilmiyor, böylece log şişmiyor.

- **2026-12-01, sis.**
  - Sis GM'in açtığı hücrelerle çalışıyor (dinamik görüş hattı yok; spec bunu istemiyor, ileride bir eklenti olabilir).
  - Harita 512 px'lik karolara bölünüyor ve tam görsel sadece GM'de. Kısmen açık karolar sunucuda maskeleniyor (sharp, çekirdeğin `ctx.images`'ı üzerinden).
  - Görünürlük artık sadece yazma anındaki `visibleTo` değil, eklentilerin `see` kuralları da giriyor. Bu yüzden sunucu her bağlantının elindeki kayıtları takip edip fark gönderiyor.
  - Bulunan açık: sis açıkken yüklenen yeni harita, sis tepki verene kadar eski açık alana göre görünüyordu. Düzeltme iki katmanlı: komutun ve tepkilerin sonucu birlikte gönderiliyor, ve karolar ait oldukları haritayı taşıyor.
  - Bağımsız kontrolün düzelttirdikleri: ilk harita sis açılamadan oyunculara gidiyordu (sis artık haritasız da açılıyor); görsel kuralı sohbete yazılan bir hash'le aşılabiliyordu (artık sadece `asset` alanı); yüklenemeyen bir sis her şeyi açık bırakıyordu (artık oyuncular hiçbir şey görmüyor); ince ızgarada sis kaydı 64 KB'ı aşıyordu; geç yazmalar sessizce kayboluyordu.

- **2026-12-01, internet ve oturum hazırlığı.** Kullanıcı Cloudflare Quick Tunnel'ı seçti. Gerçek tünelle bir kez denendi (kullanıcının izniyle): WebSocket çalışıyor; telefondan atılan zar GM'e 100–140 ms'de ulaştı. Tünel adresi her açılışta değiştiği için kimlik ada bağlandı: aynı adla gelen, o ad masada değilse eski kimliğine döner. Oturum öncesi kontrolün bulduğu çökme yolları (tek bir `null` mesajı, büyük frame, bozuk istek satırı) kapatıldı; komutlara bağlantı başına hız sınırı kondu.

- **2026-12-01, gerçek oturum ertelendi (kullanıcının kararı).** Grupla oturum, son kontrolden önceye kaydı; Done means 1 değişmedi. Risk: oturumda çıkacak bir eksik eklenti API'sini değiştirirse, ajan dokümanları ve örnekler de değişir.

- **2026-12-01, ajan yüzeyinin ilk parçası.**
  - MCP yerine komut satırı (`npm run ext -- test`), çünkü her ajan kabuk çalıştırabiliyor.
  - Sahte masa gerçek `Table`'ı bellekte çalıştırıyor; sadece kayıt, saat, zar ve kimlikler değişiyor. Böylece senaryo canlı masayla aynı kodu sınıyor ve her seferinde aynı sonucu veriyor.
  - Senaryo, ajanın yazdığı `scenarios.ts`; adı GM'in okuyacağı "şu olunca → şu oluyor" cümlesi. Herhangi bir eklentinin hata fırlatması senaryoyu düşürür.
  - Ajanın eklentisi `workshop/`'ta yazılır, `extensions/`'ta değil: oraya yazılan, sunucu yeniden başlayınca onaysız kurulurdu.
  - Eklenti biçimi `AGENTS.md`'ye taşındı (tek yer); `CLAUDE.md` onu yükler.
  - Öneri akışı: ajan `propose` der, sunucu senaryoları canlı masadaki eklentilerle yeniden koşar, GM tarayıcıda "Kur"/"Reddet" der. Onaylanan eklenti `data/extensions/<ad>.json`'da saklanır ve aynı adlı yerleşik eklentinin yerine geçer. Arada başka bir kurulum olduysa onay sonuçları yeniler ve GM'den yeniden onay ister.
  - Taze bir ajan sadece `AGENTS.md` ile, tek cümlelik bir istekten 12 senaryolu inisiyatif eklentisini yazdı (`examples/initiative`). Belgedeki eksikleri (hata dönünce yazılanların atılması, varsayılan `visibleTo`'nun "herkes" olması vb.) onun eleştirisiyle kapandı.
  - Bağımsız kontrolün bulduğu: sunucudaki senaryolar canlı eklentilerle aynı modül örneğini paylaşıyordu (Node `data:` URL'leri önbelleğe alıyor); reddedilen bir öneri bile canlı veriyi bozabiliyor, sonsuz döngü masayı dondurabiliyordu. Senaryolar artık worker'da koşuyor ve süre dolunca öldürülüyor; sahte masada her masa kendi modül kopyasını yüklüyor.

- **2026-12-01, geri alma.**
  - Geri alma noktası sadece GM'in onayladığı önerilerde var; Done means 5'teki "her eklenti" ürünün kurma yolu olan öneriler olarak okundu. `extensions/` klasörüne elle konan eklenti için nokta yok (README'de yazıyor).
  - Geri alma, olay kaydını keser, kesileni silmez: `data/undone/` kayıtları ve geri alınan eklenti dosyalarını tutar.
  - Bağımsız kontrolün düzelttirdikleri:
    - geri alma sırasında eklentiler yeniden yüklenirken görünürlük kuralları kısa bir an yoktu (artık önce yüklenip durumla birlikte tek adımda değişiyor);
    - yarıda kalan geri alma masayı tutarsız bırakıyordu (artık `data/rollback.json` işareti, açılışta tamamlanıyor);
    - başarısız onay yarım kurulum bırakıyordu;
    - GM onay penceresindeyken olan işlemler sayılmıyordu (artık geri alma durup yeni kaybı gösteriyor).

- **2026-12-01, dışa aktarım.**
  - Dışa aktarım GM'in tarayıcısından (`GET /export`, sadece GM anahtarıyla), içe aktarım komut satırından (`npm run import`): dosya gizli bilgi taşıdığı için sadece GM alır; açmak yeni bir kurulumun sahibinin işi.
  - Dosya tek JSON: durum ve seq, durumda hash'i geçen görseller (base64), çalışan her eklentinin paketlenmiş kodu, oyuncuların id ve adları. Geri alma geçmişi, kayıt noktaları ve `undone/` girmez.
  - İçe aktarım sadece boş ya da olmayan bir klasöre yazar; önce yanına geçici bir klasöre yazıp sonra adını değiştirir. Hedefin yerleşiklerinden farklı olan eklentiler `data/extensions/`'a sabitlenir (geri alma noktası yok), aynı olanlar yerleşikten gelir.
  - GM ve oyuncu anahtarları yenilenir; oyuncular id'lerini korur, adla dönünce kendi tokenlarına kavuşur.
  - Duran bir eklenti varken dışa aktarım reddedilir: kodu dosyaya giremez, o bir görünürlük kuralıysa yeni kurulumda gizli bilgi açılırdı. Aynı sebeple içe aktarım, verisi olup kodu olmayan eklentiyi reddeder.
  - Bağımsız kontrol: verisi olup klasörü kaldırılmış eklenti dışa aktarımda geçip içe aktarımda reddediliyordu; artık dışa aktarımda reddediliyor. İçe aktarım, hedefte olup dosyada olmayan eklentileri de yazıyor.
  - Bilinen: farklı alice-vtt sürümleri arasında taşınan oyunda yerleşiklerin hepsi dosyadaki haliyle sabitlenir ve sonraki güncellemeleri almaz (GM arayüzde göremez, geri alamaz). Dışa aktarım bellekte kurulur ve sunucuyu kısa bir an bekletir; çok büyük görsellerde V8'in ~512 MB metin sınırı aşılabilir (temiz hata verir).

- **2026-12-02, ad: Theseus** (kullanıcının seçimi; Theseus gemisi paradoksu: her parçası değişebilen masa). Depo `theseus-vtt`, herkese açık. Koddaki ad, tarayıcı anahtarları (`theseus:`) ve dışa aktarım biçimi (`format: theseus`, `.theseus.json`) değişti; çalışma kaydı `.work/alice-vtt/` adıyla kaldı.

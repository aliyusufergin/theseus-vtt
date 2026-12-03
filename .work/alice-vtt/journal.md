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

- **2026-12-02, oturumdan önce üç iş (kullanıcı kabul etti).** Proje değerlendirmesinden: eklenti bildiriminde API sürümü ve bağımlılık (paylaşım başlamadan ucuz), ajanın arayüzü sınaması (Done means 4'ün arayüz özelliği için en büyük boşluk), görsel izninde her istekte bütün görünümü hesaplamamak. Taşıma mekanizması, disk temizliği ve seçici geri alma ihtiyaç gerçek kullanımda görülünce.

- **2026-12-02, performans ölçümü (bugünkü kod).** Kare hızı (`test/bench-client.ts`, 8000 px harita, 50 token, sis): dizüstü 60 fps; telefon emülasyonu (CPU 4×) medyan 60 fps ama p95 kare 50 ms (takılma). Sunucu: 8000 px harita yükleme 2050 ms, 1000×1000 sis açma 159 ms (ikisi de bu sürede bütün komutları bekletiyor); bir oyuncunun görünümü ~1 ms (60 kayıt), görsel isteği ~5 ms, token hareketi 0,12 ms. Görünüm hesabı kayıt sayısıyla doğrusal büyüyor; zar ve sohbet hiç silinmediği için uzun oturumda büyüyecek. Rotaya "uzun oturumda performans" eklendi (Done means 1 ve 6'nın parçası).

- **2026-12-02, eklenti sayısı ve dil.** Ölçüm (600 zar+mesaj): sadece komutu olan eklentiler maliyetsiz; `react`'li 30 eklenti hareketi 0,07 → 12 ms, `see`'li 30 eklenti görünümü 0,28 → 2,4 ms yapıyor (kayıt × kural × oyuncu). Kullanıcı Rust gibi bir dil değişikliğini sordu; önerilmedi: darboğazlar algoritmik (her kural her kayıtta), donmalar ağır işin sırada çalışmasından (görsel işleme zaten libvips), telefon takılması tarayıcı çiziminden; eklentiler JS olmak zorunda ve Rust çekirdek JS gömünce veri sınırı geçme maliyeti geri gelir. Yapı değişiklikleri rotanın 1. ve 4. maddelerine eklendi (kullanıcı kabul etti). Rust/WASM ancak görüş hattı gibi ağır hesaplarda tek parça olarak.

- **2026-12-02, eklenti bildirimi (rota 1).**
  - Manifest: `api: 1` zorunlu (başka değer ya da eksik: eklenti durur, GM'e sebebiyle). `needs: [ad]` isteğe bağlı; eksik bağımlılıkta eklenti çalışmaya devam eder, GM'e bir kez "missing" durumuyla söylenir (dışa aktarımı engellemez).
  - Kurallarda `react` için `reactTo`, `see` için `seeWhen` zorunlu (`['*']` serbest ama yavaş). Ölçüm: 30 tepki eklentisi hareketi 11,5 → 0,06 ms; 30 görünürlük kuralı görünümü 2,1 → 1,3 ms (kalan, kayıt başına alan kontrolü; rota 4).
  - Senaryolar eklentiyle birlikte taşınıyor (`ExtensionSource.scenarios`; yerleşiklerde klasördeki `scenarios.ts`, onaylananlarda öneriyle gelen). Bir öneri, başkalarının `needs`'inde olan bir eklentiyi değiştirirse onların senaryoları da koşar; GM kutusunda ayrı başlıkla görünür. `ext test` de aynısını yapar.
  - Durdurulmuş eklentinin `see` kuralı artık çağrılmıyor (verisi varsa `blind()` zaten oyuncuları kör ediyor).
  - Sınır: bağımlılık sadece adla; aynı adlı ama farklı arayüzlü bir yerine geçen, ancak bağımlıların senaryolarıyla yakalanır. Arayüz bağımlılığı (`table.use('map')`) senaryolarla sınanmıyor; rota 2.
  - Bağımsız kontrolün düzelttirdikleri: `api`'siz kaydedilmiş eklentiler (onaylananlar, dışa aktarılanlar, geri alma kopyaları) yeni kodda duruyor ve oyuncuları kör ediyordu; artık `api` yoksa eski eklenti sayılıyor, `reactTo`/`seeWhen` `['*']` kabul ediliyor (zorunluluk sadece yeni eklentilerde: öneri ve `ext test`). Görünürlük kuralı olan ya da kuralları hiç okunamayan bir eklenti durursa, verisi olmasa da oyuncular hiçbir şey görmüyor (önceden sadece verisi varsa). Bağımlılar zincir boyunca bulunuyor. Öneri, eksik bağımlılıkla gelirse reddediliyor; kurulumda önce bağımlı olunan kuruluyor.
  - Bilinen: çözülen "eksik" uyarısı GM ekranından kalkmıyor (bildirimler hiç temizlenmiyor).

- **2026-12-02, ajanın arayüz sınaması.**
  - Ayrı bir sahte istemci yazılmadı: senaryonun bıraktığı sahte masa, gerçek sunucu koduyla (`startServer({ existing })`) ve gerçek istemciyle açılıyor; böylece ajanın gördüğü, masada göreceğiyle aynı kod.
  - Bakılan an her senaryonun sonu; arayüzde tıklama senaryolanmıyor (gerekirse sonra). Senaryoda oyuncu yoksa "Oyuncu" adlı biri ekleniyor ki oyuncu görünümü de görülsün.
  - "Çizdi mi": tuval çizim çağrılarında yığındaki en içteki `/ext/<ad>.js` kaydediliyor. Panel boş ya da çizmemiş olmak hata sayılmıyor (GM'e özel panel oyuncuda boş olabilir); sadece sayfa hatası düşürür. Asıl kontrol ajanın görüntülere bakması.
  - Tarayıcı açılamazsa `ext test` ve `propose` başarısız olur (`--no-ui` ile atlanır, AGENTS.md ajandan GM'e söylemesini istiyor). Sunucudaki öneri yeniden koşumu arayüze bakmıyor; GM'e görüntü göstermek ileride düşünülebilir.
  - Süre: yerleşiklerin 8 senaryosu ~9 s, inisiyatifin 12 senaryosu ~12 s.

- **2026-12-02, görsel izni.** Kural aynı (görebildiği bir kaydın `asset` alanında geçen görsel), ama sadece o hash'i taşıyan kayıtlar için `visible()` soruluyor. Hash → kayıt dizini kurulmadı: tarama alan karşılaştırması kadar ucuz (1537 kayıtta 0,07 ms); kayıt sayısı on binlere çıkarsa dizin düşünülür. Çekirdek testi, her görsel için sonucun oyuncunun bütün görünümüyle aynı olduğunu sis kapalı, yarı açık ve açıkken kontrol ediyor.

- **2026-12-02, harita ve sis bekletmesi.** Görsel işi zaten libvips'te (olay döngüsü dönmeye devam ediyor); bekleme, komutların sırayla çalışmasından. Karolar ve sis maskeleri artık paralel kodlanıyor. 8000 px haritanın kalan ~1,1 s'si yarı yarıya JPEG açma (tek iş parçacığı) ve kodlama. Bunu sıranın dışına almak kural API'sini değiştirirdi (komut ortasında sırayı bırakmak ya da ayrı "hazırlık" aşaması; ajanların yazacağı kodda yarış hatası riski). Seçilmedi: sahne değişiminde bir kez ~1 s bekleme Done means 1'in "yaklaşık bir saniye"sinin içinde. Gerçek oturumda rahatsız ederse yeniden açılır.

- **2026-12-02, uzun oturum.** İki saatlik birikim (5 oyuncu, 400 zar, 400 mesaj, 3000 hareket, sis, iki harita) sunucuda sorun değil: hareket maliyeti kayıt sayısından bağımsız (delta sadece değişen kaydı süzüyor), tam görünüm yalnız bağlanırken ve sis değişince hesaplanıyor. Bu yüzden "görünürlük sadece değişen kayıtlar için" maddesi rotadan çıktı; kayıt sayısı on binlere çıkarsa geri gelir. Zar ve sohbet hiç silinmiyor ama iki saatte ~1 MB kayıt, sorun değil.
- **2026-12-02, telefonda takılma.** Sebep çizimdi: her karede bütün harita karoları ve sis yeniden çiziliyordu. Harita artık en son "sadece benim katmanım değişti" diyen z'nin altını önbellekte tutuyor; token katmanı `redraw(10)` diyor. Kaydırma ve yakınlaştırmada önbellek her karede yeniden kuruluyor (eskisi kadar iş). WebGL maddesi gerçek telefon takılırsa diye rotada kalıyor.

- **2026-12-02, yavaş eklenti.** Süre duvar saatiyle ölçülüyor, `ctx.images` işinin sürdüğü zaman düşülüyor (görsel işi çekirdeğin; harita ve sis bu yüzden yavaş sayılmıyor). Görünürlük kuralı her çağrıda ölçülmüyor (kayıt başına iki saat okuma, ucuz işi ikiye katlardı): bir oyuncunun tam görünümü 30 ms'yi geçerse kurallar tek tek ölçülüp suçlu bulunuyor (en çok dakikada bir). Tarayıcıdaki çizim katmanı eklenti başına ölçülmüyor: harita katmanın hangi eklentiden geldiğini bilmiyor; ajanın arayüz sınaması kimin çizdiğini görüyor ama süresini değil. Gerekirse sonra.
- Sahte masadaki arka plan kayıtları `_arka_plan` adlı, eklenti olmayan bir alanda; senaryoların "değişenler"ine girmiyor ama `t.view` içinde görünüyor (AGENTS.md söylüyor).
- Bağımsız kontrol (kilometre taşı öncesi, 457fab1'den beri): sızıntı ya da veri bozulması yok. Düzeltilenler: yeniden bağlanınca hata/yavaşlık bildirimleri kayboluyordu (artık `Table.notices()` ile karşılamada yeniden geliyor, eklenti yeniden kurulunca ya da geri alınınca siliniyor); canlı masada tek bir GC duraklaması "yavaş" alarmı verebiliyordu (artık aynı eklentinin art arda iki yavaş çağrısı, sahte masada bir); sis maskeleri tamamlanma sırasıyla yazılıyordu (artık karo sırasıyla); ekran görüntüsü klasörü sabitti (artık her çalıştırmada yeni); zaman aşımına uğrayan senaryoya arayüzle bakılıyordu; arka plan kayıtları `t.view`'da görünüyordu ve geçerli bir eklenti adıyla çakışabilirdi; arayüzün gönderdiği komuttaki hata sayılmıyordu.
- Kontrolün kabul edilen bulgusu: görsel işi sürerken geçen zamanın tamamı düşülüyor, o arada eklentinin kendi hesabı da; nadir, AGENTS.md "ctx.images'ı beklerken geçen zaman sayılmaz" diyor. "Yavaş" bildiriminde de "Geri al" düğmesi kaldı (rota böyle istiyordu; tıklayınca önce neyin kaybolacağı gösteriliyor).

- **2026-12-02, kapsam genişledi (kullanıcının kararı).** Eklenenler: performans taahhüt oldu ve tek ölçüm komutuyla korunacak; telefon ve bilgisayar uygulaması (önce PWA ve Electron; mağazalar sonraki iş); GM'in masayı açtığı bilgisayar uygulaması (kolay kuruluma ilk adım; tam kolay kurulum yine sonraki iş); füzyon: ajan çekirdek ve eklentileri birleştirip masaya özel hızlı sürüm çıkarır. Kullanıcı füzyonun çekirdeğe dokunmasını istedi ("her şeyi birleştiriyor"); bu yüzden füzyonlu sürümde gizli bilgi garantisi GM'in sorumluluğu, standart sürüm değişmez ve masa ona tek tıkla döner. Oyuncu cihazında hesaplama sadece ölçümlü öneri. Repoyu profesyonel hale getirmek rota 2. Gerekçe sırası: kullanıcı gerektirmeyen maddeler (repo, performans, uygulamalar) grup oturumunu beklemeden ilerliyor.

- **2026-12-02, tek ölçüm komutu.** `npm run bench` eski üç betiğin (bench-fog, bench-session, bench-client) yerini aldı; ~30 s. Kayıt makineye bağlı (`bench/baseline.json`, CPU modeli + Node sürümü); başka makinede karşılaştırma gösterilir ama hüküm verilmez. Gerileme eşiği %30 ve ölçü başına gürültü tabanı. Görünüm ölçümü ısınmasız 30 örnekte 0,85–2,1 ms oynuyordu, ısınma + 300 örnekle kararlı. CI'da koşmuyor (makineler değişken). Bir koşu `/tmp`'ye yüzlerce MB yazıyordu ve kotayı doldurdu; testler, ölçümler ve sunucudaki öneri koşuları artık geçici klasörlerini siliyor (öneri işçisi `THESEUS_TMP` altında, işçi nasıl biterse bitsin).
- **2026-12-02, oyuncu cihazında hesaplama (değerlendirme, kullanıcıya öneri).** Bugün cihazda: çizim, sürüklemede yerel önizleme (sunucu onayına kadar), harita kaydırma/yakınlaştırma. Sunucuda kalmak zorunda: görünürlük, sis maskeleri, zar, komut doğrulama (gizli bilgi ve güven). Ölçümde asıl sorun ters yöndeydi: telefon 8000 px haritanın 256 karosunu birden açıyordu (~256 MB). Düzeltildi (aşağıda). Kalan seçenekler, hiçbiri şimdi gerekli değil: (a) GM'in tarayıcısı haritayı kendisi kessin (GM her şeyi zaten görüyor), sunucudaki ~1,2 s yükleme beklemesi kalkar; karmaşık, GM telefondaysa yavaş; (b) ölçüm, alan şablonu, yol bulma, herkese açık duvarlarla görüş önizlemesi gibi işler eklentilerin `ui.ts`'inde cihazda yapılabilir, yalnız oyuncunun zaten aldığı veriyle; (c) WebGL çizimi, gerçek telefon takılırsa.
- **2026-12-02, genel bakış karoları.** 2048 px'ten büyük haritalara çeyrek çözünürlükte genel bakış (`o<col>-<row>`, `scale: 0.25`, sahnede `overview`). Tarayıcı yalnız görünen karoları yüklüyor, uzaktayken genel bakışı çiziyor, görünmeyen 48'den fazla karoyu bırakıyor. Hangi katmanın çizileceğine sahne karar veriyor (harita ve sis önbelleği aynı seçmeli; oyuncuda genel bakış karoları çoğunlukla sisin maskeli kopyası). Her genel bakış karosu yalnız kendi bölgesinden küçültülüyor (komşu sisli alan sızmasın, sis kuralı karoyu dikdörtgeninden yargılayabilsin); küçültmenin karıştırdığı pikseller yüzünden maskeler `RESAMPLE_REACH` (4) piksel taşıyor. Ölçüm: tam katı olmayan küçültmede sınır pikseline 36'ya kadar sızma, tam katlıda 14; test bunu yakalıyor (pay 0 iken düşüyor). Telefonda sığdırılmış görünüm 256 → 16 karo, sisli masada 81 → 9; harita yükleme 1040 → 1250 ms (kabul edildi).
- **2026-12-02, bağımsız kontrol (genel bakış ve ölçüm adımları).** Bulunan sızıntı, öncesinden beri vardı: sis maskesi zaten JPEG olarak sıkıştırılmış karoya uygulanıyordu; sisli piksellerle aynı 16×16 JPEG bloğundaki görünür pikseller sisin altındakinin izini taşıyordu (iki haritada 22 düzeye kadar fark). Maskeler artık JPEG karoda bu blokları bütünüyle, bir piksel fazlasıyla kaplıyor (`JPEG_BLOCK`); bedeli, açık alanın sis kenarının 16 px'e kadar kararması. Kayıpsız ana karo saklamak (iz bırakmadan maskelemek) disk ve kesme süresini katlayacağı için seçilmedi. Test: sis altı farklı iki JPEG haritası oyuncuya piksel piksel aynı görünüyor (düzeltme kapalıyken düşüyor). Ayrıca düzeltilenler: yüksek DPI telefon tam karolara çok erken geçiyordu (eşik artık CSS pikseli); CHANGELOG'da var olmayan etikete bağlantılar; look/tunnel/shots betiklerinin ve Ctrl-C ile kesilen ölçümün klasörleri; başlayamayan işçinin klasörü; `--save --no-browser` tarayıcı ölçümlerini siliyordu (artık eskileri korunuyor). Kabul edilen: yakınlaşırken, oyuncunun haritadaki tam karosu gelmeden sis önbelleği genel bakışı bırakırsa kısa bir boşluk görünebilir.

- **2026-12-02, uygulamalar.**
  - **Telefon (PWA):** sunucu manifesti oyuncuya göre veriyor: başlangıç adresi oyuncu linki, çünkü iPhone'da ana ekran uygulaması tarayıcının deposunu paylaşmıyor; oyuncu aynı adı girip kimliğine dönüyor. GM anahtarı hiçbir manifeste girmiyor.
  - **Service worker:** yalnız sayfa açılışlarına bakıyor. Masa kodunu, durumu ve görselleri hiç önbelleğe almıyor; erişilemeyince ya da arada 5xx dönünce açıklama sayfası gösteriyor. Chrome'da statik yönlendirmeyle karolar worker'a hiç uğramıyor.
  - **Sınır (spec varsayımı güncellendi):** Android tam kurulumu yalnız https'te yapıyor, yani tünelde; tünel adresi her açılışta değişiyor, kurulan uygulama bir oturum geçerli. Kalıcı adres (adlandırılmış tünel, alan adı) kolay kurulum işine kalıyor.
  - **Bilgisayar:** Electron, aynı sunucuyu süreç içinde çalıştırıyor (`src/server/host.ts`, `npm start` ile ortak). Veri kullanıcının uygulama klasöründe (`places.ts`); ajan komut satırı da oraya bakıyor ve GM anahtarını göndermeden önce portta gerçekten o masanın olduğunu manifestle doğruluyor (çökmeden kalan `server.json`).
  - **Uygulamada güvenlik:** masa sayfaları Node'a erişemiyor; IPC yalnız başlangıç sayfasından. Dışarı giden linkler tarayıcıda açılıyor, izinlerden yalnız panoya yazma açık. Tek örnek kilidi, aynı veriyi iki sunucunun açmasını önlüyor.
  - **Paketleme:** asar kapalı (esbuild ikilisi ve işçi dosyası doğrudan çalışsın). Linux'ta AppImage yerine deb, çünkü yeni Ubuntu'da Chromium kum havuzu AppImage'da açılmıyor. macOS ad-hoc imzalı, Windows imzasız; uyarılar README'de.
  - **Bağımsız kontrolün düzelttirdikleri:**
    - deb paketi maintainer'sız oluşmuyordu;
    - AppImage açılmıyordu;
    - mac paketi hiç imzalanmıyordu;
    - mac'te Finder'dan açılan uygulama Homebrew'daki cloudflared'i bulamıyordu;
    - eski tünel adresi Cloudflare hata sayfası döndürüyordu;
    - eski `server.json` yüzünden ajan GM anahtarını başka porta yollayabiliyordu;
    - port doluyken WebSocket sunucusunun tekrarladığı hata süreci düşürüyordu (`npm start`'ı da);
    - service worker her isteğin önündeydi.
  - **Kabul edilen, düzeltilmeyen:**
    - uygulama çökerse cloudflared yetim kalabiliyor; PID dosyasıyla öldürmek başka bir süreci vurma riski taşıyor;
    - Wi-Fi değişirse GM ekranındaki yerel adresler eskiyor;
    - GitHub artifact'ları 14 gün tutuluyor: kalıcı yer bir sürüm (kullanıcı onayı bekliyor).
  - **Windows (CI'da bulundu):** masa kaydı Windows'ta hiç yazılamıyordu: `fsync` dosyanın yazma için açık olmasını istiyor. Yani `npm start` de Windows'ta çalışmıyordu. Düzeltildi; CI artık çekirdek testlerini ve senaryoları Windows'ta da koşuyor.

- **2026-12-02, füzyon: aynı davranışın kanıtı (rota 3, ilk dilim).**
  - Füzyon çekirdeğe dokunabildiği için kanıt füzyonlu sürümün kodunda değil, standart üründe duruyor. Sürüm dışarıdan, ağ protokolüyle sınanıyor.
  - **Sözleşme:** sürüm klasörü `dist/server/main.js` ve `extensions/` içeriyor. Sunucu aynı komut satırını (`--port`, `--data`, `--extensions`, `--test`) ve aynı ağ protokolünü konuşuyor. Masadaki eklentileri aynı ad ve sürümle bildiriyor. Aynı veri klasörünü okuyup yazıyor, böylece standart sürüm onu açabiliyor.
  - **`--test`:**
    - zar, saat ve kimlikler kontrollü; oyuncular p-1, p-2…;
    - 400 arka plan kaydı;
    - yalnız GM anahtarıyla açılan `/test` uçları;
    - komut hızı sınırı yok;
    - yalnız 127.0.0.1'den erişilebilir, tünelle açılmaz.
  - **Kanıtın iki parçası:**
    1. `RemoteTable` (`src/agent/remote.ts`) sahte masanın ağ üzerinden çalışan eşi. Masadaki her eklentinin senaryosu, her biri ayrı bir sürüm sunucusunda koşuyor. GM'in sonradan kurduğu eklentiler de koşuyor; masanın `data/extensions` klasörü kopyalanıyor.
    2. Uçtan uca test `THESEUS_BUILD` ile o sürüme karşı koşuyor. Sonunda standart sunucu aynı veriyi açıyor ve GM ile oyuncu masayı aynen görmeli: standarda dönüşün kanıtı.
  - **`npm run fuse -- check`:** ikisini de koşuyor.
  - **Yakalama testi (`test/fusion.test.ts`):** kopyalanmış standart sürüm geçiyor. Üç bozuk kopya ayrı ayrı yakalanıyor: gizli zarı herkese gösteren zar, herkese her şeyi gösteren çekirdek, farklı eklenti sürümü.
  - **Yan değişiklikler:** sahte masa sınıfı `MemoryTable` oldu. `FakeTable` artık senaryoların gördüğü arayüzün adı (eski senaryolar aynen derleniyor). Protokole `sync` mesajı eklendi: bir bağlantıya o ana kadar gönderilenlerin gittiğini bekletmek için.
  - **Sınırlar:**
    - çekirdek birim testleri (`npm test`) iç yapıyı sınadığı için füzyonlu sürüme uygulanmıyor; gizli bilgi kanıtı ağ düzeyinde;
    - ajan arayüz bakışı (ekran görüntüsü) uzak masada yok; arayüz uçtan uca testle sınanıyor.

- **2026-12-02, füzyon: ölçüm, öneri, çalıştırma, dönüş (rota 3, tamamlandı).**
  - **Ölçüm** kara kutu: `npm run bench`'in ağ ve tarayıcı kısmı artık sunucuyu ayrı süreç (`--test`) olarak açıp yalnız protokolden ölçüyor; `--build <klasör>` aynı ölçümü standart, füzyon, füzyon, standart sırasıyla koşup yan yana veriyor. Tek koşu, değişmemiş bir kopyayı %19 hızlı gösterdi; bu yüzden harita değiştirme 3 kez ölçülüyor ve sıra dönüşümlü.
  - **Öneri:** `fuse propose` denetimi (senaryolar ve uçtan uca) ve ölçümü koşup sürümü `POST /fusion` ile masaya yolluyor; `data/builds/<id>/`. Denetim geçmezse göndermiyor.
  - **Çalıştırma:** seçim `data/build.json`. Masayı açan `host.ts` (standart kod) sürümü `--fused <id>` ile çocuk süreç olarak aynı port ve veriyle başlatıyor; Electron'da `ELECTRON_RUN_AS_NODE`. Sürümün `node_modules`'u kurulumunkine bağlantı (junction).
  - **Dönüş** her durumda standart koddan: GM düğmesi (sürüm 75 koduyla çıkar), uygulama menüsü (host çocuğu durdurur), `npm start -- --standard`, sürüm çökerse ya da açılmazsa kendiliğinden (neden kutuda yazar). GM düğmesi sürümün kodunda olduğu için tek güvence değil; menü ve `--standard` ondan bağımsız.
  - **Güncelleme koruması:** her sürüm, önerildiği standart sürümün parmak izini (`dist/server/main.js` sha256) taşıyor. Theseus güncellenirse eski sürüm veriyi açmıyor, masa standartla açılıyor, yeniden seçilemiyor (yeni bir denetim gerekiyor). Sebep: yeni veri biçimini eski kod bozabilirdi.
  - **Bağımsız denetimden düzeltilenler:**
    - Takılan sürüm dönüşü kilitliyordu; şimdi 5 sn sonra SIGKILL.
    - Kapanan sunucunun yarım işleri, yeni sürecin açtığı kayda yazabiliyordu (aynı seq, masa açılmaz). Şimdi kapanışta kuyruk 5 sn'ye kadar bitiriliyor, sonra `Table` hiç yazmıyor.
    - Açılış zaman aşımında çocuk süreç ölmeden standart açılıyordu; başka portta açılan sürüm kabul ediliyordu.
    - Kimliksiz/`..` "Reddet" veri klasörünü silebiliyordu; kimlik doğrulanıyor, `node_modules` bağlantısı önce ayrı siliniyor.
    - Parmak izi masanın değil, ajanın Theseus'una bağlanmalıydı: öneri ikisi farklıysa reddediliyor.
    - Öneriden sonra kurulan/geri alınan eklenti sürümü bayatlatıyor (açılışta ve onayda).
    - Denetlenen dosyalar gönderilenle karşılaştırılıyor.
    - Standarda dönüş başarısız olursa (port dolu) başka portta açılıyor.
  - **Bilerek kalan:**
    - Çekirdeğin birim testleri füzyonlu sürüme uygulanamıyor. Gizli bilgi dışarıdan sınanıyor: senaryolar ve uçtan uca ağ trafiği (FUSION.md'de yazıyor).
    - Öneriyi gönderen CLI'nin bildirdiği denetim sonucu masada yeniden koşulmuyor (dakikalar sürer). Ajan GM'in kendi makinesinde, GM anahtarıyla çalışıyor.
    - `POST /fusion` GM anahtarı olan herkese açık, eklenti önerisiyle aynı güven düzeyi.
    - Takılan sürümde GM ekranındaki düğme çalışmaz; menü, Ctrl-C ve `--standard` çalışır.
    - İkinci denetimden: füzyonlu sürümdeyken eklenti kurma ve geri alma reddediliyor ("önce standart sürüme dön"), çünkü sürümün paketlediği eklentiler geri almayı izlemiyordu. Eklenti karşılaştırması iki tarafta aynı işlevle (`Fusions.installedNow`) yapılıyor. Çocuğu öldürme süresi (10 sn) kendi kapanışından (5 sn) uzun. Standarda dönüş başarısızsa uygulama menüsü bunu söylüyor ve "Yeniden dene" sunuyor.
  - **Bulunan:** `RemoteTable` oyuncuları aynı anda bağlıyordu; yük altında kimlik sırası karışıp senaryo düşüyordu. Katılmalar sıraya kondu.
  - **Sınırlar:**
    - Ajanın gerçek bir hızlandırma yapıp yapamayacağı denenmedi (rota 4). Bugünkü darboğazlar çoğunlukla harita kesme ve tarayıcıda çizim: harita kesme sharp'ta, çizim tarayıcıda; füzyonun kazancı sınırlı olabilir.
    - Electron'da `confirm()` ekransız (headless) modda uygulamayı düşürüyor; testte sayfada karşılanıyor. Gerçek ekranda olağan iletişim kutusu.
    - Füzyonlu sürümdeyken yeni füzyon önerisi kabul edilmiyor (önce standarda dönülmeli). Eklenti önerileri ise sürümün kendi koduyla işleniyor.

- **2026-12-02, son kilometre taşı provası (rota 3): taze ajanlarla özellik ve füzyon.**
  - **Özellik:** taze bir ajana yalnız GM cümlesi verildi ("büyü alanları haritada daire olsun, GM'in gizlileri oyunculara gitmesin"). 8 senaryolu `spell-areas` yazdı ve deneme masasına önerdi. Kurulunca canlı masada GM açık ve gizli daire çizdi; telefondaki oyuncu yalnız açığı gördü, gizli olan ağ trafiğinde de yok. `examples/spell-areas` olarak saklandı (CI'da koşuyor).
  - **Füzyon:** taze bir ajana "masayı hızlandır" dendi. Harita kesmeyi şeritli çözmeyle paralelleştirdi; karolar bayt bayt aynı. Öneri yoluyla: 8/8 senaryo, uçtan uca deneme geçti; harita değiştirme 1268 → 1026 ms (%19), diğer ölçümler fark yok. GM onayladı, füzyonlu sürümde harita yüklendi, standarda dönünce masa aynı.
  - **Bulunan ve düzeltilen:** son düzeltmeden sonra füzyonlu sürümde eklenti kurmak yasaklanmıştı; uçtan uca deneme sürümü o kipte başlatıp eklenti kurduğu için `fuse check` her sürümde düşüyordu. Ben bu dalı son değişiklikten sonra koşmamıştım; ajan buldu. Deneme artık sürümü önce düz sunucu, sonda `--fused` olarak açıyor. CI'a `fuse init` + derleme + tam `fuse check` adımı eklendi.
  - **Talimat düzeltmeleri** (ajanların notlarından): workshop'tan import yolu, sisin `x, y`'yi sol üst köşe okuması, `table.users`'ta GM, `mount`'un `{ api, cleanup }` dönmesi, `t.list` biçimi, `propose`'un sebepsiz ret mesajı; FUSION.md'de `init --data`, Chromium, neyin hızlanabileceği (hareket yerelde ~1 ms; kazanç görsel işte), kayıt sırası, esbuild'in import'ları öne alması.
  - **Son bağımsız kontrol** (zorunlu düzeltme yok) üzerine:
    - uçtan uca denemede sürüm `--fused` kipine geçince Bora masayı yeniden açıyor ve aldığı tam durum gizli işaretler için taranıyor;
    - FUSION.md'ye yönetici yetkisi olmadan Chromium kurma yolu eklendi;
    - harita hazır olmadan kaldırılan panelin katman bırakması düzeltildi (tokens ve örnek);
    - örnekte oyuncu başına 50 daire sınırı ve senaryosu eklendi (0.1.1).
  - **Açık kalan (not):** arayüz etkileşimi (haritaya dokunma) senaryoyla sınanamıyor; ajan geçici kodla denedi. Gerekirse sonraki iş.

- **2026-12-02, "yapılmayacaklar" düzeltildi (kullanıcı).** Mağazalar, barındırılan servis, tam kolay kurulum, eklenti mağazası, 3D ve seçerek geri alma "hiç" değil, "ilk sürümde değil" demekti; spec'te ayrı bölüm oldu. Gömülü yapay zekâ sohbeti, kapalı kutu/izin modeli, ortak masa ekranı ve oyun sistemi kuralları "yapılmayacaklar"da kaldı.
- **2026-12-02, kayıt depoya giriyor (kullanıcı).** Geliştirme Mac'te sürecek; `.work/` artık depoda (herkese açık). Göndermeden önce tarandı: e-posta, anahtar, yerel adres, makine yolu yok. Bundan sonra kayda gizli bilgi yazılmaz.
- **2026-12-02, native uygulamalar sonraya (kullanıcı).** "İlk sürümde değil" listesine eklendi. Bugünkü gerekçe: sunucu ve eklentiler Node/JS; Electron aynı kodu üç sistemde değiştirmeden çalıştırıyor. Bedeli ~130 MB kurulum ve bellek. Tauri ara yol: küçük dosya, ama Node'u yanında taşıması gerekir ve üç farklı tarayıcı motorunda çizim hızı ayrı sınanmalı.
- **2026-12-02, kalıcı internet adresi (kullanıcı seçti).** Quick Tunnel'a ek olarak Tailscale Funnel ve Cloudflare adlı tünel; ikisi de kalıcı adres verir, Android'deki kurulu uygulamanın tek oturumluk kalma sorununu da çözer. Port yönlendirme (teknik, https yok, ev ağını açar) ve Tailscale özel ağı (her oyuncu kurmalı) seçilmedi. Gerçek hesap ve cihaz gerektiği için Mac'te yapılacak.

- **2026-12-02, Mac'te kurulum doğrulandı.** Node 26 (≥22 yetiyor), `npm ci`, Chromium. typecheck, `npm test` 42/42, `ext test` 8/8, örnekler 21/21, e2e ve masaüstü denemesi geçti.
  - **Kare ölçümü değişti:** başsız Chromium Mac'te ekranın kare saatini almıyor; boş sayfada da, görünür pencerede de 10 fps. Eski ölçüm (rAF aralıklarının p95'i) orada 117 ms gösteriyordu, yani masayı değil makineyi ölçüyordu. Denenip tutmayanlar: vsync kapatma, GPU/Metal/SwiftShader ayarları (SwiftShader kararsız), arka plan kısmasını kapatma, görünür pencere. Şimdi tarayıcı kare sınırı kapalı açılıyor. Ölçülen, her sürükleme adımını çizen karenin süresi; aradaki boş kareler sayılmıyor. 20 ms = 50 fps, 33 ms = 30 fps. M4 Pro'da dizüstü ~2 ms, telefon emülasyonu (CPU 4×) 17–21 ms.
  - **Mac'in ölçüm kaydı alınmadı:** makine yüklüyken (GeForce NOW açık) sunucu ölçümleri iki katına çıktı. İlk koşuda Linux kaydından hızlıydı, sonrakilerde yavaş; sunucu koduna dokunulmadı. Linux kaydı (`bench/baseline.json`, N150) yerinde.

- **2026-12-02, gerçek telefonda kare hızı (Done means 6).** `npm run bench -- --android`: telefonun tarayıcısı masaya Bora olarak katılıyor, token'ını dokunuşla (CDP touch) 3 × 60 adım sürüklüyor; token'ın gerçekten taşındığı kontrol ediliyor. Kareler ekranın saatine bağlı, yani sayı oyuncunun gördüğü. Realme RMX3311 (Snapdragon 888, Android 15, Brave): medyan 17,1 ms, **p95 18,9 ms (53 fps)**, en uzun 21 ms. Hedef 30 fps tutuyor. Telefon üst sınıf (2021), orta sınıf bir telefonda ölçülmedi. Sonuç baseline'a yazılmıyor, çünkü cihaza bağlı.
  - Playwright'ın `_android.launchBrowser`'ı kullanılmadı: Chrome'da "komut satırı" bayrağı istiyor ve Chrome yoksa sonsuza dek bekliyor. Bunun yerine tarayıcı `am start` ile açılıyor, `chrome_devtools_remote`'a `adb forward` + `connectOverCDP` ile bağlanılıyor.
  - Aynı adımda: bench `kill` ile durdurulunca sunucusunu ve geçici klasörünü bırakıyordu; artık bırakmıyor.

- **2026-12-02, kalıcı adres: Tailscale Funnel (rota 3'ün yarısı).**
  - `tailscale funnel <port>` ön planda çocuk süreç olarak çalışıyor (`--bg` değil). Süreç ölünce Funnel da kalkıyor. Masa zorla öldürülür ya da çökerse tünel süreci yaşamaya devam ediyor; numarası `data/tunnel.pid`'de duruyor ve masa bir sonraki açılışta onu kapatıyor (yalnız hâlâ tailscale/cloudflared ise). Arada Funnel açık kalıyor, ama boş bir portu gösteriyor. Gerçek denemede başarısız koşudan sonra da "No serve config".
  - Bağımsız kontrolün düzelttirdikleri: masa başka porta geçince (fused dönüşünde EADDRINUSE) tünel eski portu, yani başka bir programı internete açık tutuyordu; artık yeni porta yeniden açılıyor (eski hata, cloudflared'da da vardı). GM'in kendi `tailscale serve/funnel` ayarı varsa (`funnel status --json` boş değilse) masa açılmıyor ve söylüyor. Adres yalnız "Available on the internet" satırından okunuyor. İzin bekleme notu süreç ölünce kalmıyor.
  - CLI, PATH'te yoksa Mac/Windows uygulamasının içinden bulunuyor (`tailscaleCli`). Adres, Funnel çıktısındaki `*.ts.net` (bilgisayarın tailnet adı).
  - GM'den gerekenler (`tunnelNeed`): Funnel'a ağda izin (Tailscale'in verdiği login.tailscale.com linki; o beklerken süreç açık kalıyor, izin verilince adres geliyor), oturum açma, kurulum. Uygulama bunları iletişim kutusunda sayfa linkiyle söylüyor.
  - Menü: Kapalı / Geçici adres (Cloudflare) / Kalıcı adres (Tailscale). Seçim hatırlanmıyor: masayı internete açmak her oturumda GM'in kendi seçimi.
  - Eski hata bulundu ve düzeltildi: program yokken (ENOENT) Node `exit` olayını göndermiyor; tünel "açılıyor" durumunda kalıyordu ve yeniden denenemiyordu (cloudflared'da da).
  - Gerçek deneme (kullanıcı onayıyla, boş deneme masası): `tunnel-check --tailscale`. GM ve telefon emülasyonu bağlandı. Zar, 22 karo, sis çalıştı. Zarın GM'e gelmesi 240–420 ms. Funnel masayla birlikte kapandı. Betik 20 karo bekliyordu, oysa genel bakış karoları gelince 22 oluyor; GM'in sayısıyla karşılaştıracak şekilde düzeltildi.
  - Güvenlik (kullanıcıya anlatıldı): internete yalnız masanın portu açılıyor. Anahtarsız biri yalnız istemci kodunu alabiliyor. Anahtarlar 144 bit. Hız sınırı yok. Adres sertifika kayıtlarından bulunabilir. Adres makine adını içeriyor; kullanıcı Tailscale panelinden değiştirebilir.
  - Kurulu PWA'nın kalıcı adresle oturumlar arasında çalışması gerçek telefonda denenmedi (kullanıcıda).

- **2026-12-02, Tailscale gerçek denemeleri (kullanıcı onayıyla).**
  - Bağımsız kontrol sonrası sürüm de `tunnel-check --tailscale`'den geçti. Tailscale gerçekten "Available on the internet" yazıyor.
  - Gerçek telefon (Brave): kalıcı adresten katıldı, ana ekrana kısayol eklendi (Brave WebAPK yapmıyor, kısayol tam ekran `WebappActivity` olarak açılıyor). Masa kapatıldı ve aynı adresle açıldı; uygulama aynı kimlikle ("Ali", yeni oyuncu yok) bağlandı.
  - İlk açılışta, masa yeni açılırken Funnel birkaç saniye dışarıdan ulaşılamaz olduğu için "ulaşılamıyor" sayfası çıktı. Sayfa artık 5 sn'de bir manifest'i yokluyor ve masa açılınca kendisi geçiyor (e2e sınıyor). Metni geçici adrese özgü hale geldi.
- **2026-12-02, bench düzeltmesi ve Mac kaydı.** GM ekranında sürüklenen T0, haritanın araç çubuğunun altında kalıyordu: fare bir input'a basıyordu, yani "dizüstü kare" ölçümü hiç sürükleme ölçmemişti (Linux kaydında da). Artık haritanın ortasındaki T24 sürükleniyor; nokta haritada değilse ya da token taşınmadıysa bench hata veriyor. Mac kaydı alındı (makine sakinken): dizüstü 0,9 ms, telefon emülasyonu 5,1 ms, harita yükleme 1468 ms; ardından koşu "gerileme yok".

- **2026-12-02, Cloudflare adlı tünel rotadan çıktı (kullanıcı).** Kalıcı adres için Tailscale Funnel yeterli bulundu; fikir `.work/parked.md`'de. Rotada yalnız kullanıcının kilometre taşları kaldı.
- **2026-12-02, arayüz hedefi değişti (kullanıcı, steer).** v0.2.0'ı açınca "bu ui ile pek oynanabilir gözükmüyor" ve kalıcı adresi bulamadı (seçim yalnız macOS'un üst menü çubuğundaydı). Görünüş, yerleşim, akış ve telefonun dördü de; hedef "gösterişli bir ürün". Done means 1'deki "ekran düzeni cilasız olabilir" kalktı, yerine Done means 12 geldi; grup oturumu yeni arayüzü bekliyor. Etkilenen bitmiş işler: README görüntüleri, e2e/bench/masaüstü testlerinin seçicileri, eklentilerin ekran görüntülü bakışı, öneri onay ekranı.
- **2026-12-02, tema bekliyor, önce düzen (kullanıcı).** Kullanıcı renk/yazı kimliğini daha yeni bir modelle yapmak istiyor ("opus 5.6'yı bekleyeceğim tema için"); şimdilik "UI'ı daha düzenli hale getir". Yapılan: tema bağımsız düzen. Renkler `src/client/index.html`'deki CSS değişkenlerinde (tema sonra yalnız onları değiştirecek); sağda sekmeler (manifest `title`), telefonda alt sekme çubuğu ve haritanın üstünde açılan panel; üst çubukta masadakiler ve bağlı olanlar; "Oyuncu davet et" penceresinde linkler ve internet seçimi (GM `ws` ile `{t:'tunnel'}` gönderir, host tüneli açar; `npm start` masasında da çalışır, uygulamanın menüsü de duruyor); boş haritada ne yapılacağı ve sürükle-bırak; tek dokunuşla zar. Testler panel sekmesini `theseus.show(ad)` ile açıyor. Tasarım taslakları (5 yön) Claude'daki özel bir tasarım sayfasında; kullanıcı seçecek.
- **2026-12-03, yeni eklentiler öne alındı (kullanıcı).** Kullanıcı düzeni kabul etti ("ok"), temayı daha yeni bir modelle yapacak. On eklenti seçti (cetvel, ping, token durumları, sahneler, görsel göster, GM notları, tur sayacı, karakter kartı, ortak envanter, müzik) ve mevcut örneklerin de eklenmesini istedi. Yol: her biri ayrı bir taze ajana GM'in sade cümlesiyle verilir (`AGENTS.md`'nin gerçekten yetip yetmediğini de sınar), `workshop/`'ta yazılır ve denenir, masaya öneri olarak gider; yerleşiklere eklenmez.
- **2026-12-03, ilk API eksiği (gm-notes ajanı).** Bir eklentinin arayüzü başka eklentinin verisini okuyamıyor (`onState` yalnız kendi verisi; kurallar `ctx.ext` ile okuyabiliyor). Ajan token adlarını `react` ile GM'e özel bir kopyaya yazarak aştı; bedeli her token hareketinde günlüğe bir küçük yazma. Arayüze salt okunur `table.ext(name)` (kullanıcının görebildiği kadarıyla) eklemek aday; diğer ajanların raporlarıyla birlikte değerlendirilecek.
- **2026-12-03, ruler ve ping ajanlarının API eksikleri.** (1) Geçici, günlüğe yazılmayan yayın yok: cetvel sürüklerken ~80 ms'de bir yazıyor, ping de kalıcı kayıt; uzun oturumda günlük büyür ve geri alma geçmişine girer. (2) Harita `onPointer` yalnız basışın başını veriyor; ping uzun basmayı sayfanın tamamını dinleyerek yakalıyor. (3) Ping sisin iç veri biçimini okuyor (`needs: map, fog`). Cetvelin çaprazı 1 kare sayması bir sistemin kuralı (D&D 5e); kullanıcıya soruldu/söylendi.
- **2026-12-03, ses desteği ve dördüncü API eksiği.** Müzik ajanı masanın yalnız görsel kabul ettiğini buldu ve durdu (doğru davranış). Çekirdeğe ses eklendi: `assetType` (MP3, AAC, M4A, OGG, WAV, FLAC), dışa/içe aktarım, sahte masada `t.audio()`, harita sesi reddediyor; AGENTS.md ve `ui-api.ts` güncel. Karakter kartı ajanı: bir eklenti başka bir eklentinin komutunu çalıştıramıyor (zar paneline atış düşürülemiyor), kendi atışlarını tutuyor.
- **2026-12-03, party-loot ajanının API eksikleri.** Kurallar masadaki kullanıcı listesini bilmiyor (`ctx` yalnız komutu göndereni veriyor; "eşyayı oyuncuya ver" adı tarayıcıdan geliyor). Bir komut kendi yazdığını aynı komut içinde geri okuyamıyor (ajan böyle söyledi; doğrulanmadı). Eklenti arayüzlerinde `prompt()` masaüstü uygulamasında çalışmıyor; AGENTS.md'ye yazılmalı.
- **2026-12-03, sahneler yerleşik oldu (kullanıcı seçti).** Ajanın `workshop/scenes`'i harita/token/sisin kopyalarını kuruyor ve sahne değişince tokenları siliyordu; token durumları ve GM notları kayboluyordu. Kullanıcı "masaya yerleşik yap"ı seçti; `workshop/scenes` kaldırıldı. Şimdi harita sahneleri tutuyor (`scenes/<id>` GM'e özel, `scene/current` açık sahne, `view/gm` GM'in baktığı), `scene` alanı taşıyan her kayıt yalnız o sahne açıkken oyunculara gidiyor (haritanın `see` kuralı). Tokenlar silinmiyor, başka sahnedeyken GM'e özel; sisin her sahnede kendi kaydı var (`prep/<id>`). Sahnesiz eski masa ilk yeni sahnede "Sahne 1" oluyor (core testi). Oyuncu tokenları sahneyle gelmiyor; GM "Oyuncuların tokenlarını buraya getir" der. Bu sırada çekirdek düzeltmesi: komut kendi yazdığını `ctx.get/list` ile geri okuyor (party-loot ajanının dediği doğruydu).
- **2026-12-03, ara durum sızıntısı kapandı (bağımsız kontrol).** Bir komutun tepkileri sürerken (sahne açık ama sisi henüz çizilmemiş) yeni bağlanan oyuncunun görünümü ve görsel izinleri canlı durumdan okunuyordu; bekleyen sis maskesi süresince yeni sahne sissiz gidebiliyordu (sahnelerden önce de yeni haritada benzeri vardı ama rev eşleşmesi kapatıyordu). Artık `welcome` ve `/asset` `Table.atRest` ile komutlar arasında yanıtlanıyor; hello'dan sonra gelen mesajlar welcome'ı bekliyor. Bilinen küçük şeyler: silinen sahnenin başka eklentilerdeki kayıtları (ör. büyü daireleri) kalıyor, görünmüyor; sahnelerden önceki başka eklenti kayıtları her sahnede görünüyor.
- **2026-12-03, kullanıcı on bir öneriyi kurdu.** Her kurulum bekleyen diğer önerileri eskitiyordu; kullanıcı her birine iki kez basmak zorunda kaldı ve ekran on kırmızı uyarı ile doldu. Artık senaryolar hâlâ tutuyorsa öneri doğrudan kuruluyor; uyarılar kapanabiliyor, tekrarlanmıyor; "Ajanla kurulanlar" katlı.
- **2026-12-03, ızgara hizalama (kullanıcı istedi).** Izgaralı harita görseli için: kare boyutu kesirli olabilir, başlangıç (gridX, gridY) var, çizgiler gizlenebilir; GM haritada n × n kareyi sürükleyerek hizalar. Sisin hücreleri ızgarayla başlıyor (ox, oy) ve ızgara değişince yeniden kuruluyor: yeni hücre ancak kapladığı her yer açıksa açık (sisli yer asla açılmaz; açıklığın kenarı biraz kapanabilir). Eskiden sis hücresi sisin açıldığı andaki ızgarada kalıyordu. Cetvel ve ping (0.1.1) başlangıcı izliyor; masaya yeniden önerilmeli.
- **2026-12-03, öneri/onay akışı kalkıyor (kullanıcı, steer).** On bir öneriyi kurduktan sonra kullanıcı "masaya öneri gönderme saçma bir mekanik" dedi ve kodlama ajanı kullananları acemi yerine koyduğumuzu, uygulamayla komut satırını tuhaf birleştirdiğimizi söyledi. Yeni model (Done means 4 değişti): ajan `npm run ext -- install` ile kurar (senaryolar canlı masadaki eklentilerle tutarsa), GM masadaki Eklentiler penceresinde görür, açar/kapatır (sis dahil, uyarıyla; "sis kapatılamasın" önerim kullanıcıya göre yanlıştı), tek tıkla geri alır. Etkilenen bitmiş işler: öneri onay ekranı, `ext propose`, core/e2e'deki öneri testleri, `look-proposal`, AGENTS.md iş akışı, README "Ajanla özellik eklemek". Füzyonun önerisi (Done means 10) de aynı soruya tabi; akış incelemesinde konuşulacak. Kullanıcı ayrıca tüm akışların gözden geçirilmesini istedi: "belli ki bazı yerlerde yanlış kararlar almışız".

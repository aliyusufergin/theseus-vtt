# Proje bilgisi

## Alan terimleri
- **VTT:** virtual tabletop, yani sanal masa.
- **GM:** oyun yöneticisi.
- **Token:** haritadaki karakter veya yaratık simgesi.
- **Fog of war / sis:** oyuncunun henüz görmediği alanlar.
- **Dynamic lighting:** karakterin görüş hattına göre açılan görünürlük.
- **Initiative / inisiyatif:** savaşta sıra takibi.
- **Theater of the mind:** haritasız, anlatıyla oynamak.
- **Hibrit oyun:** yüz yüze oynayıp masada ekran veya tablet kullanmak.
- **Sistem:** oyun kuralları (D&D 5e, Pathfinder vb.). Çekirdek hiçbir sistemi bilmez.

## Tuzaklar
- **Gizli bilgi sunucudan çıkmamalı.** GM'e özel veri, sis ve gizli zarlar sunucuda filtrelenir. Filtre durum, olaylar ve sohbetin hepsine uygulanır. İstemcide hesaplanan sis veri sızdırır.
- **Extension kodu güvenilmez sayılır.** Kod bilmeyen bir GM ajanla yazıyor ve paylaşılan kod başkalarının cihazında çalışıyor. Runtime izin modelleri (Node, Deno) sandbox değildir.
- **Yerleşik özellikler sadece public API'yi kullanır.** İç kod API olarak açılmaz (Foundry'nin kırılma sorunu).
- **Kalıcı veriyi değiştiren her şema değişikliği bir migration ile gelir.** Kod ve şema birlikte sürümlenir.
- **Ajanın "bitti" demesi doğrulama değildir.** Headless sahte masada senaryolar koşulur.

## Performans ve yalıtım (ölçüm: `spikes/sandbox/RESULTS.md`)
- **Kutu içindeki hesap, doğal JS'ten yaklaşık 50 kat yavaş.** Ağır hesap (görüş hattı, geometri, yol bulma) çekirdeğin fonksiyonu olur.
- **Büyük veri kutuya girip çıkmamalı.** JSON ile taşıma, maliyetin çoğunu oluşturuyor. Eklenti bildirimsel istekler ve tutamaçlarla çalışır.
- **QuickJS'in bellek ve zaman sınırları tek başına güvenilir değil.** `new Array(1e5).fill(1)` gibi tek bir yerleşik çağrı zaman kontrolüne uğramıyor, ve WASM belleği hiç küçülmüyor. Eklentiler sunucuda da tarayıcıda da öldürülebilir bir worker'da ve bir bekçi zamanlayıcısıyla çalışır. Ana iş parçacığında asla çalışmaz.
- **Sadece `sandbox` özniteliği olan bir iframe ağa çıkabiliyor** (fetch, img, WebSocket). Üç katman birlikte gerekli: sandbox, iframe içinde CSP `default-src 'none'`, ve ana sayfada `frame-src 'none'`. İkincisi olmadan kendi adresini değiştirerek veri sızdırabiliyor. WebRTC'nin engellenip engellenmediği test edilmedi.
- **iframe'e ya da worker'a giden kare kare çizim, 1 kare gecikmeli.** Kabul edilebilir; ana iş parçacığında çalıştırmak ise güvenli değil.
- **Sandbox'lı iframe'de form gönderilmez:** `allow-forms` yoksa `submit` olayı hiç tetiklenmez. Eklenti arayüzleri düğme tıklaması ve Enter tuşu kullanır; `allow-forms` açılmaz, çünkü iframe'e bir ağ çıkışı daha açar.
- **Engellenen bir adres değişikliği iframe'i öldürür:** iframe hata sayfasına döner. Bu yalnızca eklentinin kendisini bozar; masa etkilenmez.

## Nasıl kontrol edilir
- `npm test`: çekirdek testleri (gizli zar, yeniden başlatma, bozuk eklentiler), yaklaşık 5 sn.
- `npm run test:e2e`: gerçek tarayıcıda GM ve iki oyuncu (biri telefon emülasyonunda); ağ trafiğinde sızıntı, iframe'in ağa çıkması, yeniden yükleme, sunucunun yeniden başlatılması. Chromium kütüphaneleri için aşağıdaki Ortam bölümüne bak.
- `npm run typecheck`. Masayı elle açmak için `npm start`; GM ve oyuncu linklerini yazdırır.

## Ortam
- Bu makinedeki Node 22 TypeScript'i doğrudan çalıştıramıyor (`ERR_NO_TYPESCRIPT`). Her şey `scripts/build.mjs` (esbuild) ile `dist/` klasörüne derlenir; npm komutları önce derler.
- Headless Chromium bu makinede eksik sistem kütüphaneleriyle açılmıyor. Yönetici yetkisi yok; libatk, libatk-bridge, libXdamage, libatspi ve libXRes `apt-get download` + `dpkg-deb -x` ile yerel bir klasöre açılıp `LD_LIBRARY_PATH` ile verilir. Şu anki yer: scratchpad'deki `chromelibs/root/usr/lib/x86_64-linux-gnu`; scratchpad silinirse yeniden indirilir.
- Headless Chromium'da GPU yok, çizim yazılımla yapılıyor; kare hızı 60 fps ile sınırlı. Telefon için `CPU_THROTTLE=4` sadece kaba bir yaklaşım; gerçek cihazın yerini tutmaz.

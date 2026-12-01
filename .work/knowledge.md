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
- **Eklentiler tam yetkili, kutusuz çalışır** (kullanıcının kararı). Gizli bilgi garantisi çekirdek ve yerleşik eklentiler içindir; yine de eklentiler veriyi `ctx` API'siyle yazar, yoksa görünürlük filtresi, olay kaydı ve geri alma çalışmaz.
- **Yerleşik özellikler sadece public API'yi kullanır.** İç kod API olarak açılmaz (Foundry'nin kırılma sorunu).
- **Kalıcı veriyi değiştiren her şema değişikliği bir migration ile gelir.** Kod ve şema birlikte sürümlenir.
- **Ajanın "bitti" demesi doğrulama değildir.** Headless sahte masada senaryolar koşulur.

## Eklenti biçimi
- Eklenti yazmanın tamamı (dosyalar, `ctx`, gizli bilgi kuralları, sis ve görsel kuralı, senaryolar) `AGENTS.md`'de; tek yer orası. `CLAUDE.md` onu da yükler.
- Çekirdekte bilinmesi gerekenler: bir komutun ve tepkilerinin sonucu istemcilere hep birlikte gider, ara durum gönderilmez. Verisi olan bir eklenti yüklenemezse oyunculara hiçbir şey gitmez (kapalı başarısızlık). Kural modülleri tek modül olarak `data:` URL'den yüklenir; native paket giremez.

- **Aynı kural metni aynı modül örneğidir.** Node `data:` URL ile yüklenen modülü URL'ye göre önbelleğe alır; aynı eklenti iki masaya kurulursa modül değişkenleri paylaşılır. Sahte masa bu yüzden her masada metne benzersiz bir yorum ekliyor, sunucudaki öneri senaryoları ise worker'da koşuyor.

## Performans
- Kapalı kutu denemesinin ölçümleri `spikes/sandbox/RESULTS.md`'de (tarihçe). Hâlâ geçerli olan: harita boyutu darboğaz değil; yavaş CPU'da asıl maliyet görüş hesabı ve yazılımla çizim.

## Nasıl kontrol edilir
- `npm test`: çekirdek testleri (gizli zar, yeniden başlatma, hatalı eklentiler), birkaç saniye.
- `npm run test:e2e`: gerçek tarayıcıda GM ve iki oyuncu (biri telefon emülasyonunda); ağ trafiğinde sızıntı, yeniden yükleme, sunucunun yeniden başlatılması, canlı kurulan hatalı eklenti. Chromium kütüphaneleri için aşağıdaki Ortam bölümüne bak.
- `node dist/test-e2e/look.js <klasör>`: GM ve telefon ekranının görüntüsünü alır (önce `npm run build`).
- `npm run ext -- test [klasör…]`: eklentilerin senaryolarını sahte masada koşar (klasörsüz: `extensions/` içindekilerin hepsi).
- `node dist/test-e2e/look-proposal.js <klasör>`: GM'in öneri onay ekranının görüntüsü.
- Testlerde sunucu test süreciyle aynı süreçte çalışır: oradan komut satırı aracını `execFileSync` ile çağırmak sunucuyu kilitler; `execFile` kullan. `pkill -f` kendi kabuğunu da öldürebilir.
- `npm run import -- <dosya> [--data klasör]`: dışa aktarılan oyunu boş bir klasöre açar.
- `npm run typecheck`. Masayı elle açmak için `npm start`; GM ve oyuncu linklerini yazdırır.

## Ortam
- Bu makinedeki Node 22 TypeScript'i doğrudan çalıştıramıyor (`ERR_NO_TYPESCRIPT`). Her şey `scripts/build.mjs` (esbuild) ile `dist/` klasörüne derlenir; npm komutları önce derler.
- Headless Chromium bu makinede eksik sistem kütüphaneleriyle açılmıyor. Yönetici yetkisi yok; libatk, libatk-bridge, libXdamage, libatspi ve libXRes `apt-get download` + `dpkg-deb -x` ile yerel bir klasöre açılıp `LD_LIBRARY_PATH` ile verilir. Şu anki yer: scratchpad'deki `chromelibs/root/usr/lib/x86_64-linux-gnu`; scratchpad silinirse yeniden indirilir.
- Headless Chromium'da GPU yok, çizim yazılımla yapılıyor; kare hızı 60 fps ile sınırlı. Telefon için `CPU_THROTTLE=4` sadece kaba bir yaklaşım; gerçek cihazın yerini tutmaz.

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
- Klasörde `manifest.json` (`name`, `version`, `rules`, `ui`, `slot`: `main` ya da `side`). `rules`: `export default { commands: { ad(ctx, args) {…} } }`, sunucuda çalışır. `ui`: `export default function mount(el, table)`, tarayıcıda kendi paneline yerleşir. İkisi de esbuild ile paketlenir; TypeScript ve npm kullanılabilir. Arayüz tipleri `src/core/ui-api.ts`'te. Örnekler: `extensions/dice`, `extensions/map`, `extensions/tokens`.
- Eklentiler birbirini `table.use('map')` ile kullanır: `mount` `{ api }` döndürür. Harita eklentisinin API'si çizim katmanı (`addLayer`) ve işaretçi girişi (`onPointer`) verir; tokenlar böyle çiziliyor.
- **Kural API'si:** `commands`; `react(ctx, change)`, başka eklentinin kaydedilmiş değişikliğine tepki; `see(user, rec, own)`, oyuncular için ek görünürlük kuralı (hızlı olmalı, sadece kayda ve kendi verisine bakmalı; hata verirse kayıt gizlenir). `ctx.ext(ad)` başka eklentinin verisini okur, `ctx.images.tile/mask` büyük görsel işini çekirdekte yapar. Bir komutun ve tepkilerinin sonucu istemcilere hep birlikte gider; ara durum asla gönderilmez.
- **Sis kuralı:** sis açıkken, sayısal `x, y` (ve isteğe bağlı `w, h`) taşıyan her kayıt, tamamen açık alanda değilse oyuncuya gitmez (sahibi hariç). `rev` taşıyan kayıt, sisin bildiği haritaya ait değilse gitmez. Haritada konumu olan yeni bir eklenti bu kurala kendiliğinden uyar.
- **Native npm paketleri** (ör. sharp) eklentiye paketlenemez, çünkü kurallar tek bir modül olarak yükleniyor. Böyle iş çekirdeğin `ctx` fonksiyonu olur.
- **Görsel erişimi:** GM her görseli indirir. Oyuncu bir görseli ancak kendisine görünen bir kaydın `asset` alanı o görseli gösteriyorsa indirebilir. Görsele atıf yapan eklenti alanın adını `asset` koymalı. Oyuncunun yazdığı kayıtlara `asset` alanı konmamalı.
- **Kapalı başarısızlık:** verisi olan bir eklenti yüklenemezse oyunculara hiçbir şey gitmez (bir görünürlük kuralı olabilir); GM nedenini görür. Komut döndükten sonra `ctx.put` hata verir.

## Performans
- Kapalı kutu denemesinin ölçümleri `spikes/sandbox/RESULTS.md`'de (tarihçe). Hâlâ geçerli olan: harita boyutu darboğaz değil; yavaş CPU'da asıl maliyet görüş hesabı ve yazılımla çizim.

## Nasıl kontrol edilir
- `npm test`: çekirdek testleri (gizli zar, yeniden başlatma, hatalı eklentiler), birkaç saniye.
- `npm run test:e2e`: gerçek tarayıcıda GM ve iki oyuncu (biri telefon emülasyonunda); ağ trafiğinde sızıntı, yeniden yükleme, sunucunun yeniden başlatılması, canlı kurulan hatalı eklenti. Chromium kütüphaneleri için aşağıdaki Ortam bölümüne bak.
- `node dist/test-e2e/look.js <klasör>`: GM ve telefon ekranının görüntüsünü alır (önce `npm run build`).
- `npm run typecheck`. Masayı elle açmak için `npm start`; GM ve oyuncu linklerini yazdırır.

## Ortam
- Bu makinedeki Node 22 TypeScript'i doğrudan çalıştıramıyor (`ERR_NO_TYPESCRIPT`). Her şey `scripts/build.mjs` (esbuild) ile `dist/` klasörüne derlenir; npm komutları önce derler.
- Headless Chromium bu makinede eksik sistem kütüphaneleriyle açılmıyor. Yönetici yetkisi yok; libatk, libatk-bridge, libXdamage, libatspi ve libXRes `apt-get download` + `dpkg-deb -x` ile yerel bir klasöre açılıp `LD_LIBRARY_PATH` ile verilir. Şu anki yer: scratchpad'deki `chromelibs/root/usr/lib/x86_64-linux-gnu`; scratchpad silinirse yeniden indirilir.
- Headless Chromium'da GPU yok, çizim yazılımla yapılıyor; kare hızı 60 fps ile sınırlı. Telefon için `CPU_THROTTLE=4` sadece kaba bir yaklaşım; gerçek cihazın yerini tutmaz.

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
- **Gizli bilgi sunucudan çıkmamalı.** GM'e özel veri, sis ve gizli zarlar sunucuda filtrelenir. Filtre durum, olaylar ve sohbetin hepsine uygulanır. İstemcide hesaplanan sis veri sızdırır. Oyuncuya giden görünüm ve görsel izni yalnız komutlar arasında hesaplanır (`Table.atRest`): bir komutun tepkileri sürerken durum yarımdır.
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
- `npm run ext -- test [klasör…]`: eklentilerin senaryolarını sahte masada koşar (klasörsüz: `extensions/` içindekilerin hepsi). Arayüzü olan eklentide her senaryonun sonunda masayı gerçek istemciyle GM ve oyuncu gözünden açar; görüntülerin klasörünü sonda yazar (her çalıştırmada yeni bir `/tmp/theseus-ui-*`). Chromium gerekir (Ortam); `--no-ui` atlar.
- `node dist/test-e2e/look-proposal.js <klasör>`: GM'in öneri onay ekranının görüntüsü.
- Testlerde sunucu test süreciyle aynı süreçte çalışır: oradan komut satırı aracını `execFileSync` ile çağırmak sunucuyu kilitler; `execFile` kullan. `pkill -f` kendi kabuğunu da öldürebilir.
- `node dist/test-e2e/tunnel-check.js [--tailscale]`: gerçek internet tünelinden GM ve telefon emülasyonuyla zar, harita, sis; Tailscale'de masa kapanınca Funnel'ın kalktığını da doğrular. Masayı internete açtığı için her koşu kullanıcının onayını ister. Mac'te Tailscale kurulu, oturum açık, Funnel ağda izinli.
- `npm run import -- <dosya> [--data klasör]`: dışa aktarılan oyunu boş bir klasöre açar.
- `node dist/test-e2e/shots.js`: README görüntülerini (`docs/images/`) yeniden üretir; arayüz değişince çalıştır.
- GitHub Actions (`.github/workflows/ci.yml`) her yüklemede typecheck, `npm test`, senaryolar ve e2e'yi koşar; README'deki rozet sonucunu gösterir.
- `npm run bench`: performansın tek ölçümü (sunucu, 5 oyuncuya ulaşma, tarayıcıda kare süresi), `bench/baseline.json` ile karşılaştırır; %30'dan fazla ve gürültü eşiğinden büyük yavaşlamada çıkış kodu 1. Kayıt makineye bağlı; bilerek değişen bir şeyden sonra `-- --save` ile yeniden kaydedilip commit'lenir. ~30 s. Ölçüm betikleri geçici klasörlerini silmeli: 8000 px harita her koşuda yüzlerce MB yazar ve `/tmp` kotası doluyor.
- `npm run test:desktop`: bilgisayar uygulamasını (Electron) Playwright ile gerçekten sürer; `THESEUS_APP=<paketlenmiş çalıştırılabilir>` paketlenmiş sürümü dener. Paketleme `npm run desktop:package -- --linux deb` (AppImage seçilmedi: yeni Ubuntu'da Chromium kum havuzu yüzünden açılmıyor, deb kurulumu bunu ayarlıyor) (çıktı `release/`, depoya girmez). Windows ve macOS paketleri yalnız GitHub'da (`.github/workflows/desktop.yml`) üretilip sınanıyor; kurulum dosyaları o çalışmanın Artifacts'ında (14 gün). İmzasız.
- Füzyon: `npm run fuse -- init|check|propose <klasör>`, `npm run bench -- --build <klasör>` (ölçüm standart, füzyon, füzyon, standart sırasıyla; tek koşu gürültüsü bir kopyayı %19 hızlı gösterebiliyordu). Sözleşme `FUSION.md`'de. Füzyonlu sürüm masada `--fused <id>` ile çocuk süreç olarak koşar; dönüş her durumda standart `host.ts`'de (çıkış kodu 75 = GM'in dönüş düğmesi).
- `npm run typecheck`. Masayı elle açmak için `npm start`; GM ve oyuncu linklerini yazdırır. Uygulamayı kaynaktan açmak: `npm run desktop`.

## Ortam
- **Mac'te kurulum** (geliştirme orada sürüyor):
  - Node 22 ya da üstü (`engines: >=22`); Mac'teki Node 26 ile her şey geçiyor.
  - Proje: `git clone`, sonra `npm ci`.
  - Chromium: `npx playwright install chromium`. Mac'te ek kütüphane ya da `LD_LIBRARY_PATH` gerekmez.
  - `npm run bench -- --save` ile o makinenin ölçüm kaydı alınıp commit'lenir; kayıt makineye bağlı. Makine sakinken alınmalı: arkada oyun/yayın uygulaması açıkken sunucu ölçümleri iki katına çıkıyor. Kayıt şimdi Mac'in (M4 Pro).
  - Başsız Chromium Mac'te ekranın kare saatini almıyor, boş sayfada bile 10 fps (görünür pencerede de). Kare ölçümü bu yüzden kare sınırı kapalı (`--disable-frame-rate-limit`) ve sürükleme adımının karesinin süresini ölçüyor.
  - Claude Code'un kum havuzunda yerel port açılamıyor (testler, bench, e2e) ve `~/.npm` yazılamıyor: npm için `--cache "$TMPDIR/npm-cache"`, sunucu açan komutlar kum havuzu dışında ya da `sandbox.network.allowLocalBinding: true` ile.
  - Masaüstü uygulaması kaynaktan `npm run desktop` ile açılır; `.dmg` CI'da üretiliyor.
- **Gerçek telefon:**
  - Android: `npm run bench -- --android` (adb Mac'te `~/Library/Android/sdk/platform-tools`). Kablosuz hata ayıklamada bir kerelik `adb pair <ip:port> <kod>` (telefonda "eşleştirme koduyla eşle"); sonra telefon mDNS ile kendiliğinden bağlanıyor. Ekran açık ve kilitsiz olmalı. Tarayıcı adb ile açılıp DevTools soketine `adb forward` ile bağlanılıyor; Playwright'ın `_android.launchBrowser` yolu Chrome'da ek bayrak istiyor ve Chrome yoksa sonsuza dek bekliyor. Kullanıcının telefonunda Chrome yok, Brave var.
  - iPhone: Safari Web Inspector (Mac'te Safari → Geliştir).
  - Kare hızı (Done means 6) gerçek cihazda bu yoldan ölçülür.
- **Aşağıdakiler eski Linux geliştirme makinesine özgü** (yönetici yetkisi ve ekran yoktu):
- Bu makinedeki Node 22 TypeScript'i doğrudan çalıştıramıyor (`ERR_NO_TYPESCRIPT`). Her şey `scripts/build.mjs` (esbuild) ile `dist/` klasörüne derlenir; npm komutları önce derler.
- Headless Chromium bu makinede eksik sistem kütüphaneleriyle açılmıyor. Yönetici yetkisi yok; libatk, libatk-bridge, libXdamage, libatspi ve libXRes `apt-get download` + `dpkg-deb -x` ile yerel bir klasöre açılıp `LD_LIBRARY_PATH` ile verilir. Şu anki yer: scratchpad'deki `chromelibs/root/usr/lib/x86_64-linux-gnu`; scratchpad silinirse yeniden indirilir.
- Electron ayrıca libgtk-3, libepoxy ve libwayland-cursor ister (aynı klasöre açıldı). Burada `--no-sandbox` ile çalışır (chrome-sandbox root'a ait değil). Ekran yok: `--ozone-platform=headless`, ama pencere 1×1 olur; testte `setViewportSize` ile büyütülüyor.
- Headless Chromium'da GPU yok, çizim yazılımla yapılıyor; kare hızı 60 fps ile sınırlı. Telefon için `CPU_THROTTLE=4` sadece kaba bir yaklaşım; gerçek cihazın yerini tutmaz.

## Kullanıcı
- Kullanıcıyla Türkçe konuşulur.
- Depo: github.com/aliyusufergin/theseus-vtt (herkese açık, `master`). Kullanıcı her adımın commit'ini GitHub'a kendiliğinden yüklemeye izin verdi (2026-12-02). Başka dışa dönük işler (tünel, yeni servis, yeni sürüm etiketi) yine ayrı izin ister.
- Sürümler: `v*` etiketi yüklenince `desktop.yml` üç sistemin kurulum dosyasını paketleyip sınar ve GitHub sürümüne CHANGELOG'daki o sürümün notlarıyla ekler. `v0.1.0` ve `v0.2.0` (kalıcı adres) 2026-12-02.de kullanıcının onayıyla yayınlandı. Özel güvenlik bildirimi açık.
- `.work/` depoda ve depo herkese açık: kayda gizli bilgi (anahtar, e-posta, yerel adres, makine yolu) yazılmaz.
- Repo: README İngilizce tanıtım, `README.tr.md` Türkçe ayrıntılı kullanım rehberi; bir özellik değişince ikisi de güncellenir. Değişiklikler `CHANGELOG.md`'nin `Unreleased` bölümüne yazılır. Güvenlik bildirimi GitHub'ın özel bildirim yoluyla (`SECURITY.md`).

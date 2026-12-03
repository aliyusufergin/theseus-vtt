# Theseus

*The open-source virtual tabletop where you can replace every piece, and it's still your table.*

[English](README.md)

Modüler, oyun sisteminden bağımsız bir sanal masa (VTT). Harita, token, zar, sohbet ve sis dahil her özellik bir eklentidir. Lisans: MIT.

| GM, masaüstü | Oyuncu, telefon |
|---|---|
| ![GM ekranı: sisli zindan haritası, gizli ork, fısıltı ve gizli zar](docs/images/gm.png) | ![Aynı masa oyuncunun telefonunda: sisli odalar, gizli ork ve gizli zar yok](docs/images/phone.png) |

Oyuncunun telefonuna sisli odalar, gizli ork ve GM'in gizli zarı hiç gönderilmez: gizli bilgi tarayıcıda saklanmıyor, sunucuda süzülüyor.

> Eklentiler tam yetkiyle çalışır. Sadece güvendiğin eklentileri kur.

## Kurulum

Gerekenler: [Node.js](https://nodejs.org) 22 ya da üstü.

```sh
npm install
npm start
```

Terminalde her adres için (bu bilgisayar ve yerel ağdaki IP'leri) bir GM linki ve bir oyuncu linki çıkar:

- **GM linki:** kendin aç, kimseyle paylaşma. Açtıktan sonra anahtar adres çubuğundan silinir ve bu tarayıcıda saklanır.
- **Oyuncu linki:** oyunculara gönder. Oyuncu adını girip katılır.

Sayfa yenilenir ya da bağlantı koparsa oyuncu kendiliğinden aynı kimlikle döner. Farklı bir linkle (ör. yeni tünel adresi) gelen oyuncu aynı adı girince eski kimliğine ve tokenlarına döner; o ad o anda masadaysa kabul edilmez.

Aynı ağdaki (ev Wi-Fi'ı) cihazlar, terminalde yazan yerel IP'li linkle bağlanabilir.

## Bilgisayar uygulaması

Terminal açmadan masayı başlatmak için bilgisayar uygulamasını kullan.

- **Masayı aç:** masayı bu bilgisayarda başlatır ve seni GM olarak içeri alır. Oyuncu linkleri sağ üstteki **Oyuncu davet et** düğmesinde, "Kopyala" düğmeleriyle durur.
- **İnternetten katılım:** **Oyuncu davet et** penceresinde seç: aynı ağdan, internetten geçici adresle (Cloudflare; cloudflared kurulu olmalı) ya da internetten kalıcı adresle (Tailscale Funnel; Tailscale kurulu ve oturum açık olmalı). Aynı seçim üst menüde **Masa → İnternetten katılım** altında da var. Açılınca internet linki listenin başına eklenir. Bir şey eksikse pencere neyin eksik olduğunu söyler ve gereken sayfayı açan bir düğme gösterir.
- **Masaya katıl:** bilgisayardaki bir oyuncu, GM'in gönderdiği linki buraya yapıştırır.
- **Oyunun verisi:** kullanıcı klasöründe durur. Yeri başlangıç ekranının altında yazar; **Masa → Oyun verisinin klasörünü aç** ile de açılır. Ajanın `npm run ext -- propose` komutu masayı orada kendiliğinden bulur.

**Kurulum dosyaları:** Windows için `.exe`, Apple Silicon Mac için `.dmg`, Debian/Ubuntu için `.deb`.
GitHub'da [son sürüm](https://github.com/aliyusufergin/theseus-vtt/releases/latest) sayfasındaki **Assets** bölümünden kendi sistemininkini indir. Her dosya, eklenmeden önce kendi işletim sisteminde paketlenip sınanıyor.

Kurulum dosyaları henüz imzalı değil, sistem ilk açılışta uyarır:
- **Windows:** "Ek bilgi → Yine de çalıştır" de. Masayı ilk açışta güvenlik duvarı sorarsa özel ağlara izin ver; yoksa aynı ağdaki oyuncular bağlanamaz.
- **macOS:** ilk denemeden sonra Sistem Ayarları → Gizlilik ve Güvenlik'te "Yine de Aç"a bas.

İnternetten katılım için GM'in bilgisayarında Tailscale ya da cloudflared kurulu olmalı: Tailscale kendi indirme sayfasından; cloudflared Cloudflare'in indirme sayfasından, Mac'te `brew install cloudflared` ile.

Kaynaktan çalıştırmak için: `npm run desktop`.

## Telefonda uygulama olarak

Oyuncu linkini aç ve ana ekrana ekle:
- **Android:** Chrome menüsünden "Uygulamayı yükle".
- **iPhone:** Safari'de Paylaş → Ana Ekrana Ekle.

Uygulama tam ekran açılır ve seni masaya aynı kimlikle döndürür.
- **Android'de https gerekir:** tam uygulama olarak kurulum yalnızca https adreslerde (internet linki) olur. Yerel ağ adresinde sadece tarayıcıda açılan bir kısayol eklenir.
- **Kalıcı adreste (Tailscale) uygulama her oturumda çalışır.** Geçici adreste (Cloudflare) adres her açılışta değişir: eski adresten kurulan uygulama, masaya ulaşamadığını söyleyen bir sayfa gösterir. GM'in gönderdiği yeni linki açıp yeniden kur.

## İnternetten oynamak

İki yol var. İkisinde de internete yalnız masa açılır, bilgisayarın geri kalanı açılmaz; katılmak için oyuncu linki gerekir. GM linkini kimseyle paylaşma.

**Kalıcı adres (Tailscale Funnel):** her oturumda aynı link, telefona kurulan uygulama her seferinde çalışır.

1. [Tailscale](https://tailscale.com/download) kur ve ücretsiz bir hesapla giriş yap.
2. `npm start -- --tailscale` ile başlat. Ya da masayı açıp **Oyuncu davet et** penceresinde **İnternetten, kalıcı adresle**'yi seç (`npm start` ile açılan masada da, uygulamada da çalışır).
3. İlk seferde Tailscale, Funnel'a izin vermen için bir sayfa linki verir; aç ve izin ver. Bir kez gerekir.
4. Adres bilgisayarının Tailscale'deki adıdır (`https://<bilgisayar>.<ağ>.ts.net`). Bu ad internette görünür; istersen Tailscale yönetim panelinden makinenin adını değiştir.

Funnel yalnız masa açıkken açıktır; masa kapanınca kendisi de kapanır. Masa çöker ya da zorla kapatılırsa Funnel, masa bir sonraki açılışta kapatılır. Bu bilgisayarda Tailscale'de kendi `serve`/`funnel` ayarın varsa masa ona dokunmaz ve açılmaz.

**Geçici adres (Cloudflare Quick Tunnel):** hesap gerekmez.

1. [cloudflared](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/) kur.
2. `npm start -- --tunnel` ile başlat.
3. Terminalde "İnternet linkleri" başlığı altındaki GM ve oyuncu linklerini kullan.

Bu linklerle ilgili bilinmesi gerekenler:

- Adres her açılışta değişir: sunucuyu yeniden başlatırsan yeni linki oyunculara tekrar gönder. Oyuncular aynı adı girince kaldıkları yerden devam eder.
- Linki paylaşmadan önce 10–30 saniye bekle; yeni adresin her yerde çalışması biraz sürebilir.
- Cloudflare bu hizmeti deneme amaçlı sunuyor ve bir çalışma süresi garantisi yok.

## Oynarken

- **Ekran:** ortada harita, sağda sekmeler (Sohbet, Zar, Tokenlar, GM'de Sis). Görmediğin sekmede yeni bir şey olunca sekmenin yanında nokta çıkar. Üstte masadakiler durur; bağlı olmayanlar soluk görünür. Telefonda sekmeler altta; bir sekmeye basınca panel haritanın üstünde açılır, **Harita** sekmesi kapatır.
- **Harita (GM):**
  - Görseli boş haritanın üstüne bırak ya da sol üstteki **Harita yükle** ile seç; istersen ızgara boyutunu gir.
  - Haritanın kendi ızgarası varsa **Haritada hizala**'ya bas ve haritada birkaç kareyi (ör. 3 × 3) köşeden köşeye sürükle: masanın ızgarası, cetvel ve sis kareleri haritanınkine oturur. Masanın çizgilerini istemezsen **çizgiler**'i kapat; kareler yine sayılır.
  - Haritayı fareyle ya da tek parmakla kaydır, tekerlek ya da iki parmakla yakınlaştır.
- **Sahneler (GM):**
  - Haritanın üstündeki **Yeni sahne** ile boş bir sahne açılır; oyuncular o sırada gördükleri sahnede kalır. Haritasını, tokenlarını ve sisini rahatça hazırla: oyunculara hazırlanan sahneden hiçbir şey gitmez.
  - Hazır olunca **Oyunculara göster**. Eski sahnenin tokenları, açılan sisi ve tokenlara bağlı her şey (can, işaret, not) yerinde kalır; o sahneye dönünce bıraktığın gibi bulursun.
  - Sahneler arasında açılır listeden geçersin. **Düzenle** ile adını değiştirir ya da sahneyi silersin (oyuncuların gördüğü sahne silinmez).
  - Oyuncuların tokenları eski sahnede kalır. Tokenlar sekmesindeki **Başka sahnelerde** bölümünden tek tek ya da **Oyuncuların tokenlarını buraya getir** ile hepsini getir.
- **Sis (GM):**
  - Haritadan önce açabilirsin; açıkken yüklenen harita sisli başlar.
  - Alan açmak ya da kapatmak için **Alan aç** / **Alan kapat**'ı seç ve haritada sürükle. Token taşımaya ve kaydırmaya dönmek için **Taşı**'yı seç.
  - Oyunculara sisli alanın görüntüsü ve içindeki tokenlar hiç gönderilmez.
- **Tokenlar:**
  - GM istediği tokenı ekler; "gizli" işaretlerse oyuncular o tokenı görmez.
  - Oyuncu kendi tokenını ekler ve sürükler.
- **Zar:** tek zar için d4…d100 düğmeleri; ya da `2d6+1` gibi bir ifade yazıp **At**. "Gizli at" işaretlenirse zarı sadece atan ve GM görür.
- **Sohbet:** herkese, ya da bir kişiye fısıltı. GM fısıltıları da görür.

Veri `data/` klasöründe durur. Sunucuyu kapatıp açınca masa kaldığı yerden devam eder.

## Oyunu başka bir kuruluma taşımak

1. GM ekranının sağ üstündeki **Dışa aktar** düğmesine bas. Tarayıcı `masa-….theseus.json` adında tek bir dosya indirir.
   - Dosyada masanın tamamı var: haritalar ve görseller, tokenlar, zarlar, sohbet, sis, kurulu eklentilerin kodu ve sürümleri, oyuncular.
   - **Gizli bilgiler de dosyada.** Dosyayı oyunculara verme.
   - Geri alma geçmişi dosyaya girmez.
   - Çalışmayan bir eklenti varsa dışa aktarım yapılmaz. Önce o eklentiyi düzelt ya da geri al.
2. Diğer kurulumda `npm run import -- masa-….theseus.json` çalıştır. Oyun `data/` klasörüne açılır; başka bir klasör için `--data ./klasör` ekle.
   - İçinde oyun olan bir klasörün üzerine yazılmaz.
   - Eklentilerin o kurulumdakinden farklı olanları dosyadaki haliyle kurulur. Böylece oyun dışa aktarıldığı kodla çalışır.
3. `npm start` ile aç. GM ve oyuncu linkleri yenidir. Oyuncular yeni linkle katılıp eski adlarını girince kendi tokenlarına döner.

## Ajanla özellik eklemek

Masaya yeni bir özelliği bir kodlama ajanına (Claude Code, Codex, pi vb.) anlatarak ekleyebilirsin:

1. Masa açıkken (`npm start`), bu klasörde ajanı başlat ve ne istediğini sade bir dille anlat. Örnek: "İnisiyatif sırası takibi ekle; canı 0 olan canavarın sırası atlansın, canavarların canını oyuncular görmesin."
2. Ajan `AGENTS.md`'yi okur, özelliği `workshop/` altında yazar ve sahte bir masada dener.
3. Ajan özelliği masaya önerir. GM ekranının üstünde bir **Yeni özellik önerisi** kutusu çıkar. Kutuda ajanın denediği her durum tek cümleyle yazar ("şu olunca → şu oluyor"); yanında ✓ ya da ✗ ve o durumda masada nelerin değiştiği, kimin görebildiği görünür.
4. **Kur**'a basarsan özellik hemen herkesin ekranına gelir; **Reddet**'e basarsan hiçbir şey değişmez.

Kurulan özellikler sunucu yeniden başlayınca da kurulu kalır. GM ekranının üstündeki **Ajanla kurulanlar** satırında her birinin yanında **Geri al** düğmesi var:

- Basınca önce neyin kaybolacağı gösterilir: masa o özellik kurulmadan önceki ana döner. O andan sonra masada yapılan her şey (zarlar, token hareketleri…) ve sonraki kurulumlar da geri alınır.
- Onaylarsan herkesin ekranı o ana döner. Kaybolanlar silinmez, sunucuda `data/undone/` klasörüne yedeklenir.
- Geri alma, ajanla (öneriyle) kurulan özellikler içindir. `extensions/` klasörüne elle konan bir eklentinin geri alma noktası yoktur.

Ajanların tek bir istekten yazdığı örnek eklentiler:
- `examples/initiative`: inisiyatif sırası, bir kural.
- `examples/spell-areas`: haritada büyü alanları, çizim ve arayüz.

## Ajanla masayı hızlandırmak

Bir kodlama ajanına "masayı hızlandır" diyebilirsin. Ajan `FUSION.md`'yi okur ve **hızlandırılmış bir sürüm** yapar. Bu, sunucunun, ekranların ve kurulu eklentilerin bir kopyasıdır; ajan bu kopyayı çekirdek dahil istediği gibi değiştirebilir.

1. Ajan öneriyi masaya göndermeden önce, kurulu her eklentinin bütün durumları ve uçtan uca deneme bu sürümde de tutmalı. Uçtan uca deneme gizli bilgilerin ağdan sızmadığını da kontrol eder.
2. GM ekranının üstünde **Hızlandırılmış sürüm önerisi** kutusu çıkar. Kutuda iki şey var:
   - Her ölçüm aynı bilgisayarda standart sürümle yan yana: harita değiştirme, masanın açılması, bir işlemin oyunculara ulaşması, sürükleme.
   - Denetimin sonucu.
3. **Bu sürümle çalıştır** dersen masa birkaç saniye içinde bu sürümle yeniden başlar; oyuncular kendiliğinden yeniden bağlanır. **Reddet** dersen hiçbir şey değişmez.

Masa hızlandırılmış sürümle çalışırken GM ekranının üstünde bunu söyleyen bir şerit ve **Standart sürüme dön** düğmesi var. Standart sürüme dönmenin iki yolu daha var: bilgisayar uygulamasının **Masa** menüsü, ya da masayı `npm start -- --standard` ile açmak. Masada hiçbir şey kaybolmaz. Hızlandırılmış sürüm çökerse masa kendiliğinden standart sürüme döner ve kutuda nedenini yazar.

**Dikkat:** hızlandırılmış sürüm çekirdeği de değiştirebilir. O sürümle çalışırken gizli bilgilerin oyunculara gitmemesinden sen sorumlusun. Standart sürüm hiç değişmez.

## Geliştirme

- `npm test`: çekirdek testleri.
- `npm run test:e2e`: tarayıcıda uçtan uca deneme (Playwright Chromium gerekir).
- `npm run typecheck`: tip kontrolü.
- `npm run bench`: performans ölçümü; kayıtlı sonuçlarla karşılaştırır, belirgin yavaşlamada hata verir.
- `npm run test:desktop`: bilgisayar uygulamasını gerçekten çalıştırıp dener (Electron).
- `npm run ext -- test [klasör…]`: eklenti senaryolarını sahte masada koşar.
- `npm run fuse -- check <klasör>` ve `npm run bench -- --build <klasör>`: hızlandırılmış bir sürümü denetler ve standart sürümle yan yana ölçer (ayrıntı `FUSION.md`'de).
- **Eklenti yazmak:** `AGENTS.md` (ajanlar ve insanlar için).
- Katkı: [CONTRIBUTING.md](CONTRIBUTING.md), güvenlik bildirimi: [SECURITY.md](SECURITY.md).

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

## İnternetten oynamak

1. [cloudflared](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/) kur.
2. `npm start -- --tunnel` ile başlat.
3. Terminalde "İnternet linkleri" başlığı altındaki GM ve oyuncu linklerini kullan.

Bu linklerle ilgili bilinmesi gerekenler:

- Adres her açılışta değişir: sunucuyu yeniden başlatırsan yeni linki oyunculara tekrar gönder. Oyuncular aynı adı girince kaldıkları yerden devam eder.
- Linki paylaşmadan önce 10–30 saniye bekle; yeni adresin her yerde çalışması biraz sürebilir.
- Cloudflare bu hizmeti deneme amaçlı sunuyor ve bir çalışma süresi garantisi yok.

## Oynarken

- **Harita (GM):**
  - Sol üstten görsel yükle, istersen ızgara boyutunu gir.
  - Haritayı fareyle ya da tek parmakla kaydır, tekerlek ya da iki parmakla yakınlaştır.
- **Sis (GM):**
  - Haritadan önce açabilirsin; açıkken yüklenen harita sisli başlar.
  - Alan açmak ya da kapatmak için "alan aç" / "alan kapat"ı seç ve haritada sürükle. Kaydırmaya dönmek için "kaydır"ı seç.
  - Oyunculara sisli alanın görüntüsü ve içindeki tokenlar hiç gönderilmez.
- **Tokenlar:**
  - GM istediği tokenı ekler; "gizli" işaretlerse oyuncular o tokenı görmez.
  - Oyuncu kendi tokenını ekler ve sürükler.
- **Zar:** `2d6+1` gibi. "Gizli" işaretlenirse zarı sadece atan ve GM görür.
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

Örnek, ajan yazımı bir eklenti: `examples/initiative`.

## Geliştirme

- `npm test`: çekirdek testleri.
- `npm run test:e2e`: tarayıcıda uçtan uca deneme (Playwright Chromium gerekir).
- `npm run typecheck`: tip kontrolü.
- `npm run bench`: performans ölçümü; kayıtlı sonuçlarla karşılaştırır, belirgin yavaşlamada hata verir.
- `npm run ext -- test [klasör…]`: eklenti senaryolarını sahte masada koşar.
- **Eklenti yazmak:** `AGENTS.md` (ajanlar ve insanlar için).
- Katkı: [CONTRIBUTING.md](CONTRIBUTING.md), güvenlik bildirimi: [SECURITY.md](SECURITY.md).

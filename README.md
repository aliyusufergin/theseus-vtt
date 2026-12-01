# alice-vtt

Modüler, oyun sisteminden bağımsız bir sanal masa (VTT). Harita, token, zar, sohbet ve sis dahil her özellik bir eklentidir. Lisans: MIT.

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

## Geliştirme

- `npm test`: çekirdek testleri.
- `npm run test:e2e`: tarayıcıda uçtan uca deneme (Playwright Chromium gerekir).
- `npm run typecheck`: tip kontrolü.
- **Eklenti biçimi:** `extensions/` altındaki örneklere bak. Her eklenti bir `manifest.json`, sunucuda çalışan `rules` ve tarayıcıda çalışan `ui` dosyasından oluşur.

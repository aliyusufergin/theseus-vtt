# alice-vtt: modüler sanal masa, ilk kilometre taşı

(Çalışma adı; ürün adı henüz yok.)

## Intent

Oyun sisteminden bağımsız bir sanal masa. Bir grup, ister aynı masada ister uzaktan, birlikte oynayabiliyor; oyuncular zahmetsizce katılıyor. Özellik eklemek kolay. Yerleşik özellikler de eklentilerle aynı yoldan geliyor ve ayrıcalıkları yok.

Kod bilmeyen bir GM bile ne istediğini bir yapay zekâ ajanına anlatarak masasına özellik ekleyebiliyor. Ajanın yazdığı özellik çalışıyor ve GM'in koda bakması gerekmiyor. Eklentiler tam yetkiyle çalışır; neyi kuracağı GM'in kararı ve sorumluluğu. Yeni bir özelliği denemek yine de geri dönülebilir: bir şey ters giderse masa, özellik kurulmadan önceki haline tek tıkla döner.

İnsanlar özellikleri paylaşabiliyor ve bunun üstüne kendi ürünlerini çıkarabiliyor (pi gibi).

Performans önemli: masa telefonda da, uzun oturumda da akıcı kalıyor.

Masa telefonda ve bilgisayarda uygulama olarak da açılıyor; GM masayı bilgisayardaki uygulamayla açabiliyor.

**Füzyon (isteğe bağlı):** GM, kurulumunu (çekirdek ve kurulu eklentiler, tek paket gibi) bir ajana "hızlandır" diye verebiliyor. Ajan hepsini birleştirip bu masaya özel, daha hızlı bir sürüm çıkarıyor. Eklentilerde olduğu gibi ürün ajana yüzey sağlar (talimat, ölçüm, aynı davranışın kanıtı), yapay zekâ ürüne gömülmez.

Repo profesyonel görünüyor: GitHub'da bulan biri ne olduğunu, nasıl kurulacağını ve nasıl katkı verileceğini anlıyor.

**Bu işin boyutu:** proje sahibi masayı kendisi kurup grubuyla gerçekten oynuyor, bir ajanla masaya yeni özellik ekliyor ve kurulumunu füzyonla hızlandırabiliyor. "Kod bilmeyen GM'in tek başına kurabilmesi" sonraki işin hedefi; GM'in masayı açtığı bilgisayar uygulaması ona doğru ilk adım.

## Commitments

- **Çekirdek hiçbir oyun sistemini bilmez.**
- **Yerleşik özellikler (harita, token, zar, sohbet, sis) eklentidir.** Herkese açık API'yi kullanırlar, ayrıcalıkları yoktur. Aynı adla kaydedilen başka bir eklenti, yerleşik olanın yerine geçebilir.
- **Eklentiler kapalı kutuda çalışmaz; tam yetkilidir.** Güvenlik kullanıcıya bırakılır.
- **Geri alma:** masa, bir eklenti kurulmadan önceki ana topyekûn döner. Aradaki diğer değişiklikler de kaybolur; GM bunu geri almadan önce görür.
- **Gizli bilgi sunucudan çıkmaz.** Bir oyuncunun görmemesi gereken şey (GM'e özel öğeler, gizli zarlar, sisli alan, ve o alanın harita görüntüsü, içindeki tokenlar ve notlar dahil) o oyuncunun cihazına hiçbir yoldan gönderilmez: durum, olaylar ve sohbet dahil. Bunu çekirdek ve yerleşik eklentiler garanti eder; GM'in kurduğu bir eklenti tam yetkili olduğu için bunu bozabilir.
- **Performans öncelikli.** Hız hedefleri ölçülür ve ölçümle korunur; bir değişiklik masayı yavaşlatıyorsa bu ölçümle görünür.
- **Füzyon GM'in kararıdır.** Füzyonlu sürüm çekirdeğe de dokunabilir; o yüzden gizli bilgi garantisi, eklentilerde olduğu gibi, füzyonlu sürümde GM'in sorumluluğundadır. Standart sürüm değişmez ve masa tek tıkla ona döner.
- **Eklentiler harici kodlama ajanlarıyla yazılır** (Claude Code, pi, Codex vb.). Ürün bu ajanlara yüzey sağlar: dokümanlar, örnekler, deneme ve doğrulama. Ürüne gömülü bir yapay zekâ sohbeti yoktur. Yapay zekâ isteğe bağlıdır; eklentiler elle de yazılabilir.
- **Lisans MIT.**

## Not doing

- Ürüne gömülü yapay zekâ sohbeti.
- Eklentileri kapalı kutuda çalıştırmak, eklentiler için izin modeli.
- Ortak masa ekranı görünümü.
- Bir oyun sisteminin kurallarını yazmak (örnek eklentiler hariç).

## İlk sürümde değil (sonra)

Hiç yapılmayacak değil; bu ilk sürümün kapsamı dışında.

- Kod bilmeyen bir GM için tam kolay kurulum (masayı açan bilgisayar uygulaması bu işte, ilk adım).
- Uygulama mağazaları (App Store, Play Store).
- Native uygulamalar: telefonda ve bilgisayarda Electron ve PWA yerine sistemin kendi uygulaması (ya da Tauri gibi daha hafif bir ara yol).
- Merkezi eklenti deposu veya mağaza.
- Barındırılan (hosted) bir servis.
- 3D.
- Sadece bir eklentinin etkilerini seçerek geri almak, diğer değişiklikleri koruyarak.

## Done means

1. **Grupla gerçek oturum.** Proje sahibi sunucuyu kendisi kurar. En az üç oyuncu farklı cihazlardan (en az biri internet üzerinden, biri telefondan) hesap açmadan linkle katılır.
   - GM linki ile oyuncu linki ayrıdır. Oyuncu adını girer.
   - Sayfa yenilenir ya da bağlantı koparsa oyuncu aynı kimlik ve rolle döner.
   - Telefondaki oyuncu dokunarak token taşıyabilir, zar atabilir ve sohbet edebilir.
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
   - ajan özelliği yazar ve test masasında dener (senaryoları ajan yazar, her biri "şu olunca → şu oldu" biçiminde tek bir cümle),
   - ajan tek komutla canlı masaya kurar: senaryolar masadaki eklentilerle yeniden koşar, hepsi tutarsa kurulur, biri tutmazsa kurulmaz ve nedeni söylenir; güncelleme de aynı komutla,
   - GM masadaki Eklentiler penceresinde kurulu her eklentiyi (yerleşikler dahil) ve ne yaptığını görür, açıp kapatır (sis dahil, sonucunu söyleyen bir uyarıyla), bir kurulumu tek tıkla geri alır. Arada GM onayı yoktur: güvence senaryolardan ve geri almadan gelir.

   *Nasıl kontrol edilir:* kullanıcı bunu kendisi yapar ve koda bakmaz.
5. **Hata fırlatan eklenti oturumu düşürmüyor.** Hata fırlatan bir eklenti canlı bir oturuma kurulur:
   - oturum devam eder,
   - hata yakalanır ve GM'e hangi eklentide ne olduğu gösterilir,
   - tek tıkla masa, eklenti kurulmadan önceki ana döner (bu her eklenti için geçerli).
   - *Nasıl kontrol edilir:* eklenti canlı oturumda kurulup sonuç gözlenir.
6. **Sis açıkken sürüklemek akıcı.** Sis eklentisi açıkken token sürüklemek akıcı.
   - *Nasıl kontrol edilir:* kare hızı ölçülür. Test ortamı: yaklaşık 8000×8000 piksellik bir harita ve 50 token. Hedef: orta sınıf bir dizüstünde 50 fps, telefonda 30 fps ya da üstü.
7. **Dışa aktarım.** Bir oyun dışa aktarılıp başka bir kurulumda aynı haliyle açılabiliyor. Dışa aktarıma şunlar girer: durum, harita görselleri, kurulu eklentiler ve sürümleri, gizli bilgi. Geri alma geçmişi girmeyebilir.
8. **Performans korunuyor.** Hedefler: sürükleme (6), bir işlemin sunucuda işlenip oyunculara gitmesi, harita yükleme, yeniden başlatma, uzun oturum.
   - *Nasıl kontrol edilir:* tek bir ölçüm komutu hepsini ölçer ve kayıtlı sonuçlarla karşılaştırır; belirgin bir gerileme varsa söyler.
9. **Uygulamalar.** Oyuncu, telefonda ya da bilgisayarda masayı uygulama olarak kurup açabiliyor ve katılabiliyor. GM, bilgisayarda bir uygulamayı açarak masayı başlatabiliyor ve linkleri oradan alıyor; terminal gerekmiyor.
   - *Nasıl kontrol edilir:* kullanıcı kendi telefonuna ve bilgisayarına kurar, masayı uygulamadan açar ve uygulamadan katılır.
10. **Füzyon.** GM ajana kurulumunu hızlandırmasını söyler. Ajan füzyonlu sürümü çıkarır ve GM'e öneri olarak gönderir. Öneri ölçülen kazancı gösterir; bütün eklentilerin senaryoları ve çekirdeğin gizli bilgi testleri füzyonlu sürümde de tutar. GM onaylayınca masa o sürümle çalışır, tek tıkla standart sürüme döner.
    - *Nasıl kontrol edilir:* kullanıcı bunu kendisi yapar; ölçüm komutu farkı gösterir.
12. **Arayüz gösterişli bir ürün.** Kullanıcı v0.2.0'ı açınca "bu ui ile pek oynanabilir gözükmüyor" dedi; görünüş, yerleşim, kullanım akışı ve telefon dördü de rahatsız etti, hedef olarak "gösterişli bir ürün"ü seçti.
    - Bir oyun masası gibi görünür: özenli görsel tasarım, ikonlar, geçişler; tarayıcının çıplak kontrolleri ve İngilizce metin yok.
    - Harita ana alandır; araçlar ve paneller onu boğmadan yerleşir.
    - GM ve oyuncu ne yapacağını ekrandan anlar: harita yükleme, token ekleme ve taşıma, oyuncu davet etme, internetten açma (kalıcı adres dahil) masanın kendi ekranından bulunur.
    - Telefonda oyuncu rahat oynar.
    - Eklentilerin panelleri aynı görünümü kendiliğinden alır; eklenti API'si bozulmaz.
    - *Nasıl kontrol edilir:* kullanıcı uygulamayı açıp masayı kurar ve telefondan katılır; oynanabilir ve gösterişli bulur. Performans ölçümü gerilemez.
11. **Repo profesyonel.** README neyin ne olduğunu, kurulumu ve ekran görüntülerini gösterir; katkı rehberi, lisans, sürüm notları var; her yüklemede testler GitHub'da kendiliğinden koşar.
    - *Nasıl kontrol edilir:* GitHub sayfasına bakılır; son yüklemenin testleri yeşil.

## Assumptions

- **Teknik yığın:** TypeScript, Node LTS sunucu, tarayıcı istemci.
- **Sunucu oyunun tek doğru kaynağı.** İstemci komut gönderir, sunucu doğrular ve olay üretir. Her istemci, görünürlüğe göre filtrelenmiş bir projeksiyon alır.
- **Senkronizasyon katmanını kendimiz yazıyoruz.** Oyun durumu için CRDT kullanılmaz.
- **Eklentiler sıradan JS modülleri:** kurallar sunucuda aynı süreçte yüklenir, arayüz sayfaya doğrudan yerleşir; npm kütüphaneleri kullanılabilir. Eklentiler yine çekirdeğin API'siyle (`ctx.put` vb.) ve kendi veri alanlarına yazar, çünkü görünürlük filtresi, olay kaydı ve geri alma buna dayanıyor. Ağır hesaplar (görüş hattı, geometri) çekirdeğin herkese açık fonksiyonlarıdır. Kutu kararı ve ölçümleri tarihçe olarak `spikes/sandbox/RESULTS.md`'de.
- **"Dene ve geri al" mekanizması:** olay kaydı ve snapshot'lar. Her olay, onu üreten eklentiyle ve eklentinin sürümüyle etiketlenir.
- **Görünürlük kayıt başına:** eklenti bir kaydı yazarken kimin görebileceğini söyler (`'all'` ya da kullanıcı listesi; GM hepsini görür). Şema ve migration bildirimi henüz yok; kalıcı şema değişikliği gereken ilk eklentiyle gelecek.
- **Ajan bağlantısı:** komut satırı (`npm run ext`), çünkü her kodlama ajanı kabuk komutu çalıştırabiliyor; MCP gerekirse sonra. Ajan şunları kullanır: elle yazılmış `AGENTS.md`, tip tanımları (sürümle birlikte gelen asıl referans), tip kontrolünden geçen örnek eklentiler ve senaryoları, saniyeler içinde koşan sahte masa, ve canlı masaya kurma (senaryolar tutarsa).
- **Paylaşım:** git, npm ya da dosya ile.
- **Oyuncuların internetten bağlanması:**
  - Cloudflare Quick Tunnel (`npm start -- --tunnel`): en zahmetsizi, ama adres her açılışta değişir; oyuncular aynı adla eski kimliklerine döner.
  - Kalıcı adres için Tailscale Funnel (GM'in ücretsiz Tailscale hesabı; kullanıcı seçti). Cloudflare adlı tünel (GM'in alan adı) de düşünülmüştü; kullanıcı Tailscale'i yeterli buldu.
  - GM bunlardan birini uygulamanın menüsünden seçer; oyuncular hiçbir şey kurmaz.
  - Kalıcı adres, telefona kurulan uygulamanın her oturumda çalışmasını da sağlar.
- **Uygulamalar:** telefonda ana ekrana kurulan web uygulaması (PWA); mağaza gerekmez. Android tam kurulumu yalnız https'te (tünel) yapıyor ve tünel adresi her açılışta değiştiği için kurulan uygulama bir oturum geçerli; kalıcı adres sonraki işte (kolay kurulum). Bilgisayar uygulaması Electron: sunucu zaten Node, içinde aynen çalışır; bilgisayardaki oyuncu linki uygulamaya yapıştırarak katılır, adres değişse de çalışır.
- **Füzyonlu sürüm** standart sürümün yanında ayrı bir paket olarak saklanır; masa açılırken hangisinin çalışacağı seçilir, geri dönüş bu seçimi değiştirmektir. Ajan aynı test yüzeyini kullanır (senaryolar, `npm test`, ölçüm komutu).
- **Repo dili:** README İngilizce (herkese açık repo), Türkçesi ayrı dosyada; arayüz Türkçe kalır.

## Route

0. **Akışların gözden geçirilmesi ve eklenti kurulumu** (kullanıcı istedi, 2026-12-03). Önce kullanıcıyla mevcut akışlar gözden geçirilir (bir eklenti istendiğinde ne oluyor, kurulum, güncelleme, geri alma, masa açma, oyuncu davet, füzyon önerisi vb.); yanlış kararlar ve gözden kaçanlar düzeltilir. Sonra: `npm run ext -- install` (öneri/onay yerine) ve masada Eklentiler penceresi (Done means 4). **MILESTONE** (kullanıcıyla inceleme)
1. **Arayüzün teması** (Done means 12). Düzen bitti ve kullanıcı kabul etti (done.md); renk/yazı kimliği kullanıcı daha yeni bir modele geçince yapılacak. **MILESTONE** (kullanıcı bakar)
2. **Ajanla yeni eklentiler** (Done means 4'ün gerçek kullanımı; kullanıcı seçti, 2026-12-03). Taze ajanlar `workshop/`'ta yazar ve dener, masaya kurulur (bu tur öneri/onay ile kuruldu; 2026-12-03'te kurulum ajanın komutuna ve masadaki Eklentiler penceresine geçti): mesafe cetveli, işaret (ping), token durumları ve can çubuğu, sahneler, görsel göster, GM notları, tur sayacı ve hatırlatmalar, serbest alanlı karakter kartı, ortak envanter, müzik ve ses; ayrıca mevcut örnekler (inisiyatif, büyü alanları). API yetmezse ajan durur ve neyin eksik olduğunu söyler. Tema ayrı ve sonra (kullanıcı daha yeni bir modelle yapacak). **MILESTONE** (kullanıcı kurdu; Cetvel ve İşaret 0.1.1 yeni kurulum yoluyla kurulacak)
3. **Grupla ilk gerçek oturum.** Kullanıcı yapar, yeni arayüzle. **MILESTONE**
4. **Uygulamaların kullanıcı cihazında denenmesi.** Yapıldı (done.md); kullanıcı kendi telefonuna ve bilgisayarına kurar. **MILESTONE**
5. **Ajanla özellik ekleme, füzyon denemesi ve son kontrol.** Done means'in hepsi kontrol edilir. **MILESTONE**

**Bilinmeyenler:**
- telefonda 30 fps: üst sınıf bir telefonda (2021) 53 fps ölçüldü; orta sınıf bir telefonda ölçülmedi. Takılırsa harita çizimi WebGL'e taşınır,
- kural API'sinin (komut, `react`, `see`) ajanın yazacağı özelliklere yetip yetmediği,
- füzyonun gerçekte ne kadar kazandıracağı: bugünkü darboğazlar çoğunlukla çizim ve görsel işi, eklentiler arası geçiş değil,
- arayüzde tıklama senaryolanmıyor: ajan arayüzü senaryo sonlarındaki ekran görüntüleriyle kontrol ediyor.

**Arka plan:** `survey.md`.

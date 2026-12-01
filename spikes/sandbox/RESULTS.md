# Kapalı kutu denemesi: sonuçlar (2026-12-01, bağımsız kontrolden sonra yeniden ölçüldü)

**Ortam:** 4 çekirdek, 11 GB, Node 22.22, Chromium headless shell 159 (GPU yok, yazılımla çizim). quickjs-emscripten 0.32.0.

**Sahne:** 8000×8000 sahne, 50 token, 200 duvar, 1500 px görüş yarıçapı, 5 görüş sahibi (oyuncu karakteri).

**Çalıştırma:**
- `node bench-server.mjs`
- `node probe-mem.mjs std|ng "<kod>"`
- `node probe-worker.mjs "<kod>"`
- `node probe-worker-rtt.mjs`
- `LD_LIBRARY_PATH=… node bench-client.mjs` (`CPU_THROTTLE=4` ile telefon sınıfı yaklaşımı)

## 1. Sunucu: çağrı başına maliyet (medyan / p95)

| Durum | Medyan | p95 |
|---|---|---|
| Doğal görüş hesabı, 1 görüş sahibi (kutusuz) | 0,76 ms | 1,05 ms |
| Kutu: boş eklenti | 0,035 ms | 0,055 ms |
| Kutu: inisiyatif kuralı (50 savaşçı) | 0,30 ms | 0,48 ms |
| Kutu: sis, çekirdek fonksiyonuyla, poligonu geri döndürüyor | 2,0 ms | 2,8 ms |
| Kutu: sis, kutunun **içinde** hesaplanıyor | **42 ms** | 61 ms |
| **Bir sürükleme adımı:** kutudaki sis eklentisi (5 görüş sahibi) + 4 oyuncu için görünürlük filtresi | **10,4 ms** | 13,3 ms |
| Worker iş parçacığına gidiş-dönüş (boş eklenti) | 0,09 ms | 0,15 ms |

## 2. Sunucu: koruma

| Durum | Sonuç |
|---|---|
| Sonsuz döngü (50 ms sınır) | 52 ms'de durdu. Aynı kutu sonra çalışmaya devam ediyor; yeni kutular sorunsuz. |
| Hata fırlatma | Yakalandı; yeni kutular sorunsuz. |
| Kutunun içinde `fetch`, `require`, `process`, `WebSocket` | Hiçbiri yok. Bu bir politikanın uygulandığını göstermez; sadece hiçbirinin içeri verilmediğini gösterir. |
| **Bellek patlaması** (`new Array(1e5).fill(1)` döngüsü, 32 MB ve 50 ms sınır) | **Koruma çalışmadı.** Ana iş parçacığı **3,5–4,5 sn kilitlendi**, süreç belleği **+1,5 GB** büyüdü ve geri verilmedi. Tek bir yerleşik çağrı zaman kontrolüne uğramıyor; WASM belleği hiç küçülmüyor. QuickJS-ng'de de aynısı oluyor. Diğer bellek kalıpları (nesne, `Array.from`, string) 50 ms içinde durdu. |
| Aynı bellek patlaması, **worker iş parçacığında**, 100 ms bekçi zamanlayıcısıyla | 104 ms'de öldürüldü, ana iş parçacığında en fazla 7 ms kesinti oldu (61 → 77 MB). Bellek büyümeden öldürüldü; büyüdükten sonra geri verilip verilmediği ölçülmedi. Öldürülen bir worker'ın yeniden başlatılma süresi ve eklenti başına worker'ın bellek maliyeti de ölçülmedi. |

**Sonuç:** eklentiler ana iş parçacığında değil, öldürülebilir bir worker'da çalışmalı. QuickJS'in kendi sınırları tek başına yeterli değil. Worker'ın bedeli çağrı başına yaklaşık 0,1 ms.

## 3. Tarayıcı: token sürüklenirken (GM'in yerel çizim senaryosu)

Bu test GM ekranını temsil ediyor: istemci tüm haritayı tutuyor ve sisi kendisi çiziyor. Oyuncunun ekranında sis sunucudan gelir; o maliyet 1. bölümdeki "sürükleme adımı" satırında, artı ağ gecikmesi.

Kare işi, çizimi zorla tamamlatarak ölçüldü; tablo iki çalıştırmanın medyanı. Bölüm bölüm ayrım güvenilir değil, çünkü Canvas 2D çizimi erteliyor ve maliyet bölümler arasında kayıyor. Toplam güvenilir.

| Mod | Normal CPU: kare işi / p95 kare aralığı | 4× yavaş CPU: kare işi / medyan aralık |
|---|---|---|
| Eklenti yok (sisi çekirdek hesaplıyor) | 14,2 ms / 16,8 ms → 60 fps | 61 ms / 67 ms → **15 fps** |
| Cetvel, iframe'de | 14,2–15,0 ms / 16,8 ms | 61 ms / 67 ms |
| Cetvel, QuickJS'te | 14,3 ms / 16,8 ms | 62 ms / 67 ms |
| **Sis eklentisi QuickJS'te** (her karede 5 görüş + poligonlar kutudan geçiyor) | **19,4 ms / 33 ms**, takılmalı: dizüstü hedefini kaçırıyor | **81 ms / 83 ms → 12 fps** |
| **Sis eklentisi tutamaçla** (eklenti sadece "şu tokenların görüşü" diyor; çekirdek hesaplıyor, önbelleğe alıyor, çiziyor) | **11,2 ms / 16,8 ms → 60 fps** | **47 ms / 50 ms → 20 fps** |
| Cetvel, tarayıcı **worker**'ında QuickJS | 14,5 ms / 16,7 ms; gecikme 1 kare (p95 1) | 62 ms; gecikme 1 kare |
| Eklenti yok, 2048 px harita | 13,0 ms | 57 ms |
| Sis eklentisi, 2048 px harita | 18,3 ms | 79 ms |

- **iframe gecikmesi** (sayılarak ölçüldü): normal CPU'da medyan 1 kare (p95 2), yavaş CPU'da 2 kare.
- **Cetvel gibi küçük eklentiler** hiçbir modda ölçülebilir bir fark yaratmıyor; 0,5 ms civarındaki farklar gürültü içinde.
- **Harita boyutu** darboğaz değil: 2048 px ile 8000 px arasındaki fark yaklaşık 1–4 ms. Önceki raporda "darboğaz harita" demiştim; bu yanlıştı.
- **Yavaş CPU'da asıl maliyet** her karede 5 görüşü baştan hesaplamak (yaklaşık 18 ms) ve yazılımla çizim. Sis eklentisi kutudayken, poligonları kutuya sokup çıkarmak bunun üstüne yaklaşık 20 ms daha ekliyor.

## 4. Tarayıcı: arayüz katmanının yalıtımı

Sütunlar, iframe içindeki kodun gördüğü sonucu gösteriyor. Son sütun ise **sunucuya gerçekten ulaşan** istekleri gösteriyor; asıl ölçüt bu.

| | Üst sayfa | fetch | img | WebSocket | iframe kendi adresini değiştirirse | Sunucuya ulaşan |
|---|---|---|---|---|---|---|
| Sadece `sandbox="allow-scripts"` | engelli | yanıt okunamıyor | hata | hata | — | **fetch, img, WebSocket upgrade, adres değişikliği**: hepsi sızdırıyor |
| sandbox + iframe içinde CSP `default-src 'none'` | engelli | engelli | engelli | engelli | — | **adres değişikliği hâlâ sızdırıyor** (`location.href = …?secret`) |
| sandbox + CSP + ana sayfada `frame-src 'none'` başlığı | engelli | engelli | engelli | engelli | engelli | **hiçbir şey**; srcdoc iframe yine çalışıyor |

**Sonuç:** üç katman birlikte gerekli: sandbox, iframe içinde CSP, ve ana sayfada `frame-src 'none'` (srcdoc iframe'leri bundan etkilenmiyor). **Test edilmeyen:** WebRTC (CSP bunu kapsamıyor), DNS prefetch.

## 5. Tarayıcı: istemci tarafında bellek patlaması

| Nerede | Sonuç |
|---|---|
| QuickJS ana iş parçacığında | **Sekme 4,3 sn dondu**; QuickJS sınırı sonunda durdurdu |
| QuickJS bir Web Worker'da, 100 ms bekçi | 159 ms'de öldürüldü; ana iş parçacığında en fazla 5 ms kesinti |

## Ne anlama geliyor

1. **Kutunun çağrı maliyeti küçük (0,03–0,4 ms), ama büyük veriyi kutuya sokup çıkarmak pahalı.** Poligonları kutudan geçiren sis eklentisi dizüstü hedefini kaçırdı (19 ms, takılmalı). Aynı özellik tutamaçla yazılınca, yani eklenti "şu tokenların görüşü" deyip çekirdek hesaplayınca, önbelleğe alıp çizince, 11 ms ve 60 fps. **Kutu kalabilir, ama API buna göre tasarlanmalı:** ağır hesap ve büyük veri çekirdekte kalır; eklentiler bildirimsel istekler ve tutamaçlarla çalışır.
2. **Eklentiler hem sunucuda hem tarayıcıda öldürülebilir bir worker'da çalışmalı.** QuickJS'in kendi sınırları bir kalıpta sunucuyu 4 sn kilitledi ve belleği 1,5 GB şişirdi; tarayıcıda sekmeyi 4,3 sn dondurdu. Worker'ın bedeli: sunucuda çağrı başına yaklaşık 0,1 ms, tarayıcıda kare kare çizimde 1 kare gecikme.
3. **Arayüz iframe'leri üç katmanla kurulmalı:** sandbox, iframe içinde CSP `default-src 'none'`, ve ana sayfada `frame-src 'none'`. Bunlardan biri eksikse veri sızıyor.
4. **Kare kare tepki gereken çizim** (cetvel gibi) istemcide bir worker'daki QuickJS'ten ya da iframe'den gelir. İkisinde de gecikme 1 kare civarı. Ana iş parçacığında çalıştırmak gecikmesiz, ama güvenli değil (bkz. 5. bölüm).
5. **Done means 6 (telefonda 30 fps) henüz karşılanmıyor, ve engel kutu değil.** Yavaş CPU'da tutamaçla sis 20 fps, eklentisiz durum 15 fps; zamanın çoğu yazılımla yapılan çizime gidiyor. Gerçek bir telefonda ve GPU'lu bir çizicide (ör. WebGL) yeniden ölçülmeli. Bu, çizici seçiminin işi.
6. **Burada doğrulanamayanlar:** gerçek telefon, GPU'lu çizim, ağ gecikmesi altında oyuncu tarafında sis, WebRTC ile sızıntı, worker'ın yeniden başlatılma süresi ve bellek maliyeti.

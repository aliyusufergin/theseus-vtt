## Facts

- `v0.2.0` kullanıcının onayıyla yayınlandı (kalıcı adres dahil). Sonraki sürüm etiketi yine ayrı izin ister.
- Kullanıcı arayüzü oynanabilir bulmadı; hedef "gösterişli bir ürün" (Done means 12, rota 1). Bugünkü arayüz: tarayıcının çıplak kontrolleri, İngilizce "Choose File", yan sütunda alt alta yığılı paneller (`docs/images/gm.png`). İnternetten açma seçimi yalnız uygulamanın menüsünde (macOS'ta üst çubukta) ve kullanıcı bulamadı.
- Eklenti API'si (`src/core/ui-api.ts`, `slot: side|main`) bozulmamalı; eklenti panelleri ortak görünümü kendiliğinden almalı (ör. ortak CSS, panel çerçevesi masadan).
- Testlerin seçicileri (`[data-ext="dice"] input[name=expr]` vb.) e2e, bench, tunnel-check ve masaüstü testinde kullanılıyor; tasarım değişince birlikte güncellenir.
- Telefon kare hızı ölçümü (`npm run bench -- --android`) yeni arayüzde yeniden alınmalı.

## Proposal

Önce görsel yönü kullanıcıya göster (bir iki ekran taslağı: GM masası, telefon), onay gelince GM ekranından başlayıp uygula. İnternetten açma seçimini masanın kendi ekranına taşımak bu işin parçası.

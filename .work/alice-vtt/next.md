## Facts

- **Rotanın bu makinede yapılabilir kısmında kalan tek iş kalıcı internet adresi** (rota 3). O da gerçek hesap istiyor (Tailscale hesabı ya da Cloudflare'de alan adı).
- **Mac kurulumu doğrulandı:** typecheck, `npm test` 42/42, `ext test` 8/8, örnekler 21/21, e2e, masaüstü denemesi geçti. Kum havuzu notları knowledge.md'de.
- **Gerçek telefonda sürükleme ölçüldü** (`npm run bench -- --android`): Realme RMX3311 (Brave), p95 kare 18,9 ms, yani 53 fps; hedef 30 fps. Telefon kablosuz hata ayıklamayla eşleşmiş durumda (setup.md).
- **`bench/baseline.json` hâlâ Linux (N150) kaydı.** Mac'in kaydı makine sakinken alınmalı (`npm run bench -- --save`); arkada GeForce NOW açıkken sunucu ölçümleri iki katına çıkıyordu. Kullanıcıya söylendi.
- **Done means durumu:**
  - Burada sınandı: 2, 3, 5, 6 (gerçek telefon dahil), 7, 8, 11.
  - Kullanıcının kendisi yapmalı: 1 (grup oturumu), 4 (ajanla iki özellik), 9 (uygulamaları cihaza kurmak), 10 (füzyon).
- `v0.1.0` yayınlandı. `Unreleased`'da: e2e ve bench temizliği, bench kare ölçümü ve `--android`, AGENTS.md'deki örnek yolu.

## Proposal

1. Makine sakinken Mac ölçüm kaydını al ve commit'le.
2. Kalıcı internet adresi: Tailscale Funnel ve Cloudflare adlı tünel; GM menüden seçer. Önce hangisiyle başlanacağını ve hesabı kullanıcıya sor. Hesap ve alan adı kullanıcıda; dışa dönük her adım için izin al. Telefon bağlı olduğu için kurulu uygulamanın (PWA) kalıcı adresle oturumlar arasında çalıştığı gerçek cihazda denenebilir.

Kullanıcı bu arada kilometre taşlarını dener (1, 4, 9, 10); bulduklarını steer ile al.

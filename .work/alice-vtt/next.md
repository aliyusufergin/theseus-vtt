## Facts

- **Rotanın bu makinede yapılabilir kısmı bitti.** Kalan her madde kullanıcıda ya da gerçek hesap/cihaz istiyor.
- **Mac kurulumu doğrulandı (2026-12-02):** typecheck, `npm test` 42/42, `ext test` 8/8, örnekler 21/21, e2e, masaüstü denemesi geçti. Kum havuzu notları knowledge.md'de.
- **Bench'in kare ölçümü artık ekranın kare saatinden bağımsız** (journal). Mac'te başsız tarayıcı 10 fps'e kilitli olduğu için eski ölçüm anlamsızdı.
- **`bench/baseline.json` hâlâ Linux (N150) kaydı.** Mac'in kaydı makine sakinken `npm run bench -- --save` ile alınmalı. Kullanıcıya söylendi: arkada GeForce NOW gibi bir şey açıkken alınmamalı.
- **Done means durumu:**
  - Burada sınandı: 2, 3, 5, 6 ve 8 (emülasyonda), 7, 11.
  - Kullanıcının kendisi yapmalı: 1 (grup oturumu), 4 (ajanla iki özellik), 9 (uygulamaları cihaza kurmak), 10 (füzyon).
  - 6'nın telefonda 30 fps'i gerçek cihazda ölçülmeli.
- `v0.1.0` yayınlandı. `Unreleased`'da: e2e temizliği, bench kare ölçümü, AGENTS.md örnek yolu.

## Proposal

1. Makine sakinken Mac ölçüm kaydını al (`npm run bench -- --save`), commit'le.
2. Kullanıcı telefonunu bağlayınca gerçek cihazda kare hızını ölç (Android: `chrome://inspect` / Playwright `_android`; iPhone: Safari Web Inspector).
3. Sonra kalıcı internet adresi: Tailscale Funnel ve Cloudflare adlı tünel; GM menüden seçer. Hesap ve alan adı kullanıcıda; dışa dönük her adım için izin al.

Kullanıcı bu arada kilometre taşlarını dener (1, 4, 9, 10); bulduklarını steer ile al.

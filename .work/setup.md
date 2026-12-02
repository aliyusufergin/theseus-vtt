# Proje için makineye kurulanlar

- **Mac — Playwright Chromium** (`~/Library/Caches/ms-playwright/`: chromium, chromium_headless_shell, ffmpeg; ~300 MB). Geri almak: `npx playwright uninstall --all` ya da klasörü silmek.
- **Kullanıcının Android telefonu (RMX3311)** — kablosuz hata ayıklamada bu Mac eşleştirildi. Geri almak: telefonda Geliştirici seçenekleri → "USB hata ayıklama yetkilendirmelerini iptal et" ve kablosuz hata ayıklamayı kapatmak.
- **Kullanıcının Tailscale ağı (tailnet)** — Funnel bu Mac için izinli (2026-12-02, kullanıcı onayladı). Geri almak: Tailscale yönetim paneli → Access controls'ta `funnel` nodeAttr'ını kaldırmak. Funnel yalnız masa açıkken çalışıyor; kalıcı bir serve yapılandırması bırakılmadı (`tailscale funnel status`: "No serve config").

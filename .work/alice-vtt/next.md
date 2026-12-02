## Facts

- **Rotada yapılabilir teknik iş kalmadı.** Kalan üç madde kullanıcının kilometre taşları:
  - 1: grupla gerçek oturum, artık kalıcı adresle (`npm start -- --tailscale` ya da uygulama menüsü);
  - 2: uygulamaları kendi cihazlarına kurmak;
  - 4: ajanla iki özellik, füzyon, son kontrol.
- **Kalıcı adres:** Tailscale Funnel bitti ve gerçekte doğrulandı (tunnel-check, gerçek telefonda kurulu uygulama). Cloudflare adlı tünel kullanıcı kararıyla çıktı (`.work/parked.md`).
- **Ölçüm:** `bench/baseline.json` Mac'in (M4 Pro). Gerçek telefon RMX3311 (Brave), kablosuz adb eşli; `npm run bench -- --android` p95 18,9 ms.
- **Testler:** `npm test` 43/43, e2e, masaüstü, `ext test`, bench "gerileme yok".
- **Done means:** 2, 3, 5, 6, 7, 8, 11 burada sınandı; 1, 4, 9, 10 kullanıcıda.
- `Unreleased`'da birikenler: Tailscale Funnel, bench düzeltmeleri ve `--android`, ulaşılamıyor sayfasının kendiliğinden yeniden denemesi, tünel düzeltmeleri. Yeni sürüm etiketi ayrı izin ister.

## Proposal

Kullanıcı kilometre taşlarını denerken bulduklarını steer ile al. Hepsi tutunca:
1. Son bağımsız kontrol: spec'e karşı, son kontrolden (`a2432a1`) bu yana değişenler.
2. `next.md`'yi sil.
3. setup.md'deki kurulumlar için kullanıcıya sor: Chromium, telefon eşleşmesi, Funnel izni.

İstenirse yeni sürüm (`v0.2.0`) ayrı izinle.

## Facts

- **Kalıcı adres (Tailscale Funnel) bitti ve gerçekte doğrulandı:**
  - `tunnel-check --tailscale` geçti, bağımsız kontrol sonrası sürüm dahil;
  - gerçek telefonda kurulan uygulama, masa yeniden açılınca aynı adres ve kimlikle döndü;
  - Funnel her seferinde masayla kapandı.
- **Rota 3'te kalan: Cloudflare adlı tünel.** Kullanıcının Cloudflare'de alan adı gerekir; henüz sorulmadı.
- **`bench/baseline.json` artık Mac'in (M4 Pro).** Masaüstü sürükleme ölçümü düzeltildi; eskiden token yerine araç çubuğuna basıyordu.
- **Gerçek telefon:** RMX3311 (Brave), kablosuz adb eşli; `npm run bench -- --android` p95 18,9 ms.
- **Testler:** `npm test` 43/43, e2e, masaüstü, `ext test`, bench "gerileme yok".
- **Done means:** 1, 4, 9, 10 kullanıcıda; diğerleri burada sınandı.

## Proposal

Cloudflare adlı tünel. Önce kullanıcıya sor:
- alan adı var mı;
- Tailscale yetiyorsa bu madde gerekli mi.

Yetiyorsa rota maddesini kapatmak kullanıcının kararı (steer). Ardından son bağımsız kontrol, kilometre taşları kullanıcıda.

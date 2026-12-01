## Facts

- **Route 1 tamam. Sırada MILESTONE var: grupla ilk gerçek oturum.** Bunu kullanıcı yapar (Done means 1). Masa şunlarla hazır:
  - harita (karolu), token, zar, sohbet, sis,
  - GM ve oyuncu linkleri, aynı adla yeniden katılma,
  - `npm start -- --tunnel` ile internet,
  - Türkçe README (kurulum ve oynama).
- **Doğrulama:**
  - `npm test`: 21 test, düşmanca girdi dahil.
  - `npm run test:e2e`: 16 adım.
  - Gerçek tünel kontrolü (`test/tunnel-check.ts`) bir kez geçti. Ondan sonra `main.ts`'te küçük değişiklikler oldu (127.0.0.1, hata mesajındaki adresin link sanılmaması, tünel kapanış mesajı); bunlar gerçek tünelde yeniden denenmedi.
- **Ölçümler, GPU'suz headless Chromium'da:**
  - token sürükleme: GM ekranında (8000 px harita, 50 token, sis) 60 fps,
  - telefon görünümünde 4 kat yavaş CPU ile medyan 60 fps, p95 50 ms,
  - gerçek telefon ölçülmedi (`test/bench-client.ts`).
- **İki bağımsız kontrol yapıldı ve bulguları düzeltildi.** Kalan notlar:
  - maskeli sis karoları silinmiyor (disk büyür),
  - 8000 px harita yüklemek kuyruğu yaklaşık 2 sn bekletir,
  - sis hücresi sonradan değiştirilen ızgarayla kayabilir,
  - GM bir oyuncuyu silemez ya da token sahibini değiştiremez,
  - `/ext/*.js` kimlik sormuyor.
- **Ortam:** `cloudflared` scratchpad'deki `cf/` klasöründe (deneme için indirildi). Kullanıcı kendi makinesine kendisi kurar.

## Proposal

**Sıradaki iş:** kullanıcı grubuyla oynar ve neyin aksadığını anlatır. Ardından gelecekler:
- oturumdan çıkan sorunlar,
- Route 2: ajan yüzeyi (dokümanlar, sahte masa, test masası, onay ve geri alma ekranı).

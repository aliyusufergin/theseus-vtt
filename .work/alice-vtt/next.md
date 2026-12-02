## Facts

- **Kalıcı adres, Tailscale Funnel yazıldı** (`npm start -- --tailscale`, uygulamada Masa → İnternetten katılım → Kalıcı adres).
  - Sahte Tailscale CLI ile çekirdek testi geçti: adres, izin, giriş, kurulum, GM'in kendi ayarları, geride kalan tünelin kapatılması.
  - İlk sürüm gerçek Funnel'dan geçti (`tunnel-check --tailscale`, kullanıcı onayıyla). Funnel ağda izinli (setup.md).
- **Bağımsız kontrol sonrası değişti; gerçek Funnel'da henüz yeniden denenmedi:**
  - Funnel açılmadan önce `funnel status --json` okunuyor.
  - Adres yalnız "Available on the internet" satırından sonra okunuyor. Bu metin Tailscale'in koduna dair hatırlanan bilgi, gerçek çıktıda görülmedi.
  - Yeniden denemek internete açmak demek: kullanıcıya soruldu.
- Testler: `npm test` 43/43, e2e, masaüstü, `ext test` geçti.
- **Gerçek telefon:** RMX3311, Brave, kablosuz adb eşli; `npm run bench -- --android` p95 18,9 ms.
- **`bench/baseline.json` hâlâ Linux kaydı.** Mac'inki makine sakinken alınacak.
- **Done means:** 1, 4, 9, 10 kullanıcıda.

## Proposal

1. Kullanıcı onaylarsa `node dist/test-e2e/tunnel-check.js --tailscale` yeniden: yeni ayrıştırmanın gerçek Funnel'da tuttuğunu doğrula. Tutmazsa adres okumayı gerçek çıktıya göre düzelt.
2. Kalıcı adresten kurulan PWA'nın gerçek telefonda oturumlar arasında çalışması: Funnel açıkken telefonda kur, masayı kapatıp aç, uygulama yeniden bağlanıyor mu. Bu da internete açmak ister; kullanıcıya sor.
3. Cloudflare adlı tünel (rota 3'ün kalanı): kullanıcının alan adı gerekir.
4. Makine sakinken Mac ölçüm kaydı.

## Facts

- **Route 1 sürüyor.** Harita, token, sohbet ve sis bitti; internet üzerinden bağlantı kaldı.
- **Sis** (`extensions/fog`):
  - GM sisi açıp kapatıyor, sürükleyerek alan açıp kapatıyor, "hepsini aç/kapat" diyebiliyor.
  - Oyuncuya sadece tamamen açık karolar ve kenarlarda sunucuda maskelenmiş karolar gidiyor. Tam harita sadece GM'de.
  - Sisteki tokenlar oyuncuya gitmiyor; oyuncunun kendi tokenı istisna.
  - Sis açıkken yüklenen yeni harita tamamen sisli başlıyor.
- **Çekirdekte yeni olanlar:**
  - `see` (görünürlük kuralı), `react` (tepki), `ctx.ext`, `ctx.images` (bkz. knowledge → Kural API'si),
  - sunucu her bağlantının elindeki kayıtları izleyip fark gönderiyor,
  - komut ve tepkiler birlikte gönderiliyor,
  - kapanışta açık HTTP bağlantıları kesiliyor (önceden Ctrl+C takılabiliyordu).
- **Sohbet** (`extensions/chat`): herkese açık mesaj ve fısıltı.
- **Doğrulama:**
  - `npm test`: 19 test.
  - `npm run test:e2e`: 15 adım. Oyuncuya inen her görsel piksel piksel taranıyor. Negatif kontrol yapıldı: maskeleme bozulunca test sızıntıyı yakalıyor.
  - `node dist/test-e2e/bench-fog.js`: 8000×8000 haritayı karolara bölme 2 sn, alan açma 0,26 sn, token taşıma 0,09 ms.
  - `node dist/test-e2e/look.js <klasör>`: ekran görüntüleri.
- **Bağımsız kontrol yapıldı ve bulgular düzeltildi** (journal'a bakın). Düzeltilmeyen notlar:
  - Her alan açma yeni maskeli karo dosyaları yazıyor, ve bunlar silinmiyor (gerçek bir haritada oturum başına yüzlerce MB olabilir).
  - 8000×8000 bir haritayı yüklemek komut kuyruğunu yaklaşık 2 saniye bekletiyor.
  - Sis hücre boyutu sis açıldığı andaki ızgaradan alınıyor; ızgara sonra değişirse çizilen ızgarayla hizası kayıyor.
  - Fogdaki bir tokenın varlığı hata mesajlarından anlaşılabiliyor; gizli tokenlar için bu kapatıldı.
  - `/ext/*.js` kimlik sormadan veriliyor; eklenti koduna sır yazılmamalı.
- **Bilinen sınırlar:**
  - GM'in tarayıcısı 8000×8000 haritanın bütün karolarını yüklüyor (yaklaşık 256 MB). Telefondaki oyuncu sadece açık alanı alıyor.
  - Istemci tarafında kare hızı ölçülmedi (Done means 6).
  - Token görseli yok.

## Proposal

**Sonraki hedef:** oyuncuların internetten bağlanması. Route 1'in son parçası, ve ardından grupla ilk gerçek oturum (MILESTONE) geliyor.

**Önce karar:** yöntemi bir survey ile seçmek gerekiyor. Seçenekler: Cloudflare Tunnel, Tailscale Funnel, ngrok, port yönlendirme, ya da bir VPS.

**Kullanıcıya sorulacak:** dış bir servise bağlanmak geri dönülmesi zor ve başkalarına ulaşan bir eylem. Hangi servisin kullanılacağına kullanıcı karar verir.

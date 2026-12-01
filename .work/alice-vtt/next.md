## Facts

- **Kullanıcı kutuyu kaldırdı.** Eklentiler tam yetkiyle çalışıyor, güvenlik kullanıcıya bırakıldı. Spec buna göre güncellendi: niyet, taahhütler, Done means 4, 5 ve 6, varsayımlar ve rota. Gerekçe journal'da.
- **Çekirdek iskeleti hâlâ kutulu haliyle duruyor** (commit 65d3255):
  - `src/core/sandbox/` (QuickJS, worker, bekçi),
  - `src/core/validate.ts`,
  - istemcideki iframe köprüsü ve CSP,
  - kutuya özel testler.
- **Kalacak olanlar:**
  - otoriter durum, görünürlük filtresi (`visibility.ts`), olay kaydı ve snapshot (`store.ts`),
  - kimlik ve katılım, yeniden bağlanma,
  - zar eklentisi,
  - bağımsız kontrolde bulunan düzeltmeler: prototip adları, manifest yolu, bozuk eklentinin sunucuyu başlatmaması, yırtık log yazımı, boş koleksiyon.
- **Doğrulama:** `npm test` ve `npm run test:e2e`; bkz. `.work/knowledge.md`.

## Proposal

**Sonraki hedef:** Route 1, kutuyu çekirdekten çıkarmak.
- Kurallar sıradan bir JS modülü olarak yüklenecek; arayüz sayfaya doğrudan yerleşecek.
- Hata fırlatan eklenti yakalanacak ve GM'e gösterilecek.
- Gizli zar ve yeniden başlatma testleri yeşil kalmalı.

**Neden şimdi:** sonraki eklentiler (harita, token, sis) bu yeni biçimde yazılacak.

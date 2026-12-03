## Facts

- Kullanıcının masasında (kaynaktan açılan uygulama) on eklenti ve iki örnek kurulu (öneri/onay ile). Sahneler ve ızgara hizalama yerleşik; tüm testler yeşil, son commit `cb2918f`.
- Cetvel ve İşaret 0.1.1 (ızgara başlangıcını izliyor) masaya kurulmadı; kullanıcının uygulamayı yeniden açması gerekiyor (yeni harita/sis kodu için), sonra yeni kurulum yoluyla kurulacak.
- Kullanıcı öneri/onay akışını kaldırttı (journal 2026-12-03, spec Done means 4 ve Route 0). Kullanıcı compact sonrası mevcut akışların hepsini birlikte gözden geçirmek istiyor.
- Bilinen küçük şeyler: silinen sahnenin başka eklentilerdeki kayıtları kalır; sahnelerden önceki başka eklenti kayıtları her sahnede görünür; token-status `hp` kaydı başka sahnedeki tokenın sahibine gider.
- API eksikleri (journal): arayüz başka eklentinin verisini okuyamıyor, geçici yayın yok, `onPointer` yalnız basış başı, eklentiler birbirinin komutunu çağıramıyor, `ctx`'te kullanıcı listesi yok.

## Proposal

Kullanıcıyla akışları tek tek gözden geçir (Route 0): her akış için bugün adım adım ne oluyor (kim, nerede, hangi komut/ekran), neresi gereksiz ya da eksik. Akışlar: eklenti isteme→yazma→deneme→kurma; güncelleme; geri alma/kaldırma; açma/kapama; masayı açma (uygulama, npm start); oyuncu davet ve internetten katılım; oyunu taşıma (dışa/içe aktarma); füzyon; ajanın kullandığı belgeler (AGENTS.md). Kod okuyarak hazırlan, kullanıcıya sade bir liste sun; düzeltmeleri kullanıcı seçince yap. Install komutu ve Eklentiler penceresi bu incelemenin sonunda.

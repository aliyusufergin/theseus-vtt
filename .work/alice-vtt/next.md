## Facts

- **Route 1 sürüyor.** Harita ve tokenlar bitti; sohbet, sis ve internet bağlantısı kaldı.
- **Harita eklentisi** (`extensions/map`):
  - kaydırılıp yakınlaştırılan bir Canvas 2D tahta (fare tekerleği, parmakla sıkıştırma),
  - GM harita görseli yükler ve ızgara ayarlar,
  - diğer eklentilere `addLayer`, `onPointer`, `toScreen` ve `center` API'si verir.
- **Token eklentisi** (`extensions/tokens`):
  - GM tokenı istediği gibi ekler; isterse gizli olarak ekleyebilir, sonra gösterip yeniden gizleyebilir,
  - oyuncu kendi tokenını ekler ve parmakla ya da fareyle sürükler,
  - başkasının tokenını taşıyamaz.
- **Çekirdekte yeni olanlar:**
  - görsel deposu: `POST /asset` sadece GM için, `GET /asset/<hash>` görünürlük kuralıyla (bkz. knowledge),
  - kullanıcı listesi (`table.users`),
  - panel yerleşimi (`slot`),
  - istemci artık sadece değişen paneli yeniden kuruyor.
- **Doğrulama:** `npm test` (14) ve `npm run test:e2e`, bu sürümde ikisi de geçiyor. Uçtan uca denemenin 12 adımına harita ve token adımları eklendi:
  - oyuncu, kendisine görünmeyen bir görseli indiremiyor,
  - gizli token oyuncunun ağ trafiğine gitmiyor,
  - telefonda parmakla sürüklenen token GM'de görünüyor,
  - gösterilen token oyuncuya gidiyor, yeniden gizlenince ekranından kalkıyor.
- **Görsel kontrol:** `node dist/test-e2e/look.js <klasör>` GM ve telefon ekranının görüntüsünü alıyor; ikisinde de düzen doğru.
- **Bilinen sınırlar:**
  - harita görseli tek parça yükleniyor; 8000×8000 bir görsel telefonda yaklaşık 256 MB bellek ister (sisle birlikte parçalara bölünecek),
  - token görseli yok, sadece renkli daire,
  - hız ölçülmedi.

## Proposal

**Sonraki hedef:** sohbet eklentisi (küçük), sonra sis.

**Sisin istediği:**
- Sunucunun her oyuncu için görüş alanını hesaplaması.
- Oyuncuya sadece açılmış alanın harita parçalarının gitmesi; yarım kalan parçalar maskelenmiş olarak.
- Sisin içindeki tokenların filtrelenmesi. Görünürlük artık yazma anındaki `visibleTo` ile sınırlı kalamaz; projeksiyona eklenti tarafından bir filtre eklenmesi gerekiyor.

Bu, route 1'in en riskli işi.

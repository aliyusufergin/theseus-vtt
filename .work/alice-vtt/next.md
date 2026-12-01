## Facts

- **Rotadan biten son iş:** dışa aktarım (Done means 7; `done.md`). Kod `src/server/transfer.ts` (dışa ve içe aktarım), `src/server/import.ts` (komut), `GET /export` (`src/server/server.ts`), `Table.capture` (`src/core/table.ts`), GM ekranında "Dışa aktar" düğmesi.
- **Doğrulama:** `npm test` 30 test (tam gidiş-dönüş: gizli bilgi, görseller, oyuncu kimlikleri, hiç yerleşiği olmayan hedef, bozuk dosya, dolu klasör, duran ya da kodu eksik eklenti). `npm run test:e2e` 19 adım; son adım tarayıcıdan dışa aktarıp başka kurulumda açıyor.
- **Bilinen sınırlar:** journal'ın dışa aktarım girdisinde. Önceki sınırlar: geri alma sadece öneriyle kurulanlar için; arayüz kodu sahte masada denenmiyor; maskeli sis karoları silinmiyor; harita yükleme kuyruğu ~2 sn bekletiyor; `/ext/*.js` kimlik sormuyor.
- **Denenmeyenler:** gerçek telefon, grupla gerçek oturum, kullanıcının kendisinin ajanla özellik eklemesi.

## Proposal

Rotanın kodla yapılacak kısmı bitti. Sırada MILESTONE: kullanıcı grubuyla en az iki saatlik gerçek oturumu yapar (Done means 1, 2, 6'nın telefon kısmı). Oturumda çıkan sorunlar düzeltilir; ardından son kontrol ve kullanıcının ajanla iki özellik eklemesi (Done means 4).

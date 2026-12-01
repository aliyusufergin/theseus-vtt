## Facts

- **Rotadan biten iki iş:** ajan yüzeyi ile geri alma ve hata fırlatan eklenti (`done.md`).
- **Geri alma:**
  - Kod: `src/server/proposals.ts` (kayıt noktaları, `rollback`, `recover`), `Table.rollback/mark/after` (`src/core/table.ts`), `Store.truncate/entriesAfter` (`src/core/store.ts`).
  - İstemci: `showInstalls`/`confirmRollback` (`src/client/main.ts`).
  - Dosyalar:
    - `data/checkpoints.json`: geri alma noktaları,
    - `data/extensions/`: onaylanan eklentiler,
    - `data/undone/`: geri alınanların yedeği,
    - `data/rollback.json`: sadece geri alma sürerken var.
- **Doğrulama:**
  - `npm test`: 29 test. Geri alma, yeniden başlatma, çökme sonrası tamamlama, eski kayıp bilgisinin reddi ve modül yüklenirken sızıntı olmaması dahil.
  - `npm run test:e2e`: 18 adım; iki ardışık koşuda geçti. Hata fırlatan eklenti öneriyle kurulur, GM uyarılır, "Geri al" ile kurulumdan önceki ana dönülür.
  - Ekran görüntüleri: `node dist/test-e2e/look-proposal.js <klasör>`.
- **Bilinen sınırlar:**
  - Geri alma sadece öneriyle kurulanlar için.
  - Bir komut, geri alma noktası alınması ile kurulum arasına sıkışırsa o da geri alınır (önizlemede sayılır).
  - Arayüz kodu sahte masada denenmiyor.
  - Önceki notlar: maskeli sis karoları silinmiyor; harita yükleme kuyruğu ~2 sn bekletiyor; `/ext/*.js` kimlik sormuyor; gerçek telefon ve grupla oturum denenmedi.

## Proposal

Rotanın kalan işi dışa aktarım (Done means 7): durum, harita görselleri, kurulu eklentiler ve sürümleri, gizli bilgi bir dosyaya çıkar ve başka bir kurulumda aynı haliyle açılır. Ondan sonra MILESTONE: kullanıcı grubuyla gerçek oturumu yapar.

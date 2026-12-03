## Facts

- Ajanların yazdığı on eklenti ve iki örnek kullanıcının masasına kuruldu (2026-12-03, kaynaktan açılan uygulama). Kullanıcının elle denemesi ve yorumu bekleniyor.
- Sahneler yerleşik (harita, token, sis); ajanın `workshop/scenes`'i kaldırıldı. Sahnesiz eski masa yükseltmesi core testinde sınanıyor. Oyuncu tokenları sahneyle gelmez; GM Tokenlar sekmesinden getirir.
- Çekirdek: komut kendi yazdığını okuyor; yeni bağlantı ve görsel izni yalnız komutlar arasında (`Table.atRest`).
- Bilinen küçük şeyler: silinen sahnenin başka eklentilerdeki kayıtları kalır (görünmez); sahnelerden önceki başka eklenti kayıtları her sahnede görünür; token-status'ın `hp` kaydı başka sahnedeki tokenın sahibine gitmeye devam eder (yalnız kendi tokenı).
- API eksikleri (journal): arayüz başka eklentinin verisini okuyamıyor, geçici yayın yok, `onPointer` yalnız basış başı, eklentiler birbirinin komutunu çağıramıyor, `ctx`'te kullanıcı listesi yok.

## Proposal

Kullanıcı uygulamayı yeniden açınca cetvel ve ping 0.1.1 sürümlerini öner (ızgara başlangıcını izliyorlar). Sonra kullanıcının denemesini bekle; yorumlarına göre düzelt. Sonra API eksiklerini konuş.

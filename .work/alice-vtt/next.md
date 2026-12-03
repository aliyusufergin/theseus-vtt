## Facts

- Ajanların yazdığı on eklenti `workshop/`'ta, örnekler `examples/`'ta; hepsi birlikte senaryolarıyla tutuyor. Henüz masaya önerilmedi: kullanıcının masayı açması (`npm start` ya da uygulama) gerekiyor, sonra `npm run ext -- propose <klasör>`.
- Sahneler yerleşik (harita, token, sis); ajanın `workshop/scenes`'i kaldırıldı. Sahnesiz eski masa yükseltmesi core testinde sınanıyor. Oyuncu tokenları sahneyle gelmez; GM Tokenlar sekmesinden getirir.
- Çekirdek: komut kendi yazdığını okuyor; yeni bağlantı ve görsel izni yalnız komutlar arasında (`Table.atRest`).
- Bilinen küçük şeyler: silinen sahnenin başka eklentilerdeki kayıtları kalır (görünmez); sahnelerden önceki başka eklenti kayıtları her sahnede görünür; token-status'ın `hp` kaydı başka sahnedeki tokenın sahibine gitmeye devam eder (yalnız kendi tokenı).
- API eksikleri (journal): arayüz başka eklentinin verisini okuyamıyor, geçici yayın yok, `onPointer` yalnız basış başı, eklentiler birbirinin komutunu çağıramıyor, `ctx`'te kullanıcı listesi yok.

## Proposal

Kullanıcı masayı açınca eklentileri öner (bir ya da birkaç öneri), onay ekranında neye bakacağını söyle. Sonra API eksiklerini kullanıcıyla konuş.

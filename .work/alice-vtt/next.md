## Facts

- `v0.2.0` kullanıcının onayıyla yayınlandı. Sonraki sürüm etiketi yine ayrı izin ister.
- Tema (renk/yazı kimliği) bekliyor: kullanıcı onu daha yeni bir modelle yapacak. Renkler `src/client/index.html`'deki CSS değişkenlerinde; tema yalnız onları (ve yazı tipini) değiştirmeli. Beş görsel yön Claude'daki özel tasarım sayfasında.
- Düzen bitti ve commit'lendi: sağda sekmeler (manifest `title`, okunmamış noktası), telefonda alt sekme çubuğu ve haritanın üstünde açılan panel, üst çubukta masadakiler/bağlı olanlar, "Oyuncu davet et" penceresinde linkler ve internet seçimi (aynı ağ / geçici / kalıcı; `npm start` masasında ve hızlandırılmış sürümde de), boş haritada yol gösterme ve sürükle-bırak, tek dokunuşla zar, toparlanmış paneller. Testler panelleri `theseus.show(ad)` ile açıyor (ui-check de).
- Doğrulandı: typecheck, `npm test` 44/44, `ext test` 8/8 (görüntülere bakıldı), e2e, masaüstü testi, bench "gerileme yok" (telefon sürükleme p95 7,0 ms, kayıt 5,1 ms; eşik içinde), README görüntüleri yenilendi. Bağımsız kontrol: sızıntı yok; değişen eklentinin paneli boş kalıyordu, düzeltildi.
- e2e'deki "4321" (canavar canı) kontrolü bir kez rastgele bir kimlik ya da zaman damgasındaki rakamlarla düştü; artık yalnız tek başına sayı olarak arıyor.
- Bilinen küçük şeyler (düzeltilmedi): bilgisayar uygulamasında davet penceresinden seçilen tünelde eksik bir şey varsa uygulamanın kendi uyarı kutusu da çıkabiliyor (iki uyarı); gizli sekmedeki üçüncü taraf paneller açılana kadar 0×0 ölçülür; panelini boş bırakan (gizlemeyen) eklentinin sekmesi kalır.

## Proposal

Kullanıcıya göster (kilometre taşı: arayüz). Uygulamayı kaynaktan (`npm run desktop`) ya da `npm start` ile açıp bakmasını iste; yorumuna göre düzelt. Yeni sürüm etiketi ve tema ayrı karar.

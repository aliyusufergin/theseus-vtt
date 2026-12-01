# Journal

- **2026-12-01, kapalı kutu denemesi** (`spikes/sandbox/RESULTS.md`, iki bağımsız kontrolden sonra). Kutu kalıyor; uygulamada değişenler:
  1. Eklentiler sunucuda da tarayıcıda da öldürülebilir bir worker'da çalışır. QuickJS'in kendi sınırları bir kalıpta (`new Array(1e5).fill(1)`) sunucuyu 4 sn kilitledi ve belleği 1,5 GB şişirdi; tarayıcıda sekmeyi 4,3 sn dondurdu.
  2. Arayüz iframe'leri üç katmanla kurulur: sandbox, iframe içinde CSP, ana sayfada `frame-src 'none'`. Biri eksikse fetch, img, WebSocket ya da adres değişikliği ile veri sızıyor.
  3. API tutamaçlarla çalışır, büyük veri kutuya girip çıkmaz. Poligonları kutudan geçiren sis 19 ms ve takılmalı; tutamaçla yazılan sis 11 ms ve 60 fps.

  Telefonda 30 fps (Done means 6) bu ortamda karşılanmadı: yavaş CPU'da en iyi durum 20 fps, ve engel yazılımla yapılan çizim. Gerçek cihazda ve GPU'lu bir çizicide yeniden ölçülecek.

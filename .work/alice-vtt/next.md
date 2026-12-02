## Facts

- **Rotanın bütün yapılabilir kısmı bitti.** Kalan her madde kullanıcıda (kilometre taşları).
- **Son prova (journal 2026-12-02, son kilometre taşı provası):** taze ajanlarla bir çizim özelliği (`examples/spell-areas`) ve gerçek bir füzyon yapıldı. Füzyonda harita değiştirme %19 hızlandı. İkisi de öneri yoluyla deneme masasına kuruldu ve çalıştı.
- **Son kontrol:**

  | Kontrol | Sonuç |
  |---|---|
  | typecheck | geçti |
  | `npm test` | 42 |
  | `ext test` | 8/8 |
  | örnekler | 20/20 |
  | e2e | geçti |
  | masaüstü | geçti |
  | bench | gerileme yok |
  | `fuse check` (init kopyası, uçtan uca dahil) | geçti |

  CI'da da aynısı koşuyor.
- **Done means durumu:**
  - **Burada sınandı:** 2 (gizli bilgi), 3 (yerleşikler eklenti), 5 (hatalı eklenti), 6 ve 8 (performans, emülasyonda), 7 (dışa aktarım), 11 (repo).
  - **Kullanıcının kendisi yapmalı:**
    - 1: grup oturumu;
    - 4: ajanla iki özellik, koda bakmadan;
    - 9: uygulamaları kendi cihazlarına kurmak;
    - 10: füzyonu kendisi istemek.
  - 6'nın telefonda 30 fps'i gerçek cihazda ölçülmeli.
- **`v0.1.0` yayınlandı** (kullanıcı onayı, 2026-12-02): kurulum dosyaları Releases'te. Özel güvenlik bildirimini kullanıcı açtı.

- **Yeni rota maddesi:** kalıcı internet adresi (Tailscale Funnel, Cloudflare adlı tünel; kullanıcı seçti). Geliştirme Mac'te ve gerçek telefonla sürecek; kurulum notları knowledge.md'de.

## Proposal

Mac'te ilk iş: kurulumu doğrula (`npm ci`, testler, `npm run bench -- --save`), telefonu bağlayıp kare hızını gerçek cihazda ölç. Sonra kalıcı internet adresi: Tailscale Funnel ve Cloudflare adlı tünel. GM menüden seçer; gerçek hesaplarla denenir. Hesap açma ve alan adı kullanıcının işi; dışa dönük her adım için izin al. Kullanıcı bu arada kilometre taşını dener: 1, 4, 9, 10. Bulduklarını steer ile al. Hepsi tutunca son bağımsız kontrol, `next.md` silinir, iş biter.

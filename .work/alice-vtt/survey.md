# Survey: alice-vtt (çalışma adı; ürün adı henüz yok)

Tarih: 2026-12-01. Etiketler: **[K]** kaynak gösteriyor, **[Ç]** çıkarım/öneri.

## Intent

Bu ürün, oyun sisteminden bağımsız bir sanal masa. Bir grup, ister aynı masada ister uzaktan, birlikte oynayabiliyor. Oyuncular zahmetsizce katılıyor. GM için kurulum, kod bilmeyen birinin tek başına üstesinden gelebileceği kadar kolay.

Özellik eklemek kolay; yerleşik özellikler de eklentilerle aynı yoldan geliyor ve ayrıcalıkları yok. Kod bilmeyen bir GM bile ne istediğini bir yapay zekâ ajanına anlatarak masasına özellik ekleyebiliyor. Ajanın yazdığı özellik çalışıyor ve GM'in koda bakması gerekmiyor. Yeni bir özelliği denemek güvenli: bir şey ters giderse oyun bozulmuyor ve özellik kolayca geri alınabiliyor.

İnsanlar ekledikleri özellikleri birbirleriyle paylaşabiliyor. İsteyenler bunun üstüne kendi ürünlerini çıkarabiliyor; her şey serbest lisanslı (MIT), kapalı ya da ticari ürünler dahil.

İlk kilometre taşında grubunla gerçekten oynayabiliyorsun, ve bir ajanla masaya yeni bir özellik ekleyebildiğini kendin görüyorsun.

**Kararlar (kullanıcı onayladı, 2026-12-01):**
- Eklentiler harici kodlama ajanlarında (Claude Code, Pi, Codex vb.) yazılır; ürüne gömülü sohbet yok.
- Lisans: her şey MIT (pi gibi). Önceki AGPL tercihi kaldırıldı.
- Kapalı kutu (sandbox) en riskli varsayım. Spec'in ilk adımı bunu ölçen küçük bir deneme: kutuda bir sis/görüş hattı hesabı ve sürüklemeye tepki veren bir eklenti. Hantal çıkarsa plan değişir. Kutu küçük bir arayüzün arkasında tutulur; gerekirse yalnızca bilerek açan geliştiriciler için bir "güvenilir mod" (kutusuz) eklenebilir. GM'in eklentileri, ajanın yazdıkları dahil, her zaman kutuda çalışır.

- İlk sürümün kullanıcısı proje sahibi: kurulumu kendisi yapar. Oyuncular internetten basit bir yolla (tünel ya da kendi sunucusu) bağlanır ve bu ilk sürüme dahildir. "Kod bilmeyen GM tek başına kurabiliyor" ikinci sürümün hedefidir.

**Tercihler (spec teyit edebilir ya da değiştirebilir):** self-host sunucu, tarayıcıdan katılım, TypeScript, Node LTS, minimal çekirdek.

## Bottom line

1. **Bu niş boş [Ç].** Açık kaynak, self-host, oyun sisteminden bağımsız, sandbox'lı ama güçlü bir extension API'si sunan ve ajanın yazdığı değişiklikleri güvenle geri alabilen yerleşik bir VTT yok.
   - En yakın örnek Owlbear Rodeo: iframe extension'ları var. Ama kapalı kaynak, sadece hosted çalışıyor, extension'ları zayıf ve yaratıcısı yapay zekâya şüpheyle bakıyor.
   - `Vermath/open-tabletop-engine` kavram olarak çok yakın (AGPL, izinli eklentiler, yapay zekâ değişikliklerini "proposal + revert" olarak işliyor). Ancak 0 yıldızı var ve 5e merkezli. Tasarımı okunmaya değer.
2. **Pi'nin güven modeli buraya taşınamaz.** Pi'de extension tam yetkiyle çalışır, çünkü kullanıcı ile kod sahibi aynı kişidir. Burada kodu okumayan bir GM var, ve paylaşılan kod başkalarının cihazında çalışıyor. **İzolasyon zorunlu.**
   - Pi'nin DX'i ise birebir alınmalı: tipli tek `api` nesnesi, repoda tip kontrolünden geçen örnekler, hot reload, "yükle → dene → geri al" döngüsü, aynı adla kayıt olarak yerleşik bir özelliği değiştirme.
3. **Oyun durumu sunucu otoriter, istemciye filtrelenmiş olmalı.** Gizli bilgi (GM'e özel öğeler, sis, gizli zarlar) bunu zorunlu kılıyor.
   - CRDT'ler oyun durumu için elendi, çünkü gizli bilgiyi taşıyamıyorlar.
   - Foundry tüm veriyi her istemciye gönderiyor; bu yüzden oyuncular gizli HP'yi tarayıcı konsolundan okuyabiliyor.
4. **"Denemek güvenli" vaadi mimariye girmeli.** Gerekenler:
   - olay günlüğü ve snapshot'lar,
   - her olayın hangi extension'dan ve hangi sürümünden geldiğinin etiketlenmesi,
   - oyunun çatallanmış bir kopyası olan **test masası**,
   - her eylem için durum farkı (diff),
   - tek tıkla geri alma.

   Bunlar sonradan eklenemez.
5. **Ajanın başarısı API'nin biçimine bağlı.** Kanıtlar şunları destekliyor:
   - küçük ve tipli bir TS API, her kayıtta `tsc` çalıştırmak,
   - elle yazılmış kısa bir AGENTS.md,
   - 10–20 çalışan örnek,
   - ajanın saniyeler içinde koşabileceği **headless sahte masa** (senaryo → olay günlüğü → doğrulama).

   Yapay zekâ ile üretilmiş context dosyaları, llms.txt ve ana kanal olarak skill kullanmak zayıf kalıyor.
6. **Kullanıcı tarafı ilk kilometre taşını şekillendiriyor.** İnsanların istedikleri:
   - **hesap açmadan, linkle katılım** (Owlbear'ı en çok bunun için seviyorlar),
   - az hazırlık,
   - mobil uyum,
   - ücret duvarı olmaması,
   - dışa aktarım (Sigil kullanıcı içeriğini silerek kapandı),
   - self-host isteği (EN World anketinde %42 sadece self-host bir VTT'ye geçeceğini söylüyor).

   Hibrit oyun (masada TV, oyuncuların elinde tablet) yaygın. Bu yüzden **GM / oyuncu / masa ekranı** rolleri baştan düşünülmeli.
7. **Yapay zekâ toplulukta hassas bir konu.** Foundry'nin politikası "kodu görmeden ve onaylamadan çalıştırma" diyor; Owlbear'ın yaratıcısı da yapay zekâya mesafeli. Bu yüzden:
   - yapay zekâ isteğe bağlı olmalı ve kullanıcı kendi ajanını getirmeli,
   - extension'lar elle de yazılabilmeli,
   - her değişiklik görünür ve geri alınabilir olmalı.

## Options

### Extension izolasyonu
| Seçenek | Artı | Eksi |
|---|---|---|
| **Tam güven** (pi, Foundry, Obsidian) | En güçlü ve en kolay seçenek | Kod bilmeyen GM ve paylaşım hedefiyle bağdaşmıyor; Foundry'deki kırılma sorunu |
| **Sadece iframe + mesaj** (Owlbear) | Güvenli; ana uygulamadaki refactor'lar extension'ları kırmıyor | Zayıf: yeni öğe türü veya kural eklenemiyor, her şey metadata yığınında kalıyor |
| **İki katman** (Figma modeli) [önerilen] | Mantık (kurallar ve olay işleyicileri) QuickJS-WASM'da deadline ve bellek sınırıyla çalışıyor; aynı motor sunucuda da istemcide de var. UI opak kökenli bir sandbox iframe'de. Çizim bildirimsel: extension ne çizileceğini tarif ediyor, çekirdek çiziyor | QuickJS, JIT'e göre yavaş; handle'lar elle yönetiliyor; kütüphane denetlenmemiş. Sandbox, Figma'nın yaptığı gibi küçük bir arayüzün arkasında tutularak değiştirilebilir kalmalı |
| SES/Hardened JS | JIT hızında çalışıyor | Sonsuz döngüyü ve bellek patlamasını durduramıyor; Figma'nın Realms-shim kaçışları |
| WASM Component Model (WASI 0.3) | Dil özgürlüğü | JS araç zinciri (componentize-js, jco) henüz ham |

Elenenler: ShadowRealm (Stage 2.7, hiçbir tarayıcıda yok). Node, Deno ve Bun'ın izin modelleri sandbox sayılmaz; Node belgeleri bunu "emniyet kemeri" olarak tanımlıyor. isolated-vm bakım modunda. workerd'in kendi tanımıyla "hardened sandbox değil".

### Senkronizasyon
| Seçenek | Not |
|---|---|
| **Kendi küçük katmanımız** [önerilen] | İstemci komut gönderir. Sunucu doğrular, extension işleyicilerini sandbox'ta çalıştırır ve olay üretir. Her istemci görünürlüğe göre filtrelenmiş bir projeksiyon alır. Token sürükleme gibi düşük riskli eylemler için iyimser tahmin kullanılır. |
| Colyseus | StateView ile alan bazında görünürlük var. Ama büyük veri için "optimize değil", ve tek bir etiketli alan bile tüm odayı istemci başına kodlamaya geçiriyor. |
| Yjs / Automerge / Loro | Oyun durumu için uygun değil. En fazla tek bir ortak metin alanının (notlar) içinde kullanılabilir. |
| tldraw sync | Lisanslı (üretimde anahtar ve filigran var); oyuncu başına görünürlük yok. |
| Zero / Replicache | Postgres gerektiriyor; tek komutla self-host için ağır. |

### Extension API'sinin biçimi [Ç]
Üç parçadan oluşur:
1. **Bildirimsel tanımlar:** şemalar ve bileşenler (Zod veya JSON Schema), her alanın görünürlük kuralı (`public` / `gm` / `owner` / koşul), şema sürümü ve saf `migrate` fonksiyonları, komutlar, UI yuvaları, ayarlar.
2. **Sunucu tarafı kural işleyicileri:** pi'deki gibi gate / transform / notify kalıpları; her olay için birleştirme semantiği belgelenir.
3. **İstemci tarafı:** çizim tarifleri ve iframe panelleri. Mesaj sınırının arkasında olsalar da yerel çağrı gibi hissettiren tipli async çağrılar kullanılır.

Bunların yanında:
- Yerleşik özellikler (harita, token, zar, sohbet, sis, inisiyatif) yalnızca bu public API'yi kullanır.
- Aynı adla kayıt bir yerleşik özelliği değiştirebilir, ama çakışmalar raporlanır.
- Bağımlılıklar semver aralığıyla bildirilir, ve oyun başına bir lockfile tutulur.
- Bir extension başka bir extension'ı, onun tiplerini ve bileşen şemalarını içe aktararak genişletir; yama yapmaz.
- VS Code'daki gibi "proposed/unstable" bir API katmanı olur ve paylaşım kanalına kapalı tutulur.

### Ajan nerede yaşar
| Seçenek | Artı | Eksi |
|---|---|---|
| **Harici ajan** (Claude Code, pi, Codex), MCP/CLI ile [seçildi] | Proje model maliyeti taşımıyor; ajan hep güncel | Kod bilmeyen biri için kurulumu zor |
| Ürüne gömülü sohbet | Kod bilmeyen için en iyisi; önizleme masanın hemen yanında | Bakım maliyeti yüksek (Val Town kendi ajanını 6 ayda 5 kez yeniden yazdı); modelin parasını kim ödeyecek sorusu |

Her iki durumda da **doğrulama ve sandbox ürünün içinde** yaşar. Ajan nerede olursa olsun aynı yüzeyi kullanır: dokümanlar, tip kontrolü, senaryo koşma, test masasına kurma.

### Runtime
Node 24/26 LTS [önerilen]: tek komutla kurulum (npx, Docker, SEA) ve en geniş TS ekosistemi. Deno da makul bir seçenek. Bun'ın izolasyon için bir avantajı yok. İzolasyon runtime'a değil, QuickJS-WASM'a dayanır; her oda kendi `worker_thread`'inde çalışır.

## Pitfalls

- **İç kodu API olarak açmak** (Foundry). Her refactor ekosistemi kırıyor: V14'ten bir buçuk ay sonra kullanıcıların yalnızca %13'ü yeni sürüme geçmişti. libWrapper ve socketlib, eksik API'yi topluluğun yamalamasıyla doğdu.
- **Tek extension deposu olarak tipsiz bir metadata yığını kullanmak** (Owlbear, 16 kB oda sınırı). Bu yapıyla extension'lar yerleşik özellikler kadar güçlü olamıyor.
- **Kodu içeriğin içine gömmek** (Tabletop Simulator): kaynağı belirsiz, kendini kopyalayan script'ler ortaya çıktı.
- **Yükleme sırasına bağlı override'lar** (Fantasy Grounds) ve **sessizce "son yazan kazanır"** (pi, Foundry OVERRIDE).
- **Her yüzey için ayrı ve zayıf sandbox'lar** (Roll20), ve scripting'i ücretli katmanlara kilitlemek.
- **İstemcide hesaplanan sis** harita verisini sızdırıyor. Görünürlük filtresi olaylara ve sohbete de uygulanmalı, sadece duruma değil.
- **Ters işlemle undo**, extension'ların yan etkileri yüzünden kırılıyor. Doğrusu snapshot almak ve günlüğü yeniden oynatmak. Kod ve şema birlikte sürümlenmeli.
- **Ajanın kendi "bitti" demesine güvenmek.** Hatalar çoğunlukla sessiz mantık hataları (Columbia DAPLab). Replit'in canlı veritabanını silme vakası test ve canlı ortamın ayrılmasını gerektiriyor.
- **İzin yorgunluğu.** Kullanıcılar izin istemlerinin %93–97'sini onaylıyor. Toptan bir "İzin ver?" sorulmamalı; yetenekler manifestte bildirilmeli, runtime tarafından uygulanmalı, sade bir dille gösterilmeli, ve sadece olağandışı olanlar sorulmalı.
- **"Ölümcül üçlü"** (Willison): özel veri + güvenilmeyen içerik + dışarı veri gönderme yolu. Ağ erişimi varsayılan olarak kapalı olmalı.
- **Paylaşım kanalında tedarik zinciri saldırısı.** ClawHub'da 2.857 skill'in 341'i zararlı çıktı. Obsidian'ın inceleme kuyruğu yapay zekâ ile üretilmiş eklentilerle taştı.
- **Sürdürülebilirlik.** Mythic Table uykuya geçti. Astral Tabletop'ı cömert bir ücretsiz depolama katmanı batırdı.
- **Bayat API eğitim verisi.** Modeller eski Foundry çağrılarını yazıyor (`actor.data.data`). API sürümüne uygun dokümanlar ajanın önüne konmalı.

## Decisions this opens

1. **İzolasyon kapsamı.** Önerim: yerleşik özellikler dahil **her extension sandbox'ta** çalışır. Ağır hesaplamalar (görüş hattı, sis geometrisi, yol bulma) çekirdeğin sunduğu yerel API fonksiyonları olur. Alternatif: güvenilir bir "birinci taraf" katmanı. Daha hızlı olur, ama yerleşik özellikler ile eklentiler eşit olmaktan çıkar.
2. **Senkronizasyon tabanı.** Önerim: kendi küçük, sunucu otoriter katmanımız. Colyseus sadece kısa bir deneme (spike) için değerlendirilebilir.
3. **Ajanın yeri — KARAR (kullanıcı, 2026-12-01).** Eklentiler harici kodlama ajanlarında (Claude Code, Pi, Codex vb.) yazılır. Ürüne gömülü bir sohbet planlanmaz.

   Ürünün işi, harici ajanın işini kolaylaştırmaktır:
   - sürüme uygun dokümanlar ve örnekler,
   - tek komutla MCP/CLI bağlantısı,
   - headless sahte masa,
   - test masasına kurma.

   GM'in onay ve geri alma adımı ürünün içinde, tarayıcıda olur: değişiklikleri, sade dille yazılmış senaryo sonuçlarını ve istenen yetenekleri görür. Kalan sürtünme, ajanın kurulumu ve masaya bağlanması; bu adım olabildiğince basit tutulmalı.
4. **M1 kapsamı.** Önerim:
   - linkle, hesapsız katılım,
   - harita, token, zar, sohbet, sis (hepsi extension olarak),
   - GM ve oyuncu rolleri,
   - test masası, durum farkı, tek tıkla geri alma,
   - headless sahte masa ve AGENTS.md ile örnekler,
   - ajanın yazdığı bir özellik (ör. inisiyatif takibi),
   - dışa aktarım.

   Masa ekranı rolü, mobil cilası ve paylaşım kaydı sonraya kalır.
5. **Paylaşım kanalı.** Önerim: M1'de merkezi bir kayıt yok; paylaşım git, npm veya dosya ile. Kayıt sistemi otomatik tarama ile birlikte sonra gelir.
6. **Yapay zekâ konumlandırması.** Önerim: yapay zekâ isteğe bağlı ve kullanıcı kendi ajanını getirir. Extension'lar elle de yazılabilir ve okunabilir kalır. Her değişiklik GM'e gösterilir.
7. **Runtime.** Önerim: Node LTS. İzolasyon runtime'dan bağımsız tutulur.

## Sources

**Pazar ve kullanıcılar**
- Foundry Year in Review 2026 (2026-05-21): https://foundryvtt.com/article/year-in-review-2026/
- Foundry AI politikası (2026-03-18): https://foundryvtt.com/article/ai-policy
- Owlbear, "On Plagiarism, AI and Centaurs" (2026-08-24): https://blog.owlbear.rodeo/on-plagiarism-ai-and-centaurs/
- Sigil'in kapanışı (2025-10-24): https://www.dndbeyond.com/posts/2086-closing-the-chapter-on-sigil-and-thanking-the
- EN World, self-host / bulut anketi (2025-09): https://www.enworld.org/goto/post?id=9768370
- EN World, VTT deneyimleri (2025-08-13): https://www.enworld.org/goto/post?id=9728249
- Angry GM (2025-11-25): https://theangrygm.com/two-things-i-hate-about-virtual-tabletops-and-one-thing-i-love/
- Fantasy Grounds ücretsiz oldu (2025-11): https://www.gamingonlinux.com/2025/11/fantasy-grounds-virtual-tabletop-vtt-is-now-free-to-play
- Mythic Table (2024-05-08): https://www.mythictable.com/blog/announcement-2024
- open-tabletop-engine: https://github.com/Vermath/open-tabletop-engine
- Atlas VTT: https://github.com/atlas-vtt/atlas-vtt
- PlanarAlly: https://github.com/Kruptein/PlanarAlly

**Extension mimarileri**
- pi dokümanları (v1.7.0, 2026-11-27): https://github.com/earendil-works/pi/tree/main/packages/coding-agent/docs
- Zechner, pi yazısı (2025-11-30): https://mariozechner.at/posts/2025-11-30-pi-coding-agent/
- Ronacher, "Pi" (2026-01-31): https://lucumr.pocoo.org/2026/1/31/pi/
- Foundry v13 API, kırıcı değişiklik politikası: https://foundryvtt.com/api/v13/index.html
- Foundry V14 sürüm notları (2026-04-01): https://foundryvtt.com/releases/14.359
- libWrapper: https://github.com/ruipin/fvtt-lib-wrapper
- Owlbear SDK: https://github.com/owlbear-rodeo/sdk
- VS Code Extension Host: https://code.visualstudio.com/api/advanced-topics/extension-host
- tldraw shapes: https://tldraw.dev/docs/shapes
- tldraw sync: https://tldraw.dev/docs/sync
- Factorio veri yaşam döngüsü: https://lua-api.factorio.com/latest/auxiliary/data-lifecycle.html

**İzolasyon ve senkronizasyon**
- Figma plugin sistemi (2019-08-22): https://www.figma.com/blog/how-we-built-the-figma-plugin-system/
- Figma plugin güvenliği (2019-10-02): https://madebyevan.com/figma/an-update-on-plugin-security/
- Figma, How plugins run: https://developers.figma.com/docs/plugins/how-plugins-run
- quickjs-emscripten: https://github.com/justjake/quickjs-emscripten
- ShadowRealm, TC39 Stage 2.7: https://github.com/tc39/proposal-shadowrealm
- Node izin modeli (v26): https://nodejs.org/download/release/latest/docs/api/permissions.html
- isolated-vm: https://github.com/laverdet/isolated-vm
- WASI 0.3 (2026-06-11): https://wasi.dev/releases/wasi-p3
- Colyseus StateView: https://docs.colyseus.io/state/view
- Yjs forumu, izinler: https://discuss.yjs.dev/t/client-server-setup-with-auth-and-permission/841

**Yapay zekâ ile yazılan extension'lar**
- Vercel, AGENTS.md vs skills (2026-01): https://vercel.com/blog/agents-md-outperforms-skills-in-our-agent-evals
- arXiv 2602.11988 (2026-02): https://arxiv.org/abs/2602.11988
- Cloudflare Code Mode: https://blog.cloudflare.com/code-mode/
- Claude Code best practices: https://code.claude.com/docs/en/best-practices
- Anthropic auto mode (2026-03-25): https://anthropic.com/engineering/claude-code-auto-mode
- Willison, lethal trifecta (2025-06-16): https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/
- MCP Apps (2026-01-26): https://blog.modelcontextprotocol.io/posts/2026-01-26-mcp-apps/
- Columbia DAPLab (2026-01-07): https://daplab.cs.columbia.edu/general/2026/01/07/why-vibe-coding-fails-and-how-to-fix-it.html
- Replit / SaaStr (2025-07-22): https://www.theregister.com/2025/07/22/replit_saastr_response/
- ClawHub zararlı skill'ler (2026-02): https://thehackernews.com/2026/02/researchers-find-341-malicious-clawhub.html
- Obsidian, eklentilerin geleceği (2026-05-12): https://obsidian.md/blog/future-of-plugins/
- Val Town, kendi ajanını getir (2026-02-25): https://www.val.town/x/valdottown/blog/code/posts/2026-02-25-byoa.md
- Roblox Studio agentic (2026-04): https://about.roblox.com/newsroom/2026/04/roblox-studio-going-agentic

**Boşluklar:**
- Reddit'e erişilemedi.
- Çevrimiçi ve yüz yüze oynayan grupların oranı için temsili bir 2024–26 anketi bulunamadı.
- Owlbear'ın iframe sandbox özellikleri doğrulanmadı.
- Roll20 Mod API wiki'si okunamadı (403).

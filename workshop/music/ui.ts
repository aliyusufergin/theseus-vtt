// Music and sound panel. Everyone: what is playing, their own volume and mute (kept in this browser
// only), and a "Sesi aç" button until the first tap (browsers block sound until then). The GM also
// uploads sounds, keeps them in two lists (music, effects), plays, loops, stops and sets the table volume.
// Sound plays even while the panel is not in view: the panel stays mounted behind its tab.
import type { Mount, TableUi } from '../../src/core/ui-api.ts';
import { positionAt, type Effect, type Kind, type Playing, type Sound } from './rules.ts';

type State = { sounds?: Record<string, Sound>; now?: { music?: Playing }; effects?: Record<string, Effect> };

const PREF = 'theseus-music';
function loadPrefs(): { volume: number; muted: boolean } {
  try { const p = JSON.parse(localStorage.getItem(PREF) ?? '{}'); return { volume: Number.isFinite(p.volume) ? p.volume : 100, muted: !!p.muted }; }
  catch { return { volume: 100, muted: false }; }
}

/** A 0.05 s silent WAV, played inside the first tap so phones let each audio element play later. */
function silence(): string {
  const n = 400, b = new Uint8Array(44 + n), v = new DataView(b.buffer);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true);
  v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true); b.fill(128, 44);
  let s = ''; for (const x of b) s += String.fromCharCode(x);
  return 'data:audio/wav;base64,' + btoa(s);
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

const mount: Mount = (el, table: TableUi<State>) => {
  el.innerHTML = `
    <style>
      .music { display: grid; gap: .9rem; }
      .music section { display: grid; gap: .5rem; }
      .music h4 { margin: 0; font-size: .85rem; color: var(--muted); font-weight: 600; text-transform: uppercase; letter-spacing: .04em; }
      .music .unlock { width: 100%; min-height: var(--tap, 44px); font-size: 1.05rem; }
      .music .unlock[hidden], .music [hidden] { display: none; }
      .music .now { padding: .6rem .7rem; border-radius: var(--radius, 8px); background: var(--surface); display: grid; gap: .5rem; }
      .music .now .title { font-weight: 600; overflow-wrap: anywhere; }
      .music .now.on .title::before { content: '♪ '; color: var(--accent); }
      .music .vol { display: grid; grid-template-columns: auto 1fr auto; gap: .5rem; align-items: center; }
      .music .vol input[type=range] { width: 100%; min-height: var(--tap, 44px); }
      .music .vol output { min-width: 2.6rem; text-align: right; font-variant-numeric: tabular-nums; }
      .music ul { list-style: none; padding: 0; margin: 0; display: grid; gap: .35rem; }
      .music li { display: flex; gap: .4rem; align-items: center; padding: .3rem .4rem; border-radius: var(--radius, 8px); background: var(--surface); }
      .music li.playing { outline: 2px solid var(--accent); }
      .music li .name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
      .music li .len { color: var(--muted); font-size: .85rem; font-variant-numeric: tabular-nums; }
      .music li button { min-width: var(--tap, 44px); }
      .music .fx { display: grid; grid-template-columns: repeat(auto-fill, minmax(8rem, 1fr)); gap: .4rem; }
      .music .fx li { padding: 0; background: none; display: flex; gap: .25rem; }
      .music .fx li button.go { flex: 1; overflow-wrap: anywhere; }
      .music form { display: grid; gap: .5rem; }
      .music .pick { position: relative; display: flex; gap: .5rem; align-items: center; cursor: pointer; }
      .music .pick input { position: absolute; opacity: 0; width: 1px; height: 1px; }
      .music .pick .btn { display: inline-grid; place-items: center; min-height: var(--tap, 44px); padding: 0 .9rem; border-radius: var(--radius, 8px); background: var(--raised); border: 1px solid var(--line); }
      .music .pick input:focus-visible + .btn { outline: 2px solid var(--accent); }
      .music .pick .chosen { min-width: 0; overflow-wrap: anywhere; }
    </style>
    <div class="music">
      <button class="unlock primary" type="button">🔊 Sesi aç</button>
      <div class="now">
        <div class="title"></div>
        <div class="gm-only row" hidden>
          <label><input type="checkbox" name="loop" checked> Döngüde çal</label>
          <button type="button" class="stop">■ Durdur</button>
        </div>
        <label class="vol gm-only" hidden>Masa <input type="range" name="table" min="0" max="100" step="5" value="70" aria-label="Masanın müzik sesi"><output></output></label>
      </div>
      <section>
        <h4>Benim ekranım</h4>
        <label class="vol">Sesim <input type="range" name="mine" min="0" max="100" step="5" aria-label="Bu cihazdaki ses"><output></output></label>
        <label><input type="checkbox" name="muted"> Bu cihazda sesi kapat</label>
      </section>
      <section class="gm-only" hidden>
        <h4>Müzikler</h4>
        <ul class="songs"></ul>
      </section>
      <section class="gm-only" hidden>
        <h4>Efektler (bir kez çalar)</h4>
        <ul class="fx"></ul>
      </section>
      <section class="gm-only" hidden>
        <h4>Ses yükle</h4>
        <form>
          <label class="pick"><input type="file" name="file" accept="audio/*,.mp3,.m4a,.aac,.ogg,.wav,.flac" multiple aria-label="Ses dosyası"><span class="btn">Dosya seç…</span> <span class="chosen muted">Seçilmedi</span></label>
          <div class="row">
            <select name="kind" aria-label="Türü"><option value="music">Müzik</option><option value="effect">Efekt</option></select>
            <button class="primary">Yükle</button>
          </div>
          <span class="muted">MP3, M4A, AAC, OGG, WAV veya FLAC; en fazla 50 MB. Oyuncular yalnızca çaldığın sesleri alır.</span>
        </form>
      </section>
      <div class="err" role="alert"></div>
    </div>`;
  const q = <T extends Element = HTMLElement>(s: string) => el.querySelector(s) as T;
  const err = q('.err'), unlockBtn = q<HTMLButtonElement>('.unlock'), nowBox = q('.now'), nowTitle = q('.now .title');
  const loopBox = q<HTMLInputElement>('[name=loop]'), tableVol = q<HTMLInputElement>('[name=table]'), tableOut = q('[name=table] + output');
  const mineVol = q<HTMLInputElement>('[name=mine]'), mineOut = q('[name=mine] + output'), mutedBox = q<HTMLInputElement>('[name=muted]');
  const songs = q('.songs'), fxList = q('.fx'), form = q<HTMLFormElement>('form');
  const fileIn = q<HTMLInputElement>('[name=file]'), chosen = q('.chosen');
  const showChosen = () => { const f = [...fileIn.files ?? []]; chosen.textContent = f.length ? f.map(x => x.name).join(', ') : 'Seçilmedi'; };
  fileIn.onchange = showChosen;

  const run = async (name: string, args?: unknown) => {
    const r = await table.command(name, args);
    err.textContent = r.ok ? '' : r.error ?? '';
    return r.ok;
  };

  // ---- playback ----
  let prefs = loadPrefs();
  let unlocked = false, ctx: AudioContext | undefined;
  const music = new Audio();
  const pool = Array.from({ length: 4 }, () => new Audio());
  let next = 0;
  const gains = new Map<HTMLAudioElement, GainNode>();
  const urls = new Map<string, Promise<string>>();
  const url = (hash: string) => {
    let u = urls.get(hash);
    if (!u) { u = table.asset(hash).then(b => URL.createObjectURL(b)); urls.set(hash, u); u.catch(() => urls.delete(hash)); }
    return u;
  };
  const mine = () => (prefs.muted ? 0 : prefs.volume / 100);
  /** iPhones ignore audio.volume, so volume goes through Web Audio where it can. */
  const setVolume = (a: HTMLAudioElement, v: number) => {
    v = Math.max(0, Math.min(1, v));
    const g = gains.get(a);
    if (g) { g.gain.value = v; a.volume = 1; } else a.volume = v;
  };

  let state: State = {};
  let playing: { id: string; base: number } | undefined; // base: the local clock time the song's start corresponds to

  async function syncMusic() {
    const p = state.now?.music;
    if (!p) { playing = undefined; music.pause(); music.removeAttribute('src'); return; }
    setVolume(music, (p.volume / 100) * mine());
    music.loop = p.loop;
    if (playing?.id === p.play) { if (unlocked && music.paused && music.src && !music.ended) void music.play().catch(() => {}); return; }
    // A song started while this browser was here starts now; one found on joining is placed by the table's clock.
    const base = firstState ? p.startedAt : Date.now();
    playing = { id: p.play, base };
    const id = p.play;
    let src: string;
    try { src = await url(p.asset); } catch { err.textContent = 'Müzik dosyası alınamadı'; return; }
    if (playing?.id !== id) return;
    music.src = src;
    await new Promise<void>(r => { if (music.readyState >= 1) r(); else music.addEventListener('loadedmetadata', () => r(), { once: true }); });
    if (playing?.id !== id) return;
    startMusic();
  }
  /** Seek to where the song is now and play (or stay silent if a non-looping song is over). */
  function startMusic() {
    const p = state.now?.music;
    if (!p || !playing || !music.src) return;
    const d = Number.isFinite(music.duration) && music.duration > 0 ? music.duration : p.duration;
    const t = positionAt(Date.now() - playing.base, d, p.loop);
    if (t === null) { music.pause(); return; }
    if (t > 0.5) try { music.currentTime = t; } catch { /* not seekable yet */ }
    if (unlocked) void music.play().catch(() => {});
  }

  const seen = new Set<string>();
  let firstState = true;
  function syncEffects() {
    for (const [id, fx] of Object.entries(state.effects ?? {})) {
      if (seen.has(id)) continue;
      seen.add(id);
      if (firstState || !unlocked) continue; // not replayed on reload or for someone joining later
      const a = pool[next++ % pool.length];
      url(fx.asset).then(src => { a.src = src; setVolume(a, (fx.volume / 100) * mine()); a.currentTime = 0; return a.play(); }).catch(() => {});
    }
  }

  function unlock() {
    if (unlocked) return;
    unlocked = true;
    unlockBtn.hidden = true;
    try {
      const AC = window.AudioContext ?? (window as any).webkitAudioContext;
      if (AC) {
        ctx = new AC();
        for (const a of [music, ...pool]) { const g = ctx.createGain(); ctx.createMediaElementSource(a).connect(g).connect(ctx.destination); gains.set(a, g); }
        void ctx.resume();
      }
    } catch { ctx = undefined; gains.clear(); }
    // Play something silent on each element inside the tap, so phones allow it to play later.
    const quiet = silence();
    for (const a of pool) { a.src = quiet; void a.play().then(() => a.pause()).catch(() => {}); }
    if (music.src) startMusic(); else { music.src = quiet; void music.play().then(() => { music.pause(); void syncMusic(); }).catch(() => {}); }
    applyVolume();
  }
  const onGesture = () => unlock();
  for (const ev of ['pointerdown', 'keydown', 'touchend'] as const) document.addEventListener(ev, onGesture, { capture: true, once: true });
  unlockBtn.onclick = unlock;

  function applyVolume() {
    mineVol.value = String(prefs.volume); mineOut.textContent = `%${prefs.volume}`; mutedBox.checked = prefs.muted;
    const p = state.now?.music;
    if (p) setVolume(music, (p.volume / 100) * mine());
    for (const a of pool) setVolume(a, mine());
  }
  const savePrefs = () => { try { localStorage.setItem(PREF, JSON.stringify(prefs)); } catch { /* private mode */ } applyVolume(); };
  mineVol.oninput = () => { prefs = { ...prefs, volume: Number(mineVol.value) }; savePrefs(); };
  mutedBox.onchange = () => { prefs = { ...prefs, muted: mutedBox.checked }; savePrefs(); };

  // ---- rendering ----
  const fmt = (s: number) => (s > 0 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '');
  table.onState((s, me) => {
    state = s;
    const gm = me.role === 'gm';
    el.querySelectorAll<HTMLElement>('.gm-only').forEach(x => (x.hidden = !gm));
    const p = s.now?.music;
    nowBox.classList.toggle('on', !!p);
    nowTitle.textContent = p ? p.name + (p.loop ? ' (döngü)' : '') : 'Şu an müzik çalmıyor.';
    nowTitle.className = p ? 'title' : 'title empty';
    q<HTMLButtonElement>('.stop').disabled = !p;
    if (p) { loopBox.checked = p.loop; tableVol.value = String(p.volume); }
    tableOut.textContent = `%${tableVol.value}`;
    if (gm) {
      const all = Object.entries(s.sounds ?? {}).sort((a, b) => a[1].name.localeCompare(b[1].name, 'tr'));
      const music = all.filter(([, x]) => x.kind === 'music'), fx = all.filter(([, x]) => x.kind === 'effect');
      songs.innerHTML = music.length ? music.map(([id, x]) => `
        <li class="${p?.sound === id ? 'playing' : ''}"><span class="name">${esc(x.name)}</span><span class="len">${fmt(x.duration)}</span>
          <button type="button" class="primary" data-play="${id}" aria-label="${esc(x.name)} çal">▶</button>
          <button type="button" data-del="${id}" aria-label="${esc(x.name)} sil">✕</button></li>`).join('')
        : '<li class="empty">Henüz müzik yok. Aşağıdan bir ses dosyası yükle.</li>';
      fxList.innerHTML = fx.length ? fx.map(([id, x]) => `
        <li><button type="button" class="go" data-fx="${id}">▶ ${esc(x.name)}</button>
          <button type="button" data-del="${id}" aria-label="${esc(x.name)} sil">✕</button></li>`).join('')
        : '<li class="empty" style="grid-column:1/-1">Henüz efekt yok. Yüklerken türü "Efekt" seç.</li>';
    }
    void syncMusic();
    syncEffects();
    applyVolume();
    firstState = false;
  });

  el.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    if (b.dataset.play) void run('play', { id: b.dataset.play, loop: loopBox.checked, volume: Number(tableVol.value) });
    else if (b.dataset.fx) void run('effect', { id: b.dataset.fx });
    else if (b.dataset.del) { const n = state.sounds?.[b.dataset.del]?.name ?? ''; if (confirm(`"${n}" listeden silinsin mi?`)) void run('remove', { id: b.dataset.del }); }
    else if (b.classList.contains('stop')) void run('stop');
  });
  loopBox.onchange = () => { if (state.now?.music) void run('set', { loop: loopBox.checked }); };
  tableVol.oninput = () => { tableOut.textContent = `%${tableVol.value}`; };
  tableVol.onchange = () => { if (state.now?.music) void run('set', { volume: Number(tableVol.value) }); };

  const duration = (f: Blob) => new Promise<number>(r => {
    const a = new Audio(), u = URL.createObjectURL(f);
    const done = (d: number) => { URL.revokeObjectURL(u); r(Number.isFinite(d) && d > 0 ? d : 0); };
    a.preload = 'metadata'; a.onloadedmetadata = () => done(a.duration); a.onerror = () => done(0);
    setTimeout(() => done(0), 4000);
    a.src = u;
  });
  form.onsubmit = async e => {
    e.preventDefault();
    const files = [...(form.elements.namedItem('file') as HTMLInputElement).files ?? []];
    if (!files.length) { err.textContent = 'Önce bir ses dosyası seç'; return; }
    const kind = (form.elements.namedItem('kind') as HTMLSelectElement).value as Kind;
    const btn = form.querySelector('button')!;
    btn.disabled = true; btn.textContent = 'Yükleniyor…';
    try {
      for (const f of files) {
        let asset: string;
        try { asset = await table.upload(f); } catch { err.textContent = `"${f.name}" yüklenemedi (desteklenen bir ses dosyası değil ya da 50 MB'tan büyük)`; return; }
        if (!(await run('add', { asset, kind, name: f.name.replace(/\.[^.]+$/, ''), duration: await duration(f) }))) return;
      }
      form.reset();
      showChosen();
      (form.elements.namedItem('kind') as HTMLSelectElement).value = kind;
    } finally { btn.disabled = false; btn.textContent = 'Yükle'; }
  };

  return () => {
    for (const ev of ['pointerdown', 'keydown', 'touchend'] as const) document.removeEventListener(ev, onGesture, { capture: true });
    music.pause(); music.removeAttribute('src');
    for (const a of pool) { a.pause(); a.removeAttribute('src'); }
    void ctx?.close();
    for (const u of urls.values()) u.then(x => URL.revokeObjectURL(x)).catch(() => {});
  };
};
export default mount;

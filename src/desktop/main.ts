// The desktop app. A start screen with two choices:
//   - Masayı aç: run a table on this computer (the same server as `npm start`) and show it as the GM;
//     the GM's screen lists the player links, the menu turns the internet tunnel on and off.
//   - Masaya katıl: open a link someone sent (a player on a computer).
// Pages from a table run with no Node access; only the app's own start page can ask for anything.
import { app, BrowserWindow, Menu, dialog, ipcMain, shell, type MenuItemConstructorOptions, type WebContents } from 'electron';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openTable } from '../server/host.ts';
import { desktopDataDir } from '../server/places.ts';

type Host = Awaited<ReturnType<typeof openTable>>;
const root = app.getAppPath(); // holds dist/ and extensions/
const startPage = join(root, 'dist', 'desktop', 'start.html');
const dataDir = desktopDataDir();
app.setPath('userData', dirname(dataDir)); // the app's own files (window state, caches) beside the game data
let win: BrowserWindow | undefined, host: Host | undefined, opening: Promise<Host> | undefined;

// One app at a time: two servers on the same game data would corrupt it.
if (!app.requestSingleInstanceLock()) app.exit(0);
// Apps opened from the Finder get a minimal PATH; cloudflared from Homebrew lives here.
if (process.platform === 'darwin') process.env.PATH = [process.env.PATH, '/opt/homebrew/bin', '/usr/local/bin'].filter(Boolean).join(':');
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

async function startTable() {
  if (host) return host;
  return (opening ??= (async () => {
    mkdirSync(dataDir, { recursive: true });
    const o = { dataDir, extDir: join(root, 'extensions'), clientDir: join(root, 'dist', 'client'), log: (line: string) => console.log(line) };
    // 8080 when free (links stay the same between sessions), any free port otherwise.
    const h = await openTable({ ...o, port: 8080 }).catch(e => { if (e?.code === 'EADDRINUSE') return openTable({ ...o, port: 0 }); throw e; });
    h.onChange = () => { menu(); askTunnelNeed(h); };
    host = h;
    return h;
  })().finally(() => { opening = undefined; }));
}

/** Only the app's own start page may ask the app to do things. */
const isStart = (url: string | undefined) => {
  try { const u = new URL(url ?? ''); return u.protocol === 'file:' && samePath(fileURLToPath(u), startPage); } catch { return false; }
};
const samePath = (a: string, b: string) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
const fromStart = (e: { senderFrame: { url: string } | null }) => isStart(e.senderFrame?.url);

ipcMain.handle('open-table', async e => {
  if (!fromStart(e)) return { error: 'izin yok' };
  try {
    const h = await startTable();
    await win?.loadURL(`http://127.0.0.1:${h.port}/#gm=${h.gmKey}`);
    menu();
    return { ok: true };
  } catch (err) { return { error: String((err as Error)?.message ?? err) }; }
});
ipcMain.handle('join', async (e, link: unknown) => {
  if (!fromStart(e)) return { error: 'izin yok' };
  let url: URL;
  try { url = new URL(String(link).trim()); } catch { return { error: 'Bu bir link değil' }; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { error: 'Link http:// ya da https:// ile başlamalı' };
  if (!/(^|&)join=/.test(url.hash.slice(1)) && !/(^|&)gm=/.test(url.hash.slice(1))) return { error: 'Bu bir masa linki değil (sonunda #join=… olmalı)' };
  try { await win?.loadURL(url.href); } catch { return { error: 'Masaya ulaşılamadı' }; }
  menu();
  return { ok: true };
});
ipcMain.handle('info', e => (fromStart(e) ? { dataDir, running: !!host } : {}));

/** The menu: the table's links and tunnel while one runs on this computer. */
function menu() {
  const h = host;
  const tableMenu: MenuItemConstructorOptions[] = h?.down ? [
    { label: 'Masa kapalı: standart sürüm açılamadı', enabled: false },
    { label: 'Ayrıntı: ' + h.down.slice(0, 120), enabled: false },
    { label: 'Yeniden dene', click: () => { void h.retry().then(() => { if (!h.down) win?.loadURL(`http://127.0.0.1:${h.port}/#gm=${h.gmKey}`); }); } },
    { label: 'Oyun verisinin klasörünü aç', click: () => shell.openPath(dataDir) },
  ] : h ? [
    { label: 'Masayı göster (GM)', click: () => win?.loadURL(`http://127.0.0.1:${h.port}/#gm=${h.gmKey}`) },
    // Always works, whatever the fused build does: this app's own code stops it and opens the standard build.
    ...(h.fused ? [{ label: 'Standart sürüme dön (hızlandırılmış sürümü kapat)', click: () => { void h.toStandard(); } }] : []),
    { type: 'separator' },
    {
      label: 'İnternetten katılım: ' + (h.tunnelUrl ? 'açık' : h.tunnelOn && h.tunnelNeed ? 'izin bekliyor' : h.tunnelOn ? 'açılıyor…' : 'kapalı'),
      submenu: [
        { label: 'Kapalı (yalnız yerel ağ)', type: 'radio', checked: !h.tunnelOn, click: () => h.stopTunnel() },
        { label: 'Geçici adres (Cloudflare; her açılışta değişir)', type: 'radio', checked: h.tunnelOn && h.tunnelKind === 'quick', click: () => tunnel(h, 'quick') },
        { label: 'Kalıcı adres (Tailscale Funnel)', type: 'radio', checked: h.tunnelOn && h.tunnelKind === 'tailscale', click: () => tunnel(h, 'tailscale') },
        ...(h.tunnelUrl ? [{ type: 'separator' as const }, { label: h.tunnelUrl, enabled: false }] : []),
        ...(h.tunnelNeed ? [{ type: 'separator' as const }, { label: h.tunnelNeed.text.slice(0, 120), enabled: false }, ...(h.tunnelNeed.url ? [{ label: 'Gereken sayfayı aç', click: () => shell.openExternal(h.tunnelNeed!.url!) }] : [])] : []),
      ],
    },
    { type: 'separator' },
    { label: 'Oyun verisinin klasörünü aç', click: () => shell.openPath(dataDir) },
  ] : [];
  const template: MenuItemConstructorOptions[] = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
    { label: 'Masa', submenu: [
      { label: 'Başlangıç ekranı', click: () => win?.loadFile(startPage) },
      ...(tableMenu.length ? [{ type: 'separator' as const }, ...tableMenu] : []),
      { type: 'separator' }, { role: 'quit', label: 'Çık' },
    ] },
    { role: 'editMenu', label: 'Düzen' },
    { label: 'Görünüm', submenu: [{ role: 'reload', label: 'Yenile' }, { role: 'togglefullscreen', label: 'Tam ekran' }, { type: 'separator' }, { role: 'zoomIn', label: 'Büyüt' }, { role: 'zoomOut', label: 'Küçült' }, { role: 'resetZoom', label: 'Gerçek boyut' }, { type: 'separator' }, { role: 'toggleDevTools', label: 'Geliştirici araçları' }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/** What the tunnel needs from the GM (install, log in, allow Funnel), said once where the GM is looking. */
let asked: string | undefined;
function askTunnelNeed(h: Host) {
  const need = h.tunnelNeed, key = need && need.text + (need.url ?? '');
  if (!win || !need || asked === key) return;
  asked = key;
  dialog.showMessageBox(win, {
    type: 'info', title: 'İnternetten katılım', buttons: need.url ? ['Sayfayı aç', 'Tamam'] : ['Tamam'],
    message: need.text, detail: 'Aynı ağdaki oyuncular bu olmadan da katılabilir.',
  }).then(r => { if (need.url && r.response === 0) shell.openExternal(need.url); });
}
function tunnel(h: Host, kind: 'quick' | 'tailscale') { asked = undefined; h.startTunnel(kind); }

/** Links out of the table (and window.open) go to the browser; the window itself stays on the table. */
function guard(wc: WebContents) {
  wc.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  wc.on('will-navigate', (e, url) => {
    const cur = wc.getURL();
    if (url.startsWith('file:') ? isStart(url) : cur.startsWith('http') && new URL(url).origin === new URL(cur).origin) return;
    e.preventDefault();
    if (/^https?:/.test(url)) shell.openExternal(url);
  });
  // Pages from a table get no camera, microphone, location or notifications; copying links is allowed.
  wc.session.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'clipboard-sanitized-write'));
  wc.session.setPermissionCheckHandler((_wc, perm) => perm === 'clipboard-sanitized-write');
}

app.whenReady().then(() => {
  win = new BrowserWindow({
    width: 1280, height: 820, backgroundColor: '#1b2433', title: 'Theseus',
    icon: join(root, 'dist', 'client', 'icon-512.png'),
    webPreferences: { preload: join(root, 'dist', 'desktop', 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  guard(win.webContents);
  menu();
  win.loadFile(startPage);
  win.on('closed', () => { win = undefined; });
});

app.on('window-all-closed', () => app.quit());
let quitting = false;
app.on('before-quit', e => {
  if (!host || quitting) return;
  e.preventDefault(); quitting = true;
  host.close().finally(() => app.quit()); // the log and the tunnel are closed properly
});

// Opening a table on this machine: the server, the addresses players can use, and the optional
// internet tunnel. Shared by the command line (main.ts) and the desktop app (src/desktop).
//
// The table runs on this build, or on a fused build the GM chose (data/build.json; see fusion.ts). A fused
// build runs as its own process on the same port and data. Whatever happens to it (the GM asks for the
// standard build back, it crashes, it never starts), this code, which is the standard build's, takes the
// table back: the way back never depends on the fused build's code.
import { networkInterfaces } from 'node:os';
import { execFile, execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startServer } from './server.ts';
import { Fusions } from './fusion.ts';

/** standard: ignore a chosen fused build and forget the choice (npm start -- --standard). */
export interface HostOptions { port: number; dataDir: string; extDir: string; clientDir: string; host?: string; log?: (line: string) => void; test?: boolean; standard?: boolean }

/** This machine's addresses on the local network (players at the same table use these). */
export const lanAddresses = () => Object.values(networkInterfaces()).flat()
  .filter(a => a && a.family === 'IPv4' && !a.internal).map(a => a!.address);

/**
 * How players on the internet reach the table:
 *   quick:     Cloudflare Quick Tunnel (`cloudflared`); a new address every time it opens.
 *   tailscale: Tailscale Funnel; the same https address every time (this computer's name on the GM's tailnet).
 */
export type TunnelKind = 'quick' | 'tailscale';

/** Tailscale's command line: on PATH, or inside the Mac or Windows app. THESEUS_TAILSCALE overrides (tests). */
export function tailscaleCli() {
  if (process.env.THESEUS_TAILSCALE) return process.env.THESEUS_TAILSCALE;
  const inApp = process.platform === 'darwin' ? '/Applications/Tailscale.app/Contents/MacOS/Tailscale'
    : process.platform === 'win32' ? join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Tailscale', 'tailscale.exe') : '';
  const onPath = (process.env.PATH ?? '').split(process.platform === 'win32' ? ';' : ':').some(d => d && existsSync(join(d, process.platform === 'win32' ? 'tailscale.exe' : 'tailscale')));
  return !onPath && inApp && existsSync(inApp) ? inApp : 'tailscale';
}

/**
 * A tunnel whose table was killed outright (force quit, crash) outlives it: its process number is kept in
 * the data folder, and the next opening of the table closes it, so the internet address never stays open.
 */
function closeOrphanTunnel(dataDir: string, log: (line: string) => void) {
  const file = join(dataDir, 'tunnel.pid');
  if (!existsSync(file)) return;
  try {
    const pid = Number(readFileSync(file, 'utf8'));
    if (pid > 0) {
      // Only if that number is still a tunnel: after a restart it may belong to something else.
      const what = process.platform === 'win32'
        ? String(execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH']))
        : String(execFileSync('ps', ['-p', String(pid), '-o', 'command=']));
      if (/tailscale|cloudflared/i.test(what)) { process.kill(pid); log('Önceki oturumdan açık kalan internet tüneli kapatıldı.'); }
    }
  } catch { /* gone already */ }
  rmSync(file, { force: true });
}

/** A fused build asks for the standard build back by exiting with this code. */
export const BACK_TO_STANDARD = 75;

type Server = Awaited<ReturnType<typeof startServer>>;

export async function openTable(o: HostOptions) {
  const log = o.log ?? (() => {});
  if (o.standard && Fusions.selected(o.dataDir)) { Fusions.select(o.dataDir, undefined); log('Standart sürümle açılıyor (hızlandırılmış sürüm seçimi kaldırıldı).'); }
  let port = o.port, srv: Server | undefined, child: ChildProcess | undefined, fused: string | undefined, closing = false;
  let down: string | undefined; // why the table is closed, when going back to the standard build failed
  let tunnel: ChildProcess | undefined, tunnelUrl: string | undefined, tunnelKind: TunnelKind | undefined, lan: string[] = [];
  // What the tunnel needs from the GM before it can open (Tailscale: log in, or allow Funnel on the tailnet).
  let tunnelNeed: { text: string; url?: string } | undefined;
  let tunnelTry = 0, tunnelChecking = false; // Tailscale: its settings are checked before the funnel opens
  const pidFile = join(o.dataDir, 'tunnel.pid');
  closeOrphanTunnel(o.dataDir, log);
  const keys = () => JSON.parse(readFileSync(join(o.dataDir, 'table.json'), 'utf8')) as { gmKey: string; joinKey: string };
  // The GM's screen lists the addresses players can actually reach: the tunnel first, then the local network.
  const bases = () => [...(tunnelUrl ? [tunnelUrl + '/'] : []), ...lan];
  const tunnelInfo = () => ({ kind: tunnelKind, on: !!tunnel || tunnelChecking, url: tunnelUrl, need: tunnelNeed });
  const share = () => { srv?.setPlayerBases(bases(), tunnelInfo()); child?.connected && child.send({ t: 'bases', bases: bases(), tunnel: tunnelInfo() }); };
  // Every change reaches the GM's screen (the invite dialog) and whoever opened the table (the desktop menu).
  const changed = () => { share(); host.onChange?.(); };
  /** The GM chose from the invite dialog on the table's own screen. */
  const onTunnel = (kind: 'off' | TunnelKind) => kind === 'off' ? host.stopTunnel() : host.startTunnel(kind);

  async function standard() {
    const was = port;
    srv = await startServer({ port, host: o.host, dataDir: o.dataDir, extDir: o.extDir, clientDir: o.clientDir, test: o.test, onFusion: id => { void switchTo(id); }, ...(o.test ? {} : { onTunnel }) });
    port = srv.port; fused = undefined;
    lan = lanAddresses().map(h => `http://${h}:${port}/`);
    changed();
    // The old port belongs to someone else now: a tunnel left pointing there would put that on the internet.
    if (was && was !== port && (tunnel || tunnelChecking)) { const k = tunnelKind!; host.stopTunnel(); host.startTunnel(k); }
  }

  /** Run the table on fused build `id`; if it does not come up, back to the standard build. */
  async function fusedBuild(id: string): Promise<boolean> {
    const dir = Fusions.folder(o.dataDir, id);
    // Its packages are this installation's (sharp, ws, esbuild): a link, not a copy (a junction needs no rights on Windows).
    const link = join(dir, 'node_modules');
    rmSync(link, { force: true });
    symlinkSync(resolve(o.clientDir, '..', '..', 'node_modules'), link, 'junction');
    rmSync(join(o.dataDir, 'server.json'), { force: true });
    const p = spawn(process.execPath, [join(dir, 'dist', 'server', 'main.js'), '--port', String(port), '--data', o.dataDir, '--extensions', join(dir, 'extensions'), '--fused', id],
      { stdio: ['ignore', 'inherit', 'pipe', 'ipc'], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
    let err = '';
    p.stderr!.on('data', b => { err = (err + b).slice(-2000); process.stderr.write(b); });
    const exited = new Promise<void>(r => p.once('exit', () => r()));
    let up = await new Promise<boolean>(res => {
      const end = Date.now() + 30000;
      const tick = () => {
        if (p.exitCode !== null || p.signalCode) return res(false);
        if (existsSync(join(o.dataDir, 'server.json'))) return res(true);
        if (Date.now() > end) { err += '\n30 saniyede açılmadı'; return res(false); }
        setTimeout(tick, 50);
      };
      tick();
    });
    // It must serve where the table is (the window and the players' links point there).
    if (up && port && JSON.parse(readFileSync(join(o.dataDir, 'server.json'), 'utf8')).port !== port) { err += '\nbaşka bir portta açıldı'; up = false; }
    if (!up) {
      // Gone for sure before anything else opens the data folder.
      if (p.exitCode === null && !p.signalCode) { p.kill('SIGKILL'); await exited; }
      rmSync(join(o.dataDir, 'server.json'), { force: true });
      Fusions.update(o.dataDir, id, { status: 'failed', reason: 'açılmadı' + (err ? ': ' + err.trim().split('\n').slice(-2).join(' ') : '') });
      Fusions.select(o.dataDir, undefined);
      log('Hızlandırılmış sürüm açılmadı; masa standart sürümle açılıyor.');
      return false;
    }
    child = p; fused = id;
    p.on('message', (m: any) => { if (m?.t === 'tunnel' && ['off', 'quick', 'tailscale'].includes(m.kind)) onTunnel(m.kind); });
    port = JSON.parse(readFileSync(join(o.dataDir, 'server.json'), 'utf8')).port;
    lan = lanAddresses().map(h => `http://${h}:${port}/`);
    changed();
    log('Masa hızlandırılmış sürümle çalışıyor. Standart sürüme dönmek: GM ekranındaki düğme' + (process.versions.electron ? ', ya da Masa menüsü.' : ', ya da npm start -- --standard.'));
    p.once('exit', (code, signal) => {
      if (child !== p) return;
      child = undefined; fused = undefined;
      if (closing) return;
      if (code !== BACK_TO_STANDARD) {
        Fusions.update(o.dataDir, id, { status: 'failed', reason: `durdu (${signal ?? 'kod ' + code})${err ? ': ' + err.trim().split('\n').slice(-2).join(' ') : ''}` });
        log('Hızlandırılmış sürüm durdu; masa standart sürüme dönüyor.');
      } else log('Standart sürüme dönülüyor.');
      Fusions.select(o.dataDir, undefined);
      void back();
    });
    return true;
  }

  /** The standard build again after a fused one; if its port was taken meanwhile, on another one. */
  async function back() {
    down = undefined;
    try { await standard(); }
    catch (e) {
      if ((e as NodeJS.ErrnoException)?.code === 'EADDRINUSE') {
        port = 0;
        try { await standard(); log(`Eski port doluydu; masa artık port ${host.port}'ta. Linkler değişti.`); return; } catch (e2) { e = e2; }
      }
      down = String((e as Error)?.message ?? e);
      log('Standart sürüm açılamadı: ' + down);
      changed();
    }
  }

  async function switchTo(id: string) {
    const s = srv; srv = undefined;
    await s?.close();
    if (!(await fusedBuild(id))) await back();
  }

  /** Ask a fused build to stop properly (it closes its log); kill it if it does not. */
  function stopChild(p: ChildProcess) {
    return new Promise<void>(res => {
      if (p.exitCode !== null || p.signalCode) return res();
      p.once('exit', () => res());
      if (p.connected) p.send({ t: 'close' }); else p.kill();
      // A build that hangs ignores both: the way back must not depend on it.
      setTimeout(() => p.kill('SIGKILL'), 10000).unref(); // longer than its own close, which finishes what is queued (up to 5 s)
    });
  }

  function openTunnel(kind: TunnelKind) {
    const quick = kind === 'quick';
    log(quick ? 'İnternet tüneli açılıyor (Cloudflare Quick Tunnel)…' : 'İnternet tüneli açılıyor (Tailscale Funnel)…');
    // Tailscale's foreground mode: the funnel lives as long as this process (see closeOrphanTunnel for a table killed outright).
    const t = (tunnel = quick
      ? spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`], { stdio: ['ignore', 'ignore', 'pipe'] })
      : spawn(tailscaleCli(), ['funnel', String(port)], { stdio: ['ignore', 'pipe', 'pipe'] }));
    if (t.pid) writeFileSync(pidFile, String(t.pid));
    const allowing = 'Tailscale Funnel bu ağda henüz açık değil. Açılan Tailscale sayfasında izin ver; tünel kendiliğinden açılır.';
    let said = '';
    const read = (b: Buffer) => {
      if (tunnel !== t) return;
      said = (said + b).slice(-4000);
      // Tailscale names the address after "Available on the internet:"; other messages may mention the host too.
      const from = quick ? 0 : said.indexOf('Available on the internet');
      const url = from < 0 ? undefined : [...said.slice(from).matchAll(quick ? /https:\/\/[a-z0-9-]+\.trycloudflare\.com/g : /https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net/gi)]
        .map(m => m[0]).find(u => u !== 'https://api.trycloudflare.com');
      if (url && !tunnelUrl) {
        tunnelUrl = url.toLowerCase(); tunnelNeed = undefined; changed();
        log(`İnternet linkleri (${quick ? 'bu oturum için; tünel her açılışta yeni bir adres alır' : 'kalıcı adres; her oturumda aynı'}):\n  GM:      ${tunnelUrl}/#gm=${host.gmKey}\n  Oyuncu:  ${tunnelUrl}/#join=${host.joinKey}\n  (Adresin her yerde çalışması 10–30 saniye sürebilir.${quick ? ' Oyuncular yeni linkle aynı adı girince eski kimliklerine döner.' : ''})`);
        return;
      }
      // Funnel not allowed on the tailnet yet: Tailscale prints a page to allow it and waits. The latest page counts.
      const allow = !quick && !tunnelUrl && [...said.matchAll(/https:\/\/login\.tailscale\.com\/\S+/g)].pop()?.[0];
      if (allow && tunnelNeed?.url !== allow) {
        tunnelNeed = { text: allowing, url: allow };
        changed();
        log(`Tailscale Funnel'a izin vermek için bu sayfayı aç (bir kez gerekir):\n  ${allow}`);
      }
    };
    t.stdout?.on('data', read);
    t.stderr!.on('data', read);
    const gone = () => { tunnel = undefined; tunnelUrl = undefined; share(); rmSync(pidFile, { force: true }); };
    t.on('error', (e: NodeJS.ErrnoException) => {
      if (tunnel !== t) return;
      // A program that could not start never sends 'exit': the tunnel is closed here, so it can be tried again.
      gone();
      if (e.code === 'ENOENT') {
        tunnelNeed = quick
          ? { text: 'İnternetten katılım için bu bilgisayarda cloudflared kurulu olmalı.', url: 'https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/' }
          : { text: 'Kalıcı adres için bu bilgisayarda Tailscale kurulu ve oturum açık olmalı.', url: 'https://tailscale.com/download' };
        log(`${quick ? 'cloudflared' : 'Tailscale'} bulunamadı. Kurulum: ${tunnelNeed.url}\nMasa yerel ağda çalışmaya devam ediyor.`);
      } else log('Tünel başlatılamadı: ' + e.message);
      changed();
    });
    t.on('exit', (code, signal) => {
      if (tunnel !== t) return;
      gone();
      const tail = said.trim().split('\n').slice(-2).join(' ').slice(0, 300);
      if (!quick && tunnelNeed?.text === allowing) tunnelNeed = { text: 'Tailscale, Funnel izni verilmeden durdu. Sayfada izin verip yeniden dene.', url: tunnelNeed.url };
      else if (!quick && !tunnelNeed && /logged out|not logged in|NeedsLogin|log in/i.test(said)) tunnelNeed = { text: 'Tailscale\'de oturum açık değil. Tailscale uygulamasını açıp giriş yap, sonra yeniden dene.' };
      else if (!quick && !tunnelNeed && code) tunnelNeed = { text: 'Tailscale Funnel açılamadı: ' + tail };
      changed();
      if (!closing) log(`Tünel kapandı (${signal ?? 'kod ' + code})${tunnelNeed ? ': ' + tunnelNeed.text : ''}; internetteki oyuncular bağlanamaz. Masa yerel ağda çalışıyor.`);
    });
    changed();
  }

  const host = {
    get port() { return port; },
    get gmKey() { return srv?.ids.gmKey ?? keys().gmKey; },
    get joinKey() { return srv?.ids.joinKey ?? keys().joinKey; },
    /** The standard server, when the table runs on this build. */
    get srv() { return srv; },
    /** The fused build the table runs on, if any. */
    get fused() { return fused; },
    get lan() { return lan; },
    /** Set when the table is closed because the standard build could not be opened again; retry() tries again. */
    get down() { return down; },
    retry: () => back(),
    /** Called when the tunnel's address appears or goes away, or the table changes build. */
    onChange: undefined as undefined | (() => void),
    /** Back to the standard build now (the desktop app's menu): needs nothing from the fused build. */
    async toStandard() {
      const p = child;
      if (!p) return;
      child = undefined; fused = undefined;
      Fusions.select(o.dataDir, undefined);
      await stopChild(p);
      log('Standart sürüme dönüldü.');
      await back();
    },
    get tunnelUrl() { return tunnelUrl; },
    get tunnelOn() { return !!tunnel || tunnelChecking; },
    get tunnelKind() { return tunnelKind; },
    /** Set while the tunnel waits for the GM, or after it could not open: `text` says what to do, `url` is the page to open, if any. */
    get tunnelNeed() { return tunnelNeed; },
    /** Open the internet tunnel of this kind (another kind already open is closed first). */
    startTunnel(kind: TunnelKind = 'quick') {
      if (host.tunnelOn && tunnelKind === kind) return;
      if (host.tunnelOn) host.stopTunnel();
      tunnelKind = kind; tunnelNeed = undefined;
      const go = ++tunnelTry;
      if (kind === 'quick') return void openTunnel(kind);
      // Tailscale settings already on this computer (`tailscale serve`/`funnel --bg`) are the GM's own:
      // the table does not mix itself into them.
      tunnelChecking = true; changed();
      execFile(tailscaleCli(), ['funnel', 'status', '--json'], (err, out) => {
        if (go !== tunnelTry) return; // stopped meanwhile
        tunnelChecking = false;
        if ((err as NodeJS.ErrnoException | null)?.code === 'ENOENT') {
          tunnelNeed = { text: 'Kalıcı adres için bu bilgisayarda Tailscale kurulu ve oturum açık olmalı.', url: 'https://tailscale.com/download' };
          log(`Tailscale bulunamadı. Kurulum: ${tunnelNeed.url}\nMasa yerel ağda çalışmaya devam ediyor.`);
          return void changed();
        }
        let config: object = {};
        try { config = JSON.parse(String(out)); } catch { /* not running or logged out: the funnel itself says so */ }
        if (!err && config && Object.keys(config).length) {
          tunnelNeed = { text: 'Bu bilgisayarda Tailscale\'de başka bir serve/funnel ayarı açık; masa ona karışmasın diye açılmadı. O ayar artık gerekmiyorsa terminalde "tailscale funnel reset" ile kaldırıp yeniden dene.' };
          log(tunnelNeed.text);
          return void changed();
        }
        openTunnel(kind);
      });
    },
    stopTunnel() {
      const t = tunnel;
      tunnelNeed = undefined; tunnelTry++; tunnelChecking = false;
      if (!t) return void changed();
      tunnel = undefined; tunnelUrl = undefined; changed();
      t.kill();
      rmSync(pidFile, { force: true });
      log('İnternet tüneli kapatıldı.');
    },
    async close() {
      closing = true; host.stopTunnel();
      if (child) await stopChild(child);
      await srv?.close();
    },
  };
  // Never leave a public tunnel, or a fused build, running behind us.
  process.on('exit', () => { closing = true; if (tunnel) { tunnel.kill(); rmSync(pidFile, { force: true }); } child?.kill(); });

  // A fused build was checked against the standard build it was chosen on. If this installation has changed
  // since (an update, maybe with a new data format), the old build must not open the data: back to standard.
  let run = o.test ? undefined : Fusions.selected(o.dataDir);
  const why = run && Fusions.stale(o.dataDir, run, Fusions.standardId(join(o.clientDir, '..', 'server', 'main.js')), o.extDir);
  if (run && why) {
    Fusions.update(o.dataDir, run, { status: 'failed', reason: why });
    Fusions.select(o.dataDir, undefined);
    log(`Hızlandırılmış sürüm açılmıyor (${why}); masa standart sürümle açılıyor.`);
    run = undefined;
  }
  if (!(run && (await fusedBuild(run)))) await standard();
  return host;
}

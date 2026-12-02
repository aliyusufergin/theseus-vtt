// Opening a table on this machine: the server, the addresses players can use, and the optional
// internet tunnel. Shared by the command line (main.ts) and the desktop app (src/desktop).
//
// The table runs on this build, or on a fused build the GM chose (data/build.json; see fusion.ts). A fused
// build runs as its own process on the same port and data. Whatever happens to it (the GM asks for the
// standard build back, it crashes, it never starts), this code, which is the standard build's, takes the
// table back: the way back never depends on the fused build's code.
import { networkInterfaces } from 'node:os';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startServer } from './server.ts';
import { Fusions } from './fusion.ts';

/** standard: ignore a chosen fused build and forget the choice (npm start -- --standard). */
export interface HostOptions { port: number; dataDir: string; extDir: string; clientDir: string; host?: string; log?: (line: string) => void; test?: boolean; standard?: boolean }

/** This machine's addresses on the local network (players at the same table use these). */
export const lanAddresses = () => Object.values(networkInterfaces()).flat()
  .filter(a => a && a.family === 'IPv4' && !a.internal).map(a => a!.address);

/** A fused build asks for the standard build back by exiting with this code. */
export const BACK_TO_STANDARD = 75;

type Server = Awaited<ReturnType<typeof startServer>>;

export async function openTable(o: HostOptions) {
  const log = o.log ?? (() => {});
  if (o.standard && Fusions.selected(o.dataDir)) { Fusions.select(o.dataDir, undefined); log('Standart sürümle açılıyor (hızlandırılmış sürüm seçimi kaldırıldı).'); }
  let port = o.port, srv: Server | undefined, child: ChildProcess | undefined, fused: string | undefined, closing = false;
  let down: string | undefined; // why the table is closed, when going back to the standard build failed
  let tunnel: ChildProcess | undefined, tunnelUrl: string | undefined, lan: string[] = [];
  const keys = () => JSON.parse(readFileSync(join(o.dataDir, 'table.json'), 'utf8')) as { gmKey: string; joinKey: string };
  // The GM's screen lists the addresses players can actually reach: the tunnel first, then the local network.
  const bases = () => [...(tunnelUrl ? [tunnelUrl + '/'] : []), ...lan];
  const share = () => { srv?.setPlayerBases(bases()); child?.connected && child.send({ t: 'bases', bases: bases() }); };

  async function standard() {
    srv = await startServer({ port, host: o.host, dataDir: o.dataDir, extDir: o.extDir, clientDir: o.clientDir, test: o.test, onFusion: id => { void switchTo(id); } });
    port = srv.port; fused = undefined;
    lan = lanAddresses().map(h => `http://${h}:${port}/`);
    share(); host.onChange?.();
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
    port = JSON.parse(readFileSync(join(o.dataDir, 'server.json'), 'utf8')).port;
    lan = lanAddresses().map(h => `http://${h}:${port}/`);
    share(); host.onChange?.();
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
      host.onChange?.();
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
    get tunnelUrl() { return tunnelUrl; },
    get tunnelOn() { return !!tunnel; },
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
    /** Cloudflare Quick Tunnel: needs `cloudflared` installed; a new address every time it opens. */
    startTunnel() {
      if (tunnel) return;
      log('İnternet tüneli açılıyor (Cloudflare Quick Tunnel)…');
      const t = (tunnel = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`], { stdio: ['ignore', 'ignore', 'pipe'] }));
      t.stderr!.on('data', (b: Buffer) => {
        const url = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(String(b))?.[0];
        if (!url || tunnelUrl || url === 'https://api.trycloudflare.com' || tunnel !== t) return;
        tunnelUrl = url; share(); host.onChange?.();
        log(`İnternet linkleri (bu oturum için; tünel her açılışta yeni bir adres alır):\n  GM:      ${url}/#gm=${host.gmKey}\n  Oyuncu:  ${url}/#join=${host.joinKey}\n  (Adresin her yerde çalışması 10–30 saniye sürebilir. Oyuncular yeni linkle aynı adı girince eski kimliklerine döner.)`);
      });
      t.on('error', (e: NodeJS.ErrnoException) => {
        if (e.code === 'ENOENT') log('cloudflared bulunamadı. Kurulum: https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/\nMasa yerel ağda çalışmaya devam ediyor.');
        else log('Tünel başlatılamadı: ' + e.message);
      });
      t.on('exit', (code, signal) => {
        if (tunnel !== t) return;
        tunnel = undefined; tunnelUrl = undefined; share(); host.onChange?.();
        if (!closing) log(`Tünel kapandı (${signal ?? 'kod ' + code}); internetteki oyuncular bağlanamaz. Masa yerel ağda çalışıyor.`);
      });
      host.onChange?.();
    },
    stopTunnel() {
      const t = tunnel;
      if (!t) return;
      tunnel = undefined; tunnelUrl = undefined; share(); host.onChange?.();
      t.kill();
      log('İnternet tüneli kapatıldı.');
    },
    async close() {
      closing = true; host.stopTunnel();
      if (child) await stopChild(child);
      await srv?.close();
    },
  };
  // Never leave a public tunnel, or a fused build, running behind us.
  process.on('exit', () => { closing = true; tunnel?.kill(); child?.kill(); });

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

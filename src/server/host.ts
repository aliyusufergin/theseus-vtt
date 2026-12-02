// Opening a table on this machine: the server, the addresses players can use, and the optional
// internet tunnel. Shared by the command line (main.ts) and the desktop app (src/desktop).
import { networkInterfaces } from 'node:os';
import { spawn, type ChildProcess } from 'node:child_process';
import { startServer } from './server.ts';

export interface HostOptions { port: number; dataDir: string; extDir: string; clientDir: string; host?: string; log?: (line: string) => void; test?: boolean }

/** This machine's addresses on the local network (players at the same table use these). */
export const lanAddresses = () => Object.values(networkInterfaces()).flat()
  .filter(a => a && a.family === 'IPv4' && !a.internal).map(a => a!.address);

export async function openTable(o: HostOptions) {
  const log = o.log ?? (() => {});
  const srv = await startServer({ port: o.port, host: o.host, dataDir: o.dataDir, extDir: o.extDir, clientDir: o.clientDir, test: o.test });
  const lan = lanAddresses().map(h => `http://${h}:${srv.port}/`);
  let tunnel: ChildProcess | undefined, tunnelUrl: string | undefined, closing = false;
  // The GM's screen lists the addresses players can actually reach: the tunnel first, then the local network.
  const share = () => srv.setPlayerBases([...(tunnelUrl ? [tunnelUrl + '/'] : []), ...lan]);
  share();

  const host = {
    srv, lan,
    get tunnelUrl() { return tunnelUrl; },
    get tunnelOn() { return !!tunnel; },
    /** Called when the tunnel's address appears or goes away. */
    onChange: undefined as undefined | (() => void),
    /** Cloudflare Quick Tunnel: needs `cloudflared` installed; a new address every time it opens. */
    startTunnel() {
      if (tunnel) return;
      log('İnternet tüneli açılıyor (Cloudflare Quick Tunnel)…');
      const t = (tunnel = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${srv.port}`], { stdio: ['ignore', 'ignore', 'pipe'] }));
      t.stderr!.on('data', (b: Buffer) => {
        const url = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(String(b))?.[0];
        if (!url || tunnelUrl || url === 'https://api.trycloudflare.com' || tunnel !== t) return;
        tunnelUrl = url; share(); host.onChange?.();
        log(`İnternet linkleri (bu oturum için; tünel her açılışta yeni bir adres alır):\n  GM:      ${url}/#gm=${srv.ids.gmKey}\n  Oyuncu:  ${url}/#join=${srv.ids.joinKey}\n  (Adresin her yerde çalışması 10–30 saniye sürebilir. Oyuncular yeni linkle aynı adı girince eski kimliklerine döner.)`);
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
    async close() { closing = true; host.stopTunnel(); await srv.close(); },
  };
  // Never leave a public tunnel running behind us.
  process.on('exit', () => { closing = true; tunnel?.kill(); });
  return host;
}

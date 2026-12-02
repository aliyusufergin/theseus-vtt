// Start a table: node dist/server/main.js [--port 8080] [--data ./data] [--extensions ./extensions] [--tunnel]
// --tunnel: also open a Cloudflare Quick Tunnel (needs `cloudflared` installed) and print internet links.
import { networkInterfaces } from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { startServer } from './server.ts';

const { values } = parseArgs({ options: {
  port: { type: 'string', default: '8080' },
  data: { type: 'string', default: './data' },
  extensions: { type: 'string', default: './extensions' },
  tunnel: { type: 'boolean', default: false },
} });

const srv = await startServer({
  port: Number(values.port), dataDir: values.data!, extDir: values.extensions!,
  clientDir: fileURLToPath(new URL('../client/', import.meta.url)),
});

const hosts = ['localhost', ...Object.values(networkInterfaces()).flat()
  .filter(a => a && a.family === 'IPv4' && !a.internal).map(a => a!.address)];
console.log(`Masa hazır (port ${srv.port}).\n`);
console.log('GM linki (kimseyle paylaşma):');
for (const h of hosts) console.log(`  http://${h}:${srv.port}/#gm=${srv.ids.gmKey}`);
console.log('\nOyuncu linki (oyunculara gönder):');
for (const h of hosts) console.log(`  http://${h}:${srv.port}/#join=${srv.ids.joinKey}`);
for (const s of srv.table.statuses()) console.log(`\nEklenti: ${s.name} ${s.version} (${s.status}${s.reason ? ': ' + s.reason : ''})`);
srv.table.onStatus = (prev => (s: any) => { prev?.(s); console.log(`Eklenti ${s.status === 'error' ? 'hatası' : s.status === 'missing' ? 'eksik' : s.status === 'slow' ? 'yavaş' : 'durdu'}: ${s.name}: ${s.reason}`); })(srv.table.onStatus);

let tunnel: ReturnType<typeof spawn> | undefined, shuttingDown = false;
if (values.tunnel) {
  console.log('\nİnternet tüneli açılıyor (Cloudflare Quick Tunnel)…');
  tunnel = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${srv.port}`], { stdio: ['ignore', 'ignore', 'pipe'] });
  let printed = false;
  tunnel.stderr!.on('data', (b: Buffer) => {
    const url = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(String(b))?.[0];
    if (!url || printed || url === 'https://api.trycloudflare.com') return;
    printed = true;
    console.log('\nİnternet linkleri (bu oturum için; tünel her açılışta yeni bir adres alır):');
    console.log(`  GM:      ${url}/#gm=${srv.ids.gmKey}`);
    console.log(`  Oyuncu:  ${url}/#join=${srv.ids.joinKey}`);
    console.log('  (Adresin her yerde çalışması 10–30 saniye sürebilir. Sunucuyu yeniden başlatırsan adres değişir; oyuncular yeni linkle aynı adı girince eski kimliklerine döner.)');
  });
  tunnel.on('error', (e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') console.log('\ncloudflared bulunamadı. Kurulum: https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/\nMasa yerel ağda çalışmaya devam ediyor.');
    else console.log('\nTünel başlatılamadı: ' + e.message);
  });
  tunnel.on('exit', (code, signal) => { if (!shuttingDown) console.log(`\nTünel kapandı (${signal ?? 'kod ' + code}); internetteki oyuncular bağlanamaz. Masa yerel ağda çalışıyor.`); });
}

process.on('exit', () => { shuttingDown = true; tunnel?.kill(); }); // never leave a public tunnel running behind us
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, async () => { shuttingDown = true; tunnel?.kill(); await srv.close(); process.exit(0); });

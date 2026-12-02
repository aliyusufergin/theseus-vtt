// Start a table: node dist/server/main.js [--port 8080] [--data ./data] [--extensions ./extensions] [--tunnel]
// --tunnel: also open a Cloudflare Quick Tunnel (needs `cloudflared` installed) and print internet links.
// --tailscale: open a Tailscale Funnel instead: the same https address every session (needs Tailscale, logged in).
// --standard: run on this build even if the GM chose a fused one (and forget that choice).
// --test: a table for checks only (dice, clock and ids under control; see ServerOptions.test).
// --fused <id>: (used by host.ts) this is a fused build the table was switched to; it serves the table until
//     told to close (IPC), and exits with BACK_TO_STANDARD when the GM asks for the standard build back.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { BACK_TO_STANDARD, openTable } from './host.ts';
import { startServer } from './server.ts';

const { values } = parseArgs({ options: {
  port: { type: 'string', default: '8080' },
  data: { type: 'string', default: './data' },
  extensions: { type: 'string', default: './extensions' },
  tunnel: { type: 'boolean', default: false },
  tailscale: { type: 'boolean', default: false },
  standard: { type: 'boolean', default: false },
  test: { type: 'boolean', default: false },
  fused: { type: 'string' },
} });
if (values.tunnel && values.tailscale) { console.error('--tunnel ya da --tailscale: ikisinden biri.'); process.exit(1); }
if (values.test && (values.tunnel || values.tailscale)) { console.error('--test bir deneme masasıdır; internete açılmaz.'); process.exit(1); }
const clientDir = fileURLToPath(new URL('../client/', import.meta.url));

if (values.fused) {
  // A fused build, run by the standard build's host: no links printed (the host prints them), no tunnel.
  const srv = await startServer({
    port: Number(values.port), dataDir: values.data!, extDir: values.extensions!, clientDir, fused: values.fused,
    onStandard: () => { void srv.close().then(() => process.exit(BACK_TO_STANDARD)); },
    onTunnel: kind => process.send?.({ t: 'tunnel', kind }),
  });
  process.on('message', (m: any) => {
    if (m?.t === 'bases') srv.setPlayerBases(m.bases, m.tunnel);
    if (m?.t === 'close') void srv.close().then(() => process.exit(0));
  });
  process.on('disconnect', () => { void srv.close().then(() => process.exit(0)); }); // the host is gone
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, async () => { await srv.close(); process.exit(0); });
} else {
  const host = await openTable({
    port: Number(values.port), dataDir: values.data!, extDir: values.extensions!, clientDir,
    log: line => console.log('\n' + line), test: values.test, standard: values.standard, ...(values.test ? { host: '127.0.0.1' } : {}),
  }).catch(e => {
    if (e?.code !== 'EADDRINUSE') throw e;
    console.error(`Port ${values.port} kullanımda (masa zaten açık olabilir). Başka bir portla aç: npm start -- --port ${Number(values.port) + 1}`);
    process.exit(1);
  });
  const bases = [`http://localhost:${host.port}/`, ...host.lan];
  console.log(`Masa hazır (port ${host.port}).\n`);
  console.log('GM linki (kimseyle paylaşma):');
  for (const b of bases) console.log(`  ${b}#gm=${host.gmKey}`);
  console.log('\nOyuncu linki (oyunculara gönder):');
  for (const b of bases) console.log(`  ${b}#join=${host.joinKey}`);
  const report = () => {
    const srv = host.srv;
    if (!srv) return;
    for (const s of srv.table.statuses()) console.log(`\nEklenti: ${s.name} ${s.version} (${s.status}${s.reason ? ': ' + s.reason : ''})`);
    srv.table.onStatus = (prev => (s: any) => { prev?.(s); console.log(`Eklenti ${s.status === 'error' ? 'hatası' : s.status === 'missing' ? 'eksik' : s.status === 'slow' ? 'yavaş' : 'durdu'}: ${s.name}: ${s.reason}`); })(srv.table.onStatus);
  };
  report();
  let last = host.srv;
  host.onChange = () => { if (host.srv && host.srv !== last) { last = host.srv; report(); } };

  if (values.tunnel) host.startTunnel('quick');
  if (values.tailscale) host.startTunnel('tailscale');
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, async () => { await host.close(); process.exit(0); });
}

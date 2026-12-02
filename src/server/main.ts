// Start a table: node dist/server/main.js [--port 8080] [--data ./data] [--extensions ./extensions] [--tunnel]
// --tunnel: also open a Cloudflare Quick Tunnel (needs `cloudflared` installed) and print internet links.
// --test: a table for checks only (dice, clock and ids under control; see ServerOptions.test).
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { openTable } from './host.ts';

const { values } = parseArgs({ options: {
  port: { type: 'string', default: '8080' },
  data: { type: 'string', default: './data' },
  extensions: { type: 'string', default: './extensions' },
  tunnel: { type: 'boolean', default: false },
  test: { type: 'boolean', default: false },
} });
if (values.test && values.tunnel) { console.error('--test bir deneme masasıdır; internete açılmaz.'); process.exit(1); }

const host = await openTable({
  port: Number(values.port), dataDir: values.data!, extDir: values.extensions!,
  clientDir: fileURLToPath(new URL('../client/', import.meta.url)),
  log: line => console.log('\n' + line), test: values.test, ...(values.test ? { host: '127.0.0.1' } : {}),
}).catch(e => {
  if (e?.code !== 'EADDRINUSE') throw e;
  console.error(`Port ${values.port} kullanımda (masa zaten açık olabilir). Başka bir portla aç: npm start -- --port ${Number(values.port) + 1}`);
  process.exit(1);
});
const { srv } = host;
const bases = [`http://localhost:${srv.port}/`, ...host.lan];
console.log(`Masa hazır (port ${srv.port}).\n`);
console.log('GM linki (kimseyle paylaşma):');
for (const b of bases) console.log(`  ${b}#gm=${srv.ids.gmKey}`);
console.log('\nOyuncu linki (oyunculara gönder):');
for (const b of bases) console.log(`  ${b}#join=${srv.ids.joinKey}`);
for (const s of srv.table.statuses()) console.log(`\nEklenti: ${s.name} ${s.version} (${s.status}${s.reason ? ': ' + s.reason : ''})`);
srv.table.onStatus = (prev => (s: any) => { prev?.(s); console.log(`Eklenti ${s.status === 'error' ? 'hatası' : s.status === 'missing' ? 'eksik' : s.status === 'slow' ? 'yavaş' : 'durdu'}: ${s.name}: ${s.reason}`); })(srv.table.onStatus);

if (values.tunnel) host.startTunnel();
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, async () => { await host.close(); process.exit(0); });

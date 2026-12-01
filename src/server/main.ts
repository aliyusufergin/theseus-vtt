// Start a table: node dist/server/main.js [--port 8080] [--data ./data] [--extensions ./extensions]
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { startServer } from './server.ts';

const { values } = parseArgs({ options: {
  port: { type: 'string', default: '8080' },
  data: { type: 'string', default: './data' },
  extensions: { type: 'string', default: './extensions' },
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
srv.table.onStatus = (prev => (s: any) => { prev?.(s); console.log(`Eklenti ${s.status === "error" ? "hatası" : "durdu"}: ${s.name}: ${s.reason}`); })(srv.table.onStatus);

for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, async () => { await srv.close(); process.exit(0); });

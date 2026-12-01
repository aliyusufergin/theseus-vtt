// Open an exported game: node dist/server/import.js <file> [--data ./data] [--extensions ./extensions]
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { importTable } from './transfer.ts';

const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  data: { type: 'string', default: './data' },
  extensions: { type: 'string', default: './extensions' },
} });

if (positionals.length !== 1) {
  console.error('Kullanım: npm run import -- <dışa-aktarım-dosyası> [--data ./data]');
  process.exit(2);
}
try {
  const r = await importTable(readFileSync(positionals[0], 'utf8'), values.data!, values.extensions!);
  console.log(`Oyun ${values.data} klasörüne açıldı.`);
  console.log(`  Eklentiler: ${r.extensions.join(', ')}`);
  if (r.pinned.length) console.log(`  Bu kurulumdakinden farklı olduğu için dosyadaki haliyle kurulacaklar: ${r.pinned.join(', ')}`);
  if (r.extra.length) console.log(`  Dosyada olmayıp bu kurulumda olan, oyuna eklenecek eklentiler: ${r.extra.join(', ')}`);
  console.log(`  Görseller: ${r.assets}, oyuncular: ${r.players}`);
  console.log(`\nMasayı aç: npm start${values.data === './data' ? '' : ' -- --data ' + values.data}`);
  console.log('GM ve oyuncu linkleri yenidir. Oyuncular yeni linkle katılıp eski adlarını girince kendi tokenlarına döner.');
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}

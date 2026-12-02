// README screenshots: a small dungeon with fog, tokens, dice and chat, seen by the GM (desktop) and
// by a player (phone). Run: npm run build && node dist/test-e2e/shots.js [out folder, default docs/images]
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { chromium, devices } from 'playwright';
import { startServer } from '../src/server/server.ts';
import type { User } from '../src/core/types.ts';

const out = process.argv[2] ?? 'docs/images';
mkdirSync(out, { recursive: true });

// A 2000×1400 dungeon: rooms and corridors of flagstone on dark rock.
const rooms = [[200, 200, 600, 500], [1000, 150, 700, 450], [300, 900, 500, 400], [1100, 800, 650, 450]];
const halls = [[800, 380, 200, 120], [480, 700, 120, 200], [1350, 600, 120, 200], [800, 1020, 300, 120]];
const rect = ([x, y, w, h]: number[], fill: string) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="1400">
  <defs>
    <pattern id="rock" width="60" height="60" patternUnits="userSpaceOnUse"><rect width="60" height="60" fill="#23201d"/><circle cx="14" cy="18" r="9" fill="#2b2723"/><circle cx="44" cy="40" r="12" fill="#1d1a18"/></pattern>
    <pattern id="flag" width="100" height="100" patternUnits="userSpaceOnUse"><rect width="100" height="100" fill="#8d8170"/><rect x="3" y="3" width="44" height="44" fill="#968a78"/><rect x="53" y="3" width="44" height="44" fill="#887c6b"/><rect x="3" y="53" width="44" height="44" fill="#8a7e6d"/><rect x="53" y="53" width="44" height="44" fill="#9a8e7c"/></pattern>
  </defs>
  <rect width="2000" height="1400" fill="url(#rock)"/>
  ${[...rooms, ...halls].map(r => rect(r, 'url(#flag)')).join('')}
  ${rooms.map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#141210" stroke-width="16"/>`).join('')}
  ${halls.map(r => rect(r, 'url(#flag)')).join('')}
  <rect x="380" y="300" width="240" height="90" fill="#5b3a22" stroke="#2e1d10" stroke-width="6"/>
  <circle cx="1200" cy="300" r="34" fill="#4a4540"/><circle cx="1500" cy="300" r="34" fill="#4a4540"/><circle cx="1200" cy="460" r="34" fill="#4a4540"/><circle cx="1500" cy="460" r="34" fill="#4a4540"/>
  <path d="M1100 1100 q150 -80 300 0 t300 0" stroke="#2f5d7c" stroke-width="60" fill="none" opacity="0.9"/>
  <rect x="520" y="1050" width="100" height="100" fill="#a07a2c" stroke="#5a4210" stroke-width="6"/>
</svg>`;
const png = await sharp(Buffer.from(svg)).png().toBuffer();

const data = mkdtempSync(join(tmpdir(), 'shots-'));
process.on('exit', () => rmSync(data, { recursive: true, force: true }));
const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir: data, extDir: 'extensions', clientDir: 'dist/client' });
const base = `http://127.0.0.1:${srv.port}/`;
const gmUser: User = { id: 'gm', name: 'GM', role: 'gm' };
const run = async (u: User, ext: string, cmd: string, args: unknown) => { const r = await srv.table.command(u, ext, cmd, args); if (!r.ok) throw new Error(`${ext}.${cmd}: ${r.error}`); };
const browser = await chromium.launch();
try {
  const gm = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 })).newPage();
  gm.on('pageerror', e => console.error('pageerror', e));
  await gm.goto(base + '#gm=' + srv.ids.gmKey);
  await gm.waitForSelector('#conn[data-ok="1"]');
  await run(gmUser, 'fog', 'enable', { on: true });
  await gm.setInputFiles('[data-ext="map"] input[name=map]', { name: 'zindan.png', mimeType: 'image/png', buffer: png });
  await gm.waitForFunction(() => (window as any).theseus.state.map?.scene?.current);
  await run(gmUser, 'map', 'setGrid', { size: 100 });
  for (const r of [[200, 200, 800, 500], [480, 700, 120, 200], [300, 900, 500, 400]]) await run(gmUser, 'fog', 'reveal', { x: r[0], y: r[1], w: r[2], h: r[3] });

  const phone = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage();
  phone.on('pageerror', e => console.error('pageerror phone', e));
  await phone.goto(base + '#join=' + srv.ids.joinKey);
  await phone.fill('#name', 'Bora'); await phone.click('#join button');
  await phone.waitForSelector('#conn[data-ok="1"]');
  const bora = await phone.evaluate(() => (window as any).theseus.me) as User;
  const ayse: User = { id: 'p-ayse', name: 'Ayşe', role: 'player' };

  await run(bora, 'tokens', 'add', { name: 'Bora', color: '#2563eb', x: 450, y: 550 });
  await run(gmUser, 'tokens', 'add', { name: 'Ayşe', color: '#16a34a', x: 560, y: 620 });
  await run(gmUser, 'tokens', 'add', { name: 'Kurt', color: '#78716c', x: 650, y: 1100 });
  await run(gmUser, 'tokens', 'add', { name: 'Ork', color: '#dc2626', x: 1300, y: 330, hidden: true });
  await run(gmUser, 'tokens', 'add', { name: 'İskelet', color: '#e5e7eb', x: 1350, y: 1000 });
  await run(bora, 'chat', 'say', { text: 'Kapıyı yavaşça açıyorum.' });
  await run(ayse, 'chat', 'say', { text: 'Ben arkadan ışık tutarım.' });
  await run(gmUser, 'chat', 'say', { text: 'Kapının ardından metal sesi geliyor.', to: bora.id, toName: 'Bora' });
  await run(bora, 'dice', 'roll', { expr: '1d20+3', label: 'algı' });
  await run(gmUser, 'dice', 'roll', { expr: '2d6', label: 'orkun gizlenmesi', hidden: true });
  await run(ayse, 'dice', 'roll', { expr: '1d8+2', label: 'kılıç' });

  await gm.evaluate(() => (window as any).theseus.show('dice'));
  await gm.waitForTimeout(1200); await phone.waitForTimeout(1200);
  const shrink = async (file: string, buf: Buffer, width: number) => { await sharp(buf).resize({ width }).png({ palette: true, quality: 90 }).toFile(join(out, file)); };
  await shrink('gm.png', await gm.screenshot(), 1600);
  await shrink('phone.png', await phone.screenshot(), 540);
  console.log('wrote', join(out, 'gm.png'), join(out, 'phone.png'));
} finally { await browser.close(); await srv.close(); }

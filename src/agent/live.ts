// The table running on this machine, for the command line: --data, or ./data, or the one the desktop app opened.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { desktopDataDir } from '../server/places.ts';

/** Where the table's data is (whether or not it runs): --data, or the first of ./data and the desktop app's that holds a table. */
export const tableDataDir = (explicit?: string) => explicit ?? ['data', desktopDataDir()].find(d => existsSync(join(d, 'table.json'))) ?? 'data';

/**
 * The running table. A server.json can outlive a crash, so the port must answer as this very table (its
 * manifest echoes only its own join key) before the GM key is sent there.
 */
export async function findTable(explicit?: string): Promise<{ dir: string; port: number; gmKey: string } | undefined> {
  for (const dir of explicit ? [explicit] : ['data', desktopDataDir()]) {
    try {
      const { port } = JSON.parse(readFileSync(join(dir, 'server.json'), 'utf8')), { joinKey, gmKey } = JSON.parse(readFileSync(join(dir, 'table.json'), 'utf8'));
      const r = await fetch(`http://127.0.0.1:${port}/manifest.webmanifest?join=${encodeURIComponent(joinKey)}`, { signal: AbortSignal.timeout(3000) });
      if ((await r.json()).start_url === '/#join=' + joinKey) return { dir, port, gmKey };
    } catch { /* not this one */ }
  }
  return undefined;
}

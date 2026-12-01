// Content-addressed images (maps, token art). Stored as data/assets/<sha256>.
// Who may download one is decided by the caller (see server.ts): the GM always; a player only
// when a record visible to them refers to the asset's hash.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeAtomic } from '../core/store.ts';

export const MAX_ASSET_BYTES = 50 * 1024 * 1024;

export function imageType(b: Buffer): string | undefined {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (b.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
  return undefined;
}

export class Assets {
  private dir: string;
  constructor(dataDir: string) { this.dir = join(dataDir, 'assets'); mkdirSync(this.dir, { recursive: true }); }

  put(buf: Buffer): { hash: string; type: string } | { error: string } {
    const type = imageType(buf);
    if (!type) return { error: 'yalnızca PNG, JPEG, WebP ya da GIF' };
    const hash = createHash('sha256').update(buf).digest('hex');
    const path = join(this.dir, hash);
    if (!existsSync(path)) writeAtomic(path, buf);
    return { hash, type };
  }

  get(hash: string): { buf: Buffer; type: string } | undefined {
    if (!/^[0-9a-f]{64}$/.test(hash)) return undefined;
    const path = join(this.dir, hash);
    if (!existsSync(path)) return undefined;
    const buf = readFileSync(path);
    return { buf, type: imageType(buf) ?? 'application/octet-stream' };
  }
}

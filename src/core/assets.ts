// Content-addressed images (maps, token art) and sounds (music, effects). Stored as data/assets/<sha256>.
// Who may download one is decided by the caller (see server.ts): the GM always; a player only
// when a record visible to them refers to the asset's hash.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeAtomic } from './store.ts';

export const MAX_ASSET_BYTES = 50 * 1024 * 1024;

export function imageType(b: Buffer): string | undefined {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (b.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
  return undefined;
}

/** A sound file, recognized by its first bytes like an image: MP3, AAC, M4A, OGG/Opus, WAV, FLAC. */
export function audioType(b: Buffer): string | undefined {
  const at = (i: number, s: string) => b.subarray(i, i + s.length).toString('latin1') === s;
  if (at(0, 'ID3')) return 'audio/mpeg';
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return 'audio/aac'; // ADTS
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'audio/mpeg'; // MPEG audio frame
  if (at(0, 'OggS')) return 'audio/ogg';
  if (at(0, 'RIFF') && at(8, 'WAVE')) return 'audio/wav';
  if (at(0, 'fLaC')) return 'audio/flac';
  if (at(4, 'ftypM4A') || at(4, 'ftypM4B')) return 'audio/mp4';
  return undefined;
}

/** What a stored file may be: an image or a sound. Anything else is refused. */
export function assetType(b: Buffer): string | undefined { return imageType(b) ?? audioType(b); }

export class Assets {
  private dir: string;
  constructor(dataDir: string) { this.dir = join(dataDir, 'assets'); mkdirSync(this.dir, { recursive: true }); }

  put(buf: Buffer): { hash: string; type: string } | { error: string } {
    const type = assetType(buf);
    if (!type) return { error: 'yalnızca görsel (PNG, JPEG, WebP, GIF) ya da ses (MP3, M4A, AAC, OGG, WAV, FLAC)' };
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
    return { buf, type: assetType(buf) ?? 'application/octet-stream' };
  }
}

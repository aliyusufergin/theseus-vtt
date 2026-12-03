// Moving a game to another installation: one file with the table's state (hidden information
// included), the images it refers to, the code and version of every installed extension, and
// the players. The rollback history stays behind.
//
// Import only ever fills an empty data folder; it never merges into or overwrites a game.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, rmdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { Table } from '../core/table.ts';
import type { ExtensionSource, TableState } from '../core/types.ts';
import { assetType, type Assets } from '../core/assets.ts';
import { writeAtomic } from '../core/store.ts';
import { validName } from '../core/validate.ts';
import { key, type Identity } from './identity.ts';
import { readExtensions } from './extensions.ts';

export interface ExportFile {
  format: 'theseus'; version: 1; at: number;
  seq: number; state: TableState;
  extensions: ExtensionSource[];
  players: { id: string; name: string }[];
  /** hash -> base64 image */
  assets: Record<string, string>;
}

/** The whole game as one file. Refused while an extension is stopped: its code could not go along. */
export async function exportTable(table: Table, assets: Assets, ids: Identity): Promise<ExportFile | { error: string }> {
  const { state, seq, sources, stopped } = await table.capture();
  if (stopped.length) return { error: `Çalışmayan eklenti var (${stopped.map(s => s.name).join(', ')}); önce onu düzelt ya da geri al.` };
  const missing = Object.keys(state.exts).filter(e => !sources.some(s => s.manifest.name === e));
  if (missing.length) return { error: `Verisi olup kurulu olmayan eklenti var (${missing.join(', ')}); kodu dosyaya giremez. Klasörünü geri koy ya da geri al.` };
  const out: Record<string, string> = {};
  // An image belongs to the game if anything in the state names its hash.
  for (const [, h] of JSON.stringify(state).matchAll(/"([0-9a-f]{64})"/g)) {
    const a = out[h] === undefined ? assets.get(h) : undefined;
    if (a) out[h] = a.buf.toString('base64');
  }
  return {
    format: 'theseus', version: 1, at: Date.now(), seq, state, extensions: sources,
    players: ids.users().filter(u => u.role === 'player').map(({ id, name }) => ({ id, name })),
    assets: out,
  };
}

const isObj = (x: unknown): x is Record<string, any> => !!x && typeof x === 'object' && !Array.isArray(x);

function check(f: any): ExportFile {
  const bad = (what: string): never => { throw new Error('Dosya bir Theseus dışa aktarımı değil ya da bozuk: ' + what); };
  if (!isObj(f) || f.format !== 'theseus') bad('biçim');
  if (f.version !== 1) bad(`sürüm ${f.version} bilinmiyor`);
  if (!Number.isInteger(f.seq) || f.seq < 0) bad('seq');
  if (!isObj(f.state) || !isObj(f.state.exts) || !isObj(f.state.installed)) bad('durum');
  for (const [e, colls] of Object.entries(f.state.exts as Record<string, any>)) {
    if (!validName(e) || !isObj(colls)) bad('durum: ' + e);
    for (const recs of Object.values(colls as Record<string, any>)) {
      if (!isObj(recs)) bad('durum: ' + e);
      for (const r of Object.values(recs)) if (!isObj(r) || !(r.visibleTo === 'all' || (Array.isArray(r.visibleTo) && r.visibleTo.every((v: unknown) => typeof v === 'string')))) bad('kayıt: ' + e);
    }
  }
  if (!Array.isArray(f.extensions)) bad('eklentiler');
  const names = new Set<string>();
  for (const s of f.extensions) {
    if (!isObj(s) || !isObj(s.manifest) || !validName(s.manifest.name) || typeof s.manifest.version !== 'string' || names.has(s.manifest.name)
      || (s.rules !== undefined && typeof s.rules !== 'string') || (s.ui !== undefined && typeof s.ui !== 'string')) bad('eklenti');
    names.add(s.manifest.name);
  }
  // Every extension holding data comes along; otherwise its rules (fog, say) would be missing in the new place.
  for (const e of Object.keys(f.state.exts)) if (!names.has(e)) bad(`"${e}" eklentisinin verisi var ama kodu yok`);
  if (!Array.isArray(f.players) || !f.players.every((p: any) => isObj(p) && validName(p.id) && p.id !== 'gm' && typeof p.name === 'string')
    || new Set(f.players.map((p: any) => p.id)).size !== f.players.length) bad('oyuncular');
  if (!isObj(f.assets)) bad('görseller');
  return f as ExportFile;
}

/**
 * Open an exported game in dataDir, which must not exist or be empty. Extensions that differ from
 * this installation's built-ins (extDir) are kept in dataDir/extensions, so the game runs with exactly
 * the code it was exported with. Players get new tokens and rejoin by name; the GM gets new links.
 */
export async function importTable(text: string, dataDir: string, extDir: string) {
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { throw new Error('Dosya okunamadı: JSON değil'); }
  const f = check(parsed);
  const target = resolve(dataDir);
  if (existsSync(target) && readdirSync(target).length) throw new Error(`${dataDir} klasörü boş değil; içindeki oyunun üzerine yazılmaz. Boş ya da yeni bir klasör ver (--data).`);

  const builtIn = new Map((await readExtensions(extDir)).flatMap(r => r.ok ? [[r.source.manifest.name, JSON.stringify(r.source)] as const] : []));
  const pinned = f.extensions.filter(s => builtIn.get(s.manifest.name) !== JSON.stringify(s));

  // Everything is written next to the target first and moved in at the end: a failed import leaves no half game.
  mkdirSync(dirname(target), { recursive: true });
  const tmp = `${target}.import-${process.pid}`;
  rmSync(tmp, { recursive: true, force: true });
  try {
    mkdirSync(join(tmp, 'assets'), { recursive: true });
    for (const [hash, b64] of Object.entries(f.assets)) {
      const buf = Buffer.from(String(b64), 'base64');
      if (!/^[0-9a-f]{64}$/.test(hash) || createHash('sha256').update(buf).digest('hex') !== hash || !assetType(buf)) throw new Error('Dosya bozuk: bir görsel ya da ses eksik veya değişmiş');
      writeAtomic(join(tmp, 'assets', hash), buf);
    }
    mkdirSync(join(tmp, 'extensions'));
    for (const s of pinned) writeAtomic(join(tmp, 'extensions', s.manifest.name + '.json'), JSON.stringify(s));
    writeAtomic(join(tmp, 'table.json'), JSON.stringify({ gmKey: key(), joinKey: key(), players: f.players.map(p => ({ id: p.id, name: p.name, token: key() })) }, null, 2));
    writeAtomic(join(tmp, 'snapshot.json'), JSON.stringify({ seq: f.seq, state: f.state }));
    if (existsSync(target)) rmdirSync(target); // empty, checked above
    renameSync(tmp, target);
  } catch (e) {
    rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
  const extra = [...builtIn.keys()].filter(n => !f.extensions.some(s => s.manifest.name === n));
  return { extra, players: f.players.length, assets: Object.keys(f.assets).length, extensions: f.extensions.map(s => `${s.manifest.name} ${s.manifest.version}`), pinned: pinned.map(s => s.manifest.name) };
}

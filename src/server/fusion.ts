// Fused builds: a faster build of this table an agent made (see FUSION.md), waiting for the GM or chosen by
// them. Each lives in data/builds/<id>/ (its dist/ and extensions/, and meta.json); data/build.json names
// the one the table runs on, if any. Whoever opens the table (host.ts) starts that one instead of this build.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize, sep } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { writeAtomic } from '../core/store.ts';
import { Proposals } from './proposals.ts';

/** The measured difference, one row per measurement (npm run bench -- --build --json). */
export interface BenchRow { key: string; label: string; unit: string; standard: number; fused: number; change: number; noise: boolean }
export interface BuildMeta {
  id: string; at: number;
  exts: { name: string; version: string }[];
  check: { scenarios: number; failed: number; e2e: boolean };
  bench: BenchRow[];
  status: 'pending' | 'approved' | 'failed';
  /** The standard build it was checked against (standardId); a build is never run on another one. */
  standard?: string;
  reason?: string;
}

export const MAX_BUILD_BYTES = 40 * 1024 * 1024;

export class Fusions {
  static readonly OUTDATED = 'Theseus güncellendi; bu sürüm yeni sürüme karşı denetlenmedi, ajan yeniden yapıp önermeli';
  static readonly EXTS_CHANGED = 'Masadaki eklentiler bu sürüm önerildikten sonra değişti; ajan yeniden yapıp önermeli';

  /** What is installed on the table now, as `name version`: the built-ins, replaced by name by what the GM approved. */
  static installedNow(extDir: string, dataDir: string): string[] {
    const v = new Map<string, string>();
    for (const d of existsSync(extDir) ? readdirSync(extDir) : []) {
      try { const m = JSON.parse(readFileSync(join(extDir, d, 'manifest.json'), 'utf8')); v.set(String(m.name), String(m.version)); } catch { /* not an extension */ }
    }
    for (const r of Proposals.installed(dataDir)) if (r.ok) v.set(r.source.manifest.name, r.source.manifest.version);
    return [...v].map(([n, ver]) => `${n} ${ver}`).sort();
  }

  /**
   * Why build `id` must not run on this table now, if it must not: it was checked against another standard
   * build (Theseus was updated), or against other extensions than are installed now.
   */
  static stale(dataDir: string, id: string, standard: string | undefined, extDir: string): string | undefined {
    const m = Fusions.meta(dataDir, id);
    if (!m) return 'Böyle bir sürüm yok';
    if (m.standard !== standard) return Fusions.OUTDATED;
    if (JSON.stringify(m.exts.map(e => `${e.name} ${e.version}`).sort()) !== JSON.stringify(Fusions.installedNow(extDir, dataDir))) return Fusions.EXTS_CHANGED;
    return undefined;
  }
  constructor(private dataDir: string) {}

  private static root(dataDir: string) { return join(dataDir, 'builds'); }
  static valid = (id: unknown): id is string => typeof id === 'string' && /^[a-z0-9-]{1,40}$/.test(id);
  static folder(dataDir: string, id: string) {
    if (!Fusions.valid(id)) throw new Error('geçersiz sürüm kimliği');
    return join(Fusions.root(dataDir), id);
  }

  /** The build the table runs on, if one is chosen and still there. */
  static selected(dataDir: string): string | undefined {
    try {
      const id = JSON.parse(readFileSync(join(dataDir, 'build.json'), 'utf8')).active;
      return Fusions.valid(id) && existsSync(join(Fusions.folder(dataDir, id), 'dist', 'server', 'main.js')) ? id : undefined;
    } catch { return undefined; }
  }
  static select(dataDir: string, id: string | undefined) { writeAtomic(join(dataDir, 'build.json'), JSON.stringify({ active: id ?? null })); }

  /** This standard build, as a fingerprint of its server code: a fused build is checked against one standard build. */
  static standardId(serverJs: string) {
    try { return createHash('sha256').update(readFileSync(serverJs)).digest('hex').slice(0, 16); } catch { return undefined; }
  }

  static meta(dataDir: string, id: string): BuildMeta | undefined {
    if (!Fusions.valid(id)) return undefined;
    try { return JSON.parse(readFileSync(join(Fusions.folder(dataDir, id), 'meta.json'), 'utf8')); } catch { return undefined; }
  }
  static update(dataDir: string, id: string, change: Partial<BuildMeta>) {
    const m = Fusions.meta(dataDir, id);
    if (m) writeAtomic(join(Fusions.folder(dataDir, id), 'meta.json'), JSON.stringify({ ...m, ...change }));
  }

  /** Newest first. */
  list(): BuildMeta[] {
    const root = Fusions.root(this.dataDir);
    if (!existsSync(root)) return [];
    return readdirSync(root).flatMap(id => { const m = Fusions.meta(this.dataDir, id); return m ? [m] : []; }).sort((a, b) => b.at - a.at);
  }

  /** A build from an agent: its files (dist/… and extensions/… only) and what its check and measurement found. */
  create(body: any, standard: string | undefined): { id: string } | { error: string } {
    const files = body?.files, m = body?.meta;
    if (!files || typeof files !== 'object' || !m || !Array.isArray(m.exts) || !m.check || !Array.isArray(m.bench)) return { error: 'eksik öneri' };
    // The check ran against the agent's copy of Theseus: it must be the one this table runs.
    if (m.standard !== standard) return { error: 'Ajanın denetimde kullandığı Theseus, masanınkiyle aynı sürüm değil; sürüm bu masa için denetlenmedi' };
    if (!files['dist/server/main.js']) return { error: 'sürümde dist/server/main.js yok' };
    const id = randomUUID().slice(0, 8), dir = Fusions.folder(this.dataDir, id);
    try {
      for (const [path, b64] of Object.entries(files)) {
        const clean = normalize(path);
        if (typeof b64 !== 'string' || clean.startsWith('..') || clean.startsWith(sep) || /^[a-zA-Z]:/.test(clean) || !/^(dist|extensions)[\\/]/.test(clean) || /(^|[\\/])node_modules([\\/]|$)/.test(clean))
          throw new Error('izin verilmeyen dosya yolu: ' + path);
        const to = join(dir, clean);
        mkdirSync(dirname(to), { recursive: true });
        writeFileSync(to, Buffer.from(b64, 'base64'));
      }
      const meta: BuildMeta = {
        id, at: Date.now(), status: 'pending', standard,
        exts: m.exts.map((e: any) => ({ name: String(e.name), version: String(e.version) })),
        check: { scenarios: Number(m.check.scenarios) || 0, failed: Number(m.check.failed) || 0, e2e: !!m.check.e2e },
        bench: m.bench.map((r: any) => ({ key: String(r.key), label: String(r.label), unit: String(r.unit), standard: Number(r.standard), fused: Number(r.fused), change: Number(r.change), noise: !!r.noise })),
      };
      writeFileSync(join(dir, 'meta.json'), JSON.stringify(meta));
      return { id };
    } catch (e) {
      rmSync(dir, { recursive: true, force: true });
      return { error: String((e as Error).message) };
    }
  }

  reject(id: string) {
    if (!Fusions.meta(this.dataDir, id) || Fusions.selected(this.dataDir) === id) return;
    // Its node_modules is a link to this installation's packages: unlink it first, never follow it.
    rmSync(join(Fusions.folder(this.dataDir, id), 'node_modules'), { force: true });
    rmSync(Fusions.folder(this.dataDir, id), { recursive: true, force: true });
  }

  /** The GM chose it: from the next start (whoever opens the table restarts it now) the table runs on it. */
  approve(id: string, standard: string | undefined, extDir: string): { ok: true } | { error: string } {
    const why = Fusions.stale(this.dataDir, id, standard, extDir);
    if (why) { if (Fusions.meta(this.dataDir, id)) Fusions.update(this.dataDir, id, { status: 'failed', reason: why }); return { error: why }; }
    Fusions.update(this.dataDir, id, { status: 'approved', reason: undefined });
    Fusions.select(this.dataDir, id);
    return { ok: true };
  }
}

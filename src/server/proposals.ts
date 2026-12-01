// Extensions an agent proposes for the live table. The server runs the proposal's scenarios
// itself, on fake tables holding what is installed now plus the proposal, and keeps the result
// for the GM. Nothing reaches the live table until the GM approves; approved extensions are
// kept in data/extensions/ so they stay installed after a restart.
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Table } from '../core/table.ts';
import type { ExtensionSource } from '../core/types.ts';
import { validName } from '../core/validate.ts';
import { writeAtomic } from '../core/store.ts';
import type { ScenarioResult } from '../agent/scenarios.ts';
import { Worker } from 'node:worker_threads';

export interface ProposalExt { name: string; version: string; replaces?: string }
/** base: the live table's extensions the scenarios ran with; if they change, the results are stale. */
export interface Proposal { id: string; at: number; exts: ProposalExt[]; results: ScenarioResult[]; base: string }

/** What the command line sends: bundled extensions and each one's bundled scenarios. */
export interface ProposalBody { sources: ExtensionSource[]; scenarios: { ext: string; code: string }[] }

export class Proposals {
  private pending = new Map<string, { p: Proposal; body: ProposalBody }>();
  private dir: string;
  onChange?: () => void;

  constructor(dataDir: string, private table: Table, private deadlineMs?: number) { this.dir = join(dataDir, 'extensions'); }

  list(): Proposal[] { return [...this.pending.values()].map(x => x.p); }

  async create(body: unknown): Promise<Proposal | { error: string }> {
    const b = body as ProposalBody;
    if (!b || !Array.isArray(b.sources) || !b.sources.length || b.sources.length > 20 || !Array.isArray(b.scenarios)) return { error: 'bad proposal' };
    for (const s of b.sources) {
      const m = s?.manifest;
      if (!m || !validName(m.name) || typeof m.version !== 'string' || (s.rules !== undefined && typeof s.rules !== 'string') || (s.ui !== undefined && typeof s.ui !== 'string'))
        return { error: 'every extension needs a manifest with a valid name and version' };
    }
    const names = new Set(b.sources.map(s => s.manifest.name));
    if (names.size !== b.sources.length) return { error: 'two extensions with the same name' };
    for (const s of b.scenarios) if (!names.has(s?.ext) || typeof s.code !== 'string') return { error: 'scenarios for an extension not in the proposal' };
    const missing = [...names].filter(n => !b.scenarios.some(s => s.ext === n));
    if (missing.length) return { error: 'no scenarios for: ' + missing.join(', ') };
    const results = await this.run(b);
    if ('error' in results) return results;
    const now = new Map(this.table.sources().map(s => [s.manifest.name, s.manifest.version]));
    const p: Proposal = {
      id: randomUUID(), at: Date.now(), results, base: this.base(),
      exts: b.sources.map(s => ({ name: s.manifest.name, version: s.manifest.version, ...(now.has(s.manifest.name) ? { replaces: now.get(s.manifest.name) } : {}) })),
    };
    this.pending.set(p.id, { p, body: b });
    this.onChange?.();
    return p;
  }

  /** Install a proposal on the live table, and keep it for restarts. */
  async approve(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
    const x = this.pending.get(id);
    if (!x) return { ok: false, error: 'Bu öneri artık yok' };
    if (x.p.base !== this.base()) {
      // Something else was installed since: what the GM read no longer describes this install.
      const results = await this.run(x.body);
      if ('error' in results) return { ok: false, error: results.error };
      x.p.results = results; x.p.base = this.base();
      this.onChange?.();
      return { ok: false, error: 'Masadaki eklentiler değişti; senaryolar yeniden denendi. Sonuçlara tekrar bakıp yeniden onayla.' };
    }
    // All files first: a failed write leaves nothing half-installed, and the proposal stays.
    try {
      mkdirSync(this.dir, { recursive: true });
      for (const s of x.body.sources) writeAtomic(join(this.dir, s.manifest.name + '.json'), JSON.stringify(s));
    } catch (e) { return { ok: false, error: 'Kaydedilemedi: ' + (e as Error).message }; }
    this.pending.delete(id);
    for (const s of x.body.sources) await this.table.install(s);
    this.onChange?.();
    return { ok: true };
  }

  /** The scenarios, in a worker thread with what is installed now plus the proposal. */
  private run(b: ProposalBody): Promise<ScenarioResult[] | { error: string }> {
    const installed = new Map(this.table.sources().map(s => [s.manifest.name, s]));
    for (const s of b.sources) installed.set(s.manifest.name, s);
    const ms = this.deadlineMs ?? Math.min(120_000, 15_000 + b.scenarios.length * 20_000);
    return new Promise(res => {
      const w = new Worker(new URL('../agent/worker.js', import.meta.url), { workerData: { sources: [...installed.values()], scenarios: b.scenarios } });
      const timer = setTimeout(() => { w.terminate(); res({ error: `senaryolar ${ms / 1000} saniyede bitmedi` }); }, ms);
      w.once('message', m => { clearTimeout(timer); w.terminate(); res(m.error ? { error: m.error } : m.results); });
      w.once('error', e => { clearTimeout(timer); res({ error: String(e?.message ?? e) }); });
      w.once('exit', () => { clearTimeout(timer); res({ error: 'senaryolar yarıda kesildi' }); });
    });
  }

  private base() { return JSON.stringify(this.table.state.installed); }

  reject(id: string) { if (this.pending.delete(id)) this.onChange?.(); }

  /** Extensions the GM approved earlier. */
  static installed(dataDir: string): ({ ok: true; source: ExtensionSource } | { ok: false; folder: string; error: string })[] {
    const dir = join(dataDir, 'extensions');
    if (!existsSync(dir)) return [];
    return readdirSync(dir).filter(f => f.endsWith('.json')).map(f => {
      try {
        const source = JSON.parse(readFileSync(join(dir, f), 'utf8')) as ExtensionSource;
        if (!source || typeof source !== 'object' || !validName(source.manifest?.name)) throw new Error('not an extension');
        return { ok: true as const, source };
      }
      catch (e) { return { ok: false as const, folder: f.slice(0, -5), error: 'okunamadı: ' + (e as Error).message }; }
    });
  }
}

// Extensions an agent proposes for the live table. The server runs the proposal's scenarios
// itself, on fake tables holding what is installed now plus the proposal, and keeps the result
// for the GM. Nothing reaches the live table until the GM approves; approved extensions are
// kept in data/extensions/ so they stay installed after a restart.
//
// Every approval leaves a checkpoint (data/checkpoints.json): where the log was, and the files in
// data/extensions/ it overwrote. Rolling back to one returns the whole table to that moment.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Table } from '../core/table.ts';
import type { ExtensionSource } from '../core/types.ts';
import { validName } from '../core/validate.ts';
import { writeAtomic, type Store } from '../core/store.ts';
import { dependents, newExtensionProblems, type ScenarioResult } from '../agent/scenarios.ts';
import { Worker } from 'node:worker_threads';

export interface ProposalExt { name: string; version: string; replaces?: string }
/** base: the live table's extensions the scenarios ran with; if they change, the results are stale. */
export interface Proposal { id: string; at: number; exts: ProposalExt[]; results: ScenarioResult[]; base: string }

/** previous: each overwritten file's old content (null: there was none). */
/** A rollback in progress: back to seq, keep the first `keep` checkpoints, these file contents. */
interface Marker { seq: number; keep: number; files: Record<string, string | null> }
interface Checkpoint { id: string; seq: number; at: number; exts: ProposalExt[]; previous: Record<string, string | null> }
/** What the GM is shown: an install they can undo. */
export interface Install { id: string; at: number; exts: ProposalExt[] }
/** What a rollback would undo. */
export interface Loss { id: string; at: number; total: number; byExt: Record<string, number>; installs: ProposalExt[] }

export type Found = { ok: true; source: ExtensionSource } | { ok: false; folder: string; error: string };

/** What the command line sends: bundled extensions and each one's bundled scenarios. */
export interface ProposalBody { sources: ExtensionSource[]; scenarios: { ext: string; code: string }[] }

const withScenarios = (s: ExtensionSource, b: ProposalBody): ExtensionSource => ({ ...s, scenarios: b.scenarios.find(x => x.ext === s.manifest.name)?.code ?? s.scenarios });

export class Proposals {
  private pending = new Map<string, { p: Proposal; body: ProposalBody }>();
  private dir: string;
  private cpPath: string;
  private checkpoints: Checkpoint[];
  onChange?: () => void;

  /** extensions(): what should be installed according to the files now (built-ins, then approved ones). */
  constructor(private dataDir: string, private table: Table, private extensions: () => Promise<Found[]>, private deadlineMs?: number) {
    this.dir = join(dataDir, 'extensions');
    this.cpPath = join(dataDir, 'checkpoints.json');
    this.checkpoints = existsSync(this.cpPath) ? JSON.parse(readFileSync(this.cpPath, 'utf8')) : [];
  }

  installs(): Install[] { return this.checkpoints.map(({ id, at, exts }) => ({ id, at, exts })); }

  /** What rolling back to this checkpoint would undo. */
  loss(id: string): Loss | undefined {
    const i = this.checkpoints.findIndex(c => c.id === id);
    if (i < 0) return undefined;
    const byExt: Record<string, number> = {};
    let total = 0;
    for (const e of this.table.after(this.checkpoints[i].seq)) if (e.kind === 'ops') { byExt[e.ext] = (byExt[e.ext] ?? 0) + 1; total++; }
    return { id, at: this.checkpoints[i].at, total, byExt, installs: this.checkpoints.slice(i).flatMap(c => c.exts) };
  }

  /**
   * Return the table to just before this install; later installs are undone too. seen: how many
   * actions the GM was told would be lost; if more happened since, nothing is done.
   *
   * Crash-safe: a marker (data/rollback.json) is written first, and every step after it can be
   * repeated, so a rollback cut short is finished by recover() when the server starts again.
   */
  async rollback(id: string, seen?: number): Promise<{ ok: true } | { ok: false; error: string; loss?: Loss }> {
    const i = this.checkpoints.findIndex(c => c.id === id);
    if (i < 0) return { ok: false, error: 'Bu kurulum artık geri alınamaz' };
    const loss = this.loss(id)!;
    if (seen !== undefined && loss.total > seen) return { ok: false, error: 'Bu arada masada yeni işlemler oldu.', loss };
    // Each file goes back to how it was before the earliest of the undone installs that touched it.
    const files: Record<string, string | null> = {};
    for (const c of this.checkpoints.slice(i).reverse()) Object.assign(files, c.previous);
    // Keep aside what is being undone: the extensions' files and the checkpoints (the log tail is kept by the store).
    const current = Object.fromEntries(Object.keys(files).map(n => { const f = join(this.dir, n + '.json'); return [n, existsSync(f) ? readFileSync(f, 'utf8') : null]; }));
    const undone = join(this.dataDir, 'undone');
    mkdirSync(undone, { recursive: true });
    writeAtomic(join(undone, `${new Date().toISOString().replace(/[:.]/g, '-')}-extensions.json`), JSON.stringify({ files: current, checkpoints: this.checkpoints.slice(i) }));
    const marker: Marker = { seq: this.checkpoints[i].seq, keep: i, files };
    writeAtomic(join(this.dataDir, 'rollback.json'), JSON.stringify(marker));
    Proposals.restore(this.dataDir, marker);
    this.checkpoints = this.checkpoints.slice(0, i);
    const found = await this.extensions();
    await this.table.rollback(marker.seq, found.flatMap(r => r.ok ? [r.source] : []), found.flatMap(r => r.ok ? [] : [{ name: r.folder, reason: r.error }]));
    rmSync(join(this.dataDir, 'rollback.json'), { force: true });
    this.onChange?.();
    return { ok: true };
  }

  /** The file part of a rollback; repeatable. */
  private static restore(dataDir: string, m: Marker) {
    const dir = join(dataDir, 'extensions'), cp = join(dataDir, 'checkpoints.json');
    mkdirSync(dir, { recursive: true });
    for (const [name, old] of Object.entries(m.files)) { const f = join(dir, name + '.json'); if (old === null) rmSync(f, { force: true }); else writeAtomic(f, old); }
    if (existsSync(cp)) writeAtomic(cp, JSON.stringify((JSON.parse(readFileSync(cp, 'utf8')) as Checkpoint[]).slice(0, m.keep)));
  }

  /** Before the table loads: finish a rollback the server did not get to finish. */
  static recover(dataDir: string, store: Store) {
    const f = join(dataDir, 'rollback.json');
    if (!existsSync(f)) return;
    const m = JSON.parse(readFileSync(f, 'utf8')) as Marker;
    Proposals.restore(dataDir, m);
    store.truncate(m.seq);
    rmSync(f);
  }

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
    const after = new Map(this.table.sources().map(s => [s.manifest.name, s]));
    for (const s of b.sources) after.set(s.manifest.name, s);
    const problems = newExtensionProblems(b.sources, [...after.values()]);
    if (problems.length) return { error: problems.join('; ') };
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
      // Something else was installed since: rerun. If every scenario still holds, what the GM approved
      // still holds, so it goes in (several proposals approved one after another need no second click).
      // If one now fails, the GM must look again.
      const results = await this.run(x.body);
      if ('error' in results) return { ok: false, error: results.error };
      x.p.results = results; x.p.base = this.base();
      if (results.some(r => !r.ok)) {
        this.onChange?.();
        return { ok: false, error: 'Masadaki eklentiler değişti ve bu önerinin bir senaryosu artık tutmuyor. Sonuçlara tekrar bakıp karar ver.' };
      }
    }
    // The checkpoint first, then all files: a failed write leaves nothing half-installed, and the proposal stays.
    const seq = await this.table.mark();
    const previous: Record<string, string | null> = {};
    try {
      mkdirSync(this.dir, { recursive: true });
      for (const s of x.body.sources) { const f = join(this.dir, s.manifest.name + '.json'); previous[s.manifest.name] = existsSync(f) ? readFileSync(f, 'utf8') : null; }
      writeAtomic(this.cpPath, JSON.stringify([...this.checkpoints, { id: x.p.id, seq, at: Date.now(), exts: x.p.exts, previous }]));
      // Its scenarios are kept with it, so a later replacement of something it needs reruns them.
      for (const s of x.body.sources) writeAtomic(join(this.dir, s.manifest.name + '.json'), JSON.stringify(withScenarios(s, x.body)));
    } catch (e) {
      // Put back whatever was written, so the files and the checkpoints match the table again.
      try { Proposals.restore(this.dataDir, { seq, keep: this.checkpoints.length, files: previous }); } catch {}
      return { ok: false, error: 'Kaydedilemedi: ' + (e as Error).message };
    }
    this.checkpoints = JSON.parse(readFileSync(this.cpPath, 'utf8'));
    this.pending.delete(id);
    // What the others need goes in first, so the GM is not told about a dependency the next install brings.
    const order = [...x.body.sources].sort((a, b) => Number((a.manifest.needs ?? []).includes(b.manifest.name)) - Number((b.manifest.needs ?? []).includes(a.manifest.name)));
    for (const s of order) await this.table.install(withScenarios(s, x.body));
    this.onChange?.();
    return { ok: true };
  }

  /**
   * The scenarios, in a worker thread with what is installed now plus the proposal; also those of
   * installed extensions that need something the proposal replaces.
   */
  private run(b: ProposalBody): Promise<ScenarioResult[] | { error: string }> {
    const live = this.table.sources();
    const installed = new Map(live.map(s => [s.manifest.name, s]));
    for (const s of b.sources) installed.set(s.manifest.name, s);
    const scenarios = [...b.scenarios, ...dependents(live, new Set(b.sources.map(s => s.manifest.name)))];
    const ms = this.deadlineMs ?? Math.min(120_000, 15_000 + scenarios.length * 20_000);
    // The fake tables' folders go under one folder of this run, removed once the worker has ended,
    // however it ended (a scenario that never returns gets the worker terminated).
    const tmp = mkdtempSync(join(tmpdir(), 'theseus-run-'));
    return new Promise(res => {
      let w: Worker;
      try { w = new Worker(new URL('../agent/worker.js', import.meta.url), { workerData: { sources: [...installed.values()], scenarios }, env: { ...process.env, THESEUS_TMP: tmp } }); }
      catch (e) { rmSync(tmp, { recursive: true, force: true }); return res({ error: String((e as Error)?.message ?? e) }); }
      const timer = setTimeout(() => { w.terminate(); res({ error: `senaryolar ${ms / 1000} saniyede bitmedi` }); }, ms);
      w.once('message', m => { clearTimeout(timer); w.terminate(); res(m.error ? { error: m.error } : m.results); });
      w.once('error', e => { clearTimeout(timer); res({ error: String(e?.message ?? e) }); });
      w.once('exit', () => { clearTimeout(timer); rmSync(tmp, { recursive: true, force: true }); res({ error: 'senaryolar yarıda kesildi' }); });
    });
  }

  private base() { return JSON.stringify(this.table.state.installed); }

  reject(id: string) { if (this.pending.delete(id)) this.onChange?.(); }

  /** Extensions the GM approved earlier. */
  static installed(dataDir: string): Found[] {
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

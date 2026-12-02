// Runs extensions' scenarios on fresh fake tables and reports, for each, whether it held and
// what it changed in the table's state. The same report is what the GM reads before approving.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';
import { MemoryTable, type FakeTable, type Scenario } from './fake.ts';
import { API, type ExtensionSource, type Visibility } from '../core/types.ts';
import { manifestProblem } from '../core/validate.ts';

export interface Change { ext: string; coll: string; id: string; before?: unknown; after?: unknown; visibleTo?: Visibility }
/** users: the scenario's player ids → names, to say who can see a change. */
export interface ScenarioResult { ext: string; name: string; ok: boolean; error?: string; changes: Change[]; users: Record<string, string>; ms: number; ui?: UiLook[] }
/** The table a scenario left, as one user's browser shows it (see ui-check.ts). */
export interface UiLook { user: string; errors: string[]; panel: boolean; drew: boolean; shot: string }

const TIMEOUT_MS = 10_000;

/** An extension folder's scenarios.ts, bundled; undefined if the folder has none. */
export async function bundleScenarios(dir: string): Promise<string | undefined> {
  const f = join(dir, 'scenarios.ts');
  if (!existsSync(f)) return undefined;
  const r = await build({ entryPoints: [f], bundle: true, write: false, format: 'esm', platform: 'node', target: 'node22', logLevel: 'silent', sourcemap: 'inline' });
  return r.outputFiles[0].text;
}

export async function loadScenarios(bundled: string): Promise<Scenario[]> {
  const mod = await import('data:text/javascript;base64,' + Buffer.from(bundled).toString('base64'));
  const list = mod.default;
  if (!Array.isArray(list) || !list.every(s => s && typeof s.name === 'string' && typeof s.run === 'function'))
    throw new Error('scenarios.ts must `export default` an array of { name, run(t) }');
  return list;
}

/**
 * Installed extensions that need any of `names` and bring scenarios: when one of `names` is
 * replaced, their scenarios show whether they still work with it.
 */
export function dependents(installed: ExtensionSource[], names: Set<string>): { ext: string; code: string }[] {
  // Also what needs those, and so on: replacing map can break something that needs tokens.
  const hit = new Set(names);
  for (let grew = true; grew;) {
    grew = false;
    for (const s of installed) if (!hit.has(s.manifest.name) && (s.manifest.needs ?? []).some(n => hit.has(n))) { hit.add(s.manifest.name); grew = true; }
  }
  return installed.filter(s => !names.has(s.manifest.name) && hit.has(s.manifest.name) && s.scenarios).map(s => ({ ext: s.manifest.name, code: s.scenarios! }));
}

/** What a new extension (proposal, `ext test`) must get right: its manifest, and every extension it needs present. */
export function newExtensionProblems(tested: ExtensionSource[], all: ExtensionSource[]): string[] {
  const have = new Set(all.map(s => s.manifest.name));
  return tested.flatMap(s => {
    const bad = manifestProblem(s.manifest, API, true);
    if (bad) return [`${s.manifest?.name}: ${bad}`];
    const missing = (s.manifest.needs ?? []).filter(n => !have.has(n));
    return missing.length ? [`${s.manifest.name}: ihtiyaç duyduğu eklenti kurulu değil: ${missing.join(', ')} (onu da yaz ve birlikte öner)`] : [];
  });
}

/** A table a scenario runs on: in memory (MemoryTable), or another build over the network (RemoteTable). */
export interface CheckTable extends FakeTable {
  readonly problems: string[];
  state(): Record<string, any> | Promise<Record<string, any>>;
  finish(): Promise<void>;
  close(): void | Promise<void>;
}

/**
 * Each scenario runs on its own fake table with all of `sources` installed. `after` sees the table
 * the scenario left behind, before it is thrown away (the command line looks at the UI there).
 * `create` makes the tables; by default in memory.
 */
export async function runScenarios<T extends CheckTable = MemoryTable>(sources: ExtensionSource[], scenarios: { ext: string; list: Scenario[] }[],
  after?: (t: T, r: ScenarioResult, i: number) => Promise<void>,
  create: (sources: ExtensionSource[]) => Promise<T> = MemoryTable.create as any): Promise<ScenarioResult[]> {
  const out: ScenarioResult[] = [];
  for (const { ext, list } of scenarios) {
    for (const [i, s] of list.entries()) {
      let t: T;
      try { t = await create(sources); }
      catch (e) { out.push({ ext, name: s.name, ok: false, error: 'masa açılamadı: ' + (e instanceof Error ? e.message : String(e)), changes: [], users: {}, ms: 0 }); continue; }
      const before = await t.state();
      const started = performance.now();
      let error: string | undefined;
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          Promise.resolve().then(() => s.run(t)),
          new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`${TIMEOUT_MS / 1000} saniyede bitmedi`)), TIMEOUT_MS); }),
        ]);
        await t.finish(); // a player's whole view: is any visibility rule slow?
        if (t.problems.length) error = 'eklenti sorunu: ' + t.problems.join('; ');
      } catch (e) {
        error = (e instanceof Error ? e.message : String(e)) + (t.problems.length ? ` (eklenti sorunu: ${t.problems.join('; ')})` : '');
      } finally { clearTimeout(timer); }
      const r: ScenarioResult = { ext, name: s.name, ok: !error, ...(error ? { error } : {}), changes: diff(before, await t.state()), users: t.names(), ms: Math.round(performance.now() - started) };
      out.push(r);
      try { await after?.(t, r, i); } finally { await t.close(); }
    }
  }
  return out;
}

function diff(before: Record<string, any>, after: Record<string, any>): Change[] {
  const out: Change[] = [];
  const keys = (o: any) => Object.keys(o ?? {});
  for (const ext of new Set([...keys(before), ...keys(after)]))
    for (const coll of new Set([...keys(before[ext]), ...keys(after[ext])]))
      for (const id of new Set([...keys(before[ext]?.[coll]), ...keys(after[ext]?.[coll])])) {
        const b = before[ext]?.[coll]?.[id], a = after[ext]?.[coll]?.[id];
        if (JSON.stringify(b) === JSON.stringify(a)) continue;
        out.push({ ext, coll, id, ...(b ? { before: b.data } : {}), ...(a ? { after: a.data, visibleTo: a.visibleTo } : {}) });
      }
  return out;
}

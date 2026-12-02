// Reads extensions from disk. Each folder has manifest.json naming a rules entry (server) and/or
// a ui entry (browser). Both are bundled with esbuild, so they may be TypeScript and may import
// npm packages installed in the extension's folder.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { build } from 'esbuild';
import type { ExtensionSource, Manifest } from '../core/types.ts';

async function bundle(dir: string, f: string | undefined, platform: 'node' | 'browser'): Promise<string | undefined> {
  if (f === undefined) return undefined;
  if (typeof f !== 'string' || f !== basename(f) || f.startsWith('.')) throw new Error(`manifest file must be a plain name inside the extension folder: ${f}`);
  const r = await build({
    entryPoints: [join(dir, f)], bundle: true, write: false, format: 'esm', platform,
    target: platform === 'node' ? 'node22' : 'es2022', logLevel: 'silent', sourcemap: 'inline',
  });
  return r.outputFiles[0].text;
}

/** scenarios.ts, if the folder has one, travels with the extension: the table reruns it when something it needs is replaced. */
export async function readExtension(dir: string): Promise<ExtensionSource> {
  const manifest: Manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const scenarios = existsSync(join(dir, 'scenarios.ts')) ? await bundle(dir, 'scenarios.ts', 'node') : undefined;
  return { manifest, rules: await bundle(dir, manifest.rules, 'node'), ui: await bundle(dir, manifest.ui, 'browser'), ...(scenarios ? { scenarios } : {}) };
}

/** Every extension folder; one that cannot be read comes back as an error instead of stopping the rest. */
export async function readExtensions(root: string): Promise<({ ok: true; source: ExtensionSource } | { ok: false; folder: string; error: string })[]> {
  if (!existsSync(root)) return [];
  const dirs = readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory() && existsSync(join(root, d.name, 'manifest.json')));
  return Promise.all(dirs.map(async d => {
    try { return { ok: true as const, source: await readExtension(join(root, d.name)) }; }
    catch (e) { return { ok: false as const, folder: d.name, error: (e as Error).message.split('\n')[0] }; }
  }));
}

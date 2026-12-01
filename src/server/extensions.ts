// Reads extensions from disk: each folder has manifest.json, and optionally rules.js and ui.html.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { ExtensionSource, Manifest } from '../core/types.ts';

export function readExtension(dir: string): ExtensionSource {
  const manifest: Manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const file = (f?: string) => {
    if (f === undefined) return undefined;
    if (typeof f !== 'string' || f !== basename(f) || f.startsWith('.')) throw new Error(`manifest file must be a plain name inside the extension folder: ${f}`);
    return readFileSync(join(dir, f), 'utf8');
  };
  return { manifest, rules: file(manifest.rules), ui: file(manifest.ui) };
}

/** Every extension folder; one that cannot be read comes back as an error instead of stopping the rest. */
export function readExtensions(root: string): ({ ok: true; source: ExtensionSource } | { ok: false; folder: string; error: string })[] {
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter(d => d.isDirectory() && existsSync(join(root, d.name, 'manifest.json')))
    .map(d => {
      try { return { ok: true as const, source: readExtension(join(root, d.name)) }; }
      catch (e) { return { ok: false as const, folder: d.name, error: (e as Error).message }; }
    });
}

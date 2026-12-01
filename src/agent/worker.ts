// Runs scenarios in a worker thread, for the live server: the worker has its own module cache,
// so extension code loaded here never shares state with the live table's copies, and the server
// can terminate it if a scenario or an extension never returns.
import { parentPort, workerData } from 'node:worker_threads';
import { loadScenarios, runScenarios } from './scenarios.ts';
import type { ExtensionSource } from '../core/types.ts';

const { sources, scenarios } = workerData as { sources: ExtensionSource[]; scenarios: { ext: string; code: string }[] };
try {
  const list = [];
  for (const s of scenarios) list.push({ ext: s.ext, list: await loadScenarios(s.code) });
  parentPort!.postMessage({ results: await runScenarios(sources, list) });
} catch (e) {
  parentPort!.postMessage({ error: e instanceof Error ? e.message : String(e) });
}

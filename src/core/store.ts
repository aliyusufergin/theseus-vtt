// Append-only event log plus periodic snapshots. The log is the source of truth;
// a snapshot only saves replay time. Files: log.jsonl, snapshot.json.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, openSync, fsyncSync, closeSync, statSync, truncateSync } from 'node:fs';
import { join } from 'node:path';
import type { LogEntry, TableState } from './types.ts';
import { applyOps } from './visibility.ts';

export function emptyState(): TableState { return { exts: {}, installed: {} }; }

export function applyEntry(state: TableState, e: LogEntry): void {
  if (e.kind === 'ops') applyOps((state.exts[e.ext] ??= {}), e.ops);
  else if (e.kind === 'install') state.installed[e.ext] = e.v;
}

export function writeAtomic(path: string, text: string | Buffer) {
  const tmp = path + '.tmp';
  writeFileSync(tmp, text);
  const fd = openSync(tmp, 'r'); fsyncSync(fd); closeSync(fd);
  renameSync(tmp, path);
}

export class Store {
  private logPath: string;
  private snapPath: string;
  constructor(private dir: string) {
    mkdirSync(dir, { recursive: true });
    this.logPath = join(dir, 'log.jsonl');
    this.snapPath = join(dir, 'snapshot.json');
  }

  /** Rebuild state from the latest snapshot plus the log entries after it. */
  load(): { state: TableState; seq: number; replayed: number } {
    let state = emptyState(), seq = 0, replayed = 0;
    if (existsSync(this.snapPath)) ({ state, seq } = JSON.parse(readFileSync(this.snapPath, 'utf8')));
    if (existsSync(this.logPath)) {
      const lines = readFileSync(this.logPath, 'utf8').split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (!lines[i]) continue;
        let e: LogEntry;
        try { e = JSON.parse(lines[i]); } catch (err) {
          // Only the last line may be torn (crash mid-write). Anything earlier is corruption.
          if (lines.slice(i + 1).some(Boolean)) throw new Error(`log.jsonl line ${i + 1} is unreadable`);
          this.repairTail(lines.slice(0, i));
          break;
        }
        if (e.seq <= seq) continue;
        if (e.seq !== seq + 1) throw new Error(`log.jsonl: expected seq ${seq + 1}, found ${e.seq}`);
        applyEntry(state, e); seq = e.seq; replayed++;
      }
    }
    return { state, seq, replayed };
  }

  /** The newline goes first, so a write torn anywhere never glues two entries onto one line.
   *  A failed write (e.g. disk full) is cut back off and rethrown: the entry is not committed. */
  append(e: LogEntry) {
    const size = existsSync(this.logPath) ? statSync(this.logPath).size : 0;
    try { appendFileSync(this.logPath, '\n' + JSON.stringify(e)); }
    catch (err) { try { truncateSync(this.logPath, size); } catch {} throw err; }
  }

  snapshot(state: TableState, seq: number) { writeAtomic(this.snapPath, JSON.stringify({ seq, state })); }

  private repairTail(good: string[]) {
    writeAtomic(this.logPath, good.filter(Boolean).map(l => '\n' + l).join(''));
  }
}

/** A log kept in memory only: for tests and the agent's fake table. Starts from a copy of `from`. */
export class MemoryStore {
  entries: LogEntry[] = [];
  constructor(private from: { state: TableState; seq: number } = { state: emptyState(), seq: 0 }) {}
  load() { return structuredClone(this.from); }
  append(e: LogEntry) { this.entries.push(structuredClone(e)); }
  snapshot() {}
}

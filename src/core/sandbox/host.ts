// Owns one extension's worker. A watchdog kills the worker if a call or load overruns,
// because QuickJS's own limits do not catch every pattern (spikes/sandbox/RESULTS.md, section 2).
import { Worker } from 'node:worker_threads';
import type { ExtState, Op, User } from '../types.ts';
import { LIMITS, validateOps, Violation } from '../validate.ts';

export type CallResult =
  | { ok: true; ops: Op[] }
  | { ok: false; error: string; fatal: boolean };

export interface SandboxOptions { deadlineMs: number; watchdogMs: number; workerUrl: URL }

export class Sandbox {
  status: 'starting' | 'running' | 'stopped' = 'starting';
  reason?: string;
  private worker: Worker;
  private pending?: { resolve: (m: any) => void; timer: NodeJS.Timeout };
  onStop?: (reason: string) => void;

  constructor(private src: string, state: ExtState, private opts: SandboxOptions) {
    this.worker = new Worker(opts.workerUrl);
    this.worker.unref(); // never keep the process alive on its own
    this.worker.on('message', m => this.settle(m));
    this.worker.on('error', e => this.stop('worker error: ' + e.message));
    this.worker.on('exit', () => this.stop('worker exited'));
    this.worker.postMessage({ t: 'load', src, state, deadlineMs: opts.deadlineMs });
  }

  /** Resolves once the rules have loaded; a load failure stops the extension. */
  async ready(): Promise<void> {
    const m = await this.request(null);
    if (m.t === 'loaded') this.status = 'running';
    else this.stop('load failed: ' + m.msg);
  }

  async call(name: string, args: unknown, user: User): Promise<CallResult> {
    if (this.status !== 'running') return { ok: false, error: 'extension is stopped: ' + (this.reason ?? ''), fatal: false };
    const m = await this.request({ t: 'call', name, args, user });
    if (m.t === 'crash') { this.stop(m.msg); return { ok: false, error: m.msg, fatal: true }; }
    try {
      if (typeof m.json !== 'string' || m.json.length > LIMITS.resultBytes) throw new Violation('result too large');
      const res = JSON.parse(m.json);
      if (res && typeof res.error === 'string') return { ok: false, error: res.error.slice(0, 500), fatal: false };
      return { ok: true, ops: validateOps(res?.ops) };
    } catch (e) {
      const msg = 'invalid output: ' + (e as Error).message;
      this.stop(msg);
      return { ok: false, error: msg, fatal: true };
    }
  }

  /** Tell the box which of its ops were committed, so its read mirror stays current. */
  applied(ops: Op[]) { if (this.status === 'running') this.worker.postMessage({ t: 'applied', ops }); }

  stop(reason: string) {
    if (this.status === 'stopped') return;
    this.status = 'stopped'; this.reason = reason;
    this.worker.removeAllListeners('exit');
    void this.worker.terminate();
    this.settle({ t: 'crash', msg: reason });
    this.onStop?.(reason);
  }

  private request(msg: unknown): Promise<any> {
    return new Promise(resolve => {
      // The load includes QuickJS start-up, so it gets a longer allowance than a call.
      const ms = msg === null ? this.opts.watchdogMs + 2000 : this.opts.watchdogMs;
      const timer = setTimeout(() => this.stop(`watchdog: no answer within ${ms} ms`), ms);
      this.pending = { resolve, timer };
      if (msg) this.worker.postMessage(msg);
    });
  }

  private settle(m: any) {
    const p = this.pending;
    if (!p) return;
    this.pending = undefined; clearTimeout(p.timer); p.resolve(m);
  }
}

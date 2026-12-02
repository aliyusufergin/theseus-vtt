// The fake table: a real Table in memory, for trying extensions in seconds. Scenarios get one
// fresh fake table each. Extensions run exactly as on the live table; only the log, the clock,
// the dice and ids are replaced so a scenario gives the same result every time.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { Table, type CommandResult } from '../core/table.ts';
import { MemoryStore } from '../core/store.ts';
import { Assets } from '../core/assets.ts';
import type { ExtensionSource, User, Visibility } from '../core/types.ts';

/**
 * One check, written by whoever writes the extension. `name` is a single sentence in the GM's
 * language, "when this happens → that happens", since the GM reads it before approving.
 * `run` throws (or an assertion fails) when the scenario does not hold.
 */
export interface Scenario { name: string; run(t: FakeTable): unknown }

/** Where the fake table's background records live; not an extension. */
export const BACKGROUND = 'arka plan'; // not a valid extension name, so it cannot collide

export class FakeTable {
  readonly gm: User = { id: 'gm', name: 'GM', role: 'gm' };
  /** Problems extensions reported while the scenario ran (a throw, a failed load). Any of them fails the scenario. */
  readonly problems: string[] = [];
  private players = new Map<string, User>();
  private rolls: number[] = [];
  private seed = 1;
  private clock = Date.UTC(2026, 0, 1);
  private ids = 0;
  // THESEUS_TMP: a folder the caller removes afterwards (the server, for a worker it may have to kill).
  readonly dir = mkdtempSync(join(process.env.THESEUS_TMP ?? tmpdir(), 'theseus-fake-'));
  private assets = new Assets(this.dir);
  readonly table: Table;
  private static made = 0;

  private constructor() {
    this.table = new Table(new MemoryStore(), {
      assets: this.assets,
      random: sides => this.rolls.length ? this.rolls.shift()! : 1 + Math.floor(this.next() * Math.floor(sides)),
      now: () => this.clock,
      newId: () => `id-${++this.ids}`,
      slowAfter: 1, // an agent's quiet machine: once is enough
    });
    this.table.onStatus = s => { if (s.status !== 'running') this.problems.push(`${s.name}: ${s.reason}`); };
  }

  /** A fake table with these extensions installed, in this order. */
  static async create(sources: ExtensionSource[]): Promise<FakeTable> {
    const t = new FakeTable();
    // A unique module URL per fake table: module-level variables in an extension are not shared
    // between scenarios (or with anything else that loaded the same code).
    const n = ++FakeTable.made;
    const report = t.table.onStatus;
    t.table.onStatus = undefined; // while installing, an extension may briefly lack one installed after it
    for (const s of sources) await t.table.install(s.rules === undefined ? s : { ...s, rules: `${s.rules}\n//# fake-${n}` });
    t.table.onStatus = report;
    // A table in use holds a few hundred records: rolls, messages, things on the map. Every scenario
    // runs among them, so a visibility rule that is slow per record shows up (as a "slow" problem).
    t.table.state.exts[BACKGROUND] = { kayit: Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`b${i}`, {
      visibleTo: 'all' as const, data: i % 2 ? { x: (i * 37) % 4000, y: (i * 91) % 4000, w: 50, h: 50, not: 'arka plan' } : { not: 'arka plan', n: i } }])) };
    // A missing dependency is checked for the extensions being tried (newExtensionProblems), not for every one installed.
    for (const s of t.table.statuses()) if (s.status === 'stopped') t.problems.push(`${s.name}: ${s.reason}`);
    return t;
  }

  /** A player, created on first use. Ids are p-1, p-2, … in order of first use. */
  player(name: string): User {
    let u = this.players.get(name);
    if (!u) this.players.set(name, u = { id: `p-${this.players.size + 1}`, name, role: 'player' });
    return u;
  }

  /** Player ids → names. */
  names(): Record<string, string> { return Object.fromEntries([...this.players.values()].map(u => [u.id, u.name])); }

  /** Run a command as this user. Resolves to { ok: true } or { ok: false, error }. */
  cmd(user: User, ext: string, name: string, args?: unknown): Promise<CommandResult> {
    return this.table.command(user, ext, name, args ?? null);
  }

  /** Run a command that must succeed. */
  async ok(user: User, ext: string, name: string, args?: unknown): Promise<void> {
    const r = await this.cmd(user, ext, name, args);
    if (!r.ok) throw new Error(`${ext}.${name} (${user.name}) başarısız: ${r.error}`);
  }

  /** Run a command that must be refused; returns the error the user would see. */
  async fails(user: User, ext: string, name: string, args?: unknown): Promise<string> {
    const r = await this.cmd(user, ext, name, args);
    if (r.ok) throw new Error(`${ext}.${name} (${user.name}) reddedilmeliydi ama başarılı oldu`);
    return r.error;
  }

  /** Everything this user's browser would hold: ext → collection → id → data. */
  view(user: User): Record<string, Record<string, Record<string, any>>> { const { [BACKGROUND]: _, ...v } = this.table.projection(user); return structuredClone(v); }

  /** Would this record reach this user's browser? */
  sees(user: User, ext: string, coll: string, id: string): boolean {
    return id in (this.table.projection(user)[ext]?.[coll] ?? {});
  }

  /** A record's data as the server holds it (hidden or not). */
  get(ext: string, coll: string, id: string): any {
    return structuredClone(this.table.state.exts[ext]?.[coll]?.[id]?.data);
  }

  /** All records of a collection as the server holds them, in insertion order. */
  list(ext: string, coll: string): { id: string; data: any; visibleTo: Visibility }[] {
    return Object.entries(this.table.state.exts[ext]?.[coll] ?? {}).map(([id, r]) => ({ id, data: structuredClone(r.data), visibleTo: r.visibleTo }));
  }

  /** The next ctx.random() calls return these, in order (then seeded random again). */
  dice(...results: number[]): void { this.rolls.push(...results); }

  /** Move the clock ctx.now() reads forward. */
  wait(ms: number): void { this.clock += ms; }

  /** Store an image (PNG, JPEG, WebP or GIF) as the GM would upload it; returns its hash. */
  upload(image: Buffer): string {
    const r = this.assets.put(image);
    if ('error' in r) throw new Error(r.error);
    return r.hash;
  }

  /** Upload a plain one-colour PNG of this size, e.g. as a map; returns its hash. */
  async image(width: number, height: number, color = '#556b2f'): Promise<string> {
    return this.upload(await sharp({ create: { width, height, channels: 3, background: color } }).png().toBuffer());
  }

  close(): void { rmSync(this.dir, { recursive: true, force: true }); }

  private next() { // mulberry32
    let x = (this.seed = (this.seed + 0x6d2b79f5) | 0);
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  }
}

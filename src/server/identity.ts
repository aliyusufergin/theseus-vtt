// Who is at the table. No accounts: the GM holds a secret link, players join with a
// shared link and get a personal token their browser keeps. Stored in table.json.
import { existsSync, readFileSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { User } from '../core/types.ts';
import { writeAtomic } from '../core/store.ts';

interface Meta { gmKey: string; joinKey: string; players: { id: string; name: string; token: string }[] }

export const key = () => randomBytes(18).toString('base64url');

export class Identity {
  private meta: Meta;
  private path: string;
  readonly gm: User = { id: 'gm', name: 'GM', role: 'gm' };

  /** sequential: player ids p-1, p-2, … as on the fake table (a server started for checks). */
  constructor(dir: string, private opts: { sequential?: boolean } = {}) {
    this.path = join(dir, 'table.json');
    this.meta = existsSync(this.path) ? JSON.parse(readFileSync(this.path, 'utf8')) : { gmKey: key(), joinKey: key(), players: [] };
    this.save();
  }

  get gmKey() { return this.meta.gmKey; }
  get joinKey() { return this.meta.joinKey; }

  users(): User[] { return [this.gm, ...this.meta.players.map(p => ({ id: p.id, name: p.name, role: 'player' as const }))]; }

  byGmKey(k: unknown): User | undefined { return typeof k === 'string' && k === this.meta.gmKey ? this.gm : undefined; }

  byToken(t: unknown): User | undefined {
    const p = typeof t === 'string' ? this.meta.players.find(p => p.token === t) : undefined;
    return p && { id: p.id, name: p.name, role: 'player' };
  }

  /**
   * Join with the player link. A name that already exists and is not online gets that identity back
   * (a new tunnel address means a new browser origin, so the old token is gone). Trust among friends.
   */
  join(joinKey: unknown, name: unknown, online: Set<string> = new Set()): { user: User; token: string } | { error: string } | undefined {
    if (joinKey !== this.meta.joinKey || typeof name !== 'string') return undefined;
    const clean = name.trim().replace(/\s+/g, ' ').slice(0, 40);
    if (!clean) return { error: 'Bir ad gir' };
    if (clean.toLocaleLowerCase('tr') === 'gm') return { error: 'Bu ad kullanılamaz' };
    const same = this.meta.players.find(p => p.name.toLocaleLowerCase('tr') === clean.toLocaleLowerCase('tr'));
    if (same) {
      if (online.has(same.id)) return { error: 'Bu adla biri zaten masada' };
      return { user: { id: same.id, name: same.name, role: 'player' }, token: same.token };
    }
    if (this.meta.players.length >= 50) return { error: 'Masa dolu' };
    const p = { id: this.opts.sequential ? `p-${this.meta.players.length + 1}` : 'p-' + randomUUID().slice(0, 8), name: clean, token: key() };
    this.meta.players.push(p); this.save();
    return { user: { id: p.id, name: p.name, role: 'player' }, token: p.token };
  }

  private save() { writeAtomic(this.path, JSON.stringify(this.meta, null, 2)); }
}

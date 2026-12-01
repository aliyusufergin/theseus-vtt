// Visibility projection: the only place that decides what a user may receive.
import type { ClientOp, ExtState, Op, Projection, TableState, User, Visibility } from './types.ts';

export function canSee(user: User, vis: Visibility): boolean {
  return user.role === 'gm' || vis === 'all' || vis.includes(user.id);
}

export function project(user: User, state: TableState): Projection {
  const out: Projection = {};
  for (const [ext, colls] of Object.entries(state.exts)) {
    // Empty collections are left out: their mere presence would say that hidden records exist.
    for (const [coll, recs] of Object.entries(colls)) {
      for (const [id, rec] of Object.entries(recs)) if (canSee(user, rec.visibleTo)) ((out[ext] ??= {})[coll] ??= {})[id] = rec.data;
    }
  }
  return out;
}

/** Filter committed ops for one user. `before` is the extension's state before the ops were applied. */
export function projectOps(user: User, ext: string, ops: Op[], before: ExtState): ClientOp[] {
  const out: ClientOp[] = [];
  const seen = new Map<string, boolean>(); // coll/id -> visible to user after the previous op in this batch
  for (const op of ops) {
    const key = op.coll + '/' + op.id;
    const prev = before[op.coll]?.[op.id];
    const wasVisible = seen.has(key) ? seen.get(key)! : !!prev && canSee(user, prev.visibleTo);
    if (op.op === 'put' && canSee(user, op.visibleTo)) {
      out.push({ op: 'put', ext, coll: op.coll, id: op.id, data: op.data });
      seen.set(key, true);
    } else {
      if (wasVisible) out.push({ op: 'del', ext, coll: op.coll, id: op.id });
      seen.set(key, false);
    }
  }
  return out;
}

export function applyOps(state: ExtState, ops: Op[]): void {
  for (const op of ops) {
    if (op.op === 'put') (state[op.coll] ??= {})[op.id] = { data: op.data, visibleTo: op.visibleTo };
    else if (state[op.coll]) {
      delete state[op.coll][op.id];
      if (Object.keys(state[op.coll]).length === 0) delete state[op.coll];
    }
  }
}

// Visibility basics. The full rule (including extensions' `see` rules) is Table.visible().
import type { ExtState, Op, User, Visibility } from './types.ts';

export function canSee(user: User, vis: Visibility): boolean {
  return user.role === 'gm' || vis === 'all' || vis.includes(user.id);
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

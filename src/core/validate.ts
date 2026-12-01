// Validation of what an extension writes. Not a security boundary: it keeps the log and
// the visibility projection well-formed when an extension has a bug.
import type { Op, Visibility } from './types.ts';

export const LIMITS = { opsPerCall: 5000, opBytes: 64 * 1024 };
const NAME = /^[A-Za-z0-9_-]{1,64}$/;

export class Violation extends Error {}

function vis(v: unknown): Visibility {
  if (v === 'all') return 'all';
  if (Array.isArray(v) && v.length <= 100 && v.every(validName)) return [...v];
  throw new Violation('invalid visibleTo');
}

export function validateOps(raw: unknown): Op[] {
  if (!Array.isArray(raw)) throw new Violation('ops is not an array');
  if (raw.length > LIMITS.opsPerCall) throw new Violation(`more than ${LIMITS.opsPerCall} ops in one call`);
  return raw.map((o: any) => {
    if (!o || typeof o !== 'object') throw new Violation('op is not an object');
    const keys = Object.keys(o).sort().join(',');
    if (!validName(o.coll)) throw new Violation('invalid collection name');
    if (!validName(o.id)) throw new Violation('invalid record id');
    if (o.op === 'del') {
      if (keys !== 'coll,id,op') throw new Violation('unexpected fields in del op: ' + keys);
      return { op: 'del', coll: o.coll, id: o.id };
    }
    if (o.op === 'put') {
      if (keys !== 'coll,data,id,op,visibleTo') throw new Violation('unexpected fields in put op: ' + keys);
      const json = JSON.stringify(o.data);
      if (json === undefined) throw new Violation('data is not JSON');
      if (json.length > LIMITS.opBytes) throw new Violation('record larger than 64 KB');
      return { op: 'put', coll: o.coll, id: o.id, data: JSON.parse(json), visibleTo: vis(o.visibleTo) };
    }
    throw new Violation('unknown op: ' + String(o.op));
  });
}

/** Also refuses '__proto__', 'constructor' etc., which would otherwise write to Object.prototype. */
export function validName(s: unknown): s is string { return typeof s === 'string' && NAME.test(s) && !(s in Object.prototype); }

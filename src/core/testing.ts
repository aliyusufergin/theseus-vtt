// What makes a table repeatable for checks: dice, clock and ids under control, and the few hundred
// background records a table in use holds. Used by the fake table and by a server started with --test.
import type { TableOptions } from './table.ts';
import type { Rec } from './types.ts';

/** Where the background records live; not an extension (not a valid extension name, so it cannot collide). */
export const BACKGROUND = 'arka plan';

/** A table in use: rolls, messages, things on the map. Every check runs among them, so a visibility rule that is slow per record shows. */
export function backgroundRecords(): Record<string, Record<string, Rec>> {
  return { kayit: Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`b${i}`, {
    visibleTo: 'all' as const, data: i % 2 ? { x: (i * 37) % 4000, y: (i * 91) % 4000, w: 50, h: 50, not: 'arka plan' } : { not: 'arka plan', n: i } }])) };
}

/** Dice, clock and ids a check controls: the same steps give the same table every time. */
export class Controlled {
  private rolls: number[] = [];
  private seed = 1;
  private clock = Date.UTC(2026, 0, 1);
  private ids = 0;

  /** Table options using this control; slowAfter 1, since a check runs on a quiet machine. */
  options(): Pick<TableOptions, 'random' | 'now' | 'newId' | 'slowAfter'> {
    return {
      random: sides => this.rolls.length ? this.rolls.shift()! : 1 + Math.floor(this.next() * Math.floor(sides)),
      now: () => this.clock,
      newId: () => `id-${++this.ids}`,
      slowAfter: 1,
    };
  }

  /** The next random() calls return these, in order (then seeded random again). */
  dice(...results: number[]) { this.rolls.push(...results); }
  /** Move the clock forward. */
  wait(ms: number) { this.clock += ms; }

  private next() { // mulberry32
    let x = (this.seed = (this.seed + 0x6d2b79f5) | 0);
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  }
}

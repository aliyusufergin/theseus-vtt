// Character sheets: one card per player, made of fields the player (or the GM) adds freely:
// a number, a short text or a long text. Tied to no game system. The GM may keep a template
// (a list of fields) that new cards start with. A player receives only their own card; the GM all.
// A number field has a roll button: 1dN + the number.
//   sheets/<player id>  { owner, name, fields: Field[] }   the owner only (and the GM)
//   template/main       { fields: TemplateField[] }        GM only
//   rolls/<id>          Roll                               everyone, or the roller only when hidden
import type { Ctx } from '../../src/core/table.ts';

export type FieldType = 'number' | 'text' | 'long';
export interface TemplateField { label: string; type: FieldType }
export interface Field extends TemplateField { id: string; value: number | string }
export interface Sheet { owner: string; name: string; fields: Field[] }
export interface Roll { by: string; sheet: string; label: string; die: number; roll: number; mod: number; total: number; hidden: boolean; n: number; at: number }

export const TYPES: Record<FieldType, string> = { number: 'Sayı', text: 'Yazı', long: 'Uzun metin' };
/** The template while the GM has not set one: system-neutral, and every field can be removed. */
export const DEFAULT_TEMPLATE: TemplateField[] = [
  { label: 'Ad', type: 'text' },
  { label: 'Can', type: 'number' },
  { label: 'Notlar', type: 'long' },
];
export const DICE = [4, 6, 8, 10, 12, 20, 100];
const MAX_FIELDS = 60, MAX_LABEL = 40, MAX_TEXT = 200, MAX_LONG = 5000, MAX_SHEET = 60_000, KEEP_ROLLS = 30;

const NOT_YOURS = 'Sadece kendi kartını değiştirebilirsin';

const blank = (type: FieldType) => (type === 'number' ? 0 : '');
const label = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL);
const type = (v: unknown): FieldType | null => (v === 'number' || v === 'text' || v === 'long' ? v : null);

export function template(ctx: { get(c: string, id: string): unknown }): TemplateField[] {
  return (ctx.get('template', 'main') as { fields: TemplateField[] } | undefined)?.fields ?? DEFAULT_TEMPLATE;
}

/**
 * The card this user may change: a player only their own (the same answer whether or not
 * another one exists), the GM any card.
 */
function sheetFor(ctx: Ctx, id: unknown): { id: string; sheet: Sheet } | { error: string } {
  const sid = id === undefined || id === null || id === '' ? ctx.user.id : String(id);
  if (ctx.user.role !== 'gm' && sid !== ctx.user.id) return { error: NOT_YOURS };
  const sheet = ctx.get('sheets', sid) as Sheet | undefined;
  if (!sheet) return { error: ctx.user.role === 'gm' ? 'Böyle bir kart yok' : 'Önce kartını oluştur' };
  return { id: sid, sheet };
}

function save(ctx: Ctx, id: string, sheet: Sheet) {
  if (JSON.stringify(sheet).length > MAX_SHEET) return { error: 'Kart çok büyüdü; bazı uzun metinleri kısalt' };
  ctx.put('sheets', id, sheet, { visibleTo: [sheet.owner] });
}

function fieldOf(sheet: Sheet, id: unknown) {
  const i = sheet.fields.findIndex(f => f.id === String(id ?? ''));
  return i < 0 ? null : i;
}

/** A value checked against the field's type; null when it does not fit. */
function value(t: FieldType, v: unknown): number | string | { error: string } {
  if (t === 'number') {
    const s = typeof v === 'string' ? v.trim().replace(',', '.') : v;
    if (s === '' || s === null || s === undefined) return 0;
    const n = Number(s);
    if (!Number.isFinite(n)) return { error: 'Bu alana bir sayı yaz' };
    return Math.max(-999999, Math.min(999999, Math.round(n * 100) / 100));
  }
  const s = String(v ?? '');
  const max = t === 'text' ? MAX_TEXT : MAX_LONG;
  if (s.length > max) return { error: `En fazla ${max} karakter yazılabilir` };
  return t === 'text' ? s.replace(/[\r\n]+/g, ' ') : s;
}

export default {
  commands: {
    /** A player makes their own card; the GM may make one for a player (owner, name). */
    create(ctx: Ctx, a: { owner?: string; name?: string } | null) {
      let owner = ctx.user.id, name = ctx.user.name;
      if (ctx.user.role === 'gm') {
        owner = String(a?.owner ?? '');
        name = String(a?.name ?? '').trim().slice(0, 40);
        if (!/^[\w-]{1,40}$/.test(owner) || owner === 'gm') return { error: 'Kartın kimin olacağını seç' };
        if (!name) return { error: 'Oyuncunun adı gerekli' };
      } else if (a?.owner !== undefined && a.owner !== ctx.user.id) return { error: NOT_YOURS };
      if (ctx.get('sheets', owner)) return { error: ctx.user.role === 'gm' ? `${name} için zaten bir kart var` : 'Zaten bir kartın var' };
      const fields = template(ctx).map(f => ({ id: ctx.newId(), label: f.label, type: f.type, value: blank(f.type) }));
      return save(ctx, owner, { owner, name, fields });
    },

    addField(ctx: Ctx, a: { sheet?: string; label?: string; type?: string } | null) {
      const s = sheetFor(ctx, a?.sheet); if ('error' in s) return s;
      const l = label(a?.label), t = type(a?.type);
      if (!l) return { error: 'Alana bir ad ver' };
      if (!t) return { error: 'Alanın türünü seç: sayı, yazı ya da uzun metin' };
      if (s.sheet.fields.length >= MAX_FIELDS) return { error: `Bir kartta en fazla ${MAX_FIELDS} alan olabilir` };
      return save(ctx, s.id, { ...s.sheet, fields: [...s.sheet.fields, { id: ctx.newId(), label: l, type: t, value: blank(t) }] });
    },

    setValue(ctx: Ctx, a: { sheet?: string; field?: string; value?: unknown } | null) {
      const s = sheetFor(ctx, a?.sheet); if ('error' in s) return s;
      const i = fieldOf(s.sheet, a?.field); if (i === null) return { error: 'Kartta böyle bir alan yok' };
      const f = s.sheet.fields[i];
      const v = value(f.type, a?.value); if (typeof v === 'object') return v;
      const fields = [...s.sheet.fields]; fields[i] = { ...f, value: v };
      return save(ctx, s.id, { ...s.sheet, fields });
    },

    rename(ctx: Ctx, a: { sheet?: string; field?: string; label?: string } | null) {
      const s = sheetFor(ctx, a?.sheet); if ('error' in s) return s;
      const i = fieldOf(s.sheet, a?.field); if (i === null) return { error: 'Kartta böyle bir alan yok' };
      const l = label(a?.label); if (!l) return { error: 'Alana bir ad ver' };
      const fields = [...s.sheet.fields]; fields[i] = { ...fields[i], label: l };
      return save(ctx, s.id, { ...s.sheet, fields });
    },

    /** Move a field one place up (-1) or down (+1). */
    move(ctx: Ctx, a: { sheet?: string; field?: string; by?: number } | null) {
      const s = sheetFor(ctx, a?.sheet); if ('error' in s) return s;
      const i = fieldOf(s.sheet, a?.field); if (i === null) return { error: 'Kartta böyle bir alan yok' };
      const j = i + (Number(a?.by) < 0 ? -1 : 1);
      if (j < 0 || j >= s.sheet.fields.length) return;
      const fields = [...s.sheet.fields]; [fields[i], fields[j]] = [fields[j], fields[i]];
      return save(ctx, s.id, { ...s.sheet, fields });
    },

    removeField(ctx: Ctx, a: { sheet?: string; field?: string } | null) {
      const s = sheetFor(ctx, a?.sheet); if ('error' in s) return s;
      const i = fieldOf(s.sheet, a?.field); if (i === null) return { error: 'Kartta böyle bir alan yok' };
      return save(ctx, s.id, { ...s.sheet, fields: s.sheet.fields.filter((_, k) => k !== i) });
    },

    /** GM only: remove a whole card. */
    removeSheet(ctx: Ctx, a: { sheet?: string } | null) {
      if (ctx.user.role !== 'gm') return { error: 'Kartı sadece GM silebilir' };
      const id = String(a?.sheet ?? '');
      if (!ctx.get('sheets', id)) return { error: 'Böyle bir kart yok' };
      ctx.del('sheets', id);
    },

    /** Roll 1d<die> (default d20) + a number field. Hidden: only the roller (and the GM) sees it. */
    roll(ctx: Ctx, a: { sheet?: string; field?: string; die?: number; hidden?: boolean } | null) {
      const s = sheetFor(ctx, a?.sheet); if ('error' in s) return s;
      const i = fieldOf(s.sheet, a?.field); if (i === null) return { error: 'Kartta böyle bir alan yok' };
      const f = s.sheet.fields[i];
      if (f.type !== 'number') return { error: 'Sadece sayı alanlarıyla zar atılır' };
      const die = a?.die === undefined || a?.die === null ? 20 : Number(a.die);
      if (!DICE.includes(die)) return { error: 'Zar d4, d6, d8, d10, d12, d20 ya da d100 olmalı' };
      const roll = ctx.random(die), mod = Number(f.value) || 0;
      const old = ctx.list('rolls') as { id: string; data: Roll }[];
      const n = Math.max(0, ...old.map(r => r.data.n)) + 1;
      const hidden = !!a?.hidden;
      const r: Roll = { by: ctx.user.name, sheet: s.sheet.name, label: f.label, die, roll, mod, total: roll + mod, hidden, n, at: ctx.now() };
      ctx.put('rolls', ctx.newId(), r, { visibleTo: hidden ? [ctx.user.id] : 'all' });
      for (const o of old.sort((x, y) => x.data.n - y.data.n).slice(0, Math.max(0, old.length + 1 - KEEP_ROLLS))) ctx.del('rolls', o.id);
    },

    /** GM only: the template new cards start with. */
    templateAdd(ctx: Ctx, a: { label?: string; type?: string } | null) {
      if (ctx.user.role !== 'gm') return { error: 'Şablonu sadece GM değiştirebilir' };
      const l = label(a?.label), t = type(a?.type);
      if (!l) return { error: 'Alana bir ad ver' };
      if (!t) return { error: 'Alanın türünü seç: sayı, yazı ya da uzun metin' };
      const fields = template(ctx);
      if (fields.length >= MAX_FIELDS) return { error: `Şablonda en fazla ${MAX_FIELDS} alan olabilir` };
      ctx.put('template', 'main', { fields: [...fields, { label: l, type: t }] }, { visibleTo: [] });
    },

    templateRemove(ctx: Ctx, a: { index?: number } | null) {
      if (ctx.user.role !== 'gm') return { error: 'Şablonu sadece GM değiştirebilir' };
      const fields = template(ctx), i = Number(a?.index);
      if (!Number.isInteger(i) || i < 0 || i >= fields.length) return { error: 'Şablonda böyle bir alan yok' };
      ctx.put('template', 'main', { fields: fields.filter((_, k) => k !== i) }, { visibleTo: [] });
    },
  },
};

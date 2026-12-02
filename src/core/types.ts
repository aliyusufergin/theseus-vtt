// Shared shapes for the authoritative table, its log, and what clients receive.

export type Role = 'gm' | 'player';
export interface User { id: string; name: string; role: Role }

/** Who may see a record. 'all', or a list of user ids. The GM always sees everything. */
export type Visibility = 'all' | string[];

export interface Rec { data: unknown; visibleTo: Visibility }

/** What an extension may emit. There is no namespace field: an extension can only write its own data. */
export type Op =
  | { op: 'put'; coll: string; id: string; data: unknown; visibleTo: Visibility }
  | { op: 'del'; coll: string; id: string };

/** One extension's data: collection -> id -> record. */
export type ExtState = Record<string, Record<string, Rec>>;

export interface TableState {
  exts: Record<string, ExtState>;
  /** Installed extension -> version, as recorded in the log. */
  installed: Record<string, string>;
}

export type LogEntry =
  | { seq: number; at: number; kind: 'ops'; ext: string; v: string; by: string; ops: Op[] }
  | { seq: number; at: number; kind: 'install'; ext: string; v: string };

/** A change as one client sees it, already filtered for that client. */
export type ClientOp =
  | { op: 'put'; ext: string; coll: string; id: string; data: unknown }
  | { op: 'del'; ext: string; coll: string; id: string };

/** A client's view: ext -> coll -> id -> data. */
export type Projection = Record<string, Record<string, Record<string, unknown>>>;

/** The extension API this table speaks. An extension declares the one it was written for. */
export const API = 1;

/**
 * slot: where the UI goes. 'main' is the large central area (e.g. the map), 'side' (default) the side column.
 * api: the extension API it was written for (see API). needs: extensions it depends on, by name.
 * title: the panel's name on its tab, in the GM's language (default: the extension's name).
 */
export interface Manifest { name: string; version: string; api: number; needs?: string[]; rules?: string; ui?: string; slot?: 'main' | 'side'; title?: string }
/** rules: an ES module (server); ui: an ES module for the browser; scenarios: its checks. All already bundled. */
export interface ExtensionSource { manifest: Manifest; rules?: string; ui?: string; scenarios?: string }

/**
 * 'error': one command failed, the extension keeps running. 'stopped': it could not load.
 * 'missing': it runs, but an extension it needs is not installed.
 */
export type ExtStatus = { name: string; version: string; status: 'running' | 'stopped' | 'error' | 'missing' | 'slow'; reason?: string };

// Types for extension UI modules (the browser side). See src/client/main.ts for the implementation.
import type { User } from './types.ts';

export type Result = { ok: boolean; error?: string };

export interface TableUi<S = any> {
  readonly me: User | undefined;
  readonly users: User[];
  /** Called now and on every change with this extension's data as this user may see it. */
  onState(cb: (state: S, me: User) => void): void;
  command(name: string, args?: unknown): Promise<Result>;
  /** Another extension's UI api, once it has mounted. */
  use<T = unknown>(name: string): Promise<T>;
  asset(hash: string): Promise<Blob>;
  /** GM only. */
  upload(file: Blob): Promise<string>;
}

/** Mount function: return a cleanup, or { api, cleanup } to offer an api to other extensions. */
export type Mount = (el: HTMLElement, table: TableUi) => void | (() => void) | { api?: unknown; cleanup?: () => void };

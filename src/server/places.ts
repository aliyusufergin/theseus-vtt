// Where things live on this machine, shared by the desktop app and the command line.
import { homedir } from 'node:os';
import { join } from 'node:path';

/** The desktop app's game data: the per-user app folder of each OS (Electron's appData), then Theseus/table. */
export function desktopDataDir() {
  const appData = process.platform === 'win32' ? process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming')
    : process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support')
    : process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config');
  return join(appData, 'Theseus', 'table');
}

// Looking at an extension's UI: the fake table a scenario left behind is served with the real
// client and opened in a headless browser, as the GM (desktop) and as each player (phone). For the
// extension under test it reports errors in the page, whether its panel shows anything, whether it
// drew on the map, and a screenshot the agent can look at.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices, type Browser } from 'playwright';
import { startServer } from '../server/server.ts';
import { key } from '../server/identity.ts';
import type { MemoryTable } from './fake.ts';
import type { UiLook } from './scenarios.ts';

const CLIENT = fileURLToPath(new URL('../client', import.meta.url)); // dist/client, next to dist/agent

// Which extension drew: every canvas drawing call notes the innermost extension module on its stack.
const TRACK = `(() => {
  const drew = window.__drew = {};
  const P = CanvasRenderingContext2D.prototype;
  for (const m of ['fill', 'stroke', 'fillRect', 'strokeRect', 'fillText', 'strokeText', 'drawImage', 'putImageData']) {
    const f = P[m];
    P[m] = function (...a) { const x = /\\/ext\\/([A-Za-z0-9_-]+)\\.js/.exec(new Error().stack || ''); if (x) drew[x[1]] = true; return f.apply(this, a); };
  }
})()`;

export class UiCheck {
  private constructor(private browser: Browser, private dir: string) {}

  /** Screenshots go to a new folder of their own (`dir`). Fails with a message the agent can act on if there is no browser. */
  static async open(): Promise<UiCheck | { error: string }> {
    try {
      return new UiCheck(await chromium.launch(), mkdtempSync(join(process.env.THESEUS_TMP ?? tmpdir(), 'theseus-ui-')));
    } catch (e) {
      return { error: `başsız tarayıcı açılamadı (${String((e as Error).message).split('\n')[0]}). Kurmak için: npx playwright install --with-deps chromium` };
    }
  }

  /** The table as the GM and every player of the scenario see it (a player "Oyuncu" if it had none). */
  async look(t: MemoryTable, ext: string, name: string): Promise<UiLook[]> {
    if (!Object.keys(t.names()).length) t.player('Oyuncu');
    const players = Object.entries(t.names()).map(([id, name]) => ({ id, name, token: key() }));
    const gmKey = key();
    writeFileSync(join(t.dir, 'table.json'), JSON.stringify({ gmKey, joinKey: key(), players }));
    const before = t.problems.length, report = t.table.onStatus;
    const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir: t.dir, extDir: t.dir, clientDir: CLIENT, existing: t.table });
    const served = t.table.onStatus;
    t.table.onStatus = s => { report?.(s); served?.(s); }; // a command the UI sends that throws is a problem too
    const base = `http://127.0.0.1:${srv.port}/`;
    const out = join(this.dir, ext);
    mkdirSync(out, { recursive: true });
    try {
      const looks = await Promise.all([
        this.one(base + '#gm=' + gmKey, undefined, ext, 'GM', join(out, `${name}-gm.png`)),
        ...players.map(p => this.one(base, p.token, ext, p.name, join(out, `${name}-${p.id}.png`))),
      ]);
      looks[0].errors.push(...t.problems.slice(before).map(p => 'arayüzün gönderdiği komutta: ' + p));
      return looks;
    } finally { await srv.close(); }
  }

  private async one(url: string, token: string | undefined, ext: string, user: string, shot: string): Promise<UiLook> {
    const ctx = await this.browser.newContext(token ? { ...devices['Pixel 7'] } : { viewport: { width: 1280, height: 800 } });
    const errors: string[] = [];
    try {
      await ctx.addInitScript(TRACK);
      if (token) await ctx.addInitScript(`localStorage.setItem('theseus:token', ${JSON.stringify(token)})`);
      const page = await ctx.newPage();
      const note = (e: string) => { const line = e.split('\n')[0]; if (!errors.includes(line)) errors.push(line); };
      page.on('pageerror', e => note(String(e.message ?? e)));
      // A refused image (a player may not fetch a fogged map) is the server doing its job, not a UI error.
      page.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) note(m.text()); });
      await page.goto(url);
      await page.waitForSelector('#conn[data-ok="1"]', { timeout: 10_000 });
      // Mounted (or failed to), then a moment for images and the first frames.
      const mounted = await page.evaluate(n => new Promise<string>(res => {
        (window as any).theseus.use(n).then(() => res('ok'), () => res('ok'));
        const el = () => document.querySelector(`[data-ext="${n}"]`);
        const t0 = Date.now(), poll = setInterval(() => {
          if (el()?.textContent?.includes('arayüzü yüklenemedi')) res('failed');
          else if (Date.now() - t0 > 5000) res('slow');
        }, 50);
        setTimeout(() => clearInterval(poll), 5100);
      }), ext);
      if (mounted === 'slow') note('arayüz 5 saniyede açılmadı');
      // Side panels sit in tabs: bring this one into view (on a phone, over the map).
      await page.evaluate(n => (window as any).theseus.show?.(n), ext);
      await page.waitForTimeout(400);
      const seen = await page.evaluate(n => {
        const el = document.querySelector(`[data-ext="${n}"]`) as HTMLElement | null;
        const panel = !!el && (!!el.innerText.trim() || [...el.querySelectorAll('canvas, img, svg, input, button, select, textarea')]
          .some(c => { const r = c.getBoundingClientRect(); return r.width > 0 && r.height > 0; }));
        const failed = el?.textContent?.includes('arayüzü yüklenemedi') ? el.textContent : '';
        return { panel: panel && !failed, drew: !!(window as any).__drew[n], failed };
      }, ext);
      if (seen.failed && !errors.length) note(seen.failed);
      await page.screenshot({ path: shot, fullPage: true });
      return { user, errors, panel: seen.panel, drew: seen.drew, shot };
    } catch (e) {
      errors.push('sayfa açılamadı: ' + String((e as Error).message).split('\n')[0]);
      return { user, errors, panel: false, drew: false, shot: '' };
    } finally { await ctx.close(); }
  }

  get folder() { return this.dir; }
  close() { return this.browser.close(); }
}

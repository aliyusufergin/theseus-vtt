// Pings on the map. A long press (about half a second, finger held still) or a double click/tap
// on the map sends a ping; every screen that receives it shows a ring there for a few seconds with
// the maker's name. The side panel says how, and lists each person's latest ping with a button to
// show it again.
import type { Mount, TableUi } from '../../src/core/ui-api.ts';
import type { MapApi, View } from '../../extensions/map/ui.ts';
import { PING_MS, type Ping } from './rules.ts';

const Z = 12; // above tokens (10)
const INPUT_Z = 30; // offered every press first; never keeps it, so tokens and panning work as before
const HOLD_MS = 500, STILL_PX = 10, DOUBLE_MS = 350, DOUBLE_PX = 30;
const COLORS = ['#38bdf8', '#f472b6', '#4ade80', '#fb923c', '#a78bfa', '#f87171', '#2dd4bf', '#e879f9'];
const colorOf = (owner: string) => {
  if (owner === 'gm') return '#facc15';
  let h = 0; for (const ch of owner) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return COLORS[Math.abs(h) % COLORS.length];
};

interface Anim { x: number; y: number; color: string; name: string; start: number }

const mount: Mount = (el, table: TableUi<{ pings?: Record<string, Ping> }>) => {
  el.innerHTML = `
    <style>
      .ping { display: grid; gap: .6rem; }
      .ping ul { list-style: none; padding: 0; margin: 0; display: grid; gap: .3rem; }
      .ping li { display: flex; gap: .5rem; align-items: center; padding: .3rem .3rem .3rem .6rem; border-radius: var(--radius, 8px); background: var(--surface, #8881); }
      .ping li .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .ping li .fog { color: var(--muted, #aaa); font-size: .85em; }
      .ping .dot { width: 1rem; height: 1rem; border-radius: 50%; flex: none; box-shadow: 0 0 0 2px #fff6; }
      .ping li.empty { background: none; display: block; }
    </style>
    <div class="ping">
      <p class="muted" style="margin:0">Haritada bir yere <b>parmağını basılı tut</b> (bilgisayarda <b>çift tıkla</b>): herkesin ekranında orada birkaç saniyelik bir halka çıkar, yanında adın yazar.</p>
      <div class="err" role="alert"></div>
      <ul></ul>
    </div>`;
  const list = el.querySelector('ul')!, err = el.querySelector<HTMLElement>('.err')!;
  let pings: Record<string, Ping> = {};
  const anims: Anim[] = [];
  const seen = new Map<string, string>(); // record id -> last n shown
  let first = true, newest = 0; // newest: the latest server time among pings this screen has had
  let map: MapApi | undefined, frame = 0, gone = false;

  const tick = () => {
    frame = 0;
    const now = performance.now();
    for (let i = anims.length - 1; i >= 0; i--) if (now - anims[i].start > PING_MS) anims.splice(i, 1);
    map?.redraw(Z);
    if (anims.length && !gone) frame = requestAnimationFrame(tick);
  };
  const play = (p: Ping) => {
    for (let i = anims.length - 1; i >= 0; i--) if (anims[i].name === p.name && anims[i].color === colorOf(p.owner)) anims.splice(i, 1);
    anims.push({ x: p.x, y: p.y, color: colorOf(p.owner), name: p.name, start: performance.now() });
    if (!frame) frame = requestAnimationFrame(tick);
  };

  table.onState(s => {
    pings = s.pings ?? {};
    for (const [id, p] of Object.entries(pings)) {
      if (seen.get(id) === p.n) continue;
      seen.set(id, p.n);
      // A screen that has just opened shows only pings that are still fresh by its own clock; later,
      // a ping is news unless it is older than the ones already shown (one that came back into view).
      const fresh = first ? Date.now() - p.at < PING_MS && Date.now() - p.at > -2000 : p.at >= newest - PING_MS;
      if (fresh) play(p);
      newest = Math.max(newest, p.at);
    }
    first = false;
    const rows = Object.entries(pings).sort((a, b) => b[1].at - a[1].at);
    if (!rows.length) list.innerHTML = '<li class="empty">Henüz kimse işaret koymadı.</li>';
    else list.replaceChildren(...rows.map(([, p]) => {
      const li = document.createElement('li');
      const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = colorOf(p.owner);
      const name = document.createElement('span'); name.className = 'name';
      name.textContent = p.owner === table.me?.id ? `${p.name} (sen)` : p.name;
      if (p.fogged) { const f = document.createElement('span'); f.className = 'fog'; f.textContent = p.owner === 'gm' ? ' · siste: oyuncular görmedi' : ' · siste: diğer oyuncular görmedi'; name.append(f); }
      const again = document.createElement('button'); again.textContent = 'Tekrar göster';
      again.onclick = () => play(p);
      li.append(dot, name, again);
      return li;
    }));
  });

  const send = async (x: number, y: number) => {
    const r = await table.command('ping', { x: Math.round(x), y: Math.round(y) });
    err.textContent = r.ok ? '' : r.error ?? '';
  };

  // Gestures. The map pans on every press it is offered; we only watch, so a held-still finger
  // becomes a ping and a moving one stays a pan.
  let hold: { id: number; x: number; y: number; cx: number; cy: number; timer: number } | undefined;
  let lastDown: { t: number; cx: number; cy: number } | undefined;
  let pingedAt = -Infinity;
  const cancel = () => { if (hold) { clearTimeout(hold.timer); hold = undefined; } };
  const onMove = (e: PointerEvent) => { if (hold && e.pointerId === hold.id && Math.hypot(e.clientX - hold.cx, e.clientY - hold.cy) > STILL_PX) cancel(); };
  const onUp = (e: PointerEvent) => { if (hold && e.pointerId === hold.id) cancel(); };
  const onDown = (e: PointerEvent) => { if (hold && e.pointerId !== hold.id) { cancel(); lastDown = undefined; } }; // a second finger: pinch, not a ping
  const onMenu = (e: Event) => { if (hold || performance.now() - pingedAt < 1000) e.preventDefault(); }; // a phone's long-press menu
  addEventListener('pointermove', onMove);
  addEventListener('pointerup', onUp);
  addEventListener('pointercancel', onUp);
  addEventListener('pointerdown', onDown);
  addEventListener('contextmenu', onMenu);

  let offLayer = () => {}, offPointer = () => {};
  table.use<MapApi>('map').then(m => {
    if (gone) return;
    map = m;
    offLayer = m.addLayer(Z, (g, view) => draw(g, view));
    offPointer = m.onPointer(INPUT_Z, p => {
      if (p.type !== 'down' || !m.scene()) return false;
      const c = m.toScreen(p.x, p.y), now = performance.now();
      if (lastDown && now - lastDown.t < DOUBLE_MS && Math.hypot(c.x - lastDown.cx, c.y - lastDown.cy) < DOUBLE_PX) {
        lastDown = undefined; cancel(); pingedAt = now; void send(p.x, p.y);
        return false;
      }
      lastDown = { t: now, cx: c.x, cy: c.y };
      cancel();
      const at = { x: p.x, y: p.y };
      hold = { id: p.id, x: p.x, y: p.y, cx: c.x, cy: c.y, timer: window.setTimeout(() => {
        hold = undefined; lastDown = undefined; pingedAt = performance.now();
        navigator.vibrate?.(30);
        void send(at.x, at.y);
      }, HOLD_MS) };
      return false;
    });
  });

  function draw(g: CanvasRenderingContext2D, view: View) {
    const now = performance.now(), s = 1 / view.scale, dpr = devicePixelRatio || 1;
    const w = g.canvas.width / dpr / view.scale, h = g.canvas.height / dpr / view.scale;
    for (const a of anims) {
      const t = Math.min(1, (now - a.start) / PING_MS), fade = t < 0.75 ? 1 : 1 - (t - 0.75) / 0.25;
      // Off screen: a marker at the edge, pointing the way.
      const m = 28 * s;
      const x = Math.min(Math.max(a.x, view.x + m), view.x + w - m), y = Math.min(Math.max(a.y, view.y + m), view.y + h - m);
      const off = x !== a.x || y !== a.y;
      g.globalAlpha = fade;
      if (!off) {
        for (let k = 0; k < 3; k++) {
          const phase = ((now - a.start) / 900 + k / 3) % 1;
          g.beginPath(); g.arc(a.x, a.y, (14 + phase * 46) * s, 0, Math.PI * 2);
          g.lineWidth = 4 * s; g.strokeStyle = a.color; g.globalAlpha = fade * (1 - phase); g.stroke();
        }
        g.globalAlpha = fade;
        g.beginPath(); g.arc(a.x, a.y, 14 * s, 0, Math.PI * 2);
        g.lineWidth = 4 * s; g.strokeStyle = '#000a'; g.stroke(); g.strokeStyle = a.color; g.lineWidth = 3 * s; g.stroke();
        g.beginPath(); g.arc(a.x, a.y, 4 * s, 0, Math.PI * 2); g.fillStyle = a.color; g.fill();
      } else {
        const ang = Math.atan2(a.y - y, a.x - x);
        g.beginPath();
        g.moveTo(x + Math.cos(ang) * 18 * s, y + Math.sin(ang) * 18 * s);
        g.lineTo(x + Math.cos(ang + 2.4) * 12 * s, y + Math.sin(ang + 2.4) * 12 * s);
        g.lineTo(x + Math.cos(ang - 2.4) * 12 * s, y + Math.sin(ang - 2.4) * 12 * s);
        g.closePath(); g.fillStyle = a.color; g.fill(); g.lineWidth = 2 * s; g.strokeStyle = '#000a'; g.stroke();
      }
      g.font = `bold ${14 * s}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'bottom';
      const ly = off ? y - 16 * s : a.y - 20 * s;
      g.lineJoin = "round"; g.lineWidth = 4 * s; g.strokeStyle = "#000"; g.strokeText(a.name, x, ly);
      g.fillStyle = '#fff'; g.fillText(a.name, x, ly);
    }
    g.globalAlpha = 1;
  }

  return () => {
    gone = true; cancel(); cancelAnimationFrame(frame); offLayer(); offPointer();
    removeEventListener('pointermove', onMove); removeEventListener('pointerup', onUp); removeEventListener('pointercancel', onUp);
    removeEventListener('pointerdown', onDown); removeEventListener('contextmenu', onMenu);
  };
};
export default mount;

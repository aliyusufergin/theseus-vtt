# Writing a Theseus extension

(If the GM asks you to make the table faster rather than to add a feature, read [`FUSION.md`](FUSION.md) instead.)

You are adding a feature to a virtual tabletop for a game master (GM) who usually cannot read code. Everything on the table, including the built-in map, tokens, dice, chat and fog, is an extension. Your extension has the same powers as those, no more and no less.

The GM speaks Turkish (unless they write to you otherwise). Anything they will read is in their language: UI text, error messages, scenario names.

## The workflow

1. **Write the extension** in a new folder, `workshop/<name>/`.
2. **Write `scenarios.ts`** next to it (see "Scenarios" below).
3. **Run** `npm run ext -- test workshop/<name>` until every scenario holds.
   - It runs each scenario on a fresh in-memory table with every extension in `extensions/` installed, plus yours. It takes seconds.
   - It prints what each scenario changed in the table's state: the net difference between the empty table and the table at the end, with who can see each record.
   - If your extension has a `ui`, it also opens the table each scenario left behind in a headless browser with the real client: as the GM (desktop) and as each of the scenario's players (phone; a player "Oyuncu" if the scenario had none). It reports whether your panel shows anything and whether you drew on the map, and saves a screenshot of each screen. **An error in the page fails the scenario. Look at the screenshots** (their folder is printed at the end): they are what the GM and the players will see. Write scenarios that leave the table in the states worth seeing.
   - It needs Playwright's Chromium (`npx playwright install --with-deps chromium`). Only if that cannot be installed, `--no-ui` skips the look; then tell the GM the UI was not checked.
4. **Run** `npm run typecheck` (it covers `workshop/`).
5. **Propose it to the table:** `npm run ext -- propose workshop/<name>` (several folders go as one proposal).
   - The table must be running on this machine: `npm start`, or the desktop app (its table is found automatically).
   - The table reruns your scenarios with the extensions it actually has installed. If your extension replaces one that others need (see `needs`), their scenarios run too, and `ext test` runs them as well.
   - The GM sees each scenario's sentence, whether it held, and what it changed, and clicks "Kur" or "Reddet". Nothing reaches the live table before that.
   - To change something after the GM rejected it, bump `version` and propose again.
6. **Tell the GM** in plain words what the feature does and what to look at in the proposal. Saying "done" is not the check: the scenario run is.

If the feature needs another feature that does not exist yet (for example an initiative tracker), write that as its own extension in its own folder, with its own scenarios. Test them together: `npm run ext -- test workshop/initiative workshop/skip-dead`.

**Never edit `extensions/` or `src/`** to make your feature work. If the public API below cannot do what the feature needs, stop and tell the GM what is missing.

## An extension's folder

```
workshop/<name>/
  manifest.json   { "name": "<name>", "version": "0.1.0", "api": 1, "rules": "rules.ts", "ui": "ui.ts", "slot": "side" }
  rules.ts        runs on the server: commands, reactions, visibility
  ui.ts           runs in every browser at the table: a panel, and/or drawing on the map
  scenarios.ts    the checks
```

Here is what each piece is for (`rules.ts` and `ui.ts` may import from each other and from other files in the folder):

- **`name`:** letters, digits, `-` and `_`. It is also the extension's data namespace. Installing an extension under an existing name replaces that extension and keeps its data.
- **`rules` and `ui`:** both optional. Both are bundled with esbuild, so TypeScript and pure-JS npm packages work. Native packages (like `sharp`) cannot be bundled; heavy work goes through `ctx` instead.
- **`api`:** required; the extension API you write for. This table speaks API `1`; an extension written for another API does not load.
- **`needs`:** optional, e.g. `"needs": ["map"]`: the other extensions yours depends on, by name: ones whose data you read with `ctx.ext(...)`, whose changes you react to, or whose UI api you `table.use(...)`. If one is missing the GM is told. When someone later replaces one of them, the table reruns **your** scenarios against the replacement and shows the GM whether yours still holds. So list every dependency, and keep your scenarios.
- **`slot`:** `side` (default) is a panel in the side column; `main` is the large central area, which the map uses.
- **`title`:** optional, at most 24 characters, in the GM's language: the name on the panel's tab (side panels sit in tabs; on a phone the tabs are at the bottom and a panel opens over the map). Without it the tab shows `name`. The tab names the panel, so the panel needs no heading of its own.

Study the built-in extensions in `extensions/` and the two agent-written ones in `examples/` (at the top of the repository, not inside `extensions/`):

- `dice`: the smallest one; has a hidden roll.
- `chat`: whispers.
- `tokens`: ownership, a hidden token, drawing on the map.
- `fog`: the `react` and `see` hooks, server-side image work.
- `examples/initiative`: written by an agent from one sentence of a GM's request ("track initiative, skip monsters at 0 hp, players must not see monster hp"); a good model for scenarios.
- `examples/spell-areas`: also written by an agent from one request ("show spell areas on the map as circles; players must not see the GM's hidden ones"); a model for drawing on the map, picking a point on it, and fog on an area.

## rules.ts

```ts
import type { Ctx } from '../../src/core/table.ts';

export default {
  commands: {
    heal(ctx: Ctx, args: { id?: string; amount?: number }) {
      if (ctx.user.role !== 'gm') return { error: 'Bunu sadece GM yapabilir' };
      const m = ctx.get('monsters', String(args?.id));
      if (!m) return { error: 'Böyle bir canavar yok' };
      ctx.put('monsters', String(args.id), { ...m, hp: m.hp + Number(args.amount) }, { visibleTo: 'all' });
    },
  },
};
```

The full API is the `Ctx` and `Rules` types in `src/core/table.ts`. They are the reference; this file is only a summary.

**Commands**

- The UI calls a command with `table.command('heal', args)`.
- `args` comes from a browser, so check every field.
- **Return `{ error: '…' }` for anything the user did wrong.** The message is shown to them, and everything the command wrote is discarded. Players should get the same error whether or not a hidden thing exists.
- **Throwing is for bugs.** A throw is reported to the GM as a fault in your extension.
- Commands run one at a time, in arrival order, and may be `async`. Await everything before returning: a write after the command has returned throws.

**Data**

- `ctx.put(coll, id, data, { visibleTo })` and `ctx.del(coll, id)` write only your own extension's data. **Without `visibleTo` the record goes to everyone.** Data is JSON, at most 64 KB per record. Every write is logged; that is what makes undo work.
- **Never keep state in module variables.** It would not survive a restart or an undo.
- `ctx.get`, `ctx.list`: read your own data, including what the command has written so far.
- `ctx.ext('tokens').get(...)`, `ctx.ext('tokens').list(...)`: read another extension's data, read-only, hidden records included.
- `ctx.user`: who sent the command, `{ id, name, role: 'gm' | 'player' }`.
- `ctx.random(sides)`, `ctx.now()`, `ctx.newId()`: use these, never `Math.random`, `Date.now` or your own ids. The fake table controls them so scenarios repeat.

**Hooks**

- **`react(ctx, change)`:** called after another extension's change is committed (`change.ext`, `change.ops`). It may write your own data. Example: "when a token's hp reaches 0, mark it dead." **Required with it: `reactTo: ['tokens']`**, the extensions whose changes you react to; you are called only for those. `['*']` means every change and slows every action at the table.
- **`see(user, rec, own)`:** an extra rule for what players may receive (the GM always receives everything). It is rarely needed, must be fast, and may look only at `rec` and your own data `own`. **Required with it: `seeWhen: ['x', 'y']`**, the fields a record's data must have for your rule to be asked about it (fog only cares about records with a place on the map). `['*']` means every record and slows the whole table.

### Hidden information

Hidden information must never reach a player's browser, not even in data the UI does not show.

- **`visibleTo`** decides who receives a record: `'all'`, or a list of user ids. The GM always receives everything. **Choose `visibleTo` for every record:** secret notes, monster stats and hidden rolls are `[]` (GM only) or `[ctx.user.id]`.
- **Fog** hides from players every record with numeric `x`, `y` (and optional `w`, `h`, in map pixels) that is not fully revealed, unless `data.owner === player id`. A record that has a place on the map should carry `x`, `y`, so fog hides it automatically.
  - Fog reads `x`, `y` as the **top-left corner** of a `w` × `h` rectangle (a point when there is no `w`, `h`). For something held by its centre, like a circle, decide what must be revealed before players get it. If that is the whole circle, store `x: cx - r, y: cy - r, w: 2r, h: 2r`. If the centre point is enough, store the centre as `x`, `y` and nothing else.
- **Grid:** a scene's `grid` is a square's size in map pixels (it may have a fraction; 0 means none), and squares start at `gridX`, `gridY` (missing means 0): use `gridOrigin(scene)` from `extensions/map/rules.ts` when snapping to squares.
- **Scenes:** the GM can prepare several scenes and show one to the players (the live one). A record with a `scene` field (a scene id) reaches players only while that scene is live. Something placed on the map belongs in a scene: copy the scene from the token it belongs to, or take the scene the GM is working on from the map (`sceneFor(ctx)` in `extensions/map/rules.ts`). In the UI, draw only records of `map.scene()` (and those without a scene), and redraw on `map.onScene(...)`.
- **Images and sounds:** the GM uploads them with `table.upload` (images: PNG, JPEG, WebP, GIF; sounds: MP3, M4A, AAC, OGG, WAV, FLAC; up to 50 MB). A player can download one only if a record they receive has its hash in a field named exactly `asset`. Records a player writes must not contain an `asset` field. In the UI, `table.asset(hash)` gives the file; play a sound from `URL.createObjectURL` of it.

## ui.ts

```ts
import type { Mount, TableUi } from '../../src/core/ui-api.ts';

const mount: Mount = (el, table: TableUi<{ monsters?: Record<string, { name: string; hp: number }> }>) => {
  el.innerHTML = `<strong>Canavarlar</strong><ul></ul>`;
  table.onState((state, me) => { /* re-render from state; state holds only what `me` may see */ });
  return () => { /* cleanup when the panel is removed */ };
};
export default mount;
```

The full API is the `TableUi` type in `src/core/ui-api.ts`. The basics:

- `table.onState(cb)`: your extension's data, as this user may see it. It is called immediately and on every change.
- `table.command(name, args)`: run one of your commands. It resolves to `{ ok, error? }`; show `error` to the user.
- `table.me`, `table.users`: who is at the table. `users` includes the GM (`id: 'gm'`), so a record's owner id can be turned into a name with `table.users.find(u => u.id === id)?.name`.
- To offer something to other extensions' UIs (as the map does), return `{ api, cleanup }` from `mount` instead of a cleanup function; they get it with `table.use('<your name>')`.
- Keep the UI usable on a phone: tap targets, no hover-only controls.
- Do not use `window.prompt`: it does nothing in the desktop app. Ask for text inside your panel (an input with a save button). `window.confirm` works, but a confirmation inside the panel is friendlier on a phone.
- The page already styles plain `button`, `input`, `select` and `label` to match the table; use them as they are rather than styling your own. `button.primary` is the main action, `.row` lines things up, `.muted` is quiet text, `.err` (hidden while empty) shows an error, `.empty` says what to do when there is nothing yet. Colours are CSS variables (`--surface`, `--raised`, `--line`, `--text`, `--muted`, `--accent`, `--danger`, `--radius`, `--tap`); use them, so your panel follows the table's look when it changes.

**Drawing on the map**

```ts
import type { MapApi } from '../../extensions/map/ui.ts'; // from workshop/<name>/

const map = await table.use<MapApi>('map');
map.addLayer(z, (g, view) => { /* draw in map pixels */ });
map.onPointer(z, p => false);
```

- The map draws itself at z 0, fog at z 5, the grid at z 7, and tokens at z 10.
- Call `map.redraw()` after your data changes. If only your own layer changed (something being dragged), call `map.redraw(z)` with your layer's z: the map then keeps what lies beneath as one picture instead of redrawing it, which keeps phones smooth.
- Return the cleanup functions from `mount`.
- See `extensions/tokens/ui.ts`.

## Scenarios

`scenarios.ts` exports a list of checks. The GM reads every `name` before deciding whether to install your extension, so each name is **one sentence in the GM's language, in the form "when this happens → this happens"**. Cover:

- what the GM asked for,
- what must not happen (a player doing a GM-only thing, a hidden thing leaking),
- the obvious edge cases (zero, missing target, the same command twice).

```ts
import assert from 'node:assert/strict';
import type { Scenario } from '../../src/agent/fake.ts';

export default [
  {
    name: 'Canı 0 olan canavarın sırası gelince → sıra onu atlayıp sonrakine geçiyor',
    async run(t) {
      const ayse = t.player('Ayşe');
      await t.ok(t.gm, 'initiative', 'add', { name: 'Goblin', hp: 0 });
      // …
      assert.equal(t.get('initiative', 'turn', 'current').name, 'Ork');
      assert.ok(!t.sees(ayse, 'initiative', 'hp', 'id-1'), 'oyuncu canavarın canını görmemeli');
      assert.ok(!JSON.stringify(t.view(ayse)).includes('"hp"'), 'canı hiçbir kayıtta görmemeli');
    },
  },
] satisfies Scenario[];
```

The fake table `t` (full API in `src/agent/fake.ts`):

**Users**

- `t.gm`: the GM.
- `t.player('Ayşe')`: a player. Ids are `p-1`, `p-2`, … in order of first use.

**Commands**

- `await t.ok(user, ext, cmd, args)`: must succeed.
- `await t.fails(user, ext, cmd, args)`: must be refused; returns the error text.
- `await t.cmd(...)`: either way; returns `{ ok, error? }`.

**Reading state**

- `t.get(ext, coll, id)`: a record's data as the server holds it. `t.list(ext, coll)`: every record of a collection, as `{ id, data, visibleTo }`.
- `t.sees(user, ext, coll, id)`, `t.view(user)`: what reaches that user's browser.

**Controlling the table**

- `t.dice(6, 1)`: the next `ctx.random` results.
- `t.wait(ms)`: moves `ctx.now()` forward.
- Ids from `ctx.newId()` are `id-1`, `id-2`, …
- `await t.image(w, h)`: a plain image, e.g. for `map.setMap`.
- `t.audio(seconds)`: a silent WAV sound, e.g. for music.

A scenario fails if:

- it throws or an assertion fails,
- any extension throws, in a command or in a reaction,
- any extension is slow: a command or reaction that holds the table more than 100 ms (everyone's actions wait meanwhile; time spent waiting on `ctx.images` does not count), or a `see` rule that takes more than 30 ms over a player's whole view. The live table tells the GM the same (after two slow calls in a row), by name, with a "Geri al" button,
- it does not finish within 10 seconds.

Every scenario runs among about 400 background records (half of them with `x`, `y`), like a table in use, so a slow `see` rule shows. They are not reported as changes and `t.view` leaves them out.

The scenario code itself drives the rules only: clicking in the UI is not scripted. The UI is checked by the look at the end of each scenario (above), so keep the UI a plain rendering of the state, with commands behind its buttons.

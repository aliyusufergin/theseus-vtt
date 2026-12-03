// The built-in tokens, unchanged, following the scenes (see ../scened.ts).
import base from '../../../extensions/tokens/rules.ts';
import type { Token } from '../../../extensions/tokens/rules.ts';
import { scened } from '../scened.ts';

export default scened(base, { colls: ['tokens'], vis: (_c, t: Token) => (t.hidden ? [] : 'all') });

// The built-in map, unchanged, following the scenes (see ../scened.ts).
import base from '../../../extensions/map/rules.ts';
import { scened } from '../scened.ts';

export default scened(base, { colls: ['scene', 'tiles', 'source'], vis: coll => (coll === 'source' ? [] : 'all') });

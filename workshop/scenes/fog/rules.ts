// The built-in fog, unchanged, following the scenes (see ../scened.ts).
import base from '../../../extensions/fog/rules.ts';
import { scened } from '../scened.ts';

export default scened(base, { colls: ['fog', 'fogtiles'], vis: () => 'all' });

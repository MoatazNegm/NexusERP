// A new part is one that is in none of the stored parts, so the given rule judges it as a list of one against an empty
// list, never as a service contract start on an outsourcing line.
import { owedWithoutPoRefusal } from './owedWithoutPo.js';

export const newPartRefusal = (record, part) => owedWithoutPoRefusal(record, [], [part], false);

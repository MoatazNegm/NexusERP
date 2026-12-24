// What shared/heldUnits.js reads from the allocation rules (shared/allocHeld.js poReleasedQty).
export { poReleasedQty as releasedUnits } from './allocHeld.js';
export const isObj = (c) => c != null && typeof c === 'object' && !Array.isArray(c);

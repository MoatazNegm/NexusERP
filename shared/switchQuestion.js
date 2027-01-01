// t159: the question the Technical Review screen asks before a line changes its type. It says what the type action does; null = nothing to ask.
import { keepsOwedParts, owedRouteRefusal } from './owedRouteKeep.js';
import { heldByPo } from './owedRouteBase.js';

const NAMES = { OUTSOURCING: 'Outsourcing', MANUFACTURING: 'Manufacturing' };

export const switchQuestion = (order, line, type, orders) => {
  if (!NAMES[type] || !(line.productionType === 'TRADING' || line.productionType == null || line.productionType === '') || !line.components?.length || order.blanketOrder) return null;
  if (keepsOwedParts(order, line, type, orders)) return 'Switching to Outsourcing keeps the parts of this line, because money is still owed on them. Continue?';
  if (heldByPo(order, line, orders).length || owedRouteRefusal(order, 'set-production-type', { itemId: line.id, type }, orders) !== null) {
    return `Switching to ${NAMES[type]} is expected to be refused, because a part of this line is already ordered or money is owed on it. Try anyway?`;
  }
  return `Switching to ${NAMES[type]} will remove the automatically generated mirror component. Continue?`;
};

// t159: the question the Technical Review screen asks before a line changes its type. It says what the type action does; null = nothing to ask.
import { keepsOwedParts } from './owedRouteKeep.js';

const NAMES = { OUTSOURCING: 'Outsourcing', MANUFACTURING: 'Manufacturing' };

export const switchQuestion = (order, line, type, orders) => {
  if (!NAMES[type] || !(line.productionType === 'TRADING' || line.productionType == null || line.productionType === '') || !line.components?.length || order.blanketOrder) return null;
  if (keepsOwedParts(order, line, type, orders)) return 'Switching to Outsourcing keeps the parts of this line, because money is still owed on them. Continue?';
  return `Switching to ${NAMES[type]} will remove the automatically generated mirror component. Continue?`;
};

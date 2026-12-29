// Refusals for lines and line types that cannot be right. Both answer null or { error, errorAr }; they change nothing.

const kindOf = (value) => {
  if (value === null) return 'empty (null)';
  if (Array.isArray(value)) return 'a list';
  if (typeof value === 'string') return 'text';
  if (typeof value === 'number') return 'a number';
  if (typeof value === 'boolean') return 'a true/false value';
  return 'an object';
};

// Values too deep or odd to be written as text count as not equal to anything.
const textOf = (value) => {
  try {
    return JSON.stringify(value);
  } catch {
    return undefined;
  }
};

// The `items` of a body; undefined means not sent.
export const itemsRefusal = (items) => {
  if (items === undefined || Array.isArray(items)) return null;
  return {
    error: `Refused: the lines of an order must be a list of lines (items was sent as ${kindOf(items)}). Nothing was changed.`,
    errorAr: 'مرفوض: يجب أن تكون بنود الطلب (items) قائمة من البنود. لم يتم تغيير أي شيء.',
  };
};

// The `productionType` of one line; a value equal to the one of a stored line stays.
export const typeRefusal = (line, lineNo, storedLines = []) => {
  const type = line?.productionType;
  const wrong = type === true || (typeof type === 'number' && type !== 0) || (type !== null && typeof type === 'object');
  if (!wrong) return null;
  const text = textOf(type);
  if (text !== undefined && storedLines.some((s) => textOf(s?.productionType) === text)) return null;
  return {
    error: `Refused: the type (productionType) of line ${lineNo} must be text: MANUFACTURING, TRADING or OUTSOURCING (it was sent as ${kindOf(type)}). Nothing was changed.`,
    errorAr: `مرفوض: نوع البند ${lineNo} (productionType) يجب أن يكون نصًا: MANUFACTURING أو TRADING أو OUTSOURCING. لم يتم تغيير أي شيء.`,
  };
};

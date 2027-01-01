// Puts back the number a part gave up earlier, when the part is sent back without it.
// Changes `sent` in place; tells whether a number was put back.
const isPlainObject = value => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

const isNumberValue = value =>
  (typeof value === 'string' && value.trim() !== '') ||
  (typeof value === 'number' && Number.isFinite(value));

export const keepReleasedNumber = (stored, sent) => {
  if (!isPlainObject(stored) || !isPlainObject(sent)) return false;
  if (!isNumberValue(stored.releasedPoNumber)) return false;

  const sentNumber = sent.releasedPoNumber;
  if (sentNumber !== undefined && sentNumber !== null &&
      !(typeof sentNumber === 'string' && sentNumber.trim() === '')) return false;

  sent.releasedPoNumber = stored.releasedPoNumber;
  return true;
};

// used quantity check: only a finite number may reach the part-use arithmetic (zero and negative are refused by the caller).
export const partQtyRefusal = (qty) => {
  // Number.isFinite never converts its argument, so it cannot throw on any value.
  if (Number.isFinite(qty)) return null;
  return {
    error: 'Refused: the used quantity must be a number above 0. Nothing was changed.',
    errorAr: 'مرفوض: يجب أن تكون الكمية المستهلكة رقماً أكبر من 0. لم يتم تغيير أي شيء.',
  };
};

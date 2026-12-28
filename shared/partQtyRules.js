// used quantity check: only a finite number above 0 may reach the part-use arithmetic.
export const partQtyRefusal = (qty) => {
  // Number.isFinite never converts its argument, so it cannot throw on any value.
  if (Number.isFinite(qty) && qty > 0) return null;
  return {
    error: 'Refused: the used quantity must be a number above 0. Nothing was changed.',
    errorAr: 'مرفوض: يجب أن تكون الكمية المستهلكة رقماً أكبر من 0. لم يتم تغيير أي شيء.',
  };
};

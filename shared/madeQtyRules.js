// made quantity check: only a finite number above 0 may be added to a line's count (see TASK.md).
export const madeQtyRefusal = (qty) => {
  // Number.isFinite converts nothing: it is false for every value that is not already a number.
  if (Number.isFinite(qty) && qty > 0) return null;
  return {
    error: 'Refused: the made quantity must be a number above 0. Nothing was changed.',
    errorAr: 'مرفوض: يجب أن تكون الكمية المصنَّعة رقماً أكبر من 0. لم يتم تغيير أي شيء.',
  };
};

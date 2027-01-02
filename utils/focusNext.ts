// A short row that opens (or a full row that folds) is replaced by another element, so the keyboard would lose its place.
// Called in the click handler of the button: when the click came from the keyboard (detail 0), the focus goes to the element
// with this data-testid (or data-focus, where the data-testid is not the only one of its kind) once it is drawn. A mouse click or a tap keeps working as it did.
export const focusNext = (e: { detail?: number }, id: string) => {
  if (e.detail) return;
  setTimeout(() => {
    const next = Array.from(document.querySelectorAll<HTMLElement>('[data-testid], [data-focus]')).find(x => x.dataset.testid === id || x.dataset.focus === id);
    next?.focus({ preventScroll: false });
  }, 50);
};

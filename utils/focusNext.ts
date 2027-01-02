// A short row that opens (or a full row that folds) is replaced by another element, so the keyboard would lose its place.
// Called in the click handler of the button: when the click came from the keyboard (detail 0), the focus goes to the element
// with this data-testid once it is drawn. A mouse click or a tap keeps working as it did.
export const focusNext = (e: { detail: number }, testid: string) => {
  if (e.detail !== 0) return;
  setTimeout(() => {
    const next = Array.from(document.querySelectorAll<HTMLElement>('[data-testid]')).find(x => x.dataset.testid === testid);
    next?.focus({ preventScroll: false });
  }, 50);
};

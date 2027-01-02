// The tabs of a screen stand in the side menu (t270). For the browser sheets: unfold the menu, show the tabs of a screen, pick one.
// The menu is folded until the mouse or the keyboard focus is in it; afterwards the mouse goes back to the page, so it folds again.
const id = (p, name) => p.locator(`[data-testid="sidebar-${name}"]`);
export const openSideMenu = async (p, view) => {
  await id(p, view).waitFor({ state: 'attached' });
  const { width } = p.viewportSize(); await p.mouse.move(width - 4, 4); await p.mouse.move(20, 300);
  await id(p, view + '-toggle').waitFor();
  if (!await id(p, view + '-tabs').count()) await id(p, view + '-toggle').click();
  await id(p, view + '-tabs').waitFor();
};
export const leaveSideMenu = async (p) => { await p.mouse.move(p.viewportSize().width - 4, 4); await p.waitForTimeout(350); };
export const sideTabs = async (p, view) => { await openSideMenu(p, view); const l = await p.locator(`[data-testid^="sidebar-${view}-tab-"]`).evaluateAll((x, n) => x.map(b => b.dataset.testid.slice(n)), `sidebar-${view}-tab-`.length); await leaveSideMenu(p); return l; };
export const sideTab = async (p, view, tab) => { await openSideMenu(p, view); await id(p, `${view}-tab-${tab}`).click(); await leaveSideMenu(p); };
// What starts folded since t272: the short rows of Finance > Orders, Stock Orders, Transaction History and Procurement, the project wallets and
// the company balance sheet. For a sheet that checks what stands in them: opens them on the tab shown now, as they stood before, with the same buttons a user has.
export const UNFOLD = `() => { const seen = s => [...document.querySelectorAll(s)].filter(x => x.offsetWidth); let n = 0;
  const go = l => l.forEach(x => { x.click(); n++; }); const full = seen('[data-testid="finance-rows-level-2"], [data-testid="proc-rows-level-2"]');
  go(full.length ? full : seen('[data-testid="finance-rows-level-3"]')); go(seen('[data-testid="ledger-balance-folded"] [data-testid="ledger-balance-toggle"]')); go(seen('[data-testid="pw-compact"]')); return n; }`;
export const unfold = async (p) => { await p.evaluate(`(${UNFOLD})()`); await p.waitForTimeout(300); };
// The less used actions of a row stand in its "..." menu since t272: open it, then the button is there as before.
export const moreActions = async (p, menu) => { const b = p.locator(`[data-testid="${menu}"]`); if (await b.getAttribute('aria-expanded') !== 'true') await b.click(); await p.locator(`[data-testid="${menu.replace('more-actions', 'more-actions-menu')}"]`).waitFor(); };

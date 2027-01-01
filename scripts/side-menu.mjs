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

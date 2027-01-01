# The tabs of a screen stand in the side menu (t270). For the browser sheets: unfold the menu, show the tabs of a screen, pick one.
# The menu is folded until the mouse or the keyboard focus is in it; afterwards the mouse goes back to the page, so it folds again.
def side(pg, name): return pg.locator(f'[data-testid="sidebar-{name}"]')
def open_side_menu(pg, view):
    side(pg, view).wait_for(state='attached')
    pg.mouse.move(pg.viewport_size['width'] - 4, 4); pg.mouse.move(20, 300)
    side(pg, view + '-toggle').wait_for()
    if not side(pg, view + '-tabs').count(): side(pg, view + '-toggle').click()
    side(pg, view + '-tabs').wait_for()
def leave_side_menu(pg): pg.mouse.move(pg.viewport_size['width'] - 4, 4); pg.wait_for_timeout(350)
def side_tab(pg, view, tab, text=None):
    open_side_menu(pg, view); b = side(pg, f'{view}-tab-{tab}')
    if text: b = b.filter(has_text=text)
    b.click(); leave_side_menu(pg); pg.wait_for_timeout(1200)

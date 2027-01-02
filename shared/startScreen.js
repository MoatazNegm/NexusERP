// Which screen the app moves to by itself (t271): App.tsx asks after every change of the user, the roles, the side menu or the open screen.
// view: the open screen; ids: the side menu entries of this user, in order; roles: with those of the user's groups;
// starting: true until the first screen after a sign-in was settled. Gives the screen to open, or null to stay.
export const screenToOpen = ({ view, ids, roles, starting }) => {
    const go = (to) => (to === view ? null : to);
    // a finance user starts on the Finance Dashboard; an admin starts where the menu starts, also one with the finance role
    if (starting && roles.includes('finance') && !roles.includes('admin') && ids.includes('financeDashboard')) return go('financeDashboard');
    return ids.length && !ids.includes(view) ? ids[0] : null;
};

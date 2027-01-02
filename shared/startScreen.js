// Which screen the app moves to by itself (t271): App.tsx asks after every change of the user, the roles, the side menu or the open screen.
// view: the open screen; ids: the side menu entries of this user, in order; roles: with those of the user's groups; own: without them;
// starting: true until the first screen after a sign-in was settled. Gives the screen to open, or null to stay.
export const screenToOpen = ({ view, ids, roles, own, starting }) => {
    const go = (to) => (to === view ? null : to);
    // a finance user starts on the Finance Dashboard; an admin starts where the menu starts, also one with the finance role. Finance through a group only is
    // no finance for the server, which refuses the figures (storedRolesOf in server.js): such a user starts where the menu starts.
    if (starting && own.includes('finance') && !roles.includes('admin') && ids.includes('financeDashboard')) return go('financeDashboard');
    if (!ids.length) return go('dashboard'); // no menu entry at all: what such a user sees after a fresh sign-in, never the screen of the user before
    return ids.includes(view) ? null : ids[0];
};

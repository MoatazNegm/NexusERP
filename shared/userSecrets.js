// t295: the stored password of a user and the stored form of an API key. A sandbox holds copies of the ones of live users (the owner, members, admins who
// worked in it, restored archives), so a caller without live access gets a backup without them. A restore keeps the stored ones where the archive has none.
const records = (list, change) => (Array.isArray(list) ? list.map(r => (r && typeof r === 'object' ? change(r) : r)) : list);
const without = (field) => ({ [field]: _, ...rest }) => rest;
export const withoutPassword = without('password');
const nameOf = r => String(r.username ?? '').trim().toLowerCase();
const FIELDS = [['users', 'password', nameOf], ['apiKeys', 'keyHash', r => String(r.id ?? '')]];

// A copy of the data without them; the data itself is not changed.
export function withoutUserSecrets(data) {
    if (!data || typeof data !== 'object') return data;
    const out = { ...data };
    for (const [list, field] of FIELDS) if (out[list] !== undefined) out[list] = records(out[list], without(field));
    return out;
}

// Changes `data`, which is about to replace `stored`: a record without the secret gets the one stored under the same name (key: id).
export function keepUserSecrets(data, stored) {
    for (const [list, field, name] of FIELDS) {
        if (!Array.isArray(data?.[list]) || !Array.isArray(stored?.[list])) continue;
        const kept = new Map(stored[list].filter(r => r && r[field] && name(r)).map(r => [name(r), r[field]]));
        data[list] = records(data[list], r => (!r[field] && kept.has(name(r)) ? { ...r, [field]: kept.get(name(r)) } : r));
    }
    return data;
}

// A restore of live after which no admin could sign in to live (an archive without passwords, or without such an admin) keeps the stored admins who can.
export function keepAnAdmin(data, stored) {
    const byRole = u => Array.isArray(u.roles) && u.roles.includes('admin');
    const admins = db => (Array.isArray(db?.users) ? db.users : []).filter(u => u && u.password && u.liveAccess !== false && nameOf(u)
        && (byRole(u) || (Array.isArray(db.userGroups) ? db.userGroups : []).some(g => g && Array.isArray(u.groupIds) && u.groupIds.includes(g.id) && byRole(g))));
    if (!Array.isArray(data?.users) || admins(data).length) return data;
    const kept = admins(stored).map(u => (byRole(u) ? u : { ...u, roles: [...(u.roles || []), 'admin'] })), names = new Set(kept.map(nameOf)); // the group may not be in the archive
    data.users = [...data.users.filter(u => !(u && names.has(nameOf(u)))), ...kept];
    return data;
}

// t175: what a caller may not write on a part. Used by the order writes (orderPermissions.js, server.js). This file imports nothing.
export const OWNED_FIELDS = ['allocatedQty', 'isExtension', 'forStock', 'originalQuantity', 'keptNoPo'];
const own = (o, f) => Object.prototype.hasOwnProperty.call(o, f);
// written by the server only, whatever value is sent
const SERVER_FIELDS = [...OWNED_FIELDS, 'keptOnOrderCancel', 'keptOnPoRevert'];
// a lastAction is the server's only when it is a text with this start
const isHeld = (o) => Boolean(o) && own(o, 'lastAction') && typeof o.lastAction === 'string' && o.lastAction.startsWith('KEPT_ON_');

// A whole piece that the caller sends. stored: the piece it stands for, or null (a new piece or a copy). Changes sent.
export const applyOwned = (sent, stored) => {
    if (isHeld(stored) || isHeld(sent)) {
        if (stored && own(stored, 'lastAction')) sent.lastAction = stored.lastAction;
        else delete sent.lastAction;
    }
    for (const f of SERVER_FIELDS) {
        if (stored && own(stored, f)) sent[f] = stored[f];
        else delete sent[f];
    }
};

// Values that the caller sends to be merged over a stored piece (stored: that piece), or a piece being added (stored: null).
export const dropOwned = (values, stored = null) => {
    if (isHeld(stored) || isHeld(values)) delete values.lastAction;
    for (const f of SERVER_FIELDS) delete values[f];
    // a merge would take an own __proto__ key as the piece's prototype, and so bring in or hide the fields above
    if (stored) delete values['__proto__'];
};

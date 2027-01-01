// A small stand-in for the real `release` (CONTRACT.md). For your tests only.
export function makeRelease() {
    const calls = [];
    const release = (record, store, reason, user, part) => {
        calls.push({ record, store, reason, user, part });
        const line = record.items.find(l => l && Array.isArray(l.components) && l.components.includes(part));
        if (!line) throw new Error('release: the part is not in the record it was given');
        const units = Number(part.receivedQty) || (part.status === 'RECEIVED' ? Number(part.quantity) || 0 : 0);
        if (!(units > 0) || part.source === 'CONSUMED') return;
        store.inventory ||= [];
        const trading = line.productionType === 'TRADING';
        const move = trading ? Math.min(units, Number(line.hubReceivedQty) || 0) : units;
        const same = store.inventory.find(r => r && r.description === part.description);
        if (trading) line.hubReceivedQty = Number((line.hubReceivedQty - move).toFixed(3));
        if (trading || !same) store.inventory.push({ id: `row-${store.inventory.length + 1}`, description: part.description, quantityInStock: move, quantityReserved: 0 });
        part.releasedToStockQty = (Number(part.releasedToStockQty) || 0) + units;
        part.receivedQty = 0;
        delete part.inventoryItemId;
    };
    return { release, calls };
}

// Procurement dashboard: pure helpers (no React, no I/O) used by the dashboard and by the filtered Procurement tabs,
// so a dashboard number and the list it links to are always computed by the same rule.
//
// A "line" is { item, comp, order }: one procurement component of one order item, exactly as the Procurement tabs hold them.

const HOUR_MS = 3600000;
const DAY_MS = 24 * HOUR_MS;

// A line is "at risk" when this share of its SLA time (or less) is left.
export const SLA_RISK_FRACTION = 0.25;
// A running contract is flagged "expiring" this many days before its end date (and for as long as 30 days after it).
export const CONTRACT_EXPIRY_DAYS = 30;

// The component statuses that carry a Procurement SLA, and the setting that limits each (same limits as the SLA badge on the order cards).
// Contract-phase statuses (waiting / running contract) carry no SLA colour on the dashboard: a contract that is running as planned is not late.
export const slaLimitHrs = (status, settings) => {
    const s = settings || {};
    const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    switch (status) {
        case 'PENDING_OFFER': return n(s.pendingOfferLimitHrs);
        case 'RFP_SENT': return n(s.rfpSentLimitHrs);
        case 'AWARDED': return n(s.issuePoLimitHrs);
        case 'ORDERED': return n(s.orderedLimitHrs);
        default: return 0;
    }
};

// state: 'ok' | 'risk' | 'overdue' | 'none' (no SLA on this status)
export const compSlaState = (comp, settings, nowMs = Date.now()) => {
    const limitHrs = slaLimitHrs(comp && comp.status, settings);
    if (!(limitHrs > 0)) return { state: 'none', limitHrs: 0, elapsedHrs: 0, remainingHrs: 0 };
    const startIso = (comp && (comp.statusUpdatedAt || comp.procurementStartedAt)) || null;
    let start = startIso ? new Date(startIso).getTime() : NaN;
    if (!Number.isFinite(start)) start = nowMs; // no timestamp yet: the clock has just started (as the SLA badge does)
    const elapsedHrs = Math.max(0, (nowMs - start) / HOUR_MS);
    const remainingHrs = limitHrs - elapsedHrs;
    let state = 'ok';
    if (remainingHrs < 0) state = 'overdue';
    else if (remainingHrs <= limitHrs * SLA_RISK_FRACTION) state = 'risk';
    return { state, limitHrs, elapsedHrs, remainingHrs };
};

// Contract end date from start date + "12 Months" / "1 Years" (same reading as the Outsourcing tab); null when unknown.
export const contractEndDate = (comp) => {
    if (!comp || !comp.contractStartDate || !comp.contractDuration) return null;
    const start = new Date(comp.contractStartDate);
    if (Number.isNaN(start.getTime())) return null;
    const m = String(comp.contractDuration).match(/(\d+)\s*(Month|Year)s?/i);
    if (!m) return null;
    const amount = parseInt(m[1], 10);
    const end = new Date(start);
    if (m[2].toLowerCase() === 'month') end.setMonth(end.getMonth() + amount);
    else end.setFullYear(end.getFullYear() + amount);
    return end;
};

const CONTRACT_STATUSES = ['WAITING_CONTRACT_START', 'RUNNING_CONTRACT', 'RUNNING_OUTSOURCING_CONTRACT'];

// Days until the contract ends (negative once ended) for a live contract line; null when it has no end date.
export const contractDaysLeft = (comp, nowMs = Date.now()) => {
    if (!comp || !CONTRACT_STATUSES.includes(comp.status)) return null;
    const end = contractEndDate(comp);
    if (!end) return null;
    return (end.getTime() - nowMs) / DAY_MS;
};

export const isContractExpiring = (comp, nowMs = Date.now()) => {
    const d = contractDaysLeft(comp, nowMs);
    return d !== null && d <= CONTRACT_EXPIRY_DAYS && d >= -CONTRACT_EXPIRY_DAYS;
};

// The stages of the dashboard, in pipeline order, per track. `statuses` are the component statuses a stage covers.
const COMMON_STAGES = [
    { key: 'PENDING_OFFER', statuses: ['PENDING_OFFER'], action: 'sendRfp' },
    { key: 'RFP_SENT', statuses: ['RFP_SENT'], action: 'awardTender' },
    { key: 'AWARDED', statuses: ['AWARDED'], action: 'issuePo' },
    { key: 'ORDERED', statuses: ['ORDERED'], action: 'followDelivery' },
];
export const PURCHASE_STAGES = [
    ...COMMON_STAGES,
    { key: 'RECEIVED', statuses: ['RECEIVED', 'STOCKED', 'RESERVED'], action: null },
];
export const OUTSOURCING_STAGES = [
    ...COMMON_STAGES,
    { key: 'WAITING_CONTRACT_START', statuses: ['WAITING_CONTRACT_START'], action: 'startContract' },
    { key: 'RUNNING_CONTRACT', statuses: ['RUNNING_CONTRACT', 'RUNNING_OUTSOURCING_CONTRACT'], action: null },
];
const stageOfStatus = (status, stages) => stages.find((s) => s.statuses.includes(status)) || null;

// filter = { statuses?: string[], sla?: 'ok'|'risk'|'overdue'|'attention', supplier?: string, expiring?: boolean }
// 'attention' = overdue or at risk. Every field that is set must match.
export const compMatchesProcFilter = (comp, filter, settings, nowMs = Date.now()) => {
    if (!filter) return true;
    if (Array.isArray(filter.statuses) && filter.statuses.length > 0 && !filter.statuses.includes((comp && comp.status) || '')) return false;
    if (filter.sla) {
        const st = compSlaState(comp, settings, nowMs).state;
        if (filter.sla === 'attention') { if (st !== 'overdue' && st !== 'risk') return false; }
        else if (st !== filter.sla) return false;
    }
    if (filter.supplier) {
        const a = String((comp && comp.supplierName) || '').trim().toLowerCase();
        if (a !== String(filter.supplier).trim().toLowerCase()) return false;
    }
    if (filter.expiring && !isContractExpiring(comp, nowMs)) return false;
    return true;
};

export const procFilterIsEmpty = (filter) => !filter || (
    !(Array.isArray(filter.statuses) && filter.statuses.length) && !filter.sla && !filter.supplier && !filter.expiring
);

const lineValue = (comp) => (Number(comp.quantity) || 0) * (Number(comp.unitCost) || 0);

const emptyCounts = () => ({ ok: 0, risk: 0, overdue: 0, none: 0, total: 0 });
const bump = (c, state) => { c[state] += 1; c.total += 1; };

// Summary of one track ('purchases' or 'outsourcing') for the dashboard.
// lines: the lines the track's tab shows (so every number here equals what the tab lists).
export const summarizeTrack = (lines, track, settings, nowMs = Date.now()) => {
    const stages = (track === 'outsourcing' ? OUTSOURCING_STAGES : PURCHASE_STAGES).map((s) => ({
        key: s.key, statuses: s.statuses, action: s.action, ...emptyCounts(),
    }));
    const sla = emptyCounts();
    let expiring = 0;
    for (const ln of lines || []) {
        const comp = ln.comp || {};
        const stage = stageOfStatus(comp.status, track === 'outsourcing' ? OUTSOURCING_STAGES : PURCHASE_STAGES);
        const { state } = compSlaState(comp, settings, nowMs);
        if (stage) bump(stages.find((s) => s.key === stage.key), state);
        if (state !== 'none') bump(sla, state);
        if (isContractExpiring(comp, nowMs)) expiring += 1;
    }
    return { track, total: (lines || []).length, stages, sla, expiring };
};

// Open value by supplier for lines that are awarded or on order (what is committed and not yet received).
export const topSuppliersByOpenValue = (lines, limit = 5) => {
    const by = new Map();
    for (const ln of lines || []) {
        const c = ln.comp || {};
        if (c.status !== 'AWARDED' && c.status !== 'ORDERED') continue;
        const name = String(c.supplierName || '').trim();
        if (!name) continue;
        const row = by.get(name.toLowerCase()) || { supplier: name, value: 0, lines: 0 };
        row.value += lineValue(c);
        row.lines += 1;
        by.set(name.toLowerCase(), row);
    }
    return Array.from(by.values()).sort((a, b) => b.value - a.value || a.supplier.localeCompare(b.supplier)).slice(0, limit);
};

// The lines that need someone now, most urgent first: overdue (longest overdue first), then at risk, then expiring contracts.
export const buildActionQueue = (lines, track, settings, nowMs = Date.now(), limit = 8) => {
    const rows = [];
    for (const ln of lines || []) {
        const comp = ln.comp || {};
        const sla = compSlaState(comp, settings, nowMs);
        const expiring = isContractExpiring(comp, nowMs);
        if (sla.state !== 'overdue' && sla.state !== 'risk' && !expiring) continue;
        const stage = stageOfStatus(comp.status, track === 'outsourcing' ? OUTSOURCING_STAGES : PURCHASE_STAGES);
        const rank = sla.state === 'overdue' ? 0 : sla.state === 'risk' ? 1 : 2;
        rows.push({
            track,
            orderId: ln.order && ln.order.id,
            orderNumber: (ln.order && (ln.order.internalOrderNumber || ln.order.id)) || '',
            customerRef: (ln.order && ln.order.customerReferenceNumber) || '',
            customer: (ln.order && ln.order.customerName) || '',
            description: comp.description || '',
            status: comp.status || '',
            action: expiring && sla.state !== 'overdue' && sla.state !== 'risk' ? 'renewContract' : (stage && stage.action) || null,
            state: expiring && rank === 2 ? 'expiring' : sla.state,
            remainingHrs: sla.remainingHrs,
            daysLeft: contractDaysLeft(comp, nowMs),
            rank,
        });
    }
    rows.sort((a, b) => a.rank - b.rank || (a.rank === 2 ? (a.daysLeft - b.daysLeft) : (a.remainingHrs - b.remainingHrs)));
    return rows.slice(0, limit);
};

export const formatHours = (hrs) => {
    const abs = Math.abs(hrs);
    const totalMin = Math.round(abs * 60);
    const d = Math.floor(totalMin / 1440);
    const h = Math.floor((totalMin % 1440) / 60);
    const m = totalMin % 60;
    if (d > 0) return `${d}d ${h}h`;
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m`;
};

// Buying steps wait for the end of the review. All data here is made up.
import test from 'node:test'; import assert from 'node:assert/strict';
import { actionRefusal, STAGES, TEXT } from '../shared/orderStatusRules.js';

const BUYING = ['send-rfp-batch', 'award-tender-batch', 'issue-po-batch'];
const as = (role) => ({ roles: [role], noRole: null, views: {} });
const ROLES = ['admin', 'management', 'procurement', 'sourcing', 'finance', 'sales'];
const ENDED = '2030-01-02T10:00:00.000Z';
const OLD_END_LOG = [{ status: 'TECHNICAL_REVIEW', message: 'Technical study finalized and pushed to Procurement', timestamp: ENDED }];

const ask = (action, from, order, role = 'admin') => actionRefusal(as(role), action, {}, from, order);

const refused = (from, order, label) => {
    for (const action of BUYING) {
        for (const role of ROLES) {
            const r = ask(action, from, order, role);
            const was = typeof from === 'string' && from.trim() ? from.trim().toUpperCase().replace(/[\s-]+/g, '_') : 'LOGGED';
            assert.deepEqual(r, { status: 400, ...TEXT.state(action, was) }, `${label}: ${action} by ${role}`);
        }
    }
};
const allowed = (from, order, label) => {
    for (const action of BUYING) {
        for (const role of ROLES) assert.equal(ask(action, from, order, role), null, `${label}: ${action} by ${role}`);
    }
};

test('refused in LOGGED and TECHNICAL_REVIEW, for every role, in any spelling', () => {
    for (const from of ['LOGGED', 'TECHNICAL_REVIEW', 'logged', ' technical review ', 'Technical-Review']) {
        refused(from, {}, from);
        refused(from, undefined, `${from} without order`);
    }
    // A review that was opened again is a review, whatever ended earlier.
    refused('TECHNICAL_REVIEW', { technicalReviewFinishedAt: ENDED, logs: OLD_END_LOG }, 'opened again');
});

test('a missing, blank or non-text stored status counts as LOGGED', () => {
    for (const from of [undefined, null, '', '   ', 7, {}]) refused(from, {}, `from ${JSON.stringify(from)}`);
});

test('a held record that was not reviewed stays refused', () => {
    for (const before of ['LOGGED', 'TECHNICAL_REVIEW', 'technical review', 'technical-review', ' logged ']) {
        refused('IN_HOLD', { statusBeforeHold: before }, `held after ${before}`);
        refused('in hold', { statusBeforeHold: before, technicalReviewFinishedAt: ENDED }, `held again after ${before}`);
    }
    for (const at of [undefined, null, '']) {
        refused('IN_HOLD', { statusBeforeHold: 'NEGATIVE_MARGIN', technicalReviewFinishedAt: at, logs: OLD_END_LOG }, `held margin block ${at}`);
    }
    refused('IN_HOLD', { statusBeforeHold: 'negative margin' }, 'held margin block, field missing');
});

test('a held record with a later, unknown or unusable status before the hold gets no new refusal', () => {
    const later = STAGES.filter(s => !['LOGGED', 'TECHNICAL_REVIEW', 'NEGATIVE_MARGIN'].includes(s));
    for (const before of [...later, undefined, null, '', '   ', 5, ['LOGGED'], {}, 'IN_HOLD', 'something else']) {
        allowed('IN_HOLD', { statusBeforeHold: before }, `held after ${JSON.stringify(before)}`);
    }
    allowed('IN_HOLD', { statusBeforeHold: 'NEGATIVE_MARGIN', technicalReviewFinishedAt: ENDED }, 'held margin block, reviewed');
    allowed('IN_HOLD', {}, 'held, nothing recorded');
});

test('margin block: refused until the review ended, possible afterwards; only the field tells', () => {
    refused('NEGATIVE_MARGIN', {}, 'field missing');
    refused('negative margin', { technicalReviewFinishedAt: null }, 'field null');
    refused('NEGATIVE_MARGIN', { technicalReviewFinishedAt: '', logs: OLD_END_LOG }, 'field blank, old log left over');
    allowed('NEGATIVE_MARGIN', { technicalReviewFinishedAt: ENDED }, 'reviewed');
    allowed('NEGATIVE_MARGIN', { technicalReviewFinishedAt: ENDED, logs: [{ status: 'NEGATIVE_MARGIN' }] }, 'reviewed, later log');
});

test('statusBeforeHold is ignored off hold, and without an order only the stored status is looked at', () => {
    allowed('WAITING_SUPPLIERS', { statusBeforeHold: 'LOGGED' }, 'released long ago');
    allowed('WAITING_FACTORY', { statusBeforeHold: 'TECHNICAL_REVIEW' }, 'released');
    allowed('NEGATIVE_MARGIN', { statusBeforeHold: 'LOGGED', technicalReviewFinishedAt: ENDED }, 'reviewed margin block');
    for (const order of [undefined, null]) {
        allowed('IN_HOLD', order, 'held without order');
        allowed('NEGATIVE_MARGIN', order, 'margin block without order');
    }
});

test('every other status keeps buying possible as before', () => {
    for (const from of STAGES.filter(s => !['LOGGED', 'TECHNICAL_REVIEW', 'NEGATIVE_MARGIN', 'IN_HOLD', 'REJECTED'].includes(s))) {
        allowed(from, {}, from);
        allowed(from, undefined, `${from} without order`);
    }
    allowed('waiting suppliers', { technicalReviewFinishedAt: ENDED, logs: OLD_END_LOG }, 'normal buying after review');
});

test('other actions behave as before', () => {
    for (const from of ['LOGGED', 'TECHNICAL_REVIEW']) {
        assert.equal(ask('some-other-action', from, {}), null);
        assert.equal(ask('add-component', from, {}), null);
        assert.equal(ask('finalize-study', from, {}), null);
        assert.equal(ask('upload-cost-sheet', from, {}), null);
        assert.equal(ask('start-production', from, {}).status, 400);
    }
    assert.equal(ask('toggle-hold', 'NEGATIVE_MARGIN', {}), null);
    assert.equal(ask('confirm-delivery', 'LOGGED', {}), null);
});

test('the role rules still answer first, and payload and order are not changed', () => {
    const order = Object.freeze({ statusBeforeHold: 'LOGGED', technicalReviewFinishedAt: '', logs: Object.freeze([]) });
    const payload = Object.freeze({ ids: Object.freeze(['made-up-1']) });
    for (const action of BUYING) {
        const r = actionRefusal(as('procurement'), action, payload, 'IN_HOLD', order);
        assert.equal(r.status, 400);
        assert.ok(r.error && r.errorAr);
        assert.equal(actionRefusal({ roles: [], noRole: null, views: {} }, action, payload, 'LOGGED', order).status, 400);
        assert.equal(actionRefusal({ roles: [], noRole: 'No role.', views: {} }, action, payload, 'LOGGED', order).status, 400);
    }
    assert.equal(actionRefusal(as('nobody'), 'toggle-hold', { hold: true }, 'LOGGED', {}).status, 403);
});

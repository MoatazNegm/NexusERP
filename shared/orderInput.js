// R38 B9 (v1.0001305): order form input rules shared by the server (generic order create and edit) and the New Order screen,
// so the screen refuses exactly what the server refuses, with the same text.
import { isInternalStockOrder } from './orderMoney.js';

// A customer name as the duplicate PO reference rule compares it: trimmed, every run of white space (doubled spaces, tabs,
// line breaks) read as one space, lower case. Only the COMPARISON is normalised: the stored name is never changed (wallets and
// receivables find the customer by the exact stored name).
export const orderCustomerKey = (name) => String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

// A customer PO reference as the rule compares it (unchanged since v1.0001296): trimmed, lower case. An empty reference is the
// value "(empty)": a customer can have only one not-rejected order without a reference.
export const orderRefKey = (ref) => String(ref ?? '').trim().toLowerCase();

// The other order that makes this reference a duplicate: not REJECTED, not the order itself, same customer and same reference
// (both compared as above). A blank customer is never a duplicate (such an order is refused for its missing customer instead).
export const duplicateOrderOf = (orders, ref, customerName, ownId) => {
    const cust = orderCustomerKey(customerName);
    if (!cust) return undefined;
    const r = orderRefKey(ref);
    return (orders || []).find(o => o && o.id !== ownId && o.status !== 'REJECTED' &&
        orderCustomerKey(o.customerName) === cust && orderRefKey(o.customerReferenceNumber) === r);
};

// The same, but only where the two customer names differ in white space alone (trim and lower case alone do not match them).
// The order edit uses it in front of its older exact check, which it leaves as it was.
export const whitespaceDuplicateOrderOf = (orders, ref, customerName, ownId) => {
    const other = duplicateOrderOf(orders, ref, customerName, ownId);
    if (!other) return undefined;
    const plain = (s) => String(s ?? '').trim().toLowerCase();
    return plain(other.customerName) === plain(customerName) ? undefined : other;
};

// The server's duplicate refusal text (unchanged wording).
export const duplicateOrderRefusal = (ref, customerName) =>
    `Duplicate PO reference "${String(ref ?? '').trim() || '(empty)'}" already exists for customer "${String(customerName ?? '').trim()}".`;

// R38 B9 (decision 2 of QUEUE-PLAN-R38): every order names its customer, except an internal stock order (customer "Internal
// Stock" or a STOCK- reference). The screen and the server refuse with this text.
export const CUSTOMER_REQUIRED = 'Customer name is required: an order must name its customer (an internal stock order uses the Stock tab).';
export const CUSTOMER_REQUIRED_AR = 'اسم العميل مطلوب: يجب أن يذكر الأمر اسم العميل (أمر المخزون الداخلي يُسجَّل من تبويب المخزون).';
export const orderCustomerMissing = (order) => !!order && !isInternalStockOrder(order) && !String(order.customerName ?? '').trim();

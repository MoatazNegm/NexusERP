// ERP-LIVE-ROLES-EMPTY (v1.0001328): the Arabic text of the role refusals. The server answers these refusals in English (error); a
// small response hook in server.js adds errorAr from this file when the answer has none, so every role refusal (the 18 gated order
// actions, Rollback / PUT to Logged, the order lock, supplier payments / refunds, customer money, margin release, no role at all)
// comes in English and Arabic. A text not listed here is answered as before (English only).
import { ROLLBACK_TO_LOGGED_DENIED } from './orderPermissions.js';
import { ORDER_HOLD_NOTE } from './orderHoldRules.js';

const EXACT = new Map([
    ['refused: technical review is for tech1/planner1', 'مرفوض: المراجعة الفنية من صلاحية التخطيط (planning) فقط.'],
    ['refused: procurement role required', 'مرفوض: يلزم دور المشتريات (procurement).'],
    ['refused: no permission to cancel a supplier PO', 'مرفوض: لا صلاحية لك لإلغاء أمر شراء من المورد.'],
    ['refused: reception is for inv1', 'مرفوض: الاستلام من صلاحية المخزن (inventory) فقط.'],
    ['refused: invoicing is finance', 'مرفوض: إصدار الفاتورة من صلاحية المالية (finance) فقط.'],
    ['refused: wrong role: payments are finance', 'مرفوض: دور غير مناسب: المدفوعات من صلاحية المالية (finance) فقط.'],
    ['refused: wrong role: cancelling a payment is finance', 'مرفوض: دور غير مناسب: إلغاء الدفعة من صلاحية المالية (finance) فقط.'],
    ['refused: wrong role: dispatch receipt approval is finance', 'مرفوض: دور غير مناسب: اعتماد استلام الشحنة من صلاحية المالية (finance) فقط.'],
    ['refused: no permission to cancel / delete', 'مرفوض: لا صلاحية لك للإلغاء أو الحذف.'],
    ['refused: ' + ROLLBACK_TO_LOGGED_DENIED, 'مرفوض: لا صلاحية لك لإرجاع الأمر إلى حالة التسجيل (Logged)؛ يسمح بذلك فقط للأدوار التي يمكنها إلغاء الأمر (إدارة الأوامر، التخطيط، المبيعات، المالية، الإدارة، المسؤول).'],
    ['Unauthorized: Only an admin can hard delete an order', 'غير مصرح: الحذف النهائي للأمر مسموح للمسؤول (admin) فقط.'],
    ['refused: wrong role: allocating payments is finance', 'مرفوض: دور غير مناسب: تخصيص المدفوعات من صلاحية المالية (finance) فقط.'],
    ['refused: wrong role: supplier refunds are finance', 'مرفوض: دور غير مناسب: مرتجعات الموردين من صلاحية المالية (finance) أو الإدارة أو المسؤول فقط.'],
    ['Only management can release a margin block', 'فك حجز الهامش السالب من صلاحية الإدارة (management) أو المسؤول فقط.'],
    ['This order is locked: it has passed Technical Review and can no longer be edited.', 'هذا الأمر مقفل: اجتاز المراجعة الفنية ولم يعد من الممكن تعديله.'],
    ['This order is locked: it has passed Technical Review and can no longer be edited.' + ORDER_HOLD_NOTE.en, 'هذا الأمر مقفل: اجتاز المراجعة الفنية ولم يعد من الممكن تعديله.' + ORDER_HOLD_NOTE.ar], // t99b
    // v1.0001349 (ERP-CONSUME-NO-ROLEGATE, ERP-1339-O4)
    ['refused: factory role required (Factory Build)', 'مرفوض: يلزم دور المصنع (factory) - شاشة التصنيع.'],
    ['Refused: your role may not change the lines or prices of an order (Order Management). Nothing was changed.', 'مرفوض: دورك لا يسمح بتغيير بنود الأمر أو أسعارها (إدارة الطلبات). لم يتغير شيء.'],
    ['Refused: your role may not create orders (Order Management). Nothing was created.', 'مرفوض: دورك لا يسمح بإنشاء الطلبات (إدارة الطلبات). لم يتم إنشاء أي شيء.'], // ERP-ORDER-CREATE-NOGATE
    ['refused: wrong role: merging customers is for crm / finance / management / admin', 'مرفوض: دور غير مناسب: دمج العملاء من صلاحية علاقات العملاء أو المالية أو الإدارة أو المسؤول فقط.'],
]);

const WHAT_AR = [
    [/^a customer wallet transfer$/, () => 'تحويل محفظة العميل'],
    [/^a customer advance$/, () => 'دفعة مقدمة من العميل'],
    [/^a customer refund$/, () => 'رد مبلغ إلى العميل'],
    [/^paying from the customer wallet$/, () => 'الدفع من محفظة العميل'],
    [/^a direct payment from a customer to a supplier$/, () => 'الدفع المباشر من عميل إلى مورد'],
    [/^a reversal of a direct payment$/, () => 'عكس الدفع المباشر'],
    [/^changing the customer wallet \((.*)\)$/, (m) => `تغيير محفظة العميل (${m[1]})`],
    [/^changing the order payments \((.*)\)$/, (m) => `تغيير مدفوعات الأمر (${m[1]})`],
    [/^a customer (payment|refund|advance|wallet transfer) ledger entry$/, () => 'قيد في دفتر الأستاذ لأموال عميل'],
];
const ROLE_AR = { crm: 'علاقات العملاء', finance: 'المالية', management: 'الإدارة', admin: 'المسؤول' };
const whatAr = (w) => {
    for (const [re, f] of WHAT_AR) { const m = re.exec(w); if (m) return f(m); }
    return `"${w}"`;
};
const listAr = (l) => l.split(' / ').map(x => ROLE_AR[x.trim()] || x.trim()).join(' أو ');

// customerMoneyGate (server.js): 'refused: wrong role: <what> is for <a / b>; <who> (role <roles>) is refused'
const RE_MONEY = /^refused: wrong role: (.+) is for ([a-z /_]+); (.+) \(role (.*)\) is refused$/;
// no role at all (server.js NO_ROLE_REFUSAL)
const RE_NOROLE = /^Refused: your user (.+) has no role assigned, so it may not do this\. Ask an admin to assign a role to your user \(Settings > Users\)\. Nothing was changed\.$/;
// ledgerFixGate (server.js): reverse / correct of a ledger entry
const RE_LEDGERFIX = /^Refused: ledger entries are reversed or corrected by finance \/ management \/ admin; (.+) \(role (.*)\) is refused\.$/;

export const roleRefusalAr = (en) => {
    if (typeof en !== 'string' || !en) return null;
    if (EXACT.has(en)) return EXACT.get(en);
    let m = RE_NOROLE.exec(en);
    if (m) return `مرفوض: المستخدم ${m[1]} ليس له أي دور، فلا يمكنه القيام بهذا. اطلب من المسؤول (admin) أن يعيّن دوراً لمستخدمك (الإعدادات > المستخدمون). لم يتغير شيء.`;
    m = RE_MONEY.exec(en);
    if (m) return `مرفوض: دور غير مناسب: ${whatAr(m[1])} من صلاحية ${listAr(m[2])} فقط؛ ${m[3]} (الدور ${m[4] || 'لا يوجد'}) مرفوض.`;
    m = RE_LEDGERFIX.exec(en);
    if (m) return `مرفوض: عكس قيود دفتر الأستاذ أو تصحيحها من صلاحية المالية أو الإدارة أو المسؤول فقط؛ ${m[1]} (الدور ${m[2] === 'none' ? 'لا يوجد' : m[2]}) مرفوض.`;
    return null;
};

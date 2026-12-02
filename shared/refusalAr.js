// R36 round 3n (LIMITS-coder-20 7A): the Arabic text of the void refusals that remain after the round 3n replay rule (cancel-payment
// on an order moved to another customer). The server answers in English; the Finance screen shows this Arabic text instead when the
// screen language is Arabic. Other refusals keep their English text (an older fault, reported, not changed here).
const RE_MANY = /^Refused: voiding payment (\S+) of PO (\S+) takes back ([\d.,]+) L\.E\. from a customer general wallet, but this order moved money to the general wallets of more than one customer/;
const RE_SHORT = /^Refused: voiding payment (\S+) of PO (\S+) takes back ([\d.,]+) L\.E\. from the general wallet of customer (.+) \(this order's own rows put that money there\), but that wallet holds only ([\d.,]+) L\.E\. now\./;

// R36 round 3o (LIMITS-coder-21 7A, 7B): the refusal names WHY the order's rows could not tie the money ('... whose money that is - WHY.')
const WHY_AR = [
    [/^an earlier void of this order \(receipt (\S+)\) took money back from customer general wallets and its record does not say how much came from which customer$/, (r) => `إلغاء سابق لدفعة على هذا الأمر (الإيصال ${r[1]}) استرد أموالاً من المحافظ العامة للعملاء ولا يبيّن سجله كم استُرد من كل عميل`],
    [/^money that an earlier cancel of this order left in a customer general wallet is involved$/, () => 'توجد أموال تركها إلغاء سابق لهذا الأمر في المحفظة العامة لعميل'],
    [/^the order is a blanket contract or a call-off$/, () => 'الأمر عقد إطاري أو طلب سحب منه'],
    [/^the order is in a foreign currency$/, () => 'الأمر بعملة أجنبية وليس بالجنيه المصري'],
    [/^the payment was paid \(partly\) from a customer wallet and the order is cancelled$/, () => 'الدفعة دُفعت كلها أو بعضها من محفظة العميل والأمر ملغى'],
    [/^a payment of this order is a wallet transfer$/, () => 'إحدى دفعات هذا الأمر تحويل بين المحافظ'],
    [/^two payments of this order were recorded within 1 second of each other, so their rows cannot be told apart$/, () => 'سُجّلت دفعتان على هذا الأمر بفارق أقل من ثانية، فلا يمكن التمييز بين سجلاتهما'],
    [/^the surplus rows of one payment name more than one customer$/, () => 'سجلات الفائض لدفعة واحدة تذكر أكثر من عميل'],
    [/^a payment's own surplus row does not match what the order's payments give it$/, () => 'سجل الفائض الخاص بإحدى الدفعات لا يطابق ما تعطيه لها دفعات الأمر'],
    [/^the surplus the order records does not match its payments$/, () => 'الفائض المسجل على الأمر لا يطابق دفعاته'],
    [/^a customer holds less of this order's money than its payments' surplus$/, () => 'يحتفظ عميل من أموال هذا الأمر بأقل من فائض دفعاته'],
    [/^the paid money the cancel moved is not tied to one customer$/, () => 'الأموال المدفوعة التي حوّلها الإلغاء غير مرتبطة بعميل واحد'],
    [/^a customer holds money of this order that no payment's surplus explains$/, () => 'يحتفظ عميل بأموال من هذا الأمر لا يفسرها فائض أي دفعة'],
    [/^the parts do not add up to what the void takes back$/, () => 'الأجزاء لا تساوي ما يسترده الإلغاء'],
    // ERP-R36-SURPLUSVOID (v1.0001281): the payer's own surplus case, when a part of the surplus is not the payer's
    [/^a part of the surplus this void takes back is held by another customer than the one whose wallet paid it$/, () => 'جزء من الفائض الذي يسترده الإلغاء موجود في المحفظة العامة لعميل غير العميل الذي دفعت محفظته هذه الدفعة'],
    // ERP-R36-SURPLUSVOID2 (v1.0001282): the payment's own wallet parts (general / project) do not add up to its wallet part
    [/^the payment's wallet parts do not add up to its wallet part$/, () => 'أجزاء المحافظ المسجلة على الدفعة لا تساوي الجزء المدفوع من المحفظة'],
];
// ERP-R36-SURPLUSVOID2 (v1.0001282): the payer's own-surplus void must put project money back from the payer's general wallet,
// which no longer holds it
const RE_PROJBACK = /^Refused: voiding payment (\S+) of PO (\S+) puts back ([\d.,]+) L\.E\. into the project wallet of customer (.+?) that paid it; ([\d.,]+) L\.E\. of that must come from the general wallet of customer (.+?) \(this payment's own surplus went there\), but that wallet holds only ([\d.,]+) L\.E\. now\./;
const RE_WHY = /so its rows do not say whose money that is - (.+?)\. Nothing was voided\./;
const whyArabic = (s) => {
    const w = s.match(RE_WHY);
    if (!w) return '';
    for (const [re, f] of WHY_AR) { const r = w[1].match(re); if (r) return ` - ${f(r)}`; }
    return '';
};

// R36 round 3q (LIMITS-coder-23 7B): the void of a wallet-paid payment on a cancelled moved order whose payer or holder the rows do not tie
const RE_UNTIED = /^Refused: voiding payment (\S+) of PO (\S+) gives back ([\d.,]+) L\.E\. that was paid from a customer wallet on this cancelled order, but the order's rows do not say for certain (.+?)\. Nothing was voided\./;
const UNTIED_AR = {
    "which customer's wallet paid it": 'أي عميل دفعت محفظته هذا المبلغ',
    "which customer's general wallet the cancel credited": 'أي محفظة عامة لعميل أضاف إليها الإلغاء هذا المبلغ',
    'where the wallet part is now': 'أين يوجد جزء المحفظة الآن',
};

export const arabicVoidRefusal = (msg) => {
    const s = String(msg || '');
    let m = s.match(RE_UNTIED);
    if (m && UNTIED_AR[m[4]]) return `مرفوض: إلغاء الدفعة ${m[1]} على أمر الشراء ${m[2]} يعيد ${m[3]} ج.م دُفعت من محفظة عميل على هذا الأمر الملغى، لكن سجلات الأمر لا تبيّن بشكل مؤكد ${UNTIED_AR[m[4]]}. لم يُلغَ شيء.`;
    m = s.match(RE_MANY);
    if (m) return `مرفوض: إلغاء الدفعة ${m[1]} على أمر الشراء ${m[2]} يسترد ${m[3]} ج.م من المحفظة العامة لعميل، لكن هذا الأمر حوّل أموالاً إلى المحافظ العامة لأكثر من عميل (نُقل إلى عميل آخر)، ولا تبيّن سجلاته لمن هذه الأموال${whyArabic(s)}. لم يُلغَ شيء. أعد الأمر إلى العميل الذي يملك هذه الأموال، أو اطلب من المالية تسويتها بتحويل بين المحافظ أولاً.`;
    m = s.match(RE_PROJBACK);
    if (m) return `مرفوض: إلغاء الدفعة ${m[1]} على أمر الشراء ${m[2]} يعيد ${m[3]} ج.م إلى محفظة المشروع للعميل ${m[4]} التي دفعتها؛ ويجب أن يأتي ${m[5]} ج.م من ذلك من المحفظة العامة للعميل ${m[6]} (ذهب إليها فائض هذه الدفعة نفسها)، لكن هذه المحفظة لا تحتوي الآن إلا على ${m[7]} ج.م. لم يُلغَ شيء. أضف المبلغ الناقص إلى هذه المحفظة أولاً، أو اطلب من المالية تصحيح الدفعة بطريقة أخرى.`;
    m = s.match(RE_SHORT);
    if (m) return `مرفوض: إلغاء الدفعة ${m[1]} على أمر الشراء ${m[2]} يسترد ${m[3]} ج.م من المحفظة العامة للعميل ${m[4]} (سجلات هذا الأمر نفسها وضعت هذه الأموال هناك)، لكن هذه المحفظة لا تحتوي الآن إلا على ${m[5]} ج.م. لم يُلغَ شيء. أضف المبلغ الناقص إلى هذه المحفظة أولاً، أو اطلب من المالية تصحيح الدفعة بطريقة أخرى.`;
    return null;
};

// the message to show: Arabic for the refusals above on an Arabic screen, else the server text as it is
export const voidRefusalText = (msg, language) => (language === 'ar' ? (arabicVoidRefusal(msg) || msg) : msg);

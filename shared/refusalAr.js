// R36 round 3n (LIMITS-coder-20 7A): the Arabic text of the void refusals that remain after the round 3n replay rule (cancel-payment
// on an order moved to another customer). The server answers in English; the Finance screen shows this Arabic text instead when the
// screen language is Arabic. Other refusals keep their English text (an older fault, reported, not changed here).
const RE_MANY = /^Refused: voiding payment (\S+) of PO (\S+) takes back ([\d.,]+) L\.E\. from a customer general wallet, but this order moved money to the general wallets of more than one customer/;
const RE_SHORT = /^Refused: voiding payment (\S+) of PO (\S+) takes back ([\d.,]+) L\.E\. from the general wallet of customer (.+) \(this order's own rows put that money there\), but that wallet holds only ([\d.,]+) L\.E\. now\./;

export const arabicVoidRefusal = (msg) => {
    const s = String(msg || '');
    let m = s.match(RE_MANY);
    if (m) return `مرفوض: إلغاء الدفعة ${m[1]} على أمر الشراء ${m[2]} يسترد ${m[3]} ج.م من المحفظة العامة لعميل، لكن هذا الأمر حوّل أموالاً إلى المحافظ العامة لأكثر من عميل (نُقل إلى عميل آخر)، ولا تبيّن سجلاته لمن هذه الأموال. لم يُلغَ شيء. أعد الأمر إلى العميل الذي يملك هذه الأموال، أو اطلب من المالية تسويتها بتحويل بين المحافظ أولاً.`;
    m = s.match(RE_SHORT);
    if (m) return `مرفوض: إلغاء الدفعة ${m[1]} على أمر الشراء ${m[2]} يسترد ${m[3]} ج.م من المحفظة العامة للعميل ${m[4]} (سجلات هذا الأمر نفسها وضعت هذه الأموال هناك)، لكن هذه المحفظة لا تحتوي الآن إلا على ${m[5]} ج.م. لم يُلغَ شيء. أضف المبلغ الناقص إلى هذه المحفظة أولاً، أو اطلب من المالية تصحيح الدفعة بطريقة أخرى.`;
    return null;
};

// the message to show: Arabic for the refusals above on an Arabic screen, else the server text as it is
export const voidRefusalText = (msg, language) => (language === 'ar' ? (arabicVoidRefusal(msg) || msg) : msg);

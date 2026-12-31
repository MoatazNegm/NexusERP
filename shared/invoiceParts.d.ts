export interface InvoicePart { lineId: string; description: string; unit: string; qty: number; pricePerUnit: number; taxPercent: number; net: number; vat: number; wht: number }
export type InvoiceQuote = { ok: true; parts: InvoicePart[]; net: number; vat: number; amount: number; wht: number } | { ok: false; code: string; lineId?: string; asked?: number; open?: number };
export declare function quote(order: any, invoices: any[], ask?: { lineId: string; qty: number }[] | null): InvoiceQuote;

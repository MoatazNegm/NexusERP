export declare function supplierPurchases(orders: any[]): { key: string; supplierId: string; supplierName: string; poNumber: string; reference: string; lines: any[]; parts: any[] }[];
export function poKeyOfRow(row: { id: string; orderId: string; supplierId: string; poNumber: string }): string;

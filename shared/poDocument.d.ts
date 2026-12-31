export declare function poReceiverOf(part: any, suppliers: readonly any[] | null | undefined): any;
export declare function poDocumentOf(order: any, part: any, suppliers: readonly any[] | null | undefined): { refusal?: 'NO_SUPPLIER' | 'NO_PARTS'; entries?: { line: any; part: any; supplier: any }[]; ids?: any[] };

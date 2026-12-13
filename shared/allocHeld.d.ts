export declare const isTakenFromStockEntry: (c: any) => boolean;
export declare const ownRowAllocIndex: (orders: any[]) => Map<string, number>;
export declare const heldAwayQty: (index: Map<string, number>, order: any, comp: any) => number;
export declare const poReleasedQty: (comp: any) => number;
export declare const releasedLotAfter: (stored: any, newQty: any) => { stored: any; lot: number; q: number; rel: number; over: number } | null;
export declare const settleReleasedRaise: (storedOrder: any, order: any) => number;
export declare const poReleasedRaiseRefusal: (storedOrder: any, newItems: any[]) => { error: string; errorAr: string } | null;

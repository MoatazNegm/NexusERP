export declare const orderCustomerKey: (name: unknown) => string;
export declare const orderRefKey: (ref: unknown) => string;
export declare function duplicateOrderOf<T extends { id?: string; status?: string; customerName?: string; customerReferenceNumber?: string }>(orders: readonly T[] | undefined | null, ref: unknown, customerName: unknown, ownId: string | null | undefined): T | undefined;
export declare function whitespaceDuplicateOrderOf<T extends { id?: string; status?: string; customerName?: string; customerReferenceNumber?: string }>(orders: readonly T[] | undefined | null, ref: unknown, customerName: unknown, ownId: string | null | undefined): T | undefined;
export declare const duplicateOrderRefusal: (ref: unknown, customerName: unknown) => string;
export declare const CUSTOMER_REQUIRED: string;
export declare const CUSTOMER_REQUIRED_AR: string;
export declare const orderCustomerMissing: (order: { customerName?: unknown; customerReferenceNumber?: unknown } | null | undefined) => boolean;

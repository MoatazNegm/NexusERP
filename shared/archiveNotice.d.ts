export declare const toHeader: (missing: string[], onlySandbox?: boolean) => string;
export declare const fromHeader: (header: string | null) => { count: number; names: string[]; onlySandbox?: boolean } | null;
export declare const noticeText: (missing: { count: number; names: string[]; onlySandbox?: boolean }, language: string) => string;

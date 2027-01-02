export declare const toHeader: (missing: string[]) => string;
export declare const fromHeader: (header: string | null) => { count: number; names: string[] } | null;
export declare const noticeText: (missing: { count: number; names: string[] }, language: string) => string;

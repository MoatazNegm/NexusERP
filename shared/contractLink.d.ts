export interface ContractStore { contracts: any[] | null | undefined; orders: any[] | null | undefined; }
export declare function namesContract(order: any, store: ContractStore): boolean;
export declare function marginBlanket(order: any, store: ContractStore): boolean;
export declare function reopenIsBlanket(order: any, store: ContractStore): boolean;

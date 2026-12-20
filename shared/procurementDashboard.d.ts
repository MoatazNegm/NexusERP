export type SlaState = 'ok' | 'risk' | 'overdue' | 'none';
export interface ProcLine { item: any; comp: any; order: any }
export interface ProcFilter {
  statuses?: string[];
  sla?: 'ok' | 'risk' | 'overdue' | 'attention';
  supplier?: string;
  expiring?: boolean;
}
export interface StageSummary { key: string; statuses: string[]; action: string | null; ok: number; risk: number; overdue: number; none: number; total: number }
export interface TrackSummary {
  track: 'purchases' | 'outsourcing';
  total: number;
  stages: StageSummary[];
  sla: { ok: number; risk: number; overdue: number; none: number; total: number };
  expiring: number;
}
export interface ActionRow {
  track: 'purchases' | 'outsourcing';
  orderId: string;
  orderNumber: string;
  customerRef: string;
  customer: string;
  description: string;
  status: string;
  action: string | null;
  state: SlaState | 'expiring';
  remainingHrs: number;
  daysLeft: number | null;
  rank: number;
}
export const SLA_RISK_FRACTION: number;
export const CONTRACT_EXPIRY_DAYS: number;
export const PURCHASE_STAGES: Array<{ key: string; statuses: string[]; action: string | null }>;
export const OUTSOURCING_STAGES: Array<{ key: string; statuses: string[]; action: string | null }>;
export function slaLimitHrs(status: string | undefined, settings: any): number;
export function compSlaState(comp: any, settings: any, nowMs?: number): { state: SlaState; limitHrs: number; elapsedHrs: number; remainingHrs: number };
export function contractEndDate(comp: any): Date | null;
export function contractDaysLeft(comp: any, nowMs?: number): number | null;
export function isContractExpiring(comp: any, nowMs?: number): boolean;
export function compMatchesProcFilter(comp: any, filter: ProcFilter | null | undefined, settings: any, nowMs?: number): boolean;
export function procFilterIsEmpty(filter: ProcFilter | null | undefined): boolean;
export function summarizeTrack(lines: ProcLine[], track: 'purchases' | 'outsourcing', settings: any, nowMs?: number): TrackSummary;
export function topSuppliersByOpenValue(lines: ProcLine[], limit?: number): Array<{ supplier: string; value: number; lines: number }>;
export function buildActionQueue(lines: ProcLine[], track: 'purchases' | 'outsourcing', settings: any, nowMs?: number, limit?: number): ActionRow[];
export function formatHours(hrs: number): string;

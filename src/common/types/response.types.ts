export interface EventResponse {
  decision: 'APPROVE' | 'HOLD' | 'DECLINE' | 'ACK';
  reason_codes: string[];
  matched_rules: string[];
  actions: Array<{ type: 'FREEZE'; account_id: string }>;
  balance_after?: number;
  facts?: Record<string, unknown>;
  explanation?: string;
}

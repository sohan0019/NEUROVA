export interface CompiledRule {
  id: string;
  priority: number;
  enabled: boolean;
  when: Condition;
  then: { decision: 'APPROVE' | 'HOLD' | 'DECLINE'; reason: string; freeze?: boolean };
  stop: boolean;
}

export type Condition =
  | { fact: string; op: string; value?: unknown }
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition };

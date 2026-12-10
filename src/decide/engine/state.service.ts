import { Injectable } from '@nestjs/common';
import { NightEvent } from '../../common/types/event.types';
import { CompiledRule } from '../../common/types/rule.types';
import { EventResponse } from '../../common/types/response.types';

export interface Outcome { status: number; body: EventResponse | { error: string } }
export interface PendingEvent {
  event: NightEvent;
  fingerprint: string;
  resolve: (outcome: Outcome) => void;
  promise: Promise<Outcome>;
}
export interface OpenHold {
  refSeq: number;
  accountId: string;
  amount: number;
  internalTarget?: string;
  open: boolean;
}
export interface NightState {
  sessionId: string;
  accounts: Map<string, { customerId: string; balance: number }>;
  rules: { default: { decision: 'APPROVE' | 'HOLD' | 'DECLINE'; reason: string }; rules: CompiledRule[] } | null;
  gapTimeoutMs: number;
  holdCapacityPerHour: number;
  history: NightEvent[];
  frozen: Set<string>;
  confirmedFraudPayees: Set<string>;
  beneficiaryAdds: NightEvent[];
  holds: Map<number, OpenHold>;
  hourHolds: Map<string, number>;
  completed: Map<number, { fingerprint: string; outcome: Outcome }>;
  pending: Map<number, PendingEvent>;
  inFlight: Map<number, PendingEvent>;
  nextSeq: number;
  pumping: boolean;
  gapSince: number | null;
  wakeGap?: () => void;
}

@Injectable()
export class StateService {
  private readonly nights = new Map<string, NightState>();

  get(sessionId: string): NightState | undefined { return this.nights.get(sessionId); }
  create(state: NightState): void { this.nights.set(state.sessionId, state); }
}

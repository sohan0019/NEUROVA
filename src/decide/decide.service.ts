import { Injectable } from '@nestjs/common';
import { NightEvent } from '../common/types/event.types';
import { EventResponse } from '../common/types/response.types';
import { BalanceService } from './engine/balance.service';
import { EventOrderingService } from './engine/event-ordering.service';
import { FactsService } from './engine/facts.service';
import { RuleCompilerService, Ruleset } from './engine/rule-compiler.service';
import { RuleEvaluatorService } from './engine/rule-evaluator.service';
import { NightState, Outcome } from './engine/state.service';
import { StateService } from './engine/state.service';

const TYPES = new Set(['ANALYST_VERDICT','BENEFICIARY_ADD','BILL_PAY','CARD_TXN','DEVICE_CHANGE','LOGIN','MFS_CASHOUT','PASSWORD_RESET','REMITTANCE_IN','RULES_UPDATE','SALARY_CREDIT','SESSION_END','SESSION_START','SIM_SWAP','TRANSFER']);
const OUT = new Set(['TRANSFER','MFS_CASHOUT','CARD_TXN','BILL_PAY']);
const IN = new Set(['SALARY_CREDIT','REMITTANCE_IN']);
const CUSTOMER_TYPES = new Set(['BENEFICIARY_ADD','BILL_PAY','CARD_TXN','DEVICE_CHANGE','LOGIN','MFS_CASHOUT','PASSWORD_RESET','REMITTANCE_IN','SALARY_CREDIT','SIM_SWAP','TRANSFER']);
const SEGMENTS = new Set(['STUDENT','SALARIED','BUSINESS','ELDERLY','EXPAT_FAMILY','GENERAL']);
const AGE_BANDS = new Set(['18-25','26-35','36-45','46-59','60+']);
const RAILS = new Set(['NPSB','BEFTN','RTGS','INTERNAL']);
const ACCOUNT_RE = /^A-[A-Za-z0-9-]+$/;
const isoTs = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+06:00$/;

function err(status: number, code: string): Outcome { return { status, body: { error: code } }; }
function isObject(v: unknown): v is Record<string, any> { return v !== null && typeof v === 'object' && !Array.isArray(v); }
function requiredString(o: any, key: string): boolean { return typeof o?.[key] === 'string' && o[key].length > 0; }
function integer(v: unknown): boolean { return typeof v === 'number' && Number.isSafeInteger(v); }
function fieldString(o: any, key: string): string | null { if (o?.[key] === undefined || o?.[key] === null) return 'MISSING_FIELD'; return typeof o[key] === 'string' ? null : 'INVALID_FIELD'; }
function dateOnly(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
function timestamp(v: unknown): v is string {
  if (typeof v !== 'string' || !isoTs.test(v)) return false;
  const local = v.slice(0, 19);
  const d = new Date(`${local}Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 19) === local;
}
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (isObject(v)) return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

@Injectable()
export class DecideService {
  constructor(
    private readonly states: StateService,
    private readonly ordering: EventOrderingService,
    private readonly compiler: RuleCompilerService,
    private readonly evaluator: RuleEvaluatorService,
    private readonly facts: FactsService,
    private readonly balances: BalanceService,
  ) {}

  async decide(input: unknown): Promise<Outcome> {
    if (!isObject(input)) return err(400, 'MALFORMED_JSON');
    const event = input as NightEvent;
    const validation = this.validate(event);
    if (validation) return validation;
    if (event.type === 'SESSION_START') return this.start(event);
    const state = this.states.get(event.session_id);
    if (!state) return err(400, 'UNKNOWN_SESSION');
    const unknownAccount = this.validateAccountReferences(state, event);
    if (unknownAccount) return unknownAccount;
    return this.ordering.submit(state, event, e => this.process(state, e));
  }

  private validate(e: NightEvent): Outcome | null {
    if (!isObject(e)) return err(400, 'MALFORMED_JSON');
    for (const k of ['session_id','seq','type','ts','received_at']) if (e[k] === undefined || e[k] === null) return err(400, 'MISSING_FIELD');
    if (typeof e.session_id !== 'string' || !e.session_id.length || typeof e.type !== 'string' || !integer(e.seq) || e.seq < 1 || !timestamp(e.ts) || !timestamp(e.received_at)) return err(400, 'INVALID_FIELD');
    if (Date.parse(e.received_at) < Date.parse(e.ts)) return err(400, 'INVALID_FIELD');
    if (!TYPES.has(e.type)) return err(400, 'UNKNOWN_TYPE');
    if (e.type === 'SESSION_START' && e.seq !== 1) return err(400, 'INVALID_FIELD');
    if (e.type !== 'SESSION_START' && e.seq === 1) return err(400, 'INVALID_FIELD');
    if (CUSTOMER_TYPES.has(e.type)) {
      if (!isObject(e.customer)) return err(400, 'MISSING_FIELD');
      const c = e.customer as any;
      for (const k of ['id','segment','age_band','home_geo']) { const problem = fieldString(c, k); if (problem) return err(400, problem); }
      for (const k of ['account_age_days','last_active_days','avg_monthly_out']) { if (c[k] === undefined || c[k] === null) return err(400, 'MISSING_FIELD'); if (!integer(c[k])) return err(400, 'INVALID_FIELD'); }
      if (!SEGMENTS.has(c.segment) || !AGE_BANDS.has(c.age_band) || c.account_age_days < 0 || c.last_active_days < 0 || c.avg_monthly_out < 0) return err(400, 'INVALID_FIELD');
    }
    if (OUT.has(e.type) || IN.has(e.type)) {
      const accountProblem = fieldString(e, 'account_id'); if (accountProblem) return err(400, accountProblem);
      if (e.amount === undefined || e.amount === null) return err(400, 'MISSING_FIELD');
      if (!integer(e.amount) || e.amount <= 0) return err(400, 'INVALID_FIELD');
    }
    const strings: Record<string, string[]> = {
      TRANSFER: ['rail','device_id','geo'], MFS_CASHOUT: ['agent_id','geo'], CARD_TXN: ['card_id','entry_mode'],
      BILL_PAY: ['biller_category'], DEVICE_CHANGE: ['old_device_id','new_device_id'], LOGIN: ['device_id','geo'],
      PASSWORD_RESET: ['device_id','method'], REMITTANCE_IN: ['source_country'], SALARY_CREDIT: ['source'],
    };
    for (const key of strings[e.type] ?? []) { const problem = fieldString(e, key); if (problem) return err(400, problem); }
    if (e.type === 'TRANSFER') {
      if (!isObject(e.counterparty)) return err(400, 'MISSING_FIELD');
      for (const k of ['account_id','bank','name']) { const problem = fieldString(e.counterparty, k); if (problem) return err(400, problem); }
      if (!Object.prototype.hasOwnProperty.call(e.counterparty, 'first_seen')) return err(400, 'MISSING_FIELD');
      if (e.counterparty.first_seen !== null && !dateOnly(e.counterparty.first_seen)) return err(400, 'INVALID_FIELD');
      if (!RAILS.has(e.rail)) return err(400, 'INVALID_FIELD');
    }
    if (e.type === 'CARD_TXN') {
      if (!isObject(e.merchant)) return err(400, 'MISSING_FIELD');
      for (const k of ['id','category','country']) { const problem = fieldString(e.merchant, k); if (problem) return err(400, problem); }
      if (!['ONLINE','POS'].includes(e.entry_mode)) return err(400, 'INVALID_FIELD');
    }
    if (e.type === 'BENEFICIARY_ADD') {
      if (!isObject(e.beneficiary)) return err(400, 'MISSING_FIELD');
      for (const k of ['account_id','bank','name']) { const problem = fieldString(e.beneficiary, k); if (problem) return err(400, problem); }
    }
    if (e.type === 'LOGIN' && typeof e.success !== 'boolean') return err(e.success === undefined || e.success === null ? 400 : 400, e.success === undefined || e.success === null ? 'MISSING_FIELD' : 'INVALID_FIELD');
    if (e.type === 'ANALYST_VERDICT' && (!integer(e.ref_seq) || e.ref_seq < 1 || !['FRAUD','LEGIT'].includes(e.verdict))) return err(400, e.ref_seq === undefined || e.verdict === undefined ? 'MISSING_FIELD' : 'INVALID_FIELD');
    if (e.type === 'RULES_UPDATE' && (e.rules === undefined || e.rules === null)) return err(400, 'MISSING_FIELD');
    if (e.type === 'RULES_UPDATE' && !isObject(e.rules)) return err(400, 'INVALID_FIELD');
    if (e.type === 'SESSION_START') {
      if (e.config === undefined || e.config === null) return err(400, 'MISSING_FIELD');
      if (!isObject(e.config)) return err(400, 'INVALID_FIELD');
      const c = e.config as any;
      for (const k of ['night_start','night_end']) { if (c[k] === undefined || c[k] === null) return err(400, 'MISSING_FIELD'); if (!timestamp(c[k])) return err(400, 'INVALID_FIELD'); }
      for (const k of ['hold_capacity_per_hour','gap_timeout_ms','accounts','rules']) if (c[k] === undefined || c[k] === null) return err(400, 'MISSING_FIELD');
      if (!integer(c.hold_capacity_per_hour) || c.hold_capacity_per_hour < 0 || !integer(c.gap_timeout_ms) || c.gap_timeout_ms < 0 || !Array.isArray(c.accounts) || !isObject(c.rules)) return err(400, 'INVALID_FIELD');
      for (const acct of c.accounts) {
        if (!isObject(acct)) return err(400, 'INVALID_FIELD');
        for (const k of ['account_id','customer_id','balance']) if (acct[k] === undefined || acct[k] === null) return err(400, 'MISSING_FIELD');
        if (!requiredString(acct, 'account_id') || !requiredString(acct, 'customer_id') || !integer(acct.balance) || acct.balance < 0) return err(400, 'INVALID_FIELD');
      }
    }
    if (e.type === 'MFS_CASHOUT' && e.memo != null && typeof e.memo !== 'string') return err(400, 'INVALID_FIELD');
    if (e.type === 'TRANSFER' && e.memo != null && typeof e.memo !== 'string') return err(400, 'INVALID_FIELD');
    return null;
  }

  private validateAccountReferences(state: NightState, e: NightEvent): Outcome | null {
    if ((OUT.has(e.type) || IN.has(e.type)) && !state.accounts.has(e.account_id)) return err(400, 'UNKNOWN_ACCOUNT');
    if (e.type === 'TRANSFER' && e.rail === 'INTERNAL' && !state.accounts.has(String(e.counterparty.account_id))) return err(400, 'UNKNOWN_ACCOUNT');
    if ((OUT.has(e.type) || IN.has(e.type)) && state.accounts.get(e.account_id)?.customerId !== e.customer.id) return err(400, 'INVALID_FIELD');
    return null;
  }

  private async start(event: NightEvent): Promise<Outcome> {
    const existing = this.states.get(event.session_id);
    if (existing) return this.ordering.submit(existing, event, e => this.process(existing, e));
    const config = event.config as any;
    const accounts = new Map<string, { customerId: string; balance: number }>();
    for (const account of config.accounts) {
      if (!ACCOUNT_RE.test(account.account_id) || accounts.has(account.account_id)) return err(400, 'INVALID_FIELD');
      accounts.set(account.account_id, { customerId: account.customer_id, balance: account.balance });
    }
    let rules: Ruleset | null = null;
    try { rules = this.compiler.compile(config.rules); }
    catch {
      const state = this.newState(event.session_id, accounts, { version: String(config.rules.version ?? ''), default: config.rules.default, rules: [] }, config);
      this.states.create(state);
      const outcome = err(422, 'COMPILATION_FAILED');
      state.history.push(event);
      state.completed.set(1, { fingerprint: canonical(event), outcome });
      state.nextSeq = 2;
      return outcome;
    }
    const state = this.newState(event.session_id, accounts, rules, config);
    this.states.create(state);
    const outcome: Outcome = { status: 200, body: this.ack() };
    state.history.push(event);
    state.completed.set(1, { fingerprint: canonical(event), outcome });
    state.nextSeq = 2;
    return outcome;
  }

  private newState(sessionId: string, accounts: NightState['accounts'], rules: Ruleset | null, config: any): NightState {
    return { sessionId, accounts, rules, gapTimeoutMs: config.gap_timeout_ms, holdCapacityPerHour: config.hold_capacity_per_hour,
      history: [], frozen: new Set(), confirmedFraudPayees: new Set(), beneficiaryAdds: [], holds: new Map(), hourHolds: new Map(),
      completed: new Map(), pending: new Map(), inFlight: new Map(), nextSeq: 1, pumping: false, gapSince: null };
  }

  private async process(state: NightState, event: NightEvent): Promise<Outcome> {
    const previous = state.history[state.history.length - 1];
    if (previous && Date.parse(event.ts) <= Date.parse(previous.ts)) return err(400, 'INVALID_FIELD');
    if (event.type === 'RULES_UPDATE') {
      try { state.rules = this.compiler.compile(event.rules); }
      catch { state.history.push(event); return err(422, 'COMPILATION_FAILED'); }
      state.history.push(event);
      return { status: 200, body: this.ack() };
    }
    if (event.type === 'SESSION_END') { state.history.push(event); return { status: 200, body: this.ack() }; }
    if (event.type === 'ANALYST_VERDICT') { this.resolveVerdict(state, event); state.history.push(event); return { status: 200, body: this.ack() }; }
    if (event.type === 'BENEFICIARY_ADD') { state.beneficiaryAdds.push(event); state.history.push(event); return { status: 200, body: this.ack() }; }
    if (!OUT.has(event.type) && !IN.has(event.type)) { state.history.push(event); return { status: 200, body: this.ack() }; }

    const accountId = event.account_id;
    const amount = event.amount as number;
    const currentAccount = state.accounts.get(accountId)!;
    if (IN.has(event.type)) {
      this.balances.credit(state, accountId, amount);
      if (event.type === 'TRANSFER') this.creditInternal(state, event, amount);
      const response = this.moneyResponse('APPROVE', ['NONE'], [], [], currentAccount.balance, 'APPROVE: incoming money is credited; rules are not checked.');
      state.history.push(event);
      return { status: 200, body: response };
    }
    if (state.frozen.has(accountId)) {
      const response = this.moneyResponse('DECLINE', ['ACCOUNT_FROZEN'], [], [], currentAccount.balance, `DECLINE: account ${accountId} is frozen.`);
      state.history.push(event); return { status: 200, body: response };
    }
    if (this.balances.available(state, accountId) < amount) {
      const response = this.moneyResponse('DECLINE', ['INSUFFICIENT_FUNDS'], [], [], currentAccount.balance, `DECLINE: available balance is lower than ${amount}.`);
      state.history.push(event); return { status: 200, body: response };
    }

    const result = this.evaluator.evaluate(state, event);
    let decision = result.decision;
    let reasons = result.reason_codes;
    const hour = event.ts.slice(0, 13);
    if (decision === 'HOLD' && (state.hourHolds.get(hour) ?? 0) >= state.holdCapacityPerHour) {
      decision = 'APPROVE'; reasons = ['HOLD_CAPACITY_EXCEEDED'];
    }
    const actions: EventResponse['actions'] = [];
    if (decision === 'DECLINE' && result.freeze) { state.frozen.add(accountId); actions.push({ type: 'FREEZE', account_id: accountId }); }
    if (decision === 'APPROVE' || decision === 'HOLD') this.balances.debitOrReserve(state, accountId, amount);
    if (decision === 'HOLD') {
      state.hourHolds.set(hour, (state.hourHolds.get(hour) ?? 0) + 1);
      state.holds.set(event.seq, { refSeq: event.seq, accountId, amount, internalTarget: event.type === 'TRANSFER' && event.rail === 'INTERNAL' ? String(event.counterparty.account_id) : undefined, open: true });
    } else if (decision === 'APPROVE' && event.type === 'TRANSFER' && event.rail === 'INTERNAL') {
      this.creditInternal(state, event, amount);
    }
    const explanation = result.matched_rules.length
      ? `${decision} by ${result.matched_rules.join(', ')} (${reasons.join(', ')}); facts: ${Object.entries(result.facts).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ')}.`
      : `${decision} by the ruleset default (${reasons.join(', ')}).`;
    const response = this.moneyResponse(decision, reasons, result.matched_rules, actions, currentAccount.balance, explanation, result.facts);
    state.history.push(event);
    return { status: 200, body: response };
  }

  private resolveVerdict(state: NightState, event: NightEvent): void {
    const hold = state.holds.get(Number(event.ref_seq));
    if (hold?.open) {
      hold.open = false;
      if (event.verdict === 'FRAUD') this.balances.release(state, hold.accountId, hold.amount);
      else if (hold.internalTarget) this.balances.credit(state, hold.internalTarget, hold.amount);
    }
    if (event.verdict === 'FRAUD') {
      const transfer = state.history.find(e => e.seq === Number(event.ref_seq) && e.type === 'TRANSFER');
      if (transfer) state.confirmedFraudPayees.add(String(transfer.counterparty.account_id));
    }
  }

  private creditInternal(state: NightState, event: NightEvent, amount: number): void {
    const target = event.type === 'TRANSFER' && event.rail === 'INTERNAL' ? String(event.counterparty.account_id) : '';
    if (target) this.balances.credit(state, target, amount);
  }

  private moneyResponse(decision: EventResponse['decision'], reasons: string[], matched: string[], actions: EventResponse['actions'], balance: number, explanation: string, facts?: Record<string, unknown>): EventResponse {
    return { decision, reason_codes: reasons, matched_rules: matched, actions, balance_after: balance, ...(facts ? { facts } : {}), explanation };
  }

  private ack(): EventResponse { return { decision: 'ACK', reason_codes: ['NONE'], matched_rules: [], actions: [] }; }
}

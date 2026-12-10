import { Injectable } from '@nestjs/common';
import { NightEvent } from '../../common/types/event.types';
import { NightState } from './state.service';

type Aggregate = 'count' | 'sum' | 'max' | 'distinct' | 'latest' | 'minutes';
interface FeatureSpec {
  name: string; types: string[]; key?: string; window?: number; includeCurrent?: boolean;
  aggregate: Aggregate; value?: string; filter?: (event: NightEvent, current: NightEvent) => boolean;
}
const OUT = ['TRANSFER', 'MFS_CASHOUT', 'CARD_TXN', 'BILL_PAY'];
const featureSpecs: FeatureSpec[] = [];
function add(name: string, types: string[], key: string, window: number, aggregate: Aggregate = 'count', includeCurrent = false, value?: string, filter?: FeatureSpec['filter']) {
  featureSpecs.push({ name: `f.${name}`, types, key, window, aggregate, includeCurrent, value, filter });
}
function timeFeature(name: string, types: string[], key: string, filter?: FeatureSpec['filter']) {
  featureSpecs.push({ name: `f.${name}`, types, key, aggregate: 'minutes', value: 'ts', filter });
}
function latestFeature(name: string, types: string[], key: string, value: string) {
  featureSpecs.push({ name: `f.${name}`, types, key, aggregate: 'latest', value });
}

add('agents_90m', ['MFS_CASHOUT'], 'account_id', 90, 'distinct', true, 'agent_id');
add('bills_20m', ['BILL_PAY'], 'account_id', 20);
add('card_30m', ['CARD_TXN'], 'card_id', 30);
add('card_cnt_5m', ['CARD_TXN'], 'card_id', 5);
add('card_count_10m', ['CARD_TXN'], 'card_id', 10);
add('card_max_120m', ['CARD_TXN'], 'card_id', 120, 'max', true, 'amount');
add('card_max_30m', ['CARD_TXN'], 'card_id', 30, 'max', false, 'amount');
add('card_txn_15m', ['CARD_TXN'], 'card_id', 15);
add('cash_count_60m', ['MFS_CASHOUT'], 'customer.id', 60);
add('cash_max_45m', ['MFS_CASHOUT'], 'account_id', 45, 'max', false, 'amount');
add('cashouts_10m', ['MFS_CASHOUT'], 'account_id', 10);
add('cp_senders_30m', ['TRANSFER'], 'counterparty.account_id', 30, 'distinct', true, 'account_id');
add('cust_amt_60m', ['TRANSFER', 'LOGIN'], 'customer.id', 60, 'sum', false, 'amount');
add('dev_big_60m', ['TRANSFER', 'MFS_CASHOUT'], 'device_id', 60, 'count', false, undefined, e => Number(e.amount) >= 10000);
add('dev_fail_30m', ['LOGIN'], 'device_id', 30, 'count', false, undefined, e => e.success === false);
add('dev_people_60m', ['LOGIN', 'TRANSFER'], 'device_id', 60, 'distinct', false, 'customer.id');
add('devices_60m', ['LOGIN'], 'customer.id', 60, 'distinct', false, 'device_id');
add('failed_25m', ['LOGIN'], 'customer.id', 25, 'count', false, undefined, e => e.success === false);
for (const n of [20, 30, 45, 60]) add(`failed_logins_${n}m`, ['LOGIN'], 'customer.id', n, 'count', false, undefined, e => e.success === false);
latestFeature('last_memo', ['TRANSFER'], 'account_id', 'memo');
latestFeature('last_out_memo', ['TRANSFER', 'MFS_CASHOUT'], 'account_id', 'memo');
latestFeature('last_reset_method', ['PASSWORD_RESET'], 'customer.id', 'method');
timeFeature('mins_since_device_change', ['DEVICE_CHANGE'], 'customer.id');
timeFeature('mins_since_fail', ['LOGIN'], 'customer.id', e => e.success === false);
timeFeature('mins_since_login', ['LOGIN'], 'customer.id', e => e.success === true);
timeFeature('mins_since_out', OUT, 'account_id');
timeFeature('mins_since_reset', ['PASSWORD_RESET'], 'customer.id');
timeFeature('mins_since_sim_swap', ['SIM_SWAP'], 'customer.id');
latestFeature('new_device', ['DEVICE_CHANGE'], 'customer.id', 'new_device_id');
add('out_cnt_60m', OUT, 'account_id', 60);
for (const n of [10, 15, 20, 25, 30]) add(`out_count_${n}m`, OUT, 'account_id', n);
add('out_new_sum_90m', ['TRANSFER'], 'account_id', 90, 'sum', false, 'amount', e => e.counterparty?.first_seen == null);
add('out_sum_30m_inc', OUT, 'account_id', 30, 'sum', true, 'amount');
for (const n of [15, 30, 60, 90]) add(`out_sum_${n}m`, OUT, 'account_id', n, 'sum', false, 'amount');
add('payers_60m', ['TRANSFER'], 'counterparty.account_id', 60, 'distinct', false, 'account_id');
add('senders_15m', ['TRANSFER'], 'counterparty.account_id', 15, 'distinct', true, 'account_id');
add('senders_to_cp_60m', ['TRANSFER'], 'counterparty.account_id', 60, 'distinct', true, 'account_id');
add('small_card_10m', ['CARD_TXN'], 'card_id', 10, 'count', false, undefined, e => Number(e.amount) <= 100);
add('tr_max_60m', ['TRANSFER'], 'account_id', 60, 'max', false, 'amount');

function rawPath(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((cur, key) => cur !== null && typeof cur === 'object' ? (cur as Record<string, unknown>)[key] : undefined, obj);
}
const present = (v: unknown) => v !== null && v !== undefined;
function typedKey(value: unknown): string { return `${typeof value}:${JSON.stringify(value)}`; }

@Injectable()
export class FactsService {
  compute(state: NightState, event: NightEvent, requested: Set<string>): Record<string, unknown> {
    const output: Record<string, unknown> = {};
    for (const name of requested) {
      if (name.startsWith('event.')) continue;
      output[name] = this.valueFor(state, event, name);
    }
    return output;
  }

  valueFor(state: NightState, event: NightEvent, name: string): unknown {
    const moneyOut = OUT.includes(event.type);
    if (name === 'account.balance') return moneyOut ? state.accounts.get(String(event.account_id))?.balance ?? null : null;
    if (name === 'txn.hour') return moneyOut ? Number(event.ts.slice(11, 13)) : null;
    if (name === 'txn.geo_is_home') return moneyOut && present(event.geo) ? event.geo === rawPath(event, 'customer.home_geo') : null;
    if (name === 'txn.amount_pct_of_monthly_avg') return moneyOut ? Math.floor(Number(event.amount) * 100 / Math.max(1, Number(rawPath(event, 'customer.avg_monthly_out') ?? 0))) : null;
    if (name === 'counterparty.is_new') return event.type === 'TRANSFER' ? rawPath(event, 'counterparty.first_seen') == null : null;
    if (name === 'counterparty.first_seen_days') {
      const first = rawPath(event, 'counterparty.first_seen');
      return event.type === 'TRANSFER' && typeof first === 'string' ? this.calendarDays(first, event.ts) : null;
    }
    if (name === 'counterparty.confirmed_fraud') return event.type === 'TRANSFER' ? state.confirmedFraudPayees.has(String(rawPath(event, 'counterparty.account_id'))) : null;
    if (name === 'counterparty.mins_since_beneficiary_add') {
      if (event.type !== 'TRANSFER') return null;
      const payee = rawPath(event, 'counterparty.account_id');
      const latest = [...state.beneficiaryAdds].reverse().find(e => rawPath(e, 'customer.id') === rawPath(event, 'customer.id') && rawPath(e, 'beneficiary.account_id') === payee);
      return latest ? Math.floor((Date.parse(event.ts) - Date.parse(latest.ts)) / 60000) : null;
    }
    const spec = featureSpecs.find(s => s.name === name);
    if (!spec) return null;
    const currentKey = spec.key ? rawPath(event, spec.key) : undefined;
    if (!present(currentKey)) return null;
    if (spec.aggregate === 'latest' || spec.aggregate === 'minutes') {
      const found = [...state.history].reverse().find(p => spec.types.includes(p.type) && rawPath(p, spec.key!) === currentKey && (!spec.filter || spec.filter(p, event)));
      if (!found) return null;
      return spec.aggregate === 'minutes' ? Math.floor((Date.parse(event.ts) - Date.parse(found.ts)) / 60000) : rawPath(found, spec.value! ) ?? null;
    }
    const now = Date.parse(event.ts);
    let rows = state.history.filter(p => spec.types.includes(p.type) && rawPath(p, spec.key!) === currentKey && now - Date.parse(p.ts) >= 0 && now - Date.parse(p.ts) <= spec.window! * 60000 && (!spec.filter || spec.filter(p, event)));
    if (spec.includeCurrent && spec.types.includes(event.type) && (!spec.filter || spec.filter(event, event))) rows = [...rows, event];
    if (spec.aggregate === 'distinct') return new Set(rows.map(e => { const v = rawPath(e, spec.value!); return present(v) ? typedKey(v) : '' ; }).filter(Boolean)).size;
    const values = spec.value ? rows.map(e => rawPath(e, spec.value!)).filter(present).map(Number) : [];
    if (spec.aggregate === 'sum') return values.reduce((a, b) => a + b, 0);
    if (spec.aggregate === 'max') return values.length ? Math.max(...values) : null;
    return rows.length;
  }

  requestedFacts(state: NightState): Set<string> {
    const names = new Set<string>();
    for (const rule of state.rules?.rules ?? []) if (rule.enabled) this.collect(rule.when, names);
    return names;
  }

  private collect(condition: import('../../common/types/rule.types').Condition, target: Set<string>): void {
    if ('fact' in condition) target.add(condition.fact);
    else if ('all' in condition) condition.all.forEach(c => this.collect(c, target));
    else if ('any' in condition) condition.any.forEach(c => this.collect(c, target));
    else this.collect(condition.not, target);
  }

  private calendarDays(date: string, ts: string): number {
    const day = (v: string) => Date.UTC(Number(v.slice(0, 4)), Number(v.slice(5, 7)) - 1, Number(v.slice(8, 10)));
    return Math.floor((day(ts) - day(date)) / 86400000);
  }
}

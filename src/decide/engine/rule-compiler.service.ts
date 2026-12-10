import { Injectable } from '@nestjs/common';
import { CompiledRule, Condition } from '../../common/types/rule.types';

export interface Ruleset {
  version: string;
  default: { decision: 'APPROVE' | 'HOLD' | 'DECLINE'; reason: string };
  rules: CompiledRule[];
}

const REASONS: Record<string, string> = {
  'account takeover': 'ACCOUNT_TAKEOVER', 'mule activity': 'MULE_ACTIVITY',
  'social engineering scam': 'SOCIAL_ENGINEERING_SCAM', 'card testing': 'CARD_TESTING',
  'dormant reactivation': 'DORMANT_REACTIVATION', 'no fraud reason': 'NONE',
};
const EVENT_TYPES: Record<string, string> = {
  'login': 'LOGIN', 'device change': 'DEVICE_CHANGE', 'sim swap': 'SIM_SWAP', 'password reset': 'PASSWORD_RESET',
  'beneficiary add': 'BENEFICIARY_ADD', 'transfer': 'TRANSFER', 'mfs cash-out': 'MFS_CASHOUT',
  'cash-out': 'MFS_CASHOUT', 'card payment': 'CARD_TXN', 'bill payment': 'BILL_PAY',
  'salary credit': 'SALARY_CREDIT', 'incoming remittance': 'REMITTANCE_IN', 'analyst verdict': 'ANALYST_VERDICT',
};
const FIELD_HINTS: Array<[RegExp, string]> = [
  [/customer.?s segment|segment of the customer|student customers|salaried customers|business customers|elderly customers|expat.?family customers|general customers/i, 'event.customer.segment'],
  [/customer.?s age band|age band|aged? (?:18-25|26-35|36-45|46-59|60\+|\d+ or more)/i, 'event.customer.age_band'],
  [/account age|days since (?:the )?account (?:was )?opened/i, 'event.customer.account_age_days'],
  [/last active|days since (?:the )?customer.?s last activity/i, 'event.customer.last_active_days'],
  [/average monthly outgoing|monthly outgoing amount/i, 'event.customer.avg_monthly_out'],
  [/home (?:city|district|location)|usual (?:city|district)|customer.?s home/i, 'event.customer.home_geo'],
  [/transaction amount|transfer amount|amount of this event|the amount/i, 'event.amount'],
  [/customer.?s (?:own )?account|account identifier|account id of this event/i, 'event.account_id'],
  [/(?:event was made|transaction was made|transfer was made|cash-out was made) in|event.?s geo|transaction geo/i, 'event.geo'],
  [/device (?:used|for this|on which)|this device/i, 'event.device_id'],
  [/transfer rail|rail is|sent by (?:npsb|beftn|rtgs|internal)/i, 'event.rail'],
  [/memo|words? (?:written|in the memo)/i, 'event.memo'],
  [/payee.?s account|counterparty account/i, 'event.counterparty.account_id'],
  [/payee.?s bank|counterparty bank/i, 'event.counterparty.bank'],
  [/payee.?s name|counterparty name/i, 'event.counterparty.name'],
  [/first paid this payee|first-seen date|first seen/i, 'event.counterparty.first_seen'],
  [/mfs agent|agent who paid/i, 'event.agent_id'],
  [/card used|card id/i, 'event.card_id'], [/merchant category|what the merchant sells/i, 'event.merchant.category'],
  [/merchant country/i, 'event.merchant.country'], [/merchant/i, 'event.merchant.id'],
  [/entry mode|point of sale|online card/i, 'event.entry_mode'], [/biller category|kind of bill/i, 'event.biller_category'],
  [/salary source|who paid the salary/i, 'event.source'], [/remittance source country|country remittance came from/i, 'event.source_country'],
  [/whether the login (?:worked|succeeded)|login succeeded|login success|(?:this|current) login (?:failed|was successful|succeeded)|login was unsuccessful/i, 'event.success'],
  [/old device/i, 'event.old_device_id'], [/new device/i, 'event.new_device_id'],
  [/password reset method|reset method/i, 'event.method'], [/beneficiary account/i, 'event.beneficiary.account_id'],
  [/beneficiary bank/i, 'event.beneficiary.bank'], [/beneficiary name/i, 'event.beneficiary.name'],
  [/earlier event.*verdict|sequence.*verdict|ref_seq/i, 'event.ref_seq'], [/analyst.?s verdict|verdict is|verdict/i, 'event.verdict'],
  [/customer.?s id|customer identifier/i, 'event.customer.id'],
];

@Injectable()
export class RuleCompilerService {
  compile(raw: any): Ruleset {
    if (!raw || !raw.default || !Array.isArray(raw.rules)) throw new Error('invalid ruleset');
    const rules: CompiledRule[] = raw.rules.map((rule: any) => {
      const parsed = this.parseText(String(rule.text ?? ''));
      return { id: String(rule.id), priority: Number(rule.priority), enabled: rule.enabled === true, when: parsed.when, then: parsed.then, stop: parsed.stop };
    }).sort((a, b) => a.priority - b.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return { version: String(raw.version ?? ''), default: raw.default, rules };
  }

  private parseText(text: string): { when: Condition; then: CompiledRule['then']; stop: boolean } {
    const outcome = /\b(approve|hold|decline)\s+it\b/i.exec(text);
    if (!outcome) throw new Error('missing decision phrase');
    const before = text.slice(0, outcome.index);
    const after = text.slice(outcome.index + outcome[0].length);
    const decision = outcome[1].toUpperCase() as CompiledRule['then']['decision'];
    const reasonMatch = /\bas\s+(an?\s+)?(account takeover|mule activity|social engineering scam|card testing|dormant reactivation)\b|\bwith no fraud reason\b/i.exec(after);
    const reason = reasonMatch ? (REASONS[reasonMatch[2]?.toLowerCase() ?? 'no fraud reason'] ?? 'NONE') : 'NONE';
    const freeze = /freeze the account/i.test(after);
    const stop = /don.?t check any further rules|do not check any further rules/i.test(after);
    let conditionText: string;
    if (before.trim().length > 0) conditionText = before.replace(/^\s*(if|when)\s+/i, '').replace(/\bthen\s*$/i, '').trim();
    else {
      const when = /\bwhen\s+([\s\S]*?)(?=\s+(?:once that matches|and don.?t check any further rules|and keep checking the rest)\b|$)/i.exec(after);
      if (!when) throw new Error('missing condition');
      conditionText = when[1].replace(/^(?:three|two|four) things (?:come together|are true)\s*:\s*/i, '').trim();
    }
    return { when: this.parseCondition(conditionText), then: { decision, reason, ...(freeze ? { freeze: true } : {}) }, stop };
  }

  private parseCondition(input: string): Condition {
    let text = input.trim();
    while (this.hasOuterParentheses(text)) text = text.slice(1, -1).trim();
    const negated = /^it is not the case that\s+/i.exec(text);
    if (negated) return { not: this.parseCondition(text.slice(negated[0].length)) };
    if (/^all of an empty list of conditions.*always true/i.test(text)) return { all: [] };
    if (/^any one of an empty list of conditions.*never true/i.test(text)) return { any: [] };

    const explicitGroup = /^(all of these|any one of these)\s*:\s*/i.exec(text);
    if (explicitGroup) {
      const kind = explicitGroup[1].toLowerCase().startsWith('all') ? 'all' : 'any';
      return this.combine(kind, this.splitGroupChildren(text.slice(explicitGroup[0].length), kind).map(part => this.parseCondition(part)));
    }
    const spokenList = /^(?:two|three|four) things(?: come together| are true)?\s*:\s*/i.exec(text);
    if (spokenList) return this.combine('all', this.splitGroupChildren(text.slice(spokenList[0].length), 'all').map(part => this.parseCondition(part)));
    const both = /^both\s+/i.exec(text);
    if (both) {
      const parts = this.splitTopLevel(text.slice(both[0].length), 'and');
      if (parts.length < 2) throw new Error('incomplete both group');
      return this.combine('all', parts.map(part => this.parseCondition(part)));
    }
    const either = /^either\s+/i.exec(text);
    if (either) {
      const parts = this.splitTopLevel(text.slice(either[0].length), 'or');
      if (parts.length < 2) throw new Error('incomplete either group');
      return this.combine('any', parts.map(part => this.parseCondition(part)));
    }
    text = text.replace(/^(?:all of these:|any one of these:|both\s+|either\s+)/i, '').replace(/^(?:three|two|four) things (?:come together|are true)\s*:\s*/i, '');
    text = text
      .replace(/\bon top of both of those\b/gi, '')
      // These clauses describe how a table feature counts the current event;
      // they are part of the feature definition, not extra conditions.
      .replace(/,?\s+including (?:this|the current) event if it qualifies\b/gi, ' including this event')
      .replace(/\b(?:the )?current event also counts if it qualifies\b/gi, 'including this event')
      .replace(/,\s+and\b/gi, ' and ')
      .replace(/[,:;]+\s*$/g, '').trim();
    if (/\bis missing or null\b/i.test(text)) return this.parseLeaf(text);
    // A common desk construction appends an alternative to conditions already listed.
    const eitherIndex = text.toLowerCase().lastIndexOf(' either ');
    if (eitherIndex >= 0) {
      const prefix = text.slice(0, eitherIndex).replace(/\s+and\s*$/i, '').trim();
      const alternatives = this.splitTopLevel(text.slice(eitherIndex + 8), 'or');
      const any: Condition = { any: alternatives.map(x => this.parseCondition(x)) };
      const prior = prefix ? this.parseCondition(prefix) : null;
      return prior ? this.combine('all', [prior, any]) : any;
    }
    const commaParts = this.splitTopLevel(text, ',');
    if (commaParts.length > 1 && !/\b(?:is one of|is any of|is none of|contains any of these)\b/i.test(text)) {
      return this.combine('all', commaParts.map(x => this.parseCondition(x)));
    }
    const anyParts = this.splitTopLevel(text, 'or');
    const allParts = this.splitTopLevel(text, 'and');
    if (anyParts.length > 1 && allParts.length > 1) throw new Error('ambiguous condition grouping');
    if (anyParts.length > 1) return this.combine('any', anyParts.map(x => this.parseCondition(x)));
    if (allParts.length > 1) return this.combine('all', allParts.map(x => this.parseCondition(x)));
    return this.parseLeaf(text);
  }

  private splitGroupChildren(text: string, kind: 'all' | 'any'): string[] {
    const commaParts = this.splitTopLevel(text.replace(/[.;]+\s*$/g, ''), ',');
    const joiner = kind === 'all' ? 'and' : 'or';
    const parts = commaParts.flatMap(part => {
      const withoutListConnector = part.replace(/^\s*(?:and|or)\s+/i, '');
      return this.splitTopLevel(withoutListConnector, joiner);
    }).map(part => part.trim()).filter(Boolean);
    if (parts.length === 0) throw new Error('empty condition group');
    return parts;
  }

  private hasOuterParentheses(text: string): boolean {
    if (text[0] !== '(' || text[text.length - 1] !== ')') return false;
    let depth = 0, quote = false;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '"' && text[i - 1] !== '\\') quote = !quote;
      if (quote) continue;
      if (text[i] === '(') depth++;
      if (text[i] === ')' && --depth === 0 && i < text.length - 1) return false;
    }
    return depth === 0;
  }

  private combine(kind: 'all' | 'any', children: Condition[]): Condition {
    const flattened = children.flatMap(child => kind === 'all' && 'all' in child ? child.all
      : kind === 'any' && 'any' in child ? child.any : [child]);
    return flattened.length === 1 ? flattened[0] : { [kind]: flattened } as Condition;
  }

  private splitTopLevel(text: string, connector: 'and' | 'or' | ','): string[] {
    const parts: string[] = [];
    let start = 0, depth = 0, quote = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"' && text[i - 1] !== '\\') quote = !quote;
      if (quote) continue;
      if (c === '(') depth++; else if (c === ')') depth--;
      if (depth !== 0) continue;
      const needle = connector === ',' ? ',' : ` ${connector} `;
      if (text.slice(i, i + needle.length).toLowerCase() !== needle) continue;
      if (connector === ',' && /\b(?:is one of|is any of|is none of|contains any of these)\b/i.test(text.slice(start, i)) && text.slice(i + 1).trimStart().startsWith('"')) continue;
      const tail = text.slice(i + needle.length).trimStart().toLowerCase();
      const head = text.slice(start, i).trimEnd().toLowerCase();
      if (connector === 'or' && (/^(?:more|less)\b/.test(tail) || /\b(?:at least|at most)$/.test(head))) continue;
      // The rule language treats these named event-kind pairs as one feature
      // description (for example, a sum over transfers or logins), not OR logic.
      if (connector === 'or'
        && /\b(?:transfers?|logins?|MFS\s+cash-outs?|cash-outs?|card\s+payments?|bill\s+payments?)\s*$/i.test(head)
        && /^(?:transfers?|logins?|MFS\s+cash-outs?|cash-outs?|card\s+payments?|bill\s+payments?)\b/i.test(tail)) continue;
      parts.push(text.slice(start, i).trim());
      i += needle.length - 1; start = i + 1;
    }
    if (parts.length) parts.push(text.slice(start).trim());
    return parts.length ? parts.filter(Boolean) : [text];
  }

  private parseLeaf(raw: string): Condition {
    const text = raw.replace(/^\s*(?:the|a|an)\s+/i, '').replace(/^(?:it is the case that|that)\s+/i, '').trim();
    const fact = this.detectFact(text);
    if (/is missing or null|is missing|null or missing/i.test(text)) return { fact, op: 'is_missing' };
    let op = 'eq';
    if (/is none of these|is none of|is not any of/i.test(text)) op = 'not_in';
    else if (/is one of|is any of/i.test(text)) op = 'in';
    else if (/contains any of these,? ignoring case|contains any of these/i.test(text)) op = 'contains_any';
    else if (/is not equal to|is something other than|does not equal|is not\b/i.test(text)) op = 'neq';
    else if (/\b(?:at least|or more|or greater|or higher)\b/i.test(text)) op = 'gte';
    else if (/\b(?:at most|or less|or fewer|no more than)\b/i.test(text)) op = 'lte';
    else if (/\bmore than\b/i.test(text)) op = 'gt';
    else if (/\bless than\b/i.test(text)) op = 'lt';
    const values = this.values(text, fact);
    if (op === 'in' || op === 'not_in' || op === 'contains_any') return { fact, op, value: values };
    let value = values.length ? values[0] : undefined;
    if (value === undefined && fact === 'counterparty.is_new' && /never paid|has never paid|new payee/i.test(text)) value = true;
    if (value === undefined && fact === 'counterparty.confirmed_fraud' && /confirmed|fraudster/i.test(text)) value = true;
    if (value === undefined && fact === 'txn.geo_is_home' && /home geo|home location|at home/i.test(text)) value = true;
    if (fact === 'event.success' && value === undefined) {
      if (/successful|succeeded|worked|login succeeded/i.test(text)) value = true;
      else if (/failed|unsuccessful|did not work|didn't work/i.test(text)) value = false;
    }
    const enums: Record<string, Array<[RegExp, unknown]>> = {
      'event.rail': [[/\bNPSB\b/i,'NPSB'],[/\bBEFTN\b/i,'BEFTN'],[/\bRTGS\b/i,'RTGS'],[/\bINTERNAL\b/i,'INTERNAL']],
      'event.customer.segment': [[/\bstudent/i,'STUDENT'],[/\bsalaried/i,'SALARIED'],[/\bbusiness/i,'BUSINESS'],[/\belderly/i,'ELDERLY'],[/\bexpat.?family/i,'EXPAT_FAMILY'],[/\bgeneral/i,'GENERAL']],
      'event.customer.age_band': [[/\b18-25\b/,'18-25'],[/\b26-35\b/,'26-35'],[/\b36-45\b/,'36-45'],[/\b46-59\b/,'46-59'],[/\b60\+|aged 60 or more|60 or more/i,'60+']],
      'event.entry_mode': [[/\bONLINE\b/i,'ONLINE'],[/\bPOS\b|point of sale/i,'POS']],
      'event.verdict': [[/\bFRAUD\b/i,'FRAUD'],[/\bLEGIT\b/i,'LEGIT']],
    };
    for (const [pattern, enumValue] of enums[fact] ?? []) if (pattern.test(text)) { value = enumValue; break; }
    if (fact.startsWith('event.type') && value === undefined) {
      for (const [phrase, type] of Object.entries(EVENT_TYPES)) if (text.toLowerCase().includes(phrase)) value = type;
    }
    if (value === undefined && /\btrue\b/i.test(text)) value = true;
    if (value === undefined && /\bfalse\b/i.test(text)) value = false;
    if (value === undefined && /\bnull\b/i.test(text)) value = null;
    return { fact, op, value };
  }

  private values(text: string, fact: string): unknown[] {
    const found: Array<{ at: number; value: unknown }> = [];
    const durationPositions = new Set<number>();
    if (!fact.startsWith('f.mins_since_') && fact !== 'counterparty.mins_since_beneficiary_add') {
      const durations = /\b\d+\s*(?:minutes?|mins?)\b/gi;
      let duration: RegExpExecArray | null;
      while ((duration = durations.exec(text))) durationPositions.add(duration.index);
    }
    const re = /"((?:[^"\\]|\\.)*)"|\b(true|false|null)\b|-?\d+/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      if (durationPositions.has(m.index)) continue;
      let value: unknown;
      if (m[1] !== undefined) {
        try { value = JSON.parse(`"${m[1]}"`); }
        catch { throw new Error('invalid quoted rule value'); }
      }
      else if (m[2]) value = m[2].toLowerCase() === 'null' ? null : m[2].toLowerCase() === 'true';
      else value = Number(m[0]);
      found.push({ at: m.index, value });
    }
    if (/\b(?:is one of|is none of these|is none of|contains any of these)\b/i.test(text)) return found.map(x => x.value);
    return found.map(x => x.value);
  }

  private detectFact(text: string): string {
    const lower = text.toLowerCase();
    const feature = this.detectFeature(lower);
    if (feature) return feature;
    if (/sim (?:was )?swapped|sim swap|sim card (?:was )?replaced/.test(lower)) return 'f.mins_since_sim_swap';
    if (/failed to log in|failed login|unsuccessful login/.test(lower)) {
      const w = /in the (\d+) minutes? before|in (\d+) minutes? before|in the last (\d+) minutes?/i.exec(text);
      if (w) return `f.failed_logins_${w[1] ?? w[2] ?? w[3]}m`;
      if (/same device|this device/.test(lower)) return 'f.dev_fail_30m';
      return 'f.failed_25m';
    }
    if (/outgoing payments?|outgoing transactions?|transfers,? mfs cash-outs,? card payments or bill payments/.test(lower)) {
      const w = /in the (\d+) minutes? before|in (\d+) minutes? before|in the last (\d+) minutes?/i.exec(text);
      if (w) {
        const minutes = w[1] ?? w[2] ?? w[3];
        return minutes === '60' ? 'f.out_cnt_60m' : `f.out_count_${minutes}m`;
      }
      return 'f.out_cnt_60m';
    }
    if (/payee.*never paid|never paid.*payee|new payee/.test(lower)) return 'counterparty.is_new';
    if (/confirmed fraud|confirmed.*(?:fraud|fraudster)|fraudster payee/.test(lower)) return 'counterparty.confirmed_fraud';
    if (/beneficiary.*added|added.*beneficiary/.test(lower)) return 'counterparty.mins_since_beneficiary_add';
    if (/first paid.*payee|days ago.*first/.test(lower)) return 'counterparty.first_seen_days';
    if (/available balance|could still spend|account balance/.test(lower)) return 'account.balance';
    if (/hour of the event|hour.*dhaka|clock in dhaka/.test(lower)) return 'txn.hour';
    if (/same as.*home|geo.*home|home geo/.test(lower)) return 'txn.geo_is_home';
    if (/percentage.*monthly|percent of.*monthly|monthly average/.test(lower)) return 'txn.amount_pct_of_monthly_avg';
    if (/different.*mfs agents|number of different agents/.test(lower)) return 'f.agents_90m';
    if (/number of bill payments/.test(lower)) return 'f.bills_20m';
    if (/number of card payments.*30 minutes/.test(lower)) return 'f.card_30m';
    if (/largest.*card payments.*120 minutes/.test(lower)) return 'f.card_max_120m';
    if (/largest.*card payments.*30 minutes/.test(lower)) return 'f.card_max_30m';
    if (/card payments.*5 minutes/.test(lower)) return 'f.card_cnt_5m';
    if (/card payments.*10 minutes/.test(lower)) return 'f.card_count_10m';
    if (/card payments.*15 minutes/.test(lower)) return 'f.card_txn_15m';
    if (/largest.*cash-outs.*45 minutes/.test(lower)) return 'f.cash_max_45m';
    if (/cash-outs.*60 minutes.*customer/.test(lower)) return 'f.cash_count_60m';
    if (/cash-outs.*10 minutes/.test(lower)) return 'f.cashouts_10m';
    if (/senders.*payee.*30 minutes/.test(lower)) return 'f.cp_senders_30m';
    if (/sum.*transfers or logins|transfers or logins.*sum/.test(lower)) return 'f.cust_amt_60m';
    if (/large.*transfers or mfs cash-outs|at least 10000.*device/.test(lower)) return 'f.dev_big_60m';
    if (/different customers.*device|different people.*device/.test(lower)) return 'f.dev_people_60m';
    if (/different devices.*customer/.test(lower)) return 'f.devices_60m';
    if (/last (?:transfer )?memo/.test(lower)) return 'f.last_memo';
    if (/last (?:outgoing )?memo/.test(lower)) return 'f.last_out_memo';
    if (/last password reset method|latest password reset method/.test(lower)) return 'f.last_reset_method';
    if (/device change.*minutes ago|minutes since.*device change/.test(lower)) return 'f.mins_since_device_change';
    if (/minutes since.*failed login|latest failed login.*minutes ago/.test(lower)) return 'f.mins_since_fail';
    if (/minutes since.*successful login|latest successful login/.test(lower)) return 'f.mins_since_login';
    if (/minutes since.*outgoing payment|latest outgoing payment/.test(lower)) return 'f.mins_since_out';
    if (/minutes since.*password reset|latest password reset/.test(lower)) return 'f.mins_since_reset';
    if (/new device from.*device change|latest device change.*new device/.test(lower)) return 'f.new_device';
    if (/sum.*new payee transfers|new payee.*sum/.test(lower)) return 'f.out_new_sum_90m';
    if (/outgoing amount.*30 minutes|sum.*outgoing.*30 minutes/.test(lower)) return /current event also counts|including this one/.test(lower) ? 'f.out_sum_30m_inc' : 'f.out_sum_30m';
    if (/sum.*outgoing|total.*outgoing amount/.test(lower)) {
      const w = /(\d+) minutes?/.exec(lower); return `f.out_sum_${w?.[1] ?? 30}m`;
    }
    if (/largest.*transfer.*60 minutes/.test(lower)) return 'f.tr_max_60m';
    if (/different payers.*60 minutes/.test(lower)) return 'f.payers_60m';
    if (/different senders.*15 minutes/.test(lower)) return 'f.senders_15m';
    if (/different senders.*60 minutes/.test(lower)) return 'f.senders_to_cp_60m';
    if (/small card payments|card payments.*at most 100/.test(lower)) return 'f.small_card_10m';
    if (/event type|type of event|kind of event|(?:this|it|the event) (?:is|was) (?:a )?(?:login|device change|sim swap|password reset|beneficiary add|transfer|cash-out|card payment|bill payment|salary credit|incoming remittance|analyst verdict)/.test(lower)) return 'event.type';
    const field = FIELD_HINTS.find(([re]) => re.test(text));
    if (field) {
      if (field[1] === 'event.type') {
        for (const [phrase, type] of Object.entries(EVENT_TYPES)) if (lower.includes(phrase)) return 'event.type';
      }
      return field[1];
    }
    if (/\bamount\b/.test(lower)) return 'event.amount';
    if (/event type|type of event/.test(lower)) return 'event.type';
    return `unknown.${lower.slice(0, 80)}`;
  }

  private detectFeature(lower: string): string | null {
    const windowMatch = /(?:in|over|during) (?:the )?(\d+) minutes?|last (\d+) minutes?|within (\d+) minutes?/i.exec(lower);
    const minutes = Number(windowMatch?.[1] ?? windowMatch?.[2] ?? windowMatch?.[3] ?? 0);
    const currentIncluded = /current event also counts|including this event|including this one|this event also counts/.test(lower);
    const maxLike = /largest|maximum|max(?:imum)? amount|highest amount/.test(lower);
    const countLike = /number of|count of|how many|times|payments|transactions/.test(lower);
    const distinctLike = /different|distinct|unique/.test(lower);

    if (/sum|total amount/.test(lower) && /transfer/.test(lower) && /new payee|never paid|first payment/.test(lower)) return 'f.out_new_sum_90m';
    if (/sim (?:swap|swapped)|sim card (?:replaced|was replaced)/.test(lower) && /minutes?/.test(lower)) return 'f.mins_since_sim_swap';
    if (/password reset/.test(lower) && /minutes? since|minutes? ago/.test(lower)) return 'f.mins_since_reset';
    if (/device change/.test(lower) && /minutes? since|minutes? ago/.test(lower)) return 'f.mins_since_device_change';
    if (/successful login|successful logins|logged in successfully/.test(lower) && /minutes? since|minutes? ago/.test(lower)) return 'f.mins_since_login';
    if (/failed login|failed to log in|unsuccessful login/.test(lower) && /minutes? since|minutes? ago/.test(lower)) return 'f.mins_since_fail';
    if (/outgoing (?:payment|payments|transaction|transactions)/.test(lower) && /minutes? since|minutes? ago/.test(lower)) return 'f.mins_since_out';

    if (/failed to log in|failed login|unsuccessful login/.test(lower)) {
      if (/same device|this device/.test(lower)) return 'f.dev_fail_30m';
      if (/minutes? since|minutes? ago/.test(lower)) return 'f.mins_since_fail';
      if (/\b\d+\s+or more times\b|number of|count of|how many/.test(lower) || minutes > 0) {
        return minutes === 25 ? 'f.failed_25m' : `f.failed_logins_${minutes || 30}m`;
      }
      return 'event.success';
    }
    if (/mfs agents|different agents|agent ids/.test(lower) && /cash.?outs?/.test(lower)) return 'f.agents_90m';
    // Classify the four-way outgoing-payment phrase before seeing its parenthetical
    // list, which also contains "card payments" and "bill payments" and must not
    // become a card-only or bill-only fact.
    if (/outgoing payments?|outgoing transactions?|transfers,? mfs cash-outs,? card payments or bill payments/.test(lower)) {
      if (/new payee|never paid before|first payment to/.test(lower) && /sum|total amount/.test(lower)) return 'f.out_new_sum_90m';
      if (/sum|total amount/.test(lower)) return minutes === 30 && currentIncluded ? 'f.out_sum_30m_inc' : `f.out_sum_${minutes || 30}m`;
      if (minutes === 60) return 'f.out_cnt_60m';
      if ([10,15,20,25,30].includes(minutes)) return `f.out_count_${minutes}m`;
      return 'f.out_cnt_60m';
    }
    if (/bill payments?/.test(lower) && countLike) return 'f.bills_20m';
    if (/card payments?|card transactions?/.test(lower)) {
      if (/at most 100|100 or less|small/.test(lower)) return 'f.small_card_10m';
      if (maxLike) return minutes === 120 ? 'f.card_max_120m' : 'f.card_max_30m';
      if (minutes === 5) return 'f.card_cnt_5m';
      if (minutes === 10) return 'f.card_count_10m';
      if (minutes === 15) return 'f.card_txn_15m';
      if (minutes === 30) return 'f.card_30m';
    }
    if (/mfs cash.?outs?|cash.?outs?/.test(lower)) {
      if (maxLike) return 'f.cash_max_45m';
      if (/same customer|customer.?s/.test(lower) && minutes === 60) return 'f.cash_count_60m';
      if (minutes === 10) return 'f.cashouts_10m';
    }
    if (/card.?testing|card payments?/.test(lower) && /small charges/.test(lower)) return 'f.small_card_10m';
    if (/transfers?/.test(lower) && /payee|counterparty|senders?|payers?/.test(lower)) {
      if (distinctLike && /sender|payer|account/.test(lower)) {
        if (minutes === 15) return 'f.senders_15m';
        if (minutes === 30) return 'f.cp_senders_30m';
        if (minutes === 60) return currentIncluded ? 'f.senders_to_cp_60m' : 'f.payers_60m';
      }
    }
    if (/transfers?/.test(lower) && maxLike && minutes === 60) return 'f.tr_max_60m';
    if (/different customers|different people/.test(lower) && /same device|device/.test(lower)) return 'f.dev_people_60m';
    if (/different devices|number of devices/.test(lower) && /same customer|customer/.test(lower)) return 'f.devices_60m';
    if (/device/.test(lower) && /transfer|cash.?out/.test(lower) && /10000|at least ten thousand/.test(lower)) return 'f.dev_big_60m';
    if (/sum|total amount/.test(lower) && /transfers? or logins|logins? or transfers?/.test(lower)) return 'f.cust_amt_60m';
    if (/memo/.test(lower) && /latest|last/.test(lower)) return /cash.?out|outgoing/.test(lower) ? 'f.last_out_memo' : 'f.last_memo';
    if (/password reset method/.test(lower) && /latest|last/.test(lower)) return 'f.last_reset_method';
    if (/new device/.test(lower) && /device change|latest/.test(lower)) return 'f.new_device';
    return null;
  }
}

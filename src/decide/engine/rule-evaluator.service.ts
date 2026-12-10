import { Injectable } from '@nestjs/common';
import { Condition, CompiledRule } from '../../common/types/rule.types';
import { FactsService } from './facts.service';
import { NightEvent } from '../../common/types/event.types';
import { NightState } from './state.service';

export interface RuleResult {
  decision: 'APPROVE' | 'HOLD' | 'DECLINE';
  reason_codes: string[];
  matched_rules: string[];
  freeze: boolean;
  facts: Record<string, unknown>;
}

@Injectable()
export class RuleEvaluatorService {
  constructor(private readonly factsService: FactsService) {}

  evaluate(state: NightState, event: NightEvent): RuleResult {
    const requested = this.factsService.requestedFacts(state);
    const facts = this.factsService.compute(state, event, requested);
    const liveRules = state.rules;
    if (!liveRules) return { decision: 'APPROVE', reason_codes: ['NONE'], matched_rules: [], freeze: false, facts };
    let decision = liveRules.default.decision;
    const reasons: string[] = [];
    const matched: string[] = [];
    let freeze = false;
    for (const rule of liveRules.rules) {
      if (!rule.enabled || !this.matches(rule.when, event, state, facts)) continue;
      matched.push(rule.id);
      decision = rule.then.decision;
      reasons.push(rule.then.reason);
      if (rule.then.decision === 'DECLINE' && rule.then.freeze === true) freeze = true;
      if (rule.stop) break;
    }
    return { decision, reason_codes: reasons.length ? reasons : [liveRules.default.reason], matched_rules: matched, freeze: decision === 'DECLINE' && freeze, facts };
  }

  private matches(condition: Condition, event: NightEvent, state: NightState, facts: Record<string, unknown>): boolean {
    if ('all' in condition) return condition.all.every(c => this.matches(c, event, state, facts));
    if ('any' in condition) return condition.any.some(c => this.matches(c, event, state, facts));
    if ('not' in condition) return !this.matches(condition.not, event, state, facts);
    const value = condition.fact.startsWith('event.') ? this.path(event, condition.fact.slice(6)) : facts[condition.fact] ?? this.factsService.valueFor(state, event, condition.fact);
    if (condition.op === 'is_missing') return value === null || value === undefined;
    if (value === null || value === undefined) return false;
    switch (condition.op) {
      case 'eq': return this.sameTypeEqual(value, condition.value);
      case 'neq': return this.sameTypeComparable(value, condition.value) && !this.sameTypeEqual(value, condition.value);
      case 'gt': return typeof value === 'number' && typeof condition.value === 'number' && value > condition.value;
      case 'gte': return typeof value === 'number' && typeof condition.value === 'number' && value >= condition.value;
      case 'lt': return typeof value === 'number' && typeof condition.value === 'number' && value < condition.value;
      case 'lte': return typeof value === 'number' && typeof condition.value === 'number' && value <= condition.value;
      case 'in': return Array.isArray(condition.value) && condition.value.some(v => this.sameTypeEqual(value, v));
      case 'not_in': return Array.isArray(condition.value) && !condition.value.some(v => this.sameTypeEqual(value, v));
      case 'contains_any':
        if (typeof value !== 'string' || !Array.isArray(condition.value) || !condition.value.every(v => typeof v === 'string')) return false;
        return condition.value.some(v => typeof v === 'string' && value.normalize('NFC').toLowerCase().includes(v.normalize('NFC').toLowerCase()));
      default: return false;
    }
  }

  private sameTypeComparable(a: unknown, b: unknown): boolean {
    return typeof a === typeof b && (a === null ? b === null : true);
  }
  private sameTypeEqual(a: unknown, b: unknown): boolean {
    return this.sameTypeComparable(a, b) && a === b;
  }
  private path(obj: unknown, path: string): unknown {
    return path.split('.').reduce<unknown>((cur, part) => cur !== null && typeof cur === 'object' ? (cur as Record<string, unknown>)[part] : undefined, obj);
  }
}

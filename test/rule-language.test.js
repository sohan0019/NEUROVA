const assert = require('node:assert/strict');
const { test } = require('node:test');
const { RuleCompilerService } = require('../dist/decide/engine/rule-compiler.service');
const { RuleEvaluatorService } = require('../dist/decide/engine/rule-evaluator.service');
const { FactsService } = require('../dist/decide/engine/facts.service');
const night = require('./fixtures/Night_Watch_Night_0.json');

const compiler = new RuleCompilerService();
const base = { version: 'TEST', default: { decision: 'APPROVE', reason: 'NONE' } };
function compile(text) { return compiler.compile({ ...base, rules: [{ id: 'R', priority: 1, enabled: true, text }] }).rules[0]; }
function condition(text) { return compile(`If ${text}, approve it with no fraud reason and keep checking the rest.`).when; }

test('the exact Night 0 rule wording compiles to the intended facts, groups, and outcomes', () => {
  const start = night.deliveries.find(x => x.event.type === 'SESSION_START').event;
  const update = night.deliveries.find(x => x.event.type === 'RULES_UPDATE').event;
  const first = compiler.compile(start.config.rules).rules[0];
  assert.deepEqual(first.when, { all: [
    { fact: 'f.mins_since_sim_swap', op: 'lte', value: 60 },
    { fact: 'counterparty.is_new', op: 'eq', value: true },
    { any: [
      { fact: 'event.amount', op: 'gte', value: 50000 },
      { fact: 'f.out_count_10m', op: 'gte', value: 1 },
    ] },
  ] });
  assert.deepEqual(first.then, { decision: 'DECLINE', reason: 'ACCOUNT_TAKEOVER', freeze: true });
  assert.equal(first.stop, true);

  const second = compiler.compile(update.rules).rules[1];
  assert.deepEqual(second.when, { all: [
    { fact: 'f.failed_logins_45m', op: 'gte', value: 2 },
    { fact: 'f.mins_since_sim_swap', op: 'lte', value: 60 },
  ] });
  assert.deepEqual(second.then, { decision: 'HOLD', reason: 'ACCOUNT_TAKEOVER' });
  assert.equal(second.stop, false);
});

test('spoken group markers preserve all/any/not nesting', () => {
  assert.deepEqual(condition('any one of these: the amount is 100 or more, the transfer rail is one of "NPSB", "RTGS"'), { any: [
    { fact: 'event.amount', op: 'gte', value: 100 },
    { fact: 'event.rail', op: 'in', value: ['NPSB', 'RTGS'] },
  ] });
  assert.deepEqual(condition('all of these: the amount is 100 or more, either the transfer rail is "NPSB" or the transfer rail is "RTGS"'), { all: [
    { fact: 'event.amount', op: 'gte', value: 100 },
    { any: [
      { fact: 'event.rail', op: 'eq', value: 'NPSB' },
      { fact: 'event.rail', op: 'eq', value: 'RTGS' },
    ] },
  ] });
  assert.deepEqual(condition('it is not the case that the amount is 100 or more'), { not: { fact: 'event.amount', op: 'gte', value: 100 } });
  assert.throws(() => condition('the amount is 100 or more and the transfer rail is "NPSB" or the transfer rail is "RTGS"'), /ambiguous condition grouping/);
});

test('all documented comparison, list, substring, and missing operators compile', () => {
  const cases = [
    ['the amount equals 7', 'eq', 7],
    ['the amount is not equal to 7', 'neq', 7],
    ['the amount is more than 7', 'gt', 7],
    ['the amount is at least 7', 'gte', 7],
    ['the amount is less than 7', 'lt', 7],
    ['the amount is at most 7', 'lte', 7],
    ['the memo is one of these: "Cash", "GROCERY"', 'in', ['Cash', 'GROCERY']],
    ['the memo is none of these: "Cash", "GROCERY"', 'not_in', ['Cash', 'GROCERY']],
    ['the memo contains any of these, ignoring case: "Cash", "GROCERY"', 'contains_any', ['Cash', 'GROCERY']],
    ['the memo is missing or null', 'is_missing', undefined],
  ];
  for (const [text, op, value] of cases) {
    const got = condition(text);
    assert.equal(got.op, op, text);
    if (value !== undefined) assert.deepEqual(got.value, value, text);
  }
});

test('fact comparisons keep JSON types strict and contains_any uses NFC plus lowercase', () => {
  const facts = new FactsService();
  const evaluator = new RuleEvaluatorService(facts);
  const event = { type: 'TRANSFER', amount: 7, memo: 'Cafe\u0301 BONUS', rail: 'NPSB', counterparty: { first_seen: null } };
  const baseState = { history: [], accounts: new Map(), confirmedFraudPayees: new Set(), beneficiaryAdds: [] };
  const matches = text => evaluator.evaluate({ ...baseState, rules: compiler.compile({ ...base, rules: [{ id: 'R', priority: 1, enabled: true, text }] }) }, event).matched_rules.length === 1;
  assert.equal(matches("If it's a transfer to a payee they have never paid before, approve it with no fraud reason and keep checking the rest."), true);
  assert.equal(matches("If it's a transfer to a payee they have never paid before equals the number 1, approve it with no fraud reason and keep checking the rest."), false);
  assert.equal(matches('If the memo contains any of these, ignoring case: "CAFÉ", approve it with no fraud reason and keep checking the rest.'), true);
  assert.equal(matches('If the memo is missing or null, approve it with no fraud reason and keep checking the rest.'), false);
});

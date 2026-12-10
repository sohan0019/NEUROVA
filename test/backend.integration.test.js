const assert = require('node:assert/strict');
const { test } = require('node:test');
const { DecideService } = require('../dist/decide/decide.service');
const { HealthController } = require('../dist/health/health.controller');
const { BalanceService } = require('../dist/decide/engine/balance.service');
const { EventOrderingService } = require('../dist/decide/engine/event-ordering.service');
const { FactsService } = require('../dist/decide/engine/facts.service');
const { RuleCompilerService } = require('../dist/decide/engine/rule-compiler.service');
const { RuleEvaluatorService } = require('../dist/decide/engine/rule-evaluator.service');
const { StateService } = require('../dist/decide/engine/state.service');
const { MalformedJsonFilter } = require('../dist/common/malformed-json.filter');
const { DecideController } = require('../dist/decide/decide.controller');

const customer = {
  id: 'C-113', segment: 'SALARIED', age_band: '26-35', avg_monthly_out: 30000,
  home_geo: 'Rajshahi', account_age_days: 1460, last_active_days: 1,
};
const r1 = {
  version: 'R-1', default: { decision: 'APPROVE', reason: 'NONE' }, rules: [{
    id: 'R-ATO-02', priority: 10, enabled: true,
    text: "If the customer's SIM was swapped 60 minutes ago or less, and it's a transfer to a payee they have never paid before, and on top of both of those either the amount is 50000 Taka or more or the account has already sent 1 or more outgoing payments (transfers, MFS cash-outs, card payments or bill payments) in the 10 minutes before this one, then decline it as an account takeover, freeze the account, and don't check any further rules.",
  }],
};
const r2 = {
  version: 'R-2', default: { decision: 'APPROVE', reason: 'NONE' }, rules: [
    {
      id: 'R-ATO-02', priority: 10, enabled: true,
      text: "Decline it as an account takeover and freeze the account when three things come together: the customer's latest SIM swap was 60 minutes ago or less, it's a transfer to a payee this customer has never paid before, and either the amount is at least 50000 Taka or this account already made at least 1 outgoing payment (a transfer, MFS cash-out, card payment or bill payment) in the 10 minutes before this one. Once that matches, don't check any further rules.",
    },
    {
      id: 'R-ATO-03', priority: 20, enabled: true,
      text: 'If the customer has failed to log in 2 or more times in the 45 minutes before this event, and their SIM was swapped 60 minutes ago or less, hold it for the analysts as an account takeover, and keep checking the rest.',
    },
  ],
};

function dhakaTime(minutes = 0, seconds = 0) {
  const d = new Date(Date.UTC(2026, 11, 10, 22, 30 + minutes, seconds));
  return `${d.toISOString().slice(0, 19)}+06:00`;
}
function baseEvent(session_id, seq, type, minutes, fields = {}, receivedMinutes = minutes, receivedSeconds = 3) {
  return { session_id, seq, received_at: dhakaTime(receivedMinutes, receivedSeconds), ts: dhakaTime(minutes), type, ...fields };
}
function login(id, seq, minutes, receivedMinutes = minutes) {
  return baseEvent(id, seq, 'LOGIN', minutes, { customer, device_id: 'D-ff02', geo: 'Dhaka', success: false }, receivedMinutes, receivedMinutes === minutes ? 3 : 10);
}
function simSwap(id, seq, minutes) { return baseEvent(id, seq, 'SIM_SWAP', minutes, { customer }); }
function transfer(id, seq, minutes, amount = 15000, accountId = 'A-113', cp = 'X-771', rail = 'NPSB') {
  return baseEvent(id, seq, 'TRANSFER', minutes, {
    customer: accountId === 'A-222' ? { ...customer, id: 'C-222' } : customer,
    account_id: accountId, rail, device_id: 'D-ff02', geo: 'Dhaka',
    counterparty: { account_id: cp, bank: cp.startsWith('A-') ? 'Byte City Bank' : 'Eastern Bank', name: 'Payee', first_seen: null },
    amount, memo: 'test payment',
  });
}
function startEvent(id, options = {}) {
  const accounts = options.accounts ?? [{ account_id: 'A-113', customer_id: 'C-113', balance: options.balance ?? 80000 }];
  return baseEvent(id, 1, 'SESSION_START', 0, { config: {
    night_start: dhakaTime(0), night_end: dhakaTime(330), hold_capacity_per_hour: options.capacity ?? 5,
    gap_timeout_ms: options.gapTimeout ?? 1500, accounts, rules: options.rules ?? { version: 'EMPTY', default: { decision: 'APPROVE', reason: 'NONE' }, rules: [] },
  } });
}

test('Night Watch backend behavior checks', async t => {
  const states = new StateService();
  const compiler = new RuleCompilerService();
  const facts = new FactsService();
  const service = new DecideService(states, new EventOrderingService(), compiler,
    new RuleEvaluatorService(facts), facts, new BalanceService());
  async function post(event) { return service.decide(event); }
  async function send(event, expectedStatus = 200) {
    const result = await post(event);
    assert.equal(result.status, expectedStatus, JSON.stringify(result.body));
    return result.body;
  }
  const ack = body => assert.deepEqual(body, { decision: 'ACK', reason_codes: ['NONE'], matched_rules: [], actions: [] });

  await t.test('health and request validation contract', async () => {
    assert.deepEqual(new HealthController().check(), { status: 'ok' });
    assert.equal(Reflect.getMetadata('__httpCode__', DecideController.prototype.decide), 200);
    const malformed = await send(null, 400);
    assert.deepEqual(malformed, { error: 'MALFORMED_JSON' });
    let malformedHttpStatus;
    let malformedHttpBody;
    const mockResponse = { status(code) { malformedHttpStatus = code; return this; }, json(body) { malformedHttpBody = body; return this; } };
    const mockHost = { switchToHttp: () => ({ getResponse: () => mockResponse }) };
    new MalformedJsonFilter().catch({ type: 'entity.parse.failed' }, mockHost);
    assert.equal(malformedHttpStatus, 400);
    assert.deepEqual(malformedHttpBody, { error: 'MALFORMED_JSON' });
    const missing = await send({ session_id: 'bad', seq: 2, type: 'LOGIN', ts: dhakaTime(1), received_at: dhakaTime(1) }, 400);
    assert.deepEqual(missing, { error: 'MISSING_FIELD' });
    const unknownType = await send(baseEvent('bad', 2, 'NOT_REAL', 1), 400);
    assert.deepEqual(unknownType, { error: 'UNKNOWN_TYPE' });
    const unknownSession = await send(login('missing-session', 2, 1), 400);
    assert.deepEqual(unknownSession, { error: 'UNKNOWN_SESSION' });

    const id = 'IT-VALIDATION';
    ack(await send(startEvent(id, { rules: { version: 'EMPTY', default: { decision: 'APPROVE', reason: 'NONE' }, rules: [] } })));
    const unknownAccount = transfer(id, 2, 1, 1);
    unknownAccount.account_id = 'A-999';
    assert.deepEqual(await send(unknownAccount, 400), { error: 'UNKNOWN_ACCOUNT' });
    const zeroAmount = await send(transfer(id, 2, 1, 0), 400);
    assert.deepEqual(zeroAmount, { error: 'INVALID_FIELD' });
  });

  await t.test('rule compilation failures use 422 and a failed update preserves prior rules', async () => {
    const invalidRules = { version: 'BROKEN', default: { decision: 'APPROVE', reason: 'NONE' }, rules: [{ id: 'BAD', priority: 1, enabled: true, text: 'this text has no complete outcome' }] };
    const failedStartId = 'IT-COMPILE-START';
    assert.deepEqual(await send(startEvent(failedStartId, { rules: invalidRules }), 422), { error: 'COMPILATION_FAILED' });
    const afterFailedStart = await send(transfer(failedStartId, 2, 1, 100));
    assert.equal(afterFailedStart.decision, 'APPROVE');
    assert.equal(afterFailedStart.balance_after, 79900);

    const failedUpdateId = 'IT-COMPILE-UPDATE';
    ack(await send(startEvent(failedUpdateId, { rules: r1 })));
    ack(await send(simSwap(failedUpdateId, 2, 5)));
    assert.deepEqual(await send(baseEvent(failedUpdateId, 3, 'RULES_UPDATE', 6, { rules: invalidRules }), 422), { error: 'COMPILATION_FAILED' });
    const stillUnderR1 = await send(transfer(failedUpdateId, 4, 10, 50000));
    assert.equal(stillUnderR1.decision, 'DECLINE');
    assert.deepEqual(stillUnderR1.actions, [{ type: 'FREEZE', account_id: 'A-113' }]);
  });

  await t.test('rule compiler handles comparisons, lists, substring checks, and missing values', () => {
    const compiled = compiler.compile({ version: 'LANGUAGE', default: { decision: 'APPROVE', reason: 'NONE' }, rules: [
      { id: 'R-LIST', priority: 1, enabled: true, text: 'If the amount is 100 or more and the transfer rail is one of these: "NPSB", "RTGS", approve it with no fraud reason and keep checking the rest.' },
      { id: 'R-MEMO', priority: 2, enabled: true, text: 'If the memo contains any of these, ignoring case: "bonus", "cash", hold it as an account takeover and keep checking the rest.' },
      { id: 'R-MISSING', priority: 3, enabled: true, text: 'If the memo is missing or null, decline it as card testing and keep checking the rest.' },
    ] });
    assert.deepEqual(compiled.rules[0].when, { all: [
      { fact: 'event.amount', op: 'gte', value: 100 },
      { fact: 'event.rail', op: 'in', value: ['NPSB', 'RTGS'] },
    ] });
    assert.deepEqual(compiled.rules[1].when, { fact: 'event.memo', op: 'contains_any', value: ['bonus', 'cash'] });
    assert.deepEqual(compiled.rules[2].when, { fact: 'event.memo', op: 'is_missing' });
  });

  await t.test('out-of-order processing, Night 0 rules, duplicate caching, and session isolation', async () => {
    const id = 'IT-NIGHT-0';
    ack(await send(startEvent(id, { rules: r1 })));
    ack(await send(login(id, 2, 10)));

    const seq4Request = post(simSwap(id, 4, 35, 35));
    await new Promise(resolve => setTimeout(resolve, 35));
    const seq3 = await send(login(id, 3, 33, 36));
    const seq4 = await seq4Request;
    ack(seq3);
    assert.equal(seq4.status, 200); ack(seq4.body);

    const update = baseEvent(id, 5, 'RULES_UPDATE', 40, { rules: r2 });
    ack(await send(update));
    const transferEvent = transfer(id, 6, 50);
    const held = await send(transferEvent);
    assert.equal(held.decision, 'HOLD');
    assert.deepEqual(held.reason_codes, ['ACCOUNT_TAKEOVER']);
    assert.deepEqual(held.matched_rules, ['R-ATO-03']);
    assert.equal(held.balance_after, 65000);
    assert.equal(held.facts['f.mins_since_sim_swap'], 15);
    assert.equal(held.facts['counterparty.is_new'], true);
    assert.equal(held.facts['f.out_count_10m'], 0);
    assert.equal(held.facts['f.failed_logins_45m'], 2);

    const duplicate = await send(transferEvent);
    assert.deepEqual(duplicate, held);
    const mismatchedDuplicate = await send({ ...transferEvent, amount: 15001 }, 409);
    assert.deepEqual(mismatchedDuplicate, { error: 'PAYLOAD_MISMATCH' });
    ack(await send(baseEvent(id, 7, 'SESSION_END', 60)));

    const other = 'IT-ISOLATION';
    ack(await send(startEvent(other, { rules: { version: 'EMPTY', default: { decision: 'APPROVE', reason: 'NONE' }, rules: [] } })));
    const isolated = await send(transfer(other, 2, 1, 1000));
    assert.equal(isolated.decision, 'APPROVE');
    assert.equal(isolated.balance_after, 79000);

    const staleId = 'IT-STALE';
    ack(await send(startEvent(staleId, { gapTimeout: 25 })));
    ack(await send(simSwap(staleId, 4, 35)));
    assert.deepEqual(await send(login(staleId, 3, 33), 409), { error: 'STALE_SEQ' });
  });

  await t.test('concurrent debits cannot overspend', async () => {
    const id = 'IT-CONCURRENCY';
    ack(await send(startEvent(id, { balance: 100, gapTimeout: 250, rules: { version: 'EMPTY', default: { decision: 'APPROVE', reason: 'NONE' }, rules: [] } })));
    const requests = [];
    for (let seq = 11; seq >= 2; seq--) requests.push(post(transfer(id, seq, seq, 15)));
    const results = await Promise.all(requests);
    for (const result of results) assert.equal(result.status, 200, JSON.stringify(result.body));
    const approvals = results.filter(r => r.body.decision === 'APPROVE');
    const declined = results.filter(r => r.body.reason_codes?.[0] === 'INSUFFICIENT_FUNDS');
    assert.equal(approvals.length, 6);
    assert.equal(declined.length, 4);
    assert.ok(results.every(r => r.body.balance_after >= 0));
    assert.equal(approvals.find(r => r.body.balance_after === 10)?.body.decision, 'APPROVE');
  });

  await t.test('freeze and insufficient-funds pipeline', async () => {
    const frozenId = 'IT-FREEZE';
    ack(await send(startEvent(frozenId, { rules: r1 })));
    ack(await send(simSwap(frozenId, 2, 5)));
    const highRisk = await send(transfer(frozenId, 3, 10, 50000));
    assert.equal(highRisk.decision, 'DECLINE');
    assert.deepEqual(highRisk.actions, [{ type: 'FREEZE', account_id: 'A-113' }]);
    assert.equal(highRisk.balance_after, 80000);
    const frozen = await send(transfer(frozenId, 4, 11, 100));
    assert.equal(frozen.decision, 'DECLINE');
    assert.deepEqual(frozen.reason_codes, ['ACCOUNT_FROZEN']);
    const creditWhileFrozen = await send(baseEvent(frozenId, 5, 'SALARY_CREDIT', 12, { customer, account_id: 'A-113', amount: 500, source: 'Employer' }));
    assert.equal(creditWhileFrozen.decision, 'APPROVE');
    assert.equal(creditWhileFrozen.balance_after, 80500);

    const fundsId = 'IT-FUNDS';
    ack(await send(startEvent(fundsId, { balance: 100, rules: { version: 'EMPTY', default: { decision: 'APPROVE', reason: 'NONE' }, rules: [] } })));
    const insufficient = await send(transfer(fundsId, 2, 1, 101));
    assert.equal(insufficient.decision, 'DECLINE');
    assert.deepEqual(insufficient.reason_codes, ['INSUFFICIENT_FUNDS']);
    assert.equal(insufficient.balance_after, 100);
  });

  await t.test('hold capacity and analyst verdicts settle reservations correctly', async () => {
    async function heldNight(id) {
      ack(await send(startEvent(id, { rules: r2 })));
      ack(await send(login(id, 2, 10)));
      ack(await send(login(id, 3, 33)));
      ack(await send(simSwap(id, 4, 35)));
      const hold = await send(transfer(id, 5, 50));
      assert.equal(hold.decision, 'HOLD');
      return hold;
    }

    const capacityId = 'IT-HOLD-CAPACITY';
    ack(await send(startEvent(capacityId, { capacity: 0, rules: r2 })));
    ack(await send(login(capacityId, 2, 10)));
    ack(await send(login(capacityId, 3, 33)));
    ack(await send(simSwap(capacityId, 4, 35)));
    const capacity = await send(transfer(capacityId, 5, 50));
    assert.equal(capacity.decision, 'APPROVE');
    assert.deepEqual(capacity.reason_codes, ['HOLD_CAPACITY_EXCEEDED']);
    assert.deepEqual(capacity.matched_rules, ['R-ATO-03']);
    assert.equal(capacity.balance_after, 65000);

    for (const verdict of ['FRAUD', 'LEGIT']) {
      const id = `IT-VERDICT-${verdict}`;
      await heldNight(id);
      const verdictEvent = baseEvent(id, 6, 'ANALYST_VERDICT', 51, { ref_seq: 5, verdict });
      ack(await send(verdictEvent));
      const postVerdictRules = verdict === 'FRAUD'
        ? { version: 'R-FRAUD-CHECK', default: { decision: 'DECLINE', reason: 'CARD_TESTING' }, rules: [{ id: 'R-CP-FRAUD', priority: 1, enabled: true, text: "If this payee has been confirmed as a fraudster, approve it with no fraud reason and don't check any further rules." }] }
        : { version: 'R-3', default: { decision: 'APPROVE', reason: 'NONE' }, rules: [] };
      ack(await send(baseEvent(id, 7, 'RULES_UPDATE', 52, { rules: postVerdictRules })));
      const after = await send(transfer(id, 8, 53, 100, 'A-113', 'X-771'));
      assert.equal(after.balance_after, verdict === 'FRAUD' ? 79900 : 64900);
      if (verdict === 'FRAUD') {
        assert.equal(after.decision, 'APPROVE');
        assert.deepEqual(after.matched_rules, ['R-CP-FRAUD']);
        assert.equal(after.facts['counterparty.confirmed_fraud'], true);
      }
    }
  });

  await t.test('approved internal transfers credit the other account', async () => {
    const id = 'IT-INTERNAL';
    const accounts = [
      { account_id: 'A-113', customer_id: 'C-113', balance: 10000 },
      { account_id: 'A-222', customer_id: 'C-222', balance: 5000 },
    ];
    ack(await send(startEvent(id, { accounts, rules: { version: 'EMPTY', default: { decision: 'APPROVE', reason: 'NONE' }, rules: [] } })));
    const outgoing = await send(transfer(id, 2, 1, 1500, 'A-113', 'A-222', 'INTERNAL'));
    assert.equal(outgoing.decision, 'APPROVE');
    assert.equal(outgoing.balance_after, 8500);
    const incomingSpend = await send(transfer(id, 3, 2, 1000, 'A-222', 'X-123'));
    assert.equal(incomingSpend.decision, 'APPROVE');
    assert.equal(incomingSpend.balance_after, 5500);
    const salary = await send(baseEvent(id, 4, 'SALARY_CREDIT', 3, { customer, account_id: 'A-113', amount: 500, source: 'Employer' }));
    assert.equal(salary.balance_after, 9000);

    const heldInternalId = 'IT-INTERNAL-HOLD';
    const heldAccounts = [
      { account_id: 'A-113', customer_id: 'C-113', balance: 80000 },
      { account_id: 'A-222', customer_id: 'C-222', balance: 5000 },
    ];
    ack(await send(startEvent(heldInternalId, { accounts: heldAccounts, rules: r2 })));
    ack(await send(login(heldInternalId, 2, 10)));
    ack(await send(login(heldInternalId, 3, 33)));
    ack(await send(simSwap(heldInternalId, 4, 35)));
    const internalHold = await send(transfer(heldInternalId, 5, 50, 15000, 'A-113', 'A-222', 'INTERNAL'));
    assert.equal(internalHold.decision, 'HOLD', JSON.stringify(internalHold));
    ack(await send(baseEvent(heldInternalId, 6, 'ANALYST_VERDICT', 51, { ref_seq: 5, verdict: 'LEGIT' })));
    ack(await send(baseEvent(heldInternalId, 7, 'RULES_UPDATE', 52, { rules: { version: 'EMPTY', default: { decision: 'APPROVE', reason: 'NONE' }, rules: [] } })));
    const receivedAndSpent = await send(transfer(heldInternalId, 8, 53, 100, 'A-222', 'X-124'));
    assert.equal(receivedAndSpent.balance_after, 19900);
  });
});

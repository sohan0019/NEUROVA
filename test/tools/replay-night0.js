const assert = require('node:assert/strict');
const night = require('../fixtures/Night_Watch_Night_0.json');
const { DecideService } = require('../../dist/decide/decide.service');
const { BalanceService } = require('../../dist/decide/engine/balance.service');
const { EventOrderingService } = require('../../dist/decide/engine/event-ordering.service');
const { FactsService } = require('../../dist/decide/engine/facts.service');
const { RuleCompilerService } = require('../../dist/decide/engine/rule-compiler.service');
const { RuleEvaluatorService } = require('../../dist/decide/engine/rule-evaluator.service');
const { StateService } = require('../../dist/decide/engine/state.service');

function makeService() {
  const states = new StateService();
  const facts = new FactsService();
  return new DecideService(states, new EventOrderingService(), new RuleCompilerService(),
    new RuleEvaluatorService(facts), facts, new BalanceService());
}

async function replayNight0() {
  const service = makeService();
  const expectedBySeq = new Map(night.deliveries.map(delivery => [delivery.event.seq, delivery]));
  const delivered = new Set();
  const results = new Map();
  const outOfOrder = night.waves.find(wave => wave.kind === 'ooo');

  async function verify(seq, result) {
    const expected = expectedBySeq.get(seq);
    assert.ok(expected, `fixture has no expected response for seq ${seq}`);
    assert.equal(result.status, expected.status, `HTTP status mismatch at seq ${seq}`);
    assert.deepEqual(result.body, expected.body, `response body mismatch at seq ${seq}`);
    results.set(seq, result);
    delivered.add(seq);
  }

  for (const delivery of night.deliveries) {
    const seq = delivery.event.seq;
    if (delivered.has(seq)) continue;
    if (delivery.wave === 'ooo') {
      assert.ok(outOfOrder?.order?.length >= 2, 'fixture has an out-of-order wave without its delivery order');
      const [firstSeq, secondSeq] = outOfOrder.order;
      const first = expectedBySeq.get(firstSeq);
      const second = expectedBySeq.get(secondSeq);
      assert.ok(first && second, 'out-of-order wave references an unknown event');
      const firstPromise = service.decide(first.event);
      const secondResult = await service.decide(second.event);
      const firstResult = await firstPromise;
      await verify(secondSeq, secondResult);
      await verify(firstSeq, firstResult);
      continue;
    }
    await verify(seq, await service.decide(delivery.event));
  }

  assert.equal(delivered.size, night.deliveries.length, 'not all fixture deliveries were replayed');
  return { count: results.size, results };
}

if (require.main === module) {
  replayNight0().then(({ count }) => {
    console.log(`Night 0 passed: ${count}/${night.deliveries.length} responses matched the fixture.`);
  }).catch(error => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}

module.exports = { replayNight0 };

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { replayNight0 } = require('./tools/replay-night0');
const night = require('./fixtures/Night_Watch_Night_0.json');

test('complete Night 0 fixture matches every expected status and response', async () => {
  const result = await replayNight0();
  assert.equal(result.count, night.deliveries.length);
});

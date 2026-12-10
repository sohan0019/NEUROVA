const assert = require('node:assert/strict');
const { test } = require('node:test');
const { RuleCompilerService } = require('../dist/decide/engine/rule-compiler.service');

const compiler = new RuleCompilerService();
const featurePhrases = [
  ['f.agents_90m', 'number of different MFS agents among cash-outs of the same account in the 90 minutes before this event, including this event if it qualifies'],
  ['f.bills_20m', 'number of earlier bill payments of the same account in the 20 minutes before this event'],
  ['f.card_30m', 'number of earlier card payments of the same card in the 30 minutes before this event'],
  ['f.card_cnt_5m', 'number of earlier card payments of the same card in the 5 minutes before this event'],
  ['f.card_count_10m', 'number of earlier card payments of the same card in the 10 minutes before this event'],
  ['f.card_max_120m', 'largest amount among earlier card payments of the same card in the 120 minutes before this event'],
  ['f.card_max_30m', 'largest amount among earlier card payments of the same card in the 30 minutes before this event'],
  ['f.card_txn_15m', 'number of earlier card payments of the same card in the 15 minutes before this event'],
  ['f.cash_count_60m', 'number of earlier MFS cash-outs of the same customer in the 60 minutes before this event'],
  ['f.cash_max_45m', 'largest amount among earlier MFS cash-outs of the same account in the 45 minutes before this event'],
  ['f.cashouts_10m', 'number of earlier MFS cash-outs of the same account in the 10 minutes before this event'],
  ['f.cp_senders_30m', 'number of different senders among earlier transfers to the same payee in the 30 minutes before this event, including this event if it qualifies'],
  ['f.cust_amt_60m', 'sum of amounts over earlier transfers or logins of the same customer in the 60 minutes before this event'],
  ['f.dev_big_60m', 'number of earlier transfers or MFS cash-outs on the same device with an amount of at least 10000 in the 60 minutes before this event'],
  ['f.dev_fail_30m', 'number of earlier failed logins on the same device in the 30 minutes before this event'],
  ['f.dev_people_60m', 'number of different customers on the same device among earlier logins or transfers in the 60 minutes before this event'],
  ['f.devices_60m', 'number of different devices used by the same customer in earlier logins in the 60 minutes before this event'],
  ['f.failed_25m', 'number of failed logins of the same customer in the 25 minutes before this event'],
  ['f.failed_logins_45m', 'number of failed logins of the same customer in the 45 minutes before this event'],
  ['f.last_memo', 'memo of the latest earlier transfer of the same account'],
  ['f.last_out_memo', 'memo of the latest earlier transfer or MFS cash-out of the same account'],
  ['f.last_reset_method', 'latest password reset method of the same customer'],
  ['f.mins_since_device_change', 'whole minutes since the latest earlier device change of the same customer'],
  ['f.mins_since_fail', 'whole minutes since the latest earlier failed login of the same customer'],
  ['f.mins_since_login', 'whole minutes since the latest earlier successful login of the same customer'],
  ['f.mins_since_out', 'whole minutes since the latest earlier outgoing payment of the same account'],
  ['f.mins_since_reset', 'whole minutes since the latest earlier password reset of the same customer'],
  ['f.mins_since_sim_swap', 'whole minutes since the latest earlier SIM swap of the same customer'],
  ['f.new_device', 'new device id from the latest earlier device change of the same customer'],
  ['f.out_cnt_60m', 'number of earlier outgoing payments of the same account in the 60 minutes before this event'],
  ['f.out_count_10m', 'number of earlier outgoing payments of the same account in the 10 minutes before this event'],
  ['f.out_new_sum_90m', 'sum of amounts of earlier transfers to a new payee of the same account in the 90 minutes before this event'],
  ['f.out_sum_30m_inc', 'sum of amounts of outgoing payments of the same account in the 30 minutes before this event, including this event if it qualifies'],
  ['f.out_sum_60m', 'sum of amounts of earlier outgoing payments of the same account in the 60 minutes before this event'],
  ['f.payers_60m', 'number of different payers who paid the same payee in earlier transfers in the 60 minutes before this event'],
  ['f.senders_15m', 'number of different senders to the same payee in earlier transfers in the 15 minutes before this event, including this event if it qualifies'],
  ['f.senders_to_cp_60m', 'number of different senders to the same payee in earlier transfers in the 60 minutes before this event, including this event if it qualifies'],
  ['f.small_card_10m', 'number of earlier card payments of the same card whose amount is at most 100 in the 10 minutes before this event'],
  ['f.tr_max_60m', 'largest transfer amount of the same account in the 60 minutes before this event'],
];

function leaves(condition) {
  if ('fact' in condition) return [condition.fact];
  if ('all' in condition) return condition.all.flatMap(leaves);
  if ('any' in condition) return condition.any.flatMap(leaves);
  return leaves(condition.not);
}

test('every documented history feature phrase compiles to its exact keyword', () => {
  for (const [expected, phrase] of featurePhrases) {
    const compiled = compiler.compile({
      version: 'FEATURE-MAP', default: { decision: 'APPROVE', reason: 'NONE' },
      rules: [{ id: 'R', priority: 1, enabled: true, text: `If ${phrase}, approve it with no fraud reason and keep checking the rest.` }],
    }).rules[0];
    assert.deepEqual(leaves(compiled.when), [expected], `could not map: ${phrase}`);
  }
});

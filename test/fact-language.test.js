const assert = require('node:assert/strict');
const { test } = require('node:test');
const { RuleCompilerService } = require('../dist/decide/engine/rule-compiler.service');

const compiler = new RuleCompilerService();
const factPhrases = [
  ['event.type', 'the type of event'],
  ['event.amount', 'the amount of this event'],
  ['event.account_id', 'the account id of this event'],
  ['event.customer.id', "the customer's id"],
  ['event.customer.segment', "the customer's segment"],
  ['event.customer.age_band', "the customer's age band"],
  ['event.customer.account_age_days', 'days since the account was opened'],
  ['event.customer.last_active_days', "days since the customer's last activity"],
  ['event.customer.avg_monthly_out', 'average monthly outgoing amount'],
  ['event.customer.home_geo', "the customer's home city"],
  ['event.geo', 'the transfer was made in geo'],
  ['event.device_id', 'device used for this transfer'],
  ['event.rail', 'transfer rail'],
  ['event.memo', 'memo text'],
  ['event.counterparty.account_id', "payee's account"],
  ['event.counterparty.bank', "payee's bank"],
  ['event.counterparty.name', "payee's name"],
  ['event.counterparty.first_seen', 'first seen date for this payee'],
  ['event.agent_id', 'MFS agent who paid the cash-out'],
  ['event.card_id', 'card id'],
  ['event.merchant.id', 'merchant identifier'],
  ['event.merchant.category', 'merchant category'],
  ['event.merchant.country', 'merchant country'],
  ['event.entry_mode', 'entry mode'],
  ['event.biller_category', 'biller category'],
  ['event.source', 'salary source'],
  ['event.source_country', 'remittance source country'],
  ['event.success', 'whether the login worked'],
  ['event.old_device_id', 'old device id'],
  ['event.new_device_id', 'new device id'],
  ['event.method', 'password reset method'],
  ['event.beneficiary.account_id', 'beneficiary account id'],
  ['event.beneficiary.bank', 'beneficiary bank'],
  ['event.beneficiary.name', 'beneficiary name'],
  ['event.ref_seq', 'seq of the earlier event the verdict is about'],
  ['event.verdict', "the analyst's verdict"],
  ['account.balance', 'what the customer could still spend from the account just before this event'],
  ['txn.hour', 'the hour on the Dhaka clock when the event happened'],
  ['txn.geo_is_home', "whether the event's geo is the same as the customer's home location"],
  ['txn.amount_pct_of_monthly_avg', 'the amount as a percentage of the monthly average outgoing amount'],
  ['counterparty.is_new', 'whether the customer has never paid this payee before'],
  ['counterparty.first_seen_days', 'how many days ago the customer first paid this payee'],
  ['counterparty.confirmed_fraud', 'whether analysts confirmed this payee as a fraudster'],
  ['counterparty.mins_since_beneficiary_add', 'minutes since the customer added this payee as a beneficiary'],
];

function leaves(condition) {
  if ('fact' in condition) return [condition.fact];
  if ('all' in condition) return condition.all.flatMap(leaves);
  if ('any' in condition) return condition.any.flatMap(leaves);
  return leaves(condition.not);
}

test('documented event fields and built-in facts map to their exact keywords', () => {
  for (const [expected, phrase] of factPhrases) {
    const rule = compiler.compile({
      version: 'FACT-MAP', default: { decision: 'APPROVE', reason: 'NONE' },
      rules: [{ id: 'R', priority: 1, enabled: true, text: `If ${phrase}, approve it with no fraud reason and keep checking the rest.` }],
    }).rules[0];
    assert.deepEqual(leaves(rule.when), [expected], `could not map: ${phrase}`);
  }
});

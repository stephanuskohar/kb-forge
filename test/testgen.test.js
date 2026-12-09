var test = require('node:test');
var assert = require('node:assert');
var Testgen = require('../core/testgen.js');

function entry(overrides) {
  var e = {
    id: 'e1', title: 'seller gmv', owner: 'team-x',
    whyItMatters: 'It drives commission payouts.',
    facts: [
      { subject: 'seller gmv', attribute: 'definition', value: 'sum of gmv from orders', date: null },
      { subject: 'orders', attribute: 'partition', value: 'grass_date', date: null },
      { subject: 'orders', attribute: 'filter:status', value: 'completed', date: null }
    ]
  };
  for (var k in overrides) e[k] = overrides[k];
  return e;
}

test('generates a "What is" question from the definition fact', function () {
  var cases = Testgen.generate(entry({}));
  assert.ok(cases.some(function (c) { return c.question === 'What is seller gmv?' && c.entryId === 'e1'; }));
});

test('generates a "Which filter" question from a partition fact', function () {
  var cases = Testgen.generate(entry({}));
  assert.ok(cases.some(function (c) { return c.question === 'Which filter does orders need?'; }));
});

test('generates a "Who owns" question when an owner is set', function () {
  var cases = Testgen.generate(entry({}));
  assert.ok(cases.some(function (c) { return c.question === 'Who owns seller gmv?'; }));
});

test('skips the "Who owns" question when there is no owner', function () {
  var cases = Testgen.generate(entry({ owner: '' }));
  assert.ok(!cases.some(function (c) { return c.question.indexOf('Who owns') === 0; }));
});

test('generates a "Why does X exclude Y" question only when whyItMatters is present', function () {
  var cases = Testgen.generate(entry({}));
  assert.ok(cases.some(function (c) { return c.question === 'Why does seller gmv exclude status?'; }));
});

test('skips the "Why does X exclude Y" question when whyItMatters is empty', function () {
  var cases = Testgen.generate(entry({ whyItMatters: '' }));
  assert.ok(!cases.some(function (c) { return c.question.indexOf('Why does') === 0; }));
});

test('skips the "Which filter" question when there is no partition fact', function () {
  var cases = Testgen.generate(entry({
    facts: [{ subject: 'seller gmv', attribute: 'definition', value: 'sum of gmv from orders', date: null }]
  }));
  assert.ok(!cases.some(function (c) { return c.question.indexOf('Which filter') === 0; }));
});

test('checkRetrieval passes when the source entry is in the top 3 matches', function () {
  var e1 = entry({ id: 'e1', title: 'seller gmv' });
  var other = entry({ id: 'other', title: 'buyer aov', facts: [] });
  var testCase = Testgen.generate(e1)[0];
  var result = Testgen.checkRetrieval(testCase, [e1, other], []);
  assert.strictEqual(result.pass, true);
  assert.ok(result.top3.indexOf('e1') !== -1);
});

test('checkRetrieval fails when the source entry is not among the candidates', function () {
  var e1 = entry({ id: 'e1', title: 'seller gmv' });
  var other = entry({ id: 'other', title: 'buyer aov', facts: [] });
  var testCase = Testgen.generate(e1)[0];
  var result = Testgen.checkRetrieval(testCase, [other], []);
  assert.strictEqual(result.pass, false);
});

test('grade passes when the answer text contains the expected fact value', function () {
  var expectedFact = { subject: 'seller gmv', attribute: 'definition', value: 'sum of gmv from orders', date: null };
  assert.strictEqual(Testgen.grade('Seller GMV is the Sum Of Gmv From Orders, roughly.', expectedFact), true);
});

test('grade fails when the answer text does not contain the expected fact value', function () {
  var expectedFact = { subject: 'seller gmv', attribute: 'definition', value: 'sum of gmv from orders', date: null };
  assert.strictEqual(Testgen.grade('I am not sure.', expectedFact), false);
});

test('generate caps at 10 questions total across templates', function () {
  var bigEntry = entry({
    facts: [
      { subject: 'seller gmv', attribute: 'definition', value: 'x', date: null },
      { subject: 'orders', attribute: 'partition', value: 'grass_date', date: null },
      { subject: 'sellers', attribute: 'partition', value: 'ds', date: null },
      { subject: 'buyers', attribute: 'partition', value: 'dt', date: null },
      { subject: 'a', attribute: 'partition', value: 'c1', date: null },
      { subject: 'b', attribute: 'partition', value: 'c2', date: null },
      { subject: 'c', attribute: 'partition', value: 'c3', date: null },
      { subject: 'd', attribute: 'partition', value: 'c4', date: null },
      { subject: 'f', attribute: 'partition', value: 'c5', date: null },
      { subject: 'g', attribute: 'partition', value: 'c6', date: null },
      { subject: 'h', attribute: 'partition', value: 'c7', date: null }
    ]
  });
  var cases = Testgen.generate(bigEntry);
  assert.ok(cases.length <= 10);
});

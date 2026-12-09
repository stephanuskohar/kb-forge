var test = require('node:test');
var assert = require('node:assert');
var Gaps = require('../core/gaps.js');

function baseEntry(overrides) {
  var entry = {
    id: 'e1', title: 'seller gmv',
    plainDefinition: 'seller gmv is the sum of gmv from orders.',
    explanation: 'seller gmv is the sum of gmv from orders.',
    whenToUse: 'What is seller gmv?',
    whyItMatters: 'It drives commission payouts.',
    pitfalls: [],
    example: 'A seller with 10 orders of $5 each has seller gmv of $50.',
    owner: 'team-x',
    facts: []
  };
  for (var key in overrides) entry[key] = overrides[key];
  return entry;
}

test('empty whyItMatters with a filter fact asks why the metric excludes that filter', function () {
  var entry = baseEntry({
    whyItMatters: '',
    facts: [{ subject: 'orders', attribute: 'filter:status', value: 'completed', date: null }]
  });
  var gaps = Gaps.run(entry, {});
  assert.ok(gaps.some(function (g) {
    return g.field === 'whyItMatters' && g.question === 'Why does seller gmv exclude status?';
  }));
});

test('empty whyItMatters with no filter fact asks a generic why-it-matters question', function () {
  var entry = baseEntry({ whyItMatters: '', facts: [] });
  var gaps = Gaps.run(entry, {});
  assert.ok(gaps.some(function (g) {
    return g.field === 'whyItMatters' && g.question === 'Why does seller gmv matter?';
  }));
});

test('empty owner asks who owns the metric', function () {
  var entry = baseEntry({ owner: '' });
  var gaps = Gaps.run(entry, {});
  assert.ok(gaps.some(function (g) {
    return g.field === 'owner' && g.question === 'Who owns seller gmv?';
  }));
});

test('empty example asks for a real example value', function () {
  var entry = baseEntry({ example: '' });
  var gaps = Gaps.run(entry, {});
  assert.ok(gaps.some(function (g) {
    return g.field === 'example' && g.question === 'What is a real example value of seller gmv?';
  }));
});

test('an undefined acronym in prose asks what it means', function () {
  var entry = baseEntry({ explanation: 'GMV excludes COGS from the total.' });
  var gaps = Gaps.run(entry, { synonyms: [] });
  assert.ok(gaps.some(function (g) {
    return g.field === 'acronym' && g.question === 'What does GMV mean?';
  }));
  assert.ok(gaps.some(function (g) {
    return g.field === 'acronym' && g.question === 'What does COGS mean?';
  }));
});

test('an acronym already covered by the synonym dictionary is not flagged', function () {
  var entry = baseEntry({ explanation: 'GMV is the headline number.' });
  var gaps = Gaps.run(entry, { synonyms: [{ term: 'gmv', alias: 'gross_merchandise_value' }] });
  assert.ok(!gaps.some(function (g) { return g.field === 'acronym'; }));
});

test('a fully filled-in entry with no acronyms has no gaps', function () {
  var entry = baseEntry({});
  var gaps = Gaps.run(entry, {});
  assert.deepStrictEqual(gaps, []);
});

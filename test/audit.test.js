var test = require('node:test');
var assert = require('node:assert');
var Audit = require('../core/audit.js');

function entry(overrides) {
  var e = {
    id: 'e1', title: 'seller gmv',
    plainDefinition: 'seller gmv is the sum of gmv from orders.',
    explanation: 'seller gmv is the sum of gmv from orders.',
    whenToUse: 'What is seller gmv?',
    whyItMatters: 'It drives commission payouts.',
    pitfalls: [],
    example: 'A seller with 10 orders of $5 each has seller gmv of $50.',
    codeRef: '',
    facts: [{ subject: 'gmv', attribute: 'definition', value: 'sum of gmv from orders', date: null }],
    owner: 'team-x',
    source: 's1',
    updatedAt: '2024-02-01',
    version: 1,
    status: 'active',
    verified: true
  };
  for (var k in overrides) e[k] = overrides[k];
  return e;
}

test('coverage is defined terms over terms seen across sources', function () {
  var sources = [{ id: 's1', type: 'doc', rawText: 'GMV excludes refunds. SKU count matters.', ingestedAt: '2024-01-01' }];
  var entries = [entry({ title: 'seller gmv', facts: [{ subject: 'gmv', attribute: 'definition', value: 'x', date: null }] })];
  var result = Audit.score(entries, sources, []);
  assert.ok(Math.abs(result.coverage - 0.5) < 1e-9);
});

test('coverage is 1 when no terms are seen across sources', function () {
  var result = Audit.score([entry({})], [], []);
  assert.strictEqual(result.coverage, 1);
});

test('consistency penalizes conflicting fact pairs across entries', function () {
  var entries = [
    entry({ id: 'e1', facts: [{ subject: 'gmv', attribute: 'definition', value: 'sum of gmv from orders', date: null }] }),
    entry({ id: 'e2', title: 'seller gmv v2', facts: [{ subject: 'gmv', attribute: 'definition', value: 'sum of net_gmv from orders', date: null }] })
  ];
  var result = Audit.score(entries, [], []);
  assert.ok(Math.abs(result.consistency - 0.5) < 1e-9);
});

test('consistency is 1 when there are no facts at all', function () {
  var result = Audit.score([entry({ facts: [] })], [], []);
  assert.strictEqual(result.consistency, 1);
});

test('duplication penalizes near-duplicate entry pairs', function () {
  var entries = [
    entry({ id: 'e1', title: 'seller gmv', explanation: 'seller gmv is the sum of gmv from orders.' }),
    entry({ id: 'e2', title: 'seller gmv', explanation: 'seller gmv is the sum of gmv from orders.' })
  ];
  var result = Audit.score(entries, [], []);
  assert.ok(Math.abs(result.duplication - 0.5) < 1e-9);
});

test('freshness counts an entry stale when updatedAt is before its source was ingested', function () {
  var sources = [{ id: 's1', type: 'doc', rawText: '', ingestedAt: '2024-03-01' }];
  var entries = [entry({ source: 's1', updatedAt: '2024-01-01' })];
  var result = Audit.score(entries, sources, []);
  assert.strictEqual(result.freshness, 0);
});

test('freshness counts an entry fresh when updatedAt is after its source was ingested', function () {
  var sources = [{ id: 's1', type: 'doc', rawText: '', ingestedAt: '2024-01-01' }];
  var entries = [entry({ source: 's1', updatedAt: '2024-03-01' })];
  var result = Audit.score(entries, sources, []);
  assert.strictEqual(result.freshness, 1);
});

test('freshness is 1 when no entries are linked to a source', function () {
  var result = Audit.score([entry({ source: '' })], [], []);
  assert.strictEqual(result.freshness, 1);
});

test('ownership requires both an owner and a source', function () {
  var entries = [
    entry({ id: 'e1', owner: 'team-x', source: 's1' }),
    entry({ id: 'e2', owner: '', source: 's1' })
  ];
  var result = Audit.score(entries, [], []);
  assert.ok(Math.abs(result.ownership - 0.5) < 1e-9);
});

test('intentPresent counts an entry with whyItMatters or a pitfall', function () {
  var entries = [
    entry({ id: 'e1', whyItMatters: 'It drives payouts.', pitfalls: [] }),
    entry({ id: 'e2', whyItMatters: '', pitfalls: [] })
  ];
  var result = Audit.score(entries, [], []);
  assert.ok(Math.abs(result.intentPresent - 0.5) < 1e-9);
});

test('questionFit counts an entry whose whenToUse names a question pattern', function () {
  var entries = [
    entry({ id: 'e1', whenToUse: 'What is seller gmv?' }),
    entry({ id: 'e2', whenToUse: 'seller gmv is used in reports' })
  ];
  var result = Audit.score(entries, [], []);
  assert.ok(Math.abs(result.questionFit - 0.5) < 1e-9);
});

test('selfContained counts an entry whose acronyms resolve to another entry', function () {
  var entries = [
    entry({ id: 'e1', title: 'gmv', explanation: 'GMV is the headline metric.' }),
    entry({ id: 'e2', title: 'sku count', explanation: 'SKU count is undefined elsewhere.' })
  ];
  var result = Audit.score(entries, [], []);
  // e1's acronym GMV resolves to entry e1 itself (title match) -> self-contained
  // e2's acronym SKU does not resolve to any entry title -> not self-contained
  assert.ok(Math.abs(result.selfContained - 0.5) < 1e-9);
});

test('total is the documented weighted sum of all eight dimensions', function () {
  var entries = [entry({})];
  var result = Audit.score(entries, [], []);
  var expected = 0.20 * result.coverage + 0.20 * result.consistency + 0.10 * result.duplication +
    0.10 * result.freshness + 0.10 * result.ownership + 0.15 * result.selfContained +
    0.10 * result.intentPresent + 0.05 * result.questionFit;
  assert.ok(Math.abs(result.total - expected) < 1e-9);
});

test('lint flags raw SQL in prose', function () {
  var issues = Audit.lint(entry({ explanation: 'SELECT * FROM orders is the query.' }), {});
  assert.ok(issues.some(function (i) { return i.type === 'raw_sql_in_prose'; }));
});

test('lint flags an undefined acronym', function () {
  var issues = Audit.lint(entry({ explanation: 'COGS reduces the total.' }), { synonyms: [] });
  assert.ok(issues.some(function (i) { return i.type === 'undefined_acronym'; }));
});

test('lint does not flag an acronym covered by the synonym dictionary', function () {
  var issues = Audit.lint(entry({ explanation: 'COGS reduces the total.' }), { synonyms: [{ term: 'cogs', alias: 'cost of goods sold' }] });
  assert.ok(!issues.some(function (i) { return i.type === 'undefined_acronym'; }));
});

test('lint flags a dangling pronoun at the start of the explanation', function () {
  var issues = Audit.lint(entry({ explanation: 'It is a core metric used everywhere.' }), {});
  assert.ok(issues.some(function (i) { return i.type === 'dangling_pronoun'; }));
});

test('lint flags a sentence over 40 words', function () {
  var longSentence = new Array(45).fill('word').join(' ') + '.';
  var issues = Audit.lint(entry({ explanation: longSentence }), {});
  assert.ok(issues.some(function (i) { return i.type === 'long_sentence'; }));
});

test('lint flags vague words', function () {
  var issues = Audit.lint(entry({ explanation: 'This usually excludes refunds, maybe.' }), {});
  assert.ok(issues.some(function (i) { return i.type === 'vague_word'; }));
});

test('lint on a clean entry finds nothing', function () {
  var issues = Audit.lint(entry({}), { synonyms: [] });
  assert.deepStrictEqual(issues, []);
});

test('topFixes proposes filling a missing owner and reports a positive score gain', function () {
  var entries = [entry({ id: 'e1', owner: '', source: 's1' })];
  var fixes = Audit.topFixes(entries, [], [], 10);
  assert.ok(fixes.some(function (f) { return f.entryId === 'e1' && f.fix === 'Add an owner' && f.gain > 0; }));
});

test('topFixes returns at most the requested limit, sorted by gain descending', function () {
  var entries = [
    entry({ id: 'e1', owner: '', whenToUse: 'nothing to see' }),
    entry({ id: 'e2', owner: '', whenToUse: 'nothing to see' })
  ];
  var fixes = Audit.topFixes(entries, [], [], 1);
  assert.strictEqual(fixes.length, 1);
});

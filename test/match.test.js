var test = require('node:test');
var assert = require('node:assert');
var Match = require('../core/match.js');

test('entityJaccard is 1 for identical entity sets', function () {
  var score = Match.entityJaccard(['gmv', 'orders'], ['gmv', 'orders'], []);
  assert.strictEqual(score, 1);
});

test('entityJaccard is 0 for disjoint entity sets', function () {
  var score = Match.entityJaccard(['gmv'], ['sellers'], []);
  assert.strictEqual(score, 0);
});

test('entityJaccard is 0 for two empty sets (no false similarity)', function () {
  var score = Match.entityJaccard([], [], []);
  assert.strictEqual(score, 0);
});

test('entityJaccard computes intersection over union', function () {
  // A = {gmv, orders, seller_id}, B = {gmv, orders} -> intersection 2, union 3
  var score = Match.entityJaccard(['gmv', 'orders', 'seller_id'], ['gmv', 'orders'], []);
  assert.ok(Math.abs(score - 2 / 3) < 1e-9);
});

test('entityJaccard expands entities through the synonym dictionary before comparing', function () {
  // 'gmv' and 'gross_merchandise_value' only match because of the synonym pair
  var synonyms = [{ term: 'gmv', alias: 'gross_merchandise_value' }];
  var score = Match.entityJaccard(['gmv'], ['gross_merchandise_value'], synonyms);
  assert.strictEqual(score, 1);
});

test('levenshteinSimilarity is 1 for identical strings', function () {
  assert.strictEqual(Match.levenshteinSimilarity('seller gmv', 'seller gmv'), 1);
});

test('levenshteinSimilarity is 1 for two empty strings', function () {
  assert.strictEqual(Match.levenshteinSimilarity('', ''), 1);
});

test('levenshteinSimilarity is 0 for completely different strings of equal length', function () {
  // "abc" -> "xyz" is 3 substitutions on length 3 => 1 - 3/3 = 0
  assert.strictEqual(Match.levenshteinSimilarity('abc', 'xyz'), 0);
});

test('levenshteinSimilarity is between 0 and 1 for a partial match', function () {
  var sim = Match.levenshteinSimilarity('seller gmv', 'seller gmv v2');
  assert.ok(sim > 0 && sim < 1);
});

test('bm25 gives a document with matching terms a higher raw score than one with none', function () {
  var scores = Match.bm25('seller gmv', ['seller gmv definition', 'completely unrelated document text']);
  assert.ok(scores[0] > scores[1]);
  assert.strictEqual(scores[1], 0);
});

test('bm25Normalized scales the top raw score to 1 and keeps zero-match docs at 0', function () {
  var normalized = Match.bm25Normalized('seller gmv', ['seller gmv definition', 'completely unrelated document text']);
  assert.strictEqual(normalized[0], 1);
  assert.strictEqual(normalized[1], 0);
});

test('bm25Normalized is all zero when nothing in the corpus matches the query', function () {
  var normalized = Match.bm25Normalized('zzz', ['abc def', 'ghi jkl']);
  assert.deepStrictEqual(normalized, [0, 0]);
});

test('rank combines entityJaccard (0.5), bm25Normalized (0.35) and fuzzyTitle (0.15) and sorts descending', function () {
  var incoming = { title: 'seller gmv', text: 'seller gmv definition', entities: ['gmv', 'orders'] };
  var candidates = [
    { title: 'seller gmv', text: 'seller gmv definition', entities: ['gmv', 'orders'] },
    { title: 'completely different', text: 'completely unrelated document text', entities: ['sellers'] }
  ];
  var ranked = Match.rank(incoming, candidates, []);
  assert.strictEqual(ranked.length, 2);
  // identical candidate: entityJaccard=1, bm25Normalized=1, fuzzyTitle=1 -> score 1
  assert.ok(Math.abs(ranked[0].score - 1) < 1e-9);
  assert.strictEqual(ranked[0].candidate, candidates[0]);
  assert.ok(ranked[0].score > ranked[1].score);
});

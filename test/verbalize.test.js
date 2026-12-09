var test = require('node:test');
var assert = require('node:assert');
var Verbalize = require('../core/verbalize.js');

function baseExtracted(overrides) {
  var extracted = {
    tables: [
      { name: 'orders', alias: 'o' },
      { name: 'sellers', alias: 's' }
    ],
    joins: [],
    aggregates: [],
    whereConditions: [],
    partitionColumns: [],
    groupByColumns: [],
    unknownFragments: [],
    notices: []
  };
  for (var key in overrides) extracted[key] = overrides[key];
  return extracted;
}

test('metric sentence names the aggregate, function in words, expr in words, and table', function () {
  var extracted = baseExtracted({
    aggregates: [{ fn: 'SUM', expr: 'o.gmv', alias: 'total_gmv' }]
  });
  var result = Verbalize.run(extracted);
  assert.deepStrictEqual(result.sentences.metric, [
    'total_gmv is the sum of gmv from orders.'
  ]);
});

test('COUNT DISTINCT metric is worded as distinct count', function () {
  var extracted = baseExtracted({
    aggregates: [{ fn: 'COUNT DISTINCT', expr: 'o.order_id', alias: 'order_count' }]
  });
  var result = Verbalize.run(extracted);
  assert.deepStrictEqual(result.sentences.metric, [
    'order_count is the distinct count of order id from orders.'
  ]);
});

test('filter sentence renders = as "is"', function () {
  var extracted = baseExtracted({
    whereConditions: [{ table: 'orders', column: 'status', op: '=', value: 'completed', raw: "o.status = 'completed'" }]
  });
  var result = Verbalize.run(extracted);
  assert.deepStrictEqual(result.sentences.filter, [
    'It only counts rows where status is completed.'
  ]);
});

test('filter sentence renders >= as "is at least"', function () {
  var extracted = baseExtracted({
    whereConditions: [{ table: 'orders', column: 'price', op: '>=', value: '100', raw: 'o.price >= 100' }]
  });
  var result = Verbalize.run(extracted);
  assert.deepStrictEqual(result.sentences.filter, [
    'It only counts rows where price is at least 100.'
  ]);
});

test('filter sentence renders <> as "is not"', function () {
  var extracted = baseExtracted({
    whereConditions: [{ table: 'orders', column: 'status', op: '<>', value: 'cancelled', raw: "o.status <> 'cancelled'" }]
  });
  var result = Verbalize.run(extracted);
  assert.deepStrictEqual(result.sentences.filter, [
    'It only counts rows where status is not cancelled.'
  ]);
});

test('filter sentence renders IN as "is one of"', function () {
  var extracted = baseExtracted({
    whereConditions: [{ table: 'orders', column: 'region', op: 'IN', value: ['SG', 'MY'], raw: "o.region IN ('SG','MY')" }]
  });
  var result = Verbalize.run(extracted);
  assert.deepStrictEqual(result.sentences.filter, [
    'It only counts rows where region is one of SG, MY.'
  ]);
});

test('partition sentence names the table and column, with a scan warning', function () {
  var extracted = baseExtracted({
    partitionColumns: [{ table: 'orders', column: 'grass_date' }]
  });
  var result = Verbalize.run(extracted);
  assert.deepStrictEqual(result.sentences.partition, [
    'orders is partitioned by grass_date. Always filter on grass_date, or queries scan too much data.'
  ]);
});

test('join sentence names both tables and both keys', function () {
  var extracted = baseExtracted({
    joins: [{ tableA: 'orders', tableB: 'sellers', keyA: 'seller_id', keyB: 'seller_id' }]
  });
  var result = Verbalize.run(extracted);
  assert.deepStrictEqual(result.sentences.join, [
    'orders joins to sellers on seller_id = seller_id.'
  ]);
});

test('grain sentence lists all group-by columns', function () {
  var extracted = baseExtracted({
    groupByColumns: [{ table: 'orders', column: 'seller_id' }, { table: 'orders', column: 'grass_date' }]
  });
  var result = Verbalize.run(extracted);
  assert.deepStrictEqual(result.sentences.grain, [
    'Results are grouped by seller_id, grass_date.'
  ]);
});

test('explanation contains zero raw SQL when everything parses', function () {
  var extracted = baseExtracted({
    aggregates: [{ fn: 'SUM', expr: 'o.gmv', alias: 'total_gmv' }],
    whereConditions: [{ table: 'orders', column: 'status', op: '=', value: 'completed', raw: "o.status = 'completed'" }]
  });
  var result = Verbalize.run(extracted);
  assert.ok(!/\b(SELECT|GROUP BY|JOIN)\b/i.test(result.explanation));
  assert.ok(!/\w+\.\w+/.test(result.explanation));
});

test('unknown fragment is kept in backticks in explanation and raises a gap question', function () {
  var extracted = baseExtracted({
    unknownFragments: ["o.region LIKE 'SG%'"]
  });
  var result = Verbalize.run(extracted);
  assert.ok(result.explanation.indexOf("`o.region LIKE 'SG%'`") !== -1);
  assert.deepStrictEqual(result.gapQuestions, ["What does `o.region LIKE 'SG%'` mean?"]);
});

test('partition column produces a partition-filter pitfall', function () {
  var extracted = baseExtracted({
    partitionColumns: [{ table: 'orders', column: 'grass_date' }]
  });
  var result = Verbalize.run(extracted);
  assert.ok(result.pitfalls.some(function (p) { return /grass_date/.test(p); }));
});

test('status filter produces a status-filter pitfall', function () {
  var extracted = baseExtracted({
    whereConditions: [{ table: 'orders', column: 'status', op: '=', value: 'completed', raw: "o.status = 'completed'" }]
  });
  var result = Verbalize.run(extracted);
  assert.ok(result.pitfalls.some(function (p) { return /status/.test(p); }));
});

test('COUNT DISTINCT produces a distinct-count pitfall', function () {
  var extracted = baseExtracted({
    aggregates: [{ fn: 'COUNT DISTINCT', expr: 'o.order_id', alias: 'order_count' }]
  });
  var result = Verbalize.run(extracted);
  assert.ok(result.pitfalls.some(function (p) { return /distinct/i.test(p); }));
});

test('each aggregate produces a definition fact', function () {
  var extracted = baseExtracted({
    aggregates: [{ fn: 'SUM', expr: 'o.gmv', alias: 'total_gmv' }]
  });
  var result = Verbalize.run(extracted);
  assert.deepStrictEqual(result.facts, [
    { subject: 'total_gmv', attribute: 'definition', value: 'total_gmv is the sum of gmv from orders.', date: null }
  ]);
});

test('notices pass through unchanged', function () {
  var extracted = baseExtracted({ notices: ['CTE detected; CTEs are not supported by the local verbalizer.'] });
  var result = Verbalize.run(extracted);
  assert.deepStrictEqual(result.notices, ['CTE detected; CTEs are not supported by the local verbalizer.']);
});

test('computed metric (a ratio of aggregates) is never guessed: no fact, a gap question instead', function () {
  var extracted = baseExtracted({
    computedMetrics: [{ expr: '(sum(a.price_pp * a.amount)) / sum(a.amount)', alias: 'asp' }]
  });
  var result = Verbalize.run(extracted);
  assert.deepStrictEqual(result.facts, []);
  assert.ok(result.gapQuestions.some(function (q) { return q.indexOf('asp') !== -1; }));
  assert.ok(result.explanation.indexOf('`(sum(a.price_pp * a.amount)) / sum(a.amount)`') !== -1);
});

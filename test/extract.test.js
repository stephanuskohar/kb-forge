var test = require('node:test');
var assert = require('node:assert');
var Extract = require('../core/extract.js');

var CLEAN_SQL =
  'SELECT\n' +
  '  o.seller_id,\n' +
  '  SUM(o.gmv) AS total_gmv,\n' +
  '  COUNT(DISTINCT o.order_id) AS order_count\n' +
  'FROM orders o\n' +
  'JOIN sellers s ON o.seller_id = s.seller_id\n' +
  "WHERE o.grass_date = '2024-01-01'\n" +
  "  AND o.status = 'completed'\n" +
  'GROUP BY o.seller_id';

test('extracts tables from FROM and JOIN with aliases', function () {
  var result = Extract.run(CLEAN_SQL);
  assert.deepStrictEqual(result.tables, [
    { name: 'orders', alias: 'o' },
    { name: 'sellers', alias: 's' }
  ]);
});

test('extracts join keys resolved to table names', function () {
  var result = Extract.run(CLEAN_SQL);
  assert.deepStrictEqual(result.joins, [
    { tableA: 'orders', tableB: 'sellers', keyA: 'seller_id', keyB: 'seller_id' }
  ]);
});

test('extracts aggregates including COUNT DISTINCT', function () {
  var result = Extract.run(CLEAN_SQL);
  assert.deepStrictEqual(result.aggregates, [
    { fn: 'SUM', expr: 'o.gmv', alias: 'total_gmv' },
    { fn: 'COUNT DISTINCT', expr: 'o.order_id', alias: 'order_count' }
  ]);
});

test('extracts partition-like WHERE column separately from generic filters', function () {
  var result = Extract.run(CLEAN_SQL);
  assert.deepStrictEqual(result.partitionColumns, [
    { table: 'orders', column: 'grass_date' }
  ]);
});

test('extracts generic WHERE condition with table resolved', function () {
  var result = Extract.run(CLEAN_SQL);
  assert.deepStrictEqual(result.whereConditions, [
    { table: 'orders', column: 'status', op: '=', value: 'completed', raw: "o.status = 'completed'" }
  ]);
});

test('extracts GROUP BY columns resolved to table', function () {
  var result = Extract.run(CLEAN_SQL);
  assert.deepStrictEqual(result.groupByColumns, [
    { table: 'orders', column: 'seller_id' }
  ]);
});

test('WHERE >= condition is extracted with op >=', function () {
  var sql = "SELECT SUM(o.gmv) AS g FROM orders o WHERE o.price >= 100";
  var result = Extract.run(sql);
  assert.deepStrictEqual(result.whereConditions, [
    { table: 'orders', column: 'price', op: '>=', value: '100', raw: 'o.price >= 100' }
  ]);
});

test('WHERE <> condition is extracted with op <>', function () {
  var sql = "SELECT SUM(o.gmv) AS g FROM orders o WHERE o.status <> 'cancelled'";
  var result = Extract.run(sql);
  assert.deepStrictEqual(result.whereConditions, [
    { table: 'orders', column: 'status', op: '<>', value: 'cancelled', raw: "o.status <> 'cancelled'" }
  ]);
});

test('WHERE IN condition is extracted with a value list', function () {
  var sql = "SELECT SUM(o.gmv) AS g FROM orders o WHERE o.region IN ('SG', 'MY')";
  var result = Extract.run(sql);
  assert.deepStrictEqual(result.whereConditions, [
    { table: 'orders', column: 'region', op: 'IN', value: ['SG', 'MY'], raw: "o.region IN ('SG', 'MY')" }
  ]);
});

test('unrecognized WHERE condition is kept as an unknown fragment, never guessed', function () {
  var sql = "SELECT SUM(o.gmv) AS g FROM orders o WHERE o.region LIKE 'SG%'";
  var result = Extract.run(sql);
  assert.deepStrictEqual(result.whereConditions, []);
  assert.deepStrictEqual(result.unknownFragments, ["o.region LIKE 'SG%'"]);
});

test('CTE query raises a notice and does not crash', function () {
  var sql = 'WITH recent AS (SELECT * FROM orders) SELECT * FROM recent';
  var result = Extract.run(sql);
  assert.ok(result.notices.some(function (n) { return /CTE/i.test(n); }));
});

test('window function query raises a notice and does not crash', function () {
  var sql = 'SELECT SUM(gmv) OVER (PARTITION BY seller_id) FROM orders';
  var result = Extract.run(sql);
  assert.ok(result.notices.some(function (n) { return /window/i.test(n); }));
});

test('clean query raises no notices', function () {
  var result = Extract.run(CLEAN_SQL);
  assert.deepStrictEqual(result.notices, []);
});

test('entities collects every identifier the matcher needs, deduped and lowercase', function () {
  var result = Extract.run(CLEAN_SQL);
  assert.deepStrictEqual(result.entities.slice().sort(), [
    'grass_date', 'order_count', 'orders', 'seller_id', 'sellers', 'status', 'total_gmv'
  ].sort());
});

test('entitiesFromText pulls acronyms and snake_case identifiers from plain docs', function () {
  var entities = Extract.entitiesFromText('GMV is computed from grass_date filters. SKU threshold applies.');
  assert.deepStrictEqual(entities.slice().sort(), ['gmv', 'grass_date', 'sku'].sort());
});

test('table name keeps the schema prefix instead of truncating at the dot', function () {
  var sql = 'SELECT SUM(a.gmv) AS g FROM mp_order.dwd_order_item_all_ent_df a GROUP BY a.seller_id';
  var result = Extract.run(sql);
  assert.deepStrictEqual(result.tables, [
    { name: 'mp_order.dwd_order_item_all_ent_df', alias: 'a' }
  ]);
});

test('a simple aggregate with an implicit alias (no AS) is still captured', function () {
  var sql = "SELECT coalesce(s.l1_cat, 'Others') l1_cat, COUNT(DISTINCT a.item_id) selling_sku FROM orders a JOIN s ON a.x = s.y GROUP BY 1";
  var result = Extract.run(sql);
  assert.deepStrictEqual(result.aggregates, [
    { fn: 'COUNT DISTINCT', expr: 'a.item_id', alias: 'selling_sku' }
  ]);
});

test('a ratio of two aggregates is flagged as a computed metric, not a wrong simple aggregate', function () {
  var sql = 'SELECT (sum(a.price_pp * a.amount)) / sum(a.amount) AS asp FROM orders a';
  var result = Extract.run(sql);
  assert.deepStrictEqual(result.aggregates, []);
  assert.deepStrictEqual(result.computedMetrics, [
    { expr: '(sum(a.price_pp * a.amount)) / sum(a.amount)', alias: 'asp' }
  ]);
});

test('positional GROUP BY resolves to the aliased SELECT column, not the raw ordinal', function () {
  var sql = "SELECT date(a.create_datetime) AS grass_date, coalesce(s.l1_cat, 'Others') l1_cat, SUM(a.gmv) AS total_gmv FROM orders a GROUP BY 1, 2";
  var result = Extract.run(sql);
  assert.deepStrictEqual(result.groupByColumns, [
    { table: null, column: 'grass_date' },
    { table: null, column: 'l1_cat' }
  ]);
});

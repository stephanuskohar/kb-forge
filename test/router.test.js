var test = require('node:test');
var assert = require('node:assert');
var Router = require('../core/router.js');

test('no candidates -> create, full confidence', function () {
  var incoming = { title: 'new metric', text: 'brand new metric definition', entities: ['newmetric'], facts: [] };
  var result = Router.run(incoming, [], []);
  assert.strictEqual(result.action, 'create');
  assert.strictEqual(result.confidence, 1);
  assert.ok(result.reason);
  assert.ok(result.evidence);
});

test('every decision returns {action, confidence, reason, evidence}', function () {
  var result = Router.run({ title: 'x', text: 'x', entities: [], facts: [] }, [], []);
  assert.ok('action' in result);
  assert.ok('confidence' in result);
  assert.ok('reason' in result);
  assert.ok('evidence' in result);
});

test('fact clash with no later-date/version signal -> conflict, never supersede', function () {
  var top = {
    id: 'e1', title: 'seller gmv', text: 'seller gmv is the sum of gmv from orders.',
    entities: ['gmv', 'orders'], status: 'active', version: 1,
    facts: [{ subject: 'gmv', attribute: 'definition', value: 'sum of gmv from orders', date: '2024-01-01' }]
  };
  var incoming = {
    title: 'seller gmv', text: 'seller gmv is the sum of gmv from orders.',
    entities: ['gmv', 'orders'],
    facts: [{ subject: 'gmv', attribute: 'definition', value: 'sum of net_gmv from orders', date: '2024-01-01' }]
  };
  var result = Router.run(incoming, [top], []);
  assert.strictEqual(result.action, 'conflict');
  assert.strictEqual(result.evidence.entryId, 'e1');
  assert.strictEqual(result.evidence.subject, 'gmv');
});

test('fact clash where incoming has a later date -> supersede', function () {
  var top = {
    id: 'e1', title: 'seller gmv', text: 'seller gmv is the sum of gmv from orders.',
    entities: ['gmv', 'orders'], status: 'active', version: 1,
    facts: [{ subject: 'gmv', attribute: 'definition', value: 'sum of gmv from orders', date: '2024-01-01' }]
  };
  var incoming = {
    title: 'seller gmv', text: 'seller gmv is the sum of gmv from orders.',
    entities: ['gmv', 'orders'],
    facts: [{ subject: 'gmv', attribute: 'definition', value: 'sum of net_gmv from orders', date: '2024-06-01' }]
  };
  var result = Router.run(incoming, [top], []);
  assert.strictEqual(result.action, 'supersede');
  assert.strictEqual(result.evidence.entryId, 'e1');
});

test('fact clash where incoming has a higher entry version -> supersede', function () {
  var top = {
    id: 'e1', title: 'seller gmv', text: 'seller gmv is the sum of gmv from orders.',
    entities: ['gmv', 'orders'], status: 'active', version: 1,
    facts: [{ subject: 'gmv', attribute: 'definition', value: 'sum of gmv from orders', date: null }]
  };
  var incoming = {
    title: 'seller gmv', text: 'seller gmv is the sum of gmv from orders.',
    entities: ['gmv', 'orders'], version: 2,
    facts: [{ subject: 'gmv', attribute: 'definition', value: 'sum of net_gmv from orders', date: null }]
  };
  var result = Router.run(incoming, [top], []);
  assert.strictEqual(result.action, 'supersede');
});

test('high score, no new facts -> duplicate', function () {
  var top = {
    id: 'e1', title: 'seller gmv', text: 'seller gmv is the sum of gmv from orders.',
    entities: ['gmv', 'orders'], status: 'active', version: 1,
    facts: [{ subject: 'gmv', attribute: 'definition', value: 'sum of gmv from orders', date: null }]
  };
  var incoming = {
    title: 'seller gmv', text: 'seller gmv is the sum of gmv from orders.',
    entities: ['gmv', 'orders'],
    facts: [{ subject: 'gmv', attribute: 'definition', value: 'sum of gmv from orders', date: null }]
  };
  var result = Router.run(incoming, [top], []);
  assert.strictEqual(result.action, 'duplicate');
  assert.strictEqual(result.evidence.entryId, 'e1');
});

test('high score with a genuinely new fact -> update, with an added-sentence diff', function () {
  var top = {
    id: 'c1', title: 'seller gmv', text: 'seller gmv is the sum of gmv from orders.',
    entities: ['gmv', 'orders'], status: 'active', version: 1,
    facts: [{ subject: 'gmv', attribute: 'definition', value: 'sum of gmv from orders', date: null }]
  };
  var incoming = {
    title: 'seller gmv',
    text: 'seller gmv is the sum of gmv from orders. It only counts rows where status is completed.',
    entities: ['gmv', 'orders', 'status'],
    facts: [
      { subject: 'gmv', attribute: 'definition', value: 'sum of gmv from orders', date: null },
      { subject: 'orders', attribute: 'filter:status', value: 'completed', date: null }
    ]
  };
  var result = Router.run(incoming, [top], []);
  assert.strictEqual(result.action, 'update');
  assert.strictEqual(result.evidence.newFacts.length, 1);
  assert.strictEqual(result.evidence.newFacts[0].attribute, 'filter:status');
  assert.ok(result.evidence.diff.added.indexOf('It only counts rows where status is completed.') !== -1);
});

test('two candidates mutually similar to each other, both decently similar to incoming -> merge', function () {
  var candidateA = {
    id: 'a', title: 'seller gmv total', text: 'seller gmv total definition text about orders.',
    entities: ['gmv', 'orders', 'seller_id'], status: 'active', version: 1,
    facts: [{ subject: 'gmv', attribute: 'owner', value: 'team-x', date: null }]
  };
  var candidateB = {
    id: 'b', title: 'seller gmv sum', text: 'seller gmv sum definition text about orders.',
    entities: ['gmv', 'orders', 'seller_id'], status: 'active', version: 1,
    facts: [{ subject: 'gmv', attribute: 'owner', value: 'team-x', date: null }]
  };
  var incoming = {
    title: 'seller total gmv', text: 'seller gmv definition text about total orders.',
    entities: ['gmv', 'orders', 'seller_id'],
    facts: [{ subject: 'gmv', attribute: 'definition', value: 'sum of gmv from orders', date: null }]
  };
  var result = Router.run(incoming, [candidateA, candidateB], []);
  assert.strictEqual(result.action, 'merge');
  assert.ok(result.evidence.entryIds.indexOf('a') !== -1);
  assert.ok(result.evidence.entryIds.indexOf('b') !== -1);
});

test('moderate score with no clash and no merge cluster -> review, never auto-applied', function () {
  var candidate = {
    id: 'r1', title: 'buyer aov', text: 'buyer aov is the average of order_value from orders.',
    entities: ['aov', 'orders', 'order_value'], status: 'active', version: 1,
    facts: [{ subject: 'aov', attribute: 'definition', value: 'avg of order_value', date: null }]
  };
  var incoming = {
    title: 'seller gmv', text: 'seller gmv relates to orders somewhat.',
    entities: ['orders'],
    facts: [{ subject: 'gmv', attribute: 'definition', value: 'sum of gmv', date: null }]
  };
  var result = Router.run(incoming, [candidate], []);
  assert.strictEqual(result.action, 'review');
});

test('archived entries are never counted as candidates', function () {
  var archived = {
    id: 'z', title: 'seller gmv', text: 'seller gmv is the sum of gmv from orders.',
    entities: ['gmv', 'orders'], status: 'archived', version: 1,
    facts: [{ subject: 'gmv', attribute: 'definition', value: 'sum of gmv from orders', date: null }]
  };
  var incoming = {
    title: 'seller gmv', text: 'seller gmv is the sum of gmv from orders.',
    entities: ['gmv', 'orders'], facts: []
  };
  var result = Router.run(incoming, [archived], []);
  assert.strictEqual(result.action, 'create');
});

test('normalizeValue unifies case, spaces, is/=, and number formatting', function () {
  assert.strictEqual(Router.normalizeValue('Completed'), Router.normalizeValue('completed'));
  assert.strictEqual(Router.normalizeValue(' completed '), Router.normalizeValue('completed'));
  assert.strictEqual(Router.normalizeValue('is completed'), Router.normalizeValue('= completed'));
  assert.strictEqual(Router.normalizeValue('5.0'), Router.normalizeValue('5'));
  assert.notStrictEqual(Router.normalizeValue('5'), Router.normalizeValue('6'));
});

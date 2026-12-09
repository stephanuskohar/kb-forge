var test = require('node:test');
var assert = require('node:assert');
var Providers = require('../core/providers.js');

test('registry exposes exactly the three documented adapters', function () {
  var ids = Providers.registry.map(function (a) { return a.id; }).sort();
  assert.deepStrictEqual(ids, ['anthropic', 'gemini', 'openai-compatible']);
});

test('each adapter exposes id, label, defaultModel, needsBaseUrl, buildRequest, parseResponse', function () {
  Providers.registry.forEach(function (adapter) {
    assert.ok(adapter.id);
    assert.ok(adapter.label);
    assert.ok(adapter.defaultModel);
    assert.strictEqual(typeof adapter.needsBaseUrl, 'boolean');
    assert.strictEqual(typeof adapter.buildRequest, 'function');
    assert.strictEqual(typeof adapter.parseResponse, 'function');
  });
});

// --- anthropic ---

test('anthropic buildRequest targets the messages endpoint with x-api-key and anthropic-version', function () {
  var adapter = Providers.get('anthropic');
  var req = adapter.buildRequest({ key: 'sk-1', model: 'claude-x', system: 'sys', prompt: 'hi', maxTokens: 100 });
  assert.strictEqual(req.url, 'https://api.anthropic.com/v1/messages');
  assert.strictEqual(req.headers['x-api-key'], 'sk-1');
  assert.strictEqual(req.headers['anthropic-version'], '2023-06-01');
  assert.deepStrictEqual(req.payload, {
    model: 'claude-x', max_tokens: 100, system: 'sys', messages: [{ role: 'user', content: 'hi' }]
  });
});

test('anthropic parseResponse joins text content blocks on success', function () {
  var adapter = Providers.get('anthropic');
  var body = JSON.stringify({ content: [{ type: 'text', text: 'Hello' }, { type: 'text', text: ' World' }] });
  var result = adapter.parseResponse(200, body);
  assert.deepStrictEqual(result, { ok: true, text: 'Hello World' });
});

test('anthropic parseResponse reports a non-200 http status', function () {
  var adapter = Providers.get('anthropic');
  var result = adapter.parseResponse(529, '{}');
  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.reason, 'http_529');
});

test('anthropic parseResponse reports empty content', function () {
  var adapter = Providers.get('anthropic');
  var result = adapter.parseResponse(200, JSON.stringify({ content: [] }));
  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.reason, 'empty_content');
});

test('anthropic parseResponse passes fenced JSON through untouched', function () {
  var adapter = Providers.get('anthropic');
  var fenced = '```json\n{"a":1}\n```';
  var result = adapter.parseResponse(200, JSON.stringify({ content: [{ type: 'text', text: fenced }] }));
  assert.deepStrictEqual(result, { ok: true, text: fenced });
});

// --- gemini ---

test('gemini buildRequest targets the generateContent endpoint with x-goog-api-key', function () {
  var adapter = Providers.get('gemini');
  var req = adapter.buildRequest({ key: 'g-1', model: 'gemini-x', system: 'sys', prompt: 'hi', maxTokens: 50 });
  assert.strictEqual(req.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-x:generateContent');
  assert.strictEqual(req.headers['x-goog-api-key'], 'g-1');
  assert.deepStrictEqual(req.payload, {
    systemInstruction: { parts: [{ text: 'sys' }] },
    contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
    generationConfig: { maxOutputTokens: 50 }
  });
});

test('gemini parseResponse joins parts from the first candidate', function () {
  var adapter = Providers.get('gemini');
  var body = JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Hello' }, { text: ' World' }] } }] });
  var result = adapter.parseResponse(200, body);
  assert.deepStrictEqual(result, { ok: true, text: 'Hello World' });
});

test('gemini parseResponse reports empty content when there are no candidates', function () {
  var adapter = Providers.get('gemini');
  var result = adapter.parseResponse(200, JSON.stringify({ candidates: [] }));
  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.reason, 'empty_content');
});

// --- openai-compatible ---

test('openai-compatible buildRequest uses Bearer auth and max_tokens by default', function () {
  var adapter = Providers.get('openai-compatible');
  var req = adapter.buildRequest({ key: 'k', model: 'm', system: 'sys', prompt: 'hi', maxTokens: 20, baseUrl: 'https://api.example.com' });
  assert.strictEqual(req.url, 'https://api.example.com/chat/completions');
  assert.strictEqual(req.headers.Authorization, 'Bearer k');
  assert.deepStrictEqual(req.payload, {
    model: 'm', messages: [{ role: 'system', content: 'sys' }, { role: 'user', content: 'hi' }], max_tokens: 20
  });
});

test('openai-compatible buildRequest retries with max_completion_tokens when asked', function () {
  var adapter = Providers.get('openai-compatible');
  var req = adapter.buildRequest({ key: 'k', model: 'm', system: 'sys', prompt: 'hi', maxTokens: 20, baseUrl: 'https://api.example.com', useMaxCompletionTokens: true });
  assert.strictEqual(req.payload.max_completion_tokens, 20);
  assert.strictEqual(req.payload.max_tokens, undefined);
});

test('openai-compatible buildRequest rejects a non-https baseUrl', function () {
  var adapter = Providers.get('openai-compatible');
  assert.throws(function () {
    adapter.buildRequest({ key: 'k', model: 'm', system: 'sys', prompt: 'hi', maxTokens: 20, baseUrl: 'http://api.example.com' });
  });
});

test('openai-compatible parseResponse reads choices[0].message.content', function () {
  var adapter = Providers.get('openai-compatible');
  var body = JSON.stringify({ choices: [{ message: { content: 'Hello World' } }] });
  var result = adapter.parseResponse(200, body);
  assert.deepStrictEqual(result, { ok: true, text: 'Hello World' });
});

test('openai-compatible parseResponse reports a non-200 http status', function () {
  var adapter = Providers.get('openai-compatible');
  var result = adapter.parseResponse(401, '{}');
  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.reason, 'http_401');
});

// --- shared utility ---

test('stripCodeFences removes a fenced code block wrapper', function () {
  var stripped = Providers.stripCodeFences('```json\n{"a":1}\n```');
  assert.strictEqual(stripped, '{"a":1}');
});

test('stripCodeFences leaves unfenced text unchanged', function () {
  var stripped = Providers.stripCodeFences('{"a":1}');
  assert.strictEqual(stripped, '{"a":1}');
});

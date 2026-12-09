// Fake google.script.run for local dev (npm run ui). Backed by localStorage
// fixtures so the harness behaves like a real per-user Apps Script deployment
// without any server. Mirrors server/Code.gs's function names and contracts
// exactly (same argument shapes, same return shapes) so client/app.html runs
// unmodified against either.
(function () {
  var LS_KEY = 'kbforge_mock_store_v1';

  function loadStore() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* ignore corrupt storage */ }
    return {
      entries: [], sources: [], decisions: [], aiCache: {},
      config: { mode: 'local', provider: 'anthropic', model: '', baseUrl: '', keys: {} },
      synonyms: []
    };
  }
  function saveStore() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(store)); } catch (e) { /* storage full or unavailable */ }
  }
  var store = loadStore();

  function respond(fn) {
    // setTimeout(0) so callers that build UI expecting an async round trip
    // (exactly like the real google.script.run) behave the same way here.
    return new Promise(function (resolve) { setTimeout(function () { resolve(fn()); }, 60); });
  }

  var HANDLERS = {
    getConfig: function () {
      var keys = {};
      ['anthropic', 'gemini', 'openai-compatible'].forEach(function (id) { keys[id] = !!store.config.keys[id]; });
      return { mode: store.config.mode, provider: store.config.provider, model: store.config.model, baseUrl: store.config.baseUrl, keys: keys };
    },
    setMode: function (mode) { store.config.mode = mode; saveStore(); return { ok: true }; },
    setProvider: function (provider, model, baseUrl) {
      store.config.provider = provider; store.config.model = model; store.config.baseUrl = baseUrl || '';
      saveStore(); return { ok: true };
    },
    saveKey: function (provider, key) { store.config.keys[provider] = key; saveStore(); return { ok: true }; },
    clearKey: function (provider) { delete store.config.keys[provider]; saveStore(); return { ok: true }; },
    testConnection: function () {
      var key = store.config.keys[store.config.provider];
      if (!key) return { ok: false, httpStatus: 0, message: 'No API key saved for ' + store.config.provider + '.' };
      return { ok: true, httpStatus: 200, message: 'OK (mocked local connection test — no real network call in dev harness).' };
    },
    loadKB: function () { return { entries: store.entries, synonyms: store.synonyms }; },
    saveChanges: function (changesJson) {
      var changes = JSON.parse(changesJson);
      var indexById = {};
      store.entries.forEach(function (e, i) { indexById[e.id] = i; });
      changes.forEach(function (c) {
        if (indexById.hasOwnProperty(c.id)) store.entries[indexById[c.id]] = c;
        else { indexById[c.id] = store.entries.length; store.entries.push(c); }
      });
      saveStore();
      return { ok: true };
    },
    logSource: function (sourceJson) {
      var source = JSON.parse(sourceJson);
      if (source.rawText && source.rawText.length > 40000) source.rawText = source.rawText.slice(0, 40000);
      store.sources.push(source);
      saveStore();
      return { ok: true };
    },
    aiPolish: function (prompt, hash) {
      if (store.config.mode !== 'ai') return { ok: false, reason: 'ai_mode_disabled' };
      if (!store.config.keys[store.config.provider]) return { ok: false, reason: 'no_api_key' };
      if (store.aiCache[hash]) return { ok: true, text: store.aiCache[hash], cached: true };
      // No real network call in the local harness: synthesize a plausible,
      // clearly-labeled suggestion from the entry JSON embedded in the prompt.
      var dataStart = prompt.lastIndexOf('<data>');
      var dataEnd = prompt.lastIndexOf('</data>');
      var entry = {};
      if (dataStart !== -1 && dataEnd > dataStart) {
        try { entry = JSON.parse(prompt.slice(dataStart + '<data>'.length, dataEnd)); } catch (e) { entry = {}; }
      }
      var suggestion = {
        plainDefinition: entry.plainDefinition || '',
        explanation: (entry.explanation || '') + ' SUGGESTED: rephrased for clarity by the mocked local AI harness.',
        whenToUse: entry.whenToUse || ('What is ' + (entry.title || 'this') + '?'),
        whyItMatters: entry.whyItMatters || 'SUGGESTED: fill in why this metric matters to the business.',
        pitfalls: entry.pitfalls || []
      };
      var text = JSON.stringify(suggestion);
      store.aiCache[hash] = text;
      saveStore();
      return { ok: true, text: text, cached: false };
    }
  };

  function makeRunner() {
    var successHandler = null, failureHandler = null;
    var runner = {
      withSuccessHandler: function (fn) { successHandler = fn; return runner; },
      withFailureHandler: function (fn) { failureHandler = fn; return runner; }
    };
    Object.keys(HANDLERS).forEach(function (name) {
      runner[name] = function () {
        var args = Array.prototype.slice.call(arguments);
        // Capture the handlers synchronously, right now: withSuccessHandler/
        // withFailureHandler/this call always run back-to-back with nothing
        // else interleaved, but two overlapping google.script.run chains
        // (e.g. Promise.all of two calls) would otherwise race on the
        // shared successHandler/failureHandler variables by the time the
        // async respond() below resolves.
        var mySuccess = successHandler, myFailure = failureHandler;
        respond(function () { return HANDLERS[name].apply(null, args); })
          .then(function (result) { if (mySuccess) mySuccess(result); })
          .catch(function (err) { if (myFailure) myFailure(err); });
      };
    });
    return runner;
  }

  window.google = window.google || {};
  window.google.script = window.google.script || {};
  window.google.script.run = makeRunner();
})();

var PROVIDER_IDS = ['anthropic', 'gemini', 'openai-compatible'];

function setup() {
  var ss = getOrCreateSpreadsheet();
  Logger.log(ss.getUrl());
}

function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('KB Forge')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function getConfig() {
  var props = PropertiesService.getUserProperties();
  var keys = {};
  PROVIDER_IDS.forEach(function (id) { keys[id] = !!props.getProperty('KEY_' + id); });
  return {
    mode: props.getProperty('MODE') || 'local',
    provider: props.getProperty('PROVIDER') || '',
    model: props.getProperty('MODEL') || '',
    baseUrl: props.getProperty('BASE_URL') || '',
    keys: keys
  };
}

function setMode(mode) {
  PropertiesService.getUserProperties().setProperty('MODE', mode);
  return { ok: true };
}

function setProvider(provider, model, baseUrl) {
  var props = PropertiesService.getUserProperties();
  props.setProperty('PROVIDER', provider);
  props.setProperty('MODEL', model);
  props.setProperty('BASE_URL', baseUrl || '');
  return { ok: true };
}

function saveKey(provider, key) {
  PropertiesService.getUserProperties().setProperty('KEY_' + provider, key);
  return { ok: true };
}

function clearKey(provider) {
  PropertiesService.getUserProperties().deleteProperty('KEY_' + provider);
  return { ok: true };
}

function fetchWithAdapter(adapter, req) {
  return UrlFetchApp.fetch(req.url, {
    method: 'post',
    contentType: 'application/json',
    headers: req.headers,
    payload: JSON.stringify(req.payload),
    muteHttpExceptions: true
  });
}

function testConnection() {
  var props = PropertiesService.getUserProperties();
  var provider = props.getProperty('PROVIDER');
  var model = props.getProperty('MODEL');
  var baseUrl = props.getProperty('BASE_URL') || '';
  var key = props.getProperty('KEY_' + provider);
  var adapter = Providers.get(provider);

  if (!adapter) return { ok: false, httpStatus: 0, message: 'Unknown provider.' };
  if (!key) return { ok: false, httpStatus: 0, message: 'No API key saved for ' + provider + '.' };

  try {
    var req = adapter.buildRequest({
      key: key, model: model, system: 'You are a connection test.', prompt: 'Reply with OK',
      maxTokens: 16, baseUrl: baseUrl
    });
    var response = fetchWithAdapter(adapter, req);
    var httpStatus = response.getResponseCode();
    var parsed = adapter.parseResponse(httpStatus, response.getContentText());
    return { ok: parsed.ok, httpStatus: httpStatus, message: parsed.ok ? parsed.text : parsed.reason };
  } catch (e) {
    return { ok: false, httpStatus: 0, message: String(e) };
  }
}

function loadKB() {
  var ss = getOrCreateSpreadsheet();
  return { entries: readEntries(ss), synonyms: readSynonyms(ss) };
}

function saveChanges(changesJson) {
  var changes = JSON.parse(changesJson);
  var ss = getOrCreateSpreadsheet();
  upsertEntries(ss, changes);
  return { ok: true };
}

function logSource(sourceJson) {
  var source = JSON.parse(sourceJson);
  var ss = getOrCreateSpreadsheet();
  appendSource(ss, source);
  return { ok: true };
}

function aiPolish(prompt, hash) {
  var props = PropertiesService.getUserProperties();
  var mode = props.getProperty('MODE') || 'local';
  if (mode !== 'ai') return { ok: false, reason: 'ai_mode_disabled' };

  var provider = props.getProperty('PROVIDER');
  var model = props.getProperty('MODEL');
  var baseUrl = props.getProperty('BASE_URL') || '';
  var key = props.getProperty('KEY_' + provider);
  var adapter = Providers.get(provider);
  if (!adapter) return { ok: false, reason: 'unknown_provider' };
  if (!key) return { ok: false, reason: 'no_api_key' };

  var ss = getOrCreateSpreadsheet();
  var cached = getCache(ss, hash);
  if (cached) return { ok: true, text: cached, cached: true };

  var system = 'You rewrite knowledge base entries for an AI assistant to read.';
  var useMaxCompletionTokens = false;
  var retriedRateLimit = false;
  var response, httpStatus, bodyText;

  for (var attempt = 0; attempt < 3; attempt++) {
    var req;
    try {
      req = adapter.buildRequest({
        key: key, model: model, system: system, prompt: prompt, maxTokens: 1024,
        baseUrl: baseUrl, useMaxCompletionTokens: useMaxCompletionTokens
      });
    } catch (e) {
      return { ok: false, reason: 'invalid_base_url' };
    }

    try {
      response = fetchWithAdapter(adapter, req);
    } catch (e) {
      return { ok: false, reason: 'network_error' };
    }

    httpStatus = response.getResponseCode();
    bodyText = response.getContentText();

    if ((httpStatus === 429 || httpStatus === 529) && !retriedRateLimit) {
      retriedRateLimit = true;
      Utilities.sleep(1000);
      continue;
    }
    if (httpStatus === 400 && provider === 'openai-compatible' && !useMaxCompletionTokens &&
      bodyText.indexOf('max_tokens') !== -1) {
      useMaxCompletionTokens = true;
      continue;
    }
    break;
  }

  var parsed = adapter.parseResponse(httpStatus, bodyText);
  if (!parsed.ok) return parsed;

  var text = Providers.stripCodeFences(parsed.text);
  setCache(ss, hash, text);
  return { ok: true, text: text, cached: false };
}

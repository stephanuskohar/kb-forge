var Providers = (function () {
  function parseJsonBody(bodyText) {
    try {
      return { ok: true, body: JSON.parse(bodyText) };
    } catch (e) {
      return { ok: false };
    }
  }

  function anthropicBuildRequest(opts) {
    return {
      url: 'https://api.anthropic.com/v1/messages',
      headers: {
        'x-api-key': opts.key,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json'
      },
      payload: {
        model: opts.model,
        max_tokens: opts.maxTokens,
        system: opts.system,
        messages: [{ role: 'user', content: opts.prompt }]
      }
    };
  }

  function anthropicParseResponse(httpStatus, bodyText) {
    if (httpStatus !== 200) return { ok: false, reason: 'http_' + httpStatus };
    var parsed = parseJsonBody(bodyText);
    if (!parsed.ok) return { ok: false, reason: 'invalid_json' };
    var blocks = (parsed.body.content || []).filter(function (b) { return b.type === 'text'; });
    var text = blocks.map(function (b) { return b.text; }).join('');
    if (!text) return { ok: false, reason: 'empty_content' };
    return { ok: true, text: text };
  }

  function geminiBuildRequest(opts) {
    return {
      url: 'https://generativelanguage.googleapis.com/v1beta/models/' + opts.model + ':generateContent',
      headers: {
        'x-goog-api-key': opts.key,
        'content-type': 'application/json'
      },
      payload: {
        systemInstruction: { parts: [{ text: opts.system }] },
        contents: [{ role: 'user', parts: [{ text: opts.prompt }] }],
        generationConfig: { maxOutputTokens: opts.maxTokens }
      }
    };
  }

  function geminiParseResponse(httpStatus, bodyText) {
    if (httpStatus !== 200) return { ok: false, reason: 'http_' + httpStatus };
    var parsed = parseJsonBody(bodyText);
    if (!parsed.ok) return { ok: false, reason: 'invalid_json' };
    var candidate = (parsed.body.candidates || [])[0];
    var parts = candidate && candidate.content && candidate.content.parts;
    if (!parts || parts.length === 0) return { ok: false, reason: 'empty_content' };
    var text = parts.map(function (p) { return p.text || ''; }).join('');
    if (!text) return { ok: false, reason: 'empty_content' };
    return { ok: true, text: text };
  }

  function openaiBuildRequest(opts) {
    if (!opts.baseUrl || opts.baseUrl.indexOf('https://') !== 0) {
      throw new Error('baseUrl must start with https://');
    }
    var payload = {
      model: opts.model,
      messages: [{ role: 'system', content: opts.system }, { role: 'user', content: opts.prompt }]
    };
    if (opts.useMaxCompletionTokens) {
      payload.max_completion_tokens = opts.maxTokens;
    } else {
      payload.max_tokens = opts.maxTokens;
    }
    return {
      url: opts.baseUrl.replace(/\/$/, '') + '/chat/completions',
      headers: { Authorization: 'Bearer ' + opts.key, 'content-type': 'application/json' },
      payload: payload
    };
  }

  function openaiParseResponse(httpStatus, bodyText) {
    if (httpStatus !== 200) return { ok: false, reason: 'http_' + httpStatus };
    var parsed = parseJsonBody(bodyText);
    if (!parsed.ok) return { ok: false, reason: 'invalid_json' };
    var choice = (parsed.body.choices || [])[0];
    var text = choice && choice.message && choice.message.content;
    if (!text) return { ok: false, reason: 'empty_content' };
    return { ok: true, text: text };
  }

  var registry = [
    {
      id: 'anthropic', label: 'Anthropic', defaultModel: 'claude-placeholder', needsBaseUrl: false,
      buildRequest: anthropicBuildRequest, parseResponse: anthropicParseResponse
    },
    {
      id: 'gemini', label: 'Gemini', defaultModel: 'gemini-placeholder', needsBaseUrl: false,
      buildRequest: geminiBuildRequest, parseResponse: geminiParseResponse
    },
    {
      id: 'openai-compatible', label: 'OpenAI-compatible', defaultModel: 'gpt-placeholder', needsBaseUrl: true,
      buildRequest: openaiBuildRequest, parseResponse: openaiParseResponse
    }
  ];

  function get(id) {
    for (var i = 0; i < registry.length; i++) {
      if (registry[i].id === id) return registry[i];
    }
    return null;
  }

  function stripCodeFences(text) {
    return String(text || '')
      .replace(/^```[a-zA-Z]*\s*\n?/, '')
      .replace(/```\s*$/, '')
      .trim();
  }

  return { registry: registry, get: get, stripCodeFences: stripCodeFences };
})();
if (typeof module !== 'undefined') module.exports = Providers;

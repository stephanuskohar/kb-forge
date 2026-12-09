var Audit = (function () {
  var Extract = (typeof require !== 'undefined') ? require('./extract.js') : this.Extract;
  var Match = (typeof require !== 'undefined') ? require('./match.js') : this.Match;
  var Router = (typeof require !== 'undefined') ? require('./router.js') : this.Router;

  var PROSE_FIELDS = ['plainDefinition', 'explanation', 'whenToUse', 'whyItMatters', 'example'];
  var PRONOUNS = { it: true, this: true, they: true, these: true, he: true, she: true };
  var VAGUE_RE = /\b(sometimes|usually|etc|maybe)\b/i;
  var QUESTION_RE = /\b(what|who|why|which|how)\b|\?/i;
  var WEIGHTS = {
    coverage: 0.20, consistency: 0.20, duplication: 0.10, freshness: 0.10,
    ownership: 0.10, selfContained: 0.15, intentPresent: 0.10, questionFit: 0.05
  };

  function active(entries) {
    return (entries || []).filter(function (e) { return e.status === 'active'; });
  }

  function acronymsIn(text) {
    var matches = (text || '').match(/\b[A-Z]{2,}\b/g) || [];
    var seen = {};
    var out = [];
    matches.forEach(function (m) { if (!seen[m]) { seen[m] = true; out.push(m); } });
    return out;
  }

  function entryText(entry) {
    return PROSE_FIELDS.map(function (f) { return entry[f] || ''; }).join(' ');
  }

  function entryToMatchable(entry) {
    var entities = [entry.title].concat((entry.facts || []).map(function (f) { return f.subject; }));
    return { title: entry.title, text: entryText(entry), entities: entities };
  }

  function sourceTerms(source) {
    if (source.type === 'sql') return Extract.run(source.rawText || '').entities;
    return Extract.entitiesFromText(source.rawText || '');
  }

  function coverage(entries, sources) {
    var seen = {};
    (sources || []).forEach(function (s) { sourceTerms(s).forEach(function (t) { seen[t] = true; }); });
    var seenList = Object.keys(seen);
    if (seenList.length === 0) return 1;
    var defined = {};
    entries.forEach(function (e) {
      defined[String(e.title).toLowerCase()] = true;
      (e.facts || []).forEach(function (f) { defined[String(f.subject).toLowerCase()] = true; });
    });
    var hit = seenList.filter(function (t) { return defined[t]; }).length;
    return hit / seenList.length;
  }

  function consistency(entries) {
    var allFacts = [];
    entries.forEach(function (e) { (e.facts || []).forEach(function (f) { allFacts.push(f); }); });
    if (allFacts.length === 0) return 1;
    var conflicting = 0;
    for (var i = 0; i < allFacts.length; i++) {
      for (var j = i + 1; j < allFacts.length; j++) {
        var a = allFacts[i], b = allFacts[j];
        if (String(a.subject).toLowerCase() === String(b.subject).toLowerCase() &&
          String(a.attribute).toLowerCase() === String(b.attribute).toLowerCase() &&
          Router.normalizeValue(a.value) !== Router.normalizeValue(b.value)) {
          conflicting++;
        }
      }
    }
    return 1 - conflicting / allFacts.length;
  }

  function duplication(entries) {
    if (entries.length === 0) return 1;
    var matchables = entries.map(entryToMatchable);
    var pairs = 0;
    for (var i = 0; i < matchables.length; i++) {
      for (var j = i + 1; j < matchables.length; j++) {
        var mutual = Match.rank(matchables[i], [matchables[j]], [])[0];
        if (mutual.score >= 0.8) pairs++;
      }
    }
    return 1 - pairs / entries.length;
  }

  function freshness(entries, sources) {
    var sourceMap = {};
    (sources || []).forEach(function (s) { sourceMap[s.id] = s; });
    var linked = entries.filter(function (e) { return e.source && sourceMap[e.source]; });
    if (linked.length === 0) return 1;
    var fresh = linked.filter(function (e) {
      if (!e.updatedAt) return false;
      var updated = new Date(e.updatedAt).getTime();
      var ingested = new Date(sourceMap[e.source].ingestedAt).getTime();
      return !isNaN(updated) && !isNaN(ingested) && updated > ingested;
    }).length;
    return fresh / linked.length;
  }

  function ownership(entries) {
    if (entries.length === 0) return 1;
    var count = entries.filter(function (e) { return e.owner && e.source; }).length;
    return count / entries.length;
  }

  function intentPresent(entries) {
    if (entries.length === 0) return 1;
    var count = entries.filter(function (e) { return e.whyItMatters || (e.pitfalls && e.pitfalls.length > 0); }).length;
    return count / entries.length;
  }

  function questionFit(entries) {
    if (entries.length === 0) return 1;
    var count = entries.filter(function (e) { return QUESTION_RE.test(e.whenToUse || ''); }).length;
    return count / entries.length;
  }

  function selfContained(entries) {
    if (entries.length === 0) return 1;
    var titles = {};
    var subjects = {};
    entries.forEach(function (e) {
      titles[String(e.title).toLowerCase()] = true;
      (e.facts || []).forEach(function (f) { subjects[String(f.subject).toLowerCase()] = true; });
    });
    function resolves(acronym) {
      var key = acronym.toLowerCase();
      return !!titles[key] || !!subjects[key];
    }
    var count = entries.filter(function (e) {
      var acronyms = acronymsIn(entryText(e));
      return acronyms.every(resolves);
    }).length;
    return count / entries.length;
  }

  function score(entries, sources, synonymPairs) {
    var a = active(entries);
    var result = {
      coverage: coverage(a, sources),
      consistency: consistency(a),
      duplication: duplication(a),
      freshness: freshness(a, sources),
      ownership: ownership(a),
      selfContained: selfContained(a),
      intentPresent: intentPresent(a),
      questionFit: questionFit(a)
    };
    result.total = Object.keys(WEIGHTS).reduce(function (sum, key) {
      return sum + WEIGHTS[key] * result[key];
    }, 0);
    return result;
  }

  function splitSentences(text) {
    return (text || '').split(/[.!?]+\s*/).map(function (s) { return s.trim(); }).filter(Boolean);
  }

  function lint(entry, context) {
    var issues = [];
    var known = {};
    ((context && context.synonyms) || []).forEach(function (pair) {
      known[String(pair.term).toLowerCase()] = true;
      known[String(pair.alias).toLowerCase()] = true;
    });

    PROSE_FIELDS.forEach(function (field) {
      var text = entry[field] || '';
      if (/\bSELECT\b/i.test(text) || /\w+\.\w+/.test(text)) {
        issues.push({ type: 'raw_sql_in_prose', field: field, message: 'Raw SQL found in ' + field + '; prose fields must be plain language.' });
      }
      acronymsIn(text).forEach(function (acronym) {
        if (!known[acronym.toLowerCase()]) {
          issues.push({ type: 'undefined_acronym', field: field, acronym: acronym, message: acronym + ' is not defined in the synonym dictionary.' });
        }
      });
      if (VAGUE_RE.test(text)) {
        issues.push({ type: 'vague_word', field: field, message: 'Vague word found in ' + field + '.' });
      }
      splitSentences(text).forEach(function (sentence) {
        var wordCount = sentence.split(/\s+/).filter(Boolean).length;
        if (wordCount > 40) {
          issues.push({ type: 'long_sentence', field: field, message: 'Sentence over 40 words in ' + field + '.' });
        }
      });
    });

    var firstSentence = splitSentences(entry.explanation)[0] || '';
    var firstWord = (firstSentence.match(/^\s*(\w+)/) || [])[1];
    if (firstWord && PRONOUNS[firstWord.toLowerCase()]) {
      issues.push({ type: 'dangling_pronoun', field: 'explanation', message: 'Explanation opens with a dangling pronoun.' });
    }

    return issues;
  }

  function cloneEntry(entry) {
    return JSON.parse(JSON.stringify(entry));
  }

  function candidateFixes(entry, sourceMap) {
    var fixes = [];
    if (!entry.owner) {
      fixes.push({ fix: 'Add an owner', patch: function (e) { e.owner = 'TBD'; } });
    }
    if (!entry.whyItMatters && (!entry.pitfalls || entry.pitfalls.length === 0)) {
      fixes.push({ fix: 'Fill in whyItMatters', patch: function (e) { e.whyItMatters = 'SUGGESTED: fill in why this metric matters.'; } });
    }
    if (!QUESTION_RE.test(entry.whenToUse || '')) {
      fixes.push({ fix: 'Name a question pattern in whenToUse', patch: function (e) { e.whenToUse = 'What is ' + e.title + '?'; } });
    }
    if (entry.source && sourceMap[entry.source]) {
      var ingested = new Date(sourceMap[entry.source].ingestedAt).getTime();
      var updated = entry.updatedAt ? new Date(entry.updatedAt).getTime() : NaN;
      if (isNaN(updated) || updated <= ingested) {
        fixes.push({
          fix: 'Refresh updatedAt', patch: function (e) {
            e.updatedAt = new Date(ingested + 86400000).toISOString();
          }
        });
      }
    }
    return fixes;
  }

  function topFixes(entries, sources, synonymPairs, limit) {
    var sourceMap = {};
    (sources || []).forEach(function (s) { sourceMap[s.id] = s; });
    var baseline = score(entries, sources, synonymPairs).total;
    var results = [];
    entries.forEach(function (entry, index) {
      candidateFixes(entry, sourceMap).forEach(function (candidate) {
        var patchedEntries = entries.slice();
        var patchedEntry = cloneEntry(entry);
        candidate.patch(patchedEntry);
        patchedEntries[index] = patchedEntry;
        var patchedTotal = score(patchedEntries, sources, synonymPairs).total;
        var gain = patchedTotal - baseline;
        if (gain > 1e-9) {
          results.push({ entryId: entry.id, fix: candidate.fix, gain: gain });
        }
      });
    });
    results.sort(function (a, b) { return b.gain - a.gain; });
    return results.slice(0, limit || 10);
  }

  return { score: score, lint: lint, topFixes: topFixes };
})();
if (typeof module !== 'undefined') module.exports = Audit;

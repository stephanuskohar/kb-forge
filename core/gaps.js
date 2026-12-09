var Gaps = (function () {
  var PROSE_FIELDS = ['plainDefinition', 'explanation', 'whenToUse', 'whyItMatters', 'example'];

  function buildKnownAcronyms(context) {
    var known = {};
    ((context && context.synonyms) || []).forEach(function (pair) {
      known[String(pair.term).toLowerCase()] = true;
      known[String(pair.alias).toLowerCase()] = true;
    });
    return known;
  }

  function findFilterFact(facts) {
    for (var i = 0; i < facts.length; i++) {
      if (String(facts[i].attribute || '').indexOf('filter:') === 0) return facts[i];
    }
    return null;
  }

  function acronymsIn(text) {
    var matches = (text || '').match(/\b[A-Z]{2,}\b/g) || [];
    var seen = {};
    var out = [];
    matches.forEach(function (m) {
      if (!seen[m]) { seen[m] = true; out.push(m); }
    });
    return out;
  }

  function run(entry, context) {
    var gaps = [];
    var title = entry.title;

    if (!entry.whyItMatters) {
      var filterFact = findFilterFact(entry.facts || []);
      if (filterFact) {
        var filterName = filterFact.attribute.split(':')[1];
        gaps.push({ field: 'whyItMatters', question: 'Why does ' + title + ' exclude ' + filterName + '?' });
      } else {
        gaps.push({ field: 'whyItMatters', question: 'Why does ' + title + ' matter?' });
      }
    }

    if (!entry.owner) {
      gaps.push({ field: 'owner', question: 'Who owns ' + title + '?' });
    }

    if (!entry.example) {
      gaps.push({ field: 'example', question: 'What is a real example value of ' + title + '?' });
    }

    var known = buildKnownAcronyms(context);
    var foundAcronyms = {};
    PROSE_FIELDS.forEach(function (field) {
      acronymsIn(entry[field]).forEach(function (acronym) {
        var key = acronym.toLowerCase();
        if (known[key] || foundAcronyms[key]) return;
        foundAcronyms[key] = true;
        gaps.push({ field: 'acronym', acronym: acronym, question: 'What does ' + acronym + ' mean?' });
      });
    });

    return gaps;
  }

  return { run: run };
})();
if (typeof module !== 'undefined') module.exports = Gaps;

var Testgen = (function () {
  var Match = (typeof require !== 'undefined') ? require('./match.js') : this.Match;
  var Extract = (typeof require !== 'undefined') ? require('./extract.js') : this.Extract;
  var Router = (typeof require !== 'undefined') ? require('./router.js') : this.Router;

  var MAX_QUESTIONS = 10;

  function findFact(facts, attribute) {
    for (var i = 0; i < facts.length; i++) {
      if (facts[i].attribute === attribute) return facts[i];
    }
    return null;
  }

  function findFilterFact(facts) {
    for (var i = 0; i < facts.length; i++) {
      if (String(facts[i].attribute || '').indexOf('filter:') === 0) return facts[i];
    }
    return null;
  }

  function generate(entry) {
    var facts = entry.facts || [];
    var cases = [];

    var definitionFact = findFact(facts, 'definition');
    if (definitionFact) {
      cases.push({ question: 'What is ' + entry.title + '?', entryId: entry.id, field: 'definition', expectedFact: definitionFact });
    }

    facts.filter(function (f) { return f.attribute === 'partition'; }).forEach(function (partitionFact) {
      cases.push({
        question: 'Which filter does ' + partitionFact.subject + ' need?',
        entryId: entry.id, field: 'partition', expectedFact: partitionFact
      });
    });

    if (entry.owner) {
      cases.push({
        question: 'Who owns ' + entry.title + '?',
        entryId: entry.id, field: 'owner',
        expectedFact: { subject: entry.title, attribute: 'owner', value: entry.owner, date: null }
      });
    }

    if (entry.whyItMatters) {
      var filterFact = findFilterFact(facts);
      if (filterFact) {
        var filterName = filterFact.attribute.split(':')[1];
        cases.push({
          question: 'Why does ' + entry.title + ' exclude ' + filterName + '?',
          entryId: entry.id, field: 'whyItMatters',
          expectedFact: { subject: entry.title, attribute: 'whyItMatters', value: entry.whyItMatters, date: null }
        });
      }
    }

    return cases.slice(0, MAX_QUESTIONS);
  }

  function toMatchable(entry) {
    var entities = [entry.title].concat((entry.facts || []).map(function (f) { return f.subject; }));
    var text = (entry.facts || []).map(function (f) { return f.attribute + ' ' + f.value; }).join(' ');
    return { id: entry.id, title: entry.title, text: text, entities: entities };
  }

  function checkRetrieval(testCase, entries, synonymPairs) {
    var incoming = { title: testCase.question, text: testCase.question, entities: Extract.entitiesFromText(testCase.question) };
    var candidates = entries.map(toMatchable);
    var ranked = Match.rank(incoming, candidates, synonymPairs || []);
    var top3 = ranked.slice(0, 3).map(function (r) { return r.candidate.id; });
    return { pass: top3.indexOf(testCase.entryId) !== -1, top3: top3 };
  }

  function grade(answerText, expectedFact) {
    var normalizedAnswer = Router.normalizeValue(answerText);
    var normalizedExpected = Router.normalizeValue(expectedFact.value);
    return normalizedAnswer.indexOf(normalizedExpected) !== -1;
  }

  return { generate: generate, checkRetrieval: checkRetrieval, grade: grade };
})();
if (typeof module !== 'undefined') module.exports = Testgen;

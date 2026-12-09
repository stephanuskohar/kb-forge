var Match = (function () {
  function tokenize(text) {
    return (text || '').toLowerCase().match(/[a-z0-9]+/g) || [];
  }

  function buildSynonymMap(synonymPairs) {
    var map = {};
    function link(a, b) {
      map[a] = map[a] || {};
      map[a][a] = true;
      map[a][b] = true;
    }
    (synonymPairs || []).forEach(function (pair) {
      var term = String(pair.term).toLowerCase();
      var alias = String(pair.alias).toLowerCase();
      link(term, alias);
      link(alias, term);
    });
    return map;
  }

  function expandEntities(entities, synonymMap) {
    var expanded = {};
    (entities || []).forEach(function (e) {
      var key = String(e).toLowerCase();
      expanded[key] = true;
      if (synonymMap[key]) {
        for (var linked in synonymMap[key]) expanded[linked] = true;
      }
    });
    return expanded;
  }

  function entityJaccard(entitiesA, entitiesB, synonymPairs) {
    var synonymMap = buildSynonymMap(synonymPairs);
    var setA = expandEntities(entitiesA, synonymMap);
    var setB = expandEntities(entitiesB, synonymMap);
    var union = {};
    var key;
    for (key in setA) union[key] = true;
    for (key in setB) union[key] = true;
    var unionSize = Object.keys(union).length;
    if (unionSize === 0) return 0;
    var intersectionSize = 0;
    for (key in setA) if (setB[key]) intersectionSize++;
    return intersectionSize / unionSize;
  }

  function levenshteinDistance(a, b) {
    var m = a.length, n = b.length;
    var dp = [];
    for (var i = 0; i <= m; i++) dp.push([i]);
    for (var j = 0; j <= n; j++) dp[0][j] = j;
    for (i = 1; i <= m; i++) {
      for (j = 1; j <= n; j++) {
        if (a[i - 1] === b[j - 1]) {
          dp[i][j] = dp[i - 1][j - 1];
        } else {
          dp[i][j] = 1 + Math.min(dp[i - 1][j - 1], dp[i - 1][j], dp[i][j - 1]);
        }
      }
    }
    return dp[m][n];
  }

  function levenshteinSimilarity(a, b) {
    a = a || '';
    b = b || '';
    var maxLen = Math.max(a.length, b.length);
    if (maxLen === 0) return 1;
    return 1 - levenshteinDistance(a, b) / maxLen;
  }

  function bm25(queryText, documents) {
    var k1 = 1.5, b = 0.75;
    var queryTokens = tokenize(queryText);
    var docTokens = documents.map(tokenize);
    var N = docTokens.length;
    var df = {};
    docTokens.forEach(function (doc) {
      var seen = {};
      doc.forEach(function (t) {
        if (!seen[t]) { df[t] = (df[t] || 0) + 1; seen[t] = true; }
      });
    });
    var avgdl = docTokens.reduce(function (sum, doc) { return sum + doc.length; }, 0) / (N || 1);
    return docTokens.map(function (doc) {
      var freq = {};
      doc.forEach(function (t) { freq[t] = (freq[t] || 0) + 1; });
      var dl = doc.length;
      var score = 0;
      queryTokens.forEach(function (t) {
        var n = df[t] || 0;
        if (n === 0) return;
        var idf = Math.log((N - n + 0.5) / (n + 0.5) + 1);
        var f = freq[t] || 0;
        score += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * (dl / (avgdl || 1))));
      });
      return score;
    });
  }

  function bm25Normalized(queryText, documents) {
    var scores = bm25(queryText, documents);
    var max = Math.max.apply(null, scores.concat([0]));
    if (max === 0) return scores.map(function () { return 0; });
    return scores.map(function (s) { return s / max; });
  }

  function rank(incoming, candidates, synonymPairs) {
    var documents = candidates.map(function (c) { return c.text || ''; });
    var bm25Scores = bm25Normalized(incoming.text || '', documents);
    return candidates.map(function (candidate, i) {
      var entityJaccardScore = entityJaccard(incoming.entities || [], candidate.entities || [], synonymPairs);
      var bm25NormalizedScore = bm25Scores[i];
      var fuzzyTitleScore = levenshteinSimilarity(incoming.title || '', candidate.title || '');
      var score = 0.5 * entityJaccardScore + 0.35 * bm25NormalizedScore + 0.15 * fuzzyTitleScore;
      return {
        candidate: candidate,
        entityJaccard: entityJaccardScore,
        bm25Normalized: bm25NormalizedScore,
        fuzzyTitle: fuzzyTitleScore,
        score: score
      };
    }).sort(function (x, y) { return y.score - x.score; });
  }

  return {
    entityJaccard: entityJaccard,
    levenshteinSimilarity: levenshteinSimilarity,
    bm25: bm25,
    bm25Normalized: bm25Normalized,
    rank: rank
  };
})();
if (typeof module !== 'undefined') module.exports = Match;

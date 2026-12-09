var Router = (function () {
  var Match = (typeof require !== 'undefined') ? require('./match.js') : this.Match;

  function normalizeValue(value) {
    if (Array.isArray(value)) {
      return value.map(normalizeValue).sort().join(',');
    }
    var s = String(value).toLowerCase();
    s = s.replace(/\bis\b/g, '=');
    s = s.replace(/\s+/g, '');
    var numPart = s.replace(/^=/, '');
    if (numPart !== '' && !isNaN(Number(numPart))) {
      return (s.charAt(0) === '=' ? '=' : '') + String(Number(numPart));
    }
    return s;
  }

  function sameSubjectAttribute(a, b) {
    return String(a.subject).toLowerCase() === String(b.subject).toLowerCase() &&
      String(a.attribute).toLowerCase() === String(b.attribute).toLowerCase();
  }

  function findFact(facts, subject, attribute) {
    for (var i = 0; i < facts.length; i++) {
      if (sameSubjectAttribute(facts[i], { subject: subject, attribute: attribute })) return facts[i];
    }
    return null;
  }

  function findClash(incomingFacts, existingFacts) {
    for (var i = 0; i < incomingFacts.length; i++) {
      var inFact = incomingFacts[i];
      var exFact = findFact(existingFacts, inFact.subject, inFact.attribute);
      if (exFact && normalizeValue(inFact.value) !== normalizeValue(exFact.value)) {
        return { incoming: inFact, existing: exFact };
      }
    }
    return null;
  }

  function hasLaterSignal(incomingFact, existingFact, incomingVersion, existingVersion) {
    if (incomingFact.date && existingFact.date) {
      var d1 = new Date(incomingFact.date).getTime();
      var d2 = new Date(existingFact.date).getTime();
      if (!isNaN(d1) && !isNaN(d2) && d1 > d2) return true;
    }
    if (typeof incomingVersion === 'number' && typeof existingVersion === 'number' && incomingVersion > existingVersion) {
      return true;
    }
    return false;
  }

  function newFacts(incomingFacts, existingFacts) {
    return incomingFacts.filter(function (inFact) {
      var exFact = findFact(existingFacts, inFact.subject, inFact.attribute);
      return !exFact || normalizeValue(inFact.value) !== normalizeValue(exFact.value);
    });
  }

  function splitSentences(text) {
    return (text || '').split(/[.!?]+\s*/).map(function (s) { return s.trim(); }).filter(Boolean)
      .map(function (s) { return s + '.'; });
  }

  function sentenceDiff(oldText, newText) {
    var oldSentences = splitSentences(oldText);
    var newSentences = splitSentences(newText);
    return {
      added: newSentences.filter(function (s) { return oldSentences.indexOf(s) === -1; }),
      removed: oldSentences.filter(function (s) { return newSentences.indexOf(s) === -1; })
    };
  }

  function run(incoming, candidates, synonymPairs) {
    var active = (candidates || []).filter(function (c) { return c.status === 'active'; });
    var ranked = Match.rank(incoming, active, synonymPairs || []);
    var cands = ranked.filter(function (r) { return r.score >= 0.35; });

    if (cands.length === 0) {
      return {
        action: 'create',
        confidence: 1,
        reason: 'No existing KB entry matches closely enough.',
        evidence: { topScore: 0 }
      };
    }

    var top = cands[0];
    var incomingFacts = incoming.facts || [];
    var topFacts = top.candidate.facts || [];

    var clash = findClash(incomingFacts, topFacts);
    if (clash) {
      var signal = hasLaterSignal(clash.incoming, clash.existing, incoming.version, top.candidate.version);
      return {
        action: signal ? 'supersede' : 'conflict',
        confidence: top.score,
        reason: signal
          ? 'Incoming has a later date or version than the existing fact for ' + clash.incoming.subject + '.' + clash.incoming.attribute + '.'
          : 'Incoming conflicts with an existing fact for ' + clash.incoming.subject + '.' + clash.incoming.attribute + ' with no signal it is newer.',
        evidence: {
          entryId: top.candidate.id,
          subject: clash.incoming.subject,
          attribute: clash.incoming.attribute,
          incomingValue: clash.incoming.value,
          existingValue: clash.existing.value
        }
      };
    }

    var topNewFacts = newFacts(incomingFacts, topFacts);

    if (top.score >= 0.6 && topNewFacts.length === 0) {
      return {
        action: 'duplicate',
        confidence: top.score,
        reason: 'Matches ' + top.candidate.id + ' closely and introduces no new facts.',
        evidence: { entryId: top.candidate.id, score: top.score }
      };
    }

    var eligible = cands.filter(function (r) { return r.score >= 0.5; });
    if (eligible.length >= 2) {
      var cluster = {};
      for (var i = 0; i < eligible.length; i++) {
        for (var j = i + 1; j < eligible.length; j++) {
          var mutual = Match.rank(eligible[i].candidate, [eligible[j].candidate], synonymPairs || [])[0];
          if (mutual.score >= 0.6) {
            cluster[eligible[i].candidate.id] = true;
            cluster[eligible[j].candidate.id] = true;
          }
        }
      }
      var entryIds = Object.keys(cluster);
      if (entryIds.length >= 2) {
        return {
          action: 'merge',
          confidence: top.score,
          reason: entryIds.join(', ') + ' are mutually similar enough to merge.',
          evidence: {
            entryIds: entryIds,
            diff: sentenceDiff(top.candidate.text, incoming.text)
          }
        };
      }
    }

    if (top.score >= 0.6 && topNewFacts.length > 0) {
      return {
        action: 'update',
        confidence: top.score,
        reason: 'Matches ' + top.candidate.id + ' closely and adds new facts.',
        evidence: {
          entryId: top.candidate.id,
          score: top.score,
          newFacts: topNewFacts,
          diff: sentenceDiff(top.candidate.text, incoming.text)
        }
      };
    }

    return {
      action: 'review',
      confidence: top.score,
      reason: 'Match score is in the review range (0.35-0.6); a human should decide.',
      evidence: { entryId: top.candidate.id, score: top.score }
    };
  }

  return { run: run, normalizeValue: normalizeValue };
})();
if (typeof module !== 'undefined') module.exports = Router;

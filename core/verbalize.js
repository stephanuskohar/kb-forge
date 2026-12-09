var Verbalize = (function () {
  var AGG_WORDS = {
    SUM: 'sum',
    AVG: 'average',
    COUNT: 'count',
    'COUNT DISTINCT': 'distinct count'
  };

  var COND_WORDS = {
    '=': function (value) { return 'is ' + value; },
    '>=': function (value) { return 'is at least ' + value; },
    '<>': function (value) { return 'is not ' + value; },
    IN: function (value) { return 'is one of ' + value.join(', '); }
  };

  function resolveTable(tables, ref) {
    var aliasOrName = ref.split('.')[0];
    for (var i = 0; i < tables.length; i++) {
      if (tables[i].alias === aliasOrName || tables[i].name === aliasOrName) {
        return tables[i].name;
      }
    }
    return aliasOrName;
  }

  function columnOf(ref) {
    var parts = ref.split('.');
    return parts.length > 1 ? parts[1] : parts[0];
  }

  function words(column) {
    return column.replace(/_/g, ' ');
  }

  function metricSentence(agg, tables) {
    var name = agg.alias || columnOf(agg.expr);
    var table = resolveTable(tables, agg.expr);
    return name + ' is the ' + AGG_WORDS[agg.fn] + ' of ' + words(columnOf(agg.expr)) + ' from ' + table + '.';
  }

  function filterSentence(cond) {
    return 'It only counts rows where ' + cond.column + ' ' + COND_WORDS[cond.op](cond.value) + '.';
  }

  function partitionSentence(p) {
    return p.table + ' is partitioned by ' + p.column + '. Always filter on ' + p.column + ', or queries scan too much data.';
  }

  function joinSentence(j) {
    return j.tableA + ' joins to ' + j.tableB + ' on ' + j.keyA + ' = ' + j.keyB + '.';
  }

  function grainSentence(groupByColumns) {
    var cols = groupByColumns.map(function (g) { return g.column; });
    return 'Results are grouped by ' + cols.join(', ') + '.';
  }

  function run(extracted) {
    var tables = extracted.tables || [];

    var sentences = {
      metric: (extracted.aggregates || []).map(function (a) { return metricSentence(a, tables); }),
      filter: (extracted.whereConditions || []).map(filterSentence),
      partition: (extracted.partitionColumns || []).map(partitionSentence),
      join: (extracted.joins || []).map(joinSentence),
      grain: extracted.groupByColumns && extracted.groupByColumns.length ? [grainSentence(extracted.groupByColumns)] : []
    };

    var explanationParts = []
      .concat(sentences.metric, sentences.filter, sentences.partition, sentences.join, sentences.grain);

    var gapQuestions = [];
    (extracted.unknownFragments || []).forEach(function (fragment) {
      explanationParts.push('Could not parse condition `' + fragment + '`.');
      gapQuestions.push('What does `' + fragment + '` mean?');
    });
    (extracted.computedMetrics || []).forEach(function (cm) {
      var label = cm.alias || 'this metric';
      explanationParts.push('`' + cm.expr + '` (' + label + ') is a computed metric; it needs a human-written definition.');
      gapQuestions.push('What does ' + label + ' actually compute, and why (`' + cm.expr + '`)?');
    });

    var pitfalls = [];
    (extracted.partitionColumns || []).forEach(function (p) {
      pitfalls.push('Forgetting to filter on ' + p.column + ' scans much more data than necessary.');
    });
    (extracted.whereConditions || []).forEach(function (cond) {
      if (cond.column === 'status') {
        pitfalls.push('This only includes rows with a specific status filter; check it matches what you expect.');
      }
    });
    (extracted.aggregates || []).forEach(function (a) {
      if (a.fn === 'COUNT DISTINCT') {
        pitfalls.push('This is a distinct count; duplicate rows are not counted twice, but confirm the distinct column is unique at the intended grain.');
      }
    });

    var facts = [];
    (extracted.aggregates || []).forEach(function (a, i) {
      facts.push({
        subject: a.alias || columnOf(a.expr),
        attribute: 'definition',
        value: sentences.metric[i],
        date: null
      });
    });

    return {
      sentences: sentences,
      explanation: explanationParts.join(' '),
      pitfalls: pitfalls,
      facts: facts,
      gapQuestions: gapQuestions,
      notices: extracted.notices || []
    };
  }

  return { run: run };
})();
if (typeof module !== 'undefined') module.exports = Verbalize;

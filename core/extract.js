var Extract = (function () {
  var TABLE_KEYWORD_STOPLIST = {
    ON: true, WHERE: true, GROUP: true, ORDER: true, JOIN: true, LEFT: true,
    RIGHT: true, INNER: true, OUTER: true, FULL: true, HAVING: true, LIMIT: true
  };

  function resolveTable(tables, ref) {
    var parts = ref.split('.');
    var aliasOrName = parts.length > 1 ? parts[0] : parts[0];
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

  function extractTables(sql) {
    var tables = [];
    var re = /\b(FROM|JOIN)\s+([a-zA-Z_][\w]*)\s*(?:AS\s+)?([a-zA-Z_]\w*)?/gi;
    var match;
    while ((match = re.exec(sql)) !== null) {
      var name = match[2];
      var alias = match[3];
      if (alias && TABLE_KEYWORD_STOPLIST[alias.toUpperCase()]) {
        alias = undefined;
      }
      tables.push({ name: name, alias: alias || name });
    }
    return tables;
  }

  function extractJoins(sql, tables) {
    var joins = [];
    var re = /\bON\s+([\w]+)\.(\w+)\s*=\s*([\w]+)\.(\w+)/gi;
    var match;
    while ((match = re.exec(sql)) !== null) {
      joins.push({
        tableA: resolveTable(tables, match[1]),
        tableB: resolveTable(tables, match[3]),
        keyA: match[2],
        keyB: match[4]
      });
    }
    return joins;
  }

  function extractAggregates(sql) {
    var aggregates = [];
    var re = /\b(SUM|AVG|COUNT)\s*\(\s*(DISTINCT\s+)?([\w.*]+)\s*\)\s*(?:AS\s+([a-zA-Z_]\w*))?/gi;
    var match;
    while ((match = re.exec(sql)) !== null) {
      var fn = match[1].toUpperCase() + (match[2] ? ' DISTINCT' : '');
      aggregates.push({ fn: fn, expr: match[3], alias: match[4] || null });
    }
    return aggregates;
  }

  function findWhereClause(sql) {
    var match = /\bWHERE\b([\s\S]*?)(?:\bGROUP\s+BY\b|\bORDER\s+BY\b|\bHAVING\b|$)/i.exec(sql);
    return match ? match[1].trim() : '';
  }

  var PARTITION_COLUMN_RE = /^(grass_date|ds|dt|date)$/i;

  function parseCondition(fragment, tables) {
    var m;
    if ((m = /^([\w.]+)\s*=\s*'([^']*)'$/.exec(fragment))) {
      return { column: columnOf(m[1]), op: '=', value: m[2], table: resolveTable(tables, m[1]) };
    }
    if ((m = /^([\w.]+)\s*=\s*([\d.]+)$/.exec(fragment))) {
      return { column: columnOf(m[1]), op: '=', value: m[2], table: resolveTable(tables, m[1]) };
    }
    if ((m = /^([\w.]+)\s*>=\s*(.+)$/.exec(fragment))) {
      return { column: columnOf(m[1]), op: '>=', value: m[2].trim(), table: resolveTable(tables, m[1]) };
    }
    if ((m = /^([\w.]+)\s*<>\s*'([^']*)'$/.exec(fragment))) {
      return { column: columnOf(m[1]), op: '<>', value: m[2], table: resolveTable(tables, m[1]) };
    }
    if ((m = /^([\w.]+)\s*<>\s*(.+)$/.exec(fragment))) {
      return { column: columnOf(m[1]), op: '<>', value: m[2].trim(), table: resolveTable(tables, m[1]) };
    }
    if ((m = /^([\w.]+)\s+IN\s*\(([^)]*)\)$/i.exec(fragment))) {
      var values = m[2].split(',').map(function (v) {
        return v.trim().replace(/^'|'$/g, '');
      });
      return { column: columnOf(m[1]), op: 'IN', value: values, table: resolveTable(tables, m[1]) };
    }
    return null;
  }

  function extractWhere(sql, tables) {
    var clause = findWhereClause(sql);
    var whereConditions = [];
    var partitionColumns = [];
    var unknownFragments = [];
    if (!clause) {
      return { whereConditions: whereConditions, partitionColumns: partitionColumns, unknownFragments: unknownFragments };
    }
    var fragments = clause.split(/\bAND\b/i).map(function (f) { return f.trim(); }).filter(Boolean);
    fragments.forEach(function (fragment) {
      var parsed = parseCondition(fragment, tables);
      if (!parsed) {
        unknownFragments.push(fragment);
        return;
      }
      if (PARTITION_COLUMN_RE.test(parsed.column)) {
        partitionColumns.push({ table: parsed.table, column: parsed.column });
        return;
      }
      whereConditions.push({
        table: parsed.table,
        column: parsed.column,
        op: parsed.op,
        value: parsed.value,
        raw: fragment
      });
    });
    return { whereConditions: whereConditions, partitionColumns: partitionColumns, unknownFragments: unknownFragments };
  }

  function extractGroupBy(sql, tables) {
    var match = /\bGROUP\s+BY\b([\s\S]*?)(?:\bORDER\s+BY\b|\bHAVING\b|$)/i.exec(sql);
    if (!match) return [];
    return match[1].split(',').map(function (c) { return c.trim(); }).filter(Boolean).map(function (ref) {
      return { table: resolveTable(tables, ref), column: columnOf(ref) };
    });
  }

  function extractNotices(sql) {
    var notices = [];
    if (/\bWITH\s+\w+\s+AS\s*\(/i.test(sql)) {
      notices.push('CTE detected; CTEs are not supported by the local verbalizer.');
    }
    if (/\bOVER\s*\(/i.test(sql)) {
      notices.push('Window function detected; window functions are not supported by the local verbalizer.');
    }
    return notices;
  }

  function dedupeLower(list) {
    var seen = {};
    var out = [];
    list.forEach(function (item) {
      var key = String(item).toLowerCase();
      if (!key || seen[key]) return;
      seen[key] = true;
      out.push(key);
    });
    return out;
  }

  function collectEntities(tables, joins, aggregates, where, groupByColumns) {
    var raw = [];
    tables.forEach(function (t) { raw.push(t.name); });
    aggregates.forEach(function (a) { raw.push(a.alias || columnOf(a.expr)); });
    joins.forEach(function (j) { raw.push(j.keyA); raw.push(j.keyB); });
    groupByColumns.forEach(function (g) { raw.push(g.column); });
    where.partitionColumns.forEach(function (p) { raw.push(p.column); });
    where.whereConditions.forEach(function (c) { raw.push(c.column); });
    return dedupeLower(raw);
  }

  function entitiesFromText(text) {
    var raw = [];
    var acronymRe = /\b[A-Z]{2,}\b/g;
    var snakeCaseRe = /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g;
    var m;
    while ((m = acronymRe.exec(text || '')) !== null) raw.push(m[0]);
    while ((m = snakeCaseRe.exec(text || '')) !== null) raw.push(m[0]);
    return dedupeLower(raw);
  }

  function run(sql) {
    var tables = extractTables(sql);
    var joins = extractJoins(sql, tables);
    var aggregates = extractAggregates(sql);
    var where = extractWhere(sql, tables);
    var groupByColumns = extractGroupBy(sql, tables);
    var notices = extractNotices(sql);
    return {
      tables: tables,
      joins: joins,
      aggregates: aggregates,
      whereConditions: where.whereConditions,
      partitionColumns: where.partitionColumns,
      unknownFragments: where.unknownFragments,
      groupByColumns: groupByColumns,
      notices: notices,
      entities: collectEntities(tables, joins, aggregates, where, groupByColumns)
    };
  }

  return { run: run, entitiesFromText: entitiesFromText };
})();
if (typeof module !== 'undefined') module.exports = Extract;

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
    var re = /\b(FROM|JOIN)\s+([a-zA-Z_][\w]*(?:\.[a-zA-Z_][\w]*)?)\s*(?:AS\s+)?([a-zA-Z_]\w*)?/gi;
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

  var SIMPLE_AGG_RE = /^(SUM|AVG|COUNT)\s*\(\s*(DISTINCT\s+)?([\w.*]+)\s*\)$/i;
  var AGG_CALL_RE = /\b(SUM|AVG|COUNT)\s*\(/i;

  function findTopLevelKeyword(sql, keyword, fromIndex) {
    var re = new RegExp('\\b' + keyword + '\\b', 'yi');
    var depth = 0;
    for (var i = fromIndex || 0; i < sql.length; i++) {
      var ch = sql[i];
      if (ch === '(') { depth++; continue; }
      if (ch === ')') { depth--; continue; }
      if (depth === 0) {
        re.lastIndex = i;
        if (re.test(sql)) return i;
      }
    }
    return -1;
  }

  function splitTopLevel(str, sep) {
    var parts = [];
    var depth = 0, inStr = false, current = '';
    for (var i = 0; i < str.length; i++) {
      var ch = str[i];
      if (ch === "'") inStr = !inStr;
      if (!inStr) {
        if (ch === '(') depth++;
        else if (ch === ')') depth--;
      }
      if (ch === sep && depth === 0 && !inStr) {
        parts.push(current);
        current = '';
      } else {
        current += ch;
      }
    }
    if (current.trim()) parts.push(current);
    return parts;
  }

  function extractTopLevelSelectColumns(sql) {
    var selectIdx = findTopLevelKeyword(sql, 'SELECT', 0);
    if (selectIdx === -1) return [];
    var afterSelect = selectIdx + 'SELECT'.length;
    var fromIdx = findTopLevelKeyword(sql, 'FROM', afterSelect);
    if (fromIdx === -1) return [];
    var columnsText = sql.slice(afterSelect, fromIdx);
    return splitTopLevel(columnsText, ',').map(function (s) { return s.trim(); }).filter(Boolean);
  }

  function parseSelectColumn(colExpr) {
    var expr = colExpr.trim();
    var alias = null;
    var explicit = /^([\s\S]*?)\s+AS\s+([a-zA-Z_]\w*)\s*$/i.exec(expr);
    if (explicit) {
      expr = explicit[1].trim();
      alias = explicit[2];
    } else {
      var implicit = /^([\s\S]*\S)\s+([a-zA-Z_]\w*)\s*$/.exec(expr);
      if (implicit) {
        expr = implicit[1].trim();
        alias = implicit[2];
      }
    }
    return { expr: expr, alias: alias };
  }

  function extractAggregates(sql) {
    var aggregates = [];
    var computedMetrics = [];
    extractTopLevelSelectColumns(sql).forEach(function (colExpr) {
      var parsed = parseSelectColumn(colExpr);
      var simple = SIMPLE_AGG_RE.exec(parsed.expr);
      if (simple) {
        var fn = simple[1].toUpperCase() + (simple[2] ? ' DISTINCT' : '');
        aggregates.push({ fn: fn, expr: simple[3], alias: parsed.alias });
      } else if (AGG_CALL_RE.test(parsed.expr)) {
        computedMetrics.push({ expr: parsed.expr, alias: parsed.alias });
      }
    });
    return { aggregates: aggregates, computedMetrics: computedMetrics };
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

  function labelForSelectColumn(parsed, index) {
    if (parsed.alias) return parsed.alias;
    if (/^[\w]+(\.[\w]+)?$/.test(parsed.expr)) return columnOf(parsed.expr);
    return 'column ' + (index + 1);
  }

  function extractGroupBy(sql, tables) {
    var match = /\bGROUP\s+BY\b([\s\S]*?)(?:\bORDER\s+BY\b|\bHAVING\b|$)/i.exec(sql);
    if (!match) return [];
    var selectColumns = null;
    return match[1].split(',').map(function (c) { return c.trim(); }).filter(Boolean).map(function (ref) {
      if (/^\d+$/.test(ref)) {
        if (!selectColumns) selectColumns = extractTopLevelSelectColumns(sql).map(parseSelectColumn);
        var idx = parseInt(ref, 10) - 1;
        var col = selectColumns[idx];
        return { table: null, column: col ? labelForSelectColumn(col, idx) : ref };
      }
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

  function collectEntities(tables, joins, aggregates, computedMetrics, where, groupByColumns) {
    var raw = [];
    tables.forEach(function (t) { raw.push(t.name); });
    aggregates.forEach(function (a) { raw.push(a.alias || columnOf(a.expr)); });
    computedMetrics.forEach(function (c) { if (c.alias) raw.push(c.alias); });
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
    var aggResult = extractAggregates(sql);
    var where = extractWhere(sql, tables);
    var groupByColumns = extractGroupBy(sql, tables);
    var notices = extractNotices(sql);
    return {
      tables: tables,
      joins: joins,
      aggregates: aggResult.aggregates,
      computedMetrics: aggResult.computedMetrics,
      whereConditions: where.whereConditions,
      partitionColumns: where.partitionColumns,
      unknownFragments: where.unknownFragments,
      groupByColumns: groupByColumns,
      notices: notices,
      entities: collectEntities(tables, joins, aggResult.aggregates, aggResult.computedMetrics, where, groupByColumns)
    };
  }

  return { run: run, entitiesFromText: entitiesFromText };
})();
if (typeof module !== 'undefined') module.exports = Extract;

var ENTRIES_HEADERS = ['id', 'title', 'plainDefinition', 'explanation', 'whenToUse', 'whyItMatters',
  'pitfalls', 'example', 'codeRef', 'facts', 'owner', 'source', 'updatedAt', 'version', 'status', 'verified'];
var SOURCES_HEADERS = ['id', 'name', 'type', 'hash', 'ingestedAt', 'rawText'];
var DECISIONS_HEADERS = ['id', 'sourceId', 'action', 'confidence', 'reason', 'targetIds', 'status', 'createdAt'];
var AICACHE_HEADERS = ['hash', 'response', 'createdAt'];
var SYNONYMS_HEADERS = ['term', 'alias'];
var META_HEADERS = ['key', 'value'];
var SOURCE_RAWTEXT_CAP = 40000;

function getOrCreateSpreadsheet() {
  var props = PropertiesService.getUserProperties();
  var id = props.getProperty('SPREADSHEET_ID');
  var ss = null;
  if (id) {
    try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; }
  }
  if (!ss) {
    ss = SpreadsheetApp.create('KB Forge Data');
    props.setProperty('SPREADSHEET_ID', ss.getId());
  }
  ensureSheets(ss);
  return ss;
}

function ensureSheets(ss) {
  var defs = {
    Entries: ENTRIES_HEADERS, Sources: SOURCES_HEADERS, Decisions: DECISIONS_HEADERS,
    AICache: AICACHE_HEADERS, Synonyms: SYNONYMS_HEADERS, Meta: META_HEADERS
  };
  var names = Object.keys(defs);
  for (var i = 0; i < names.length; i++) {
    var name = names[i];
    var sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
      sheet.getRange(1, 1, 1, defs[name].length).setValues([defs[name]]);
    }
  }
  var defaultSheet = ss.getSheetByName('Sheet1');
  if (defaultSheet && ss.getSheets().length > 1) {
    ss.deleteSheet(defaultSheet);
  }
}

function sheetToObjects(sheet, headers) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  var values = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
  return values.map(function (row) {
    var obj = {};
    headers.forEach(function (h, i) { obj[h] = row[i]; });
    return obj;
  });
}

function objectsToRows(objects, headers) {
  return objects.map(function (obj) {
    return headers.map(function (h) { return obj[h] !== undefined && obj[h] !== null ? obj[h] : ''; });
  });
}

function writeAllRows(sheet, headers, objects) {
  var existingLastRow = sheet.getLastRow();
  if (existingLastRow > 1) {
    sheet.getRange(2, 1, existingLastRow - 1, headers.length).clearContent();
  }
  if (objects.length === 0) return;
  var rows = objectsToRows(objects, headers);
  sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
}

function parseEntryRow(row) {
  return {
    id: row.id, title: row.title, plainDefinition: row.plainDefinition, explanation: row.explanation,
    whenToUse: row.whenToUse, whyItMatters: row.whyItMatters,
    pitfalls: row.pitfalls ? JSON.parse(row.pitfalls) : [],
    example: row.example, codeRef: row.codeRef,
    facts: row.facts ? JSON.parse(row.facts) : [],
    owner: row.owner, source: row.source, updatedAt: row.updatedAt, version: row.version,
    status: row.status || 'active', verified: row.verified === true || row.verified === 'true'
  };
}

function serializeEntry(entry) {
  var row = {};
  ENTRIES_HEADERS.forEach(function (h) { row[h] = entry[h]; });
  row.pitfalls = JSON.stringify(entry.pitfalls || []);
  row.facts = JSON.stringify(entry.facts || []);
  row.verified = !!entry.verified;
  return row;
}

function readEntries(ss) {
  var sheet = ss.getSheetByName('Entries');
  return sheetToObjects(sheet, ENTRIES_HEADERS).filter(function (r) { return r.id; }).map(parseEntryRow);
}

function upsertEntries(ss, changes) {
  var sheet = ss.getSheetByName('Entries');
  var existing = readEntries(ss);
  var indexById = {};
  existing.forEach(function (e, i) { indexById[e.id] = i; });
  changes.forEach(function (change) {
    if (indexById.hasOwnProperty(change.id)) {
      existing[indexById[change.id]] = change;
    } else {
      indexById[change.id] = existing.length;
      existing.push(change);
    }
  });
  writeAllRows(sheet, ENTRIES_HEADERS, existing.map(serializeEntry));
  return existing;
}

function readSynonyms(ss) {
  var sheet = ss.getSheetByName('Synonyms');
  return sheetToObjects(sheet, SYNONYMS_HEADERS).filter(function (r) { return r.term; });
}

function readSources(ss) {
  var sheet = ss.getSheetByName('Sources');
  return sheetToObjects(sheet, SOURCES_HEADERS).filter(function (r) { return r.id; });
}

function appendSource(ss, source) {
  var sheet = ss.getSheetByName('Sources');
  var truncated = {};
  SOURCES_HEADERS.forEach(function (h) { truncated[h] = source[h]; });
  if (truncated.rawText && truncated.rawText.length > SOURCE_RAWTEXT_CAP) {
    truncated.rawText = truncated.rawText.slice(0, SOURCE_RAWTEXT_CAP);
  }
  var existing = readSources(ss);
  existing.push(truncated);
  writeAllRows(sheet, SOURCES_HEADERS, existing);
  return truncated;
}

function readDecisions(ss) {
  var sheet = ss.getSheetByName('Decisions');
  return sheetToObjects(sheet, DECISIONS_HEADERS).filter(function (r) { return r.id; });
}

function appendDecision(ss, decision) {
  var sheet = ss.getSheetByName('Decisions');
  var row = {};
  DECISIONS_HEADERS.forEach(function (h) { row[h] = decision[h]; });
  row.targetIds = JSON.stringify(decision.targetIds || []);
  var existing = readDecisions(ss);
  existing.push(row);
  writeAllRows(sheet, DECISIONS_HEADERS, existing);
  return row;
}

function getCache(ss, hash) {
  var sheet = ss.getSheetByName('AICache');
  var rows = sheetToObjects(sheet, AICACHE_HEADERS).filter(function (r) { return r.hash; });
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].hash === hash) return rows[i].response;
  }
  return null;
}

function setCache(ss, hash, response) {
  var sheet = ss.getSheetByName('AICache');
  var rows = sheetToObjects(sheet, AICACHE_HEADERS).filter(function (r) { return r.hash; });
  var found = false;
  rows.forEach(function (r) {
    if (r.hash === hash) { r.response = response; r.createdAt = new Date().toISOString(); found = true; }
  });
  if (!found) rows.push({ hash: hash, response: response, createdAt: new Date().toISOString() });
  writeAllRows(sheet, AICACHE_HEADERS, rows);
}

function getMeta(ss, key) {
  var sheet = ss.getSheetByName('Meta');
  var rows = sheetToObjects(sheet, META_HEADERS).filter(function (r) { return r.key; });
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].key === key) return rows[i].value;
  }
  return null;
}

function setMeta(ss, key, value) {
  var sheet = ss.getSheetByName('Meta');
  var rows = sheetToObjects(sheet, META_HEADERS).filter(function (r) { return r.key; });
  var found = false;
  rows.forEach(function (r) { if (r.key === key) { r.value = value; found = true; } });
  if (!found) rows.push({ key: key, value: value });
  writeAllRows(sheet, META_HEADERS, rows);
}

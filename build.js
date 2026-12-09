var fs = require('fs');
var path = require('path');

var ROOT = __dirname;
var DIST = path.join(ROOT, 'dist');

var CORE_CLIENT_FILES = [
  'core/extract.js', 'core/verbalize.js', 'core/gaps.js',
  'core/match.js', 'core/router.js', 'core/audit.js', 'core/testgen.js'
];

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function section(label) {
  return '// ==== ' + label + ' ====';
}

function escapeScriptClose(code) {
  return code.replace(/<\/script/gi, '<\\/script');
}

function buildCodeGs() {
  var parts = [
    section('core/providers.js'), read('core/providers.js').trim(),
    section('server/Code.gs'), read('server/Code.gs').trim(),
    section('server/Store.gs'), read('server/Store.gs').trim()
  ];
  return parts.join('\n\n') + '\n';
}

function buildIndexHtml() {
  var style = read('client/style.html');
  var shell = read('client/index.html');
  var appScript = read('client/app.html');

  var coreScripts = CORE_CLIENT_FILES.map(function (relPath) {
    return section(relPath) + '\n' + read(relPath).trim();
  }).join('\n\n');

  var fullScript = escapeScriptClose(
    coreScripts + '\n\n' + section('client/app.html') + '\n' + appScript
  );

  var html = '<!DOCTYPE html>\n' +
    '<html>\n' +
    '<head>\n' +
    '<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<title>KB Forge</title>\n' +
    '<style>\n' + style + '\n</style>\n' +
    '</head>\n' +
    '<body>\n' + shell + '\n' +
    '<script>\n' + fullScript + '\n</script>\n' +
    '</body>\n' +
    '</html>\n';

  if (html.indexOf('include(') !== -1) {
    throw new Error('build.js: dist/index.html must not contain "include(" (found a scriptlet-style include).');
  }
  if (html.indexOf('<?') !== -1) {
    throw new Error('build.js: dist/index.html must not contain "<?" (found a scriptlet).');
  }

  return html;
}

function main() {
  fs.mkdirSync(DIST, { recursive: true });
  fs.writeFileSync(path.join(DIST, 'Code.gs'), buildCodeGs(), 'utf8');
  fs.writeFileSync(path.join(DIST, 'index.html'), buildIndexHtml(), 'utf8');
  fs.writeFileSync(path.join(DIST, 'appsscript.json'), read('server/appsscript.json'), 'utf8');
  console.log('Built dist/Code.gs, dist/index.html, dist/appsscript.json');
}

main();

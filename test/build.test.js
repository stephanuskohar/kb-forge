var test = require('node:test');
var assert = require('node:assert');
var path = require('node:path');
var fs = require('node:fs');
var execFileSync = require('node:child_process').execFileSync;

var ROOT = path.join(__dirname, '..');

test('build produces exactly dist/Code.gs, dist/index.html, dist/appsscript.json', function () {
  execFileSync(process.execPath, [path.join(ROOT, 'build.js')], { cwd: ROOT });
  var distFiles = fs.readdirSync(path.join(ROOT, 'dist')).sort();
  assert.deepStrictEqual(distFiles, ['Code.gs', 'appsscript.json', 'index.html'].sort());
});

test('dist/Code.gs concatenates providers.js, Code.gs, and Store.gs with section comments', function () {
  var codeGs = fs.readFileSync(path.join(ROOT, 'dist/Code.gs'), 'utf8');
  assert.ok(codeGs.indexOf('core/providers.js') !== -1);
  assert.ok(codeGs.indexOf('server/Code.gs') !== -1);
  assert.ok(codeGs.indexOf('server/Store.gs') !== -1);
  assert.ok(codeGs.indexOf('var Providers') !== -1);
  assert.ok(codeGs.indexOf('function doGet') !== -1);
  assert.ok(codeGs.indexOf('function getOrCreateSpreadsheet') !== -1);
});

test('dist/index.html is one self-contained file with no include() or scriptlets', function () {
  var html = fs.readFileSync(path.join(ROOT, 'dist/index.html'), 'utf8');
  assert.ok(html.indexOf('include(') === -1);
  assert.ok(html.indexOf('<?') === -1);
  assert.ok(html.indexOf('<style>') !== -1);
  assert.ok(html.indexOf('<script>') !== -1);
  assert.ok(html.indexOf('var Extract') !== -1);
  assert.ok(html.indexOf('var Router') !== -1);
  assert.ok(html.indexOf('var Providers') === -1);
});

test('dist/appsscript.json matches server/appsscript.json verbatim', function () {
  var dist = fs.readFileSync(path.join(ROOT, 'dist/appsscript.json'), 'utf8');
  var source = fs.readFileSync(path.join(ROOT, 'server/appsscript.json'), 'utf8');
  assert.strictEqual(dist, source);
});

var fs = require('fs');
var path = require('path');
var execFileSync = require('child_process').execFileSync;

var file = process.argv[2];
if (!file) {
  console.error('Usage: node scripts/copy.js <file>');
  process.exit(1);
}

var absPath = path.resolve(file);

if (process.platform === 'win32') {
  execFileSync('powershell', [
    '-NoProfile', '-Command',
    'Get-Content -Raw -Encoding UTF8 "' + absPath + '" | Set-Clipboard'
  ]);
} else if (process.platform === 'darwin') {
  execFileSync('pbcopy', { input: fs.readFileSync(absPath) });
} else {
  execFileSync('xclip', ['-selection', 'clipboard'], { input: fs.readFileSync(absPath) });
}

console.log('Copied ' + file + ' to clipboard.');

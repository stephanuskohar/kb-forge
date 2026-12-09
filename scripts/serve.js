var http = require('http');
var fs = require('fs');
var path = require('path');

// Serves the whole project root (not just /client) so client/dev.html can
// fetch its partials (client/style.html, client/index.html, client/app.html)
// and the /core/*.js modules by plain relative URLs, with no build step.
var ROOT_DIR = path.join(__dirname, '..');
var PORT = 3000;

var MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
};

var server = http.createServer(function (req, res) {
  var urlPath = req.url === '/' ? '/client/dev.html' : req.url;
  var safePath = path.normalize(urlPath).replace(/^(\.\.[\/\\])+/, '');
  var filePath = path.join(ROOT_DIR, safePath);

  fs.readFile(filePath, function (err, data) {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found: ' + urlPath);
      return;
    }
    var ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'text/plain; charset=utf-8' });
    res.end(data);
  });
});

server.listen(PORT, function () {
  console.log('Serving ' + ROOT_DIR + ' at http://localhost:' + PORT + ' (default page: client/dev.html)');
});

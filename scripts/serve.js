var http = require('http');
var fs = require('fs');
var path = require('path');

var CLIENT_DIR = path.join(__dirname, '..', 'client');
var PORT = 3000;

var MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
};

var server = http.createServer(function (req, res) {
  var urlPath = req.url === '/' ? '/dev.html' : req.url;
  var safePath = path.normalize(urlPath).replace(/^(\.\.[\/\\])+/, '');
  var filePath = path.join(CLIENT_DIR, safePath);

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
  console.log('Serving ' + CLIENT_DIR + ' at http://localhost:' + PORT);
});

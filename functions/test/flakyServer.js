const http = require('http');

let callCount = 0;

function start(port) {
  const server = http.createServer((req, res) => {
    callCount += 1;
    if (callCount === 1) {
      res.writeHead(500);
      res.end('simulated transient failure');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, attempt: callCount }));
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

module.exports = { start, getCallCount: () => callCount };

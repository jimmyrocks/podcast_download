const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { streamFile } = require('../download-stream-js');

test('captures a streaming response for the requested duration', async (t) => {
  const server = http.createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'audio/mpeg' });
    const interval = setInterval(() => response.write(Buffer.alloc(512, 1)), 5);
    response.on('close', () => clearInterval(interval));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());

  const tempFile = path.join(os.tmpdir(), `podcast-download-test-${process.pid}`);
  t.after(() => fs.rmSync(tempFile, { force: true }));
  const address = server.address();
  const result = await streamFile(`http://127.0.0.1:${address.port}/live.mp3`, tempFile, 0.002);

  assert.equal(result, tempFile);
  assert.ok(fs.statSync(tempFile).size > 0);
});

test('rejects invalid recording lengths', async () => {
  await assert.rejects(
    () => streamFile('http://127.0.0.1/never-requested', '/tmp/unused', 0),
    /positive number/
  );
});

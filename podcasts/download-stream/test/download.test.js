const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { streamFile } = require('../download-stream-js');

function tempFile(t) {
  const file = path.join(os.tmpdir(), `podcast-download-test-${process.pid}-${Math.random()}`);
  t.after(() => fs.rmSync(file, { force: true }));
  return file;
}

function continuousRequest({ signal }) {
  const stream = new Readable({ read() {} });
  const interval = setInterval(() => stream.push(Buffer.alloc(512, 1)), 5);
  signal.addEventListener('abort', () => {
    clearInterval(interval);
    stream.destroy(new Error('capture complete'));
  }, { once: true });
  return Promise.resolve({ data: stream });
}

test('captures a streaming response until the requested deadline', async (t) => {
  const file = tempFile(t);
  const result = await streamFile('https://example.com/live.mp3', file, 0.002, {
    request: continuousRequest,
    stallTimeoutMs: 100,
    maxReconnectGapMs: 100,
    reconnectDelayMs: 5
  });

  assert.equal(result.path, file);
  assert.ok(result.bytesWritten > 0);
  assert.equal(result.connections, 1);
  assert.equal(fs.statSync(file).size, result.bytesWritten);
});

test('reconnects when a live stream ends cleanly before the deadline', async (t) => {
  const file = tempFile(t);
  let requests = 0;
  const request = async () => {
    requests += 1;
    return { data: Readable.from([Buffer.alloc(1024, requests)]) };
  };

  const result = await streamFile('https://example.com/live.mp3', file, 0.002, {
    request,
    stallTimeoutMs: 100,
    maxReconnectGapMs: 100,
    reconnectDelayMs: 5,
    log: { warn() {} }
  });

  assert.ok(requests > 1);
  assert.equal(result.connections, requests);
  assert.equal(result.reconnects, requests - 1);
  assert.equal(fs.statSync(file).size, requests * 1024);
});

test('fails instead of publishing when a stream stays unavailable', async (t) => {
  const file = tempFile(t);
  await assert.rejects(
    () => streamFile('https://example.com/live.mp3', file, 0.01, {
      request: async () => { throw new Error('offline'); },
      maxReconnectGapMs: 20,
      reconnectDelayMs: 5,
      stallTimeoutMs: 10,
      log: { warn() {} }
    }),
    /unavailable/
  );
});

test('rejects invalid recording lengths', async () => {
  await assert.rejects(
    () => streamFile('https://example.com/live.mp3', '/tmp/unused', 0),
    /positive number/
  );
});

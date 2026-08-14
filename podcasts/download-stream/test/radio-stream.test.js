const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const getStream = require('../radio-stream');

function streamConfig() {
  return {
    title: 'Ska Parade',
    host: 'Test Host',
    stream: 'https://example.com/live.mp3',
    link: 'https://example.com/show',
    radioStation: 'Test Radio',
    summary: 'Summary',
    description: 'Description',
    explicit: 'false',
    streamFormat: 'mp3',
    image: 'https://example.com/cover.jpg',
    genre: 'ska',
    podcastCategory: 'Music',
    startTime: '20:00',
    length: 120,
    timezone: 'America/Los_Angeles',
    bufferSeconds: 60,
    minimumDurationRatio: 0.98,
    maxReconnectGapSeconds: 120
  };
}

function captureFile(t, size = 100) {
  const file = path.join(os.tmpdir(), `podcast-radio-test-${process.pid}-${Math.random()}`);
  fs.writeFileSync(file, Buffer.alloc(size));
  t.after(() => fs.rmSync(file, { force: true }));
  return file;
}

function bucketMock(writes) {
  return {
    publicUrl: (key) => `https://cdn.example.com/${key}`,
    read: async () => null,
    write: async (body, key, options) => {
      writes.push({ body, key, options });
      return { url: `https://cdn.example.com/${key}` };
    }
  };
}

test('publishes only after post-ID3 duration and size validation', async (t) => {
  const file = captureFile(t);
  const writes = [];
  let conversion;
  const item = await getStream(streamConfig(), {
    now: '2026-08-16T19:59:00-07:00',
    bucket: bucketMock(writes),
    downloadStream: async () => ({
      path: file,
      bytesWritten: 100,
      connections: 2
    }),
    convertAudio: async (...arguments_) => { conversion = arguments_; },
    id3: { set: async () => fs.appendFileSync(file, Buffer.alloc(10)) },
    probeAudio: async () => ({
      codec: 'mp3',
      durationSeconds: 7200,
      fileSize: fs.statSync(file).size,
      format: 'mp3'
    })
  });

  assert.equal(item.fileSize, 110);
  assert.equal(item.durationSeconds, 7200);
  assert.deepEqual(conversion.slice(1), [
    'mp3',
    'mp3',
    { trimStartSeconds: 60, durationSeconds: 7200 }
  ]);
  assert.equal(writes.length, 2);
  assert.equal(writes[0].key.endsWith('.mp3'), true);
  assert.equal(writes[0].options.contentType, 'audio/mpeg');
  assert.equal(writes[1].key.endsWith('.rss'), true);
  assert.equal(writes[1].options.contentType, 'application/rss+xml; charset=utf-8');
  assert.equal(fs.existsSync(file), false);
});

test('does not upload a truncated recording', async (t) => {
  const file = captureFile(t, 257815);
  const writes = [];
  await assert.rejects(
    () => getStream(streamConfig(), {
      now: '2026-08-16T19:59:00-07:00',
      bucket: bucketMock(writes),
      downloadStream: async () => ({ path: file, bytesWritten: 257815, connections: 1 }),
      convertAudio: async () => {},
      id3: { set: async () => {} },
      probeAudio: async () => ({
        codec: 'mp3',
        durationSeconds: 16.013,
        fileSize: 257815,
        format: 'mp3'
      })
    }),
    /truncated: 16\.0s/
  );

  assert.equal(writes.length, 0);
  assert.equal(fs.existsSync(file), false);
});

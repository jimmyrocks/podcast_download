const test = require('node:test');
const assert = require('node:assert/strict');
const retryStream = require('../retry-stream');

function config() {
  return {
    title: 'Ska Parade',
    startTime: '20:00',
    length: 120,
    dayOfWeek: 'Sun',
    timezone: 'America/Los_Angeles'
  };
}

function feed(url) {
  return Buffer.from(`<?xml version="1.0"?><rss><channel><item><guid>${url}</guid><enclosure url="${url}" /></item></channel></rss>`);
}

test('skips the encore when the Sunday object and feed entry both exist', async () => {
  const expectedUrl = 'https://cdn.example.com/podcasts/Ska_Parade/2026_08_17T03_00_00_000Z.mp3';
  let recordings = 0;
  const result = await retryStream(config(), {
    now: '2026-08-19T13:59:00-07:00',
    bucket: {
      publicUrl: (key) => `https://cdn.example.com/${key}`,
      head: async () => ({ ContentLength: 115_000_000 }),
      read: async () => feed(expectedUrl)
    },
    log: { log() {}, warn() {} },
    runStream: async () => { recordings += 1; }
  });

  assert.equal(result.skipped, true);
  assert.equal(result.expectedUrl, expectedUrl);
  assert.equal(recordings, 0);
});

test('records the encore into the missing Sunday episode slot', async () => {
  let received;
  const result = await retryStream(config(), {
    now: '2026-08-19T13:59:00-07:00',
    bucket: {
      publicUrl: (key) => `https://cdn.example.com/${key}`,
      head: async () => null,
      read: async () => null
    },
    log: { log() {}, warn() {} },
    runStream: async (streamConfig, options) => {
      received = { streamConfig, options };
      return { published: true };
    }
  });

  assert.deepEqual(result, { published: true });
  assert.equal(received.streamConfig.title, 'Ska Parade');
  assert.equal(received.options.episodeTimes.startTime.format(), '2026-08-16T20:00:00-07:00');
});

test('records the encore when verification itself fails', async () => {
  let recordings = 0;
  await retryStream(config(), {
    now: '2026-08-19T13:59:00-07:00',
    bucket: {
      publicUrl: (key) => `https://cdn.example.com/${key}`,
      head: async () => { throw new Error('storage unavailable'); },
      read: async () => null
    },
    log: { log() {}, warn() {} },
    runStream: async () => { recordings += 1; }
  });
  assert.equal(recordings, 1);
});

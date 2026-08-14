const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const probeAudio = require('../probe-audio');
const { parseProbe, validateProbe } = require('../probe-audio');

function probeData(duration = '7320.1') {
  return {
    streams: [{
      codec_type: 'audio',
      codec_name: 'mp3',
      sample_rate: '44100',
      channels: 2
    }],
    format: {
      format_name: 'mp3',
      duration,
      bit_rate: '128000'
    }
  };
}

test('parses authoritative duration and post-metadata file size', async (t) => {
  const file = path.join(os.tmpdir(), `podcast-probe-test-${process.pid}`);
  fs.writeFileSync(file, Buffer.alloc(4096));
  t.after(() => fs.rmSync(file, { force: true }));

  const probe = await probeAudio(file, { run: async () => probeData() });
  assert.equal(probe.fileSize, 4096);
  assert.equal(probe.durationSeconds, 7320.1);
  assert.equal(probe.codec, 'mp3');
});

test('rejects the 16-second failure mode for a two-hour show', () => {
  const probe = parseProbe(probeData('16.013'), 257815);
  assert.throws(
    () => validateProbe(probe, { length: 120, minimumDurationRatio: 0.98 }),
    /truncated: 16\.0s/
  );
});

test('accepts a recording near the configured show duration', () => {
  const probe = parseProbe(probeData('7190'), 115000000);
  assert.equal(
    validateProbe(probe, { length: 120, minimumDurationRatio: 0.98 }),
    probe
  );
});

test('rejects files without an audio stream', () => {
  assert.throws(() => parseProbe({ streams: [], format: { duration: '10' } }, 100), /audio stream/);
});

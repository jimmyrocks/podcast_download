const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { enabledStreamConfigs, loadStreamConfigs, validateStreamConfig } = require('../config');

function validConfig(overrides = {}) {
  return {
    enabled: true,
    title: 'Test Show',
    host: 'Test Host',
    hostEmail: 'host@example.com',
    stream: 'https://example.com/live.mp3',
    link: 'https://example.com/show',
    radioStation: 'Test Radio',
    summary: 'Summary',
    description: 'Description',
    explicit: 'no',
    streamFormat: 'mp3',
    image: 'https://example.com/cover.jpg',
    genre: 'ska',
    podcastCategory: 'Music',
    startTime: '20:00',
    length: 120,
    dayOfWeek: 'Sun',
    timezone: 'America/Los_Angeles',
    bufferSeconds: 60,
    ...overrides
  };
}

test('loads valid JSON and returns only explicitly enabled streams', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'podcast-config-'));
  const configPath = path.join(directory, 'streams.json');
  fs.writeFileSync(configPath, JSON.stringify({
    enabled: validConfig(),
    disabled: validConfig({ enabled: false, title: 'Disabled Show' })
  }));

  const configs = loadStreamConfigs(configPath);
  assert.deepEqual(enabledStreamConfigs(configs).map((config) => config.title), ['Test Show']);
  fs.rmSync(directory, { recursive: true, force: true });
});

test('does not let incomplete disabled legacy entries block startup', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'podcast-config-disabled-'));
  const configPath = path.join(directory, 'streams.json');
  fs.writeFileSync(configPath, JSON.stringify({
    active: validConfig(),
    legacy: { enabled: false, title: 'Old test stream' }
  }));

  assert.deepEqual(enabledStreamConfigs(loadStreamConfigs(configPath)).map((config) => config.title), ['Test Show']);
  fs.rmSync(directory, { recursive: true, force: true });
});

test('rejects invalid times and timezones', () => {
  assert.throws(
    () => validateStreamConfig('bad-time', validConfig({ startTime: '25:00' })),
    /invalid startTime/
  );
  assert.throws(
    () => validateStreamConfig('bad-zone', validConfig({ timezone: 'Nowhere/Imaginary' })),
    /invalid timezone/
  );
});

test('normalizes legacy explicit values and applies reliability defaults', () => {
  const config = validateStreamConfig('show', validConfig({ explicit: 'yes', streamFormat: undefined }));
  assert.equal(config.explicit, 'true');
  assert.equal(config.streamFormat, 'mp3');
  assert.equal(config.minimumDurationRatio, 0.98);
  assert.equal(config.maxReconnectGapSeconds, 120);
});

test('accepts a valid conditional retry schedule', () => {
  const config = validateStreamConfig('show', validConfig({
    retrySchedule: { dayOfWeek: 'Wed', startTime: '14:00', bufferSeconds: 300 }
  }));
  assert.deepEqual(config.retrySchedule, { dayOfWeek: 'Wed', startTime: '14:00', bufferSeconds: 300 });
});

test('rejects an invalid retry verification buffer', () => {
  assert.throws(
    () => validateStreamConfig('show', validConfig({
      retrySchedule: { dayOfWeek: 'Wed', startTime: '14:00', bufferSeconds: -1 }
    })),
    /invalid retrySchedule\.bufferSeconds/
  );
});

test('rejects an invalid conditional retry schedule', () => {
  assert.throws(
    () => validateStreamConfig('show', validConfig({
      retrySchedule: { dayOfWeek: 'Wed', startTime: '25:00' }
    })),
    /invalid retrySchedule\.startTime/
  );
});

test('rejects invalid media and URL settings', () => {
  assert.throws(
    () => validateStreamConfig('bad-stream', validConfig({ streamFormat: 'video' })),
    /invalid streamFormat/
  );
  assert.throws(
    () => validateStreamConfig('bad-art', validConfig({ image: 'not-a-url' })),
    /invalid image/
  );
});

module.exports = { validConfig };

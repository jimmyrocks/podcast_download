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

module.exports = { validConfig };

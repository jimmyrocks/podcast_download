const fs = require('node:fs');
const path = require('node:path');

const REQUIRED_STRING_FIELDS = [
  'title',
  'host',
  'hostEmail',
  'stream',
  'link',
  'radioStation',
  'summary',
  'description',
  'genre',
  'startTime',
  'dayOfWeek',
  'timezone'
];

function validateTimeZone(timeZone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format();
    return true;
  } catch {
    return false;
  }
}

function validateStreamConfig(name, config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error(`Stream config ${name} must be an object`);
  }
  for (const field of REQUIRED_STRING_FIELDS) {
    if (typeof config[field] !== 'string' || config[field].trim() === '') {
      throw new Error(`Stream config ${name} is missing ${field}`);
    }
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(config.startTime)) {
    throw new Error(`Stream config ${name} has invalid startTime`);
  }
  if (!validateTimeZone(config.timezone)) {
    throw new Error(`Stream config ${name} has invalid timezone`);
  }
  if (!Number.isFinite(config.length) || config.length <= 0) {
    throw new Error(`Stream config ${name} has invalid length`);
  }
  if (!Number.isFinite(config.bufferSeconds) || config.bufferSeconds < 0) {
    throw new Error(`Stream config ${name} has invalid bufferSeconds`);
  }
  return config;
}

function loadStreamConfigs(configPath = process.env.STREAM_CONFIG_PATH || path.join(__dirname, 'streamConfigs.json')) {
  const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Stream configuration must be an object');
  }
  for (const [name, config] of Object.entries(parsed)) validateStreamConfig(name, config);
  return parsed;
}

function enabledStreamConfigs(configs) {
  return Object.values(configs).filter((config) => config.enabled === true);
}

module.exports = {
  enabledStreamConfigs,
  loadStreamConfigs,
  validateStreamConfig
};

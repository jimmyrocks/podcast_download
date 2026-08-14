const fs = require('node:fs');
const path = require('node:path');

const REQUIRED_STRING_FIELDS = [
  'title',
  'host',
  'stream',
  'link',
  'radioStation',
  'summary',
  'description',
  'image',
  'genre',
  'startTime',
  'dayOfWeek',
  'timezone'
];

function normalizeExplicit(value) {
  if (value === true || value === 'true' || value === 'yes') return 'true';
  if (value === false || value === 'false' || value === 'no' || value === undefined) return 'false';
  throw new Error('explicit must be true or false');
}

function validateUrl(value, field, name) {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('unsupported protocol');
  } catch {
    throw new Error(`Stream config ${name} has invalid ${field}`);
  }
}

function validateTimeZone(timeZone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format();
    return true;
  } catch {
    return false;
  }
}

function validateSchedule(name, schedule, fieldName = 'schedule') {
  if (!schedule || typeof schedule !== 'object' || Array.isArray(schedule)) {
    throw new Error(`Stream config ${name} has invalid ${fieldName}`);
  }
  if (typeof schedule.startTime !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(schedule.startTime)) {
    throw new Error(`Stream config ${name} has invalid ${fieldName}.startTime`);
  }
  if (typeof schedule.dayOfWeek !== 'string' || !/^(sun|mon|tue|wed|thu|fri|sat)/i.test(schedule.dayOfWeek)) {
    throw new Error(`Stream config ${name} has invalid ${fieldName}.dayOfWeek`);
  }
  if (schedule.bufferSeconds !== undefined &&
      (!Number.isFinite(schedule.bufferSeconds) || schedule.bufferSeconds < 0)) {
    throw new Error(`Stream config ${name} has invalid ${fieldName}.bufferSeconds`);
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
  for (const field of ['stream', 'link', 'image']) validateUrl(config[field], field, name);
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
  config.streamFormat ||= 'mp3';
  if (typeof config.streamFormat !== 'string' || !['mp3', 'aac'].includes(config.streamFormat.toLowerCase())) {
    throw new Error(`Stream config ${name} has invalid streamFormat`);
  }
  if (!/^(sun|mon|tue|wed|thu|fri|sat)/i.test(config.dayOfWeek)) {
    throw new Error(`Stream config ${name} has invalid dayOfWeek`);
  }
  if (config.retrySchedule !== undefined) {
    validateSchedule(name, config.retrySchedule, 'retrySchedule');
  }
  try {
    config.explicit = normalizeExplicit(config.explicit);
  } catch {
    throw new Error(`Stream config ${name} has invalid explicit`);
  }
  config.podcastCategory ||= 'Music';
  if (typeof config.podcastCategory !== 'string' || config.podcastCategory.trim() === '') {
    throw new Error(`Stream config ${name} has invalid podcastCategory`);
  }
  config.minimumDurationRatio ??= 0.98;
  if (!Number.isFinite(config.minimumDurationRatio) ||
      config.minimumDurationRatio <= 0 || config.minimumDurationRatio > 1) {
    throw new Error(`Stream config ${name} has invalid minimumDurationRatio`);
  }
  config.maxReconnectGapSeconds ??= 120;
  if (!Number.isFinite(config.maxReconnectGapSeconds) || config.maxReconnectGapSeconds <= 0) {
    throw new Error(`Stream config ${name} has invalid maxReconnectGapSeconds`);
  }
  return config;
}

function loadStreamConfigs(configPath = process.env.STREAM_CONFIG_PATH || path.join(__dirname, 'streamConfigs.json')) {
  const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Stream configuration must be an object');
  }
  for (const [name, config] of Object.entries(parsed)) {
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
      throw new Error(`Stream config ${name} must be an object`);
    }
    if (config.enabled === true) validateStreamConfig(name, config);
  }
  return parsed;
}

function enabledStreamConfigs(configs) {
  return Object.values(configs).filter((config) => config.enabled === true);
}

module.exports = {
  enabledStreamConfigs,
  loadStreamConfigs,
  normalizeExplicit,
  validateSchedule,
  validateStreamConfig
};

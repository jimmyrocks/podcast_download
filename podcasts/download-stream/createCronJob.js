const { CronJob } = require('cron');
const fs = require('node:fs/promises');
const getStream = require('./radio-stream');
const tools = require('./tools');

const daysOfWeek = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function cronExpression(startTime, dayOfWeek, timezone, bufferSeconds = 0) {
  const configuredDay = daysOfWeek.indexOf(dayOfWeek.toLowerCase().slice(0, 3));
  if (configuredDay < 0) throw new Error(`Invalid dayOfWeek: ${dayOfWeek}`);

  const start = tools.times(startTime, 0, timezone).startTime;
  const buffered = start.clone().subtract(bufferSeconds, 'seconds');
  const dayShift = buffered.day() - start.day();
  const bufferedDay = (configuredDay + dayShift + 7) % 7;

  return [
    buffered.second(),
    buffered.minute(),
    buffered.hour(),
    '*',
    '*',
    bufferedDay
  ].join(' ');
}

function createCronJob(streamConfig, options = {}) {
  const markerPath = options.markerPath || process.env.RECORDING_MARKER_PATH || '/tmp/podcast-download.recording';
  const runStream = options.runStream || getStream;
  const schedule = options.schedule || streamConfig;
  const label = options.label || streamConfig.title;
  const expression = cronExpression(
    schedule.startTime,
    schedule.dayOfWeek,
    streamConfig.timezone,
    schedule.bufferSeconds ?? streamConfig.bufferSeconds
  );

  console.log(`  ${expression} [${streamConfig.timezone}]`);
  return new CronJob(expression, () => {
    const run = async () => {
      await fs.writeFile(markerPath, JSON.stringify({
        title: label,
        startedAt: new Date().toISOString()
      }), { flag: 'wx', mode: 0o600 });

      try {
        await runStream(streamConfig);
      } finally {
        await fs.rm(markerPath, { force: true });
      }
    };

    run().catch((error) => {
      console.error(`Recording failed: ${label}`, error);
      setImmediate(() => process.exit(1));
    });
  }, null, true, streamConfig.timezone);
}

module.exports = createCronJob;
module.exports.cronExpression = cronExpression;

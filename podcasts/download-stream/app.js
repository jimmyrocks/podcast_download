const createCronJob = require('./createCronJob');
const { enabledStreamConfigs, loadStreamConfigs } = require('./config');
const fs = require('node:fs');
const retryStream = require('./retry-stream');

const markerPath = process.env.RECORDING_MARKER_PATH || '/tmp/podcast-download.recording';
try {
  fs.unlinkSync(markerPath);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const streamConfigs = loadStreamConfigs();
const enabled = enabledStreamConfigs(streamConfigs);
if (enabled.length === 0) {
  throw new Error('At least one stream must be enabled');
}

const jobs = [];
for (const streamConfig of enabled) {
  console.log(`Scheduling: ${streamConfig.title} (primary)`);
  jobs.push(createCronJob(streamConfig, { markerPath }));
  if (streamConfig.retrySchedule) {
    console.log(`Scheduling: ${streamConfig.title} (conditional encore retry)`);
    jobs.push(createCronJob(streamConfig, {
      markerPath,
      label: `${streamConfig.title} encore retry`,
      schedule: streamConfig.retrySchedule,
      runStream: retryStream
    }));
  }
}

console.log(`Scheduled ${enabled.length} stream(s) across ${jobs.length} job(s)`);

const stopJobs = () => {
  for (const job of jobs) job.stop();
};

process.once('SIGTERM', stopJobs);
process.once('SIGINT', stopJobs);

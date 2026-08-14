const createCronJob = require('./createCronJob');
const { enabledStreamConfigs, loadStreamConfigs } = require('./config');
const fs = require('node:fs');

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

const jobs = enabled.map((streamConfig) => {
  console.log(`Scheduling: ${streamConfig.title}`);
  return createCronJob(streamConfig, { markerPath });
});

console.log(`Scheduled ${jobs.length} stream(s)`);

const stopJobs = () => {
  for (const job of jobs) job.stop();
};

process.once('SIGTERM', stopJobs);
process.once('SIGINT', stopJobs);

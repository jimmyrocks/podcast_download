const { enabledStreamConfigs, loadStreamConfigs } = require('./config');

const enabled = enabledStreamConfigs(loadStreamConfigs());
if (enabled.length === 0) {
  throw new Error('No streams are enabled');
}

process.kill(1, 0);

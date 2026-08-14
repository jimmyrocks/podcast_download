const bucket = require('./bucket');
const { parseProbe, runFfprobe, validateProbe } = require('./probe-audio');
const getStream = require('./radio-stream');
const tools = require('./tools');
const { originalItems } = require('./update-rss');
const moment = require('moment-timezone');

function nodeText(node) {
  return node?._text ?? '';
}

function feedContainsEpisode(feed, expectedUrl) {
  return originalItems(feed).some((item) =>
    nodeText(item.guid) === expectedUrl || item.enclosure?._attributes?.url === expectedUrl
  );
}

async function retryStream(streamConfig, options = {}) {
  if (!streamConfig.retrySchedule) throw new Error('retrySchedule is required for an encore retry');
  const storage = options.bucket || bucket;
  const runStream = options.runStream || getStream;
  const probeRemote = options.runFfprobe || runFfprobe;
  const log = options.log || console;
  const entryReference = options.now || moment.tz(streamConfig.timezone);
  const retryConfig = {
    ...streamConfig,
    ...streamConfig.retrySchedule,
    bufferSeconds: streamConfig.retrySchedule.bufferSeconds ?? streamConfig.bufferSeconds
  };
  const retryTimes = tools.scheduledTimes(retryConfig, entryReference);
  const episodeTimes = options.episodeTimes || tools.mostRecentScheduledTimes(streamConfig, entryReference);
  const audioKey = tools.createPath(streamConfig, episodeTimes.startTime.toISOString(), 'mp3');
  const rssKey = tools.createPath(streamConfig, null, 'rss');
  const expectedUrl = storage.publicUrl(audioKey);

  try {
    const [audio, feed] = await Promise.all([
      storage.head(audioKey),
      storage.read(rssKey)
    ]);
    if (audio && Number(audio.ContentLength) > 0 && feedContainsEpisode(feed, expectedUrl)) {
      const probe = parseProbe(await probeRemote(expectedUrl), Number(audio.ContentLength));
      validateProbe(probe, streamConfig);
      log.log(`Skipping encore retry; primary episode is already published: ${expectedUrl}`);
      return { skipped: true, episodeTimes, expectedUrl };
    }
  } catch (error) {
    log.warn(`Could not verify the primary episode; recording the encore: ${error.message}`);
  }

  log.warn(`Primary episode is missing or incomplete; recording encore for ${episodeTimes.startTimeText}`);
  const captureReference = options.captureReference || (options.now
    ? moment.tz(options.now, streamConfig.timezone)
    : moment.tz(streamConfig.timezone));
  const leadingBufferSeconds = Math.max(
    0,
    retryTimes.startTime.diff(captureReference, 'milliseconds') / 1000
  );
  return runStream(streamConfig, {
    episodeTimes,
    leadingBufferSeconds,
    trailingBufferSeconds: streamConfig.bufferSeconds
  });
}

module.exports = retryStream;
module.exports.feedContainsEpisode = feedContainsEpisode;

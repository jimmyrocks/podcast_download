const bucket = require('./bucket');
const getStream = require('./radio-stream');
const tools = require('./tools');
const { originalItems } = require('./update-rss');

function nodeText(node) {
  return node?._text ?? '';
}

function feedContainsEpisode(feed, expectedUrl) {
  return originalItems(feed).some((item) =>
    nodeText(item.guid) === expectedUrl || item.enclosure?._attributes?.url === expectedUrl
  );
}

async function retryStream(streamConfig, options = {}) {
  const storage = options.bucket || bucket;
  const runStream = options.runStream || getStream;
  const log = options.log || console;
  const episodeTimes = options.episodeTimes || tools.mostRecentScheduledTimes(streamConfig, options.now);
  const audioKey = tools.createPath(streamConfig, episodeTimes.startTime.toISOString(), 'mp3');
  const rssKey = tools.createPath(streamConfig, null, 'rss');
  const expectedUrl = storage.publicUrl(audioKey);

  try {
    const [audio, feed] = await Promise.all([
      storage.head(audioKey),
      storage.read(rssKey)
    ]);
    if (audio && Number(audio.ContentLength) > 0 && feedContainsEpisode(feed, expectedUrl)) {
      log.log(`Skipping encore retry; primary episode is already published: ${expectedUrl}`);
      return { skipped: true, episodeTimes, expectedUrl };
    }
  } catch (error) {
    log.warn(`Could not verify the primary episode; recording the encore: ${error.message}`);
  }

  log.warn(`Primary episode is missing or incomplete; recording encore for ${episodeTimes.startTimeText}`);
  return runStream(streamConfig, { episodeTimes });
}

module.exports = retryStream;
module.exports.feedContainsEpisode = feedContainsEpisode;

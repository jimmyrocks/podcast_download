const { setTimeout: delay } = require('node:timers/promises');
const bucket = require('./bucket');
const convertAudio = require('./convertAudio');
const downloadStream = require('./download-stream-js');
const id3 = require('./id3');
const probeAudio = require('./probe-audio');
const tools = require('./tools');
const updateRss = require('./update-rss');
const { validateProbe } = require('./probe-audio');

async function retry(label, operation, options = {}) {
  const attempts = options.attempts || 3;
  const baseDelayMs = options.baseDelayMs || 1_000;
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt === attempts) break;
      console.warn(`${label} failed (attempt ${attempt}/${attempts}); retrying`, error.message);
      await delay(baseDelayMs * attempt);
    }
  }
  throw new Error(`${label} failed after ${attempts} attempts`, { cause: lastError });
}

async function getStream(streamConfig, options = {}) {
  const services = {
    bucket: options.bucket || bucket,
    convertAudio: options.convertAudio || convertAudio,
    downloadStream: options.downloadStream || downloadStream,
    id3: options.id3 || id3,
    probeAudio: options.probeAudio || probeAudio,
    updateRss: options.updateRss || updateRss
  };
  const now = options.now;
  const times = options.episodeTimes || tools.scheduledTimes(streamConfig, now);
  const leadingBufferSeconds = options.leadingBufferSeconds ?? streamConfig.bufferSeconds;
  const trailingBufferSeconds = options.trailingBufferSeconds ?? streamConfig.bufferSeconds;
  const captureMinutes = streamConfig.length + ((leadingBufferSeconds + trailingBufferSeconds) / 60);
  const itemInfo = {
    _times: times,
    tempFile: null,
    url: null,
    guid: null,
    fileSize: null,
    durationSeconds: null,
    title: `${streamConfig.title} — ${times.startTime.format('MMMM D, YYYY')}`,
    startTime: times.startTimeText,
    endTime: times.endTime.format('YYYY-MM-DD HH:mm:ss z'),
    rssTime: times.startTime.format('ddd, DD MMM YYYY HH:mm:ss ZZ'),
    bucketFilePath: tools.createPath(streamConfig, times.startTime.toISOString(), 'mp3'),
    bucketRssPath: tools.createPath(streamConfig, null, 'rss'),
    bucketHtmlPath: tools.createPath(streamConfig, null, 'html')
  };
  itemInfo.feedUrl = services.bucket.publicUrl(itemInfo.bucketRssPath);

  console.log(`Starting: ${streamConfig.title} (${itemInfo.rssTime})`);
  try {
    console.log(`Capturing ${captureMinutes.toFixed(2)} minutes of audio`);
    const capture = await services.downloadStream(streamConfig.stream, captureMinutes, {
      maxReconnectGapMs: streamConfig.maxReconnectGapSeconds * 1000
    });
    itemInfo.tempFile = capture.path;
    console.log(
      `Capture complete: ${capture.bytesWritten} bytes across ` +
      `${capture.connections} connection(s)`
    );

    console.log('Normalizing audio');
    await services.convertAudio(itemInfo.tempFile, streamConfig.streamFormat, 'mp3', {
      trimStartSeconds: leadingBufferSeconds,
      durationSeconds: streamConfig.length * 60
    });

    console.log('Writing ID3 metadata');
    const initialSize = await tools.getFileSize(itemInfo.tempFile);
    const tags = await tools.createTags(streamConfig, initialSize, itemInfo);
    try {
      await services.id3.set(itemInfo.tempFile, tags);
    } catch (error) {
      console.warn('ID3 metadata failed; continuing without it', error);
    }

    console.log('Validating completed audio');
    const probe = validateProbe(await services.probeAudio(itemInfo.tempFile), streamConfig);
    itemInfo.fileSize = probe.fileSize;
    itemInfo.durationSeconds = probe.durationSeconds;
    console.log(
      `Validated ${probe.durationSeconds.toFixed(1)}s ${probe.codec} audio ` +
      `(${probe.fileSize} bytes)`
    );

    console.log('Reading current RSS');
    const rssFile = await retry('RSS read', () => services.bucket.read(itemInfo.bucketRssPath));

    console.log('Uploading audio');
    const uploaded = await retry(
      'Audio upload',
      () => services.bucket.write(itemInfo.tempFile, itemInfo.bucketFilePath, {
        contentDisposition: `inline; filename="${itemInfo.bucketFilePath.split('/').at(-1)}"`,
        contentType: 'audio/mpeg'
      })
    );
    itemInfo.url = uploaded.url;
    itemInfo.guid = uploaded.url;

    console.log('Building RSS');
    const newRssFile = await services.updateRss(itemInfo, streamConfig, rssFile);
    if (rssFile) {
      await retry(
        'RSS backup',
        () => services.bucket.write(rssFile, `${itemInfo.bucketRssPath}.previous`, {
          acl: 'private',
          contentType: 'application/rss+xml; charset=utf-8'
        })
      );
    }
    await retry(
      'RSS upload',
      () => services.bucket.write(newRssFile, itemInfo.bucketRssPath, {
        contentType: 'application/rss+xml; charset=utf-8'
      })
    );

    console.log(`Finished: ${streamConfig.title}`);
    return itemInfo;
  } finally {
    if (itemInfo.tempFile) {
      try {
        await tools.deleteFile(itemInfo.tempFile);
      } catch (error) {
        if (error.code !== 'ENOENT') console.warn('Could not delete temporary audio', error);
      }
    }
  }
}

module.exports = getStream;
module.exports.retry = retry;

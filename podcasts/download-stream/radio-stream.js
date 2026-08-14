const bucket = require('./bucket');
const downloadStream = require('./download-stream-js');
const id3 = require('./id3');
const tools = require('./tools');
const updateRss = require('./update-rss');
const convertAudio = require('./convertAudio');

async function getStream(streamConfig) {
  console.log(`Starting: ${streamConfig.title}`);
  const times = tools.times(streamConfig.startTime, streamConfig.length, streamConfig.timezone);

  const itemInfo = {
    _times: times,
    tempFile: null,
    url: null,
    fileSize: null,
    startTime: times.startTimeText,
    endTime: times.endTimeText,
    rssTime: times.startTime.format('ddd, DD MMM YYYY HH:mm:ss zz'),
    length: streamConfig.length + (streamConfig.bufferSeconds * 2 / 60),
    bucketFilePath: tools.createPath(streamConfig, times.startTime.toISOString(), 'mp3'),
    bucketRssPath: tools.createPath(streamConfig, null, 'rss'),
    bucketHtmlPath: tools.createPath(streamConfig, null, 'html')
  };

  try {
    console.log('Downloading audio');
    itemInfo.tempFile = await downloadStream(streamConfig.stream, itemInfo.length);

    console.log('Converting audio');
    await convertAudio(itemInfo.tempFile, streamConfig.streamFormat, 'mp3');
    itemInfo.fileSize = await tools.getFileSize(itemInfo.tempFile);

    console.log('Writing ID3 metadata');
    const tags = await tools.createTags(streamConfig, itemInfo.fileSize, itemInfo);
    try {
      await id3.set(itemInfo.tempFile, tags);
    } catch (error) {
      console.warn('ID3 metadata failed; continuing without it', error);
    }

    console.log('Uploading audio');
    const uploaded = await bucket.write(itemInfo.tempFile, itemInfo.bucketFilePath);
    itemInfo.url = uploaded.url;

    console.log('Updating RSS');
    const rssFile = await bucket.read(itemInfo.bucketRssPath);
    const newRssFile = await updateRss(itemInfo, streamConfig, rssFile);
    await bucket.write(newRssFile, itemInfo.bucketRssPath);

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

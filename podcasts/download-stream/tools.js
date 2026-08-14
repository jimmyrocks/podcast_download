const fs = require('node:fs');
const moment = require('moment-timezone');

function min2Time(minutes) {
  return ('0' + Math.floor(minutes / 60).toString()).slice(-2) + ':' +
    ('0' + Math.floor(minutes % 60).toString()).slice(-2) + ':' +
    ('0' + Math.floor((minutes % 1) * 60).toString()).slice(-2);
}

function newTime(hour, minute, offsetInMinutes, timezone) {
  return moment.tz(timezone)
    .hour(Number(hour))
    .minute(Number(minute))
    .second(0)
    .millisecond(0)
    .add(offsetInMinutes, 'minutes');
}

function times(start, lengthInMinutes, timezone) {
  const [hour, minute] = start.split(':');
  const startTime = newTime(hour, minute, 0, timezone);
  const endTime = newTime(hour, minute, lengthInMinutes, timezone);
  return {
    startTime,
    endTime,
    startTimeGMT: startTime.clone().tz('GMT'),
    endTimeGMT: endTime.clone().tz('GMT'),
    startTimeText: startTime.toString()
  };
}

function getFileSize(filePath) {
  return new Promise((resolve, reject) => {
    fs.stat(filePath, (error, result) => {
      error ? reject(error) : resolve(result.size);
    });
  });
}

function deleteFile(filePath) {
  return new Promise((resolve, reject) => {
    fs.unlink(filePath, (error, result) => {
      error ? reject(error) : resolve(result);
    });
  });
}

async function createTags(streamConfig, fileSize, itemInfo) {
  return {
    title: `${streamConfig.title}: ${itemInfo.startTime}`,
    artist: streamConfig.host,
    length: streamConfig.length * 60000,
    genre: streamConfig.genre,
    year: itemInfo._times.startTime.year(),
    date: ('0' + (itemInfo._times.startTime.month() + 1).toString()).slice(-2) +
      ('0' + itemInfo._times.startTime.date().toString()).slice(-2),
    size: fileSize,
    internetRadioName: streamConfig.radioStation,
    image: streamConfig.image,
    comment: {
      language: 'eng',
      text: streamConfig.description
    },
    userDefinedText: Object.keys(streamConfig)
      .filter((key) => key !== 'image')
      .map((key) => ({ description: key, value: String(streamConfig[key]) }))
  };
}

function createPath(streamConfig, filename, extension) {
  const pathParts = ['podcasts', streamConfig.title, filename];
  if (!filename) pathParts.pop();
  return pathParts
    .map((value) => value.replace(/[^A-Za-z0-9]/g, '_'))
    .join('/') + '.' + extension;
}

module.exports = {
  getFileSize,
  deleteFile,
  createPath,
  createTags,
  min2Time,
  times
};

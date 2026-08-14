const fs = require('node:fs');
const moment = require('moment-timezone');

const daysOfWeek = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function secondsToTime(durationSeconds) {
  const seconds = Math.max(0, Math.round(durationSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  return [hours, minutes, remainder]
    .map((value) => value.toString().padStart(2, '0'))
    .join(':');
}

function min2Time(minutes) {
  return secondsToTime(minutes * 60);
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

function scheduledTimes(streamConfig, reference = moment.tz(streamConfig.timezone)) {
  const localReference = moment.isMoment(reference)
    ? reference.clone().tz(streamConfig.timezone)
    : moment.tz(reference, streamConfig.timezone);
  const expectedStartDay = localReference.clone().add(streamConfig.bufferSeconds, 'seconds');
  const [hour, minute] = streamConfig.startTime.split(':');
  const startTime = expectedStartDay
    .clone()
    .hour(Number(hour))
    .minute(Number(minute))
    .second(0)
    .millisecond(0);
  const endTime = startTime.clone().add(streamConfig.length, 'minutes');
  return {
    startTime,
    endTime,
    startTimeGMT: startTime.clone().tz('GMT'),
    endTimeGMT: endTime.clone().tz('GMT'),
    startTimeText: startTime.format('YYYY-MM-DD HH:mm:ss z')
  };
}

function mostRecentScheduledTimes(streamConfig, reference = moment.tz(streamConfig.timezone)) {
  const localReference = moment.isMoment(reference)
    ? reference.clone().tz(streamConfig.timezone)
    : moment.tz(reference, streamConfig.timezone);
  const configuredDay = daysOfWeek.indexOf(streamConfig.dayOfWeek.toLowerCase().slice(0, 3));
  if (configuredDay < 0) throw new Error(`Invalid dayOfWeek: ${streamConfig.dayOfWeek}`);
  const [hour, minute] = streamConfig.startTime.split(':');
  const startTime = localReference
    .clone()
    .day(configuredDay)
    .hour(Number(hour))
    .minute(Number(minute))
    .second(0)
    .millisecond(0);
  if (startTime.isAfter(localReference)) startTime.subtract(7, 'days');
  const endTime = startTime.clone().add(streamConfig.length, 'minutes');
  return {
    startTime,
    endTime,
    startTimeGMT: startTime.clone().tz('GMT'),
    endTimeGMT: endTime.clone().tz('GMT'),
    startTimeText: startTime.format('YYYY-MM-DD HH:mm:ss z')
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
  mostRecentScheduledTimes,
  scheduledTimes,
  secondsToTime,
  times
};

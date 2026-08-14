const test = require('node:test');
const assert = require('node:assert/strict');
const moment = require('moment-timezone');
const { cronExpression } = require('../createCronJob');
const tools = require('../tools');

test('starts one minute early on the configured day', () => {
  assert.equal(
    cronExpression('20:00', 'Sun', 'America/Los_Angeles', 60),
    '0 59 19 * * 0'
  );
});

test('moves the cron day backward when the buffer crosses midnight', () => {
  assert.equal(
    cronExpression('00:00', 'Sun', 'America/Los_Angeles', 60),
    '0 59 23 * * 6'
  );
});

test('anchors episode metadata to the next day when a buffer crosses midnight', () => {
  const scheduled = tools.scheduledTimes({
    startTime: '00:00',
    length: 120,
    bufferSeconds: 60,
    timezone: 'America/Los_Angeles'
  }, moment.tz('2026-08-15T23:59:00', 'America/Los_Angeles'));
  assert.equal(scheduled.startTime.format(), '2026-08-16T00:00:00-07:00');
  assert.equal(scheduled.endTime.format(), '2026-08-16T02:00:00-07:00');
});

test('maps a Wednesday encore back to the most recent Sunday episode', () => {
  const scheduled = tools.mostRecentScheduledTimes({
    startTime: '20:00',
    length: 120,
    dayOfWeek: 'Sun',
    timezone: 'America/Los_Angeles'
  }, moment.tz('2026-08-19T13:59:00', 'America/Los_Angeles'));
  assert.equal(scheduled.startTime.format(), '2026-08-16T20:00:00-07:00');
  assert.equal(scheduled.endTime.format(), '2026-08-16T22:00:00-07:00');
});

test('formats duration and stable storage paths', () => {
  assert.equal(tools.min2Time(90.5), '01:30:30');
  assert.equal(
    tools.createPath({ title: 'Ska Parade!' }, '2026-08-14T01:02:03.000Z', 'mp3'),
    'podcasts/Ska_Parade_/2026_08_14T01_02_03_000Z.mp3'
  );
});

test('uses calendar day-of-month in ID3 date metadata', async () => {
  const startTime = moment.tz('2026-08-14T20:00:00', 'America/Los_Angeles');
  const tags = await tools.createTags({
    title: 'Ska Parade',
    host: 'Host',
    length: 120,
    genre: 'ska',
    radioStation: 'Station',
    image: 'https://example.com/cover.jpg',
    description: 'Description'
  }, 1234, {
    startTime: startTime.toString(),
    _times: { startTime }
  });
  assert.equal(tags.date, '0814');
});

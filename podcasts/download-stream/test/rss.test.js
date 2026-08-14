const test = require('node:test');
const assert = require('node:assert/strict');
const convert = require('xml-js');
const updateRss = require('../update-rss');

const streamConfig = {
  title: 'Ska Parade',
  link: 'https://example.com/show',
  radioStation: 'Test Radio',
  host: 'Test Host',
  hostEmail: 'host@example.com',
  summary: 'Summary',
  description: 'Description',
  explicit: 'no',
  image: 'https://example.com/cover.jpg',
  genre: 'ska',
  length: 120
};

function itemInfo(number) {
  return {
    startTime: `Episode ${number}`,
    url: `https://cdn.example.com/${number}.mp3`,
    fileSize: 1234,
    rssTime: 'Fri, 14 Aug 2026 20:00:00 PDT'
  };
}

test('creates a valid RSS feed when no previous feed exists', async () => {
  const rss = await updateRss(itemInfo(1), streamConfig, null);
  const parsed = convert.xml2js(rss.toString(), { compact: true });
  assert.equal(parsed.rss.channel.item.enclosure._attributes.url, 'https://cdn.example.com/1.mp3');
});

test('preserves an existing item when appending a new episode', async () => {
  const first = await updateRss(itemInfo(1), streamConfig, null);
  const second = await updateRss(itemInfo(2), streamConfig, first);
  const parsed = convert.xml2js(second.toString(), { compact: true });
  assert.equal(parsed.rss.channel.item.length, 2);
  assert.equal(parsed.rss.channel.item[1].enclosure._attributes.url, 'https://cdn.example.com/2.mp3');
});

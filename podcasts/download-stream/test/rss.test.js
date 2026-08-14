const test = require('node:test');
const assert = require('node:assert/strict');
const convert = require('xml-js');
const updateRss = require('../update-rss');
const { normalizeRssDate } = require('../update-rss');

const streamConfig = {
  title: 'Ska Parade',
  link: 'https://example.com/show',
  radioStation: 'Test Radio',
  host: 'Test Host',
  summary: 'Summary',
  description: 'Description',
  explicit: 'true',
  image: 'https://example.com/cover.jpg',
  genre: 'ska',
  podcastCategory: 'Music',
  length: 120
};

function itemInfo(number) {
  return {
    title: `Ska Parade — August ${number}, 2026`,
    startTime: `2026-08-${String(number).padStart(2, '0')} 20:00:00 PDT`,
    url: `https://cdn.example.com/${number}.mp3`,
    guid: `https://cdn.example.com/${number}.mp3`,
    feedUrl: 'https://cdn.example.com/feed.rss',
    fileSize: 1234 + number,
    durationSeconds: 7320.1,
    rssTime: `Fri, ${String(number).padStart(2, '0')} Aug 2026 20:00:00 -0700`
  };
}

test('creates standards-oriented podcast metadata for a new feed', async () => {
  const rss = await updateRss(itemInfo(1), streamConfig, null);
  const xml = rss.toString();
  const parsed = convert.xml2js(xml, { compact: true });
  const channel = parsed.rss.channel;
  const item = channel.item;

  assert.equal(parsed.rss._attributes['xmlns:atom'], 'http://www.w3.org/2005/Atom');
  assert.equal(parsed.rss._attributes['xmlns:content'], 'http://purl.org/rss/1.0/modules/content/');
  assert.equal(channel['atom:link']._attributes.href, 'https://cdn.example.com/feed.rss');
  assert.equal(channel['itunes:category']._attributes.text, 'Music');
  assert.equal(channel['itunes:explicit']._text, 'true');
  assert.equal(channel['itunes:type']._text, 'episodic');
  assert.equal(item.description._text, 'Description');
  assert.equal(item.enclosure._attributes.length, '1235');
  assert.equal(item.enclosure._attributes.type, 'audio/mpeg');
  assert.equal(item['itunes:duration']._text, '02:02:00');
  assert.equal(item.guid._attributes.isPermaLink, 'true');
  assert.equal(item['itunes:explicit']._text, 'true');
  assert.equal(item['itunes:description'], undefined);
  assert.equal(item['itunes:link'], undefined);
  assert.match(xml, /\n<rss/);
});

test('preserves existing GUIDs and writes newest episodes first', async () => {
  const first = await updateRss(itemInfo(1), streamConfig, null);
  const second = await updateRss(itemInfo(2), streamConfig, first);
  const parsed = convert.xml2js(second.toString(), { compact: true });
  assert.equal(parsed.rss.channel.item.length, 2);
  assert.equal(parsed.rss.channel.item[0].enclosure._attributes.url, 'https://cdn.example.com/2.mp3');
  assert.equal(parsed.rss.channel.item[1].guid._text, 'https://cdn.example.com/1.mp3');
});

test('normalizes the malformed legacy date format without changing its instant', () => {
  assert.equal(
    normalizeRssDate('Wed, 20 Mar 17:59:01 EDT 2019'),
    'Wed, 20 Mar 2019 21:59:01 GMT'
  );
});

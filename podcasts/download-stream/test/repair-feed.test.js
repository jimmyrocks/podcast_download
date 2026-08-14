const test = require('node:test');
const assert = require('node:assert/strict');
const convert = require('xml-js');
const { applyRepair, auditFeed, candidateKeyFromDate } = require('../scripts/repair-feed');

function config() {
  return {
    title: 'Ska Parade',
    link: 'https://example.com/show',
    description: 'Description',
    summary: 'Summary',
    host: 'Host',
    language: 'en-US',
    explicit: 'true',
    image: 'https://cdn.example.com/cover.jpg',
    podcastCategory: 'Music',
    length: 120,
    minimumDurationRatio: 0.98
  };
}

function item(title, url, guid, length, date) {
  return {
    title: { _text: title },
    'itunes:description': { _text: 'Description' },
    'itunes:link': { _text: '' },
    enclosure: { _attributes: { url, length: String(length), type: 'audio/mpeg' } },
    pubDate: { _text: date },
    'itunes:duration': { _text: '02:00:00' },
    'itunes:explicit': { _text: 'yes' },
    guid: { _text: guid }
  };
}

function feedBuffer() {
  const prefix = 'https://cdn.example.com/';
  return Buffer.from(convert.json2xml({
    _declaration: { _attributes: { version: '1.0', encoding: 'UTF-8' } },
    rss: {
      _attributes: { version: '2.0', 'xmlns:itunes': 'http://www.itunes.com/dtds/podcast-1.0.dtd' },
      channel: {
        title: { _text: 'Old' },
        link: { _text: 'https://example.com' },
        description: { _text: 'Old' },
        item: [
          item('One', `${prefix}podcasts/Ska_Parade/a.mp3`, 'https://old.example/a.mp3', 1024, 'Wed, 20 Mar 17:59:01 EDT 2019'),
          item('Two', `${prefix}podcasts/Ska_Parade/a.mp3`, 'https://old.example/b.mp3', 1024, 'Sun, 01 Dec 22:59:01 EST 2019'),
          item('Broken', `${prefix}podcasts/Ska_Parade/c.mp3`, 'https://old.example/c.mp3', 1, 'Sun, 09 Aug 2026 20:00:00 PDT')
        ]
      }
    }
  }, { compact: true }));
}

function services(writes = []) {
  const metadata = {
    'podcasts/Ska_Parade/a.mp3': { ContentLength: 100_000_000, ContentType: 'application/octet-stream' },
    'podcasts/Ska_Parade/b.mp3': { ContentLength: 100_000_100, ContentType: 'application/octet-stream' },
    'podcasts/Ska_Parade/c.mp3': { ContentLength: 257_815, ContentType: 'application/octet-stream' }
  };
  return {
    bucket: {
      publicUrl: (key) => `https://cdn.example.com/${key}`,
      read: async () => feedBuffer(),
      head: async (key) => metadata[key] || null,
      setMetadata: async (key, options) => writes.push({ operation: 'metadata', key, options }),
      write: async (body, key, options) => writes.push({ operation: 'write', body, key, options })
    },
    http: {
      head: async () => ({ status: 200, headers: { 'content-type': 'image/jpeg' } })
    },
    runFfprobe: async (url) => url.endsWith('.jpg')
      ? { streams: [{ codec_type: 'video', width: 1400, height: 1400 }] }
      : {
          streams: [{ codec_type: 'audio', codec_name: 'mp3' }],
          format: { format_name: 'mp3', duration: '16.013' }
        }
  };
}

test('repairs metadata while preserving GUIDs and excludes truncated audio', async () => {
  const audit = await auditFeed(config(), services());
  const parsed = convert.xml2js(audit.repaired.toString(), { compact: true });
  const items = parsed.rss.channel.item;

  assert.equal(audit.report.totalEpisodes, 3);
  assert.equal(audit.report.retainedEpisodes, 2);
  assert.equal(audit.report.correctedDuplicateUrls, 1);
  assert.equal(audit.report.correctedEnclosureLengths, 2);
  assert.equal(audit.report.removedEpisodes[0].reason, 'truncated audio (16.0s)');
  assert.equal(items.length, 2);
  assert.equal(items[0].guid._text, 'https://old.example/b.mp3');
  assert.equal(items[0].enclosure._attributes.url, 'https://cdn.example.com/podcasts/Ska_Parade/b.mp3');
  assert.equal(items[1].pubDate._text, 'Wed, 20 Mar 2019 21:59:01 GMT');
  assert.equal(items[1].description._text, 'Description');
  assert.equal(items[1]['itunes:description'], undefined);
});

test('backs up before applying metadata and feed changes', async () => {
  const writes = [];
  const dependency = services(writes);
  const audit = await auditFeed(config(), dependency);
  const result = await applyRepair(audit, { ...dependency, allowEpisodeRemoval: true });

  assert.match(result.backupKey, /\.rss\.backups\/[0-9]{14}\.rss$/);
  assert.equal(writes[0].operation, 'write');
  assert.match(writes[0].key, /\.backups\//);
  assert.equal(writes.filter((entry) => entry.operation === 'metadata').length, 2);
  assert.equal(writes.at(-1).key, 'podcasts/Ska_Parade.rss');
});

test('refuses an ambiguous destructive feed cleanup without an explicit flag', async () => {
  const dependency = services();
  const audit = await auditFeed(config(), dependency);
  await assert.rejects(() => applyRepair(audit, dependency), /--remove-broken-episodes/);
});

test('derives modern storage keys from normalized publication dates', () => {
  assert.equal(
    candidateKeyFromDate({ pubDate: { _text: 'Mon, 03 Feb 2020 04:00:00 GMT' } }, config()),
    'podcasts/Ska_Parade/2020_02_03T04_00_00_000Z.mp3'
  );
});

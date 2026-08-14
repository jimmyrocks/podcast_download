const convert = require('xml-js');
const { normalizeExplicit } = require('./config');
const tools = require('./tools');

const LEGACY_ZONES = Object.freeze({
  EDT: '-0400',
  EST: '-0500',
  CDT: '-0500',
  CST: '-0600',
  MDT: '-0600',
  MST: '-0700',
  PDT: '-0700',
  PST: '-0800',
  GMT: '+0000',
  UTC: '+0000'
});

function normalizeRssDate(value) {
  if (typeof value !== 'string' || value.trim() === '') return value;
  let candidate = value.trim();
  const legacy = candidate.match(
    /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), (\d{1,2}) ([A-Z][a-z]{2}) (\d{2}:\d{2}:\d{2}) ([A-Z]{3}) (\d{4})$/
  );
  if (legacy) {
    const [, day, date, month, time, zone, year] = legacy;
    candidate = `${day}, ${date} ${month} ${year} ${time} ${LEGACY_ZONES[zone] || zone}`;
  }
  const parsed = new Date(candidate);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toUTCString();
}

function nodeText(node) {
  return node?._text ?? '';
}

function normalizeExistingItem(source) {
  const item = structuredClone(source);
  if (!item.description && item['itunes:description']) {
    item.description = item['itunes:description'];
  }
  delete item['itunes:description'];
  delete item['itunes:link'];
  if (item.link && nodeText(item.link).trim() === '') delete item.link;
  if (item['itunes:explicit']) {
    item['itunes:explicit']._text = normalizeExplicit(nodeText(item['itunes:explicit']));
  }
  if (item.pubDate) item.pubDate._text = normalizeRssDate(nodeText(item.pubDate));
  return item;
}

function sortItems(items) {
  return items.sort((left, right) => {
    const leftDate = Date.parse(nodeText(left.pubDate));
    const rightDate = Date.parse(nodeText(right.pubDate));
    if (Number.isNaN(leftDate) && Number.isNaN(rightDate)) return 0;
    if (Number.isNaN(leftDate)) return 1;
    if (Number.isNaN(rightDate)) return -1;
    return rightDate - leftDate;
  });
}

function createRss(streamConfig, items, feedUrl, lastBuildDate = new Date().toUTCString()) {
  const channel = {
    title: { _text: streamConfig.title },
    link: { _text: streamConfig.link },
    description: { _text: streamConfig.description },
    language: { _text: streamConfig.language || 'en-US' },
    generator: { _text: 'podcast-download' },
    lastBuildDate: { _text: lastBuildDate },
    ...(feedUrl ? {
      'atom:link': {
        _attributes: {
          href: feedUrl,
          rel: 'self',
          type: 'application/rss+xml'
        }
      }
    } : {}),
    image: {
      url: { _text: streamConfig.image },
      title: { _text: streamConfig.title },
      link: { _text: streamConfig.link }
    },
    'itunes:author': { _text: streamConfig.host },
    'itunes:summary': { _text: streamConfig.summary },
    'itunes:explicit': { _text: normalizeExplicit(streamConfig.explicit) },
    'itunes:type': { _text: 'episodic' },
    'itunes:image': { _attributes: { href: streamConfig.image } },
    'itunes:category': { _attributes: { text: streamConfig.podcastCategory || 'Music' } },
    item: items
  };

  return {
    _declaration: { _attributes: { version: '1.0', encoding: 'UTF-8' } },
    rss: {
      _attributes: {
        version: '2.0',
        'xmlns:atom': 'http://www.w3.org/2005/Atom',
        'xmlns:content': 'http://purl.org/rss/1.0/modules/content/',
        'xmlns:itunes': 'http://www.itunes.com/dtds/podcast-1.0.dtd'
      },
      channel
    }
  };
}

function createItem(itemInfo, streamConfig) {
  return {
    title: { _text: itemInfo.title || `${streamConfig.title} — ${itemInfo.startTime}` },
    description: { _text: streamConfig.description },
    'itunes:summary': { _text: streamConfig.summary },
    enclosure: {
      _attributes: {
        url: itemInfo.url,
        type: 'audio/mpeg',
        length: String(itemInfo.fileSize)
      }
    },
    pubDate: { _text: normalizeRssDate(itemInfo.rssTime) },
    'itunes:author': { _text: streamConfig.host },
    'itunes:duration': { _text: tools.secondsToTime(itemInfo.durationSeconds) },
    'itunes:episodeType': { _text: 'full' },
    'itunes:explicit': { _text: normalizeExplicit(streamConfig.explicit) },
    guid: {
      _attributes: { isPermaLink: 'true' },
      _text: itemInfo.guid || itemInfo.url
    }
  };
}

function originalItems(original) {
  if (!original) return [];
  const parsed = convert.xml2js(original.toString(), { compact: true });
  const items = parsed?.rss?.channel?.item;
  return (Array.isArray(items) ? items : (items ? [items] : []))
    .filter(Boolean)
    .map(normalizeExistingItem);
}

function identity(item) {
  return nodeText(item.guid) || item.enclosure?._attributes?.url || '';
}

function updateRss(itemInfo, streamConfig, original) {
  const item = createItem(itemInfo, streamConfig);
  const newIdentity = identity(item);
  const items = originalItems(original).filter((existing) => identity(existing) !== newIdentity);
  items.push(item);
  sortItems(items);

  const result = convert.json2xml(
    createRss(streamConfig, items, itemInfo.feedUrl, new Date().toUTCString()),
    { compact: true, spaces: 2 }
  );
  return Buffer.from(`${result}\n`, 'utf8');
}

module.exports = updateRss;
module.exports.createItem = createItem;
module.exports.createRss = createRss;
module.exports.normalizeExistingItem = normalizeExistingItem;
module.exports.normalizeRssDate = normalizeRssDate;
module.exports.originalItems = originalItems;
module.exports.sortItems = sortItems;

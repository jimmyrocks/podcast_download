const axios = require('axios');
const convert = require('xml-js');
const bucket = require('../bucket');
const { enabledStreamConfigs, loadStreamConfigs } = require('../config');
const { parseProbe, runFfprobe } = require('../probe-audio');
const tools = require('../tools');
const {
  createRss,
  normalizeExistingItem,
  sortItems
} = require('../update-rss');

function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

async function mapLimit(values, limit, mapper) {
  const results = new Array(values.length);
  let nextIndex = 0;
  async function worker() {
    while (nextIndex < values.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await mapper(values[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, values.length) }, worker));
  return results;
}

function nodeText(node) {
  return node?._text ?? '';
}

function keyFromPublicUrl(url, publicPrefix) {
  if (!url.startsWith(publicPrefix)) return null;
  return decodeURIComponent(url.slice(publicPrefix.length));
}

function candidateKeyFromGuid(guid, currentKey) {
  if (!guid || !currentKey) return null;
  try {
    const filename = new URL(guid).pathname.split('/').filter(Boolean).at(-1);
    if (!filename) return null;
    return `${currentKey.split('/').slice(0, -1).join('/')}/${filename}`;
  } catch {
    return null;
  }
}

function candidateKeyFromDate(item, streamConfig) {
  const date = new Date(nodeText(item.pubDate));
  if (Number.isNaN(date.getTime())) return null;
  return tools.createPath(streamConfig, date.toISOString(), 'mp3');
}

async function inspectArtwork(url, dependencies) {
  try {
    const response = await dependencies.http.head(url, { timeout: 30_000, maxRedirects: 5 });
    const probe = await dependencies.runFfprobe(url);
    const image = probe.streams?.find((stream) => stream.codec_type === 'video');
    const validDimensions = image && image.width === image.height && image.width >= 1400 && image.width <= 3000;
    return {
      contentType: response.headers['content-type'] || '',
      height: image?.height || null,
      ok: response.status === 200 && response.headers['content-type']?.startsWith('image/') && validDimensions,
      status: response.status,
      width: image?.width || null
    };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

async function auditFeed(streamConfig, dependencies = {}) {
  const services = {
    bucket: dependencies.bucket || bucket,
    http: dependencies.http || axios,
    runFfprobe: dependencies.runFfprobe || runFfprobe
  };
  const rssKey = tools.createPath(streamConfig, null, 'rss');
  const feedUrl = services.bucket.publicUrl(rssKey);
  const publicPrefix = services.bucket.publicUrl('');
  const original = await services.bucket.read(rssKey);
  if (!original) throw new Error(`Feed does not exist: ${rssKey}`);

  const parsed = convert.xml2js(original.toString(), { compact: true });
  const rawItems = parsed?.rss?.channel?.item;
  const items = (Array.isArray(rawItems) ? rawItems : (rawItems ? [rawItems] : []))
    .filter(Boolean)
    .map(normalizeExistingItem);

  const rows = await mapLimit(items, 8, async (item, index) => {
    const url = item.enclosure?._attributes?.url || '';
    const key = keyFromPublicUrl(url, publicPrefix);
    const metadata = key ? await services.bucket.head(key) : null;
    return {
      index,
      item,
      url,
      key,
      guid: nodeText(item.guid),
      title: nodeText(item.title),
      declaredLength: Number(item.enclosure?._attributes?.length),
      actualLength: Number(metadata?.ContentLength),
      contentType: metadata?.ContentType || '',
      metadata,
      repairs: [],
      removalReason: null,
      probe: null
    };
  });

  for (const row of rows.filter((candidate) => !candidate.metadata)) {
    const candidates = [
      candidateKeyFromGuid(row.guid, row.key),
      candidateKeyFromDate(row.item, streamConfig)
    ].filter((candidate, index, all) => candidate && candidate !== row.key && all.indexOf(candidate) === index);
    for (const candidateKey of candidates) {
      const candidateMetadata = await services.bucket.head(candidateKey);
      if (!candidateMetadata || !(Number(candidateMetadata.ContentLength) > 0)) continue;
      row.key = candidateKey;
      row.url = services.bucket.publicUrl(candidateKey);
      row.item.enclosure._attributes.url = row.url;
      row.actualLength = Number(candidateMetadata.ContentLength);
      row.contentType = candidateMetadata.ContentType || '';
      row.metadata = candidateMetadata;
      row.repairs.push('missing enclosure URL recovered');
      break;
    }
  }

  const seenUrls = new Set();
  for (const row of rows) {
    if (!seenUrls.has(row.url)) {
      seenUrls.add(row.url);
      continue;
    }

    const candidateKey = candidateKeyFromGuid(row.guid, row.key);
    const candidateMetadata = candidateKey && candidateKey !== row.key
      ? await services.bucket.head(candidateKey)
      : null;
    if (candidateMetadata && Number(candidateMetadata.ContentLength) > 0) {
      row.key = candidateKey;
      row.url = services.bucket.publicUrl(candidateKey);
      row.item.enclosure._attributes.url = row.url;
      row.actualLength = Number(candidateMetadata.ContentLength);
      row.contentType = candidateMetadata.ContentType || '';
      row.metadata = candidateMetadata;
      row.repairs.push('duplicate enclosure URL corrected from GUID');
      seenUrls.add(row.url);
    } else {
      row.removalReason = 'duplicate enclosure URL';
    }
  }

  const typicalLength = median(rows.map((row) => row.actualLength).filter((length) => length > 0));
  const probeThreshold = typicalLength * 0.98;
  const probeRows = rows.filter((row) =>
    !row.removalReason && row.actualLength > 0 && row.actualLength < probeThreshold
  );

  await mapLimit(probeRows, 2, async (row) => {
    try {
      row.probe = parseProbe(await services.runFfprobe(row.url), row.actualLength);
    } catch (error) {
      row.removalReason = `unreadable audio: ${error.message}`;
    }
  });

  const archiveMinimumDurationRatio = dependencies.archiveMinimumDurationRatio ?? streamConfig.minimumDurationRatio;
  if (!Number.isFinite(archiveMinimumDurationRatio) ||
      archiveMinimumDurationRatio <= 0 || archiveMinimumDurationRatio > 1) {
    throw new Error('archiveMinimumDurationRatio must be greater than 0 and no more than 1');
  }
  const minimumDuration = streamConfig.length * 60 * archiveMinimumDurationRatio;
  for (const row of rows) {
    if (!row.key) row.removalReason ||= 'enclosure is outside the configured storage bucket';
    if (!row.metadata) row.removalReason ||= 'enclosure object is missing';
    if (!(row.actualLength > 0)) row.removalReason ||= 'enclosure object is empty';
    if (row.probe && row.probe.durationSeconds < minimumDuration) {
      row.removalReason = `truncated audio (${row.probe.durationSeconds.toFixed(1)}s)`;
    }
    if (row.removalReason) continue;

    if (row.declaredLength !== row.actualLength) {
      row.item.enclosure._attributes.length = String(row.actualLength);
      row.repairs.push('enclosure length corrected');
    }
    if (row.probe) {
      row.item['itunes:duration'] = { _text: tools.secondsToTime(row.probe.durationSeconds) };
      row.repairs.push('duration corrected from ffprobe');
    }
  }

  const retainedRows = rows.filter((row) => !row.removalReason);
  const retainedItems = sortItems(retainedRows.map((row) => row.item));
  const rebuilt = convert.json2xml(
    createRss(streamConfig, retainedItems, feedUrl, new Date().toUTCString()),
    { compact: true, spaces: 2 }
  );
  const repaired = Buffer.from(`${rebuilt}\n`, 'utf8');
  const artwork = await inspectArtwork(streamConfig.image, services);

  return {
    original,
    repaired,
    rssKey,
    feedUrl,
    artwork,
    rows,
    retainedRows,
    report: {
      artwork,
      archiveMinimumDurationRatio,
      bytesBefore: original.length,
      bytesAfter: repaired.length,
      correctedEnclosureLengths: rows.filter((row) => row.repairs.includes('enclosure length corrected')).length,
      correctedDuplicateUrls: rows.filter((row) => row.repairs.includes('duplicate enclosure URL corrected from GUID')).length,
      recoveredMissingUrls: rows.filter((row) => row.repairs.includes('missing enclosure URL recovered')).length,
      incorrectMediaTypes: retainedRows.filter((row) => row.contentType !== 'audio/mpeg').length,
      probedOutliers: probeRows.length,
      removedEpisodes: rows.filter((row) => row.removalReason).map((row) => ({
        date: nodeText(row.item.pubDate),
        reason: row.removalReason,
        title: row.title,
        url: row.url
      })),
      retainedEpisodes: retainedRows.length,
      totalEpisodes: rows.length,
      typicalEnclosureLength: typicalLength
    }
  };
}

async function applyRepair(audit, dependencies = {}) {
  if (!audit.artwork.ok) {
    throw new Error('Refusing to publish: podcast artwork is missing or outside Apple dimensions');
  }
  if (audit.report.removedEpisodes.length > 0 && dependencies.allowEpisodeRemoval !== true) {
    throw new Error(
      `Refusing to remove ${audit.report.removedEpisodes.length} feed entries without --remove-broken-episodes`
    );
  }
  const storage = dependencies.bucket || bucket;
  const timestamp = new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14);
  const backupKey = `${audit.rssKey}.backups/${timestamp}.rss`;
  await storage.write(audit.original, backupKey, {
    acl: 'private',
    contentType: 'application/rss+xml; charset=utf-8'
  });

  const metadataRows = audit.retainedRows.filter((row) => row.contentType !== 'audio/mpeg');
  await mapLimit(metadataRows, 2, (row) => storage.setMetadata(row.key, {
    contentDisposition: `inline; filename="${row.key.split('/').at(-1)}"`,
    contentType: 'audio/mpeg'
  }));
  await storage.write(audit.repaired, audit.rssKey, {
    contentType: 'application/rss+xml; charset=utf-8'
  });
  return { backupKey, repairedMediaTypes: metadataRows.length };
}

async function main() {
  const apply = process.argv.includes('--apply');
  const allowEpisodeRemoval = process.argv.includes('--remove-broken-episodes');
  const ratioArgument = process.argv.find((argument) => argument.startsWith('--archive-minimum-ratio='));
  const archiveMinimumDurationRatio = ratioArgument
    ? Number(ratioArgument.split('=').at(-1))
    : undefined;
  const configs = enabledStreamConfigs(loadStreamConfigs());
  for (const streamConfig of configs) {
    const audit = await auditFeed(streamConfig, { archiveMinimumDurationRatio });
    console.log(JSON.stringify({ show: streamConfig.title, mode: apply ? 'apply' : 'dry-run', ...audit.report }, null, 2));
    if (apply) {
      if (audit.report.removedEpisodes.length > 0 && !ratioArgument) {
        throw new Error(
          'Refusing to remove historical feed entries without an explicit --archive-minimum-ratio'
        );
      }
      console.log(JSON.stringify(await applyRepair(audit, { allowEpisodeRemoval }), null, 2));
    }
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = {
  applyRepair,
  auditFeed,
  candidateKeyFromGuid,
  candidateKeyFromDate,
  keyFromPublicUrl,
  mapLimit,
  median
};

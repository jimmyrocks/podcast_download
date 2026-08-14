const axios = require('axios');
const fsPromises = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');

const DEFAULTS = Object.freeze({
  connectTimeoutMs: 30_000,
  maxReconnectGapMs: 120_000,
  reconnectDelayMs: 1_000,
  stallTimeoutMs: 30_000
});

function positiveNumber(value, fallback, name) {
  const selected = value === undefined ? fallback : value;
  if (!Number.isFinite(selected) || selected <= 0) {
    throw new Error(`${name} must be a positive number`);
  }
  return selected;
}

function captureSettings(lengthInMin, options) {
  return {
    targetDurationMs: positiveNumber(lengthInMin, null, 'lengthInMin') * 60_000,
    connectTimeoutMs: positiveNumber(options.connectTimeoutMs, DEFAULTS.connectTimeoutMs, 'connectTimeoutMs'),
    maxReconnectGapMs: positiveNumber(options.maxReconnectGapMs, DEFAULTS.maxReconnectGapMs, 'maxReconnectGapMs'),
    reconnectDelayMs: positiveNumber(options.reconnectDelayMs, DEFAULTS.reconnectDelayMs, 'reconnectDelayMs'),
    stallTimeoutMs: positiveNumber(options.stallTimeoutMs, DEFAULTS.stallTimeoutMs, 'stallTimeoutMs')
  };
}

async function download(streamUrl, lengthInMin, options = {}) {
  const tempFile = path.join(os.tmpdir(), `podcast-download-${randomUUID()}`);

  try {
    return await streamFile(streamUrl, tempFile, lengthInMin, options);
  } catch (error) {
    await fsPromises.rm(tempFile, { force: true });
    throw error;
  }
}

/**
 * Capture until a wall-clock deadline, reconnecting when a live HTTP stream
 * ends early. MP3 and ADTS AAC streams can safely be concatenated before the
 * later ffmpeg normalization pass.
 */
async function streamFile(streamUrl, tempFile, lengthInMin, options = {}) {
  const settings = captureSettings(lengthInMin, options);
  const request = options.request || axios;
  const log = options.log || console;
  const startedAt = Date.now();
  const deadline = startedAt + settings.targetDurationMs;
  let bytesWritten = 0;
  let connections = 0;
  let reconnects = 0;
  let lastByteAt = startedAt;

  const file = await fsPromises.open(tempFile, 'w', 0o600);
  try {
    while (Date.now() < deadline) {
      if (connections > 0) reconnects += 1;
      connections += 1;
      const remainingMs = deadline - Date.now();
      const controller = new AbortController();
      let deadlineReached = false;
      let stalled = false;
      let stallTimer;
      const deadlineTimer = setTimeout(() => {
        deadlineReached = true;
        controller.abort();
      }, remainingMs);

      const armStallTimer = () => {
        clearTimeout(stallTimer);
        stallTimer = setTimeout(() => {
          stalled = true;
          controller.abort();
        }, Math.min(settings.stallTimeoutMs, Math.max(1, deadline - Date.now())));
      };

      try {
        armStallTimer();
        const response = await request({
          method: 'get',
          url: streamUrl,
          responseType: 'stream',
          timeout: settings.connectTimeoutMs,
          maxRedirects: 5,
          signal: controller.signal
        });

        for await (const chunk of response.data) {
          if (Date.now() >= deadline) {
            deadlineReached = true;
            controller.abort();
            break;
          }
          await file.write(chunk);
          bytesWritten += chunk.length;
          lastByteAt = Date.now();
          armStallTimer();
        }
      } catch (error) {
        if (!deadlineReached && Date.now() < deadline) {
          const reason = stalled ? 'stream stalled' : error.message;
          log.warn?.(`Stream connection ended early (${reason}); reconnecting`);
        }
      } finally {
        clearTimeout(deadlineTimer);
        clearTimeout(stallTimer);
        controller.abort();
      }

      if (deadlineReached || Date.now() >= deadline) break;
      if (Date.now() - lastByteAt >= settings.maxReconnectGapMs) {
        throw new Error(`Stream was unavailable for ${settings.maxReconnectGapMs}ms`);
      }

      await delay(Math.min(settings.reconnectDelayMs, Math.max(1, deadline - Date.now())));
    }

    await file.sync();
  } finally {
    await file.close();
  }

  if (bytesWritten === 0) throw new Error('Stream capture produced an empty file');

  return {
    path: tempFile,
    bytesWritten,
    connections,
    reconnects,
    startedAt: new Date(startedAt).toISOString(),
    endedAt: new Date().toISOString(),
    targetDurationSeconds: settings.targetDurationMs / 1000
  };
}

module.exports = download;
module.exports.DEFAULTS = DEFAULTS;
module.exports.streamFile = streamFile;

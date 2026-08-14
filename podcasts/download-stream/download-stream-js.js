const axios = require('axios');
const fs = require('node:fs');
const fsPromises = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

async function download(streamUrl, lengthInMin) {
  const tempFile = path.join(os.tmpdir(), `podcast-download-${randomUUID()}`);

  try {
    return await streamFile(streamUrl, tempFile, lengthInMin);
  } catch (error) {
    await fsPromises.rm(tempFile, { force: true });
    throw error;
  }
}

async function streamFile(streamUrl, tempFile, lengthInMin) {
  if (!Number.isFinite(lengthInMin) || lengthInMin <= 0) {
    throw new Error('lengthInMin must be a positive number');
  }

  const response = await axios({
    method: 'get',
    url: streamUrl,
    responseType: 'stream',
    timeout: 30000,
    maxRedirects: 5
  });

  return new Promise((resolve, reject) => {
    const writer = fs.createWriteStream(tempFile);
    let settled = false;
    const timer = setTimeout(() => {
      response.data.unpipe(writer);
      response.data.destroy();
      writer.end();
    }, lengthInMin * 60 * 1000);

    const cleanup = () => clearTimeout(timer);
    const fail = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      response.data.destroy();
      writer.destroy();
      reject(error);
    };

    response.data.once('error', fail);
    writer.once('error', fail);
    writer.once('finish', () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(tempFile);
    });
    response.data.pipe(writer);
  });
}

module.exports = download;
module.exports.streamFile = streamFile;

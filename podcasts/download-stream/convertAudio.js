const fs = require('node:fs/promises');
const { spawn } = require('node:child_process');

function runFfmpeg(arguments_) {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', arguments_, {
      stdio: ['ignore', 'ignore', 'pipe']
    });
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      if (stderr.length < 65536) stderr += chunk;
    });
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`ffmpeg failed (code=${code}, signal=${signal || 'none'}): ${stderr.trim()}`));
      }
    });
  });
}

async function convert(filePath, inputFormat, outputFormat = 'mp3') {
  if (!inputFormat || inputFormat === outputFormat) return filePath;

  const inputFile = `${filePath}.${inputFormat}`;
  const outputFile = `${filePath}.${outputFormat}`;
  await fs.rename(filePath, inputFile);

  try {
    await runFfmpeg([
      '-nostdin',
      '-hide_banner',
      '-loglevel', 'error',
      '-y',
      '-i', inputFile,
      '-f', outputFormat,
      '-b:a', '128k',
      '-ac', '2',
      '-codec:a', 'libmp3lame',
      outputFile
    ]);
    await fs.rm(inputFile, { force: true });
    await fs.rename(outputFile, filePath);
    return filePath;
  } catch (error) {
    await fs.rm(outputFile, { force: true });
    try {
      await fs.rename(inputFile, filePath);
    } catch (restoreError) {
      error.cause = restoreError;
    }
    throw error;
  }
}

module.exports = convert;
module.exports.runFfmpeg = runFfmpeg;

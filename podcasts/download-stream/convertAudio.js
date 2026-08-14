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

function nonNegativeNumber(value, fallback, name) {
  const selected = value === undefined ? fallback : value;
  if (!Number.isFinite(selected) || selected < 0) {
    throw new Error(`${name} must be a non-negative number`);
  }
  return selected;
}

async function convert(filePath, inputFormat, outputFormat = 'mp3', options = {}) {
  if (!inputFormat) throw new Error('inputFormat is required');

  const trimStartSeconds = nonNegativeNumber(options.trimStartSeconds, 0, 'trimStartSeconds');
  const durationSeconds = options.durationSeconds;
  if (durationSeconds !== undefined && (!Number.isFinite(durationSeconds) || durationSeconds <= 0)) {
    throw new Error('durationSeconds must be a positive number');
  }

  const inputFile = `${filePath}.input.${inputFormat}`;
  const outputFile = `${filePath}.output.${outputFormat}`;
  await fs.rename(filePath, inputFile);

  try {
    const arguments_ = [
      '-nostdin',
      '-hide_banner',
      '-loglevel', 'error',
      '-y',
      '-i', inputFile,
      ...(trimStartSeconds > 0 ? ['-ss', String(trimStartSeconds)] : []),
      ...(durationSeconds !== undefined ? ['-t', String(durationSeconds)] : []),
      '-map_metadata', '-1',
      '-vn',
      '-f', outputFormat,
      '-b:a', '128k',
      '-ac', '2',
      '-codec:a', 'libmp3lame',
      outputFile
    ];
    await (options.run || runFfmpeg)(arguments_);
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

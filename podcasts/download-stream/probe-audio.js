const fs = require('node:fs/promises');
const { spawn } = require('node:child_process');

function runFfprobe(filePath) {
  return new Promise((resolve, reject) => {
    const child = spawn('ffprobe', [
      '-v', 'error',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      filePath
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      if (stdout.length < 1_000_000) stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      if (stderr.length < 65_536) stderr += chunk;
    });
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (code !== 0) {
        reject(new Error(`ffprobe failed (code=${code}, signal=${signal || 'none'}): ${stderr.trim()}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (error) {
        reject(new Error(`ffprobe returned invalid JSON: ${error.message}`));
      }
    });
  });
}

function parseProbe(data, fileSize) {
  const audio = data.streams?.find((stream) => stream.codec_type === 'audio');
  const duration = Number(data.format?.duration || audio?.duration);
  if (!audio) throw new Error('Recording does not contain an audio stream');
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error('Recording has no valid audio duration');
  }
  if (!Number.isFinite(fileSize) || fileSize <= 0) {
    throw new Error('Recording file is empty');
  }

  return {
    codec: audio.codec_name,
    durationSeconds: duration,
    fileSize,
    format: data.format?.format_name || '',
    bitRate: Number(data.format?.bit_rate || audio.bit_rate) || null,
    sampleRate: Number(audio.sample_rate) || null,
    channels: Number(audio.channels) || null
  };
}

function validateProbe(probe, streamConfig) {
  const expectedSeconds = streamConfig.length * 60;
  const minimumRatio = streamConfig.minimumDurationRatio ?? 0.98;
  const minimumSeconds = expectedSeconds * minimumRatio;

  if (!probe.format.split(',').includes('mp3') && probe.codec !== 'mp3') {
    throw new Error(`Recording is not MP3 audio (format=${probe.format}, codec=${probe.codec})`);
  }
  if (probe.durationSeconds < minimumSeconds) {
    throw new Error(
      `Recording is truncated: ${probe.durationSeconds.toFixed(1)}s; ` +
      `expected at least ${minimumSeconds.toFixed(1)}s`
    );
  }
  return probe;
}

async function probeAudio(filePath, options = {}) {
  const stat = await fs.stat(filePath);
  const run = options.run || runFfprobe;
  return parseProbe(await run(filePath), stat.size);
}

module.exports = probeAudio;
module.exports.parseProbe = parseProbe;
module.exports.runFfprobe = runFfprobe;
module.exports.validateProbe = validateProbe;

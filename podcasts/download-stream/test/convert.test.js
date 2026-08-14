const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const convertAudio = require('../convertAudio');

test('normalizes audio while trimming capture guard buffers to the show duration', async (t) => {
  const file = path.join(os.tmpdir(), `podcast-convert-test-${process.pid}-${Math.random()}`);
  await fs.writeFile(file, 'source');
  t.after(() => fs.rm(file, { force: true }));

  let arguments_;
  await convertAudio(file, 'mp3', 'mp3', {
    trimStartSeconds: 60,
    durationSeconds: 7200,
    run: async (received) => {
      arguments_ = received;
      await fs.writeFile(received.at(-1), 'normalized');
    }
  });

  assert.deepEqual(arguments_.slice(arguments_.indexOf('-ss'), arguments_.indexOf('-ss') + 4), [
    '-ss', '60', '-t', '7200'
  ]);
  assert.equal(await fs.readFile(file, 'utf8'), 'normalized');
});

test('rejects invalid trim settings before moving the source file', async (t) => {
  const file = path.join(os.tmpdir(), `podcast-convert-test-${process.pid}-${Math.random()}`);
  await fs.writeFile(file, 'source');
  t.after(() => fs.rm(file, { force: true }));

  await assert.rejects(
    () => convertAudio(file, 'mp3', 'mp3', { trimStartSeconds: -1 }),
    /trimStartSeconds/
  );
  assert.equal(await fs.readFile(file, 'utf8'), 'source');
});

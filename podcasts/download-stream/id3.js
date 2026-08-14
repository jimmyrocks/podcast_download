const NodeID3 = require('node-id3');

async function read(filePath) {
  return NodeID3.read(filePath);
}

async function write(filePath, tags) {
  return new Promise((resolve, reject) => {
    NodeID3.write(tags, filePath, (error, buffer) => {
      error ? reject(error) : resolve(buffer);
    });
  });
}

module.exports = {
  get: read,
  set: write
};

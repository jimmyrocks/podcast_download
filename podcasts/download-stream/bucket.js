const {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client
} = require('@aws-sdk/client-s3');
const fs = require('node:fs');
const fsPromises = require('node:fs/promises');

let client;

function settings() {
  const values = {
    endpoint: process.env.SPACES_ENDPOINT,
    bucket: process.env.SPACES_BUCKET,
    accessKeyId: process.env.SPACES_ACCESS,
    secretAccessKey: process.env.SPACES_KEY
  };
  for (const [key, value] of Object.entries(values)) {
    if (!value) throw new Error(`Missing storage setting: ${key}`);
  }
  return {
    ...values,
    region: process.env.SPACES_REGION || 'us-east-1'
  };
}

function endpointUrl(endpoint) {
  return /^https?:\/\//.test(endpoint) ? endpoint : `https://${endpoint}`;
}

function getClient() {
  if (!client) {
    const config = settings();
    client = new S3Client({
      endpoint: endpointUrl(config.endpoint),
      region: config.region,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey
      }
    });
  }
  return client;
}

async function read(key) {
  const config = settings();
  try {
    const data = await getClient().send(new GetObjectCommand({ Bucket: config.bucket, Key: key }));
    return Buffer.from(await data.Body.transformToByteArray());
  } catch (error) {
    if (error.name === 'NoSuchKey' || error.name === 'NotFound' || error.$metadata?.httpStatusCode === 404) {
      return null;
    }
    throw error;
  }
}

async function write(filePathOrBuffer, key) {
  const config = settings();
  const isFile = typeof filePathOrBuffer === 'string';
  const body = isFile ? fs.createReadStream(filePathOrBuffer) : filePathOrBuffer;
  const contentLength = isFile
    ? (await fsPromises.stat(filePathOrBuffer)).size
    : filePathOrBuffer.length;
  const data = await getClient().send(new PutObjectCommand({
    Body: body,
    Bucket: config.bucket,
    Key: key,
    ACL: 'public-read',
    ContentLength: contentLength
  }));
  const endpoint = config.endpoint.replace(/^https?:\/\//, '').replace(/\/$/, '');
  return { ...data, url: `https://${config.bucket}.${endpoint}/${key}` };
}

async function remove(key) {
  const config = settings();
  await getClient().send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }));
}

async function checkReadAccess() {
  const config = settings();
  const data = await getClient().send(new ListObjectsV2Command({
    Bucket: config.bucket,
    MaxKeys: 1
  }));
  return data.KeyCount || 0;
}

module.exports = {
  checkReadAccess,
  read,
  remove,
  write
};

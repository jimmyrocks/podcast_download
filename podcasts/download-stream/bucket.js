const {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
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

function contentTypeForKey(key) {
  if (key.endsWith('.mp3')) return 'audio/mpeg';
  if (key.endsWith('.rss') || key.endsWith('.xml')) return 'application/rss+xml; charset=utf-8';
  if (key.endsWith('.html')) return 'text/html; charset=utf-8';
  if (key.endsWith('.jpg') || key.endsWith('.jpeg')) return 'image/jpeg';
  if (key.endsWith('.png')) return 'image/png';
  return 'application/octet-stream';
}

function publicUrl(key) {
  const config = settings();
  const endpoint = config.endpoint.replace(/^https?:\/\//, '').replace(/\/$/, '');
  return `https://${config.bucket}.${endpoint}/${key}`;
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

async function write(filePathOrBuffer, key, options = {}) {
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
    ACL: options.acl || 'public-read',
    CacheControl: options.cacheControl || (key.endsWith('.mp3')
      ? 'public, max-age=31536000, immutable'
      : 'no-cache'),
    ContentDisposition: options.contentDisposition,
    ContentLength: contentLength,
    ContentType: options.contentType || contentTypeForKey(key)
  }));
  return { ...data, contentLength, url: publicUrl(key) };
}

async function head(key) {
  const config = settings();
  try {
    return await getClient().send(new HeadObjectCommand({ Bucket: config.bucket, Key: key }));
  } catch (error) {
    if (error.name === 'NoSuchKey' || error.name === 'NotFound' || error.$metadata?.httpStatusCode === 404) {
      return null;
    }
    throw error;
  }
}

async function setMetadata(key, options = {}) {
  const config = settings();
  return getClient().send(new CopyObjectCommand({
    ACL: options.acl || 'public-read',
    Bucket: config.bucket,
    CacheControl: options.cacheControl || (key.endsWith('.mp3')
      ? 'public, max-age=31536000, immutable'
      : 'no-cache'),
    ContentDisposition: options.contentDisposition,
    ContentType: options.contentType || contentTypeForKey(key),
    CopySource: encodeURI(`/${config.bucket}/${key}`),
    Key: key,
    MetadataDirective: 'REPLACE'
  }));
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
  contentTypeForKey,
  head,
  publicUrl,
  read,
  remove,
  setMetadata,
  write
};

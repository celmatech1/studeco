/**
 * Cloudflare R2 (S3-compatible) helpers for Stude-Co uploads.
 * Secrets stay on the server — never put R2 keys in the browser.
 */
const { S3Client, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

function isConfigured() {
  return !!(
    process.env.R2_ACCOUNT_ID &&
    process.env.R2_ACCESS_KEY_ID &&
    process.env.R2_SECRET_ACCESS_KEY &&
    process.env.R2_BUCKET_NAME &&
    process.env.R2_PUBLIC_BASE_URL
  );
}

function getClient() {
  if (!isConfigured()) {
    const err = new Error('Cloudflare R2 is not configured on the server');
    err.status = 503;
    err.code = 'R2_NOT_CONFIGURED';
    throw err;
  }
  const accountId = process.env.R2_ACCOUNT_ID.trim();
  return new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID.trim(),
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY.trim()
    }
  });
}

function publicUrlForKey(key) {
  const base = String(process.env.R2_PUBLIC_BASE_URL || '').replace(/\/$/, '');
  return `${base}/${String(key).replace(/^\//, '')}`;
}

/**
 * Create a time-limited PUT URL the browser can upload to directly.
 */
async function createPresignedPut({ key, contentType, expiresIn = 300 }) {
  const client = getClient();
  const bucket = process.env.R2_BUCKET_NAME.trim();
  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentType: contentType || 'application/octet-stream'
  });
  const uploadUrl = await getSignedUrl(client, command, { expiresIn });
  return {
    uploadUrl,
    publicUrl: publicUrlForKey(key),
    key,
    expiresIn
  };
}

async function deleteObject(key) {
  const client = getClient();
  await client.send(
    new DeleteObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME.trim(),
      Key: key
    })
  );
  return true;
}

module.exports = {
  isConfigured,
  createPresignedPut,
  deleteObject,
  publicUrlForKey
};

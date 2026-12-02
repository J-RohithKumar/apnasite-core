import "server-only";

import { createHmac, createHash } from "node:crypto";

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  publicBaseUrl: string;
}

export function readR2Config(env: Record<string, string | undefined> = process.env): R2Config {
  const accountId = env.R2_ACCOUNT_ID;
  const accessKeyId = env.R2_ACCESS_KEY_ID;
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY;
  const bucket = env.R2_BUCKET;
  const publicBaseUrl = env.NEXT_PUBLIC_R2_PUBLIC_URL;

  const missing = Object.entries({ accountId, accessKeyId, secretAccessKey, bucket, publicBaseUrl })
    .filter(([, value]) => !value)
    .map(([key]) => key);

  if (missing.length > 0) {
    throw new Error(`missing R2 configuration: ${missing.join(", ")}`);
  }

  return {
    accountId: accountId!,
    accessKeyId: accessKeyId!,
    secretAccessKey: secretAccessKey!,
    bucket: bucket!,
    publicBaseUrl: publicBaseUrl!,
  };
}

const RFC3986 = (value: string): string =>
  encodeURIComponent(value).replace(/[!'()*]/g, (char) =>
    `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );

const encodeKeyPath = (key: string): string => key.split("/").map(RFC3986).join("/");

const sha256Hex = (value: string): string => createHash("sha256").update(value).digest("hex");

const hmac = (key: string | Buffer, value: string): Buffer =>
  createHmac("sha256", key).update(value).digest();

function signingKey(secret: string, dateStamp: string): Buffer {
  return hmac(hmac(hmac(hmac(`AWS4${secret}`, dateStamp), "auto"), "s3"), "aws4_request");
}

function amzDate(now: Date): string {
  return now.toISOString().replace(/[:-]|\.\d{3}/g, "");
}

export type MediaKind = "items" | "brand" | "receipts" | "expenses" | "misc";

const ALLOWED_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "avif", "pdf"]);

/**
 * Deterministic, non-guessable object key. The original filename is never
 * trusted beyond its extension.
 */
export function buildMediaKey(input: {
  outletId: string;
  kind: MediaKind;
  filename: string;
  now?: Date;
}): string {
  const { outletId, kind, filename } = input;
  const now = input.now ?? new Date();
  const extension = filename.split(".").pop()?.toLowerCase() ?? "";
  if (!ALLOWED_EXTENSIONS.has(extension)) {
    throw new Error(`unsupported media extension: ${extension || "(none)"}`);
  }
  const yyyy = String(now.getUTCFullYear());
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const id = globalThis.crypto.randomUUID();
  return `outlets/${outletId}/${kind}/${yyyy}/${mm}/${id}.${extension}`;
}

export function publicMediaUrl(key: string, config: R2Config = readR2Config()): string {
  const base = config.publicBaseUrl.replace(/\/+$/, "");
  return `${base}/${encodeKeyPath(key)}`;
}

export function assertKeyBelongsToOutlet(key: string, outletId: string): void {
  if (!key.startsWith(`outlets/${outletId}/`)) {
    throw new Error("media key does not belong to this outlet");
  }
}

export interface PresignedUpload {
  key: string;
  url: string;
  method: "PUT";
  headers: Record<string, string>;
  publicUrl: string;
  expiresAt: string;
}

export interface PresignUploadInput {
  key: string;
  contentType: string;
  expiresInSeconds?: number;
  now?: Date;
}

/**
 * SigV4 query-string presign for a single PUT. No AWS SDK, no S3 dependency.
 * The caller must send the exact `Content-Type` returned in `headers`.
 *
 * Size limits cannot be enforced by a presigned PUT. Enforce the limit in the
 * route before signing, and verify the object with a HEAD request after the
 * upload if the client is untrusted.
 */
export function presignPut(
  input: PresignUploadInput,
  config: R2Config = readR2Config(),
): PresignedUpload {
  const expiresIn = Math.min(Math.max(input.expiresInSeconds ?? 600, 60), 3600);
  const now = input.now ?? new Date();
  const stamp = amzDate(now);
  const dateStamp = stamp.slice(0, 8);
  const host = `${config.accountId}.r2.cloudflarestorage.com`;
  const canonicalUri = `/${RFC3986(config.bucket)}/${encodeKeyPath(input.key)}`;
  const scope = `${dateStamp}/auto/s3/aws4_request`;

  const query: Array<[string, string]> = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${config.accessKeyId}/${scope}`],
    ["X-Amz-Date", stamp],
    ["X-Amz-Expires", String(expiresIn)],
    ["X-Amz-SignedHeaders", "content-type;host"],
  ];

  const canonicalQuery = query
    .map(([key, value]) => `${RFC3986(key)}=${RFC3986(value)}`)
    .sort()
    .join("&");

  const canonicalHeaders = `content-type:${input.contentType.trim()}\nhost:${host}\n`;
  const canonicalRequest = [
    "PUT",
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    "content-type;host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");

  const stringToSign = [
    "AWS4-HMAC-SHA256",
    stamp,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const signature = createHmac("sha256", signingKey(config.secretAccessKey, dateStamp))
    .update(stringToSign)
    .digest("hex");

  const url = `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;

  return {
    key: input.key,
    url,
    method: "PUT",
    headers: { "Content-Type": input.contentType },
    publicUrl: publicMediaUrl(input.key, config),
    expiresAt: new Date(now.getTime() + expiresIn * 1000).toISOString(),
  };
}

/**
 * Short-lived GET for private objects (expense receipts, credit-note PDFs).
 * Public catalog media should use `publicMediaUrl` instead.
 */
export function presignGet(
  key: string,
  options: { expiresInSeconds?: number; now?: Date } = {},
  config: R2Config = readR2Config(),
): { url: string; expiresAt: string } {
  const expiresIn = Math.min(Math.max(options.expiresInSeconds ?? 300, 30), 3600);
  const now = options.now ?? new Date();
  const stamp = amzDate(now);
  const dateStamp = stamp.slice(0, 8);
  const host = `${config.accountId}.r2.cloudflarestorage.com`;
  const canonicalUri = `/${RFC3986(config.bucket)}/${encodeKeyPath(key)}`;
  const scope = `${dateStamp}/auto/s3/aws4_request`;

  const canonicalQuery = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${config.accessKeyId}/${scope}`],
    ["X-Amz-Date", stamp],
    ["X-Amz-Expires", String(expiresIn)],
    ["X-Amz-SignedHeaders", "host"],
  ]
    .map(([k, v]) => `${RFC3986(k!)}=${RFC3986(v!)}`)
    .sort()
    .join("&");

  const canonicalRequest = [
    "GET",
    canonicalUri,
    canonicalQuery,
    `host:${host}\n`,
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");

  const stringToSign = ["AWS4-HMAC-SHA256", stamp, scope, sha256Hex(canonicalRequest)].join("\n");
  const signature = createHmac("sha256", signingKey(config.secretAccessKey, dateStamp))
    .update(stringToSign)
    .digest("hex");

  return {
    url: `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`,
    expiresAt: new Date(now.getTime() + expiresIn * 1000).toISOString(),
  };
}

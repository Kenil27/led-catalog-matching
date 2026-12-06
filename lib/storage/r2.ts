import {
  RequestChecksumCalculation,
  ResponseChecksumValidation,
} from "@aws-sdk/checksums/flexible-checksums";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { appConfig } from "@/lib/config";

export function r2Configured(): boolean {
  return Boolean(
    appConfig.r2AccountId &&
      appConfig.r2AccessKeyId &&
      appConfig.r2SecretAccessKey &&
      appConfig.r2BucketName,
  );
}

export function createR2Client(): S3Client {
  if (!r2Configured()) {
    throw new Error("R2 is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME.");
  }
  const endpoint =
    appConfig.r2Endpoint ?? `https://${appConfig.r2AccountId}.r2.cloudflarestorage.com`;
  return new S3Client({
    region: "auto",
    endpoint,
    // R2 rejects default SDK checksum headers on PutObject (403 without this).
    requestChecksumCalculation: RequestChecksumCalculation.WHEN_REQUIRED,
    responseChecksumValidation: ResponseChecksumValidation.WHEN_REQUIRED,
    credentials: {
      accessKeyId: appConfig.r2AccessKeyId!,
      secretAccessKey: appConfig.r2SecretAccessKey!,
    },
  });
}

export function formatR2Error(error: unknown, context?: { bucket?: string; key?: string }): string {
  const parts: string[] = [];
  if (context?.bucket) parts.push(`bucket=${context.bucket}`);
  if (context?.key) parts.push(`key=${context.key}`);
  if (error && typeof error === "object") {
    const e = error as { name?: string; message?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
    if (e.Code) parts.push(`code=${e.Code}`);
    else if (e.name) parts.push(`code=${e.name}`);
    if (e.$metadata?.httpStatusCode) parts.push(`http=${e.$metadata.httpStatusCode}`);
    if (e.message) parts.push(e.message);
  } else {
    parts.push(String(error));
  }
  parts.push(
    "403 usually means the key pair is valid but not allowed on this bucket — recreate R2 → Manage R2 API Tokens → Object Read & Write, scope bucket name exactly; 401 means wrong secret/access key or account ID.",
  );
  return parts.join(" — ");
}

export function joinObjectKey(prefix: string, relativePath: string): string {
  const p = prefix.replace(/^\/+|\/+$/g, "");
  const rel = relativePath.replace(/^\/+/, "");
  return p ? `${p}/${rel}` : rel;
}

/** Object key inside the bucket (includes catalog prefix). */
export function r2ObjectKey(relativePath: string): string {
  return joinObjectKey(appConfig.r2Prefix, relativePath);
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function r2PutObject(input: {
  key: string;
  body: Uint8Array | Buffer | string;
  contentType: string;
}): Promise<void> {
  const client = createR2Client();
  const command = new PutObjectCommand({
    Bucket: appConfig.r2BucketName,
    Key: input.key,
    Body: input.body,
    ContentType: input.contentType,
  });
  let lastError: unknown;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      await client.send(command);
      return;
    } catch (error) {
      lastError = error;
      const name = error && typeof error === "object" ? (error as { name?: string }).name : "";
      const retryable = name === "TimeoutError" || name === "RequestTimeout" || name === "NetworkingError";
      if (!retryable || attempt === 4) break;
      await sleep(1000 * attempt);
    }
  }
  throw new Error(formatR2Error(lastError, { bucket: appConfig.r2BucketName, key: input.key }));
}

export async function r2GetObject(key: string): Promise<{ bytes: Buffer; contentType: string }> {
  const client = createR2Client();
  const response = await client.send(
    new GetObjectCommand({
      Bucket: appConfig.r2BucketName,
      Key: key,
    }),
  );
  if (!response.Body) {
    throw new Error(`R2 object empty: ${key}`);
  }
  const bytes = Buffer.from(await response.Body.transformToByteArray());
  return {
    bytes,
    contentType: response.ContentType ?? "application/octet-stream",
  };
}

/** Public HTTPS base for product images (includes catalog prefix). */
export function r2PublicAssetBaseUrl(): string | undefined {
  const base = appConfig.r2PublicBaseUrl;
  if (!base) return undefined;
  const root = base.replace(/\/$/, "");
  const prefix = appConfig.r2Prefix.replace(/^\/+|\/+$/g, "");
  if (!prefix) return root;
  if (root.endsWith(`/${prefix}`)) return root;
  return `${root}/${prefix}`;
}

/** Public HTTPS URL when R2_PUBLIC_BASE_URL is set (enable public access on the bucket). */
export function r2PublicUrl(relativePath: string): string | undefined {
  const assetBase = r2PublicAssetBaseUrl();
  if (!assetBase) return undefined;
  const rel = relativePath.replace(/^\/+/, "");
  return `${assetBase}/${rel}`;
}

/**
 * Quick R2 write/read check (uses .env). Safe to delete after publish works.
 */
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { loadLocalEnvFile, appConfig } from "@/lib/config";
import { createR2Client, formatR2Error, r2Configured, r2ObjectKey } from "@/lib/storage/r2";

loadLocalEnvFile();

async function main(): Promise<void> {
  if (!r2Configured()) {
    throw new Error("R2_* env vars missing in .env");
  }
  console.log(`bucket=${appConfig.r2BucketName} prefix=${appConfig.r2Prefix}`);
  const client = createR2Client();
  const key = r2ObjectKey("_smoke-test.txt");
  try {
    await client.send(
      new PutObjectCommand({
        Bucket: appConfig.r2BucketName,
        Key: key,
        Body: `ok ${new Date().toISOString()}`,
        ContentType: "text/plain",
      }),
    );
    console.log(`PutObject ok: ${key}`);
  } catch (error) {
    console.error("PutObject failed:", formatR2Error(error, { bucket: appConfig.r2BucketName, key }));
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

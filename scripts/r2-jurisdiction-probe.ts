import { ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import {
  RequestChecksumCalculation,
  ResponseChecksumValidation,
} from "@aws-sdk/checksums/flexible-checksums";
import { loadLocalEnvFile, appConfig } from "@/lib/config";
import { r2Configured } from "@/lib/storage/r2";

loadLocalEnvFile();

const HOST_SUFFIXES = [
  "r2.cloudflarestorage.com",
  "eu.r2.cloudflarestorage.com",
  "us.r2.cloudflarestorage.com",
  "fedramp.r2.cloudflarestorage.com",
];

async function main(): Promise<void> {
  if (!r2Configured()) throw new Error("R2_* missing");
  const accountId = appConfig.r2AccountId!;
  const bucket = appConfig.r2BucketName!;
  const creds = {
    accessKeyId: appConfig.r2AccessKeyId!,
    secretAccessKey: appConfig.r2SecretAccessKey!,
  };

  console.log(`Bucket: ${bucket}\n`);

  for (const suffix of HOST_SUFFIXES) {
    const endpoint = `https://${accountId}.${suffix}`;
    const client = new S3Client({
      region: "auto",
      endpoint,
      credentials: creds,
      requestChecksumCalculation: RequestChecksumCalculation.WHEN_REQUIRED,
      responseChecksumValidation: ResponseChecksumValidation.WHEN_REQUIRED,
    });
    try {
      await client.send(new ListObjectsV2Command({ Bucket: bucket, MaxKeys: 1 }));
      console.log(`${suffix}: OK ← use R2_ENDPOINT=${endpoint}`);
    } catch (error) {
      const e = error as { Code?: string; $metadata?: { httpStatusCode?: number } };
      console.log(`${suffix}: ${e.Code ?? "?"} HTTP ${e.$metadata?.httpStatusCode ?? "?"}`);
    }
  }
}

main();

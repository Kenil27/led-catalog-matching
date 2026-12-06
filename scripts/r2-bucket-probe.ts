import { ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import {
  RequestChecksumCalculation,
  ResponseChecksumValidation,
} from "@aws-sdk/checksums/flexible-checksums";
import { loadLocalEnvFile, appConfig } from "@/lib/config";
import { r2Configured } from "@/lib/storage/r2";

loadLocalEnvFile();

function client(): S3Client {
  return new S3Client({
    region: "auto",
    endpoint: `https://${appConfig.r2AccountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: appConfig.r2AccessKeyId!,
      secretAccessKey: appConfig.r2SecretAccessKey!,
    },
    requestChecksumCalculation: RequestChecksumCalculation.WHEN_REQUIRED,
    responseChecksumValidation: ResponseChecksumValidation.WHEN_REQUIRED,
  });
}

async function probeBucket(name: string): Promise<void> {
  try {
    await client().send(new ListObjectsV2Command({ Bucket: name, MaxKeys: 1 }));
    console.log(`  ${JSON.stringify(name)}: OK (token can access)`);
  } catch (error) {
    const e = error as { Code?: string; $metadata?: { httpStatusCode?: number } };
    console.log(`  ${JSON.stringify(name)}: ${e.Code ?? "?"} HTTP ${e.$metadata?.httpStatusCode ?? "?"}`);
  }
}

async function listViaCloudflareApi(): Promise<string[]> {
  const token =
    process.env.CLOUDFLARE_API_TOKEN?.trim() ||
    process.env.CF_API_TOKEN?.trim() ||
    process.env.CLOUDFLARE_R2_TOKEN?.trim();
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || appConfig.r2AccountId;
  if (!token || !accountId) return [];
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/r2/buckets`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const json = (await res.json()) as {
    success?: boolean;
    errors?: { message: string }[];
    result?: { buckets?: { name: string }[] };
  };
  if (!json.success) {
    console.log("Cloudflare API list buckets failed:", json.errors?.[0]?.message ?? res.status);
    return [];
  }
  return (json.result?.buckets ?? []).map((b) => b.name);
}

async function main(): Promise<void> {
  if (!r2Configured()) throw new Error("R2_* missing");

  console.log("Configured R2_BUCKET_NAME:", appConfig.r2BucketName);
  console.log("\nS3 probes (same credentials):");
  await probeBucket(appConfig.r2BucketName!);
  await probeBucket("__bucket-that-does-not-exist-xyz__");

  const names = await listViaCloudflareApi();
  if (names.length) {
    console.log("\nBuckets in account (Cloudflare REST API):");
    for (const n of names) console.log(" ", n);
    if (!names.includes(appConfig.r2BucketName!)) {
      console.log("\n→ R2_BUCKET_NAME is not in this account’s bucket list. Fix .env to match exactly.");
    }
  } else {
    console.log(
      "\n(Optional) Set CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID to list bucket names via REST API.",
    );
    console.log("Create at: My Profile → API Tokens → Custom token → Account → R2 → Read");
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

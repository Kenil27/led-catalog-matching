import { ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import {
  RequestChecksumCalculation,
  ResponseChecksumValidation,
} from "@aws-sdk/checksums/flexible-checksums";
import { loadLocalEnvFile, appConfig } from "@/lib/config";
import { r2Configured } from "@/lib/storage/r2";

loadLocalEnvFile();

function mask(value: string | undefined): string {
  if (!value) return "(missing)";
  if (value.length <= 8) return "***";
  return `${value.slice(0, 4)}…${value.slice(-4)} (${value.length} chars)`;
}

async function main(): Promise<void> {
  const id = appConfig.r2AccessKeyId ?? "";
  const secret = appConfig.r2SecretAccessKey ?? "";

  console.log("R2_ACCOUNT_ID:", mask(appConfig.r2AccountId));
  console.log("R2_ACCESS_KEY_ID:", mask(id));
  console.log("R2_SECRET_ACCESS_KEY:", mask(secret));
  console.log("R2_BUCKET_NAME:", appConfig.r2BucketName ?? "(missing)");

  const warnings: string[] = [];
  if (!/^[a-f0-9]{32}$/i.test(appConfig.r2AccountId ?? "")) {
    warnings.push("R2_ACCOUNT_ID should be 32 hex chars (R2 overview sidebar).");
  }
  if (id.startsWith("vercel_") || secret.startsWith("vercel_")) {
    warnings.push("These look like Vercel Blob tokens — use R2 → Manage R2 API Tokens.");
  }
  if (secret.length !== 64) {
    warnings.push(`R2 secret is usually 64 chars (yours: ${secret.length}).`);
  }
  if (/\s/.test(id) || /\s/.test(secret)) {
    warnings.push("Key or secret contains whitespace.");
  }

  if (warnings.length) {
    console.log("\nFormat issues:");
    for (const w of warnings) console.log("-", w);
  }

  if (!r2Configured()) {
    console.log("\nSet all R2_* vars in .env first.");
    return;
  }

  const client = new S3Client({
    region: "auto",
    endpoint: `https://${appConfig.r2AccountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: appConfig.r2AccessKeyId!,
      secretAccessKey: appConfig.r2SecretAccessKey!,
    },
    requestChecksumCalculation: RequestChecksumCalculation.WHEN_REQUIRED,
    responseChecksumValidation: ResponseChecksumValidation.WHEN_REQUIRED,
  });

  try {
    await client.send(
      new ListObjectsV2Command({ Bucket: appConfig.r2BucketName, MaxKeys: 1 }),
    );
    console.log("\nAuth: OK — token can list this bucket. Run r2-smoke-test.ts then publish:assets.");
  } catch (error) {
    const e = error as { Code?: string; name?: string; $metadata?: { httpStatusCode?: number } };
    const code = e.Code ?? e.name ?? "?";
    const http = e.$metadata?.httpStatusCode;
    console.log(`\nAuth probe: ${code} HTTP ${http}`);
    if (http === 401) {
      console.log(
        "→ Wrong Access Key ID, Secret, or Account ID. Re-copy all three from the R2 token creation screen.",
      );
    } else if (http === 403) {
      console.log(
        "→ Key pair is valid but NOT authorized for bucket",
        JSON.stringify(appConfig.r2BucketName),
      );
      console.log("  Try in order:");
      console.log("  1. R2 → Manage R2 API Tokens → Create **Account** API token (not User, if you are not account admin).");
      console.log("  2. Permission: **Admin Read & Write** (test) or Object Read & Write with this bucket checked.");
      console.log("  3. Paste NEW Access Key ID + Secret into .env (revoke old tokens to avoid mix-ups).");
      console.log("  4. R2 overview → Account ID must equal R2_ACCOUNT_ID; bucket name must equal R2_BUCKET_NAME.");
      console.log("  5. EU bucket? Set R2_ENDPOINT=https://<account_id>.eu.r2.cloudflarestorage.com");
      console.log("  6. List buckets: npx tsx scripts/r2-bucket-probe.ts (needs CLOUDFLARE_API_TOKEN with R2 Read).");
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

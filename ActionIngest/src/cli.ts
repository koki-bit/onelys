import { basename, dirname, resolve } from "node:path";
import { persistThreadAssets } from "./asset-storage.js";
import { loadEnv } from "./env.js";
import { shortHash } from "./hash.js";
import { buildChunkJobs } from "./chunk.js";
import { loadInputSource } from "./input-source.js";
import { dedupeThread, normalizeExport } from "./normalize.js";
import { publishChunkJobs } from "./publisher.js";
import type { NormalizedThread } from "./types.js";

async function main() {
  const env = loadEnv();
  const inputArg = readOptionalFlag("--input");
  const inputSource = inputArg ?? env.INGEST_INPUT_URI;
  if (!inputSource) {
    throw new Error("--input or INGEST_INPUT_URI is required");
  }

  const displayInput = inputSource.startsWith("gs://") || inputSource.startsWith("http://") || inputSource.startsWith("https://")
    ? inputSource
    : resolve(process.cwd(), inputSource);
  const assetBaseDir = isRemoteInput(displayInput) ? undefined : dirname(displayInput);

  const raw = await loadInputSource(displayInput);
  const parsed = parseInput(raw, displayInput);
  const normalizedThreads = normalizeExport(parsed)
    .map(dedupeThread)
    .filter((thread) => thread.messages.length > 0);

  const batchId = `batch:${shortHash(`${basename(displayInput)}|${raw}`)}`;
  const threads = [];
  for (const thread of normalizedThreads) {
    threads.push(await persistThreadAssets(env, batchId, thread, assetBaseDir));
  }
  const jobs = threads.flatMap((thread) =>
    buildChunkJobs({
      batchId,
      priority: env.INGEST_PRIORITY,
      reservedOutputTokens: env.INGEST_RESERVED_OUTPUT_TOKENS,
      targetChunkTokens: env.INGEST_TARGET_CHUNK_TOKENS,
      thread,
    }),
  );

  await publishChunkJobs(env, jobs);

  printSummary(displayInput, threads, jobs.length, batchId);
}

function isRemoteInput(input: string): boolean {
  return input.startsWith("gs://") || input.startsWith("http://") || input.startsWith("https://");
}

function readOptionalFlag(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  if (index === -1) {
    return undefined;
  }
  const value = process.argv[index + 1];
  if (!value || value.startsWith("--")) {
    throw new Error(`${name} must include a value`);
  }
  return value;
}

function parseInput(raw: string, filePath: string): unknown {
  if (filePath.endsWith(".jsonl")) {
    return {
      messages: raw
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .map((line) => JSON.parse(line)),
    };
  }
  return JSON.parse(raw);
}

function printSummary(
  filePath: string,
  threads: NormalizedThread[],
  chunkCount: number,
  batchId: string,
) {
  process.stdout.write(
    [
      `ActionIngest completed`,
      `input: ${filePath}`,
      `batchId: ${batchId}`,
      `threads: ${threads.length}`,
      `chunks: ${chunkCount}`,
      `assets: ${threads.reduce((total, thread) => total + thread.messages.flatMap((message) => message.storedAssetRefs ?? []).length, 0)}`,
    ].join("\n") + "\n",
  );
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : "unknown error";
  process.stderr.write(`ActionIngest failed: ${message}\n`);
  process.exitCode = 1;
});

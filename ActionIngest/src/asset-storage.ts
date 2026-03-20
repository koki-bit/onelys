import { readFile, stat } from "node:fs/promises";
import { basename, isAbsolute, resolve } from "node:path";
import type { IngestEnv } from "./env.js";
import type { MessageAssetCandidate, NormalizedThread, StoredAssetRef } from "./types.js";

export async function persistThreadAssets(
  env: IngestEnv,
  batchId: string,
  thread: NormalizedThread,
  assetBaseDir?: string,
): Promise<NormalizedThread> {
  const messages = [];

  for (const message of thread.messages) {
    if (message.assets.length === 0) {
      messages.push(message);
      continue;
    }

    const resolvedAssets = await resolveExistingAssets(message.assets, assetBaseDir);
    if (resolvedAssets.length === 0) {
      messages.push({
        ...message,
        storedAssetRefs: [],
      });
      continue;
    }

    if (!env.INGEST_ASSET_BUCKET) {
      throw new Error("INGEST_ASSET_BUCKET is required when image asset files are present");
    }

    const storedAssetRefs: StoredAssetRef[] = [];
    for (const asset of resolvedAssets) {
      storedAssetRefs.push(await uploadAsset(env, batchId, thread.threadId, message.messageId, asset));
    }

    messages.push({
      ...message,
      storedAssetRefs,
    });
  }

  return {
    ...thread,
    messages,
  };
}

async function resolveExistingAssets(
  assets: MessageAssetCandidate[],
  assetBaseDir: string | undefined,
): Promise<MessageAssetCandidate[]> {
  const resolved: MessageAssetCandidate[] = [];

  for (const asset of assets) {
    const filePath = isAbsolute(asset.filePath)
      ? asset.filePath
      : assetBaseDir
        ? resolve(assetBaseDir, asset.filePath)
        : undefined;
    if (!filePath) {
      continue;
    }
    if (!(await isRegularFile(filePath))) {
      continue;
    }
    resolved.push({
      ...asset,
      filePath,
    });
  }

  return resolved;
}

async function uploadAsset(
  env: IngestEnv,
  batchId: string,
  threadId: string,
  messageId: string,
  asset: MessageAssetCandidate,
): Promise<StoredAssetRef> {
  const bytes = await readFile(asset.filePath);
  const extension = extensionFromPath(asset.filePath);
  const objectName = `mind/ingest-assets/${batchId}/${threadId}/${messageId}/${asset.assetId}${extension}`;

  if (env.PUBSUB_MODE === "emulator") {
    if (!env.GCS_EMULATOR_HOST) {
      throw new Error("GCS_EMULATOR_HOST is required in emulator mode when image asset files are present");
    }
    await uploadToEmulator(env.GCS_EMULATOR_HOST, env.INGEST_ASSET_BUCKET!, objectName, bytes, asset.mimeType);
    return {
      assetId: asset.assetId,
      messageId,
      kind: "image",
      mimeType: asset.mimeType,
      gcsUri: `gs://${env.INGEST_ASSET_BUCKET}/${objectName}`,
      downloadUrl: `${normalizeBaseUrl(env.GCS_EMULATOR_HOST)}/storage/v1/b/${encodeURIComponent(env.INGEST_ASSET_BUCKET!)}/o/${encodeURIComponent(objectName)}?alt=media`,
      originalPath: asset.originalPath,
    };
  }

  const accessToken = await getGoogleAccessToken(env);
  const response = await fetch(
    `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(env.INGEST_ASSET_BUCKET!)}/o?uploadType=media&name=${encodeURIComponent(objectName)}`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": asset.mimeType,
      },
      body: bytes,
    },
  );

  if (!response.ok) {
    throw new Error(`failed to upload asset to GCS: ${response.status} ${await response.text()}`);
  }

  return {
    assetId: asset.assetId,
    messageId,
    kind: "image",
    mimeType: asset.mimeType,
    gcsUri: `gs://${env.INGEST_ASSET_BUCKET}/${objectName}`,
    downloadUrl: `https://storage.googleapis.com/${env.INGEST_ASSET_BUCKET}/${objectName}`,
    originalPath: asset.originalPath,
  };
}

async function uploadToEmulator(
  host: string,
  bucket: string,
  objectName: string,
  bytes: Uint8Array,
  mimeType: string,
): Promise<void> {
  const response = await fetch(
    `${normalizeBaseUrl(host)}/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?uploadType=media&name=${encodeURIComponent(objectName)}`,
    {
      method: "POST",
      headers: {
        "content-type": mimeType,
      },
      body: Buffer.from(bytes),
    },
  );
  if (!response.ok) {
    throw new Error(`failed to upload asset to GCS emulator: ${response.status} ${await response.text()}`);
  }
}

async function getGoogleAccessToken(env: IngestEnv): Promise<string> {
  if (env.PUBSUB_ACCESS_TOKEN) {
    return env.PUBSUB_ACCESS_TOKEN;
  }

  const response = await fetch(
    "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
    {
      headers: {
        "Metadata-Flavor": "Google",
      },
    },
  );
  if (!response.ok) {
    throw new Error(`failed to retrieve access token from metadata server: ${response.status}`);
  }
  const data = (await response.json()) as { access_token?: string };
  if (typeof data.access_token !== "string" || data.access_token.length === 0) {
    throw new Error("metadata server did not return access_token");
  }
  return data.access_token;
}

async function isRegularFile(filePath: string): Promise<boolean> {
  try {
    const result = await stat(filePath);
    return result.isFile();
  } catch {
    return false;
  }
}

function extensionFromPath(filePath: string): string {
  const fileName = basename(filePath);
  const dotIndex = fileName.lastIndexOf(".");
  return dotIndex === -1 ? "" : fileName.slice(dotIndex).toLowerCase();
}

function normalizeBaseUrl(value: string): string {
  const withScheme = value.startsWith("http://") || value.startsWith("https://") ? value : `http://${value}`;
  return withScheme.endsWith("/") ? withScheme.slice(0, -1) : withScheme;
}

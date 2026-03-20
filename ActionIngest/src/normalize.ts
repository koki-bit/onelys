import { shortHash } from "./hash.js";
import type { MessageAssetCandidate, NormalizedMessage, NormalizedThread } from "./types.js";

type UnknownRecord = Record<string, unknown>;

const IMAGE_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".bmp",
  ".svg",
]);

export function normalizeExport(input: unknown): NormalizedThread[] {
  if (Array.isArray(input)) {
    return [normalizeThreadRecord({ messages: input }, 0)];
  }

  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("unsupported export format: root must be an object or message array");
  }

  const record = input as UnknownRecord;

  if (Array.isArray(record.messages)) {
    return [normalizeThreadRecord(record, 0)];
  }

  if (Array.isArray(record.conversations)) {
    return record.conversations.map((value, index) => normalizeThreadRecord(asRecord(value), index));
  }

  if (Array.isArray(record.threads)) {
    return record.threads.map((value, index) => normalizeThreadRecord(asRecord(value), index));
  }

  throw new Error("unsupported export format: expected messages, conversations, or threads");
}

export function dedupeThread(thread: NormalizedThread): NormalizedThread {
  const seen = new Set<string>();
  const messages: NormalizedMessage[] = [];

  for (const message of thread.messages) {
    const dedupeKey = shortHash(`${message.role}|${message.timestamp}|${message.text}`);
    if (seen.has(dedupeKey)) {
      continue;
    }
    seen.add(dedupeKey);
    messages.push(message);
  }

  return { ...thread, messages };
}

function normalizeThreadRecord(record: UnknownRecord, index: number): NormalizedThread {
  const rawMessages = record.messages;
  if (!Array.isArray(rawMessages)) {
    throw new Error("thread record must include messages array");
  }

  const conversationId = readString(record, ["conversationId", "conversation_id", "id"]) ?? `conversation-${index}`;
  const threadId = readString(record, ["threadId", "thread_id", "id"]) ?? `thread-${index}`;

  const messages = rawMessages
    .map((value, messageIndex) => normalizeMessage(asRecord(value), threadId, messageIndex))
    .filter((message): message is NormalizedMessage => message !== null)
    .sort((left, right) => left.timestamp.localeCompare(right.timestamp));

  return {
    conversationId,
    threadId,
    messages,
  };
}

function normalizeMessage(
  record: UnknownRecord,
  threadId: string,
  index: number,
): NormalizedMessage | null {
  const text = extractText(record).trim();
  const timestamp = normalizeTimestamp(
    readString(record, ["timestamp", "createdAt", "created_at", "time", "date"]),
    index,
  );
  const role = readString(record, ["role", "speaker", "author", "sender"]) ?? "unknown";
  const explicitMessageId = readString(record, ["id", "messageId", "message_id"]);
  const messageId = explicitMessageId ?? `msg:${threadId}:${shortHash(`${role}|${timestamp}|${text}`)}`;
  const assets = extractAssets(record, messageId);

  if (text.length === 0 && assets.length === 0) {
    return null;
  }

  return {
    messageId,
    role,
    text,
    timestamp,
    assets,
  };
}

function extractText(record: UnknownRecord): string {
  const direct = readString(record, ["text", "content", "body", "message"]);
  if (direct) {
    return direct;
  }

  const content = record.content;
  if (content && typeof content === "object" && !Array.isArray(content)) {
    const nested = readString(content as UnknownRecord, ["text", "body"]);
    if (nested) {
      return nested;
    }
  }

  const parts = record.parts;
  if (Array.isArray(parts)) {
    return parts
      .map((value) => {
        if (typeof value === "string") {
          return value;
        }
        if (value && typeof value === "object" && !Array.isArray(value)) {
          return readString(value as UnknownRecord, ["text", "content"]) ?? "";
        }
        return "";
      })
      .filter((value) => value.length > 0)
      .join("\n");
  }

  return "";
}

function extractAssets(record: UnknownRecord, messageId: string): MessageAssetCandidate[] {
  const assets: MessageAssetCandidate[] = [];

  pushImageCandidate(assets, `${messageId}:direct`, readString(record, [
    "imagePath",
    "image_path",
    "filePath",
    "file_path",
    "path",
    "localPath",
    "local_path",
    "filename",
    "fileName",
    "imageUrl",
    "image_url",
    "fileUrl",
    "file_url",
    "url",
  ]));

  const attachments = record.attachments;
  if (Array.isArray(attachments)) {
    for (const [index, value] of attachments.entries()) {
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        continue;
      }
      const attachment = value as UnknownRecord;
      pushImageCandidate(
        assets,
        `${messageId}:attachment:${index}`,
        readString(attachment, [
          "path",
          "filePath",
          "file_path",
          "localPath",
          "local_path",
          "filename",
          "fileName",
          "imagePath",
          "image_path",
          "url",
          "imageUrl",
          "image_url",
          "fileUrl",
          "file_url",
        ]),
      );
    }
  }

  const parts = record.parts;
  if (Array.isArray(parts)) {
    for (const [index, value] of parts.entries()) {
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        continue;
      }
      const part = value as UnknownRecord;
      pushImageCandidate(
        assets,
        `${messageId}:part:${index}`,
        readString(part, [
          "path",
          "filePath",
          "file_path",
          "localPath",
          "local_path",
          "filename",
          "fileName",
          "imagePath",
          "image_path",
          "url",
          "imageUrl",
          "image_url",
          "fileUrl",
          "file_url",
        ]),
      );
    }
  }

  const deduped = new Map<string, MessageAssetCandidate>();
  for (const asset of assets) {
    if (!deduped.has(asset.originalPath)) {
      deduped.set(asset.originalPath, asset);
    }
  }
  return [...deduped.values()];
}

function pushImageCandidate(assets: MessageAssetCandidate[], seed: string, rawPath: string | undefined) {
  if (!rawPath || isRemotePath(rawPath) || !isImagePath(rawPath)) {
    return;
  }
  assets.push({
    assetId: `asset:${shortHash(seed)}`,
    kind: "image",
    filePath: rawPath,
    originalPath: rawPath,
    mimeType: mimeTypeFromPath(rawPath),
  });
}

function normalizeTimestamp(value: string | undefined, index: number): string {
  if (!value) {
    return new Date(Date.UTC(2000, 0, 1, 0, 0, index)).toISOString();
  }

  const numeric = Number(value);
  if (Number.isFinite(numeric) && value.trim().length > 0) {
    const millis = numeric > 1_000_000_000_000 ? numeric : numeric * 1000;
    return new Date(millis).toISOString();
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`unsupported timestamp format: ${value}`);
  }
  return date.toISOString();
}

function readString(record: UnknownRecord, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim();
    }
  }
  return undefined;
}

function isImagePath(value: string): boolean {
  const normalized = value.toLowerCase().split("?")[0].split("#")[0];
  const lastDot = normalized.lastIndexOf(".");
  if (lastDot === -1) {
    return false;
  }
  return IMAGE_EXTENSIONS.has(normalized.slice(lastDot));
}

function isRemotePath(value: string): boolean {
  return value.startsWith("http://") || value.startsWith("https://") || value.startsWith("data:") || value.startsWith("gs://");
}

function mimeTypeFromPath(value: string): string {
  const normalized = value.toLowerCase().split("?")[0].split("#")[0];
  if (normalized.endsWith(".png")) return "image/png";
  if (normalized.endsWith(".jpg") || normalized.endsWith(".jpeg")) return "image/jpeg";
  if (normalized.endsWith(".webp")) return "image/webp";
  if (normalized.endsWith(".gif")) return "image/gif";
  if (normalized.endsWith(".bmp")) return "image/bmp";
  if (normalized.endsWith(".svg")) return "image/svg+xml";
  return "application/octet-stream";
}

function asRecord(value: unknown): UnknownRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("expected object record");
  }
  return value as UnknownRecord;
}

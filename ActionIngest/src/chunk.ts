import { shortHash } from "./hash.js";
import type { NormalizedThread, OrganizeChunkJob } from "./types.js";

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(Buffer.byteLength(text, "utf8") / 4));
}

export function buildChunkJobs(input: {
  batchId: string;
  priority: "high" | "normal" | "low";
  reservedOutputTokens: number;
  targetChunkTokens: number;
  thread: NormalizedThread;
}): OrganizeChunkJob[] {
  const jobs: OrganizeChunkJob[] = [];
  let currentMessages = [];
  let currentTokens = 0;
  let chunkIndex = 0;

  for (const message of input.thread.messages) {
    const formatted = formatMessage(message.timestamp, message.role, message.text);
    const messageTokens = estimateTokens(formatted);
    const shouldFlush = currentMessages.length > 0 &&
      currentTokens + messageTokens > input.targetChunkTokens;

    if (shouldFlush) {
      jobs.push(buildJob(input, currentMessages, chunkIndex));
      currentMessages = [];
      currentTokens = 0;
      chunkIndex += 1;
    }

    currentMessages.push(message);
    currentTokens += messageTokens;
  }

  if (currentMessages.length > 0) {
    jobs.push(buildJob(input, currentMessages, chunkIndex));
  }

  return jobs;
}

function buildJob(
  input: {
    batchId: string;
    priority: "high" | "normal" | "low";
    reservedOutputTokens: number;
    targetChunkTokens: number;
    thread: NormalizedThread;
  },
  messages: NormalizedThread["messages"],
  chunkIndex: number,
): OrganizeChunkJob {
  const text = messages.map((message) => formatMessage(message.timestamp, message.role, message.text)).join("\n\n");
  const assetRefs = messages.flatMap((message) => message.storedAssetRefs ?? []);
  const start = messages[0]?.timestamp;
  const end = messages[messages.length - 1]?.timestamp;
  if (!start || !end) {
    throw new Error("cannot build chunk without messages");
  }

  const chunkKey = [
    input.batchId,
    input.thread.threadId,
    String(chunkIndex),
    messages.map((message) => message.messageId).join(","),
  ].join("|");
  const chunkId = `chunk:${input.thread.threadId}:${shortHash(chunkKey)}`;

  return {
    sourceType: "chat_history",
    batchId: input.batchId,
    conversationId: input.thread.conversationId,
    threadId: input.thread.threadId,
    chunkId,
    chunkIndex,
    inputId: `input:${shortHash(`${chunkId}|${input.thread.threadId}`)}`,
    estimatedInputTokens: estimateTokens(text),
    reservedOutputTokens: input.reservedOutputTokens,
    priority: input.priority,
    timeRange: {
      start,
      end,
    },
    messageIds: messages.map((message) => message.messageId),
    text,
    assetRefs,
  };
}

function formatMessage(timestamp: string, role: string, text: string): string {
  return `[${timestamp}] ${role}\n${text}`;
}

export type NormalizedMessage = {
  messageId: string;
  role: string;
  text: string;
  timestamp: string;
  assets: MessageAssetCandidate[];
  storedAssetRefs?: StoredAssetRef[];
};

export type NormalizedThread = {
  conversationId: string;
  threadId: string;
  messages: NormalizedMessage[];
};

export type MessageAssetCandidate = {
  assetId: string;
  kind: "image";
  filePath: string;
  originalPath: string;
  mimeType: string;
};

export type StoredAssetRef = {
  assetId: string;
  messageId: string;
  kind: "image";
  mimeType: string;
  gcsUri: string;
  downloadUrl?: string;
  originalPath: string;
};

export type OrganizeChunkJob = {
  sourceType: "chat_history";
  batchId: string;
  conversationId: string;
  threadId: string;
  chunkId: string;
  chunkIndex: number;
  inputId: string;
  estimatedInputTokens: number;
  reservedOutputTokens: number;
  priority: "high" | "normal" | "low";
  timeRange: {
    start: string;
    end: string;
  };
  messageIds: string[];
  text: string;
  assetRefs: StoredAssetRef[];
};

export type OrganizeEnvelope = {
  schemaVersion: string;
  type: "organize.ingest.received";
  traceId: string;
  workspaceId: string;
  topicId: string;
  idempotencyKey: string;
  emittedAt: string;
  payload: OrganizeChunkJob;
};

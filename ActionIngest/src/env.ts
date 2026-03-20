type PubsubMode = "emulator" | "gcp";
type Priority = "high" | "normal" | "low";

export type IngestEnv = {
  INGEST_WORKSPACE_ID: string;
  GOOGLE_CLOUD_PROJECT: string;
  PUBSUB_TOPIC_NAME: string;
  PUBSUB_MODE: PubsubMode;
  PUBSUB_EMULATOR_HOST?: string;
  PUBSUB_ACCESS_TOKEN?: string;
  GCS_EMULATOR_HOST?: string;
  INGEST_ASSET_BUCKET?: string;
  INGEST_INPUT_URI?: string;
  INGEST_TARGET_CHUNK_TOKENS: number;
  INGEST_RESERVED_OUTPUT_TOKENS: number;
  INGEST_PRIORITY: Priority;
  INGEST_TOPIC_PREFIX: string;
};

function requiredString(name: string): string {
  const value = process.env[name];
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${name} is required`);
  }
  return value.trim();
}

function optionalPositiveInt(name: string, defaultValue: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim().length === 0) {
    return defaultValue;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return parsed;
}

function optionalPriority(name: string, defaultValue: Priority): Priority {
  const raw = process.env[name];
  if (raw === undefined || raw.trim().length === 0) {
    return defaultValue;
  }
  if (raw !== "high" && raw !== "normal" && raw !== "low") {
    throw new Error(`${name} must be high, normal, or low`);
  }
  return raw;
}

function optionalString(name: string, defaultValue: string): string {
  const raw = process.env[name];
  if (raw === undefined || raw.trim().length === 0) {
    return defaultValue;
  }
  return raw.trim();
}

export function loadEnv(): IngestEnv {
  const mode = requiredString("PUBSUB_MODE");
  if (mode !== "emulator" && mode !== "gcp") {
    throw new Error("PUBSUB_MODE must be emulator or gcp");
  }

  const env: IngestEnv = {
    INGEST_WORKSPACE_ID: requiredString("INGEST_WORKSPACE_ID"),
    GOOGLE_CLOUD_PROJECT: requiredString("GOOGLE_CLOUD_PROJECT"),
    PUBSUB_TOPIC_NAME: requiredString("PUBSUB_TOPIC_NAME"),
    PUBSUB_MODE: mode,
    GCS_EMULATOR_HOST: process.env.GCS_EMULATOR_HOST?.trim() || undefined,
    INGEST_ASSET_BUCKET: process.env.INGEST_ASSET_BUCKET?.trim() || undefined,
    INGEST_INPUT_URI: process.env.INGEST_INPUT_URI?.trim() || undefined,
    INGEST_TARGET_CHUNK_TOKENS: optionalPositiveInt("INGEST_TARGET_CHUNK_TOKENS", 6000),
    INGEST_RESERVED_OUTPUT_TOKENS: optionalPositiveInt("INGEST_RESERVED_OUTPUT_TOKENS", 512),
    INGEST_PRIORITY: optionalPriority("INGEST_PRIORITY", "normal"),
    INGEST_TOPIC_PREFIX: optionalString("INGEST_TOPIC_PREFIX", "topic:ingest"),
  };

  if (mode === "emulator") {
    env.PUBSUB_EMULATOR_HOST = requiredString("PUBSUB_EMULATOR_HOST");
  }
  if (mode === "gcp") {
    env.PUBSUB_ACCESS_TOKEN = requiredString("PUBSUB_ACCESS_TOKEN");
  }

  return env;
}

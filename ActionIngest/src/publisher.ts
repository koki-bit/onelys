import { Buffer } from "node:buffer";
import type { IngestEnv } from "./env.js";
import type { OrganizeChunkJob, OrganizeEnvelope } from "./types.js";

export async function publishChunkJobs(env: IngestEnv, jobs: OrganizeChunkJob[]): Promise<void> {
  if (jobs.length === 0) {
    return;
  }

  if (env.PUBSUB_MODE === "emulator") {
    await publishToEmulator(env, jobs);
    return;
  }

  await publishToGcp(env, jobs);
}

function buildEnvelope(env: IngestEnv, job: OrganizeChunkJob): OrganizeEnvelope {
  return {
    schemaVersion: "1",
    type: "organize.ingest.received",
    traceId: `ingest:${job.batchId}:${job.threadId}:${job.chunkIndex}`,
    workspaceId: env.INGEST_WORKSPACE_ID,
    topicId: `${env.INGEST_TOPIC_PREFIX}:${job.threadId}`,
    idempotencyKey: `type:organize.ingest.received/threadId:${job.threadId}/chunkId:${job.chunkId}`,
    emittedAt: new Date().toISOString(),
    payload: job,
  };
}

async function publishToEmulator(env: IngestEnv, jobs: OrganizeChunkJob[]) {
  const host = env.PUBSUB_EMULATOR_HOST;
  if (!host) {
    throw new Error("PUBSUB_EMULATOR_HOST is required");
  }

  const messages = jobs.map((job) => {
    const envelope = buildEnvelope(env, job);
    return {
      data: Buffer.from(JSON.stringify(envelope), "utf8").toString("base64"),
      attributes: {
        type: envelope.type,
        schemaVersion: envelope.schemaVersion,
        workspaceId: envelope.workspaceId,
        topicId: envelope.topicId,
        inputId: job.inputId,
        batchId: job.batchId,
        conversationId: job.conversationId,
        threadId: job.threadId,
        chunkId: job.chunkId,
      },
    };
  });

  const response = await fetch(
    `http://${host}/v1/projects/${env.GOOGLE_CLOUD_PROJECT}/topics/${env.PUBSUB_TOPIC_NAME}:publish`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({ messages }),
    },
  );

  if (!response.ok) {
    throw new Error(`Pub/Sub emulator publish failed with ${response.status}: ${await response.text()}`);
  }
}

async function publishToGcp(env: IngestEnv, jobs: OrganizeChunkJob[]) {
  const accessToken = env.PUBSUB_ACCESS_TOKEN;
  if (!accessToken) {
    throw new Error("PUBSUB_ACCESS_TOKEN is required");
  }

  for (const job of jobs) {
    const envelope = buildEnvelope(env, job);
    const response = await fetch(
      `https://pubsub.googleapis.com/v1/projects/${env.GOOGLE_CLOUD_PROJECT}/topics/${env.PUBSUB_TOPIC_NAME}:publish`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          messages: [
            {
              data: Buffer.from(JSON.stringify(envelope), "utf8").toString("base64"),
              attributes: {
                type: envelope.type,
                schemaVersion: envelope.schemaVersion,
                workspaceId: envelope.workspaceId,
                topicId: envelope.topicId,
                inputId: job.inputId,
                batchId: job.batchId,
                conversationId: job.conversationId,
                threadId: job.threadId,
                chunkId: job.chunkId,
              },
            },
          ],
        }),
      },
    );

    if (!response.ok) {
      throw new Error(`Pub/Sub publish failed with ${response.status}: ${await response.text()}`);
    }
  }
}

import { readFile } from "node:fs/promises";

export async function loadInputSource(input: string): Promise<string> {
  if (input.startsWith("gs://")) {
    return loadFromGcsUri(input);
  }
  if (input.startsWith("http://") || input.startsWith("https://")) {
    return loadFromHttp(input);
  }
  return readFile(input, "utf8");
}

async function loadFromHttp(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`failed to fetch input from ${url}: ${response.status}`);
  }
  return response.text();
}

async function loadFromGcsUri(uri: string): Promise<string> {
  const { bucket, object } = parseGsUri(uri);
  const token = await getGoogleAccessToken();
  const response = await fetch(
    `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(object)}?alt=media`,
    {
      headers: {
        authorization: `Bearer ${token}`,
      },
    },
  );
  if (!response.ok) {
    throw new Error(`failed to fetch GCS object ${uri}: ${response.status}`);
  }
  return response.text();
}

async function getGoogleAccessToken(): Promise<string> {
  const envToken = process.env.PUBSUB_ACCESS_TOKEN;
  if (typeof envToken === "string" && envToken.trim().length > 0) {
    return envToken.trim();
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
  const data = await response.json() as { access_token?: string };
  if (typeof data.access_token !== "string" || data.access_token.length === 0) {
    throw new Error("metadata server did not return access_token");
  }
  return data.access_token;
}

function parseGsUri(uri: string): { bucket: string; object: string } {
  const withoutScheme = uri.slice("gs://".length);
  const firstSlash = withoutScheme.indexOf("/");
  if (firstSlash <= 0 || firstSlash === withoutScheme.length - 1) {
    throw new Error(`invalid gs:// URI: ${uri}`);
  }
  return {
    bucket: withoutScheme.slice(0, firstSlash),
    object: withoutScheme.slice(firstSlash + 1),
  };
}

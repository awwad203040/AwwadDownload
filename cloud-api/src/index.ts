import http from "node:http";
import { createCloudApiHandler, type DocumentStore, type FirestoreFields } from "./app";

const PROJECT_ID = process.env.GOOGLE_CLOUD_PROJECT || process.env.GCP_PROJECT || "bamboo-bonito-d6t0w";
const DATABASE_ID = process.env.FIRESTORE_DATABASE_ID || "awwad-download-db";
const PORT = Number.parseInt(process.env.PORT || "8080", 10) || 8080;
const GITHUB_REPO = process.env.GITHUB_OTA_REPO || "awwad203040/AwwadDownload";
const GITHUB_OTA_TOKEN = (process.env.GITHUB_OTA_TOKEN || "").trim();

const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || "").trim();
const ADMIN_PASSWORD_HASH = (process.env.ADMIN_PASSWORD_HASH || "").trim();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const ADMIN_TOKEN_SECRET = (process.env.ADMIN_TOKEN_SECRET || "").trim();
const ADMIN_TOKEN_TTL_SECONDS = Number.parseInt(process.env.ADMIN_TOKEN_TTL_SECONDS || "43200", 10) || 43200;

let cachedAccessToken = "";
let accessTokenExpiry = 0;

async function getGcpAccessToken(): Promise<string> {
  if (cachedAccessToken && Date.now() < accessTokenExpiry) {
    return cachedAccessToken;
  }
  const envToken = process.env.GCP_ACCESS_TOKEN;
  if (envToken) return envToken;

  const res = await fetch(
    "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
    {
      headers: { "Metadata-Flavor": "Google" },
      signal: AbortSignal.timeout(4000),
    },
  );
  if (!res.ok) {
    throw new Error(`Metadata token request failed with ${res.status}`);
  }
  const data = (await res.json()) as { access_token: string; expires_in: number };
  cachedAccessToken = data.access_token;
  accessTokenExpiry = Date.now() + Math.max(60, (data.expires_in || 300) - 60) * 1000;
  return cachedAccessToken;
}

function firestoreDocUrl(docPath: string): string {
  return `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents/${docPath}`;
}

const firestoreStore: DocumentStore = {
  async get(docPath: string): Promise<FirestoreFields | null> {
    const token = await getGcpAccessToken();
    const res = await fetch(firestoreDocUrl(docPath), {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(12_000),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Firestore GET ${docPath} failed: ${res.status}`);
    const data = (await res.json()) as { fields?: FirestoreFields };
    return data.fields ?? null;
  },

  async set(docPath: string, fields: FirestoreFields): Promise<void> {
    const token = await getGcpAccessToken();
    const res = await fetch(firestoreDocUrl(docPath), {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ fields }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Firestore PATCH ${docPath} failed: ${res.status} ${text.slice(0, 200)}`);
    }
  },

  async list(collectionPath: string): Promise<Array<{ name: string; fields: FirestoreFields }>> {
    const token = await getGcpAccessToken();
    const res = await fetch(`${firestoreDocUrl(collectionPath)}?pageSize=200`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`Firestore LIST ${collectionPath} failed: ${res.status}`);
    const data = (await res.json()) as { documents?: Array<{ name: string; fields?: FirestoreFields }> };
    return (data.documents || []).map((d) => ({ name: d.name, fields: d.fields ?? {} }));
  },

  async delete(docPath: string): Promise<void> {
    const token = await getGcpAccessToken();
    const res = await fetch(firestoreDocUrl(docPath), {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok && res.status !== 404) {
      throw new Error(`Firestore DELETE ${docPath} failed: ${res.status}`);
    }
  },
};

const handler = createCloudApiHandler({
  projectId: PROJECT_ID,
  databaseId: DATABASE_ID,
  repo: GITHUB_REPO,
  githubOtaToken: GITHUB_OTA_TOKEN,
  authEnv: {
    adminEmail: ADMIN_EMAIL,
    adminPasswordHash: ADMIN_PASSWORD_HASH,
    adminPassword: ADMIN_PASSWORD,
    tokenSecret: ADMIN_TOKEN_SECRET,
    tokenTtlSeconds: ADMIN_TOKEN_TTL_SECONDS,
  },
  store: firestoreStore,
});

const server = http.createServer(handler);
server.listen(PORT, "0.0.0.0", () => {
  console.log(
    `[cloud-api] listening on :${PORT} (project=${PROJECT_ID}, db=${DATABASE_ID}, adminEnv=${Boolean(ADMIN_EMAIL && (ADMIN_PASSWORD_HASH || ADMIN_PASSWORD))}, privateOta=${Boolean(GITHUB_OTA_TOKEN)})`,
  );
});

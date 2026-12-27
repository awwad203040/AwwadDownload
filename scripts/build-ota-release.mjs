import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const repo = "awwad203040/AwwadDownload";
const releaseTag = process.env.OTA_RELEASE_TAG;
const runtimeVersion = process.env.OTA_RUNTIME_VERSION;
const exportDir = path.resolve(process.cwd(), process.env.OTA_EXPORT_DIR ?? "dist-ota");
const outputDir = path.resolve(process.cwd(), process.env.OTA_RELEASE_ASSET_DIR ?? "release-ota");

if (!releaseTag || !runtimeVersion) {
  throw new Error("OTA_RELEASE_TAG and OTA_RUNTIME_VERSION are required.");
}

const metadata = JSON.parse(await readFile(path.join(exportDir, "metadata.json"), "utf8"));
const platformMetadata = metadata.fileMetadata?.android;
if (!platformMetadata?.bundle || !Array.isArray(platformMetadata.assets)) {
  throw new Error("Expo export metadata is missing Android bundle or asset entries.");
}

const publicConfigRaw = execFileSync("pnpm", ["exec", "expo", "config", "--json", "--type", "public"], {
  cwd: process.cwd(),
  env: process.env,
  encoding: "utf8",
});
const publicExpoConfig = JSON.parse(publicConfigRaw);
if (!publicExpoConfig?.scheme || !publicExpoConfig?.android?.package) {
  throw new Error("Public Expo config is missing required scheme or android.package.");
}

await rm(outputDir, { recursive: true, force: true });
await mkdir(outputDir, { recursive: true });

const assetBaseUrl = `https://github.com/${repo}/releases/download/${encodeURIComponent(releaseTag)}`;
const mimeTypes = {
  hbc: "application/javascript",
  js: "application/javascript",
  json: "application/json",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  xml: "application/xml",
  ttf: "font/ttf",
  otf: "font/otf",
  woff: "font/woff",
  woff2: "font/woff2",
};

async function createAsset(entry, { launch = false } = {}) {
  const relativePath = entry.path ?? entry;
  if (typeof relativePath !== "string") {
    throw new Error(`Invalid Expo asset path: ${JSON.stringify(entry)}`);
  }

  const sourcePath = path.resolve(exportDir, relativePath);
  const relative = path.relative(exportDir, sourcePath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Export asset escaped the export directory: ${relativePath}`);
  }
  const sourceStat = await stat(sourcePath);
  if (!sourceStat.isFile()) {
    throw new Error(`Export asset is not a file: ${relativePath}`);
  }

  const bytes = await readFile(sourcePath);
  const sha256 = createHash("sha256").update(bytes).digest();
  const sha256Hex = sha256.toString("hex");
  const extension = launch
    ? path.extname(relativePath).replace(/^\./, "") || "hbc"
    : String(entry.ext ?? (path.extname(relativePath).replace(/^\./, "") || "bin")).replace(/^\./, "");
  const filename = `${launch ? "launch" : "asset"}-${sha256Hex}.${extension}`;
  await copyFile(sourcePath, path.join(outputDir, filename));

  const contentType = launch ? "application/javascript" : mimeTypes[extension.toLowerCase()] ?? "application/octet-stream";
  const asset = {
    hash: sha256.toString("base64url"),
    key: createHash("md5").update(bytes).digest("hex"),
    contentType,
    fileExtension: launch ? ".bundle" : `.${extension}`,
    url: `${assetBaseUrl}/${encodeURIComponent(filename)}`,
  };
  return asset;
}

const launchAsset = await createAsset(platformMetadata.bundle, { launch: true });
const assets = await Promise.all(
  platformMetadata.assets.map((entry) => createAsset(entry)),
);

const manifest = {
  id: randomUUID(),
  createdAt: new Date().toISOString(),
  runtimeVersion,
  launchAsset,
  assets,
  metadata: {},
  extra: {
    expoClient: publicExpoConfig,
  },
};

const manifestFilename = process.env.OTA_MANIFEST_FILENAME || "expo-update-manifest.json";
await writeFile(
  path.join(outputDir, manifestFilename),
  JSON.stringify(manifest),
);
console.log(
  `Prepared Android OTA manifest ${manifest.id} (${manifestFilename}) for runtime ${runtimeVersion} with ${assets.length} assets.`,
);

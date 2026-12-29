import { build } from "esbuild";
import { execSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function getCommitSha() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.trim();
  try {
    return execSync("git rev-parse HEAD", { cwd: dir, stdio: ["ignore", "pipe", "ignore"] })
      .toString("utf8")
      .trim();
  } catch {
    return "local";
  }
}

await Promise.all([
  build({
    entryPoints: [path.join(dir, "src/main.ts")],
    bundle: true,
    platform: "node",
    target: "node20",
    format: "cjs",
    external: ["electron"],
    outfile: path.join(dir, "dist/main.cjs"),
  }),
  build({
    entryPoints: [path.join(dir, "src/preload.ts")],
    bundle: true,
    platform: "node",
    target: "node20",
    format: "cjs",
    external: ["electron"],
    outfile: path.join(dir, "dist/preload.cjs"),
  }),
  build({
    entryPoints: [path.join(dir, "src/renderer-bundle.ts")],
    bundle: true,
    platform: "browser",
    target: "chrome124",
    format: "iife",
    outfile: path.join(dir, "dist/renderer.js"),
  }),
]);

const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
const buildMeta = {
  version: String(pkg.version || "2.0.0"),
  commitSha: getCommitSha(),
  builtAt: new Date().toISOString(),
  mainSha256: sha256File(path.join(dir, "dist/main.cjs")),
  preloadSha256: sha256File(path.join(dir, "dist/preload.cjs")),
  rendererSha256: sha256File(path.join(dir, "dist/renderer.js")),
  htmlSha256: sha256File(path.join(dir, "renderer/index.html")),
};
fs.writeFileSync(path.join(dir, "dist/build-meta.json"), JSON.stringify(buildMeta, null, 2), "utf8");

console.log(`Desktop bundles built cleanly (v${buildMeta.version}, ${buildMeta.commitSha.slice(0, 7)}).`);

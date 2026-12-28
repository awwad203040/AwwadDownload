import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));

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

console.log("Desktop bundles built cleanly.");

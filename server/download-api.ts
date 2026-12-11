import express from "express";
import { registerDownloadRoutes } from "./downloads";
import { registerUpdateRoutes } from "./updates";

const latestApk = "https://github.com/awwad203040/AwwadDownload/releases/latest/download/Awwad.Download.apk";
const app = express();
registerDownloadRoutes(app);
registerUpdateRoutes(app);
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, build: process.env.APP_BUILD_SHA || "unidentified", postDownloadRoutes: "retired" });
});
app.get("/download/latest.apk", (_req, res) => {
  res.set("Cache-Control", "no-store").redirect(302, latestApk);
});
app.listen(Number(process.env.PORT || 3000), "0.0.0.0");

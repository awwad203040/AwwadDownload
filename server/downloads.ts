import type { Express, Request, Response } from "express";

const RETIRED_MESSAGE = "التنزيل الوسيط عبر الخادم متوقف. افتح المنشور في المنصة واستخدم خيار الحفظ الرسمي إن كان متاحًا، ثم استورد ملف الفيديو من جهازك.";

function retired(_req: Request, res: Response) {
  return res.status(410).json({ message: RETIRED_MESSAGE, code: "LOCAL_IMPORT_ONLY" });
}

/**
 * Compatibility tombstones only. These routes deliberately perform no URL inspection,
 * network access, file handling, logging of request bodies, or media extraction.
 */
export function registerDownloadRoutes(app: Express) {
  app.post("/api/video/info", retired);
  app.post("/api/downloads", retired);
  app.get("/api/downloads/:id", retired);
  app.get("/api/downloads/:id/file", retired);
}

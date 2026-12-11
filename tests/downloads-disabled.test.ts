import type { Express, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { registerDownloadRoutes } from "../server/downloads";

type Route = (req: Request, res: Response) => unknown;

describe("retired media download routes", () => {
  it.each([
    ["POST", "/api/video/info"],
    ["POST", "/api/downloads"],
    ["GET", "/api/downloads/:id"],
    ["GET", "/api/downloads/:id/file"],
  ])("returns 410 for %s %s", (method, path) => {
    const routes = new Map<string, Route>();
    const app = {
      post: (route: string, handler: Route) => { routes.set(`POST ${route}`, handler); },
      get: (route: string, handler: Route) => { routes.set(`GET ${route}`, handler); },
    } as unknown as Express;
    registerDownloadRoutes(app);

    const handler = routes.get(`${method} ${path}`);
    expect(handler).toBeDefined();
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() } as unknown as Response;
    handler!({} as Request, res);
    expect(res.status).toHaveBeenCalledWith(410);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: "LOCAL_IMPORT_ONLY", message: expect.stringMatching(/متوقف/) }));
  });
});

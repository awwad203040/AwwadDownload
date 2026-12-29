import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("awwadPC", {
  getBootstrap: () => ipcRenderer.invoke("app:getBootstrap"),
  readClipboard: () => ipcRenderer.invoke("app:readClipboard"),
  openExternal: (url: string) => ipcRenderer.invoke("app:openExternal", url),
  openDownloadDir: () => ipcRenderer.invoke("app:openDownloadDir"),
  chooseDownloadDir: () => ipcRenderer.invoke("app:chooseDownloadDir"),
  setBrowserCookies: (val: string) => ipcRenderer.invoke("app:setBrowserCookies", val),
  openFile: (filePath: string) => ipcRenderer.invoke("app:openFile", filePath),
  showInFolder: (filePath: string) => ipcRenderer.invoke("app:showInFolder", filePath),
  deleteHistoryItem: (id: string, deleteFile = false) => ipcRenderer.invoke("app:deleteHistoryItem", id, deleteFile),
  notify: (title: string, body: string) => ipcRenderer.invoke("app:notify", { title, body }),
  getAdminSession: () => ipcRenderer.invoke("admin:getSession"),
  saveAdminSession: (session: { token: string; email: string; expiresAt: string }) =>
    ipcRenderer.invoke("admin:saveSession", session),
  clearAdminSession: () => ipcRenderer.invoke("admin:clearSession"),
  inspectVideo: (url: string) => ipcRenderer.invoke("video:inspect", url),
  downloadVideo: (params: { url: string; title: string; platform: string; quality: string }) =>
    ipcRenderer.invoke("video:download", params),
  cancelDownload: () => ipcRenderer.invoke("video:cancel"),
  importLocalVideo: () => ipcRenderer.invoke("video:importLocal"),
  updateEngine: () => ipcRenderer.invoke("engine:update"),
  checkAppUpdate: () => ipcRenderer.invoke("app-update:check"),
  applyAppUpdate: () => ipcRenderer.invoke("app-update:apply"),
  getAppUpdateStatus: () => ipcRenderer.invoke("app-update:getStatus"),
  onAppUpdateStatus: (cb: (status: Record<string, unknown>) => void) => {
    const listener = (_event: unknown, status: Record<string, unknown>) => cb(status);
    ipcRenderer.on("app-update:status", listener);
    return () => ipcRenderer.removeListener("app-update:status", listener);
  },
  onDownloadProgress: (cb: (data: { percent: number; line: string }) => void) => {
    const listener = (_event: unknown, data: { percent: number; line: string }) => cb(data);
    ipcRenderer.on("download:progress", listener);
    return () => ipcRenderer.removeListener("download:progress", listener);
  },
});

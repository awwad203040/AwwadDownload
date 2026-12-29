import {
  activationStatusLabel,
  allowedPlatformsLabel,
  buildUserToAdminWhatsAppUrl,
  cleanWhatsAppDisplayPhone,
  DEFAULT_ADVERTISER_WHATSAPP,
  DEFAULT_APP_CONTROL_CONFIG,
  formatDurationDaysLabel,
  isAdCurrentlyVisible,
  isVideoMediaUrl,
  normalizeAppControlConfig,
  normalizeWhatsAppDigits,
  parseBlockedUrlsInput,
  parseKeywordsInput,
  parsePhrasesInput,
  remainingAdTimeLabel,
  shortDeviceCode,
  VIDEO_CATEGORY_CATALOG,
  type ActivationRequestRecord,
  type AdBannerItem,
  type AdminDashboardStats,
  type AppControlConfig,
  type BroadcastMessage,
  type DeviceConversation,
  type PublicActivationState,
  type VideoCategoryKey,
  type VideoDownloadPolicy,
} from "../../shared/app-control";
import {
  BLOCKED_CONTENT_BUTTON_LABEL,
  BLOCKED_CONTENT_CARD_TITLE,
  checkContentSafety,
  INAPPROPRIATE_CONTENT_MESSAGE,
} from "../../shared/content-safety";

type BootstrapData = {
  apiBaseUrl: string;
  appVersion: string;
  deviceId: string;
  downloadDir: string;
  browserCookies: string;
  history: HistoryItem[];
  engineVersion: string;
};

type HistoryItem = {
  id: string;
  title: string;
  sourceUrl: string;
  platform: string;
  quality: string;
  filePath: string;
  sizeBytes?: number;
  createdAt: string;
  mediaKind: "video" | "audio";
};

type InspectedVideo = {
  title: string;
  duration: number | null;
  thumbnail: string;
  uploader: string;
  platform: string;
  resolvedUrl: string;
  qualities: Array<{ id: string; label: string; isAudio?: boolean }>;
};

type AdminSession = { token: string; email: string; expiresAt: string };

declare global {
  interface Window {
    awwadPC: {
      getBootstrap(): Promise<BootstrapData>;
      readClipboard(): Promise<string>;
      openExternal(url: string): Promise<void>;
      openDownloadDir(): Promise<void>;
      chooseDownloadDir(): Promise<string | null>;
      setBrowserCookies(val: string): Promise<string>;
      openFile(filePath: string): Promise<boolean>;
      showInFolder(filePath: string): Promise<boolean>;
      deleteHistoryItem(id: string, deleteFile?: boolean): Promise<HistoryItem[]>;
      notify(title: string, body: string): Promise<boolean>;
      getAdminSession(): Promise<AdminSession | null>;
      saveAdminSession(session: AdminSession): Promise<boolean>;
      clearAdminSession(): Promise<boolean>;
      inspectVideo(url: string): Promise<{ ok: boolean; blocked?: boolean; policyBlocked?: boolean; error?: string; video?: InspectedVideo }>;
      downloadVideo(params: { url: string; title: string; platform: string; quality: string; duration?: number | null }): Promise<{
        ok: boolean;
        blocked?: boolean;
        policyBlocked?: boolean;
        canceled?: boolean;
        error?: string;
        item?: HistoryItem;
        history?: HistoryItem[];
      }>;
      cancelDownload(): Promise<boolean>;
      importLocalVideo(): Promise<{
        ok: boolean;
        canceled?: boolean;
        blocked?: boolean;
        policyBlocked?: boolean;
        error?: string;
        item?: HistoryItem;
        history?: HistoryItem[];
      }>;
      updateEngine(): Promise<{ ok: boolean; version?: string; error?: string }>;
      checkAppUpdate(): Promise<{ status: string; progress?: number; message?: string; version?: string }>;
      applyAppUpdate(): Promise<{ ok: boolean; applied?: string; error?: string }>;
      getAppUpdateStatus(): Promise<{ status: string; progress?: number; message?: string; version?: string }>;
      onAppUpdateStatus(cb: (status: { status: string; progress?: number; message?: string; version?: string }) => void): () => void;
      onDownloadProgress(cb: (data: { percent: number; line: string }) => void): () => void;
    };
  }
}

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function esc(str: string): string {
  return String(str || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] || c));
}

function fmtSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function fmtDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return d.toLocaleString("ar-EG", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return iso.slice(0, 16);
  }
}

let apiBase = "https://awwad-download-api-546679920648.europe-west2.run.app";
let deviceId = "";
let historyItems: HistoryItem[] = [];
let publicConfig: AppControlConfig = DEFAULT_APP_CONTROL_CONFIG;
let broadcasts: BroadcastMessage[] = [];
let userConversation: DeviceConversation | null = null;
let adminSession: AdminSession | null = null;
let adminConfig: AppControlConfig | null = null;
let editingAdminAdId: string | null = null;

let currentInspected: InspectedVideo | null = null;
let selectedQuality = "best";
let isBusy = false;
let adSlideIndex = 0;
let adTimer: ReturnType<typeof setInterval> | null = null;

const seenBroadcasts = new Set<string>();
const seenReplies = new Set<string>();

function switchMainTab(tabName: string) {
  document.querySelectorAll(".nav-tab").forEach((b) => {
    b.classList.toggle("active", (b as HTMLElement).dataset.tab === tabName);
  });
  document.querySelectorAll(".tab-pane").forEach((pane) => {
    pane.classList.toggle("active", pane.id === `tab-${tabName}`);
  });
  if (tabName === "community") {
    void refreshCommunity(true);
  }
}

function showBlockedCard() {
  currentInspected = null;
  el("previewSlot").style.display = "none";
  el("downloadErrorSlot").style.display = "none";
  el("downloadStatusSlot").style.display = "none";
  el("primaryActionRow").style.display = "none";
  const slot = el("blockedCardSlot");
  slot.style.display = "block";
  slot.innerHTML = `
    <div class="blocked-card">
      <h3>${esc(BLOCKED_CONTENT_CARD_TITLE)}</h3>
      <p>${esc(INAPPROPRIATE_CONTENT_MESSAGE)}</p>
      <button class="blocked-btn" disabled>${esc(BLOCKED_CONTENT_BUTTON_LABEL)}</button>
    </div>
  `;
}

function showPolicyBlockedCard(reason: string) {
  currentInspected = null;
  el("previewSlot").style.display = "none";
  el("downloadErrorSlot").style.display = "none";
  el("downloadStatusSlot").style.display = "none";
  el("primaryActionRow").style.display = "none";
  const slot = el("blockedCardSlot");
  slot.style.display = "block";
  slot.innerHTML = `
    <div class="blocked-card" style="background:#fffbeb;border-color:#fcd34d">
      <h3 style="color:#92400e">هذا النوع من الفيديوهات غير مسموح</h3>
      <p style="color:#78350f">${esc(reason || "تحميل هذا النوع من الفيديوهات غير مسموح به حاليًا حسب إعدادات إدارة التطبيق.")}</p>
      <button class="blocked-btn" disabled>التحميل غير مسموح حسب إعدادات الإدارة</button>
    </div>
  `;
}

function clearBlockedCard() {
  el("blockedCardSlot").style.display = "none";
  el("blockedCardSlot").innerHTML = "";
  el("primaryActionRow").style.display = "flex";
}

function setError(msg: string) {
  const box = el("downloadErrorSlot");
  if (!msg) {
    box.style.display = "none";
    box.textContent = "";
    return;
  }
  box.style.display = "block";
  box.textContent = msg;
}

function setStatus(msg: string) {
  const box = el("downloadStatusSlot");
  if (!msg) {
    box.style.display = "none";
    box.textContent = "";
    return;
  }
  box.style.display = "block";
  box.textContent = msg;
}

function renderPreview() {
  const slot = el("previewSlot");
  const inspectBtn = el("inspectBtn");
  const downloadBtn = el("downloadBtn");
  if (!currentInspected) {
    slot.style.display = "none";
    slot.innerHTML = "";
    inspectBtn.style.display = "inline-flex";
    downloadBtn.style.display = "none";
    return;
  }
  const vp = publicConfig.videoPolicy;
  const allowedQualities = currentInspected.qualities.filter((q) => {
    if (!vp?.enabled) return true;
    if (q.isAudio && !vp.allowAudio) return false;
    if (!q.isAudio && !vp.allowVideo) return false;
    return true;
  });
  if (allowedQualities.length > 0 && !allowedQualities.some((q) => q.id === selectedQuality)) {
    selectedQuality = allowedQualities[0].id;
  }
  inspectBtn.style.display = "none";
  downloadBtn.style.display = allowedQualities.length > 0 ? "inline-flex" : "none";
  const selLabel = allowedQualities.find((q) => q.id === selectedQuality)?.label || "أفضل جودة";
  downloadBtn.textContent = `تحميل (${selLabel})`;
  slot.style.display = "block";
  slot.innerHTML = `
    <div class="preview-box">
      ${currentInspected.thumbnail ? `<img src="${esc(currentInspected.thumbnail)}" alt="" />` : ""}
      <div style="flex:1">
        <div style="display:flex;gap:6px;margin-bottom:5px">
          <span class="pill ok">${esc(currentInspected.platform)}</span>
          ${currentInspected.uploader ? `<span class="pill">${esc(currentInspected.uploader)}</span>` : ""}
        </div>
        <strong style="font-size:14px;display:block">${esc(currentInspected.title)}</strong>
        <div class="quality-row">
          ${allowedQualities
            .map(
              (q) =>
                `<button class="q-chip ${q.id === selectedQuality ? "active" : ""}" data-q="${esc(q.id)}">${esc(q.label)}</button>`,
            )
            .join("")}
        </div>
      </div>
    </div>
  `;
  slot.querySelectorAll<HTMLButtonElement>(".q-chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedQuality = btn.dataset.q || "best";
      renderPreview();
    });
  });
}

function openAdModal(ad: AdBannerItem) {
  void fetch(`${apiBase}/api/ad-click/${encodeURIComponent(ad.id)}`, { method: "POST" }).catch(() => undefined);
  el("adModalTitle").textContent = ad.title;
  const waPhone = cleanWhatsAppDisplayPhone(ad.contactPhone || DEFAULT_ADVERTISER_WHATSAPP);
  const waDigits = normalizeWhatsAppDigits(waPhone);
  const banners = Array.from(new Set([...(ad.banners || []), ...(ad.imageUrl ? [ad.imageUrl] : [])].filter(Boolean)));
  const flashIsVideo = Boolean(ad.flashMediaUrl) && (ad.adType === "video" || isVideoMediaUrl(ad.flashMediaUrl));

  let mediaHtml = "";
  if (flashIsVideo) {
    mediaHtml += `<video class="modal-media" src="${esc(ad.flashMediaUrl)}" controls autoplay></video>`;
  } else if (ad.flashMediaUrl) {
    mediaHtml += `<img class="modal-media" src="${esc(ad.flashMediaUrl)}" alt="" />`;
  }
  for (const b of banners) {
    mediaHtml += `<img class="modal-media" src="${esc(b)}" alt="" />`;
  }

  const body = el("adModalBody");
  body.innerHTML = `
    ${mediaHtml}
    ${ad.subtitle ? `<p style="margin:0;font-weight:800;font-size:14px">${esc(ad.subtitle)}</p>` : ""}
    ${ad.fullDescription ? `<p style="margin:0;white-space:pre-line;line-height:1.8;font-size:13.5px">${esc(ad.fullDescription)}</p>` : ""}
    ${ad.promoCode ? `<div class="ok-box">كود الخصم: <strong>${esc(ad.promoCode)}</strong></div>` : ""}
    <div class="url-row">
      ${ad.targetUrl ? `<button id="adOpenLinkBtn" class="btn btn-primary" style="flex:1">${esc(ad.ctaText || "فتح رابط الإعلان")}</button>` : ""}
      <button id="adOpenWaBtn" class="btn btn-approve" style="flex:1">التواصل عبر واتساب: <span dir="ltr">${esc(waPhone)}</span></button>
    </div>
  `;
  body.querySelector("#adOpenLinkBtn")?.addEventListener("click", () => {
    void window.awwadPC.openExternal(ad.targetUrl);
  });
  body.querySelector("#adOpenWaBtn")?.addEventListener("click", () => {
    const msg = encodeURIComponent(`مرحبًا، أتواصل بخصوص الإعلان: ${ad.title}`);
    void window.awwadPC.openExternal(`https://wa.me/${waDigits}?text=${msg}`);
  });
  el("adViewModal").classList.add("open");
}

function renderAdCarouselInto(slotId: string) {
  const slot = el(slotId);
  const activeAds = publicConfig.showAdsBanner
    ? publicConfig.ads.filter((ad) => isAdCurrentlyVisible(ad) && ad.placement === "top")
    : [];
  if (activeAds.length === 0) {
    slot.innerHTML = "";
    return;
  }
  const idx = ((adSlideIndex % activeAds.length) + activeAds.length) % activeAds.length;
  const ad = activeAds[idx];
  const thumb = ad.imageUrl || ad.banners?.[0] || "";
  const waPhone = cleanWhatsAppDisplayPhone(ad.contactPhone || DEFAULT_ADVERTISER_WHATSAPP);
  const waDigits = normalizeWhatsAppDigits(waPhone);

  slot.innerHTML = `
    <div class="ad-card" style="background:${esc(ad.accentColor || "#0F5C4E")}">
      <div class="ad-top">
        ${thumb ? `<img class="ad-thumb" src="${esc(thumb)}" alt="" />` : ""}
        <div class="ad-copy">
          <span class="ad-badge">${esc(ad.badgeText || "إعلان")}</span>
          <h3 class="ad-title">${esc(ad.title)}</h3>
          ${ad.subtitle ? `<p class="ad-sub">${esc(ad.subtitle)}</p>` : ""}
        </div>
        <span class="ad-cta">${esc(ad.ctaText || "عرض الإعلان")}</span>
      </div>
      <div class="ad-wa-bar">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <span style="font-size:12px;font-weight:800">التواصل عبر واتساب</span>
          <span class="ad-wa-num">${esc(waPhone)}</span>
        </div>
        <button class="ad-wa-btn" type="button">مراسلة</button>
      </div>
    </div>
    ${
      activeAds.length > 1
        ? `<div class="ad-controls">
            <button class="ad-nav-btn" data-dir="prev" title="السابق">›</button>
            <div class="ad-dots">
              ${activeAds.map((_, i) => `<button class="ad-dot ${i === idx ? "active" : ""}" data-dot="${i}"></button>`).join("")}
            </div>
            <span class="muted">${idx + 1} / ${activeAds.length}</span>
            <button class="ad-nav-btn" data-dir="next" title="التالي">‹</button>
          </div>`
        : ""
    }
  `;

  slot.querySelector(".ad-card")?.addEventListener("click", () => openAdModal(ad));
  slot.querySelector(".ad-wa-btn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    const msg = encodeURIComponent(`مرحبًا، أتواصل بخصوص الإعلان: ${ad.title}`);
    void window.awwadPC.openExternal(`https://wa.me/${waDigits}?text=${msg}`);
  });
  slot.querySelector('[data-dir="prev"]')?.addEventListener("click", () => {
    adSlideIndex = (adSlideIndex - 1 + activeAds.length) % activeAds.length;
    renderAllAds();
  });
  slot.querySelector('[data-dir="next"]')?.addEventListener("click", () => {
    adSlideIndex = (adSlideIndex + 1) % activeAds.length;
    renderAllAds();
  });
  slot.querySelectorAll<HTMLButtonElement>("[data-dot]").forEach((dot) => {
    dot.addEventListener("click", () => {
      adSlideIndex = Number(dot.dataset.dot || "0");
      renderAllAds();
    });
  });
}

function renderAllAds() {
  renderAdCarouselInto("homeAdSlot");
  renderAdCarouselInto("communityAdSlot");
}

function startAdAutoSlide() {
  if (adTimer) clearInterval(adTimer);
  adTimer = setInterval(() => {
    const count = publicConfig.ads.filter((a) => isAdCurrentlyVisible(a) && a.placement === "top").length;
    if (count > 1) {
      adSlideIndex = (adSlideIndex + 1) % count;
      renderAllAds();
    }
  }, 3000);
}

function renderHistory() {
  const list = el("historyList");
  if (historyItems.length === 0) {
    list.innerHTML = `<p class="muted">لا توجد فيديوهات محمّلة بعد.</p>`;
    return;
  }
  list.innerHTML = historyItems
    .map(
      (item) => `
      <div class="list-item">
        <div class="row-between">
          <strong style="font-size:13.5px">${esc(item.title)}</strong>
          <div style="display:flex;gap:6px">
            <span class="pill ok">${esc(item.platform)}</span>
            <span class="pill">${esc(item.quality)}</span>
            ${item.sizeBytes ? `<span class="pill">${esc(fmtSize(item.sizeBytes))}</span>` : ""}
          </div>
        </div>
        <div class="row-between">
          <span class="muted">${esc(fmtDate(item.createdAt))}</span>
          <div style="display:flex;gap:6px">
            <button class="chip-btn" data-open="${esc(item.filePath)}">تشغيل</button>
            <button class="chip-btn" data-folder="${esc(item.filePath)}">عرض في المجلد</button>
            <button class="btn btn-danger" style="padding:5px 10px;font-size:11.5px" data-del="${esc(item.id)}">حذف</button>
          </div>
        </div>
      </div>
    `,
    )
    .join("");

  list.querySelectorAll<HTMLButtonElement>("[data-open]").forEach((b) =>
    b.addEventListener("click", () => void window.awwadPC.openFile(b.dataset.open || "")),
  );
  list.querySelectorAll<HTMLButtonElement>("[data-folder]").forEach((b) =>
    b.addEventListener("click", () => void window.awwadPC.showInFolder(b.dataset.folder || "")),
  );
  list.querySelectorAll<HTMLButtonElement>("[data-del]").forEach((b) =>
    b.addEventListener("click", async () => {
      historyItems = await window.awwadPC.deleteHistoryItem(b.dataset.del || "", false);
      renderHistory();
    }),
  );
}

function renderCommunityContent() {
  const bcSlot = el("broadcastsList");
  const homeBar = el("homeBroadcastBar");
  if (broadcasts.length > 0) {
    homeBar.style.display = "flex";
    homeBar.innerHTML = `<span>📢 ${esc(broadcasts[0].title)}: ${esc(broadcasts[0].body)}</span><span style="font-size:11px">عرض الكل</span>`;
  } else {
    homeBar.style.display = "none";
  }

  bcSlot.innerHTML =
    broadcasts.length === 0
      ? `<p class="muted">لا توجد رسائل عامة من الإدارة حاليًا.</p>`
      : broadcasts
          .slice(0, 8)
          .map(
            (b) => `
            <div class="list-item" style="background:#fffbeb;border-color:#fcd34d">
              <div class="row-between">
                <strong style="color:#92400e;font-size:13.5px">${esc(b.title)}</strong>
                <span class="muted">${esc(fmtDate(b.createdAt))}</span>
              </div>
              <p style="margin:0;font-size:13px">${esc(b.body)}</p>
            </div>
          `,
          )
          .join("");

  const chatList = el("userChatList");
  if (!userConversation || userConversation.messages.length === 0) {
    chatList.innerHTML = `<p class="muted">لم ترسل أي رسالة بعد.</p>`;
  } else {
    chatList.innerHTML = userConversation.messages
      .slice(-20)
      .map(
        (m) => `
        <div class="bubble ${m.sender === "admin" ? "admin" : "user"}">
          <strong>${m.sender === "admin" ? "رد الإدارة" : "أنت"}:</strong> ${esc(m.text)}
          <small>${esc(fmtDate(m.createdAt))}</small>
        </div>
      `,
      )
      .join("");
    chatList.scrollTop = chatList.scrollHeight;
  }
}

async function fetchPublicConfigAndSync() {
  try {
    const res = await fetch(`${apiBase}/api/app-config?_t=${Date.now()}`, { cache: "no-store" });
    if (res.ok) {
      publicConfig = normalizeAppControlConfig(await res.json());
      if (publicConfig.heroTitle) el("heroTitle").textContent = publicConfig.heroTitle;
      renderAllAds();
    }
  } catch {
    // Offline fallback
  }
}

async function refreshCommunity(markRead = false) {
  try {
    await fetch(`${apiBase}/api/devices/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId, platform: "windows", appVersion: "2.0.0" }),
    }).catch(() => undefined);

    const [bcRes, msgRes] = await Promise.all([
      fetch(`${apiBase}/api/broadcasts?_t=${Date.now()}`, { cache: "no-store" }),
      fetch(`${apiBase}/api/messages?deviceId=${encodeURIComponent(deviceId)}&_t=${Date.now()}`, { cache: "no-store" }),
    ]);
    if (bcRes.ok) {
      const bcData = (await bcRes.json()) as { broadcasts?: BroadcastMessage[] };
      broadcasts = Array.isArray(bcData.broadcasts) ? bcData.broadcasts : [];
      const firstInit = seenBroadcasts.size === 0;
      for (const b of broadcasts) {
        if (!seenBroadcasts.has(b.id)) {
          seenBroadcasts.add(b.id);
          if (!firstInit) {
            void window.awwadPC.notify(b.title, b.body);
          }
        }
      }
    }
    if (msgRes.ok) {
      const msgData = (await msgRes.json()) as { conversation?: DeviceConversation };
      if (msgData.conversation) {
        userConversation = msgData.conversation;
        const firstRepliesInit = seenReplies.size === 0;
        for (const m of userConversation.messages) {
          if (m.sender === "admin" && !seenReplies.has(m.id)) {
            seenReplies.add(m.id);
            if (!firstRepliesInit) {
              void window.awwadPC.notify("رد جديد من إدارة عواد تحميل", m.text);
            }
          }
        }
        if (markRead && userConversation.unreadByUser > 0) {
          void fetch(`${apiBase}/api/messages/read`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ deviceId }),
          }).catch(() => undefined);
        }
      }
    }
    renderCommunityContent();
  } catch {
    // Offline
  }
}

// ============================
// ADMIN DASHBOARD (SERVER-VERIFIED JWT ONLY)
// ============================
function setAdminFeedback(msg: string) {
  const box = el("adminFeedback");
  if (!msg) {
    box.style.display = "none";
    return;
  }
  box.style.display = "block";
  box.textContent = msg;
}

async function adminFetch(path: string, init: RequestInit = {}): Promise<Response | null> {
  if (!adminSession?.token) return null;
  const res = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: {
      ...(init.headers || {}),
      Authorization: `Bearer ${adminSession.token}`,
    },
  });
  if (res.status === 401 || res.status === 403) {
    adminSession = null;
    await window.awwadPC.clearAdminSession();
    updateAdminUiVisibility();
    return null;
  }
  return res;
}

function updateAdminUiVisibility() {
  const isLoggedIn = Boolean(adminSession?.token);
  el("openAdminLoginBtn").style.display = isLoggedIn ? "none" : "inline-flex";
  el("adminLogoutBtn").style.display = isLoggedIn ? "inline-flex" : "none";
  el("adminDashboardWrap").style.display = isLoggedIn ? "flex" : "none";
  el("adminStatusLine").textContent = isLoggedIn
    ? `مسجّل الدخول كمسؤول: ${adminSession?.email}`
    : "الدخول مخصص لمسؤول التطبيق فقط باستخدام البريد الإلكتروني وكلمة المرور من السيرفر.";
}

type AdminActivationRow = ActivationRequestRecord & { whatsappSendUrl?: string };
let pcActivationState: PublicActivationState | null = null;

async function syncPcActivationStatus() {
  if (!bootstrapData?.deviceId) return;
  try {
    const res = await fetch(
      `${bootstrapData.apiBaseUrl}/api/activation/status?deviceId=${encodeURIComponent(bootstrapData.deviceId)}&_t=${Date.now()}`,
      { cache: "no-store" },
    );
    if (res.ok) {
      const data = (await res.json()) as {
        enabled?: boolean;
        adminWhatsapp?: string;
        message?: string;
        state?: PublicActivationState;
      };
      if (data.state) pcActivationState = data.state;
      publicConfig.activationGate = {
        enabled: data.enabled === true,
        adminWhatsapp: data.adminWhatsapp || publicConfig.activationGate.adminWhatsapp,
        message: data.message || publicConfig.activationGate.message,
      };
    }
  } catch {
    // Keep last state
  }
  renderPcActivationGate();
}

function renderPcActivationGate() {
  const slot = el("pcActivationGateSlot");
  const gate = publicConfig.activationGate;
  if (!gate?.enabled || pcActivationState?.activated) {
    slot.style.display = "none";
    return;
  }
  slot.style.display = "flex";
  el("pcActMessage").textContent =
    pcActivationState?.status === "blocked"
      ? "تم إيقاف هذا الجهاز من التحميل بواسطة الإدارة."
      : gate.message;
  const pendingWrap = el("pcActPendingWrap");
  const status = pcActivationState?.status || "none";
  pendingWrap.style.display = status === "pending" || status === "approved" ? "flex" : "none";
  if (pcActivationState?.phone && !el<HTMLInputElement>("pcActPhoneInput").value) {
    el<HTMLInputElement>("pcActPhoneInput").value = pcActivationState.phone;
  }
  if (pcActivationState?.name && !el<HTMLInputElement>("pcActNameInput").value) {
    el<HTMLInputElement>("pcActNameInput").value = pcActivationState.name;
  }
  if (status === "approved") {
    el("pcActFeedback").textContent = "تمت موافقة الإدارة! أدخل كود التفعيل المرسل لك على واتساب.";
  } else if (status === "pending") {
    el("pcActFeedback").textContent = "طلبك مسجّل وبانتظار موافقة المسؤول عبر واتساب.";
  }
}

let cachedPcAdminActivations: AdminActivationRow[] = [];

function renderAdminActivations(list: AdminActivationRow[]) {
  cachedPcAdminActivations = list;
  const gate = adminConfig?.activationGate || publicConfig.activationGate;
  el<HTMLInputElement>("pcAgEnabled").checked = gate.enabled === true;
  el<HTMLInputElement>("pcAgWa").value = gate.adminWhatsapp || DEFAULT_ADVERTISER_WHATSAPP;
  el<HTMLInputElement>("pcAgMsg").value = gate.message || "";
  el<HTMLSelectElement>("pcAgMaxDevices").value = String(gate.maxDevicesPerCode || 1);
  el<HTMLSelectElement>("pcAgAllowedPlatforms").value = gate.allowedPlatforms || "both";
  el<HTMLSelectElement>("pcAgAdminFilter").value = gate.adminListFilter || "all";

  const filter = el<HTMLSelectElement>("pcAgAdminFilter").value || "all";
  const visible = list.filter((item) =>
    filter === "all" ? true : filter === "windows" ? item.platform === "windows" : item.platform !== "windows",
  );

  const box = el("pcAdminActivationsList");
  if (!visible.length) {
    box.innerHTML = `<p class="muted">${list.length ? "لا توجد طلبات مطابقة للتصفية الحالية." : "لا توجد طلبات تفعيل مسجّلة حتى الآن."}</p>`;
    return;
  }
  box.innerHTML = visible
    .map((item) => {
      const cls =
        item.status === "activated"
          ? "ok"
          : item.status === "blocked"
            ? "danger"
            : item.status === "pending"
              ? "warn"
              : "";
      const itemMax = item.maxDevices ?? 1;
      const itemUsed = item.usedDevicesCount ?? (item.status === "activated" ? 1 : 0);
      const itemScope = item.allowedPlatforms ?? "both";
      return `
        <div class="list-item">
          <div class="row-between">
            <strong dir="ltr">${esc(item.phone)}</strong>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              ${item.name ? `<span class="pill">${esc(item.name)}</span>` : ""}
              <span class="pill">${esc(shortDeviceCode(item.deviceId))}</span>
              <span class="pill">${item.platform === "windows" ? "كمبيوتر" : "أندرويد"}</span>
              ${item.activationCode ? `<span class="pill" style="background:#152f35;color:#fff">كود: ${esc(item.activationCode)}</span>` : ""}
              ${item.activationCode ? `<span class="pill">الأجهزة: ${itemUsed}/${itemMax} · ${esc(allowedPlatformsLabel(itemScope))}</span>` : ""}
              <span class="pill ${cls}">${esc(activationStatusLabel(item.status))}</span>
            </div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button class="btn btn-approve" data-act-approve="${esc(item.deviceId)}">${item.status === "approved" ? "تجديد الكود" : "موافقة وتوليد كود"}</button>
            ${item.whatsappSendUrl ? `<button class="btn" style="background:#16a34a;color:#fff" data-act-wa="${esc(item.whatsappSendUrl)}">إرسال الكود واتساب</button>` : ""}
            ${item.status !== "activated" ? `<button class="btn btn-secondary" data-act-direct="${esc(item.deviceId)}">تفعيل مباشر</button>` : ""}
            ${item.status !== "blocked" ? `<button class="btn btn-danger" data-act-block="${esc(item.deviceId)}">إيقاف</button>` : ""}
            <button class="btn btn-secondary" data-act-del="${esc(item.deviceId)}">حذف</button>
          </div>
        </div>
      `;
    })
    .join("");

  box.querySelectorAll<HTMLButtonElement>("[data-act-approve]").forEach((b) =>
    b.addEventListener("click", async () => {
      const id = b.dataset.actApprove || "";
      const r = await adminFetch(`/api/admin/activations/${encodeURIComponent(id)}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          maxDevices: Number(el<HTMLSelectElement>("pcAgMaxDevices").value) || 1,
          allowedPlatforms: el<HTMLSelectElement>("pcAgAllowedPlatforms").value || "both",
        }),
      });
      if (r?.ok) {
        const d = (await r.json()) as { activationCode?: string; maxDevices?: number; whatsappSendUrl?: string };
        setAdminFeedback(`تمت الموافقة وتوليد الكود: ${d.activationCode || ""} (الأجهزة: ${d.maxDevices || 1}) ✓`);
        if (d.whatsappSendUrl) void window.awwadPC.openExternal(d.whatsappSendUrl);
        await refreshAdminDashboard();
      }
    }),
  );
  box.querySelectorAll<HTMLButtonElement>("[data-act-wa]").forEach((b) =>
    b.addEventListener("click", () => {
      const url = b.dataset.actWa || "";
      if (url) void window.awwadPC.openExternal(url);
    }),
  );
  box.querySelectorAll<HTMLButtonElement>("[data-act-direct]").forEach((b) =>
    b.addEventListener("click", async () => {
      const id = b.dataset.actDirect || "";
      const r = await adminFetch(`/api/admin/activations/${encodeURIComponent(id)}/activate-direct`, { method: "POST" });
      if (r?.ok) {
        setAdminFeedback("تم تفعيل الجهاز مباشرةً ✓");
        await refreshAdminDashboard();
      }
    }),
  );
  box.querySelectorAll<HTMLButtonElement>("[data-act-block]").forEach((b) =>
    b.addEventListener("click", async () => {
      const id = b.dataset.actBlock || "";
      const r = await adminFetch(`/api/admin/activations/${encodeURIComponent(id)}/block`, { method: "POST" });
      if (r?.ok) {
        setAdminFeedback("تم إيقاف صلاحية التحميل للجهاز ✓");
        await refreshAdminDashboard();
      }
    }),
  );
  box.querySelectorAll<HTMLButtonElement>("[data-act-del]").forEach((b) =>
    b.addEventListener("click", async () => {
      const id = b.dataset.actDel || "";
      const r = await adminFetch(`/api/admin/activations/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (r?.ok) {
        setAdminFeedback("تم حذف طلب التفعيل ✓");
        await refreshAdminDashboard();
      }
    }),
  );
}

async function refreshAdminDashboard() {
  if (!adminSession?.token) return;
  const [statsRes, stateRes, convRes, actRes] = await Promise.all([
    adminFetch(`/api/admin/stats?_t=${Date.now()}`),
    adminFetch(`/api/admin/state?_t=${Date.now()}`),
    adminFetch(`/api/admin/messages?_t=${Date.now()}`),
    adminFetch(`/api/admin/activations?_t=${Date.now()}`),
  ]);
  if (!statsRes || !stateRes || !convRes) return;

  if (statsRes.ok) {
    const data = (await statsRes.json()) as { stats?: AdminDashboardStats };
    if (data.stats) {
      const st = data.stats;
      el("adminStatsGrid").innerHTML = `
        <div class="stat-box"><strong>${st.totalDevices}</strong><span>إجمالي الأجهزة</span></div>
        <div class="stat-box"><strong>${st.activeDevices24h}</strong><span>نشط آخر 24س</span></div>
        <div class="stat-box"><strong style="color:#15866d">${st.visibleAds}</strong><span>إعلانات ظاهرة</span></div>
        <div class="stat-box"><strong style="color:#b45309">${st.pendingAds}</strong><span>بانتظار الاعتماد</span></div>
        <div class="stat-box"><strong style="color:#b42318">${st.unreadMessages}</strong><span>رسائل غير مقروءة</span></div>
      `;
    }
  }

  if (stateRes.ok) {
    adminConfig = normalizeAppControlConfig(await stateRes.json());
    renderAdminVideoPolicy();
    renderAdminAds();
  }

  if (convRes.ok) {
    const data = (await convRes.json()) as { conversations?: DeviceConversation[] };
    renderAdminConversations(Array.isArray(data.conversations) ? data.conversations : []);
  }

  if (actRes?.ok) {
    const data = (await actRes.json()) as { requests?: AdminActivationRow[] };
    renderAdminActivations(Array.isArray(data.requests) ? data.requests : []);
  }
}

function renderAdminVideoPolicy() {
  const vp = adminConfig?.videoPolicy || publicConfig.videoPolicy;
  el<HTMLInputElement>("pcVpEnabled").checked = vp.enabled !== false;
  el<HTMLInputElement>("pcVpCustomEnabled").checked = vp.customRulesEnabled !== false;
  el<HTMLSelectElement>("pcVpMode").value = vp.mode === "allowlist" ? "allowlist" : "blocklist";
  el<HTMLInputElement>("pcVpMaxDur").value = String(vp.maxDurationMinutes || 0);
  el<HTMLInputElement>("pcVpAllowVideo").checked = vp.allowVideo !== false;
  el<HTMLInputElement>("pcVpAllowAudio").checked = vp.allowAudio !== false;
  el<HTMLTextAreaElement>("pcVpBlockedUrls").value = (vp.blockedUrls || []).join("\n");
  el<HTMLTextAreaElement>("pcVpBlockedKw").value = (vp.blockedKeywords || []).join("، ");
  el<HTMLTextAreaElement>("pcVpBlockedPhrases").value = (vp.blockedPhrases || []).join("\n");
  el<HTMLTextAreaElement>("pcVpAllowedUrls").value = (vp.allowedUrls || []).join("\n");
  el<HTMLTextAreaElement>("pcVpAllowedKw").value = (vp.allowedKeywords || []).join("، ");
  el<HTMLTextAreaElement>("pcVpAllowedPhrases").value = (vp.allowedPhrases || []).join("\n");
  el<HTMLInputElement>("pcVpBlockMsg").value = vp.customBlockMessage || "";

  const grid = el("pcVpCategoriesGrid");
  grid.innerHTML = VIDEO_CATEGORY_CATALOG.map((cat) => {
    const allowed = vp.categories[cat.key] !== false;
    return `
      <label class="list-item" style="flex-direction:row;align-items:center;justify-content:space-between;cursor:pointer;padding:9px 11px;${allowed ? "" : "background:#fff5f5;border-color:#fecaca"}">
        <div style="display:flex;flex-direction:column;gap:2px">
          <strong style="font-size:12.5px">${esc(cat.label)}</strong>
          <span style="font-size:10.5px;color:${allowed ? "#0f6656" : "#b42318"};font-weight:800">${allowed ? "مسموح" : "ممنوع"}</span>
        </div>
        <input type="checkbox" data-vp-cat="${esc(cat.key)}" ${allowed ? "checked" : ""} />
      </label>
    `;
  }).join("");

  grid.querySelectorAll<HTMLInputElement>("[data-vp-cat]").forEach((cb) => {
    cb.addEventListener("change", () => {
      const label = cb.closest("label");
      const statusEl = label?.querySelector("span");
      if (label && statusEl) {
        label.style.background = cb.checked ? "#fcfefd" : "#fff5f5";
        label.style.borderColor = cb.checked ? "var(--line)" : "#fecaca";
        statusEl.textContent = cb.checked ? "مسموح" : "ممنوع";
        statusEl.style.color = cb.checked ? "#0f6656" : "#b42318";
      }
    });
  });
}

function collectAdminVideoPolicy(): VideoDownloadPolicy {
  const categories = {} as Record<VideoCategoryKey, boolean>;
  for (const cat of VIDEO_CATEGORY_CATALOG) {
    const cb = document.querySelector<HTMLInputElement>(`[data-vp-cat="${cat.key}"]`);
    categories[cat.key] = cb ? cb.checked : true;
  }
  const maxMin = Number.parseInt(el<HTMLInputElement>("pcVpMaxDur").value || "0", 10);
  return {
    enabled: el<HTMLInputElement>("pcVpEnabled").checked,
    customRulesEnabled: el<HTMLInputElement>("pcVpCustomEnabled").checked,
    mode: el<HTMLSelectElement>("pcVpMode").value === "allowlist" ? "allowlist" : "blocklist",
    allowVideo: el<HTMLInputElement>("pcVpAllowVideo").checked,
    allowAudio: el<HTMLInputElement>("pcVpAllowAudio").checked,
    maxDurationMinutes: Number.isFinite(maxMin) && maxMin > 0 ? Math.min(1440, maxMin) : 0,
    categories,
    blockedUrls: parseBlockedUrlsInput(el<HTMLTextAreaElement>("pcVpBlockedUrls").value),
    blockedKeywords: parseKeywordsInput(el<HTMLTextAreaElement>("pcVpBlockedKw").value),
    blockedPhrases: parsePhrasesInput(el<HTMLTextAreaElement>("pcVpBlockedPhrases").value),
    allowedUrls: parseBlockedUrlsInput(el<HTMLTextAreaElement>("pcVpAllowedUrls").value),
    allowedKeywords: parseKeywordsInput(el<HTMLTextAreaElement>("pcVpAllowedKw").value),
    allowedPhrases: parsePhrasesInput(el<HTMLTextAreaElement>("pcVpAllowedPhrases").value),
    customBlockMessage: el<HTMLInputElement>("pcVpBlockMsg").value.trim(),
  };
}

function renderAdminAds() {
  const list = el("adminAdsList");
  const ads = adminConfig?.ads || [];
  if (ads.length === 0) {
    list.innerHTML = `<p class="muted">لا توجد إعلانات.</p>`;
    return;
  }
  list.innerHTML = ads
    .map((ad) => {
      const pending = ad.approvalStatus === "pending";
      const expiry = pending ? `المدة: ${formatDurationDaysLabel(ad.durationDays)}` : remainingAdTimeLabel(ad.expiresAt);
      return `
        <div class="list-item" style="${pending ? "border-color:#fcd34d;background:#fffdf5" : ""}">
          <div class="row-between">
            <strong>${esc(ad.title)}</strong>
            <div style="display:flex;gap:6px">
              <span class="pill ${pending ? "warn" : ad.isActive ? "ok" : "danger"}">${pending ? "بانتظار الاعتماد (مخفي)" : ad.isActive ? "معتمد وظاهر" : "معطّل"}</span>
              <span class="pill">${esc(expiry)}</span>
              <span class="pill">${ad.clicks} نقرة</span>
            </div>
          </div>
          ${ad.subtitle ? `<p class="muted">${esc(ad.subtitle)}</p>` : ""}
          <div style="display:flex;gap:7px;flex-wrap:wrap">
            ${pending ? `<button class="btn btn-approve" data-approve="${esc(ad.id)}">اعتماد ونشر للمستخدمين</button>` : `<button class="btn btn-secondary" data-toggle="${esc(ad.id)}" data-next="${ad.isActive ? "0" : "1"}">${ad.isActive ? "تعطيل" : "تفعيل"}</button>`}
            <button class="btn btn-secondary" data-edit="${esc(ad.id)}">تعديل</button>
            <button class="btn btn-danger" data-delete="${esc(ad.id)}">حذف</button>
          </div>
        </div>
      `;
    })
    .join("");

  list.querySelectorAll<HTMLButtonElement>("[data-approve]").forEach((b) =>
    b.addEventListener("click", async () => {
      const id = b.dataset.approve || "";
      const res = await adminFetch(`/api/admin/ads/${encodeURIComponent(id)}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (res?.ok) {
        setAdminFeedback("تم اعتماد ونشر الإعلان للمستخدمين فورًا ✓");
        await Promise.all([refreshAdminDashboard(), fetchPublicConfigAndSync()]);
      }
    }),
  );

  list.querySelectorAll<HTMLButtonElement>("[data-toggle]").forEach((b) =>
    b.addEventListener("click", async () => {
      const id = b.dataset.toggle || "";
      const nextActive = b.dataset.next === "1";
      const res = await adminFetch(`/api/admin/ads/${encodeURIComponent(id)}/toggle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: nextActive }),
      });
      if (res?.ok) {
        setAdminFeedback(nextActive ? "تم تفعيل الإعلان ✓" : "تم تعطيل الإعلان ✓");
        await Promise.all([refreshAdminDashboard(), fetchPublicConfigAndSync()]);
      }
    }),
  );

  list.querySelectorAll<HTMLButtonElement>("[data-edit]").forEach((b) =>
    b.addEventListener("click", () => {
      const ad = ads.find((a) => a.id === b.dataset.edit);
      if (!ad) return;
      editingAdminAdId = ad.id;
      el("adminAdModalTitle").textContent = "تعديل الإعلان";
      el("saveAdminAdBtn").textContent = "حفظ التعديل";
      (el<HTMLInputElement>("adFormTitle")).value = ad.title;
      (el<HTMLInputElement>("adFormSubtitle")).value = ad.subtitle;
      (el<HTMLTextAreaElement>("adFormFullDesc")).value = ad.fullDescription;
      (el<HTMLInputElement>("adFormUrl")).value = ad.targetUrl;
      (el<HTMLInputElement>("adFormPhone")).value = ad.contactPhone || DEFAULT_ADVERTISER_WHATSAPP;
      (el<HTMLInputElement>("adFormDays")).value = String(ad.durationDays || 7);
      el("adminAdModal").classList.add("open");
    }),
  );

  list.querySelectorAll<HTMLButtonElement>("[data-delete]").forEach((b) =>
    b.addEventListener("click", async () => {
      const id = b.dataset.delete || "";
      const res = await adminFetch(`/api/admin/ads/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (res?.ok) {
        setAdminFeedback("تم حذف الإعلان ✓");
        await Promise.all([refreshAdminDashboard(), fetchPublicConfigAndSync()]);
      }
    }),
  );
}

function renderAdminConversations(convs: DeviceConversation[]) {
  const list = el("adminConversationsList");
  if (convs.length === 0) {
    list.innerHTML = `<p class="muted">لا توجد محادثات من المستخدمين حاليًا.</p>`;
    return;
  }
  list.innerHTML = convs
    .map(
      (c) => `
      <div class="list-item">
        <div class="row-between">
          <strong>جهاز #${esc(c.deviceId.slice(-6).toUpperCase())}</strong>
          ${c.unreadByAdmin > 0 ? `<span class="pill danger">${c.unreadByAdmin} غير مقروء</span>` : `<span class="pill ok">مقروء</span>`}
        </div>
        <div class="chat-list" style="max-height:160px">
          ${c.messages
            .slice(-6)
            .map(
              (m) => `
              <div class="bubble ${m.sender === "admin" ? "admin" : "user"}">
                <strong>${m.sender === "admin" ? "أنت" : "المستخدم"}:</strong> ${esc(m.text)}
              </div>
            `,
            )
            .join("")}
        </div>
        <div class="url-row">
          <input class="input" data-reply-input="${esc(c.deviceId)}" placeholder="اكتب ردك هنا ليصل لنفس الجهاز..." />
          <button class="btn btn-primary" data-reply-send="${esc(c.deviceId)}">رد</button>
        </div>
      </div>
    `,
    )
    .join("");

  list.querySelectorAll<HTMLButtonElement>("[data-reply-send]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const devId = btn.dataset.replySend || "";
      const input = list.querySelector<HTMLInputElement>(`[data-reply-input="${CSS.escape(devId)}"]`);
      const text = input?.value.trim() || "";
      if (!text) return;
      const res = await adminFetch(`/api/admin/messages/${encodeURIComponent(devId)}/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (res?.ok) {
        if (input) input.value = "";
        setAdminFeedback("تم إرسال الرد إلى جهاز المستخدم ✓");
        await Promise.all([refreshAdminDashboard(), refreshCommunity(false)]);
      }
    }),
  );
}

// ============================
// DOWNLOADER FLOW
// ============================
async function handleInspect() {
  if (isBusy) return;
  const raw = el<HTMLInputElement>("urlInput").value.trim();
  if (!raw) {
    setError("الصق رابط الفيديو أولًا.");
    return;
  }
  const preCheck = checkContentSafety({ url: raw, shareText: raw });
  if (preCheck.blocked) {
    showBlockedCard();
    return;
  }

  clearBlockedCard();
  setError("");
  setStatus("جارٍ فحص الرابط وتجهيز الجودات...");
  isBusy = true;
  el<HTMLButtonElement>("inspectBtn").disabled = true;
  try {
    const res = await window.awwadPC.inspectVideo(raw);
    if (res.blocked) {
      showBlockedCard();
      return;
    }
    if (res.policyBlocked) {
      showPolicyBlockedCard(res.error || "تحميل هذا النوع من الفيديوهات غير مسموح به حاليًا.");
      return;
    }
    if (!res.ok || !res.video) {
      setError(res.error || "تعذّر فحص الرابط.");
      setStatus("");
      return;
    }
    currentInspected = res.video;
    selectedQuality =
      publicConfig.videoPolicy.enabled && !publicConfig.videoPolicy.allowVideo && publicConfig.videoPolicy.allowAudio
        ? "audio-mp3"
        : "best";
    setStatus("الفيديو جاهز! اختر الجودة ثم اضغط تحميل.");
    renderPreview();
  } finally {
    isBusy = false;
    el<HTMLButtonElement>("inspectBtn").disabled = false;
  }
}

async function handleDownload() {
  if (isBusy || !currentInspected) return;
  isBusy = true;
  setError("");
  setStatus("جارٍ تحميل الفيديو على جهازك...");
  el("progressWrap").style.display = "block";
  el("progressFill").style.width = "4%";
  el<HTMLButtonElement>("downloadBtn").disabled = true;
  el("cancelBtn").style.display = "inline-flex";

  try {
    const res = await window.awwadPC.downloadVideo({
      url: currentInspected.resolvedUrl || el<HTMLInputElement>("urlInput").value.trim(),
      title: currentInspected.title,
      platform: currentInspected.platform,
      quality: selectedQuality,
      duration: currentInspected.duration,
    });
    if (res.blocked) {
      showBlockedCard();
      return;
    }
    if (res.policyBlocked) {
      showPolicyBlockedCard(res.error || "تحميل هذا النوع من الفيديوهات غير مسموح به حاليًا.");
      return;
    }
    if (!res.ok) {
      setError(res.error || "تعذّر إكمال التحميل.");
      setStatus("");
      return;
    }
    if (res.history) {
      historyItems = res.history;
      renderHistory();
    }
    setStatus(`اكتمل التحميل وحُفظ بنجاح في مجلد التحميلات! (${res.item?.title || ""})`);
  } finally {
    isBusy = false;
    el<HTMLButtonElement>("downloadBtn").disabled = false;
    el("cancelBtn").style.display = "none";
  }
}

// ============================
// BOOTSTRAP
// ============================
async function bootstrap() {
  const data = await window.awwadPC.getBootstrap();
  apiBase = data.apiBaseUrl;
  deviceId = data.deviceId;
  historyItems = data.history || [];

  el("downloadDirLabel").textContent = data.downloadDir;
  el("engineVersionLabel").textContent = data.engineVersion ? `yt-dlp ${data.engineVersion}` : "محرك yt-dlp جاهز";
  const shortDev = `جهاز #${deviceId.slice(-6).toUpperCase()}`;
  el("deviceBadgeTop").textContent = shortDev;
  el("deviceCodeChip").textContent = shortDev;
  el<HTMLSelectElement>("cookiesSelect").value = data.browserCookies || "none";

  renderHistory();

  // Wire tab navigation
  document.querySelectorAll<HTMLButtonElement>(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => switchMainTab(btn.dataset.tab || "download"));
  });
  el("homeBroadcastBar").addEventListener("click", () => switchMainTab("community"));

  // Wire downloader controls
  el("urlInput").addEventListener("input", () => {
    clearBlockedCard();
    setError("");
    setStatus("");
    currentInspected = null;
    renderPreview();
  });
  el("urlInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") void handleInspect();
  });
  el("pasteInspectBtn").addEventListener("click", async () => {
    const clip = await window.awwadPC.readClipboard();
    if (!clip.trim()) {
      setError("الحافظة فارغة.");
      return;
    }
    el<HTMLInputElement>("urlInput").value = clip.trim();
    void handleInspect();
  });
  el("clearUrlBtn").addEventListener("click", () => {
    el<HTMLInputElement>("urlInput").value = "";
    clearBlockedCard();
    setError("");
    setStatus("");
    el("progressWrap").style.display = "none";
    currentInspected = null;
    renderPreview();
  });
  el("inspectBtn").addEventListener("click", () => void handleInspect());
  el("downloadBtn").addEventListener("click", () => void handleDownload());
  el("cancelBtn").addEventListener("click", () => void window.awwadPC.cancelDownload());
  el("openFolderTopBtn").addEventListener("click", () => void window.awwadPC.openDownloadDir());
  el("openFolderHistBtn").addEventListener("click", () => void window.awwadPC.openDownloadDir());
  el("chooseDirBtn").addEventListener("click", async () => {
    const nextDir = await window.awwadPC.chooseDownloadDir();
    if (nextDir) el("downloadDirLabel").textContent = nextDir;
  });
  el("cookiesSelect").addEventListener("change", async (e) => {
    await window.awwadPC.setBrowserCookies((e.target as HTMLSelectElement).value);
  });
  el("importLocalBtn").addEventListener("click", async () => {
    clearBlockedCard();
    setError("");
    const res = await window.awwadPC.importLocalVideo();
    if (res.canceled) return;
    if (res.blocked) {
      showBlockedCard();
      return;
    }
    if (res.policyBlocked) {
      showPolicyBlockedCard(res.error || "تحميل هذا النوع من الفيديوهات غير مسموح به حاليًا.");
      return;
    }
    if (!res.ok) {
      setError(res.error || "تعذّر استيراد الفيديو.");
      return;
    }
    if (res.history) {
      historyItems = res.history;
      renderHistory();
    }
    setStatus(`تم استيراد الفيديو بنجاح إلى مجلد التحميلات ✓`);
  });

  // Wire Admin Video Policy controls
  el("pcVpAllowAllBtn").addEventListener("click", () => {
    document.querySelectorAll<HTMLInputElement>("[data-vp-cat]").forEach((cb) => {
      cb.checked = true;
      cb.dispatchEvent(new Event("change"));
    });
  });
  el("pcVpBlockAllBtn").addEventListener("click", () => {
    document.querySelectorAll<HTMLInputElement>("[data-vp-cat]").forEach((cb) => {
      cb.checked = false;
      cb.dispatchEvent(new Event("change"));
    });
  });
  el("savePcVpBtn").addEventListener("click", async () => {
    const btn = el<HTMLButtonElement>("savePcVpBtn");
    btn.disabled = true;
    try {
      const payload = collectAdminVideoPolicy();
      const res = await adminFetch("/api/admin/video-policy", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = res ? ((await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }) : null;
      if (res?.ok && data?.ok) {
        setAdminFeedback("تم حفظ سياسة أنواع الفيديوهات وتطبيقها فورًا على الموبايل والكمبيوتر ✓");
        await Promise.all([refreshAdminDashboard(), fetchPublicConfigAndSync()]);
      } else {
        setAdminFeedback(data?.error || "تعذّر حفظ سياسة أنواع الفيديوهات.");
      }
    } finally {
      btn.disabled = false;
    }
  });
  el("updateEngineBtn").addEventListener("click", async () => {
    setStatus("جارٍ تحديث محرك yt-dlp إلى أحدث نسخة...");
    const res = await window.awwadPC.updateEngine();
    if (res.ok) {
      el("engineVersionLabel").textContent = res.version ? `yt-dlp ${res.version}` : "تم التحديث ✓";
      setStatus(`تم تحديث محرك التحميل بنجاح${res.version ? ` (${res.version})` : ""} ✓`);
    } else {
      setError(res.error || "تعذّر التحديث.");
      setStatus("");
    }
  });

  window.awwadPC.onDownloadProgress(({ percent, line }) => {
    el("progressWrap").style.display = "block";
    el("progressFill").style.width = `${percent}%`;
    setStatus(`يجري التحميل… ${percent}% (${line.slice(0, 70)})`);
  });

  // Wire Community & Inbox
  el("submitAdBtn").addEventListener("click", () => void window.awwadPC.openExternal(`${apiBase}/submit-ad`));
  el("refreshCommunityBtn").addEventListener("click", () => void Promise.all([fetchPublicConfigAndSync(), refreshCommunity(true)]));
  el("sendUserMsgBtn").addEventListener("click", async () => {
    const input = el<HTMLInputElement>("userMsgInput");
    const text = input.value.trim();
    if (!text) return;
    const res = await fetch(`${apiBase}/api/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId, text }),
    });
    if (res.ok) {
      input.value = "";
      el("userMsgFeedback").textContent = "تم إرسال رسالتك إلى الإدارة بنجاح ✓";
      await refreshCommunity(true);
    } else {
      el("userMsgFeedback").textContent = "تعذّر إرسال الرسالة الآن.";
    }
  });

  // Wire Modals
  el("closeAdModalBtn").addEventListener("click", () => el("adViewModal").classList.remove("open"));
  el("openAdminLoginBtn").addEventListener("click", () => {
    el("adminLoginErr").style.display = "none";
    el<HTMLInputElement>("adminPassInput").value = "";
    el("adminLoginModal").classList.add("open");
  });
  el("cancelAdminLoginBtn").addEventListener("click", () => el("adminLoginModal").classList.remove("open"));
  el("submitAdminLoginBtn").addEventListener("click", async () => {
    const email = el<HTMLInputElement>("adminEmailInput").value.trim();
    const password = el<HTMLInputElement>("adminPassInput").value;
    const errBox = el("adminLoginErr");
    errBox.style.display = "none";
    const res = await fetch(`${apiBase}/api/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      token?: string;
      email?: string;
      expiresAt?: string;
      error?: string;
    };
    if (!res.ok || !data.token || !data.email || !data.expiresAt) {
      errBox.style.display = "block";
      errBox.textContent = data.error || "البريد الإلكتروني أو كلمة المرور غير صحيحة.";
      return;
    }
    adminSession = { token: data.token, email: data.email, expiresAt: data.expiresAt };
    await window.awwadPC.saveAdminSession(adminSession);
    el("adminLoginModal").classList.remove("open");
    updateAdminUiVisibility();
    await refreshAdminDashboard();
  });
  el("adminLogoutBtn").addEventListener("click", async () => {
    adminSession = null;
    await window.awwadPC.clearAdminSession();
    updateAdminUiVisibility();
  });
  el("refreshAdminBtn").addEventListener("click", () => void refreshAdminDashboard());

  el("newAdminAdBtn").addEventListener("click", () => {
    editingAdminAdId = null;
    el("adminAdModalTitle").textContent = "إضافة إعلان جديد";
    el("saveAdminAdBtn").textContent = "حفظ بانتظار الاعتماد";
    el<HTMLInputElement>("adFormTitle").value = "";
    el<HTMLInputElement>("adFormSubtitle").value = "";
    el<HTMLTextAreaElement>("adFormFullDesc").value = "";
    el<HTMLInputElement>("adFormUrl").value = "";
    el<HTMLInputElement>("adFormPhone").value = DEFAULT_ADVERTISER_WHATSAPP;
    el<HTMLInputElement>("adFormDays").value = "7";
    el("adminAdModal").classList.add("open");
  });
  el("cancelAdminAdBtn").addEventListener("click", () => el("adminAdModal").classList.remove("open"));
  el("saveAdminAdBtn").addEventListener("click", async () => {
    const title = el<HTMLInputElement>("adFormTitle").value.trim();
    if (!title) return;
    const payload = {
      title,
      subtitle: el<HTMLInputElement>("adFormSubtitle").value.trim(),
      fullDescription: el<HTMLTextAreaElement>("adFormFullDesc").value.trim(),
      targetUrl: el<HTMLInputElement>("adFormUrl").value.trim(),
      contactPhone: el<HTMLInputElement>("adFormPhone").value.trim() || DEFAULT_ADVERTISER_WHATSAPP,
      durationDays: Number(el<HTMLInputElement>("adFormDays").value) || 7,
    };
    const res = editingAdminAdId
      ? await adminFetch(`/api/admin/ads/${encodeURIComponent(editingAdminAdId)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
      : await adminFetch("/api/admin/ads", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
    if (res?.ok) {
      el("adminAdModal").classList.remove("open");
      setAdminFeedback(
        editingAdminAdId
          ? "تم حفظ تعديل الإعلان ✓"
          : "تمت إضافة الإعلان بانتظار الاعتماد — اضغط «اعتماد ونشر للمستخدمين» لإظهاره.",
      );
      await Promise.all([refreshAdminDashboard(), fetchPublicConfigAndSync()]);
    }
  });

  el("sendAdminBcBtn").addEventListener("click", async () => {
    const title = el<HTMLInputElement>("adminBcTitle").value.trim();
    const body = el<HTMLTextAreaElement>("adminBcBody").value.trim();
    if (!title && !body) return;
    const res = await adminFetch("/api/admin/broadcasts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, body }),
    });
    if (res?.ok) {
      el<HTMLInputElement>("adminBcTitle").value = "";
      el<HTMLTextAreaElement>("adminBcBody").value = "";
      setAdminFeedback("تم إرسال الرسالة العامة لجميع الأجهزة ✓");
      await refreshCommunity(false);
    }
  });

  // Restore saved admin session if still valid on server
  const storedSession = await window.awwadPC.getAdminSession();
  if (storedSession) {
    adminSession = storedSession;
    const meRes = await adminFetch("/api/admin/me");
    if (meRes?.ok) {
      updateAdminUiVisibility();
      void refreshAdminDashboard();
    } else {
      adminSession = null;
      updateAdminUiVisibility();
    }
  } else {
    updateAdminUiVisibility();
  }

  el("pcActRefreshBtn").addEventListener("click", () => void syncPcActivationStatus());
  el("pcActRequestBtn").addEventListener("click", async () => {
    const phone = el<HTMLInputElement>("pcActPhoneInput").value.trim();
    const name = el<HTMLInputElement>("pcActNameInput").value.trim();
    if (!phone) {
      el("pcActFeedback").textContent = "أدخل رقم هاتفك أولًا.";
      return;
    }
    const r = await fetch(`${bootstrapData.apiBaseUrl}/api/activation/request`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: bootstrapData.deviceId, phone, name, platform: "windows" }),
    });
    const d = (await r.json().catch(() => ({}))) as { ok?: boolean; state?: PublicActivationState; error?: string };
    if (d.state) pcActivationState = d.state;
    el("pcActFeedback").textContent = r.ok
      ? "تم تسجيل رقمك! اضغط زر واتساب للتواصل مع المسؤول والحصول على كود التفعيل."
      : d.error || "تعذّر تسجيل الرقم.";
    renderPcActivationGate();
  });
  el("pcActWaBtn").addEventListener("click", () => {
    const phone = pcActivationState?.phone || el<HTMLInputElement>("pcActPhoneInput").value.trim();
    const name = pcActivationState?.name || el<HTMLInputElement>("pcActNameInput").value.trim();
    const url =
      pcActivationState?.whatsappContactUrl ||
      buildUserToAdminWhatsAppUrl({
        adminWhatsapp: publicConfig.activationGate.adminWhatsapp,
        phone,
        name,
        deviceId: bootstrapData.deviceId,
        platform: "windows",
      });
    if (url) void window.awwadPC.openExternal(url);
  });
  el("pcActVerifyBtn").addEventListener("click", async () => {
    const code = el<HTMLInputElement>("pcActCodeInput").value.trim();
    if (!code) {
      el("pcActFeedback").textContent = "أدخل كود التفعيل المرسل إليك على واتساب.";
      return;
    }
    const r = await fetch(`${bootstrapData.apiBaseUrl}/api/activation/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: bootstrapData.deviceId, code, platform: "windows" }),
    });
    const d = (await r.json().catch(() => ({}))) as {
      ok?: boolean;
      activated?: boolean;
      state?: PublicActivationState;
      error?: string;
    };
    if (d.state) pcActivationState = d.state;
    if (r.ok && d.activated) {
      el<HTMLInputElement>("pcActCodeInput").value = "";
      el("downloadErrorSlot").style.display = "none";
    } else {
      el("pcActFeedback").textContent = d.error || "كود التفعيل غير صحيح.";
    }
    renderPcActivationGate();
  });

  el("savePcAgBtn").addEventListener("click", async () => {
    const r = await adminFetch("/api/admin/activation-gate", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        enabled: el<HTMLInputElement>("pcAgEnabled").checked,
        adminWhatsapp: el<HTMLInputElement>("pcAgWa").value.trim(),
        message: el<HTMLInputElement>("pcAgMsg").value.trim(),
        maxDevicesPerCode: Number(el<HTMLSelectElement>("pcAgMaxDevices").value) || 1,
        allowedPlatforms: el<HTMLSelectElement>("pcAgAllowedPlatforms").value || "both",
        adminListFilter: el<HTMLSelectElement>("pcAgAdminFilter").value || "all",
      }),
    });
    if (r?.ok) {
      setAdminFeedback("تم حفظ إعدادات التفعيل عبر واتساب مع الحفاظ على كل الإعدادات ✓");
      await Promise.all([fetchPublicConfigAndSync(), syncPcActivationStatus(), refreshAdminDashboard()]);
    }
  });
  el("pcAgEnabled").addEventListener("change", () => el("savePcAgBtn").click());
  el("pcAgMaxDevices").addEventListener("change", () => el("savePcAgBtn").click());
  el("pcAgAllowedPlatforms").addEventListener("change", () => el("savePcAgBtn").click());
  el("pcAgAdminFilter").addEventListener("change", () => {
    if (adminConfig?.activationGate) {
      adminConfig.activationGate.adminListFilter =
        (el<HTMLSelectElement>("pcAgAdminFilter").value as "all" | "android" | "windows") || "all";
    }
    renderAdminActivations(cachedPcAdminActivations);
    el("savePcAgBtn").click();
  });

  const renderAppUpdateBanner = (st: { status: string; progress?: number; message?: string; version?: string }) => {
    const banner = el("appUpdateBanner");
    const text = el("appUpdateBannerText");
    const applyBtn = el<HTMLButtonElement>("applyAppUpdateBtn");
    const topBtn = el<HTMLButtonElement>("checkAppUpdateBtn");

    if (st.status === "checking" || st.status === "downloading") {
      banner.style.display = "flex";
      banner.style.background = "#eff6ff";
      banner.style.borderColor = "#93c5fd";
      text.style.color = "#1e40af";
      text.textContent = st.message || "جارٍ فحص وتنزيل التحديث...";
      applyBtn.style.display = "none";
      topBtn.disabled = true;
      return;
    }
    topBtn.disabled = false;
    if (st.status === "ota-ready") {
      banner.style.display = "flex";
      banner.style.background = "#ecfdf5";
      banner.style.borderColor = "#6ee7b7";
      text.style.color = "#065f46";
      text.textContent = st.message || "تحديث جديد جاهز — اضغط لتطبيقه فورًا.";
      applyBtn.style.display = "inline-flex";
      applyBtn.textContent = "تطبيق التحديث الآن";
      return;
    }
    if (st.status === "installer-ready") {
      banner.style.display = "flex";
      banner.style.background = "#ecfdf5";
      banner.style.borderColor = "#34d399";
      text.style.color = "#065f46";
      text.textContent = st.message || "تم تحميل التحديث الكامل — سيُثبَّت عند الإغلاق أو اضغط الآن.";
      applyBtn.style.display = "inline-flex";
      applyBtn.textContent = "تثبيت وإعادة التشغيل الآن";
      return;
    }
    if (st.status === "error") {
      banner.style.display = "flex";
      banner.style.background = "#fef2f2";
      banner.style.borderColor = "#fca5a5";
      text.style.color = "#991b1b";
      text.textContent = st.message || "تعذّر فحص التحديثات.";
      applyBtn.style.display = "none";
      setTimeout(() => {
        if (banner.style.background === "rgb(254, 242, 242)") banner.style.display = "none";
      }, 6000);
      return;
    }
    if (st.status === "up-to-date" && st.message) {
      banner.style.display = "none";
    }
  };

  window.awwadPC.onAppUpdateStatus(renderAppUpdateBanner);
  void window.awwadPC.getAppUpdateStatus().then(renderAppUpdateBanner);

  el("checkAppUpdateBtn").addEventListener("click", async () => {
    const btn = el<HTMLButtonElement>("checkAppUpdateBtn");
    btn.disabled = true;
    const prev = btn.textContent || "تحديث";
    btn.textContent = "جارٍ الفحص...";
    try {
      const [st] = await Promise.all([
        window.awwadPC.checkAppUpdate(),
        fetchPublicConfigAndSync(),
        syncPcActivationStatus(),
      ]);
      renderAppUpdateBanner(st);
      if (st.status === "up-to-date") {
        const banner = el("appUpdateBanner");
        const text = el("appUpdateBannerText");
        banner.style.display = "flex";
        banner.style.background = "#ecfdf5";
        banner.style.borderColor = "#6ee7b7";
        text.style.color = "#065f46";
        text.textContent = st.message || "البرنامج محدّث إلى أحدث إصدار ✓";
        el<HTMLButtonElement>("applyAppUpdateBtn").style.display = "none";
        setTimeout(() => {
          banner.style.display = "none";
        }, 4000);
      }
    } finally {
      btn.disabled = false;
      btn.textContent = prev;
    }
  });

  el("applyAppUpdateBtn").addEventListener("click", async () => {
    const btn = el<HTMLButtonElement>("applyAppUpdateBtn");
    btn.disabled = true;
    btn.textContent = "جارٍ التطبيق...";
    const res = await window.awwadPC.applyAppUpdate();
    if (!res.ok) {
      btn.disabled = false;
      btn.textContent = "إعادة المحاولة";
    }
  });

  await Promise.all([fetchPublicConfigAndSync(), syncPcActivationStatus(), refreshCommunity(false)]);
  startAdAutoSlide();
  setInterval(() => {
    void fetchPublicConfigAndSync();
    void syncPcActivationStatus();
    void refreshCommunity(false);
  }, 30_000);
}

void bootstrap();

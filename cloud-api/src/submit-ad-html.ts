export const SUBMIT_AD_WEB_HTML = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
  <title>أضف إعلانك — عواد تحميل</title>
  <style>
    :root {
      --ink: #152f35;
      --muted: #647675;
      --paper: #f4f6f4;
      --white: #ffffff;
      --line: #dbe5df;
      --green: #15866d;
      --green-dark: #0f5c4e;
      --mint: #e6f4ee;
      --wa: #16a34a;
      --danger: #b42318;
      --warn-bg: #fef3c7;
      --warn-text: #92400e;
    }
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Tahoma, Arial, sans-serif;
      background: var(--paper);
      color: var(--ink);
      line-height: 1.5;
    }
    .topbar {
      background: var(--green-dark);
      color: #fff;
      padding: 14px 16px;
      position: sticky;
      top: 0;
      z-index: 10;
      box-shadow: 0 2px 10px rgba(0,0,0,0.12);
    }
    .topbar h1 { margin: 0; font-size: 17px; font-weight: 800; }
    .topbar p { margin: 3px 0 0; font-size: 12px; opacity: 0.9; }
    .wrap { max-width: 560px; margin: 0 auto; padding: 14px 14px 40px; display: flex; flex-direction: column; gap: 12px; }
    .notice {
      background: var(--warn-bg);
      border: 1px solid #fde68a;
      color: var(--warn-text);
      border-radius: 14px;
      padding: 11px 13px;
      font-size: 12.5px;
      font-weight: 600;
    }
    .card {
      background: var(--white);
      border: 1px solid var(--line);
      border-radius: 16px;
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .section-title { font-size: 14px; font-weight: 800; margin: 0; color: var(--ink); }
    label { font-size: 12px; font-weight: 700; color: var(--ink); display: block; margin-top: 2px; }
    input[type="text"], input[type="url"], input[type="tel"], input[type="number"], textarea {
      width: 100%;
      border: 1px solid #c5d7ce;
      border-radius: 11px;
      padding: 10px 12px;
      font-size: 14px;
      color: var(--ink);
      background: #fafdfb;
      outline: none;
      font-family: inherit;
    }
    input:focus, textarea:focus { border-color: var(--green); background: #fff; }
    textarea { min-height: 88px; resize: vertical; }
    .ltr { direction: ltr; text-align: left; }
    .type-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .chip-row { display: flex; flex-wrap: wrap; gap: 7px; }
    .chip {
      border: 1.5px solid #c4dbd0;
      background: #f2f9f5;
      color: var(--green-dark);
      border-radius: 11px;
      padding: 9px 12px;
      font-size: 12.5px;
      font-weight: 800;
      cursor: pointer;
      text-align: center;
      font-family: inherit;
    }
    .chip.active { background: var(--green); border-color: var(--green); color: #fff; }
    .colors { display: flex; gap: 10px; align-items: center; }
    .color-dot {
      width: 32px; height: 32px; border-radius: 50%; border: 2px solid transparent; cursor: pointer;
    }
    .color-dot.active { border-color: var(--ink); transform: scale(1.1); }
    .file-btn {
      position: relative;
      display: flex; align-items: center; justify-content: center; gap: 8px;
      background: var(--mint); border: 1.5px dashed var(--green);
      color: var(--green-dark); border-radius: 12px; padding: 14px;
      font-size: 13.5px; font-weight: 800; cursor: pointer; width: 100%;
    }
    .file-btn input {
      position: absolute;
      width: 1px;
      height: 1px;
      opacity: 0;
      overflow: hidden;
      pointer-events: none;
    }
    .thumbs { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }
    .thumb {
      width: 86px; height: 68px; border-radius: 10px; overflow: hidden; position: relative;
      border: 1px solid var(--line); background: #eef4f0;
    }
    .thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .thumb button {
      position: absolute; top: 3px; right: 3px; width: 22px; height: 22px;
      border-radius: 50%; border: none; background: rgba(0,0,0,0.72); color: #fff;
      font-weight: 800; cursor: pointer; line-height: 22px; padding: 0;
    }
    .video-preview { width: 100%; max-height: 210px; border-radius: 12px; background: #000; }
    .hint { font-size: 11.5px; color: var(--muted); font-weight: 600; }
    .ok-note { font-size: 12px; color: var(--green-dark); font-weight: 800; }
    .err-note {
      background: #feeceb; color: var(--danger); border: 1px solid #fecaca;
      border-radius: 12px; padding: 10px 12px; font-size: 12.5px; font-weight: 700; display: none;
    }
    .btn-primary {
      width: 100%; border: none; border-radius: 14px; padding: 14px;
      background: var(--green); color: #fff; font-size: 15px; font-weight: 800;
      cursor: pointer; font-family: inherit;
    }
    .btn-primary:disabled { opacity: 0.6; cursor: not-allowed; }
    .btn-wa {
      width: 100%; border: none; border-radius: 14px; padding: 14px;
      background: var(--wa); color: #fff; font-size: 15px; font-weight: 800;
      cursor: pointer; text-decoration: none; display: inline-flex;
      align-items: center; justify-content: center; gap: 8px;
    }
    .success { text-align: center; padding: 24px 18px; display: none; gap: 12px; }
    .success-badge {
      width: 68px; height: 68px; border-radius: 50%; background: var(--mint);
      color: var(--green); display: flex; align-items: center; justify-content: center;
      font-size: 34px; margin: 0 auto; font-weight: 800;
    }
    .hidden { display: none !important; }
    .progress-bar { height: 8px; border-radius: 6px; background: #ddeae3; overflow: hidden; display: none; }
    .progress-bar > div { height: 100%; width: 0%; background: var(--green); transition: width 0.2s; }
  </style>
</head>
<body>
  <div class="topbar">
    <h1>أضف إعلانك داخل تطبيق عواد تحميل</h1>
    <p>نص · بنر · صورة · فيديو — لا يظهر للمستخدمين إلا بعد موافقة المسؤول عبر واتساب</p>
  </div>

  <div class="wrap">
    <div id="formView">
      <div class="notice" style="margin-bottom:12px;">
        اختر نوع الإعلان ومدة الظهور وارفع صورتك أو بنرك أو الفيديو بأمان، ثم أرسل الطلب. ستظهر لك رسالة واتساب جاهزة لإرسالها للمسؤول للموافقة وتفعيل النشر.
      </div>

      <div id="errBox" class="err-note" style="margin-bottom:12px;"></div>

      <div class="card" style="margin-bottom:12px;">
        <p class="section-title">1. اختر نوع الإعلان</p>
        <div class="type-grid" id="typeGrid">
          <button type="button" class="chip" data-type="text">إعلان نصي</button>
          <button type="button" class="chip active" data-type="banner">بنر إعلاني</button>
          <button type="button" class="chip" data-type="image">صورة</button>
          <button type="button" class="chip" data-type="video">فيديو</button>
        </div>
      </div>

      <div class="card" style="margin-bottom:12px;">
        <p class="section-title">2. مدة ظهور الإعلان</p>
        <div class="chip-row" id="durationRow">
          <button type="button" class="chip" data-days="1">يوم</button>
          <button type="button" class="chip" data-days="2">يومان</button>
          <button type="button" class="chip active" data-days="7">أسبوع</button>
          <button type="button" class="chip" data-days="14">أسبوعان</button>
          <button type="button" class="chip" data-days="30">شهر</button>
          <button type="button" class="chip" data-days="custom">عدد أيام مخصص</button>
        </div>
        <input id="customDays" class="hidden" type="number" min="1" max="365" placeholder="أدخل عدد الأيام (1 إلى 365)" />
        <div id="durationLabel" class="ok-note">المدة المختارة: أسبوع (7 أيام)</div>
      </div>

      <div class="card" style="margin-bottom:12px;">
        <p class="section-title">3. تفاصيل الإعلان</p>
        <label>عنوان الإعلان *</label>
        <input id="title" type="text" placeholder="مثال: خصم 30% على جميع المنتجات" maxlength="120" />
        <label>وصف مختصر</label>
        <input id="subtitle" type="text" placeholder="سطر سريع يظهر أسفل العنوان" maxlength="180" />
        <label>التفاصيل الكاملة للإعلان</label>
        <textarea id="fullDescription" placeholder="اكتب كل تفاصيل العرض أو الخدمة وطريقة التواصل..." maxlength="2000"></textarea>
        <label>لون الإعلان</label>
        <div class="colors" id="colorRow">
          <button type="button" class="color-dot active" data-color="#0F5C4E" style="background:#0F5C4E" aria-label="أخضر"></button>
          <button type="button" class="color-dot" data-color="#1E3A8A" style="background:#1E3A8A" aria-label="كحلي"></button>
          <button type="button" class="color-dot" data-color="#6D28D9" style="background:#6D28D9" aria-label="بنفسجي"></button>
          <button type="button" class="color-dot" data-color="#B45309" style="background:#B45309" aria-label="ذهبي"></button>
          <button type="button" class="color-dot" data-color="#991B1B" style="background:#991B1B" aria-label="أحمر"></button>
        </div>
      </div>

      <div id="imageCard" class="card" style="margin-bottom:12px;">
        <p class="section-title" id="imageCardTitle">4. رفع بنر إعلاني (حتى 4 صور — حد أقصى 20 ميجا للصورة)</p>
        <label class="file-btn">
          <span id="imgBtnLabel">📷 اختيار صور / بنر من الهاتف</span>
          <input id="imageInput" type="file" accept="image/*" multiple />
        </label>
        <div id="imgProgress" class="progress-bar"><div></div></div>
        <div id="imgStatus" class="ok-note"></div>
        <div id="imgThumbs" class="thumbs"></div>
      </div>

      <div id="videoCard" class="card hidden" style="margin-bottom:12px;">
        <p class="section-title">4. رفع فيديو الإعلان (حد أقصى 20 ميجابايت)</p>
        <label class="file-btn">
          <span id="vidBtnLabel">🎬 اختيار فيديو من الهاتف</span>
          <input id="videoInput" type="file" accept="video/*,image/gif" />
        </label>
        <div id="vidProgress" class="progress-bar"><div></div></div>
        <div id="vidStatus" class="ok-note"></div>
        <video id="vidPreview" class="video-preview hidden" controls playsinline></video>
        <label>أو الصق رابط الفيديو المباشر (للفيديوهات الأكبر من 20 ميجا)</label>
        <input id="videoUrl" class="ltr" type="url" placeholder="https://.../promo.mp4" />
      </div>

      <div class="card" style="margin-bottom:12px;">
        <p class="section-title">بيانات المعلن والتواصل</p>
        <label>اسمك أو اسم المتجر / المؤسسة</label>
        <input id="advertiserName" type="text" placeholder="مثال: متجر النخبة" maxlength="80" />
        <label>رقم واتساب / هاتف للتواصل معك</label>
        <input id="contactPhone" class="ltr" type="tel" placeholder="05... أو +2010..." maxlength="32" />
        <label>رابط موقعك أو صفحتك (اختياري)</label>
        <input id="targetUrl" class="ltr" type="url" placeholder="https://..." />
        <label>كود خصم (اختياري)</label>
        <input id="promoCode" class="ltr" type="text" placeholder="مثال: SAVE20" maxlength="40" />
      </div>

      <button id="submitBtn" type="button" class="btn-primary">إرسال الإعلان للمراجعة والموافقة</button>
    </div>

    <div id="successView" class="card success">
      <div class="success-badge">✓</div>
      <h2 style="margin:0;font-size:19px;">تم إرسال إعلانك بنجاح!</h2>
      <p id="successDetails" style="margin:0;color:var(--muted);font-size:13.5px;"></p>
      <a id="waLink" class="btn-wa" href="#" target="_blank" rel="noopener">إرسال الطلب على واتساب للموافقة</a>
      <div class="hint">رقم واتساب المسؤول: <span dir="ltr">00201005352684</span></div>
      <button type="button" class="chip" onclick="location.reload()">إرسال إعلان آخر</button>
    </div>
  </div>

  <script>
    const WA_DIGITS = "201005352684";
    const MAX_BYTES = 20 * 1024 * 1024;
    let adType = "banner";
    let selectedDays = 7;
    let useCustomDays = false;
    let accentColor = "#0F5C4E";
    let banners = [];
    let uploadedVideoUrl = "";
    let uploading = false;

    const $ = (id) => document.getElementById(id);

    function showErr(msg) {
      const box = $("errBox");
      if (!msg) { box.style.display = "none"; box.textContent = ""; return; }
      box.textContent = msg;
      box.style.display = "block";
      box.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    function durationLabel(days) {
      if (days === 1) return "يوم واحد";
      if (days === 2) return "يومان";
      if (days === 7) return "أسبوع (7 أيام)";
      if (days === 14) return "أسبوعان (14 يومًا)";
      if (days === 30) return "شهر (30 يومًا)";
      if (days >= 3 && days <= 10) return days + " أيام";
      return days + " يومًا";
    }

    function typeLabel(t) {
      if (t === "text") return "إعلان نصي";
      if (t === "image") return "صورة";
      if (t === "video") return "فيديو";
      return "بنر إعلاني";
    }

    function updateTypeUI() {
      $("imageCard").classList.toggle("hidden", adType !== "banner" && adType !== "image");
      $("videoCard").classList.toggle("hidden", adType !== "video");
      if (adType === "banner") {
        $("imageCardTitle").textContent = "4. رفع بنر إعلاني (حتى 4 صور — حد أقصى 20 ميجا للصورة)";
        $("imageInput").multiple = true;
      } else if (adType === "image") {
        $("imageCardTitle").textContent = "4. رفع صورة الإعلان (حد أقصى 20 ميجا)";
        $("imageInput").multiple = false;
      }
    }

    $("typeGrid").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-type]");
      if (!btn) return;
      adType = btn.dataset.type;
      document.querySelectorAll("#typeGrid .chip").forEach((c) => c.classList.toggle("active", c === btn));
      updateTypeUI();
      showErr("");
    });

    function refreshDurationText() {
      const d = useCustomDays ? Math.max(1, Math.min(365, parseInt($("customDays").value || "7", 10) || 7)) : selectedDays;
      $("durationLabel").textContent = "المدة المختارة: " + durationLabel(d);
    }

    $("durationRow").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-days]");
      if (!btn) return;
      document.querySelectorAll("#durationRow .chip").forEach((c) => c.classList.toggle("active", c === btn));
      if (btn.dataset.days === "custom") {
        useCustomDays = true;
        $("customDays").classList.remove("hidden");
      } else {
        useCustomDays = false;
        selectedDays = parseInt(btn.dataset.days, 10);
        $("customDays").classList.add("hidden");
      }
      refreshDurationText();
    });
    $("customDays").addEventListener("input", refreshDurationText);

    $("colorRow").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-color]");
      if (!btn) return;
      accentColor = btn.dataset.color;
      document.querySelectorAll("#colorRow .color-dot").forEach((c) => c.classList.toggle("active", c === btn));
    });

    function guessExt(file) {
      const name = (file.name || "").toLowerCase();
      if (/\\.(png|jpg|jpeg|webp|gif|mp4|mov|m4v|webm)$/.test(name)) return name;
      const mime = (file.type || "").toLowerCase();
      if (mime.includes("mp4")) return "video.mp4";
      if (mime.includes("webm")) return "video.webm";
      if (mime.includes("quicktime")) return "video.mov";
      if (mime.includes("png")) return "banner.png";
      if (mime.includes("webp")) return "banner.webp";
      if (mime.includes("gif")) return "banner.gif";
      return mime.startsWith("video/") ? "video.mp4" : "banner.jpg";
    }

    function uploadBinary(file, progressEl, statusEl) {
      return new Promise((resolve, reject) => {
        if (file.size > MAX_BYTES) {
          const mb = (file.size / (1024 * 1024)).toFixed(1);
          reject(new Error("حجم الملف " + mb + " ميجابايت — الحد الأقصى المسموح 20 ميجابايت."));
          return;
        }
        const bar = progressEl.querySelector("div");
        progressEl.style.display = "block";
        bar.style.width = "5%";
        const xhr = new XMLHttpRequest();
        xhr.timeout = 180000;
        xhr.open("POST", "/api/ads/upload-binary?filename=" + encodeURIComponent(guessExt(file)));
        xhr.setRequestHeader("Content-Type", "application/octet-stream");
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable) {
            const pct = Math.min(95, Math.round((ev.loaded / ev.total) * 95));
            bar.style.width = pct + "%";
            if (statusEl) statusEl.textContent = "جارٍ الرفع إلى السيرفر (" + pct + "%)…";
          }
        };
        xhr.onload = () => {
          progressEl.style.display = "none";
          try {
            const data = JSON.parse(xhr.responseText || "{}");
            if (xhr.status >= 200 && xhr.status < 300 && data.url) {
              resolve(data.url);
            } else {
              reject(new Error(data.error || "تعذّر رفع الملف إلى السيرفر."));
            }
          } catch {
            reject(new Error("تعذّر قراءة استجابة السيرفر."));
          }
        };
        xhr.onerror = () => {
          progressEl.style.display = "none";
          reject(new Error("تعذّر الاتصال بالسيرفر أثناء الرفع."));
        };
        xhr.ontimeout = () => {
          progressEl.style.display = "none";
          reject(new Error("انتهت مهلة الرفع — تحقق من سرعة الإنترنت وحاول مجددًا."));
        };
        xhr.send(file);
      });
    }

    function renderThumbs() {
      const box = $("imgThumbs");
      box.innerHTML = "";
      banners.forEach((url, idx) => {
        const div = document.createElement("div");
        div.className = "thumb";
        const img = document.createElement("img");
        img.src = url;
        const del = document.createElement("button");
        del.type = "button";
        del.textContent = "×";
        del.onclick = () => { banners.splice(idx, 1); renderThumbs(); };
        div.appendChild(img);
        div.appendChild(del);
        box.appendChild(div);
      });
    }

    $("imageInput").addEventListener("change", async (e) => {
      const files = Array.from(e.target.files || []).slice(0, adType === "banner" ? 4 : 1);
      e.target.value = "";
      if (!files.length || uploading) return;
      uploading = true;
      showErr("");
      $("imgStatus").textContent = "جارٍ رفع الصور…";
      try {
        let added = 0;
        for (const f of files) {
          const url = await uploadBinary(f, $("imgProgress"), $("imgStatus"));
          if (!banners.includes(url)) { banners.push(url); added++; }
        }
        banners = banners.slice(0, 6);
        renderThumbs();
        $("imgStatus").textContent = "تم رفع " + added + " صورة بنجاح ✓";
      } catch (err) {
        $("imgStatus").textContent = "";
        showErr(err.message || "تعذّر رفع الصورة.");
      } finally {
        uploading = false;
      }
    });

    $("videoInput").addEventListener("change", async (e) => {
      const file = (e.target.files || [])[0];
      e.target.value = "";
      if (!file || uploading) return;
      uploading = true;
      showErr("");
      $("vidStatus").textContent = "جارٍ رفع الفيديو…";
      try {
        const url = await uploadBinary(file, $("vidProgress"), $("vidStatus"));
        uploadedVideoUrl = url;
        $("videoUrl").value = url;
        $("vidPreview").src = url;
        $("vidPreview").classList.remove("hidden");
        $("vidStatus").textContent = "تم رفع الفيديو بنجاح ✓";
      } catch (err) {
        $("vidStatus").textContent = "";
        showErr(err.message || "تعذّر رفع الفيديو.");
      } finally {
        uploading = false;
      }
    });

    $("submitBtn").addEventListener("click", async () => {
      if (uploading) return;
      showErr("");
      const title = $("title").value.trim();
      if (!title) { showErr("يرجى إدخال عنوان الإعلان أولًا."); return; }
      const days = useCustomDays ? parseInt($("customDays").value || "", 10) : selectedDays;
      if (!Number.isFinite(days) || days < 1 || days > 365) {
        showErr("أدخل عدد أيام صحيح بين 1 و 365."); return;
      }
      if ((adType === "banner" || adType === "image") && banners.length === 0) {
        showErr("يرجى اختيار ورفع صورة أو بنر الإعلان أولًا (أو اختر «إعلان نصي»)."); return;
      }
      const videoUrl = $("videoUrl").value.trim() || uploadedVideoUrl;
      if (adType === "video" && !videoUrl) {
        showErr("يرجى اختيار ورفع فيديو الإعلان أو لصق رابط الفيديو."); return;
      }

      const btn = $("submitBtn");
      btn.disabled = true;
      btn.textContent = "جارٍ إرسال الطلب…";
      try {
        const res = await fetch("/api/ads/submit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            adType,
            title,
            subtitle: $("subtitle").value.trim(),
            fullDescription: $("fullDescription").value.trim(),
            advertiserName: $("advertiserName").value.trim(),
            contactPhone: $("contactPhone").value.trim(),
            targetUrl: $("targetUrl").value.trim(),
            promoCode: $("promoCode").value.trim(),
            accentColor,
            banners: adType === "text" ? [] : banners,
            flashMediaUrl: adType === "video" ? videoUrl : "",
            requestedDays: days,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok || !data.submission) {
          showErr(data.error || "تعذّر إرسال الطلب، حاول مرة أخرى.");
          btn.disabled = false;
          btn.textContent = "إرسال الإعلان للمراجعة والموافقة";
          return;
        }
        const sub = data.submission;
        const msgLines = [
          "مرحبًا إدارة تطبيق عواد تحميل، أرغب في الموافقة على نشر إعلاني:",
          "• رقم الطلب: " + sub.id,
          "• نوع الإعلان: " + typeLabel(sub.adType),
          "• العنوان: " + sub.title,
          sub.advertiserName ? "• المعلن: " + sub.advertiserName : "",
          sub.contactPhone ? "• رقم التواصل: " + sub.contactPhone : "",
          "• المدة المطلوبة: " + durationLabel(sub.requestedDays),
          sub.targetUrl ? "• الرابط: " + sub.targetUrl : "",
          "بانتظار مراجعتكم وموافقتكم لتفعيل الإعلان.",
        ].filter(Boolean).join("\\n");

        $("successDetails").innerHTML =
          "رقم الطلب: <strong>" + sub.id + "</strong><br/>" +
          "المدة المطلوبة: <strong>" + durationLabel(sub.requestedDays) + "</strong><br/><br/>" +
          "إعلانك الآن <strong>قيد المراجعة</strong> ولن يظهر للمستخدمين إلا بعد مراسلة المسؤول على واتساب والموافقة عليه.";
        $("waLink").href = "https://wa.me/" + WA_DIGITS + "?text=" + encodeURIComponent(msgLines);
        $("formView").classList.add("hidden");
        $("successView").style.display = "flex";
        $("successView").style.flexDirection = "column";
      } catch {
        showErr("تعذّر الاتصال بالسيرفر. تحقق من الإنترنت وحاول مجددًا.");
        btn.disabled = false;
        btn.textContent = "إرسال الإعلان للمراجعة والموافقة";
      }
    });
  </script>
</body>
</html>`;

export const ADMIN_WEB_HTML = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>لوحة تحكم عواد تحميل</title>
<style>
  :root { --ink:#152f35; --muted:#5f7371; --bg:#f2f6f4; --card:#fff; --line:#d8e3dd; --green:#15866d; --dark:#0f5c4e; --mint:#e5f4ee; --red:#b42318; --red-bg:#feeceb; }
  * { box-sizing: border-box; }
  body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; background: var(--bg); color: var(--ink); margin: 0; padding: 14px; }
  .wrap { max-width: 820px; margin: 0 auto; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 16px; margin-bottom: 14px; }
  .header { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; }
  h1 { margin: 0; font-size: 20px; color: var(--dark); }
  h2 { margin: 0 0 10px; font-size: 16px; color: var(--ink); }
  .sub { font-size: 12px; color: var(--muted); margin-top: 4px; }
  .badge { display:inline-block; padding:4px 10px; border-radius:99px; font-size:11px; font-weight:800; background:var(--mint); color:var(--dark); }
  label { display: block; font-size: 12px; font-weight: 700; margin: 9px 0 4px; }
  input, select, textarea { width: 100%; padding: 10px; border-radius: 10px; border: 1px solid #c7d6ce; font-size: 14px; font-family: inherit; background:#fafcfb; color:var(--ink); }
  textarea { resize: vertical; }
  button, .btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; background: var(--green); color: #fff; border: 0; border-radius: 10px; padding: 10px 15px; font-size:13px; font-weight: 800; cursor: pointer; text-decoration:none; }
  button:disabled { opacity: .6; cursor: wait; }
  button.secondary, .btn.secondary { background: var(--mint); color: var(--dark); }
  button.danger { background: var(--red-bg); color: var(--red); }
  .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  .tabs { display:flex; gap:6px; flex-wrap:wrap; margin-bottom:14px; }
  .tab { flex:1; min-width:110px; background:#e7f1ec; color:var(--dark); }
  .tab.active { background:var(--green); color:#fff; }
  .ad-item { border: 1px solid var(--line); border-radius: 12px; padding: 12px; margin-top: 10px; background: #fbfdfc; }
  .thumbs { display:flex; gap:8px; flex-wrap:wrap; margin-top:8px; }
  .thumb { position:relative; width:84px; height:62px; border-radius:8px; overflow:hidden; border:1px solid var(--line); }
  .thumb img { width:100%; height:100%; object-fit:cover; display:block; }
  .thumb button { position:absolute; top:2px; right:2px; padding:2px 6px; font-size:10px; border-radius:99px; background:#b42318; color:#fff; }
  .toast { position:fixed; bottom:16px; left:50%; transform:translateX(-50%); background:var(--dark); color:#fff; padding:10px 18px; border-radius:12px; font-size:13px; font-weight:700; display:none; z-index:99; box-shadow:0 6px 20px rgba(0,0,0,.22); }
  .downloads { display:flex; gap:8px; flex-wrap:wrap; margin-top:10px; }
  .check { display:flex; align-items:center; gap:6px; margin:0; font-size:13px; font-weight:700; }
  .check input { width:auto; margin:0; }
</style>
</head>
<body>
<div class="wrap">
  <div class="card">
    <div class="header">
      <div>
        <h1>لوحة تحكم المسؤول — عواد تحميل</h1>
        <div class="sub">متصلة مباشرة بقاعدة بيانات Google Cloud Firestore — أي إعلان تضيفه يظهر لكل المستخدمين فورًا</div>
      </div>
      <span class="badge" id="connBadge">متصل بالسحابة ✓</span>
    </div>
    <div class="downloads">
      <a class="btn secondary" href="/download/latest.apk">تحميل التطبيق الموحد APK</a>
    </div>
    <div id="loginBox" class="row" style="margin-top:14px">
      <input id="emailInput" type="email" dir="ltr" placeholder="البريد الإلكتروني للمسؤول" style="max-width:260px" />
      <input id="passInput" type="password" placeholder="كلمة المرور" style="max-width:220px" onkeydown="if(event.key==='Enter')doLogin()" />
      <button onclick="doLogin()">دخول المسؤول</button>
    </div>
  </div>

  <div id="panel" style="display:none">
    <div class="tabs">
      <button class="tab active" data-tab="ads" onclick="switchTab('ads')">الإعلانات والبنرات</button>
      <button class="tab" data-tab="activations" onclick="switchTab('activations');loadActivations()">التفعيلات (واتساب)</button>
      <button class="tab" data-tab="blocklist" onclick="switchTab('blocklist')">قائمة المنع والمسموحات</button>
      <button class="tab" data-tab="items" onclick="switchTab('items')">الأزرار المخصصة</button>
      <button class="tab" data-tab="app" onclick="switchTab('app')">إعدادات التطبيق</button>
      <button class="tab" data-tab="security" onclick="switchTab('security')">الأمان</button>
    </div>

    <div id="tab-ads" class="tab-pane">
      <div class="card">
        <h2 id="adFormTitle">إضافة إعلان متجر / مؤسسة جديد</h2>
        <div class="row" style="margin-bottom:6px">
          <button type="button" class="secondary" onclick="fillStorePreset()">تعبئة قالب جاهز لمتجر / مؤسسة</button>
          <button type="button" class="secondary" onclick="resetAdForm()" id="cancelEditBtn" style="display:none">إلغاء التعديل</button>
        </div>
        <label>عنوان الإعلان *</label><input id="adTitle" placeholder="مثال: خصم 50% على متجر..." />
        <label>الوصف القصير (يظهر بالواجهة الرئيسية)</label><input id="adSub" placeholder="للدعاية والإعلان واتساب: 00201005352684" />
        <label>النص الكامل (يظهر بالصفحة الخلفية للإعلان)</label><textarea id="adFullDesc" rows="3" placeholder="تفاصيل العرض والمميزات..."></textarea>
        <div class="row">
          <div style="flex:1;min-width:160px"><label>اسم المعلن / المتجر</label><input id="adAdv" placeholder="اسم الشركة أو المتجر" /></div>
          <div style="flex:1;min-width:140px"><label>كود الخصم</label><input id="adCode" placeholder="AWWAD20" /></div>
          <div style="flex:1;min-width:160px"><label>واتساب / اتصال</label><input id="adPhone" dir="ltr" placeholder="00201005352684" value="00201005352684" /></div>
        </div>
        <div class="row">
          <div style="flex:1;min-width:140px"><label>الشارة</label><input id="adBadge" value="إعلان" /></div>
          <div style="flex:1;min-width:140px"><label>نص الزر</label><input id="adCta" value="عرض الإعلان" /></div>
          <div style="flex:2;min-width:200px"><label>رابط الموقع أو العرض</label><input id="adUrl" placeholder="https://..." dir="ltr" /></div>
        </div>
        <label>رفع صورة أو بانر من الجهاز (يُحفظ في Google Cloud ويظهر لجميع المستخدمين فورًا)</label>
        <div class="row">
          <input type="file" id="adBannerFile" accept="image/*" style="max-width:300px" />
          <button type="button" class="secondary" id="uploadBannerBtn" onclick="uploadMedia('adBannerFile','banner')">رفع وإضافة البانر</button>
        </div>
        <label>روابط صور البنرات (سطر لكل رابط)</label>
        <textarea id="adBanners" rows="2" placeholder="https://..." dir="ltr" oninput="renderDraftThumbs()"></textarea>
        <div id="draftThumbs" class="thumbs"></div>

        <label>رفع فلاش / GIF أو فيديو دعائي قصير (حتى 20 ميجا)</label>
        <div class="row">
          <input type="file" id="adFlashFile" accept="image/gif,image/webp,video/mp4,video/webm,image/*" style="max-width:300px" />
          <button type="button" class="secondary" id="uploadFlashBtn" onclick="uploadMedia('adFlashFile','flash')">رفع ملف الفلاش</button>
        </div>
        <label>رابط الفلاش / الفيديو / GIF</label><input id="adFlash" placeholder="https://..." dir="ltr" />

        <div class="row" style="margin-top:10px">
          <div style="flex:1;min-width:130px"><label>اللون</label>
            <select id="adColor">
              <option value="#0F5C4E">أخضر داكن</option>
              <option value="#1E3A8A">كحلي</option>
              <option value="#6D28D9">بنفسجي</option>
              <option value="#B45309">ذهبي</option>
              <option value="#991B1B">أحمر</option>
            </select>
          </div>
          <div style="flex:1;min-width:130px"><label>الموقع</label>
            <select id="adPlace">
              <option value="top">أعلى الواجهة</option>
              <option value="bottom">أسفل الواجهة</option>
            </select>
          </div>
          <div style="flex:1;min-width:130px"><label>تأثير الفلاش</label>
            <select id="adFlashStyle">
              <option value="pulse">فلاش نبضي</option>
              <option value="neon">نيون متوهج</option>
              <option value="ticker">شريط متحرك</option>
              <option value="none">ثابت</option>
            </select>
          </div>
          <div style="flex:1;min-width:160px"><label>عند الضغط</label>
            <select id="adOpenMode">
              <option value="landing">فتح الصفحة الخلفية</option>
              <option value="direct">فتح الرابط مباشرة</option>
            </select>
          </div>
        </div>
        <div style="margin-top:12px">
          <button id="saveAdBtn" onclick="submitAd()">نشر الإعلان فورًا لجميع المستخدمين</button>
        </div>
      </div>

      <div class="card">
        <h2>الإعلانات المنشورة حاليًا (<span id="adsCount">0</span>)</h2>
        <div id="adsList"></div>
      </div>
    </div>

    <div id="tab-activations" class="tab-pane" style="display:none">
      <div class="card">
        <div class="header">
          <div>
            <h2>تفعيل التحميل برقم الهاتف والواتساب</h2>
            <div class="sub">عند تفعيل الميزة، لا يمكن لأي مستخدم التحميل إلا بعد تسجيل رقم هاتفه والتواصل معك على واتساب وإدخال كود التفعيل الذي ترسله له بعد موافقتك.</div>
          </div>
          <label class="check"><input type="checkbox" id="agEnabled" onchange="saveActivationGate()" /> تفعيل الميزة</label>
        </div>
        <label>رقم واتساب المسؤول</label>
        <input id="agWa" dir="ltr" placeholder="00201005352684" />
        <label>الرسالة التي تظهر للمستخدم غير المفعّل</label>
        <textarea id="agMsg" rows="2"></textarea>
        <div class="row" style="margin-top:10px">
          <div style="flex:1;min-width:160px">
            <label>عدد الأجهزة المسموحة لكل كود</label>
            <select id="agMaxDevices">
              <option value="1">جهاز واحد (1)</option>
              <option value="2">جهازان (2 — مثلًا جوال + كمبيوتر)</option>
              <option value="3">3 أجهزة</option>
              <option value="4">4 أجهزة</option>
              <option value="5">5 أجهزة</option>
              <option value="10">10 أجهزة</option>
            </select>
          </div>
          <div style="flex:1;min-width:160px">
            <label>أين يعمل الكود عند إصداره؟</label>
            <select id="agAllowedPlatforms">
              <option value="both">جوال وكمبيوتر</option>
              <option value="android">جوال فقط</option>
              <option value="windows">كمبيوتر فقط</option>
            </select>
          </div>
        </div>
        <div style="margin-top:10px" class="row">
          <button onclick="saveActivationGate()">حفظ إعدادات التفعيل</button>
          <button type="button" class="secondary" onclick="loadActivations()">تحديث القائمة</button>
        </div>
      </div>
      <div class="card">
        <div class="header">
          <h2>طلبات التفعيل والأجهزة</h2>
          <div class="row" style="gap:6px">
            <select id="agAdminFilter" onchange="onAgAdminFilterChange()" style="width:auto;min-width:155px">
              <option value="all">عرض: جوال وكمبيوتر</option>
              <option value="android">عرض: جوال فقط</option>
              <option value="windows">عرض: كمبيوتر فقط</option>
            </select>
          </div>
        </div>
        <div id="activationsList"></div>
      </div>
    </div>

    <div id="tab-blocklist" class="tab-pane" style="display:none">
      <div class="card">
        <div class="header">
          <div>
            <h2>قائمة المنع والمسموحات (روابط · كلمات · جمل)</h2>
            <div class="sub">أضف روابط فيديوهات أو قنوات أو مواقع، أو كلمات، أو جمل وعبارات لمنعها أو السماح بها فورًا على الموبايل والكمبيوتر مع الحفاظ على جميع إعداداتك.</div>
          </div>
          <label class="check"><input type="checkbox" id="vpCustomEnabled" checked /> تفعيل قائمة المنع والمسموحات</label>
        </div>

        <div style="border:1px solid #fecaca;background:#fff5f5;border-radius:12px;padding:12px;margin-top:12px">
          <h2 style="color:#b42318;margin:0 0 6px">أولاً: قائمة المنع</h2>
          <label>١. روابط ممنوعة (رابط فيديو، قناة/حساب مثل youtube.com/@channel أو @account، أو موقع كامل — رابط في كل سطر)</label>
          <textarea id="vpBlockedUrls" rows="3" dir="ltr" placeholder="https://youtu.be/...&#10;youtube.com/@channel&#10;@account"></textarea>
          <label>٢. كلمات ممنوعة (مفصولة بفاصلة أو سطر جديد)</label>
          <textarea id="vpBlockedKw" rows="2" placeholder="مثال: مهرجانات، مقالب، ريمكس"></textarea>
          <label>٣. جمل وعبارات ممنوعة (جملة كاملة في كل سطر)</label>
          <textarea id="vpBlockedPhrases" rows="3" placeholder="مثال: مشهد محذوف من الفيلم&#10;لا يصلح للصغار"></textarea>
        </div>

        <div style="border:1px solid #bbf7d0;background:#f0fdf4;border-radius:12px;padding:12px;margin-top:12px">
          <h2 style="color:#0f5c4e;margin:0 0 6px">ثانيًا: قائمة المسموحات</h2>
          <div class="sub" style="margin-bottom:6px">تُستثنى العناصر المضافة هنا من حظر التصنيفات ووضع «السماح فقط بالمفعّل»، مع بقاء فلتر الحماية الشرعية والممنوعات الصريحة مفعّلة دائمًا.</div>
          <label>١. روابط مسموحة (رابط فيديو، قناة/حساب، أو موقع كامل — رابط في كل سطر)</label>
          <textarea id="vpAllowedUrls" rows="3" dir="ltr" placeholder="https://youtu.be/...&#10;youtube.com/@channel&#10;@account"></textarea>
          <label>٢. كلمات مسموحة (مفصولة بفاصلة أو سطر جديد)</label>
          <textarea id="vpAllowedKw" rows="2" placeholder="مثال: قرآن، شرح، محاضرة، درس"></textarea>
          <label>٣. جمل وعبارات مسموحة (جملة كاملة في كل سطر)</label>
          <textarea id="vpAllowedPhrases" rows="3" placeholder="مثال: دورة تعلم البرمجة للمبتدئين&#10;تفسير سورة الكهف"></textarea>
        </div>

        <label style="margin-top:12px">رسالة المنع التي تظهر للمستخدم</label>
        <input id="vpBlockMsg" placeholder="تحميل هذا النوع من الفيديوهات غير مسموح به حاليًا حسب إعدادات إدارة التطبيق." />
        <div style="margin-top:12px"><button onclick="saveVideoPolicy()">حفظ وتفعيل قائمة المنع والمسموحات فورًا</button></div>
      </div>
    </div>

    <div id="tab-items" class="tab-pane" style="display:none">
      <div class="card">
        <h2>إضافة زر / رابط مخصص</h2>
        <label>العنوان *</label><input id="itemTitle" placeholder="مثال: تواصل للإعلان معنا" />
        <label>وصف مختصر</label><input id="itemSub" placeholder="واتساب أو تليجرام مباشر" />
        <label>الرابط</label><input id="itemUrl" placeholder="https://..." dir="ltr" />
        <label>الأيقونة</label>
        <select id="itemIcon">
          <option value="star-outline">نجمة</option>
          <option value="bullhorn-outline">إعلان</option>
          <option value="whatsapp">واتساب</option>
          <option value="send-outline">تليجرام</option>
          <option value="web">رابط</option>
        </select>
        <div style="margin-top:10px"><button onclick="addCustomItem()">إضافة ونشر الزر</button></div>
        <div id="itemsList" style="margin-top:12px"></div>
      </div>
    </div>

    <div id="tab-app" class="tab-pane" style="display:none">
      <div class="card">
        <h2>نصوص الواجهة وإعدادات البرنامج</h2>
        <label>اسم التطبيق</label><input id="brandName" />
        <label>الوصف المختصر</label><input id="brandCaption" />
        <label>العنوان الرئيسي بالواجهة</label><input id="heroTitle" />
        <label>النص الفرعي بالواجهة</label><input id="heroBadge" />
        <label>شريط تنبيه علوي</label><input id="noticeText" placeholder="نص التنبيه أو العرض..." />
        <div class="row" style="margin-top:12px;gap:14px">
          <label class="check"><input type="checkbox" id="noticeEnabled" /> تفعيل التنبيه</label>
          <label class="check"><input type="checkbox" id="showAdsBanner" /> إظهار الإعلانات</label>
          <label class="check"><input type="checkbox" id="showPlatformsAuth" /> قسم تصاريح المنصات</label>
          <label class="check"><input type="checkbox" id="showUtilityRow" /> أزرار الاستيراد والتحديث</label>
          <label class="check"><input type="checkbox" id="maintenanceMode" /> وضع الصيانة</label>
        </div>
        <label>رسالة الصيانة</label><input id="maintenanceMessage" />
        <div class="row" style="margin-top:12px;gap:14px">
          <strong>المنصات:</strong>
          <label class="check"><input type="checkbox" id="pYouTube" /> YouTube</label>
          <label class="check"><input type="checkbox" id="pTikTok" /> TikTok</label>
          <label class="check"><input type="checkbox" id="pInstagram" /> Instagram</label>
          <label class="check"><input type="checkbox" id="pFacebook" /> Facebook</label>
          <label class="check"><input type="checkbox" id="pX" /> X</label>
        </div>
        <div style="margin-top:14px"><button onclick="saveAll()">حفظ ونشر كل التعديلات</button></div>
      </div>

      <div class="card">
        <h2>التحكم في أنواع الفيديوهات المسموحة والممنوعة</h2>
        <p class="sub" style="margin-bottom:10px">تُطبّق هذه القواعد فورًا على تطبيق الأندرويد وبرنامج الكمبيوتر معًا. فلتر الحماية الشرعية (منع العري والرقص والإباحية) يعمل دائمًا تلقائيًا ولا يمكن تعطيله.</p>
        <div class="row" style="gap:14px">
          <label class="check"><input type="checkbox" id="vpEnabled" /> تفعيل التحكم في أنواع الفيديوهات</label>
          <label class="check"><input type="checkbox" id="vpAllowVideo" /> السماح بتحميل الفيديو (MP4)</label>
          <label class="check"><input type="checkbox" id="vpAllowAudio" /> السماح بتحميل الصوت (MP3)</label>
        </div>
        <div class="row" style="margin-top:10px">
          <div style="flex:1;min-width:220px">
            <label>طريقة التطبيق</label>
            <select id="vpMode">
              <option value="blocklist">السماح بالكل عدا الأنواع والكلمات الممنوعة</option>
              <option value="allowlist">السماح فقط بالأنواع أو الكلمات المسموحة المحددة</option>
            </select>
          </div>
          <div style="width:180px">
            <label>أقصى مدة بالدقائق (0 = مفتوح)</label>
            <input id="vpMaxDur" type="number" min="0" max="1440" value="0" />
          </div>
        </div>
        <label style="margin-top:12px">أنواع الفيديوهات (المُعلَّم = مسموح، غير المُعلَّم = ممنوع)</label>
        <div class="row" style="margin-top:6px;gap:12px">
          <label class="check"><input type="checkbox" id="vpCat_religious" /> ديني وإسلامي وقرآن</label>
          <label class="check"><input type="checkbox" id="vpCat_educational" /> تعليمي وشروحات</label>
          <label class="check"><input type="checkbox" id="vpCat_news" /> أخبار ووثائقيات</label>
          <label class="check"><input type="checkbox" id="vpCat_sports" /> رياضة ومباريات</label>
          <label class="check"><input type="checkbox" id="vpCat_comedy" /> ترفيه وكوميديا</label>
          <label class="check"><input type="checkbox" id="vpCat_gaming" /> ألعاب إلكترونية</label>
          <label class="check"><input type="checkbox" id="vpCat_music" /> أغاني وموسيقى</label>
          <label class="check"><input type="checkbox" id="vpCat_movies" /> أفلام ومسلسلات</label>
          <label class="check"><input type="checkbox" id="vpCat_shorts" /> مقاطع قصيرة (Shorts/Reels)</label>
          <label class="check"><input type="checkbox" id="vpCat_live" /> بث مباشر (Live)</label>
        </div>
        <div class="row" style="margin-top:12px">
          <button onclick="saveVideoPolicy()">حفظ سياسة أنواع الفيديوهات فورًا</button>
          <button type="button" class="secondary" onclick="switchTab('blocklist')">إدارة قائمة المنع والمسموحات</button>
        </div>
      </div>
    </div>

    <div id="tab-security" class="tab-pane" style="display:none">
      <div class="card">
        <h2>أمان حساب المسؤول</h2>
        <p style="font-size:13px;color:var(--muted);line-height:1.7">
          بيانات الدخول (البريد الإلكتروني وكلمة المرور ومفتاح التوقيع) محفوظة حصريًا في متغيرات بيئة السيرفر على Google Cloud Run، ولا توجد أي كلمة سر داخل كود التطبيق.
        </p>
      </div>
    </div>
  </div>
</div>
<div id="toast" class="toast"></div>
<script>
let token = "", state = null, editingId = null;
function toast(msg, err) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.style.background = err ? "#b42318" : "#0f5c4e";
  el.style.display = "block";
  clearTimeout(window.__t);
  window.__t = setTimeout(() => { el.style.display = "none"; }, 3500);
}
function esc(s) {
  return String(s || "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
}
function switchTab(name) {
  document.querySelectorAll(".tab").forEach(b => b.classList.toggle("active", b.dataset.tab === name));
  document.querySelectorAll(".tab-pane").forEach(p => p.style.display = p.id === "tab-" + name ? "block" : "none");
}
async function doLogin() {
  const email = document.getElementById("emailInput").value.trim();
  const password = document.getElementById("passInput").value;
  const r = await fetch("/api/admin/login", { method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify({ email, password }) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) return toast(data.error || "بيانات الدخول غير صحيحة", true);
  token = data.token; state = data.config;
  document.getElementById("loginBox").style.display = "none";
  document.getElementById("panel").style.display = "block";
  render();
  toast("تم تسجيل الدخول بنجاح ✓");
}
function renderDraftThumbs() {
  const list = document.getElementById("adBanners").value.split(/\\r?\\n/).map(s => s.trim()).filter(Boolean);
  document.getElementById("draftThumbs").innerHTML = list.map((u, i) =>
    '<div class="thumb"><img src="' + esc(u) + '" /><button type="button" onclick="removeDraftBanner(' + i + ')">×</button></div>'
  ).join("");
}
function removeDraftBanner(idx) {
  const list = document.getElementById("adBanners").value.split(/\\r?\\n/).map(s => s.trim()).filter(Boolean);
  list.splice(idx, 1);
  document.getElementById("adBanners").value = list.join("\\n");
  renderDraftThumbs();
}
function fillStorePreset() {
  if (!document.getElementById("adTitle").value.trim()) document.getElementById("adTitle").value = "عرض مميز للمتاجر والمؤسسات";
  if (!document.getElementById("adSub").value.trim()) document.getElementById("adSub").value = "اضغط لمشاهدة البانر والخصومات كاملة";
  if (!document.getElementById("adFullDesc").value.trim()) document.getElementById("adFullDesc").value = "عرض خاص عبر تطبيق عواد تحميل.\\n\\n• جودة عالية وخدمة عملاء متواصلة.\\n• تواصل معنا مباشرة عبر واتساب.";
  if (!document.getElementById("adPhone").value.trim()) document.getElementById("adPhone").value = "00201005352684";
  document.getElementById("adBadge").value = "متجر / مؤسسة";
}
function resetAdForm() {
  editingId = null;
  document.getElementById("adFormTitle").textContent = "إضافة إعلان متجر / مؤسسة جديد";
  document.getElementById("saveAdBtn").textContent = "نشر الإعلان فورًا لجميع المستخدمين";
  document.getElementById("cancelEditBtn").style.display = "none";
  ["adTitle","adSub","adFullDesc","adAdv","adCode","adUrl","adBanners","adFlash"].forEach(id => document.getElementById(id).value = "");
  document.getElementById("adPhone").value = "00201005352684";
  document.getElementById("adBadge").value = "إعلان";
  document.getElementById("adCta").value = "عرض الإعلان";
  renderDraftThumbs();
}
function editAd(idx) {
  const ad = state.ads[idx];
  if (!ad) return;
  editingId = ad.id;
  document.getElementById("adFormTitle").textContent = "تعديل الإعلان: " + ad.title;
  document.getElementById("saveAdBtn").textContent = "حفظ تعديلات الإعلان";
  document.getElementById("cancelEditBtn").style.display = "inline-flex";
  document.getElementById("adTitle").value = ad.title || "";
  document.getElementById("adSub").value = ad.subtitle || "";
  document.getElementById("adFullDesc").value = ad.fullDescription || "";
  document.getElementById("adAdv").value = ad.advertiserName || "";
  document.getElementById("adCode").value = ad.promoCode || "";
  document.getElementById("adPhone").value = ad.contactPhone || "";
  document.getElementById("adBadge").value = ad.badgeText || "إعلان";
  document.getElementById("adCta").value = ad.ctaText || "عرض الإعلان";
  document.getElementById("adUrl").value = ad.targetUrl || "";
  document.getElementById("adBanners").value = (ad.banners && ad.banners.length ? ad.banners : (ad.imageUrl ? [ad.imageUrl] : [])).join("\\n");
  document.getElementById("adFlash").value = ad.flashMediaUrl || "";
  document.getElementById("adColor").value = ad.accentColor || "#0F5C4E";
  document.getElementById("adPlace").value = ad.placement || "top";
  document.getElementById("adFlashStyle").value = ad.flashStyle || "pulse";
  document.getElementById("adOpenMode").value = ad.openMode || "landing";
  renderDraftThumbs();
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function render() {
  if (!state) return;
  document.getElementById("brandName").value = state.brandName || "";
  document.getElementById("brandCaption").value = state.brandCaption || "";
  document.getElementById("heroTitle").value = state.heroTitle || "";
  document.getElementById("heroBadge").value = state.heroBadge || "";
  document.getElementById("noticeText").value = state.noticeText || "";
  document.getElementById("maintenanceMessage").value = state.maintenanceMessage || "";
  document.getElementById("noticeEnabled").checked = !!state.noticeEnabled;
  document.getElementById("showAdsBanner").checked = state.showAdsBanner !== false;
  document.getElementById("showPlatformsAuth").checked = state.showPlatformsAuth !== false;
  document.getElementById("showUtilityRow").checked = state.showUtilityRow !== false;
  document.getElementById("maintenanceMode").checked = !!state.maintenanceMode;
  ["YouTube","TikTok","Instagram","Facebook","X"].forEach(p => {
    document.getElementById("p"+p).checked = state.enabledPlatforms?.[p] !== false;
  });
  const vp = state.videoPolicy || {};
  document.getElementById("vpEnabled").checked = vp.enabled !== false;
  document.getElementById("vpCustomEnabled").checked = vp.customRulesEnabled !== false;
  document.getElementById("vpAllowVideo").checked = vp.allowVideo !== false;
  document.getElementById("vpAllowAudio").checked = vp.allowAudio !== false;
  document.getElementById("vpMode").value = vp.mode === "allowlist" ? "allowlist" : "blocklist";
  document.getElementById("vpMaxDur").value = Number(vp.maxDurationMinutes || 0);
  ["religious","educational","news","sports","comedy","gaming","music","movies","shorts","live"].forEach(k => {
    document.getElementById("vpCat_" + k).checked = vp.categories?.[k] !== false;
  });
  document.getElementById("vpBlockedUrls").value = (vp.blockedUrls || []).join("\\n");
  document.getElementById("vpBlockedKw").value = (vp.blockedKeywords || []).join("، ");
  document.getElementById("vpBlockedPhrases").value = (vp.blockedPhrases || []).join("\\n");
  document.getElementById("vpAllowedUrls").value = (vp.allowedUrls || []).join("\\n");
  document.getElementById("vpAllowedKw").value = (vp.allowedKeywords || []).join("، ");
  document.getElementById("vpAllowedPhrases").value = (vp.allowedPhrases || []).join("\\n");
  document.getElementById("vpBlockMsg").value = vp.customBlockMessage || "";
  const ads = state.ads || [];
  document.getElementById("adsCount").textContent = ads.length;
  document.getElementById("adsList").innerHTML = ads.map((ad, i) => {
    const thumb = (ad.banners && ad.banners[0]) || ad.imageUrl || "";
    return '<div class="ad-item">' +
      '<div class="row" style="justify-content:space-between"><strong>' + esc(ad.title) + '</strong><span class="badge">' + (ad.isActive ? 'مفعّل' : 'متوقف') + ' · ' + (ad.clicks||0) + ' نقرة</span></div>' +
      (thumb ? '<img src="' + esc(thumb) + '" style="width:100%;max-height:130px;object-fit:cover;border-radius:10px;margin-top:8px" />' : '') +
      '<div class="sub">' + esc(ad.subtitle || '') + '</div>' +
      '<div class="row" style="margin-top:8px">' +
      '<button class="secondary" onclick="editAd(' + i + ')">تعديل</button>' +
      '<button class="secondary" onclick="toggleAd(' + i + ')">' + (ad.isActive ? 'إيقاف' : 'تفعيل') + '</button>' +
      '<button class="danger" onclick="deleteAd(' + i + ')">حذف</button>' +
      '</div></div>';
  }).join("");
  const items = state.customItems || [];
  document.getElementById("itemsList").innerHTML = items.map((it, i) =>
    '<div class="ad-item"><div class="row" style="justify-content:space-between"><strong>' + esc(it.title) + '</strong>' +
    '<div class="row"><button class="secondary" onclick="toggleItem(' + i + ')">' + (it.isActive ? 'إيقاف' : 'تفعيل') + '</button>' +
    '<button class="danger" onclick="deleteItem(' + i + ')">حذف</button></div></div>' +
    '<div class="sub">' + esc(it.subtitle || '') + ' ' + esc(it.url || '') + '</div></div>'
  ).join("");
}
async function uploadMedia(inputId, kind) {
  const input = document.getElementById(inputId);
  const file = input.files && input.files[0];
  if (!file) return toast("اختر ملفًا أولًا", true);
  if (file.size > 20 * 1024 * 1024) return toast("حجم الملف أكبر من 20 ميجابايت", true);
  const btn = document.getElementById(kind === "banner" ? "uploadBannerBtn" : "uploadFlashBtn");
  btn.disabled = true; btn.textContent = "جارٍ الرفع…";
  try {
    const data = await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.timeout = 180000;
      xhr.open("POST", "/api/admin/upload-binary?filename=" + encodeURIComponent(file.name || "banner.jpg"));
      xhr.setRequestHeader("Authorization", "Bearer " + token);
      xhr.setRequestHeader("Content-Type", "application/octet-stream");
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) {
          btn.textContent = "جارٍ الرفع " + Math.min(95, Math.round((ev.loaded / ev.total) * 95)) + "%…";
        }
      };
      xhr.onload = () => {
        try {
          const parsed = JSON.parse(xhr.responseText || "{}");
          if (xhr.status >= 200 && xhr.status < 300 && parsed.url) resolve(parsed);
          else reject(new Error(parsed.error || "تعذر رفع الملف"));
        } catch { reject(new Error("تعذر قراءة استجابة السيرفر")); }
      };
      xhr.onerror = () => reject(new Error("تعذر الاتصال بالسيرفر"));
      xhr.ontimeout = () => reject(new Error("انتهت مهلة الرفع"));
      xhr.send(file);
    });
    if (kind === "banner") {
      const target = document.getElementById("adBanners");
      target.value = (target.value.trim() ? target.value.trim() + "\\n" : "") + data.url;
      renderDraftThumbs();
    } else {
      document.getElementById("adFlash").value = data.url;
    }
    input.value = "";
    toast("تم رفع الملف إلى السحابة ✓");
  } catch (err) {
    toast((err && err.message) || "تعذر رفع الملف", true);
  } finally {
    btn.disabled = false;
    btn.textContent = kind === "banner" ? "رفع وإضافة البانر" : "رفع ملف الفلاش";
  }
}
function collectVideoPolicy() {
  const categories = {};
  ["religious","educational","news","sports","comedy","gaming","music","movies","shorts","live"].forEach(k => {
    categories[k] = document.getElementById("vpCat_" + k).checked;
  });
  return {
    enabled: document.getElementById("vpEnabled").checked,
    customRulesEnabled: document.getElementById("vpCustomEnabled").checked,
    mode: document.getElementById("vpMode").value === "allowlist" ? "allowlist" : "blocklist",
    allowVideo: document.getElementById("vpAllowVideo").checked,
    allowAudio: document.getElementById("vpAllowAudio").checked,
    maxDurationMinutes: Number.parseInt(document.getElementById("vpMaxDur").value || "0", 10) || 0,
    categories,
    blockedUrls: document.getElementById("vpBlockedUrls").value,
    blockedKeywords: document.getElementById("vpBlockedKw").value,
    blockedPhrases: document.getElementById("vpBlockedPhrases").value,
    allowedUrls: document.getElementById("vpAllowedUrls").value,
    allowedKeywords: document.getElementById("vpAllowedKw").value,
    allowedPhrases: document.getElementById("vpAllowedPhrases").value,
    customBlockMessage: document.getElementById("vpBlockMsg").value.trim(),
  };
}
async function saveVideoPolicy() {
  const r = await fetch("/api/admin/video-policy", {
    method: "PUT",
    headers: {"Content-Type":"application/json", "Authorization": "Bearer " + token},
    body: JSON.stringify(collectVideoPolicy()),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.ok) return toast(data.error || "تعذر حفظ سياسة الفيديوهات", true);
  state = data.config;
  render();
  toast("تم حفظ سياسة أنواع الفيديوهات وتطبيقها فورًا على الموبايل والكمبيوتر ✓");
}
async function saveAll() {
  state.brandName = document.getElementById("brandName").value;
  state.brandCaption = document.getElementById("brandCaption").value;
  state.heroTitle = document.getElementById("heroTitle").value;
  state.heroBadge = document.getElementById("heroBadge").value;
  state.noticeText = document.getElementById("noticeText").value;
  state.maintenanceMessage = document.getElementById("maintenanceMessage").value;
  state.noticeEnabled = document.getElementById("noticeEnabled").checked;
  state.showAdsBanner = document.getElementById("showAdsBanner").checked;
  state.showPlatformsAuth = document.getElementById("showPlatformsAuth").checked;
  state.showUtilityRow = document.getElementById("showUtilityRow").checked;
  state.maintenanceMode = document.getElementById("maintenanceMode").checked;
  ["YouTube","TikTok","Instagram","Facebook","X"].forEach(p => {
    state.enabledPlatforms[p] = document.getElementById("p"+p).checked;
  });
  state.videoPolicy = collectVideoPolicy();
  const r = await fetch("/api/admin/state", { method: "PUT", headers: {"Content-Type":"application/json", "Authorization": "Bearer " + token}, body: JSON.stringify(state) });
  if (!r.ok) return toast("تعذر الحفظ", true);
  state = await r.json();
  render();
  toast("تم الحفظ ونُشر لكل المستخدمين فورًا ✓");
}
async function submitAd() {
  const title = document.getElementById("adTitle").value.trim();
  if (!title) return toast("اكتب عنوان الإعلان", true);
  const banners = document.getElementById("adBanners").value.split(/\\r?\\n/).map(s => s.trim()).filter(Boolean);
  const existing = editingId ? (state.ads || []).find(a => a.id === editingId) : null;
  const payload = {
    id: editingId || ("ad-" + Date.now().toString(36)),
    title,
    subtitle: document.getElementById("adSub").value.trim(),
    fullDescription: document.getElementById("adFullDesc").value.trim(),
    advertiserName: document.getElementById("adAdv").value.trim(),
    promoCode: document.getElementById("adCode").value.trim(),
    contactPhone: document.getElementById("adPhone").value.trim(),
    badgeText: document.getElementById("adBadge").value.trim() || "إعلان",
    ctaText: document.getElementById("adCta").value.trim() || "عرض الإعلان",
    targetUrl: document.getElementById("adUrl").value.trim(),
    imageUrl: banners[0] || "",
    banners,
    flashMediaUrl: document.getElementById("adFlash").value.trim(),
    flashStyle: document.getElementById("adFlashStyle").value,
    openMode: document.getElementById("adOpenMode").value,
    accentColor: document.getElementById("adColor").value,
    placement: document.getElementById("adPlace").value,
    isActive: existing ? existing.isActive : true,
    clicks: existing ? existing.clicks : 0
  };
  state.ads = editingId
    ? state.ads.map(a => a.id === editingId ? payload : a)
    : [payload, ...(state.ads || [])];
  resetAdForm();
  await saveAll();
}
async function toggleAd(i) { state.ads[i].isActive = !state.ads[i].isActive; await saveAll(); }
async function deleteAd(i) { if (!confirm("حذف الإعلان؟")) return; state.ads.splice(i, 1); await saveAll(); }
async function addCustomItem() {
  const title = document.getElementById("itemTitle").value.trim();
  if (!title) return toast("أدخل عنوان الزر", true);
  state.customItems = state.customItems || [];
  state.customItems.unshift({ id: "item-" + Date.now().toString(36), title, subtitle: document.getElementById("itemSub").value.trim(), url: document.getElementById("itemUrl").value.trim(), icon: document.getElementById("itemIcon").value, isActive: true });
  document.getElementById("itemTitle").value = ""; document.getElementById("itemSub").value = ""; document.getElementById("itemUrl").value = "";
  await saveAll();
}
async function toggleItem(i) { state.customItems[i].isActive = !state.customItems[i].isActive; await saveAll(); }
async function deleteItem(i) { state.customItems.splice(i, 1); await saveAll(); }
async function updatePin() {
  const currentPin = document.getElementById("curPin").value.trim();
  const newPin = document.getElementById("newPin").value.trim();
  const r = await fetch("/api/admin/pin", { method: "PUT", headers: {"Content-Type":"application/json", "Authorization": "Bearer " + token}, body: JSON.stringify({ currentPin, newPin }) });
  const data = await r.json();
  if (!r.ok) return toast(data.error || "تعذر التحديث", true);
  token = data.token;
  document.getElementById("curPin").value = ""; document.getElementById("newPin").value = "";
  toast("تم تغيير رمز المسؤول بنجاح ✓");
}
async function saveActivationGate(extraPatch) {
  const payload = Object.assign({
    enabled: document.getElementById("agEnabled").checked,
    adminWhatsapp: document.getElementById("agWa").value.trim(),
    message: document.getElementById("agMsg").value.trim(),
    maxDevicesPerCode: Number(document.getElementById("agMaxDevices").value) || 1,
    allowedPlatforms: document.getElementById("agAllowedPlatforms").value || "both",
    adminListFilter: document.getElementById("agAdminFilter").value || "all"
  }, extraPatch || {});
  const r = await fetch("/api/admin/activation-gate", {
    method: "PUT",
    headers: {"Content-Type":"application/json", "Authorization": "Bearer " + token},
    body: JSON.stringify(payload)
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.ok) return toast(data.error || "تعذر حفظ إعدادات التفعيل", true);
  state = data.config;
  toast("تم حفظ إعدادات التفعيل عبر واتساب ✓");
}
let cachedActivations = [];
async function onAgAdminFilterChange() {
  renderActivationsList();
  await saveActivationGate({ adminListFilter: document.getElementById("agAdminFilter").value || "all" });
}
function renderActivationsList() {
  const filter = document.getElementById("agAdminFilter").value || "all";
  const list = cachedActivations.filter(it => filter === "all" ? true : (filter === "windows" ? it.platform === "windows" : it.platform !== "windows"));
  const labels = { pending:"بانتظار الموافقة", approved:"تمت الموافقة (بانتظار الكود)", activated:"مفعّل", blocked:"موقوف" };
  const scopeLabels = { both:"جوال وكمبيوتر", android:"جوال فقط", windows:"كمبيوتر فقط" };
  document.getElementById("activationsList").innerHTML = list.length ? list.map(it =>
    '<div class="ad-item">' +
    '<div class="row" style="justify-content:space-between"><strong dir="ltr">' + esc(it.phone) + '</strong>' +
    '<span class="badge">' + esc(labels[it.status] || it.status) + (it.activationCode ? ' · كود: ' + esc(it.activationCode) : '') + '</span></div>' +
    '<div class="sub">' + (it.name ? esc(it.name) + ' · ' : '') + 'جهاز: ' + esc(String(it.deviceId||"").slice(-6).toUpperCase()) + ' · ' + (it.platform === "windows" ? "كمبيوتر" : "أندرويد") +
    (it.activationCode ? (' · الأجهزة: ' + esc((it.usedDevicesCount ?? (it.status === "activated" ? 1 : 0)) + '/' + (it.maxDevices || 1)) + ' (' + esc(scopeLabels[it.allowedPlatforms || "both"] || "جوال وكمبيوتر") + ')') : '') + '</div>' +
    '<div class="row" style="margin-top:8px">' +
    '<button onclick="actApprove(\'' + esc(it.deviceId) + '\')">' + (it.status === "approved" ? "تجديد الكود" : "موافقة وتوليد كود") + '</button>' +
    (it.whatsappSendUrl ? '<a class="btn" style="background:#16a34a" target="_blank" href="' + esc(it.whatsappSendUrl) + '">إرسال الكود واتساب</a>' : '') +
    (it.status !== "activated" ? '<button class="secondary" onclick="actDirect(\'' + esc(it.deviceId) + '\')">تفعيل مباشر</button>' : '') +
    (it.status !== "blocked" ? '<button class="danger" onclick="actBlock(\'' + esc(it.deviceId) + '\')">إيقاف</button>' : '') +
    '<button class="secondary" onclick="actDelete(\'' + esc(it.deviceId) + '\')">حذف</button>' +
    '</div></div>'
  ).join("") : '<p class="sub">' + (cachedActivations.length ? 'لا توجد طلبات مطابقة للتصفية الحالية.' : 'لا توجد طلبات تفعيل حتى الآن.') + '</p>';
}
async function loadActivations() {
  const r = await fetch("/api/admin/activations?_t=" + Date.now(), {
    headers: { "Authorization": "Bearer " + token }
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.ok) return;
  document.getElementById("agEnabled").checked = !!data.gate?.enabled;
  document.getElementById("agWa").value = data.gate?.adminWhatsapp || "00201005352684";
  document.getElementById("agMsg").value = data.gate?.message || "";
  document.getElementById("agMaxDevices").value = String(data.gate?.maxDevicesPerCode || 1);
  document.getElementById("agAllowedPlatforms").value = data.gate?.allowedPlatforms || "both";
  document.getElementById("agAdminFilter").value = data.gate?.adminListFilter || "all";
  cachedActivations = data.requests || [];
  renderActivationsList();
}
async function actApprove(id) {
  const r = await fetch("/api/admin/activations/" + encodeURIComponent(id) + "/approve", {
    method: "POST",
    headers: { "Authorization": "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({
      maxDevices: Number(document.getElementById("agMaxDevices").value) || 1,
      allowedPlatforms: document.getElementById("agAllowedPlatforms").value || "both"
    })
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return toast(d.error || "تعذر الموافقة", true);
  toast("تم توليد الكود: " + d.activationCode + " (الأجهزة: " + (d.maxDevices || 1) + ") ✓");
  if (d.whatsappSendUrl) window.open(d.whatsappSendUrl, "_blank");
  await loadActivations();
}
async function actDirect(id) {
  const r = await fetch("/api/admin/activations/" + encodeURIComponent(id) + "/activate-direct", { method: "POST", headers: { "Authorization": "Bearer " + token } });
  if (r.ok) { toast("تم التفعيل المباشر ✓"); await loadActivations(); }
}
async function actBlock(id) {
  const r = await fetch("/api/admin/activations/" + encodeURIComponent(id) + "/block", { method: "POST", headers: { "Authorization": "Bearer " + token } });
  if (r.ok) { toast("تم إيقاف الجهاز ✓"); await loadActivations(); }
}
async function actDelete(id) {
  if (!confirm("حذف طلب التفعيل؟")) return;
  const r = await fetch("/api/admin/activations/" + encodeURIComponent(id), { method: "DELETE", headers: { "Authorization": "Bearer " + token } });
  if (r.ok) { toast("تم الحذف ✓"); await loadActivations(); }
}
</script>
</body>
</html>`;

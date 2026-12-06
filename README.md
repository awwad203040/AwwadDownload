# عواد تحميل

تطبيق Android بواجهة عربية لاستقبال رابط فيديو عبر قائمة المشاركة أو لصقه يدويًا، ثم إرسال طلب التنزيل إلى خادم خلفي.

## تنزيل APK مستقل

كل تحديث إلى `main` يشغّل GitHub Actions. ينشئ سير العمل ملفات Android على عامل GitHub، ويبني **Release APK** يحتوي حزمة JavaScript داخل التطبيق، ثم ينشره كملف GitHub Release. لا يحتاج الهاتف إلى Metro، ولا يُرفع التطبيق إلى Expo ولا يلزم حساب Expo أو EAS؛ يستخدم Expo CLI لتوليد مشروع Android على عامل البناء فقط.

افتح [صفحة الإصدارات](https://github.com/awwad203040/AwwadDownload/releases) ونزّل `Awwad.Apk` من أحدث إصدار. ويمكن استخدام رابط مباشر وفق صيغة: `https://github.com/awwad203040/AwwadDownload/releases/download/apk-build-N/Awwad.Apk`، حيث `N` رقم تشغيل البناء.

> إصدارات Debug غير مناسبة للتثبيت المستقل؛ فهي لا تحتوي عادةً حزمة JavaScript وتتوقع اتصالًا بخادم Metro. يتحقق سير العمل الآن من تضمين الحزمة قبل نشر APK.

## إعداد الخادم قبل التنزيل على هاتف حقيقي

الخادم الافتراضي منشور على `https://awadload-4jtptf7c.manus.space`، ويُضمّن عنوانه تلقائيًا في APK الذي يبنيه GitHub Actions. تحققت استجابة `/api/health` عبر HTTPS. يحتاج الخادم إلى Python مع `yt-dlp` وFFmpeg، ويوفر مسارات التطبيق (`/api/video/info` و`/api/downloads`).

لا تحتاج عادةً إلى إنشاء متغير GitHub. إذا استبدلت الخادم، افتح **Settings → Secrets and variables → Actions → Variables → New repository variable** وأنشئ متغيرًا لتجاوز العنوان الافتراضي:

- الاسم: `EXPO_PUBLIC_API_BASE_URL`
- القيمة: عنوان HTTPS عام لخادمك البديل (لا تستخدم عنوان المحاكي على هاتف حقيقي)

ثم أعد تشغيل سير العمل من تبويب **Actions** أو ادفع تحديثًا إلى `main`. راجع [`BACKEND_AND_APK_AR.md`](./BACKEND_AND_APK_AR.md) لمتطلبات الخادم وحدوده.

## ملاحظات

- المشروع الحالي Expo/React Native وTypeScript، وليس مشروع Flutter خالصًا.
- APK الناتج إصدار تثبيت تجريبي؛ إعداد مفتاح توقيع ثابت للتحديثات المتتابعة أو للنشر في Google Play لم يُضبط بعد.
- قد يطلب Android السماح بتثبيت التطبيقات من هذا المصدر عند فتح APK.
- استخدم التطبيق للمحتوى الذي تملكه أو لديك إذن بتنزيله، واحترم حقوق النشر وشروط المنصات.

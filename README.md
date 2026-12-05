# عواد تحميل

تطبيق Android بواجهة عربية لاستقبال رابط فيديو عبر قائمة المشاركة، أو لصقه يدويًا، ثم إرسال طلب التنزيل إلى خادم خلفي.

## بناء APK تلقائيًا

كل تحديث إلى فرع `main` يشغّل GitHub Actions. ينشئ سير العمل ملفات Android محليًا على عامل GitHub، ويبني Debug APK باستخدام Gradle، ثم ينشره كملف في GitHub Release. لا يرفع التطبيق إلى Expo ولا يحتاج حساب Expo أو EAS؛ يستخدم Expo CLI فقط لتوليد مشروع Android من مصدر React Native.

بعد نجاح أول تشغيل، يكون رابط الملف المباشر في صفحة الإصدارات. الصيغة: `https://github.com/awwad203040/AwwadDownload/releases/download/apk-build-N/app-debug.apk`، حيث `N` رقم تشغيل البناء. افتح الرابط على الهاتف لتنزيل الملف.

## إعداد الخادم قبل تثبيت APK على هاتف حقيقي

التطبيق يحتاج Backend متاحًا على الإنترنت أو على شبكة الهاتف. في GitHub افتح **Settings → Secrets and variables → Actions → Variables → New repository variable**، وأنشئ المتغير:

- الاسم: `EXPO_PUBLIC_API_BASE_URL`
- القيمة: عنوان HTTPS العام للخادم، مثل `https://api.example.com`

ثم أعد تشغيل سير العمل من تبويب **Actions** أو ادفع تحديثًا إلى `main`. العنوان الافتراضي `10.0.2.2` مخصص لمحاكي Android وليس هاتفًا حقيقيًا. راجع [`BACKEND_AND_APK_AR.md`](./BACKEND_AND_APK_AR.md) لتفاصيل الخادم والبناء.

## ملاحظات

- هذا APK تجريبي (Debug) وليس إصدارًا موقعًا للنشر في Google Play.
- يتطلب تحديث APK فوق نسخة سابقة أن تستخدم النسختان شهادة التوقيع نفسها؛ بناء Debug التلقائي ليس إعداد توقيع إصدار دائم.
- استخدم التطبيق للمحتوى الذي تملكه أو لديك إذن بتنزيله، واحترم حقوق النشر وشروط المنصات.
- المشروع الحالي Expo/React Native وTypeScript، وليس مشروع Flutter خالصًا.

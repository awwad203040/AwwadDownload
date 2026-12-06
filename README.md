# عواد تحميل

تطبيق Android بواجهة عربية لاستقبال رابط فيديو عبر قائمة المشاركة أو لصقه يدويًا، ثم إرسال طلب التنزيل إلى خادم خلفي.

## تنزيل APK مستقل

كل تحديث إلى `main` يشغّل GitHub Actions. ينشئ سير العمل ملفات Android على عامل GitHub، ويبني **Release APK** يحتوي حزمة JavaScript داخل التطبيق، ثم ينشره كملف GitHub Release. لا يحتاج الهاتف إلى Metro، ولا يُرفع التطبيق إلى Expo ولا يلزم حساب Expo أو EAS؛ يستخدم Expo CLI لتوليد مشروع Android على عامل البناء فقط.

افتح [صفحة الإصدارات](https://github.com/awwad203040/AwwadDownload/releases) ونزّل `app-release.apk` من أحدث إصدار. ويمكن استخدام رابط مباشر وفق صيغة: `https://github.com/awwad203040/AwwadDownload/releases/download/apk-build-N/app-release.apk`، حيث `N` رقم تشغيل البناء.

> إصدارات Debug غير مناسبة للتثبيت المستقل؛ فهي لا تحتوي عادةً حزمة JavaScript وتتوقع اتصالًا بخادم Metro. يتحقق سير العمل الآن من تضمين الحزمة قبل نشر APK.

## إعداد الخادم قبل التنزيل على هاتف حقيقي

يحتاج التطبيق إلى Backend متاح على الإنترنت أو شبكة الهاتف. في GitHub افتح **Settings → Secrets and variables → Actions → Variables → New repository variable**، وأنشئ:

- الاسم: `EXPO_PUBLIC_API_BASE_URL`
- القيمة: عنوان HTTPS عام للخادم، مثل `https://api.example.com`

ثم أعد تشغيل سير العمل من تبويب **Actions** أو ادفع تحديثًا إلى `main`. العنوان الافتراضي `10.0.2.2` مخصص لمحاكي Android وليس هاتفًا حقيقيًا. راجع [`BACKEND_AND_APK_AR.md`](./BACKEND_AND_APK_AR.md) للتفاصيل.

## ملاحظات

- المشروع الحالي Expo/React Native وTypeScript، وليس مشروع Flutter خالصًا.
- APK الناتج إصدار تثبيت تجريبي؛ إعداد مفتاح توقيع ثابت للتحديثات المتتابعة أو للنشر في Google Play لم يُضبط بعد.
- قد يطلب Android السماح بتثبيت التطبيقات من هذا المصدر عند فتح APK.
- استخدم التطبيق للمحتوى الذي تملكه أو لديك إذن بتنزيله، واحترم حقوق النشر وشروط المنصات.

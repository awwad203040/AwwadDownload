import { publicMp4Url } from "./direct-mp4";
import { classifyVideoUrl, type VideoPlatform } from "./share-url";

export type LinkReview = {
  url: string;
  platform: VideoPlatform;
  guidance: string;
  canDownloadMp4?: true;
};

/** Classify a shared/pasted URL entirely on-device. This function must never perform I/O. */
export function reviewVideoUrl(raw: string): LinkReview | null {
  const url = raw.trim();
  const platform = classifyVideoUrl(url);
  if (!platform) return null;

  if (publicMp4Url(url)) {
    return {
      url, platform, canDownloadMp4: true,
      guidance: "رابط ملف MP4 مباشر من مصدر مدعوم. نزّله فقط إذا كان مسموحًا لك بحفظه. الحد الأقصى 16 ميغابايت.",
    };
  }
  const parsed = new URL(url);
  const directFile = /\.(?:mp4|m4v|mov|webm|mkv|3gp|avi|ts)$/i.test(parsed.pathname);
  let guidance = directFile
    ? "يبدو أن هذا رابط ملف مباشر، لكن التنزيل المباشر يقتصر على ملفات MP4 من مصادر محددة دون تحويل أو رابط موقّع. افتح المصدر الرسمي أو استورد الملف بعد حفظه على الجهاز."
    : platform === "منصة أخرى"
      ? "هذا المصدر غير مدعوم للتنزيل داخل التطبيق. افتح الرابط من الموقع الرسمي أو استورد فيديو محفوظًا بالطريقة المسموحة."
      : "التنزيل من رابط المنشور غير متاح في هذا الإصدار. افتح المنشور في المنصة؛ إذا ظهر خيار الحفظ، احفظ الفيديو ثم استورده هنا.";
  if (platform === "YouTube") {
    guidance = directFile
      ? "يبدو رابط ملف مباشرًا، لكن التطبيق لا يتبعه قبل التحقق من كل تحويل ومصدر. لفيديوهاتك استخدم YouTube Studio أو Google Takeout ثم استورد الملف."
      : "التنزيل من رابط YouTube غير متاح في هذا الإصدار؛ لم نتحقق من حالة الفيديو. لفيديوهاتك، استخدم YouTube Studio أو Google Takeout، ثم استورد الملف المحفوظ. للمحتوى الآخر افتح YouTube واتبع خياراته الرسمية.";
  } else if (platform === "Messenger") {
    guidance = "لا يُنزّل التطبيق الرسائل أو الفيديوهات الخاصة. افتح Messenger واحفظ الملف بالطريقة الرسمية إن كان ذلك متاحًا، ثم استورده هنا.";
  } else if (platform === "Instagram") {
    guidance = "التنزيل من رابط المنشور غير متاح داخل التطبيق. إذا ظهر «تنزيل» في قائمة المشاركة للمقطع، استخدمه ثم استورد الملف.";
  } else if (platform === "X") {
    guidance = "التنزيل من رابط منشور X غير متاح داخل التطبيق. افتح المنشور؛ إذا ظهر خيار تنزيل الفيديو، احفظه ثم استورده هنا.";
  } else if (platform === "TikTok") {
    guidance = "احترم اختيار الناشر. إذا ظهر خيار «حفظ الفيديو» في TikTok، احفظه هناك ثم استورده؛ وإلا افتح الرابط فقط. لا يتجاوز التطبيق منع التنزيل.";
  }

  return { url, platform, guidance };
}

import { classifyVideoUrl, type VideoPlatform } from "./share-url";

export type LinkReview = {
  url: string;
  platform: VideoPlatform;
  guidance: string;
};

/** Classify a shared/pasted URL entirely on-device. This function must never perform I/O. */
export function reviewVideoUrl(raw: string): LinkReview | null {
  const url = raw.trim();
  const platform = classifyVideoUrl(url);
  if (!platform) return null;

  const parsed = new URL(url);
  const directFile = /\.(?:mp4|m4v|mov|webm|mkv|3gp|avi|ts)$/i.test(parsed.pathname);
  let guidance = directFile
    ? "يبدو أن هذا رابط ملف مباشر، لكن تنزيل الروابط المباشرة غير مفعّل لأن التطبيق لا يستطيع التحقق من كل تحويل ووجهة بأمان. افتح المصدر الرسمي أو استورد الملف بعد حفظه على الجهاز."
    : platform === "منصة أخرى"
      ? "هذا المصدر غير مدعوم للتنزيل داخل التطبيق. افتح الرابط من الموقع الرسمي أو استورد فيديو محفوظًا بالطريقة المسموحة."
      : "التنزيل من رابط المنشور غير متاح في هذا الإصدار. افتح المنشور في المنصة؛ إذا ظهر خيار الحفظ، احفظ الفيديو ثم استورده هنا.";
  if (platform === "YouTube") {
    guidance = directFile
      ? "يبدو رابط ملف مباشرًا، لكن التطبيق لا يتبعه قبل التحقق من كل تحويل ومصدر. لفيديوهاتك استخدم YouTube Studio أو Google Takeout ثم استورد الملف."
      : "التنزيل من رابط YouTube غير متاح في هذا الإصدار؛ لم نتحقق من حالة الفيديو. لفيديوهاتك، استخدم YouTube Studio أو Google Takeout، ثم استورد الملف المحفوظ. للمحتوى الآخر افتح YouTube واتبع خياراته الرسمية.";
  } else if (platform === "Messenger") {
    guidance = "لا يُنزّل التطبيق الرسائل أو الفيديوهات الخاصة. افتح Messenger واحفظ الملف بالطريقة الرسمية إن كان ذلك متاحًا، ثم استورده هنا.";
  } else if (platform === "TikTok") {
    guidance = "احترم اختيار الناشر. إذا ظهر خيار «حفظ الفيديو» في TikTok، احفظه هناك ثم استورده؛ وإلا افتح الرابط فقط. لا يتجاوز التطبيق منع التنزيل.";
  }

  return { url, platform, guidance };
}

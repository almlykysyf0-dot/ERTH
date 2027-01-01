'use client'
import React, { useState } from 'react'
import {
  useStore,
  useLang,
  useData,
  ensure,
  api,
  notify,
  showError,
  Wait,
  modal,
  Jump,
  Title,
  bytes,
  Arrow,
  Any,
} from './common'
import { How, FAQ } from './home'
import { CheckCircle2, CircleAlert, Play, RefreshCcw, ExternalLink } from 'lucide-react'
export default function Info() {
  const { t, en } = useLang(),
    { route, home } = useStore()
  const { data: s, error } = useData('health', route === 'status')
  const [sent, confirm] = useState(false)
  const pages: Any = {
    about: [
      t('عن إرث', 'About ERTH'),
      t('نحفظ الماضي، لنمنحه مستقبلًا.', 'Preserving the Past, Empowering the Future.'),
      t(
        'صورة قديمة قد تحمل آخر ملامح بيت أو وجه. وتسجيل قصير قد يكون آخر ما بقي من صوت شخص نحبه. تجمع إرث بين ترميم الوسائط وتوثيق قصصها، مع عناية خاصة بالذاكرة اليمنية والعربية.',
        'An old photograph can hold the last trace of a home or a face. A short recording can carry a loved one’s voice. ERTH pairs restoration with provenance and storytelling, with a particular focus on Yemen and the Arab world.',
      ),
      t('رسالتنا', 'Our mission'),
      t(
        'نمنح العائلات والباحثين والطلاب والمؤسسات أدوات لحفظ الأصول ومراجعة أثر التعديل خطوة بخطوة، حتى يستطيع من يأتي بعدنا فهم ما تغيّر.',
        'We help families, scholars, students and institutions preserve originals and record how each copy was changed.',
      ),
    ],
    privacy: [
      t('الخصوصية', 'Privacy'),
      t('أين تُحفظ بياناتك؟', 'Where is data stored?'),
      t(
        'يحفظ خادم إرث المحلي اسم الحساب والبريد وبصمة كلمة المرور وملفات الوسائط ونسخها والبيانات التي تضيفها. تتم المعالجة على الخادم، ولا تُرسل موادك إلى خدمة ذكاء اصطناعي خارجية أو تستخدم للتدريب. يحتاج البريد الاختياري إلى خادم SMTP يحدده المشغّل.',
        'Your server stores account details, password hashes, media, copies and metadata. Processing stays on that server. Your files are neither sent to external AI services nor used for training. Optional mail uses the operator’s SMTP server.',
      ),
      t('المشاركة والحذف', 'Access and deletion'),
      t(
        'تقيّد الواجهة الملفات بصاحب الحساب أو حامل الرابط الصالح. يستطيع من لديه وصول إداري مباشر إلى نظام التشغيل قراءة مجلد البيانات، لذا احمِ الجهاز والنسخ الاحتياطية. يحتفظ المتصفح بالتفضيلات وآخر عمليات البحث. من الإعدادات يمكنك إلغاء الروابط ومسح السجل وتصدير البيانات وحذف الحساب. تُنظّف حسابات الضيوف المنتهية عند بدء الخادم.',
        'Only the owner or a valid link holder can access files through the app. System operators with disk access can read stored files. Secure the device and backups. Preferences and recent searches remain in your browser. Revoke links, clear searches, export or delete data in settings. Expired guests are purged on server startup.',
      ),
    ],
    terms: [
      t('شروط الاستخدام', 'Terms of use'),
      t('احترام أصحاب الذكريات', 'Respect the people in the archive'),
      t(
        'ارفع ما تملك حق معالجته ومشاركته. استأذن أصحاب التسجيلات واحترم تراخيص المعروضات وحقوق من يظهر فيها. تجنّب مشاركة وثائق الهوية والمعلومات الحساسة عبر الروابط العامة.',
        'Upload material you have permission to process and share. Get consent before recording and respect exhibit licenses. Keep sensitive material away from shared links.',
      ),
      t('حدود الاستعادة', 'Restoration limits'),
      t(
        'راجِع النسخ المشتقة والنصوص المستخرجة قبل الاستشهاد بها. ينشئ الترميم الموضعي تفاصيل تقديرية. احفظ نسخًا مستقلة من المواد التي لا تُعوّض.',
        'Review derivatives and OCR before citing them. Inpainting estimates missing details. Retain independent copies of irreplaceable files.',
      ),
    ],
    access: [
      t('إمكانية الوصول', 'Accessibility'),
      t('التنقل والمقارنة', 'Navigation and comparison'),
      t(
        'تنقّل بمفتاح Tab وفعّل العنصر بزر الإدخال، وأغلق النوافذ بمفتاح Escape. يمكن تحريك فاصل المقارنة بالأسهم وتغيير المظهر من الإعدادات. تحترم الحركات إعداد تقليل الحركة.',
        'Tab through the page, press Enter to activate and Escape to dismiss dialogs. Adjust comparisons with arrow keys and choose a theme in settings. Animations respect reduced motion.',
      ),
      t('العرض البديل', 'Alternative views'),
      t(
        'استخدم عرض القائمة للأرشيف والعرض الشبكي للمتحف بدل الجولة. تظهر قيم التحليل الرقمية إلى جانب المخططات. بعض التفاعلات ثلاثية الأبعاد تحتاج لمؤشر.',
        'Use the list in the archive or the flat museum grid. Numerical values accompany plots. Some 3D tools require a pointer.',
      ),
    ],
    how: [t('كيف يعمل إرث؟', 'How it works')],
    help: [t('مركز المساعدة', 'Help center')],
    credits: [t('المصادر والتراخيص', 'Sources and licenses')],
    status: [t('حالة النظام', 'System status')],
    contact: [t('تواصل مع مسؤول إرث', 'Contact your ERTH operator')],
  }
  const [h, ...content] = pages[route] || [t('الصفحة غير موجودة', 'Page not found')]
  return (
    <main className="wrap standalone">
      <Title title={h} />
      <div className="prose">
        {content.map((x: string, i: number) => (i % 2 ? <p key={i}>{x}</p> : <h3 key={i}>{x}</h3>))}
        {['help', 'how'].includes(route) && (
          <>
            <How />
            <button className="btn" onClick={() => modal('tour')}>
              <Play />
              {t('ابدأ الجولة', 'Take a tour')}
            </button>
            <section className="panel stack">
              <h3>{t('محرّر الصور', 'Photo editor')}</h3>
              <p>
                {t(
                  'افتح صورة أو صورتين معًا. اختر إزالة الخلفية واضبط حساسية اللون. أضف طبقة رسم أو نصًا. من دمج الصور غيّر العتامة ووضع الدمج. في الجوال مرّر شريط الأدوات أفقيًا. احفظ قبل مغادرة المحرّر ثم افتح التصميم من سجل النسخ.',
                  'Open one or two photos. Remove the background and adjust color tolerance. Add a drawing or text layer. Under Blend, change opacity and mode. Swipe the toolbar sideways on mobile. Export before leaving, then reopen your design from version history.',
                )}
              </p>
              <p dir="ltr">Ctrl Z / Ctrl Y · Ctrl S · Ctrl O · B / V / C</p>
              <Jump primary to="editor">
                {t('جرّب المحرّر', 'Try the editor')}
              </Jump>
            </section>
            <FAQ />
            <p>
              {t(
                'اضغط Ctrl + K للبحث والتنقل. استخدم الجواز الرقمي لإضافة وصف أو تنزيل التقرير عبر الطباعة.',
                'Press Ctrl + K for navigation and search. Add a description in the passport and use Print to save the report.',
              )}
            </p>
            <Jump to="contact">{t('طلب مساعدة', 'Contact support')}</Jump>
          </>
        )}
        {route === 'status' &&
          (s ? (
            <>
              <div className="panel stack statusbox">
                {[
                  ['database', t('قاعدة البيانات', 'Database')],
                  ['ffmpeg', t('معالجة الصوت والفيديو', 'Audio and video')],
                  ['ocr', t('التعرف على النصوص', 'Text recognition')],
                  ['mail', t('خادم البريد', 'Mail')],
                  ['speech', t('تفريغ الكلام', 'Speech recognition')],
                  ['gpu', t('التسريع الرسومي للمعالجة', 'GPU processing')],
                ].map(([k, l]) => (
                  <div className="row spread" key={k}>
                    {l}
                    <span>
                      {s[k] ? <CheckCircle2 /> : <CircleAlert />}{' '}
                      {s[k] ? t('متاح', 'Available') : t('غير مهيّأ', 'Not configured')}
                    </span>
                  </div>
                ))}
              </div>
              <p>
                {t('حجم الرفع الأقصى', 'Maximum upload')} · {bytes(s.max)} ·{' '}
                {t('مهام متزامنة', 'Concurrent jobs')} {s.workers}
              </p>
              <p>
                {t(
                  'يعمل المساعد بقواعد محلية. نماذج التلوين واستعادة الوجوه والبحث الدلالي وإعادة البناء من صور متعددة غير مدمجة في هذه النسخة.',
                  'The assistant uses local rules. Colorization, face reconstruction, semantic embeddings and photogrammetry are not integrated in this release.',
                )}
              </p>
            </>
          ) : (
            <Wait error={error} />
          ))}
        {route === 'credits' && (
          <>
            <p>
              {t(
                'مشهد البداية وأغلفة المختبرات وزجاجة العطر وخلفياتها صور توضيحية مولّدة. أُعدّت عينات التدريس محليًا، ومنها نص اصطناعي ومجسم هندسي وصوت حاسوبي. المعروضات الموثقة أدناه منفصلة عن العيّنات.',
                'Hero, lab covers, perfume bottle and product backdrops are AI illustrations. Teaching materials include synthetic speech, sample text and an original mesh. The sourced collection is listed below.',
              )}
            </p>
            {home.museum.map((x: Any) => (
              <div className="row" key={x.id}>
                <a href={x.url} target="_blank" rel="noopener" className="textlink">
                  {en ? x.en : x.ar}
                  <ExternalLink />
                </a>
                <span>{x.credit}</span>
                <a href={x.rights} target="_blank" rel="noopener">
                  {x.license}
                </a>
              </div>
            ))}
            <p dir="ltr">
              IBM Plex Sans Arabic · Amiri · Inter (SIL OFL) · Lucide (ISC) · React, Three.js, XYFlow (MIT) ·
              WaveSurfer (BSD-3-Clause) · OpenCV, Tesseract (Apache-2.0)
            </p>
            <p>
              {t(
                'تتوفر إشعارات الترخيص في دليل المشروع وملفات الحزم.',
                'License notices are included in project documentation and dependencies.',
              )}
            </p>
          </>
        )}
        {route === 'contact' &&
          (sent ? (
            <p>{t('حُفظ طلبك في صندوق الدعم المحلي.', 'Saved to the local support inbox.')}</p>
          ) : (
            <form
              className="panel statusbox"
              onSubmit={async (e) => {
                e.preventDefault()
                const data = Object.fromEntries(new FormData(e.currentTarget))
                try {
                  await ensure()
                  await api('records', 'POST', {
                    kind: 'message',
                    name: data.name,
                    details: { message: data.message },
                  })
                  confirm(true)
                } catch (e) {
                  showError(e)
                }
              }}
            >
              <p>
                {t(
                  'تصل رسالتك إلى مدير هذا الخادم المحلي فقط. لا ترفق بيانات حساسة.',
                  'This goes to the local administrator. Keep private data out of the message.',
                )}
              </p>
              <label>
                {t('الموضوع', 'Subject')}
                <input type="text" name="name" maxLength={120} required />
              </label>
              <label>
                {t('الرسالة', 'Message')}
                <textarea name="message" required maxLength={3000} />
              </label>
              <button className="btn primary">{t('إرسال إلى الإدارة المحلية', 'Submit locally')}</button>
            </form>
          ))}
        <Jump to="home">{t('العودة للرئيسية', 'Back home')}</Jump>
      </div>
    </main>
  )
}

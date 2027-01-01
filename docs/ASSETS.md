# مواد المشروع | Media and credits

## اعتمادات العرض والتحريك

- [صور تجربة الكرسي الأربع](../web/public/media/armchair/) من مجموعة Amazon Berkeley Objects نفسها. ترتيب لقطات المنتج هو الأمام `51i5s4mzkQL` واليمين `51ASLwdBBhL` والخلف `51OxjjhFdPL` واليسار `51M8A46sg8L`. تغيّرت أسماء الملفات لبيان ترتيبها. تخضع اللقطات والصور المشتقة منها لترخيص [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- تعرض [الواجهة](../screenshots/armchair.png) و[الجانب](../screenshots/armchair-right.png) مجسّمًا أُعيد بناؤه من لقطات المنتج `a15a5e55` من [Amazon Berkeley Objects، مجموعة الدوران](https://huggingface.co/datasets/huggingface/amazon-berkeley-objects/viewer/spins/train?row=200515) بإعداد Amazon وBerkeley. تشمل التعديلات قصّ الخلفية وتقدير العمق وتركيب الخامة. [المصدر وبيان الترخيص](https://amazon-berkeley-objects.s3.amazonaws.com/index.html) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- رسم [استوديو الحركة](../web/public/motion.svg) متجهي أُعدّ للمشروع. أصول التتبع ومعرّفات النماذج ومصادرها في [تقرير الاستوديو](MOTION.md).

## صور موثّقة | Sourced collection

تحتوي `web/public/media` على الملفات العامة أدناه. يحفظ [سجل المتحف](../server/museum.json) الروابط والتراخيص والبيانات المعروضة في واجهة المصادر. تنطبق شروط كل مصدر على مادته. النسخ في `web/out/media` جزء من حزمة المتصفح.

| الملف | المصدر والاعتماد | الترخيص |
| --- | --- | --- |
| blue.jpg | [Folio from the Blue Qur’an — The Metropolitan Museum of Art](https://www.metmuseum.org/art/collection/search/454662) | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| gate.jpg | [Bab Al Yemen Sanaa Yemen — Jialiang Gao](https://commons.wikimedia.org/wiki/File:Bab_Al_Yemen_Sanaa_Yemen.jpg) | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| tower.jpg | [Old Sana’a skyline — stepnout](https://commons.wikimedia.org/wiki/File:Old_Sana%27a_skyline.jpg) | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) |
| market.jpg | [Bab al-Yaman — Okansoyluturk](https://commons.wikimedia.org/wiki/File:Bab_al-Yaman_-_Yemen_-_Sana%27a.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| street.jpg | [Old City, Sanaá, Yemen — Rod Waddington](https://commons.wikimedia.org/wiki/File:Old_City,_Sana%C3%A1,_Yemen_(16481016932).jpg) | [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/) |

تجمع لقطة [الدمج](../screenshots/editor-blend-light.png) صورة باب اليمن لجيا ليانغ غاو مع مشهد مولّد لشرح التراكب والقلب. ينطبق [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) على التركيب المقتبس من الصورة. تبقى اعتمادات المعروضات في صور واجهة المتحف كما في الجدول.

## الصور التعليمية المولّدة | Built-in ImageGen

استُخدمت أداة توليد الصور المدمجة في إعداد مواد العرض التالية، ثم حُفظت للويب بصيغة WebP. تنتمي إلى أمثلة واجهة المشروع ولا تمثّل سجلًا وثائقيًا أصليًا. يمكن تشغيل المحرّر من دون استدعاء مولّد الصور. نصّا المنتج والحجر أدناه كما استُخدما، وباقي الأوصاف تلخّص التوجيهات البصرية.

### صور الأواني

تُستخدم ملفات [الجرّة](../web/public/media/01-terracotta.png) و[المزهرية](../web/public/media/02-cobalt.png) و[وعاء النخيل](../web/public/media/03-palm.png) بصيغة PNG شفافة. هذه قطع تخيّلية مستقلة مولّدة بأداة ImageGen من الأمام. يُنشئ التطبيق هندسة كل إناء من محيط الصورة عند اختيارها. ترد تفاصيل التوليد في [سجل صور الأواني](POTTERY.txt). تعتمد [لقطة النقش](../screenshots/sculpt-relief.png) على صورة باب اليمن لجيا ليانغ غاو وفق ترخيص CC BY-SA 3.0 المذكور أعلاه، وينطبق الترخيص نفسه على الاقتباس منها.

### [product.webp](../web/public/media/product.webp)

Use case: product-mockup. An actual sample product photo for an Arabic image editing app. A single elegant, luxury dark emerald green opaque glass perfume bottle with mildly rounded rectangular edges, faceted glossy gold short cylinder cap, warm metallic gold collar. Centered on a plain uniform bright pure white seamless background. Upright and viewed at eye level straight on. Bottle fills approximately 71% of the height; white space on all sides. A fine original geometric line engraving of a Yemeni arched window on the front of the bottle in fine golden foil, and beneath this logo the single word "ERTH" set in small exquisite spaced gold serif capitals. Realistic softbox reflections accent the polished dark green glass surfaces and beautiful rich gold. Tack sharp entire outline, even lighting. Simple product isolated on white. No ground shadow, no pedestal, no props, no other writing, no gradients of any kind on the white background. One single object. Square image.

### [stone.webp](../web/public/media/stone.webp)

Use case: product-mockup. Generate a premium luxury commercial perfume product photography background ONLY. Square, centered eye level composition, spacious negative space to display a bottle later in a photo editor. A wide empty very low rounded cylindrical sand colored limestone pedestal centered on a warm ivory travertine floor. Its flat top is a horizontal ellipse, precisely 77 percent down from the top of the full image, and 55 percent of the image width across. Beautiful old warm sandstone plaster wall background with a softly out of focus arched niche. Late afternoon light through a traditional Yemeni arched lattice window just out of frame projects a soft diagonal pattern of geometric shadows across the wall. A few soft olive leaves intrude at the extreme left edge only. Sophisticated warm gold sunlight, soft shadows, rich beige tones, realistic fine stone texture, gorgeous subtle professional studio photography. Negative space in the middle and frame edges clean. Keep top surface and center absolutely EMPTY. No product, no bottle, no vase, no lettering, no people, no watermarks. No props on or in front of the pedestal. This is the actual reusable empty photo backdrop.

### Additional briefs

- [velvet.webp](../web/public/media/velvet.webp) · Square luxury product backdrop. Empty low green marble plinth with fine brass trim, dark emerald velvet curtain, soft studio highlights, a clear center for the bottle.
- [pearl.webp](../web/public/media/pearl.webp) · A pale ivory arch, soft natural window light, leaf shadows and an empty pearl-white podium low in the composition.
- [sanaa.webp](../web/public/media/sanaa.webp) · Imagined old Sana’a at sunset, warm amber windows and traditional tower houses with white plaster detailing. Wide three-to-two view with a minaret slightly right of center.
- [image.webp](../web/public/media/image.webp) and [document.webp](../web/public/media/document.webp) · Square cinematic stills featuring worn photographs and manuscript details, warm highlights against deep shadow.
- [audio.webp](../web/public/media/audio.webp), [video.webp](../web/public/media/video.webp) and [model.webp](../web/public/media/model.webp) · Matching square stills of a vintage broadcast microphone, twin-spool camera and a dark metal vessel with scanning details.

## نموذج العزل والعيّنة متعددة الزوايا

- يتضمن الخادم نموذج [U²-NetP](https://github.com/xuebinqin/U-2-Net) في [ملف ONNX](../server/weights/u2netp.onnx) من [إصدار rembg](https://github.com/danielgatis/rembg/releases/tag/v0.0.0). تحقّقنا من مطابقة بصمته للملف المستخدم في [تعريف النموذج](https://github.com/danielgatis/rembg/blob/main/rembg/sessions/u2netp.py). احتُفظ بالملف دون تعديل. يقرأه OpenCV DNN مباشرة. أرفقنا [إشعار المشروع الأصلي](../server/weights/U2NET-LICENSE.txt) و[إشعار rembg](../server/weights/REMBG-LICENSE.txt).
- تنشئ [عيّنة الإناء البيضاوي](../web/app/sampleviews.ts) أربع صور هندسية متعامدة لقطعة واحدة بأبعاد وزخارف محددة برمجيًا. يمكن تنزيلها من صفحة المختبر.

## مواد محلية أخرى

- [aged.jpg](../web/public/media/aged.jpg) و[restored.webp](../web/public/media/restored.webp) مثالان مشتقان من المشهد التوضيحي لإظهار التقادم الاصطناعي والمعالجة. يشغّل المختبر العلمّي المرشحات فعليًا عند طلب المقارنة.
- [page.png](../web/public/media/page.png) صفحة تعليمية عربية وإنجليزية، و[voice.wav](../web/public/media/voice.wav) كلام إنجليزي حاسوبي من Windows Zira، و[film.mp4](../web/public/media/film.mp4) مقطع اختبار مصنّع محليًا من المشهد مع ضوضاء اختبار. لا يحتوي المشروع على مقطوعة موسيقية.
- [vessel.obj](../web/public/media/vessel.obj) شكل هندسي أُنشئ بواسطة [vessel.py](../scripts/vessel.py). ليس مسحًا لقطعة أثرية حقيقية.
- [إشعارات الحزم والخطوط](THIRD_PARTY.txt) تشمل IBM Plex Sans Arabic وAmiri وInter وCairo وTajawal وNoto Naskh Arabic وLateef وReem Kufi وLalezar وPlayfair Display وMontserrat وReact وLucide وThree.js وحزم الواجهة. ترافق ملفات الترخيص الخاصة بالبناء ملفات JavaScript. توضح ملفات القفل الإصدارات الفعلية. تثبّت أدوات الوسائط وحزم Python وبيانات OCR من مصادرها خارج حزمة الشيفرة.

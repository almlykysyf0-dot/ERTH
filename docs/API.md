# FastAPI | API reference

الخادم الافتراضي [127.0.0.1](http://127.0.0.1:8755/api/health). توجد [نسخة OpenAPI محلية](openapi.json) و[المخطط الحي](http://127.0.0.1:8755/api/openapi.json). تحفظ الواجهة كوكي الجلسة تلقائيًا. يلزم ترويس `X-ERTH: 1` لكل تعديل. يفحص الخادم Origin عند وجوده. تستخدم الأمثلة API من العنوان نفسه. تظهر الأخطاء بشكل `{"detail":"code"}` في حالات التحقق المعالجة.

## مثال مستقل للمعاينة

شغّل الخادم أولًا. السكربت التالي ينشئ جلسة ضيف محلية ويكتب ملف معاينة PNG في مجلد التشغيل. لا يغيّر الأصل. يتطلب مكتبة httpx الموجودة في متطلبات المشروع.

```python
from pathlib import Path
import httpx

with httpx.Client(base_url="http://127.0.0.1:8755/api/", headers={"X-ERTH": "1"}, timeout=45) as api:
    api.post("auth/guest").raise_for_status()
    asset = api.post("sample/product").raise_for_status().json()
    result = api.post("photo/" + asset["id"] + "/render",
                      json={"cut": "auto", "feather": 2, "contrast": 108})
    result.raise_for_status()
    Path("product-preview.png").write_bytes(result.content)
```

## العمليات

| Method and path under `/api` | الاستخدام |
| --- | --- |
| `GET home` و`GET health` | الجلسة ومتحف البداية والإحصاءات والخدمات |
| `POST auth/guest` و`auth/register` و`auth/login` و`auth/logout` | إنشاء ضيف أو تسجيل وترقية أو دخول وخروج |
| `POST auth/forgot` و`auth/confirm` | التحقق أو الاستعادة عند تهيئة البريد |
| `GET / PATCH / DELETE account` و`DELETE session/{key}` | الملف الشخصي وإعدادات الجلسات والحذف |
| `POST upload?hint=image` | multipart مع حقل file. يفحص الخادم المحتوى ويعيد أصلًا موجودًا عند مطابقته ضمن الحساب |
| `POST sample/{kind}` | متاح product وimage وdamaged وdocument وaudio وvideo وmodel |
| `GET library` | بحث q مع kind وfolder وfavorite وtrash وsimilar وoffset وlimit وsort |
| `GET dashboard` و`POST seen` | ملخص الحساب وتحديث حالة الإشعارات |
| `GET / PATCH / DELETE asset/{key}` | الأصل ونسخه وتعديل البيانات والحذف النهائي وفق الشروط |
| `POST asset/{key}/copy` و`POST asset/{key}/verify` | نسخ الأصل أو التحقق من SHA-256 |
| `GET file/{key}?v=&download=false` و`GET qr/{key}` | الأصل أو نسخة محددة أو صورة مصغرة مع thumb أو معاينة خطوة عبر stage. رمز QR يشير إلى الجواز الخاص |
| `POST photo/{key}/render` | JSON لنموذج Adjust. يعيد image/png بألفا |
| `POST photo/{key}/previews` | قائمة styles تحوي 1 إلى 24 نموذج Adjust. يعيد شريط معاينات PNG. يدعم render وpreviews اختيار نسخة ترميم عبر v |
| `POST photo/{key}/trace` | ملف PNG في file ونص JSON في options. يعيد معاينة image/svg+xml دون حفظ |
| `POST photo/{key}/enhance` | يرسل المحرّر background=true وfile بلقطة PNG تطابق أبعاد المصدر وtoken من 32 خانة سداسية صغيرة وv اختياري للنسخة. يحدّد method أحد esrgan وlanczos وbicubic وbilinear وnearest. القيم المتاحة لـscale هي 1 و2 و4 و4k. يعمل 1 مع esrgan فقط. يتحكم strength من 1 إلى 100 في شدة التحسين. تعاد حالة المهمة فور قبولها |
| `GET enhancements` | أحدث ثماني مهام تحسين للمستخدم مع أسماء الملفات. عند النجاح يشير result إلى نسخة PNG محفوظة في الأرشيف |
| `GET job/{key}` · `DELETE job/{key}` | حالة المهمة ونسبة الإنجاز stage من 100 أو طلب الإلغاء. يتحقق الخادم من الملكية ويمنع حفظ ناتج مهمة ملغاة |
| `GET job/{key}/before` | معاينة WebP للّقطة المرسلة للمقارنة بعد إعادة فتح الموقع. الحد الأقصى للضلع 800 بكسل |
| `POST photo/{key}/cancel-enhance` | لإلغاء البث المباشر القديم باستخدام token عندما يكون background=false |
| `POST photo/{key}/enhanced-version` | الحقول السابقة مع ملف معاينة PNG في file. يتحقق من المقاس ويعيد ترميز الصورة المرسلة من العميل ويحفظها كنسخة. لا يعيد تشغيل النموذج |
| `POST photo/{key}/ocr` | ملف PNG في file. يعيد الكلمات المقبولة فقط مع box وline وconfidence ونص مستمد من الكلمات نفسها. تتعلق الإحداثيات بالصورة المرسلة |
| `POST photo/{key}/save` | multipart مع file وdesign وfmt وquality وoptions اختياريًا. يقبل resolution بقيمة native أو 2k أو 4k أو px-2048 مثلًا لتحديد الضلع الأطول. يحدد filename الاسم وmatte لون الشفافية عند التسطيح. يعيد سجل النسخة أو الملف مباشرة إذا كان archive=false |
| `POST photo/neural3d` | multipart بصورة file وquality من fast أو balanced أو fine. يضبط detail إسقاط الصورة، وsymmetry تصحيح الأواني المؤهلة. يعيد model/gltf-binary |
| `POST photo/depth` | multipart بحقل files مكرّر لصور من زاويتين إلى أربع. يعيد fusion شبكة ذكية حسب quality ويعيد hull شبكة حسب rounding مع خيار textured. يقبل stereo صورتين متداخلتين ويعيد JSON للعمق |
| `POST preview/{key}` و`POST process/{key}` | معاينة مصغرة للمختبر أو جدولة مهمة معالجة كاملة |
| `GET / DELETE job/{key}` | متابعة الحالة أو الإلغاء |
| `POST assist/{key}` | question اختياري للحصول على اقتراحات ووسوم وملخّص |
| `GET / POST records` و`PUT / DELETE records/{key}` | المجموعات والمشاريع والسرد والمواضع والمسارات والفلاتر والخلفيات |
| `POST share` و`DELETE share/{key}` | إنشاء مشاركة محدودة الزمن أو إبطالها |
| `GET view?t=…` و`GET view/{key}?t=…` | القراءة المصرّح بها بواسطة الرابط |
| `GET backup` و`POST zip` و`POST pdf` و`POST slideshow` | نسخة شخصية أو تجميع عناصر مختارة من قائمة items |
| `GET admin` و`PUT admin/user/{key}` و`PUT admin/museum/{key}` | عمليات إدارية حسب الدور |
| `GET research` | تقارير صاحب الحساب المخوّل |

### مثال مهمة

```json
{"fmt":"jpg","quality":90,"steps":[{"op":"median","value":1},{"op":"sharpen","value":80}]}
```

اتبع معرّف المهمة من `process` باستخدام `GET job/{key}` حتى تصبح الحالة done أو failed أو cancelled. عند النجاح استخدم result مع مفتاح الأصل في `GET file/{asset}?v={result}`. تتوفر العمليات وحدودها في [ops.json](../web/app/ops.json).

### نموذج حفظ الطبقات

يمثل file ملف PNG كامل الأبعاد صادرًا من Canvas. يمثل design نص JSON يحوي `w, h, back, color, layers` وإطار الخلفية الاختياري frame. تُعرَّف الحقول بالتفصيل في [Design وLayer وStroke](../server/photo.py) و[أنواع العميل](../web/app/surface.ts). يوثّق [اختبار الإصدار](../tests/test_api.py) مثالًا مصغرًا للصيغ النقطية وPDF واختبارًا للمسارات في SVG. لا يعيد FastAPI إنشاء التكوين من تعليمات الرسم، لذلك يعبّر ملف الناتج عن التكوين الذي أرسله العميل. لا تستخدم ملاحظات المشهد كإثبات جنائي لمصدر التعديلات.

يدعم التصدير `fmt=svg`. يعالج [متتبّع المسارات](../server/vectors.py) خيارات مثل `{"mode":"color","colors":16,"detail":2}`. يقبل mode القيمتين color وink. يتراوح عدد الألوان بين 2 و48 ومستوى التفاصيل بين 1 و3 وعتبة الحبر cutoff بين 1 و254. يحمل تقرير النسخة عدد المسارات ومقاس التحليل.

في records يحفظ kind بقيمة filter اسم الفلتر وإعداداته اللونية في details. يحفظ backdrop معرّف صورة في items أو قيمة color بالصيغة السداسية في details. يراجع الخادم ملكية الصور المستخدمة كخلفية أو كطبقات، بما فيها نسخة الترميم التي يشير إليها sourceVersion.

يعمل مسار الخلفية في عملية الخادم المحلي ويستخدم عاملًا واحدًا للمعالجة. يقبل حتى مهمتين للمستخدم وأربع مهام إجمالًا. تعود حالة المهام من قاعدة البيانات عند فتح الصفحة. إعادة تشغيل الخادم تقطع المهام قيد التنفيذ.

للتوافق مع طلبات البث المباشر عند غياب background، في استجابة `enhance` الناجحة يقرأ العميل كل بايت من 0 إلى 99 كنسبة تقدّم، ثم يفصل البايت 100 بداية محتوى PNG. يشير 255 إلى أن ما يليه رمز خطأ بترميز UTF-8. يتعامل القارئ مع بايتات متجاورة أو موزعة على دفعات شبكة مختلفة. تُرسَل أخطاء التحقق التي تسبق المعالجة باستجابة HTTP عادية. يرسل العميل طلب الإلغاء الصريح ثم يوقف استقبال المعاينة. تُحفظ إشارة الإلغاء داخل عملية الخادم المحلي التي تعمل على الصورة.

### English notes

Authenticate with the same session and send the custom header on mutations. Upload a multipart file, then use its ID to request a PNG render. Composite layers on the client and post the PNG and serialized scene to save. The classical lab instead accepts ordered steps and returns a job ID. Poll the job, retrieve its result version and download it using the parent asset ID. HTTP 401 indicates a missing session, 403 a rejected request or permission, 404 missing or inaccessible content, 413 a configured size or quota limit, 422 an invalid input, 429 throttling, 503 an unavailable service and 507 a storage issue.

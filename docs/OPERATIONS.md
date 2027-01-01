# التثبيت والتشغيل | Installation and operations

## Windows

على الجهاز الذي بُني عليه المشروع شغّل [START.cmd](../START.cmd). سيعيد فتح التطبيق إذا كان يعمل، أو يبدأ الخادم ويترك نافذته مفتوحة. ادخل [المحرر](http://127.0.0.1:8755/#editor). اضغط Ctrl+C في نافذة الخادم لإيقافه. إذا كان يعمل مخفيًا استخدم [STOP.cmd](../STOP.cmd) بعد حفظ أعمالك وانتهاء المعالجة.

عند النقل إلى جهاز آخر فك ضغط ERTH.zip إلى مسار قصير قابل للكتابة. مثبّت Windows يستعمل Python 3.14 بنواة 64 بت مع pip وNode.js 24 مع npm على PATH. يلزم الإنترنت عند تنزيل حزم التثبيت أول مرة. أضف FFmpeg وFFprobe إلى PATH لعمليات الصوت والفيديو. لا تحتاج أدوات الصور الأساسية إلى GPU أو مفتاح API. افحص حالتَها من [حالة النظام](http://127.0.0.1:8755/#status).

```powershell
python --version
node --version
npm.cmd --version
ffmpeg -version
ffprobe -version
.\INSTALL.cmd
.\START.cmd
```

تبني نسخة GitHub الواجهة في أول تثبيت. تتضمّن حزمة ERTH.zip المحلية ملفات الويب المبنية في `web/out`، فيمكن تشغيلها دون تنزيل أدوات تطوير الواجهة. لا تنقل `.venv` من جهاز آخر. يثبّت `INSTALL.cmd` حزم Python واعتمادات قراءة النصوص محليًا. إذا تعذّر تنزيل حزم Node لقراءة النصوص، يمكن تشغيل محرّر الصور يدويًا بعد تثبيت Python واعتماداته مع وجود `web/out`. لن يظهر OCR متاحًا حتى يتم تثبيت نماذجه.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m server
```

## نماذج العزل والتجسيم

يشغّل مثبت Windows وDocker أداة [تجهيز النماذج](../scripts/install_models.py) عند التثبيت. تُفحص الملفات الموجودة وتُنزل الملفات الناقصة أو التالفة من مصادرها فقط. يمكن تنفيذ `python scripts/install_models.py` يدويًا، أو تشغيل `python scripts/install_models.py --check` للفحص دون اتصال. لا يطلب الخادم هذه التنزيلات عند معالجة الصور.

إذا تعذّر الوصول من جهازك، نزّل [U²-Net](https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2net.onnx) و[TripoSR INT8](https://huggingface.co/fernandotonon/QtMeshEditor-triposr-onnx/resolve/01b2f1add36601f964a89fd8a3159919ced4aa40/triposr_encoder_int8.onnx) على جهاز آخر، وضع الملفين كما هما في `server/weights/`. الحجم الإجمالي نحو 612 ميغابايت. أعد الفحص قبل التشغيل. تعمل بقية الأدوات المستقلة عند تعذّر تنزيل النموذجين.

## تطوير الواجهة وإعادة البناء

شغّل الأوامر من جذر المشروع. تعيد `npm ci` إنشاء مجلد الاعتمادات في المشروع المحدد. يتضمن البناء ملفات الخطوط والوسائط العامة محليًا.

```powershell
npm.cmd ci --prefix web --legacy-peer-deps
npm.cmd ci --prefix server/ocr --ignore-scripts
npm.cmd --prefix web run check
npm.cmd --prefix web run lint
npm.cmd --prefix web test
npm.cmd --prefix web run build
.\.venv\Scripts\python.exe -m server
```

الخادم يهيئ قاعدة SQLite والترحيل الأول ويحمّل بيانات المتحف عند الإقلاع. لتهيئة المخطط وحده شغّل `python -m server.manage init` من بيئة المشروع. لتغيير المنفذ أو مسار البيانات انسخ [.env.example](../.env.example) إلى `.env` وعدّل `ERTH_PORT` أو `ERTH_DATA` قبل التشغيل. عند تغيير المسار تأكد من ربط القاعدة بالخزنة الصحيحة. لا تشغّل أكثر من نسخة من الخادم على مجلد البيانات نفسه.

## حسابات العرض

الدخول ضيف يكفي لأدوات التحرير. أنشئ حسابًا من المتصفح نفسه لتحويل جلسة الضيف إلى حساب. لا توجد كلمة مرور مدير مضمَّنة. ينشئ الأمر الأول حسابًا محليًا عشوائيًا للتطوير ويطبع بياناته مرة واحدة. نفّذ الأمرين الآخرين فقط عند الحاجة لحساب موجود، مع استبدال البريد بعنوان الحساب الصحيح. يسأل تغيير الدور عن التأكيد ويلغي الجلسات السابقة.

```powershell
.\.venv\Scripts\python.exe -m server.manage demo
.\.venv\Scripts\python.exe -m server.manage role person@example.test --role admin
.\.venv\Scripts\python.exe -m server.manage reset person@example.test
```

## إعداد النماذج والخدمات

- تعمل إزالة الخلفية محليًا عبر OpenCV. يضم مجلد `server/weights` نسختي U²-Net وU²-NetP ويتحقق الخادم من بصمتيهما. يتوفر أيضًا العزل بالألوان وGrabCut. راجع الحواف يدويًا في الصور المعقّدة.
- يضم المجلد نفسه ملفّي TripoSR للتوليد بواسطة ONNX Runtime على المعالج المركزي. ملفات الأوزان المرفقة حجمها الإجمالي نحو 617 ميغابايت. عند ترقية تثبيت قديم شغّل `INSTALL.cmd` لتحديث مكتبات Python وأعد تشغيل الخادم. استعمل «سريعة» إذا كانت الذاكرة محدودة. راجع [دليل المجسّمات](THREED.md).
- يثبّت أمر `npm.cmd ci --prefix server/ocr --ignore-scripts` بيانات Tesseract العربية والإنجليزية. تفكّ عملية OCR ضغط بيانات اللغتين في مجلد مهمّة مؤقت. استخدم صفحة المستند `web/public/media/page.png` للفحص.
- التفريغ الصوتي اختياري. ثبّت `faster-whisper` في بيئة Python متوافقة مع نظامك بعد فحص التوافق. ضع نموذجًا محليًا مُرخصًا بصيغة CTranslate2 في مجلد منفصل. حدّد مساره المطلق في `WHISPER_PATH` وأعد تشغيل الخادم. يستعمل المحرّك CPU وint8 و`local_files_only`. تحقّق بتسجيل قصير لأن مؤشر الحالة يفحص المسار والمكتبة فقط. لم تُضمّن هذه الحزمة أو الأوزان ولم تُختبر في التسليم.
- بريد التحقق والاستعادة اختياري. اضبط `ERTH_ORIGIN` و`SMTP_HOST` و`SMTP_PORT` و`SMTP_FROM` وبيانات المصادقة عند الحاجة. يستخدم الكود STARTTLS. لا تشارك ملف البيئة. يمكن لمسؤول الجهاز إعادة التعيين محليًا عند غياب البريد.

## Docker وPostgreSQL

يتوفر [Dockerfile](../Dockerfile) و[compose.yaml](../compose.yaml). يحتاج البناء إلى وصول لمستودعات الحزم. أنشئ `.env` وأضف `POSTGRES_PASSWORD` عشوائية طويلة من أحرف وأرقام حتى لا تخلّ برابط الاتصال. استعمل البيئة المحلية عند التجربة عبر HTTP. أوقف النسخة المحلية أولًا لتفادي تعارض 8755.

```sh
docker compose config --quiet
docker compose up --build -d
docker compose ps
docker compose logs --tail 80 erth
docker compose stop
```

يربط Compose منفذ المضيف على 127.0.0.1. يحفظ `pgdata` قاعدة PostgreSQL ويحفظ `vault` ملفات الوسائط. لم يتوفر Docker في بيئة التسليم، لذلك يلزم اختبار المسار على المضيف المقصود. حاوية التطبيق لا تمرّر إعدادات SMTP أو نموذج الصوت تلقائيًا. أضفها عند الحاجة مع مجلد محمي للقراءة فقط للنموذج.

## نشر ومراقبة ونسخ احتياطي

يستهدف الإصدار تشغيلًا محليًا على مضيف واحد. للاختبار في بيئة نشر منفصلة ضع التطبيق خلف وكيل HTTPS، اضبط `ERTH_ENV=production` و`ERTH_ORIGIN` على أصل HTTPS الدقيق، ومرّر اسم المضيف الصحيح. يتيح الإعداد كوكيز Secure وفحص المضيف. عدّل فحص صحة Compose ليرسل اسم المضيف المعتمد في وضع الإنتاج. راجع [حدود الحماية](SECURITY.md) قبل أي إتاحة خارجية.

يعرض `GET /api/health` وضع قاعدة البيانات وFFmpeg وOCR والتفريغ والبريد. راقب المساحة الحرة في مجلد الخزنة والمجلد المؤقت. تُسجّل الطلبات حسب القسم والوقت والحالة. لا تستعمل سجل وصول يعرض رموز المشاركة. عند نقل الخادم أوقفه أولًا واحتفظ بنسخة متسقة من القاعدة و`data/vault`. في SQLite احتفظ بمجلد البيانات كاملًا بعد الإغلاق. في PostgreSQL خذ نسخة قاعدة متزامنة مع ملفات الخزنة. جرّب الاستعادة على مسار مستقل. أرشيف ZIP الشخصي معد لتسليم الملفات والبيانات الوصفية، ولا توجد أداة استيراد شاملة لذلك الأرشيف.

## English setup

On Windows extract the archive, install Python 3.14 and Node 24 with npm on PATH and launch `START.cmd`. The initial install needs internet. Install FFmpeg and FFprobe for audio and video. The prebuilt React app is served by FastAPI. To rebuild from source use the npm commands above. On Linux or macOS, use `python3.14 -m venv .venv`, `.venv/bin/python -m pip install -r requirements.txt`, `npm ci --prefix server/ocr --ignore-scripts` and `.venv/bin/python -m server`. The non-Windows path has not been tested in this workspace.

Use one server process per data store. The default is SQLite. Compose supplies PostgreSQL and requires a private database password. Use the demo command for disposable random credentials. Optional SMTP and offline Whisper need separate configuration. Check `/api/health` and test a real sample after setup. Stop with Ctrl+C, or use the Windows local stop helper after jobs finish. Take consistent database and vault backups before moving a deployment.

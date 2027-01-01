# دليل المستخدم | User guide

## العربية

راجع [شرح الترميم والمقابض والفلاتر والخطوط بالصور](EDITOR.md) أو ارفع صورتك في [ترميم الصور](http://127.0.0.1:8755/#lab/image). تظهر المعاينات في المحرّر مباشرة.

**فتح ملف** · [ابدأ بالمحرّر](http://127.0.0.1:8755/#editor). المشهد الأول عينة تدريبية مركّبة. «فتح صورة» يبدأ عملًا جديدًا. حدّد ملفين أو أكثر لإدخالهما معًا، أو استخدم «إضافة صورة» لطبقة جديدة. يقبل المحرر JPG وJPEG وPNG وWebP وBMP وTIF وTIFF. عند رفع ملف متعدد الصفحات يحرّر المحرّر الإطار الأول. لمستندات PDF استخدم [مختبر الوثائق](http://127.0.0.1:8755/#lab/document).

**الطبقات** · اختر الطبقة من القائمة، ثم اسحبها على اللوحة. يتحكم ترتيب القائمة في الطبقة التي تظهر فوق الأخرى. غيّر العتامة ووضع الدمج من «دمج الصور». لإنشاء علامة فوق مساحة اللوحة كلها اختر «طبقة رسم جديدة». الرسم على طبقة الصورة وحدها يبقى محصورًا في حدودها ويتحرك معها. اضغط «النص» ثم «إضافة نص» واكتب العبارة وحرّكها بإصبعك أو الفأرة.

**إزالة الخلفية** · استخدم العزل التلقائي أولًا. عند وجود جدار بلون واحد اختر «خلفية موحّدة» وغيّر لون العزل أو الحساسية. للمشهد المعقّد جرّب GrabCut. قلّل التوسيع لانكماش القناع وارفع تنعيم الحواف تدريجيًا. فرشاة الاسترجاع تعيد من الصورة قبل العزل مع الاحتفاظ بتعديلات اللون. اختيار خلفية جاهزة يضع المنتج تلقائيًا مع ظل. لأصل بخلفية شفافة مسبقًا يمكن ضبط طريقة العزل إلى «الأصل» بعد اختيار المشهد.

**الأدوات** · يغيّر القص مساحة الصورة الناتجة ويظل قابلًا للتراجع. «تطبيق الحجم» يعيد أخذ العينات عند الرسم. استخدم قفل النسبة لتجنّب الاستطالة. يتحكم + و− أسفل اللوحة بمعاينة الشاشة. انقر «الأصل» للمقارنة ثم «النتيجة» للعودة إلى العمل. على الهاتف اسحب شريط الأدوات أفقيًا لرؤية بقية الأدوات ثم مرّر الصفحة لرؤية الخصائص والطبقات.

| الاختصار | العمل |
| --- | --- |
| Ctrl + O | فتح صورة |
| Ctrl + S | اختيار صيغة التصدير والحفظ |
| Ctrl + Z ثم Ctrl + Y | تراجع ثم إعادة |
| B أو V أو C | الرسم أو التحريك أو القص |
| الأسهم | إزاحة الطبقة بكسلًا واحدًا، ومع Shift عشرة بكسلات |
| Ctrl + K | البحث عن صفحة أو ملف |

**حفظ واستئناف** · صدّر قبل الانتقال لصفحة أخرى. التعديلات غير المصدّرة مؤقتة. اختر «حفظ في الأرشيف فقط» أو «حفظ وتنزيل». تحتوي النسخة المحفوظة في الخادم على وصف الطبقات، فيما الملف المنزّل صورة مسطّحة أو PDF أو مسارات SVG. اضغط أيقونة السجل لاسترجاع التصميم أو افتح [الأرشيف](http://127.0.0.1:8755/#archive) ثم جواز الصورة ثم «استئناف التصميم». يجب أن تبقى صور الطبقات في الأرشيف. استعد الصور المنقولة إلى السلّة قبل إعادة فتح التصميم. يمكن تنزيل النتيجة المسطّحة حتى عند فقد مصدر طبقة ثانوية.

**الملفات الأخرى** · من [المختبرات](http://127.0.0.1:8755/#labs) اختر عينة للوثائق أو الصوت أو الفيديو أو المجسمات. أضف عملية، غيّر الخصائص ثم اختر تنفيذ وحفظ نسخة. في مختبر الصور يمكن معالجة مجموعة بترتيب خطوات عبر [المسارات](http://127.0.0.1:8755/#workflow). المعاينة الصغيرة قد تختلف عن المعالجة الكاملة. راجع OCR يدويًا قبل استخدامه.

**ألبوم فيديو** · ارفع حتى 24 صورة إلى الأرشيف وأضف ملف صوت واحدًا اختياريًا تملك حق استخدامه. أنشئ ألبومًا، رتّب الصور ثم اضغط «فيديو الألبوم». ينتج ملف MP4 بعرض 1280 وارتفاع 720 ومدة ثلاث ثوانٍ للصورة. تُستخدم الصور الأصلية في الألبوم. لإدراج تصميم مصدّر ارفع ملفه بعد تنزيله. تستعمل هذه الأداة FFmpeg.

**الخصوصية** · الضيف مؤقت. للتسجيل انتقل إلى الصفحة الرئيسية واختر تسجيل الدخول ثم إنشاء حساب من المتصفح نفسه. الدخول بحساب موجود ينقل الجلسة إلى مكتبة ذلك الحساب. استعمل النسخ الاحتياطي قبل حذف الأصول أو الحساب. مشاركة صورة أصلية قد تكشف بياناتها الوصفية المضمّنة. افتح صفحة الحالة للتحقق من الخدمات المتاحة.

## English

Open the editor with the local launcher. Use **Open image** for a fresh canvas, **Add photo** for another layer and **Blend** for opacity, stacking and blend modes. On a phone, swipe the tools sideways. Use **Cutout** for the border-based color mask or GrabCut. Erase and restore strokes refine the alpha channel. Product scenes position a cutout on a ready-made background. A drawing layer spans the full canvas. A mark placed directly on a photo moves with that photo.

Choose **Crop & size** to change output dimensions. Zoom affects the preview. Use **Export** before changing pages. PNG, WebP and TIFF preserve transparency. JPEG, BMP and PDF use a white matte. SVG traces the visible composition into editable paths, simplifying fine detail. The other downloads are flattened. The server version retains the editable scene, so keep referenced source files. Use the history button or the photo passport to reopen it.

The photo lab opens the restoration panel in the editor. Choose a thumbnail and compare the result using the divider. Drag the corner handles to scale a layer, its sides to stretch and the circular handle to rotate. Save a named look or a background for later use. The other restoration labs handle document OCR, audio, video and self-contained 3D objects. The science page offers live experiments and a full-screen presentation. To export an album movie, choose up to 24 photos and optionally one audio item you are authorized to use. Each photo is displayed for three seconds. The app uses the album's original files. Check **System status** for optional services.

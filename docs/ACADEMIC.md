# من البكسل إلى الذاكرة | From pixels to memory

## الفكرة والمشكلة

قد تكون الصورة التالفة النسخة الوحيدة من ذكرى عائلية. والتعديل المباشر عليها قد يحذف جزءًا يهم صاحبها. وفي متجر صغير قد يصعب تصوير منتج واحد في استوديوهات مختلفة. يعالج «إرث» الحالتين من خلال أصل محفوظ، طبقات قابلة للتحرير، ونسخ قابلة للمقارنة. يستفيد منه الطلاب والأسر وأصحاب المنتجات والباحثون في الأرشفة الرقمية.

يهدف المشروع إلى أن يستطيع الطالب تغيير اللون والمكان والشفافية بصورة مستقلة، ثم ربط العمليات البصرية بقيم عددية. تعرض المنصة إلى جانب الصورة الإشارة الصوتية والفيديو والنص المستخرج والمجسّم، وهو ما يربط المادة بمفاهيم أخذ العينات والتحويلات والتصفية والضغط والترميز.

## مسار تحرير صورة

1. يقرأ Python الملف ويفحص توافق محتواه وامتداده ويضع الملف الأصلي في مجلد المالك. يحسب SHA-256 للتحقق اللاحق. تُراعى جهة الصورة من بيانات EXIF عند فكّها.
2. تتكون كل طبقة صور من مرجع إلى الأصل ومجموعة معاملات. يبدأ العزل من بيانات الصورة قبل ضبط اللون. عند وجود شفافية سابقة يأخذ النظام القيمة الأصغر بين ألفا الأصل وألفا القناع.
3. يحسب OpenCV لون حدود الصورة الوسيط في فضاء Lab. تُصنَّف البكسلات حسب بعدها اللوني عن اللون المرجعي. تنتقي المكونات المتصلة المناطق القريبة التي تبلغ حافة الصورة. في المشاهد الأعقد يهيئ النظام قناعًا احتماليًا لـ GrabCut مع خلفية على أطراف الإطار. يعيد تحجيم القناع وينعّمه ويمكن توسيعه أو تقليصه. الإجراء مبني على الرؤية الحاسوبية التقليدية. العزل قد يحتاج إلى مراجعة يدوية.
4. إضافة إزاحة مستقلة لكل قناة تتبعها دالة حصر بين صفر و255. مثال لبكسل RGB بقيم (110، 80، 20) مع زيادة الأحمر 30 وخفض الأزرق 25. الناتج (140، 80، 0). يغيّر السطوع القنوات معًا، ويغيّر التباين المسافة عن 128. تتغير قيمة التشبع في HSV، ويعمل CLAHE على الإضاءة في Lab.
5. يقلل مرشّح الوسيط النبضات الشاذة. يراعي المرشّح الثنائي البعد المكاني وتشابه اللون. يزيد التحديد الفرق بين الصورة ونسخة غاوسية مموّهة. في المنصة يساوي معامل التحديد قيمة المنزلق مقسومة على 100.
6. يستخدم Canvas إحداثيات المستند لرسم الطبقات. عند تحريك الفرشاة يُعكس الدوران والقلب والتحجيم لإعادة الموضع إلى إحداثيات الطبقة. يحرّك القص نقطة الأصل، وتغيّر إعادة التحجيم أبعاد الناتج، ويبقى تكبير العرض منفصلًا.
7. يطبّق المتصفح العتامة ووضع الدمج والترتيب. فوق خلفية معتمة، في الدمج العادي، إذا كان الأحمر في المقدمة 200 وفي الخلفية 40 وكانت عتامة المقدمة 25 بالمئة، تكون قيمة الأحمر الناتجة 80. يستقبل الخادم صورة PNG مركّبة ووصف الطبقات، يتحقق من مراجع الملكية، يحوّل الصيغة، ويحفظ نسخة مرتبطة بالأصل.

## تجربة قياس قابلة للإعادة

استخدمنا [الصورة المتقادمة اصطناعيًا](../web/public/media/aged.jpg) بحجم 1536 × 1024. طبّقنا الإجراءات بصورة مستقلة على المدخل نفسه، وقارنّا الناتج بالمدخل قبل ضغط الملف. تشغّل `python scripts/report.py` التجربة وتحدّث [القياسات](results.json). يمكن تكرارها بصريًا في [وضع العرض](http://127.0.0.1:8755/#science) ضمن مقارنة الخوارزميات. الزمن هنا للمرشّح وحده في تشغيل واحد. تشمل أزمنة المختبر مراحل إضافية.

| الإجراء | الإعداد | MSE | PSNR dB | SSIM | زمن المرشّح ms |
| --- | --- | ---: | ---: | ---: | ---: |
| وسيط Median | 3 × 3 | 117.8332 | 27.418 | 0.636775 | 3.15 |
| تباين محلي CLAHE | 2 | 1981.6377 | 15.161 | 0.699185 | 63.46 |
| تحديد Unsharp mask | 80% | 101.5044 | 28.066 | 0.894506 | 19.18 |

يأخذ MSE متوسط مربعات الفروق على القنوات، ويستخدم PSNR القيمة القصوى 255 في العلاقة `10 log10(255²/MSE)`. عند التطابق التام تعاد قيمة PSNR فارغة لتفادي إرسال اللانهاية في JSON. يُحسب SSIM على الإضاءة ويُصغّر البعد الأطول إلى 1600 عند تجاوزه في صور القياس العادية. تقيس النتائج القرب من **الصورة المتقادمة**. بقي التحديد أقرب إلى المدخل من حيث التشابه البنيوي. قد يحتفظ هذا التشابه بالتشويش أيضًا. يلزم مرجع نظيف وحكم بشري لتقييم دقة الترميم.

في عيّنة العطر أصبحت 66.89% من البكسلات شفافة تمامًا بالعزل التلقائي و66.8% باستخدام GrabCut و65.96% مع U²-NetP. فُحصت شفافية الزاوية واحتفاظ المركز بالعتامة. هذه نسبة مساحة معزولة في صورة واحدة، ولا تعبّر عن دقة النموذج على صور أخرى.

## الوسائط الأخرى والذكاء

| النوع | ما يحدث | دلالة تعليمية |
| --- | --- | --- |
| الوثائق | معالجة الميل والإضاءة والعتبة عند اختيارها ثم Tesseract LSTM بالعربية والإنجليزية. تُعرض الكلمات ضعيفة الثقة. | الفرق بين الصورة النقطية والنص القابل للبحث. |
| الصوت | يحلّل FFmpeg الملف. نأخذ عينة أحادية 16 kHz حتى 60 ثانية، في نوافذ Hann من 512 عينة ثم FFT. يدعم المختبر قصًا وتصفية وتطبيعًا وتحويل صيغة. | العلاقة بين الموجة والزمن والتردد. |
| الفيديو | استخراج إطار أو صوت، التحجيم وتغيير معدل الإطارات والترميز. يمكن إنشاء فيديو من صور ألبوم وصوت اختياري. | أثر الدقة والإطارات والضغط على الحجم والتفاصيل. |
| المجسّم | يقرأ Trimesh الرؤوس والأوجه ويصدّر هندسة، وتعرض Three.js المشهد بالتفاعل والإضاءة والشبكة. | ربط المثلثات ومتجهات السطح بالمظهر. |
| مساعد إرث | يقترح عمليات بقواعد تستعمل السطوع والتباين والتركيز والتشويش والكلمات. يستخرج كلمات متكررة وجملًا من النص. | مثال على توصية قابلة للتفسير. يعمل OCR بنموذج محلي. يتطلب تفريغ الكلام نموذجًا اختياريًا. |

**التحدّيات والحلول** تشمل كلفة فكّ الصور الكبيرة، اختلافات الإضاءة، والتراجع بعد عشرات الحركات. لذلك توجد حدود للأبعاد وعدد الطبقات، معالجة مؤجّلة عند سحب المنزلق، إعادة استعمال للطبقات المحسوبة، وسجل لمعاملات التصميم. الأولويات المستقبلية هي قياس دقة الأقنعة على مجموعة مرجعية، معالجة الصور الكبيرة على أجزاء، وتحسين العزل للشعر والزجاج وفصل عمال الترميم عن الخادم.

**التوليد من الصور** نقدّر كثافة الحجم ولونه من صورة أمامية بواسطة TripoSR. نأخذ عينات إضافية قرب السطح، ثم ينشئ Marching Cubes شبكة مثلثات. في «دمج ذكي» نقارن مساقط الشبكة بحدود الجسم في الصور لتقدير الميل، ونضبط عرض المقاطع وعمقها. يحدّد اتجاه الوجه وحجب السطح أيّ صورة تغطي كل جزء. يفيد عرض الطين في التفريق بين أثر الخامة وشكل السطح. راجع [خطوات التجربة وحدودها](THREED.md).

**بناء مجسّم من الزوايا** نعالج أقنعة من جهات متعامدة ونطبّع الارتفاع ثم ندمج حقول المسافة الموقعة ونستخرج السطح بطريقة Marching Cubes. في حالة التصوير المجسّم نحسب الإزاحة بين صورتين أُخذتا بعد نقل الكاميرا أفقيًا. ينتج البعد التقريبي من حاصل ضرب التباعد والبعد البؤري بالبكسل مقسومًا على الإزاحة. يتطلب التفسير بوحدات فيزيائية زوجًا مصححًا ومعايرة معروفة. راجع [الدليل والمراجع](ADVANCED_EDITING.md).

## English academic brief

**Purpose and audience.** A family may hold a single damaged photograph. A small business may need several settings for the same product. ERTH keeps the source intact, stores editable decisions and creates new versions. Students, families, archivists and shop owners can inspect changes and preserve context. The course concepts include sampling, color spaces, affine geometry, convolution, alpha composition, coding and compression.

**Image pipeline.** FastAPI validates the upload and stores its digest. Python decodes and orients it. A border-connected mask in Lab, a local U²-NetP model or a GrabCut estimate isolates the subject. Morphology and Gaussian feathering refine the result. Existing transparency is respected. NumPy clips channel adjustments to eight bits. Saturation uses HSV. CLAHE acts on Lab luminance. Bilateral and median filters suppress noise. Unsharp masking boosts the residual against a Gaussian approximation. Canvas maps pointer coordinates into the selected layer, applies rotation, reflections and scale, then composites strokes, text and photographs. The server stores the editable scene and encodes a flattened derivative. Downloaded raster files do not contain editable layers.

**Experiment.** The table compares a 3 × 3 median filter, local contrast enhancement and an 80% unsharp mask against the same artificially aged input. MSE covers all channels. SSIM uses luma. A larger SSIM means greater similarity to that damaged input, which can still contain noise. The results cannot establish historical accuracy. The automatic mask made 66.89% of the perfume sample fully transparent. This is a coverage statistic for one image. A labelled set and human evaluation would be needed to measure segmentation quality.

**Other pipelines.** The OCR worker loads Arabic and English Tesseract LSTM data locally and returns text, positions and confidence values. The audio display uses a mono 16 kHz signal, 512-sample Hann windows and FFT bins. FFmpeg decodes and encodes clips, extracts frames and renders photo albums. Trimesh reads mesh geometry and Three.js renders it. The assistant uses explicit rules and extractive summaries. Offline speech transcription requires an additional local model.

**Design decisions and future work.** A bounded queue, size limits, delayed requests and layer caching reduce resource use. Transparent edges, hair and similar foreground and backdrop colors remain challenging. Further work includes a labelled evaluation set, higher resolution matting and isolated distributed workers. See the [architecture diagrams](ARCHITECTURE.md).

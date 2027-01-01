'use client'
import { useState, useEffect, lazy, Suspense } from 'react'
import {
  Box,
  PersonStanding,
  ChevronDown,
  Menu,
  Sun,
  MoveDown,
  ArrowDown,
  ChevronUp,
  ArrowUpLeft,
  Landmark,
  MapPin,
  ChevronLeft,
  Play,
  Sparkles,
  ImagePlus,
  ShieldCheck,
  AudioLines,
  Archive,
  FolderOpen,
  BookOpen,
  Network,
  Workflow,
  Microscope,
  Globe,
  HelpCircle,
  Info,
  UserRound,
  ArrowDownToLine,
  History,
  Layers3,
  Compass,
  Mouse,
  Plus,
  ArrowUpRight,
  CheckCircle2,
} from 'lucide-react'
import {
  useLang,
  useStore,
  Logo,
  Comparison,
  modal,
  Tools,
  Arrow,
  Dialog,
  icons,
  kinds,
  labels,
  num,
  Jump,
  go,
  Any,
  sample,
  Wait,
} from './common'
const Model = lazy(() => import('./model'))
export function Header() {
  const { t } = useLang(),
    { me, route } = useStore()
  const [open, menu] = useState(false),
    [more, expand] = useState(false)
  useEffect(() => {
    function close(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        menu(false)
        expand(false)
      }
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [])
  useEffect(() => {
    menu(false)
    expand(false)
  }, [route])
  return (
    <header className="top">
      <div className="wrap topin">
        <Logo />
        <nav
          aria-label={t('التنقل الرئيسي', 'Main navigation')}
          className={open ? 'open' : ''}
          onClick={(e) => {
            if ((e.target as HTMLElement).closest('a')) {
              menu(false)
              expand(false)
            }
          }}
        >
          <a href="#home" className={route === 'home' ? 'active' : ''}>
            {t('الرئيسية', 'Home')}
          </a>
          <div
            className="more"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) expand(false)
            }}
          >
            <button onClick={() => expand(!more)} aria-expanded={more}>
              {t('اكتشف إرث', 'Discover')} <ChevronDown size={15} />
            </button>
            {more && (
              <div className="dropdown">
                <a href="#editor">
                  <ImagePlus />
                  {t('محرّر الصور', 'Photo editor')}
                </a>
                <a href="#family">
                  <Network />
                  {t('الذاكرة العائلية', 'Family memory')}
                </a>
                <a href="#science">
                  <Microscope />
                  {t('المختبر العلمي', 'Science lab')}
                </a>
                <a href="#workflow">
                  <Workflow />
                  {t('مسارات الترميم', 'Workflows')}
                </a>
                <a href="#how">
                  <BookOpen />
                  {t('كيف يعمل؟', 'How it works')}
                </a>
                <a href="#about">
                  <Info />
                  {t('عن المشروع', 'About us')}
                </a>
                <a href="#help">
                  <HelpCircle />
                  {t('مركز المساعدة', 'Help center')}
                </a>
              </div>
            )}
          </div>
          <a href="#labs" className={route === 'labs' ? 'active' : ''}>
            {t('مختبرات الترميم', 'Restoration labs')}
          </a>
          <a className={route === 'museum' ? 'active' : ''} href="#museum">
            {t('المتحف الرقمي', 'Museum')}
          </a>
          <a href="#archive">{t('الأرشيف', 'Archive')}</a>
          <button
            className="mobile-only"
            onClick={() => {
              menu(false)
              me && me.role !== 'guest' ? go('dashboard') : modal('login')
            }}
          >
            {me && me.role !== 'guest' ? me.name : t('تسجيل الدخول', 'Sign in')}
          </button>
        </nav>
        <div className="actions">
          <Tools />
          <span className="sep" />
          {me && me.role !== 'guest' ? (
            <a className="login" href="#dashboard">
              <UserRound />
              {me.name}
            </a>
          ) : (
            <button className="login" onClick={() => modal('login')}>
              {t('تسجيل الدخول', 'Sign in')}
            </button>
          )}
          <a className="btn primary" href={me ? '#dashboard' : '#labs'}>
            {me ? t('لوحة التحكم', 'Dashboard') : t('ابدأ رحلتك', 'Get started')}
            <Arrow />
          </a>
          <button aria-label={t('القائمة', 'Menu')} className="mobile-only icon" onClick={() => menu(!open)}>
            <Menu />
          </button>
        </div>
      </div>
    </header>
  )
}
export function LabCards() {
  const { t, en } = useLang()
  return (
    <div className="labcards">
      {kinds.map((k, i) => {
        const animation = k === 'document'
        const Icon = animation ? PersonStanding : icons[k],
          Next = en ? ArrowUpRight : ArrowUpLeft
        return (
          <a
            href={animation ? '#motion' : '#lab/' + k}
            key={k}
            className="labcard"
            style={{ animationDelay: i * 0.055 + 's' }}
          >
            <img src={animation ? '/motion.svg' : '/media/' + k + '.webp'} alt="" />
            <span className="labicon">
              <Icon />
            </span>
            <div className="spread row">
              <h3>{animation ? t('استوديو الحركة', 'Body Motion Studio') : labels(t)[k]}</h3>
              <Next />
            </div>
          </a>
        )
      })}
    </div>
  )
}
function Hero() {
  const { t } = useLang()
  const [info, show] = useState(false)
  return (
    <section className="hero">
      <Comparison before="/media/aged.jpg" after="/media/sanaa.webp" hero />
      <div className="ornament" />
      <div className="wrap hero-inner">
        <div className="hero-copy">
          <div className="eyebrow">
            <i />
            {t('نحفظ الماضي، لنمنحه مستقبلًا.', 'Preserving the Past, Empowering the Future.')}
          </div>
          <h1>
            {t('لكل ذكرى', 'Every memory')}
            <br />
            <em>{t('حياة أخرى.', 'has another life.')}</em>
          </h1>
          <p>
            {t(
              'منصة ذكية تعيد الحياة إلى الصور والوثائق والأصوات والذكريات، وتحفظ إرثنا الإنساني للأجيال القادمة.',
              'Restore photos, documents, recordings and memories. Keep our shared heritage alive for generations to come.',
            )}
          </p>
          <div className="row ctas">
            <a href="#editor" className="btn primary">
              <Sparkles size={20} />
              {t('افتح محرّر الصور', 'Open photo editor')}
            </a>
            <a href="#museum" className="btn glass">
              <Landmark />
              {t('استكشف المتحف الرقمي', 'Explore the museum')}
            </a>
          </div>
          <button className="playlink" onClick={() => modal('tour')}>
            <span>
              <Play fill="currentColor" />
            </span>
            {t('شاهد كيف يعمل إرث', 'See how ERTH works')}
          </button>
        </div>
      </div>
      <button className="place" onClick={() => show(true)}>
        <MapPin />
        {t('صنعاء القديمة، اليمن', 'Old Sana’a, Yemen')}
        <Info />
      </button>
      <button
        className="scroll"
        aria-label={t('اكتشف المختبرات', 'Explore the labs')}
        onClick={() => document.getElementById('restoration')?.scrollIntoView({ behavior: 'smooth' })}
      >
        <Mouse />
        <ChevronDown />
      </button>
      {info && (
        <Dialog onClose={() => show(false)} title={t('عن المشهد', 'About the scene')}>
          <p>
            {t(
              'مشهد توضيحي مولّد لصنعاء القديمة. حرّك الفاصل لمقارنة نسخة حاكت البهتان والتحبب بالنسخة الملوّنة. جرّب الترميم الفعلي على النسخة الباهتة في المختبر.',
              'An AI illustration of old Sana’a. Slide to compare simulated fading and grain with the color reference. Process the faded copy yourself in the lab.',
            )}
          </p>
          <button
            className="btn primary"
            onClick={() => {
              show(false)
              sample('damaged')
            }}
          >
            {t('جرّب على هذه الصورة', 'Try this photo')}
            <Arrow />
          </button>
        </Dialog>
      )}
    </section>
  )
}
export function How() {
  const { t } = useLang()
  return (
    <div className="steps">
      {[
        [
          ImagePlus,
          t('أضف ذكرياتك', 'Bring your memories'),
          t(
            'اختر صورة أو وثيقة أو تسجيلًا. تبقى نسختك الأصلية محفوظة في الأرشيف الخاص.',
            'Choose a photo, document or recording. Your original stays in a private archive.',
          ),
        ],
        [
          Layers3,
          t('رمّم التفاصيل', 'Restore the details'),
          t(
            'راجع اقتراحات المساعد المحلي، واضبط الأدوات ثم قارن النتيجة بالأصل.',
            'Review local recommendations, adjust your tools and compare the result.',
          ),
        ],
        [
          Archive,
          t('احفظ الحكاية', 'Keep the story'),
          t(
            'أضف التاريخ والمكان، ونزّل النسخة مع جوازها الرقمي أو شارك ألبومًا مؤقتًا.',
            'Add a date and place, download the digital passport or create a temporary album link.',
          ),
        ],
      ].map(([I, title, p]: any, i) => (
        <article key={i}>
          <div className="spread row">
            <I />
            <b>0{i + 1}</b>
          </div>
          <h3>{title}</h3>
          <p>{p}</p>
        </article>
      ))}
    </div>
  )
}
export function FAQ() {
  const { t } = useLang()
  return (
    <div className="faqs">
      {[
        [
          t('هل تتغير النسخة الأصلية عند الترميم؟', 'Will restoration change my original?'),
          t(
            'تحتفظ المنصة بالأصل وتكتب كل نتيجة في ملف مستقل. تحقّق من بصمة الأصل في جواز الإرث الرقمي.',
            'Each result is a separate file. Verify your original against its stored fingerprint in the passport.',
          ),
        ],
        [
          t('من يمكنه مشاهدة أرشيفي؟', 'Who can see my archive?'),
          t(
            'أنت فقط افتراضيًا. من يملك رابط مشاركة صالحًا يمكنه مشاهدة الملفات المشمولة وتنزيلها حتى تلغي الرابط أو تنتهي مدته.',
            'Private by default. Anyone holding a valid share link can view and download the selected files until revoked or expired.',
          ),
        ],
        [
          t('هل أحتاج إلى حساب للبدء؟', 'Do I need an account?'),
          t(
            'يمكنك تجربة المختبرات كضيف. تنتهي جلسة الضيف بعد سبعة أيام، فأنشئ حسابًا من الجلسة نفسها للاحتفاظ بملفاتك.',
            'Try the labs as a guest for seven days. Register in the same session to keep your archive.',
          ),
        ],
        [
          t('هل يعمل الترميم دون إنترنت؟', 'Can restoration run offline?'),
          t(
            'نعم، بعد تثبيت المتطلبات وتشغيل الخادم المحلي. تتطلب بعض النماذج الاختيارية تنزيلًا منفصلًا.',
            'Yes, after installation with the local server running. Optional models need a separate download.',
          ),
        ],
      ].map(([q, a]) => (
        <details key={q}>
          <summary>
            {q}
            <Plus />
          </summary>
          <p>{a}</p>
        </details>
      ))}
    </div>
  )
}
export function Tour() {
  const { t } = useLang(),
    [i, next] = useState(0)
  const tips = [
    [
      t('اختر مادة للحفظ', 'Choose what to preserve'),
      t(
        'ابدأ بعيّنة تعليمية أو اسحب ملفًا إلى مختبره. يُحفظ الأصل في أرشيفك الخاص.',
        'Try a teaching sample or drop a file in a lab. The original stays in your private library.',
      ),
    ],
    [
      t('قارن كل تغيير', 'Compare each change'),
      t(
        'أضف الأدوات بالتتابع، واضغط تنفيذ. اسحب الفاصل لمقارنة النسخة الجديدة بالأصل.',
        'Add tools in sequence and press Run. Drag the divider to inspect the new version.',
      ),
    ],
    [
      t('وثّق النتيجة', 'Document the result'),
      t(
        'افتح جواز الإرث لإضافة الحكاية، ومراجعة سجل المعالجة، وحفظ تقرير بصيغة PDF.',
        'Open the passport to add a story, inspect the history and save a PDF report.',
      ),
    ],
  ]
  return (
    <Dialog title={t('جولة في إرث', 'Explore ERTH')} onClose={() => modal()}>
      <div className="tour">
        <img alt="" src={['/media/image.webp', '/media/sanaa.webp', '/media/document.webp'][i]} />
        <small>0{i + 1} / 03</small>
        <h3>{tips[i][0]}</h3>
        <p>{tips[i][1]}</p>
        <div className="row">
          <button
            className="btn primary"
            onClick={() => {
              if (i === 2) {
                modal()
                go('labs')
              } else next(i + 1)
            }}
          >
            {i === 2 ? t('إلى المختبرات', 'Open labs') : t('التالي', 'Next')}
            <Arrow />
          </button>
          {i > 0 && (
            <button className="btn" onClick={() => next(i - 1)}>
              {t('السابق', 'Back')}
            </button>
          )}
        </div>
      </div>
    </Dialog>
  )
}
export function Footer() {
  const { t } = useLang()
  return (
    <footer>
      <div className="wrap">
        <div className="row spread">
          <Logo />
          <div className="row">
            {[
              ['about', t('عن إرث', 'About')],
              ['how', t('كيف يعمل؟', 'How it works')],
              ['help', t('المساعدة', 'Help')],
              ['contact', t('تواصل معنا', 'Contact')],
              ['privacy', t('الخصوصية', 'Privacy')],
              ['terms', t('الشروط', 'Terms')],
              ['access', t('إمكانية الوصول', 'Accessibility')],
              ['credits', t('المصادر والتراخيص', 'Credits')],
              ['status', t('حالة النظام', 'System status')],
            ].map(([k, s]) => (
              <a key={k} href={'#' + k}>
                {s}
              </a>
            ))}
          </div>
        </div>
        <p>
          {t('إرث للتراث الرقمي', 'ERTH Digital Heritage')} © {new Date().getFullYear()}
        </p>
      </div>
    </footer>
  )
}
export default function Home() {
  const { t, en } = useLang(),
    { home } = useStore(),
    [model, show] = useState(false)
  return (
    <main>
      <Hero />
      <div className="wrap sections">
        <section id="restoration">
          <div className="section-title row spread">
            <h2>{t('مختبرات الترميم', 'Restoration labs')}</h2>
            <a href="#labs" className="textlink">
              {t('جميع المختبرات', 'All labs')}
              <Arrow />
            </a>
          </div>
          <LabCards />
        </section>
        <section className="story">
          <div>
            <div className="eyebrow">
              <i />
              {t('الذاكرة الإنسانية', 'Human memory')}
            </div>
            <h2>{t('قبل أن تبهت التفاصيل', 'Before the details fade')}</h2>
            <p>
              {t(
                'تبهت الصور ويتلاشى صوت الشريط. وفي كل مرة يضيع معها شيء من حكاية العائلة. احفظ الأصل، وجرّب استعادة ما يمكن استعادته، واترك للأجيال القادمة سجلًا يوضح ما تغيّر.',
                'A photograph fades, a tape falls silent, and a part of a family story can disappear. Preserve the original and document each restoration for the people who follow.',
              )}
            </p>
            <button className="btn" onClick={() => sample('damaged')}>
              {t('جرّب ترميم العيّنة', 'Try the faded sample')}
              <Arrow />
            </button>
          </div>
          <Comparison before="/media/aged.jpg" after="/media/restored.webp" />
        </section>
        <section>
          <div className="section-title row spread">
            <h2>{t('من التلف إلى الحفظ', 'From damage to preservation')}</h2>
            <a className="textlink" href="#how">
              {t('كيف يعمل إرث؟', 'How ERTH works')}
              <Arrow />
            </a>
          </div>
          <How />
        </section>
        <section>
          <div className="section-title row spread">
            <h2>{t('جولة في المتحف', 'Inside the museum')}</h2>
            <a href="#museum" className="textlink">
              {t('استكشف المجموعة', 'View collection')}
              <Arrow />
            </a>
          </div>
          <div className="timeline">
            {home.museum.slice(0, 4).map((x: Any) => (
              <a key={x.id} href={'#museum/' + x.id}>
                <img loading="lazy" src={x.src} alt="" />
                <small dir="ltr">{x.date}</small>
                <h3>{en ? x.en : x.ar}</h3>
              </a>
            ))}
          </div>
        </section>
        <section className="duo">
          <article className="panel">
            <h3>{t('الصوت يحفظ نبرة الحكاية', 'Listen to a memory')}</h3>
            <p>
              {t(
                'عيّنة تعليمية بصوت اصطناعي. افتحها في المختبر لمشاهدة طيف الترددات.',
                'Synthetic speech sample. Open the lab to see the frequency spectrum.',
              )}
            </p>
            <audio src="/media/voice.wav" controls preload="none" />
            <button className="textlink" onClick={() => sample('audio')}>
              {t('إلى مختبر الصوت', 'Open audio lab')}
              <Arrow />
            </button>
          </article>
          <article className="panel model-tease">
            <h3>{t('من كل زاوية', 'From every angle')}</h3>
            <p>
              {t(
                'حرّك نموذجًا تعليميًا لإناء صُمّم هندسيًا.',
                'Rotate a procedurally designed teaching model.',
              )}
            </p>
            <button className="textlink" onClick={() => show(true)}>
              <Box />
              {t('عرض المجسم', 'View in 3D')}
            </button>
          </article>
        </section>
        {model && (
          <Dialog wide title={t('إناء تعليمي', 'Teaching vessel')} onClose={() => show(false)}>
            <Suspense fallback={<Wait />}>
              <Model url="/media/vessel.obj" ext="obj" />
            </Suspense>
          </Dialog>
        )}
        <section className="stats">
          {[
            ['assets', t('ملف محفوظ', 'Archived files')],
            ['versions', t('نسخة معالجة', 'Processed versions')],
            ['exhibits', t('مادة في المتحف', 'Museum items')],
          ].map(([k, s]) => (
            <div key={k}>
              <strong>{home.stats[k] != null ? num(home.stats[k]) : '—'}</strong>
              {s}
            </div>
          ))}
        </section>
        <section className="faqblock">
          <h2>{t('أسئلة شائعة', 'Common questions')}</h2>
          <FAQ />
        </section>
        <section className="callout">
          <h2>{t('امنح ذكرياتك حياة أخرى.', 'Give your memories another life.')}</h2>
          <Jump to="labs" primary>
            {t('ابدأ رحلتك', 'Get started')}
          </Jump>
        </section>
      </div>
    </main>
  )
}

'use client'
import React, { useState, useEffect, lazy, Suspense } from 'react'
import {
  useLang,
  useStore,
  Any,
  Wait,
  Title,
  api,
  file,
  go,
  err,
  num,
  date,
  Jump,
  useData,
  showError,
  sample,
  Arrow,
  notify,
} from './common'
import { Player } from './players'
import {
  Volume2,
  VolumeX,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  ExternalLink,
  Search,
  Box,
  Headphones,
  Film,
  Download,
  Lock,
  Landmark,
  BookOpen,
  MapPin,
  Image as Photo,
  Plus,
  GalleryHorizontalEnd,
  ArrowUpRight,
  Layers3,
} from 'lucide-react'
const Hall = lazy(() => import('./room'))
function Shared({ token }: { token: string }) {
  const { t } = useLang(),
    { data, error } = useData('view?t=' + encodeURIComponent(token))
  if (!data || error) return <Wait error={error} />
  return (
    <main className="wrap standalone">
      <Title title={data.name} sub={t('ينتهي الرابط في ', 'Link expires on ') + date(data.expires)} />
      <div className="shared">
        {data.items.map((x: Any) => {
          const url = '/api/view/' + x.id + '?t=' + encodeURIComponent(token)
          return (
            <article className="panel stack" key={x.id}>
              <h3>{x.name}</h3>
              <Player kind={x.kind} url={url} ext={x.ext} />
              <a className="btn" href={url} download>
                <Download />
                {t('تنزيل', 'Download')}
              </a>
            </article>
          )
        })}
      </div>
      {!data.items.length && <p>{t('لا توجد مواد متاحة.', 'No files available.')}</p>}
    </main>
  )
}
export default function Museum() {
  const { t, en } = useLang(),
    { route, id, home } = useStore()
  const [filter, choose] = useState('all'),
    [q, query] = useState(''),
    [reading, speak] = useState(false),
    [hall, enter] = useState(false)
  const works: Any[] = [
    ...home.museum,
    {
      id: 'vessel',
      kind: 'model',
      ar: 'إناء خزفي',
      en: 'Clay vessel',
      date: 'ERTH',
      a: 'مجسم هندسي تعليمي بالتدوير حول محور. لا يمثل مسحًا لقطعة أثرية حقيقية.',
      e: 'A teaching mesh made by revolving a profile. It is a design study, not a scan.',
      src: '/media/model.webp',
      ext: 'obj',
      url: '/media/vessel.obj',
    },
    {
      id: 'voice',
      kind: 'audio',
      ar: 'ذاكرة صوتية',
      en: 'An oral memory',
      date: 'ERTH',
      a: 'جملة إنجليزية متخيلة بصوت اصطناعي، لاختبار تقنيات التصفية والتفريغ.',
      e: 'An imagined sentence rendered with a synthetic voice for audio experiments.',
      src: '/media/audio.webp',
      ext: 'wav',
      url: '/media/voice.wav',
    },
    {
      id: 'film',
      kind: 'video',
      ar: 'الضوء فوق صنعاء',
      en: 'Light above Sana’a',
      date: 'ERTH',
      a: 'تجربة قصيرة أُعدّت من رسم مولّد لصنعاء مع ضوضاء صوتية اصطناعية لفحص المعالجة.',
      e: 'A short study using an AI illustration of Sana’a and synthetic noise to demonstrate video processing.',
      src: '/media/video.webp',
      ext: 'mp4',
      url: '/media/film.mp4',
    },
  ]
  const current = works.find((x) => x.id === id)
  const filtered = works.filter(
    (x) =>
      (filter === 'all' ||
        (filter === 'historic' && !!x.credit) ||
        (filter === 'practice' && !x.credit) ||
        x.kind === filter) &&
      [x.ar, x.en, x.a, x.e, x.date, x.credit].join(' ').toLowerCase().includes(q.toLowerCase()),
  )
  useEffect(() => {
    speak(false)
    return () => window.speechSynthesis?.cancel()
  }, [id, en])
  if (route === 'view') return <Shared token={id} />
  function audio(x: Any) {
    if (!window.speechSynthesis) {
      notify(t('الصوت غير متوفر على الجهاز.', 'Speech is unavailable on this device.'), true)
      return
    }
    if (reading) {
      speechSynthesis.cancel()
      speak(false)
      return
    }
    const local = speechSynthesis
      .getVoices()
      .find((v) => v.localService && v.lang.startsWith(en ? 'en' : 'ar'))
    if (!local) {
      notify(
        t(
          'ثبّت صوتًا عربيًا محليًا في نظامك أو اختر الإنجليزية.',
          'Install a local English system voice first.',
        ),
        true,
      )
      return
    }
    const msg = new SpeechSynthesisUtterance(en ? x.e : x.a)
    msg.voice = local
    msg.lang = local.lang
    msg.onend = () => speak(false)
    msg.onerror = () => speak(false)
    speak(true)
    speechSynthesis.speak(msg)
  }
  if (current) {
    const x = current,
      i = works.indexOf(x),
      next = (n: number) => go('museum/' + works[(i + n + works.length) % works.length].id)
    return (
      <main className="wrap standalone">
        <div className="row spread section-title">
          <a className="textlink" href="#museum">
            <Landmark />
            {t('العودة إلى المتحف', 'Back to museum')}
          </a>
          <div className="row" dir="ltr">
            <button title={t('السابق', 'Previous')} className="icon" onClick={() => next(-1)}>
              <ChevronLeft />
            </button>
            <span>
              0{i + 1} / 0{works.length}
            </span>
            <button className="icon" title={t('التالي', 'Next')} onClick={() => next(1)}>
              <ChevronRight />
            </button>
          </div>
        </div>
        <div className="objectview">
          <div className="exhibit-media">
            {x.credit ? (
              <img src={x.src} alt={en ? x.en : x.ar} />
            ) : (
              <Player url={x.url} ext={x.ext} kind={x.kind} />
            )}
            <button
              className="icon expand"
              title={t('ملء الشاشة', 'Full screen')}
              onClick={(e) =>
                document.fullscreenElement
                  ? document.exitFullscreen()
                  : e.currentTarget.parentElement?.requestFullscreen().catch(showError)
              }
            >
              <Maximize2 />
            </button>
          </div>
          <article className="stack">
            <div className="eyebrow">
              <i />
              {x.credit ? x.date : t('عيّنة تعليمية', 'Teaching sample')}
            </div>
            <h1>{en ? x.en : x.ar}</h1>
            <p>{en ? x.e : x.a}</p>
            {x.credit ? (
              <>
                <small>
                  {x.credit} ·{' '}
                  <a href={x.rights} target="_blank" rel="noopener">
                    {x.license} <ExternalLink />
                  </a>
                </small>
                <a href={x.url} target="_blank" rel="noopener" className="textlink">
                  {t('بطاقة المصدر', 'Source record')}
                  <ExternalLink />
                </a>
              </>
            ) : (
              <button className="btn" onClick={() => sample(x.kind)}>
                {t('جرّب في المختبر', 'Open in lab')}
                <Arrow />
              </button>
            )}
            <div className="row">
              <button className="btn primary" onClick={() => audio(x)}>
                {reading ? <VolumeX /> : <Volume2 />}
                {reading ? t('إيقاف', 'Stop') : t('المرشد الصوتي', 'Audio guide')}
              </button>
              <button className="btn" onClick={() => next(1)}>
                {t('القطعة التالية', 'Next item')}
                <Arrow />
              </button>
            </div>
          </article>
        </div>
      </main>
    )
  }
  return (
    <main className="wrap standalone museum">
      <div className="museumhead">
        <div className="eyebrow">
          <i />
          {t('مجموعة إرث', 'The ERTH collection')}
        </div>
        <h1>{t('المتحف الرقمي', 'Digital museum')}</h1>
        <p>
          {t(
            'من حبر المخطوطات إلى نوافذ صنعاء، اكتشف أثر الزمن في تفاصيل المكان.',
            'From manuscript ink to the windows of Sana’a, trace time through the details of a place.',
          )}
        </p>
        <div className="row">
          <button className="btn primary" onClick={() => enter(!hall)}>
            <Box />
            {hall ? t('المعرض الثنائي', 'Gallery grid') : t('جولة ثلاثية الأبعاد', '3D tour')}
          </button>
          <Jump to="albums">{t('أنشئ معرضك', 'Curate a collection')}</Jump>
        </div>
      </div>
      {hall ? (
        <Suspense fallback={<Wait />}>
          <Hall items={home.museum} />
        </Suspense>
      ) : (
        <>
          <div className="row spread chips">
            <div className="tabs">
              {[
                ['all', t('الكل', 'All')],
                ['image', t('صنعاء', 'Sana’a')],
                ['document', t('المخطوطات', 'Manuscripts')],
                ['practice', t('عيّنات تعليمية', 'Teaching samples')],
              ].map(([k, l]) => (
                <button key={k} onClick={() => choose(k)} className={filter === k ? 'active' : ''}>
                  {l}
                </button>
              ))}
            </div>
            <div className="searchbox">
              <Search />
              <input
                type="search"
                value={q}
                onChange={(e) => query(e.target.value)}
                placeholder={t('ابحث في المعروضات', 'Search collection')}
              />
            </div>
          </div>
          <div className="gallery">
            {filtered.map((x) => (
              <a className="piece" href={'#museum/' + x.id} key={x.id}>
                <img loading="lazy" src={x.src} alt="" />
                <div>
                  <small>{x.credit ? x.date : t('تعليمي', 'Sample')}</small>
                  <div className="row spread">
                    <h3>{en ? x.en : x.ar}</h3>
                    <Arrow />
                  </div>
                </div>
              </a>
            ))}
          </div>
          {!filtered.length && <p>{t('لا توجد معروضات مطابقة.', 'No matching exhibits.')}</p>}
        </>
      )}
    </main>
  )
}

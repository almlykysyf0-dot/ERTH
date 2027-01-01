'use client'
import React, { useRef, useState, useEffect } from 'react'
import {
  useLang,
  useStore,
  Title,
  Any,
  api,
  go,
  Jump,
  Arrow,
  Step,
  step,
  sample,
  notify,
  showError,
  labels,
  kinds,
  Wait,
  Media,
  opName,
  file,
  Comparison,
  num,
} from './common'
import { Analysis, Meter } from './players'
import { JobList, useProcess } from './processing'
import {
  Play,
  Pause,
  Presentation,
  ChevronLeft,
  ChevronRight,
  Microscope,
  Maximize2,
  Grid3X3,
} from 'lucide-react'
export const kernels = [
  [1, 1, 1, 1, 1, 1, 1, 1, 1],
  [0, -1, 0, -1, 5, -1, 0, -1, 0],
  [-1, 0, 1, -2, 0, 2, -1, 0, 1],
]
const luma = (p: number[]) => Math.round(0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2])
const clamp = (i: number) => Math.min(255, Math.max(0, i))
export function multiply(a: number[], k: number) {
  return Math.round(a.reduce((acc, n, i) => acc + n * kernels[k][i], 0) / (k === 0 ? 9 : 1))
}
function Pixel() {
  const { t } = useLang()
  const [pixels, fill] = useState<number[][]>([]),
    [active, choose] = useState(5 * 14 + 7),
    [kernel, change] = useState(0),
    [moving, play] = useState(false),
    [mask, channel] = useState([true, true, true]),
    [mode, convert] = useState('rgb'),
    [threshold, set] = useState(125)
  useEffect(() => {
    const image = new Image()
    image.onload = () => {
      const c = document.createElement('canvas')
      c.width = 14
      c.height = 10
      const ctx = c.getContext('2d')!
      ctx.drawImage(image, 0, 0, 14, 10)
      const data = ctx.getImageData(0, 0, 14, 10).data
      fill(Array.from({ length: 140 }, (_, i) => Array.from(data.slice(i * 4, i * 4 + 3))))
    }
    image.src = '/media/sanaa.webp'
  }, [])
  useEffect(() => {
    if (!moving) return
    const id = setInterval(() => choose((i) => (i >= 124 ? 15 : i % 14 === 12 ? i + 3 : i + 1)), 330)
    return () => clearInterval(id)
  }, [moving])
  if (!pixels.length) return <Wait />
  const points = [-15, -14, -13, -1, 0, 1, 13, 14, 15].map((i) => i + active)
  const a = points.map((i) => luma(pixels[i])),
    k = kernels[kernel],
    value = multiply(a, kernel)
  const shade = (p: number[]) =>
    mode === 'gray'
      ? [luma(p), luma(p), luma(p)]
      : mode === 'binary'
        ? Array(3).fill(luma(p) > threshold ? 255 : 0)
        : p.map((x, c) => (mask[c] ? x : 0))
  const mapped = pixels.map(shade)
  return (
    <div className="split pixel">
      <article className="panel stack">
        <h3>{t('مصفوفة من ١٤٠ بكسل', 'A grid of 140 pixels')}</h3>
        <p>
          {t(
            'صغّرنا صورة صنعاء إلى ١٤ × ١٠. اختر بكسلًا داخليًا وافصل القنوات لتشاهد كيف يتكوّن لونه.',
            'A 14 × 10 sample of Sana’a. Select an interior pixel and toggle channels to see how its color forms.',
          )}
        </p>
        <div className="pixgrid" dir="ltr">
          {mapped.map((p, i) => (
            <button
              key={i}
              style={{ background: 'rgb(' + p.join(',') + ')' }}
              title={p.join(',')}
              aria-label={p.join(',')}
              disabled={i % 14 === 0 || i % 14 === 13 || i < 14 || i >= 126}
              className={i === active ? 'centerpix' : points.includes(i) ? 'near' : ''}
              onClick={() => {
                choose(i)
                play(false)
              }}
            />
          ))}
        </div>
        <b dir="ltr">
          RGB ({mapped[active].join(', ')}) · BGR ({[...mapped[active]].reverse().join(', ')})
        </b>
        <div className="row">
          {['R', 'G', 'B'].map((c, i) => (
            <label key={c}>
              <input
                type="checkbox"
                checked={mask[i]}
                onChange={() => {
                  channel(mask.map((v, j) => (i === j ? !v : v)))
                  convert('rgb')
                }}
              />
              {c}
            </label>
          ))}
          <select value={mode} aria-label={t('ألوان', 'Colors')} onChange={(e) => convert(e.target.value)}>
            <option value="rgb">RGB</option>
            <option value="gray">{t('رمادي', 'Grayscale')}</option>
            <option value="binary">{t('عتبة ثنائية', 'Threshold')}</option>
          </select>
        </div>
        {mode === 'binary' && (
          <label>
            {t('العتبة', 'Threshold')} {threshold}
            <input type="range" min="0" max="255" value={threshold} onChange={(e) => set(+e.target.value)} />
          </label>
        )}
        <small>{t('تكرار قيم الإضاءة من ٠ إلى ٢٥٥', 'Luma histogram from 0 to 255')}</small>
        <Meter
          color="var(--accent)"
          values={Array.from(
            { length: 64 },
            (_, i) => mapped.filter((p) => Math.floor(luma(p) / 4) === i).length,
          )}
        />
      </article>
      <article className="panel stack">
        <h3>{t('كيف يمرّ المرشّح؟', 'How does a kernel move?')}</h3>
        <p>
          {t(
            'نضرب إضاءة كل بكسل أصلي في وزن الموضع المقابل ونجمع النتائج. تقسم نواة المتوسط المجموع على تسعة. نحصر الناتج بين ٠ و٢٥٥.',
            'Multiply each original luma by the corresponding weight and sum the products. The mean divides by nine. Clamp the result to 0–255.',
          )}
        </p>
        <select aria-label={t('النواة', 'Kernel')} value={kernel} onChange={(e) => change(+e.target.value)}>
          {[
            t('تنعيم بالمتوسط', 'Mean smoothing'),
            t('زيادة الحدة', 'Sharpen'),
            t('حواف سوبل الأفقية X', 'Sobel X'),
          ].map((l, i) => (
            <option key={i} value={i}>
              {l}
            </option>
          ))}
        </select>
        <div className="matrices" dir="ltr">
          <div>
            {a.map((v, i) => (
              <span key={i}>{v}</span>
            ))}
          </div>
          ×
          <div>
            {k.map((v, i) => (
              <span key={i}>{v}</span>
            ))}
          </div>
        </div>
        <code dir="ltr">
          Σ = {a.reduce((n, v, i) => n + v * k[i], 0)}
          {kernel === 0 ? ' ÷ 9' : ''} → {clamp(value)}
        </code>
        <div className="row">
          <span
            className="square"
            style={{ background: 'rgb(' + clamp(value) + ' ' + clamp(value) + ' ' + clamp(value) + ')' }}
          />
          <button className="btn" onClick={() => play(!moving)}>
            {moving ? <Pause /> : <Play />}
            {moving ? t('إيقاف', 'Pause') : t('تحريك النواة', 'Move kernel')}
          </button>
        </div>
      </article>
    </div>
  )
}
function CompareLab() {
  const { t } = useLang()
  const [a, set] = useState<Media>(),
    [result, show] = useState<Any[]>([]),
    [busy, wait] = useState(false),
    [s, change] = useState(0)
  const {
    jobs,
    run,
    busy: running,
  } = useProcess((j) =>
    api('asset/' + j.asset)
      .then((data) => {
        const version = data.versions.find((v: Any) => v.id === j.result)
        show((prev) => [...prev, version])
      })
      .catch(showError),
  )
  async function process() {
    try {
      wait(true)
      show([])
      change(0)
      const { ensure } = await import('./common')
      await ensure()
      const item = await api('sample/damaged', 'POST')
      set(item)
      const requests = await Promise.all(
        ['median', 'clahe', 'sharpen'].map((op) =>
          api('process/' + item.id, 'POST', { fmt: 'png', steps: [step(op)] }),
        ),
      )
      for (let attempt = 0; attempt < 160; attempt++) {
        const current = await Promise.all(requests.map((j) => api('job/' + j.id)))
        if (current.every((j) => !['queued', 'running'].includes(j.state))) {
          const data = await api('asset/' + item.id)
          const versions = current
            .map((j) => data.versions.find((v: Any) => v.id === j.result))
            .filter(Boolean)
          show(versions)
          if (versions.length < 3) throw Error(current.find((j) => j.error)?.error || 'invalid')
          return
        }
        await new Promise((r) => setTimeout(r, 500))
      }
      throw Error('timeout')
    } catch (e) {
      showError(e)
    } finally {
      wait(false)
    }
  }
  const active = result[s]
  return (
    <section className="panel stack">
      <h3>{t('تجربة مقارنة على صورة واحدة', 'Compare algorithms on one image')}</h3>
      <p>
        {t(
          'نفّذ ثلاثة مرشّحات على المدخل نفسه. يسجل الخادم أزمنة التنفيذ والفروق عن المدخل ويحفظ النسخ في أرشيفك.',
          'Apply three filters to one input. The server records processing times and differences, saving the outputs in your archive.',
        )}
      </p>
      <button className="btn primary" onClick={process} disabled={busy}>
        <Play />
        {busy ? t('المعالجة جارية…', 'Processing…') : t('شغّل التجربة', 'Run experiment')}
      </button>
      {active && a && (
        <>
          <div className="tabs">
            {result.map((v, i) => (
              <button className={i === s ? 'active' : ''} key={v.id} onClick={() => change(i)}>
                {opName(v.steps[0].op, t)} · {num(v.report.ms)} ms
              </button>
            ))}
          </div>
          <div className="split">
            <Comparison before={file(a.id)} after={file(a.id, active.id)} />
            <Analysis info={active.report} />
          </div>
        </>
      )}
    </section>
  )
}
export default function Science() {
  const { t } = useLang()
  const [slide, move] = useState(0),
    [full, present] = useState(false)
  const host = useRef<HTMLDivElement>(null)
  const tabs = [
    t('البكسل والمرشحات', 'Pixels and filters'),
    t('مقارنة الخوارزميات', 'Experiments'),
    t('مسار الوسائط', 'Media pipeline'),
    t('الصوت والفيديو والأبعاد', 'Audio, video and 3D'),
  ]
  useEffect(() => {
    function on() {
      present(!!document.fullscreenElement)
    }
    function key(e: KeyboardEvent) {
      if (!document.fullscreenElement || e.target instanceof HTMLInputElement) return
      if (e.key === 'ArrowLeft') move((i) => (i + 1) % 4)
      if (e.key === 'ArrowRight') move((i) => (i + 3) % 4)
    }
    document.addEventListener('fullscreenchange', on)
    window.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('fullscreenchange', on)
      window.removeEventListener('keydown', key)
    }
  }, [])
  return (
    <div ref={host} className="presentation">
      <Title
        title={t('مختبر علوم الوسائط', 'Multimedia science')}
        sub={t('تجارب مباشرة للعرض والمناقشة.', 'Interactive experiments for class presentations.')}
      >
        <button
          className="btn primary"
          onClick={() =>
            full ? document.exitFullscreen() : host.current?.requestFullscreen().catch(showError)
          }
        >
          <Presentation />
          {full ? t('إنهاء العرض', 'Exit') : t('وضع العرض الأكاديمي', 'Present')}
        </button>
      </Title>
      <nav className="tabs chips">
        {tabs.map((l, i) => (
          <button key={i} className={slide === i ? 'active' : ''} onClick={() => move(i)}>
            {l}
          </button>
        ))}
      </nav>
      {slide === 0 ? (
        <Pixel />
      ) : slide === 1 ? (
        <CompareLab />
      ) : slide === 2 ? (
        <>
          <div className="diagram">
            {[
              t('استقبال الملف', 'Upload'),
              t('فحص وبصمة', 'Validate and hash'),
              t('خزنة الأصل', 'Private vault'),
              t('تنفيذ في عملية منفصلة', 'Worker process'),
              t('نسخة وتقرير', 'Version and report'),
            ].map((l) => (
              <div key={l}>
                {l}
                <Arrow />
              </div>
            ))}
          </div>
          <div className="split">
            <article className="panel stack">
              <h3>{t('الوثيقة', 'Document')}</h3>
              <p>
                {t(
                  'نزيل تفاوت الإضاءة ثم نحسب عتبة محلية لكل منطقة. يستخرج Tesseract الكلمات وإحداثياتها وتقدير الثقة. راجع الأصل قبل اعتماد النص.',
                  'Correct uneven illumination, then apply a local threshold. Tesseract returns text, positions and recognition confidence. Check against the original.',
                )}
              </p>
              <button className="textlink" onClick={() => sample('document')}>
                {t('تجربة القراءة', 'Try OCR')}
                <Arrow />
              </button>
            </article>
            <article className="panel stack">
              <h3>{t('الدقة والضغط', 'Resolution and compression')}</h3>
              <p>
                {t(
                  'تغيير الحجم يعيد أخذ عينات البكسلات. تستخدم صيغة JPEG تكميمًا يفقد بعض التفاصيل لتقليل الحجم. قارن حجم الملف بمقياس التشابه قبل اختيار جودة التصدير.',
                  'Resizing resamples pixels. JPEG quantization loses some detail to reduce size. Compare file size and similarity across quality settings.',
                )}
              </p>
              <Jump to="lab/image">{t('افتـح مختبر الصور', 'Open image lab')}</Jump>
            </article>
          </div>
        </>
      ) : (
        <div className="steps">
          {(['audio', 'video', 'model'] as const).map((kind, i) => (
            <article key={i} className="stack">
              <img src={'/media/' + kind + '.webp'} alt="" />
              <h3>{labels(t)[kind]}</h3>
              <p>
                {
                  [
                    t(
                      'العينة قياس للسعة في لحظة. نعالج الصوت عند ١٦ ألف عينة في الثانية ونستخدم تحويل فورييه السريع لنوافذ متداخلة من ٥١٢ عينة لعرض الطيف.',
                      'A sample measures amplitude. For the spectrum we use 16 kHz audio and overlapping 512-sample FFT windows.',
                    ),
                    t(
                      'معدل الإطارات يصف عدد الصور في الثانية ومعدل البت حجم البيانات في الزمن. استخرج إطارًا ثم جرّب تقليل الدقة وقارن الأحجام.',
                      'FPS counts images per second. Bitrate measures data per time. Extract a frame and compare sizes at lower resolution.',
                    ),
                    t(
                      'ترتبط الرؤوس بأوجه مثلثية لتشكيل السطح. بدّل إلى الشبكة وقارن استجابة المادة لتغيّر اتجاه النظر والإضاءة.',
                      'Vertices form triangular surfaces. Inspect the wireframe and vary lighting and viewpoint.',
                    ),
                  ][i]
                }
              </p>
              <button className="textlink" onClick={() => sample(kind)}>
                {t('تجربة حية', 'Try it')}
                <Arrow />
              </button>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}

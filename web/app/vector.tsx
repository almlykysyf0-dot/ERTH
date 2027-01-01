import { useEffect, useRef, useState, type RefObject, type PointerEvent } from 'react'
import {
  Aperture,
  Blend,
  Check,
  ChevronsLeftRight,
  FileImage,
  Image as Photo,
  LoaderCircle,
  Minus,
  PenLine,
  PenTool,
  Plus,
  RotateCcw,
  Scan,
  Shapes,
} from 'lucide-react'
import { api, bytes, err, useLang } from './common'

export type Trace = {
  mode: 'realistic' | 'color' | 'ink' | 'exact'
  colors: number
  detail: number
  cutoff: number
  curves: boolean
  gradients: boolean
  texture: boolean
}
export const traceDefaults: Trace = {
  mode: 'realistic',
  colors: 512,
  detail: 3,
  cutoff: 145,
  curves: true,
  gradients: true,
  texture: true,
}
type Source = { blob: Blob; url: string; width: number; height: number }
type Preview = {
  url: string
  size: number
  paths: number
  gradients: number
  width: number
  height: number
  limited: boolean
  simplified: boolean
  settings: Trace
}

function useTrace(
  canvas: RefObject<HTMLCanvasElement | null>,
  id: string,
  settings: Trace,
  ready: (ok: boolean) => void,
) {
  const [source, setSource] = useState<Source>()
  const [result, setResult] = useState<Preview>()
  const [error, fail] = useState('')
  const [retry, attempt] = useState(0)
  // Snapshot once per dialog. The reference and all conversions see identical pixels.
  useEffect(() => {
    const element = canvas.current
    if (!element) return
    let closed = false,
      url = ''
    const { width, height } = element
    element.toBlob((blob) => {
      if (closed) return
      if (!blob) {
        fail('codec')
        return
      }
      url = URL.createObjectURL(blob)
      setSource({ blob, url, width, height })
    }, 'image/png')
    return () => {
      closed = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [canvas, id, retry])
  useEffect(() => {
    ready(false)
    if (!source) return
    const abort = new AbortController()
    let url = ''
    fail('')
    setResult(undefined)
    const timer = setTimeout(async () => {
      try {
        const data = new FormData()
        data.append('file', source.blob, 'canvas.png')
        data.append('options', JSON.stringify(settings))
        const svg: Blob = await api('photo/' + id + '/trace', 'POST', data, true, abort.signal)
        // Read only the root metadata, even on a multi-megabyte illustration.
        const prefix = await svg.slice(0, 768).text()
        const value = (key: string) => Number(prefix.split('data-' + key + '="')[1]?.split('"')[0] ?? 0)
        if (abort.signal.aborted) return
        url = URL.createObjectURL(svg)
        const image = new Image()
        image.src = url
        await image.decode()
        if (abort.signal.aborted) return
        setResult({
          settings,
          url,
          size: svg.size,
          paths: value('paths'),
          gradients: value('gradients'),
          width: value('width'),
          height: value('height'),
          limited: !!value('limited'),
          simplified: !!value('simplified'),
        })
        ready(true)
      } catch (e: any) {
        if (!abort.signal.aborted) fail(e.name === 'EncodingError' ? 'codec' : e.message)
      }
    }, 260)
    return () => {
      clearTimeout(timer)
      abort.abort()
      ready(false)
      if (url) URL.revokeObjectURL(url)
    }
  }, [source, settings, id, ready])
  return {
    source,
    result: result?.settings === settings ? result : undefined,
    error,
    retry: () => {
      fail('')
      setSource(undefined)
      attempt((v) => v + 1)
    },
  }
}

const clamp = (n: number, max: number) => Math.max(-max, Math.min(max, n))
const percent = (n: number) => Math.round(n * 100) + '%'

function Proof({
  source,
  result,
  error,
  retry,
  exact,
}: {
  source?: Source
  result?: Preview
  error: string
  retry: () => void
  exact: boolean
}) {
  const { t } = useLang()
  const stage = useRef<HTMLDivElement>(null)
  const [view, show] = useState<'original' | 'compare' | 'svg'>('svg')
  const [split, move] = useState(0.5)
  const [background, fill] = useState('checker')
  const [box, measure] = useState({ width: 1, height: 1 })
  // null follows the viewport. A numeric value is relative to the real image size.
  const [zoom, scale] = useState<number | null>(null)
  const [pan, offset] = useState({ x: 0, y: 0 })
  const drag = useRef<{ id: number; slider: boolean; x: number; y: number } | null>(null)
  useEffect(() => {
    const el = stage.current!
    const observer = new ResizeObserver(([entry]) =>
      measure({ width: entry.contentRect.width, height: entry.contentRect.height }),
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const sw = source?.width || 1,
    sh = source?.height || 1
  const fit = Math.min(box.width / sw, box.height / sh, 8)
  const factor = zoom ?? fit
  const width = sw * factor,
    height = sh * factor
  const rangeX = Math.max(0, (width - box.width) / 2),
    rangeY = Math.max(0, (height - box.height) / 2)
  const x = clamp(pan.x, rangeX),
    y = clamp(pan.y, rangeY)
  const pannable = rangeX > 0.5 || rangeY > 0.5
  const combined = !!result && view === 'compare'
  const original = view === 'original' || !result
  function magnify(n: number | null) {
    const next = n === null ? null : Math.max(Math.min(fit, 0.125), Math.min(8, n))
    const ratio = next === null ? 0 : next / factor
    offset({ x: x * ratio, y: y * ratio })
    scale(next)
  }
  function seek(clientX: number) {
    const rect = stage.current!.getBoundingClientRect()
    move(Math.min(0.97, Math.max(0.03, (clientX - rect.left) / rect.width)))
  }
  function start(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || drag.current) return
    const slider = combined && (!pannable || !!(e.target as Element).closest('.vt-divider'))
    if (!slider && !pannable) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { id: e.pointerId, slider, x: e.clientX - x, y: e.clientY - y }
    if (slider) seek(e.clientX)
  }
  function shift(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    if (d.slider) seek(e.clientX)
    else offset({ x: clamp(e.clientX - d.x, rangeX), y: clamp(e.clientY - d.y, rangeY) })
  }
  const position = { width, height, top: (box.height - height) / 2 + y, left: (box.width - width) / 2 + x }
  const modeNames = { svg: 'SVG', compare: t('مقارنة', 'Compare'), original: t('الأصل', 'Original') }
  return (
    <section className="vt-proof" aria-label={t('معاينة SVG', 'SVG preview')}>
      <div className="vt-bar">
        <div className="vt-switch">
          {(['svg', 'compare', 'original'] as const).map((key) => (
            <button
              key={key}
              data-testid={'svg-' + key}
              aria-pressed={view === key}
              onClick={() => show(key)}
            >
              {key === 'compare' && <Blend />}
              {modeNames[key]}
            </button>
          ))}
        </div>
        <div className="vt-backgrounds">
          {(['checker', 'white', 'black'] as const).map((bg, i) => {
            const label = [
              t('شبكة الشفافية', 'Transparency grid'),
              t('خلفية بيضاء', 'White background'),
              t('خلفية داكنة', 'Dark background'),
            ][i]
            return (
              <button
                key={bg}
                data-testid={'svg-bg-' + bg}
                className={bg}
                title={label}
                aria-label={label}
                aria-pressed={background === bg}
                onClick={() => fill(bg)}
              />
            )
          })}
        </div>
      </div>
      <div
        className={'vt-stage ' + background + (pannable ? ' vt-pan' : '') + (combined ? ' vt-combined' : '')}
        ref={stage}
        data-testid="svg-stage"
        dir="ltr"
        onPointerDown={start}
        onPointerMove={shift}
        onLostPointerCapture={() => {
          drag.current = null
        }}
        onDoubleClick={() => magnify(zoom === null ? Math.max(1, fit * 2) : null)}
      >
        {source && (original || combined) && (
          <div
            className="vt-slice"
            style={{ clipPath: combined ? 'inset(0 0 0 ' + split * 100 + '%)' : undefined }}
          >
            <img
              src={source.url}
              alt={t('الصورة الأصلية', 'Original image')}
              draggable={false}
              style={position}
            />
          </div>
        )}
        {result && !original && (
          <div
            className="vt-slice"
            style={{ clipPath: combined ? 'inset(0 ' + (1 - split) * 100 + '% 0 0)' : undefined }}
          >
            <img
              data-testid="svg-preview"
              src={result.url}
              alt={t('ملف SVG الناتج', 'Rendered SVG')}
              draggable={false}
              style={position}
            />
          </div>
        )}
        {combined && (
          <>
            <span className="vt-side vt-left">SVG</span>
            <span className="vt-side vt-right">{t('الأصل', 'Original')}</span>
            <div
              className="vt-divider"
              data-testid="svg-divider"
              role="slider"
              tabIndex={0}
              aria-label={t('فاصل المقارنة', 'Comparison divider')}
              aria-valuemin={3}
              aria-valuemax={97}
              aria-valuenow={Math.round(split * 100)}
              style={{ left: split * 100 + '%' }}
              onKeyDown={(e) => {
                if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) {
                  e.preventDefault()
                  move(
                    e.key === 'Home'
                      ? 0.03
                      : e.key === 'End'
                        ? 0.97
                        : Math.max(0.03, Math.min(0.97, split + (e.key === 'ArrowRight' ? 0.03 : -0.03))),
                  )
                }
              }}
            >
              <ChevronsLeftRight />
            </div>
          </>
        )}
        {!result && (error || view !== 'original') && (
          <div className="vt-progress" dir="auto">
            {error ? (
              <div role="alert">
                <span className="bad">{err(error)}</span>
                <button onClick={retry}>
                  <RotateCcw />
                  {t('إعادة المحاولة', 'Retry')}
                </button>
              </div>
            ) : (
              <div role="status">
                <LoaderCircle className="spin" />
                {exact ? t('تجهيز الملف…', 'Preparing file…') : t('جارٍ رسم المسارات…', 'Tracing paths…')}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="vt-footer">
        <div className="vt-zoom" dir="ltr">
          <button
            aria-label={t('تصغير', 'Zoom out')}
            data-testid="svg-minus"
            onClick={() => magnify(factor / 1.5)}
            disabled={factor <= Math.min(fit, 0.125)}
          >
            <Minus />
          </button>
          <button
            data-testid="svg-actual"
            title={t('الحجم الفعلي', 'Actual size')}
            onClick={() => magnify(1)}
          >
            {percent(factor)}
          </button>
          <button
            aria-label={t('تكبير', 'Zoom in')}
            data-testid="svg-plus"
            onClick={() => magnify(factor * 1.5)}
            disabled={factor >= 8}
          >
            <Plus />
          </button>
          <button
            data-testid="svg-fit"
            title={t('احتواء', 'Fit')}
            aria-pressed={zoom === null}
            aria-label={t('احتواء', 'Fit')}
            onClick={() => magnify(null)}
          >
            <Scan />
          </button>
        </div>
        <small>
          {combined
            ? t('اسحب الفاصل للمقارنة', 'Drag the divider to compare')
            : pannable
              ? t('اسحب لتحريك المعاينة', 'Drag to pan')
              : t('انقر مرتين للتكبير', 'Double-click to zoom')}
        </small>
      </div>
      <div className="vt-info" aria-live="polite" data-testid="svg-stats">
        {result ? (
          <>
            <span>
              <FileImage />
              {bytes(result.size)}
            </span>
            <span>
              <PenTool />
              {exact
                ? t('PNG مضمّنة', 'Embedded PNG')
                : result.paths.toLocaleString() + ' ' + t('مسار', 'paths')}
            </span>
            {!!result.gradients && (
              <span>
                <Aperture />
                {result.gradients} {t('تدرجات', 'gradients')}
              </span>
            )}
            <bdi>
              {result.width} × {result.height}
            </bdi>
          </>
        ) : (
          <span>
            {error
              ? t('تعذّر التحويل', 'Conversion failed')
              : t('تظهر مواصفات الملف بعد التحويل', 'File details appear after conversion')}
          </span>
        )}
      </div>
    </section>
  )
}

export function VectorOptions({
  canvas,
  id,
  settings,
  change,
  ready,
  locked,
}: {
  canvas: RefObject<HTMLCanvasElement | null>
  id: string
  settings: Trace
  change: (v: Trace) => void
  ready: (ok: boolean) => void
  locked: boolean
}) {
  const { t } = useLang()
  const { source, result, error, retry } = useTrace(canvas, id, settings, ready)
  const { mode, colors, detail, curves, texture, gradients, cutoff } = settings
  const exact = mode === 'exact',
    photo = mode === 'realistic',
    ink = mode === 'ink'
  const modes = [
    {
      id: 'realistic',
      icon: Photo,
      name: t('واقعي', 'Photo'),
      desc: t(
        'يحفظ الملمس والضوء في طبقات متجهة. التفاصيل الكثيرة تزيد حجم الملف.',
        'Layered paths retain light and texture. Fine detail increases file size.',
      ),
    },
    {
      id: 'color',
      icon: Shapes,
      name: t('رسوم وشعارات', 'Artwork'),
      desc: t(
        'مساحات لونية قابلة للتعديل. قلّل الألوان لتبسيط الشعار.',
        'Editable colour shapes. Reduce the palette to simplify logos.',
      ),
    },
    {
      id: 'ink',
      icon: PenLine,
      name: t('حبر أسود', 'Black ink'),
      desc: t(
        'مسارات سوداء بخلفية شفافة. ارفع العتبة لإظهار الخطوط الباهتة.',
        'Black paths on transparency. Raise the threshold to reveal faint strokes.',
      ),
    },
    {
      id: 'exact',
      icon: FileImage,
      name: t('تضمين PNG', 'Embed PNG'),
      desc: t(
        'يحفظ الصورة الأصلية داخل SVG بدقة البكسل. لا ينشئ مسارات قابلة للتعديل.',
        'Stores the original pixels inside the SVG. No editable paths are created.',
      ),
    },
  ] as const
  function update(patch: Partial<Trace>) {
    ready(false)
    change({ ...settings, ...patch })
  }
  function toggle(key: 'curves' | 'gradients' | 'texture', name: string, active: boolean) {
    return (
      <button
        className="vt-toggle"
        data-testid={'svg-' + key}
        aria-pressed={active}
        onClick={() => update({ [key]: !active })}
      >
        <i>{active && <Check />}</i>
        {name}
      </button>
    )
  }
  const eligible = !ink && colors >= 16 && detail >= 2
  return (
    <>
      <Proof source={source} result={result} error={error} retry={retry} exact={exact} />
      <fieldset disabled={locked} className="vt-options">
        <div className="vt-heading">
          <strong>{t('أسلوب التحويل', 'Trace style')}</strong>
          <button onClick={() => update(traceDefaults)} data-testid="svg-reset">
            <RotateCcw />
            {t('إعادة الضبط', 'Reset')}
          </button>
        </div>
        <div className="ps-grid vt-modes">
          {modes.map(({ id: key, icon: Icon, name }) => (
            <button
              key={key}
              data-testid={'trace-' + key}
              aria-pressed={key === mode}
              onClick={() => {
                if (key !== mode) update({ mode: key, colors: key === 'realistic' ? 512 : 48 })
              }}
            >
              <Icon />
              {name}
            </button>
          ))}
        </div>
        <p>{modes.find((m) => m.id === mode)?.desc}</p>
        {!exact && (
          <>
            <div className="vt-controls">
              <label>
                {t('مستوى التفاصيل', 'Detail')}
                <select
                  data-testid="svg-detail"
                  value={detail}
                  onChange={(e) => update({ detail: +e.target.value })}
                >
                  {[t('خفيف', 'Compact'), t('متوازن', 'Balanced'), t('دقيق', 'Fine')].map((n, i) => (
                    <option key={i} value={i + 1}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              {ink ? (
                <label>
                  {t('عتبة الحبر', 'Threshold')} · {cutoff}
                  <input
                    data-testid="svg-cutoff"
                    type="range"
                    min="1"
                    max="254"
                    value={cutoff}
                    onChange={(e) => update({ cutoff: +e.target.value })}
                  />
                </label>
              ) : (
                <label>
                  {photo ? t('ألوان التفاصيل', 'Texture colours') : t('عدد الألوان', 'Palette size')}
                  <select
                    data-testid="svg-colors"
                    disabled={photo && !texture}
                    value={colors}
                    onChange={(e) => update({ colors: +e.target.value })}
                  >
                    {(photo
                      ? [8, 16, 32, 64, 96, 128, 256, 512, 1024, 2048]
                      : [2, 4, 8, 16, 24, 32, 48, 64, 96]
                    ).map((v) => (
                      <option value={v} key={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <div className="vt-toggles">
              {toggle('curves', t('تنعيم الحواف', 'Smooth edges'), curves)}
              {eligible && toggle('gradients', t('تدرجات', 'Gradients'), gradients)}
              {photo && toggle('texture', t('ملمس', 'Texture'), texture)}
            </div>
            {!eligible && !ink && (
              <small>
                {t(
                  'تحتاج التدرجات إلى 16 لونًا وتفاصيل متوازنة أو دقيقة.',
                  'Gradients need 16 colours or more and Balanced or Fine detail.',
                )}
              </small>
            )}
            {result && source && (result.width !== source.width || result.height !== source.height) && (
              <small>
                {t('دقة التتبّع', 'Trace resolution')}{' '}
                <bdi>
                  {result.width} × {result.height}
                </bdi>{' '}
                · {t('يُحفظ مقاس اللوحة الأصلي.', 'Original canvas dimensions are preserved.')}
              </small>
            )}
            {result?.limited && (
              <small>
                {t(
                  'احتفظنا بأبرز التفاصيل للحد من حجم الملف.',
                  'The strongest texture details were prioritised to limit file size.',
                )}
              </small>
            )}
            {result?.simplified && !result.limited && (!photo || !texture) && (
              <small>
                {t(
                  'بُسّطت بعض الأشكال لكثرة التفاصيل.',
                  'Some shapes were simplified due to high complexity.',
                )}
              </small>
            )}
          </>
        )}
      </fieldset>
    </>
  )
}

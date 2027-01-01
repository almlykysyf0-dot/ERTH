import { useEffect, useState } from 'react'
import {
  Sparkles,
  Check,
  Download,
  LoaderCircle,
  ZoomIn,
  ZoomOut,
  Layers,
  ExternalLink,
  ArrowLeft,
  BellRing,
} from 'lucide-react'
import { Dialog, api, bytes, err, file, useLang, type Any } from './common'
import {
  defaults,
  layer as createLayer,
  raster,
  resized,
  type Cache,
  type Layer,
  type Scene,
} from './surface'
import { validateScene } from './photoEngine'
import {
  cancelTask,
  dismissTask,
  inspectTask,
  pending,
  submitShot,
  taskLabel,
  type Task,
} from './enhancementTasks'

type Choice = '1' | '2' | '4' | '4k'
type Method = 'esrgan' | 'lanczos' | 'bicubic' | 'bilinear' | 'nearest'
function target(layer: Layer, choice: Choice) {
  const k = choice === '4k' ? 3840 / Math.max(layer.nw, layer.nh) : Number(choice)
  const w = Math.max(1, Math.round(layer.nw * k)),
    h = Math.max(1, Math.round(layer.nh * k))
  return {
    w,
    h,
    k,
    valid:
      k >= 1 &&
      (choice !== '4k' || (k > 1 && k !== 2 && k !== 4)) &&
      w * h <= 16000000 &&
      Math.max(w, h) <= 8192,
  }
}
function useURL(blob?: Blob) {
  const [value, show] = useState('')
  useEffect(() => {
    if (!blob) {
      show('')
      return
    }
    const url = URL.createObjectURL(blob)
    show(url)
    return () => URL.revokeObjectURL(url)
  }, [blob])
  return value
}
function Preview({
  before,
  after,
  dimensions,
  caption,
}: {
  before: string
  after?: string
  dimensions: string
  caption: string
}) {
  const { t } = useLang()
  const [split, slide] = useState(50)
  const [zoom, magnify] = useState(false)
  const [origin, focus] = useState('50% 50%')
  const transform = { transform: zoom ? 'scale(3)' : 'none', transformOrigin: origin }
  return (
    <div className="sr-preview">
      <div
        className="sr-window"
        dir="ltr"
        data-testid="sr-compare"
        onPointerMove={(e) => {
          if (!zoom || e.buttons) return
          const r = e.currentTarget.getBoundingClientRect()
          focus((100 * (e.clientX - r.x)) / r.width + '% ' + (100 * (e.clientY - r.y)) / r.height + '%')
        }}
      >
        {before || after ? (
          <img alt={t('الأصل', 'Before')} src={before || after} style={transform} />
        ) : (
          <LoaderCircle className="spin" />
        )}
        {after && before && (
          <>
            <div className="sr-after" style={{ clipPath: 'inset(0 0 0 ' + split + '%)' }}>
              <img alt={t('النتيجة', 'After')} src={after} style={transform} />
            </div>
            <i style={{ left: split + '%' }} />
            <span>{t('قبل', 'Before')}</span>
            <span>{t('بعد', 'After')}</span>
            <input
              aria-label={t('مقارنة الأصل بالنتيجة', 'Compare before and after')}
              type="range"
              value={split}
              onChange={(e) => slide(Number(e.target.value))}
            />
          </>
        )}
      </div>
      <div className="row spread">
        <bdi dir="ltr">{dimensions}</bdi>
        <button
          className="btn"
          aria-pressed={zoom}
          onClick={() => {
            focus('50% 50%')
            magnify(!zoom)
          }}
        >
          {zoom ? <ZoomOut /> : <ZoomIn />}
          {zoom ? '1×' : '3×'}
        </button>
      </div>
      <small>{caption}</small>
    </div>
  )
}

export function Enhance({
  doc,
  selected,
  images,
  close,
}: {
  doc: Scene
  selected: Layer
  images: Cache
  close: () => void
}) {
  const { t } = useLang()
  const photos = doc.layers.filter((l) => l.kind === 'photo' && !l.hidden).reverse()
  const [uid, pick] = useState(selected.uid)
  const layer = photos.find((l) => l.uid === uid) || photos[0]
  const [method, choose] = useState<Method>('esrgan')
  const ai = method === 'esrgan'
  const [scale, resize] = useState<Choice>(target(layer, '2').valid ? '2' : '1')
  const [amount, adjust] = useState(85)
  const [grow, expand] = useState(doc.w === layer.nw && doc.h === layer.nh)
  const [captured, store] = useState<{ layer: Layer; blob: Blob }>()
  const [error, fail] = useState('')
  const blob = captured?.layer === layer ? captured.blob : undefined
  const original = useURL(blob)
  const size = target(layer, scale)
  const pw = Math.round(doc.w * size.k),
    ph = Math.round(doc.h * size.k)
  const canGrow = size.k > 1 && pw * ph <= 16e6 && Math.max(pw, ph) <= 8192
  useEffect(() => {
    let active = true
    fail('')
    const base = raster(layer, images)
    if (!base) {
      fail(err('invalid'))
      return
    }
    // Capture the displayed layer once, including its filters, cut-out and brush strokes.
    const copy = document.createElement('canvas')
    copy.width = layer.nw
    copy.height = layer.nh
    copy.getContext('2d')!.drawImage(base, 0, 0)
    copy.toBlob((blob) => {
      if (!active) return
      if (blob) store({ layer, blob })
      else fail(err('invalid'))
    }, 'image/png')
    return () => {
      active = false
    }
  }, [layer, images])
  function run() {
    if (!blob || !size.valid) return
    void submitShot(
      { scene: doc, layer, blob, grow: grow && canGrow, width: size.w, height: size.h, factor: size.k },
      method,
      scale,
      amount,
    ).catch((e) => fail(err(e.message)))
    close()
  }
  const methods: Record<Method, string> = {
    esrgan: t('تحسين ذكي للتفاصيل', 'Enhance fine details'),
    lanczos: t('نصوص وشعارات', 'Text and logos'),
    bicubic: t('تكبير بتدرّجات ناعمة', 'Smooth gradients'),
    bilinear: t('تكبير سريع', 'Quick enlargement'),
    nearest: t('رسومات البكسل', 'Pixel art'),
  }
  const sizes = (['1', '2', '4', '4k'] as const).filter((s) => target(layer, s).valid && (ai || s !== '1'))
  const enlarge = target(layer, '2').valid || target(layer, '4k').valid
  return (
    <Dialog title={t('تحسين الدقّة', 'Enhance resolution')} wide onClose={close}>
      <div className="sr-studio">
        <Preview
          before={original}
          dimensions={
            (size.k === 1 ? '' : layer.nw + ' × ' + layer.nh + ' → ') + size.w + ' × ' + size.h + ' px'
          }
          caption={t(
            'هذه هي الصورة التي ستُحسّن، بما فيها الفلاتر والرسم على الطبقة.',
            'This is the image to enhance, including its filters and brush strokes.',
          )}
        />
        <div className="sr-tools">
          {photos.length > 1 && (
            <label>
              {t('الصورة', 'Photo')}
              <select
                value={layer.uid}
                onChange={(e) => {
                  pick(e.target.value)
                  const next = photos.find((l) => l.uid === e.target.value)!
                  resize(target(next, '2').valid ? '2' : '1')
                  choose('esrgan')
                  expand(doc.w === next.nw && doc.h === next.nh)
                }}
              >
                {photos.map((p) => (
                  <option key={p.uid} value={p.uid}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {enlarge ? (
            <label>
              {t('نوع التحسين', 'What to enhance')}
              <select
                data-testid="sr-method"
                value={method}
                onChange={(e) => {
                  choose(e.target.value as Method)
                  if (scale === '1') resize(target(layer, '2').valid ? '2' : '4k')
                }}
              >
                {Object.entries(methods).map(([key, name]) => (
                  <option value={key} key={key}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <strong>{t('تحسين التفاصيل بالحجم الحالي', 'Improve detail at the current size')}</strong>
          )}
          {sizes.length > 1 && (
            <>
              <strong>{t('حجم الصورة', 'Image size')}</strong>
              <div
                className="sr-scales"
                dir="ltr"
                style={{ gridTemplateColumns: 'repeat(' + sizes.length + ',1fr)' }}
              >
                {sizes.map((s) => (
                  <button
                    key={s}
                    data-testid={'sr-' + s}
                    aria-pressed={s === scale}
                    onClick={() => resize(s)}
                  >
                    {s === '4k'
                      ? '4K'
                      : s === '1'
                        ? t('الأصلي', 'Original')
                        : s + '×' + (Math.max(layer.nw, layer.nh) * Number(s) === 3840 ? ' · 4K' : '')}
                  </button>
                ))}
              </div>
            </>
          )}
          {ai && (
            <label>
              <span className="row spread">
                {t('قوة التحسين', 'Strength')}
                <bdi>{amount}%</bdi>
              </span>
              <input
                type="range"
                min="1"
                max="100"
                value={amount}
                onChange={(e) => adjust(+e.target.value)}
              />
            </label>
          )}
          {canGrow && (
            <label className="sr-option">
              <input type="checkbox" checked={grow} onChange={(e) => expand(e.target.checked)} />
              <span>
                {t('تكبير التصميم عند التطبيق', 'Resize design on apply')}{' '}
                <bdi>
                  {pw} × {ph}
                </bdi>
              </span>
            </label>
          )}
          <div className="sr-hint">
            <BellRing />
            <span>
              {t(
                'تابع عملك بعد البدء. سنُشعرك هنا عندما تجهز النسخة ونحفظها في أرشيفك.',
                'Keep working. We’ll notify you here and save the new copy in your archive.',
              )}
            </span>
          </div>
          {error && (
            <p role="alert" className="bad">
              {error}
            </p>
          )}
          <button
            className="btn primary"
            data-testid="sr-run"
            disabled={!original || !blob || !size.valid}
            onClick={run}
          >
            <Sparkles />
            {t('بدء التحسين', 'Start enhancing')}
          </button>
        </div>
      </div>
    </Dialog>
  )
}

type Editor = {
  doc: Scene
  locked: boolean
  apply: (scene: Scene, layer: Layer, version: Any) => void
  retry: () => void
}
export function EnhancementReview({ task, editor }: { task: Task; editor?: Editor }) {
  const { t } = useLang()
  const shot = task.shot
  const before = useURL(shot?.blob)
  const [version, setVersion] = useState<Any>()
  const [problem, fail] = useState('')
  const [attempt, retry] = useState(0)
  const [stopping, stop] = useState(false)
  const done = task.state === 'done' && !!task.result
  const same = !!shot && !!editor && editor.doc === shot.scene
  const result = done ? file(task.asset, task.result) : ''
  useEffect(() => {
    if (!done) return
    let active = true
    api('asset/' + task.asset)
      .then((a) => {
        const v = a.versions.find((v: Any) => v.id === task.result)
        if (!v) throw Error('missing')
        if (active) setVersion(v)
      })
      .catch((e) => {
        if (active) fail(err(e.message))
      })
    return () => {
      active = false
    }
  }, [done, task.asset, task.result, attempt])
  function apply() {
    if (!version || !editor || editor.locked) return
    try {
      const { width, height } = version.report
      const base = editor.doc
      let next: Scene, target: Layer
      if (same && shot) {
        const k = shot.factor
        const page = shot.grow ? resized(base, Math.round(base.w * k), Math.round(base.h * k)) : base
        const item = page.layers.find((l) => l.uid === shot.layer.uid)!
        target = { ...item, nw: width, nh: height, fx: { ...defaults }, marks: [], sourceVersion: version.id }
        next = { ...page, layers: page.layers.map((l) => (l.uid === target.uid ? target : l)) }
      } else {
        const ratio = Math.min(base.w / width, base.h / height) * 0.8
        target = {
          ...createLayer('photo', width, height, t('نسخة محسّنة', 'Enhanced copy')),
          asset: task.asset,
          sourceVersion: version.id,
          x: base.w / 2,
          y: base.h / 2,
          w: width * ratio,
          h: height * ratio,
        }
        next = { ...base, layers: [...base.layers, target] }
      }
      editor.apply(validateScene(next), target, version)
      dismissTask(task.id)
    } catch (e: any) {
      fail(err(e.message))
    }
  }
  function close() {
    inspectTask('')
  }
  const width = version?.report.width || shot?.width,
    height = version?.report.height || shot?.height
  const dimensions = width ? width + ' × ' + height + ' px' : ''
  const canRetry = editor?.doc.layers.some((l) => l.kind === 'photo' && !l.hidden)
  return (
    <Dialog title={taskLabel(task)} wide onClose={close}>
      <div className="sr-studio sr-review">
        {before || done ? (
          <Preview
            before={before || (done ? '/api/job/' + task.id + '/before' : '')}
            after={result}
            dimensions={dimensions}
            caption={
              done
                ? t('اسحب الفاصل لمراجعة التفاصيل قبل اعتمادها.', 'Drag to compare the details.')
                : t('نعمل على الصورة التي أرسلتها وقت البدء.', 'Working on the exact image you submitted.')
            }
          />
        ) : (
          <div className="sr-wait">
            <Sparkles />
            <bdi>{task.name}</bdi>
          </div>
        )}
        <div className="sr-tools">
          <strong dir="auto">{task.name}</strong>
          {pending(task) ? (
            <>
              <div className="sr-progress" role="status">
                <div className="row spread">
                  <span>{taskLabel(task)}</span>
                  <bdi>{task.stage}%</bdi>
                </div>
                <progress max={100} value={task.stage} />
              </div>
              <p>
                {t(
                  'يمكنك إغلاق هذه النافذة ومتابعة العمل. سنُشعرك عند اكتمال التحسين وستبقى تعديلاتك الجديدة منفصلة.',
                  'Close this window and keep editing. Your new edits stay on the canvas and the result stays separate.',
                )}
              </p>
              <button className="btn primary" data-testid="sr-background" onClick={close}>
                <ArrowLeft />
                {t('متابعة العمل', 'Keep working')}
              </button>
              <button
                className="btn"
                data-testid="sr-cancel"
                disabled={stopping || task.stopping}
                onClick={async () => {
                  stop(true)
                  const cancelled = await cancelTask(task)
                  stop(false)
                  if (canRetry && cancelled) editor?.retry()
                }}
              >
                {t('إلغاء التحسين', 'Cancel enhancement')}
              </button>
            </>
          ) : done ? (
            <>
              <p>
                {same
                  ? t(
                      'حفظنا نسخة في أرشيفك. يمكنك تطبيقها هنا والتراجع عنها.',
                      'Saved to your archive. Apply it here and undo at any time.',
                    )
                  : t(
                      'حُفظت النتيجة في الأرشيف كنسخة مستقلة. لم تتغيّر أي طبقة في تصميمك.',
                      'The result is saved separately. No edits were overwritten.',
                    )}
              </p>
              {version && editor && (
                <button
                  data-testid={same ? 'sr-apply' : 'sr-insert'}
                  disabled={editor.locked}
                  className="btn primary"
                  onClick={apply}
                >
                  {same ? <Check /> : <Layers />}
                  {same
                    ? t('تطبيق على الطبقة', 'Apply to layer')
                    : t('إضافة كطبقة جديدة', 'Add as new layer')}
                </button>
              )}
              <a
                href={'#editor/' + task.asset + '/' + task.result}
                target="_blank"
                rel="noopener"
                data-testid="sr-open"
                className={'btn ' + (editor ? '' : 'primary')}
              >
                <ExternalLink />
                {t('فتح النسخة في نافذة جديدة', 'Open copy in a new tab')}
              </a>
              <a
                className="btn"
                href={file(task.asset, task.result, true)}
                download
                data-testid="sr-download"
              >
                <Download />
                {t('تنزيل الصورة', 'Download image')} {version && <bdi>PNG · {bytes(version.size)}</bdi>}
              </a>
            </>
          ) : (
            <p role="alert" className="bad">
              {err(task.error || 'failedSR')}
            </p>
          )}
          {problem && (
            <>
              <p className="bad" role="alert">
                {problem}
              </p>
              {!version && (
                <button
                  className="btn"
                  onClick={() => {
                    fail('')
                    retry((n) => n + 1)
                  }}
                >
                  {t('إعادة المحاولة', 'Retry')}
                </button>
              )}
            </>
          )}
          {!pending(task) && (
            <div className="row spread">
              {canRetry && (
                <button
                  className="textlink"
                  data-testid="sr-again"
                  onClick={() => {
                    dismissTask(task.id)
                    editor?.retry()
                  }}
                >
                  {t('تحسين آخر', 'New enhancement')}
                </button>
              )}
              <button className="textlink" data-testid="sr-finish" onClick={() => dismissTask(task.id)}>
                {t('تم', 'Done')}
              </button>
            </div>
          )}
        </div>
      </div>
    </Dialog>
  )
}
export function stem(name: string) {
  return (
    name
      .replace(/[\\/:*?"<>|\u202a-\u202e\u2066-\u2069]/g, '_')
      .trim()
      .replace(/\.(jpe?g|webp|tiff?|png|bmp|svg|pdf)$/i, '')
      .slice(0, 90)
      .replace(/^[. ]+|[. ]+$/g, '') || 'ERTH'
  )
}

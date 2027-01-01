import { sampleViews } from './sampleviews'
import { useState, useEffect, useRef } from 'react'
import { Sparkles, ArrowLeftRight, ImagePlus, Scan, X, LoaderCircle, Download, Play } from 'lucide-react'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type * as T from 'three'
import { api, ensure, useLang, err, num } from './common'
import type { Relief } from './sculpt'

export type ViewMode = 'stereo' | 'hull' | 'fusion'

export function useViewLabels(stereo: boolean) {
  const { t } = useLang()
  return stereo
    ? [t('اليسرى', 'Left'), t('اليمنى', 'Right')]
    : [t('الأمام', 'Front'), t('اليمين', 'Right'), t('الخلف', 'Back'), t('اليسار', 'Left')]
}

export function HairSetting({
  value,
  change,
  disabled,
}: {
  value: number
  change: (n: number) => void
  disabled: boolean
}) {
  const { t } = useLang()
  return (
    <>
      <label>
        {t('تفاصيل الرأس', 'Head detail')}
        <select
          data-testid="hair-mode"
          disabled={disabled}
          value={Math.sign(value)}
          onChange={(e) => change(+e.target.value === 1 ? 18 : +e.target.value)}
        >
          <option value={0}>{t('تلقائي', 'Auto')}</option>
          <option value={1}>{t('إزالة بياض الشعر الداكن', 'Clean dark hair')}</option>
          <option value={-1}>{t('ألوان الأصل', 'Original colors')}</option>
        </select>
      </label>
      {value > 0 && (
        <label className="sculpt-control">
          <span>
            {t('من أعلى الرأس', 'From top of head')} <bdi>{value}%</bdi>
          </span>
          <input
            data-testid="hair-range"
            disabled={disabled}
            type="range"
            dir="ltr"
            min={2}
            max={40}
            value={value}
            onChange={(e) => change(+e.target.value)}
          />
          <small>
            {t(
              'حدّد ارتفاع الشعر فقط ثم أعد البناء. تجنّب وصول التصحيح إلى العينين.',
              'Cover only the hair, then rebuild. Keep the correction above the eyes.',
            )}
          </small>
        </label>
      )}
    </>
  )
}

export function QualitySetting({
  id,
  value,
  change,
  disabled,
}: {
  id: 'fusion-quality' | 'ai-quality'
  value: string
  change: (value: string) => void
  disabled: boolean
}) {
  const { t } = useLang()
  return (
    <label>
      {t('جودة المجسّم', 'Model quality')}
      <select data-testid={id} value={value} disabled={disabled} onChange={(e) => change(e.target.value)}>
        <option value="fast">{t('سريعة', 'Fast')}</option>
        <option value="balanced">{t('متوازنة', 'Balanced')}</option>
        <option value="fine">{t('تفاصيل أكثر', 'More detail')}</option>
      </select>
    </label>
  )
}

export type Reconstruction = {
  panelled?: boolean
  settings: string
  photo: File
  shape?: T.BufferGeometry
  map?: T.Texture | null
  file?: Blob
  fusion?: boolean
  field?: Relief
  disparity?: number
  coverage?: number
  views: number
  files: File[]
}
export function Angles({
  files,
  mode,
  method,
  result,
  change,
  done,
  busy,
  progress,
  preload,
}: {
  files: File[]
  mode: ViewMode
  method: (m: ViewMode) => void
  result?: Reconstruction
  change: (f: File[]) => void
  done: (r: Reconstruction) => void
  busy: boolean
  progress: (b: boolean) => void
  preload?: () => Promise<File>
}) {
  const { t } = useLang()
  const [hair, setHair] = useState(0)
  const [seat, setSeat] = useState(true)
  const [selectedQuality, setQuality] = useState<string>(),
    [rounding, round] = useState(65),
    [working, wait] = useState(false),
    [error, fail] = useState(''),
    [urls, preview] = useState<string[]>([])
  const stereo = mode === 'stereo',
    fusion = mode === 'fusion'
  const quality = selectedQuality ?? (files.length === 4 ? 'fine' : 'balanced')
  const input = useRef<HTMLInputElement>(null)
  const [slot, at] = useState(-1)
  useEffect(() => {
    const links = files.map((f) => URL.createObjectURL(f))
    preview(links)
    if (!files.length) {
      setQuality(undefined)
      setHair(0)
      setSeat(true)
    }
    fail('')
    return () => links.forEach((link) => URL.revokeObjectURL(link))
  }, [files])
  const current = useRef(files)
  useEffect(() => {
    current.current = files
    return () => {
      current.current = []
    }
  }, [files])
  const labels = useViewLabels(stereo)
  const locked = working || busy
  const settings = stereo ? mode : mode + '-' + (fusion ? quality + '-' + hair + '-' + seat : rounding)
  const changed = result && result.settings !== settings
  function choose(index = -1) {
    at(index)
    if (input.current) input.current.multiple = index < 0
    input.current?.click()
  }
  async function add(picks: File[], index = slot) {
    if (locked || !picks.length) return
    try {
      if (picks.some((f) => !/[.](jpe?g|png|bmp|webp)$/i.test(f.name))) throw Error('format')
      const next = [...files]
      if (!next.length && preload && picks.length < 4) next.push(await preload())
      if (current.current !== files) return
      next.splice(index < 0 ? next.length : index, index < 0 ? 0 : 1, ...picks)
      if (next.length > 4) throw Error('angles')
      change(next)
    } catch (e: any) {
      fail(e.message)
    }
  }
  async function tryExample(chair: boolean) {
    wait(true)
    fail('')
    try {
      const selected = chair
        ? await Promise.all(
            ['01-Front', '02-Right', '03-Back', '04-Left'].map(async (name) => {
              const reply = await fetch('/media/armchair/' + name + '.jpg')
              if (!reply.ok) throw Error('sample')
              return new File([await reply.blob()], name + '.jpg', { type: 'image/jpeg' })
            }),
          )
        : await sampleViews()
      change(selected)
    } catch {
      fail('invalid')
    } finally {
      wait(false)
    }
  }
  async function build() {
    if (locked) return
    wait(true)
    progress(true)
    fail('')
    try {
      await ensure()
      const form = new FormData()
      files.forEach((f) => form.append('files', f))
      form.append('method', mode)
      if (fusion) {
        form.append('quality', quality)
        form.append('hair', String(hair))
        form.append('seating', String(seat))
      }
      form.append('rounding', String(rounding))
      if (!stereo) form.append('textured', 'true')
      const data = await api('photo/depth', 'POST', form, !stereo)
      if (current.current !== files) return
      const base = { photo: files[0], views: files.length, files, fusion, settings }
      if (stereo)
        done({
          ...base,
          disparity: data.disparity,
          coverage: data.coverage,
          field: {
            w: data.w,
            h: data.h,
            aspect: data.aspect,
            grid: Float32Array.from(data.grid, (x: number) => x / 255),
          },
        })
      else {
        const model = await new GLTFLoader().parseAsync(await data.arrayBuffer(), '')
        const mesh = model.scene.children[0] as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>
        if (!mesh?.geometry?.index) throw Error('mask')
        if (!mesh.geometry.hasAttribute('normal')) mesh.geometry.computeVertexNormals()
        const map = mesh.material.map
        if (map) map.anisotropy = 4
        mesh.material.dispose()
        if (current.current === files)
          done({
            ...base,
            shape: mesh.geometry,
            map,
            file: data,
            panelled: mesh.userData.structure === 'upholstery',
          })
        else {
          mesh.geometry.dispose()
          map?.dispose()
        }
      }
    } catch (e: any) {
      if (current.current === files) fail(e.message)
    } finally {
      wait(false)
      progress(false)
    }
  }
  return (
    <section className="angles">
      <input
        hidden
        type="file"
        data-testid="angle-input"
        ref={input}
        multiple={slot < 0}
        accept=".png,.jpeg,.jpg,.bmp,.webp"
        onChange={(e) => {
          add(Array.from(e.target.files || []))
          e.target.value = ''
        }}
      />
      {!files.length ? (
        <>
          <strong>{t('مجسّم من عدة صور', 'Build from multiple photos')}</strong>
          <p>
            {t(
              'صوّر الجسم من الأمام ثم اليمين. أضف الخلف واليسار لإظهار تفاصيل الجهات الأربع.',
              'Start with the front and right. Add the back and left to capture all four sides.',
            )}
          </p>
          <button
            className="btn small"
            disabled={locked}
            data-testid="choose-angles"
            onClick={() => choose()}
          >
            <ImagePlus />
            {preload
              ? t('إضافة زوايا للصورة الحالية', 'Add views to this photo')
              : t('اختيار ٢ إلى ٤ صور', 'Select 2 to 4 photos')}
          </button>
          <button
            type="button"
            className="textlink"
            data-testid="sample-angles"
            disabled={locked}
            onClick={() => tryExample(false)}
          >
            {working ? <LoaderCircle className="spin" /> : <Play />}
            {t('جرّب مثالًا بأربع صور', 'Try a four-photo example')}
          </button>
          <button
            type="button"
            className="textlink"
            disabled={locked}
            data-testid="sample-seat"
            onClick={() => tryExample(true)}
          >
            <Play />
            {t('جرّب الكرسي من أربع زوايا', 'Try a chair from four views')}
          </button>
        </>
      ) : (
        <>
          <div className="row">
            <strong>
              {t('ترتيب الصور', 'Photo order')}{' '}
              <bdi>
                {num(files.length)} / {num(labels.length)}
              </bdi>
            </strong>
            <button className="textlink" disabled={locked} onClick={() => change([])}>
              {t('مسح الكل', 'Clear all')}
            </button>
          </div>
          <p>
            {stereo
              ? t(
                  'صوّر من اليسار، ثم حرّك الكاميرا قليلًا إلى اليمين دون تدويرها. ثبّت الارتفاع والتقريب ومقاس الصورتين.',
                  'Take the left shot, then slide right slightly without turning. Keep the same height, zoom and photo size.',
                )
              : files.length < 2
                ? t('أضف صورة الجانب الأيمن للبدء.', 'Add the right side to start.')
                : t(
                    'ثبّت الارتفاع والمسافة وأدر الجسم ربع دورة كل مرة. في صورة اليمين تتّجه الواجهة نحو يسار الصورة.',
                    'Keep height and distance fixed. Turn a quarter turn per shot. In the right view, the subject faces left.',
                  )}
          </p>
          <div className={'angle-list' + (stereo ? ' stereo-pair' : '')}>
            {files.map((file, i) => (
              <div
                key={i}
                onDrop={(e) => {
                  if (e.dataTransfer.files.length !== 1) return
                  e.preventDefault()
                  e.stopPropagation()
                  add(Array.from(e.dataTransfer.files), i)
                }}
              >
                <button
                  disabled={locked}
                  title={file.name}
                  aria-label={t('استبدال صورة ', 'Replace photo · ') + labels[i]}
                  onClick={() => choose(i)}
                >
                  <img src={urls[i]} alt={file.name} draggable={false} />
                  {labels[i]}
                </button>
                <div>
                  <a
                    href={urls[i]}
                    download={file.name}
                    title={t('تنزيل هذه الزاوية', 'Download view')}
                    aria-label={t('تنزيل صورة ', 'Download photo · ') + labels[i]}
                  >
                    <Download />
                  </a>
                  {i > 0 && (
                    <button
                      disabled={locked}
                      data-testid={'swap-view-' + i}
                      title={t('تبديل مع السابقة', 'Swap with previous')}
                      aria-label={labels[i] + ' ↔ ' + labels[i - 1]}
                      onClick={() => {
                        const f = [...files]
                        ;[f[i - 1], f[i]] = [f[i], f[i - 1]]
                        change(f)
                      }}
                    >
                      <ArrowLeftRight />
                    </button>
                  )}
                  <button
                    disabled={locked}
                    title={t('حذف الزاوية', 'Remove angle')}
                    aria-label={t('حذف صورة ', 'Remove photo · ') + labels[i]}
                    onClick={() => change(files.filter((_, j) => j !== i))}
                  >
                    <X />
                  </button>
                </div>
              </div>
            ))}
            {files.length < labels.length && (
              <button
                disabled={locked}
                title={t('إضافة زاوية', 'Add angle')}
                onClick={() => choose()}
                onDrop={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  add(Array.from(e.dataTransfer.files), -1)
                }}
              >
                <ImagePlus />
                {labels[files.length]}
              </button>
            )}
          </div>
          <div
            className="sculpt-modes angle-modes"
            role="group"
            aria-label={t('طريقة بناء المجسّم', 'Reconstruction method')}
          >
            {(['fusion', 'hull', 'stereo'] as const).map((value, i) =>
              value === 'stereo' && files.length > 2 ? null : (
                <button
                  key={value}
                  disabled={locked}
                  data-testid={value + '-mode'}
                  aria-pressed={mode === value}
                  onClick={() => {
                    method(value)
                    fail('')
                  }}
                >
                  {value === 'fusion' && <Sparkles />}
                  {t(
                    ['دمج ذكي', 'بناء سريع', 'عمق صورتين'][i],
                    ['AI fusion', 'Quick build', 'Stereo depth'][i],
                  )}
                </button>
              ),
            )}
          </div>
          <p>
            {fusion
              ? t(
                  'اختر أوضح صورة للأمام. حافظ على نفس الوضعية وحدود القص في كل الزوايا.',
                  'Use the clearest photo for the front. Keep the pose and framing consistent across views.',
                )
              : stereo
                ? t(
                    'ينتج نقشًا بارزًا من لقطتين متقاربتين للمشهد نفسه.',
                    'Creates a raised panel from two nearby views of the same scene.',
                  )
                : t(
                    'يبني الشكل من حدود الجسم. قلّل الاستدارة للصناديق وزدها للأواني.',
                    'Uses the object outline. Round the edges more for vessels and less for boxes.',
                  )}
          </p>
          {fusion && (
            <div className="neural-options">
              <QualitySetting id="fusion-quality" value={quality} disabled={locked} change={setQuality} />
              <HairSetting value={hair} change={setHair} disabled={locked} />
              {files.length === 4 && hair <= 0 && (
                <label className="row" style={{ gridColumn: '1 / -1' }}>
                  <input
                    type="checkbox"
                    data-testid="fit-seating"
                    checked={seat}
                    disabled={locked}
                    onChange={(e) => setSeat(e.target.checked)}
                  />
                  {t('التعرّف على المقاعد المنجّدة', 'Detect upholstered seating')}
                </label>
              )}
            </div>
          )}
          {mode === 'hull' && (
            <label className="sculpt-control">
              <span>
                {t('استدارة الحواف', 'Round edges')}
                <bdi>{rounding}%</bdi>
              </span>
              <input
                type="range"
                dir="ltr"
                value={rounding}
                onChange={(e) => round(+e.target.value)}
                disabled={locked}
              />
            </label>
          )}
          <button
            className="btn primary"
            disabled={locked || files.length < 2 || (stereo && files.length !== 2)}
            data-testid="build-views"
            onClick={build}
          >
            {working ? <LoaderCircle className="spin" /> : <Scan />}
            {working
              ? t('جارٍ بناء المجسّم…', 'Building model…')
              : changed
                ? t('تطبيق التعديلات', 'Apply changes')
                : stereo
                  ? t('حساب العمق', 'Calculate depth')
                  : result
                    ? t('إعادة بناء المجسّم', 'Rebuild model')
                    : t('بناء المجسّم', 'Build model')}
          </button>
          {changed && !working && (
            <small role="status">
              {t(
                'تظهر النتيجة السابقة حتى تطبّق التعديلات.',
                'The previous result stays visible until you apply changes.',
              )}
            </small>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="bad">
          {err(error)}
        </p>
      )}
    </section>
  )
}
export function DepthInfo({ r }: { r: Reconstruction }) {
  const { t } = useLang()
  const [baseline, base] = useState(''),
    [focal, focus] = useState('')
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!canvas.current || !r.field) return
    const { w, h, grid } = r.field,
      ctx = canvas.current.getContext('2d')!
    const pixels = ctx.createImageData(w, h)
    grid.forEach((k, i) => pixels.data.set([20 + k * 230, 65 + k * 154, 111 - k * 44, 255], 4 * i))
    ctx.putImageData(pixels, 0, 0)
  }, [r])
  return r.field ? (
    <div className="depth-info">
      <strong>{t('خريطة العمق', 'Depth map')}</strong>
      <canvas width={r.field.w} height={r.field.h} ref={canvas} />
      <small>{t('الذهبي أقرب · الأزرق أبعد', 'Gold is nearer · blue is farther')}</small>
      <details>
        <summary>{t('حساب المسافة بكاميرا معايرة', 'Distance with a calibrated camera')}</summary>
        <p>
          {t('مساحة التطابق', 'Matched area')} {r.coverage}% · {t('الإزاحة الوسيطة', 'Median disparity')}{' '}
          <bdi>{r.disparity} px</bdi>
        </p>
        <p>
          {t(
            'للصور المصحّحة هندسيًا فقط. أدخل تباعد الكاميرتين والبعد البؤري بالبكسل عند الدقة الأصلية.',
            'For rectified cameras only. Use baseline and focal length in pixels at original resolution.',
          )}
        </p>
        <label>
          {t('التباعد (مم)', 'Baseline (mm)')}
          <input min={0} type="number" value={baseline} onChange={(e) => base(e.target.value)} />
        </label>
        <label>
          {t('البعد البؤري (بكسل)', 'Focal length (px)')}
          <input min={0} type="number" value={focal} onChange={(e) => focus(e.target.value)} />
        </label>
        {+baseline > 0 && +focal > 0 && (
          <output>
            {t('وسيط المسافة التقديري', 'Estimated median distance')} ≈{' '}
            <bdi>{((+baseline * +focal) / r.disparity! / 1000).toFixed(3)} m</bdi>
          </output>
        )}
      </details>
    </div>
  ) : (
    <div className="depth-info">
      <strong>
        {r.panelled
          ? t('دمج ذكي · مقعد منجّد', 'AI fusion · Upholstered seat')
          : r.fusion
            ? t('دمج ذكي', 'AI fusion')
            : t('بناء سريع', 'Quick build')}{' '}
        · {r.views === 2 ? t('صورتان', '2 photos') : num(r.views) + t(' صور', ' photos')}
      </strong>
      <p>
        {t(
          r.panelled
            ? 'فُصلت الوسادة والظهر والذراعان والأرجل اعتمادًا على صورك. اضغط «الصورة» للمقارنة. عمق المقعد والأجزاء المحجوبة تقديرية.'
            : 'اختر جهة ثم اضغط «الصورة» لمقارنتها بلقطتك. الأجزاء غير المصوّرة تقديرية.',
          r.panelled
            ? 'The cushion, back, arms and legs were fitted separately. Select Photo to compare. Seat depth and hidden areas are estimates.'
            : 'Choose a side, then select Photo to compare it with your shot. Unseen areas are estimated.',
        )}
      </p>
    </div>
  )
}

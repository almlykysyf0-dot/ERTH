import { useEffect, useRef, useState } from 'react'
import { Download, FileImage, Film, LoaderCircle, Orbit, Sparkles, X } from 'lucide-react'
import { Dialog, api, bytes, ensure, err, notify, saveBlob, useLang } from '../common'
import { blob, canvas, clamp, restore, type Scene } from './project'

type Props = {
  scene: Scene
  actor: number
  w: number
  h: number
  time: number
  draw: (ctx: CanvasRenderingContext2D, time: number) => void
  close: () => void
}
const images = ['png', 'jpg', 'webp']
const movies = ['mp4', 'webm', 'gif', 'mov']
const motion = ['json', 'bvh', 'glb', 'gltf']
const maxBatch = 175_000_000
const outputSize = (w: number, h: number, target: string, even: boolean) => {
  const short = Number(target)
  const scale =
    target === 'original'
      ? 1
      : Math.min(short / Math.min(w, h), Math.round((short * 16) / 9) / Math.max(w, h))
  const dim = (size: number) =>
    even ? Math.max(8, Math.round((size * scale) / 2) * 2) : Math.max(1, Math.round(size * scale))
  return [dim(w), dim(h)]
}
const getContext = (c: HTMLCanvasElement) => {
  const ctx = c.getContext('2d')
  if (!ctx) throw Error('limit')
  return ctx
}
function flatten(c: CanvasRenderingContext2D, color: string) {
  c.save()
  c.resetTransform()
  c.globalCompositeOperation = 'destination-over'
  c.fillStyle = color
  c.fillRect(0, 0, c.canvas.width, c.canvas.height)
  c.restore()
}
const timestamp = (value: number) => Number(value.toFixed(3))
export default function Delivery({ scene, actor, w, h, time, draw, close }: Props) {
  const { t } = useLang()
  const [fmt, format] = useState('png'),
    [size, resize] = useState('original')
  const [fps, rate] = useState(scene.fps),
    [kbps, bitrate] = useState(5500)
  const [from, trimFrom] = useState(0),
    [to, trimTo] = useState(scene.duration)
  const [detail, enhance] = useState(false),
    [quality, compress] = useState(94)
  const [matte, fill] = useState('#ffffff')
  const [name, rename] = useState('ERTH-motion')
  const [progress, report] = useState<number | null>(null),
    [problem, fail] = useState('')
  const ref = useRef<HTMLCanvasElement>(null),
    job = useRef<AbortController | null>(null)
  const image = images.includes(fmt),
    movie = movies.includes(fmt),
    rig = motion.includes(fmt)
  const [width, height] = outputSize(w, h, size, movie)
  const total = width * height
  const duration = to - from
  const frames = Math.max(1, Math.ceil(duration * fps - 1e-8))
  const estimate = duration * kbps * 125
  const rawBudget = total * frames
  const allowDetail = image && total <= 4_200_000 && Math.min(width, height) >= 8
  const opaque = movie || fmt === 'jpg'
  const busy = progress !== null
  const frameTime = movie ? from : time
  const canExport = !!scene.actors[actor]?.keys.length
  const invalid =
    movie &&
    (!Number.isInteger(fps) ||
      fps < 1 ||
      fps > 60 ||
      !Number.isInteger(kbps) ||
      kbps < 200 ||
      kbps > 40000 ||
      !Number.isFinite(duration) ||
      duration <= 0 ||
      from < 0 ||
      to > scene.duration + 1e-7)
  const over =
    movie &&
    !invalid &&
    (frames > 1800 || rawBudget > 750_000_000 || total > 9_000_000 || Math.max(width, height) > 4096)
  const trimLimit = Math.min(1800, Math.floor(750_000_000 / total)) / Math.max(1, fps)
  const disabled = busy || invalid || over || (rig && !canExport)
  function paint(ctx: CanvasRenderingContext2D, at: number) {
    ctx.save()
    try {
      ctx.resetTransform()
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
      draw(ctx, at)
    } finally {
      ctx.restore()
    }
    if (opaque) flatten(ctx, matte)
  }
  useEffect(() => {
    if (!ref.current || busy || !Number.isFinite(frameTime)) return
    try {
      const scale = Math.min(1, 680 / Math.max(width, height))
      const preview = ref.current
      preview.width = Math.max(1, Math.round(width * scale))
      preview.height = Math.max(1, Math.round(height * scale))
      paint(getContext(preview), clamp(frameTime, 0, scene.duration))
    } catch {
      fail(t('تعذّرت معاينة اللقطة.', 'Could not preview the frame.'))
    }
  }, [width, height, draw, frameTime, opaque, matte, busy])
  useEffect(() => () => job.current?.abort(), [])
  function dismiss() {
    job.current?.abort()
    close()
  }
  function change(next: string) {
    if (movies.includes(next) && !movie) resize('720')
    if (images.includes(next) && !image) resize('original')
    format(next)
    fail('')
  }
  async function deliver() {
    if (disabled || job.current) return
    const token = new AbortController()
    job.current = token
    const signal = token.signal
    fail('')
    report(0)
    let frame: HTMLCanvasElement | undefined
    try {
      let result: Blob
      if (rig) {
        const keys = scene.actors[actor].keys
        if (fmt === 'json') result = new Blob([JSON.stringify(keys)], { type: 'application/json' })
        else {
          const { exportMotion } = await import('./motionExport')
          signal.throwIfAborted()
          result = await exportMotion(keys, fmt as 'glb' | 'gltf' | 'bvh', scene.fps)
        }
      } else {
        frame = canvas(width, height)
        const ctx = getContext(frame)
        if (image) {
          paint(ctx, time)
          if (detail && allowDetail) {
            report(0.35)
            const restored = await restore(frame, 'detail', signal)
            signal.throwIfAborted()
            const processed = await createImageBitmap(restored)
            try {
              ctx.clearRect(0, 0, width, height)
              ctx.drawImage(processed, 0, 0, width, height)
            } finally {
              processed.close()
            }
          }
          const mime = fmt === 'jpg' ? 'image/jpeg' : 'image/' + fmt
          result = await blob(frame, mime, quality / 100)
          if (result.type !== mime) throw Error('format')
        } else {
          await ensure()
          const parts: BlobPart[] = []
          let used = 0
          for (let i = 0; i < frames; i++) {
            signal.throwIfAborted()
            paint(ctx, Math.min(to, from + i / fps))
            const jpeg = await blob(frame, 'image/jpeg', 0.93)
            signal.throwIfAborted()
            used += jpeg.size + 4
            if (used > maxBatch) throw Error('batch')
            const prefix = new ArrayBuffer(4)
            new DataView(prefix).setUint32(0, jpeg.size, true)
            parts.push(prefix, jpeg)
            report((i + 1) / frames)
          }
          const form = new FormData()
          form.set('file', new Blob(parts, { type: 'application/octet-stream' }), 'frames.bin')
          parts.length = 0
          form.set('fps', String(fps))
          form.set('rate', String(kbps))
          form.set('fmt', fmt)
          result = await api('photo/motion-render', 'POST', form, true, signal)
        }
      }
      signal.throwIfAborted()
      if (!result.size) throw Error('invalid')
      const filename =
        name
          .replace(/[<>:"/\\|?*]/g, '')
          .trim()
          .replace(/[. ]+$/, '') || 'ERTH-motion'
      saveBlob(result, filename + '.' + fmt)
      notify(t('بدأ تنزيل الملف', 'Download started') + ' · ' + bytes(result.size))
      close()
    } catch (e) {
      if (!signal.aborted) {
        const code = e instanceof Error ? e.message : 'invalid'
        fail(
          movie && ['limit', 'batch'].includes(code)
            ? t(
                'تجاوز حجم اللقطات الحدّ المحلي. اختصر المقطع أو قلّل الدقة أو عدد الإطارات.',
                'Frame data is too large. Shorten the clip, lower resolution or reduce FPS.',
              )
            : err(code, t),
        )
      }
    } finally {
      if (frame) frame.width = frame.height = 1
      job.current = null
      report(null)
    }
  }
  const Icon = image ? FileImage : movie ? Film : Orbit
  return (
    <Dialog wide title={t('تصدير الحركة', 'Export motion')} onClose={dismiss}>
      <div className="motion-delivery">
        <div className="motion-proof">
          <div>
            <canvas ref={ref} aria-label={t('معاينة اللقطة', 'Frame preview')} />
          </div>
          <div className="row spread">
            <span>
              {rig
                ? t('الشخصية المختارة', 'Selected character') + ' ' + (actor + 1)
                : movie
                  ? t('بداية المقطع', 'First frame')
                  : t('اللقطة الحالية', 'Current frame')}
            </span>
            <bdi>
              {rig
                ? scene.actors[actor]?.keys.length + ' ' + t('لقطة مفتاحية', 'keys')
                : timestamp(frameTime) + ' s'}
            </bdi>
          </div>
          <small>
            {rig
              ? t(
                  'يحتوي الملف على حركة هيكل الشخصية المختارة فقط. استخدم صيغة فيديو للاحتفاظ بالصورة والمؤثرات.',
                  'The file contains motion for the selected skeleton only. To keep the image and effects choose a video.',
                )
              : opaque
                ? t(
                    'تُملأ المناطق الشفافة بلون التصدير. لا يتغيّر المشروع.',
                    'Transparent areas are filled with the export color. The project stays unchanged.',
                  )
                : t(
                    'يحافظ الملف على المناطق الشفافة. لإزالة الخلفية اختر «شفافة» في الاستوديو.',
                    'Transparency is preserved. To remove the background choose Transparent in the studio.',
                  )}
          </small>
        </div>
        <div className="motion-send">
          <fieldset disabled={busy}>
            <label>
              {t('اسم الملف', 'File name')}
              <input value={name} dir="auto" maxLength={72} onChange={(e) => rename(e.target.value)} />
            </label>
            <label>
              {t('نوع الملف', 'Format')}
              <select data-testid="motion-format" value={fmt} onChange={(e) => change(e.target.value)}>
                {[images, movies, motion].map((list, i) => (
                  <optgroup
                    key={i}
                    label={
                      [
                        t('صورة', 'Still'),
                        t('فيديو وحركة', 'Animation'),
                        t('حركة الهيكل', 'Skeleton motion'),
                      ][i]
                    }
                  >
                    {list.map((f) => (
                      <option key={f} value={f}>
                        {f.toUpperCase()} ·{' '}
                        {i === 0
                          ? t('صورة', 'Still')
                          : i === 1
                            ? t('حركة', 'Animation')
                            : t('هيكل', 'Skeleton')}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            {!rig && (
              <label>
                {t('المقاس', 'Resolution')}
                <select data-testid="motion-size" value={size} onChange={(e) => resize(e.target.value)}>
                  <option value="original">{t('مقاس اللوحة', 'Canvas size')}</option>
                  {[720, 1080, 1440, 2160].map((v) => (
                    <option key={v} value={v}>
                      {v === 2160 ? '4K' : v + 'p'}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {opaque && (
              <label>
                {t('لون التصدير', 'Matte color')}
                <input type="color" value={matte} onChange={(e) => fill(e.target.value)} />
              </label>
            )}
            {movie && (
              <>
                <label>
                  {t('البداية بالثواني', 'Start (s)')}
                  <input
                    type="number"
                    min={0}
                    max={scene.duration}
                    step=".01"
                    value={from}
                    onChange={(e) => trimFrom(Number(e.target.value))}
                  />
                </label>
                <label>
                  {t('النهاية بالثواني', 'End (s)')}
                  <input
                    type="number"
                    min={0}
                    max={scene.duration}
                    step=".01"
                    value={to}
                    onChange={(e) => trimTo(Number(e.target.value))}
                  />
                </label>
                <label>
                  {t('إطارات في الثانية', 'Frames per second')}
                  <input
                    type="number"
                    data-testid="motion-fps"
                    min={1}
                    max={60}
                    value={fps}
                    onChange={(e) => rate(Number(e.target.value))}
                  />
                </label>
                {fmt !== 'gif' && (
                  <label>
                    {t('معدّل البت', 'Bit rate')} <bdi>kb/s</bdi>
                    <input
                      type="number"
                      data-testid="motion-bitrate"
                      min={200}
                      max={40000}
                      value={kbps}
                      onChange={(e) => bitrate(Number(e.target.value))}
                    />
                  </label>
                )}
              </>
            )}
            {image && fmt !== 'png' && (
              <label className="md-full">
                {t('جودة الصورة', 'Quality')} <bdi>{quality}%</bdi>
                <input
                  type="range"
                  min={10}
                  max={100}
                  value={quality}
                  onChange={(e) => compress(Number(e.target.value))}
                />
              </label>
            )}
            {image && (
              <div className="md-full">
                <label className="md-detail">
                  <input
                    data-testid="motion-refine"
                    type="checkbox"
                    checked={detail && allowDetail}
                    disabled={!allowDetail}
                    onChange={(e) => enhance(e.target.checked)}
                  />
                  <Sparkles size={16} />
                  {t('تحسين التفاصيل محليًا', 'Enhance details locally')}
                </label>
                <small>
                  {allowDetail
                    ? t(
                        'يُحسّن التفاصيل دون تغيير المقاس. قد تتغيّر الملامح الدقيقة.',
                        'Refines details at the selected size. Fine features may change.',
                      )
                    : t('يتاح التحسين حتى ٤٫٢ مليون بكسل.', 'Enhancement supports up to 4.2 megapixels.')}
                </small>
              </div>
            )}
          </fieldset>
          <div className="motion-estimate">
            <Icon size={18} />
            <div>
              <bdi>
                {fmt.toUpperCase()}
                {!rig && ' · ' + width + ' × ' + height + ' px'}
              </bdi>
              {movie && !invalid && (
                <small>
                  {frames + ' ' + t('إطارًا', 'frames')}
                  {fmt !== 'gif' && ' · ' + t('حوالي ', 'About ') + bytes(estimate)}
                </small>
              )}
              {!rig && !movie && (
                <small>{t('ذاكرة اللقطة', 'Frame buffer') + ' · ' + bytes(total * 4)}</small>
              )}
              {!rig && width > w && (
                <small>
                  {t(
                    'المقاس أكبر من اللوحة. تبقى التفاصيل مرتبطة بجودة المصدر.',
                    'Larger than the canvas. Detail depends on the source.',
                  )}
                </small>
              )}
            </div>
          </div>
          {invalid && (
            <p role="alert">
              {t(
                'اختر فترة صالحة، و١ إلى ٦٠ إطارًا في الثانية، ومعدّل بت بين ٢٠٠ و٤٠٠٠٠.',
                'Choose a valid time range, 1–60 FPS, and 200–40000 kb/s.',
              )}
            </p>
          )}
          {over && (
            <p role="alert">
              {t('اختصر المقطع إلى ', 'Shorten to ')}
              <bdi>{Math.floor(trimLimit * 100) / 100} s</bdi>
              {t(' أو قلّل الدقّة أو عدد الإطارات.', ' or reduce resolution or FPS.')}
            </p>
          )}
          {problem && <p role="alert">{problem}</p>}
          {busy && (
            <div className="motion-progress" role="status">
              <span>
                {movie
                  ? progress === 1
                    ? t('جارٍ ترميز الفيديو محليًا…', 'Encoding locally…')
                    : t('تحضير اللقطات', 'Rendering frames') +
                      ' · ' +
                      Math.round(progress * frames) +
                      ' / ' +
                      frames
                  : detail && allowDetail
                    ? t('جارٍ تحسين التفاصيل…', 'Enhancing details…')
                    : t('تجهيز الملف…', 'Preparing file…')}
              </span>
              <progress max={1} value={movie && progress < 1 ? progress : undefined} />
            </div>
          )}
          <div className="motion-actions">
            <button
              data-testid="motion-cancel"
              className="btn"
              onClick={busy ? () => job.current?.abort() : dismiss}
            >
              {busy && <X />}
              {t('إلغاء', 'Cancel')}
            </button>
            <button
              data-testid="motion-download"
              className="btn primary"
              disabled={disabled}
              onClick={deliver}
            >
              {busy ? <LoaderCircle className="spin" /> : <Download />}
              {t('تنزيل', 'Download')} <bdi>{fmt.toUpperCase()}</bdi>
            </button>
          </div>
        </div>
      </div>
    </Dialog>
  )
}

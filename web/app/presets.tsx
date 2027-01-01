import React, { useEffect, useRef, useState } from 'react'
import {
  Check,
  ImagePlus,
  Plus,
  Save,
  Trash2,
  Pencil,
  LoaderCircle,
  RotateCcw,
  FolderOpen,
  Archive,
  Palette,
} from 'lucide-react'
import {
  api,
  Dialog,
  err,
  showError,
  refresh,
  notify,
  file,
  useData,
  useLang,
  type Media,
  type Any,
  type T,
} from './common'
import {
  defaults,
  paint,
  photoPath,
  sourceKey,
  keyFor,
  plain,
  stroke,
  type Layer,
  type Scene,
  type Cache,
} from './surface'
import { fontEntries, fontLabel, family, storeFont, userFonts, available, type CustomFont } from './typefaces'
import { validateSize } from './photoEngine'

export function FontPicker({ l, t, change }: { l: Layer; t: T; change: (p: Partial<Layer>) => void }) {
  const [local, list] = useState<CustomFont[]>([]),
    [busy, wait] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    userFonts()
      .then(list)
      .catch(() => {})
  }, [])
  async function choose(file?: File) {
    if (!file) return
    wait(true)
    try {
      const id = await storeFont(file)
      list((v) => [id, ...v.filter((k) => k !== id)])
      notify(t('أُضيف الخط. اضغط معاينته لاستخدامه.', 'Font added. Select its preview to apply.'))
    } catch (e: any) {
      showError(Error(e.message === 'limit' ? 'limit' : 'format'))
    } finally {
      wait(false)
    }
  }
  return (
    <div className="type-options">
      <h4>{t('اختر الخط', 'Choose typeface')}</h4>
      <input
        type="file"
        ref={input}
        hidden
        data-testid="font-file"
        accept=".woff2,.woff,.ttf,.otf"
        onChange={(e) => {
          choose(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <button type="button" className="btn small" disabled={busy} onClick={() => input.current?.click()}>
        <Plus />
        {t('إضافة خط من جهازي', 'Add local font')}
      </button>
      <p>
        {t(
          'يُحفظ الخط في هذا المتصفح. اختر ملفًا حتى 10 م.ب. ثم اضغط المعاينة.',
          'Saved in this browser. Pick a file up to 10 MB, then select its preview.',
        )}{' '}
        <bdi>TTF · OTF · WOFF · WOFF2</bdi>
      </p>
      {l.font && !available(l.font) && (
        <p className="bad">
          {t(
            'الخط غير متوفر على هذا الجهاز. أضفه مجددًا أو اختر خطًا بديلًا.',
            'Font missing on this device. Reimport or choose an alternative.',
          )}
        </p>
      )}
      <div className="type-grid">
        {[...local, ...fontEntries].map((key) => {
          const active = (l.font || 'plex') === key
          const latin = ['montserrat', 'playfair'].includes(key)
          const sample = latin && !/[A-Za-z]/.test(l.text) ? 'Erth' : l.text.trim() || t('إرث', 'Erth')
          return (
            <button
              key={key}
              data-testid={'font-' + key}
              aria-pressed={active}
              onClick={() => change({ font: key })}
            >
              <span
                dir="auto"
                style={{ fontFamily: family(key), fontWeight: key === 'lalezar' ? 400 : l.weight }}
              >
                {sample}
              </span>
              <small>
                {fontLabel(key, t)} {active && <Check />}
              </small>
            </button>
          )
        })}
      </div>
    </div>
  )
}
type Saved = { id: string; kind: 'backdrop' | 'filter'; name: string; details: Any; items: string[] }
type Modal = Saved & { newItem?: boolean }
const blank = (kind: Saved['kind']): Modal => ({
  id: '',
  kind,
  name: '',
  details: {},
  items: [],
  newItem: true,
})
function managerLabel(t: T, name: string, action: 'delete' | 'rename') {
  return (action === 'delete' ? t('حذف', 'Delete') : t('إعادة تسمية', 'Rename')) + ' ' + name
}
function Manage({ row, open }: { row: Saved; open: (r: Modal) => void }) {
  const { t } = useLang()
  return (
    <div className="preset-edit">
      <button title={managerLabel(t, row.name, 'rename')} onClick={() => open(row)}>
        <Pencil />
      </button>
      <button
        title={managerLabel(t, row.name, 'delete')}
        onClick={async () => {
          if (
            !confirm(
              t(
                'حذف هذا الخيار من المكتبة؟ ستبقى الصور الأصلية محفوظة.',
                'Remove this preset? Source photos will be kept.',
              ),
            )
          )
            return
          try {
            await api('records/' + row.id, 'DELETE')
            refresh()
          } catch (e) {
            showError(e)
          }
        }}
      >
        <Trash2 />
      </button>
    </div>
  )
}
function SavePreset({
  item,
  close,
  done,
  doc,
}: {
  item: Modal
  close: () => void
  done: (v: Saved, cut: boolean) => void
  doc: Scene
}) {
  const { t } = useLang(),
    photo = item.kind === 'backdrop',
    fresh = !!item.newItem
  const [name, setName] = useState(item.name),
    [working, wait] = useState(false),
    [error, fail] = useState('')
  const [mode, tab] = useState<'file' | 'color' | 'archive'>('file')
  const [selected, select] = useState<Media>(),
    [blob, setFile] = useState<File>(),
    [color, setColor] = useState(doc.color)
  const [preview, setPreview] = useState(''),
    [cut, auto] = useState(doc.back === 'none' && doc.layers.length === 1)
  const { data, error: archiveError } = useData('library?kind=image&limit=150', mode === 'archive')
  useEffect(() => {
    if (!blob) {
      setPreview('')
      return
    }
    const url = URL.createObjectURL(blob)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [blob])
  function choose(filename: string) {
    if (!name.trim()) setName(filename.replace(/\.[^.]+$/, '').slice(0, 48))
  }
  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim() || working) return
    wait(true)
    fail('')
    try {
      let { details, items } = item
      if (photo && fresh) {
        if (mode === 'color') {
          items = []
          details = { color }
        } else {
          let source = selected
          if (mode === 'file') {
            if (!blob) throw Error('invalid')
            const body = new FormData()
            body.append('file', blob)
            source = await api('upload?hint=image', 'POST', body)
          }
          if (!source) throw Error('invalid')
          validateSize(source.info.width, source.info.height)
          items = [source.id]
          details = {}
        }
      }
      const value = await api(fresh ? 'records' : 'records/' + item.id, fresh ? 'POST' : 'PUT', {
        kind: item.kind,
        name: name.trim(),
        details,
        items,
      })
      refresh()
      done(value, photo && fresh && cut)
      close()
      notify(t('حُفظ في مكتبتك', 'Saved to your library'))
    } catch (e: any) {
      fail(e.message)
    } finally {
      wait(false)
    }
  }
  const disabled = fresh && photo && ((mode === 'file' && !blob) || (mode === 'archive' && !selected))
  return (
    <Dialog
      title={
        !fresh
          ? t('إعادة تسمية', 'Rename')
          : photo
            ? t('إضافة خلفية', 'Add backdrop')
            : t('حفظ فلتر جديد', 'Save a filter')
      }
      onClose={() => !working && close()}
    >
      <form className="shelf-form" onSubmit={save}>
        {!photo && fresh && (
          <p>
            {t(
              'احفظ الفلتر وإعدادات البكسل والتنعيم والحدّة لاستخدامها على أي صورة.',
              'Reuse this look, pixel adjustments, smoothing and sharpening on another photo.',
            )}
          </p>
        )}
        {photo && fresh && (
          <>
            <div className="ps-grid shelf-tabs">
              <button type="button" onClick={() => tab('file')} aria-pressed={mode === 'file'}>
                <FolderOpen />
                {t('رفع', 'Upload')}
              </button>
              <button type="button" onClick={() => tab('archive')} aria-pressed={mode === 'archive'}>
                <Archive />
                {t('أرشيفي', 'Archive')}
              </button>
              <button type="button" onClick={() => tab('color')} aria-pressed={mode === 'color'}>
                <Palette />
                {t('لون', 'Color')}
              </button>
            </div>
            {mode === 'file' && (
              <label className="shelf-drop">
                {preview && !blob?.name.match(/\.tiff?$/i) ? <img src={preview} alt="" /> : <ImagePlus />}
                <span>{blob?.name || t('اختر صورة من جهازك', 'Select a photo')}</span>
                <input
                  data-testid="back-file"
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,.bmp,.tif,.tiff"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) {
                      setFile(f)
                      choose(f.name)
                    }
                  }}
                />
              </label>
            )}
            {mode === 'archive' && (
              <div className="ps-grid ps-backs shelf-archive">
                {archiveError && <span>{err(archiveError)}</span>}
                {data?.items.map((a: Media) => (
                  <button
                    type="button"
                    key={a.id}
                    aria-pressed={selected?.id === a.id}
                    onClick={() => {
                      select(a)
                      choose(a.name)
                    }}
                  >
                    <img loading="lazy" src={file(a.id) + '&thumb=1'} alt="" />
                    <span>{a.name}</span>
                  </button>
                ))}
              </div>
            )}
            {mode === 'color' && (
              <input
                aria-label={t('لون مخصص', 'Custom color')}
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
              />
            )}
            <label>
              <input type="checkbox" checked={cut} onChange={(e) => auto(e.target.checked)} />
              {t('عزل العنصر تلقائيًا عند التطبيق', 'Cut out the subject on apply')}
            </label>
          </>
        )}
        <label>
          {photo ? t('اسم الخلفية', 'Backdrop name') : t('اسم الفلتر', 'Filter name')}
          <input
            data-testid="preset-name"
            type="text"
            dir="auto"
            required
            maxLength={48}
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
        </label>
        {error && (
          <span role="alert" className="bad">
            {err(error)}
          </span>
        )}
        <button
          className="btn primary"
          data-testid="save-preset"
          disabled={working || !name.trim() || disabled}
        >
          {working ? <LoaderCircle className="spin" /> : <Save />}
          {photo && fresh ? t('حفظ وتطبيق', 'Save and apply') : t('حفظ', 'Save')}
        </button>
      </form>
    </Dialog>
  )
}
export function UserBackgrounds({ doc, l, commit }: { doc: Scene; l: Layer; commit: (v: Scene) => void }) {
  const { t } = useLang(),
    { data } = useData('records')
  const [modal, open] = useState<Modal | null>(null)
  const rows: Saved[] =
    data?.filter((v: Saved) => v.kind === 'backdrop' && (v.items[0] || v.details.color)) || []
  function apply(item: Saved, cut = doc.back === 'none' && doc.layers.length === 1) {
    const back = item.items[0] ? 'asset:' + item.items[0] : 'color'
    commit({
      ...doc,
      back,
      color: item.details.color || doc.color,
      frame: undefined,
      layers: doc.layers.map((o) =>
        o === l && cut && o.kind === 'photo' && o.fx.cut === 'off'
          ? { ...o, fx: { ...o.fx, cut: 'auto' } }
          : o,
      ),
    })
  }
  return (
    <>
      <button
        className="btn small add-preset"
        data-testid="add-backdrop"
        onClick={() => open(blank('backdrop'))}
      >
        <ImagePlus />
        {t('إضافة خلفية وتسميتها', 'Add a named backdrop')}
      </button>
      {rows.length > 0 && (
        <div className="saved-presets">
          <h4>{t('خلفياتي', 'My backgrounds')}</h4>
          <div className="ps-grid ps-backs">
            {rows.map((row) => (
              <div key={row.id} className="preset-item">
                <button
                  className="user-back"
                  title={row.name}
                  aria-pressed={
                    row.items[0]
                      ? doc.back === 'asset:' + row.items[0]
                      : doc.back === 'color' && doc.color === row.details.color
                  }
                  onClick={() => apply(row)}
                >
                  {row.items[0] ? (
                    <img loading="lazy" src={file(row.items[0]) + '&thumb=1'} alt="" />
                  ) : (
                    <div className="back-color" style={{ background: row.details.color }} />
                  )}
                  <span>{row.name}</span>
                </button>
                <Manage row={row} open={open} />
              </div>
            ))}
          </div>
        </div>
      )}
      {modal && (
        <SavePreset
          doc={doc}
          item={modal}
          close={() => open(null)}
          done={(item, cut) => {
            if (modal.newItem) apply(item, cut)
          }}
        />
      )}
    </>
  )
}

export const restorations = (t: T) => ({
  none: t('دون ترميم', 'Untreated'),
  classic: t('ترميم متوازن', 'Balanced'),
  faded: t('إحياء الألوان', 'Revive color'),
  dim: t('رفع الإضاءة', 'Low light'),
  detail: t('وضوح التفاصيل', 'Details'),
  dust: t('تقليل الخدوش', 'Scratches'),
  silk: t('تقليل التشويش', 'Denoise'),
  paper: t('وثيقة قديمة', 'Old paper'),
})
export const looks = (t: T) => ({
  none: t('بلا تأثير', 'Original'),
  studio: t('استوديو', 'Studio'),
  amber: t('كهرمان', 'Amber'),
  polar: t('جليد', 'Polar'),
  sunrise: t('شروق', 'Sunrise'),
  velvet: t('مخمل', 'Velvet'),
  matte: t('مطفي', 'Matte'),
  chrome: t('فضّي', 'Chrome'),
  gray: t('رمادي', 'Grayscale'),
  sepia: t('عتيق', 'Sepia'),
  negative: t('سالب', 'Negative'),
  balance: t('توازن الأبيض', 'Balance'),
  edges: t('تحديد الحواف', 'Edges'),
  binary: t('عتبة ثابتة', 'Binary'),
  clahe: 'CLAHE',
  equalize: t('تباين', 'Equalize'),
  otsu: 'Otsu',
  threshold: t('عتبة تكيفية', 'Adaptive'),
})
const recoverText = (t: T): Record<string, string> => ({
  none: t(
    'اختر معاينة لتجربة الترميم على الطبقة المحدّدة.',
    'Choose a preview to try a restoration on this layer.',
  ),
  classic: t(
    'تنعيم يحافظ على الحواف مع تباين موضعي وتحديد خفيف.',
    'Bilateral smoothing, local contrast and light sharpening.',
  ),
  faded: t(
    'توازن الأبيض وتحسين التباين والتشبّع للألوان الباهتة.',
    'Balance white, lift local contrast and recover saturation.',
  ),
  dim: t('تفتيح الظلال بضبط جاما وتحسين التباين.', 'Lift shadows with gamma and local contrast.'),
  dust: t(
    'تعبئة الخطوط الساطعة الدقيقة من الجوار. راجع الملامح قبل الحفظ.',
    'Inpaint thin bright marks. Inspect fine detail before saving.',
  ),
  silk: t('مرشح وسيط مع تنعيم ثنائي لتقليل التحبّب.', 'Median and bilateral smoothing for grain.'),
  detail: t('تقليل الضوضاء مع تقوية الحواف الدقيقة.', 'Reduce noise and sharpen fine edges.'),
  paper: t(
    'تسوية تفاوت إضاءة الورق والتحويل للرمادي.',
    'Correct uneven page lighting and convert to grayscale.',
  ),
})
type Tile = { key: string; name: string; values: Any; record?: Saved; active: boolean }
type PanelProps = {
  l: Layer
  doc: Scene
  images: Cache
  busy: boolean
  adjust: (v: Any, group?: string) => void
}
function Tiles({
  tiles,
  l,
  doc,
  images,
  busy,
  adjust,
  open,
  recover,
}: PanelProps & { tiles: Tile[]; open: (s: Modal) => void; recover: boolean }) {
  const { t } = useLang()
  const ref = useRef<HTMLDivElement>(null)
  const [status, report] = useState(''),
    [retry, count] = useState(0)
  const [sprite, setSprite] = useState<{ img: HTMLImageElement; key: string }>()
  const path = photoPath(l, 'previews'),
    payload = tiles.map((v) => ({ ...l.fx, ...v.values, cut: 'off', pick: null }))
  const signature = JSON.stringify([path, payload, retry])
  const current = images.get(keyFor(sourceKey(l), l.fx))
  useEffect(() => {
    if (!tiles.length || busy) return
    let alive = true
    report('')
    const timer = setTimeout(async () => {
      try {
        const blob: Blob = await api(path, 'POST', { styles: payload }, true)
        if (!alive) return
        const url = URL.createObjectURL(blob)
        const img = new Image()
        try {
          img.src = url
          await img.decode()
          if (alive) setSprite({ img, key: signature })
        } finally {
          URL.revokeObjectURL(url)
        }
      } catch (e: any) {
        if (alive) report(e.message)
      }
    }, 180)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [signature, busy])
  useEffect(() => {
    if (busy || !current || !sprite || !ref.current || sprite.key !== signature) return
    const source = sprite.img
    const target = ref.current.querySelectorAll('canvas')
    const w = source.naturalWidth / target.length,
      h = source.naturalHeight
    target.forEach((canvas, i) => {
      const thumb = document.createElement('canvas')
      thumb.width = w
      thumb.height = h
      const ctx = thumb.getContext('2d')!
      ctx.drawImage(source, i * w, 0, w, h, 0, 0, w, h)
      ctx.globalCompositeOperation = 'destination-in'
      ctx.drawImage(current, 0, 0, w, h)
      ctx.globalCompositeOperation = 'source-over'
      ctx.scale(w / l.nw, h / l.nh)
      const base = images.get(keyFor(sourceKey(l), plain(l)))
      for (const mark of l.marks) stroke(ctx, mark, base)
      paint(canvas, doc, images, { uid: l.uid, thumb, scale: 190 / Math.max(doc.w, doc.h) })
    })
  }, [busy, current, doc, sprite, signature])
  return (
    <div className={'look-wrap ' + (recover ? 'recover' : '')} ref={ref}>
      {status && (
        <button className="textlink" onClick={() => count((i) => i + 1)}>
          <RotateCcw />
          {t('إعادة تحميل المعاينات', 'Retry previews')}
        </button>
      )}
      <div className="look-list" data-loaded={!!sprite && sprite.key === signature && !busy}>
        {tiles.map((v, i) => (
          <div key={v.key} className="preset-item">
            <button
              className="look"
              data-testid={(recover ? 'restore-' : 'fx-') + v.key}
              title={v.name}
              aria-pressed={v.active}
              onClick={() => adjust(v.values)}
            >
              <div className="look-box checker">
                <canvas width={1} height={1} aria-label={v.name} />
                {!sprite && !status && <LoaderCircle className="spin" />}
                {v.active && (
                  <i>
                    <Check />
                  </i>
                )}
              </div>
              <span>{v.name}</span>
            </button>
            {v.record && <Manage row={v.record} open={open} />}
          </div>
        ))}
      </div>
    </div>
  )
}
const savedKeys = [
  'light',
  'contrast',
  'saturation',
  'gamma',
  'red',
  'green',
  'blue',
  'filter',
  'threshold',
  'blur',
  'smooth',
  'median',
  'sharp',
  'noise',
  'tone',
  'clarity',
]
function settings(fx: Any) {
  return Object.fromEntries(savedKeys.map((k) => [k, fx[k] ?? (defaults as Any)[k]]))
}
export function Presets(props: PanelProps & { recover?: boolean }) {
  const { t } = useLang(),
    { data } = useData('records', !props.recover)
  const { l, doc, recover = false, adjust } = props
  const [modal, open] = useState<Modal | null>(null)
  const fx = l.fx
  const active = recover ? fx.recovery || 'none' : fx.filter
  const builtins = Object.entries(recover ? restorations(t) : looks(t)).map(([key, name]) => ({
    key,
    name,
    active: active === key,
    values: recover ? { recovery: key, strength: fx.strength || 82 } : { filter: key },
  }))
  const custom: Tile[] = (data || [])
    .filter((item: Saved) => item.kind === 'filter')
    .map((record: Saved) => ({
      key: record.id,
      name: record.name,
      values: record.details,
      record,
      active: savedKeys.every((k) => record.details[k] === fx[k]),
    }))
  return (
    <>
      {!recover && (
        <button
          className="btn small add-preset"
          data-testid="new-filter"
          onClick={() => open({ ...blank('filter'), details: settings(fx) })}
        >
          <Plus />
          {t('حفظ الإعدادات كفلتر', 'Save settings as a filter')}
        </button>
      )}
      {!recover && !!custom.length && (
        <>
          <h4>{t('فلاتري', 'My filters')}</h4>
          {Array.from({ length: Math.ceil(custom.length / 20) }, (_, i) => (
            <Tiles key={i} {...props} tiles={custom.slice(20 * i, 20 * i + 20)} open={open} recover={false} />
          ))}
        </>
      )}
      {recover && <p>{recoverText(t)[active]}</p>}
      <Tiles {...props} tiles={builtins} open={open} recover={recover} />
      {!recover && (
        <button className="textlink" onClick={() => adjust(settings(defaults))}>
          <RotateCcw />
          {t('تصفير الفلتر والألوان', 'Reset filters and color')}
        </button>
      )}
      {modal && <SavePreset item={modal} close={() => open(null)} done={() => {}} doc={doc} />}
    </>
  )
}

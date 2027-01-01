import { useState, useEffect, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import {
  Archive,
  Box,
  CheckCircle,
  Download,
  ImagePlus,
  Layers,
  LoaderCircle,
  Play,
  Rotate3D,
  Save,
  Sparkles,
  SlidersHorizontal,
  UploadCloud,
} from 'lucide-react'
import {
  api,
  bytes,
  Dialog,
  ensure,
  err,
  file,
  go,
  notify,
  num,
  refresh,
  sample,
  saveBlob,
  useData,
  useLang,
  useStore,
  Wait,
  type Media,
} from './common'
import { readProfile, relief, tones, vessel, type Profile, type Relief } from './sculpt'
import {
  Angles,
  DepthInfo,
  QualitySetting,
  HairSetting,
  useViewLabels,
  type Reconstruction,
  type ViewMode,
} from './angles'
import { ModelStage } from './modelStage'
import { scaledStl } from './meshExport'

const photos = '.png,.jpg,.jpeg,.webp,.bmp'
const formats = '.glb,.gltf,.obj,.ply'
const presets = ['01-terracotta', '02-cobalt', '03-palm']
type Source = {
  result?: Reconstruction
  image: HTMLImageElement
  profile: Profile | null
  relief: Relief
  name: string
  id: string
}
type NeuralAsset = {
  shape: T.BufferGeometry
  map: T.Texture | null
  quality: string
  hair: number
  detail: boolean
  symmetry: boolean
  corrected: boolean
  file: Blob
}
type Mode = 'ai' | 'fusion' | 'vessel' | 'relief' | 'stereo' | 'hull'

function ArchivePicker({ close, pick }: { close: () => void; pick: (m: Media) => void }) {
  const { t } = useLang()
  const { data, error } = useData('library?kind=image&limit=150')
  return (
    <Dialog title={t('اختر صورة من أرشيفك', 'Choose an archived photo')} onClose={close}>
      {data ? (
        data.items.length ? (
          <div className="sculpt-library">
            {data.items.map((m: Media) => (
              <button key={m.id} onClick={() => pick(m)}>
                <img src={file(m.id) + '&thumb=true'} loading="lazy" alt="" />
                <span>{m.name}</span>
              </button>
            ))}
          </div>
        ) : (
          <p>
            {t(
              'لا توجد صور في الأرشيف بعد. اختر صورة من جهازك.',
              'No archived photos yet. Choose a local photo.',
            )}
          </p>
        )
      ) : (
        <Wait error={error} />
      )}
      <a href="#archive" className="textlink">
        {t('فتح الأرشيف كاملًا', 'Open full archive')}
      </a>
    </Dialog>
  )
}

export default function ModelLab({ canvas, filename }: { canvas?: HTMLCanvasElement; filename?: string }) {
  const { t } = useLang()
  const me = useStore((s) => s.me)
  const [source, load] = useState<Source>(),
    [error, fail] = useState(''),
    [busy, setBusy] = useState('loading')
  const [aiHost, mountAI] = useState<HTMLDivElement | null>(null)
  const [building, buildingViews] = useState(false)
  const [views, setViews] = useState<File[]>([])
  const [chosenMode, chooseMode] = useState<ViewMode>()
  const viewMode = chosenMode ?? (views.length === 4 ? 'fusion' : 'hull')
  function updateViews(next: File[]) {
    if (!next.length || (chosenMode === 'stereo' && next.length > 2)) chooseMode(undefined)
    setViews(next)
  }
  const [archive, pick] = useState(false),
    [drag, hover] = useState(false)
  const pendingViews = views.length > 0 && source?.result?.files !== views
  const input = useRef<HTMLInputElement>(null),
    request = useRef(0)
  const examples = [t('جرّة فخارية', 'Terracotta'), t('مزهرية', 'Vase'), t('وعاء النخيل', 'Palm bowl')]
  const limit = useStore((s) => s.home.services.max) || 180 * 1024 * 1024

  async function select(get: () => Promise<string | Blob>, name: string, id = '', result?: Reconstruction) {
    if (!result) updateViews([])
    const serial = ++request.current
    setBusy('loading')
    fail('')
    let own = ''
    try {
      const raw = await get()
      if (serial !== request.current) return
      const img = new Image()
      img.src = typeof raw === 'string' ? raw : (own = URL.createObjectURL(raw))
      try {
        await img.decode()
      } catch {
        throw Error('invalid')
      }
      if (serial !== request.current) return
      if (img.width * img.height > 24000000 || Math.min(img.width, img.height) < 4) throw Error('limit')
      const profile = readProfile(img)
      const next = { image: img, profile, relief: result?.field || tones(img), name, id, result }
      load(next)
      own = ''
    } catch (e: any) {
      if (request.current === serial) fail(e.message)
    } finally {
      if (own) URL.revokeObjectURL(own)
      if (request.current === serial) setBusy('')
    }
  }
  function example(i: number) {
    const key = presets[i]
    select(async () => '/media/' + key + '.png', examples[i], key)
  }
  function initialPhoto() {
    if (canvas)
      select(
        () =>
          new Promise<Blob>((ok, bad) =>
            canvas.toBlob((b) => (b ? ok(b) : bad(Error('invalid'))), 'image/png'),
          ),
        filename || 'ERTH.png',
      )
    else example(0)
  }
  useEffect(() => {
    initialPhoto()
    return () => {
      request.current++
    }
  }, [canvas])
  useEffect(
    () => () => {
      source?.result?.shape?.dispose()
      source?.result?.map?.dispose()
      if (source?.image.src.startsWith('blob:')) URL.revokeObjectURL(source.image.src)
    },
    [source],
  )
  async function add(files: File[]) {
    if (!files.length || busy === 'upload' || building) return
    const extension = (f: File) => '.' + f.name.split('.').at(-1)?.toLowerCase()
    if (files.some((f) => !f.size || f.size > limit)) {
      fail('limit')
      return
    }
    if (
      files.length === 1 &&
      (photos.split(',').includes(extension(files[0])) || /^image\/(png|jpeg|webp|bmp)$/.test(files[0].type))
    ) {
      const f = files[0]
      return select(async () => f, f.name)
    }
    if (files.length > 1 && files.every((f) => photos.split(',').includes(extension(f)))) {
      if (files.length > 4) return fail('angles')
      updateViews(files)
      fail('')
      return
    }
    if (!files.every((f) => formats.split(',').includes(extension(f)))) {
      fail(files.length > 1 ? 'single' : 'format')
      return
    }
    const serial = ++request.current
    setBusy('upload')
    fail('')
    try {
      await ensure()
      let dest = ''
      for (const f of files) {
        const body = new FormData()
        body.append('file', f)
        const m = await api('upload?hint=model', 'POST', body)
        if (m.kind !== 'model') throw Error('incompatible')
        dest = m.id
      }
      if (serial === request.current) {
        refresh()
        go(files.length === 1 ? 'studio/' + dest : 'archive')
      }
    } catch (e: any) {
      if (serial === request.current) fail(e.message)
    } finally {
      if (serial === request.current) setBusy('')
    }
  }
  useEffect(() => {
    if (canvas) return
    function paste(e: ClipboardEvent) {
      if (document.querySelector('dialog[open]') || busy === 'upload') return
      const files = Array.from(e.clipboardData?.files || []).filter((f) => f.type.startsWith('image/'))
      if (files.length) {
        e.preventDefault()
        add(files)
      }
    }
    document.addEventListener('paste', paste)
    return () => document.removeEventListener('paste', paste)
  }, [canvas, busy, limit, building, chosenMode])
  async function library() {
    try {
      await ensure()
      pick(true)
    } catch (e: any) {
      fail(e.message)
    }
  }
  return (
    <>
      <section
        className={
          'sculpt' +
          (views.length ? ' multiple' : '') +
          (drag ? ' dragging' : '') +
          (canvas ? ' in-editor' : '')
        }
        onDragOver={(e) => {
          e.preventDefault()
          e.stopPropagation()
          if (!canvas) hover(!(e.target instanceof Element && e.target.closest('.angle-list')))
        }}
        onDragLeave={(e) => {
          if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) hover(false)
        }}
        onDropCapture={() => hover(false)}
        onDrop={(e) => {
          e.preventDefault()
          e.stopPropagation()
          if (!canvas) add(Array.from(e.dataTransfer.files))
        }}
      >
        <div className="sculpt-card">
          {!canvas && (
            <>
              <div
                className="sculpt-drop"
                data-testid="model-drop"
                title="PNG · JPG · WebP · BMP · GLB · GLTF · OBJ · PLY"
              >
                <input
                  hidden
                  type="file"
                  multiple
                  ref={input}
                  accept={photos + ',' + formats}
                  data-testid="model-input"
                  onChange={(e) => {
                    add(Array.from(e.target.files || []))
                    e.target.value = ''
                  }}
                />
                <button
                  className={views.length ? 'btn' : 'btn primary'}
                  data-testid="pick-model-photo"
                  disabled={busy === 'upload' || building}
                  onClick={() => input.current?.click()}
                >
                  {busy === 'upload' ? <LoaderCircle className="spin" /> : <ImagePlus />}
                  {views.length
                    ? t('اختيار ملفات جديدة', 'Choose new files')
                    : t('رفع صورة أو مجسّم', 'Upload photo or model')}
                </button>
                {!views.length && (
                  <span>{t('اسحب حتى ٤ صور هنا أو الصق صورة', 'Drop up to 4 photos here or paste one')}</span>
                )}
              </div>
              {!views.length && (
                <>
                  <div className="sculpt-links">
                    <button className="textlink" data-testid="model-archive" onClick={library}>
                      <Archive />
                      {t('صورة من أرشيفي', 'Archived photo')}
                    </button>
                    <button className="textlink" onClick={() => sample('model')}>
                      <Play />
                      {t('جرّب عيّنة تعليمية', 'Try a teaching sample')}
                    </button>
                  </div>
                  <div className="sculpt-examples">
                    {presets.map((id, i) => (
                      <button
                        key={id}
                        data-testid={'model-example-' + i}
                        aria-pressed={source?.id === id}
                        disabled={busy === 'upload'}
                        onClick={() => example(i)}
                      >
                        <img alt="" src={'/media/' + id + '.png'} />
                        <span>{examples[i]}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
          <Angles
            files={views}
            mode={viewMode}
            method={chooseMode}
            result={!pendingViews ? source?.result : undefined}
            change={(next) => {
              if (!next.length && source?.result) initialPhoto()
              else updateViews(next)
            }}
            progress={buildingViews}
            done={(result) => select(async () => result.photo, result.photo.name, '', result)}
            busy={!!busy}
            preload={
              source && !source.id && !source.result
                ? async () => {
                    const photo = await (await fetch(source.image.src)).blob()
                    return new File([photo], source.name, { type: photo.type })
                  }
                : undefined
            }
          />
          <div className="sculpt-ai-host" ref={mountAI} />
          {error && (
            <p role="alert" className="bad">
              {error === 'single'
                ? t('افصل ملفات المجسّمات عن الصور.', 'Keep photos and 3D files separate.')
                : err(error)}
            </p>
          )}
          {!pendingViews && source && !source.result && (
            <div className="sculpt-source">
              <img
                alt={t('الصورة المستخدمة', 'Source photo')}
                data-testid="model-source"
                src={source.image.src}
              />
              <div>
                <strong dir="auto">{source.id ? examples[presets.indexOf(source.id)] : source.name}</strong>
                <small dir="ltr">
                  {source.image.width} × {source.image.height} px
                </small>
              </div>
              {busy === 'loading' ? <LoaderCircle className="spin" /> : <CheckCircle />}
            </div>
          )}
        </div>
        {pendingViews ? (
          <AnglePreview files={views} building={building} stereo={viewMode === 'stereo'} />
        ) : source ? (
          <Builder
            key={source.image.src}
            aiHost={aiHost}
            source={source}
            building={building}
            disabled={!!busy || building}
            embedded={!!canvas}
          />
        ) : busy ? (
          <Wait label={t('نجهّز المعاينة…', 'Preparing preview…')} />
        ) : (
          <div />
        )}
        {drag && (
          <div className="sculpt-drag">
            <UploadCloud />
            {t('أفلت الصورة أو المجسّم', 'Drop photo or model')}
          </div>
        )}
      </section>
      {!canvas && (
        <p className="sculpt-privacy">
          {t(
            'تُعالَج الصور مؤقتًا عند التوليد ولا تُستخدم للتدريب. يدخل المجسّم الأرشيف عند حفظه أو رفع ملف مجسّم.',
            'Photos are processed temporarily for generation and are not used for training. Models enter the archive when you save one or upload a model file.',
          )}
        </p>
      )}
      {archive && me && (
        <ArchivePicker
          close={() => pick(false)}
          pick={(m) => {
            pick(false)
            select(() => api('photo/' + m.id + '/render', 'POST', {}, true), m.name)
          }}
        />
      )}
    </>
  )
}
function AnglePreview({ files, building, stereo }: { files: File[]; building: boolean; stereo: boolean }) {
  const { t } = useLang()
  const labels = useViewLabels(stereo)
  const [preview, show] = useState<string[]>([])
  useEffect(() => {
    const urls = files.map((f) => URL.createObjectURL(f))
    show(urls)
    return () => urls.forEach((url) => URL.revokeObjectURL(url))
  }, [files])
  return (
    <section className="sculpt-stage view-pending">
      <strong role="status">
        {building ? (
          <>
            <LoaderCircle className="spin" />{' '}
            {stereo
              ? t('جارٍ حساب العمق…', 'Calculating depth…')
              : t('جارٍ دمج الصور وبناء المجسّم…', 'Combining photos and building the model…')}
          </>
        ) : files.length < 2 ? (
          t('أضف صورة ثانية للبدء', 'Add a second photo to start')
        ) : (
          t('تأكّد أن كل صورة في مكانها', 'Check that each photo matches its side')
        )}
      </strong>
      <div>
        {preview.map((url, i) => (
          <figure key={url}>
            <img src={url} alt={files[i]?.name || ''} />
            <figcaption>
              <bdi>{num(i + 1)}</bdi> {labels[i]}
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  )
}
function Builder({
  source,
  disabled,
  embedded,
  aiHost,
  building,
}: {
  building: boolean
  aiHost: HTMLDivElement | null
  source: Source
  disabled: boolean
  embedded: boolean
}) {
  const { t } = useLang()
  const [width, setWidth] = useState(100),
    [wall, setWall] = useState(5),
    [depth, setDepth] = useState(44),
    [invert, flip] = useState(false)
  const [mode, setMode] = useState<Mode>(
      source.result?.fusion
        ? 'fusion'
        : source.result?.shape
          ? 'hull'
          : source.result?.field
            ? 'stereo'
            : source.profile
              ? 'vessel'
              : 'relief',
    ),
    [photo, setPhoto] = useState(false)
  const [working, wait] = useState(''),
    [error, fail] = useState(''),
    [saved, save] = useState('')
  const [height, setHeight] = useState('100')
  const [ai, setAI] = useState<NeuralAsset>()
  const [hair, setHair] = useState(0)
  const [quality, setQuality] = useState('balanced'),
    [detail, setDetail] = useState(true)
  const [symmetry, stabilize] = useState(!!source.profile)
  const [options, configure] = useState(false)
  const request = useRef<AbortController | null>(null)
  const cached =
    ai && quality === ai.quality && hair === ai.hair && detail === ai.detail && symmetry === ai.symmetry
  const neural = mode === 'ai' ? ai : undefined
  useEffect(() => () => request.current?.abort(), [])
  useEffect(
    () => () => {
      ai?.shape.dispose()
      ai?.map?.dispose()
    },
    [ai],
  )
  async function generate() {
    if (locked || request.current) return
    if (cached) {
      setMode('ai')
      setPhoto(false)
      return
    }
    const controller = new AbortController()
    const signal = controller.signal
    request.current = controller
    wait('ai')
    fail('')
    configure(false)
    try {
      await ensure()
      const response = await fetch(source.image.src, { signal })
      if (!response.ok) throw Error('invalid')
      const form = new FormData()
      form.append('file', await response.blob(), source.name || 'image.png')
      form.append('quality', quality)
      form.append('hair', String(hair))
      form.append('detail', String(detail))
      form.append('symmetry', String(symmetry && detail))
      const data: Blob = await api('photo/neural3d', 'POST', form, true, signal)
      const result = await new GLTFLoader().parseAsync(await data.arrayBuffer(), '')
      const item = result.scene.children[0] as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>
      if (!item?.geometry?.index || !item.geometry.hasAttribute('color')) throw Error('neural3d')
      const map = item.material.map
      item.material.dispose()
      if (signal.aborted) {
        item.geometry.dispose()
        map?.dispose()
        return
      }
      if (map) map.anisotropy = 4
      setAI({
        shape: item.geometry,
        map,
        quality,
        hair,
        detail,
        symmetry,
        corrected: !!item.userData.symmetry,
        file: data,
      })
      setMode('ai')
      setPhoto(false)
    } catch (e: any) {
      if (!signal.aborted) fail(e.message)
    } finally {
      request.current = null
      if (!signal.aborted) wait('')
    }
  }
  const pot = mode === 'vessel'
  const locked = disabled || !!working
  const texture = useMemo(() => {
    const map = new T.Texture(source.image)
    map.colorSpace = T.SRGBColorSpace
    map.needsUpdate = true
    return map
  }, [source])
  useEffect(() => () => texture.dispose(), [texture])
  const model = useMemo(() => {
    const shape =
      neural?.shape.clone() ||
      source.result?.shape?.clone() ||
      (pot && source.profile
        ? vessel(source.profile, width / 100, wall / 100)
        : relief(source.relief, depth / 230, invert))
    const surface = new T.MeshStandardMaterial({
      map: neural ? neural.map : source.result?.shape ? (source.result.map ?? null) : texture,
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.015,
    })
    const m = new T.Mesh(shape, surface)
    m.name = neural ? 'ERTH TripoSR' : source.result ? 'ERTH ' + mode : pot ? 'ERTH Pottery' : 'ERTH Relief'
    m.userData = neural
      ? { mode, quality: neural.quality, projected: neural.detail }
      : source.result
        ? {
            mode,
            views: source.result.views,
            panelled: source.result.panelled,
            units: 'relative',
            disparityPx: source.result.disparity,
          }
        : pot
          ? { mode, width, wall, back: 'Assumed symmetry' }
          : { mode, depth, invert, height: 'Image luminance' }
    return m
  }, [mode, source, width, wall, depth, invert, texture, pot, neural])
  useEffect(() => {
    save('')
    fail('')
    return () => {
      model.geometry.dispose()
      model.material.dispose()
    }
  }, [model])
  const baseName = (source.id || source.name.replace(/\.[^.]+$/, '').slice(0, 90) || 'ERTH') + '-' + mode
  async function exportStl() {
    if (locked) return
    fail('')
    wait('stl')
    try {
      const mm = Number(height)
      const buffer = await scaledStl(model, mm)
      saveBlob(new Blob([buffer], { type: 'model/stl' }), baseName + '-' + mm + 'mm.stl')
    } catch (e: any) {
      fail(e.message)
    } finally {
      wait('')
    }
  }
  const raw = neural?.file ?? source.result?.file
  async function exportModel(toArchive: boolean) {
    if (locked) return
    fail('')
    wait(toArchive ? 'archive' : 'download')
    try {
      // The stage uses a separate material for inspection. Save the original GLB
      // directly, keeping its full-resolution textures and metadata intact.
      const data = raw ?? (await new GLTFExporter().parseAsync(model, { binary: true, maxTextureSize: 2048 }))
      if (!(data instanceof ArrayBuffer) && !(data instanceof Blob)) throw Error('invalid')
      const name = baseName + '.glb'
      const blob = new File([data], name, { type: 'model/gltf-binary' })
      if (!toArchive) {
        saveBlob(blob, name)
        return
      }
      await ensure()
      const body = new FormData()
      body.append('file', blob)
      const m = await api('upload?hint=model', 'POST', body)
      if (!m.id || m.kind !== 'model') throw Error('incompatible')
      save(m.id)
      refresh()
      notify(
        m.duplicate
          ? t('هذا المجسّم محفوظ في أرشيفك', 'This model is already in your archive')
          : t('حُفظ المجسّم في أرشيفك', 'Model saved to your archive'),
      )
    } catch (e: any) {
      fail(e.message)
    } finally {
      wait('')
    }
  }
  function control(
    title: string,
    value: number,
    min: number,
    max: number,
    set: (v: number) => void,
    id: string,
  ) {
    return (
      <label className="sculpt-control">
        <span>
          {title}
          <bdi>{value}%</bdi>
        </span>
        <input
          dir="ltr"
          type="range"
          min={min}
          max={max}
          value={value}
          data-testid={id}
          disabled={locked}
          onChange={(e) => {
            setPhoto(false)
            set(+e.target.value)
          }}
        />
      </label>
    )
  }
  return (
    <>
      <div className="sculpt-output">
        <ModelStage
          model={model}
          generating={working === 'ai' || building}
          source={source.image.src}
          views={source.result?.shape ? source.result.files : undefined}
          vessel={pot || !!neural?.corrected}
          photoOnly={photo}
          setPhoto={setPhoto}
        />

        <div className="sculpt-export">
          <span role="status" className="sculpt-save-state">
            {saved ? <CheckCircle /> : <Box />}
            {saved ? t('محفوظ في أرشيفي', 'Saved to archive') : t('معاينة مؤقتة', 'Temporary preview')}
            {raw && <bdi>{bytes(raw.size)}</bdi>}
          </span>
          <button
            className="btn primary"
            data-testid="download-3d"
            disabled={locked}
            onClick={() => exportModel(false)}
          >
            {working === 'download' ? <LoaderCircle className="spin" /> : <Download />}
            {t('تنزيل المجسّم', 'Download')} <bdi>GLB</bdi>
          </button>
          {saved ? (
            <a
              data-testid="open-saved-3d"
              className="btn"
              target={embedded ? '_blank' : undefined}
              rel="noopener"
              href={'#studio/' + saved + '/original'}
            >
              <Box />
              {t('فتح المجسّم', 'Open model')}
            </a>
          ) : (
            <button className="btn" data-testid="save-3d" disabled={locked} onClick={() => exportModel(true)}>
              {working === 'archive' ? <LoaderCircle className="spin" /> : <Save />}
              {t('حفظ في أرشيفي', 'Save to archive')}
            </button>
          )}
        </div>

        {error && (
          <p className="bad" role="alert">
            {err(error)}
          </p>
        )}
      </div>
      <div className="sculpt-settings">
        {source.result ? (
          <DepthInfo r={source.result} />
        ) : (
          <>
            {aiHost &&
              createPortal(
                <div className="sculpt-ai">
                  <div className="neural-row">
                    <button
                      className="btn primary neural-start"
                      data-testid="build-ai-3d"
                      disabled={locked || !!(neural && cached)}
                      aria-pressed={!!neural}
                      onClick={generate}
                    >
                      {working === 'ai' ? <LoaderCircle className="spin" /> : <Sparkles />}
                      {working === 'ai'
                        ? t('جارٍ بناء المجسّم…', 'Building model…')
                        : cached
                          ? neural
                            ? t('اكتمل بناء المجسّم', 'Model ready')
                            : t('عرض المجسّم السابق', 'Show generated model')
                          : t('توليد من صورة واحدة', 'Generate from one photo')}
                    </button>
                    <button
                      className="btn"
                      aria-expanded={options}
                      data-testid="ai-options"
                      title={t('إعدادات التوليد', 'AI settings')}
                      aria-label={t('إعدادات التوليد', 'AI settings')}
                      disabled={locked}
                      onClick={() => configure(!options)}
                    >
                      <SlidersHorizontal />
                    </button>
                  </div>
                  {options && (
                    <div className="neural-options">
                      <QualitySetting id="ai-quality" value={quality} change={setQuality} disabled={locked} />
                      <HairSetting value={hair} change={setHair} disabled={locked} />
                      <label className="row">
                        <input
                          data-testid="ai-detail"
                          disabled={locked}
                          type="checkbox"
                          checked={detail}
                          onChange={(e) => setDetail(e.target.checked)}
                        />
                        {t('حفظ تفاصيل الصورة الأصلية', 'Retain original photo detail')}
                      </label>
                      {detail && (
                        <label className="row">
                          <input
                            data-testid="ai-symmetry"
                            type="checkbox"
                            disabled={locked}
                            checked={symmetry}
                            onChange={(e) => stabilize(e.target.checked)}
                          />
                          {t('تصحيح شكل الأواني المستديرة', 'Correct round vessel shapes')}
                        </label>
                      )}
                    </div>
                  )}
                  <p>
                    {neural?.corrected
                      ? t(
                          'يمتد نقش الواجهة حول الإناء. شكل الداخل تقديري.',
                          'The front pattern wraps around the vessel. The interior is estimated.',
                        )
                      : neural
                        ? t(
                            'أضف صورًا من جهات أخرى لتحسين الجوانب والخلف.',
                            'Add more views to improve the sides and back.',
                          )
                        : t(
                            'يقدّر الذكاء الاصطناعي الجوانب والخلف من صورة كاملة للجسم.',
                            'AI estimates the sides and back from one full view.',
                          )}
                  </p>
                </div>,
                aiHost,
              )}
            <div className="sculpt-modes">
              <button
                data-testid="mode-vessel"
                disabled={!source.profile || locked}
                aria-pressed={pot}
                onClick={() => {
                  setMode('vessel')
                  setPhoto(false)
                }}
              >
                <Rotate3D />
                {t('إناء دائري', 'Vessel')}
              </button>
              <button
                data-testid="mode-relief"
                disabled={locked}
                aria-pressed={mode === 'relief'}
                onClick={() => {
                  setMode('relief')
                  setPhoto(false)
                }}
              >
                <Layers />
                {t('نقش بارز', 'Relief')}
              </button>
            </div>
            {!neural && (
              <p>
                {pot
                  ? t(
                      'معاينة لإناء متماثل. يُقدّر الداخل والخلف من شكل الواجهة.',
                      'Quick preview for a round vessel. The interior and back are estimated.',
                    )
                  : t(
                      'معاينة لنقش بارز حسب سطوع الصورة. لإنشاء جسم كامل اختر التوليد أو أضف زوايا أخرى.',
                      'Brightness sets the relief height. To build a full object, choose Generate or add views.',
                    )}
              </p>
            )}
          </>
        )}
        {neural || source.result?.shape ? null : pot ? (
          <>
            {control(t('عرض الإناء', 'Width'), width, 65, 140, setWidth, 'vessel-width')}
            {control(t('سُمك الجدار', 'Wall thickness'), wall, 2, 12, setWall, 'vessel-wall')}
          </>
        ) : (
          <>
            {control(
              source.result ? t('شدّة العمق', 'Depth strength') : t('عمق النقش', 'Relief depth'),
              depth,
              1,
              100,
              setDepth,
              'relief-depth',
            )}
            <label className="row">
              <input
                type="checkbox"
                disabled={locked}
                checked={invert}
                onChange={(e) => {
                  flip(e.target.checked)
                  setPhoto(false)
                }}
              />
              {t('عكس البروز', 'Invert height')}
            </label>
          </>
        )}
        <details className="stl-panel">
          <summary data-testid="stl-options">
            {t('تنزيل للطباعة ثلاثية الأبعاد', 'Download for 3D printing')} <bdi>STL</bdi>
          </summary>
          <p>
            {t(
              'اختر الارتفاع بالملّيمتر. يحفظ الملف شكل المجسّم دون ألوان. افحصه في برنامج الطباعة أولًا.',
              'Choose a height in mm. The file contains the shape without colors. Check it in your slicer before printing.',
            )}
          </p>
          <div>
            <label>
              {t('الارتفاع (مم)', 'Height (mm)')}
              <input
                type="number"
                dir="ltr"
                min="1"
                max="5000"
                step="any"
                data-testid="stl-height"
                value={height}
                disabled={locked}
                onChange={(e) => setHeight(e.target.value)}
              />
            </label>
            <button
              className="btn small"
              disabled={locked || !(+height >= 1 && +height <= 5000)}
              data-testid="download-stl"
              onClick={exportStl}
            >
              {working === 'stl' ? <LoaderCircle className="spin" /> : <Download />}{' '}
              {t('تنزيل STL', 'Download STL')}
            </button>
          </div>
        </details>
      </div>
    </>
  )
}

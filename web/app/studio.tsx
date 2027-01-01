'use client'
import { WordMap, ReadingPanel, type Reading, type WordSelection, copyWords } from './recognition'
import React, { useState, useRef, useEffect } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Archive,
  FileText,
  Microscope,
  Workflow,
  Sparkles,
  Save,
  Play,
  RotateCcw,
  Undo2,
  Redo2,
  SlidersHorizontal,
  ScanLine,
  ImagePlus,
  ArrowLeftRight,
  Plus,
  Trash2,
  Maximize2,
  ZoomIn,
  ZoomOut,
  Search,
  Layers3,
  Download,
  BookOpen,
  Clock,
  Check,
  X,
  FileCheck,
  ArrowUpRight,
  Info,
  FileDown,
  Camera,
  ChartColumn,
} from 'lucide-react'
import {
  Any,
  Step,
  Media,
  Kind,
  T,
  ops,
  step,
  opName,
  api,
  useStore,
  useLang,
  kinds,
  labels,
  icons,
  formats,
  file,
  sample,
  go,
  date,
  num,
  bytes,
  useData,
  notify,
  refresh,
  showError,
  err,
  Dialog,
  Comparison,
  Wait,
  Arrow,
  Title,
  Jump,
  DownloadBtn,
  exportText,
} from './common'
import { LabCards } from './home'
import { Analysis, Facts, Player } from './players'
import Uploader from './upload'
import { Params, JobList, useProcess, available } from './processing'
const ModelLab = React.lazy(() => import('./modelLab'))
export default function Studio() {
  const { t } = useLang(),
    { route, id, me } = useStore()
  const { data, error } = useData('asset/' + id, route === 'studio' && !!me)
  const kind = kinds.includes(id as Kind) ? (id as Kind) : 'image'
  const intro = {
    image: t(
      'ارفع صورة أو جرّب العيّنة المتقادمة. ستفتح الصورة في المحرّر مع معاينات الترميم والمقارنة.',
      'Upload a photo or try an aged sample. Open it in the editor with restoration previews and comparison.',
    ),
    document: t(
      'صحّح الورقة واقرأ النص العربي والإنجليزي محليًا، ثم راجعه وصدّره.',
      'Straighten pages, recognize Arabic and English locally and review the text.',
    ),
    audio: t(
      'نقّ التسجيل، وقصّه، وتتبع الموجة والطيف الترددي.',
      'Clean recordings, trim clips and inspect waveform and spectrum.',
    ),
    video: t(
      'اضبط الإضاءة، واستخرج إطارًا أو صوتًا، وغيّر الدقة.',
      'Adjust lighting, extract a frame or soundtrack, and resize video.',
    ),
    model: t(
      'ارفع صورتين إلى أربع صور للجسم نفسه لتقدير شكله، أو جرّب صورة واحدة أو ملف مجسّم جاهز.',
      'Use 2–4 views of one object to estimate its shape, try one photo, or open a model.',
    ),
  }
  if (route === 'labs')
    return (
      <>
        <Title
          title={t('مختبرات الترميم', 'Restoration labs')}
          sub={t(
            'اختر نوع المادة أو اسحب ملفاتك لنحدّد المختبر المناسب.',
            'Choose a medium or drop files for automatic detection.',
          )}
        />
        <LabCards />
        <div className="split">
          <Uploader />
          <section className="panel stack">
            <h2>{t('جرّب واكتشف', 'Experiment and explore')}</h2>
            <Jump to="lab/document">
              <FileText />
              {t('ترميم الوثائق وقراءة النصوص', 'Document restoration & OCR')}
            </Jump>
            <Jump to="science">
              <Microscope />
              {t('المختبر العلمي', 'Science lab')}
            </Jump>
            <Jump to="workflow">
              <Workflow />
              {t('بناء مسار ترميم', 'Build a workflow')}
            </Jump>
            <Jump to="archive">
              <Archive />
              {t('فتح الأرشيف', 'Open archive')}
            </Jump>
          </section>
        </div>
      </>
    )
  if (route === 'lab')
    return (
      <>
        <Title title={labels(t)[kind]} sub={intro[kind]}>
          {kind === 'image' && (
            <button className="btn primary" onClick={() => sample('damaged')}>
              <Sparkles />
              {t('رمّم صورة صنعاء', 'Restore Sana’a')}
            </button>
          )}
          <Jump to="labs">{t('جميع المختبرات', 'All labs')}</Jump>
        </Title>
        {kind === 'model' ? (
          <ModelLab />
        ) : (
          <div className="panel split uploadpanel">
            <Uploader kind={kind} />
            {kind === 'image' ? (
              <section className="lab-preview">
                <Comparison before="/media/aged.jpg" after="/media/restored.webp" />
                <p>
                  {t(
                    'عيّنة تعليمية لصنعاء القديمة. اسحب الفاصل لمشاهدة أثر الترميم.',
                    'An illustrative sample of old Sana’a. Drag the divider to compare the results.',
                  )}
                </p>
              </section>
            ) : (
              <img className="cover" src={'/media/' + kind + '.webp'} alt="" />
            )}
          </div>
        )}
        <div className="row chips">
          <a className="pill" href="#motion">
            {t('استوديو الحركة', 'Body Motion Studio')}
          </a>
          {kinds
            .filter((k) => k !== 'document' || kind === 'document')
            .map((k) => (
              <a className={'pill ' + (k === kind ? 'active' : '')} href={'#lab/' + k} key={k}>
                {labels(t)[k]}
              </a>
            ))}
        </div>
        {!me || me.role === 'guest' ? (
          <p>
            {t(
              'للضيف جلسة خاصة لمدة سبعة أيام. أنشئ حسابًا من نفس الجلسة للاحتفاظ بالملفات.',
              'Guests have a private seven-day session. Register in this session to keep your files.',
            )}
          </p>
        ) : null}
      </>
    )
  return data ? <Editor a={data} key={id} /> : <Wait error={error} />
}
function Editor({ a }: { a: Media }) {
  const { t } = useLang(),
    { extra, home, id, me } = useStore()
  const init = a.versions.find((v) => v.id === extra)
  const [active, select] = useState<string>(init?.id || (extra === 'original' ? '' : a.versions[0]?.id) || '')
  const [parent, startFrom] = useState('')
  const [steps, put] = useState<Step[]>([]),
    [future, store] = useState<Step[]>([]),
    [index, focus] = useState(0)
  const [query, search] = useState(''),
    [fmt, format] = useState(formats[a.kind][0]),
    [quality, qualitySet] = useState(me?.settings?.quality || 90),
    [page, turn] = useState(0)
  const [view, mode] = useState('compare'),
    [zoom, scale] = useState(1),
    [preview, setPreview] = useState(''),
    [msg, issue] = useState(''),
    [rendering, render] = useState(false)
  const [modal, open] = useState(''),
    [question, ask] = useState(''),
    [answer, suggest] = useState<Any>(),
    [text, write] = useState(a.transcript || '')
  const [proj, title] = useState(a.name.slice(0, 96)),
    [pixel, inspect] = useState(''),
    [tab, panel] = useState('tools')
  const { data: records } = useData('records')
  const board = useRef<HTMLDivElement>(null)
  const image = ['image', 'document'].includes(a.kind),
    v = a.versions.find((v) => v.id === active)
  const base = a.versions.find((v) => v.id === parent)
  const original =
    file(id, parent) +
    ((a.ext === 'pdf' && !parent) || base?.ext === 'pdf' || a.ext.startsWith('tif') ? '&thumb=1' : '')
  const output = v ? file(id, v.id) : ''
  const { jobs, run, busy } = useProcess((j) => {
    if (a.kind === 'image' && fmt !== 'pdf') {
      notify(
        t('حُفظ الترميم. يمكنك متابعة تحرير النسخة.', 'Restoration saved. Continue editing this version.'),
      )
      go('editor/' + a.id + '/' + j.result)
      return
    }
    select(j.result)
    mode('compare')
    put([])
    store([])
    focus(0)
    panel('versions')
    notify(t('حُفظت نسخة جديدة في الأرشيف.', 'A new version is in your archive.'))
  })
  useEffect(() => {
    write(a.transcript || '')
  }, [a.transcript])
  useEffect(() => {
    if (!image || (me?.settings?.performance === 'eco' && !page) || (!steps.length && page === 0)) {
      setPreview('')
      issue('')
      render(false)
      return
    }
    let live = true,
      url = ''
    render(true)
    issue('')
    const task = setTimeout(
      () =>
        api('preview/' + id, 'POST', { steps, fmt, page, parent: parent || null }, true)
          .then((data: Blob) => {
            if (live) {
              url = URL.createObjectURL(data)
              setPreview(url)
            }
          })
          .catch((e) => {
            if (live) {
              issue(err(e.message))
              setPreview('')
            }
          })
          .finally(() => {
            if (live) render(false)
          }),
      450,
    )
    return () => {
      live = false
      clearTimeout(task)
      if (url) URL.revokeObjectURL(url)
    }
  }, [id, image, steps, page, parent, fmt])
  const result = preview || output
  const picture = image && (preview || !['pdf', 'tiff', 'tif'].includes(v?.ext))
  const activeStep = steps[index]
  function reset() {
    put([])
    store([])
    focus(0)
    select('')
    scale(1)
    turn(0)
    startFrom('')
    mode('result')
  }
  function add(op: string) {
    if (steps.length >= 30) return
    const s = step(op)
    if (op === 'trim' && a.info.duration) s.end = Math.min(7200, a.info.duration)
    put([...steps, s])
    focus(steps.length)
    store([])
    select('')
    mode(['repair', 'crop'].includes(op) ? 'original' : 'compare')
  }
  function update(s: Step) {
    put(steps.map((p, i) => (i === index ? s : p)))
    select('')
    store([])
  }
  function choose(ver?: Any) {
    reset()
    select(ver?.id || '')
    mode(ver ? 'compare' : 'original')
  }
  function undo() {
    if (steps.length) {
      store([...future, steps.at(-1)!])
      put(steps.slice(0, -1))
      focus(Math.max(0, steps.length - 2))
    }
  }
  function redo() {
    if (future.length) {
      put([...steps, future.at(-1)!])
      focus(steps.length)
      store(future.slice(0, -1))
    }
  }
  function move(i: number, d: number) {
    const copy = [...steps]
    ;[copy[i], copy[i + d]] = [copy[i + d], copy[i]]
    put(copy)
    focus(i + d)
  }
  async function assist() {
    try {
      suggest(await api('assist/' + id, 'POST', { question }))
    } catch (e) {
      showError(e)
    }
  }
  async function save() {
    try {
      await api('records', 'POST', {
        kind: 'project',
        name: proj,
        items: [id],
        details: {
          steps: steps.length ? steps : v?.steps?.filter((s: Step) => ops[s.op]) || [],
          quality,
          page,
          fmt,
          parent: parent || (v?.report.design && formats[a.kind].includes(v.ext) ? v.id : v?.parent) || '',
        },
      })
      refresh()
      open('')
      notify(t('حُفظ المشروع', 'Project saved'))
    } catch (e) {
      showError(e)
    }
  }
  function restore(p: Any) {
    const d = p.details
    reset()
    put(d.steps)
    qualitySet(d.quality || 90)
    format(d.fmt || formats[a.kind][0])
    turn(d.page || 0)
    startFrom(d.parent || '')
    panel('tools')
    mode('compare')
  }
  function pick(e: React.MouseEvent<HTMLImageElement>) {
    const img = e.currentTarget,
      r = img.getBoundingClientRect(),
      x = (e.clientX - r.left) / r.width,
      y = (e.clientY - r.top) / r.height
    if (activeStep && ['crop', 'repair'].includes(activeStep.op))
      update({ ...activeStep, x: Math.round(x * 100), y: Math.round(y * 100) })
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.drawImage(img, Math.floor(x * img.naturalWidth), Math.floor(y * img.naturalHeight), 1, 1, 0, 0, 1, 1)
    inspect('RGB (' + Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)).join(', ') + ')')
  }
  const entries = Object.keys(ops).filter(
    (k) => ops[k].kinds.includes(a.kind[0]) && opName(k, t).toLowerCase().includes(query.toLowerCase()),
  )
  const [showWords, mapWords] = useState(false),
    [which, locate] = useState<WordSelection>(null)
  useEffect(() => {
    mapWords(false)
    locate(null)
  }, [active])
  const reading =
    v?.report.words?.length && picture && !preview ? ({ ...v.report, text } as Reading) : undefined
  const textLab = ['document', 'audio', 'video', 'image'].includes(a.kind)
  function showImg(url: string) {
    return (
      <div className="pickimg">
        <img alt={a.name} src={url} onClick={pick} />
        {showWords && reading && url === output && (
          <WordMap result={reading} active={which} select={locate} />
        )}
        {url === original && activeStep && ['crop', 'repair'].includes(activeStep.op) && (
          <i
            style={{
              left: activeStep.x + '%',
              top: activeStep.y + '%',
              width: (activeStep.op === 'repair' ? activeStep.value * 2 : activeStep.value) + '%',
              height: activeStep.op === 'crop' ? activeStep.height + '%' : undefined,
              aspectRatio: activeStep.op === 'repair' ? '1' : 'unset',
              borderRadius: activeStep.op === 'repair' ? '50%' : '0',
            }}
          />
        )}
      </div>
    )
  }
  const sub = React.useMemo(() => {
    if (a.kind !== 'video' || !text.match(/-->/)) return
    const blob = new Blob(
      ['WEBVTT\n\n' + text.replace(/^WEBVTT\s*/, '').replace(/(\d\d:\d\d:\d\d),(\d{3})/g, '$1.$2')],
      { type: 'text/vtt' },
    )
    return URL.createObjectURL(blob)
  }, [text, a.kind])
  useEffect(
    () => () => {
      if (sub) URL.revokeObjectURL(sub)
    },
    [sub],
  )
  useEffect(() => {
    const key = sessionStorage.erthProject
    if (key && records) {
      const project = records.find((p: Any) => p.id === key && p.items.includes(id))
      if (project) restore(project)
      sessionStorage.removeItem('erthProject')
    }
  }, [records, id])
  const presets = records?.filter((r: Any) => r.kind === 'project' && r.items.includes(a.id))
  return (
    <>
      <div className="editor-heading row spread">
        <div>
          <small>
            {labels(t)[a.kind]} · {bytes(a.size)}
          </small>
          <h2 dir="auto">{a.name}</h2>
        </div>
        <div className="row">
          <button
            className="btn small"
            onClick={() => {
              open('ai')
              assist()
            }}
          >
            <Sparkles />
            {t('مساعد إرث', 'ERTH AI')}
          </button>
          <button className="btn small" onClick={() => open('save')}>
            <Save />
            {t('حفظ المشروع', 'Save project')}
          </button>
          <a className="btn small" href={'#passport/' + id}>
            <FileCheck />
            {t('الجواز الرقمي', 'Passport')}
          </a>
          {image && a.ext !== 'pdf' && (
            <Jump
              primary
              to={'editor/' + id + (v && (v.report.design || v.ext !== 'pdf') ? '/' + v.id : '/restore')}
            >
              {t('محرّر الطبقات', 'Edit layers')}
            </Jump>
          )}
        </div>
      </div>
      <div className="editor">
        <section className="panel toolpane">
          <div className="tabs">
            <button className={tab === 'tools' ? 'active' : ''} onClick={() => panel('tools')}>
              {t('الأدوات', 'Tools')}
            </button>
            <button className={tab === 'versions' ? 'active' : ''} onClick={() => panel('versions')}>
              {t('السجل', 'History')}
            </button>
          </div>
          {tab === 'tools' ? (
            <>
              <input
                type="search"
                aria-label={t('ابحث عن أداة', 'Find a tool')}
                placeholder={t('ابحث عن أداة…', 'Find a tool…')}
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <div className="tool-list">
                {entries.map((k) => (
                  <button
                    key={k}
                    title={available(k, home.services) ? opName(k, t) : err(k)}
                    disabled={!available(k, home.services)}
                    onClick={() => add(k)}
                  >
                    {opName(k, t)}
                    {available(k, home.services) ? <Plus /> : <small>{t('غير مثبّت', 'Unavailable')}</small>}
                  </button>
                ))}
                {!entries.length && <small>{t('لا توجد أداة مطابقة.', 'No matching tools.')}</small>}
              </div>
            </>
          ) : (
            <div className="tool-list">
              <button className={!v ? 'active' : ''} onClick={() => choose()}>
                {t('الأصل', 'Original')} · {a.ext}
              </button>
              {a.versions.map((r, i) => (
                <button className={v?.id === r.id ? 'active' : ''} key={r.id} onClick={() => choose(r)}>
                  {t('نسخة', 'Version')} {a.versions.length - i} · {r.ext}
                  <small>{r.report.ms} ms</small>
                </button>
              ))}
              {presets?.map((p: Any) => (
                <button key={p.id} onClick={() => restore(p)}>
                  <Archive />
                  {p.name}
                </button>
              ))}
            </div>
          )}
        </section>
        <section className="center stack">
          <div className="panel viewport" ref={board}>
            <div className="row spread viewport-tools">
              <div className="row">
                <button className="icon" title={t('تراجع', 'Undo')} disabled={!steps.length} onClick={undo}>
                  <Undo2 />
                </button>
                <button title={t('إعادة', 'Redo')} className="icon" disabled={!future.length} onClick={redo}>
                  <Redo2 />
                </button>
                <button className="icon" title={t('إعادة ضبط', 'Reset')} onClick={reset}>
                  <RotateCcw />
                </button>
              </div>
              <div className="row">
                {image && (
                  <>
                    <button
                      className="icon"
                      title={t('تكبير', 'Zoom in')}
                      onClick={() => scale(Math.min(4, zoom + 0.25))}
                    >
                      <ZoomIn />
                    </button>
                    <button
                      className="icon"
                      title={t('تصغير', 'Zoom out')}
                      onClick={() => scale(Math.max(0.5, zoom - 0.25))}
                    >
                      <ZoomOut />
                    </button>
                  </>
                )}
                <button
                  title={t('ملء الشاشة', 'Full screen')}
                  className="icon"
                  onClick={() =>
                    document.fullscreenElement
                      ? document.exitFullscreen()
                      : board.current?.requestFullscreen().catch(showError)
                  }
                >
                  <Maximize2 />
                </button>
              </div>
            </div>
            <div className="stage">
              <div className="sheet" style={{ width: zoom * 100 + '%' }}>
                {image ? (
                  !result || view === 'original' ? (
                    showImg(original)
                  ) : !picture ? (
                    <Player url={result} kind={a.kind} ext={v?.ext} />
                  ) : view === 'compare' ? (
                    <Comparison before={original} after={result} />
                  ) : view === 'pair' ? (
                    <div className="pair">
                      {showImg(original)}
                      {showImg(result)}
                    </div>
                  ) : (
                    showImg(result)
                  )
                ) : (
                  <Player
                    key={view + (v?.id || '')}
                    kind={a.kind}
                    url={view === 'original' || !v ? original : output}
                    ext={view === 'original' || !v ? a.ext : v.ext}
                    asset={a.id}
                    subtitles={sub}
                  />
                )}
              </div>
            </div>
            <div className="viewport-bottom row spread">
              {result ? (
                <div className="tabs">
                  {[
                    ['original', t('المدخل', 'Input')],
                    ['result', t('النتيجة', 'Output')],
                    ...(image && picture
                      ? [
                          ['compare', t('مقارنة', 'Compare')],
                          ['pair', t('جنبًا إلى جنب', 'Side by side')],
                        ]
                      : []),
                  ].map(([k, l]) => (
                    <button
                      key={k}
                      onClick={() => mode(k)}
                      className={
                        view === k || (!image && view !== 'original' && k === 'result') ? 'active' : ''
                      }
                    >
                      {l}
                    </button>
                  ))}
                </div>
              ) : (
                <small>{t('النسخة الأصلية', 'Original file')}</small>
              )}
              {image && (
                <small dir="ltr">
                  {Math.round(zoom * 100)}% {pixel}
                </small>
              )}
            </div>
            {rendering && <small>{t('تحديث المعاينة…', 'Rendering preview…')}</small>}
            {preview && !rendering && (
              <small>
                {t(
                  'معاينة مصغّرة. نفّذ المعالجة للحفظ بالدقة الكاملة.',
                  'Reduced preview. Run to save at full resolution.',
                )}
              </small>
            )}
            {msg && <small className="bad">{msg}</small>}
          </div>
          {v && (
            <section className="panel stack">
              <div className="row spread">
                <h3>{t('نتيجة المعالجة', 'Processing result')}</h3>
                <DownloadBtn a={a} v={v} />
              </div>
              {formats[a.kind].includes(v.ext) && (
                <button
                  className="textlink"
                  onClick={() => {
                    const prev = v.id
                    reset()
                    startFrom(prev)
                    panel('tools')
                  }}
                >
                  {t('استخدم النسخة كمدخل جديد', 'Use this version as input')}
                  <Arrow />
                </button>
              )}
              <Analysis info={v.report} />
              {v.report.times?.length > 0 && (
                <div className="stages">
                  {v.steps.map((s: Step, i: number) => (
                    <div key={i}>
                      <img src={file(a.id, v.id) + '&stage=' + i} alt="" />
                      <small>
                        {opName(s.op, t)} · {v.report.times[i]} ms
                      </small>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
          {textLab && (
            <details className="panel transcript" open={!!text}>
              <summary>
                {t('النص والملاحظات', 'Text and notes')}
                <ChevronDown />
              </summary>
              {a.kind === 'video' && (
                <small>
                  {t(
                    'الصق ترجمة WebVTT أو SRT لمعاينتها على المشغّل.',
                    'Paste WebVTT or SRT captions for playback.',
                  )}
                </small>
              )}
              {reading && (
                <>
                  <button
                    className="btn small"
                    onClick={() => {
                      mode('result')
                      mapWords(!showWords)
                    }}
                  >
                    {showWords
                      ? t('إخفاء مواقع الكلمات', 'Hide word positions')
                      : t('تحديد الكلمات على الصورة', 'Show words on image')}
                  </button>
                  {showWords && <ReadingPanel result={reading} active={which} select={locate} />}
                </>
              )}
              {text && !showWords && (
                <button
                  type="button"
                  className="btn small"
                  onClick={() => copyWords(text, t('نُسخ النص', 'Text copied'))}
                >
                  {t('نسخ الكل', 'Copy all')}
                </button>
              )}
              <textarea
                dir="auto"
                maxLength={300000}
                value={text}
                onChange={(e) => write(e.target.value)}
                placeholder={t('دوّن النص أو راجع ما تم استخراجه.', 'Enter text or review the transcript.')}
              />
              <div className="row">
                <button
                  className="btn small"
                  onClick={() =>
                    api('asset/' + id, 'PATCH', { transcript: text })
                      .then(() => {
                        refresh()
                        notify(t('حُفظ النص', 'Text saved'))
                      })
                      .catch(showError)
                  }
                >
                  <Save />
                  {t('حفظ النص', 'Save text')}
                </button>
                <button
                  className="btn small"
                  disabled={!text}
                  onClick={() => exportText(text, sub ? 'erth.vtt' : 'erth.txt')}
                >
                  <Download />
                  {t('تصدير النص', 'Export text')}
                </button>
              </div>
            </details>
          )}
        </section>
        <section className="panel controls stack">
          <div className="row spread">
            <h3>{t('التعديلات', 'Adjustments')}</h3>
            <small>{num(steps.length)}</small>
          </div>
          {parent && <small>{t('المدخل نسخة معالجة', 'Using a processed version')}</small>}
          {!steps.length && (
            <p>
              {t(
                'اختر أداة لإضافتها إلى خطوات المعالجة.',
                'Select a tool to add it to the processing steps.',
              )}
            </p>
          )}
          <div className="edit-list">
            {steps.map((s, i) => (
              <div key={i} className={'edit-row ' + (i === index ? 'active' : '')}>
                <button onClick={() => focus(i)}>
                  {i + 1}. {opName(s.op, t)}
                </button>
                <button disabled={!i} onClick={() => move(i, -1)} title={t('أعلى', 'Up')}>
                  <ArrowUp />
                </button>
                <button
                  disabled={i === steps.length - 1}
                  onClick={() => move(i, 1)}
                  title={t('أسفل', 'Down')}
                >
                  <ArrowDown />
                </button>
                <button
                  onClick={() => {
                    put(steps.filter((_, k) => k !== i))
                    store([])
                    focus(0)
                  }}
                  aria-label={t('إزالة', 'Remove')}
                >
                  <X />
                </button>
              </div>
            ))}
          </div>
          {activeStep && <Params s={activeStep} change={update} />}
          {a.info.pages > 1 && !parent && (
            <label>
              {t('صفحة المستند', 'Page')}
              <input
                type="number"
                min="1"
                max={a.info.pages}
                value={page + 1}
                onChange={(e) => turn(Math.max(0, +e.target.value - 1))}
              />
            </label>
          )}
          <label>
            {t('صيغة التصدير', 'Export format')}
            <select value={fmt} onChange={(e) => format(e.target.value)}>
              {formats[a.kind].map((f) => (
                <option value={f} key={f}>
                  {f.toUpperCase()}
                </option>
              ))}
            </select>
          </label>
          {['jpg', 'webp', 'pdf', 'mp4', 'webm'].includes(fmt) && (
            <label>
              {t('الجودة', 'Quality')} {quality}
              <input
                type="range"
                min="10"
                max="100"
                value={quality}
                onChange={(e) => qualitySet(+e.target.value)}
              />
            </label>
          )}
          <button
            className="btn primary"
            disabled={busy}
            onClick={() => run([a], steps, fmt, { page, parent: parent || null, quality })}
          >
            <Play />
            {busy ? t('جارٍ التنفيذ', 'Processing') : t('تنفيذ وحفظ نسخة', 'Run and save')}
          </button>
          <JobList jobs={jobs} />
          <details>
            <summary>
              {t('معلومات الملف', 'File details')}
              <ChevronDown />
            </summary>
            <Facts info={a.info} />
            <DownloadBtn a={a} />
          </details>
          <a className="textlink" href={'#workflow/' + id}>
            <Workflow />
            {t('محرّر المسارات', 'Workflow editor')}
          </a>
        </section>
      </div>
      {modal === 'ai' && (
        <Dialog title={t('مساعد إرث', 'ERTH AI')} onClose={() => open('')}>
          <p>
            {t(
              'تحليل محلي بقواعد ثابتة. يقترح خطوات قابلة للمراجعة قبل التنفيذ.',
              'Local rules suggest editable steps for your review.',
            )}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              assist()
            }}
          >
            <input
              placeholder={t('مثل إزالة الخدوش أو قراءة النص', 'Try “scratches” or “read text”')}
              value={question}
              onChange={(e) => ask(e.target.value)}
              maxLength={500}
            />
            <button className="btn">{t('تحليل الأصل', 'Analyze original')}</button>
          </form>
          {answer ? (
            <>
              <Facts info={answer.info} />
              <div className="row">
                {answer.ops.map((op: string) => (
                  <span className="pill" key={op}>
                    {opName(op, t)}
                  </span>
                ))}
              </div>
              {answer.summary && (
                <>
                  <h4>{t('مقتطفات آلية من النص', 'Extractive summary')}</h4>
                  <p>{answer.summary}</p>
                  <small>{answer.tags.join(' · ')}</small>
                </>
              )}
              <button
                className="btn primary"
                onClick={() => {
                  reset()
                  put(answer.ops.map(step))
                  panel('tools')
                  mode('compare')
                  open('')
                }}
              >
                {t('اعتماد الخطوات للمراجعة', 'Review suggested steps')}
              </button>
            </>
          ) : (
            <Wait />
          )}
        </Dialog>
      )}
      {modal === 'save' && (
        <Dialog title={t('حفظ المشروع', 'Save project')} onClose={() => open('')}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              save()
            }}
          >
            <label>
              {t('اسم المشروع', 'Project name')}
              <input required maxLength={120} value={proj} onChange={(e) => title(e.target.value)} />
            </label>
            <button className="btn primary">{t('حفظ', 'Save')}</button>
          </form>
        </Dialog>
      )}
    </>
  )
}

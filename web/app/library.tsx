'use client'
import React, { useState, useMemo, useEffect } from 'react'
import {
  Heart,
  Search,
  Grid2X2,
  List,
  FolderOpen,
  FolderPlus,
  Archive,
  CheckCircle2,
  Download,
  Share2,
  Plus,
  RotateCcw,
  Trash2,
  Copy,
  ArrowUpRight,
  SlidersHorizontal,
  ScanSearch,
  FileCheck,
  Mic,
  Printer,
  GalleryHorizontalEnd,
  LockKeyhole,
  ArrowLeft,
  ArrowRight,
  Clock,
  ShieldCheck,
  BookOpen,
  Activity,
  Users,
  ImagePlus,
  Network,
  Settings,
  UploadCloud,
  Workflow,
  PencilLine,
  ArrowDown,
  ArrowUp,
  MoveRight,
  FileText,
} from 'lucide-react'
import {
  useStore,
  useLang,
  api,
  go,
  modal,
  refresh,
  notify,
  showError,
  Wait,
  Dialog,
  Title,
  Arrow,
  Jump,
  DownloadBtn,
  Media,
  Any,
  T,
  Kind,
  labels,
  nouns,
  kinds,
  icons,
  opName,
  file,
  date,
  bytes,
  num,
  saveBlob,
  useData,
  exportText,
  Step,
} from './common'
import Uploader from './upload'
import { Facts, Analysis } from './players'
import { LabCards } from './home'
import { stateName } from './processing'
import Collections from './collections'
export default function Library() {
  const route = useStore((s) => s.route)
  if (route === 'dashboard') return <Dashboard />
  if (route === 'passport') return <Passport />
  if (route === 'archive') return <Browse />
  return <Collections family={route === 'family'} />
}
export const evText = (code: string, t: T) =>
  (
    ({
      login: t('بدء جلسة', 'New session'),
      done: t('اكتمل الترميم', 'Restoration complete'),
      save: t('حُفظت المجموعة أو المشروع', 'Collection or project saved'),
      share: t('أُنشئ رابط مشاركة', 'Link created'),
      export: t('اكتمل التصدير', 'Export complete'),
      trash: t('نُقل ملف إلى السلة', 'Moved to trash'),
      upload: t('حُفظ ملف جديد', 'New upload'),
      role: t('تغيّر دور مستخدم', 'User role changed'),
      museum: t('تغيّر عرض قطعة', 'Museum item changed'),
      backup: t('جُهزت نسخة احتياطية', 'Backup prepared'),
      failed: t('تعذّرت المعالجة', 'Job failed'),
      cancelled: t('أُلغيت مهمة', 'Job cancelled'),
    }) as Any
  )[code] || code
export function Thumb({ a }: { a: Media }) {
  const I = icons[a.kind]
  return (
    <div className="thumb">
      {['image', 'document', 'video'].includes(a.kind) ? (
        <img loading="lazy" src={file(a.id) + '&thumb=1'} alt="" />
      ) : (
        <I />
      )}
    </div>
  )
}
export function Gallery({
  items,
  select,
  chosen = [],
  trash = false,
  list = false,
  actions = true,
}: {
  items: Media[]
  select?: (id: string) => void
  chosen?: string[]
  trash?: boolean
  list?: boolean
  actions?: boolean
}) {
  const { t } = useLang()
  if (!items.length)
    return (
      <div className="empty">
        <Archive />
        <p>{t('لا توجد ملفات في هذا العرض.', 'No files in this view.')}</p>
        <Jump to="labs">{t('افتح المختبرات', 'Open labs')}</Jump>
      </div>
    )
  return (
    <div className={'files ' + (list ? 'list' : '')}>
      {items.map((a) => {
        const pick = chosen.includes(a.id)
        return (
          <article key={a.id} className={'filecard ' + (pick ? 'picked' : '')}>
            <a href={'#' + (trash ? 'passport/' : a.kind === 'image' ? 'editor/' : 'studio/') + a.id}>
              <Thumb a={a} />
              <div>
                <h4 dir="auto">{a.name}</h4>
                <small>
                  {a.ext.toUpperCase()} · {bytes(a.size)}
                </small>
              </div>
            </a>
            {select && (
              <input type="checkbox" aria-label={a.name} checked={pick} onChange={() => select(a.id)} />
            )}
            {actions && (
              <div className="row">
                {trash ? (
                  <>
                    <button className="textlink" onClick={() => edit(a.id, { trash: false })}>
                      <RotateCcw />
                      {t('استعادة', 'Restore')}
                    </button>
                    <button
                      className="icon bad"
                      aria-label={t('حذف نهائي', 'Delete permanently')}
                      onClick={() => {
                        if (
                          confirm(
                            t(
                              'حذف الأصل وجميع النسخ نهائيًا؟',
                              'Permanently delete the original and all versions?',
                            ),
                          )
                        )
                          api('asset/' + a.id, 'DELETE')
                            .then(refresh)
                            .catch(showError)
                      }}
                    >
                      <Trash2 />
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      className="icon"
                      title={t('المفضلة', 'Favorite')}
                      onClick={() => edit(a.id, { favorite: !a.favorite })}
                    >
                      <Heart fill={a.favorite ? 'currentColor' : 'none'} />
                    </button>
                    <a className="icon" title={t('جواز الإرث', 'Passport')} href={'#passport/' + a.id}>
                      <FileCheck />
                    </a>
                    <button
                      className="icon"
                      title={t('نسخ', 'Copy')}
                      onClick={() =>
                        api('asset/' + a.id + '/copy', 'POST')
                          .then(refresh)
                          .catch(showError)
                      }
                    >
                      <Copy />
                    </button>
                    <button
                      title={t('نقل إلى السلة', 'Trash')}
                      className="icon"
                      onClick={() => edit(a.id, { trash: true })}
                    >
                      <Trash2 />
                    </button>
                  </>
                )}
              </div>
            )}
          </article>
        )
      })}
    </div>
  )
}
export async function edit(id: string, value: Any) {
  try {
    const res = await api('asset/' + id, 'PATCH', value)
    refresh()
    return res
  } catch (e) {
    showError(e)
  }
}
export async function bulk(mode: 'pdf' | 'zip' | 'slideshow', items: string[]) {
  try {
    const data = await api(mode, 'POST', { items }, true)
    saveBlob(data, mode === 'slideshow' ? 'ERTH.mp4' : 'ERTH.' + mode)
    refresh()
  } catch (e) {
    showError(e)
  }
}
function Browse() {
  const { t } = useLang(),
    { id, me } = useStore()
  const [q, query] = useState(() => {
      try {
        return decodeURIComponent(id)
      } catch {
        return ''
      }
    }),
    [kind, filter] = useState(''),
    [sort, order] = useState('new'),
    [segment, choose] = useState('all'),
    [list, layout] = useState(false),
    [offset, page] = useState(0),
    [picked, pick] = useState<string[]>([]),
    [similar, match] = useState(''),
    [dialog, open] = useState('')
  const [history, record] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage['history' + me?.id] || '[]')
    } catch {
      return []
    }
  })
  const { data, error } = useData(
    'library?' +
      new URLSearchParams({
        q,
        kind,
        sort,
        similar,
        offset: String(offset),
        limit: '48',
        trash: String(segment === 'trash'),
        favorite: String(segment === 'fav'),
      }),
    true,
    220,
  )
  function reset() {
    page(0)
    pick([])
    match('')
  }
  function remember() {
    if (!q.trim()) return
    const h = Array.from(new Set([q, ...history])).slice(0, 8)
    record(h)
    localStorage['history' + me?.id] = JSON.stringify(h)
  }
  function select(key: string) {
    pick(picked.includes(key) ? picked.filter((k) => k !== key) : [...picked, key])
  }
  async function batch(meta: Any) {
    for (const k of picked) {
      if (!(await edit(k, meta))) return
    }
    reset()
  }
  return (
    <>
      <Title
        title={t('أرشيفي الخاص', 'Private archive')}
        sub={t(
          'ابحث في الأسماء والوسوم والأماكن والتواريخ والنصوص المستخرجة.',
          'Search names, tags, places, dates and transcripts.',
        )}
      >
        <button className="btn primary" onClick={() => open('upload')}>
          <UploadCloud />
          {t('رفع ملفات', 'Upload files')}
        </button>
      </Title>
      <div className="panel filterbar row">
        <div className="searchbox">
          <Search />
          <input
            type="search"
            list="recent"
            placeholder={t('ابحث في الأرشيف…', 'Search archive…')}
            value={q}
            onChange={(e) => {
              query(e.target.value)
              reset()
            }}
            onBlur={remember}
            onKeyDown={(e) => e.key === 'Enter' && remember()}
          />
          <datalist id="recent">
            {history.map((v) => (
              <option value={v} key={v} />
            ))}
          </datalist>
        </div>
        <select
          aria-label={t('نوع الملف', 'File type')}
          value={kind}
          onChange={(e) => {
            filter(e.target.value)
            reset()
          }}
        >
          <option value="">{t('كل الأنواع', 'All media')}</option>
          {kinds.map((k) => (
            <option value={k} key={k}>
              {nouns(t)[k]}
            </option>
          ))}
        </select>
        <select
          aria-label={t('ترتيب', 'Sort')}
          value={sort}
          onChange={(e) => {
            order(e.target.value)
            reset()
          }}
        >
          {[
            ['new', t('الأحدث', 'Newest')],
            ['old', t('الأقدم', 'Oldest')],
            ['name', t('الاسم', 'Name')],
            ['size', t('الحجم', 'Size')],
          ].map(([k, l]) => (
            <option value={k} key={k}>
              {l}
            </option>
          ))}
        </select>
        <button className="icon" title={t('طريقة العرض', 'View mode')} onClick={() => layout(!list)}>
          {list ? <Grid2X2 /> : <List />}
        </button>
      </div>
      <div className="row chips spread">
        <div className="tabs">
          {[
            ['all', t('كل الملفات', 'All files')],
            ['fav', t('المفضلة', 'Favorites')],
            ['trash', t('سلة المحذوفات', 'Trash')],
          ].map(([k, l]) => (
            <button
              key={k}
              className={segment === k ? 'active' : ''}
              onClick={() => {
                choose(k)
                reset()
              }}
            >
              {l}
            </button>
          ))}
        </div>
        <div className="row">
          {similar && (
            <button className="textlink" onClick={reset}>
              {t('إلغاء التشابه', 'Clear similarity')}
            </button>
          )}
          <small>
            {num(data?.total || 0)} {t('ملف', 'files')}
          </small>
          {data?.items.length > 0 && (
            <button
              className="textlink"
              onClick={() => pick(picked.length ? [] : data.items.map((a: Media) => a.id))}
            >
              {picked.length ? t('إلغاء التحديد', 'Deselect') : t('تحديد الصفحة', 'Select page')}
            </button>
          )}
        </div>
      </div>
      {picked.length > 0 && (
        <div className="batch row panel">
          <b>{num(picked.length)}</b>
          {segment !== 'trash' ? (
            <>
              <button onClick={() => bulk('zip', picked)}>
                <Download /> ZIP
              </button>
              <button onClick={() => bulk('pdf', picked)}>
                <FileText /> PDF
              </button>
              <button
                onClick={() => {
                  const folder = prompt(t('اسم المجلد، اتركه فارغًا للإزالة', 'Folder name, blank to clear'))
                  if (folder != null) batch({ folder })
                }}
              >
                <FolderOpen /> {t('نقل', 'Move')}
              </button>
              <button
                onClick={() => {
                  sessionStorage.groupitems = JSON.stringify(picked)
                  go('albums/new')
                }}
              >
                <FolderPlus /> {t('ألبوم', 'Album')}
              </button>
              <button
                onClick={() => {
                  sessionStorage.workflowitems = JSON.stringify(picked)
                  go('workflow/batch')
                }}
              >
                <Workflow /> {t('معالجة جماعية', 'Batch')}
              </button>
              {picked.length === 1 && (
                <button
                  onClick={() => {
                    const key = picked[0]
                    reset()
                    query('')
                    match(key)
                  }}
                >
                  <ScanSearch /> {t('ملفات مشابهة', 'Similar files')}
                </button>
              )}
              <button onClick={() => batch({ trash: true })}>
                <Trash2 /> {t('للسلة', 'Trash')}
              </button>
            </>
          ) : (
            <button onClick={() => batch({ trash: false })}>{t('استعادة', 'Restore')}</button>
          )}
        </div>
      )}
      {!data || error ? (
        <Wait error={error} />
      ) : (
        <Gallery items={data.items} select={select} chosen={picked} list={list} trash={segment === 'trash'} />
      )}
      {data?.total > 48 && (
        <div className="row chips">
          <button className="btn" disabled={!offset} onClick={() => page(offset - 48)}>
            {t('السابق', 'Previous')}
          </button>
          <button className="btn" disabled={data.total <= offset + 48} onClick={() => page(offset + 48)}>
            {t('التالي', 'Next')}
          </button>
        </div>
      )}
      {dialog === 'upload' && (
        <Dialog title={t('إضافة ملفات', 'Add files')} onClose={() => open('')}>
          <Uploader done={() => open('')} />
        </Dialog>
      )}
    </>
  )
}
function Dashboard() {
  const { t } = useLang(),
    { me } = useStore()
  const { data: d, error } = useData('dashboard')
  const active = d?.jobs.filter((j: Any) => ['running', 'queued'].includes(j.state)).length
  useEffect(() => {
    if (!active) return
    const timer = setInterval(refresh, 3000)
    return () => clearInterval(timer)
  }, [active])
  if (!d || error) return <Wait error={error} />
  const count = kinds.reduce((total, k) => total + (d.kinds[k] || 0), 0)
  return (
    <>
      <Title
        title={t('مرحبًا، ', 'Welcome, ') + (me?.role === 'guest' ? t('ضيف إرث', 'guest') : me?.name)}
        sub={t('كل ذكرى تحفظها اليوم تصبح جزءًا من حكاية الغد.', 'A place to keep the stories that matter.')}
      >
        <Jump primary to="labs">
          {t('بدء مشروع', 'New project')}
        </Jump>
      </Title>
      {me?.role === 'guest' && (
        <div className="note row">
          <LockKeyhole />
          {t(
            'جلسة ضيف لسبعة أيام. أنشئ حسابك قبل انتهائها لحفظ أرشيفك.',
            'Seven-day guest session. Register now to keep your archive.',
          )}
          <button className="textlink" onClick={() => modal('register')}>
            {t('إنشاء حساب', 'Register')}
          </button>
        </div>
      )}
      <div className="dashstats">
        {[
          [t('ملفات محفوظة', 'Files'), num(count)],
          [t('نسخ معالجة', 'Versions'), num(d.versions)],
          [t('مهام جارية', 'Active jobs'), num(active)],
          [t('المساحة المستخدمة', 'Storage used'), bytes(d.used)],
        ].map(([label, n]) => (
          <article key={label} className="panel">
            <small>{label}</small>
            <strong>{n}</strong>
          </article>
        ))}
      </div>
      <div className="section-title row spread">
        <h2>{t('آخر الملفات', 'Recent files')}</h2>
        <a className="textlink" href="#archive">
          {t('الأرشيف', 'Archive')}
          <Arrow />
        </a>
      </div>
      <Gallery items={d.recent.slice(0, 4)} actions={false} />
      <div className="split">
        <section className="panel stack">
          <h3>{t('توزيع الوسائط', 'Media breakdown')}</h3>
          {kinds.map((k) => (
            <a href="#archive" className="dist" key={k}>
              <span>{nouns(t)[k]}</span>
              <progress value={d.kinds[k] || 0} max={Math.max(1, count)} />
              <span>{num(d.kinds[k] || 0)}</span>
            </a>
          ))}
          <small>
            {t('آخر تصدير احتياطي', 'Last backup prepared')} ·{' '}
            {d.backup ? date(d.backup) : t('لم يُصدّر بعد', 'None yet')}
          </small>
          <a className="textlink" href="/api/backup" download>
            {t('تنزيل نسخة احتياطية', 'Download backup')}
            <Download />
          </a>
        </section>
        <section className="panel stack">
          <h3>{t('النشاط الأخير', 'Recent activity')}</h3>
          {d.events.slice(0, 5).map((e: Any) => (
            <div className="row spread" key={e.id}>
              <span>{evText(e.code, t)}</span>
              <small>{date(e.created)}</small>
            </div>
          ))}
          <Jump to="notifications">{t('جميع الإشعارات', 'All notifications')}</Jump>
        </section>
      </div>
      {d.recent.find((a: Media) => a.info.brightness < 90) && (
        <a className="note row" href={'#studio/' + d.recent.find((a: Media) => a.info.brightness < 90).id}>
          <Activity />
          {t(
            'رصدنا صورة منخفضة الإضاءة. راجع اقتراحات المساعد.',
            'Low brightness detected. Review local suggestions.',
          )}
          <Arrow />
        </a>
      )}
      {d.favorites.length > 0 && (
        <>
          <h3>{t('المفضلة', 'Favorites')}</h3>
          <Gallery items={d.favorites} actions={false} />
        </>
      )}
      <div className="section-title row spread">
        <h2>{t('المختبرات', 'Labs')}</h2>
        <Jump to="albums">{t('مشاريعي', 'Projects')}</Jump>
      </div>
      <LabCards />
    </>
  )
}
export function ShareDialog({ payload, close }: { payload: Any; close: () => void }) {
  const { t } = useLang(),
    me = useStore((s) => s.me),
    [hours, time] = useState(24),
    [link, set] = useState(''),
    [issue, fail] = useState('')
  return (
    <Dialog title={t('مشاركة مؤقتة', 'Temporary link')} onClose={close}>
      {me?.role === 'guest' ? (
        <>
          <p>{t('تحتاج إلى حساب مسجّل لإنشاء رابط.', 'Register to create a link.')}</p>
          <button
            className="btn"
            onClick={() => {
              close()
              modal('register')
            }}
          >
            {t('إنشاء حساب', 'Register')}
          </button>
        </>
      ) : link ? (
        <>
          <input type="text" readOnly dir="ltr" value={link} onFocus={(e) => e.target.select()} />
          <button
            className="btn primary"
            onClick={() =>
              navigator.clipboard
                .writeText(link)
                .then(() => notify(t('تم النسخ', 'Copied')))
                .catch(showError)
            }
          >
            {t('نسخ الرابط', 'Copy link')}
          </button>
          <a className="textlink" href={link} target="_blank" rel="noopener">
            {t('معاينة الرابط', 'Preview')}
          </a>
        </>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            try {
              const x = await api('share', 'POST', { ...payload, hours })
              set(location.origin + '/#view/' + x.key)
              refresh()
            } catch {
              fail(t('تعذرت المشاركة. راجع صلاحياتك.', 'Sharing failed. Check permissions.'))
            }
          }}
        >
          <p>
            {t(
              'أي شخص لديه الرابط يمكنه مشاهدة الملفات وتنزيلها بما فيها البيانات المضمّنة. روابط الألبومات تعرض الأصول وتشمل أي إضافات لاحقة. يمكنك إلغاء الرابط من الإعدادات. الروابط المحلية تعمل على هذا الجهاز فقط.',
              'Anyone with the link can view and download files, including embedded metadata. Albums share originals and future additions. Revoke links in settings. Local links only work on this computer.',
            )}
          </p>
          <label>
            {t('مدة الصلاحية بالساعات', 'Expiry in hours')}
            <input
              type="number"
              required
              min={1}
              max={720}
              value={hours}
              onChange={(e) => time(+e.target.value)}
            />
          </label>
          <button className="btn primary">{t('إنشاء رابط', 'Create link')}</button>
          {issue && <p className="bad">{issue}</p>}
        </form>
      )}
    </Dialog>
  )
}
function Passport() {
  const { t } = useLang(),
    { id, me } = useStore(),
    { data: a, error } = useData('asset/' + id)
  const [sharing, share] = useState<Any>(),
    [proof, verify] = useState<boolean>(),
    [editing, change] = useState(false)
  const fields: Record<string, string> = {
    name: t('الاسم', 'Name'),
    source: t('المصدر', 'Source'),
    date: t('التاريخ الأصلي', 'Original date'),
    place: t('المكان', 'Place'),
    rights: t('حقوق الاستخدام', 'Usage rights'),
    tags: t('الوسوم', 'Tags'),
    folder: t('المجلد', 'Folder'),
    notes: t('حكاية الملف', 'Story'),
  }
  if (!a || error) return <Wait error={error} />
  return (
    <>
      <Title
        title={t('جواز الإرث الرقمي', 'ERTH Digital Passport')}
        sub={t('سجل الأصل والنسخ المشتقة', 'Original and derivative records')}
      >
        <button className="btn" onClick={() => window.print()}>
          <Printer />
          {t('طباعة أو حفظ PDF', 'Print or save PDF')}
        </button>
        <Jump primary to={'studio/' + id}>
          {t('المختبر', 'Studio')}
        </Jump>
      </Title>
      <article className="panel passport stack">
        <div className="row spread">
          <div>
            <small>ERTH · {a.id}</small>
            <h2 dir="auto">{a.name}</h2>
            <p>
              {me?.name} · {date(a.created)} · {a.ext.toUpperCase()} · {bytes(a.size)}
            </p>
            <small>
              <LockKeyhole />{' '}
              {t(
                'خاص بالحساب. افحص روابط المشاركة في الإعدادات.',
                'Private to your account. Review share links in settings.',
              )}
            </small>
          </div>
          <img src={'/api/qr/' + id} alt="QR" width="124" height="124" />
        </div>
        <div className="row screen">
          <button className="btn" onClick={() => change(!editing)}>
            <PencilLine />
            {t('تعديل البيانات', 'Edit metadata')}
          </button>
          <DownloadBtn a={a} />
          <button className="btn" onClick={() => share({ asset: id })}>
            <Share2 />
            {t('مشاركة الأصل', 'Share original')}
          </button>
        </div>
        {editing ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              if (await edit(id, Object.fromEntries(new FormData(e.currentTarget)))) {
                change(false)
                notify(t('حُفظت البيانات', 'Saved'))
              }
            }}
          >
            <div className="formgrid">
              {Object.entries(fields).map(([key, l]) => (
                <label key={key}>
                  {l}
                  {key === 'notes' ? (
                    <textarea name={key} defaultValue={a[key]} />
                  ) : (
                    <input
                      name={key}
                      type="text"
                      required={key === 'name'}
                      defaultValue={a[key]}
                      maxLength={key === 'date' ? 32 : key === 'folder' ? 100 : key === 'place' ? 128 : 200}
                    />
                  )}
                </label>
              ))}
            </div>
            <button className="btn primary">{t('حفظ', 'Save')}</button>
          </form>
        ) : (
          <div className="formgrid">
            {Object.entries(fields)
              .slice(1)
              .map(([k, l]) => (
                <div key={k}>
                  <small>{l}</small>
                  <p>{a[k] || t('غير موثّق', 'Unrecorded')}</p>
                </div>
              ))}
          </div>
        )}
        <Facts info={a.info} />
        {a.info.exif && Object.keys(a.info.exif).length > 0 && (
          <code dir="ltr">EXIF {JSON.stringify(a.info.exif)}</code>
        )}
        <code dir="ltr">SHA-256 · {a.sha}</code>
        <p>
          {t(
            'البصمة تتحقق من سلامة البايتات منذ الحفظ. لا تثبت صحة القصة أو تاريخ الالتقاط.',
            'The digest checks file integrity since upload. It cannot authenticate the story or capture date.',
          )}
        </p>
        <div className="row screen">
          <button
            className="btn"
            onClick={() =>
              api('asset/' + id + '/verify', 'POST')
                .then((x) => verify(x.ok))
                .catch(showError)
            }
          >
            <ShieldCheck />
            {t('تحقق من الأصل', 'Check original')}
          </button>
          {proof !== undefined && (
            <b>{proof ? t('البصمة متطابقة', 'Digest matches') : t('البصمة غير متطابقة', 'Mismatch')}</b>
          )}
        </div>
      </article>
      <h2 className="chips">{t('سجل المعالجة', 'Processing history')}</h2>
      {a.versions.length === 0 && <p>{t('لم تُنشأ نسخ مشتقة بعد.', 'No versions yet.')}</p>}
      {a.versions.map((v: Any) => (
        <article className="panel stack version" key={v.id}>
          <h3>
            {date(v.created)} · {v.ext.toUpperCase()} · {bytes(v.size)}
          </h3>
          <code dir="ltr">
            {v.id} · SHA-256 {v.sha}
          </code>
          <div className="row">
            {v.steps.map((s: Step, i: number) => (
              <span className="pill" key={i}>
                {opName(s.op, t)} {s.value}{' '}
                {s.x != null && ['crop', 'repair'].includes(s.op) ? ' · X ' + s.x + ' Y ' + s.y : ''}
              </span>
            ))}
          </div>
          <Analysis info={v.report} />
          <div className="row screen">
            {a.kind === 'image' && !v.report.design && v.ext !== 'pdf' && (
              <Jump primary to={'editor/' + id + '/' + v.id}>
                {t('تحرير النسخة المرمّمة', 'Edit restored photo')}
              </Jump>
            )}
            {v.report.design && (
              <Jump primary to={'editor/' + id + '/' + v.id}>
                {t('استئناف التصميم', 'Edit layers')}
              </Jump>
            )}
            <DownloadBtn a={a} v={v} />
            <button className="btn" onClick={() => share({ asset: id, version: v.id })}>
              <Share2 />
              {t('مشاركة النسخة', 'Share version')}
            </button>
            <button
              className="textlink"
              onClick={() => exportText(JSON.stringify(v, null, 2), 'ERTH-report.json')}
            >
              {t('تقرير مفصّل', 'Detailed report')}
            </button>
          </div>
        </article>
      ))}
      {sharing && <ShareDialog close={() => share(undefined)} payload={sharing} />}
    </>
  )
}

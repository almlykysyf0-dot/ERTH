'use client'
import { useState } from 'react'
import {
  Plus,
  ArrowUp,
  ArrowDown,
  Edit3,
  Trash2,
  Users,
  Download,
  Share2,
  BookOpen,
  Network,
  CalendarDays,
  Image,
  Mic,
  LockKeyhole,
  FolderPlus,
  MapPin,
  FileDown,
  Printer,
  Film,
} from 'lucide-react'
import {
  useStore,
  useLang,
  Title,
  Any,
  Media,
  T,
  api,
  go,
  useData,
  refresh,
  notify,
  Wait,
  Dialog,
  showError,
  Arrow,
  Jump,
  date,
  exportText,
} from './common'
import { Gallery, ShareDialog, bulk } from './library'
function kindLabel(k: string, t: T) {
  return (
    {
      album: t('ألبوم', 'Album'),
      exhibit: t('معرض', 'Exhibition'),
      project: t('مشروع', 'Project'),
      family: t('أرشيف عائلي', 'Family archive'),
      event: t('حدث', 'Event'),
      person: t('شخص', 'Person'),
      story: t('ذكرى', 'Story'),
      workflow: t('مسار', 'Workflow'),
    } as Any
  )[k]
}
export default function Collections({ family }: { family: boolean }) {
  const { t } = useLang(),
    { id, home } = useStore()
  const [rendering, render] = useState(false)
  const { data: rows, error } = useData('records'),
    { data: lib, error: libError } = useData('library?limit=500')
  const blank = (kind: string) => ({ kind, items: [] as string[], details: {}, name: '' })
  const [form, open] = useState<Any | null>(() =>
    id === 'new' ? { ...blank('album'), items: JSON.parse(sessionStorage.groupitems || '[]') } : null,
  )
  const [sharing, share] = useState(''),
    [selected, choose] = useState<string>(id === 'new' ? '' : id)
  const [query, search] = useState('')
  if (!rows || !lib || error || libError) return <Wait error={error || libError} />
  const groups = (rows as Any[]).filter((r) =>
    family
      ? ['family', 'event', 'person', 'story'].includes(r.kind)
      : ['album', 'project', 'exhibit', 'workflow'].includes(r.kind),
  )
  const picked = groups.find((r) => r.id === selected)
  const members = groups.filter((g) => g.kind === 'person'),
    events = groups
      .filter((g) => g.kind === 'event' || g.kind === 'story')
      .sort((a, b) => String(a.details.date || '').localeCompare(b.details.date || ''))
  const assets = (ids: string[]) => ids.map((k) => lib.items.find((a: Media) => a.id === k)).filter(Boolean)
  const membersForMovie: Media[] = picked ? assets(picked.items) : []
  const movieFrames = membersForMovie.filter((x) => x.kind === 'image').length
  const canRender =
    home.services.ffmpeg &&
    picked?.items.length === membersForMovie.length &&
    movieFrames > 0 &&
    movieFrames <= 24 &&
    membersForMovie.every((a) => ['audio', 'image'].includes(a.kind)) &&
    membersForMovie.length - movieFrames <= 1
  function branch(r: Any, seen: string[]): React.ReactNode {
    if (seen.includes(r.id)) return null
    const kids = members.filter((p) => p.details.parent === r.id)
    return (
      <li key={r.id}>
        <button className={selected === r.id ? 'active' : ''} onClick={() => choose(r.id)}>
          <Users />
          {r.name}
        </button>
        {kids.length > 0 && <ul>{kids.map((c) => branch(c, [...seen, r.id]))}</ul>}
      </li>
    )
  }
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!form) return
    const data = Object.fromEntries(new FormData(e.currentTarget))
    const { name, ...details } = data
    let parent = details.parent
    for (let i = 0; parent && i <= members.length; i++) {
      if (parent === form.id) {
        notify(t('لا يمكن ربط الشخص بأحد أحفاده.', 'A descendant cannot be a parent.'), true)
        return
      }
      parent = members.find((p) => p.id === parent)?.details.parent
    }
    try {
      const result = await api('records' + (form.id ? '/' + form.id : ''), form.id ? 'PUT' : 'POST', {
        name,
        kind: form.kind,
        items: form.items,
        details: { ...form.details, ...details },
      })
      sessionStorage.removeItem('groupitems')
      choose(result.id)
      open(null)
      refresh()
    } catch (e) {
      showError(e)
    }
  }
  function swap(i: number, d: number) {
    if (!form) return
    const items = [...form.items]
    ;[items[i], items[i + d]] = [items[i + d], items[i]]
    open({ ...form, items })
  }
  return (
    <>
      <Title
        title={
          family ? t('الذاكرة العائلية', 'Family memory') : t('الألبومات والمشاريع', 'Albums and projects')
        }
        sub={t(
          'خاص بك افتراضيًا. اربط الملفات بالحكاية التي تنتمي إليها.',
          'Private by default. Connect your files to their story.',
        )}
      >
        {(family ? ['person', 'event', 'story', 'family'] : ['album', 'exhibit']).map((k, i) => (
          <button className={'btn ' + (!i ? 'primary' : '')} key={k} onClick={() => open(blank(k))}>
            <Plus />
            {kindLabel(k, t)}
          </button>
        ))}
      </Title>
      {family && (
        <>
          <div className="row note">
            <LockKeyhole />
            {t('احصل على موافقة أصحاب الذكريات قبل تسجيلهم.', 'Get consent before recording anyone.')}
            <a href="#lab/audio" className="textlink">
              <Mic />
              {t('تسجيل قصة', 'Record story')}
            </a>
            <button className="textlink" onClick={() => window.print()}>
              <Printer />
              {t('كتاب الذكريات', 'Memory book')}
            </button>
          </div>
          <div className="split">
            <section className="panel stack">
              <h3>
                <Network /> {t('شجرة العائلة', 'Family tree')}
              </h3>
              {members.length ? (
                <div className="tree">
                  <ul>
                    {members
                      .filter((r) => !members.some((p) => p.id === r.details.parent))
                      .map((r) => branch(r, []))}
                  </ul>
                </div>
              ) : (
                <p>
                  {t(
                    'أضف أول فرد، ثم اربط كل فرد جديد بأحد والديه.',
                    'Add the first person, then link new relatives to a parent.',
                  )}
                </p>
              )}
            </section>
            <section className="panel stack">
              <h3>
                <CalendarDays /> {t('خطّ الذكريات', 'Timeline')}
              </h3>
              {events.map((e) => (
                <button key={e.id} className="event" onClick={() => choose(e.id)}>
                  <small>
                    {e.details.date} · {e.details.place}
                  </small>
                  <h4>{e.name}</h4>
                  <p>{e.details.notes}</p>
                </button>
              ))}
              {!events.length && (
                <p>
                  {t(
                    'أضف حدثًا أو ذكرى لترتيب الحكايات حسب التاريخ.',
                    'Add a dated memory or event to start the timeline.',
                  )}
                </p>
              )}
            </section>
          </div>
        </>
      )}
      <div className="coll-layout">
        <div className="panel stack groupnames">
          <h3>{t('المجموعات', 'Collections')}</h3>
          {groups.map((r) => (
            <button key={r.id} className={r.id === selected ? 'chosen' : ''} onClick={() => choose(r.id)}>
              <small>{kindLabel(r.kind, t)}</small>
              <b>{r.name}</b>
            </button>
          ))}
          {!groups.length && <p>{t('لا توجد مجموعات بعد.', 'No collections yet.')}</p>}
        </div>
        {picked ? (
          <article className="panel stack">
            <div className="row spread">
              <h2>{picked.name}</h2>
              <div className="row screen">
                <button className="icon" title={t('تعديل', 'Edit')} onClick={() => open(picked)}>
                  <Edit3 />
                </button>
                <button
                  title={t('حذف المجموعة', 'Delete collection')}
                  className="icon bad"
                  onClick={() => {
                    if (
                      confirm(
                        t(
                          'حذف المجموعة مع الإبقاء على الملفات؟',
                          'Delete the collection and keep its files?',
                        ),
                      )
                    )
                      api('records/' + picked.id, 'DELETE')
                        .then(() => {
                          choose('')
                          refresh()
                        })
                        .catch(showError)
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            </div>
            <p>
              {picked.details.date} {picked.details.place} {picked.details.notes}
            </p>
            <div className="row screen">
              {picked.kind === 'project' && picked.items[0] && (
                <button
                  className="btn primary"
                  onClick={() => {
                    sessionStorage.erthProject = picked.id
                    go('studio/' + picked.items[0])
                  }}
                >
                  {t('استعادة المشروع', 'Reopen project')}
                  <Arrow />
                </button>
              )}
              {picked.kind === 'workflow' && (
                <Jump to={'workflow/template/' + picked.id}>{t('فتح المسار', 'Open workflow')}</Jump>
              )}
              {['album', 'exhibit'].includes(picked.kind) && !!picked.items.length && (
                <button className="btn" onClick={() => share(picked.id)}>
                  <Share2 />
                  {t('مشاركة', 'Share')}
                </button>
              )}
              {canRender && (
                <button
                  className="btn"
                  disabled={rendering}
                  title={t(
                    '٣ ثوانٍ لكل صورة مع مسار صوت اختياري',
                    '3 seconds per photo with optional album audio',
                  )}
                  onClick={async () => {
                    render(true)
                    try {
                      await bulk('slideshow', picked.items)
                    } finally {
                      render(false)
                    }
                  }}
                >
                  <Film />
                  {rendering
                    ? t('جارٍ إنتاج الفيديو…', 'Rendering…')
                    : t('فيديو الألبوم', 'Album movie')} · {movieFrames * 3} s
                </button>
              )}
              {!!picked.items.length && (
                <button className="btn" onClick={() => bulk('zip', picked.items)}>
                  <Download /> ZIP
                </button>
              )}
              {assets(picked.items).length > 0 &&
                assets(picked.items).every((a: Media) => ['image', 'document'].includes(a.kind)) && (
                  <button className="btn" onClick={() => bulk('pdf', picked.items)}>
                    <FileDown /> PDF
                  </button>
                )}
            </div>
            <Gallery items={assets(picked.items)} actions={false} />
          </article>
        ) : (
          <div className="empty">
            <BookOpen />
            <p>
              {t(
                'أنشئ مجموعة أو اختر واحدة لرؤية محتوياتها.',
                'Create a collection or select one to view it.',
              )}
            </p>
          </div>
        )}
      </div>
      {form && (
        <Dialog title={kindLabel(form.kind, t)} onClose={() => open(null)} wide>
          <form onSubmit={save}>
            <div className="formgrid">
              <label>
                {t('الاسم', 'Name')}
                <input type="text" name="name" required maxLength={120} defaultValue={form.name} />
              </label>
              {family && (
                <>
                  <label>
                    {t('التاريخ', 'Date')}
                    <input type="date" name="date" defaultValue={form.details.date} />
                  </label>
                  <label>
                    {t('المكان', 'Place')}
                    <input type="text" name="place" defaultValue={form.details.place} maxLength={120} />
                  </label>
                  {form.kind === 'person' && (
                    <label>
                      {t('الأب أو الأم', 'Parent')}
                      <select name="parent" defaultValue={form.details.parent}>
                        <option value="">—</option>
                        {members
                          .filter((m) => m.id !== form.id)
                          .map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                </>
              )}
            </div>
            <label>
              {t('الوصف', 'Description')}
              <textarea maxLength={12000} name="notes" defaultValue={form.details.notes} />
            </label>
            {!['workflow', 'project'].includes(form.kind) && (
              <>
                <input
                  type="search"
                  placeholder={t('ربط ملفات من الأرشيف', 'Attach archive files')}
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
                <div className="chooser">
                  {lib.items
                    .filter((a: Media) => a.name.toLowerCase().includes(query.toLowerCase()))
                    .map((a: Media) => (
                      <label key={a.id}>
                        <input
                          type="checkbox"
                          checked={form.items.includes(a.id)}
                          onChange={(e) =>
                            open({
                              ...form,
                              items: e.target.checked
                                ? [...form.items, a.id]
                                : form.items.filter((k: string) => k !== a.id),
                            })
                          }
                        />
                        {a.name}
                      </label>
                    ))}
                </div>
                {assets(form.items).map((a: Media, i: number) => (
                  <div className="row" key={a.id}>
                    {i + 1}. {a.name}
                    <button disabled={i === 0} type="button" onClick={() => swap(i, -1)}>
                      <ArrowUp />
                    </button>
                    <button type="button" disabled={i === form.items.length - 1} onClick={() => swap(i, 1)}>
                      <ArrowDown />
                    </button>
                  </div>
                ))}
              </>
            )}
            <button className="btn primary">{t('حفظ', 'Save')}</button>
          </form>
        </Dialog>
      )}
      {sharing && <ShareDialog payload={{ record: sharing }} close={() => share('')} />}
    </>
  )
}

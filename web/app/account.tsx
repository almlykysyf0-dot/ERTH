'use client'
import React, { useState, useEffect } from 'react'
import {
  useStore,
  useLang,
  useData,
  init,
  set,
  refresh,
  api,
  lang,
  theme,
  go,
  modal,
  notify,
  showError,
  Dialog,
  Title,
  Wait,
  date,
  Any,
  num,
  bytes,
  Jump,
  Arrow,
  exportText,
} from './common'
import { evText } from './library'
import { stateName } from './processing'
import {
  Download,
  ShieldCheck,
  LockKeyhole,
  Trash2,
  Bell,
  LogOut,
  Save,
  Settings,
  ExternalLink,
  CheckCircle2,
  Server,
  EyeOff,
  Eye,
  RefreshCw,
  UserRound,
} from 'lucide-react'
import { EnhancementLink } from './enhancementTasks'
export default function Account() {
  const { route } = useStore()
  return route === 'admin' ? <Admin /> : route === 'notifications' ? <Feed /> : <SettingsPage />
}
function Feed() {
  const { t } = useLang(),
    { data: d, error } = useData('dashboard')
  useEffect(() => {
    if (!d?.jobs.some((j: Any) => ['queued', 'running'].includes(j.state))) return
    const id = setInterval(refresh, 3000)
    return () => clearInterval(id)
  }, [d])
  if (!d || error) return <Wait error={error} />
  return (
    <>
      <Title title={t('مركز الإشعارات', 'Notifications')}>
        <button className="btn" onClick={() => api('seen', 'POST').then(refresh).catch(showError)}>
          <CheckCircle2 />
          {t('تعيين الكل كمقروء', 'Mark all read')}
        </button>
      </Title>
      <div className="split">
        <article className="panel stack">
          <h3>{t('النشاط', 'Activity')}</h3>
          {d.events.map((e: Any) => (
            <div className="row spread" key={e.id}>
              <span>
                {!e.seen && <em>● </em>}
                {evText(e.code, t)}
              </span>
              <small>{date(e.created)}</small>
            </div>
          ))}
        </article>
        <article className="panel stack">
          <h3>{t('حالة المهام', 'Job status')}</h3>
          {!d.jobs.length && <p>{t('لا توجد عمليات بعد.', 'No jobs yet.')}</p>}
          {d.jobs.map((j: Any) => (
            <div className="row spread" key={j.id}>
              <span>
                {stateName(j.state, t)} · {date(j.created)}
                <EnhancementLink id={j.id} />
              </span>
              {['running', 'queued'].includes(j.state) ? (
                <button
                  className="btn small"
                  onClick={() =>
                    api('job/' + j.id, 'DELETE')
                      .then(refresh)
                      .catch(showError)
                  }
                >
                  {t('إلغاء', 'Cancel')}
                </button>
              ) : (
                <a href={'#studio/' + j.asset + '/' + (j.result || 'original')} className="textlink">
                  {t('فتح', 'Open')}
                  <Arrow />
                </a>
              )}
            </div>
          ))}
        </article>
      </div>
    </>
  )
}
function SettingsPage() {
  const { t, en } = useLang(),
    { data, error } = useData('account'),
    { me, theme: mode, home } = useStore()
  const [erase, confirm] = useState(false)
  if (!data || error || !me) return <Wait error={error} />
  async function exit(data?: Any) {
    try {
      await api(data ? 'account' : 'auth/logout', data ? 'DELETE' : 'POST', data)
      localStorage.removeItem('history' + me?.id)
      sessionStorage.removeItem('groupitems')
      sessionStorage.removeItem('workflowitems')
      set({ me: null })
      go('home')
      await init()
    } catch (e) {
      showError(e)
    }
  }
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const d = new FormData(e.currentTarget)
    const settings = {
      quality: Number(d.get('quality')),
      performance: d.get('performance'),
      lang: d.get('language'),
      theme: d.get('theme'),
    }
    try {
      const updated = await api('account', 'PATCH', { name: d.get('name'), settings })
      set({ me: updated })
      lang(settings.lang === 'en')
      theme(String(settings.theme))
      refresh()
      notify(t('حُفظت الإعدادات', 'Settings saved'))
    } catch (e) {
      showError(e)
    }
  }
  return (
    <>
      <Title
        title={t('الحساب والإعدادات', 'Account and settings')}
        sub={me.email || t('أرشيف ضيف مؤقت', 'Temporary guest archive')}
      >
        {me.role === 'guest' ? (
          <button className="btn primary" onClick={() => modal('register')}>
            {t('إنشاء حساب', 'Register')}
          </button>
        ) : (
          <button className="btn" onClick={() => exit()}>
            <LogOut />
            {t('تسجيل الخروج', 'Sign out')}
          </button>
        )}
      </Title>
      <div className="split">
        <form className="panel stack" onSubmit={save} key={mode + en}>
          <h3>{t('الملف والتفضيلات', 'Profile and preferences')}</h3>
          <label>
            {t('اسم العرض', 'Display name')}
            <input name="name" type="text" required maxLength={80} defaultValue={me.name} />
          </label>
          <div className="formgrid">
            <label>
              {t('اللغة', 'Language')}
              <select name="language" defaultValue={en ? 'en' : 'ar'}>
                <option value="ar">العربية</option>
                <option value="en">English</option>
              </select>
            </label>
            <label>
              {t('المظهر', 'Theme')}
              <select name="theme" defaultValue={mode}>
                <option value="dark">{t('ليلي', 'Dark')}</option>
                <option value="light">{t('نهاري', 'Light')}</option>
                <option value="system">{t('النظام', 'System')}</option>
              </select>
            </label>
          </div>
          <label>
            {t('جودة التصدير الافتراضية', 'Default export quality')}
            <input
              type="number"
              min="10"
              max="100"
              name="quality"
              required
              defaultValue={me.settings.quality || 90}
            />
          </label>
          <label>
            {t('المعاينة أثناء التحرير', 'Editor previews')}
            <select name="performance" defaultValue={me.settings.performance || 'normal'}>
              <option value="normal">{t('معاينة مباشرة', 'Live previews')}</option>
              <option value="eco">
                {t('توفير الموارد، تعطيل المعاينات', 'Save resources, disable previews')}
              </option>
            </select>
          </label>
          <button className="btn primary">
            <Save />
            {t('حفظ الإعدادات', 'Save settings')}
          </button>
        </form>
        <article className="panel stack">
          <h3>{t('التخزين والخصوصية', 'Storage and privacy')}</h3>
          <p>
            {t('حد حسابك', 'Account quota')} · {bytes(me.quota)}
          </p>
          <p>
            {t(
              'يضم التصدير الأصول والنسخ والتعليقات وبيانات المجموعات وسلة المحذوفات. احفظه في مكان آمن.',
              'The export includes originals, versions, notes, collections and trash. Store it securely.',
            )}
          </p>
          <a className="btn" href="/api/backup" download>
            <Download />
            {t('تنزيل بياناتي', 'Download my data')}
          </a>
          {me.permissions.includes('research') && (
            <a href="/api/research" className="btn" download="erth-metrics.json">
              {t('مقاييس أبحاثي', 'My research metrics')}
            </a>
          )}
          <a className="textlink" href="#privacy">
            {t('سياسة الخصوصية', 'Privacy policy')}
            <Arrow />
          </a>
          <button
            className="btn"
            onClick={() => {
              localStorage.removeItem('history' + me.id)
              notify(t('مُسح السجل', 'History cleared'))
            }}
          >
            {t('مسح سجل البحث المحلي', 'Clear local searches')}
          </button>
          <button className="btn danger" onClick={() => confirm(true)}>
            <Trash2 />
            {t('حذف الحساب وملفاته', 'Delete account and files')}
          </button>
        </article>
      </div>
      <div className="split">
        <article className="panel stack">
          <h3>{t('الجلسات', 'Sessions')}</h3>
          {data.sessions.map((s: Any) => (
            <div className="session" key={s.id}>
              <small>
                {s.client} · {date(s.created)}
              </small>
              {s.current ? (
                <p>{t('الجلسة الحالية', 'This session')}</p>
              ) : (
                <button
                  className="textlink"
                  onClick={() =>
                    api('session/' + s.id, 'DELETE')
                      .then(refresh)
                      .catch(showError)
                  }
                >
                  {t('إنهاء', 'End')}
                </button>
              )}
            </div>
          ))}
        </article>
        <article className="panel stack">
          <h3>{t('روابط المشاركة السارية', 'Active share links')}</h3>
          {!data.shares.length && <p>{t('ليس لديك روابط سارية.', 'No active links.')}</p>}
          {data.shares.map((s: Any) => (
            <div className="row spread" key={s.id}>
              <a className="textlink" href={s.asset ? '#passport/' + s.asset : '#albums/' + s.record}>
                {s.asset ? t('ملف', 'File') : t('مجموعة', 'Collection')} · {date(s.expires)}
              </a>
              <button
                className="btn small"
                onClick={() =>
                  api('share/' + s.id, 'DELETE')
                    .then(refresh)
                    .catch(showError)
                }
              >
                {t('إلغاء الرابط', 'Revoke')}
              </button>
            </div>
          ))}
        </article>
      </div>
      <div className="row">
        <Jump to="status">{t('حالة المحركات', 'Engine status')}</Jump>
        <Jump to="help">{t('المساعدة والاختصارات', 'Help and shortcuts')}</Jump>
        <Jump to="credits">{t('المصادر والتراخيص', 'Credits')}</Jump>
      </div>
      {erase && (
        <Dialog title={t('تأكيد الحذف النهائي', 'Confirm permanent deletion')} onClose={() => confirm(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              exit({ password: String(new FormData(e.currentTarget).get('password') || '') })
            }}
          >
            <p>
              {t(
                'ستُحذف ملفاتك الأصلية وجميع النسخ والروابط. لا يمكن التراجع.',
                'All originals, versions and links will be erased. This cannot be undone.',
              )}
            </p>
            {me.role !== 'guest' && (
              <label>
                {t('كلمة المرور', 'Password')}
                <input type="password" required name="password" />
              </label>
            )}
            <button className="btn danger">{t('حذف نهائي', 'Delete permanently')}</button>
          </form>
        </Dialog>
      )}
    </>
  )
}
function Admin() {
  const { t, en } = useLang(),
    { me } = useStore(),
    { data: d, error } = useData('admin')
  if (!d || error) return <Wait error={error} />
  const roles: Any = {
    user: t('مستخدم', 'User'),
    researcher: t('باحث', 'Researcher'),
    institution: t('مؤسسة', 'Institution'),
    archivist: t('مسؤول أرشيف', 'Archivist'),
    admin: t('مدير', 'Administrator'),
  }
  async function edit(x: Any, role: string, active: boolean) {
    if (!confirm(t('سيتم إنهاء جلسات هذا الحساب. متابعة؟', 'This ends the account sessions. Continue?')))
      return
    try {
      await api('admin/user/' + x.id, 'PUT', { role, active })
      refresh()
    } catch (e) {
      showError(e)
    }
  }
  return (
    <div className="stack">
      <Title title={t('إدارة المنصة', 'Administration')}>
        <button className="btn" onClick={refresh}>
          <RefreshCw />
          {t('تحديث', 'Refresh')}
        </button>
      </Title>
      {d.users && (
        <>
          <div className="dashstats">
            {[
              [t('الحسابات', 'Accounts'), d.users.length],
              [t('الذاكرة المستخدمة', 'RAM usage'), d.ram + '%'],
              [t('المساحة الحرة', 'Free disk'), bytes(d.disk.free)],
              [
                t('أخطاء آخر ١٠٠ مهمة', 'Failures in last 100 jobs'),
                d.jobs.filter((j: Any) => j.error).length,
              ],
            ].map(([l, n]) => (
              <article key={l} className="panel">
                <small>{l}</small>
                <strong>{n}</strong>
              </article>
            ))}
          </div>
          <section className="panel stack">
            <h3>{t('الحسابات والأدوار', 'Accounts and roles')}</h3>
            {d.users.map((x: Any) => (
              <div key={x.id} className="row spread">
                <div>
                  {x.name} <small>{x.email}</small>
                </div>
                <div className="row">
                  <select
                    aria-label={x.name}
                    value={x.role}
                    disabled={me?.id === x.id}
                    onChange={(e) => edit(x, e.target.value, x.active)}
                  >
                    {Object.keys(roles).map((k) => (
                      <option value={k} key={k}>
                        {roles[k]}
                      </option>
                    ))}
                  </select>
                  <button
                    className="btn small"
                    disabled={me?.id === x.id}
                    onClick={() => edit(x, x.role, !x.active)}
                  >
                    {x.active ? t('إيقاف', 'Disable') : t('تفعيل', 'Enable')}
                  </button>
                </div>
              </div>
            ))}
          </section>
        </>
      )}
      <section className="panel stack">
        <h3>{t('إدارة المتحف', 'Museum curation')}</h3>
        {d.museum.map((x: Any) => (
          <div key={x.id} className="row spread">
            {en ? x.data.en : x.data.ar}
            <button
              className="btn small"
              onClick={() =>
                api('admin/museum/' + x.id, 'PUT')
                  .then(async () => {
                    await init()
                    refresh()
                  })
                  .catch(showError)
              }
            >
              {x.visible ? <EyeOff /> : <Eye />}
              {x.visible ? t('إخفاء', 'Hide') : t('إظهار', 'Show')}
            </button>
          </div>
        ))}
      </section>
      {d.messages && (
        <section className="panel stack">
          <h3>{t('رسائل الدعم', 'Support messages')}</h3>
          {!d.messages.length && <p>{t('لا رسائل', 'No messages')}</p>}
          {d.messages.map((x: Any, i: number) => (
            <article key={i}>
              <h4>{x.name}</h4>
              <small>{x.owner}</small>
              <p>{String(x.details.message)}</p>
            </article>
          ))}
        </section>
      )}
      {d.events && (
        <details className="panel">
          <summary>{t('سجل النشاط الإداري', 'Activity log')}</summary>
          {d.events.map((e: Any, i: number) => (
            <p key={i}>
              {evText(e.code, t)} · {date(e.created)} · {e.owner.slice(0, 10)}
            </p>
          ))}
        </details>
      )}
    </div>
  )
}

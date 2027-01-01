'use client'
import React, { useState, useEffect, lazy, Suspense } from 'react'
import {
  Landmark,
  PersonStanding,
  Menu,
  LayoutDashboard,
  LibraryBig,
  Network,
  SlidersHorizontal,
  Settings,
  Layers3,
  UserRound,
  Microscope,
  Workflow,
  PanelRightClose,
  PanelRightOpen,
  FolderOpen,
  ShieldCheck,
  LogOut,
  Search,
  Bell,
  HelpCircle,
  Home as HomeIcon,
  Lock,
  ChevronDown,
  ArrowRight,
  AlertTriangle,
  Keyboard,
  ArrowLeft,
} from 'lucide-react'
import {
  useStore,
  useLang,
  modal,
  get,
  set,
  ensure,
  refresh,
  init,
  go,
  theme,
  lang,
  Tools,
  Logo,
  Dialog,
  Toast,
  Wait,
  err,
  notify,
  showError,
  api,
  Arrow,
  Any,
  T,
} from './common'
import Home, { Header, Footer, Tour } from './home'
const Photo = lazy(() => import('./photo'))
const MotionStudio = lazy(() => import('./motion/motionStudio'))
const Studio = lazy(() => import('./studio'))
const Archive = lazy(() => import('./library'))
const Work = lazy(() => import('./workflow'))
const Account = lazy(() => import('./account'))
const Museum = lazy(() => import('./museum'))
const Science = lazy(() => import('./science'))
const Help = lazy(() => import('./info'))
function navigate() {
  const [route, id, extra] = location.hash.slice(1).split('/')
  const key = route || 'home'
  set({ route: key, id: id || '', extra: extra || '', modal: key === 'reset' || key === 'verify' ? key : '' })
  if (key !== 'view' && !['reset', 'verify'].includes(key)) sessionStorage.erthRoute = key
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
}
export function sections(t: T, curator = false) {
  return [
    ['dashboard', t('لوحة التحكم', 'Dashboard'), LayoutDashboard],
    ['editor', t('محرّر الصور', 'Photo editor'), Layers3],
    ['motion', t('استوديو الحركة', 'Body Motion Studio'), PersonStanding],
    ['labs', t('مختبرات الترميم', 'Restoration labs'), SlidersHorizontal],
    ['archive', t('الأرشيف', 'Archive'), LibraryBig],
    ['albums', t('المجموعات والمشاريع', 'Collections'), FolderOpen],
    ['family', t('الذاكرة العائلية', 'Family memory'), Network],
    ['workflow', t('مسارات الترميم', 'Workflows'), Workflow],
    ['science', t('المختبر العلمي', 'Science lab'), Microscope],
    ['museum', t('المتحف الرقمي', 'Museum'), Landmark],
    ['notifications', t('الإشعارات', 'Notifications'), Bell],
    ['settings', t('الإعدادات', 'Settings'), Settings],
    ...(curator ? [['admin', t('الإدارة', 'Administration'), ShieldCheck]] : []),
    ['help', t('مركز المساعدة', 'Help center'), HelpCircle],
  ] as const
}
function Command() {
  const { t } = useLang()
  const { me } = useStore()
  const [q, search] = useState('')
  return (
    <Dialog onClose={() => modal()} title={t('إلى أين تريد الانتقال؟', 'Where to?')}>
      <input
        autoFocus
        type="search"
        value={q}
        onChange={(e) => search(e.target.value)}
        placeholder={t('واجهة أو اسم ملف…', 'Page or filename…')}
      />
      <div className="commands">
        {q && (
          <button
            onClick={() => {
              go('archive/' + encodeURIComponent(q))
              modal()
            }}
          >
            <Search />
            {t('البحث في أرشيفي', 'Search archive')} «{q}»
          </button>
        )}
        {sections(t, me?.permissions.includes('curate'))
          .filter(([, l]) => String(l).toLowerCase().includes(q.toLowerCase()))
          .map(([k, l, I]: any) => (
            <button
              key={k}
              onClick={() => {
                go(k)
                modal()
              }}
            >
              <I />
              {l}
            </button>
          ))}
      </div>
    </Dialog>
  )
}
function Auth() {
  const { t } = useLang(),
    { modal: mode, home, id } = useStore()
  const [busy, working] = useState(false),
    [issue, fail] = useState(''),
    [done, success] = useState(false)
  const register = mode === 'register',
    forgot = mode === 'forgot',
    reset = mode === 'reset',
    verify = mode === 'verify'
  const title = register
    ? t('أنشئ حسابك', 'Create an account')
    : forgot
      ? t('استعادة كلمة المرور', 'Recover password')
      : reset
        ? t('تعيين كلمة مرور جديدة', 'Reset password')
        : verify
          ? t('تأكيد البريد', 'Verify email')
          : t('تسجيل الدخول', 'Sign in')
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    working(true)
    fail('')
    const data = Object.fromEntries(new FormData(event.currentTarget))
    try {
      if (reset || verify || forgot) {
        await api(forgot ? 'auth/forgot' : 'auth/confirm', 'POST', forgot ? data : { ...data, token: id })
        success(true)
        await init()
      } else {
        const me = await api('auth/' + mode, 'POST', data)
        set({ me })
        refresh()
        modal()
        go('dashboard')
        if (register && !localStorage.erthTour) {
          localStorage.erthTour = 'seen'
          modal('tour')
        }
      }
    } catch (e: any) {
      fail(e.message)
    } finally {
      working(false)
    }
  }
  return (
    <Dialog
      title={title}
      onClose={() => {
        modal()
        if (reset || verify) go('home')
      }}
    >
      {done ? (
        <>
          <p>
            {forgot
              ? t(
                  'إذا كان البريد مسجّلًا فستصلك رسالة استعادة.',
                  'If registered, check your email for a reset link.',
                )
              : t('تم التأكيد.', 'Confirmed.')}
          </p>
          <button
            className="btn"
            onClick={() => {
              modal()
              go('home')
            }}
          >
            {t('الرئيسية', 'Home')}
          </button>
        </>
      ) : forgot && !home.services.mail ? (
        <>
          <p>
            {err('mail')}{' '}
            {t(
              'يمكن لمسؤول الخادم تفعيلها في إعدادات SMTP أو استخدام أداة الاستعادة المحلية.',
              'An operator can configure SMTP or use the offline reset tool.',
            )}
          </p>
          <button className="btn" onClick={() => modal('login')}>
            {t('عودة', 'Back')}
          </button>
        </>
      ) : (
        <form onSubmit={submit}>
          {register && (
            <label>
              {t('الاسم', 'Name')}
              <input autoComplete="name" name="name" required minLength={1} maxLength={80} />
            </label>
          )}
          {!verify && !reset && (
            <label>
              {t('البريد الإلكتروني', 'Email')}
              <input type="email" name="email" dir="ltr" required maxLength={254} autoComplete="email" />
            </label>
          )}
          {!verify && !forgot && (
            <label>
              {t('كلمة المرور', 'Password')}
              <input
                required
                name="password"
                minLength={10}
                maxLength={200}
                autoComplete={register || reset ? 'new-password' : 'current-password'}
                type="password"
                dir="ltr"
              />
              <small>{t('عشرة أحرف على الأقل', 'At least ten characters')}</small>
            </label>
          )}
          {register && (
            <label>
              <input type="checkbox" required />
              {t('أوافق على شروط الاستخدام وسياسة الخصوصية.', 'I accept the terms and privacy policy.')}
            </label>
          )}
          {issue && (
            <p className="bad" role="alert">
              {err(issue)}
            </p>
          )}
          <button className="btn primary" disabled={busy}>
            {busy ? t('لحظة…', 'Please wait…') : title}
            <Arrow />
          </button>
          {!verify && !reset && (
            <div className="row spread">
              <button
                type="button"
                className="textlink"
                onClick={() => modal(register || forgot ? 'login' : 'register')}
              >
                {register || forgot ? t('تسجيل الدخول', 'Sign in') : t('إنشاء حساب', 'Create account')}
              </button>
              {!register && !forgot && (
                <button type="button" onClick={() => modal('forgot')}>
                  {t('نسيت كلمة المرور؟', 'Forgot password?')}
                </button>
              )}
            </div>
          )}
        </form>
      )}
    </Dialog>
  )
}
function Workspace({ children }: { children: React.ReactNode }) {
  const { t } = useLang(),
    { me, route, loaded, offline } = useStore()
  const [small, collapse] = useState(false),
    [open, expand] = useState(false),
    [failed, fail] = useState('')
  const publicRoute = ['lab', 'labs', 'science', 'motion'].includes(route)
  useEffect(() => {
    expand(false)
    if (!me && loaded && !offline && !publicRoute) ensure().catch((e) => fail(e.message))
  }, [route, loaded, offline, me, publicRoute])
  const links = sections(t, me?.permissions.includes('curate'))
  const page = links.find((l) => l[0] === route)?.[1] || t('مساحة العمل', 'Workspace')
  return (
    <div className={'workspace ' + (small ? 'compact ' : '') + (open ? 'show-side' : '')}>
      {open && <button className="shade" onClick={() => expand(false)} aria-label={t('إغلاق', 'Close')} />}
      <aside className="sidebar">
        <Logo />
        <nav>
          {links.map(([k, label, I]: any) => (
            <a
              key={k}
              href={'#' + k}
              title={label}
              aria-label={label}
              className={
                k === route ||
                (k === 'labs' && ['studio', 'lab'].includes(route)) ||
                (k === 'archive' && route === 'passport')
                  ? 'chosen'
                  : ''
              }
            >
              <I />
              <span>{label}</span>
            </a>
          ))}
        </nav>
        <div className="bottom">
          <a href="#home">
            <HomeIcon />
            <span>{t('الرئيسية', 'Home')}</span>
          </a>
        </div>
      </aside>
      <div className="content">
        <div className="bar">
          <div className="row">
            <button
              className="icon desk-only"
              aria-label={t('طي القائمة', 'Collapse')}
              onClick={() => collapse(!small)}
            >
              {small ? <PanelRightOpen /> : <PanelRightClose />}
            </button>
            <button
              className="icon mobile-only"
              onClick={() => expand(!open)}
              aria-label={t('القائمة', 'Menu')}
            >
              <Menu />
            </button>
            <b>{String(page)}</b>
          </div>
          <div className="row">
            <button
              aria-label={t('البحث', 'Search')}
              className="icon"
              title="Ctrl K"
              onClick={() => modal('command')}
            >
              <Search />
            </button>
            <Tools />
            <a href="#notifications" className="icon desk-only" title={t('الإشعارات', 'Notifications')}>
              <Bell />
            </a>
            {me && me.role !== 'guest' ? (
              <a className="avatar" href="#settings" title={me.name}>
                {me.name?.charAt(0)}
              </a>
            ) : (
              <button className="avatar" title={t('دخول', 'Sign in')} onClick={() => modal('login')}>
                <UserRound />
              </button>
            )}
          </div>
        </div>
        <main className={'workmain ' + route} key={route}>
          {publicRoute || me ? children : <Wait error={offline ? 'offline' : failed} />}
        </main>
      </div>
    </div>
  )
}
import { EnhancementHost } from './enhancementTasks'
export default function Site() {
  const { route, id, extra, modal: popup, offline, loaded } = useStore()
  const { t } = useLang()
  useEffect(() => {
    lang(localStorage.erthLang === 'en')
    theme(localStorage.erthTheme || 'dark')
    navigate()
    init()
    function keys(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        modal(get().modal === 'command' ? '' : 'command')
      }
    }
    function disconnected() {
      set({ offline: true })
    }
    window.addEventListener('hashchange', navigate)
    window.addEventListener('keydown', keys)
    window.addEventListener('offline', disconnected)
    window.addEventListener('online', init)
    return () => {
      window.removeEventListener('hashchange', navigate)
      window.removeEventListener('keydown', keys)
      window.removeEventListener('offline', disconnected)
      window.removeEventListener('online', init)
    }
  }, [])
  const work = [
    'motion',
    'lab',
    'labs',
    'studio',
    'archive',
    'albums',
    'passport',
    'dashboard',
    'family',
    'workflow',
    'science',
    'settings',
    'admin',
    'notifications',
  ].includes(route)
  function content() {
    switch (route) {
      case 'motion':
        return <MotionStudio />
      case 'editor':
        return loaded ? <Photo /> : <Wait />
      case 'studio':
      case 'labs':
      case 'lab':
        return <Studio />
      case 'dashboard':
      case 'archive':
      case 'family':
      case 'albums':
      case 'passport':
        return <Archive />
      case 'science':
        return <Science />
      case 'workflow':
        return <Work />
      case 'notifications':
      case 'admin':
      case 'settings':
        return <Account />
      case 'museum':
      case 'view':
        return <Museum />
      case 'home':
      case 'verify':
      case 'reset':
        return <Home />
      default:
        return <Help />
    }
  }
  const body = (
    <Suspense fallback={<Wait />}>
      <React.Fragment key={route + '/' + id + '/' + extra}>{content()}</React.Fragment>
    </Suspense>
  )
  return (
    <>
      {offline && (
        <div className="offline" role="alert">
          <AlertTriangle />
          {err('offline')} <button onClick={init}>{t('إعادة المحاولة', 'Retry')}</button>
        </div>
      )}
      {route === 'editor' ? (
        body
      ) : work ? (
        <Workspace>{body}</Workspace>
      ) : (
        <>
          <Header />
          {body}
          <Footer />
        </>
      )}
      {popup === 'tour' ? <Tour /> : popup === 'command' ? <Command /> : popup ? <Auth key={popup} /> : null}
      <EnhancementHost />
      <Toast />
    </>
  )
}

'use client'
import React, { useEffect, useState, useRef } from 'react'
import { create } from 'zustand'
import {
  Images,
  ScrollText,
  AudioLines,
  Clapperboard,
  Box,
  ArrowLeft,
  ArrowRight,
  Check,
  AlertCircle,
  LoaderCircle,
  X,
  Download,
  ChevronLeft,
  ChevronRight,
  Globe2,
} from 'lucide-react'
import definitions from './ops.json'

export type Any = Record<string, any>
export type Kind = 'image' | 'document' | 'audio' | 'video' | 'model'
export type Media = {
  id: string
  name: string
  kind: Kind
  ext: string
  info: Any
  size: number
  created: number
  versions: Any[]
  [k: string]: any
}
export type Step = { op: string; value: number; x?: number; y?: number; height?: number; end?: number }
export type T = (ar: string, en: string) => string
export const kinds: Kind[] = ['image', 'document', 'audio', 'video', 'model']
export const icons = {
  image: Images,
  document: ScrollText,
  audio: AudioLines,
  video: Clapperboard,
  model: Box,
}
export const formats = {
  image: ['png', 'jpg', 'webp', 'pdf'],
  document: ['png', 'pdf', 'jpg', 'webp'],
  audio: ['wav', 'mp3', 'flac', 'ogg'],
  video: ['mp4', 'webm'],
  model: ['glb', 'obj', 'ply'],
}
export const labels = (t: T) => ({
  image: t('ترميم الصور', 'Photo restoration'),
  document: t('الوثائق والمخطوطات', 'Manuscripts'),
  audio: t('ترميم الصوت', 'Audio'),
  video: t('ترميم الفيديو', 'Video'),
  model: t('الآثار ثلاثية الأبعاد', '3D artifacts'),
})
export const nouns = (t: T) => ({
  image: t('الصور', 'Images'),
  document: t('الوثائق', 'Documents'),
  audio: t('الصوت', 'Audio'),
  video: t('الفيديو', 'Video'),
  model: t('المجسمات', '3D models'),
})
export const ops: Record<
  string,
  {
    ar: string
    en: string
    min?: number | null
    max?: number | null
    def?: number | null
    kinds: string
    a?: string
    e?: string
  }
> = definitions
export function step(op: string) {
  return {
    op,
    value: ops[op].def ?? 0,
    ...(op === 'trim' ? { end: 10 } : {}),
    ...(op === 'crop' ? { height: 75, x: 50, y: 50 } : {}),
    ...(op === 'repair' ? { x: 50, y: 50 } : {}),
  }
}
export const opName = (op: string, t: T) =>
  ops[op]
    ? t(ops[op].ar, ops[op].en)
    : op === 'upscale'
      ? t('تحسين الدقة', 'Enhance resolution')
      : op === 'compose'
        ? t('دمج الطبقات', 'Compose layers')
        : op
export const go = (to: string) => {
  if (location.hash !== '#' + to) location.hash = to
  else window.scrollTo({ top: 0, behavior: 'smooth' })
}
export type State = {
  en: boolean
  theme: string
  route: string
  id: string
  extra: string
  modal: string
  home: Any
  me: Any | null
  toast: string
  problem: boolean
  tick: number
  loaded: boolean
  offline: boolean
}
export const useStore = create<State>(() => ({
  en: false,
  theme: 'dark',
  route: 'home',
  id: '',
  extra: '',
  modal: '',
  home: { museum: [], stats: {}, services: {} },
  me: null,
  toast: '',
  problem: false,
  tick: 0,
  loaded: false,
  offline: false,
}))
export const set = useStore.setState,
  get = useStore.getState
export const refresh = () => set((s) => ({ tick: s.tick + 1 }))
export const tr: T = (a, b) => (get().en ? b : a)
export function useLang() {
  const en = useStore((s) => s.en)
  const t: T = (a, b) => (en ? b : a)
  return { en, t }
}
export function lang(en: boolean) {
  const d = document.documentElement
  d.lang = en ? 'en' : 'ar'
  d.dir = en ? 'ltr' : 'rtl'
  localStorage.erthLang = d.lang
  set({ en })
}
export function theme(theme: string) {
  document.documentElement.dataset.theme = theme
  localStorage.erthTheme = theme
  set({ theme })
}
export const modal = (key: string = '') => set({ modal: key })
let toastTimer: ReturnType<typeof setTimeout>
export function notify(toast: string, problem = false) {
  set({ toast, problem })
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => set({ toast: '' }), 4300)
}
export function err(code: string, t: T = tr) {
  const errors: Record<string, string> = {
    missingSR: t(
      'تحسين التفاصيل غير متاح حاليًا. جرّب خيارًا آخر.',
      'Detail enhancement is unavailable. Try another option.',
    ),
    busySR: t('هناك معالجة جارية. أعد المحاولة بعد قليل.', 'Another task is running. Try again shortly.'),
    failedSR: t(
      'تعذّر إتمام التحسين. جرّب صورة أصغر أو طريقة أخرى.',
      'Enhancement failed. Try a smaller image or another method.',
    ),
    neural3d: t(
      'تعذّر تكوين حجم واضح. جرّب صورة كاملة لجسم واحد بإضاءة متوازنة.',
      'No usable volume. Try a complete, evenly lit view of one object.',
    ),
    missing3d: t(
      'التوليد الذكي غير متاح حاليًا. جرّب البناء السريع من عدة صور.',
      'Smart generation is unavailable. Try a quick build with multiple photos.',
    ),
    busy3d: t(
      'النموذج مشغول بمعالجة صورة أخرى. حاول بعد قليل.',
      'The model is processing another photo. Try again shortly.',
    ),
    angles: t('اختر صورتين إلى أربع صور.', 'Select 2–4 photos.'),
    duplicateview: t('صورة مكررة. غيّر زاوية التصوير ثم حاول مجددًا.', 'Duplicate photo. Try another angle.'),
    stereo: t(
      'تعذّرت مطابقة اللقطتين. تحقق من الترتيب والمحاذاة وتطابق الأبعاد ووضوح التفاصيل.',
      'Could not match the pair. Check order, alignment, dimensions and visible detail.',
    ),
    emptytrace: t(
      'لم نجد حدودًا ظاهرة. جرّب زيادة عتبة الحبر أو اختيار الألوان.',
      'No visible shapes. Increase the ink threshold or switch to color.',
    ),
    mask: t(
      'لم نتمكّن من عزل العنصر. غيّر الحساسية أو استخدم الممحاة.',
      'Could not isolate an object. Change the tolerance or use the eraser.',
    ),
    login: t('سجّل دخولك للمتابعة.', 'Sign in to continue.'),
    credentials: t('تحقق من البريد وكلمة المرور.', 'Check your email and password.'),
    rate: t('طلبات كثيرة. انتظر دقيقة ثم حاول مجددًا.', 'Too many requests. Wait a minute.'),
    exists: t('البريد مستخدم بالفعل.', 'This email is registered.'),
    missing: t('العنصر غير موجود أو لا تملك صلاحية الوصول.', 'Missing item or no access.'),
    denied: t('لا تملك الصلاحية المطلوبة.', 'Permission denied.'),
    expired: t('الرابط غير متاح أو انتهت صلاحيته.', 'This link has expired or is unavailable.'),
    quota: t('تجاوزت مساحة حسابك المتاحة.', 'Your storage quota is full.'),
    storage: t('تأكد من توفر مساحة كافية على القرص.', 'Check available disk space.'),
    limit: t('تجاوز الملف حد الحجم أو الأبعاد أو المدة.', 'Size, dimensions or duration exceed the limit.'),
    format: t('صيغة الملف غير مدعومة.', 'Unsupported format.'),
    incompatible: t('العملية غير متوافقة مع نوع الملف.', 'Incompatible operation.'),
    external: t('يجب أن تكون موارد المجسم مضمّنة في الملف.', 'Model resources must be embedded.'),
    codec: t('تعذر فك ترميز الملف أو تحويله.', 'Could not decode or convert this media.'),
    unreadable: t(
      'لم نتمكن من تمييز نص. جرّب تحسين الوضوح.',
      'No readable text detected. Try adjusting contrast.',
    ),
    noedges: t('تعذر تحديد الحواف. جرّب القص اليدوي.', 'No reliable edges. Try manual cropping.'),
    nosound: t('لا يوجد مسار صوتي.', 'No audio track.'),
    invalid: t(
      'تعذرت قراءة الملف أو الإعدادات. تحقق منها وأعد المحاولة.',
      'Check the file and settings, then retry.',
    ),
    timeout: t('تجاوزت المهمة الوقت المتاح.', 'The job exceeded its time limit.'),
    restart: t('توقفت المهمة عند إعادة تشغيل الخادم.', 'Interrupted by server restart.'),
    mail: t('خدمة البريد غير مهيأة.', 'Email service is not configured.'),
    ocr: t('محرك القراءة غير مثبّت.', 'OCR is unavailable.'),
    speech: t('نموذج التفريغ المحلي غير مثبّت.', 'Local speech recognition is not installed.'),
    ffmpeg: t('محرك الوسائط غير مثبت.', 'FFmpeg is unavailable.'),
    cancelled: t('أُلغيت المهمة.', 'Job cancelled.'),
    offline: t('تعذر الاتصال بالخادم المحلي.', 'Cannot reach the local server.'),
  }
  return errors[code] || t('تعذر إتمام الطلب. أعد المحاولة.', 'Request failed. Try again.')
}
export function showError(e: any) {
  notify(err(e?.message || String(e)), true)
}
export async function api(
  path: string,
  method = 'GET',
  data?: any,
  blob = false,
  signal?: AbortSignal,
): Promise<any> {
  const form = data instanceof FormData
  let res: Response
  try {
    res = await fetch('/api/' + path, {
      method,
      signal,
      headers: { 'X-ERTH': '1', ...(!form && data ? { 'Content-Type': 'application/json' } : {}) },
      body: form ? data : data ? JSON.stringify(data) : undefined,
      cache: 'no-store',
    })
  } catch {
    throw Error('offline')
  }
  if (!res.ok) {
    const code = (await res.json().catch(() => ({}))).detail || 'unknown'
    if (code === 'login') set({ me: null, modal: 'login' })
    throw Error(code)
  }
  return blob ? res.blob() : res.json()
}
export async function init() {
  try {
    const home = await api('home')
    set({ home, me: home.me, loaded: true, offline: false })
  } catch {
    set({ offline: true, loaded: true })
  }
}
let guest: Promise<any> | undefined
export async function ensure() {
  if (get().me) return get().me
  if (!guest)
    guest = api('auth/guest', 'POST')
      .then((me) => {
        set({ me })
        return me
      })
      .finally(() => {
        guest = undefined
      })
  return guest
}
export async function sample(kind: string) {
  try {
    await ensure()
    const a = await api('sample/' + kind, 'POST')
    refresh()
    go(a.kind === 'image' ? 'editor/' + a.id + '/restore' : 'studio/' + a.id)
  } catch (e) {
    showError(e)
  }
}
export const file = (id: string, v = '', download = false) =>
  '/api/file/' + id + '?v=' + v + '&download=' + download
export function saveBlob(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
export const exportText = (s: string, name: string) =>
  saveBlob(new Blob([s], { type: 'text/plain;charset=utf-8' }), name)
export function date(ts: number) {
  return new Date(ts * 1000).toLocaleDateString(get().en ? 'en-GB' : 'ar-EG', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}
export const num = (n: number) =>
  new Intl.NumberFormat(get().en ? 'en' : 'ar-EG', { maximumFractionDigits: 2 }).format(n)
export function bytes(n: number) {
  return n >= 1048576 ? num(n / 1048576) + tr(' م.ب', ' MB') : num(n / 1024) + tr(' ك.ب', ' KB')
}
export function useData(path: string, enabled = true, delay = 0) {
  const [data, update] = useState<any>()
  const [error, fail] = useState('')
  const tick = useStore((s) => s.tick)
  useEffect(() => {
    let dead = false
    fail('')
    if (!enabled) return
    const timer = setTimeout(
      () =>
        api(path)
          .then((x) => {
            if (!dead) update(x)
          })
          .catch((e) => {
            if (!dead) fail(e.message)
          }),
      delay,
    )
    return () => {
      dead = true
      clearTimeout(timer)
    }
  }, [path, enabled, tick, delay])
  return { data, error, update }
}
export function Arrow({ size = 18 }: { size?: number }) {
  const { en } = useLang()
  return en ? <ArrowRight size={size} /> : <ArrowLeft size={size} />
}
export function Logo() {
  return (
    <a href="#home" className="brand" aria-label="إرث ERTH">
      <span className="emblem" />
      <span>
        <strong>إرث</strong>
        <small>ERTH</small>
      </span>
    </a>
  )
}
export function Tools() {
  const { en, t } = useLang(),
    mode = useStore((s) => s.theme)
  const title = t('المظهر', 'Theme')
  return (
    <div className="tools">
      <button
        className="icon"
        title={title}
        aria-label={title}
        data-testid="theme-dot"
        onClick={(e) => {
          const { x, y, width, height } = e.currentTarget.getBoundingClientRect()
          const toggle = () =>
            theme(
              mode === 'dark' || (mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
                ? 'light'
                : 'dark',
            )
          if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches)
            return toggle()
          const root = document.documentElement
          root.style.setProperty('--orb-x', x + width / 2 + 'px')
          root.style.setProperty('--orb-y', y + height / 2 + 'px')
          root.classList.add('orb-active')
          document.startViewTransition(toggle).finished.finally(() => root.classList.remove('orb-active'))
        }}
      >
        <i className="theme-orb" aria-hidden="true" />
      </button>
      <button className="lang" title={t('English', 'العربية')} onClick={() => lang(!en)}>
        <Globe2 />
        {en ? 'عربي' : 'EN'}
      </button>
    </div>
  )
}
export function Toast() {
  const { toast, problem } = useStore()
  if (!toast) return null
  return (
    <div className={'toast' + (problem ? ' bad' : '')} role="status">
      {problem ? <AlertCircle /> : <Check />}
      {toast}
      <button className="icon" onClick={() => set({ toast: '' })}>
        <X />
      </button>
    </div>
  )
}
export function Wait({ error = '', label = '' }: { error?: string; label?: string }) {
  const { t } = useLang()
  return (
    <div className="waiting" role="status">
      {error ? (
        <>
          <AlertCircle />
          {err(error)}
          <button
            className="btn"
            onClick={() => {
              init()
              refresh()
            }}
          >
            {t('إعادة المحاولة', 'Retry')}
          </button>
        </>
      ) : (
        <>
          <LoaderCircle className="spin" />
          {label || t('جارٍ التحميل…', 'Loading…')}
        </>
      )}
    </div>
  )
}
export function Dialog({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string
  children: React.ReactNode
  onClose: () => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const { t } = useLang()
  useEffect(() => {
    const d = ref.current
    d?.showModal()
    return () => d?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
      aria-label={title}
    >
      <div className="dialog-body">
        <header className="row spread">
          <h2>{title}</h2>
          <button className="icon" aria-label={t('إغلاق', 'Close')} onClick={onClose}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
export function Jump({
  to,
  children,
  primary = false,
}: {
  to: string
  children: React.ReactNode
  primary?: boolean
}) {
  return (
    <a className={'btn ' + (primary ? 'primary' : '')} href={'#' + to}>
      {children}
      <Arrow />
    </a>
  )
}
export function Title({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="title spread row">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      <div className="row">{children}</div>
    </div>
  )
}
export function Comparison({
  before,
  after,
  hero = false,
}: {
  before: string
  after: string
  hero?: boolean
}) {
  const { t } = useLang()
  const [split, move] = useState(hero ? 39 : 50)
  return (
    <div
      className={'comparison ' + (hero ? 'hero-picture' : '')}
      style={{ '--split': split + '%' } as React.CSSProperties}
      dir="ltr"
    >
      <img
        src={after}
        alt={hero ? t('مشهد تخيلي لصنعاء القديمة', 'Illustration of old Sana’a') : t('النتيجة', 'Result')}
        draggable={false}
        fetchPriority="high"
      />
      <div className="before">
        <img src={before} alt={t('قبل', 'Before')} draggable={false} />
      </div>
      <div className="divider">
        <span>
          <ChevronLeft />
          <ChevronRight />
        </span>
      </div>
      <div className="tags">
        <span>{t('قبل', 'Before')}</span>
        <span>{t('بعد', 'After')}</span>
      </div>
      <input
        type="range"
        min="4"
        max="96"
        value={split}
        aria-label={t('اسحب للمقارنة', 'Drag to compare')}
        onChange={(e) => move(+e.target.value)}
      />
    </div>
  )
}
export function DownloadBtn({ a, v }: { a: Media; v?: Any }) {
  const { t } = useLang()
  return (
    <a className="btn" href={file(a.id, v?.id, true)} download>
      <Download />
      {t('تنزيل', 'Download')} {(v?.ext || a.ext).toUpperCase()}
    </a>
  )
}

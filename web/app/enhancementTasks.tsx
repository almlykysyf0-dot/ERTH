import React, { useEffect } from 'react'
import { create } from 'zustand'
import { CheckCircle2, X, Sparkles, AlertCircle, LoaderCircle } from 'lucide-react'
import { api, err, get, notify, tr, useLang, useStore } from './common'
import type { Layer, Scene } from './surface'
import './enhance.css'

export type Shot = {
  scene: Scene
  layer: Layer
  blob: Blob
  grow: boolean
  width: number
  height: number
  factor: number
}
export type Task = {
  id: string
  asset: string
  name: string
  stage: number
  state: 'sending' | 'queued' | 'running' | 'cancelled' | 'failed' | 'done'
  result?: string
  error?: string
  shot?: Shot
  stopping?: boolean
  retryCancel?: boolean
  hidden?: boolean
  waiting?: boolean
}
type Tasks = { owner: string; items: Task[]; view: string }
export const tasks = create<Tasks>(() => ({ owner: '', items: [], view: '' }))
const state = tasks.getState,
  set = tasks.setState
export const pending = (task: Task) => ['sending', 'queued', 'running'].includes(task.state)
const lookup = (id: string) => state().items.find((t) => t.id === id)
export const inspectTask = (id: string) => set({ view: id })
export const useReview = () => tasks((s) => s.items.find((item) => item.id === s.view))
const historyKey = (owner: string) => 'erth-improvements-' + owner
function dismissed(owner: string): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(historyKey(owner)) || '[]')
    return Array.isArray(ids) ? ids : []
  } catch {
    return []
  }
}
function change(id: string, changes: Partial<Task>) {
  set((s) => ({ items: s.items.map((t) => (t.id === id ? { ...t, ...changes } : t)) }))
}
export function dismissTask(id: string) {
  const t = lookup(id)
  if (!t || pending(t)) return
  try {
    localStorage.setItem(
      historyKey(state().owner),
      JSON.stringify([id, ...dismissed(state().owner).filter((k) => k !== id)].slice(0, 24)),
    )
  } catch {
    /* private session */
  }
  change(id, { hidden: true, shot: undefined })
  if (state().view === id) inspectTask('')
}
function update(owner: string, job: Task) {
  if (owner !== state().owner || get().me?.id !== owner) return
  const task = lookup(job.id)
  if (!task || !pending(task)) return
  const finished = !pending(job)
  change(job.id, {
    ...job,
    name: task.name,
    waiting: !finished && !!job.waiting,
    retryCancel: !finished && !!task.retryCancel,
    stopping: finished ? false : task.stopping,
    hidden: job.state === 'cancelled',
    shot: job.state === 'cancelled' ? undefined : task.shot,
  })
  if (job.state === 'cancelled') {
    if (state().view === job.id) inspectTask('')
    notify(tr('أُلغي تحسين الصورة', 'Image enhancement cancelled'))
  }
}
export async function cancelTask(task: Task) {
  const current = lookup(task.id)
  if (!current || !pending(current)) return
  change(current.id, { stopping: true })
  if (current.state === 'sending') return
  const owner = state().owner
  try {
    const job = await api('job/' + current.id, 'DELETE')
    update(owner, job)
    return job.state === 'cancelled'
  } catch (e: any) {
    if (owner !== state().owner) return
    if (e.message === 'offline' && lookup(current.id)?.stopping) {
      change(current.id, { retryCancel: true, waiting: true })
      return
    }
    change(current.id, { stopping: false, retryCancel: false })
    notify(err(e.message), true)
  }
}
export async function submitShot(shot: Shot, method: string, scale: string, strength: number) {
  const owner = get().me?.id
  if (!owner || state().owner !== owner) throw Error('login')
  const { layer } = shot
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')
  const data = new FormData()
  data.set('background', 'true')
  data.set('token', id)
  data.set('file', shot.blob, 'snapshot.png')
  data.set('method', method)
  data.set('scale', scale)
  data.set('strength', String(strength))
  data.set('v', layer.sourceVersion || '')
  const task: Task = { id, asset: layer.asset, name: layer.name, stage: 0, state: 'sending', shot }
  set((s) => ({ items: [task, ...s.items.filter((t) => t.state !== 'cancelled').slice(0, 7)], view: id }))
  try {
    const job = await api('photo/' + layer.asset + '/enhance', 'POST', data)
    update(owner, job)
    if (lookup(id)?.stopping) await cancelTask(job)
  } catch (e: any) {
    if (e.message === 'offline') {
      // A lost response can still mean the server accepted the snapshot.
      update(owner, { ...task, state: 'queued', waiting: true })
      if (lookup(id)?.stopping) change(id, { retryCancel: true })
    } else update(owner, { ...task, state: 'failed', error: e.message })
  }
}

function loadTasks(owner: string) {
  let stopped = false
  let timer: number
  const load = async () => {
    try {
      const jobs: Task[] = await api('enhancements')
      if (stopped || get().me?.id !== owner) return
      const hidden = dismissed(owner)
      set((s) => ({
        items: [
          ...s.items,
          ...jobs
            .filter((j) => !lookup(j.id) && j.state !== 'cancelled')
            .map((j) => ({ ...j, hidden: hidden.includes(j.id) })),
        ],
      }))
    } catch (e: any) {
      if (!stopped && e.message === 'offline') timer = window.setTimeout(load, 4000)
    }
  }
  set({ owner, items: [], view: '' })
  if (owner) void load()
  return () => {
    stopped = true
    window.clearTimeout(timer)
  }
}
function Watch({ id, owner }: { id: string; owner: string }) {
  useEffect(() => {
    let alive = true,
      timer: number
    async function poll() {
      if (!alive || state().owner !== owner || get().me?.id !== owner) return
      try {
        const job = await api('job/' + id, lookup(id)?.retryCancel ? 'DELETE' : 'GET')
        if (!alive) return
        update(owner, job)
        if (!pending(job)) return
      } catch (e: any) {
        if (!alive) return
        const task = lookup(id)
        if (!task) return
        if (e.message === 'missing') {
          update(owner, { ...task, state: 'failed', error: 'missing' })
          return
        }
        if (task.retryCancel && e.message !== 'offline') {
          change(id, { stopping: false, retryCancel: false })
          notify(err(e.message), true)
        }
        change(id, { waiting: true })
      }
      if (alive) timer = window.setTimeout(poll, lookup(id)?.waiting ? 3000 : 750)
    }
    void poll()
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [id, owner])
  return null
}
export function taskLabel(task: Task) {
  if (task.stopping && task.waiting) return tr('بانتظار الاتصال للإلغاء', 'Reconnecting to cancel')
  if (task.stopping) return tr('جارٍ الإلغاء…', 'Cancelling…')
  if (task.waiting) return tr('بانتظار عودة الاتصال', 'Reconnecting…')
  if (task.state === 'sending') return tr('جارٍ إرسال الصورة…', 'Sending image…')
  if (task.state === 'queued') return tr('بانتظار بدء التحسين', 'Waiting to start')
  if (task.state === 'done') return tr('اكتمل تحسين الصورة', 'Enhanced image ready')
  if (task.state === 'failed') return tr('تعذّر تحسين الصورة', 'Enhancement failed')
  return tr('جارٍ تحسين الصورة', 'Enhancing image')
}
const OutsideReview = React.lazy(() => import('./upscale').then((m) => ({ default: m.EnhancementReview })))
export function EnhancementHost() {
  const account = useStore((s) => s.me?.id || '')
  const route = useStore((s) => s.route)
  const { owner, items, view } = tasks()
  const { t } = useLang()
  useEffect(() => loadTasks(account), [account])
  if (!account || owner !== account) return null
  const active = items.filter((task) => !task.hidden && task.state !== 'cancelled')
  const current = active.find(pending) || active[0]
  const review = items.find((task) => task.id === view)
  return (
    <>
      {items
        .filter((item) => item.state === 'queued' || item.state === 'running')
        .map((job) => (
          <Watch key={job.id} id={job.id} owner={owner} />
        ))}
      {current && !view && (
        <aside className={'sr-banner ' + (route === 'editor' ? 'in-editor' : '')} data-testid="sr-banner">
          <button className="sr-return" data-testid="sr-return" onClick={() => inspectTask(current.id)}>
            {pending(current) ? (
              <LoaderCircle className="spin" />
            ) : current.state === 'done' ? (
              <CheckCircle2 />
            ) : (
              <AlertCircle />
            )}
            <span>
              <strong role="status">
                {taskLabel(current)} {pending(current) && <bdi>{current.stage}%</bdi>}
              </strong>
              <small>
                <bdi>{current.name}</bdi> ·{' '}
                {pending(current) ? t('متابعة', 'View progress') : t('عرض', 'View')}
              </small>
            </span>
          </button>
          {pending(current) ? (
            <button
              className="sr-stop"
              data-testid="sr-stop"
              disabled={current.stopping}
              onClick={() => cancelTask(current)}
            >
              {t('إلغاء', 'Cancel')}
            </button>
          ) : (
            <button
              className="icon"
              aria-label={t('إخفاء الإشعار', 'Dismiss notice')}
              onClick={() => dismissTask(current.id)}
            >
              <X />
            </button>
          )}
          {pending(current) && <progress max={100} value={current.stage} />}
        </aside>
      )}
      {review && route !== 'editor' && (
        <React.Suspense fallback={null}>
          <OutsideReview key={review.id} task={review} />
        </React.Suspense>
      )}
    </>
  )
}
export function EnhancementLink({ id }: { id: string }) {
  const item = tasks((s) => s.items.find((t) => t.id === id))
  const { t } = useLang()
  if (!item || item.state === 'cancelled') return null
  return (
    <button className="textlink" onClick={() => inspectTask(id)}>
      <Sparkles />
      {pending(item) ? t('متابعة التحسين', 'View progress') : t('عرض التحسين', 'Review image')}
    </button>
  )
}

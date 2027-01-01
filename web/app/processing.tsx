'use client'
import { useEffect, useState } from 'react'
import {
  api,
  Step,
  Any,
  ops,
  opName,
  useStore,
  refresh,
  showError,
  notify,
  useLang,
  err,
  T,
  Kind,
  Media,
  formats,
  num,
  step,
} from './common'
import { Play, X, ArrowUp, ArrowDown, Check, Trash2, LoaderCircle } from 'lucide-react'
export const stateName = (s: string, t: T): string =>
  (
    ({
      queued: t('في الانتظار', 'Queued'),
      running: t('قيد التنفيذ', 'Processing'),
      done: t('اكتملت المعالجة', 'Complete'),
      failed: t('فشلت المعالجة', 'Failed'),
      cancelled: t('أُلغيت المهمة', 'Cancelled'),
    }) as Any
  )[s] || s
export function available(op: string, services: Any) {
  return (op !== 'ocr' || services.ocr) && (op !== 'speech' || services.speech)
}
export function Params({ s, change }: { s: Step; change: (v: Step) => void }) {
  const { t, en } = useLang()
  const o = ops[s.op]
  if (!o) return null
  const slider = (label: string, k: 'value' | 'x' | 'y' | 'height' | 'end', lo: number, hi: number) => (
    <label className="slider" key={k}>
      <span className="row spread">
        {label}
        <input
          type="number"
          step="any"
          value={s[k] ?? 0}
          min={lo}
          max={hi}
          onChange={(e) => change({ ...s, [k]: +e.target.value })}
        />
      </span>
      <input
        aria-label={label}
        type="range"
        min={lo}
        max={hi}
        value={s[k] ?? 0}
        step={s.op === 'trim' || s.op === 'frame' ? 0.1 : 1}
        onChange={(e) => change({ ...s, [k]: +e.target.value })}
      />
    </label>
  )
  return (
    <div className="params">
      {o.a && <small>{en ? o.e : o.a}</small>}
      {o.min != null &&
        slider(
          s.op === 'trim'
            ? t('من الثانية', 'From second')
            : s.op === 'crop'
              ? t('العرض ٪', 'Width %')
              : s.op === 'repair'
                ? t('نصف القطر ٪', 'Radius %')
                : opName(s.op, t),
          'value',
          o.min,
          o.max!,
        )}
      {s.op === 'trim' && slider(t('إلى الثانية', 'End second'), 'end', 0.1, 7200)}
      {s.op === 'crop' && slider(t('الارتفاع ٪', 'Height %'), 'height', 1, 100)}
      {['crop', 'repair'].includes(s.op) && (
        <>
          {slider('X %', 'x', 0, 100)}
          {slider('Y %', 'y', 0, 100)}
        </>
      )}
    </div>
  )
}
export function useProcess(onDone?: (j: Any) => void) {
  const [jobs, update] = useState<Any[]>([]),
    [posting, post] = useState(false)
  const busy = posting || jobs.some((j) => ['queued', 'running'].includes(j.state))
  useEffect(() => {
    if (!jobs.some((j) => ['queued', 'running'].includes(j.state))) return
    let stop = false
    const timer = setTimeout(async () => {
      try {
        const results = await Promise.all(
          jobs.map((j) => (['queued', 'running'].includes(j.state) ? api('job/' + j.id) : j)),
        )
        if (stop) return
        update(results)
        results.forEach((r, i) => {
          if (r.state !== jobs[i].state && r.state === 'done') {
            refresh()
            onDone?.(r)
          } else if (r.state === 'failed' && jobs[i].state !== 'failed') {
            notify(err(r.error), true)
          }
        })
      } catch (e) {
        if (!stop) {
          showError(e)
          update([...jobs])
        }
      }
    }, 720)
    return () => {
      clearTimeout(timer)
      stop = true
    }
  }, [jobs])
  async function run(items: Media[], steps: Step[], fmt?: string, extra: Any = {}) {
    if (!items.length || busy) return
    post(true)
    update([])
    const current = []
    try {
      for (const a of items)
        current.push(
          await api('process/' + a.id, 'POST', { steps, fmt: fmt || formats[a.kind][0], ...extra }),
        )
    } catch (e) {
      showError(e)
    } finally {
      update(current)
      post(false)
    }
  }
  return { run, busy, jobs }
}
export function JobList({ jobs }: { jobs: Any[] }) {
  const { t } = useLang()
  return (
    <div className="joblist">
      {jobs.map((j) => (
        <div key={j.id} className="row spread">
          <span className={j.state === 'failed' ? 'bad' : ''}>
            {stateName(j.state, t)} {j.error && err(j.error, t)}
          </span>
          {['queued', 'running'].includes(j.state) ? (
            <>
              <LoaderCircle className="spin" />
              {j.total > 0 && (
                <span dir="ltr">
                  {j.stage} / {j.total}
                </span>
              )}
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
            </>
          ) : j.result ? (
            <a className="textlink" href={'#studio/' + j.asset + '/' + j.result}>
              {t('النتيجة', 'Result')}
            </a>
          ) : null}
        </div>
      ))}
    </div>
  )
}

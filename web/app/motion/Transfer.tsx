import { useEffect, useState, useRef } from 'react'
import { useLang } from '../common'
import { Upload, Film, ArrowDownToLine } from 'lucide-react'
import { type Key, retarget, stabilize, type Part } from './clips'
import { imageCanvas, validKeys, clamp, type Scene } from './project'
import { makeRig } from './rig'
import { detect } from './tracking'
import { videoSource, extract } from './reference'
import { importBVH } from './motionExport'
export type Task = (
  title: string,
  run: (signal: AbortSignal, progress: (n: number) => void) => Promise<void>,
) => void
export default function Transfer({
  scene,
  index,
  update,
  task,
  at,
  seek,
}: {
  scene: Scene
  index: number
  update: (s: Scene) => void
  task: Task
  at: number
  seek: (n: number) => void
}) {
  const { t } = useLang()
  const [video, videoSet] = useState<HTMLVideoElement>(),
    [start, begin] = useState(0),
    [end, until] = useState(3),
    [fps, rate] = useState(8),
    [part, setPart] = useState<Part>('all'),
    [power, strength] = useState(1),
    [person, select] = useState(0),
    [count, people] = useState(1),
    [hands, hand] = useState(true),
    [face, expression] = useState(false),
    [travel, root] = useState(true),
    [reverse, flip] = useState(false),
    [offset, insert] = useState(false)
  const [still, show] = useState<Key[][]>(),
    [poster, preview] = useState('')
  const holder = useRef<HTMLDivElement>(null)
  const rest = scene.actors[index].rest
  useEffect(() => {
    if (!video) return
    video.controls = true
    video.muted = true
    video.playsInline = true
    holder.current?.replaceChildren(video)
    return () => {
      video.pause()
      video.remove()
      URL.revokeObjectURL(video.src)
    }
  }, [video])
  function apply(keys: Key[]) {
    if (!validKeys(keys) || !keys.length) throw Error('no-body')
    const duration = keys.at(-1)!.time,
      from = offset || keys.length === 1 ? at : 0
    const frames = keys
      .map((k) => ({
        time: from + (reverse ? duration - k.time : k.time),
        pose: retarget(rest, k.pose, part, power, travel && keys.length > 1 ? keys[0].pose : undefined),
      }))
      .reverse()
      .sort((a, b) => a.time - b.time)
      .filter((k) => k.time <= 60)
    const actors = scene.actors.map((a, i) =>
      i !== index
        ? a
        : {
            ...a,
            keys: [
              ...(offset || keys.length === 1
                ? a.keys.filter((k) => k.time < from - 0.001 || k.time > from + duration + 0.001)
                : []),
              ...frames,
            ].sort((a, b) => a.time - b.time),
          },
    )
    update({
      ...scene,
      actors,
      duration: Math.min(60, Math.max(keys.length === 1 || offset ? scene.duration : 0.25, from + duration)),
      reference: keys,
    })
    seek(from)
  }
  function load(file: File) {
    task(t('تحليل المرجع', 'Reading reference'), async (signal) => {
      if (file.size > 512 * 1024 * 1024) throw Error('limit')
      videoSet(undefined)
      show(undefined)
      preview('')
      select(0)
      people(1)
      if (file.type.startsWith('video/')) {
        const v = await videoSource(file)
        if (signal.aborted) {
          URL.revokeObjectURL(v.src)
          return
        }
        begin(0)
        until(Math.min(6, v.duration))
        videoSet(v)
        people(Math.max(1, (await detect(v, { video: true })).length))
      } else if (/\.(bvh|json)$/i.test(file.name)) {
        if (file.size > 32e6) throw Error('limit')
        const text = await file.text()
        const frames: Key[] = /\.bvh$/i.test(file.name) ? importBVH(text, rest) : JSON.parse(text)
        if (!Array.isArray(frames) || !validKeys(frames)) throw Error('project')
        apply(frames)
      } else {
        const photo = await imageCanvas(file, 1280)
        const detections = await detect(photo, { hands: true, face: true })
        if (!detections.length) throw Error('no-body')
        preview(photo.toDataURL('image/webp', 0.77))
        const frames = detections.map((d) => [{ time: 0, pose: makeRig(d, photo.width, photo.height) }])
        people(frames.length)
        show(frames)
        apply(frames[0])
      }
    })
  }
  return (
    <>
      <label className="btn">
        <Upload />
        {t('اختيار صورة أو فيديو', 'Choose image or video')}
        <input
          hidden
          type="file"
          data-testid="mt-reference"
          accept="image/*,video/*,.bvh,.json"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) load(f)
            e.target.value = ''
          }}
        />
      </label>
      <small>
        {t(
          'تنقل الوضعية فقط. يقبل أيضًا حركة BVH أو JSON.',
          'Transfer pose only. BVH and JSON clips are supported.',
        )}
      </small>
      <div ref={holder} />
      {poster && <img className="mt-preview" alt={t('صورة مرجعية', 'Reference')} src={poster} />}
      {count > 1 && (
        <label>
          {t('شخص المرجع', 'Reference person')}
          <select value={person} onChange={(e) => select(+e.target.value)}>
            {Array.from({ length: count }, (_, i) => (
              <option key={i} value={i}>
                {i + 1}
              </option>
            ))}
          </select>
        </label>
      )}
      {video && (
        <>
          <div className="mt-pair">
            <label>
              {t('من ثانية', 'Start (s)')}
              <input
                type="number"
                min={0}
                max={video.duration}
                step=".1"
                value={start}
                onChange={(e) => {
                  begin(clamp(+e.target.value, 0, video.duration))
                  video.currentTime = clamp(+e.target.value, 0, video.duration)
                }}
              />
            </label>
            <label>
              {t('إلى ثانية', 'End (s)')}
              <input
                type="number"
                min={0}
                max={video.duration}
                value={end}
                step=".1"
                onChange={(e) => until(clamp(+e.target.value, 0, video.duration))}
              />
            </label>
          </div>
          <label>
            {t('عينات في الثانية', 'Samples per second')}
            <select value={fps} onChange={(e) => rate(+e.target.value)}>
              {[4, 8, 12, 16, 24].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label>
            <input type="checkbox" checked={hands} onChange={(e) => hand(e.target.checked)} />
            {t('التقاط الأصابع', 'Track fingers')}
          </label>
          <label>
            <input type="checkbox" checked={face} onChange={(e) => expression(e.target.checked)} />
            {t('تفاصيل الوجه', 'Track face')}
          </label>
        </>
      )}
      <label>
        {t('نقل الحركة إلى', 'Apply to')}
        <select value={part} onChange={(e) => setPart(e.target.value as Part)}>
          {['all', 'upper', 'lower', 'hands', 'face'].map((p, i) => (
            <option key={p} value={p}>
              {t(['كامل الجسم', 'الجزء العلوي', 'الساقان', 'اليدان', 'الوجه'][i], p)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t('قوة الحركة', 'Influence')} {Math.round(power * 100)}%
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={power}
          onChange={(e) => strength(+e.target.value)}
        />
      </label>
      <label>
        <input type="checkbox" checked={travel} onChange={(e) => root(e.target.checked)} />
        {t('تتبّع انتقال الجسم', 'Include travel')}
      </label>
      <label>
        <input type="checkbox" checked={reverse} onChange={(e) => flip(e.target.checked)} />
        {t('عكس المقطع', 'Reverse clip')}
      </label>
      <label>
        <input type="checkbox" checked={offset} onChange={(e) => insert(e.target.checked)} />
        {t('إدراج عند المؤشر', 'Insert at playhead')}
      </label>
      {video && (
        <button
          className="btn primary"
          data-testid="mt-extract"
          onClick={() =>
            task(t('تتبّع حركة الفيديو', 'Tracking video'), async (signal, progress) => {
              if (end <= start || end - start > 60) throw Error('trim')
              video.pause()
              const data = await extract(video, { start, end, fps, person, hands, face, signal, progress })
              apply(stabilize(data))
            })
          }
        >
          <Film />
          {t('استخراج الحركة', 'Extract motion')}
        </button>
      )}
      {(still?.length || scene.reference.length) > 0 && (
        <button
          className="btn"
          data-testid="mt-retarget"
          onClick={() =>
            task(t('نقل الحركة', 'Transferring'), async () => apply(still?.[person] ?? scene.reference))
          }
        >
          <ArrowDownToLine />
          {t('تطبيق المرجع مجددًا', 'Reapply reference')}
        </button>
      )}
    </>
  )
}

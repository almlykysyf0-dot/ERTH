import React, { useState, useEffect, useRef } from 'react'
import {
  Activity,
  ArrowLeftRight,
  Box,
  Camera,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  ClipboardPaste,
  Copy,
  Diamond,
  Download,
  Eye,
  EyeOff,
  Focus,
  FolderOpen,
  Hand,
  ImagePlus,
  Layers3,
  LoaderCircle,
  Lock,
  Maximize,
  MousePointer2,
  Move,
  Pause,
  PersonStanding,
  Play,
  Redo2,
  Repeat2,
  RotateCcw,
  Save,
  ScanLine,
  Sparkles,
  Trash2,
  Undo2,
  Unlock,
  Video,
  WandSparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { saveBlob, useLang, Dialog } from '../common'
import { label, hand, move, mirror, rotate, type Pose, type Pt } from './rig'
import { sample, sequence, parseMotion, preset, type Key } from './clips'
import {
  imageCanvas,
  prepare,
  clamp,
  initial,
  createActor,
  manualPoints,
  manualPose,
  draft,
  pack,
  unpack,
  setKey,
  cameraAt,
  type Actor,
  type Sources,
  type Scene,
  type Project,
  type Assets,
} from './project'
import { drawOrbit, orbitCamera, type Orbit } from './orbit'
import { skin, clear, render, handles, matrix } from './stage'
import { release, trackingStatus, trackingModels } from './tracking'
import EffectsPanel from './EffectsPanel'
import Transfer, { type Task } from './Transfer'
import Delivery from './Delivery'

const icons = [PersonStanding, Activity, Video, Sparkles, Camera]
const order = ['body', 'left', 'right', 'face']
const bodyNames = ['الجسم', 'اليد اليسرى', 'اليد اليمنى', 'الوجه']
const clipIds = ['wave', 'walk', 'jump', 'dance', 'run', 'bow', 'squat', 'reach']
const clipNames = ['تلويح', 'مشي', 'قفز', 'رقص', 'ركض', 'انحناء', 'قرفصاء', 'مدّ الذراع']
const widthHome = 0.86
const defaultScene = initial([])
type Drag = {
  orbit?: Orbit
  source: Scene
  pose: Pose
  id: number
  point: Pt
  cx: number
  cy: number
  pan: boolean
  paint: boolean
  changed: boolean
}
function NumberField({ axis, value, commit }: { axis: string; value: number; commit: (n: number) => void }) {
  const [draft, write] = useState<string>()
  return (
    <input
      type="number"
      data-testid={'mt-' + axis}
      value={draft ?? Math.round(value)}
      step={1}
      onChange={(e) => write(e.target.value)}
      onBlur={(e) => {
        const n = e.currentTarget.valueAsNumber
        if (draft !== undefined && Number.isFinite(n) && Math.round(value) !== n)
          commit(clamp(n, -8000, 8000))
        write(undefined)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          write(undefined)
          e.preventDefault()
        }
      }}
    />
  )
}
export default function MotionStudio() {
  const { en, t } = useLang()
  const [src, source] = useState<Sources>(),
    [scene, set] = useState<Scene>(defaultScene),
    [name, title] = useState('ERTH')
  const [index, select] = useState(0),
    [joint, focus] = useState(16),
    [tab, choose] = useState(0),
    [group, part] = useState('body')
  const [playing, play] = useState(false),
    [loop, repeat] = useState(true),
    [speed, pace] = useState(1),
    [time, seek] = useState(0),
    [zoom, scale] = useState(widthHome),
    [center, pan] = useState({ x: 0, y: 0 })
  const [mode, method] = useState<'ik' | 'fk' | 'free'>('ik'),
    [bones, overlay] = useState(true),
    [original, compare] = useState(false)
  const [orbit, look] = useState<Orbit>(),
    [quality, qualitySet] = useState(-1),
    [autoLevel, adapt] = useState(1)
  const [liveFps, measure] = useState<number>()
  const preview = quality < 0 ? autoLevel : quality
  const previewRate = Math.min(scene.fps, [12, 24, 30, 60][preview])
  const [manual, mark] = useState<HTMLCanvasElement>(),
    [dots, place] = useState<Pt[]>([])
  const [loading, job] = useState(''),
    [progress, tick] = useState(-1),
    [info, settings] = useState(false),
    [save, delivery] = useState(false),
    [auto, autosave] = useState(false),
    [resume, backup] = useState(false),
    [notice, warning] = useState('')
  const [past, history] = useState<Scene[]>([]),
    [future, forward] = useState<Scene[]>([]),
    [clipboard, copy] = useState<Pose>()
  const [prompt, phrase] = useState(''),
    [tool, toolset] = useState('select'),
    [radius, brush] = useState(45),
    [timeline, stretch] = useState(1),
    [size, resize] = useState(0)
  const canvas = useRef<HTMLCanvasElement>(null),
    host = useRef<HTMLDivElement>(null),
    abort = useRef<AbortController | null>(null),
    drag = useRef<Drag | null>(null),
    assets = useRef<Promise<Assets> | null>(null)
  const retime = useRef<{ scene: Scene; startX: number; width: number; actor: number; key: number } | null>(
    null,
  )
  const actor = scene.actors[index],
    p = actor ? sample(actor.keys, time, scene.smooth) : [],
    point = p[joint]
  const w = src?.original.width ?? manual?.width ?? 1,
    h = src?.original.height ?? manual?.height ?? 1
  const flat = !!scene.flat
  const view = {
    zoom,
    cx: center.x,
    cy: center.y,
    joint,
    group,
    index,
    flat,
    skeleton: bones && !playing,
    original,
  }
  const live = useRef(true)
  const panels = en
    ? ['Rig', 'Motion', 'Transfer', 'Effects', 'Scene']
    : ['المفاصل', 'الحركات', 'نقل الحركة', 'المؤثرات', 'المشهد']
  const task: Task = async (text, run) => {
    if (abort.current) return
    const controller = (abort.current = new AbortController())
    play(false)
    job(text)
    tick(-1)
    warning('')
    try {
      await run(controller.signal, tick)
    } catch (e: any) {
      const code = e?.message
      if (!controller.signal.aborted) {
        const messages: Record<string, string> = {
          'no-body': t('تعذّر تحديد شخص واضح. جرّب لقطة أوضح.', 'No clear pose. Try a clearer frame.'),
          project: t('ملف الحركة غير صالح أو يتجاوز الحدود.', 'Invalid project or motion file.'),
          tracking: t(
            'تعذّر تشغيل نماذج الحركة المحلية. تحقّق من ملفات النماذج.',
            'Could not run local models. Check the installation.',
          ),
          trim: t(
            'حدّد مقطعًا بين بداية ونهاية صالحتيْن حتى 60 ثانية.',
            'Choose a valid segment of up to 60 seconds.',
          ),
          limit: t('الملف أكبر من حد المعالجة المحلية.', 'File exceeds local limits.'),
          video: t('تعذّر قراءة الفيديو، جرّب MP4 أو WebM.', 'Unreadable video. Try MP4 or WebM.'),
        }
        warning(
          messages[code] ||
            t('تعذّر إتمام العملية. راجع صيغة الملف.', 'Could not complete the operation. Check the file.'),
        )
        console.warn('Motion Studio', code)
      }
    } finally {
      if (abort.current === controller) {
        job('')
        abort.current = null
      }
    }
  }
  function cancel() {
    abort.current?.abort()
    release()
  }
  function update(next: Scene, prev = scene) {
    if (next === prev) return
    history((a) => a.slice(-23).concat(prev))
    forward([])
    set(next)
    play(false)
    compare(false)
  }
  function edit(patch: Partial<Actor>) {
    return { ...scene, actors: scene.actors.map((a, i) => (i === index ? { ...a, ...patch } : a)) }
  }
  function change(pose: Pose) {
    update(edit({ keys: setKey(actor.keys, time, pose) }))
  }
  function undo(redo = false) {
    const arr = redo ? future : past,
      last = arr.at(-1)
    if (!last) return
    if (redo) {
      forward(arr.slice(0, -1))
      history(past.concat(scene))
    } else {
      history(arr.slice(0, -1))
      forward(future.concat(scene))
    }
    set(last)
    seek(Math.min(time, last.duration))
    play(false)
    compare(false)
  }
  function install(s: Sources, state: Scene, n: string, prev: Scene[] = []) {
    look(undefined)
    measure(undefined)
    source(s)
    set(state)
    title(n.slice(0, 88))
    history(prev)
    forward([])
    assets.current = null
    place([])
    mark(undefined)
    focus(16)
    part('body')
    choose(0)
    select(0)
    seek(0)
    compare(false)
    overlay(true)
    toolset('select')
    copy(undefined)
    scale(widthHome)
    pan({ x: s.original.width / 2, y: s.original.height / 2 })
  }
  async function packScene(): Promise<Project> {
    if (!src) throw Error('project')
    const data = await (assets.current ??= pack(src))
    return { version: 1, assets: data, name, scene, history: past.slice(-3) }
  }
  function open(file?: File, recover = false) {
    if (!file && !recover) return
    task(t('تجهيز الشخصية', 'Preparing character'), async (signal) => {
      if (recover || file?.name.toLowerCase().endsWith('.json')) {
        if (file && file.size > 170e6) throw Error('limit')
        const project: Project = recover ? await draft() : JSON.parse(await file!.text())
        const imported = await unpack(project)
        if (!signal.aborted) install(imported, project.scene, project.name, project.history)
        return
      }
      const c = await imageCanvas(file!)
      if (signal.aborted) return
      try {
        const result = await prepare(c, signal)
        if (signal.aborted) return
        install(result.src, result.scene, file!.name.replace(/\.[^.]+$/, ''))
        if (result.warning)
          warning(
            t(
              'تعذرت تعبئة الخلفية. يمكنك اختيار خلفية بديلة من المشهد.',
              'Could not fill the scene. Choose a replacement.',
            ),
          )
      } catch (e: any) {
        if (signal.aborted) return
        if (!['no-body', 'tracking'].includes(e.message)) throw e
        mark(c)
        place([])
        warning(
          t(
            'لم يتوفر تتبّع موثوق. حدّد 13 نقطة بالترتيب أو استخدم صورة أخرى. يفضّل استخدام PNG معزول.',
            'No reliable tracking. Mark 13 points or try another image. Use an isolated PNG.',
          ),
        )
      }
    })
  }
  useEffect(() => {
    live.current = true
    draft()
      .then((v) => {
        if (live.current) backup(!!v)
      })
      .catch(() => warning(t('التخزين المحلي غير متاح', 'Local storage unavailable')))
    return () => {
      live.current = false
      cancel()
    }
  }, [])
  useEffect(
    () => () => {
      if (src) clear(src)
    },
    [src],
  )
  useEffect(() => {
    if (!auto || !src) return
    let alive = true
    const timer = setTimeout(async () => {
      try {
        const doc = await packScene()
        if (alive) {
          await draft(doc)
          backup(true)
        }
      } catch {
        if (alive) {
          autosave(false)
          warning(t('تعذّر حفظ المسودة. نزّل المشروع.', 'Draft failed. Download your project.'))
        }
      }
    }, 900)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [auto, src, scene, name])
  useEffect(() => {
    if (!canvas.current) return
    const c = canvas.current
    const observer = new ResizeObserver(() => {
      const ratio = Math.min(devicePixelRatio, [0.65, 1, 1.5, 2][preview])
      const width = Math.max(1, Math.round(c.clientWidth * ratio)),
        height = Math.max(1, Math.round(c.clientHeight * ratio))
      if (c.width !== width || c.height !== height) {
        c.width = width
        c.height = height
        resize((prev) => prev + 1)
      }
    })
    observer.observe(c)
    return () => observer.disconnect()
  }, [src, manual, preview])
  useEffect(() => {
    const c = canvas.current
    if (!c || !src || manual) return
    if (orbit) drawOrbit(c.getContext('2d')!, actor.rest, p, joint, group, orbit, zoom)
    else render(c.getContext('2d')!, src, scene, time, view, flat)
  }, [
    src,
    scene,
    time,
    joint,
    group,
    index,
    bones,
    original,
    zoom,
    center,
    flat,
    size,
    manual,
    playing,
    orbit,
  ])
  useEffect(() => {
    if (!playing) return
    const started = performance.now(),
      start = time
    let raf = 0,
      last = -1,
      since = started,
      count = 0
    const frame = (now: number) => {
      const value = start + ((now - started) * speed) / 1000
      if (value >= scene.duration && !loop) {
        seek(scene.duration)
        play(false)
        return
      }
      const key = Math.floor(value * previewRate)
      if (last !== key) {
        seek(value % scene.duration)
        last = key
        count++
        if (now - since >= 1200 && document.visibilityState === 'visible') {
          const actual = (count * 1000) / (now - since),
            target = Math.min(previewRate * speed, 60)
          measure(Math.round(actual))
          if (quality < 0 && target > 8) {
            if (actual < target * 0.76) adapt((v) => Math.max(0, v - 1))
            else if (actual > target * 0.97 && preview === 1 && navigator.hardwareConcurrency >= 8) adapt(2)
          }
          since = now
          count = 0
        }
      }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [playing, speed, loop, scene.duration, previewRate, quality, preview])
  function go(at: number) {
    play(false)
    seek(clamp(at, 0, scene.duration))
  }
  function toggle() {
    if (!playing && time >= scene.duration) seek(0)
    compare(false)
    play(!playing)
  }
  useEffect(() => {
    function hot(e: KeyboardEvent) {
      if (
        !src ||
        loading ||
        save ||
        info ||
        manual ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      )
        return
      if ((e.ctrlKey || e.metaKey) && ['z', 'y'].includes(e.key.toLowerCase())) {
        e.preventDefault()
        undo(e.shiftKey || e.key === 'y')
      } else if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault()
        toggle()
      } else if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault()
        go(time + (e.key === 'ArrowLeft' ? -1 : 1) / scene.fps)
      }
    }
    document.addEventListener('keydown', hot)
    return () => document.removeEventListener('keydown', hot)
  })
  function coords(e: React.PointerEvent<HTMLCanvasElement>) {
    const c = e.currentTarget,
      r = c.getBoundingClientRect()
    if (orbit)
      return {
        x: ((e.clientX - r.left) * c.width) / r.width,
        y: ((e.clientY - r.top) * c.height) / r.height,
        z: 0,
      }
    const map = matrix(c.width, c.height, src!, scene, time, view)
    const a = map.inverse().transformPoint({
      x: ((e.clientX - r.left) * c.width) / r.width,
      y: ((e.clientY - r.top) * c.height) / r.height,
    })
    return { x: a.x, y: a.y, z: 0 }
  }
  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!src || original || loading || !actor.visible || playing) return
    const a = coords(e)
    let id = joint
    let panMode = tool === 'pan' || e.button !== 0 || e.altKey
    const c = e.currentTarget
    const projection = orbit ? orbitCamera(c.width, c.height, actor.rest, zoom, orbit) : null
    if (!panMode && tool !== 'weight') {
      const radius = projection
        ? (16 * c.width) / c.clientWidth
        : 18 /
          (Math.min(e.currentTarget.clientWidth / w, e.currentTarget.clientHeight / h) *
            zoom *
            cameraAt(scene.camera, time).zoom)
      let distance = radius
      id = -1
      for (const i of handles(group)) {
        const hit = projection?.project(p[i]) ?? p[i]
        const d = Math.hypot(hit.x - a.x, hit.y - a.y)
        if (d < distance) {
          distance = d
          id = i
        }
      }
      if (orbit && id < 0) panMode = true
      else if (id < 0 || (!bones && !orbit)) return
      else focus(id)
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = {
      orbit,
      source: scene,
      pose: p,
      id,
      point: a,
      cx: center.x,
      cy: center.y,
      pan: panMode,
      paint: tool === 'weight',
      changed: false,
    }
  }
  function dragging(e: React.PointerEvent<HTMLCanvasElement>) {
    const state = drag.current
    if (!state || !src) return
    const a = coords(e),
      i = state.id
    if (state.pan && state.orbit) {
      const speed = 5.2 / e.currentTarget.width
      look({
        yaw: state.orbit.yaw + (a.x - state.point.x) * speed,
        pitch: clamp(state.orbit.pitch + (a.y - state.point.y) * speed, -1.42, 1.42),
      })
      return
    }
    if (state.pan) {
      pan({ x: center.x + state.point.x - a.x, y: center.y + state.point.y - a.y })
      return
    }
    if (state.paint || actor.locks.includes(i)) return
    const dx = a.x - state.point.x,
      dy = a.y - state.point.y
    const start = state.pose[i],
      c = e.currentTarget
    const target = state.orbit
      ? orbitCamera(c.width, c.height, actor.rest, zoom, state.orbit).translate(start, dx, dy)
      : { ...start, x: start.x + dx, y: start.y + dy }
    const pose = move(state.pose, i, target, mode, actor.locks)
    state.changed = true
    set(edit({ keys: setKey(actor.keys, time, pose) }))
  }
  function up(e: React.PointerEvent<HTMLCanvasElement>) {
    const state = drag.current
    drag.current = null
    if (!state) return
    if (!state.pan && state.paint && actor.paint.length < 2000) {
      const a = coords(e)
      update(edit({ paint: actor.paint.concat({ x: a.x, y: a.y, index: joint, strength: 0.95, radius }) }))
    } else if (state.changed) {
      history((a) => a.slice(-23).concat(state.source))
      forward([])
    }
  }
  function slideKey(e: React.PointerEvent<HTMLButtonElement>) {
    const start = retime.current
    if (!start || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    const keys = start.scene.actors[start.actor].keys
    const key = keys[start.key],
      step = 1 / start.scene.fps
    const earliest = start.key > 0 ? keys[start.key - 1].time + 0.002 : 0
    const latest = Math.min(start.scene.duration, keys[start.key + 1] ? keys[start.key + 1].time - 0.002 : 60)
    if (earliest > latest) return
    const delta = ((e.clientX - start.startX) * start.scene.duration) / start.width
    const at = clamp(Math.round((key.time + delta) / step) * step, earliest, latest)
    const actors = start.scene.actors.map((a, n) =>
      n !== start.actor ? a : { ...a, keys: keys.map((k, j) => (j !== start.key ? k : { ...k, time: at })) },
    )
    set({ ...start.scene, actors })
    go(at)
  }
  function finishKey(e: React.PointerEvent<HTMLButtonElement>) {
    const start = retime.current
    retime.current = null
    if (!start || start.scene === scene) return
    if (e.type === 'pointercancel') {
      set(start.scene)
      go(start.scene.actors[start.actor].keys[start.key].time)
    } else {
      history((a) => a.slice(-23).concat(start.scene))
      forward([])
    }
  }
  function zoomAt(val: number, at?: Pt) {
    if (at) pan({ x: at.x, y: at.y })
    scale(clamp(val, 0.35, 14))
  }
  function chooseGroup(g: string) {
    part(g)
    toolset('select')
    overlay(true)
    const id = g === 'left' ? 33 : g === 'right' ? 54 : g === 'face' ? 79 : 16
    focus(id)
    if (g === 'body') {
      scale(widthHome)
      pan({ x: w / 2, y: h / 2 })
    } else if (!orbit && p[id].x >= 0 && p[id].x <= w && p[id].y >= 0 && p[id].y <= h)
      zoomAt(g === 'face' ? 3 : 5, p[id])
  }
  function apply(keys: Key[]) {
    if (!keys.length) {
      warning(t('جرّب «امش ثم اقفز» أو «لوّح باليد اليسرى».', 'Try “walk then jump” or “wave left”.'))
      return
    }
    warning('')
    seek(0)
    const duration = Math.max(0.2, keys.at(-1)!.time)
    update({
      ...edit({ keys }),
      duration: Math.min(
        60,
        Math.max(duration, ...scene.actors.map((a, i) => (i === index ? 0 : a.keys.at(-1)!.time))),
      ),
    })
    play(true)
  }
  const skeletonMode = (i: number) => ['ik', 'fk', 'free'][i] as typeof mode
  const fileInput = (id: string, accept: string, fn: (f: File) => void) => (
    <input
      type="file"
      hidden
      accept={accept}
      data-testid={id}
      onChange={(e) => {
        const f = e.currentTarget.files?.[0]
        e.currentTarget.value = ''
        if (f) fn(f)
      }}
    />
  )
  const atKey = actor?.keys.find((k) => Math.abs(k.time - time) < 0.001)
  const camera = cameraAt(scene.camera, time)
  const ready = !!src && !!actor && !manual
  const status = trackingStatus()
  const headers = (
    <div className="mt-tools">
      <label className="btn" title={t('صورة جديدة', 'Import image')}>
        <ImagePlus />
        {t('صورة', 'Image')}
        {fileInput('mt-image', 'image/jpeg,image/png,image/webp,image/bmp', open)}
      </label>
      <label className="btn">
        <FolderOpen />
        {t('فتح مشروع', 'Open')}
        {fileInput('mt-open', '.json', open)}
      </label>
      {ready && (
        <>
          <button
            className="btn"
            data-testid="mt-save"
            onClick={() =>
              task(t('حفظ المشروع', 'Saving project'), async () =>
                saveBlob(
                  new Blob([JSON.stringify(await packScene())], { type: 'application/json' }),
                  name + '.motion.json',
                ),
              )
            }
          >
            <Save />
            {t('حفظ', 'Save')}
          </button>
          <button
            className="btn primary"
            data-testid="mt-export"
            onClick={() => {
              play(false)
              delivery(true)
            }}
          >
            <Download />
            {t('تصدير', 'Export')}
          </button>
        </>
      )}
      <button
        className="icon"
        title={t('المعالجة المحلية', 'Local processing')}
        onClick={() => settings(true)}
      >
        <CircleHelp />
      </button>
    </div>
  )
  return (
    <section
      className="mt"
      data-testid="motion-studio"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        if (!loading) open(e.dataTransfer.files[0])
      }}
    >
      <header>
        <div>
          <b>
            <Activity /> {t('استوديو حركة الجسم', 'Body Motion Studio')}
          </b>
          {ready && (
            <input
              aria-label={t('اسم المشروع', 'Project name')}
              maxLength={88}
              value={name}
              onChange={(e) => title(e.target.value)}
            />
          )}
        </div>
        {headers}
      </header>
      {notice && (
        <div className="mt-warn" role="alert">
          {notice}
          <button className="icon" onClick={() => warning('')}>
            <X />
          </button>
        </div>
      )}
      {manual ? (
        <div className="mt-manual">
          <b>
            {dots.length + 1} / 13 · {t('اضغط على', 'Mark')} {label(manualPoints[dots.length], en)}
          </b>
          <canvas
            ref={(c) => {
              if (!c) return
              c.width = manual.width
              c.height = manual.height
              const ctx = c.getContext('2d')!
              ctx.drawImage(manual, 0, 0)
              ctx.fillStyle = '#f0b54c'
              ctx.strokeStyle = '#143b31'
              for (const pt of dots) {
                ctx.beginPath()
                ctx.arc(pt.x, pt.y, manual.width * 0.012, 0, Math.PI * 2)
                ctx.fill()
                ctx.stroke()
              }
            }}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              const next = dots.concat({
                x: ((e.clientX - r.left) * manual.width) / r.width,
                y: ((e.clientY - r.top) * manual.height) / r.height,
                z: 0,
              })
              if (next.length === 13) {
                install(
                  { original: manual, layers: [manual] },
                  initial([createActor(manualPose(next, manual.width, manual.height))]),
                  'ERTH',
                )
                warning('')
              } else place(next)
            }}
          />
          <div className="mt-row">
            <button className="btn" onClick={() => place(dots.slice(0, -1))}>
              {t('تراجع', 'Undo point')}
            </button>
            <button
              className="btn"
              onClick={() => {
                mark(undefined)
                warning('')
              }}
            >
              {t('إلغاء', 'Cancel')}
            </button>
          </div>
        </div>
      ) : !ready ? (
        <div className="mt-welcome">
          <div>
            <span className="mt-eyebrow">
              <ScanLine />
              {t('معالجة محلية على جهازك', 'LOCAL PROCESSING')}
            </span>
            <h1>{t('حرّك شخصيتك', 'Animate your character')}</h1>
            <p>
              {t(
                'ارفع صورة يظهر فيها الجسم بوضوح. حرّك المفاصل مباشرة أو انقل الحركة من صورة أو مقطع فيديو.',
                'Choose a photo with a clear silhouette. Pose the joints or transfer movement from another image or a video.',
              )}
            </p>
            <label className="btn primary">
              <ImagePlus />
              {t('اختر صورة الشخصية', 'Choose character')}
              {fileInput('mt-start', 'image/jpeg,image/png,image/webp,image/bmp', open)}
            </label>
            <small>{t('أو اسحب صورة هنا', 'Or drop an image here')} · PNG, JPG, WebP</small>
            {resume && (
              <button className="btn" data-testid="mt-resume" onClick={() => open(undefined, true)}>
                <RotateCcw />
                {t('استعادة المسودة المحلية', 'Recover local draft')}
              </button>
            )}
          </div>
          <img src="/motion.svg" alt="" />
        </div>
      ) : (
        <>
          <div className="mt-layout">
            <div className="mt-main">
              <div className="mt-bar">
                <button
                  className="icon"
                  title={t('تراجع', 'Undo')}
                  data-testid="mt-undo"
                  disabled={!past.length}
                  onClick={() => undo()}
                >
                  <Undo2 />
                </button>
                <button
                  className="icon"
                  title={t('إعادة', 'Redo')}
                  disabled={!future.length}
                  onClick={() => undo(true)}
                >
                  <Redo2 />
                </button>
                <button
                  className="icon"
                  title={t('تحديد المفاصل', 'Edit joints')}
                  aria-pressed={tool === 'select'}
                  onClick={() => {
                    toolset('select')
                    overlay(true)
                  }}
                >
                  <MousePointer2 />
                </button>
                <button
                  className="icon"
                  title={t('تحريك العرض', 'Pan view')}
                  aria-pressed={tool === 'pan'}
                  onClick={() => toolset('pan')}
                >
                  <Move />
                </button>
                <button
                  className="icon"
                  data-testid="mt-orbit"
                  aria-pressed={!!orbit}
                  title={t('عرض الهيكل من زوايا مختلفة', 'Orbit skeleton')}
                  onClick={() => {
                    look(orbit ? undefined : { yaw: -0.68, pitch: 0.18 })
                    scale(widthHome)
                    compare(false)
                    toolset('select')
                    overlay(true)
                    pan({ x: w / 2, y: h / 2 })
                  }}
                >
                  <Box />
                </button>
                <button
                  className="icon"
                  disabled={!!orbit}
                  data-testid="mt-skeleton"
                  aria-pressed={bones}
                  title={t('إظهار المفاصل', 'Show skeleton')}
                  onClick={() => overlay(!bones)}
                >
                  <PersonStanding />
                </button>
                <button
                  className="icon"
                  title={t('مقارنة بالأصل', 'Compare source')}
                  aria-pressed={original}
                  onClick={() => {
                    look(undefined)
                    compare(!original)
                  }}
                >
                  <ArrowLeftRight />
                </button>
                <span />
                <button className="icon" title={t('تصغير', 'Zoom out')} onClick={() => zoomAt(zoom / 1.24)}>
                  <ZoomOut />
                </button>
                <bdi>{Math.round(zoom * 100)}%</bdi>
                <button className="icon" title={t('تكبير', 'Zoom in')} onClick={() => zoomAt(zoom * 1.24)}>
                  <ZoomIn />
                </button>
                <button
                  className="icon"
                  title={t('ملاءمة', 'Fit')}
                  onClick={() => {
                    pan({ x: w / 2, y: h / 2 })
                    scale(widthHome)
                  }}
                >
                  <Focus />
                </button>
                <button
                  className="icon"
                  title={t('ملء الشاشة', 'Full screen')}
                  onClick={() =>
                    document.fullscreenElement ? document.exitFullscreen() : host.current?.requestFullscreen()
                  }
                >
                  <Maximize />
                </button>
              </div>
              <div className={'mt-view ' + tool} ref={host}>
                <canvas
                  data-testid="mt-stage"
                  ref={canvas}
                  onPointerDown={down}
                  onPointerMove={dragging}
                  onPointerUp={up}
                  onPointerCancel={up}
                  onContextMenu={(e) => e.preventDefault()}
                />
                <span>
                  {orbit
                    ? t(
                        'هيكل ثلاثي الأبعاد · اسحب الفراغ للتدوير أو المفصل لتعديله',
                        '3D rig · Drag background to orbit or joint to edit',
                      )
                    : original
                      ? t('الأصل', 'Original')
                      : tool === 'weight'
                        ? t('انقر لتثبيت المنطقة بالمفصل', 'Click to bind area')
                        : label(joint, en)}
                </span>
                {!orbit ? (
                  <bdi>
                    {w} × {h}
                  </bdi>
                ) : (
                  <div className="mt-views">
                    {[0, -Math.PI / 2, Math.PI, Math.PI / 2].map((yaw, i) => (
                      <button
                        key={i}
                        className="btn"
                        data-testid={'mt-angle-' + i}
                        onClick={() => look({ yaw, pitch: 0 })}
                      >
                        {t(['أمام', 'يمين', 'خلف', 'يسار'][i], ['Front', 'Right', 'Back', 'Left'][i])}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="mt-transport" dir="ltr">
                <button
                  className="icon"
                  title={t('الإطار السابق', 'Previous frame')}
                  onClick={() => go(time - 1 / scene.fps)}
                >
                  <ChevronLeft />
                </button>
                <button
                  className="mt-play"
                  data-testid="mt-play"
                  aria-label={t('تشغيل وإيقاف', 'Play or pause')}
                  aria-pressed={playing}
                  onClick={toggle}
                >
                  {playing ? <Pause /> : <Play />}
                </button>
                <button
                  className="icon"
                  title={t('الإطار التالي', 'Next frame')}
                  onClick={() => go(time + 1 / scene.fps)}
                >
                  <ChevronRight />
                </button>
                <button
                  className="icon"
                  aria-pressed={loop}
                  title={t('تكرار', 'Loop')}
                  onClick={() => repeat(!loop)}
                >
                  <Repeat2 />
                </button>
                <select
                  aria-label={t('السرعة', 'Speed')}
                  value={speed}
                  onChange={(e) => pace(+e.target.value)}
                >
                  {[0.25, 0.5, 1, 1.5, 2].map((s) => (
                    <option key={s} value={s}>
                      {s}×
                    </option>
                  ))}
                </select>
                <bdi>
                  {time.toFixed(2)} / {scene.duration.toFixed(2)} s
                </bdi>
                <span />
                <button className="icon" title={t('نسخ الوضعية', 'Copy pose')} onClick={() => copy(p)}>
                  <Copy />
                </button>
                <button
                  className="icon"
                  title={t('لصق الوضعية', 'Paste pose')}
                  disabled={!clipboard}
                  onClick={() => clipboard && change(clipboard)}
                >
                  <ClipboardPaste />
                </button>
                <button
                  className="icon"
                  data-testid="mt-key"
                  title={t('تثبيت الوضعية هنا', 'Add key')}
                  aria-pressed={!!atKey}
                  onClick={() => change(p)}
                >
                  <Diamond />
                </button>
                <button
                  className="icon"
                  title={t('حذف المفتاح', 'Remove key')}
                  disabled={!atKey || actor.keys.length === 1}
                  onClick={() => update(edit({ keys: actor.keys.filter((k) => k !== atKey) }))}
                >
                  <Trash2 />
                </button>
              </div>
              <div className="mt-strip" dir="ltr">
                <div style={{ width: timeline * 100 + '%' }}>
                  <input
                    type="range"
                    aria-label={t('موضع التشغيل', 'Playhead')}
                    data-testid="mt-time"
                    min={0}
                    max={scene.duration}
                    step={0.001}
                    value={time}
                    onChange={(e) => go(+e.target.value)}
                  />
                  <i className="mt-cursor" style={{ left: (time / scene.duration) * 100 + '%' }} />
                  {scene.actors.map((layer, i) => (
                    <div key={i} className={'mt-track ' + (index === i ? 'active' : '')}>
                      <small>
                        {t('شخصية', 'Actor')} {i + 1}
                      </small>
                      {layer.keys
                        .filter((k) => k.time <= scene.duration)
                        .map((key, k) => (
                          <button
                            key={k}
                            data-testid={'mt-pose-' + i + '-' + k}
                            aria-label={t('المفتاح عند الثانية ', 'Key at second ') + key.time.toFixed(2)}
                            title={key.time.toFixed(2) + 's · ' + t('اسحب لتغيير التوقيت', 'Drag to retime')}
                            style={{ left: (key.time / scene.duration) * 100 + '%' }}
                            onPointerDown={(e) => {
                              if (e.button !== 0) return
                              e.currentTarget.setPointerCapture(e.pointerId)
                              retime.current = {
                                scene,
                                startX: e.clientX,
                                width: e.currentTarget.parentElement!.clientWidth,
                                actor: i,
                                key: k,
                              }
                              select(i)
                              go(key.time)
                            }}
                            onPointerMove={slideKey}
                            onPointerUp={finishKey}
                            onPointerCancel={finishKey}
                            onClick={(e) => {
                              if (e.detail === 0) {
                                select(i)
                                go(key.time)
                              }
                            }}
                          />
                        ))}
                    </div>
                  ))}
                  {!!scene.effects.length && (
                    <div className="mt-track">
                      {scene.effects.map((f, i) => (
                        <strong
                          key={i}
                          style={{
                            left: (f.start / scene.duration) * 100 + '%',
                            width: ((f.end - f.start) / scene.duration) * 100 + '%',
                          }}
                          onClick={() => {
                            go(f.start)
                            choose(3)
                          }}
                        />
                      ))}
                    </div>
                  )}
                  {!!scene.camera.length && (
                    <div className="mt-track">
                      <small>{t('الكاميرا', 'Camera')}</small>
                      {scene.camera.map((v, i) => (
                        <button
                          key={i}
                          style={{ left: (v.time / scene.duration) * 100 + '%' }}
                          onClick={() => {
                            go(v.time)
                            choose(4)
                          }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div className="mt-foot">
                <label>
                  {t('المدة بالثواني', 'Seconds')}
                  <input
                    aria-label="Duration"
                    type="number"
                    min={0.25}
                    max={60}
                    step={0.25}
                    value={+scene.duration.toFixed(3)}
                    onChange={(e) => {
                      const duration = clamp(+e.target.value, 0.25, 60)
                      update({ ...scene, duration })
                      seek(Math.min(time, duration))
                    }}
                  />
                </label>
                <select value={scene.fps} onChange={(e) => update({ ...scene, fps: +e.target.value })}>
                  {[12, 24, 25, 30, 60].map((v) => (
                    <option key={v} value={v}>
                      {v} fps
                    </option>
                  ))}
                </select>
                <select
                  value={Number(scene.smooth)}
                  onChange={(e) => update({ ...scene, smooth: !!+e.target.value })}
                >
                  <option value={1}>{t('انتقال ناعم', 'Smooth')}</option>
                  <option value={0}>{t('خطّي', 'Linear')}</option>
                </select>
                <button
                  className="icon"
                  title={t('تكبير الخط الزمني', 'Timeline zoom')}
                  onClick={() => stretch(timeline === 4 ? 1 : timeline * 2)}
                >
                  <ZoomIn />
                  {timeline}×
                </button>
              </div>
            </div>
            <aside className="mt-aside">
              <nav>
                {icons.map((Icon, i) => (
                  <button
                    key={i}
                    data-testid={'mt-tab-' + i}
                    aria-pressed={tab === i}
                    onClick={() => {
                      choose(i)
                      toolset('select')
                    }}
                  >
                    <Icon />
                    {panels[i]}
                  </button>
                ))}
              </nav>
              <div className="mt-panel">
                <div className="mt-row">
                  <Layers3 />
                  <select data-testid="mt-actor" value={index} onChange={(e) => select(+e.target.value)}>
                    {scene.actors.map((_, i) => (
                      <option key={i} value={i}>
                        {t('الشخصية', 'Actor')} {i + 1}
                      </option>
                    ))}
                  </select>
                  <button
                    className="icon"
                    title={t('الرؤية', 'Visibility')}
                    onClick={() => update(edit({ visible: !actor.visible }))}
                  >
                    {actor.visible ? <Eye /> : <EyeOff />}
                  </button>
                </div>
                {tab === 0 && (
                  <>
                    <div className="mt-pair">
                      {order.map((g, i) => (
                        <button
                          key={g}
                          data-testid={'mt-group-' + g}
                          className="btn"
                          aria-pressed={group === g}
                          onClick={() => chooseGroup(g)}
                        >
                          {i === 1 || i === 2 ? <Hand /> : i === 3 ? <ScanLine /> : <PersonStanding />}
                          {en ? ['Body', 'Left hand', 'Right hand', 'Face'][i] : bodyNames[i]}
                        </button>
                      ))}
                    </div>
                    <div className="mt-row">
                      <select data-testid="mt-joint" value={joint} onChange={(e) => focus(+e.target.value)}>
                        {handles(group).map((i) => (
                          <option key={i} value={i}>
                            {label(i, en)}
                          </option>
                        ))}
                      </select>
                      <button
                        className="icon"
                        title={t('تثبيت المفصل', 'Lock joint')}
                        aria-pressed={actor.locks.includes(joint)}
                        onClick={() =>
                          update(
                            edit({
                              locks: actor.locks.includes(joint)
                                ? actor.locks.filter((i) => i !== joint)
                                : [...actor.locks, joint],
                            }),
                          )
                        }
                      >
                        {actor.locks.includes(joint) ? <Lock /> : <Unlock />}
                      </button>
                    </div>
                    <small>
                      {(point.visibility ?? 1) < 0.5
                        ? t('الموضع تقديري. صحّحه من «تعديل حر».', 'Estimated point. Adjust with Free edit.')
                        : t(
                            'اسحب المفصل على الصورة. النقاط المجوّفة تقديرية.',
                            'Drag on the image. Hollow handles are estimates.',
                          )}
                    </small>
                    <div className="mt-row">
                      {[0, 1, 2].map((i) => (
                        <button
                          key={i}
                          className="btn"
                          data-testid={'mt-mode-' + i}
                          aria-pressed={mode === skeletonMode(i)}
                          onClick={() => method(skeletonMode(i))}
                        >
                          {en ? ['Reach', 'Pivot', 'Free edit'][i] : ['سحب', 'دوران', 'تعديل حر'][i]}
                        </button>
                      ))}
                    </div>
                    <div className="mt-xyz" dir="ltr">
                      {(['x', 'y', 'z'] as const).map((axis) => (
                        <label key={axis}>
                          {axis.toUpperCase()}
                          <NumberField
                            axis={axis}
                            value={point[axis]}
                            commit={(v) => change(move(p, joint, { ...point, [axis]: v }, mode, actor.locks))}
                          />
                        </label>
                      ))}
                    </div>
                    <label>
                      {t('العمق · باتجاه الكاميرا', 'Depth · toward camera')}
                      <input
                        type="range"
                        data-testid="mt-depth"
                        min={-w * 1.5}
                        max={w * 1.5}
                        value={-point.z}
                        step={1}
                        onChange={(e) =>
                          change(move(p, joint, { ...point, z: -Number(e.target.value) }, mode, actor.locks))
                        }
                      />
                    </label>
                    <div className="mt-row">
                      {(['x', 'y', 'z'] as const).map((axis) => (
                        <React.Fragment key={axis}>
                          <button
                            className="btn"
                            onClick={() => change(rotate(p, joint, axis, -7, actor.locks))}
                          >
                            −{axis.toUpperCase()}
                          </button>
                          <button
                            className="btn"
                            onClick={() => change(rotate(p, joint, axis, 7, actor.locks))}
                          >
                            +{axis.toUpperCase()}
                          </button>
                        </React.Fragment>
                      ))}
                    </div>
                    {(group === 'left' || group === 'right') && (
                      <div className="mt-pair">
                        <button
                          className="btn"
                          data-testid="mt-spread"
                          onClick={() => change(hand(p, group, -1))}
                        >
                          {t('افتح اليد', 'Spread')}
                        </button>
                        <button className="btn" onClick={() => change(hand(p, group, 1))}>
                          {t('قبضة', 'Fist')}
                        </button>
                      </div>
                    )}
                    <div className="mt-pair">
                      <button className="btn" onClick={() => change(mirror(p))}>
                        <ArrowLeftRight />
                        {t('عكس', 'Mirror')}
                      </button>
                      <button className="btn" onClick={() => change(actor.rest)}>
                        <RotateCcw />
                        {t('الأصل', 'Rest')}
                      </button>
                    </div>
                    <details>
                      <summary>{t('ضبط تأثير المفصل على الصورة', 'Edit influence on image')}</summary>
                      <button
                        className="btn"
                        aria-pressed={tool === 'weight'}
                        onClick={() => {
                          look(undefined)
                          toolset(tool === 'weight' ? 'select' : 'weight')
                        }}
                      >
                        {t('فرشاة التأثير', 'Weight brush')}
                      </button>
                      <label>
                        {t('حجم الفرشاة', 'Brush size')} {radius}
                        <input
                          type="range"
                          min={3}
                          max={Math.max(5, Math.min(w / 3, 350))}
                          value={radius}
                          onChange={(e) => brush(+e.target.value)}
                        />
                      </label>
                      <small>
                        {t(
                          'ارجع إلى وضع الأصل واضغط على المنطقة المراد ربطها بالمفصل المحدّد.',
                          'Use the rest pose and click the area to bind to this joint.',
                        )}
                      </small>
                      <button
                        className="btn"
                        disabled={!actor.paint.length}
                        onClick={() => update(edit({ paint: [] }))}
                      >
                        {t('إعادة توزيع الأوزان', 'Reset weights')}
                      </button>
                    </details>
                  </>
                )}
                {tab === 1 && (
                  <>
                    <b>{t('مكتبة الحركات', 'Motion library')}</b>
                    <div className="mt-pair">
                      {clipIds.map((id, i) => (
                        <button
                          className="btn"
                          data-testid={'mt-' + id}
                          key={id}
                          onClick={() => apply(preset(actor.rest, id))}
                        >
                          <Play />
                          {en ? id : clipNames[i]}
                        </button>
                      ))}
                    </div>
                    <label>
                      {t('أمر حركي', 'Motion command')}
                      <textarea
                        value={prompt}
                        maxLength={500}
                        data-testid="mt-command"
                        placeholder={t('امش ثم اقفز', 'Walk then jump')}
                        onChange={(e) => phrase(e.target.value)}
                      />
                    </label>
                    <button
                      className="btn primary"
                      data-testid="mt-generate"
                      onClick={() => apply(sequence(actor.rest, parseMotion(prompt)))}
                    >
                      <WandSparkles />
                      {t('طبّق التسلسل', 'Apply sequence')}
                    </button>
                    <small>
                      {t(
                        'يجمع الأوامر العربية والإنجليزية المعروفة في مفاتيح قابلة للتعديل. يستبدل مسار الشخصية المحدّدة.',
                        'Combines known commands as editable keys. Replaces this character’s track.',
                      )}
                    </small>
                  </>
                )}
                {tab === 2 && <Transfer {...{ scene, index, update, task, at: time, seek: go }} />}
                {tab === 3 && <EffectsPanel {...{ scene, index, joint, time, update }} />}
                {tab === 4 && (
                  <>
                    <label>
                      {t('الخلفية', 'Background')}
                      <select
                        data-testid="mt-bg"
                        value={scene.background.startsWith('#') ? 'color' : scene.background}
                        onChange={(e) =>
                          update({
                            ...scene,
                            background: e.target.value === 'color' ? '#182921' : e.target.value,
                          })
                        }
                      >
                        <option value="transparent">{t('شفافة', 'Transparent')}</option>
                        {src.background && (
                          <option value="scene">{t('المشهد المرمّم', 'Filled scene')}</option>
                        )}
                        <option value="color">{t('لون ثابت', 'Solid color')}</option>
                        {src.replacement && (
                          <option value="replace">{t('صورة بديلة', 'Replacement image')}</option>
                        )}
                      </select>
                    </label>
                    {scene.background.startsWith('#') && (
                      <input
                        type="color"
                        value={scene.background}
                        onChange={(e) => update({ ...scene, background: e.target.value })}
                      />
                    )}
                    <label className="btn">
                      <ImagePlus />
                      {t('إضافة خلفية', 'Add backdrop')}
                      {fileInput('mt-add-bg', 'image/*', (f) =>
                        task(t('قراءة الخلفية', 'Loading background'), async () => {
                          const replacement = await imageCanvas(f)
                          source({ ...src, replacement })
                          assets.current = null
                          update({ ...scene, background: 'replace' })
                        }),
                      )}
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={!flat}
                        onChange={(e) => update({ ...scene, flat: !e.target.checked })}
                      />
                      {t('استخدام عمق المفاصل', 'Use joint depth')}
                    </label>
                    <b>{t('حركة الكاميرا', 'Camera keyframe')}</b>
                    {(['zoom', 'rotation', 'x', 'y'] as const).map((k, i) => (
                      <label key={k}>
                        {t(['التقريب', 'الميل', 'أفقي', 'عمودي'][i], k)}{' '}
                        <bdi>{camera[k].toFixed(i ? 0 : 2)}</bdi>
                        <input
                          type="range"
                          min={[0.2, -180, -w, -h][i]}
                          max={[4, 180, w, h][i]}
                          step={i ? 1 : 0.01}
                          value={camera[k]}
                          onChange={(e) =>
                            update({
                              ...scene,
                              camera: [
                                ...scene.camera.filter((v) => Math.abs(v.time - time) > 0.001),
                                { ...camera, [k]: +e.target.value },
                              ].sort((a, b) => a.time - b.time),
                            })
                          }
                        />
                      </label>
                    ))}
                    <button
                      className="btn"
                      onClick={() =>
                        update({
                          ...scene,
                          camera: scene.camera.filter((k) => Math.abs(k.time - time) > 0.001),
                        })
                      }
                    >
                      {t('حذف مفتاح الكاميرا', 'Remove camera key')}
                    </button>
                    <a className="btn" target="_blank" href="#lab/model" rel="noreferrer">
                      <Box />
                      {t('فتح مختبر المجسّمات', 'Open 3D lab')}
                    </a>
                  </>
                )}
              </div>
            </aside>
          </div>
          <footer>
            <label>
              <input type="checkbox" checked={auto} onChange={(e) => autosave(e.target.checked)} />
              {t('حفظ مسودة على هذا المتصفّح', 'Autosave a local draft')}
            </label>
            {resume && (
              <button
                className="textlink"
                onClick={() => {
                  autosave(false)
                  draft(null)
                    .then(() => backup(false))
                    .catch(() => warning(t('تعذّر حذف المسودة', 'Could not clear draft')))
                }}
              >
                {t('مسح المسودة', 'Clear draft')}
              </button>
            )}
            <small>
              {scene.actors.length} {t('شخصيات', 'actors')} · {actor.keys.length} {t('مفاتيح', 'keys')} ·{' '}
              {status.loaded.length ? t('معالجة محلية', 'Local processing') : t('وضع التحرير', 'Editing')}
            </small>
          </footer>
        </>
      )}
      {loading && (
        <div role="status" className="mt-busy">
          <div>
            <LoaderCircle className="spin" />
            <strong>{loading}</strong>
            {progress >= 0 && (
              <>
                <progress value={progress} max={100} />
                <bdi>{progress}%</bdi>
              </>
            )}
            <button className="btn" onClick={cancel}>
              {t('إلغاء', 'Cancel')}
            </button>
          </div>
        </div>
      )}
      {save && src && (
        <Delivery
          {...{
            scene,
            actor: index,
            w,
            h,
            time,
            draw: (ctx, at) => render(ctx, src, scene, at, undefined, flat),
            close: () => delivery(false),
          }}
        />
      )}
      {info && (
        <Dialog title={t('النماذج والخصوصية', 'Models and privacy')} onClose={() => settings(false)}>
          <div className="stack">
            <p>
              {t(
                'تعمل النماذج على جهازك عند الطلب. يملأ الخادم المحلي الجزء المحجوب من الخلفية عند العزل. تُقدّر الأطراف المخفية، وقد تتشوّه الصورة عند الدوران الكبير.',
                'On-demand local tracking. The local server fills background holes. Hidden points are estimates. Large rotations can stretch the image.',
              )}
            </p>
            {Object.entries(trackingModels).map(([key, m], i) => (
              <div key={key} className="spread row">
                <b>{t(['الجسم', 'اليدان', 'الوجه'][i], key)}</b>
                <bdi>
                  {(m.size / 1e6).toFixed(1)} MB ·{' '}
                  {status.loaded.some((l) => l === key) ? t('نشط', 'Loaded') : t('عند الطلب', 'On demand')}
                </bdi>
              </div>
            ))}
            <label>
              {t('جودة المعاينة', 'Preview quality')}
              <select data-testid="mt-quality" value={quality} onChange={(e) => qualitySet(+e.target.value)}>
                {[-1, 0, 1, 2, 3].map((v, i) => (
                  <option key={v} value={v}>
                    {t(
                      ['تلقائي', 'خفيفة', 'متوازنة', 'عالية', 'قصوى'][i],
                      ['Automatic', 'Fast', 'Balanced', 'High', 'Maximum'][i],
                    )}
                  </option>
                ))}
              </select>
            </label>
            <small>
              {t(
                'يتكيّف الوضع التلقائي مع سرعة العرض أثناء التشغيل. لا يؤثر هذا الخيار على التصدير.',
                'Auto adapts to measured playback speed. Export quality is independent.',
              )}
            </small>
            {liveFps !== undefined && (
              <bdi>
                {liveFps} fps · {t('آخر معاينة', 'Last preview')}
              </bdi>
            )}
            {orbit && (
              <small>
                {t(
                  'المجسّم دليل لتعديل العمق. تُصدَّر الصورة المتحركة أو حركة الهيكل حسب الصيغة.',
                  'The orbit view edits depth. Export the animated photo or the skeleton by format.',
                )}
              </small>
            )}
            <p>
              {src && (skin(src.layers[index], actor).hardware ? 'WebGL 2' : 'Canvas 2D')} ·{' '}
              {t('تُفرغ ذاكرة التتبّع بعد 45 ثانية من الخمول.', 'Tracking releases after 45 seconds idle.')}
            </p>
            <button
              className="btn"
              onClick={() => {
                release()
                settings(false)
              }}
            >
              {t('تحرير ذاكرة التتبع', 'Release tracker')}
            </button>
            <small>
              {t(
                'استخدم صورًا لديك إذن بتحريكها. ملف المشروع يحفظ الصورة والحركة معًا.',
                'Use images you have permission to animate. Project files include the source image.',
              )}
            </small>
          </div>
        </Dialog>
      )}
    </section>
  )
}

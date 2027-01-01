import React, { useEffect, useRef, useState } from 'react'
import {
  FolderOpen,
  ImagePlus,
  Undo2,
  Redo2,
  History,
  Download,
  Scan,
  Plus,
  Minus,
  RotateCcw,
  Archive,
  SplitSquareHorizontal,
  LoaderCircle,
  Check,
  Microscope,
  Save,
  ArrowLeft,
  SlidersHorizontal,
  Image as Pic,
  ArrowRight,
  CheckCircle,
  Box as Cube,
  PenTool,
  Maximize2,
  Minimize2,
  Scaling,
  Sparkles,
} from 'lucide-react'
import {
  useStore,
  useLang,
  ensure,
  err,
  api,
  refresh,
  notify,
  showError,
  saveBlob,
  Logo,
  Tools,
  Wait,
  Dialog,
  go,
  file,
  bytes,
  date,
  opName,
  type Media,
  type Any,
} from './common'
import {
  type Scene,
  type Layer,
  type Stroke,
  type Point,
  point,
  initial,
  moveWithin,
  limit,
  localPoint,
  layerAt,
  paint,
  textChange,
  fontPixels,
} from './surface'
import {
  useHistory,
  bitmap,
  useRender,
  useViewport,
  stageProduct,
  validateSize,
  validateScene,
  saveVersion,
} from './photoEngine'
import { tools, LayerList, Panel, Slider, type Tool, type Box } from './photoControls'

import { frame, photoPath, fromPhoto, keyFor, sourceKey } from './surface'
import { inside, delta, framed } from './frames'
import {
  arrange,
  frameAt,
  transfer,
  insertPhotos,
  snapToPage,
  emptyFrame,
  fillBoard,
  outputSize,
  type Output,
} from './composition'
import { CanvasSettings, Resolution, QuickBar } from './workspaceTools'
import { fontStyle } from './typefaces'
import {
  readCanvas,
  ReadingPanel,
  WordMap,
  RegionPicker,
  type Reading,
  type Rect as ReadRect,
  type WordSelection,
} from './recognition'
import { Handles } from './transform'
import { VectorOptions, traceDefaults } from './vector'
import { restorations } from './presets'
import { Enhance, EnhancementReview, stem } from './upscale'
import { inspectTask, tasks, useReview, pending } from './enhancementTasks'
import { ExportProof } from './exportProof'
import './enhance.css'

const ModelLab = React.lazy(() => import('./modelLab'))
const accept = '.jpg,.jpeg,.png,.webp,.tiff,.tif,.bmp'
function check(a: Media) {
  if (!accept.split(',').includes('.' + a.ext) || a.trash) throw Error('incompatible')
  validateSize(a.info.width, a.info.height)
  return a
}
function firstScene(a: Media, demo: boolean, version: string) {
  const doc = initial(a)
  if (version && !['restore', 'old', 'document'].includes(version)) {
    const source = a.versions.find((v) => v.id === version)
    if (!source) throw Error('missing')
    if (source.report.design) return validateScene(source.report.design)
    if (!accept.split(',').includes('.' + source.ext)) throw Error('incompatible')
    const restored = initial({ ...a, info: source.report })
    restored.layers[0].sourceVersion = source.id
    return validateScene(restored)
  }
  return demo ? stageProduct(doc, doc.layers[0], 'stone') : doc
}
export default function Photo() {
  const { t } = useLang(),
    { id, extra, tick } = useStore()
  const [ready, load] = useState<{ asset: Media; first: Scene } | null>(null),
    [error, fail] = useState('')
  useEffect(() => {
    if (ready) return
    let live = true
    fail('')
    ensure()
      .then(() => (id ? api('asset/' + id) : api('sample/product', 'POST')))
      .then((a) => {
        if (live) load({ asset: check(a), first: firstScene(a, !id, extra) })
      })
      .catch((e) => {
        if (live) fail(e.message)
      })
    return () => {
      live = false
    }
  }, [id, tick, extra, ready])
  if (!ready)
    return (
      <div className="ps-loading">
        <Logo />
        <Wait error={error} label={t('نجهّز لوحة التحرير…', 'Preparing your canvas…')} />
        <a href="#archive" className="btn">
          {t('الأرشيف', 'Archive')}
        </a>
      </div>
    )
  return (
    <Desk
      key={ready.first.layers[0].uid}
      {...ready}
      example={!id && ready.asset.name === 'product.webp' && ready.first.back === 'stone'}
      replace={load}
    />
  )
}
function Desk({
  asset,
  first,
  example,
  replace,
}: {
  asset: Media
  first: Scene
  example: boolean
  replace: (d: { asset: Media; first: Scene }) => void
}) {
  const { t, en } = useLang()
  const guest = useStore((s) => s.me?.role === 'guest')
  const review = useReview()
  const ongoing = tasks(
    (s) =>
      s.items.find((i) => !i.hidden && pending(i)) ||
      s.items.find((i) => !i.hidden && i.state !== 'cancelled'),
  )
  const { doc, put, commit, undo, redo, hasUndo, hasRedo } = useHistory(first)
  const { view, zoom, ratio, change: zoomTo } = useViewport(doc)
  const { canvas, images, busy, live, failure, retry } = useRender(doc)
  const [focus, focusMode] = useState(false)
  const [guide, guides] = useState<{ x?: number; y?: number }>({})
  const [hoverFrame, highlight] = useState('')
  const hovered = doc.layers.find((item) => item.uid === hoverFrame)
  const [resolution, output] = useState<Output>('native')
  const [pickedMedia, pickMedia] = useState<Media[]>([])
  const beforeText = useRef<Scene | null>(null)
  const [uploadCount, progress] = useState('')
  const lastTouch = useRef({ uid: '', stamp: 0 })
  const [selected, activate] = useState(first.layers.at(-1)!.uid)
  const l = doc.layers.find((o) => o.uid === selected) || doc.layers.at(-1)!
  const extra = useStore((s) => s.extra)
  const isRestoring = ['restore', 'old', 'document'].includes(extra) || !!first.layers[0]?.sourceVersion
  const [tool, choose] = useState<Tool>(
    isRestoring ? 'restore' : example ? 'back' : first.layers.length > 1 ? 'merge' : 'move',
  )
  const [lockedRatio, setRatio] = useState(true),
    [outline, setOutline] = useState(!example && !isRestoring)
  const transforming = useRef(false)
  const [split, setSplit] = useState(!!extra && first.layers[0]?.sourceVersion === extra),
    [divider, slide] = useState(50)
  const [trace, traceSettings] = useState(traceDefaults)
  const [svgReady, setSvgReady] = useState(false)
  const [box, crop] = useState<Box>({ x: 0, y: 0, w: doc.w, h: doc.h })
  const [brush, setBrush] = useState<Stroke>({
    color: '#e53c30',
    size: Math.max(4, Math.round(doc.w * 0.013)),
    mode: 'brush',
    points: [],
    opacity: 100,
  })
  const [dialog, open] = useState(''),
    [working, wait] = useState(false),
    [pixel, inspect] = useState(''),
    [compare, original] = useState(false)
  const [quality, setQuality] = useState(93),
    [format, fmt] = useState('png'),
    [result, saved] = useState<Any>(),
    [versions, list] = useState<Any[]>(asset.versions)
  const [archive, media] = useState<Media[]>([])
  const [filename, nameOutput] = useState(() => stem(asset.name).slice(0, 82) + '-ERTH')
  const [keepArchive, setArchive] = useState(true)
  const [matte, setMatte] = useState('#ffffff')
  const opaque = ['jpg', 'bmp', 'pdf'].includes(format)
  const fileBase = stem(filename),
    fileName = fileBase + '.' + format
  const sizeOut = outputSize(doc, resolution)
  const tooLarge =
    !(sizeOut.k > 0) || Math.max(sizeOut.w, sizeOut.h) > 8192 || sizeOut.w * sizeOut.h > 16000000
  const [error, notice] = useState('')

  const [drop, dropping] = useState(false)
  const [editing, edit] = useState(''),
    cancelEdit = useRef(false)
  const [backEdit, editBack] = useState(false),
    [insideFrame, panInside] = useState(false)
  const [pointMode, pointSelect] = useState<'' | 'object' | 'remove'>('')
  const [suggestion, report] = useState<Any>(),
    [before, setBefore] = useState('')
  const [reading, setReading] = useState<{ doc: Scene; result: Reading; original?: Reading }>(),
    [word, selectWord] = useState<WordSelection>(null)
  const [readRegion, choosingArea] = useState(false)
  const [readArea, markReadArea] = useState<ReadRect | null>(null)
  useEffect(() => {
    choosingArea(false)
    markReadArea(null)
    selectWord(null)
  }, [doc, tool])
  const recognized = reading?.doc === doc ? reading.result : undefined
  const frameInput = useRef<HTMLInputElement>(null)
  const adjustingBack = tool === 'back' && backEdit && !['none', 'color'].includes(doc.back)
  const target = adjustingBack ? { ...l, ...frame(doc), uid: '', hidden: false } : l
  const autoStarted = useRef(false)
  const [processing, run] = useState(false)
  const latest = useRef(doc)
  latest.current = doc
  async function suggest(kind: 'old' | 'document') {
    if (processing || l.kind !== 'photo') return
    run(true)
    try {
      const endpoint = photoPath(l, 'suggest') + (l.sourceVersion ? '&' : '?') + 'kind=' + kind
      const res = await api(endpoint, 'POST')
      if (latest.current !== doc) return
      if (canvas.current) {
        const thumb = document.createElement('canvas')
        const scale = Math.min(1, 2200 / Math.max(doc.w, doc.h))
        thumb.width = Math.max(1, Math.round(doc.w * scale))
        thumb.height = Math.max(1, Math.round(doc.h * scale))
        thumb.getContext('2d')!.drawImage(canvas.current, 0, 0, thumb.width, thumb.height)
        setBefore(thumb.toDataURL('image/png'))
      }
      report({ ...res, uid: l.uid })
      change({
        fx: { ...l.fx, ...res.settings, red: 0, green: 0, blue: 0, blur: 0, median: 0, smooth: 0 },
        hidden: false,
      })
      setSplit(true)
      original(false)
      setOutline(false)
    } catch (e) {
      showError(e)
    } finally {
      run(false)
    }
  }
  useEffect(() => {
    if (!busy && !failure && !autoStarted.current && ['old', 'document'].includes(extra)) {
      autoStarted.current = true
      suggest(extra === 'old' ? 'old' : 'document')
    }
  }, [extra, busy, failure])
  async function lift(p: Point) {
    const pt = localPoint(l, p)
    if (pt.x < 0 || pt.x >= l.nw || pt.y < 0 || pt.y >= l.nh || l.hidden)
      return notify(t('اختر نقطة داخل الصورة الظاهرة', 'Click inside a visible photo'), true)
    const fx = { ...l.fx, seed: [pt.x / l.nw, pt.y / l.nh], cut: pointMode, pick: null }
    run(true)
    try {
      const rendered = await bitmap(await api(photoPath(l), 'POST', fx, true))
      if (latest.current !== doc) return
      images.set(keyFor(sourceKey(l), fx), rendered)
      if (pointMode === 'remove') change({ fx })
      else {
        const item = {
          ...l,
          uid: crypto.randomUUID(),
          fx,
          name: t('الجسم المعزول', 'Selected object'),
          marks: [],
          hidden: false,
          shadow: 0,
        }
        commit(
          validateScene({
            ...doc,
            back: 'none',
            layers: [...doc.layers.map((o) => (o === l ? { ...o, hidden: true } : o)), item],
          }),
        )
        activate(item.uid)
      }
      pointSelect('')
    } catch (e) {
      showError(e)
    } finally {
      run(false)
    }
  }
  function beginText(item: Layer) {
    if (item.kind !== 'text' || item.hidden) return
    switchTo('text')
    activate(item.uid)
    cancelEdit.current = false
    beforeText.current = doc
    edit(item.uid)
  }
  function editItem(item?: Layer) {
    if (!item || locked || !normal || split || compare || adjustingBack) return
    if (item.kind === 'text') beginText(item)
    else if (framed(item)) {
      activate(item.uid)
      switchTo('frames')
      if (emptyFrame(item)) frameInput.current?.click()
      else panInside(true)
    }
  }
  function adjustInside() {
    const status = !insideFrame
    switchTo('frames')
    panInside(status)
  }
  function fill() {
    if (l.kind !== 'photo') return
    change(fillBoard(doc))
    switchTo('frames')
    panInside(true)
  }
  function duplicate() {
    add({
      ...l,
      uid: crypto.randomUUID(),
      name: (l.name + ' 2').slice(0, 300),
      x: l.x + doc.w * 0.04,
      y: l.y + doc.h * 0.04,
    })
  }
  function remove() {
    const layers = doc.layers.filter((o) => o !== l)
    if (!layers.length) return
    commit({ ...doc, layers })
    select(layers.at(-1)!.uid)
  }
  const main = useRef<HTMLInputElement>(null),
    addFile = useRef<HTMLInputElement>(null),
    propsArea = useRef<HTMLDivElement>(null)
  const drag = useRef<{
    start: Point
    before: Scene
    l: Layer
    current: Scene
    mode: string
    stroke?: Stroke
    pointer: number
    into?: Layer
    touch?: boolean
  } | null>(null)
  const options = tools(t),
    current = options.find((o) => o[0] === tool)!
  const locked = working || busy || processing || !!failure
  const interactive = !working && !processing && !failure && (!busy || live)
  const exportLocked = locked || (format === 'svg' ? !svgReady : tooLarge)
  const ink = (tool === 'draw' && l.kind !== 'text') || (tool === 'cut' && l.kind === 'photo')
  const normal = tool !== 'crop' && !ink
  const [raw, rawImage] = useState('')
  useEffect(() => {
    let src = '',
      live = true
    api('photo/' + asset.id + '/render', 'POST', {}, true)
      .then((blob: Blob) => {
        if (live) {
          src = URL.createObjectURL(blob)
          rawImage(src)
        }
      })
      .catch(() => rawImage(''))
    return () => {
      live = false
      if (src) URL.revokeObjectURL(src)
    }
  }, [asset.id])
  useEffect(() => {
    crop({ x: 0, y: 0, w: doc.w, h: doc.h })
  }, [doc.w, doc.h, tool])
  function switchTo(k: Tool) {
    choose(k)
    pointSelect('')
    panInside(false)
    editBack(false)
    setOutline(['merge', 'move', 'text', 'frames'].includes(k))
    setSplit(false)
    original(false)
    propsArea.current?.scrollTo(0, 0)
    if (k === 'cut' || k === 'pixel' || k === 'filter' || k === 'restore' || k === 'back') {
      if (l.kind !== 'photo') {
        const photo = doc.layers.findLast((o) => o.kind === 'photo')
        if (photo) activate(photo.uid)
      }
    }
    if (k === 'cut' || k === 'draw') setBrush({ ...brush, mode: k === 'cut' ? 'erase' : 'brush' })
  }
  function select(id: string) {
    activate(id)
    panInside(false)
    editBack(false)
    pointSelect('')
    setOutline(true)
    setSplit(false)
    original(false)
    const item = doc.layers.find((o) => o.uid === id)
    if (item?.kind === 'text') choose('text')
    else if (item && framed(item)) choose('frames')
    else if (tool === 'text' || tool === 'frames' || (tool === 'cut' && item?.kind !== 'photo'))
      choose('move')
  }
  function change(values: Partial<Layer>, group = '') {
    commit(moveWithin(doc, l.uid, values), group ? l.uid + group : '')
  }
  function add(layer: Layer) {
    try {
      commit(validateScene({ ...doc, layers: [...doc.layers, layer] }))
      activate(layer.uid)
      setOutline(true)
    } catch (e) {
      showError(e)
    }
  }
  function addPhotos(files: Media[], into?: Layer, at?: Point) {
    const result = insertPhotos(doc, files.map(check), into, at)
    commit(validateScene(result.scene))
    activate(result.selected.uid)
    switchTo(result.filled && framed(result.selected) ? 'frames' : 'merge')
  }
  async function library() {
    wait(true)
    try {
      const data = await api('library?kind=image&limit=150')
      media(data.items)
      pickMedia([])
      open('library')
    } catch (e) {
      showError(e)
    } finally {
      wait(false)
    }
  }
  async function upload(files: File[], asLayer: boolean, into?: Layer, at?: Point) {
    if (!files.length || working) return
    const slots = doc.layers.filter((o) => (emptyFrame(o) && !o.hidden) || o === into).length
    if (files.length > 30 || (asLayer && Math.max(0, files.length - slots) + doc.layers.length > 30))
      return showError(Error('limit'))
    if (files.some((f) => !accept.split(',').some((k) => f.name.toLowerCase().endsWith(k))))
      return showError(Error('format'))
    wait(true)
    try {
      const list: Media[] = []
      for (const f of files) {
        progress(list.length + 1 + ' / ' + files.length)
        const body = new FormData()
        body.append('file', f)
        list.push(check(await api('upload?hint=image', 'POST', body)))
      }
      if (asLayer || into) addPhotos(list, into, at)
      else {
        const asset = list[0],
          base = initial(asset)
        const first =
          list.length === 1
            ? base
            : validateScene({ ...base, layers: arrange(base, list.map(fromPhoto), 'grid') })
        if (list.length === 1 && location.hash !== '#editor/' + asset.id) go('editor/' + asset.id)
        else replace({ asset, first })
      }
      refresh()
    } catch (e) {
      showError(e)
    } finally {
      progress('')
      wait(false)
    }
  }
  function exportDialog() {
    notice('')
    open('export')
  }
  async function finish(download: boolean) {
    if (exportLocked || !canvas.current) return
    wait(true)
    notice('')
    try {
      const size = format === 'svg' ? 'native' : resolution
      const raster = size === 'native' ? canvas.current : document.createElement('canvas')
      if (size !== 'native') paint(raster, doc, images, undefined, outputSize(doc, size).k)
      const archive = !download || keepArchive
      const v = await saveVersion(raster, doc, asset.id, format, quality, trace, size, {
        filename: fileBase,
        archive,
        matte,
      })
      if (size !== 'native') raster.width = raster.height = 1
      if (!archive) {
        saveBlob(v, fileName)
        open('')
        notify(t('بدأ تنزيل الملف', 'Download started') + ' · ' + bytes(v.size))
        return
      }
      list([v, ...versions])
      saved(v)
      refresh()
      open('done')
      if (download) {
        const a = document.createElement('a')
        a.href = file(asset.id, v.id, true)
        a.download = fileName
        a.click()
      }
    } catch (e: any) {
      notice(err(e.message))
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (
        dialog ||
        working ||
        processing ||
        drag.current ||
        transforming.current ||
        document.querySelector('dialog[open]') ||
        (e.target as HTMLElement)?.matches('input,textarea,select')
      )
        return
      const cmd = e.ctrlKey || e.metaKey,
        key = e.code
      if (key === 'Escape') {
        if (insideFrame) {
          panInside(false)
          return
        }
        if (focus) {
          focusMode(false)
          return
        }
        setOutline(false)
        setSplit(false)
        original(false)
        return
      }
      if (!locked && outline && key === 'Enter' && !(e.target as HTMLElement).matches('button,a')) {
        e.preventDefault()
        editItem(l)
        return
      }
      if (!locked && cmd && key === 'KeyD') {
        e.preventDefault()
        duplicate()
        return
      }
      if (!locked && outline && key === 'Delete') {
        e.preventDefault()
        remove()
        return
      }
      if (cmd && ['KeyZ', 'KeyY', 'KeyS', 'KeyO'].includes(key)) {
        e.preventDefault()
        if (key === 'KeyS') {
          if (!locked) exportDialog()
        } else if (key === 'KeyO') main.current?.click()
        else if (key === 'KeyY' || e.shiftKey) redo()
        else undo()
      } else if (!cmd && key.startsWith('Arrow')) {
        e.preventDefault()
        const n = e.shiftKey ? 10 : 1
        change(
          {
            x: l.x + (key === 'ArrowLeft' ? -n : key === 'ArrowRight' ? n : 0),
            y: l.y + (key === 'ArrowUp' ? -n : key === 'ArrowDown' ? n : 0),
          },
          'nudge',
        )
      } else if (!cmd && key === 'KeyB') switchTo('draw')
      else if (!cmd && key === 'KeyV') switchTo('move')
      else if (!cmd && key === 'KeyC') switchTo('crop')
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  function position(e: { clientX: number; clientY: number }) {
    const r = canvas.current!.getBoundingClientRect()
    return point(((e.clientX - r.left) * doc.w) / r.width, ((e.clientY - r.top) * doc.h) / r.height)
  }
  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.button !== 0 || !interactive || drag.current || transforming.current || compare || split) return
    const start = position(e)
    if (tool === 'cut' && pointMode && l.kind === 'photo') {
      lift(start)
      return
    }
    if (tool === 'ocr') return
    let picked = target
    if (normal && !adjustingBack) {
      const candidate = layerAt(doc, images, start)
      if (!candidate && doc.layers.length > 1) {
        setOutline(false)
        return
      }
      if (candidate) {
        picked = candidate
        if (candidate.uid !== l.uid) {
          panInside(false)
          pointSelect('')
        }
        activate(candidate.uid)
        if (candidate.kind === 'text' && tool !== 'text') choose('text')
        else if (candidate.kind !== 'text' && tool === 'text') choose(framed(candidate) ? 'frames' : 'move')
      }
      setOutline(true)
    }
    if (picked.hidden && tool !== 'crop') {
      notify(t('أظهر الطبقة أولًا', 'Unhide this layer first'), true)
      return
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    const stroke = ink ? { ...brush, points: [localPoint(l, start)] } : undefined
    const current = stroke ? moveWithin(doc, l.uid, { marks: [...l.marks, stroke] }) : doc
    drag.current = {
      start,
      before: doc,
      l: picked,
      current,
      mode:
        tool === 'frames' && insideFrame && framed(picked) && picked.uid === l.uid
          ? 'pan'
          : normal
            ? 'move'
            : ink
              ? 'ink'
              : 'crop',
      stroke,
      pointer: e.pointerId,
      touch: e.pointerType === 'touch',
    }
    if (stroke) put(current)
  }
  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    const at = position(e),
      d = drag.current
    if (!d) {
      const ctx = e.currentTarget.getContext('2d')
      if (ctx && at.x >= 0 && at.x < doc.w && at.y >= 0 && at.y < doc.h) {
        const [r, g, b, a] = ctx.getImageData(Math.floor(at.x), Math.floor(at.y), 1, 1).data
        inspect('RGBA  ' + [r, g, b, a].join('  ·  '))
      }
      return
    }
    if (e.pointerId !== d.pointer) return
    if (d.mode === 'crop') {
      const a = limit(Math.floor(d.start.x), 0, doc.w - 1),
        b = limit(Math.floor(d.start.y), 0, doc.h - 1)
      const c = limit(Math.round(at.x), 0, doc.w),
        f = limit(Math.round(at.y), 0, doc.h)
      crop({ x: Math.min(a, c), y: Math.min(b, f), w: Math.abs(c - a) || 1, h: Math.abs(f - b) || 1 })
      return
    }
    if (d.mode === 'pan') {
      const { width, height } = inside(d.l),
        a = delta(d.l, d.start),
        b = delta(d.l, at)
      d.current = moveWithin(d.before, d.l.uid, {
        panX: limit((d.l.panX || 0) + ((b.x - a.x) * 200) / Math.max(1, Math.abs(width - d.l.w)), -100, 100),
        panY: limit((d.l.panY || 0) + ((b.y - a.y) * 200) / Math.max(1, Math.abs(height - d.l.h)), -100, 100),
      })
    } else if (d.stroke) {
      const p = localPoint(d.l, at),
        points = d.stroke.points,
        last = points.at(-1)!
      if (Math.hypot(p.x - last.x, p.y - last.y) < Math.max(0.5, d.stroke.size * 0.03)) return
      const shape = ['line', 'rect', 'ellipse'].includes(d.stroke.mode)
      d.stroke = { ...d.stroke, points: shape ? [points[0], p] : [...points, p] }
      d.current = moveWithin(d.before, d.l.uid, { marks: [...d.l.marks, d.stroke] })
    } else {
      if (Math.hypot(at.x - d.start.x, at.y - d.start.y) * ratio < 3 && d.current === d.before) return
      const proposed = { x: d.l.x + at.x - d.start.x, y: d.l.y + at.y - d.start.y }
      const snap = snapToPage(d.before, d.l, proposed, e.altKey ? 0 : 5 / ratio)
      d.into = d.l.kind === 'photo' && !e.altKey ? frameAt(d.before, at, d.l.uid, true) : undefined
      highlight(d.into?.uid || '')
      guides(d.into ? {} : snap.guide)
      d.current = moveWithin(d.before, d.l.uid, snap.at)
    }
    put(d.current)
  }
  function up(e: React.PointerEvent) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    guides({})
    highlight('')
    if (e.type === 'pointercancel') put(d.before)
    else if (d.into && d.mode === 'move') {
      commit(transfer(d.before, d.l, d.into), '', d.before)
      activate(d.into.uid)
      switchTo('frames')
    } else if (d.current !== d.before) commit(d.current, '', d.before)
    else if (d.touch && d.mode === 'move') {
      const stamp = performance.now()
      if (lastTouch.current.uid === d.l.uid && stamp - lastTouch.current.stamp < 410) {
        editItem(d.l)
        lastTouch.current = { uid: '', stamp: 0 }
      } else lastTouch.current = { uid: d.l.uid, stamp }
    }
    drag.current = null
  }

  useEffect(() => {
    const el = view.current
    if (!el) return
    function wheel(e: WheelEvent) {
      if (!el || editing || !interactive) return
      if (insideFrame && framed(l) && !e.ctrlKey && !e.metaKey) {
        e.preventDefault()
        change({ zoom: limit(Math.round((l.zoom ?? 100) * Math.exp(-e.deltaY * 0.0018)), 100, 500) }, 'zoom')
        return
      }
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const rect = canvas.current!.getBoundingClientRect()
      const px = (e.clientX - rect.left) / rect.width,
        py = (e.clientY - rect.top) / rect.height
      zoomTo(zoom * Math.exp(-e.deltaY * 0.0018))
      requestAnimationFrame(() => {
        if (!canvas.current) return
        const next = canvas.current.getBoundingClientRect()
        el.scrollLeft += next.left + px * next.width - e.clientX
        el.scrollTop += next.top + py * next.height - e.clientY
      })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  })
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      if (
        working ||
        editing ||
        dialog ||
        document.querySelector('dialog[open]') ||
        (e.target as HTMLElement)?.matches('input,textarea,[contenteditable=true]')
      )
        return
      const files = Array.from(e.clipboardData?.files || []).filter((f) => f.type.startsWith('image/'))
      if (files.length) {
        e.preventDefault()
        upload(files, true, emptyFrame(l) ? l : undefined)
      }
    }
    window.addEventListener('paste', paste)
    return () => window.removeEventListener('paste', paste)
  })
  const props = {
    doc,
    l,
    change,
    commit,
    images,
    busy: busy || processing,
    backEdit,
    editBack: (enabled: boolean) => {
      editBack(enabled)
      setOutline(enabled)
    },
    insideFrame,
    panInside,
    pointMode,
    pointSelect,
    fillFrame: () => frameInput.current?.click(),
    editText: () => beginText(l),
    fillBoard: fill,
    board: () => open('board'),
    suggest,
    suggestion: suggestion?.uid === l.uid ? suggestion : undefined,
    lockedRatio,
    setRatio,
    split,
    compareResult: () => {
      setSplit(!split)
      original(false)
      setOutline(false)
    },
    steps: asset.versions.find((v) => v.id === l.sourceVersion)?.steps.map((s: Any) => opName(s.op, t)) || [],
    add,
    activate: select,
    tool,
    switchTo,
    brush,
    setBrush,
    box,
    crop,
    upload: () => addFile.current?.click(),
    library,
  }
  const Back = en ? ArrowLeft : ArrowRight
  return (
    <main
      className={'ps' + (focus ? ' ps-focus' : '')}
      onDragOver={(e) => {
        const internal = e.dataTransfer.types.includes('application/x-erth-layer')
        if (!internal && !e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        if (working || !canvas.current) return
        dropping(true)
        const hit = frameAt(doc, position(e))
        highlight(hit?.uid || '')
        e.dataTransfer.dropEffect = internal ? 'move' : 'copy'
      }}
      onDragEnd={() => {
        dropping(false)
        highlight('')
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget || !e.currentTarget.contains(e.relatedTarget as Node)) {
          dropping(false)
          highlight('')
        }
      }}
      onDrop={(e) => {
        e.preventDefault()
        dropping(false)
        highlight('')
        if (!canvas.current || working) return
        const at = position(e)
        const point = at.x >= 0 && at.y >= 0 && at.x < doc.w && at.y < doc.h ? at : undefined
        const source = doc.layers.find((o) => o.uid === e.dataTransfer.getData('application/x-erth-layer'))
        const into = point ? frameAt(doc, point, source?.uid) : undefined
        if (source) {
          if (into) {
            commit(transfer(doc, source, into))
            activate(into.uid)
            switchTo('frames')
          }
          return
        }
        const files = Array.from(e.dataTransfer.files)
        upload(files, !example || hasUndo || !!into, into, point)
      }}
    >
      <input
        ref={frameInput}
        type="file"
        hidden
        accept={accept}
        data-testid="frame-file"
        multiple
        onChange={(e) => {
          upload(Array.from(e.target.files || []), true, l)
          e.target.value = ''
        }}
      />
      <input
        hidden
        type="file"
        accept={accept}
        data-testid="open-photo"
        multiple
        ref={main}
        onChange={(e) => {
          upload(Array.from(e.target.files || []), false)
          e.target.value = ''
        }}
      />
      <input
        hidden
        type="file"
        accept={accept}
        data-testid="add-photo"
        multiple
        ref={addFile}
        onChange={(e) => {
          upload(Array.from(e.target.files || []), true)
          e.target.value = ''
        }}
      />
      <header className="ps-head">
        <Logo />
        <span className="ps-divider" />
        <h1>{t('محرّر الصور', 'Photo editor')}</h1>
        <button className="btn small ps-open" onClick={() => main.current?.click()} disabled={working}>
          <FolderOpen />
          {t('فتح صورة', 'Open image')}
        </button>
        <button
          className="btn small ps-plus"
          onClick={() => addFile.current?.click()}
          disabled={working}
          title={t('إضافة صورة كطبقة', 'Add photo layer')}
        >
          <ImagePlus />
          <span>{t('إضافة صورة', 'Add photo')}</span>
        </button>
        <span className="grow" />
        <a className="ps-archive" href="#archive">
          <Archive />
          {t('أرشيفي', 'Archive')}
        </a>
        <Tools />
        <button
          className="ps-3d btn small"
          type="button"
          data-testid="quick-3d"
          disabled={locked}
          title={t('تحويل التصميم إلى مجسّم', 'Create a 3D model from the canvas')}
          onClick={() => open('3d')}
        >
          <Cube />
          3D
        </button>
        <button
          className="ps-svg btn small"
          title={t('تحويل الصورة إلى مسارات SVG', 'Trace as SVG')}
          data-testid="quick-svg"
          disabled={locked}
          onClick={() => {
            fmt('svg')
            exportDialog()
          }}
        >
          <PenTool />
          SVG
        </button>
        <button className="btn primary" data-testid="export" disabled={locked} onClick={exportDialog}>
          <Download />
          {t('تصدير', 'Export')}
        </button>
      </header>
      <nav className="ps-rail" aria-label={t('أدوات الصورة', 'Editing tools')}>
        <button
          data-testid="tool-enhance"
          disabled={!ongoing && (locked || !doc.layers.some((item) => item.kind === 'photo' && !item.hidden))}
          onClick={() => (ongoing ? inspectTask(ongoing.id) : open('enhance'))}
        >
          <Sparkles />
          {t('تحسين الدقّة', 'Enhance')}
        </button>
        {options.map(([key, label, Icon]) => (
          <button
            key={key}
            data-testid={'tool-' + key}
            onClick={() => switchTo(key)}
            aria-pressed={tool === key}
          >
            <Icon />
            {label}
          </button>
        ))}
      </nav>
      <section className="ps-board">
        <header>
          <div className="ps-history">
            <button
              title={t('تراجع', 'Undo') + ' · Ctrl Z'}
              data-testid="undo"
              onClick={undo}
              disabled={!hasUndo}
            >
              <Undo2 />
            </button>
            <button
              title={t('إعادة', 'Redo') + ' · Ctrl Y'}
              data-testid="redo"
              onClick={redo}
              disabled={!hasRedo}
            >
              <Redo2 />
            </button>
            <button
              title={t('العودة إلى الأصل', 'Reset to original')}
              data-testid="reset"
              onClick={() => {
                commit(initial(asset))
                switchTo('move')
                zoomTo(1)
              }}
            >
              <RotateCcw />
            </button>
          </div>
          {normal &&
            outline &&
            !compare &&
            !split &&
            !adjustingBack &&
            !editing &&
            !target.hidden &&
            tool !== 'ocr' &&
            !locked && (
              <QuickBar
                l={l}
                doc={doc}
                change={change}
                edit={() => beginText(l)}
                replace={() => frameInput.current?.click()}
                fill={fill}
                adjusting={insideFrame}
                adjust={adjustInside}
                duplicate={duplicate}
                remove={remove}
              />
            )}
          <div className="ps-name">
            <Pic />
            <bdi>{asset.name}</bdi>
            {l.fx.recovery && l.fx.recovery !== 'none' && (
              <small>{(restorations(t) as Any)[l.fx.recovery]}</small>
            )}
            {example && <small>{t('عيّنة', 'Demo')}</small>}
          </div>
          <div className="ps-history">
            <button
              data-testid="desk-focus"
              title={
                focus ? t('إظهار أدوات التحرير', 'Show tools') : t('توسيع مساحة العمل', 'Expand workspace')
              }
              aria-pressed={focus}
              onClick={() => focusMode(!focus)}
            >
              {focus ? <Minimize2 /> : <Maximize2 />}
            </button>
            <button title={t('النسخ المحفوظة', 'Saved versions')} onClick={() => open('versions')}>
              <History />
            </button>
            <button
              className="ps-compare"
              disabled={!raw}
              aria-pressed={compare}
              data-testid="compare"
              onClick={() => {
                setSplit(false)
                original(!compare)
              }}
            >
              <SplitSquareHorizontal />
              {compare ? t('النتيجة', 'Result') : t('الأصل', 'Original')}
            </button>
          </div>
        </header>
        <div className="ps-art" ref={view} tabIndex={0} dir="ltr">
          <div className="ps-space">
            <div
              className="ps-paper checker"
              style={{ width: Math.round(doc.w * ratio), height: Math.round(doc.h * ratio) }}
            >
              <canvas
                ref={canvas}
                aria-label={t('لوحة التحرير', 'Editing canvas')}
                data-ready={!locked}
                data-live={live}
                style={{ cursor: normal ? 'move' : 'crosshair' }}
                onDoubleClick={(e) => editItem(layerAt(doc, images, position(e)))}
                onPointerDown={down}
                onPointerMove={move}
                onPointerUp={up}
                onPointerCancel={up}
                onLostPointerCapture={up}
                onPointerLeave={() => inspect('')}
              />
              {guide.x !== undefined && (
                <i className="snap-guide vertical" style={{ left: (guide.x / doc.w) * 100 + '%' }} />
              )}
              {guide.y !== undefined && (
                <i className="snap-guide horizontal" style={{ top: (guide.y / doc.h) * 100 + '%' }} />
              )}
              {hovered && (
                <div
                  className={'frame-hover ' + hovered.mask}
                  data-testid="frame-target"
                  style={{
                    left: (hovered.x / doc.w) * 100 + '%',
                    top: (hovered.y / doc.h) * 100 + '%',
                    width: (hovered.w / doc.w) * 100 + '%',
                    height: (hovered.h / doc.h) * 100 + '%',
                    transform: 'translate(-50%,-50%) rotate(' + hovered.rotation + 'deg)',
                  }}
                >
                  <span>{t('أفلت هنا', 'Drop here')}</span>
                </div>
              )}
              {editing === l.uid && l.kind === 'text' && (
                <textarea
                  key={l.uid}
                  className="inline-type"
                  data-testid="edit-text"
                  autoFocus
                  dir="auto"
                  maxLength={1200}
                  wrap="off"
                  onChange={(e) => {
                    const starting = beforeText.current?.layers.find((o) => o.uid === l.uid) ?? l
                    put(moveWithin(doc, l.uid, textChange(starting, e.currentTarget.value)))
                  }}
                  aria-label={t('تحرير النص', 'Edit text')}
                  defaultValue={l.text}
                  style={{
                    left: (l.x / doc.w) * 100 + '%',
                    top: (l.y / doc.h) * 100 + '%',
                    width: (l.w / doc.w) * 100 + '%',
                    height: Math.max(30, (l.h + fontPixels(l) * ((l.spacing ?? 1.25) - 1)) * ratio + 4),
                    transform:
                      'translate(-50%,-50%) rotate(' +
                      l.rotation +
                      'deg) scale(' +
                      (l.flipX ? -1 : 1) +
                      ',' +
                      (l.flipY ? -1 : 1) +
                      ')',
                    font: fontStyle(l.font, l.weight, Math.max(1, fontPixels(l) * ratio)),
                    lineHeight: String(l.spacing ?? 1.25),
                    textAlign: l.align ?? 'center',
                  }}
                  onFocus={(e) => e.target.select()}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return
                    if (e.key === 'Escape') {
                      cancelEdit.current = true
                      e.currentTarget.blur()
                    } else if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      e.currentTarget.blur()
                    }
                  }}
                  onBlur={(e) => {
                    const start = beforeText.current
                    beforeText.current = null
                    if (start) {
                      const item = start.layers.find((o) => o.uid === l.uid)
                      if (cancelEdit.current || !item || item.text === e.currentTarget.value) put(start)
                      else
                        commit(
                          moveWithin(start, item.uid, textChange(item, e.currentTarget.value)),
                          '',
                          start,
                        )
                    }
                    edit('')
                  }}
                />
              )}
              {tool === 'ocr' && readRegion && !compare && (
                <RegionPicker box={readArea} change={markReadArea} />
              )}
              {tool === 'ocr' && !readRegion && recognized && !compare && (
                <WordMap result={recognized} active={word} select={selectWord} />
              )}
              {normal && !editing && outline && !split && !compare && !target.hidden && !locked && (
                <Handles
                  key={target.uid}
                  l={target}
                  doc={doc}
                  position={position}
                  put={put}
                  commit={commit}
                  locked={lockedRatio}
                  inner={insideFrame && framed(l) && l.kind === 'photo'}
                  active={transforming}
                />
              )}
              {split && (before || raw) && !compare && (
                <div className="restore-compare">
                  <div style={{ clipPath: 'inset(0 ' + (100 - divider) + '% 0 0)' }}>
                    <img src={before || raw} alt={t('قبل الترميم', 'Before restoration')} />
                  </div>
                  <i style={{ left: divider + '%' }}>
                    <span>↔</span>
                  </i>
                  <b>{t('قبل', 'Before')}</b>
                  <b>{t('بعد', 'After')}</b>
                  <input
                    type="range"
                    data-testid="restoration-divider"
                    aria-label={t('اسحب لمقارنة الترميم', 'Slide to compare')}
                    min={0}
                    max={100}
                    value={divider}
                    onChange={(e) => slide(+e.target.value)}
                  />
                </div>
              )}
              {tool === 'crop' && !compare && (
                <div className="ps-frame" style={{ inset: 0 }}>
                  <div
                    style={{
                      left: (box.x / doc.w) * 100 + '%',
                      top: (box.y / doc.h) * 100 + '%',
                      width: (box.w / doc.w) * 100 + '%',
                      height: (box.h / doc.h) * 100 + '%',
                    }}
                  />
                </div>
              )}
              {compare && raw && (
                <img
                  className="ps-original"
                  src={raw}
                  alt={t('الصورة الأصلية', 'Original image')}
                  draggable={false}
                />
              )}
            </div>
          </div>
        </div>
        {(working || (busy && !live) || processing || failure || compare) && (
          <div className={'ps-message ' + (failure ? 'problem' : '')} role="status">
            {failure ? (
              <>
                {err(failure)}
                <button onClick={retry}>{t('إعادة', 'Retry')}</button>
                <button
                  onClick={() => {
                    commit(initial(asset))
                    switchTo('move')
                  }}
                >
                  {t('الأصل', 'Reset')}
                </button>
              </>
            ) : compare ? (
              <button onClick={() => original(false)}>
                {t('تعرض الأصل · العودة للتحرير', 'Showing original · Resume editing')}
              </button>
            ) : (
              <>
                <LoaderCircle className="spin" />
                {processing
                  ? t('جارٍ تحليل الصورة…', 'Analysing photo…')
                  : working
                    ? uploadCount
                      ? t('إضافة الصور ', 'Adding photos ') + uploadCount
                      : t('جارٍ الحفظ…', 'Saving…')
                    : t('جارٍ تحديث المعاينة…', 'Rendering…')}
              </>
            )}
          </div>
        )}
        <footer>
          <button
            className="board-size"
            data-testid="board-size"
            onClick={() => open('board')}
            disabled={locked}
            title={t('مقاس مساحة العمل', 'Canvas size')}
          >
            <Scaling />
            <bdi>
              {doc.w} × {doc.h} px
            </bdi>
          </button>
          <span dir="ltr" className="ps-pixel">
            {insideFrame
              ? t('اسحب لضبط الصورة واستخدم العجلة للتكبير', 'Drag to move · Scroll to zoom')
              : pixel || 'RGBA  ·  8 bit'}
          </span>
          <div dir="ltr">
            <button title={t('تصغير المعاينة', 'Zoom out')} onClick={() => zoomTo(zoom - 0.2)}>
              <Minus />
            </button>
            <button title="1:1" onClick={() => zoomTo(zoom / ratio)}>
              {Math.round(ratio * 100)}%
            </button>
            <button title={t('تكبير المعاينة', 'Zoom in')} onClick={() => zoomTo(zoom + 0.2)}>
              <Plus />
            </button>
            <button title={t('ملاءمة اللوحة', 'Fit canvas')} onClick={() => zoomTo(1)}>
              <Scan />
            </button>
          </div>
        </footer>
      </section>
      <aside className="ps-side">
        <div className="ps-props" ref={propsArea}>
          <h2>
            {React.createElement(current[2])}
            {current[1]}
          </h2>
          <Panel {...props} />
          {tool === 'ocr' && (
            <ReadingPanel
              result={recognized}
              correct={(result) => {
                if (!recognized) return
                setReading({ doc, result, original: reading?.original || recognized })
                if (result.words.length !== recognized.words.length) selectWord(null)
              }}
              restore={
                reading?.original
                  ? () => {
                      setReading({ doc, result: reading.original! })
                      selectWord(null)
                    }
                  : undefined
              }
              busy={locked}
              active={word}
              select={selectWord}
              region={readRegion}
              ready={!!readArea}
              chooseRegion={(enabled) => {
                choosingArea(enabled)
                markReadArea(null)
                selectWord(null)
                original(false)
              }}
              scan={async () => {
                if (!canvas.current) return
                original(false)
                const result = await readCanvas(canvas.current, asset.id, readRegion ? readArea : null)
                if (latest.current === doc) {
                  setReading({ doc, result })
                  selectWord(null)
                  choosingArea(false)
                  markReadArea(null)
                }
              }}
            />
          )}
        </div>
        <LayerList {...props} />
        <div className="ps-more">
          <a
            href={
              '#studio/' +
              asset.id +
              '/' +
              (doc.layers.find((a) => a.asset === asset.id)?.sourceVersion || 'original')
            }
          >
            <SlidersHorizontal />
            {t('ترميم متقدّم', 'Advanced lab')}
          </a>
          <a href={'#passport/' + asset.id}>
            {t('جواز الصورة', 'Passport')} <Back />
          </a>
        </div>
      </aside>
      {dialog === 'board' && (
        <CanvasSettings
          doc={doc}
          close={() => open('')}
          apply={(next) => {
            commit(next)
            switchTo('move')
            zoomTo(1)
          }}
        />
      )}
      {drop && !hovered && (
        <div className="ps-drop">
          <ImagePlus />
          {framed(l)
            ? t('أفلت فوق الإطار لملئه', 'Drop on the frame to fill it')
            : example && !hasUndo
              ? t('افتح الصور للتحرير', 'Open photos')
              : t('أضف الصور كطبقات', 'Add photos as layers')}
        </div>
      )}
      {dialog === 'enhance' && !review && (
        <Enhance doc={doc} selected={l} images={images} close={() => open('')} />
      )}
      {review && (
        <EnhancementReview
          task={review}
          key={review.id}
          editor={{
            doc,
            locked,
            retry: () => open('enhance'),
            apply: (next, layer, v) => {
              commit(next)
              activate(layer.uid)
              if (layer.asset === asset.id) list([v, ...versions.filter((item) => item.id !== v.id)])
              output('native')
              open('')
              switchTo('move')
              notify(
                t(
                  'أُضيفت الصورة المحسّنة. يمكنك التراجع.',
                  'Enhanced image applied. You can undo this change.',
                ),
              )
            },
          }}
        />
      )}
      {dialog === '3d' && canvas.current && (
        <Dialog wide title={t('تحويل الصورة إلى مجسّم 3D', 'Create a 3D model')} onClose={() => open('')}>
          <React.Suspense fallback={<Wait />}>
            <ModelLab canvas={canvas.current} filename={asset.name} />
          </React.Suspense>
        </Dialog>
      )}
      {dialog === 'export' && (
        <Dialog
          wide
          title={
            format === 'svg'
              ? t('تحويل الصورة إلى SVG', 'Convert image to SVG')
              : t('حفظ وتصدير الصورة', 'Save and export')
          }
          onClose={() => !working && open('')}
        >
          <div
            className={'ps-export' + (format === 'svg' ? ' vector-export' : ' delivery-grid')}
            aria-busy={working}
          >
            {format !== 'svg' && (
              <ExportProof
                canvas={canvas.current}
                format={format}
                name={fileName}
                matte={opaque ? matte : ''}
                size={sizeOut}
                guest={guest}
              />
            )}
            <label className="delivery-name">
              {t('اسم الملف', 'File name')}
              <span>
                <input
                  dir="auto"
                  data-testid="export-name"
                  maxLength={90}
                  value={filename}
                  disabled={working}
                  onChange={(e) => nameOutput(e.target.value)}
                  onBlur={() => nameOutput(fileBase)}
                  placeholder="ERTH"
                />
                <bdi dir="ltr">.{format}</bdi>
              </span>
            </label>
            {format !== 'svg' && (
              <Resolution
                doc={doc}
                value={resolution}
                change={(size) => {
                  if (working) return
                  output(size)
                  if (size !== 'native') setQuality((q) => Math.max(96, q))
                }}
              />
            )}
            <div className="ps-grid" dir="ltr">
              {['png', 'jpg', 'webp', 'tiff', 'bmp', 'pdf', 'svg'].map((key) => (
                <button
                  data-testid={'fmt-' + key}
                  disabled={working}
                  aria-pressed={format === key}
                  onClick={() => fmt(key)}
                  key={key}
                >
                  {key.toUpperCase()}
                </button>
              ))}
            </div>
            {format === 'svg' && (
              <VectorOptions
                canvas={canvas}
                id={asset.id}
                settings={trace}
                change={traceSettings}
                ready={setSvgReady}
                locked={locked}
              />
            )}
            {['jpg', 'webp', 'pdf'].includes(format) && (
              <Slider
                min={10}
                value={quality}
                unit="%"
                label={t('جودة الإخراج', 'Export quality')}
                change={setQuality}
              />
            )}
            {format !== 'svg' && opaque && (
              <label className="row spread delivery-matte">
                {t('لون المناطق الشفافة', 'Transparency fill')}
                <input
                  data-testid="export-matte"
                  type="color"
                  value={matte}
                  disabled={working}
                  onChange={(e) => setMatte(e.target.value)}
                />
              </label>
            )}
            {format !== 'svg' && tooLarge && (
              <small className="bad" role="alert">
                {t(
                  'الحد الأقصى ٨١٩٢ بكسل للضلع و١٦ مليون بكسل للصورة.',
                  'Use a positive edge up to 8,192 px and at most 16 MP.',
                )}
              </small>
            )}
            <label className="sr-option">
              <input
                data-testid="keep-archive"
                type="checkbox"
                disabled={working}
                checked={keepArchive}
                onChange={(e) => setArchive(e.target.checked)}
              />
              {t(
                'حفظ نسخة بطبقاتها في الأرشيف عند التنزيل',
                'Keep editable layers in the archive when downloading',
              )}
            </label>
            {error && (
              <p role="alert" className="bad">
                {error}
              </p>
            )}
            <button
              data-testid="download"
              className="btn primary"
              onClick={() => finish(true)}
              disabled={exportLocked}
            >
              {working ? <LoaderCircle className="spin" /> : <Download />}
              {working
                ? t('جارٍ تجهيز الملف…', 'Preparing file…')
                : keepArchive
                  ? t('حفظ وتنزيل', 'Save and download')
                  : t('تنزيل فقط', 'Download only')}{' '}
              {format.toUpperCase()}
            </button>
            <button
              data-testid="save-only"
              className="btn"
              onClick={() => finish(false)}
              disabled={exportLocked}
            >
              <Save />
              {t('حفظ في الأرشيف فقط', 'Save to archive only')}
            </button>
            {format !== 'svg' && (
              <button className="btn" type="button" onClick={() => open('3d')} disabled={locked}>
                <Cube />
                {t('تحويل إلى مجسّم 3D', 'Create a 3D model')}
              </button>
            )}
            {guest && format === 'svg' && (
              <small>
                {t(
                  'يبقى الأصل محفوظًا. ملفات الضيف مؤقتة لسبعة أيام.',
                  'The original is preserved. Guest files expire after seven days.',
                )}
              </small>
            )}
          </div>
        </Dialog>
      )}
      {dialog === 'done' && result && (
        <Dialog title={t('حُفظت النسخة', 'Version saved')} onClose={() => open('')}>
          <div className="ps-export">
            <bdi>
              {result.report.exportName}.{result.ext}
            </bdi>
            <div className="row">
              <CheckCircle />
              {result.ext.toUpperCase()} · {bytes(result.size)} ·{' '}
              <bdi>
                {result.report.width} × {result.report.height}
              </bdi>
            </div>
            {result.ext === 'svg' && (
              <p data-testid="svg-count">
                {result.report.traceOptions?.mode === 'exact' ? (
                  t('صورة PNG مضمّنة', 'Embedded PNG')
                ) : (
                  <>
                    {result.report.paths} {t('مسار', 'paths')}
                    {!!result.report.gradients && (
                      <>
                        {' '}
                        · {result.report.gradients} {t('تدرجات', 'gradients')}
                      </>
                    )}
                  </>
                )}
                {' · '}
                <bdi>
                  {result.report.traceWidth} × {result.report.traceHeight} px
                </bdi>
              </p>
            )}
            <a
              className="btn primary"
              data-testid="saved-version"
              href={file(asset.id, result.id, true)}
              download
            >
              <Download />
              {t('تنزيل النسخة', 'Download')}
            </a>
            <a className="btn" href={'#passport/' + asset.id}>
              {t('عرض الأصل وسجل النُسخ', 'Original and version history')}
            </a>
            <button className="textlink" onClick={() => open('')}>
              {t('متابعة التحرير', 'Continue editing')}
            </button>
          </div>
        </Dialog>
      )}
      {dialog === 'versions' && (
        <Dialog title={t('تصاميم محفوظة', 'Saved designs')} onClose={() => open('')}>
          <div className="ps-export">
            {!versions.some((v) => v.report.design) && (
              <p>
                {t(
                  'استخدم التصدير لحفظ أول تصميم قابل للتعديل.',
                  'Export to save your first editable design.',
                )}
              </p>
            )}
            {versions
              .filter((v) => v.report.design)
              .map((v) => (
                <button
                  className="btn"
                  key={v.id}
                  onClick={() => {
                    try {
                      commit(validateScene(v.report.design))
                      open('')
                      switchTo('move')
                    } catch (e) {
                      showError(e)
                    }
                  }}
                >
                  {date(v.created)} · {v.ext.toUpperCase()} · {bytes(v.size)} <History />
                </button>
              ))}
          </div>
        </Dialog>
      )}
      {dialog === 'library' && (
        <Dialog title={t('إضافة صور من أرشيفي', 'Add archived photos')} onClose={() => open('')}>
          <div className="ps-grid ps-backs shelf-archive">
            {archive.map((a) => {
              const i = pickedMedia.findIndex((o) => o.id === a.id)
              return (
                <button
                  key={a.id}
                  aria-pressed={i >= 0}
                  onClick={() =>
                    pickMedia((items) => (i >= 0 ? items.filter((o) => o.id !== a.id) : [...items, a]))
                  }
                >
                  <img loading="lazy" src={file(a.id) + '&thumb=true'} alt="" />
                  <span>
                    {i >= 0 ? i + 1 + ' · ' : ''}
                    {a.name}
                  </span>
                </button>
              )
            })}
          </div>
          <button
            className="btn primary"
            data-testid="add-archive"
            disabled={!pickedMedia.length}
            onClick={() => {
              try {
                addPhotos(pickedMedia, emptyFrame(l) ? l : undefined)
                open('')
              } catch (e) {
                showError(e)
              }
            }}
          >
            <ImagePlus />
            {t('إضافة المحدد', 'Add selected')} ({pickedMedia.length})
          </button>
        </Dialog>
      )}
    </main>
  )
}

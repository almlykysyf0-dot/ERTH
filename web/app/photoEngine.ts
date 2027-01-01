import { fontStyle, loadFont } from './typefaces'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { livePreview, liveSource } from './liveAdjust'
import { api, type Media, type Any } from './common'
import {
  fromPhoto,
  isUserBack,
  sourceKey,
  photoPath,
  limit,
  moveWithin,
  paint,
  plain,
  keyFor,
  studioBackdrops,
  type Scene,
  type Layer,
  type Cache,
} from './surface'

export function validateSize(w: number, h: number) {
  if (
    !Number.isInteger(w) ||
    !Number.isInteger(h) ||
    w <= 0 ||
    h <= 0 ||
    w * h > 16_000_000 ||
    Math.max(w, h) > 8192
  )
    throw Error('limit')
}
export function validateScene(scene: Scene) {
  validateSize(scene.w, scene.h)
  if (
    !scene.layers?.length ||
    scene.layers.length > 30 ||
    (!isUserBack(scene.back) && !['none', 'color', ...studioBackdrops].includes(scene.back))
  )
    throw Error('invalid')
  let total = 0
  for (const l of scene.layers) {
    validateSize(l.nw, l.nh)
    if (
      !['photo', 'ink', 'text'].includes(l.kind) ||
      !(l.w > 0 && l.h > 0) ||
      !l.fx ||
      !Array.isArray(l.marks)
    )
      throw Error('invalid')
    if (l.sourceVersion && !/^[a-f0-9]{32}$/.test(l.sourceVersion)) throw Error('invalid')
    if (l.kind === 'photo' && !/^[a-zA-Z0-9_-]+$/.test(l.asset)) throw Error('invalid')
    total += l.nw * l.nh
  }
  if (total > 64_000_000) throw Error('limit')
  return scene
}
export function overlay(doc: Scene, a: Media) {
  const l = fromPhoto(a),
    factor = Math.min(doc.w / l.w, doc.h / l.h) * 0.68
  return { ...l, w: l.w * factor, h: l.h * factor, x: doc.w / 2, y: doc.h / 2 }
}
export function stageProduct(doc: Scene, l: Layer, back: string) {
  const scale = Math.min(doc.w / l.nw, doc.h / l.nh) * 0.69
  const height = l.nh * scale
  const corrected = moveWithin(doc, l.uid, {
    w: l.nw * scale,
    h: height,
    x: doc.w * 0.5,
    y:
      back === 'sanaa'
        ? doc.h * 0.5
        : Math.min(
            doc.h - 0.43 * height,
            doc.h / 2 + (back === 'pearl' ? 0.3 : 0.267) * Math.max(doc.w, doc.h) - 0.417 * height,
          ),
    shadow: 54,
    hidden: false,
    fx: { ...l.fx, cut: l.fx.cut === 'off' ? 'auto' : l.fx.cut },
  })
  return { ...corrected, back, frame: undefined }
}
export async function bitmap(src: string | Blob) {
  const image = new Image(),
    blob = typeof src !== 'string'
  image.src = blob ? URL.createObjectURL(src) : src
  try {
    await image.decode()
    return image
  } finally {
    if (blob) URL.revokeObjectURL(image.src)
  }
}
export function useRender(doc: Scene) {
  const canvas = useRef<HTMLCanvasElement>(null),
    images = useRef<Cache>(new Map())
  const [loaded, setLoaded] = useState(''),
    [failure, fail] = useState(''),
    [retry, run] = useState(0)
  const wanted = new Map<string, { asset: string; fx: Any }>()
  for (const l of doc.layers)
    if (l.kind === 'photo') {
      wanted.set(keyFor(sourceKey(l), l.fx), { asset: photoPath(l), fx: l.fx })
      if (l.marks.some((s) => s.mode === 'restore'))
        wanted.set(keyFor(sourceKey(l), plain(l)), { asset: photoPath(l), fx: plain(l) })
    }
  const bg = studioBackdrops.includes(doc.back) || isUserBack(doc.back) ? doc.back : ''
  const fonts = doc.layers
    .filter((l) => l.kind === 'text')
    .map((l) => [
      fontStyle(l.font, l.weight, 20),
      l.text.replace(/[^\u0600-\u06ff]/g, '') ? 'إرث ERTH' : 'ERTH',
    ])
  const signature = JSON.stringify([[...wanted.keys()].sort(), bg, retry, fonts])
  const busy = loaded !== signature
  const lastDrawn = useRef<Scene | undefined>(undefined)
  const preview = busy && !failure ? liveSource(doc, lastDrawn.current, images.current) : undefined
  const thumbDown = useRef(false)
  useEffect(() => {
    function start(e: PointerEvent) {
      thumbDown.current = !!(e.target as Element)?.closest?.('.ps-props input[type="range"]')
    }
    function stop() {
      thumbDown.current = false
    }
    window.addEventListener('pointerdown', start, true)
    window.addEventListener('pointerup', stop, true)
    window.addEventListener('pointercancel', stop, true)
    window.addEventListener('blur', stop)
    return () => {
      window.removeEventListener('pointerdown', start, true)
      window.removeEventListener('pointerup', stop, true)
      window.removeEventListener('pointercancel', stop, true)
      window.removeEventListener('blur', stop)
    }
  }, [])
  useEffect(() => {
    const cache = images.current
    fail('')
    let active = true
    const list = [...wanted.entries()].filter(([key]) => !cache.has(key))
    const controller = new AbortController()
    let timer: number
    async function finish() {
      if (preview && thumbDown.current) {
        timer = window.setTimeout(finish, 55)
        return
      }
      try {
        if (bg && !cache.has('back:' + bg)) {
          const img = isUserBack(bg)
            ? await api('photo/' + bg.slice(6) + '/render', 'POST', {}, true)
            : '/media/' + bg + '.webp'
          cache.set('back:' + bg, await bitmap(img))
        }
        await Promise.all(
          doc.layers
            .filter((l) => l.kind === 'text' && l.font?.startsWith('custom_'))
            .map((l) => loadFont(l.font!).catch(() => undefined)),
        )
        await Promise.all(fonts.map(([font, text]) => document.fonts.load(font, text)))
        for (const [key, item] of list) {
          if (!active) return
          const b: Blob = await api(item.asset, 'POST', item.fx, true, controller.signal)
          if (!active) return
          cache.set(key, await bitmap(b))
        }
        if (!active) return
        let free = 16_000_000
        for (const [key, image] of [...cache.entries()].reverse()) {
          if (!wanted.has(key) && key !== 'back:' + bg) {
            free -= image.naturalWidth * image.naturalHeight
            if (free < 0) cache.delete(key)
          }
        }
        await document.fonts.ready
        if (active) setLoaded(signature)
      } catch (e: any) {
        if (active) fail(e.message || 'invalid')
      }
    }
    timer = window.setTimeout(finish, preview ? 115 : 0)
    return () => {
      active = false
      controller.abort()
      clearTimeout(timer)
    }
  }, [signature])
  useLayoutEffect(() => {
    if (failure || !canvas.current) return
    if (!busy) {
      paint(canvas.current, doc, images.current)
      lastDrawn.current = doc
      return
    }
    if (!preview) return
    const raf = requestAnimationFrame(() => {
      if (canvas.current)
        paint(canvas.current, doc, images.current, {
          uid: preview.l.uid,
          thumb: livePreview(preview),
          scale: Math.min(1, 1650 / Math.max(doc.w, doc.h)),
          marks: true,
        })
    })
    return () => cancelAnimationFrame(raf)
  }, [doc, busy, failure, loaded])
  return { canvas, images: images.current, busy, live: !!preview, failure, retry: () => run((i) => i + 1) }
}
export function useHistory(first: Scene) {
  const [doc, put] = useState(first)
  const [past, savePast] = useState<Scene[]>([]),
    [future, saveNext] = useState<Scene[]>([])
  const merge = useRef({ key: '', stamp: 0 })
  function commit(next: Scene, group = '', previous = doc) {
    const now = performance.now()
    if (!group || merge.current.key !== group || now - merge.current.stamp > 660)
      savePast((p) => [...p.slice(-44), previous])
    merge.current = { key: group, stamp: now }
    saveNext([])
    put(next)
  }
  function undo() {
    if (!past.length) return
    merge.current.key = ''
    put(past[past.length - 1])
    saveNext((n) => [...n, doc])
    savePast((p) => p.slice(0, -1))
  }
  function redo() {
    if (!future.length) return
    merge.current.key = ''
    put(future[future.length - 1])
    savePast((n) => [...n, doc])
    saveNext((p) => p.slice(0, -1))
  }
  return { doc, put, commit, undo, redo, hasUndo: !!past.length, hasRedo: !!future.length }
}
export function useViewport(doc: Scene) {
  const view = useRef<HTMLDivElement>(null)
  const [factor, update] = useState(1),
    [zoom, setZoom] = useState(1)
  useEffect(() => {
    const el = view.current
    if (!el) return
    const size = () => {
      const pad = el.clientWidth < 600 ? 28 : 70
      update(Math.min((el.clientHeight - pad) / doc.h, (el.clientWidth - pad) / doc.w))
    }
    const obs = new ResizeObserver(size)
    obs.observe(el)
    size()
    return () => obs.disconnect()
  }, [doc.w, doc.h])
  const ratio = Math.max(0.001, factor * zoom)
  return { view, ratio, zoom, change: (x: number) => setZoom(limit(x, 0.25, 6)) }
}
export async function saveVersion(
  canvas: HTMLCanvasElement,
  scene: Scene,
  id: string,
  fmt: string,
  quality: number,
  trace?: Any,
  resolution = 'native',
  delivery = { filename: '', archive: true, matte: '#ffffff' },
) {
  const data = new FormData(),
    design = JSON.stringify(scene)
  if (new Blob([design]).size > 950000) throw Error('limit')
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error('codec'))), 'image/png'),
  )
  data.append('file', blob, 'design.png')
  data.append('design', design)
  data.append('quality', String(quality))
  data.append('fmt', fmt)
  data.append('resolution', resolution)
  if (fmt === 'svg' && trace) data.append('options', JSON.stringify(trace))
  data.append('filename', delivery.filename)
  data.append('archive', String(delivery.archive))
  data.append('matte', delivery.matte)
  return api('photo/' + id + '/save', 'POST', data, !delivery.archive)
}

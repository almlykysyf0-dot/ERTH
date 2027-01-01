/** Editable document coordinates are independent of display zoom and screen density. */
import { bounds, delta, framed, inside, outline, paintFrame, type FrameProperties, type Fit } from './frames'
import type { Media, Any } from './common'
import { fontStyle, type Typeface } from './typefaces'
export type Point = { x: number; y: number }
export type Stroke = {
  mode: 'brush' | 'erase' | 'restore' | 'line' | 'rect' | 'ellipse'
  color: string
  size: number
  opacity: number
  points: Point[]
}
export type Layer = FrameProperties & {
  uid: string
  kind: 'photo' | 'ink' | 'text'
  asset: string
  sourceVersion?: string
  font?: Typeface
  name: string
  x: number
  y: number
  w: number
  h: number
  nw: number
  nh: number
  rotation: number
  flipX: boolean
  flipY: boolean
  opacity: number
  hidden: boolean
  blend: GlobalCompositeOperation
  shadow: number
  fx: Any
  marks: Stroke[]
  text: string
  align?: 'left' | 'center' | 'right'
  spacing?: number
  color: string
  weight: number
}
type Frame = { x: number; y: number; w: number; h: number; rotation: number }
export type Scene = {
  w: number
  h: number
  back: string
  backFit?: Fit
  color: string
  layers: Layer[]
  frame?: Frame
}
export function frame(d: Scene): Frame {
  return d.frame || { x: d.w / 2, y: d.h / 2, w: d.w, h: d.h, rotation: 0 }
}
export type Cache = Map<string, HTMLImageElement>
// Normalize -0 from trigonometric rounding before comparing or persisting a point.
const tenth = (value: number) => Math.round(value * 10) / 10 + 0
export const point = (x: number, y: number) => ({ x: tenth(x), y: tenth(y) })
export const defaults = {
  recovery: 'none',
  strength: 82,
  light: 0,
  contrast: 100,
  saturation: 100,
  gamma: 100,
  red: 0,
  green: 0,
  blue: 0,
  filter: 'none',
  threshold: 127,
  blur: 0,
  smooth: 0,
  median: 0,
  sharp: 0,
  noise: 0,
  clarity: 0,
  tone: 0,
  cut: 'off',
  tolerance: 45,
  feather: 2,
  spill: 0,
  cleanup: 75,
}
export const studioBackdrops = ['stone', 'velvet', 'pearl', 'sanaa']
export const sourceKey = (l: Layer) => l.asset + (l.sourceVersion ? '@' + l.sourceVersion : '')
export const photoPath = (l: Layer, endpoint = 'render') =>
  'photo/' + l.asset + '/' + endpoint + (l.sourceVersion ? '?v=' + l.sourceVersion : '')
export const isUserBack = (value: string) => /^asset:[a-f0-9]{32}$/.test(value)
export const keyFor = (asset: string, fx: Any) => asset + ':' + JSON.stringify(fx)
export const plain = (layer: Layer) => ({ ...layer.fx, cut: 'off' })
export const limit = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x))
export function layer(kind: Layer['kind'], w: number, h: number, name: string): Layer {
  return {
    kind,
    uid: crypto.randomUUID(),
    asset: '',
    name,
    x: w / 2,
    y: h / 2,
    w,
    h,
    nw: w,
    nh: h,
    rotation: 0,
    flipX: false,
    flipY: false,
    opacity: 100,
    hidden: false,
    blend: 'source-over',
    shadow: 0,
    fx: { ...defaults },
    marks: [],
    text: '',
    color: '#ffffff',
    weight: 600,
  }
}
export function fromPhoto(a: Media): Layer {
  return { ...layer('photo', a.info.width, a.info.height, a.name), asset: a.id }
}
export function initial(a: Media): Scene {
  return { w: a.info.width, h: a.info.height, back: 'none', color: '#fffaf3', layers: [fromPhoto(a)] }
}
export function localPoint(l: Layer, p: Point) {
  if (framed(l)) {
    const { x, y } = delta(l, p),
      { width, height, dx, dy } = inside(l)
    return point(((x - dx) / width + 0.5) * l.nw, ((y - dy) / height + 0.5) * l.nh)
  }
  const angle = (-l.rotation * Math.PI) / 180,
    dx = p.x - l.x,
    dy = p.y - l.y
  const x = dx * Math.cos(angle) - dy * Math.sin(angle),
    y = dx * Math.sin(angle) + dy * Math.cos(angle)
  return point((0.5 + (x * (l.flipX ? -1 : 1)) / l.w) * l.nw, (0.5 + (y * (l.flipY ? -1 : 1)) / l.h) * l.nh)
}
export function moveWithin(scene: Scene, uid: string, patch: Partial<Layer>) {
  if (!uid) return { ...scene, frame: { ...frame(scene), ...patch } }
  return { ...scene, layers: scene.layers.map((l) => (l.uid === uid ? { ...l, ...patch } : l)) }
}
export function resized(doc: Scene, w: number, h: number): Scene {
  const wx = w / doc.w,
    hy = h / doc.h
  function resize<T extends Frame>(l: T) {
    const sideways = Math.abs(l.rotation % 180) === 90
    return { ...l, x: l.x * wx, y: l.y * hy, w: l.w * (sideways ? hy : wx), h: l.h * (sideways ? wx : hy) }
  }
  return { ...doc, w, h, frame: resize(frame(doc)), layers: doc.layers.map(resize) }
}
export function rotated(doc: Scene, dir: 1 | -1) {
  function rotate<T extends Frame>(l: T) {
    return {
      ...l,
      x: dir === 1 ? doc.h - l.y : l.y,
      y: dir === 1 ? l.x : doc.w - l.x,
      rotation: (l.rotation + 90 * dir) % 360,
    }
  }
  return { ...doc, w: doc.h, h: doc.w, frame: rotate(frame(doc)), layers: doc.layers.map(rotate) }
}
export function cropped(doc: Scene, x: number, y: number, w: number, h: number) {
  function offset<T extends Frame>(l: T) {
    return { ...l, x: l.x - x, y: l.y - y }
  }
  return { ...doc, w, h, frame: offset(frame(doc)), layers: doc.layers.map(offset) }
}
export function stroke(c: CanvasRenderingContext2D, s: Stroke, base?: HTMLImageElement) {
  const a = s.points[0],
    b = s.points.at(-1)
  if (!a || !b) return
  c.save()
  c.globalCompositeOperation = s.mode === 'erase' ? 'destination-out' : 'source-over'
  c.globalAlpha = s.opacity / 100
  c.strokeStyle = s.mode === 'restore' && base ? c.createPattern(base, 'no-repeat') || s.color : s.color
  c.lineWidth = s.size
  c.lineCap = 'round'
  c.lineJoin = 'round'
  c.beginPath()
  c.moveTo(a.x, a.y)
  if (s.mode === 'line') c.lineTo(b.x, b.y)
  else if (s.mode === 'rect') c.rect(a.x, a.y, b.x - a.x, b.y - a.y)
  else if (s.mode === 'ellipse') {
    c.beginPath()
    c.ellipse(
      (a.x + b.x) / 2,
      (a.y + b.y) / 2,
      Math.abs(a.x - b.x) / 2,
      Math.abs(a.y - b.y) / 2,
      0,
      0,
      Math.PI * 2,
    )
  } else if (s.points.length === 1) c.lineTo(a.x + 0.05, a.y + 0.05)
  else for (const p of s.points) c.lineTo(p.x, p.y)
  c.stroke()
  c.restore()
}
const marked = new Map<
  string,
  { marks: Stroke[]; source?: HTMLImageElement; flat?: HTMLImageElement; canvas: HTMLCanvasElement }
>()
export function raster(l: Layer, images: Cache) {
  const source = images.get(keyFor(sourceKey(l), l.fx)),
    flat = images.get(keyFor(sourceKey(l), plain(l)))
  if (l.kind === 'photo' && !l.marks.length) return source
  if (l.kind === 'photo' && !source) return
  const prior = marked.get(l.uid)
  if (prior && prior.marks === l.marks && source === prior.source && flat === prior.flat) return prior.canvas
  const temp = document.createElement('canvas')
  temp.width = l.nw
  temp.height = l.nh
  const c = temp.getContext('2d')!
  if (source) c.drawImage(source, 0, 0)
  for (const s of l.marks) stroke(c, s, flat)
  marked.set(l.uid, { marks: l.marks, canvas: temp, source, flat })
  return temp
}
export function layerAt(doc: Scene, images: Cache, p: Point) {
  const hit = document.createElement('canvas')
  hit.width = hit.height = 1
  const ctx = hit.getContext('2d', { willReadFrequently: true })!
  for (const l of [...doc.layers].reverse()) {
    if (l.hidden || !l.opacity) continue
    if (framed(l)) {
      const { x, y } = delta(l, p)
      if (ctx.isPointInPath(outline(l.mask!, l.w, l.h), x, y)) return l
      continue
    }
    const pt = localPoint(l, p)
    if (pt.x < 0 || pt.y < 0 || pt.x >= l.nw || pt.y >= l.nh) continue
    if (l.kind === 'text') return l
    const image = raster(l, images)
    if (!image) continue
    ctx.clearRect(0, 0, 1, 1)
    ctx.drawImage(image, Math.floor(pt.x), Math.floor(pt.y), 1, 1, 0, 0, 1, 1)
    if (ctx.getImageData(0, 0, 1, 1).data[3] > 10) return l
  }
}
export function fontPixels(l: Layer) {
  return l.h / (1 + (l.text.split('\n').length - 1) * (l.spacing ?? 1.25))
}
export function textChange(l: Layer, text: string, spacing = l.spacing ?? 1.25, size = fontPixels(l)) {
  return { text, spacing, h: size * (1 + (text.split('\n').length - 1) * spacing) }
}
type Preview = { uid: string; thumb: HTMLCanvasElement; scale: number; marks?: boolean }
export function paint(
  canvas: HTMLCanvasElement,
  doc: Scene,
  images: Cache,
  preview?: Preview,
  exportScale = 1,
) {
  for (const uid of marked.keys()) if (!doc.layers.some((l) => l.uid === uid)) marked.delete(uid)
  const resolution = preview?.scale ?? exportScale
  const width = Math.max(1, Math.round(doc.w * resolution)),
    height = Math.max(1, Math.round(doc.h * resolution))
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const c = canvas.getContext('2d', { willReadFrequently: true })!
  c.setTransform(width / doc.w, 0, 0, height / doc.h, 0, 0)
  c.clearRect(0, 0, doc.w, doc.h)
  c.imageSmoothingEnabled = true
  c.imageSmoothingQuality = 'high'
  if (doc.back === 'color') {
    c.fillStyle = doc.color
    c.fillRect(0, 0, doc.w, doc.h)
  }
  const back = images.get('back:' + doc.back)
  if (back) {
    const f = frame(doc)
    const { width: w, height: h } = bounds(f.w, f.h, back.naturalWidth, back.naturalHeight, doc.backFit)
    c.save()
    c.translate(f.x, f.y)
    c.rotate((f.rotation * Math.PI) / 180)
    c.beginPath()
    c.rect(-f.w / 2, -f.h / 2, f.w, f.h)
    c.clip()
    c.drawImage(back, -w / 2, -h / 2, w, h)
    c.restore()
  }
  for (const l of doc.layers) {
    if (l.hidden) continue
    c.save()
    c.globalAlpha = l.opacity / 100
    c.globalCompositeOperation = l.blend
    c.translate(l.x, l.y)
    c.rotate((l.rotation * Math.PI) / 180)
    c.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1)
    if (l.shadow) {
      c.shadowColor = 'rgba(15,10,5,' + l.shadow / 120 + ')'
      c.shadowBlur = resolution * doc.w * 0.021
      c.shadowOffsetY = resolution * doc.h * 0.014
      c.shadowOffsetX = resolution * doc.w * 0.013
    }
    if (l.kind === 'text') {
      c.direction = /[\u0600-\u06ff]/.test(l.text) ? 'rtl' : 'ltr'
      const lines = l.text.split('\n')
      const size = fontPixels(l)
      c.font = fontStyle(l.font, l.weight, size)
      c.fillStyle = l.color
      c.textAlign = l.align ?? 'center'
      c.textBaseline = 'middle'
      const anchor = l.align === 'left' ? -l.w / 2 : l.align === 'right' ? l.w / 2 : 0
      lines.forEach((line, i) =>
        c.fillText(line, anchor, (i - (lines.length - 1) / 2) * size * (l.spacing ?? 1.25), l.w),
      )
    } else {
      let surface: CanvasImageSource | undefined
      if (preview?.uid === l.uid) {
        surface = preview.thumb
        if (preview.marks && l.marks.length) {
          const ctx = preview.thumb.getContext('2d')!
          ctx.save()
          ctx.scale(preview.thumb.width / l.nw, preview.thumb.height / l.nh)
          for (const mark of l.marks) stroke(ctx, mark, images.get(keyFor(sourceKey(l), plain(l))))
          ctx.restore()
        }
      } else if (exportScale > 1 && l.marks.length) {
        const tmp = document.createElement('canvas')
        const scale = Math.min(
          exportScale,
          Math.sqrt(16_000_000 / (l.nw * l.nh)),
          8192 / Math.max(l.nw, l.nh),
        )
        tmp.width = Math.max(1, Math.round(l.nw * scale))
        tmp.height = Math.max(1, Math.round(l.nh * scale))
        const ctx = tmp.getContext('2d')!
        ctx.scale(tmp.width / l.nw, tmp.height / l.nh)
        ctx.imageSmoothingQuality = 'high'
        const base = images.get(keyFor(sourceKey(l), l.fx))
        if (base) ctx.drawImage(base, 0, 0)
        for (const mark of l.marks) stroke(ctx, mark, images.get(keyFor(sourceKey(l), plain(l))))
        surface = tmp
      } else surface = raster(l, images)
      if (framed(l)) paintFrame(c, l, surface)
      else if (surface) c.drawImage(surface, -l.w / 2, -l.h / 2, l.w, l.h)
    }
    c.restore()
  }
}

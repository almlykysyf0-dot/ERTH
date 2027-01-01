import { delta, framed, outline } from './frames'
import { frame, layer, fromPhoto, type Layer, type Scene, type Point } from './surface'
import type { Media } from './common'

export type Output = 'native' | '2k' | '4k' | `px-${number}`
export function outputSize(doc: Scene, size: Output) {
  const k =
    size === 'native'
      ? 1
      : (size === '4k' ? 3840 : size === '2k' ? 2048 : Number(size.slice(3))) / Math.max(doc.w, doc.h)
  return { w: Math.max(1, Math.round(doc.w * k)), h: Math.max(1, Math.round(doc.h * k)), k }
}

export function extents(l: Pick<Layer, 'w' | 'h' | 'rotation'>) {
  const a = (l.rotation * Math.PI) / 180,
    c = Math.abs(Math.cos(a)),
    s = Math.abs(Math.sin(a))
  return { w: l.w * c + l.h * s, h: l.w * s + l.h * c }
}
export function resizeBoard(
  doc: Scene,
  w: number,
  h: number,
  fit: 'expand' | 'contain' | 'cover' = 'expand',
) {
  const scale = fit === 'expand' ? 1 : (fit === 'contain' ? Math.min : Math.max)(w / doc.w, h / doc.h)
  return {
    ...doc,
    w,
    h,
    frame: undefined,
    layers: doc.layers.map((l) => ({
      ...l,
      x: w / 2 + (l.x - doc.w / 2) * scale,
      y: h / 2 + (l.y - doc.h / 2) * scale,
      w: l.w * scale,
      h: l.h * scale,
    })),
  }
}

export function enclose(doc: Scene) {
  let left = 0,
    top = 0,
    right = doc.w,
    bottom = doc.h
  for (const l of doc.layers) {
    if (l.hidden) continue
    const size = extents(l)
    left = Math.min(left, l.x - size.w / 2)
    right = Math.max(right, l.x + size.w / 2)
    top = Math.min(top, l.y - size.h / 2)
    bottom = Math.max(bottom, l.y + size.h / 2)
  }
  const n = frame(doc)
  return {
    ...doc,
    w: Math.ceil(right - left - 1e-7),
    h: Math.ceil(bottom - top - 1e-7),
    frame: { ...n, x: n.x - left, y: n.y - top },
    layers: doc.layers.map((l) => ({ ...l, x: l.x - left, y: l.y - top })),
  }
}

export const emptyFrame = (l: Layer) => framed(l) && l.kind === 'ink' && !l.marks.length
export const contentOf = (l: Layer) => ({
  kind: l.kind,
  asset: l.asset,
  name: l.name,
  nw: l.nw,
  nh: l.nh,
  fx: l.fx,
  marks: l.marks,
  sourceVersion: l.sourceVersion,
  flipX: l.flipX,
  flipY: l.flipY,
  panX: 0,
  panY: 0,
  zoom: 100,
  fit: 'cover' as const,
  hidden: false,
})
export function transfer(doc: Scene, src: Layer, dest: Layer): Scene {
  if (src.kind !== 'photo' || src.uid === dest.uid || !framed(dest)) return doc
  const swap = framed(src) && !emptyFrame(dest)
  return {
    ...doc,
    layers: doc.layers
      .filter((l) => l !== src || swap || framed(src))
      .map((l) => {
        if (l === dest) return { ...dest, ...contentOf(src) }
        if (l === src) return { ...l, ...contentOf(dest) }
        return l
      }),
  }
}
export function frameAt(doc: Scene, p: Point, skip = '', onlyEmpty = false) {
  const c = document.createElement('canvas').getContext('2d')!
  return doc.layers.findLast((l) => {
    if (l.hidden || l.uid === skip || !framed(l) || (onlyEmpty && !emptyFrame(l))) return false
    const at = delta(l, p)
    return c.isPointInPath(outline(l.mask!, l.w, l.h), at.x, at.y)
  })
}

export function fillBoard(doc: Scene): Partial<Layer> {
  return {
    mask: 'rect',
    border: 0,
    w: doc.w,
    h: doc.h,
    x: doc.w / 2,
    y: doc.h / 2,
    fit: 'cover',
    zoom: 100,
    panX: 0,
    panY: 0,
    rotation: 0,
    hidden: false,
  }
}
export type Layout = 'grid' | 'row' | 'column' | 'feature'
export function arrange(doc: Scene, items: Layer[], layout: Layout = 'grid', space = 0) {
  if (!items.length) return []
  const count = items.length
  const gap = (Math.min(doc.w, doc.h) * space) / 100
  const cell = (l: Layer, x: number, y: number, w: number, h: number) => {
    const inset = Math.min(gap, Math.min(w, h) * 0.36)
    return {
      ...l,
      mask: 'rect' as const,
      border: 0,
      w: Math.max(0.1, w - inset),
      h: Math.max(0.1, h - inset),
      x: x + w / 2,
      y: y + h / 2,
      rotation: 0,
      fit: 'cover' as const,
      zoom: 100,
      panX: 0,
      panY: 0,
    }
  }
  if (layout === 'feature' && count > 1) {
    const landscape = doc.w >= doc.h
    const a = landscape ? doc.w * 0.58 : doc.w,
      b = landscape ? doc.h : doc.h * 0.55
    const w = landscape ? doc.w - a : doc.w / (count - 1),
      h = landscape ? doc.h / (count - 1) : doc.h - b
    return [
      cell(items[0], 0, 0, a, b),
      ...items.slice(1).map((l, i) => cell(l, landscape ? a : i * w, landscape ? i * h : b, w, h)),
    ]
  }
  const cols =
    layout === 'row'
      ? count
      : layout === 'column'
        ? 1
        : Math.min(
            count,
            Math.max(
              1,
              Math.round(Math.sqrt((count * doc.w) / doc.h) + (count === 2 && doc.w >= doc.h ? 0.2 : 0)),
            ),
          )
  const rows = Math.ceil(count / cols)
  return items.map((l, i) => {
    const row = Math.floor(i / cols),
      width = doc.w / Math.min(cols, count - row * cols),
      height = doc.h / rows
    return cell(l, (i % cols) * width, row * height, width, height)
  })
}

export function layoutPhotos(doc: Scene, layout: Layout, space: number): Scene {
  const photos = doc.layers.filter((l) => !l.hidden && (l.kind === 'photo' || emptyFrame(l)))
  const grid = new Map(arrange(doc, photos, layout, space).map((l) => [l.uid, l]))
  return { ...doc, layers: doc.layers.map((l) => grid.get(l.uid) ?? l) }
}
export function addGrid(doc: Scene, count: number, layout: Layout, name: string) {
  const placeholders = Array.from({ length: count }, (_, i) => layer('ink', 64, 64, name + ' ' + (i + 1)))
  const frames = arrange(doc, placeholders, layout, 0.9)
  return { ...doc, layers: [...doc.layers, ...frames] }
}

export function insertPhotos(doc: Scene, media: Media[], into?: Layer, point?: Point) {
  const items = media.map(fromPhoto)
  const slots = doc.layers.filter((l) => !l.hidden && emptyFrame(l) && l !== into)
  if (into) slots.unshift(into)
  const filled = new Map<string, Layer>()
  for (const slot of slots) {
    const image = items.shift()
    if (!image) break
    filled.set(slot.uid, { ...slot, ...contentOf(image) })
  }
  let added: Layer[] = []
  if (items.length === 1) {
    const l = items[0]
    const dx = doc.w / 2,
      dy = doc.h / 2,
      k = Math.min(doc.w / l.w, doc.h / l.h) * 0.68
    const w = l.w * k,
      h = l.h * k
    const offset = Math.min(4, Math.max(0, doc.layers.filter((a) => a.kind === 'photo').length - 1)) * 0.035
    added = [
      {
        ...l,
        w,
        h,
        x: Math.max(w / 2, Math.min(doc.w - w / 2, point?.x ?? dx + offset * doc.w)),
        y: Math.max(h / 2, Math.min(doc.h - h / 2, point?.y ?? dy + offset * doc.h)),
      },
    ]
  } else if (items.length) {
    added = arrange(doc, items, 'grid', 1.2).map((o) => ({
      ...o,
      w: o.w * 0.9,
      h: o.h * 0.9,
      x: doc.w * 0.05 + o.x * 0.9,
      y: doc.h * 0.05 + o.y * 0.9,
    }))
  }
  const selected = added.at(-1) || filled.values().next().value!
  return {
    scene: { ...doc, layers: [...doc.layers.map((l) => filled.get(l.uid) ?? l), ...added] },
    selected,
    filled: filled.size,
  }
}
export function snapToPage(doc: Scene, l: Layer, p: Point, radius: number) {
  const size = extents(l)
  const align = (v: number, length: number, dim: number) => {
    const tests = [
      [length / 2, length / 2],
      [dim / 2, 0],
      [length - dim / 2, length],
    ]
    for (const [target, pos] of tests) if (Math.abs(v - target) < radius) return { value: target, guide: pos }
    return { value: v, guide: undefined }
  }
  const x = align(p.x, doc.w, size.w),
    y = align(p.y, doc.h, size.h)
  return { at: { x: x.value, y: y.value }, guide: { x: x.guide, y: y.guide } }
}

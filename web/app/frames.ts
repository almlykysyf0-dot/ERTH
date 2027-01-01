import type { Layer, Scene, Point } from './surface'
export type Mask =
  | 'none'
  | 'rect'
  | 'square'
  | 'circle'
  | 'rounded'
  | 'diamond'
  | 'star'
  | 'phone'
  | 'heart'
  | 'arch'
export type Fit = 'cover' | 'contain' | 'stretch'
export type FrameProperties = {
  mask?: Mask
  rim?: string
  border?: number
  zoom?: number
  panX?: number
  panY?: number
  fit?: Fit
}
export function bounds(
  w: number,
  h: number,
  nw: number,
  nh: number,
  fit: Fit = 'cover',
  zoom = 100,
  panX = 0,
  panY = 0,
) {
  const s = (fit === 'contain' ? Math.min : Math.max)(w / nw, h / nh)
  const width = ((fit === 'stretch' ? w : nw * s) * zoom) / 100,
    height = ((fit === 'stretch' ? h : nh * s) * zoom) / 100
  return { width, height, dx: (Math.abs(width - w) * panX) / 200, dy: (Math.abs(height - h) * panY) / 200 }
}
export function inside(l: Layer) {
  return bounds(l.w, l.h, l.nw, l.nh, l.fit, l.zoom, l.panX, l.panY)
}
export const framed = (l: Layer) => !!l.mask && l.mask !== 'none'
export function outline(mask: Mask, w: number, h: number) {
  const p = new Path2D(),
    a = w / 2,
    b = h / 2
  if (mask === 'circle') p.ellipse(0, 0, a, b, 0, 0, Math.PI * 2)
  else if (mask === 'star' || mask === 'diamond') {
    const n = mask === 'star' ? 10 : 4
    for (let i = 0; i < n; i++) {
      const theta = (i * 2 * Math.PI) / n,
        scale = n === 10 && i % 2 ? 0.49 : 1
      p.lineTo(a * scale * Math.sin(theta), -b * scale * Math.cos(theta))
    }
  } else if (mask === 'heart') {
    p.moveTo(0, b)
    p.bezierCurveTo(-a * 0.32, b * 0.59, -a, -b * 0.01, -a, -b * 0.45)
    p.bezierCurveTo(-a, -b * 1.13, -a * 0.25, -b * 1.15, 0, -b * 0.56)
    p.bezierCurveTo(a * 0.25, -b * 1.15, a, -b * 1.13, a, -b * 0.45)
    p.bezierCurveTo(a, -b * 0.01, a * 0.32, b * 0.59, 0, b)
  } else if (mask === 'arch') {
    p.moveTo(-a, b)
    p.lineTo(-a, 0)
    p.ellipse(0, 0, a, b, 0, Math.PI, 2 * Math.PI)
    p.lineTo(a, b)
  } else p.roundRect(-a, -b, w, h, ['rounded', 'phone'].includes(mask) ? Math.min(w, h) * 0.15 : 0)
  p.closePath()
  return p
}
export function applyFrame(l: Layer, mask: Mask, doc: Scene): Partial<Layer> {
  const aspect = mask === 'phone' ? 9 / 19.5 : mask === 'arch' ? 0.78 : mask === 'rect' ? doc.w / doc.h : 1
  const h = Math.min(doc.h, doc.w / aspect) * (mask === 'rect' ? 1 : 0.86)
  return {
    mask,
    w: h * aspect,
    h,
    x: doc.w / 2,
    y: doc.h / 2,
    rotation: 0,
    panX: 0,
    panY: 0,
    zoom: 100,
    fit: 'cover',
    border: l.border ?? (mask === 'phone' ? 4 : 2),
    rim: l.rim ?? (mask === 'phone' ? '#252734' : '#dbb778'),
  }
}
export function delta(l: Layer, p: Point) {
  const angle = (-l.rotation * Math.PI) / 180,
    x = p.x - l.x,
    y = p.y - l.y
  return {
    x: (x * Math.cos(angle) - y * Math.sin(angle)) * (l.flipX ? -1 : 1),
    y: (x * Math.sin(angle) + y * Math.cos(angle)) * (l.flipY ? -1 : 1),
  }
}
export function paintFrame(c: CanvasRenderingContext2D, l: Layer, surface?: CanvasImageSource) {
  const { width, height, dx, dy } = inside(l)
  const shape = outline(l.mask!, l.w, l.h)
  const size = (Math.min(l.w, l.h) * (l.border ?? 2)) / 100
  const rim = l.rim || '#dbb778'
  c.save()
  c.clip(shape)
  if (l.kind === 'ink' && !l.marks.length) {
    c.fillStyle = '#aacccd'
    c.fillRect(-l.w / 2, -l.h / 2, l.w, l.h)
    c.fillStyle = '#eff7ed'
    c.beginPath()
    c.arc(l.w * 0.16, -l.h * 0.17, Math.min(l.h, l.w) * 0.1, 0, Math.PI * 2)
    c.fill()
    for (const [x, y, col] of [
      [-0.12, 0.16, '#588e82'],
      [0.22, 0.33, '#32675e'],
    ] as const) {
      c.fillStyle = col
      c.beginPath()
      c.ellipse(x * l.w, y * l.h + 0.49 * l.h, l.w * 0.62, l.h * 0.58, 0, 0, Math.PI * 2)
      c.fill()
    }
  } else if (surface) c.drawImage(surface, dx - width / 2, dy - height / 2, width, height)
  if (size > 0) {
    c.lineWidth = size * 2
    c.lineJoin = 'round'
    c.strokeStyle = rim
    c.stroke(shape)
  }
  if (l.mask === 'phone') {
    c.fillStyle = '#101116'
    c.beginPath()
    c.roundRect(-l.w * 0.145, -l.h * 0.48 + size, l.w * 0.29, l.w * 0.082, l.w * 0.041)
    c.fill()
    c.fillStyle = '#344457'
    c.beginPath()
    c.arc(l.w * 0.099, -l.h * 0.48 + size + l.w * 0.041, l.w * 0.018, 0, Math.PI * 2)
    c.fill()
    c.lineWidth = l.w * 0.009
    c.strokeStyle = '#ffffff55'
    c.stroke(shape)
  }
  c.restore()
}

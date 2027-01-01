import React, { useRef, useState } from 'react'
import { RotateCw } from 'lucide-react'
import { useLang } from './common'
import { limit, moveWithin, type Layer, type Point, type Scene } from './surface'

const handles = {
  nw: [-1, -1],
  n: [0, -1],
  ne: [1, -1],
  e: [1, 0],
  se: [1, 1],
  s: [0, 1],
  sw: [-1, 1],
  w: [-1, 0],
} as const
type Edge = keyof typeof handles
type Handle = Edge | 'rotate'
const order = Object.keys(handles) as Edge[]
const cursors = ['ew', 'nwse', 'ns', 'nesw']
const turn = (angle: number) => (((angle % 360) + 540) % 360) - 180
const deg = (x: number) => (x * 180) / Math.PI
const rad = (x: number) => (x * Math.PI) / 180

// Work in the starting layer axes. Move the centre by half of the size delta
// so that the opposite corner remains fixed even under rotation.
export function transform(
  l: Layer,
  handle: Handle,
  start: Point,
  at: Point,
  proportional = true,
  centre = false,
  snap = false,
) {
  if (handle === 'rotate') {
    const angle =
      l.rotation + deg(Math.atan2(at.y - l.y, at.x - l.x) - Math.atan2(start.y - l.y, start.x - l.x))
    return { rotation: turn(snap ? Math.round(angle / 15) * 15 : Math.round(angle * 10) / 10) }
  }
  const [sx, sy] = handles[handle],
    a = rad(l.rotation),
    c = Math.cos(a),
    s = Math.sin(a)
  const dx = at.x - start.x,
    dy = at.y - start.y
  const k = centre ? 2 : 1
  let w = l.w + (dx * c + dy * s) * sx * k,
    h = l.h + (-dx * s + dy * c) * sy * k
  if (sx && sy && proportional) {
    const factor = limit(
      (w * l.w + h * l.h) / (l.w * l.w + l.h * l.h),
      Math.min(1, 2 / Math.min(l.w, l.h)),
      Math.max(1, 65536 / Math.max(l.w, l.h)),
    )
    w = l.w * factor
    h = l.h * factor
  } else {
    w = sx ? limit(w, Math.min(l.w, 2), 65536) : l.w
    h = sy ? limit(h, Math.min(l.h, 2), 65536) : l.h
  }
  const ox = centre ? 0 : (sx * (w - l.w)) / 2,
    oy = centre ? 0 : (sy * (h - l.h)) / 2
  return { w, h, x: l.x + ox * c - oy * s, y: l.y + ox * s + oy * c }
}
export function Handles({
  l,
  doc,
  position,
  put,
  commit,
  locked,
  inner = false,
  active,
}: {
  l: Layer
  doc: Scene
  position: (e: React.PointerEvent) => Point
  put: (s: Scene) => void
  commit: (after: Scene, key?: string, before?: Scene) => void
  locked: boolean
  inner?: boolean
  active: React.MutableRefObject<boolean>
}) {
  const { t } = useLang()
  const state = useRef<{
    id: number
    base: Scene
    current: Scene
    layer: Layer
    target: Handle
    start: Point
  } | null>(null)
  const [moving, show] = useState<Handle | null>(null)
  function begin(e: React.PointerEvent<HTMLButtonElement>, target: Handle) {
    if (e.button !== 0 || state.current) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    state.current = { base: doc, current: doc, id: e.pointerId, start: position(e), layer: l, target }
    show(target)
    active.current = true
  }
  function move(e: React.PointerEvent<HTMLButtonElement>) {
    const d = state.current
    if (!d || d.id !== e.pointerId) return
    if (inner && d.target !== 'rotate') {
      const pos = position(e),
        corner = handles[d.target],
        a = rad(d.layer.rotation)
      const dx = pos.x - d.start.x,
        dy = pos.y - d.start.y
      const length =
        (dx * Math.cos(a) + dy * Math.sin(a)) * corner[0] + (dy * Math.cos(a) - dx * Math.sin(a)) * corner[1]
      const zoom = limit(
        Math.round((d.layer.zoom ?? 100) * (1 + length / Math.max(1, Math.min(d.layer.w, d.layer.h)))),
        100,
        500,
      )
      d.current = moveWithin(d.base, d.layer.uid, { zoom })
      put(d.current)
      return
    }
    const delta = transform(
      d.layer,
      d.target,
      d.start,
      position(e),
      locked !== e.shiftKey,
      e.altKey,
      e.shiftKey,
    )
    d.current = moveWithin(d.base, d.layer.uid, delta)
    put(d.current)
  }
  function end(e: React.PointerEvent<HTMLButtonElement>) {
    const d = state.current
    if (!d || d.id !== e.pointerId) return
    if (e.type === 'pointercancel') put(d.base)
    else if (d.current !== d.base) commit(d.current, '', d.base)
    state.current = null
    show(null)
    active.current = false
  }
  function events(h: Handle) {
    return {
      'data-testid': 'handle-' + h,
      onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => begin(e, h),
      onPointerMove: move,
      onPointerUp: end,
      onLostPointerCapture: end,
      onPointerCancel: end,
      onKeyDown: (e: React.KeyboardEvent) => {
        if (!e.key.startsWith('Arrow')) return
        e.preventDefault()
        e.stopPropagation()
        const step = e.shiftKey ? 10 : 1
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
        if (inner) {
          commit(moveWithin(doc, l.uid, { zoom: limit((l.zoom ?? 100) + dx - dy, 100, 500) }), 'inner-zoom')
          return
        }
        const delta =
          h === 'rotate'
            ? { rotation: turn(l.rotation + dx + dy) }
            : transform(l, h, { x: 0, y: 0 }, { x: dx, y: dy }, locked, e.altKey)
        commit(moveWithin(doc, l.uid, delta), 'handle-' + h)
      },
    }
  }
  const labels = [
    t('أعلى اليسار', 'Top left'),
    t('أعلى', 'Top'),
    t('أعلى اليمين', 'Top right'),
    t('يمين', 'Right'),
    t('أسفل اليمين', 'Bottom right'),
    t('أسفل', 'Bottom'),
    t('أسفل اليسار', 'Bottom left'),
    t('يسار', 'Left'),
  ]
  return (
    <div
      className={'ps-selection' + (moving ? ' dragging' : '')}
      data-testid="selection"
      data-inner={inner}
      style={{
        left: (l.x / doc.w) * 100 + '%',
        top: (l.y / doc.h) * 100 + '%',
        width: (l.w / doc.w) * 100 + '%',
        height: (l.h / doc.h) * 100 + '%',
        transform: 'translate(-50%,-50%) rotate(' + l.rotation + 'deg)',
      }}
    >
      {order.map((h, i) => {
        const [x, y] = handles[h]
        if (inner && !(x * y)) return null
        const angle = deg(Math.atan2(y, x)) + l.rotation
        const cursor = cursors[((Math.round(angle / 45) % 4) + 4) % 4] + '-resize'
        return (
          <button
            key={h}
            {...events(h)}
            aria-label={
              (inner ? t('تقريب الصورة', 'Zoom photo') : t('تغيير الحجم', 'Resize')) + ' · ' + labels[i]
            }
            className={'ps-knob ' + (x * y ? 'corner' : 'middle')}
            style={{ left: (x + 1) * 50 + '%', top: (y + 1) * 50 + '%', cursor }}
          />
        )
      })}
      {!inner && (
        <button
          {...events('rotate')}
          className="ps-knob rotator"
          title={t('اسحب للتدوير', 'Drag to rotate')}
          aria-label={t('اسحب للتدوير', 'Drag to rotate')}
        >
          <RotateCw />
        </button>
      )}
      {moving && (
        <span
          className="size-tip"
          dir="ltr"
          style={{ transform: 'translate(-50%,-50%) rotate(' + -l.rotation + 'deg)' }}
        >
          {inner
            ? Math.round(l.zoom ?? 100) + '%'
            : moving === 'rotate'
              ? Math.round(l.rotation) + '°'
              : Math.round(l.w) + ' × ' + Math.round(l.h) + ' px'}
        </span>
      )}
    </div>
  )
}

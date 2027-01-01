import { createSkin } from './skin'
import { type Pose, parents } from './rig'
import { sample } from './clips'
import { effect } from './effects'
import { cameraAt, type Actor, type Sources, type Scene } from './project'

export const handles = (group: string) =>
  group === 'left'
    ? Array.from({ length: 21 }, (_, i) => 33 + i)
    : group === 'right'
      ? Array.from({ length: 21 }, (_, i) => 54 + i)
      : group === 'face'
        ? [79, 0, 2, 5, 7, 8, 9, 10, 80, 81, 82, 83, 84, 85, 86]
        : [79, 75, 76, 77, 78, 87, 88, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32]
export type Show = {
  index: number
  joint: number
  group: string
  skeleton: boolean
  zoom: number
  cx: number
  cy: number
  flat: boolean
  original: boolean
  dots?: boolean
}
const skins = new WeakMap<
  HTMLCanvasElement,
  { rest: Pose; paint: Actor['paint']; mesh: ReturnType<typeof createSkin> }
>()
export function clear(src: Sources) {
  for (const layer of src.layers) {
    skins.get(layer)?.mesh.dispose()
    skins.delete(layer)
  }
}
export function skin(layer: HTMLCanvasElement, actor: Actor) {
  const old = skins.get(layer)
  if (old && actor.rest === old.rest && actor.paint === old.paint) return old.mesh
  old?.mesh.dispose()
  const mesh = createSkin(layer, actor.rest)
  for (const p of actor.paint) mesh.paint(p.x, p.y, p.radius, p.index, p.strength)
  skins.set(layer, { rest: actor.rest, paint: actor.paint, mesh })
  return mesh
}
export function matrix(w: number, h: number, src: Sources, scene: Scene, time: number, show?: Show) {
  const { width, height } = src.original
  const c = cameraAt(scene.camera, time),
    zoom = show?.zoom ?? 1
  return new DOMMatrix()
    .translate(w / 2, h / 2)
    .scale(Math.min(w / width, h / height) * zoom)
    .translate(width / 2 - (show?.cx ?? width / 2), height / 2 - (show?.cy ?? height / 2))
    .translate(c.x, c.y)
    .rotate(c.rotation)
    .scale(c.zoom)
    .translate(-width / 2, -height / 2)
}
function skeleton(ctx: CanvasRenderingContext2D, p: Pose, actor: Actor, view: Show, r: number) {
  const ids = handles(view.group)
  ctx.lineCap = 'round'
  for (const i of ids) {
    const a = p[i],
      b = p[parents[i]]
    if (!b || !ids.includes(parents[i])) continue
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    if (Math.min(a.visibility ?? 1, b.visibility ?? 1) < 0.48) ctx.setLineDash([r * 0.82, r * 0.68])
    ctx.lineWidth = r * 0.78
    ctx.strokeStyle = '#081b1a95'
    ctx.stroke()
    ctx.lineWidth = r * 0.38
    ctx.strokeStyle = '#bdf5e5'
    ctx.stroke()
    ctx.setLineDash([])
  }
  for (const i of [...ids.filter((i) => i !== view.joint), view.joint]) {
    const a = p[i],
      on = i === view.joint
    if (!a) continue
    ctx.beginPath()
    ctx.arc(a.x, a.y, r * (on ? 1.45 : 0.83), 0, Math.PI * 2)
    ctx.fillStyle = actor.locks.includes(i)
      ? '#fc998c'
      : on
        ? '#f6cb79'
        : (a.visibility ?? 1) < 0.48
          ? '#283732'
          : '#c1fff2'
    ctx.fill()
    ctx.strokeStyle = on ? '#fff' : (a.visibility ?? 1) < 0.48 ? '#e5ba77' : '#142a25'
    ctx.lineWidth = r * 0.3
    ctx.stroke()
  }
}
const stickers = new Map<string, HTMLImageElement>()
export function render(
  ctx: CanvasRenderingContext2D,
  src: Sources,
  scene: Scene,
  time: number,
  view?: Show,
  flat = false,
) {
  const { width: w, height: h } = ctx.canvas,
    { width, height } = src.original
  const transform = matrix(w, h, src, scene, time, view)
  ctx.save()
  ctx.resetTransform()
  ctx.clearRect(0, 0, w, h)
  ctx.setTransform(transform)
  if (view?.original) {
    ctx.drawImage(src.original, 0, 0)
    ctx.restore()
    return
  }
  const bg =
    scene.background === 'scene' ? src.background : scene.background === 'replace' ? src.replacement : null
  if (bg) {
    const factor = Math.max(width / bg.width, height / bg.height),
      dw = bg.width * factor,
      dh = bg.height * factor
    ctx.drawImage(bg, (width - dw) / 2, (height - dh) / 2, dw, dh)
  } else if (scene.background.startsWith('#')) {
    ctx.fillStyle = scene.background
    ctx.fillRect(0, 0, width, height)
  }
  const poses = scene.actors.map((actor) => sample(actor.keys, time, scene.smooth))
  const pristine =
    scene.background === 'scene' &&
    scene.actors.every(
      (actor, i) =>
        actor.visible &&
        actor.rest.every((a, j) => {
          const b = poses[i][j]
          return b && Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z) < 0.0001
        }),
    )
  if (pristine) ctx.drawImage(src.original, 0, 0)
  const frames = scene.actors.map((actor, i) => {
    if (!actor.visible) return []
    const pose = poses[i]
    const display = flat ? pose.map((p, j) => ({ ...p, z: actor.rest[j].z })) : pose
    if (!pristine) skin(src.layers[i], actor).draw(ctx, display)
    return display
  })
  for (const f of scene.effects) {
    const a = frames[f.actor]?.[f.joint]
    if (!a || time < f.start || time > f.end) continue
    const b = frames[f.actor][parents[f.joint]]
    const rest = scene.actors[f.actor].rest,
      ar = rest[f.joint],
      br = rest[parents[f.joint]]
    const angle = f.angle + (b ? Math.atan2(a.y - b.y, a.x - b.x) - Math.atan2(ar.y - br.y, ar.x - br.x) : 0)
    const size = f.size * Math.max(0.6, Math.min(1.5, 1 + ((ar.z - a.z) / width) * 0.42))
    ctx.save()
    ctx.translate(a.x, a.y)
    ctx.rotate(angle)
    ctx.translate(f.dx, f.dy)
    if (f.attachment) {
      if (!stickers.has(f.attachment)) {
        if (stickers.size >= 48) stickers.delete(stickers.keys().next().value!)
        const img = new Image()
        img.src = f.attachment
        stickers.set(f.attachment, img)
      }
      const item = stickers.get(f.attachment)!
      if (item.naturalWidth) {
        ctx.globalAlpha = f.opacity
        const dy = (size * item.naturalHeight) / item.naturalWidth
        ctx.drawImage(item, -size, -dy, 2 * size, 2 * dy)
      }
    } else
      effect(ctx, f.kind, { x: 0, y: 0, z: a.z }, time - f.start, size, {
        color: f.color,
        opacity: f.opacity,
      })
    ctx.restore()
  }
  if (view) {
    // The editor can pan beyond the cropped frame. Keep the export window fixed
    // while the camera moves inside it, never baking the guide into the result.
    const s = Math.min(w / width, h / height) * view.zoom
    const x = w / 2 - view.cx * s,
      y = h / 2 - view.cy * s
    ctx.save()
    ctx.resetTransform()
    ctx.beginPath()
    ctx.rect(0, 0, w, h)
    ctx.rect(x, y, width * s, height * s)
    ctx.fillStyle = '#050e1329'
    ctx.fill('evenodd')
    ctx.strokeStyle = '#c6e0d14d'
    ctx.strokeRect(x, y, width * s, height * s)
    ctx.restore()
  }
  if (view?.skeleton && frames[view.index]?.length) {
    const zoom = Math.hypot(transform.a, transform.b)
    skeleton(
      ctx,
      frames[view.index],
      scene.actors[view.index],
      view,
      ((view.group === 'body' ? 6 : 5) * w) / Math.max(ctx.canvas.clientWidth, 1) / zoom,
    )
  }
  ctx.restore()
}

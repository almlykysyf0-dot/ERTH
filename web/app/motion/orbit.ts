import { parents, type Pose, type Pt } from './rig'
import { handles } from './stage'
export type Orbit = { yaw: number; pitch: number }
export function orbitCamera(w: number, h: number, rest: Pose, zoom: number, angles: Orbit) {
  const cx = rest[78].x,
    cy = (rest[79].y + Math.max(rest[27].y, rest[28].y)) / 2,
    cz = rest[78].z
  const span = Math.max(1, ...rest.map((v) => Math.hypot(v.x - cx, v.y - cy, v.z - cz)))
  const f = 3.6 * span,
    scale = (Math.min(w, h) * 0.51 * zoom) / span
  const a = Math.cos(angles.yaw),
    b = Math.sin(angles.yaw),
    c = Math.cos(angles.pitch),
    d = Math.sin(angles.pitch)
  return {
    span,
    scale,
    project(p: Pt) {
      const x = p.x - cx,
        y = p.y - cy,
        z = p.z - cz,
        side = b * x + a * z
      const depth = c * side + d * y,
        k = (f * scale) / Math.max(f / 4, f + depth)
      return { x: w / 2 + (a * x - b * z) * k, y: h / 2 + (c * y - d * side) * k, z: depth, k }
    },
    translate(p: Pt, du: number, dv: number) {
      // Unproject a screen delta at the grabbed joint's camera depth.
      const k = this.project(p).k
      return {
        ...p,
        x: p.x + (a * du - b * d * dv) / k,
        y: p.y + (c * dv) / k,
        z: p.z + (-b * du - a * d * dv) / k,
      }
    },
  }
}
export function drawOrbit(
  ctx: CanvasRenderingContext2D,
  rest: Pose,
  pose: Pose,
  selected: number,
  group: string,
  angles: Orbit,
  zoom: number,
) {
  const { width: w, height: h } = ctx.canvas
  const cam = orbitCamera(w, h, rest, zoom, angles)
  const projected = pose.map((p) => cam.project(p))
  const ground = Math.max(...[27, 28, 31, 32].map((id) => rest[id].y))
  const origin = rest[78],
    step = cam.span * 0.22
  const unit = w / Math.max(1, ctx.canvas.clientWidth)
  ctx.save()
  ctx.resetTransform()
  ctx.clearRect(0, 0, w, h)
  const line = (a: Pt, b: Pt, width: number, style: string | CanvasGradient) => {
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.lineWidth = width
    ctx.strokeStyle = style
    ctx.stroke()
  }
  for (let i = -6; i <= 6; i++) {
    const grid = (x: number, z: number) =>
      cam.project({ x: origin.x + x * step, z: origin.z + z * step, y: ground })
    const color = i === 0 ? '#bcaa764d' : '#6a998c31'
    line(grid(i, -6), grid(i, 6), unit, color)
    line(grid(-6, i), grid(6, i), unit, color)
  }
  const ids = handles(group)
  const limbs = [...new Set([...handles('body'), ...handles('left'), ...handles('right'), 0, ...ids])]
  const depth = (i: number) => projected[i].z + (projected[parents[i]]?.z ?? projected[i].z)
  const body = handles('body')
  ctx.lineCap = 'round'
  for (const i of limbs.sort((i, j) => depth(j) - depth(i))) {
    const p = projected[i],
      parent = projected[parents[i]]
    if (!parent) continue
    const dx = p.x - parent.x,
      dy = p.y - parent.y,
      len = Math.hypot(dx, dy)
    if (len < 0.2) continue
    const spine = [76, 77].includes(i)
    const radius = Math.max(
      0.75 * unit,
      step * p.k * (spine ? 0.47 : i === 79 ? 0.16 : i === 0 ? 0.07 : body.includes(i) ? 0.16 : 0.032),
    )
    const x = (radius * dy) / len,
      y = (-radius * dx) / len
    const shade = ctx.createLinearGradient(p.x - x, p.y - y, p.x + x, p.y + y)
    const active = selected === i
    shade.addColorStop(0, active ? '#83541c' : '#225e56')
    shade.addColorStop(0.38, active ? '#ffe4a1' : '#abddc9')
    shade.addColorStop(1, active ? '#ad7930' : '#437d74')
    line(p, parent, radius * 2, shade)
  }
  const head = projected[79],
    r = step * head.k * 0.48
  ctx.beginPath()
  ctx.ellipse(head.x, head.y, r * 0.85, r * 1.08, 0, 0, Math.PI * 2)
  const shade = ctx.createRadialGradient(head.x - r * 0.26, head.y - r * 0.39, 0, head.x, head.y, r * 1.04)
  shade.addColorStop(0, '#c3eadc')
  shade.addColorStop(1, '#32655b')
  ctx.fillStyle = shade
  ctx.fill()
  for (const i of [
    ...ids.filter((i) => i !== selected).sort((a, b) => projected[b].z - projected[a].z),
    selected,
  ]) {
    const p = projected[i],
      active = i === selected
    ctx.beginPath()
    ctx.arc(p.x, p.y, (active ? 7.5 : group === 'body' ? 4.8 : 3.8) * unit, 0, Math.PI * 2)
    ctx.fillStyle = active ? '#ffcf7b' : (pose[i].visibility ?? 1) < 0.5 ? '#708783' : '#e5fff6'
    ctx.strokeStyle = active ? '#fff' : '#163c35'
    ctx.lineWidth = unit * 1.6
    ctx.fill()
    ctx.stroke()
  }
  ctx.restore()
}

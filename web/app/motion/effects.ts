import type { Pt } from './rig'

type Options = { color?: string; opacity?: number; angle?: number; intensity?: number }
const tau = 2 * Math.PI
const fract = (v: number) => v - Math.floor(v)
const noise = (seed: number) => fract(Math.sin(seed * 53.21 + 103.2) * 16389.75)
export function effect(
  ctx: CanvasRenderingContext2D,
  kind: string,
  pt: Pt,
  time: number,
  size: number,
  options: Options = {},
) {
  if (
    !pt ||
    !(size > 0) ||
    !Number.isFinite(time) ||
    !['fire', 'smoke', 'sparkle', 'lightning', 'heart'].includes(kind)
  )
    return
  const defaults: Record<string, string> = {
    fire: '#ff671c',
    smoke: '#aab8c6',
    sparkle: '#fddc82',
    lightning: '#7bcaff',
    heart: '#ff4677',
  }
  const color = options.color && /^#[0-9a-f]{6}$/i.test(options.color) ? options.color : defaults[kind]
  const strength = Math.max(0, Math.min(2, options.intensity ?? 1))
  const opacity = Math.max(0, Math.min(1, options.opacity ?? 1)) * ctx.globalAlpha
  if (strength === 0 || opacity === 0) return
  ctx.save()
  ctx.translate(pt.x, pt.y)
  ctx.rotate(options.angle ?? 0)
  ctx.scale(size, size)
  const dot = (x: number, y: number, r: number, alpha: number, soft = false) => {
    if (r <= 0 || alpha <= 0) return
    ctx.globalAlpha = opacity * Math.min(1, alpha)
    if (soft) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r)
      g.addColorStop(0, color)
      g.addColorStop(1, color + '00')
      ctx.fillStyle = g
    } else ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(x, y, r, 0, tau)
    ctx.fill()
  }
  if (kind !== 'smoke') {
    ctx.globalCompositeOperation = 'lighter'
    dot(0, kind === 'fire' ? -0.48 : 0, 1.2, 0.34 * strength, true)
  }
  if (kind === 'fire') {
    // Layer translucent, independently swaying silhouettes. Pure functions
    // of timeline time give identical results when scrubbing or encoding.
    for (let i = 0; i < 8; i++) {
      const phase = time * (6 + noise(i) * 5) + i * 3.3
      const h = (1.73 - 0.126 * i) * (0.91 + 0.16 * Math.sin(phase))
      const w = (0.53 - 0.049 * i) * (0.92 + 0.12 * Math.cos(phase))
      const tip = 0.31 * Math.sin(phase * 0.65) * h
      const g = ctx.createLinearGradient(0, 0.2, 0, -h)
      g.addColorStop(0, i > 4 ? '#fff8da' : color)
      g.addColorStop(0.36, i > 3 ? '#ffd887' : color)
      g.addColorStop(1, color + '3d')
      ctx.fillStyle = g
      ctx.globalAlpha = opacity * Math.min(0.95, 0.28 * strength)
      ctx.beginPath()
      ctx.moveTo(-w, -0.12)
      ctx.bezierCurveTo(-w * 1.12, -h * 0.39, tip - w, -h * 0.72, tip, -h)
      ctx.bezierCurveTo(tip * 0.25, -h * 0.64, w * 1.24, -h * 0.41, w, -0.14)
      ctx.bezierCurveTo(w * 0.81, 0.36, -w, 0.36, -w, -0.12)
      ctx.fill()
    }
  }
  if (kind === 'lightning') {
    const frame = Math.floor(time * 14)
    for (let k = 0; k < 5; k++) {
      const theta = tau * (noise(k) + time * 0.13)
      ctx.beginPath()
      ctx.moveTo(0, 0)
      for (let i = 1; i <= 11; i++) {
        const t = i / 11,
          r = t * (0.9 + noise(frame + k) * 0.7),
          a = theta + (noise(k * 23 + i + frame * 91) - 0.5) * 0.58
        ctx.lineTo(r * Math.cos(a), r * Math.sin(a))
      }
      ctx.lineJoin = 'round'
      ctx.strokeStyle = color
      ctx.lineWidth = 0.075
      ctx.globalAlpha = 0.42 * opacity
      ctx.stroke()
      ctx.strokeStyle = '#eaffff'
      ctx.lineWidth = 0.017
      ctx.globalAlpha = 0.94 * opacity
      ctx.stroke()
    }
  } else {
    const count = kind === 'heart' ? 8 : kind === 'smoke' ? 16 : 31
    for (let i = 0; i < count * strength; i++) {
      const life = fract(time * (0.65 + noise(i + 55) * 0.54) * (kind === 'smoke' ? 0.45 : 1) + noise(i + 90))
      const amplitude = Math.sin(life * Math.PI)
      const x = (noise(i) - 0.5) * (0.65 + life) + Math.sin(i + life * 6) * life * 0.28
      const y = -life * (1 + noise(61 + i) * 1.3)
      if (kind === 'smoke') dot(x, y, 0.18 + 0.54 * life, 0.36 * amplitude, true)
      if (kind === 'fire') dot(x, y, 0.012 + noise(i) * 0.023, amplitude)
      if (kind === 'sparkle') {
        const a = noise(i) * tau,
          r = life * 1.65
        ctx.save()
        ctx.translate(Math.cos(a) * r, Math.sin(a) * r)
        ctx.rotate(0.57 * Math.sin(a + time))
        const length = (0.03 + noise(i + 54) * 0.12) * amplitude
        ctx.fillStyle = color
        ctx.globalAlpha = opacity * amplitude
        ctx.beginPath()
        for (let j = 0; j < 8; j++) {
          const len = j % 2 ? length * 0.24 : length
          ctx.lineTo(len * Math.cos((j * tau) / 8), len * Math.sin((j * tau) / 8))
        }
        ctx.closePath()
        ctx.fill()
        ctx.restore()
      }
      if (kind === 'heart') {
        ctx.save()
        ctx.translate(x, y)
        const r = (0.12 + noise(i) * 0.095) * amplitude
        ctx.scale(r, r)
        ctx.globalAlpha = opacity * amplitude
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.moveTo(0, 1)
        ctx.bezierCurveTo(-2, -0.31, -0.57, -1.57, 0, -0.54)
        ctx.bezierCurveTo(0.57, -1.57, 2, -0.31, 0, 1)
        ctx.fill()
        ctx.restore()
      }
    }
  }
  ctx.restore()
}

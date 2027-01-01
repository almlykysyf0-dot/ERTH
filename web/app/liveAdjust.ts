/** Fast display-sized feedback. Only the full-resolution Python result may be saved. */
import { defaults, keyFor, plain, sourceKey, type Cache, type Scene } from './surface'
import type { Any } from './common'

const sliders = [
  'red',
  'green',
  'blue',
  'light',
  'contrast',
  'gamma',
  'saturation',
  'sharp',
  'smooth',
  'noise',
  'blur',
  'median',
  'clarity',
  'tone',
  'strength',
  'threshold',
  'spill',
  'feather',
  'tolerance',
  'cleanup',
]
const numeric = (fx: Any, key: string): number => Number(fx[key] ?? (defaults as Any)[key])
const bounded = (n: number) => Math.min(255, Math.max(0, n))

export function liveSource(doc: Scene, previous: Scene | undefined, images: Cache) {
  if (!previous || previous.w !== doc.w || previous.h !== doc.h || previous.back !== doc.back) return
  const missing = doc.layers.filter((l) => l.kind === 'photo' && !images.has(keyFor(sourceKey(l), l.fx)))
  if (missing.length !== 1) return
  const l = missing[0],
    last = previous.layers.find((item) => item.uid === l.uid)
  if (!last || sourceKey(last) !== sourceKey(l) || l.hidden) return
  const changed = Object.keys({ ...last.fx, ...l.fx }).filter(
    (k) => JSON.stringify(l.fx[k]) !== JSON.stringify(last.fx[k]),
  )
  if (!changed.length || changed.some((k) => !sliders.includes(k))) return
  const reset = { ...l.fx }
  for (const k of changed) reset[k] = (defaults as Any)[k]
  const original = images.get(keyFor(sourceKey(l), reset))
  const img = original || images.get(keyFor(sourceKey(last), last.fx))
  if (!img) return
  const gray =
    changed.includes('threshold') && l.fx.filter === 'binary'
      ? images.get(keyFor(sourceKey(l), { ...reset, filter: 'none' })) ||
        images.get(keyFor(sourceKey(l), defaults))
      : undefined
  return { l, from: original ? reset : last.fx, img, gray, flat: images.get(keyFor(sourceKey(l), plain(l))) }
}

type Source = NonNullable<ReturnType<typeof liveSource>>
const downsample = new WeakMap<HTMLImageElement, ImageData>()
function sample(image: HTMLImageElement) {
  const cached = downsample.get(image)
  if (cached) return cached
  const c = document.createElement('canvas')
  const k = Math.min(1, 700 / Math.max(image.naturalWidth, image.naturalHeight))
  c.width = Math.max(1, Math.round(image.naturalWidth * k))
  c.height = Math.max(1, Math.round(image.naturalHeight * k))
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, 0, 0, c.width, c.height)
  const data = ctx.getImageData(0, 0, c.width, c.height)
  downsample.set(image, data)
  return data
}

// Separable sliding sums keep preview cost independent of the chosen blur radius.
function soften(data: Uint8ClampedArray, w: number, h: number, r: number) {
  const out = new Uint8ClampedArray(data.length),
    intermediate = new Uint8ClampedArray(data.length)
  function pass(
    input: Uint8ClampedArray,
    output: Uint8ClampedArray,
    length: number,
    lines: number,
    step: number,
    advance: number,
  ) {
    const n = 2 * r + 1
    for (let line = 0; line < lines; line++)
      for (let c = 0; c < 4; c++) {
        const start = line * advance + c
        let sum = input[start] * (r + 1)
        for (let k = 1; k <= r; k++) sum += input[start + Math.min(k, length - 1) * step]
        for (let j = 0; j < length; j++) {
          output[start + j * step] = sum / n
          sum +=
            input[start + Math.min(length - 1, j + r + 1) * step] - input[start + Math.max(0, j - r) * step]
        }
      }
  }
  pass(data, intermediate, w, h, 4, 4 * w)
  pass(intermediate, out, h, w, 4 * w, 4)
  return out
}

export function livePreview({ l, from, img, flat, gray }: Source) {
  const fx = l.fx,
    delta = (k: string) => numeric(fx, k) - numeric(from, k)
  const src = sample(img)
  const { width: w, height: h, data: base } = src
  const result = new ImageData(w, h)
  const data = result.data
  const light = delta('light'),
    gamma = numeric(from, 'gamma') / numeric(fx, 'gamma')
  const contrast = numeric(fx, 'contrast') / numeric(from, 'contrast')
  const saturation = delta('saturation') / 100
  const exposure = delta('strength') / 100
  const tone = delta('tone') / 100 + exposure * 0.38
  const smooth = delta('smooth'),
    noise = delta('noise'),
    median = delta('median')
  const sharp = delta('sharp') / 100 + delta('clarity') / 90
  const blur = delta('blur'),
    feather = delta('feather'),
    spill = delta('spill'),
    tolerance = delta('tolerance')
  const threshold = delta('threshold')
  const mono = gray ? sample(gray).data : undefined
  const clean = delta('cleanup') / 100
  const red = delta('red'),
    green = delta('green'),
    blue = delta('blue')
  const lut = new Float32Array(256)
  for (let k = 0; k < 256; k++)
    lut[k] = 255 * Math.pow(bounded((k + light - 128) * contrast + 128) / 255, gamma)
  const radius = Math.max(
    1,
    Math.round(
      (Math.max(
        Math.abs(blur),
        Math.abs(median),
        Math.abs(feather),
        Math.abs(spill),
        Math.abs(tolerance) / 12,
        delta('clarity') ? 5 : 1,
      ) *
        w) /
        l.nw,
    ),
  )
  const mixed =
    blur || median || smooth || noise || sharp || feather || spill || tolerance || tone
      ? soften(base, w, h, radius)
      : base
  const opacitySource =
    flat && flat !== img && (spill || tolerance || feather) ? sample(flat).data : undefined
  const blurMix = blur ? Math.sign(blur) * Math.min(1, Math.abs(blur) * 0.42) : 0
  const smoothing = Math.max(-1, Math.min(1, smooth / 23 + noise / 20 + median / 5))
  const level = 12 + Math.abs(smooth) * 1.8 + Math.abs(noise) * 2 + Math.abs(median) * 9
  for (let i = 0; i < data.length; i += 4) {
    const r = base[i],
      g = base[i + 1],
      b = base[i + 2]
    const y = 0.299 * r + 0.587 * g + 0.114 * b
    const edge = y - (0.299 * mixed[i] + 0.587 * mixed[i + 1] + 0.114 * mixed[i + 2])
    const amount = blurMix + smoothing / (1 + (edge * edge) / (level * level)) - sharp
    const value = exposure * 12 + tone * ((y - 128) * 0.23 + edge * 0.8)
    let alpha = base[i + 3]
    if (feather || spill || tolerance) {
      const avg = mixed[i + 3]
      const t = spill - tolerance * 0.13
      alpha = bounded(
        alpha +
          (avg - alpha) * Math.min(1, feather * 0.4) +
          (t > 0 ? avg : 255 - avg) * Math.min(1, Math.max(-1, t * 0.5)),
      )
    }
    if (threshold && mono) {
      const q =
        mono[i] * 0.299 + mono[i + 1] * 0.587 + mono[i + 2] * 0.114 > numeric(fx, 'threshold') ? 255 : 0
      data[i] = data[i + 1] = data[i + 2] = q
    } else {
      data[i] = lut[bounded(r + red)] + value + (r - y) * saturation + (mixed[i] - r) * amount
      data[i + 1] = lut[bounded(g + green)] + value + (g - y) * saturation + (mixed[i + 1] - g) * amount
      data[i + 2] = lut[bounded(b + blue)] + value + (b - y) * saturation + (mixed[i + 2] - b) * amount
    }
    if (opacitySource && alpha > base[i + 3]) {
      data[i] = opacitySource[i]
      data[i + 1] = opacitySource[i + 1]
      data[i + 2] = opacitySource[i + 2]
    }
    if (clean && alpha > 0 && alpha < 250) {
      // Approximate colour decontamination with the nearest opaque sample.
      let best = i
      const col = (i / 4) % w
      for (let j = 1; j <= 5 && base[best + 3] < 248; j++) {
        const gap = j * 4
        if (col >= j && base[i - gap + 3] > base[best + 3]) best = i - gap
        if (col + j < w && base[i + gap + 3] > base[best + 3]) best = i + gap
        if (base[i - gap * w + 3] > base[best + 3]) best = i - gap * w
        if (base[i + gap * w + 3] > base[best + 3]) best = i + gap * w
      }
      const factor = clean * (1 - alpha / 255)
      for (let c = 0; c < 3; c++) data[i + c] += (base[best + c] - base[i + c]) * factor
    }
    data[i + 3] = alpha
  }
  const thumb = document.createElement('canvas')
  thumb.width = w
  thumb.height = h
  thumb.getContext('2d')!.putImageData(result, 0, 0)
  return thumb
}

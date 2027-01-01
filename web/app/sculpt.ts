import * as T from 'three'
// Measure the longest uninterrupted silhouette from top to foot. Row occupancy
// rejects stray fringe pixels and a narrow shadow at the bottom of a PNG.
type Row = { r: number; mid: number; edge: number; v: number; y: number }
export type Profile = { profile: Row[]; levels: number }
export function readProfile(image: HTMLImageElement): Profile | null {
  const c = document.createElement('canvas')
  const factor = Math.min(1, 1500 / Math.max(image.width, image.height))
  const w = (c.width = Math.max(1, Math.round(image.width * factor))),
    h = (c.height = Math.max(1, Math.round(image.height * factor)))
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, 0, 0, w, h)
  const pix = ctx.getImageData(0, 0, w, h).data
  let alphaCount = 0
  for (let i = 3; i < pix.length; i += 4) if (pix[i] < 64) alphaCount++
  const alpha = alphaCount > w * h * 0.015
  const rows = []
  let widest = 0,
    borders = 0
  for (let y = 0; y < h; y++) {
    let l = w,
      r = -1,
      n = 0
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      if (pix[i + 3] < 162 || (!alpha && Math.min(pix[i], pix[i + 1], pix[i + 2]) >= 224)) continue
      if (l === w) l = x
      r = x
      n++
    }
    if (l < 2 || r > w - 3) borders++
    widest = Math.max(widest, n)
    rows.push({ l, r, n })
  }
  let first = 0,
    end = -1,
    from = -1
  for (let y = 0; y <= h; y++) {
    const a = rows[y]
    if (a && a.n > Math.max(4, widest * 0.085) && a.n > 0.62 * (a.r - a.l + 1)) {
      if (from < 0) from = y
      if (y - from > end - first) {
        first = from
        end = y
      }
    } else from = -1
  }
  if (borders > 0.24 * h || end - first < Math.max(16, 0.17 * h) || widest < 20) return null
  const trim = Math.max(1, Math.round((end - first) * 0.0055))
  const top = first + trim,
    bottom = end - trim,
    height = bottom - top
  const profile: Row[] = [],
    levels = 144
  let max = 0
  for (let a = 0; a <= levels; a++) {
    const y = Math.round(bottom - (height * a) / levels)
    const blur = Math.max(1, Math.round(height / 350))
    let ax = 0,
      count = 0
    for (let j = Math.max(first, y - blur); j <= Math.min(end, y + blur); j++) {
      const v = rows[j]
      ax += (v.r - v.l + 1) / 2
      count++
    }
    const radius = ax / count
    max = Math.max(radius, max)
    const { l, r } = rows[y]
    profile.push({
      y: 0,
      r: radius,
      mid: (l + r + 1) / (2 * w),
      edge: ((r - l) * 0.474) / w,
      v: 1 - (y + 0.5) / h,
    })
  }
  const scale = 2 / Math.max(max * 2, height)
  for (let i = 0; i <= levels; i++) {
    const heightRatio = i / levels
    profile[i].y = (heightRatio - 0.5) * height * scale
    profile[i].r *= scale
  }
  return { profile, levels }
}
// Revolve the outside around Y. A second path goes back down the inside. The
// rim, inner floor and foot join into one closed, consistently wound mesh.
export function vessel(model: Profile, width: number, wall: number) {
  const { profile, levels } = model
  const rings: { r: number; y: number; mid: number; edge: number; v: number; shade: number }[] = [],
    sides = 112
  function append(radius: number, y: number, row: Row, shade = 1, textureSpan = 1) {
    rings.push({ r: radius, y, mid: row.mid, edge: row.edge * textureSpan, v: row.v, shade })
  }
  function radius(row: Row) {
    return row.r * width
  }
  const base = profile[0],
    lip = profile[levels]
  const max = Math.max(...profile.map(radius))
  const t = wall * max
  const inner = (r: number) => Math.max(0.34 * r, r - t)
  append(radius(base) * 0.88, base.y, base, 0.72, 0.7)
  profile.forEach((row) => append(radius(row), row.y, row))
  const rt = radius(lip),
    it = inner(rt)
  const inside = profile[levels - 4]
  for (let i = 1; i <= 6; i++) {
    const k = i / 6,
      theta = k * Math.PI
    append(
      it + (rt - it) * (0.5 + 0.5 * Math.cos(theta)),
      lip.y + 0.36 * (rt - it) * Math.sin(theta),
      lip,
      1 - k * 0.14,
      1 - k * 0.88,
    )
  }
  for (let i = levels - 1; i >= 5; i--) {
    const p = profile[i],
      f = i / levels
    const darkness = 0.18 + 0.7 * Math.pow(f, 4)
    append(inner(radius(p)), p.y, inside, darkness, 0.065)
  }
  const floor = profile[5]
  append(inner(radius(floor)) * 0.88, floor.y, inside, 0.17, 0.055)
  const pos: number[] = [],
    colors: number[] = [],
    uv: number[] = [],
    ix: number[] = []
  function point(x: number, y: number, z: number, u: number, v: number, b: number) {
    pos.push(x, y, z)
    uv.push(u, v)
    colors.push(b, b, b)
  }
  for (let i = 0; i < rings.length; i++) {
    const p = rings[i]
    for (let j = 0; j < sides; j++) {
      const theta = (j / sides) * 2 * Math.PI,
        s = Math.sin(theta)
      point(p.r * s, p.y, p.r * Math.cos(theta), p.mid + p.edge * s, p.v, p.shade)
      const a = i * sides + j,
        b = i * sides + ((j + 1) % sides)
      if (i > 0) ix.push(a - sides, b - sides, b, a - sides, b, a)
    }
  }
  const centre = pos.length / 3,
    offset = (rings.length - 1) * sides
  point(0, base.y, 0, base.mid, base.v, 0.72)
  point(0, floor.y, 0, inside.mid, inside.v, 0.17)
  for (let j = 0; j < sides; j++) {
    const k = (j + 1) % sides
    ix.push(centre, k, j, centre + 1, offset + j, offset + k)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(ix)
  g.computeVertexNormals()
  g.computeBoundingBox()
  return g
}

// Build a low-relief panel from lightness, with a solid back and closed
// side walls. This encodes tones, not an estimate of physical distance.
export type Relief = { grid: Float32Array; w: number; h: number; aspect: number }
export function tones(img: HTMLImageElement): Relief {
  const canvas = document.createElement('canvas')
  const aspect = img.width / img.height
  const w = (canvas.width = Math.max(3, Math.round(180 * Math.min(1, aspect))))
  const h = (canvas.height = Math.max(3, Math.round(180 * Math.min(1, 1 / aspect))))
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, w, h)
  const pixels = ctx.getImageData(0, 0, w, h).data
  let grid = new Float32Array(w * h)
  for (let i = 0; i < grid.length; i++) {
    const j = 4 * i
    grid[i] = ((0.2126 * pixels[j] + 0.7152 * pixels[j + 1] + 0.0722 * pixels[j + 2]) * pixels[j + 3]) / 65025
  }
  for (let pass = 0; pass < 2; pass++) {
    const next = grid.slice()
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x
        next[i] = (grid[i] * 4 + grid[i - 1] + grid[i + 1] + grid[i - w] + grid[i + w]) / 8
      }
    grid = next
  }
  return { w, h, aspect, grid }
}
export function relief({ grid, w, h, aspect }: Relief, depth: number, invert: boolean) {
  const pos: number[] = [],
    uv: number[] = [],
    ix: number[] = [],
    colors: number[] = []
  const perimeter: number[] = []
  function point(x: number, y: number, z: number, u: number, v: number, t = 1) {
    pos.push(x, y, z)
    uv.push(u, v)
    colors.push(t, t, t)
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        u = x / (w - 1),
        v = 1 - y / (h - 1)
      const height = invert ? 1 - grid[i] : grid[i]
      point(
        (u - 0.5) * 2 * Math.min(1, aspect),
        (v - 0.5) * 2 * Math.min(1, 1 / aspect),
        0.02 + height * depth,
        u,
        v,
      )
      if (x < w - 1 && y < h - 1) ix.push(i, i + w, i + w + 1, i, i + w + 1, i + 1)
    }
  for (let x = 0; x < w; x++) perimeter.push(x)
  for (let y = 1; y < h; y++) perimeter.push(y * w + w - 1)
  for (let x = w - 2; x >= 0; x--) perimeter.push(w * (h - 1) + x)
  for (let y = h - 2; y >= 1; y--) perimeter.push(y * w)
  const center = w * h
  point(0, 0, -0.025, 0.5, 0.5, 0.58)
  for (let j = 0; j < perimeter.length; j++) {
    const a = perimeter[j],
      b = perimeter[(j + 1) % perimeter.length]
    const c = center + 1 + j,
      d = center + 1 + ((j + 1) % perimeter.length)
    point(pos[3 * a], pos[3 * a + 1], -0.025, uv[2 * a], uv[2 * a + 1], 0.58)
    ix.push(a, b, d, a, d, c, center, c, d)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(ix)
  g.computeVertexNormals()
  g.center()
  return g
}

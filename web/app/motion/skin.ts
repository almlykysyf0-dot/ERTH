import { parents, type Pose, type Pt } from './rig'

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x))
const distance = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y)
type Bone = {
  id: number
  anchor: number
  sx: number
  sy: number
  dx: number
  dy: number
  inverse: number
  point: boolean
  radius: number
  penalty: number
}
type Surface = {
  uv: Float32Array
  xyz: Float32Array
  triangles: Uint32Array
  ids: Uint16Array
  weights: Float32Array
  bones: Bone[]
  coverage?: Uint8Array
  scale: number
  width: number
  height: number
}
const isFinger = (id: number) => id >= 33 && id < 75
const isFeature = (id: number) => id < 11 || (id >= 80 && id <= 86)
const handJoint = (id: number) => (id < 54 ? 15 : 16)

function bonesFor(p: Pose, scale: number) {
  const eyeDistance = distance(p[2], p[5])
  const faceSpan = clamp(Math.max(eyeDistance * 1.75, distance(p[7], p[8])), scale * 0.16, scale * 0.85)
  return p.map((b, id): Bone => {
    const anchor = p[parents[id]] ? parents[id] : id
    const a = p[anchor]
    const dx = b.x - a.x,
      dy = b.y - a.y
    const inverse = 1 / Math.max(0.01, dx * dx + dy * dy)
    const feature = isFeature(id),
      finger = isFinger(id)
    const point = feature || id === 78 || inverse >= 1
    let radius = scale * 0.13
    if (id === 79) radius = faceSpan * 0.49
    if (id === 78 || id === 77 || id === 76) radius = scale * 0.305
    if (id === 75) radius = scale * 0.15
    if (id === 25 || id === 26) radius = scale * 0.186
    if (id === 27 || id === 28) radius = scale * 0.137
    if (id === 13 || id === 14) radius = scale * 0.125
    if (id === 15 || id === 16) radius = scale * 0.103
    if (feature) radius = faceSpan * (id === 80 ? 0.167 : 0.092)
    if (finger) {
      const j = (id - 33) % 21
      const palm = distance(p[handJoint(id)], p[id - j + 9])
      radius = clamp(palm, scale * 0.044, scale * 0.34) * (j === 0 ? 0.4 : j % 4 === 1 ? 0.29 : 0.205)
    }
    // Avoid counting the six coarse proxies twice once fingers are present.
    const confidence = clamp(b.visibility ?? 1, 0, 1)
    let penalty = (1 - confidence) ** 2 * (finger || feature ? 1.6 : 5.5)
    if (id >= 17 && id <= 22 && p.length >= 75) penalty = 1e6
    if (id === 79) penalty -= 0.12
    return { id, anchor, sx: a.x, sy: a.y, dx, dy, inverse, point, radius, penalty }
  })
}

// Four best capsule weights per vertex. Vertices are sampled more densely
// around the observed fingers and face without multiplying the whole mesh.
function bind(x: number, y: number, node: number, mesh: Surface) {
  const { ids, weights, bones } = mesh
  const offset = node * 4
  weights.fill(Infinity, offset, offset + 4)
  for (const b of bones) {
    const x0 = x - b.sx,
      y0 = y - b.sy
    const t = b.point ? 1 : clamp((x0 * b.dx + y0 * b.dy) * b.inverse, 0, 1)
    const dx = x0 - t * b.dx,
      dy = y0 - t * b.dy
    const d2 = dx * dx + dy * dy
    const edge = d2 / (b.radius * b.radius)
    // Keep tiny controls confined to their own patch; measured features
    // take priority at the centre of each patch.
    const bias = isFeature(b.id) ? -2.4 : isFinger(b.id) ? -1.82 : 0
    let value = edge + b.penalty + bias
    if (value >= weights[offset + 3]) continue
    // Do not let an arm pull the chest across a visible gap in the silhouette.
    // Sample after the cheap rejection, leaving near-joint blending unchanged.
    if (mesh.coverage && d2 > (mesh.scale * 0.045) ** 2) {
      const n = Math.min(22, Math.ceil(Math.sqrt(d2) / Math.max(2, mesh.scale * 0.022)))
      let inside = false
      for (let k = 0; k < n; k++) {
        const col = clamp(Math.floor(x - (dx * k) / n), 0, mesh.width - 1)
        const row = clamp(Math.floor(y - (dy * k) / n), 0, mesh.height - 1)
        if (mesh.coverage[row * mesh.width + col] > 70) inside = true
        else if (inside) {
          value += 25
          break
        }
      }
      if (value >= weights[offset + 3]) continue
    }
    let j = offset + 3
    while (j > offset && value < weights[j - 1]) {
      weights[j] = weights[j - 1]
      ids[j] = ids[j - 1]
      j--
    }
    weights[j] = value
    ids[j] = b.id
  }
  const best = weights[offset]
  let sum = 0
  for (let j = offset; j < offset + 4; j++) {
    weights[j] = Math.exp(-2.4 * (weights[j] - best))
    sum += weights[j]
  }
  for (let j = offset; j < offset + 4; j++) weights[j] /= sum
}

function axis(length: number, step: number, p: Pose, axis: 'x' | 'y', fine: boolean) {
  const points = [0, length]
  for (let i = step; i < length; i += step) points.push(i)
  if (fine) {
    for (let i = 0; i < p.length; i++) {
      if (!(isFinger(i) || isFeature(i)) || (p[i].visibility ?? 1) < 0.45) continue
      for (const d of [-step * 0.25, 0, step * 0.25]) {
        const x = p[i][axis] + d
        if (x > 0 && x < length) points.push(x)
      }
    }
  }
  points.sort((a, b) => a - b)
  const unique = [0]
  for (const x of points) {
    if (x - unique[unique.length - 1] > step * 0.16 && length - x > step * 0.16) unique.push(x)
  }
  unique.push(length)
  return unique
}

export function bindSkin(
  width: number,
  height: number,
  rest: Pose,
  fine = true,
  coverage?: Uint8Array,
): Surface {
  if (!width || !height || rest.length < 33) throw Error('pose')
  const size = Math.max(width, height)
  const scale = clamp(
    Math.max(distance(rest[11], rest[12]), rest[78] ? distance(rest[75], rest[78]) : 0),
    size * 0.08,
    size * 1.4,
  )
  const step = size / (fine ? 94 : 38)
  const xs = axis(width, step, rest, 'x', fine),
    ys = axis(height, step, rest, 'y', fine)
  const count = xs.length * ys.length
  const mesh: Surface = {
    width,
    height,
    scale,
    coverage,
    bones: bonesFor(rest, scale),
    uv: new Float32Array(2 * count),
    xyz: new Float32Array(3 * count),
    triangles: new Uint32Array((xs.length - 1) * (ys.length - 1) * 6),
    ids: new Uint16Array(count * 4),
    weights: new Float32Array(4 * count),
  }
  let cursor = 0
  for (let row = 0; row < ys.length; row++)
    for (let col = 0; col < xs.length; col++) {
      const i = row * xs.length + col
      mesh.uv[i * 2] = xs[col]
      mesh.uv[2 * i + 1] = ys[row]
      bind(xs[col], ys[row], i, mesh)
      if (!row || !col) continue
      const j = i - xs.length
      mesh.triangles.set([j - 1, j, i, i, i - 1, j - 1], cursor)
      cursor += 6
    }
  return mesh
}

function paintWeight(m: Surface, x: number, y: number, radius: number, index: number, strength: number) {
  if (!m.bones[index] || radius <= 0 || !Number.isFinite(strength)) return
  const { weights: w, ids, uv } = m
  for (let i = 0; i < uv.length; i += 2) {
    const d = Math.hypot(uv[i] - x, uv[i + 1] - y) / radius
    if (d >= 1) continue
    const k = i * 2
    if (strength <= 0) {
      bind(uv[i], uv[i + 1], i / 2, m)
      continue
    }
    const alpha = clamp(strength * (1 - d * d) ** 2, 0, 1)
    let pos = k
    for (let j = k; j < k + 4; j++) {
      if (ids[j] === index) {
        pos = j
        break
      }
      if (w[j] < w[pos]) pos = j
    }
    ids[pos] = index
    for (let j = k; j < k + 4; j++) w[j] = w[j] * (1 - alpha) + (j === pos ? alpha : 0)
  }
}

// Each bone induces a local frame on the texture. The parallel direction
// follows both endpoints, while the perpendicular direction retains width.
// Hand scale uses the depth change of its wrist, not global model depth.
function palette(m: Surface, rest: Pose, pose: Pose) {
  const matrices = new Float64Array(m.bones.length * 9)
  const zoom = (dz: number) => clamp(1 / (1 + clamp(dz / (m.scale * 2.55), -0.5, 1)), 0.55, 1.85)
  for (const b of m.bones) {
    const id = b.id,
      j = 9 * id
    const a = pose[b.anchor] ?? rest[b.anchor],
      t = pose[id] ?? rest[id]
    const anchor = isFinger(id) ? handJoint(id) : isFeature(id) ? 79 : id
    const pivot = pose[anchor] ?? t
    const k = zoom(pivot.z - (rest[anchor]?.z ?? rest[id].z))
    let xx = k,
      xy = 0,
      yx = 0,
      yy = k
    const dx = t.x - a.x,
      dy = t.y - a.y
    let sx = b.sx,
      sy = b.sy
    if (b.point) {
      sx = rest[id].x
      sy = rest[id].y
      if (isFeature(id) && rest[79] && pose[79]) {
        const before = Math.atan2(rest[2].y - rest[5].y, rest[2].x - rest[5].x)
        const after = Math.atan2(pose[2].y - pose[5].y, pose[2].x - pose[5].x)
        const angle = after - before
        xx = yy = Math.cos(angle) * k
        yx = Math.sin(angle) * k
        xy = -yx
      }
    } else {
      const length = Math.hypot(dx, dy)
      const nx = length > 0.1 ? dx / length : b.dx * Math.sqrt(b.inverse)
      const ny = length > 0.1 ? dy / length : b.dy * Math.sqrt(b.inverse)
      const parallel = clamp(length * Math.sqrt(b.inverse), 0.14, 3) * (isFinger(id) ? k : 1)
      const r = Math.sqrt(b.inverse),
        ux = b.dx * r,
        uy = b.dy * r
      xx = nx * parallel * ux + ny * k * uy
      xy = nx * parallel * uy - ny * k * ux
      yx = ny * parallel * ux - nx * k * uy
      yy = ny * parallel * uy + nx * k * ux
    }
    const root = b.point ? t : a
    const shift = isFinger(id) || isFeature(id) ? k - 1 : 0
    matrices[j] = xx
    matrices[j + 1] = xy
    matrices[j + 2] = root.x + (root.x - pivot.x) * shift - xx * sx - xy * sy
    matrices[j + 3] = yx
    matrices[j + 4] = yy
    matrices[j + 5] = root.y + (root.y - pivot.y) * shift - yx * sx - yy * sy
    matrices[j + 6] = b.point ? 0 : (t.z - a.z) * b.dx * b.inverse
    matrices[j + 7] = b.point ? 0 : (t.z - a.z) * b.dy * b.inverse
    matrices[j + 8] = root.z - matrices[j + 6] * sx - matrices[j + 7] * sy
  }
  return matrices
}

export function deform(m: Surface, rest: Pose, pose: Pose) {
  const matrix = palette(m, rest, pose)
  const { uv, weights, ids, xyz } = m
  for (let i = 0; i < uv.length / 2; i++) {
    const x = uv[2 * i],
      y = uv[2 * i + 1]
    let a = 0,
      b = 0,
      c = 0
    for (let j = i * 4; j < i * 4 + 4; j++) {
      const t = 9 * ids[j],
        w = weights[j]
      a += (matrix[t] * x + matrix[t + 1] * y + matrix[t + 2]) * w
      b += (matrix[t + 3] * x + matrix[t + 4] * y + matrix[t + 5]) * w
      c += (matrix[t + 6] * x + matrix[t + 7] * y + matrix[t + 8]) * w
    }
    xyz[i * 3] = a
    xyz[i * 3 + 1] = b
    xyz[i * 3 + 2] = c
  }
  return xyz
}

function renderer(gl: WebGL2RenderingContext, source: HTMLCanvasElement, m: Surface, margin: number) {
  const vert = gl.createShader(gl.VERTEX_SHADER)!,
    frag = gl.createShader(gl.FRAGMENT_SHADER)!
  gl.shaderSource(
    vert,
    `#version 300 es
  layout(location=0) in vec3 position;
  layout(location=1) in vec2 uv;
  uniform vec2 imageSize;
  uniform float border;
  out vec2 imageUV;
  void main(){
    imageUV=uv/imageSize;
    vec2 q=(position.xy+border)/(imageSize+2.0*border);
    gl_Position=vec4(q.x*2.0-1.0,1.0-q.y*2.0,clamp(position.z/(max(imageSize.x,imageSize.y)*4.0),-.99,.99),1.);
  }`,
  )
  gl.shaderSource(
    frag,
    `#version 300 es
  precision highp float;
  uniform sampler2D photo;
  uniform vec2 imageSize;
  in vec2 imageUV;
  out vec4 color;
  void main(){
    color=texture(photo,imageUV);
    vec2 dx=dFdx(imageUV*imageSize);
    vec2 dy=dFdy(imageUV*imageSize);
    float determinant=abs(dx.x*dy.y-dy.x*dx.y);
    // Drop the slender triangles bridging detached limbs.
    if(color.a<.008||determinant<.155*max(length(dx),length(dy)))discard;
  }`,
  )
  const program = gl.createProgram()!
  for (const shader of [vert, frag]) {
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  for (const shader of [vert, frag]) gl.deleteShader(shader)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program) ?? 'webgl')
  gl.useProgram(program)
  const coord = gl.createBuffer(),
    position = gl.createBuffer(),
    indices = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, coord)
  gl.bufferData(gl.ARRAY_BUFFER, m.uv, gl.STATIC_DRAW)
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0)
  gl.enableVertexAttribArray(1)
  gl.bindBuffer(gl.ARRAY_BUFFER, position)
  gl.bufferData(gl.ARRAY_BUFFER, m.xyz.byteLength, gl.DYNAMIC_DRAW)
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0)
  gl.enableVertexAttribArray(0)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.triangles, gl.STATIC_DRAW)
  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.uniform2f(gl.getUniformLocation(program, 'imageSize'), m.width, m.height)
  gl.uniform1f(gl.getUniformLocation(program, 'border'), margin)
  gl.enable(gl.DEPTH_TEST)
  gl.depthFunc(gl.LEQUAL)
  gl.clearColor(0, 0, 0, 0)
  if (gl.getError() !== gl.NO_ERROR) throw Error('texture')
  return {
    draw() {
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, m.xyz)
      gl.drawElements(gl.TRIANGLES, m.triangles.length, gl.UNSIGNED_INT, 0)
    },
    dispose() {
      gl.deleteTexture(texture)
      for (const b of [coord, position, indices]) gl.deleteBuffer(b)
      gl.deleteProgram(program)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}

// Devices without WebGL still get the articulated texture, with a coarser
// triangulation and painter's ordering in place of a depth buffer.
function software(ctx: CanvasRenderingContext2D, source: HTMLCanvasElement, m: Surface) {
  const { xyz, uv, triangles } = m
  const order = Array.from({ length: triangles.length / 3 }, (_, i) => 3 * i)
  const z = (j: number) =>
    xyz[3 * triangles[j] + 2] + xyz[3 * triangles[j + 1] + 2] + xyz[3 * triangles[j + 2] + 2]
  order.sort((a, b) => z(b) - z(a))
  for (const j of order) {
    const i = triangles[j],
      u = triangles[j + 1],
      v = triangles[j + 2]
    const x = xyz[3 * i],
      y = xyz[3 * i + 1],
      x1 = xyz[3 * u],
      y1 = xyz[3 * u + 1],
      x2 = xyz[3 * v],
      y2 = xyz[3 * v + 1]
    const sx = uv[2 * i],
      sy = uv[2 * i + 1]
    const ax = uv[2 * u] - sx,
      ay = uv[2 * u + 1] - sy,
      bx = uv[2 * v] - sx,
      by = uv[2 * v + 1] - sy
    const det = ax * by - ay * bx
    if (Math.abs(det) < 1e-6) continue
    const a = ((x1 - x) * by - (x2 - x) * ay) / det,
      b = ((y1 - y) * by - (y2 - y) * ay) / det
    const c = ((x2 - x) * ax - (x1 - x) * bx) / det,
      d = ((y2 - y) * ax - (y1 - y) * bx) / det
    if (Math.max(a * a + c * c, b * b + d * d) > 42) continue
    const mx = (x + x1 + x2) / 3,
      my = (y + y1 + y2) / 3
    const outside = (x: number, middle: number) => x + clamp((x - middle) * 0.25, -0.75, 0.75)
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(outside(x, mx), outside(y, my))
    ctx.lineTo(outside(x1, mx), outside(y1, my))
    ctx.lineTo(outside(x2, mx), outside(y2, my))
    ctx.closePath()
    ctx.clip()
    ctx.transform(a, b, c, d, x - a * sx - c * sy, y - b * sx - d * sy)
    const x0 = sx + Math.min(0, ax, bx) - 2,
      y0 = sy + Math.min(0, ay, by) - 2
    const w = Math.max(0, ax, bx) - Math.min(0, ax, bx) + 4,
      h = Math.max(0, ay, by) - Math.min(0, ay, by) + 4
    ctx.drawImage(source, x0, y0, w, h, x0, y0, w, h)
    ctx.restore()
  }
}

export function createSkin(source: HTMLCanvasElement, rest: Pose) {
  const { width, height } = source
  const canvas = document.createElement('canvas')
  const margin = Math.round(0.09 * Math.max(width, height))
  const w = width + 2 * margin,
    h = height + 2 * margin
  const ratio = Math.min(1, 4608 / Math.max(w, h))
  canvas.width = Math.round(w * ratio)
  canvas.height = Math.round(h * ratio)
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    depth: true,
  })
  const rgba = source.getContext('2d')!.getImageData(0, 0, width, height).data
  const coverage = new Uint8Array(width * height)
  for (let k = 0; k < coverage.length; k++) coverage[k] = rgba[4 * k + 3]
  let mesh = bindSkin(width, height, rest, !!gl, coverage)
  let gpu: ReturnType<typeof renderer> | undefined
  if (gl) {
    try {
      gpu = renderer(gl, source, mesh, margin)
    } catch (error) {
      console.warn('Skin rendering will use Canvas 2D', error)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
      mesh = bindSkin(width, height, rest, false, coverage)
    }
  }
  return {
    get hardware() {
      return !!gpu && !gl?.isContextLost()
    },
    draw(ctx: CanvasRenderingContext2D, pose: Pose) {
      if (rest.every((a, i) => !pose[i] || (a.x === pose[i].x && a.y === pose[i].y && a.z === pose[i].z))) {
        ctx.drawImage(source, 0, 0)
        return
      }
      deform(mesh, rest, pose)
      if (!gpu || gl?.isContextLost()) {
        software(ctx, source, mesh)
        return
      }
      gpu.draw()
      ctx.drawImage(canvas, -margin, -margin, w, h)
    },
    paint(x: number, y: number, radius: number, index: number, strength: number) {
      paintWeight(mesh, x, y, radius, index, strength)
    },
    dispose() {
      gpu?.dispose()
      gpu = undefined
      canvas.width = canvas.height = 1
    },
  }
}

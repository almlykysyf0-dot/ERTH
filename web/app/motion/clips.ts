import { hand, parents, rotate, type Pose, type Pt } from './rig'

export type Key = { time: number; pose: Pose }
export type Part = 'all' | 'upper' | 'lower' | 'hands' | 'face'
const clamp = (a: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, a))
const plus = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
const times = (a: Pt, n: number): Pt => ({ x: a.x * n, y: a.y * n, z: a.z * n })
const minus = (a: Pt, b: Pt) => plus(a, times(b, -1))
const length = (a: Pt) => Math.hypot(a.x, a.y, a.z)
const dist = (a: Pt, b: Pt) => length(minus(a, b))
const lerp = (a: Pt, b: Pt, t: number) => plus(a, times(minus(b, a), t))
const mid = (a: Pt, b: Pt) => lerp(a, b, 0.5)
const clone = (a: Pose): Pose => a.map((p) => ({ ...p }))
const root = (a: Pose) => a[78] ?? mid(a[23], a[24])
const neck = (a: Pose) => a[75] ?? mid(a[11], a[12])
const unit = (a: Pose) => Math.max(1, dist(a[11], a[12]), dist(root(a), neck(a)))
const confidence = (p: Pt) => p.visibility ?? 1
const angle = (a: Pt, b: Pt) => Math.atan2(b.y - a.y, b.x - a.x)
const turn = (p: Pt, r: number): Pt => ({
  x: p.x * Math.cos(r) - p.y * Math.sin(r),
  y: p.y * Math.cos(r) + p.x * Math.sin(r),
  z: p.z,
})
const orient = (v: Pt, n: number, fallback: Pt) => (length(v) > 1e-6 ? times(v, n / length(v)) : fallback)
const isHand = (i: number) => (i >= 17 && i <= 22) || (i >= 33 && i <= 74)
const isFace = (i: number) => i <= 10 || (i >= 79 && i <= 86)
const isLower = (i: number) => (i >= 23 && i <= 32) || i === 78
const order = [
  78,
  77,
  76,
  75,
  79,
  80,
  87,
  88,
  2,
  5,
  0,
  1,
  3,
  4,
  6,
  7,
  8,
  9,
  10,
  ...Array.from({ length: 64 }, (_, i) => i + 11),
  81,
  82,
  83,
  84,
  85,
  86,
]
const belongs = (i: number, part: Part) =>
  part === 'all' ||
  (part === 'upper' && !isLower(i)) ||
  (part === 'hands' && isHand(i)) ||
  (part === 'lower' && isLower(i)) ||
  (part === 'face' && isFace(i))
const valid = (p: Pt | undefined): p is Pt =>
  !!p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)
const safeParent = (pose: Pose, i: number) => (pose[parents[i]] ? parents[i] : -1)

// Solve segment lengths from the parent out. This is needed even with a
// monotone curve: midpoint interpolation of two bent poses shortens limbs.
function lengths(p: Pose, a: Pose, b: Pose, t: number) {
  const raw = clone(p)
  for (const i of order) {
    if (!p[i]) continue
    const j = safeParent(p, i)
    if (j < 0) continue
    const target = dist(a[i], a[j]) * (1 - t) + dist(b[i], b[j]) * t
    let vector = minus(raw[i], raw[j])
    const initial = minus(a[i], a[j]),
      final = minus(b[i], b[j])
    // Opposing 2D limb directions collapse to a zero vector at the middle
    // of a linear blend. Use the shorter angular arc for large swings.
    const product = Math.hypot(initial.x, initial.y) * Math.hypot(final.x, final.y)
    if (product > 1e-6 && initial.x * final.x + initial.y * final.y < -0.8 * product) {
      const delta = angle(a[j], a[i]) - angle(b[j], b[i])
      const arc = turn(initial, -t * Math.atan2(Math.sin(delta), Math.cos(delta)))
      vector = { ...arc, z: vector.z }
    }
    const base = t < 0.5 ? a : b
    const solved = orient(vector, target, minus(base[i], base[j]))
    Object.assign(p[i], plus(p[j], solved))
  }
  return p
}
function sorted(keys: Key[]) {
  const list = keys
    .filter((k) => Number.isFinite(k.time) && k.time >= 0 && k.pose.length && k.pose.every(valid))
    .sort((a, b) => a.time - b.time)
  return list.filter((k, i) => !list[i + 1] || k.time !== list[i + 1].time)
}

export function sample(keys: Key[], time: number, smooth = true): Pose {
  if (!keys.length) return []
  if (!Number.isFinite(time) || time <= keys[0].time) return clone(keys[0].pose)
  let l = 0,
    r = keys.length - 1
  if (time >= keys[r].time) return clone(keys[r].pose)
  while (l + 1 < r) {
    const m = (l + r) >> 1
    if (keys[m].time <= time) l = m
    else r = m
  }
  const a = keys[l],
    b = keys[r],
    prev = keys[l - 1],
    next = keys[r + 1]
  if (a.pose.length !== b.pose.length || time === a.time) return clone(a.pose)
  const dt = b.time - a.time,
    t = clamp((time - a.time) / Math.max(1e-7, dt))
  const tangent = (x: number, y: number) => (x * y <= 0 ? 0 : (2 * x * y) / (x + y))
  const result = a.pose.map((p, i) => {
    const q = b.pose[i]
    function axis(c: 'x' | 'y' | 'z') {
      const d = q[c] - p[c]
      if (!smooth || d === 0) return p[c] + d * t
      const from = prev?.pose[i]
        ? tangent(d, ((p[c] - prev.pose[i][c]) * dt) / Math.max(1e-7, a.time - prev.time))
        : 0
      const to = next?.pose[i]
        ? tangent(d, ((next.pose[i][c] - q[c]) * dt) / Math.max(1e-7, next.time - b.time))
        : 0
      return p[c] + d * t * t * (3 - 2 * t) + from * t * (1 - t) ** 2 - to * t * t * (1 - t)
    }
    return { ...p, x: axis('x'), y: axis('y'), z: axis('z') }
  })
  return lengths(result, a.pose, b.pose, t)
}

// Preserve the source person's lengths, anchored at the pelvis. With an
// origin we can also transfer locomotion relative to frame one of a video.
export function retarget(rest: Pose, reference: Pose, part: Part = 'all', amount = 1, origin?: Pose): Pose {
  if (
    rest.length < 33 ||
    reference.length < 33 ||
    !reference.every(valid) ||
    !Number.isFinite(amount) ||
    amount <= 0
  )
    return clone(rest)
  const result = clone(rest),
    weight = clamp(amount)
  const movement =
    origin && origin.length >= 33 && part === 'all'
      ? times(minus(root(reference), root(origin)), (unit(rest) / unit(origin)) * weight)
      : { x: 0, y: 0, z: 0 }
  const rotations = new Float64Array(rest.length)
  for (const i of order) {
    if (!result[i]) continue
    const j = safeParent(result, i)
    if (j < 0) {
      if (i === 78 || i === 23 || i === 24) Object.assign(result[i], plus(rest[i], movement))
      continue
    }
    const original = minus(rest[i], rest[j])
    const parentMotion = turn(original, rotations[j])
    const target = reference[i],
      anchor = reference[j]
    let solved = parentMotion
    if (valid(target) && valid(anchor) && belongs(i, part)) {
      const trust = clamp((Math.min(confidence(target), confidence(anchor)) - 0.17) / 0.4)
      // Unreliable landmarks follow their parent instead of stretching towards
      // a cropped, hidden wrist or an estimated finger.
      const wanted = orient(minus(target, anchor), length(original), parentMotion)
      solved = orient(lerp(parentMotion, wanted, weight * trust), length(original), parentMotion)
      result[i].visibility = confidence(target)
    }
    Object.assign(result[i], plus(result[j], solved))
    rotations[i] =
      length(original) < 1e-5 ? rotations[j] : angle(result[j], result[i]) - angle(rest[j], rest[i])
  }
  return result
}

// Stabilise only planted ankles. Re-solve the knee in the bend plane and
// move heel and toes with the ankle rather than pinning a stretched shin.
function contact(p: Pose, s: number, point: Pt) {
  const hip = p[23 + s],
    knee = p[25 + s],
    foot = p[27 + s]
  const a = dist(hip, knee),
    b = dist(knee, foot),
    d = dist(hip, point)
  if (d < 1e-4 || d >= a + b || d <= Math.abs(a - b)) return
  const line = times(minus(point, hip), 1 / d)
  const along = (a * a - b * b + d * d) / (2 * d)
  const old = minus(knee, hip)
  const bend = minus(old, times(line, old.x * line.x + old.y * line.y + old.z * line.z))
  if (length(bend) < 1e-5) return
  const v = plus(
    times(line, along),
    times(bend, Math.sqrt(Math.max(0, a * a - along * along)) / length(bend)),
  )
  Object.assign(knee, plus(hip, v))
  const shift = minus(point, foot)
  for (const i of [27 + s, 29 + s, 31 + s]) Object.assign(p[i], plus(p[i], shift))
}
export function stabilize(keys: Key[]): Key[] {
  const frames = sorted(keys)
  if (frames.length < 3) return frames.map((k) => ({ ...k, pose: clone(k.pose) }))
  const stand: (Pt | null)[] = [null, null]
  const fixed: Key[] = []
  for (let f = 0; f < frames.length; f++) {
    const { pose: p, time } = frames[f]
    const last = frames[f - 1],
      next = frames[f + 1]
    if (
      !last ||
      !next ||
      p.length < 33 ||
      last.pose.length !== p.length ||
      next.pose.length !== p.length ||
      next.time - last.time > 1
    ) {
      fixed.push({ time, pose: clone(p) })
      stand.fill(null)
      continue
    }
    const ratio = (time - last.time) / (next.time - last.time)
    const size = unit(p)
    const filtered = p.map((pt, i) => {
      const middle = lerp(last.pose[i], next.pose[i], ratio)
      const drift = dist(pt, middle) / size
      const uncertainty = clamp((0.56 - confidence(pt)) / 0.43)
      const spike = clamp((drift - 0.12) / 0.27)
      const rate = 0.15 + 0.35 * Math.exp(-drift * 28)
      return { ...pt, ...lerp(pt, middle, Math.max(uncertainty, spike, rate)) }
    })
    // A corrupted middle frame can carry an equally corrupted bone length.
    // Use the median of the neighbouring lengths before restoring the joints.
    const raw = clone(filtered)
    for (const i of order) {
      if (!filtered[i]) continue
      const j = safeParent(filtered, i)
      if (j < 0) continue
      const sizes = [p, last.pose, next.pose].map((frame) => dist(frame[i], frame[j])).sort((a, b) => a - b)
      const solved = orient(minus(raw[i], raw[j]), sizes[1], minus(last.pose[i], last.pose[j]))
      Object.assign(filtered[i], plus(filtered[j], solved))
    }
    for (let s = 0; s < 2; s++) {
      const k = 27 + s
      const planted =
        confidence(p[k]) > 0.42 &&
        dist(last.pose[k], next.pose[k]) / size < 0.033 &&
        dist(p[k], last.pose[k]) / size < 0.026
      if (!planted || (stand[s] && dist(stand[s]!, p[k]) > 0.05 * size)) stand[s] = null
      if (planted) {
        const anchor = stand[s] ?? last.pose[k]
        stand[s] = anchor
        contact(filtered, s, anchor)
      }
    }
    fixed.push({ time, pose: filtered })
  }
  return fixed
}

function descendants(p: Pose, i: number) {
  const visited = new Set([i])
  for (const k of order) if (p[k] && visited.has(parents[k])) visited.add(k)
  return Array.from(visited)
}
function rotateSubtree(p: Pose, i: number, r: number) {
  if (!p[i]) return
  for (const j of descendants(p, i)) if (j !== i) Object.assign(p[j], plus(p[i], turn(minus(p[j], p[i]), r)))
}
function aim(p: Pose, a: number, b: number, direction: number, amount: number) {
  const r = direction - angle(p[a], p[b])
  const rotation = Math.atan2(Math.sin(r), Math.cos(r)) * amount
  for (const i of descendants(p, b)) Object.assign(p[i], plus(p[a], turn(minus(p[i], p[a]), rotation)))
}
const tau = 2 * Math.PI
const duration: Record<string, number> = {
  wave: 2.4,
  walk: 2.6,
  run: 1.6,
  dance: 3,
  jump: 1.45,
  bow: 2,
  reach: 2,
  squat: 2.4,
  open: 1.5,
  fist: 1.5,
  turn: 2.4,
  nod: 1.7,
  smile: 1.8,
  raise: 2.2,
}
export function preset(rest: Pose, id: string): Key[] {
  const [kind, side] = id.split('-')
  if (rest.length < 33 || !Object.hasOwn(duration, kind)) return []
  const span = duration[kind]
  const n = kind === 'dance' ? 48 : 32
  const size = unit(rest)
  const orientation = Math.sign(rest[11].x - rest[12].x) || 1
  const keys: Key[] = []
  for (let i = 0; i <= n; i++) {
    const t = i / n
    let pose = clone(rest)
    const envelope = clamp(Math.min(t, 1 - t) * 5)
    const ease = envelope ** 2 * (3 - 2 * envelope)
    const phase = tau * t * 2
    const dy = (offset: number, x = 0) => {
      for (const pt of pose) {
        pt.y += size * offset
        pt.x += size * x
      }
    }
    if (kind === 'open' || kind === 'fist') {
      const target = hand(pose, side === 'left' ? 'left' : 'right', kind === 'open' ? -1 : 1)
      pose = sample(
        [
          { time: 0, pose },
          { time: 1, pose: target },
        ],
        ease,
        false,
      )
    } else if (kind === 'turn') {
      pose = rotate(pose, 78, 'y', (side === 'left' ? -1 : 1) * ease * 32)
    } else if (kind === 'nod') {
      pose = rotate(pose, 75, 'x', Math.sin(phase) * ease * 19)
    } else if (kind === 'smile') {
      const a = rest[9],
        b = rest[10]
      const width = dist(a, b)
      const lift = turn(
        { x: 0, y: -0.16 * width * ease, z: 0 },
        Math.atan2((a.y - b.y) * orientation, (a.x - b.x) * orientation),
      )
      for (const s of [0, 1]) {
        const corner = rest[9 + s]
        Object.assign(pose[9 + s], plus(plus(corner, lift), times(minus(corner, mid(a, b)), 0.19 * ease)))
        if (pose[81 + s]) Object.assign(pose[81 + s], plus(pose[81 + s], times(lift, 0.28)))
      }
    } else if (kind === 'raise') {
      const s = side === 'left' ? 0 : 1
      const sign = orientation * (1 - 2 * s)
      aim(pose, 11 + s, 13 + s, -Math.PI / 2 + sign * 0.69, ease)
      aim(pose, 13 + s, 15 + s, -Math.PI / 2 + sign * 0.12, ease)
    } else if (kind === 'wave' || kind === 'reach') {
      const s = side === 'left' ? 0 : 1
      const sign = orientation * (1 - s * 2)
      aim(pose, 11 + s, 13 + s, Math.PI / 2 - sign * (kind === 'reach' ? 1.56 : 1.14), ease)
      aim(
        pose,
        13 + s,
        15 + s,
        -Math.PI / 2 + sign * (kind === 'reach' ? 1.34 : 0.39 * Math.sin(phase * 1.5)),
        ease,
      )
      if (kind === 'wave') rotateSubtree(pose, 15 + s, ease * 0.22 * Math.sin(phase * 1.5 - 0.35))
    } else if (kind === 'walk' || kind === 'run') {
      const speed = kind === 'walk' ? 1 : 1.48
      dy(-Math.abs(Math.sin(phase)) * 0.05 * ease * speed)
      for (let s = 0; s < 2; s++) {
        const ph = phase + Math.PI * s
        const step = Math.sin(ph) * speed
        aim(pose, 23 + s, 25 + s, Math.PI / 2 - 0.42 * step, ease)
        aim(pose, 25 + s, 27 + s, Math.PI / 2 - 0.3 * step + 0.67 * speed * Math.max(0, Math.cos(ph)), ease)
        rotateSubtree(pose, 27 + s, Math.sin(ph - 0.7) * 0.15 * ease)
        aim(pose, 11 + s, 13 + s, Math.PI / 2 + 0.4 * step, ease)
        aim(pose, 13 + s, 15 + s, Math.PI / 2 + 0.42 * step - (kind === 'run' ? 1.16 : 0.3), ease)
      }
    } else if (kind === 'dance') {
      dy(-ease * 0.08 * Math.abs(Math.sin(phase)), ease * 0.13 * Math.sin(phase))
      rotateSubtree(pose, 77, ease * 0.27 * Math.sin(phase + 0.32))
      rotateSubtree(pose, 75, -0.24 * ease * Math.sin(phase))
      for (let s = 0; s < 2; s++) {
        const sign = orientation * (1 - 2 * s)
        aim(pose, 11 + s, 13 + s, Math.PI / 2 - sign * (1.44 + 0.77 * Math.sin(phase + Math.PI * s)), ease)
        aim(pose, 13 + s, 15 + s, -Math.PI / 2 + sign * (0.71 + 0.7 * Math.sin(phase * 2)), ease)
        contact(pose, s, rest[27 + s])
      }
    } else if (kind === 'bow') {
      rotateSubtree(pose, 77, -0.62 * Math.sin(Math.PI * t) ** 2)
      rotateSubtree(pose, 75, -0.34 * Math.sin(Math.PI * t) ** 2)
    } else {
      const lift = kind === 'jump' ? Math.max(0, 1 - ((t - 0.5) / 0.24) ** 2) : 0
      const crouch =
        kind === 'squat'
          ? Math.sin(Math.PI * t) ** 2
          : Math.exp(-((Math.abs(0.5 - t) - 0.31) ** 2) / 0.004) * ease
      dy(0.29 * crouch - 0.54 * lift)
      rotateSubtree(pose, 77, -0.3 * crouch)
      for (let s = 0; s < 2; s++) {
        const sign = orientation * (1 - 2 * s)
        aim(pose, 11 + s, 13 + s, Math.PI / 2 - sign * (0.72 + lift * 1.72), ease)
        aim(pose, 13 + s, 15 + s, -Math.PI / 2 + sign * (0.91 - 0.49 * lift), ease)
        if (crouch > 0.001 && lift < 0.012) {
          const knee = pose[25 + s]
          knee.z -= 0.25 * crouch * size
          lengths(pose, rest, rest, 0)
          contact(pose, s, rest[27 + s])
        }
      }
    }
    keys.push({ time: span * t, pose: i === 0 || i === n ? clone(rest) : pose })
  }
  return keys
}
const words: [string, RegExp][] = [
  ['wave', /لوح|تلويح|يلوح|ودع|تحي[هة]|\bwav(?:e|es|ing)\b|\bhello\b/],
  ['walk', /امش|مشي|يمش|خطو|\bwalk(?:ing|s)?\b/],
  ['run', /اركض|ركض|جري|اجري?|يركض|\brun(?:ning|s)?\b/],
  ['dance', /رقص|\bdanc(?:e|es|ing)\b/],
  ['jump', /قفز|نط|\bjump(?:ing|s)?\b/],
  ['bow', /انحن|انحناء|انحن[يى]|\bbow(?:ing|s)?\b/],
  ['reach', /مد ي|يمد|\b(?:reach|extend)\w*\b/],
  ['raise', /ارفع|رفع اليد|\brais(?:e|es|ing)\b/],
  ['open', /افتح(?: ي| اص| كف)|فرد الاصابع|\bopen\b.{0,16}?\b(?:hand|fingers)\b/],
  ['fist', /اقبض|قبض[هة]|اغلق (?:يد|كف)|\bfist\b/],
  ['turn', /استدر|التفت|دوران|يلتف|\bturn(?:ing|s)?\b/],
  ['nod', /هز (?:ال)?راس|اومئ|\bnod(?:ding|s)?\b/],
  ['smile', /ابتسم|ابتسام|\bsmil(?:e|es|ing)\b/],
  ['squat', /اجلس|جلوس|قرفص|انزل|\b(?:sit|sitting|squat|crouch)\w*\b/],
]
export function parseMotion(text: string): string[] {
  const line = text
    .slice(0, 500)
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\u064b-\u065f\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
  const commands: { id: string; pos: number }[] = []
  for (const [id, pattern] of words) {
    for (const match of line.matchAll(new RegExp(pattern, 'g'))) commands.push({ id, pos: match.index! })
  }
  commands.sort((a, b) => a.pos - b.pos)
  return commands.slice(0, 12).map(({ id, pos }, i) => {
    const left = /يسار|يسري|يسرى|\bleft\b/.test(line.slice(pos, commands[i + 1]?.pos ?? line.length))
    return left && ['wave', 'reach', 'open', 'fist', 'turn', 'raise'].includes(id) ? id + '-left' : id
  })
}
export function sequence(rest: Pose, ids: string[]): Key[] {
  const all: Key[] = []
  for (const id of ids.slice(0, 12)) {
    const start = all.at(-1)?.time ?? 0
    const keys = preset(rest, id)
    for (const key of keys.slice(all.length ? 1 : 0)) all.push({ ...key, time: start + key.time })
  }
  return all
}

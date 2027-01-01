import { Quaternion, Vector3 } from 'three'

export type Pt = { x: number; y: number; z: number; visibility?: number }
export type Pose = Pt[]
type Detection = { body: Pose; left?: Pose; right?: Pose; face?: Pose }

const vector = (p: Pt) => new Vector3(p.x, p.y, p.z)
const difference = (tip: Pt, base: Pt) => vector(tip).sub(vector(base))
const point = (v: Vector3, p: Pt): Pt => ({ ...p, x: v.x, y: v.y, z: v.z })
const conf = (p: Pt) => p.visibility ?? 1
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const inferred = (v: Vector3, confidence = 0.2): Pt => ({ x: v.x, y: v.y, z: v.z, visibility: confidence })
const between = (a: Pt, b: Pt, t = 0.5) => inferred(vector(a).lerp(vector(b), t), Math.min(conf(a), conf(b)))

// First 33 entries preserve PoseLandmarker ordering; each hand keeps all 21
// native landmarks. The remaining controls are derived from joints or face mesh.
function handParents(start: number, wrist: number) {
  return Array.from({ length: 21 }, (_, i) => (!i ? wrist : i % 4 === 1 ? start : start + i - 1))
}
export const parents: number[] = [
  79,
  2,
  79,
  2,
  5,
  79,
  5,
  79,
  79,
  79,
  79,
  87,
  88,
  11,
  12,
  13,
  14,
  15,
  16,
  15,
  16,
  15,
  16,
  78,
  78,
  23,
  24,
  25,
  26,
  27,
  28,
  27,
  28,
  ...handParents(33, 15),
  ...handParents(54, 16),
  76,
  77,
  78,
  -1,
  75,
  79,
  79,
  79,
  2,
  5,
  79,
  80,
  76,
  76,
]
const children = parents.map((_, i) => parents.flatMap((p, j) => (p === i ? [j] : [])))
const bodyLabels = [
  ['الأنف', 'Nose'],
  ['داخل العين', 'Inner eye'],
  ['العين', 'Eye'],
  ['طرف العين', 'Outer eye'],
  ['الأذن', 'Ear'],
  ['طرف الفم', 'Mouth corner'],
  ['الكتف', 'Shoulder'],
  ['المرفق', 'Elbow'],
  ['الرسغ', 'Wrist'],
  ['طرف الخنصر', 'Pinky tip'],
  ['طرف السبابة', 'Index tip'],
  ['طرف الإبهام', 'Thumb tip'],
  ['الورك', 'Hip'],
  ['الركبة', 'Knee'],
  ['الكاحل', 'Ankle'],
  ['الكعب', 'Heel'],
  ['مقدمة القدم', 'Toes'],
]
const extras = [
  ['الرقبة', 'Neck'],
  ['الصدر', 'Chest'],
  ['الخصر', 'Waist'],
  ['الحوض', 'Pelvis'],
  ['الرأس', 'Head'],
  ['الفك', 'Jaw'],
  ['الحاجب الأيسر', 'Left brow'],
  ['الحاجب الأيمن', 'Right brow'],
  ['بؤبؤ العين اليسرى', 'Left pupil'],
  ['بؤبؤ العين اليمنى', 'Right pupil'],
  ['الشفة العليا', 'Upper lip'],
  ['الشفة السفلى', 'Lower lip'],
  ['الترقوة اليسرى', 'Left clavicle'],
  ['الترقوة اليمنى', 'Right clavicle'],
]
const digits = [
  ['الإبهام', 'Thumb'],
  ['السبابة', 'Index'],
  ['الوسطى', 'Middle'],
  ['البنصر', 'Ring'],
  ['الخنصر', 'Pinky'],
]
export function label(i: number, en: boolean): string {
  const l = Number(en)
  const side = (s: string, left: boolean) =>
    en ? (left ? 'Left ' : 'Right ') + s : s + (left ? ' · يسار' : ' · يمين')
  if (i === 0) return bodyLabels[0][l]
  if (i >= 75) return extras[i - 75]?.[l] ?? String(i)
  if (i >= 33) {
    const j = (i - 33) % 21
    return side(
      !j ? (en ? 'Palm' : 'الكف') : digits[Math.floor((j - 1) / 4)][l] + ' ' + (((j - 1) % 4) + 1),
      i < 54,
    )
  }
  if (i <= 6) return side(bodyLabels[1 + ((i - 1) % 3)][l], i <= 3)
  return side(bodyLabels[4 + Math.floor((i - 7) / 2)][l], i % 2 === 1)
}

function unit(v: Vector3, fallback: Vector3) {
  return v.lengthSq() < 1e-7 ? fallback.clone().normalize() : v.normalize()
}

// Fit unobserved joints to the measured wrist, forearm and coarse fingertips.
// These positions remain explicitly low-confidence until manually corrected.
function fingers(p: Pose, s: number, tracked: Pose | undefined, w: number, h: number): Pose {
  const wrist = p[15 + s],
    elbow = p[13 + s],
    pinky = p[17 + s],
    index = p[19 + s],
    thumb = p[21 + s]
  const origin = vector(wrist)
  const arm = difference(wrist, elbow)
  const tip = between(index, pinky)
  const toward = unit(difference(tip, wrist), arm)
  if (!toward.lengthSq()) toward.set(0, 1, 0)
  const palm = unit(difference(index, pinky), new Vector3(toward.y, -toward.x, 0).multiplyScalar(s ? -1 : 1))
  const span = clamp(
    difference(tip, wrist).length(),
    Math.max(1, arm.length() * 0.22),
    Math.max(2, arm.length() * 0.87),
  )
  const approximate = [{ ...wrist }]
  const lateral = [0.44, 0.19, 0, -0.18, -0.34]
  for (let j = 0; j < 5; j++) {
    const end = origin
      .clone()
      .addScaledVector(toward, span * [0.67, 1, 1.07, 1, 0.84][j])
      .addScaledVector(palm, span * lateral[j])
    const coarse = [thumb, index, null, null, pinky][j]
    if (coarse && conf(coarse) > 0.5 && difference(coarse, wrist).length() > 0.3 * span)
      end.lerp(vector(coarse), 0.82)
    const base = origin
      .clone()
      .addScaledVector(toward, span * (j === 0 ? 0.19 : 0.45))
      .addScaledVector(palm, span * lateral[j] * 0.65)
    for (const t of [0, 0.43, 0.74, 1])
      approximate.push(inferred(base.clone().lerp(end, t), Math.min(conf(wrist), 0.23)))
  }
  if (!tracked || tracked.length < 21) return approximate
  const start = tracked[0]
  return tracked.slice(0, 21).map((pt, i) => {
    const measured = {
      x: pt.x * w,
      y: pt.y * h,
      z: wrist.z + (pt.z - start.z) * w,
      visibility: pt.visibility ?? 0.95,
    }
    if (![measured.x, measured.y, measured.z].every(Number.isFinite)) return approximate[i]
    return measured
  })
}

export function makeRig(detection: Detection, width: number, height: number): Pose {
  if (detection.body.length < 33 || width <= 0 || height <= 0) throw Error('pose')
  const p = detection.body.slice(0, 33).map((pt) => ({
    x: pt.x * width,
    y: pt.y * height,
    z: (pt.z ?? 0) * width,
    visibility: pt.visibility ?? 1,
  }))
  if (p.some((pt) => ![pt.x, pt.y, pt.z].every(Number.isFinite))) throw Error('pose')
  const rig: Pose = p
  for (let s = 0; s < 2; s++) {
    const tracked = s ? detection.right : detection.left
    const points = fingers(p, s, tracked, width, height)
    if (tracked?.length === 21) {
      rig[15 + s] = { ...points[0] }
      for (const [i, j] of [
        [17, 20],
        [19, 8],
        [21, 4],
      ])
        rig[i + s] = { ...points[j] }
    }
    rig.push(...points)
  }
  const shoulders = between(p[11], p[12])
  const pelvis = between(p[23], p[24])
  const eyes = between(p[2], p[5])
  const head = between(between(p[7], p[8]), eyes, 0.52)
  const mouth = between(p[9], p[10])
  rig.push(
    between(shoulders, head, 0.3),
    between(shoulders, pelvis, 0.18),
    between(shoulders, pelvis, 0.69),
    pelvis,
    head,
  )
  const face = detection.face
  const facePoint = (i: number, estimate: Pt) => {
    const m = face?.[i]
    if (!m || !face || ![m.x, m.y, m.z].every(Number.isFinite))
      return { ...estimate, visibility: Math.min(conf(estimate), 0.25) }
    return {
      x: m.x * width,
      y: m.y * height,
      z: p[0].z + (m.z - (face[1].z || 0)) * width,
      visibility: m.visibility ?? 0.95,
    }
  }
  rig.push(
    facePoint(152, between(eyes, mouth, 1.48)),
    facePoint(334, between(p[2], mouth, -0.35)),
    facePoint(105, between(p[5], mouth, -0.35)),
    facePoint(473, p[2]),
    facePoint(468, p[5]),
    facePoint(13, between(eyes, mouth, 0.94)),
    facePoint(14, between(eyes, mouth, 1.06)),
    between(shoulders, p[11], 0.39),
    between(shoulders, p[12], 0.39),
  )
  if (face && face.length >= 468) {
    for (const [j, k] of [
      [0, 1],
      [1, 362],
      [3, 263],
      [4, 133],
      [6, 33],
      [9, 291],
      [10, 61],
    ])
      rig[j] = facePoint(k, p[j])
    rig[2] = between(rig[1], rig[3])
    rig[5] = between(rig[4], rig[6])
    rig[79] = between(between(p[7], p[8]), between(rig[2], rig[5]), 0.52)
  }
  return rig
}

function subtree(p: Pose, i: number, locks: number[], op: (v: Pt) => Pt) {
  if (!p[i] || locks.includes(i)) return
  p[i] = op(p[i])
  for (const j of children[i] ?? []) subtree(p, j, locks, op)
}
function orbit(p: Pose, first: number, origin: Pt, q: Quaternion, locks: number[]) {
  const base = vector(origin)
  subtree(p, first, locks, (v) => point(difference(v, origin).applyQuaternion(q).add(base), v))
}
export function rotate(
  pose: Pose,
  index: number,
  axis: 'x' | 'y' | 'z',
  degrees: number,
  locks: number[] = [],
): Pose {
  if (!pose[index] || locks.includes(index) || !Number.isFinite(degrees)) return pose
  const out = pose.slice()
  const unit = new Vector3()
  unit[axis] = 1
  const q = new Quaternion().setFromAxisAngle(unit, (degrees * Math.PI) / 180)
  for (const child of children[index] ?? []) orbit(out, child, pose[index], q, locks)
  return out
}

const limbTips = [15, 16, 27, 28]
function fingerId(i: number) {
  return i >= 33 && i < 75 ? (i - 33) % 21 : -1
}
function steer(p: Pose, i: number, dest: Vector3, locks: number[]) {
  const pivot = p[parents[i]]
  const a = difference(p[i], pivot),
    b = dest.clone().sub(vector(pivot))
  if (a.lengthSq() < 1e-8 || b.lengthSq() < 1e-8) return
  const q = new Quaternion().setFromUnitVectors(a.normalize(), b.normalize())
  orbit(p, i, pivot, q, locks)
}

// Solve a two-link limb on the plane closest to its old bend. Pin the base,
// retain both segment lengths and clamp the target before solving the elbow.
function reach(p: Pose, i: number, target: Pt, locks: number[]) {
  const joint = parents[i],
    root = parents[joint]
  if (locks.includes(joint)) {
    steer(p, i, vector(target), locks)
    return
  }
  const a = vector(p[root]),
    first = difference(p[joint], p[root]),
    second = difference(p[i], p[joint])
  const u = first.length(),
    v = second.length()
  if (u < 1e-5 || v < 1e-5) {
    steer(p, i, vector(target), locks)
    return
  }
  const ray = difference(target, p[root])
  const maxBend = ((limbTips.includes(i) ? (i < 20 ? 157 : 151) : 117) * Math.PI) / 180
  const near = Math.sqrt(u * u + v * v + 2 * u * v * Math.cos(maxBend))
  const distance = clamp(ray.length(), near, u + v)
  const direction = unit(ray, difference(p[i], p[root]))
  if (!direction.lengthSq()) return
  const along = (distance * distance + u * u - v * v) / (2 * distance)
  const offset = Math.sqrt(Math.max(0, u * u - along * along))
  const bend = first.clone().addScaledVector(direction, -first.dot(direction))
  if (bend.length() < u * 0.003) {
    bend.set(0, 0, i === 27 || i === 28 ? -1 : 1)
    bend.addScaledVector(direction, -bend.dot(direction))
    if (bend.length() < 0.01) bend.set(direction.z, 0, -direction.x)
  }
  const next = a.clone().addScaledVector(direction, along).addScaledVector(bend.normalize(), offset)
  steer(p, joint, next, locks)
  steer(p, i, a.clone().addScaledVector(direction, distance), locks)
}

const linked = [
  [15, 33],
  [16, 54],
  [17, 53],
  [18, 74],
  [19, 41],
  [20, 62],
  [21, 37],
  [22, 58],
]
function sync(p: Pose, locks: number[]) {
  for (const [coarse, detail] of linked)
    if (p[detail] && p[coarse] && !locks.includes(coarse) && !locks.includes(detail)) {
      const source = coarse <= 16 ? coarse : detail
      const dest = coarse <= 16 ? detail : coarse
      p[dest] = { ...p[source] }
    }
}

export function move(
  pose: Pose,
  index: number,
  target: Pt,
  mode: 'ik' | 'fk' | 'free',
  locks: number[] = [],
): Pose {
  if (!pose[index] || locks.includes(index) || ![target.x, target.y, target.z].every(Number.isFinite))
    return pose
  const pair = linked.find((t) => t.includes(index))
  let i = index
  if (pair && pose[pair[1]]) {
    i = pair[0] <= 16 ? pair[0] : pair[1]
    if (locks.includes(i)) return pose
  }
  const p = pose.slice()
  const parent = parents[i]
  const f = fingerId(i)
  if (mode === 'free') {
    p[i] = { ...target, visibility: 1 }
    if (pair) for (const id of pair) if (!locks.includes(id)) p[id] = { ...p[i] }
    return p
  }
  if (parent == null || parent < 0 || !p[parent] || (i >= 80 && i <= 86) || i <= 10) {
    const delta = difference(target, p[i])
    subtree(p, i, locks, (v) => point(vector(v).add(delta), v))
  } else if (mode === 'ik' && (limbTips.includes(i) || (f > 0 && (f - 1) % 4 >= 2))) {
    reach(p, i, target, locks)
  } else steer(p, i, vector(target), locks)
  p[i] = { ...p[i], visibility: 1 }
  sync(p, locks)
  return p
}

export function hand(pose: Pose, side: 'left' | 'right', amount: number): Pose {
  const start = side === 'left' ? 33 : 54
  if (!pose[start + 20]) return pose
  const p = pose.slice()
  const palm = vector(p[start])
  const lateral = unit(difference(p[start + 5], p[start + 17]), new Vector3(1, 0, 0))
  const forward = unit(difference(p[start + 9], p[start]), new Vector3(0, -1, 0))
  const normal = unit(lateral.clone().cross(forward), new Vector3(0, 0, 1))
  if (normal.z > 0) normal.negate()
  const bend = unit(forward.clone().cross(normal), lateral)
  const spread = clamp(-amount, 0, 1),
    curl = clamp(amount, 0, 1)
  for (let j = 0; j < 5; j++) {
    const base = start + 1 + 4 * j
    const fan = [0.56, 0.25, 0, -0.21, -0.42][j]
    let direction = forward
      .clone()
      .addScaledVector(lateral, fan * (0.2 + 1.65 * spread))
      .normalize()
    if (j === 0)
      direction = forward
        .clone()
        .addScaledVector(lateral, 1.2 + spread - 2.5 * curl)
        .normalize()
    for (let k = 0; k < 4; k++) {
      const id = base + k
      const origin = k ? vector(p[id - 1]) : palm.clone()
      const len = difference(pose[id], pose[parents[id]]).length()
      if (k === 0) continue
      const angle = (j === 0 ? [0, 0.35, 0.58, 0.83] : [0, 1.24, 1.51, 1.15])[k] * curl
      direction.applyAxisAngle(bend, angle)
      p[id] = point(origin.addScaledVector(direction, len), pose[id])
    }
  }
  sync(p, [])
  return p
}

export function mirror(pose: Pose): Pose {
  const x = pose[78]?.x ?? ((pose[23]?.x ?? 0) + (pose[24]?.x ?? 0)) / 2
  const p = pose.map((pt) => ({ ...pt, x: 2 * x - pt.x }))
  const swap = (a: number, b: number) => {
    if (p[a] && p[b]) [p[a], p[b]] = [p[b], p[a]]
  }
  for (let i = 1; i <= 3; i++) swap(i, i + 3)
  for (let i = 7; i < 33; i += 2) swap(i, i + 1)
  for (let i = 33; i < 54; i++) swap(i, i + 21)
  for (const i of [81, 83, 87]) swap(i, i + 1)
  return p
}

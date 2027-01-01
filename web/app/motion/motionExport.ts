import { Euler, Quaternion, Vector3 } from 'three'
import { parents, type Pose, type Pt } from './rig'
import { sample, retarget, type Key } from './clips'

const names = [
  'Nose',
  'LeftEyeInner',
  'LeftEye',
  'LeftEyeOuter',
  'RightEyeInner',
  'RightEye',
  'RightEyeOuter',
  'LeftEar',
  'RightEar',
  'MouthLeft',
  'MouthRight',
  'LeftArm',
  'RightArm',
  'LeftForeArm',
  'RightForeArm',
  'LeftHand',
  'RightHand',
  'LeftPinky',
  'RightPinky',
  'LeftIndex',
  'RightIndex',
  'LeftThumb',
  'RightThumb',
  'LeftUpLeg',
  'RightUpLeg',
  'LeftLeg',
  'RightLeg',
  'LeftFoot',
  'RightFoot',
  'LeftHeel',
  'RightHeel',
  'LeftToeBase',
  'RightToeBase',
  ...['Left', 'Right'].flatMap((side) => [
    side + 'Palm',
    ...['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'].flatMap((digit) =>
      [1, 2, 3, 4].map((i) => side + 'Hand' + digit + i),
    ),
  ]),
  'Neck',
  'Chest',
  'Spine',
  'Hips',
  'Head',
  'Jaw',
  'LeftBrow',
  'RightBrow',
  'LeftPupil',
  'RightPupil',
  'TopLip',
  'BottomLip',
  'LeftShoulder',
  'RightShoulder',
]
const vec = (p: Pt) => new Vector3(p.x, -p.y, -p.z)
const axis = (p: Pose, i: number) => (parents[i] < 0 ? vec(p[i]) : vec(p[i]).sub(vec(p[parents[i]])))
const round = (v: number) => Number(v.toFixed(6))
const children = names.map((_, i) => parents.map((p, j) => (p === i ? j : -1)).filter((j) => j >= 0))
const root = 78
const size = (p: Pose) => Math.max(1, vec(p[75]).distanceTo(vec(p[78])), vec(p[11]).distanceTo(vec(p[12])))
function validate(keys: Key[]) {
  if (
    !keys.length ||
    keys.length > 10000 ||
    keys.some(
      (k, i) =>
        !Number.isFinite(k.time) ||
        k.time < 0 ||
        k.time > 3600 ||
        (i > 0 && k.time <= keys[i - 1].time) ||
        k.pose.length !== names.length ||
        k.pose.some((p) => ![p.x, p.y, p.z].every((v) => Number.isFinite(v) && Math.abs(v) <= 1e6)),
    )
  )
    throw Error('invalid')
}

// BVH is a rotation hierarchy. At a branch, a coincident pivot allows each
// child (especially fingers) its own direction without stretching its parent.
function toBVH(keys: Key[], fps: number) {
  const first = keys[0].pose
  const seconds = keys.at(-1)!.time - keys[0].time
  const count = Math.max(1, Math.round(seconds * fps) + 1)
  if (count > 6000) throw Error('limit')
  const lines = ['HIERARCHY']
  const rotations: { index: number; parent: number }[] = []
  const basis = first.map((_, i) => axis(first, i).normalize())
  function write(i: number, indent: string, from: number) {
    const parent = parents[i],
      pad = indent + '  '
    const offset = i === root ? new Vector3() : axis(first, i)
    lines.push(
      indent + (parent === -1 ? 'ROOT ' : 'JOINT ') + names[i],
      indent + '{',
      pad + 'OFFSET ' + offset.toArray().map(round).join(' '),
      pad +
        'CHANNELS ' +
        (parent === -1 ? '6 Xposition Yposition Zposition ' : '3 ') +
        'Zrotation Xrotation Yrotation',
    )
    const one = children[i].length === 1
    const next = one ? children[i][0] : from
    rotations.push({ index: next, parent: from })
    if (!children[i].length) lines.push(pad + 'End Site', pad + '{', pad + '  OFFSET 0 0 0', pad + '}')
    for (const j of children[i]) {
      if (one) {
        write(j, pad, next)
        continue
      }
      lines.push(
        pad + 'JOINT Pivot_' + names[j],
        pad + '{',
        pad + '  OFFSET 0 0 0',
        pad + '  CHANNELS 3 Zrotation Xrotation Yrotation',
      )
      rotations.push({ index: j, parent: from })
      write(j, pad + '  ', j)
      lines.push(pad + '}')
    }
    lines.push(indent + '}')
  }
  write(root, '', -1)
  lines.push(
    'MOTION',
    'Frames: ' + count,
    'Frame Time: ' + (seconds > 0 ? seconds / (count - 1) : 1 / fps).toFixed(9),
  )
  const rotation = new Euler()
  for (let f = 0; f < count; f++) {
    const pose = sample(keys, keys[0].time + (seconds * f) / Math.max(1, count - 1))
    const row = vec(pose[root]).sub(vec(first[root])).toArray().map(round)
    const q = pose.map((_, i) =>
      basis[i].lengthSq() > 0
        ? new Quaternion().setFromUnitVectors(basis[i], axis(pose, i).normalize())
        : new Quaternion(),
    )
    for (const { index, parent } of rotations) {
      const local = parent < 0 ? new Quaternion() : q[parent].clone().invert()
      if (index >= 0) local.multiply(q[index])
      rotation.setFromQuaternion(local, 'ZXY')
      row.push(
        round((rotation.z * 180) / Math.PI),
        round((rotation.x * 180) / Math.PI),
        round((rotation.y * 180) / Math.PI),
      )
    }
    lines.push(row.join(' '))
  }
  return new Blob([lines.join('\n') + '\n'], { type: 'text/plain' })
}

// A visible, skinned stick rig. Each tube end is rigidly bound to its own
// joint. Tracks contain parent-local displacements, in metres relative to a
// nominal 55 cm torso, so bends, scale changes and corrections survive export.
async function toGltf(keys: Key[], binary: boolean) {
  const THREE = await import('three')
  const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js')
  const first = keys[0].pose
  const scale = 0.55 / size(first)
  const offset = vec(first[root])
  const world = (p: Pt) => vec(p).sub(offset).multiplyScalar(scale)
  const bones = first.map((p, i) => {
    const bone = new THREE.Bone()
    bone.name = names[i]
    bone.position.copy(i === root ? world(p) : axis(first, i).multiplyScalar(scale))
    return bone
  })
  const vertices: number[] = [],
    skin: number[] = [],
    weights: number[] = [],
    indices: number[] = []
  for (let i = 0; i < bones.length; i++) {
    const parent = parents[i]
    if (parent < 0) continue
    bones[parent].add(bones[i])
    const a = world(first[parent]),
      b = world(first[i]),
      delta = b.clone().sub(a)
    if (delta.length() < 0.0001) continue
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), delta.clone().normalize())
    const radius = Math.max(0.002, Math.min(0.018, delta.length() * 0.11))
    const begin = vertices.length / 3
    for (const point of [parent, i]) {
      for (let j = 0; j < 8; j++) {
        const angle = (Math.PI * j) / 4
        const v = new Vector3(radius * Math.cos(angle), 0, radius * Math.sin(angle))
          .applyQuaternion(q)
          .add(point === parent ? a : b)
        vertices.push(...v.toArray())
        skin.push(point, 0, 0, 0)
        weights.push(1, 0, 0, 0)
      }
    }
    for (let j = 0; j < 8; j++) {
      const lo = begin + j,
        hi = begin + ((j + 1) % 8)
      indices.push(lo, lo + 8, hi, hi, lo + 8, hi + 8)
    }
  }
  if (!indices.length) throw Error('invalid')
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skin, 4))
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const material = new THREE.MeshStandardMaterial({
    color: 0xdaa656,
    roughness: 0.68,
    side: THREE.DoubleSide,
  })
  const mesh = new THREE.SkinnedMesh(geometry, material)
  mesh.name = 'ERTH_Rig'
  mesh.add(bones[root])
  const rig = new THREE.Skeleton(bones)
  mesh.bind(rig)
  const scene = new THREE.Scene()
  scene.add(mesh)
  const timestamps = keys.map((k) => k.time - keys[0].time)
  const tracks = bones.map(
    (bone, i) =>
      new THREE.VectorKeyframeTrack(
        bone.name + '.position',
        timestamps,
        keys.flatMap((k) =>
          (i === root ? world(k.pose[i]) : axis(k.pose, i).multiplyScalar(scale)).toArray(),
        ),
      ),
  )
  const clip = new THREE.AnimationClip('BodyMotion', -1, tracks)
  try {
    const out = await new GLTFExporter().parseAsync(scene, { binary, trs: true, animations: [clip] })
    return binary
      ? new Blob([out as ArrayBuffer], { type: 'model/gltf-binary' })
      : new Blob([JSON.stringify(out)], { type: 'model/gltf+json' })
  } finally {
    geometry.dispose()
    material.dispose()
    rig.dispose()
  }
}
export async function exportMotion(keys: Key[], format: 'glb' | 'gltf' | 'bvh', fps = 30): Promise<Blob> {
  validate(keys)
  if (!Number.isFinite(fps) || fps < 1 || fps > 120) throw Error('invalid')
  return format === 'bvh' ? toBVH(keys, fps) : toGltf(keys, format === 'glb')
}

const normalize = (name: string) =>
  name
    .toLowerCase()
    .replace(/^.*:/, '')
    .replace(/[^a-z0-9]/g, '')
const aliases = new Map(names.map((n, i) => [normalize(n), i]))
for (const [i, name] of ['left', 'right'].entries()) {
  for (const [j, suffix] of [
    [11, 'upperarm'],
    [13, 'lowerarm'],
    [15, 'wrist'],
    [23, 'thigh'],
    [25, 'shin'],
    [27, 'ankle'],
    [31, 'toes'],
  ] as const)
    aliases.set(name + suffix, j + i)
}
aliases.set('pelvis', root)
aliases.set('spine1', 76)
aliases.set('spine2', 76)
aliases.set('neck1', 75)

type Joint = { parent: number; offset: Vector3; channels: string[]; target?: number }
const basis: Record<string, Vector3> = {
  X: new Vector3(1, 0, 0),
  Y: new Vector3(0, 1, 0),
  Z: new Vector3(0, 0, 1),
}
// Parse a constrained text grammar instead of interpreting arbitrary node
// names as animation binding paths. Limit file size, channel and frame counts.
export function importBVH(text: string, rest: Pose): Key[] {
  if (text.length > 24 * 1024 * 1024) throw Error('limit')
  if (rest.length !== names.length) throw Error('invalid')
  const tokens = text.match(/[^{}\s]+|[{}]/g)
  if (!tokens || tokens.length > 2400000) throw Error('invalid')
  let k = 0
  function token() {
    if (k >= tokens!.length) throw Error('invalid')
    return tokens![k++]
  }
  function expect(word: string) {
    if (token() !== word) throw Error('invalid')
  }
  function num() {
    const n = Number(token())
    if (!Number.isFinite(n) || Math.abs(n) > 1e6) throw Error('invalid')
    return n
  }
  const vector = () => new Vector3(num(), num(), num())
  const joints: Joint[] = []
  let channels = 0
  function node(parent: number, depth: number) {
    if (depth > 64 || joints.length >= 220) throw Error('limit')
    const name = normalize(token())
    expect('{')
    expect('OFFSET')
    const offset = vector()
    expect('CHANNELS')
    const n = num()
    if (!Number.isInteger(n) || n < 0 || n > 6) throw Error('invalid')
    const list = Array.from({ length: n }, () => token())
    if (list.some((c) => !/^[XYZ](rotation|position)$/.test(c))) throw Error('invalid')
    channels += n
    const id = joints.length
    joints.push({ parent, offset, channels: list, target: parent < 0 ? root : aliases.get(name) })
    while (true) {
      const word = token()
      if (word === '}') break
      if (word === 'JOINT') node(id, depth + 1)
      else if (word === 'End') {
        expect('Site')
        expect('{')
        expect('OFFSET')
        vector()
        expect('}')
      } else throw Error('invalid')
    }
  }
  expect('HIERARCHY')
  expect('ROOT')
  node(-1, 0)
  expect('MOTION')
  expect('Frames:')
  const count = num()
  expect('Frame')
  expect('Time:')
  const interval = num()
  if (
    count < 1 ||
    !Number.isInteger(count) ||
    count > 6000 ||
    interval <= 0 ||
    interval > 2 ||
    count * interval > 600
  )
    throw Error('limit')
  if (tokens.length - k !== channels * count || joints.filter((j) => j.target !== undefined).length < 5)
    throw Error('invalid')
  const scales = new Quaternion()
  const outputs: Key[] = []
  const positions = joints.map(() => new Vector3())
  const rotations = joints.map(() => new Quaternion())
  let origin: Pose | undefined
  for (let f = 0; f < count; f++) {
    const frame: Pose = []
    for (let j = 0; j < joints.length; j++) {
      const joint = joints[j]
      const pos = positions[j].copy(joint.offset)
      const q = rotations[j].identity()
      for (const c of joint.channels) {
        const value = num()
        if (c.endsWith('position')) pos.addScaledVector(basis[c[0]], value)
        else q.multiply(scales.setFromAxisAngle(basis[c[0]], (value * Math.PI) / 180))
      }
      const parent = joint.parent
      if (parent >= 0) {
        pos.applyQuaternion(rotations[parent]).add(positions[parent])
        q.premultiply(rotations[parent])
      }
      if (joint.target !== undefined) frame[joint.target] = { x: pos.x, y: -pos.y, z: -pos.z, visibility: 1 }
    }
    if (!frame[11] || !frame[12] || !frame[root]) throw Error('invalid')
    frame[75] ??= avg(frame[11], frame[12], 0.5)
    frame[76] ??= avg(frame[75], frame[root], 0.23)
    frame[77] ??= avg(frame[75], frame[root], 0.69)
    for (let j = 0; j < 2; j++) frame[87 + j] ??= avg(frame[76], frame[11 + j], 0.38)
    if (!origin) origin = frame
    // Unmapped face or hand controls follow the nearest articulated parent.
    outputs.push({ time: f * interval, pose: retarget(rest, frame, 'all', 1, origin) })
  }
  return outputs
}
function avg(a: Pt, b: Pt, t: number): Pt {
  return { x: a.x * (1 - t) + b.x * t, y: a.y * (1 - t) + b.y * t, z: a.z * (1 - t) + b.z * t }
}

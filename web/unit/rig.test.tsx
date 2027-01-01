import { expect, test } from 'vitest'
import { hand, label, makeRig, mirror, move, parents, rotate, type Pt } from '../app/motion/rig'
import { orbitCamera } from '../app/motion/orbit'
import { bindSkin, deform } from '../app/motion/skin'

function figure() {
  const xy = [
    [150, 66],
    [154, 60],
    [161, 60],
    [166, 60],
    [146, 60],
    [139, 60],
    [134, 60],
    [174, 65],
    [126, 65],
    [157, 75],
    [143, 75],
    [192, 111],
    [108, 111],
    [213, 171],
    [83, 171],
    [229, 217],
    [76, 217],
    [239, 247],
    [66, 247],
    [223, 249],
    [82, 249],
    [217, 232],
    [88, 232],
    [179, 227],
    [121, 227],
    [177, 305],
    [123, 305],
    [183, 389],
    [117, 389],
    [183, 397],
    [117, 397],
    [199, 409],
    [101, 409],
  ]
  return xy.map(([x, y]) => ({ x: x / 300, y: y / 440, z: 0, visibility: 1 }))
}
function length(a: Pt, b: Pt) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
}
const rest = makeRig({ body: figure() }, 300, 440)

test('orbit dragging recovers the pixel displacement and edits depth from the side', () => {
  for (const yaw of [0, Math.PI / 2, -0.71]) {
    const camera = orbitCamera(860, 500, rest, 1.05, { yaw, pitch: 0.3 })
    const a = rest[16],
      before = camera.project(a),
      moved = camera.translate(a, 20, -47)
    const after = camera.project(moved)
    expect(after.x - before.x).toBeCloseTo(20)
    expect(after.y - before.y).toBeCloseTo(-47)
    expect(after.z).toBeCloseTo(before.z)
    if (yaw === Math.PI / 2) expect(Math.abs(moved.z - a.z)).toBeGreaterThan(5)
  }
})

test('pose graph has one root, no cycles, and marks estimated fingers separately', () => {
  expect(rest).toHaveLength(89)
  expect(parents).toHaveLength(rest.length)
  expect(parents.filter((p) => p === -1)).toHaveLength(1)
  for (let i = 0; i < rest.length; i++) {
    expect(label(i, true)).toMatch(/[A-Za-z]/)
    expect(label(i, false)).toMatch(/[\u0600-\u06ff]/)
    const seen = new Set()
    for (let j = i; j >= 0; j = parents[j]) {
      expect(seen.has(j)).toBe(false)
      seen.add(j)
    }
    expect(seen.has(78)).toBe(true)
  }
  expect(rest[41].visibility).toBeLessThan(0.5)
  const left = Array.from({ length: 21 }, (_, id) => ({
    x: 0.75 + 0.001 * id,
    y: 0.45 + 0.002 * id,
    z: -0.002 * id,
  }))
  const observed = makeRig({ body: figure(), left }, 300, 440)
  expect(observed[41].visibility).toBeGreaterThan(0.5)
  expect(observed[41].x).toBeCloseTo(left[8].x * 300)
  expect(observed[41].z).toBeCloseTo(left[8].z * 300)
  expect(observed[15]).toEqual(observed[33])
})

test('IK aligns wrist in 3D, constrains unreachable targets, and respects locks', () => {
  const before = JSON.stringify(rest)
  const target = { x: 244, y: 74, z: -20 }
  const pose = move(rest, 15, target, 'ik')
  expect(length(pose[15], target)).toBeLessThan(0.001)
  for (const id of [13, 15, 33, 34, 35, 36, 37, 40, 41])
    expect(length(pose[id], pose[parents[id]])).toBeCloseTo(length(rest[id], rest[parents[id]]))
  const far = move(rest, 15, { ...target, x: 1100 }, 'ik')
  expect(length(far[11], far[15])).toBeCloseTo(length(rest[11], rest[13]) + length(rest[13], rest[15]))
  expect(move(rest, 15, target, 'ik', [15])).toBe(rest)
  expect(move(rest, 15, target, 'ik', [13])[13]).toEqual(rest[13])
  expect(move(rest, 13, target, 'fk', [15])[15]).toEqual(rest[15])
  expect(JSON.stringify(rest)).toBe(before)
})

test('hand articulation, mirroring and depth rotation preserve independent controls', () => {
  const fist = hand(rest, 'left', 1),
    open = hand(rest, 'left', -1)
  for (let i = 34; i <= 53; i++)
    for (const pose of [fist, open])
      expect(length(pose[i], pose[parents[i]])).toBeCloseTo(length(rest[i], rest[parents[i]]))
  expect(length(open[41], open[53])).toBeGreaterThan(length(fist[41], fist[53]))
  expect(fist[54]).toEqual(rest[54])
  const turned = rotate(rest, 11, 'y', 45)
  expect(turned[15].z).toBeLessThan(-5)
  expect(turned[16]).toEqual(rest[16])
  const original = mirror(mirror(turned))
  for (let i = 0; i < rest.length; i++) expect(length(original[i], turned[i])).toBeLessThan(0.0001)
})

test('weighted texture mesh moves with a raised arm while the other side stays in place', () => {
  const mesh = bindSkin(300, 440, rest)
  let near = 0,
    far = 0
  const xyz = deform(mesh, rest, rest)
  let error = 0
  for (let i = 0; i < mesh.uv.length / 2; i++) {
    const x = mesh.uv[2 * i],
      y = mesh.uv[2 * i + 1]
    error = Math.max(error, Math.hypot(xyz[3 * i] - x, xyz[3 * i + 1] - y))
  }
  expect(error).toBeLessThan(0.001)
  const target = { x: 255, y: 69, z: -15 }
  const up = move(rest, 15, target, 'ik')
  deform(mesh, rest, up)
  for (let i = 0; i < mesh.uv.length / 2; i++) {
    const x = mesh.uv[2 * i],
      y = mesh.uv[2 * i + 1]
    if (
      Math.hypot(x - rest[15].x, y - rest[15].y) < 7 &&
      Math.hypot(xyz[3 * i] - target.x, xyz[3 * i + 1] - target.y) < 15
    )
      near++
    if (Math.hypot(x - rest[16].x, y - rest[16].y) < 7 && Math.hypot(xyz[3 * i] - x, xyz[3 * i + 1] - y) < 1)
      far++
  }
  expect(near).toBeGreaterThan(0)
  expect(far).toBeGreaterThan(0)
  expect(xyz.every(Number.isFinite)).toBe(true)
})
